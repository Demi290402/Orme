-- ============================================================================
-- M0 Migration 02: Locations Public Projection vs Server-Reserved Private Contacts
-- Decision agreed:
--   PUBLIC (guest + non-active): Geographic/logistical info + official website/social.
--   RESERVED ON SERVER (active CoCa members only): ALL phone/WhatsApp numbers,
--   caretaker/referent names & roles, contact notes, email / emails.
-- ============================================================================

ALTER TABLE public.locations
    ADD COLUMN IF NOT EXISTS facebook TEXT,
    ADD COLUMN IF NOT EXISTS instagram TEXT;

-- 1. Dedicated private contacts table (strictly active CoCa members only)
CREATE TABLE IF NOT EXISTS public.location_private_contacts (
    location_id UUID PRIMARY KEY REFERENCES public.locations(id) ON DELETE CASCADE,
    contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
    email TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.location_private_contacts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.location_private_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.location_private_contacts TO authenticated;

DROP POLICY IF EXISTS "private_contacts_select_active_members" ON public.location_private_contacts;
DROP POLICY IF EXISTS "private_contacts_insert_active_members" ON public.location_private_contacts;
DROP POLICY IF EXISTS "private_contacts_update_active_members" ON public.location_private_contacts;
DROP POLICY IF EXISTS "private_contacts_delete_active_members" ON public.location_private_contacts;

CREATE POLICY "private_contacts_select_active_members"
ON public.location_private_contacts
FOR SELECT
TO authenticated
USING (public.is_active_coca_member());

CREATE POLICY "private_contacts_insert_active_members"
ON public.location_private_contacts
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_coca_member());

CREATE POLICY "private_contacts_update_active_members"
ON public.location_private_contacts
FOR UPDATE
TO authenticated
USING (public.is_active_coca_member())
WITH CHECK (public.is_active_coca_member());

CREATE POLICY "private_contacts_delete_active_members"
ON public.location_private_contacts
FOR DELETE
TO authenticated
USING (public.is_active_coca_member());

-- 2. Idempotent backfill: extract public social URLs to locations.facebook/instagram,
--    copy phone/referent contacts & email into location_private_contacts,
--    and scrub sensitive contact fields from public.locations.
UPDATE public.locations l
SET
    facebook = COALESCE(
        NULLIF(TRIM(l.facebook), ''),
        (SELECT c->>'value' FROM jsonb_array_elements(COALESCE(l.contacts, '[]'::jsonb)) c WHERE c->>'type' = 'facebook' LIMIT 1)
    ),
    instagram = COALESCE(
        NULLIF(TRIM(l.instagram), ''),
        (SELECT c->>'value' FROM jsonb_array_elements(COALESCE(l.contacts, '[]'::jsonb)) c WHERE c->>'type' = 'instagram' LIMIT 1)
    )
WHERE jsonb_typeof(COALESCE(l.contacts, '[]'::jsonb)) = 'array';

INSERT INTO public.location_private_contacts (location_id, contacts, email, updated_at, updated_by)
SELECT
    l.id,
    COALESCE(
        (
            SELECT jsonb_agg(c)
            FROM jsonb_array_elements(COALESCE(l.contacts, '[]'::jsonb)) c
            WHERE COALESCE(c->>'type', 'phone') NOT IN ('facebook', 'instagram')
        ),
        '[]'::jsonb
    ),
    NULLIF(TRIM(COALESCE(l.email, '')), ''),
    COALESCE(l.last_updated_at, now()),
    CASE WHEN l.last_updated_by::TEXT ~ '^[0-9a-fA-F-]{36}$' THEN l.last_updated_by::TEXT::UUID ELSE NULL END
FROM public.locations l
WHERE (
    EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(l.contacts, '[]'::jsonb)) c
        WHERE COALESCE(c->>'type', 'phone') NOT IN ('facebook', 'instagram')
    )
    OR NULLIF(TRIM(COALESCE(l.email, '')), '') IS NOT NULL
)
ON CONFLICT (location_id) DO NOTHING;

-- Scrub personal contacts & emails from base locations table after backfill
UPDATE public.locations
SET contacts = '[]'::jsonb,
    email = NULL
WHERE contacts IS DISTINCT FROM '[]'::jsonb
   OR email IS NOT NULL;

-- 3. Column-level protection on public.locations + public projection view
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;

