-- ============================================================================
-- M0 Migration 03: Tenant RLS Alignment (Canonical group_id + Active Membership),
--                  Schema Reconciliation (bilancio/verbali/trasporti),
--                  and Private Tenant-Scoped Storage Hardening
-- ============================================================================

-- 1. Reconcile schema drift safely
ALTER TABLE IF EXISTS public.verbali
    ADD COLUMN IF NOT EXISTS uscite_anticipate JSONB DEFAULT '[]'::jsonb;

ALTER TABLE IF EXISTS public.servizi_trasporto
    ADD COLUMN IF NOT EXISTS notes TEXT;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bilancio') THEN
        DROP POLICY IF EXISTS "Group select bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "Group insert bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "Group update bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "Group delete bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "group_select_bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "group_insert_bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "group_update_bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "group_delete_bilancio" ON public.bilancio;
        DROP POLICY IF EXISTS "Select own group" ON public.bilancio;
        DROP POLICY IF EXISTS "Insert own group" ON public.bilancio;
        DROP POLICY IF EXISTS "Update own group" ON public.bilancio;
        DROP POLICY IF EXISTS "Delete own group" ON public.bilancio;
        DROP POLICY IF EXISTS "bilancio_active_group_all" ON public.bilancio;

        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'bilancio' AND column_name = 'group_id' AND data_type = 'uuid'
        ) THEN
            ALTER TABLE public.bilancio ALTER COLUMN group_id TYPE TEXT USING group_id::TEXT;
        END IF;
        ALTER TABLE public.bilancio
            ADD COLUMN IF NOT EXISTS branca TEXT DEFAULT 'Gruppo',
            ADD COLUMN IF NOT EXISTS categoria TEXT DEFAULT 'Altro',
            ADD COLUMN IF NOT EXISTS data DATE DEFAULT CURRENT_DATE,
            ADD COLUMN IF NOT EXISTS note TEXT;
    END IF;
END $$;

-- 2. Strict Tenant RLS across ALL group-private tables (USING + WITH CHECK)
--    Removes all legacy global group_name collisions, created_by backdoors for exited
--    members, and unguarded WITH CHECK (auth.role() = 'authenticated') policies.

-- verbali
ALTER TABLE public.verbali ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Verbali access policy" ON public.verbali;
DROP POLICY IF EXISTS "Group isolation on verbali" ON public.verbali;
DROP POLICY IF EXISTS "Allow group members to manage verbali" ON public.verbali;
DROP POLICY IF EXISTS "Users can view verbali of their group" ON public.verbali;
DROP POLICY IF EXISTS "Users can insert verbali" ON public.verbali;
DROP POLICY IF EXISTS "Users can update verbali of their group" ON public.verbali;
DROP POLICY IF EXISTS "Users can delete verbali of their group" ON public.verbali;
DROP POLICY IF EXISTS "verbali_active_group_all" ON public.verbali;

CREATE POLICY "verbali_active_group_all"
ON public.verbali
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- membri
ALTER TABLE public.membri ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Membri access policy" ON public.membri;
DROP POLICY IF EXISTS "Group isolation on membri" ON public.membri;
DROP POLICY IF EXISTS "Allow group members to manage membri" ON public.membri;
DROP POLICY IF EXISTS "membri_active_group_all" ON public.membri;

CREATE POLICY "membri_active_group_all"
ON public.membri
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- impostazioni_verbali
ALTER TABLE public.impostazioni_verbali ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Impostazioni verbali access policy" ON public.impostazioni_verbali;
DROP POLICY IF EXISTS "Group isolation on impostazioni_verbali" ON public.impostazioni_verbali;
DROP POLICY IF EXISTS "Allow group members to manage impostazioni_verbali" ON public.impostazioni_verbali;
DROP POLICY IF EXISTS "impostazioni_verbali_active_group_all" ON public.impostazioni_verbali;

CREATE POLICY "impostazioni_verbali_active_group_all"
ON public.impostazioni_verbali
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- eventi_calendario
ALTER TABLE public.eventi_calendario ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_select_calendario" ON public.eventi_calendario;
DROP POLICY IF EXISTS "group_insert_calendario" ON public.eventi_calendario;
DROP POLICY IF EXISTS "group_update_calendario" ON public.eventi_calendario;
DROP POLICY IF EXISTS "group_delete_calendario" ON public.eventi_calendario;
DROP POLICY IF EXISTS "calendario_active_group_all" ON public.eventi_calendario;

