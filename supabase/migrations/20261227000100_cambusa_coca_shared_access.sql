-- ============================================================================
-- Cambusa Migration 02: Shared Co.Ca. Full Access within Same Active Group
--
-- Obiettivo:
--   Eliminare il branchismo interno e garantire corresponsabilità della
--   Comunità Capi: ogni membro attivo dello stesso gruppo (`group_id`)
--   può visualizzare e modificare tutte le cambuse, le esigenze anonime e
--   le liste spesa del proprio gruppo.
--
-- Sicurezza garantita:
--   - Isolamento cross-tenant invariato: anonimi, utenti senza gruppo,
--     in attesa, revocati, altri gruppi e gruppi omonimi NON vedono né
--     modificano nulla.
--   - Ogni funzione SECURITY DEFINER mantiene `SET search_path = pg_catalog, public`
--     e `REVOKE ALL FROM PUBLIC`.
-- ============================================================================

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
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_cambusa_list(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_cambusa_list(UUID) TO authenticated, service_role;

-- Policy DELETE su cambusa_piani: consentita a tutta la Comunità Capi attiva del gruppo
DROP POLICY IF EXISTS "cambusa_piani_delete" ON public.cambusa_piani;
CREATE POLICY "cambusa_piani_delete"
ON public.cambusa_piani FOR DELETE TO authenticated
USING (public.is_active_group_member(group_id));

-- Aggiorna RPC riepilogo accessibile: tutti i membri attivi del gruppo sono gestori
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
            ELSE 'gestore'
        END AS caller_permesso,
        p.updated_at
    FROM public.cambusa_piani p
    WHERE public.is_active_group_member(p.group_id)
    ORDER BY p.data_inizio ASC, p.updated_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_cambusa_accessible_summaries() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cambusa_accessible_summaries() TO authenticated;
