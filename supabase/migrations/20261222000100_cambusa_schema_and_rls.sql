-- ============================================================================
-- Cambusa Migration 01: Additive Schema, Strict Tenant & Role RLS,
--                       Reserved Constraints Separation, Atomic Checkoff Sync
-- Preserves `public.bilancio` and `verbali.cassa` completely intact.
-- ============================================================================

-- 0. Prerequisiti canonici M0 (idempotente: li crea se assenti sul DB target)
DO $$
BEGIN
    IF to_regprocedure('public.current_active_group_id()') IS NULL THEN
        EXECUTE $fn$
            CREATE FUNCTION public.current_active_group_id()
            RETURNS TEXT
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = pg_catalog, public
            AS $body$
                SELECT NULLIF(TRIM(u.group_id::TEXT), '')
                FROM public.users u
                INNER JOIN public.gruppi_scout g
                    ON TRIM(u.group_id::TEXT) ~ '^[0-9]+$'
                   AND g.id = TRIM(u.group_id::TEXT)::INTEGER
                WHERE u.id = auth.uid()
                  AND u.membership_status = 'attivo'
                LIMIT 1;
            $body$;
        $fn$;
        EXECUTE 'REVOKE ALL ON FUNCTION public.current_active_group_id() FROM PUBLIC';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.current_active_group_id() TO authenticated, service_role';
    END IF;

    IF to_regprocedure('public.is_active_group_member(text)') IS NULL THEN
        EXECUTE $fn$
            CREATE FUNCTION public.is_active_group_member(p_group_id TEXT)
            RETURNS BOOLEAN
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = pg_catalog, public
            AS $body$
                SELECT p_group_id IS NOT NULL
                   AND NULLIF(TRIM(p_group_id), '') IS NOT NULL
                   AND public.current_active_group_id() = TRIM(p_group_id);
            $body$;
        $fn$;
        EXECUTE 'REVOKE ALL ON FUNCTION public.is_active_group_member(TEXT) FROM PUBLIC';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_active_group_member(TEXT) TO authenticated, service_role';
    END IF;

    IF to_regprocedure('public.is_group_admin(text)') IS NULL THEN
        EXECUTE $fn$
            CREATE FUNCTION public.is_group_admin(p_group_id TEXT)
            RETURNS BOOLEAN
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = pg_catalog, public
            AS $body$
                SELECT EXISTS (
                    SELECT 1
                    FROM public.users u
                    INNER JOIN public.gruppi_scout g
                        ON TRIM(u.group_id::TEXT) ~ '^[0-9]+$'
                       AND g.id = TRIM(u.group_id::TEXT)::INTEGER
                    WHERE u.id = auth.uid()
                      AND u.membership_status = 'attivo'
                      AND u.group_role = 'capo_gruppo'
                      AND p_group_id IS NOT NULL
                      AND TRIM(u.group_id::TEXT) = TRIM(p_group_id)
                );
            $body$;
        $fn$;
        EXECUTE 'REVOKE ALL ON FUNCTION public.is_group_admin(TEXT) FROM PUBLIC';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_group_admin(TEXT) TO authenticated, service_role';
    END IF;
END
$$;

-- 1. Piani di Cambusa (senza vincoli sanitari/riservati nel documento base)
CREATE TABLE IF NOT EXISTS public.cambusa_piani (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES auth.users(id),
    evento_id UUID NULL REFERENCES public.eventi_calendario(id) ON DELETE SET NULL,
    location_id UUID NULL REFERENCES public.locations(id) ON DELETE SET NULL,
    titolo TEXT NOT NULL CHECK (char_length(trim(titolo)) > 0),
    branca TEXT NOT NULL CHECK (branca IN ('L/C', 'E/G', 'R/S', 'Gruppo', 'CoCa', 'Altro')),
    attivita_tipo TEXT NOT NULL DEFAULT 'uscita',
    data_inizio DATE NOT NULL,
    data_fine DATE NOT NULL,
    stato TEXT NOT NULL DEFAULT 'bozza' CHECK (stato IN ('bozza', 'confermato', 'in_spesa', 'in_campo', 'archiviato')),
    revisione INTEGER NOT NULL DEFAULT 1 CHECK (revisione >= 1),
    client_request_id TEXT NULL,
    configurazione JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_cambusa_piani_date_range CHECK (data_fine >= data_inizio)
);