CREATE POLICY "calendario_active_group_all"
ON public.eventi_calendario
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- storico_eventi
ALTER TABLE public.storico_eventi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "group_select_storico" ON public.storico_eventi;
DROP POLICY IF EXISTS "group_insert_storico" ON public.storico_eventi;
DROP POLICY IF EXISTS "group_update_storico" ON public.storico_eventi;
DROP POLICY IF EXISTS "group_delete_storico" ON public.storico_eventi;
DROP POLICY IF EXISTS "storico_active_group_all" ON public.storico_eventi;

CREATE POLICY "storico_active_group_all"
ON public.storico_eventi
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- inventario_luoghi & inventario_attrezzi & inventario_evento_attrezzi
ALTER TABLE public.inventario_luoghi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Group isolation on inventario_luoghi" ON public.inventario_luoghi;
DROP POLICY IF EXISTS "inventario_luoghi_active_group_all" ON public.inventario_luoghi;

CREATE POLICY "inventario_luoghi_active_group_all"
ON public.inventario_luoghi
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

ALTER TABLE public.inventario_attrezzi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Group isolation on inventario_attrezzi" ON public.inventario_attrezzi;
DROP POLICY IF EXISTS "inventario_attrezzi_active_group_all" ON public.inventario_attrezzi;

CREATE POLICY "inventario_attrezzi_active_group_all"
ON public.inventario_attrezzi
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

ALTER TABLE public.inventario_evento_attrezzi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Group isolation on inventario_evento_attrezzi" ON public.inventario_evento_attrezzi;
DROP POLICY IF EXISTS "inventario_evento_attrezzi_active_group_all" ON public.inventario_evento_attrezzi;

CREATE POLICY "inventario_evento_attrezzi_active_group_all"
ON public.inventario_evento_attrezzi
FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.eventi_calendario e
        WHERE e.id = evento_id AND public.is_active_group_member(e.group_id)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.eventi_calendario e
        WHERE e.id = evento_id AND public.is_active_group_member(e.group_id)
    )
);

-- bilancio
ALTER TABLE public.bilancio ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Group select bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "Group insert bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "Group update bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "Group delete bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "group_select_bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "group_insert_bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "group_update_bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "group_delete_bilancio" ON public.bilancio;
DROP POLICY IF EXISTS "Select own group" ON public.bilancio;
DROP POLICY IF EXISTS "Insert own group" ON public.bilancio;
DROP POLICY IF EXISTS "Update own group" ON public.bilancio;
DROP POLICY IF EXISTS "Delete own group" ON public.bilancio;
DROP POLICY IF EXISTS "bilancio_active_group_all" ON public.bilancio;

CREATE POLICY "bilancio_active_group_all"
ON public.bilancio
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

DROP FUNCTION IF EXISTS public.get_my_group_id() CASCADE;

-- lista_attesa (NO direct anon INSERT or SELECT! Public signup goes ONLY through intake RPC)
ALTER TABLE public.lista_attesa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lista_attesa FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lista_attesa TO authenticated;

DROP POLICY IF EXISTS "Group isolation on lista_attesa" ON public.lista_attesa;
DROP POLICY IF EXISTS "Public insert on lista_attesa" ON public.lista_attesa;
DROP POLICY IF EXISTS "lista_attesa_active_group_all" ON public.lista_attesa;

CREATE POLICY "lista_attesa_active_group_all"
ON public.lista_attesa
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- impostazioni_iscrizione (public read for form rendering; write strictly active group)
ALTER TABLE public.impostazioni_iscrizione ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can read impostazioni_iscrizione" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "Group isolation on impostazioni_iscrizione" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "Capi insert impostazioni_iscrizione" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "Capi update impostazioni_iscrizione" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "Capi delete impostazioni_iscrizione" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "impostazioni_iscrizione_public_select" ON public.impostazioni_iscrizione;
DROP POLICY IF EXISTS "impostazioni_iscrizione_active_group_write" ON public.impostazioni_iscrizione;

CREATE POLICY "impostazioni_iscrizione_public_select"
ON public.impostazioni_iscrizione
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "impostazioni_iscrizione_active_group_write"
ON public.impostazioni_iscrizione
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_group_member(group_id));