-- Esegue i GRANT / CREATE VIEW M0 solo se M1 (colonna is_public) non è ancora stata applicata,
-- evitando di rimuovere `is_public` da public.locations_public (42P16) se M1 è già sul DB.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'locations'
          AND column_name = 'is_public'
    ) THEN
        EXECUTE $m0_loc$
            REVOKE ALL ON public.locations FROM PUBLIC, anon, authenticated;
            GRANT SELECT (
                id, name, region, province, commune, address, google_maps_link, coordinates,
                activities, quick_note, beds, accantonamento_capacity, bathrooms,
                has_tents, has_refectory, has_rover_service, has_church, has_green_space,
                has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points,
                truck_distance, has_pastures, has_insects, has_diseases, has_little_shade,
                has_very_busy_area, other_attention, other_logistics, rover_service_description,
                restrictions, other_restrictions, website, facebook, instagram, description,
                pricing, avg_rating, reviews_count, price_category, views_count,
                availability_status, group_id, last_updated_at, last_updated_by, created_at
            ) ON public.locations TO anon, authenticated;

            GRANT INSERT (
                id, name, region, province, commune, address, google_maps_link, coordinates,
                activities, quick_note, beds, accantonamento_capacity, bathrooms,
                has_tents, has_refectory, has_rover_service, has_church, has_green_space,
                has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points,
                truck_distance, has_pastures, has_insects, has_diseases, has_little_shade,
                has_very_busy_area, other_attention, other_logistics, rover_service_description,
                restrictions, other_restrictions, website, facebook, instagram, description,
                pricing, avg_rating, reviews_count, price_category, views_count,
                availability_status, group_id, last_updated_at, last_updated_by
            ) ON public.locations TO authenticated;

            GRANT UPDATE (
                name, region, province, commune, address, google_maps_link, coordinates,
                activities, quick_note, beds, accantonamento_capacity, bathrooms,
                has_tents, has_refectory, has_rover_service, has_church, has_green_space,
                has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points,
                truck_distance, has_pastures, has_insects, has_diseases, has_little_shade,
                has_very_busy_area, other_attention, other_logistics, rover_service_description,
                restrictions, other_restrictions, website, facebook, instagram, description,
                pricing, availability_status, last_updated_at, last_updated_by
            ) ON public.locations TO authenticated;

            GRANT DELETE ON public.locations TO authenticated;

            CREATE OR REPLACE VIEW public.locations_public
            WITH (security_invoker = true) AS
            SELECT
                id, name, region, province, commune, address, google_maps_link, coordinates,
                activities, quick_note, beds, accantonamento_capacity, bathrooms,
                has_tents, has_refectory, has_rover_service, has_church, has_green_space,
                has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points,
                truck_distance, has_pastures, has_insects, has_diseases, has_little_shade,
                has_very_busy_area, other_attention, other_logistics, rover_service_description,
                restrictions, other_restrictions, website, facebook, instagram, description,
                pricing, avg_rating, reviews_count, price_category, views_count,
                availability_status, group_id, last_updated_at, last_updated_by, created_at
            FROM public.locations;

            REVOKE ALL ON public.locations_public FROM PUBLIC;
            GRANT SELECT ON public.locations_public TO anon, authenticated;

            DROP POLICY IF EXISTS "locations_select_public" ON public.locations;
            CREATE POLICY "locations_select_public"
            ON public.locations
            FOR SELECT
            TO anon, authenticated
            USING (true);
        $m0_loc$;
    END IF;
END $$;

-- Strict RLS policies on public.locations (distinct USING and WITH CHECK)
DROP POLICY IF EXISTS "locations_insert_active_member" ON public.locations;
DROP POLICY IF EXISTS "locations_update_active_member" ON public.locations;
DROP POLICY IF EXISTS "locations_delete_group_admin" ON public.locations;

CREATE POLICY "locations_insert_active_member"
ON public.locations
FOR INSERT
TO authenticated
WITH CHECK (
    public.is_active_coca_member()
    AND TRIM(COALESCE(group_id::TEXT, '')) = public.current_active_group_id()
    AND last_updated_by::TEXT = auth.uid()::TEXT
);

CREATE POLICY "locations_update_active_member"
ON public.locations
FOR UPDATE
TO authenticated
USING (public.is_active_coca_member())
WITH CHECK (
    public.is_active_coca_member()
    AND last_updated_by::TEXT = auth.uid()::TEXT
);

CREATE POLICY "locations_delete_group_admin"
ON public.locations
FOR DELETE
TO authenticated
USING (public.is_group_admin(group_id::TEXT));

-- 4. Fix IDOR in record_unique_location_view (NEVER trust caller-supplied u_id; auth.uid() only)
DROP FUNCTION IF EXISTS public.record_unique_location_view(UUID, UUID);
DROP FUNCTION IF EXISTS public.increment_location_views(UUID);

CREATE OR REPLACE FUNCTION public.record_unique_location_view(loc_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_inserted BOOLEAN := false;
    v_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        SELECT COALESCE(views_count, 0) INTO v_count FROM public.locations WHERE id = loc_id;
        RETURN COALESCE(v_count, 0);
    END IF;

    INSERT INTO public.user_location_views (user_id, location_id, last_viewed_at)
    VALUES (v_uid, loc_id, now())
    ON CONFLICT (user_id, location_id) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted THEN
        UPDATE public.locations
        SET views_count = COALESCE(views_count, 0) + 1
        WHERE id = loc_id
        RETURNING views_count INTO v_count;
    ELSE
        SELECT COALESCE(views_count, 0) INTO v_count
        FROM public.locations
        WHERE id = loc_id;
    END IF;

    RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.record_unique_location_view(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_unique_location_view(UUID) TO authenticated;
