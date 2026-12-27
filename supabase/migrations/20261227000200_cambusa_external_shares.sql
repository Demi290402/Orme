-- ============================================================================
-- Cambusa Migration 03: Scoped External Guest Shares (Genitori / Cambusieri)
--
-- Obiettivo:
--   Consentire alla Comunità Capi di condividere UNA SINGOLA cambusa (in
--   modalità 'solo_spesa' oppure 'menu_e_spesa') con persone esterne alla
--   Co.Ca. (genitori, cambusieri di supporto) tramite link segreto a scadenza
--   revocabile in 1 clic, NEGANDO qualsiasi accesso al resto di Orme.
--
-- Sicurezza garantita:
--   - Solo l'hash SHA-256 del token (24 byte CSPRNG = 192 bit entropia) è
--     salvato su DB; il token in chiaro viene restituito una sola volta alla
--     creazione.
--   - ZERO accesso diretto alla tabella per `anon` (RLS attiva, solo membri
--     attivi del gruppo gestiscono i propri link).
--   - Tutte le RPC pubbliche sono SECURITY DEFINER con
--     `SET search_path = pg_catalog, public, extensions` e vincolano ogni
--     lettura/scrittura rigorosamente al singolo `piano_id` del token valido
--     (non revocato e non scaduto).
--   - In modalità 'solo_spesa' l'ospite non legge né configurazione del piano
--     né vincoli alimentari, e può solo spuntare articoli, inserire prezzi
--     pagati o aggiungere voci extra manuali.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cambusa_external_shares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    piano_id UUID NOT NULL REFERENCES public.cambusa_piani(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL CHECK (char_length(trim(label)) > 0),
    scope TEXT NOT NULL CHECK (scope IN ('solo_spesa', 'menu_e_spesa')),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    last_used_at TIMESTAMPTZ NULL,
    created_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cambusa_ext_shares_piano
    ON public.cambusa_external_shares (piano_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cambusa_ext_shares_group
    ON public.cambusa_external_shares (group_id);

-- Coerenza padre-figlio anche su cambusa_external_shares
DROP TRIGGER IF EXISTS trg_guard_cambusa_ext_shares_group ON public.cambusa_external_shares;
CREATE TRIGGER trg_guard_cambusa_ext_shares_group
    BEFORE INSERT OR UPDATE ON public.cambusa_external_shares
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_cambusa_child_group_match();

-- RLS strict: SOLO membri attivi dello stesso gruppo (mai anon!)
ALTER TABLE public.cambusa_external_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_external_shares FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_external_shares TO authenticated;

DROP POLICY IF EXISTS "cambusa_ext_shares_group_all" ON public.cambusa_external_shares;
CREATE POLICY "cambusa_ext_shares_group_all"
ON public.cambusa_external_shares FOR ALL TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- ----------------------------------------------------------------------------
-- 1. Creazione link di condivisione esterno (solo Co.Ca. attiva del gruppo)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_cambusa_external_share(
    p_piano_id UUID,
    p_label TEXT,
    p_scope TEXT,
    p_expires_days INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_plan public.cambusa_piani%ROWTYPE;
    v_clean_label TEXT := NULLIF(TRIM(COALESCE(p_label, '')), '');
    v_days INTEGER := LEAST(GREATEST(COALESCE(p_expires_days, 30), 1), 120);
    v_raw_token TEXT;
    v_hash TEXT;
    v_share_id UUID;
    v_expires TIMESTAMPTZ := now() + make_interval(days => v_days);
BEGIN
    IF p_scope NOT IN ('solo_spesa', 'menu_e_spesa') THEN
        RAISE EXCEPTION 'Ambito condivisione non valido.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_plan
    FROM public.cambusa_piani
    WHERE id = p_piano_id;

    IF NOT FOUND OR NOT public.is_active_group_member(v_plan.group_id) THEN
        RAISE EXCEPTION 'Accesso negato alla cambusa richiesta.' USING ERRCODE = '42501';
    END IF;

    v_raw_token := encode(gen_random_bytes(24), 'hex');
    v_hash := encode(digest(v_raw_token, 'sha256'), 'hex');

    INSERT INTO public.cambusa_external_shares (
        piano_id,
        group_id,
        token_hash,
        label,
        scope,
        expires_at,
        created_by
    ) VALUES (
        v_plan.id,
        v_plan.group_id,
        v_hash,
        COALESCE(v_clean_label, 'Collaboratore esterno'),
        p_scope,
        v_expires,
        auth.uid()
    )
    RETURNING id INTO v_share_id;

    RETURN jsonb_build_object(
        'id', v_share_id,
        'token', v_raw_token,
        'label', COALESCE(v_clean_label, 'Collaboratore esterno'),
        'scope', p_scope,
        'expires_at', v_expires
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_cambusa_external_share(UUID, TEXT, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_cambusa_external_share(UUID, TEXT, TEXT, INTEGER) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Revoca immediata del link esterno (solo Co.Ca. attiva del gruppo)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_cambusa_external_share(p_share_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_gid TEXT;
BEGIN
    SELECT group_id INTO v_gid
    FROM public.cambusa_external_shares
    WHERE id = p_share_id;

    IF v_gid IS NULL OR NOT public.is_active_group_member(v_gid) THEN
        RAISE EXCEPTION 'Accesso negato alla revoca del link.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.cambusa_external_shares
    SET revoked_at = now()
    WHERE id = p_share_id
      AND revoked_at IS NULL;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_cambusa_external_share(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_cambusa_external_share(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Lettura singola cambusa tramite token esterno (anon / authenticated)
--    ZERO accesso a qualunque altro dato del gruppo o di Orme.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_cambusa_by_external_token(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_clean_token TEXT := TRIM(COALESCE(p_token, ''));
    v_hash TEXT;
    v_share public.cambusa_external_shares%ROWTYPE;
    v_plan public.cambusa_piani%ROWTYPE;
    v_vincoli public.cambusa_vincoli_riservati%ROWTYPE;
    v_rows JSONB;
BEGIN
    IF char_length(v_clean_token) < 20 THEN
        RETURN jsonb_build_object('status', 'invalid_or_expired');
    END IF;

    v_hash := encode(digest(v_clean_token, 'sha256'), 'hex');

    SELECT * INTO v_share
    FROM public.cambusa_external_shares
    WHERE token_hash = v_hash
      AND revoked_at IS NULL
      AND expires_at > now()
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'invalid_or_expired');
    END IF;

    SELECT * INTO v_plan
    FROM public.cambusa_piani
    WHERE id = v_share.piano_id
      AND group_id = v_share.group_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'invalid_or_expired');
    END IF;

    UPDATE public.cambusa_external_shares
    SET last_used_at = now()
    WHERE id = v_share.id;

    SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.reparto, r.nome), '[]'::jsonb)
    INTO v_rows
    FROM public.cambusa_spesa_righe r
    WHERE r.piano_id = v_plan.id
      AND r.group_id = v_plan.group_id;

    IF v_share.scope = 'solo_spesa' THEN
        RETURN jsonb_build_object(
            'status', 'ok',
            'share', jsonb_build_object(
                'label', v_share.label,
                'scope', v_share.scope,
                'expires_at', v_share.expires_at
            ),
            'plan', jsonb_build_object(
                'id', v_plan.id,
                'titolo', v_plan.titolo,
                'branca', v_plan.branca,
                'attivita_tipo', v_plan.attivita_tipo,
                'data_inizio', v_plan.data_inizio,
                'data_fine', v_plan.data_fine,
                'stato', v_plan.stato,
                'revisione', v_plan.revisione,
                'finestre_spesa', COALESCE(v_plan.configurazione->'finestreSpesa', '[]'::jsonb),
                'negozi', COALESCE(v_plan.configurazione->'negozi', '[]'::jsonb),
                'extra_manuali', COALESCE(v_plan.configurazione->'extraManuali', '[]'::jsonb),
                'updated_at', v_plan.updated_at
            ),
            'vincoli', NULL,
            'spesa_righe', v_rows
        );
    END IF;

    SELECT * INTO v_vincoli
    FROM public.cambusa_vincoli_riservati
    WHERE piano_id = v_plan.id
      AND group_id = v_plan.group_id;

    RETURN jsonb_build_object(
        'status', 'ok',
        'share', jsonb_build_object(
            'label', v_share.label,
            'scope', v_share.scope,
            'expires_at', v_share.expires_at
        ),
        'plan', jsonb_build_object(
            'id', v_plan.id,
            'titolo', v_plan.titolo,
            'branca', v_plan.branca,
            'attivita_tipo', v_plan.attivita_tipo,
            'data_inizio', v_plan.data_inizio,
            'data_fine', v_plan.data_fine,
            'stato', v_plan.stato,
            'revisione', v_plan.revisione,
            'configurazione', v_plan.configurazione,
            'created_at', v_plan.created_at,
            'updated_at', v_plan.updated_at
        ),
        'vincoli', CASE WHEN v_vincoli.piano_id IS NOT NULL THEN jsonb_build_object(
            'verifica_staff_stato', v_vincoli.verifica_staff_stato,
            'vincoli', v_vincoli.vincoli,
            'sovrapposizioni', v_vincoli.sovrapposizioni
        ) ELSE NULL END,
        'spesa_righe', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_cambusa_by_external_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cambusa_by_external_token(TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Spunta / aggiornamento riga spesa da ospite esterno (strict piano_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_sync_cambusa_checkoff(
    p_token TEXT,
    p_riga_id UUID,
    p_expected_revision INTEGER,
    p_op_id TEXT,
    p_preso BOOLEAN,
    p_quantita_presa_confezioni INTEGER,
    p_quantita_presa_unita NUMERIC,
    p_prezzo_unitario_centesimi INTEGER DEFAULT NULL,
    p_prezzo_origine TEXT DEFAULT NULL,
    p_verifica_etichetta_fatta BOOLEAN DEFAULT NULL,
    p_negozio_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_hash TEXT := encode(digest(TRIM(COALESCE(p_token, '')), 'sha256'), 'hex');
    v_share public.cambusa_external_shares%ROWTYPE;
    v_row public.cambusa_spesa_righe%ROWTYPE;
    v_next_status TEXT;
BEGIN
    SELECT * INTO v_share
    FROM public.cambusa_external_shares
    WHERE token_hash = v_hash
      AND revoked_at IS NULL
      AND expires_at > now()
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Link esterno non valido o scaduto.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_row
    FROM public.cambusa_spesa_righe
    WHERE id = p_riga_id
      AND piano_id = v_share.piano_id
      AND group_id = v_share.group_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    IF p_op_id IS NOT NULL AND v_row.last_op_id = p_op_id THEN
        RETURN jsonb_build_object('status', 'idempotent_ok', 'row', to_jsonb(v_row));
    END IF;

    IF p_expected_revision IS NOT NULL AND v_row.riga_revisione <> p_expected_revision THEN
        RETURN jsonb_build_object('status', 'conflict', 'serverRow', to_jsonb(v_row));
    END IF;

    IF p_preso THEN
        v_next_status := 'preso';
    ELSIF COALESCE(p_quantita_presa_confezioni, 0) > 0 OR COALESCE(p_quantita_presa_unita, 0) > 0 THEN
        v_next_status := 'parziale';
    ELSE
        v_next_status := 'da_comprare';
    END IF;

    UPDATE public.cambusa_spesa_righe
    SET preso = COALESCE(p_preso, false),
        quantita_presa_confezioni = GREATEST(0, COALESCE(p_quantita_presa_confezioni, 0)),
        quantita_presa_unita = GREATEST(0, COALESCE(p_quantita_presa_unita, 0)),
        stato_riga = v_next_status,
        prezzo_unitario_centesimi = COALESCE(p_prezzo_unitario_centesimi, prezzo_unitario_centesimi),
        prezzo_origine = COALESCE(p_prezzo_origine, prezzo_origine),
        verifica_etichetta_fatta = COALESCE(p_verifica_etichetta_fatta, verifica_etichetta_fatta),
        negozio_id = COALESCE(p_negozio_id, negozio_id),
        riga_revisione = riga_revisione + 1,
        last_op_id = p_op_id,
        updated_at = now()
    WHERE id = p_riga_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object('status', 'ok', 'row', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.guest_sync_cambusa_checkoff(TEXT, UUID, INTEGER, TEXT, BOOLEAN, INTEGER, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guest_sync_cambusa_checkoff(TEXT, UUID, INTEGER, TEXT, BOOLEAN, INTEGER, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Salvataggio modifiche piano/spesa da ospite esterno (strict piano_id & scope)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_save_cambusa_plan(
    p_token TEXT,
    p_configurazione JSONB,
    p_spesa_righe JSONB DEFAULT '[]'::jsonb,
    p_stale_row_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_hash TEXT := encode(digest(TRIM(COALESCE(p_token, '')), 'sha256'), 'hex');
    v_share public.cambusa_external_shares%ROWTYPE;
    v_plan public.cambusa_piani%ROWTYPE;
    v_item JSONB;
    v_saved_rows JSONB;
BEGIN
    SELECT * INTO v_share
    FROM public.cambusa_external_shares
    WHERE token_hash = v_hash
      AND revoked_at IS NULL
      AND expires_at > now()
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Link esterno non valido o scaduto.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_plan
    FROM public.cambusa_piani
    WHERE id = v_share.piano_id
      AND group_id = v_share.group_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cambusa non trovata.' USING ERRCODE = '42501';
    END IF;

    IF v_share.scope = 'solo_spesa' THEN
        -- Solo extra manuali consentiti in modalità solo_spesa
        UPDATE public.cambusa_piani
        SET configurazione = jsonb_set(
                configurazione,
                '{extraManuali}',
                COALESCE(p_configurazione->'extraManuali', '[]'::jsonb),
                true
            ),
            revisione = revisione + 1,
            updated_at = now()
        WHERE id = v_plan.id
        RETURNING * INTO v_plan;
    ELSE
        -- Modalità menu_e_spesa: aggiorna configurazione della sola cambusa condivisa
        UPDATE public.cambusa_piani
        SET configurazione = COALESCE(p_configurazione, configurazione),
            revisione = revisione + 1,
            updated_at = now()
        WHERE id = v_plan.id
        RETURNING * INTO v_plan;
    END IF;

    -- Rimuovi solo righe obsolete non ancora spuntate appartenenti a QUESTO piano
    IF array_length(p_stale_row_ids, 1) IS NOT NULL THEN
        DELETE FROM public.cambusa_spesa_righe
        WHERE id = ANY(p_stale_row_ids)
          AND piano_id = v_plan.id
          AND group_id = v_plan.group_id
          AND preso = false
          AND quantita_presa_confezioni = 0
          AND (v_share.scope = 'menu_e_spesa' OR is_manuale = true);
    END IF;

    -- Upsert righe spesa vincolate rigorosamente a v_plan.id e v_plan.group_id
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_spesa_righe, '[]'::jsonb))
    LOOP
        IF v_share.scope = 'solo_spesa' AND COALESCE((v_item->>'is_manuale')::BOOLEAN, false) = false THEN
            CONTINUE;
        END IF;

        INSERT INTO public.cambusa_spesa_righe (
            piano_id,
            group_id,
            chiave_riga,
            finestra_id,
            negozio_id,
            reparto,
            ingrediente_id,
            nome,
            is_manuale,
            is_non_alimentare,
            unita,
            fabbisogno_lordo,
            dispensa_allocata,
            fabbisogno_netto,
            formato_contenuto,
            formato_unita,
            formato_label,
            confezioni_richieste,
            quantita_presa_confezioni,
            quantita_presa_unita,
            preso,
            stato_riga,
            prezzo_unitario_centesimi,
            prezzo_origine,
            requisiti_prodotto,
            verifica_etichetta_richiesta,
            verifica_etichetta_fatta,
            destinazioni
        ) VALUES (
            v_plan.id,
            v_plan.group_id,
            v_item->>'chiave_riga',
            COALESCE(v_item->>'finestra_id', 'win_iniziale'),
            NULLIF(v_item->>'negozio_id', ''),
            COALESCE(v_item->>'reparto', 'Dispensa'),
            NULLIF(v_item->>'ingrediente_id', ''),
            COALESCE(NULLIF(TRIM(v_item->>'nome'), ''), 'Articolo'),
            COALESCE((v_item->>'is_manuale')::BOOLEAN, false),
            COALESCE((v_item->>'is_non_alimentare')::BOOLEAN, false),
            COALESCE(v_item->>'unita', 'pz'),
            GREATEST(0, COALESCE((v_item->>'fabbisogno_lordo')::NUMERIC, 0)),
            GREATEST(0, COALESCE((v_item->>'dispensa_allocata')::NUMERIC, 0)),
            GREATEST(0, COALESCE((v_item->>'fabbisogno_netto')::NUMERIC, 0)),
            CASE WHEN NULLIF(v_item->>'formato_contenuto', '') IS NOT NULL AND (v_item->>'formato_contenuto')::NUMERIC > 0
                 THEN (v_item->>'formato_contenuto')::NUMERIC ELSE NULL END,
            NULLIF(v_item->>'formato_unita', ''),
            NULLIF(v_item->>'formato_label', ''),
            GREATEST(0, COALESCE((v_item->>'confezioni_richieste')::INTEGER, 0)),
            GREATEST(0, COALESCE((v_item->>'quantita_presa_confezioni')::INTEGER, 0)),
            GREATEST(0, COALESCE((v_item->>'quantita_presa_unita')::NUMERIC, 0)),
            COALESCE((v_item->>'preso')::BOOLEAN, false),
            COALESCE(v_item->>'stato_riga', 'da_comprare'),
            CASE WHEN NULLIF(v_item->>'prezzo_unitario_centesimi', '') IS NOT NULL
                 THEN GREATEST(0, (v_item->>'prezzo_unitario_centesimi')::INTEGER) ELSE NULL END,
            COALESCE(v_item->>'prezzo_origine', 'mancante'),
            COALESCE(
                ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_item->'requisiti_prodotto', '[]'::jsonb))),
                ARRAY[]::TEXT[]
            ),
            COALESCE((v_item->>'verifica_etichetta_richiesta')::BOOLEAN, false),
            COALESCE((v_item->>'verifica_etichetta_fatta')::BOOLEAN, false),
            COALESCE(v_item->'destinazioni', '[]'::jsonb)
        )
        ON CONFLICT (piano_id, chiave_riga) DO UPDATE SET
            finestra_id = EXCLUDED.finestra_id,
            negozio_id = EXCLUDED.negozio_id,
            reparto = EXCLUDED.reparto,
            ingrediente_id = EXCLUDED.ingrediente_id,
            nome = EXCLUDED.nome,
            is_manuale = EXCLUDED.is_manuale,
            is_non_alimentare = EXCLUDED.is_non_alimentare,
            unita = EXCLUDED.unita,
            fabbisogno_lordo = EXCLUDED.fabbisogno_lordo,
            dispensa_allocata = EXCLUDED.dispensa_allocata,
            fabbisogno_netto = EXCLUDED.fabbisogno_netto,
            formato_contenuto = EXCLUDED.formato_contenuto,
            formato_unita = EXCLUDED.formato_unita,
            formato_label = EXCLUDED.formato_label,
            confezioni_richieste = EXCLUDED.confezioni_richieste,
            stato_riga = EXCLUDED.stato_riga,
            prezzo_unitario_centesimi = COALESCE(EXCLUDED.prezzo_unitario_centesimi, cambusa_spesa_righe.prezzo_unitario_centesimi),
            prezzo_origine = EXCLUDED.prezzo_origine,
            requisiti_prodotto = EXCLUDED.requisiti_prodotto,
            verifica_etichetta_richiesta = EXCLUDED.verifica_etichetta_richiesta,
            destinazioni = EXCLUDED.destinazioni,
            updated_at = now();
    END LOOP;

    SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.reparto, r.nome), '[]'::jsonb)
    INTO v_saved_rows
    FROM public.cambusa_spesa_righe r
    WHERE r.piano_id = v_plan.id
      AND r.group_id = v_plan.group_id;

    RETURN jsonb_build_object(
        'status', 'ok',
        'revisione', v_plan.revisione,
        'spesa_righe', v_saved_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.guest_save_cambusa_plan(TEXT, JSONB, JSONB, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guest_save_cambusa_plan(TEXT, JSONB, JSONB, UUID[]) TO anon, authenticated;
