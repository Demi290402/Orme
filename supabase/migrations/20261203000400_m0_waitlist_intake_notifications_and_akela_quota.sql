-- ============================================================================
-- M0 Migration 04: Separate Public Waitlist Intake (Active Window, Validation,
--                  Generic Anti-Enumeration Response), Idempotent/Rate-Limited
--                  Notifications, and Atomic Akela Quota
-- ============================================================================

-- 1. Active enrollment window on impostazioni_iscrizione
ALTER TABLE public.impostazioni_iscrizione
    ADD COLUMN IF NOT EXISTS is_open BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS open_from TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS open_until TIMESTAMPTZ;

-- Rate limit log for anonymous waitlist intake (no PII stored, only salted hash)
CREATE TABLE IF NOT EXISTS public.waitlist_intake_rate_limit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL,
    submission_fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_waitlist_intake_rl
    ON public.waitlist_intake_rate_limit (group_id, submission_fingerprint, created_at DESC);

ALTER TABLE public.waitlist_intake_rate_limit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waitlist_intake_rate_limit FROM PUBLIC, anon, authenticated;

-- 2. Separate Public Waitlist Intake RPC
--    • No anonymous SELECT on lista_attesa (zero dedup oracle!)
--    • Structured validation & active-window enforcement
--    • Optional fields left NULL (never filled with invented data)
--    • Generic identical response whether new or duplicate
--    • Minimal PII in internal notification (NO minor name, NO parent phone!)
CREATE OR REPLACE FUNCTION public.submit_public_waitlist_entry(
    p_group_id TEXT,
    p_nome_genitore TEXT,
    p_telefono_genitore TEXT,
    p_nome_ragazzo TEXT,
    p_cognome_ragazzo TEXT,
    p_data_nascita DATE,
    p_classe TEXT DEFAULT NULL,
    p_note TEXT DEFAULT NULL,
    p_client_fingerprint TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_gid TEXT := TRIM(COALESCE(p_group_id, ''));
    v_group_exists BOOLEAN := false;
    v_settings RECORD;
    v_genitore TEXT := TRIM(COALESCE(p_nome_genitore, ''));
    v_tel TEXT := TRIM(COALESCE(p_telefono_genitore, ''));
    v_nome TEXT := TRIM(COALESCE(p_nome_ragazzo, ''));
    v_cognome TEXT := TRIM(COALESCE(p_cognome_ragazzo, ''));
    v_classe TEXT := NULLIF(TRIM(COALESCE(p_classe, '')), '');
    v_note TEXT := NULLIF(TRIM(COALESCE(p_note, '')), '');
    v_fp TEXT;
    v_recent_count INTEGER;
    v_is_duplicate BOOLEAN := false;
    v_generic_ok CONSTANT JSONB := jsonb_build_object(
        'accepted', true,
        'message', 'Richiesta ricevuta correttamente. La Comunità Capi ti ricontatterà nei tempi previsti.'
    );
BEGIN
    -- Validate canonical group exists
    SELECT EXISTS (
        SELECT 1 FROM public.gruppi_scout WHERE id::TEXT = v_gid
    ) INTO v_group_exists;

    IF NOT v_group_exists THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Modulo iscrizione non disponibile.');
    END IF;

    -- Validate enrollment window is open
    SELECT is_open, open_from, open_until INTO v_settings
    FROM public.impostazioni_iscrizione
    WHERE group_id = v_gid
    LIMIT 1;

    IF FOUND THEN
        IF COALESCE(v_settings.is_open, true) = false
           OR (v_settings.open_from IS NOT NULL AND now() < v_settings.open_from)
           OR (v_settings.open_until IS NOT NULL AND now() > v_settings.open_until) THEN
            RETURN jsonb_build_object('accepted', false, 'error', 'Le iscrizioni per questo gruppo sono attualmente chiuse.');
        END IF;
    END IF;

    -- Structured validation (no invented optional values)
    IF length(v_genitore) < 2 OR length(v_genitore) > 120
       OR length(v_nome) < 2 OR length(v_nome) > 80
       OR length(v_cognome) < 2 OR length(v_cognome) > 80 THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Verifica i campi anagrafici obbligatori.');
    END IF;

    IF v_tel !~ '^[+0-9 ()\-]{7,25}$' THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Numero di telefono non valido.');
    END IF;

    IF p_data_nascita IS NULL
       OR p_data_nascita > CURRENT_DATE - INTERVAL '4 years'
       OR p_data_nascita < CURRENT_DATE - INTERVAL '25 years' THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Data di nascita non valida.');
    END IF;

    IF v_classe IS NOT NULL AND length(v_classe) > 60 THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Classe scolastica non valida.');
    END IF;

    IF v_note IS NOT NULL AND length(v_note) > 2000 THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Le note superano la lunghezza massima consentita.');
    END IF;

    -- Rate limit (max 5 submissions per hour per group+fingerprint)
    v_fp := encode(digest(
        v_gid || ':' || COALESCE(NULLIF(TRIM(p_client_fingerprint), ''), lower(v_tel)),
        'sha256'
    ), 'hex');

    SELECT COUNT(*) INTO v_recent_count
    FROM public.waitlist_intake_rate_limit
    WHERE group_id = v_gid
      AND submission_fingerprint = v_fp
      AND created_at > now() - INTERVAL '1 hour';

    IF v_recent_count >= 5 THEN
        RETURN jsonb_build_object('accepted', false, 'error', 'Troppe richieste ravvicinate. Riprova più tardi.');
    END IF;

    INSERT INTO public.waitlist_intake_rate_limit (group_id, submission_fingerprint)
    VALUES (v_gid, v_fp);

    -- Server-side deduplication (caller NEVER learns whether it was a duplicate!)
    SELECT EXISTS (
        SELECT 1
        FROM public.lista_attesa la
        WHERE la.group_id = v_gid
          AND LOWER(TRIM(la.nome_ragazzo)) = LOWER(v_nome)
          AND LOWER(TRIM(la.cognome_ragazzo)) = LOWER(v_cognome)
          AND la.data_nascita = p_data_nascita
    ) INTO v_is_duplicate;

    IF v_is_duplicate THEN
        RETURN v_generic_ok;
    END IF;

    INSERT INTO public.lista_attesa (
        group_id, nome_genitore, telefono_genitore, nome_ragazzo, cognome_ragazzo,
        data_nascita, classe, data_iscrizione, note, stato
    ) VALUES (
        v_gid, v_genitore, v_tel, v_nome, v_cognome,
        p_data_nascita, v_classe, CURRENT_DATE, v_note, 'In Attesa'
    );

    -- Minimized in-app notification to active group leaders (ZERO minor PII in notification!)
    INSERT INTO public.notifications (user_id, group_id, type, title, body, data, is_read)
    SELECT
        u.id,
        v_gid,
        'lista_attesa',
        'Nuova richiesta in Lista d''Attesa',
        'È arrivata una nuova richiesta dal modulo pubblico. Accedi alla Lista d''Attesa su Orme per consultarla.',
        jsonb_build_object('source', 'public_intake'),
        false
    FROM public.users u
    LEFT JOIN public.membri m
        ON m.user_id = u.id AND m.group_id = v_gid AND m.attivo = false
    WHERE TRIM(COALESCE(u.group_id, '')) = v_gid
      AND u.membership_status = 'attivo'
      AND m.id IS NULL
      AND COALESCE(u.notification_preferences->>'lista_attesa', 'disattivo') IN ('in_app', 'entrambe');

    RETURN v_generic_ok;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_waitlist_entry(TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_waitlist_entry(TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 3. Idempotency & Rate-Limit Log for Notifications / Emails
CREATE TABLE IF NOT EXISTS public.notification_dispatch_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT NOT NULL UNIQUE,
    group_id TEXT NOT NULL,
    actor_id UUID NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
    notification_type TEXT NOT NULL,
    recipient_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notif_dispatch_actor_time
    ON public.notification_dispatch_log (actor_id, channel, created_at DESC);

ALTER TABLE public.notification_dispatch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_dispatch_log FROM PUBLIC, anon, authenticated;

-- Server-authorized, idempotent, rate-limited in-app notification dispatcher
CREATE OR REPLACE FUNCTION public.dispatch_group_in_app_notification(
    p_category TEXT,
    p_type TEXT,
    p_title TEXT,
    p_body TEXT,
    p_data JSONB DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL,
    p_exclude_self BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_gid TEXT := public.current_active_group_id();
    v_key TEXT := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), gen_random_uuid()::TEXT);
    v_recent INTEGER;
    v_inserted INTEGER := 0;
BEGIN
    IF v_uid IS NULL OR v_gid IS NULL THEN
        RAISE EXCEPTION 'Solo i membri attivi possono inviare notifiche di gruppo.' USING ERRCODE = '42501';
    END IF;

    IF p_category NOT IN ('verbali', 'lista_attesa', 'richiesta_accesso', 'aggiornamento_luoghi') THEN
        RAISE EXCEPTION 'Categoria notifica non valida.' USING ERRCODE = '22023';
    END IF;

    -- Rate limit: max 20 group dispatches per hour per actor
    SELECT COUNT(*) INTO v_recent
    FROM public.notification_dispatch_log
    WHERE actor_id = v_uid
      AND channel = 'in_app'
      AND created_at > now() - INTERVAL '1 hour';

    IF v_recent >= 20 THEN
        RETURN jsonb_build_object('dispatched', false, 'rate_limited', true, 'count', 0);
    END IF;

    -- Idempotency check
    INSERT INTO public.notification_dispatch_log (
        idempotency_key, group_id, actor_id, channel, notification_type
    ) VALUES (
        'inapp:' || v_gid || ':' || v_key, v_gid, v_uid, 'in_app', p_type
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('dispatched', false, 'duplicate', true, 'count', 0);
    END IF;

    INSERT INTO public.notifications (user_id, group_id, type, title, body, data, is_read)
    SELECT
        u.id,
        v_gid,
        p_type,
        LEFT(TRIM(p_title), 160),
        LEFT(TRIM(p_body), 500),
        p_data,
        false
    FROM public.users u
    LEFT JOIN public.membri m
        ON m.user_id = u.id AND m.group_id = v_gid AND m.attivo = false
    WHERE TRIM(COALESCE(u.group_id, '')) = v_gid
      AND u.membership_status = 'attivo'
      AND m.id IS NULL
      AND (NOT p_exclude_self OR u.id <> v_uid)
      AND COALESCE(
          u.notification_preferences->>p_category,
          CASE WHEN p_category IN ('verbali', 'richiesta_accesso') THEN 'entrambe' ELSE 'disattivo' END
      ) IN ('in_app', 'entrambe');

    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    UPDATE public.notification_dispatch_log
    SET recipient_count = v_inserted
    WHERE idempotency_key = 'inapp:' || v_gid || ':' || v_key;

    RETURN jsonb_build_object('dispatched', true, 'count', v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_group_in_app_notification(TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispatch_group_in_app_notification(TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, BOOLEAN) TO authenticated;

-- 4. Atomic Server-Side Quota for Akela AI (zero TOCTOU race condition)
CREATE OR REPLACE FUNCTION public.consume_akela_quota(p_user_id UUID, p_max_daily INTEGER DEFAULT 25)
RETURNS TABLE (allowed BOOLEAN, current_count INTEGER, remaining INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_today DATE := (now() AT TIME ZONE 'UTC')::DATE;
    v_count INTEGER;
BEGIN
    IF p_user_id IS NULL THEN
        RETURN QUERY SELECT false, 0, 0;
        RETURN;
    END IF;

    -- Atomic conditional upsert: increments ONLY when request_count < p_max_daily
    INSERT INTO public.akela_usage (user_id, usage_date, request_count, last_request_at)
    VALUES (p_user_id::TEXT, v_today, 1, now())
    ON CONFLICT (user_id, usage_date) DO UPDATE
        SET request_count = public.akela_usage.request_count + 1,
            last_request_at = now()
        WHERE public.akela_usage.request_count < p_max_daily
    RETURNING public.akela_usage.request_count INTO v_count;

    IF v_count IS NOT NULL THEN
        RETURN QUERY SELECT true, v_count, GREATEST(0, p_max_daily - v_count);
    ELSE
        SELECT request_count INTO v_count
        FROM public.akela_usage
        WHERE user_id = p_user_id::TEXT AND usage_date = v_today;
        RETURN QUERY SELECT false, COALESCE(v_count, p_max_daily), 0;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_akela_quota(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_akela_quota(UUID, INTEGER) TO service_role;