CREATE POLICY "impostazioni_iscrizione_active_group_update"
ON public.impostazioni_iscrizione
FOR UPDATE
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

CREATE POLICY "impostazioni_iscrizione_active_group_delete"
ON public.impostazioni_iscrizione
FOR DELETE
TO authenticated
USING (public.is_active_group_member(group_id));

-- servizi_trasporto (active CoCa read; creator group only for update/delete — prevents CASCADE wipe!)
ALTER TABLE public.servizi_trasporto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.servizi_trasporto FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.servizi_trasporto TO authenticated;

DROP POLICY IF EXISTS "Public select on servizi_trasporto" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "Authenticated manage servizi_trasporto" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "Group isolation on servizi_trasporto" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "servizi_trasporto_active_select" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "servizi_trasporto_active_insert" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "servizi_trasporto_owner_group_update" ON public.servizi_trasporto;
DROP POLICY IF EXISTS "servizi_trasporto_owner_group_delete" ON public.servizi_trasporto;

CREATE POLICY "servizi_trasporto_active_select"
ON public.servizi_trasporto
FOR SELECT
TO authenticated
USING (public.is_active_coca_member());

CREATE POLICY "servizi_trasporto_active_insert"
ON public.servizi_trasporto
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_group_member(group_id));

CREATE POLICY "servizi_trasporto_owner_group_update"
ON public.servizi_trasporto
FOR UPDATE
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

CREATE POLICY "servizi_trasporto_owner_group_delete"
ON public.servizi_trasporto
FOR DELETE
TO authenticated
USING (public.is_group_admin(group_id));

-- preventivi_trasporto (strictly private to active group)
ALTER TABLE public.preventivi_trasporto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.preventivi_trasporto FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.preventivi_trasporto TO authenticated;

DROP POLICY IF EXISTS "Group isolation on preventivi_trasporto" ON public.preventivi_trasporto;
DROP POLICY IF EXISTS "preventivi_trasporto_active_group_all" ON public.preventivi_trasporto;

CREATE POLICY "preventivi_trasporto_active_group_all"
ON public.preventivi_trasporto
FOR ALL
TO authenticated
USING (public.is_active_group_member(group_id))
WITH CHECK (public.is_active_group_member(group_id));

-- storico_prezzi_trasporto (active CoCa only)
ALTER TABLE public.storico_prezzi_trasporto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storico_prezzi_trasporto FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.storico_prezzi_trasporto TO authenticated;

DROP POLICY IF EXISTS "Authenticated select storico_prezzi_trasporto" ON public.storico_prezzi_trasporto;
DROP POLICY IF EXISTS "Authenticated insert storico_prezzi_trasporto" ON public.storico_prezzi_trasporto;
DROP POLICY IF EXISTS "storico_prezzi_active_select" ON public.storico_prezzi_trasporto;
DROP POLICY IF EXISTS "storico_prezzi_active_insert" ON public.storico_prezzi_trasporto;

CREATE POLICY "storico_prezzi_active_select"
ON public.storico_prezzi_trasporto
FOR SELECT
TO authenticated
USING (public.is_active_coca_member());

CREATE POLICY "storico_prezzi_active_insert"
ON public.storico_prezzi_trasporto
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_coca_member());

-- location_history (remove conflicting public policy; restrict to active members)
ALTER TABLE public.location_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.location_history FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.location_history TO authenticated;

DROP POLICY IF EXISTS "Group isolation on location_history" ON public.location_history;
DROP POLICY IF EXISTS "Allow read for all users on location_history" ON public.location_history;
DROP POLICY IF EXISTS "Allow insert for authenticated users on location_history" ON public.location_history;
DROP POLICY IF EXISTS "location_history_active_select" ON public.location_history;
DROP POLICY IF EXISTS "location_history_active_insert" ON public.location_history;

CREATE POLICY "location_history_active_select"
ON public.location_history
FOR SELECT
TO authenticated
USING (public.is_active_coca_member());

CREATE POLICY "location_history_active_insert"
ON public.location_history
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_coca_member() AND user_id = auth.uid());