CREATE INDEX IF NOT EXISTS idx_cambusa_piani_group_updated
    ON public.cambusa_piani (group_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cambusa_piani_group_evento
    ON public.cambusa_piani (group_id, evento_id)
    WHERE evento_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cambusa_piani_group_dates
    ON public.cambusa_piani (group_id, data_inizio, data_fine);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cambusa_piani_idempotency
    ON public.cambusa_piani (group_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

-- 2. Autorizzazioni per piano (gestore vs solo_spesa)
CREATE TABLE IF NOT EXISTS public.cambusa_piano_autorizzazioni (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    piano_id UUID NOT NULL REFERENCES public.cambusa_piani(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    permesso TEXT NOT NULL CHECK (permesso IN ('gestore', 'solo_spesa')),
    granted_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_cambusa_piano_auth UNIQUE (piano_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_cambusa_auth_user_group
    ON public.cambusa_piano_autorizzazioni (user_id, group_id, piano_id);

-- 3. Vincoli alimentari riservati (separati da piano e da lista spesa condivisibile)
CREATE TABLE IF NOT EXISTS public.cambusa_vincoli_riservati (
    piano_id UUID PRIMARY KEY REFERENCES public.cambusa_piani(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    verifica_staff_stato TEXT NOT NULL DEFAULT 'da_verificare' CHECK (verifica_staff_stato IN ('da_verificare', 'confermata')),
    verifica_staff_at TIMESTAMPTZ NULL,
    verifica_staff_by UUID NULL REFERENCES auth.users(id),
    vincoli JSONB NOT NULL DEFAULT '[]'::jsonb,
    sovrapposizioni JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cambusa_vincoli_group
    ON public.cambusa_vincoli_riservati (group_id);

-- 4. Righe spesa ad alta frequenza (ID persistenti, conflitti per riga, idempotenza)
CREATE TABLE IF NOT EXISTS public.cambusa_spesa_righe (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    piano_id UUID NOT NULL REFERENCES public.cambusa_piani(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    chiave_riga TEXT NOT NULL,
    finestra_id TEXT NOT NULL,
    negozio_id TEXT NULL,
    reparto TEXT NOT NULL,
    ingrediente_id TEXT NULL,
    nome TEXT NOT NULL CHECK (char_length(trim(nome)) > 0),
    is_manuale BOOLEAN NOT NULL DEFAULT false,
    is_non_alimentare BOOLEAN NOT NULL DEFAULT false,
    unita TEXT NOT NULL,
    fabbisogno_lordo NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (fabbisogno_lordo >= 0),
    dispensa_allocata NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (dispensa_allocata >= 0),
    fabbisogno_netto NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (fabbisogno_netto >= 0),
    formato_contenuto NUMERIC(12,3) NULL CHECK (formato_contenuto IS NULL OR formato_contenuto > 0),
    formato_unita TEXT NULL,
    formato_label TEXT NULL,
    confezioni_richieste INTEGER NOT NULL DEFAULT 0 CHECK (confezioni_richieste >= 0),
    quantita_presa_confezioni INTEGER NOT NULL DEFAULT 0 CHECK (quantita_presa_confezioni >= 0),
    quantita_presa_unita NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantita_presa_unita >= 0),
    preso BOOLEAN NOT NULL DEFAULT false,
    stato_riga TEXT NOT NULL DEFAULT 'da_comprare' CHECK (
        stato_riga IN ('da_comprare', 'parziale', 'preso', 'gia_acquistato_avanza', 'serve_ancora', 'aggiunto')
    ),
    prezzo_unitario_centesimi INTEGER NULL CHECK (prezzo_unitario_centesimi IS NULL OR prezzo_unitario_centesimi >= 0),
    prezzo_origine TEXT NOT NULL DEFAULT 'mancante' CHECK (
        prezzo_origine IN ('inserito', 'storico_gruppo', 'stima_indicativa', 'mancante')
    ),
    prezzo_pagato_centesimi INTEGER NULL CHECK (prezzo_pagato_centesimi IS NULL OR prezzo_pagato_centesimi >= 0),
    requisiti_prodotto TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    verifica_etichetta_richiesta BOOLEAN NOT NULL DEFAULT false,
    verifica_etichetta_fatta BOOLEAN NOT NULL DEFAULT false,
    assegnato_a UUID NULL REFERENCES auth.users(id),
    destinazioni JSONB NOT NULL DEFAULT '[]'::jsonb,
    riga_revisione INTEGER NOT NULL DEFAULT 1 CHECK (riga_revisione >= 1),
    last_op_id TEXT NULL,
    updated_by UUID NULL REFERENCES auth.users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_cambusa_spesa_chiave UNIQUE (piano_id, chiave_riga)
);

CREATE INDEX IF NOT EXISTS idx_cambusa_spesa_piano_reparto
    ON public.cambusa_spesa_righe (piano_id, finestra_id, reparto);
CREATE INDEX IF NOT EXISTS idx_cambusa_spesa_group
    ON public.cambusa_spesa_righe (group_id, piano_id);

-- 5. Ricette personalizzate del gruppo
CREATE TABLE IF NOT EXISTS public.cambusa_ricette_gruppo (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL,
    created_by UUID NOT NULL REFERENCES auth.users(id),
    versione INTEGER NOT NULL DEFAULT 1 CHECK (versione >= 1),
    titolo TEXT NOT NULL CHECK (char_length(trim(titolo)) > 0),
    dati JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cambusa_ricette_gruppo_group
    ON public.cambusa_ricette_gruppo (group_id, titolo);

-- 6. Memoria ultimo prezzo pagato dal gruppo
CREATE TABLE IF NOT EXISTS public.cambusa_prezzi_gruppo (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL,
    ingrediente_id TEXT NOT NULL,
    negozio_label TEXT NOT NULL DEFAULT '',
    formato_contenuto NUMERIC(12,3) NOT NULL CHECK (formato_contenuto > 0),
    formato_unita TEXT NOT NULL,
    prezzo_centesimi INTEGER NOT NULL CHECK (prezzo_centesimi >= 0),
    updated_by UUID NULL REFERENCES auth.users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_cambusa_prezzi_gruppo UNIQUE (group_id, ingrediente_id, negozio_label, formato_contenuto, formato_unita)
);

CREATE INDEX IF NOT EXISTS idx_cambusa_prezzi_gruppo_group
    ON public.cambusa_prezzi_gruppo (group_id, ingrediente_id);

-- ----------------------------------------------------------------------------
-- Helper Authorization Functions (strict search_path + active canonical group)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_manage_cambusa_plan(p_piano_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.cambusa_piani p
        WHERE p.id = p_piano_id
          AND public.is_active_group_member(p.group_id)
          AND (
              p.created_by = auth.uid()
              OR EXISTS (
                  SELECT 1
                  FROM public.cambusa_piano_autorizzazioni a
                  WHERE a.piano_id = p.id
                    AND a.group_id = p.group_id
                    AND a.user_id = auth.uid()
                    AND a.permesso = 'gestore'
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_manage_cambusa_plan(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_cambusa_plan(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_access_cambusa_list(p_piano_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.cambusa_piani p
        WHERE p.id = p_piano_id
          AND public.is_active_group_member(p.group_id)
          AND (
              p.created_by = auth.uid()
              OR EXISTS (
                  SELECT 1
                  FROM public.cambusa_piano_autorizzazioni a
                  WHERE a.piano_id = p.id
                    AND a.group_id = p.group_id
                    AND a.user_id = auth.uid()
                    AND a.permesso IN ('gestore', 'solo_spesa')
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_cambusa_list(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_cambusa_list(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Integrity Triggers (No cross-group move, coherent parent/child/event group)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_cambusa_piani_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_ev_gid TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.group_id IS DISTINCT FROM OLD.group_id) THEN
        RAISE EXCEPTION 'Impossibile spostare un piano cambusa tra gruppi diversi.' USING ERRCODE = '42501';
    END IF;

    IF NEW.data_fine < NEW.data_inizio THEN
        RAISE EXCEPTION 'La data di fine non può precedere la data di inizio.' USING ERRCODE = '22023';
    END IF;

    IF NEW.evento_id IS NOT NULL THEN
        SELECT e.group_id INTO v_ev_gid
        FROM public.eventi_calendario e
        WHERE e.id = NEW.evento_id;

        IF v_ev_gid IS NULL OR TRIM(v_ev_gid) <> TRIM(NEW.group_id) THEN
            RAISE EXCEPTION 'Evento calendario non appartenente allo stesso gruppo del piano.' USING ERRCODE = '42501';
        END IF;
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_cambusa_piani_integrity() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_guard_cambusa_piani_integrity ON public.cambusa_piani;
CREATE TRIGGER trg_guard_cambusa_piani_integrity
    BEFORE INSERT OR UPDATE ON public.cambusa_piani
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_cambusa_piani_integrity();

CREATE OR REPLACE FUNCTION public.guard_cambusa_child_group_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_parent_gid TEXT;
    v_target_gid TEXT;
    v_target_status TEXT;
BEGIN
    SELECT p.group_id INTO v_parent_gid
    FROM public.cambusa_piani p
    WHERE p.id = NEW.piano_id;

    IF v_parent_gid IS NULL OR TRIM(NEW.group_id) <> TRIM(v_parent_gid) THEN
        RAISE EXCEPTION 'Coerenza gruppo padre-figlio violata su tabella cambusa.' USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE' AND (NEW.group_id IS DISTINCT FROM OLD.group_id OR NEW.piano_id IS DISTINCT FROM OLD.piano_id) THEN
        RAISE EXCEPTION 'Impossibile riassegnare una riga cambusa a un altro piano o gruppo.' USING ERRCODE = '42501';
    END IF;

    IF TG_TABLE_NAME = 'cambusa_piano_autorizzazioni' THEN
        SELECT u.group_id, u.membership_status INTO v_target_gid, v_target_status
        FROM public.users u
        WHERE u.id = NEW.user_id;

        IF v_target_status IS DISTINCT FROM 'attivo' OR TRIM(COALESCE(v_target_gid, '')) <> TRIM(v_parent_gid) THEN
            RAISE EXCEPTION 'Collaboratore non attivo o appartenente ad altro gruppo.' USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_cambusa_child_group_match() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_guard_cambusa_auth_group ON public.cambusa_piano_autorizzazioni;
CREATE TRIGGER trg_guard_cambusa_auth_group
    BEFORE INSERT OR UPDATE ON public.cambusa_piano_autorizzazioni
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_cambusa_child_group_match();

DROP TRIGGER IF EXISTS trg_guard_cambusa_vincoli_group ON public.cambusa_vincoli_riservati;
CREATE TRIGGER trg_guard_cambusa_vincoli_group
    BEFORE INSERT OR UPDATE ON public.cambusa_vincoli_riservati
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_cambusa_child_group_match();

DROP TRIGGER IF EXISTS trg_guard_cambusa_spesa_group ON public.cambusa_spesa_righe;
CREATE TRIGGER trg_guard_cambusa_spesa_group
    BEFORE INSERT OR UPDATE ON public.cambusa_spesa_righe
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_cambusa_child_group_match();

-- ----------------------------------------------------------------------------
-- Row Level Security (strict USING + WITH CHECK, fail-closed)
-- ----------------------------------------------------------------------------

-- cambusa_piani: ONLY creator or gestore of same active group
ALTER TABLE public.cambusa_piani ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_piani FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_piani TO authenticated;

DROP POLICY IF EXISTS "cambusa_piani_select" ON public.cambusa_piani;
DROP POLICY IF EXISTS "cambusa_piani_insert" ON public.cambusa_piani;
DROP POLICY IF EXISTS "cambusa_piani_update" ON public.cambusa_piani;
DROP POLICY IF EXISTS "cambusa_piani_delete" ON public.cambusa_piani;

CREATE POLICY "cambusa_piani_select"
ON public.cambusa_piani FOR SELECT TO authenticated
USING (public.can_manage_cambusa_plan(id));

CREATE POLICY "cambusa_piani_insert"
ON public.cambusa_piani FOR INSERT TO authenticated
WITH CHECK (
    public.is_active_group_member(group_id)
    AND created_by = auth.uid()
);

CREATE POLICY "cambusa_piani_update"
ON public.cambusa_piani FOR UPDATE TO authenticated
USING (public.can_manage_cambusa_plan(id))
WITH CHECK (
    public.is_active_group_member(group_id)
    AND public.can_manage_cambusa_plan(id)
);

CREATE POLICY "cambusa_piani_delete"
ON public.cambusa_piani FOR DELETE TO authenticated
USING (
    public.is_active_group_member(group_id)
    AND (created_by = auth.uid() OR public.is_group_admin(group_id))
);

-- cambusa_piano_autorizzazioni: gestori/creatore manage; target user can read own row
ALTER TABLE public.cambusa_piano_autorizzazioni ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_piano_autorizzazioni FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_piano_autorizzazioni TO authenticated;

DROP POLICY IF EXISTS "cambusa_auth_select" ON public.cambusa_piano_autorizzazioni;
DROP POLICY IF EXISTS "cambusa_auth_write" ON public.cambusa_piano_autorizzazioni;

CREATE POLICY "cambusa_auth_select"
ON public.cambusa_piano_autorizzazioni FOR SELECT TO authenticated
USING (
    public.is_active_group_member(group_id)
    AND (user_id = auth.uid() OR public.can_manage_cambusa_plan(piano_id))
);

CREATE POLICY "cambusa_auth_write"
ON public.cambusa_piano_autorizzazioni FOR ALL TO authenticated
USING (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id))
WITH CHECK (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id));

-- cambusa_vincoli_riservati: STRICTLY creator/gestore only (NEVER solo_spesa!)
ALTER TABLE public.cambusa_vincoli_riservati ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_vincoli_riservati FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_vincoli_riservati TO authenticated;

DROP POLICY IF EXISTS "cambusa_vincoli_gestori_all" ON public.cambusa_vincoli_riservati;

CREATE POLICY "cambusa_vincoli_gestori_all"
ON public.cambusa_vincoli_riservati FOR ALL TO authenticated
USING (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id))
WITH CHECK (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id));

-- cambusa_spesa_righe: gestore full CRUD; solo_spesa SELECT & operational UPDATE
ALTER TABLE public.cambusa_spesa_righe ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_spesa_righe FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_spesa_righe TO authenticated;

DROP POLICY IF EXISTS "cambusa_spesa_select" ON public.cambusa_spesa_righe;
DROP POLICY IF EXISTS "cambusa_spesa_insert" ON public.cambusa_spesa_righe;
DROP POLICY IF EXISTS "cambusa_spesa_update" ON public.cambusa_spesa_righe;
DROP POLICY IF EXISTS "cambusa_spesa_delete" ON public.cambusa_spesa_righe;

CREATE POLICY "cambusa_spesa_select"
ON public.cambusa_spesa_righe FOR SELECT TO authenticated
USING (public.is_active_group_member(group_id) AND public.can_access_cambusa_list(piano_id));

CREATE POLICY "cambusa_spesa_insert"
ON public.cambusa_spesa_righe FOR INSERT TO authenticated
WITH CHECK (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id));

CREATE POLICY "cambusa_spesa_update"
ON public.cambusa_spesa_righe FOR UPDATE TO authenticated
USING (public.is_active_group_member(group_id) AND public.can_access_cambusa_list(piano_id))
WITH CHECK (public.is_active_group_member(group_id) AND public.can_access_cambusa_list(piano_id));

CREATE POLICY "cambusa_spesa_delete"
ON public.cambusa_spesa_righe FOR DELETE TO authenticated
USING (public.is_active_group_member(group_id) AND public.can_manage_cambusa_plan(piano_id));

-- cambusa_ricette_gruppo & cambusa_prezzi_gruppo: active group members
ALTER TABLE public.cambusa_ricette_gruppo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_ricette_gruppo FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_ricette_gruppo TO authenticated;

DROP POLICY IF EXISTS "cambusa_ricette_active_group_all" ON public.cambusa_ricette_gruppo;
CREATE POLICY "cambusa_ricette_active_group_all"
ON public.cambusa_ricette_gruppo FOR ALL TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

ALTER TABLE public.cambusa_prezzi_gruppo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cambusa_prezzi_gruppo FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cambusa_prezzi_gruppo TO authenticated;

DROP POLICY IF EXISTS "cambusa_prezzi_active_group_all" ON public.cambusa_prezzi_gruppo;
CREATE POLICY "cambusa_prezzi_active_group_all"
ON public.cambusa_prezzi_gruppo FOR ALL TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- ----------------------------------------------------------------------------
-- RPCs: Safe Shopping Summary (for solo_spesa) + Idempotent Row Checkoff Sync
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_cambusa_accessible_summaries()
RETURNS TABLE (
    id UUID,
    group_id TEXT,
    created_by UUID,
    evento_id UUID,
    titolo TEXT,
    branca TEXT,
    attivita_tipo TEXT,
    data_inizio DATE,
    data_fine DATE,
    stato TEXT,
    revisione INTEGER,
    finestre_spesa JSONB,
    negozi JSONB,
    caller_permesso TEXT,
    updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT
        p.id,
        p.group_id,
        p.created_by,
        p.evento_id,
        p.titolo,
        p.branca,
        p.attivita_tipo,
        p.data_inizio,
        p.data_fine,
        p.stato,
        p.revisione,
        COALESCE(p.configurazione->'finestreSpesa', '[]'::jsonb) AS finestre_spesa,
        COALESCE(p.configurazione->'negozi', '[]'::jsonb) AS negozi,
        CASE
            WHEN p.created_by = auth.uid() THEN 'creatore'
            ELSE COALESCE((
                SELECT a.permesso
                FROM public.cambusa_piano_autorizzazioni a
                WHERE a.piano_id = p.id AND a.user_id = auth.uid()
                LIMIT 1
            ), 'nessuno')
        END AS caller_permesso,
        p.updated_at
    FROM public.cambusa_piani p
    WHERE public.can_access_cambusa_list(p.id)
    ORDER BY p.data_inizio ASC, p.updated_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_cambusa_accessible_summaries() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cambusa_accessible_summaries() TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_cambusa_spesa_checkoff(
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
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_row public.cambusa_spesa_righe%ROWTYPE;
    v_next_status TEXT;
BEGIN
    SELECT * INTO v_row
    FROM public.cambusa_spesa_righe
    WHERE id = p_riga_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    IF NOT (public.is_active_group_member(v_row.group_id) AND public.can_access_cambusa_list(v_row.piano_id)) THEN
        RAISE EXCEPTION 'Accesso negato alla lista spesa.' USING ERRCODE = '42501';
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
        updated_by = auth.uid(),
        updated_at = now()
    WHERE id = p_riga_id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object('status', 'ok', 'row', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.sync_cambusa_spesa_checkoff(UUID, INTEGER, TEXT, BOOLEAN, INTEGER, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_cambusa_spesa_checkoff(UUID, INTEGER, TEXT, BOOLEAN, INTEGER, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT) TO authenticated;
