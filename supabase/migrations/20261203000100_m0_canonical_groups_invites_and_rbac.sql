-- ============================================================================
-- M0 Migration 01: Canonical Group Identity, Directory/Invite Separation,
--                  Server-Side Membership & RBAC Hardening
-- Repeatable / idempotent for local & staging environments.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Canonical group & membership verification helpers
--    Explicit search_path, minimal privilege surface, active membership enforced.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_canonical_group_id(p_raw_group_id TEXT, p_group_name TEXT DEFAULT NULL, p_scout_zone TEXT DEFAULT NULL, p_region TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_id INTEGER;
BEGIN
    IF p_raw_group_id IS NOT NULL AND TRIM(p_raw_group_id) ~ '^[0-9]+$' THEN
        SELECT g.id INTO v_id
        FROM public.gruppi_scout g
        WHERE g.id = TRIM(p_raw_group_id)::INTEGER;
        IF v_id IS NOT NULL THEN
            RETURN v_id::TEXT;
        END IF;
    END IF;

    -- Disambiguate legacy name-based reference ONLY with full (region, scout_zone, group_name)
    IF p_group_name IS NOT NULL AND TRIM(p_group_name) <> ''
       AND p_scout_zone IS NOT NULL AND TRIM(p_scout_zone) <> ''
       AND p_region IS NOT NULL AND TRIM(p_region) <> '' THEN
        SELECT g.id INTO v_id
        FROM public.gruppi_scout g
        WHERE UPPER(TRIM(g.group_name)) = UPPER(TRIM(p_group_name))
          AND UPPER(TRIM(g.scout_zone)) = UPPER(TRIM(p_scout_zone))
          AND UPPER(TRIM(g.region)) = UPPER(TRIM(p_region))
        LIMIT 1;
        IF v_id IS NOT NULL THEN
            RETURN v_id::TEXT;
        END IF;
    END IF;

    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_canonical_group_id(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_canonical_group_id(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_active_group_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT NULLIF(TRIM(u.group_id), '')
    FROM public.users u
    INNER JOIN public.gruppi_scout g
        ON TRIM(u.group_id) ~ '^[0-9]+$'
       AND g.id = TRIM(u.group_id)::INTEGER
    WHERE u.id = auth.uid()
      AND u.membership_status = 'attivo'
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_active_group_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_active_group_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_coca_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT public.current_active_group_id() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.is_active_coca_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_coca_member() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_group_member(p_group_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT p_group_id IS NOT NULL
       AND NULLIF(TRIM(p_group_id), '') IS NOT NULL
       AND public.current_active_group_id() = TRIM(p_group_id);
$$;

REVOKE ALL ON FUNCTION public.is_active_group_member(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_group_member(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_group_admin(p_group_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.users u
        INNER JOIN public.gruppi_scout g
            ON TRIM(u.group_id) ~ '^[0-9]+$'
           AND g.id = TRIM(u.group_id)::INTEGER
        WHERE u.id = auth.uid()
          AND u.membership_status = 'attivo'
          AND u.group_role = 'capo_gruppo'
          AND p_group_id IS NOT NULL
          AND TRIM(u.group_id) = TRIM(p_group_id)
    );
$$;

REVOKE ALL ON FUNCTION public.is_group_admin(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_group_admin(TEXT) TO authenticated, service_role;

-- Update legacy helper functions with explicit search_path & active-only canonical semantics
CREATE OR REPLACE FUNCTION public.get_auth_user_group_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT public.current_active_group_id();
$$;

REVOKE ALL ON FUNCTION public.get_auth_user_group_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_auth_user_group_id() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_auth_user_group_name()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT g.group_name
    FROM public.gruppi_scout g
    WHERE g.id::TEXT = public.current_active_group_id()
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_auth_user_group_name() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_auth_user_group_name() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Separate Public Group Directory from Secret Invite Codes
--    NEVER expose join_code to anon or unprivileged authenticated users.
-- ----------------------------------------------------------------------------

ALTER TABLE public.gruppi_scout ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read gruppi_scout" ON public.gruppi_scout;
DROP POLICY IF EXISTS "Authenticated can insert gruppi_scout" ON public.gruppi_scout;
DROP POLICY IF EXISTS "Public directory read gruppi_scout" ON public.gruppi_scout;

CREATE POLICY "Public directory read gruppi_scout"
ON public.gruppi_scout
FOR SELECT
TO anon, authenticated
USING (true);

-- Column-level restriction: revoke full SELECT and grant ONLY public directory columns
REVOKE ALL ON public.gruppi_scout FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, region, scout_zone, group_name, created_at) ON public.gruppi_scout TO anon, authenticated;

-- Dedicated public view with zero invite secrets
CREATE OR REPLACE VIEW public.gruppi_scout_public
WITH (security_invoker = true) AS
SELECT id, region, scout_zone, group_name, created_at
FROM public.gruppi_scout;

REVOKE ALL ON public.gruppi_scout_public FROM PUBLIC;
GRANT SELECT ON public.gruppi_scout_public TO anon, authenticated;

-- Disable legacy anon/public PIN oracle
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'verify_group_pin' AND pronamespace = 'public'::regnamespace) THEN
        REVOKE ALL ON FUNCTION public.verify_group_pin(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
        DROP FUNCTION public.verify_group_pin(TEXT, TEXT);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Server-Managed Group Invites (Expiration, Rotation, Usage Limits, Rate Limit)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    code_hint TEXT NOT NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 10 CHECK (max_uses > 0 AND max_uses <= 100),
    uses_count INTEGER NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
    revoked_at TIMESTAMPTZ,
    rotated_from UUID REFERENCES public.group_invites(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_group_invites_group_active
    ON public.group_invites (group_id, expires_at)
    WHERE revoked_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_invites_active_hash
    ON public.group_invites (group_id, code_hash)
    WHERE revoked_at IS NULL;

ALTER TABLE public.group_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_invites FROM PUBLIC, anon, authenticated;

-- Attempts log for brute-force protection
CREATE TABLE IF NOT EXISTS public.group_invite_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    group_id TEXT,
    succeeded BOOLEAN NOT NULL DEFAULT false,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_group_invite_attempts_user_time
    ON public.group_invite_attempts (user_id, attempted_at DESC);

ALTER TABLE public.group_invite_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_invite_attempts FROM PUBLIC, anon, authenticated;

-- Generate / rotate invite code (capo_gruppo ONLY). Plaintext returned ONCE.
CREATE OR REPLACE FUNCTION public.create_group_invite(
    p_group_id TEXT,
    p_ttl_hours INTEGER DEFAULT 168,
    p_max_uses INTEGER DEFAULT 10,
    p_rotate_existing BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_gid TEXT := TRIM(p_group_id);
    v_ttl INTEGER := LEAST(GREATEST(COALESCE(p_ttl_hours, 168), 1), 720); -- 1h..30d
    v_max INTEGER := LEAST(GREATEST(COALESCE(p_max_uses, 10), 1), 50);
    v_raw_code TEXT;
    v_hash TEXT;
    v_prev_id UUID;
    v_new_id UUID;
    v_expires TIMESTAMPTZ := now() + make_interval(hours => v_ttl);
BEGIN
    IF NOT public.is_group_admin(v_gid) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    -- CSPRNG 10-character uppercase hex code (40 bits entropy)
    v_raw_code := UPPER(encode(gen_random_bytes(5), 'hex'));
    v_hash := encode(digest(v_raw_code, 'sha256'), 'hex');

    IF p_rotate_existing THEN
        SELECT id INTO v_prev_id
        FROM public.group_invites
        WHERE group_id = v_gid AND revoked_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1;

        UPDATE public.group_invites
        SET revoked_at = now()
        WHERE group_id = v_gid AND revoked_at IS NULL;
    END IF;

    INSERT INTO public.group_invites (
        group_id, code_hash, code_hint, created_by, expires_at, max_uses, rotated_from
    ) VALUES (
        v_gid, v_hash, '••••' || RIGHT(v_raw_code, 2), auth.uid(), v_expires, v_max, v_prev_id
    )
    RETURNING id INTO v_new_id;

    -- Scrub legacy plaintext join_code on gruppi_scout once rotated
    UPDATE public.gruppi_scout
    SET join_code = NULL
    WHERE id::TEXT = v_gid;

    RETURN jsonb_build_object(
        'id', v_new_id,
        'code', v_raw_code,
        'code_hint', '••••' || RIGHT(v_raw_code, 2),
        'expires_at', v_expires,
        'max_uses', v_max,
        'uses_count', 0
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_group_invite(TEXT, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_group_invite(TEXT, INTEGER, INTEGER, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_group_invite(p_invite_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_gid TEXT;
BEGIN
    SELECT group_id INTO v_gid FROM public.group_invites WHERE id = p_invite_id;
    IF v_gid IS NULL OR NOT public.is_group_admin(v_gid) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    UPDATE public.group_invites
    SET revoked_at = now()
    WHERE id = p_invite_id AND revoked_at IS NULL;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_group_invite(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_group_invite(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_group_invites(p_group_id TEXT)
RETURNS TABLE (
    id UUID,
    group_id TEXT,
    code_hint TEXT,
    created_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    max_uses INTEGER,
    uses_count INTEGER,
    revoked_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT public.is_group_admin(TRIM(p_group_id)) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT gi.id, gi.group_id, gi.code_hint, gi.created_at, gi.expires_at, gi.max_uses, gi.uses_count, gi.revoked_at
    FROM public.group_invites gi
    WHERE gi.group_id = TRIM(p_group_id)
    ORDER BY gi.created_at DESC
    LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION public.list_group_invites(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_group_invites(TEXT) TO authenticated;

-- Backward-compatible wrapper for regenerate_group_pin (admin only, delegates to create_group_invite)
CREATE OR REPLACE FUNCTION public.regenerate_group_pin(target_group_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_res JSONB;
BEGIN
    v_res := public.create_group_invite(target_group_id, 168, 10, true);
    RETURN jsonb_build_object(
        'pin', v_res->>'code',
        'code_hint', v_res->>'code_hint',
        'expires_at', v_res->>'expires_at',
        'max_uses', (v_res->>'max_uses')::INTEGER
    );
END;
$$;

REVOKE ALL ON FUNCTION public.regenerate_group_pin(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.regenerate_group_pin(TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Protect public.users Privileged Columns (Profile vs Roles/Membership)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_users_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    -- Allow trusted server-side RPCs or service_role
    IF current_setting('app.allow_privileged_user_update', true) = 'on'
       OR current_user IN ('postgres', 'service_role')
       OR auth.role() = 'service_role' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        -- Force safe defaults for direct client signup inserts
        NEW.membership_status := CASE WHEN NULLIF(TRIM(COALESCE(NEW.group_id, '')), '') IS NULL THEN NULL ELSE 'in_attesa' END;
        NEW.group_role := CASE WHEN NULLIF(TRIM(COALESCE(NEW.group_id, '')), '') IS NULL THEN NULL ELSE 'capo' END;
        NEW.has_valid_pin := false;
        NEW.coca_approvals := ARRAY[]::TEXT[];
        NEW.points := 0;
        NEW.level := 1;
        NEW.badges := ARRAY[]::TEXT[];
        NEW.group_points := '{}'::JSONB;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF (NEW.group_id IS DISTINCT FROM OLD.group_id)
           OR (NEW.group_name IS DISTINCT FROM OLD.group_name)
           OR (NEW.membership_status IS DISTINCT FROM OLD.membership_status)
           OR (NEW.group_role IS DISTINCT FROM OLD.group_role)
           OR (NEW.has_valid_pin IS DISTINCT FROM OLD.has_valid_pin)
           OR (NEW.coca_approvals IS DISTINCT FROM OLD.coca_approvals) THEN
            RAISE EXCEPTION 'Modifica diretta di stato membership, ruolo o gruppo non consentita.' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_users_privileged_columns() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_guard_users_privileged_columns ON public.users;
CREATE TRIGGER trg_guard_users_privileged_columns
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_users_privileged_columns();

-- Strict RLS on public.users
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own and group profiles" ON public.users;
DROP POLICY IF EXISTS "Users can view same group" ON public.users;
DROP POLICY IF EXISTS "Users can update own profile" ON public.users;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.users;
DROP POLICY IF EXISTS "Users can delete own profile" ON public.users;
DROP POLICY IF EXISTS "users_select_self_or_active_group" ON public.users;
DROP POLICY IF EXISTS "users_insert_self" ON public.users;
DROP POLICY IF EXISTS "users_update_self" ON public.users;
DROP POLICY IF EXISTS "users_delete_self" ON public.users;

CREATE POLICY "users_select_self_or_active_group"
ON public.users
FOR SELECT
TO authenticated
USING (
    auth.uid() = id
    OR (
        public.is_active_coca_member()
        AND TRIM(COALESCE(group_id, '')) = public.current_active_group_id()
    )
);

CREATE POLICY "users_insert_self"
ON public.users
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = id);

CREATE POLICY "users_update_self"
ON public.users
FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

CREATE POLICY "users_delete_self"
ON public.users
FOR DELETE
TO authenticated
USING (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 5. Hardened Governance RPCs (Canonical Group + Active Membership + Admin Check)
-- ----------------------------------------------------------------------------

-- Redeem invite code for caller's pending/exited membership (rate-limited, atomic uses_count)
CREATE OR REPLACE FUNCTION public.redeem_group_invite(p_code TEXT, p_target_group_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user RECORD;
    v_gid TEXT;
    v_clean_code TEXT := UPPER(TRIM(COALESCE(p_code, '')));
    v_hash TEXT;
    v_recent_fails INTEGER;
    v_invite RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autenticazione richiesta.' USING ERRCODE = '42501';
    END IF;

    SELECT COUNT(*) INTO v_recent_fails
    FROM public.group_invite_attempts
    WHERE user_id = v_uid
      AND succeeded = false
      AND attempted_at > now() - INTERVAL '15 minutes';

    IF v_recent_fails >= 5 THEN
        RETURN jsonb_build_object('success', false, 'message', 'Troppi tentativi falliti. Riprova tra 15 minuti.');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = v_uid;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Profilo utente non trovato.');
    END IF;

    v_gid := COALESCE(NULLIF(TRIM(p_target_group_id), ''), NULLIF(TRIM(v_user.group_id), ''));
    IF v_gid IS NULL OR v_clean_code = '' THEN
        INSERT INTO public.group_invite_attempts (user_id, group_id, succeeded) VALUES (v_uid, v_gid, false);
        RETURN jsonb_build_object('success', false, 'message', 'Codice invito non valido o scaduto.');
    END IF;

    v_hash := encode(digest(v_clean_code, 'sha256'), 'hex');

    SELECT * INTO v_invite
    FROM public.group_invites
    WHERE group_id = v_gid
      AND code_hash = v_hash
      AND revoked_at IS NULL
      AND expires_at > now()
      AND uses_count < max_uses
    FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO public.group_invite_attempts (user_id, group_id, succeeded) VALUES (v_uid, v_gid, false);
        RETURN jsonb_build_object('success', false, 'message', 'Codice invito non valido, scaduto o esaurito.');
    END IF;

    UPDATE public.group_invites
    SET uses_count = uses_count + 1
    WHERE id = v_invite.id;

    INSERT INTO public.group_invite_attempts (user_id, group_id, succeeded) VALUES (v_uid, v_gid, true);

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users u
    SET group_id = g.id::TEXT,
        group_name = g.group_name,
        scout_zone = g.scout_zone,
        region = g.region,
        membership_status = 'attivo',
        has_valid_pin = true,
        group_role = COALESCE(NULLIF(u.group_role, ''), 'capo')
    FROM public.gruppi_scout g
    WHERE u.id = v_uid
      AND g.id::TEXT = v_gid;

    RETURN jsonb_build_object('success', true, 'membership_status', 'attivo');
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_group_invite(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_group_invite(TEXT, TEXT) TO authenticated;

-- Backward-compatible alias submit_my_group_pin -> redeem_group_invite
CREATE OR REPLACE FUNCTION public.submit_my_group_pin(pin_input TEXT)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT public.redeem_group_invite(pin_input, NULL);
$$;

REVOKE ALL ON FUNCTION public.submit_my_group_pin(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_my_group_pin(TEXT) TO authenticated;

-- Safe atomic group creation + founder elevation ONLY when group has 0 existing members
CREATE OR REPLACE FUNCTION public.create_scout_group_and_join(
    p_region TEXT,
    p_scout_zone TEXT,
    p_group_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_group RECORD;
    v_existing_members INTEGER;
    v_is_founder BOOLEAN := false;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autenticazione richiesta.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.gruppi_scout (region, scout_zone, group_name)
    VALUES (TRIM(p_region), TRIM(p_scout_zone), TRIM(p_group_name))
    ON CONFLICT (region, scout_zone, group_name) DO NOTHING;

    SELECT id, region, scout_zone, group_name INTO v_group
    FROM public.gruppi_scout
    WHERE region = TRIM(p_region) AND scout_zone = TRIM(p_scout_zone) AND group_name = TRIM(p_group_name)
    LIMIT 1;

    SELECT COUNT(*) INTO v_existing_members
    FROM public.users
    WHERE TRIM(COALESCE(group_id, '')) = v_group.id::TEXT
      AND membership_status = 'attivo'
      AND id <> v_uid;

    v_is_founder := (v_existing_members = 0);

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET region = v_group.region,
        scout_zone = v_group.scout_zone,
        group_name = v_group.group_name,
        group_id = v_group.id::TEXT,
        membership_status = CASE WHEN v_is_founder THEN 'attivo' ELSE 'in_attesa' END,
        group_role = CASE WHEN v_is_founder THEN 'capo_gruppo' ELSE 'capo' END,
        has_valid_pin = v_is_founder,
        coca_approvals = ARRAY[]::TEXT[]
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'group_id', v_group.id::TEXT,
        'group_name', v_group.group_name,
        'membership_status', CASE WHEN v_is_founder THEN 'attivo' ELSE 'in_attesa' END,
        'group_role', CASE WHEN v_is_founder THEN 'capo_gruppo' ELSE 'capo' END,
        'is_founder', v_is_founder
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_scout_group_and_join(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_scout_group_and_join(TEXT, TEXT, TEXT) TO authenticated;

-- Request group membership or transfer (server-side canonical group + invite verification)
CREATE OR REPLACE FUNCTION public.request_group_membership(
    p_group_id TEXT,
    p_invite_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_group RECORD;
    v_user RECORD;
    v_redeem JSONB;
    v_old_gid TEXT;
    v_group_points JSONB;
    v_target_points INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Autenticazione richiesta.' USING ERRCODE = '42501';
    END IF;

    SELECT id, region, scout_zone, group_name INTO v_group
    FROM public.gruppi_scout
    WHERE id::TEXT = TRIM(p_group_id)
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Gruppo scout non valido.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = v_uid FOR UPDATE;
    v_old_gid := NULLIF(TRIM(COALESCE(v_user.group_id, '')), '');
    v_group_points := COALESCE(v_user.group_points, '{}'::JSONB);

    IF v_old_gid IS NOT NULL THEN
        v_group_points := jsonb_set(v_group_points, ARRAY[v_old_gid], to_jsonb(COALESCE(v_user.points, 0)), true);
    END IF;

    IF v_old_gid IS DISTINCT FROM v_group.id::TEXT THEN
        v_target_points := COALESCE((v_group_points ->> v_group.id::TEXT)::INTEGER, 0);
        v_group_points := jsonb_set(v_group_points, ARRAY[v_group.id::TEXT], to_jsonb(v_target_points), true);
    ELSE
        v_target_points := COALESCE(v_user.points, 0);
    END IF;

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET region = v_group.region,
        scout_zone = v_group.scout_zone,
        group_name = v_group.group_name,
        group_id = v_group.id::TEXT,
        membership_status = 'in_attesa',
        group_role = 'capo',
        has_valid_pin = false,
        coca_approvals = ARRAY[]::TEXT[],
        points = v_target_points,
        group_points = v_group_points
    WHERE id = v_uid;

    IF NULLIF(TRIM(COALESCE(p_invite_code, '')), '') IS NOT NULL THEN
        v_redeem := public.redeem_group_invite(p_invite_code, v_group.id::TEXT);
        IF COALESCE((v_redeem->>'success')::BOOLEAN, false) THEN
            RETURN jsonb_build_object(
                'success', true,
                'group_id', v_group.id::TEXT,
                'membership_status', 'attivo',
                'has_valid_pin', true
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'group_id', v_group.id::TEXT,
        'membership_status', 'in_attesa',
        'has_valid_pin', false
    );
END;
$$;

REVOKE ALL ON FUNCTION public.request_group_membership(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_group_membership(TEXT, TEXT) TO authenticated;

-- List active/pending/exited group users ONLY for active members of the same canonical group
CREATE OR REPLACE FUNCTION public.get_group_coca_users()
RETURNS SETOF public.users
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_gid TEXT := public.current_active_group_id();
BEGIN
    IF v_gid IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT u.*
    FROM public.users u
    WHERE TRIM(COALESCE(u.group_id, '')) = v_gid
    ORDER BY u.points DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_coca_users() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_group_coca_users() TO authenticated;

-- Vote to approve pending member (active members of SAME canonical group only)
CREATE OR REPLACE FUNCTION public.vote_approve_member(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_caller_gid TEXT := public.current_active_group_id();
    v_target RECORD;
    v_approvals TEXT[];
    v_active_count INTEGER;
    v_required INTEGER;
    v_new_status TEXT;
BEGIN
    IF v_caller_gid IS NULL THEN
        RAISE EXCEPTION 'Solo i capi attivi possono approvare richieste.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_target FROM public.users WHERE id = target_user_id FOR UPDATE;
    IF NOT FOUND OR TRIM(COALESCE(v_target.group_id, '')) <> v_caller_gid THEN
        RAISE EXCEPTION 'Utente non appartenente al tuo gruppo.' USING ERRCODE = '42501';
    END IF;

    IF v_target.membership_status <> 'in_attesa' THEN
        RETURN jsonb_build_object('success', false, 'message', 'La richiesta non è in stato di attesa.');
    END IF;

    v_approvals := COALESCE(v_target.coca_approvals, ARRAY[]::TEXT[]);
    IF NOT (auth.uid()::TEXT = ANY(v_approvals)) THEN
        v_approvals := array_append(v_approvals, auth.uid()::TEXT);
    END IF;

    SELECT COUNT(*) INTO v_active_count
    FROM public.users
    WHERE TRIM(COALESCE(group_id, '')) = v_caller_gid
      AND membership_status = 'attivo';

    v_required := LEAST(2, GREATEST(1, v_active_count));
    v_new_status := CASE WHEN array_length(v_approvals, 1) >= v_required THEN 'attivo' ELSE 'in_attesa' END;

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET coca_approvals = v_approvals,
        membership_status = v_new_status
    WHERE id = target_user_id;

    RETURN jsonb_build_object(
        'success', true,
        'membership_status', v_new_status,
        'approvals_count', COALESCE(array_length(v_approvals, 1), 0),
        'required_count', v_required
    );
END;
$$;

REVOKE ALL ON FUNCTION public.vote_approve_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vote_approve_member(UUID) TO authenticated;

-- Conclude service / reject pending request: STRICTLY capo_gruppo ONLY + last-admin guard
CREATE OR REPLACE FUNCTION public.conclude_member_service(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_target RECORD;
    v_other_admins INTEGER;
BEGIN
    SELECT * INTO v_target FROM public.users WHERE id = target_user_id FOR UPDATE;
    IF NOT FOUND OR NOT public.is_group_admin(v_target.group_id) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Non puoi revocare il tuo stesso accesso.' USING ERRCODE = '42501';
    END IF;

    IF v_target.group_role = 'capo_gruppo' AND v_target.membership_status = 'attivo' THEN
        SELECT COUNT(*) INTO v_other_admins
        FROM public.users
        WHERE TRIM(COALESCE(group_id, '')) = TRIM(v_target.group_id)
          AND membership_status = 'attivo'
          AND group_role = 'capo_gruppo'
          AND id <> target_user_id;
        IF v_other_admins = 0 THEN
            RAISE EXCEPTION 'Impossibile rimuovere l''ultimo Capo Gruppo attivo.' USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET membership_status = 'uscito',
        group_role = 'capo',
        has_valid_pin = false
    WHERE id = target_user_id;

    RETURN jsonb_build_object('success', true, 'message', 'Servizio concluso con successo.');
END;
$$;

REVOKE ALL ON FUNCTION public.conclude_member_service(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.conclude_member_service(UUID) TO authenticated;

-- Promote / demote group role: STRICTLY capo_gruppo ONLY + last-admin guard
CREATE OR REPLACE FUNCTION public.set_member_group_role(target_user_id UUID, p_new_role TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_target RECORD;
    v_other_admins INTEGER;
BEGIN
    IF p_new_role NOT IN ('capo', 'capo_gruppo') THEN
        RAISE EXCEPTION 'Ruolo non valido.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_target FROM public.users WHERE id = target_user_id FOR UPDATE;
    IF NOT FOUND OR NOT public.is_group_admin(v_target.group_id) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    IF v_target.membership_status <> 'attivo' THEN
        RAISE EXCEPTION 'Solo i capi attivi possono assumere il ruolo di Capo Gruppo.' USING ERRCODE = '42501';
    END IF;

    IF p_new_role = 'capo' AND v_target.group_role = 'capo_gruppo' THEN
        SELECT COUNT(*) INTO v_other_admins
        FROM public.users
        WHERE TRIM(COALESCE(group_id, '')) = TRIM(v_target.group_id)
          AND membership_status = 'attivo'
          AND group_role = 'capo_gruppo'
          AND id <> target_user_id;
        IF v_other_admins = 0 THEN
            RAISE EXCEPTION 'Deve rimanere almeno un Capo Gruppo attivo.' USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET group_role = p_new_role
    WHERE id = target_user_id;

    RETURN jsonb_build_object('success', true, 'group_role', p_new_role);
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_group_role(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_member_group_role(UUID, TEXT) TO authenticated;

-- Direct reactivation of exited member: STRICTLY capo_gruppo ONLY
CREATE OR REPLACE FUNCTION public.reactivate_group_member(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_target RECORD;
BEGIN
    SELECT * INTO v_target FROM public.users WHERE id = target_user_id FOR UPDATE;
    IF NOT FOUND OR NOT public.is_group_admin(v_target.group_id) THEN
        RAISE EXCEPTION 'Operazione riservata al Capo Gruppo attivo.' USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.allow_privileged_user_update', 'on', true);

    UPDATE public.users
    SET membership_status = 'attivo'
    WHERE id = target_user_id;

    RETURN jsonb_build_object('success', true, 'membership_status', 'attivo');
END;
$$;

REVOKE ALL ON FUNCTION public.reactivate_group_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reactivate_group_member(UUID) TO authenticated;