-- location_reviews (public read; active member write own review)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'location_reviews') THEN
        ALTER TABLE public.location_reviews ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "location_reviews_public_select" ON public.location_reviews;
        DROP POLICY IF EXISTS "location_reviews_active_insert" ON public.location_reviews;
        DROP POLICY IF EXISTS "location_reviews_active_update" ON public.location_reviews;
        DROP POLICY IF EXISTS "location_reviews_active_delete" ON public.location_reviews;

        CREATE POLICY "location_reviews_public_select"
        ON public.location_reviews FOR SELECT TO anon, authenticated USING (true);

        CREATE POLICY "location_reviews_active_insert"
        ON public.location_reviews FOR INSERT TO authenticated
        WITH CHECK (public.is_active_coca_member() AND user_id = auth.uid());

        CREATE POLICY "location_reviews_active_update"
        ON public.location_reviews FOR UPDATE TO authenticated
        USING (public.is_active_coca_member() AND user_id = auth.uid())
        WITH CHECK (public.is_active_coca_member() AND user_id = auth.uid());

        CREATE POLICY "location_reviews_active_delete"
        ON public.location_reviews FOR DELETE TO authenticated
        USING (public.is_active_coca_member() AND user_id = auth.uid());
    END IF;
END $$;

-- notifications: NO direct INSERT from anon/authenticated; UPDATE restricted to is_read ONLY
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;

DROP POLICY IF EXISTS "Allow insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_own_active" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_read_own" ON public.notifications;

CREATE POLICY "notifications_select_own_active"
ON public.notifications
FOR SELECT
TO authenticated
USING (
    auth.uid() = user_id
    AND (
        group_id IS NULL
        OR public.is_active_group_member(group_id)
    )
);

CREATE POLICY "notifications_update_read_own"
ON public.notifications
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- segnalazioni_problemi: authenticated self-insert only, forced status='aperta', note_interne NULL
ALTER TABLE public.segnalazioni_problemi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.segnalazioni_problemi FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.segnalazioni_problemi TO authenticated;

DROP POLICY IF EXISTS "Allow insert segnalazioni_problemi" ON public.segnalazioni_problemi;
DROP POLICY IF EXISTS "Users can view own segnalazioni" ON public.segnalazioni_problemi;
DROP POLICY IF EXISTS "segnalazioni_insert_self" ON public.segnalazioni_problemi;
DROP POLICY IF EXISTS "segnalazioni_select_self" ON public.segnalazioni_problemi;

CREATE POLICY "segnalazioni_insert_self"
ON public.segnalazioni_problemi
FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = user_id
    AND COALESCE(status, 'aperta') = 'aperta'
    AND note_interne IS NULL
);

CREATE POLICY "segnalazioni_select_self"
ON public.segnalazioni_problemi
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Lock down dead/unused backups table if present
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'backups') THEN
        ALTER TABLE public.backups ENABLE ROW LEVEL SECURITY;
        REVOKE ALL ON public.backups FROM PUBLIC, anon, authenticated;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Private Tenant-Scoped Storage for Group Attachments (inventario_immagini)
--    Path convention: <canonical_group_id>/<uuid>.<ext>
--    Private bucket + MIME/size limits + signed URLs only.
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('inventario_immagini', 'inventario_immagini', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "Allow authenticated read images" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated upload images" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated delete images" ON storage.objects;
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "inventario_storage_select_group" ON storage.objects;
DROP POLICY IF EXISTS "inventario_storage_insert_group" ON storage.objects;
DROP POLICY IF EXISTS "inventario_storage_update_group" ON storage.objects;
DROP POLICY IF EXISTS "inventario_storage_delete_group" ON storage.objects;

CREATE POLICY "inventario_storage_select_group"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'inventario_immagini'
    AND public.is_active_group_member((storage.foldername(name))[1])
);

CREATE POLICY "inventario_storage_insert_group"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'inventario_immagini'
    AND public.is_active_group_member((storage.foldername(name))[1])
);

CREATE POLICY "inventario_storage_update_group"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
    bucket_id = 'inventario_immagini'
    AND public.is_active_group_member((storage.foldername(name))[1])
)
WITH CHECK (
    bucket_id = 'inventario_immagini'
    AND public.is_active_group_member((storage.foldername(name))[1])
);

CREATE POLICY "inventario_storage_delete_group"
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'inventario_immagini'
    AND public.is_active_group_member((storage.foldername(name))[1])
);
