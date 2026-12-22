-- ============================================================================
-- M1 Migration 05: Server-Side Paginated Location Search, Authorized Counts,
--                  Minimal Public Projection, Geo Alias Normalization,
--                  Stable Ordering, and Distinct Map Pins RPC
-- Note: SECURITY INVOKER ensures caller RLS & column grants on locations_public
--       are enforced strictly (totals always respect caller permissions; ZERO
--       reserved phone/email/referent fields ever exposed).
-- ============================================================================

-- Support optional draft/group-restricted visibility scope on locations while keeping public catalog open
ALTER TABLE public.locations
    ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT true;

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
    availability_status, is_public, group_id, last_updated_at, last_updated_by, created_at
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
    availability_status, is_public, group_id, last_updated_at, last_updated_by
) ON public.locations TO authenticated;

GRANT UPDATE (
    name, region, province, commune, address, google_maps_link, coordinates,
    activities, quick_note, beds, accantonamento_capacity, bathrooms,
    has_tents, has_refectory, has_rover_service, has_church, has_green_space,
    has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points,
    truck_distance, has_pastures, has_insects, has_diseases, has_little_shade,
    has_very_busy_area, other_attention, other_logistics, rover_service_description,
    restrictions, other_restrictions, website, facebook, instagram, description,
    pricing, availability_status, is_public, last_updated_at, last_updated_by
) ON public.locations TO authenticated;

GRANT DELETE ON public.locations TO authenticated;

DROP POLICY IF EXISTS "locations_select_public" ON public.locations;
CREATE POLICY "locations_select_public"
ON public.locations
FOR SELECT
TO anon, authenticated
USING (
    COALESCE(is_public, true) = true
    OR public.is_active_group_member(group_id)
);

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
    availability_status, is_public, group_id, last_updated_at, last_updated_by, created_at
FROM public.locations;

REVOKE ALL ON public.locations_public FROM PUBLIC;
GRANT SELECT ON public.locations_public TO anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_locations_stable_sort
    ON public.locations (last_updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id ASC);

-- 1. Accent/case/apostrophe-tolerant search normalizer (no extension dependency)
CREATE OR REPLACE FUNCTION public.normalize_search_text(p_input TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
    SELECT TRIM(
        regexp_replace(
            regexp_replace(
                translate(
                    lower(COALESCE(p_input, '')),
                    'àáâãäåèéêëìíîïòóôõöùúûüñçÀÁÂÃÄÅÈÉÊËÌÍÎÏÒÓÔÕÖÙÚÛÜÑÇ''’ʼ´`-',
                    'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc      '
                ),
                '[^a-z0-9\s]',
                ' ',
                'g'
            ),
            '\s+',
            ' ',
            'g'
        )
    );
$$;

REVOKE ALL ON FUNCTION public.normalize_search_text(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.normalize_search_text(TEXT) TO anon, authenticated;

-- 2. Canonical region resolver with common aliases (VDA, Trentino, FVG, etc.)
CREATE OR REPLACE FUNCTION public.canonical_region_name(p_input TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_norm TEXT := public.normalize_search_text(p_input);
    v_comp TEXT := replace(v_norm, ' ', '');
BEGIN
    IF v_norm = '' THEN RETURN ''; END IF;

    RETURN CASE
        WHEN v_comp IN ('vda', 'valdaosta', 'valledaosta', 'valleaosta', 'aosta') THEN 'Valle d''Aosta'
        WHEN v_comp IN ('taa', 'trentino', 'altoadige', 'sudtirol', 'sudtirolo', 'trentinoaltoadige') THEN 'Trentino-Alto Adige'
        WHEN v_comp IN ('fvg', 'friuli', 'veneziagiulia', 'friuliveneziagiulia') THEN 'Friuli-Venezia Giulia'
        WHEN v_comp IN ('emilia', 'romagna', 'emiliaromagna') THEN 'Emilia-Romagna'
        WHEN v_norm = 'abruzzo' THEN 'Abruzzo'
        WHEN v_norm = 'basilicata' THEN 'Basilicata'
        WHEN v_norm = 'calabria' THEN 'Calabria'
        WHEN v_norm = 'campania' THEN 'Campania'
        WHEN v_norm = 'lazio' THEN 'Lazio'
        WHEN v_norm = 'liguria' THEN 'Liguria'
        WHEN v_norm = 'lombardia' THEN 'Lombardia'
        WHEN v_norm = 'marche' THEN 'Marche'
        WHEN v_norm = 'molise' THEN 'Molise'
        WHEN v_norm = 'piemonte' THEN 'Piemonte'
        WHEN v_norm = 'puglia' THEN 'Puglia'
        WHEN v_norm = 'sardegna' THEN 'Sardegna'
        WHEN v_norm = 'sicilia' THEN 'Sicilia'
        WHEN v_norm = 'toscana' THEN 'Toscana'
        WHEN v_norm = 'umbria' THEN 'Umbria'
        WHEN v_norm = 'veneto' THEN 'Veneto'
        ELSE TRIM(p_input)
    END;
END;
$$;

REVOKE ALL ON FUNCTION public.canonical_region_name(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.canonical_region_name(TEXT) TO anon, authenticated;

-- 3. Canonical province resolver (handles Roma Capitale, codes, historical codes)
CREATE OR REPLACE FUNCTION public.canonical_province_name(p_input TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_cleaned TEXT;
    v_norm TEXT;
    v_comp TEXT;
BEGIN
    IF p_input IS NULL OR TRIM(p_input) = '' THEN RETURN ''; END IF;

    v_cleaned := regexp_replace(TRIM(p_input), '\([A-Za-z]{2,3}\)', '', 'g');
    v_cleaned := regexp_replace(v_cleaned, '^\s*(città\s+metropolitana\s+di|citta\s+metropolitana\s+di|provincia\s+(autonoma\s+)?di)\s+', '', 'i');
    v_norm := public.normalize_search_text(v_cleaned);
    v_comp := replace(v_norm, ' ', '');

    RETURN CASE
        WHEN v_comp IN ('roma', 'romacapitale', 'rm') THEN 'Roma'
        WHEN v_comp IN ('milano', 'mi') THEN 'Milano'
        WHEN v_comp IN ('torino', 'to') THEN 'Torino'
        WHEN v_comp IN ('napoli', 'na') THEN 'Napoli'
        WHEN v_comp IN ('bari', 'ba') THEN 'Bari'
        WHEN v_comp IN ('bat', 'bt', 'barlettaandriatrani') THEN 'Barletta-Andria-Trani'
        WHEN v_comp IN ('brindisi', 'br') THEN 'Brindisi'
        WHEN v_comp IN ('foggia', 'fg') THEN 'Foggia'
        WHEN v_comp IN ('lecce', 'le') THEN 'Lecce'
        WHEN v_comp IN ('taranto', 'ta') THEN 'Taranto'
        WHEN v_comp IN ('forli', 'forlicesena', 'fc', 'fo') THEN 'Forlì-Cesena'
        WHEN v_comp IN ('reggioemilia', 'reggionellemilia', 're') THEN 'Reggio Emilia'
        WHEN v_comp IN ('reggiocalabria', 'reggiodicalabria', 'rc') THEN 'Reggio Calabria'
        WHEN v_comp IN ('pesarourbino', 'pesaroeurbino', 'pu', 'ps') THEN 'Pesaro e Urbino'
        WHEN v_comp IN ('monzabrianza', 'monzaebrianza', 'monzaedellabrianza', 'mb') THEN 'Monza e della Brianza'
        WHEN v_comp IN ('verbanocusioossola', 'vco', 'vb') THEN 'Verbano-Cusio-Ossola'
        WHEN v_comp IN ('massacarrara', 'ms') THEN 'Massa-Carrara'
        WHEN v_comp IN ('bolzano', 'bozen', 'bolzanobozen', 'bz') THEN 'Bolzano'
        WHEN v_comp IN ('aosta', 'ao', 'valledaosta', 'valdaosta', 'vda') THEN 'Valle d''Aosta'
        WHEN v_comp IN ('laquila', 'aquila', 'aq') THEN 'L''Aquila'
        WHEN v_comp IN ('laspezia', 'sp') THEN 'La Spezia'
        WHEN v_comp IN ('sassari', 'ss', 'olbiatempio', 'ot') THEN 'Sassari'
        WHEN v_comp IN ('nuoro', 'nu', 'ogliastra', 'og') THEN 'Nuoro'
        WHEN v_comp IN ('sudsardegna', 'su', 'mediocampidano', 'vs', 'carboniaiglesias', 'ci') THEN 'Sud Sardegna'
        WHEN v_comp = 'ag' THEN 'Agrigento'
        WHEN v_comp = 'al' THEN 'Alessandria'
        WHEN v_comp = 'an' THEN 'Ancona'
        WHEN v_comp = 'ap' THEN 'Ascoli Piceno'
        WHEN v_comp = 'ar' THEN 'Arezzo'
        WHEN v_comp = 'at' THEN 'Asti'
        WHEN v_comp = 'av' THEN 'Avellino'
        WHEN v_comp = 'bg' THEN 'Bergamo'
        WHEN v_comp = 'bi' THEN 'Biella'
        WHEN v_comp = 'bl' THEN 'Belluno'
        WHEN v_comp = 'bn' THEN 'Benevento'
        WHEN v_comp = 'bo' THEN 'Bologna'
        WHEN v_comp = 'bs' THEN 'Brescia'
        WHEN v_comp = 'ca' THEN 'Cagliari'
        WHEN v_comp = 'cb' THEN 'Campobasso'
        WHEN v_comp = 'ce' THEN 'Caserta'
        WHEN v_comp = 'ch' THEN 'Chieti'
        WHEN v_comp = 'cl' THEN 'Caltanissetta'
        WHEN v_comp = 'cn' THEN 'Cuneo'
        WHEN v_comp = 'co' THEN 'Como'
        WHEN v_comp = 'cr' THEN 'Cremona'
        WHEN v_comp = 'cs' THEN 'Cosenza'
        WHEN v_comp = 'ct' THEN 'Catania'
        WHEN v_comp = 'cz' THEN 'Catanzaro'
        WHEN v_comp = 'en' THEN 'Enna'
        WHEN v_comp = 'fe' THEN 'Ferrara'
        WHEN v_comp = 'fi' THEN 'Firenze'
        WHEN v_comp = 'fm' THEN 'Fermo'
        WHEN v_comp = 'fr' THEN 'Frosinone'
        WHEN v_comp = 'ge' THEN 'Genova'
        WHEN v_comp = 'go' THEN 'Gorizia'
        WHEN v_comp = 'gr' THEN 'Grosseto'
        WHEN v_comp = 'im' THEN 'Imperia'
        WHEN v_comp = 'is' THEN 'Isernia'
        WHEN v_comp = 'kr' THEN 'Crotone'
        WHEN v_comp = 'lc' THEN 'Lecco'
        WHEN v_comp = 'li' THEN 'Livorno'
        WHEN v_comp = 'lo' THEN 'Lodi'
        WHEN v_comp = 'lt' THEN 'Latina'
        WHEN v_comp = 'lu' THEN 'Lucca'
        WHEN v_comp = 'mc' THEN 'Macerata'
        WHEN v_comp = 'me' THEN 'Messina'
        WHEN v_comp = 'mn' THEN 'Mantova'
        WHEN v_comp = 'mo' THEN 'Modena'
        WHEN v_comp = 'mt' THEN 'Matera'
        WHEN v_comp = 'no' THEN 'Novara'
        WHEN v_comp = 'or' THEN 'Oristano'
        WHEN v_comp = 'pa' THEN 'Palermo'
        WHEN v_comp = 'pc' THEN 'Piacenza'
        WHEN v_comp = 'pd' THEN 'Padova'
        WHEN v_comp = 'pe' THEN 'Pescara'
        WHEN v_comp = 'pg' THEN 'Perugia'
        WHEN v_comp = 'pi' THEN 'Pisa'
        WHEN v_comp = 'pn' THEN 'Pordenone'
        WHEN v_comp = 'po' THEN 'Prato'
        WHEN v_comp = 'pr' THEN 'Parma'
        WHEN v_comp = 'pt' THEN 'Pistoia'
        WHEN v_comp = 'pv' THEN 'Pavia'
        WHEN v_comp = 'pz' THEN 'Potenza'
        WHEN v_comp = 'ra' THEN 'Ravenna'
        WHEN v_comp = 'rg' THEN 'Ragusa'
        WHEN v_comp = 'ri' THEN 'Rieti'
        WHEN v_comp = 'rn' THEN 'Rimini'
        WHEN v_comp = 'ro' THEN 'Rovigo'
        WHEN v_comp = 'sa' THEN 'Salerno'
        WHEN v_comp = 'si' THEN 'Siena'
        WHEN v_comp = 'so' THEN 'Sondrio'
        WHEN v_comp = 'sr' THEN 'Siracusa'
        WHEN v_comp = 'sv' THEN 'Savona'
        WHEN v_comp = 'te' THEN 'Teramo'
        WHEN v_comp = 'tn' THEN 'Trento'
        WHEN v_comp = 'tp' THEN 'Trapani'
        WHEN v_comp = 'tr' THEN 'Terni'
        WHEN v_comp = 'ts' THEN 'Trieste'
        WHEN v_comp = 'tv' THEN 'Treviso'
        WHEN v_comp = 'ud' THEN 'Udine'
        WHEN v_comp = 'va' THEN 'Varese'
        WHEN v_comp = 'vc' THEN 'Vercelli'
        WHEN v_comp = 've' THEN 'Venezia'
        WHEN v_comp = 'vi' THEN 'Vicenza'
        WHEN v_comp = 'vr' THEN 'Verona'
        WHEN v_comp = 'vt' THEN 'Viterbo'
        WHEN v_comp = 'vv' THEN 'Vibo Valentia'
        ELSE TRIM(v_cleaned)
    END;
END;
$$;

REVOKE ALL ON FUNCTION public.canonical_province_name(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.canonical_province_name(TEXT) TO anon, authenticated;

-- 4. Server-side paginated catalog search with strict capacity separation,
--    authorized caller counts (SECURITY INVOKER), minimal projection,
--    and explicit candidate reasons ("da confermare").
CREATE OR REPLACE FUNCTION public.search_locations_public(
    p_search TEXT DEFAULT NULL,
    p_regions TEXT[] DEFAULT NULL,
    p_provinces TEXT[] DEFAULT NULL,
    p_participants INTEGER DEFAULT NULL,
    p_overnight TEXT DEFAULT NULL,
    p_min_beds INTEGER DEFAULT NULL,
    p_min_accantonamento INTEGER DEFAULT NULL,
    p_has_kitchen BOOLEAN DEFAULT FALSE,
    p_has_green_space BOOLEAN DEFAULT FALSE,
    p_has_water BOOLEAN DEFAULT FALSE,
    p_has_heating BOOLEAN DEFAULT FALSE,
    p_has_disabled_access BOOLEAN DEFAULT FALSE,
    p_has_poles BOOLEAN DEFAULT FALSE,
    p_branches TEXT[] DEFAULT NULL,
    p_activities TEXT[] DEFAULT NULL,
    p_staleness INTEGER[] DEFAULT NULL,
    p_include_candidates BOOLEAN DEFAULT FALSE,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 24
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_search TEXT := public.normalize_search_text(p_search);
    v_search_compact TEXT := replace(v_search, ' ', '');
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_page_size INTEGER := LEAST(100, GREATEST(1, COALESCE(p_page_size, 24)));
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_overnight TEXT := COALESCE(NULLIF(TRIM(lower(p_overnight)), ''), 'any');
    v_need_beds BOOLEAN := (v_overnight = 'beds' OR COALESCE(p_min_beds, 0) > 0);
    v_need_acc BOOLEAN := (v_overnight = 'accantonamento' OR COALESCE(p_min_accantonamento, 0) > 0);
    v_need_tents BOOLEAN := (v_overnight = 'tents');
    v_req_beds INTEGER := COALESCE(NULLIF(p_min_beds, 0), CASE WHEN v_need_beds THEN p_participants ELSE NULL END);
    v_req_acc INTEGER := COALESCE(NULLIF(p_min_accantonamento, 0), CASE WHEN v_need_acc THEN p_participants ELSE NULL END);
    v_reg_norms TEXT[];
    v_prov_norms TEXT[];
    v_branch_acts TEXT[];
    v_result JSONB;
BEGIN
    SELECT array_agg(public.normalize_search_text(public.canonical_region_name(r)))
    INTO v_reg_norms
    FROM unnest(COALESCE(p_regions, ARRAY[]::TEXT[])) r
    WHERE TRIM(r) <> '';

    SELECT array_agg(public.normalize_search_text(public.canonical_province_name(p)))
    INTO v_prov_norms
    FROM unnest(COALESCE(p_provinces, ARRAY[]::TEXT[])) p
    WHERE TRIM(p) <> '';

    SELECT array_agg(act)
    INTO v_branch_acts
    FROM (
        SELECT unnest(CASE b
            WHEN 'L/C' THEN ARRAY['Caccia giungla', 'Caccia primaverile', 'Caccia di Accettazione', 'Caccia invernale', 'Vacanze di Branco']
            WHEN 'E/G' THEN ARRAY['Campo invernale', 'Campo primaverile', 'San Giorgio', 'Campo estivo']
            WHEN 'R/S' THEN ARRAY['Route invernale', 'Route primaverile', 'Route estiva']
            WHEN 'Co.Ca.' THEN ARRAY['Pernotto comunità capi']
            WHEN 'Gruppo' THEN ARRAY['Uscita di apertura', 'Campo di gruppo']
            ELSE ARRAY[]::TEXT[]
        END) AS act
        FROM unnest(COALESCE(p_branches, ARRAY[]::TEXT[])) b
    ) sub;

    WITH evaluated AS (
        SELECT
            lp.id,
            lp.name,
            lp.region,
            lp.province,
            lp.commune,
            lp.address,
            lp.activities,
            lp.quick_note,
            lp.coordinates,
            lp.google_maps_link,
            lp.beds,
            lp.accantonamento_capacity,
            lp.bathrooms,
            lp.has_tents,
            lp.has_refectory,
            lp.has_rover_service,
            lp.has_church,
            lp.has_green_space,
            lp.has_equipped_kitchen,
            lp.has_poles,
            lp.has_disabled_access,
            lp.has_heating,
            lp.has_water_points,
            lp.truck_distance,
            lp.restrictions,
            lp.website,
            lp.facebook,
            lp.instagram,
            lp.pricing,
            lp.availability_status,
            lp.avg_rating,
            lp.reviews_count,
            lp.price_category,
            lp.views_count,
            lp.last_updated_at,
            lp.last_updated_by,
            lp.created_at,
            -- Candidate reasons array (non-empty => candidate, empty => confirmed)
            array_remove(ARRAY[
                CASE WHEN v_need_beds AND lp.beds IS NULL THEN
                    CASE WHEN v_req_beds IS NOT NULL THEN 'Posti letto (min. ' || v_req_beds || ') da confermare' ELSE 'Numero posti letto da confermare' END
                END,
                CASE WHEN v_need_acc AND lp.accantonamento_capacity IS NULL THEN
                    CASE WHEN v_req_acc IS NOT NULL THEN 'Posti al coperto (min. ' || v_req_acc || ') da confermare' ELSE 'Capienza al coperto da confermare' END
                END,
                CASE WHEN v_need_tents AND lp.has_tents IS NULL THEN 'Disponibilità spazio tende da confermare'
                     WHEN v_need_tents AND lp.has_tents = true AND COALESCE(p_participants, 0) > 0 AND NOT v_need_beds AND NOT v_need_acc THEN 'Capienza tende per ' || p_participants || ' persone da confermare'
                END,
                CASE WHEN COALESCE(p_participants, 0) > 0 AND NOT v_need_beds AND NOT v_need_acc AND NOT v_need_tents
                          AND COALESCE(lp.beds, -1) < p_participants
                          AND COALESCE(lp.accantonamento_capacity, -1) < p_participants THEN
                    CASE WHEN lp.has_tents = true THEN 'Capienza per ' || p_participants || ' persone in tenda da confermare'
                         WHEN lp.beds IS NULL OR lp.accantonamento_capacity IS NULL THEN 'Capienza per ' || p_participants || ' persone da confermare'
                    END
                END,
                CASE WHEN p_has_kitchen AND lp.has_equipped_kitchen IS NULL THEN 'Cucina attrezzata da confermare' END,
                CASE WHEN p_has_green_space AND lp.has_green_space IS NULL THEN 'Spazio verde da confermare' END,
                CASE WHEN p_has_water AND lp.has_water_points IS NULL THEN 'Punti d''acqua potabile da confermare' END,
                CASE WHEN p_has_heating AND lp.has_heating IS NULL THEN 'Riscaldamento da confermare' END,
                CASE WHEN p_has_disabled_access AND lp.has_disabled_access IS NULL THEN 'Accesso disabili da confermare' END,
                CASE WHEN p_has_poles AND lp.has_poles IS NULL THEN 'Pali da costruzione da confermare' END
            ], NULL) AS candidate_reasons,
            (
                CASE WHEN v_search = '' THEN 0
                     WHEN public.normalize_search_text(lp.name) = v_search THEN 100
                     WHEN public.normalize_search_text(lp.name) LIKE '%' || v_search || '%' THEN 50
                     WHEN public.normalize_search_text(lp.commune) LIKE '%' || v_search || '%' THEN 35
                     ELSE 15
                END
            ) AS relevance_score
        FROM public.locations_public lp
        WHERE
            -- Text search
            (
                v_search = ''
                OR public.normalize_search_text(lp.name) LIKE '%' || v_search || '%'
                OR replace(public.normalize_search_text(lp.name), ' ', '') LIKE '%' || v_search_compact || '%'
                OR public.normalize_search_text(lp.commune) LIKE '%' || v_search || '%'
                OR replace(public.normalize_search_text(lp.commune), ' ', '') LIKE '%' || v_search_compact || '%'
                OR public.normalize_search_text(public.canonical_province_name(lp.province)) LIKE '%' || v_search || '%'
                OR public.normalize_search_text(public.canonical_province_name(lp.province)) = public.normalize_search_text(public.canonical_province_name(p_search))
                OR public.normalize_search_text(public.canonical_region_name(lp.region)) LIKE '%' || v_search || '%'
                OR public.normalize_search_text(public.canonical_region_name(lp.region)) = public.normalize_search_text(public.canonical_region_name(p_search))
                OR public.normalize_search_text(lp.quick_note) LIKE '%' || v_search || '%'
                OR public.normalize_search_text(lp.address) LIKE '%' || v_search || '%'
                OR (
                    position(' ' IN v_search) > 0
                    AND NOT EXISTS (
                        SELECT 1
                        FROM unnest(string_to_array(v_search, ' ')) tok
                        WHERE tok <> ''
                          AND (
                              public.normalize_search_text(
                                  COALESCE(lp.name, '') || ' ' || COALESCE(lp.commune, '') || ' ' ||
                                  COALESCE(public.canonical_province_name(lp.province), '') || ' ' ||
                                  COALESCE(public.canonical_region_name(lp.region), '') || ' ' ||
                                  COALESCE(lp.address, '') || ' ' || COALESCE(lp.quick_note, '')
                              )
                          ) NOT LIKE '%' || tok || '%'
                    )
                )
            )
            -- Geography
            AND (
                v_reg_norms IS NULL OR cardinality(v_reg_norms) = 0
                OR public.normalize_search_text(public.canonical_region_name(lp.region)) = ANY(v_reg_norms)
            )
            AND (
                v_prov_norms IS NULL OR cardinality(v_prov_norms) = 0
                OR public.normalize_search_text(public.canonical_province_name(lp.province)) = ANY(v_prov_norms)
            )
            -- Overnight strict contradictions excluded
            AND (NOT v_need_beds OR lp.beds IS NULL OR (lp.beds > 0 AND (v_req_beds IS NULL OR lp.beds >= v_req_beds)))
            AND (NOT v_need_acc OR lp.accantonamento_capacity IS NULL OR (lp.accantonamento_capacity > 0 AND (v_req_acc IS NULL OR lp.accantonamento_capacity >= v_req_acc)))
            AND (NOT v_need_tents OR lp.has_tents IS NULL OR lp.has_tents = true)
            AND (
                COALESCE(p_participants, 0) <= 0 OR v_need_beds OR v_need_acc OR v_need_tents
                OR COALESCE(lp.beds, 0) >= p_participants
                OR COALESCE(lp.accantonamento_capacity, 0) >= p_participants
                OR lp.has_tents = true
                OR lp.beds IS NULL
                OR lp.accantonamento_capacity IS NULL
            )
            -- Services (exclude false AND always exclude non-potable water on water filter)
            AND (NOT p_has_kitchen OR lp.has_equipped_kitchen IS NULL OR lp.has_equipped_kitchen = true)
            AND (NOT p_has_green_space OR lp.has_green_space IS NULL OR lp.has_green_space = true)
            AND (
                NOT p_has_water
                OR (
                    (lp.has_water_points IS NULL OR lp.has_water_points = true)
                    AND NOT EXISTS (
                        SELECT 1 FROM unnest(COALESCE(lp.restrictions, ARRAY[]::TEXT[])) r
                        WHERE lower(r) LIKE '%acqua non potabile%'
                    )
                )
            )
            AND (NOT p_has_heating OR lp.has_heating IS NULL OR lp.has_heating = true)
            AND (NOT p_has_disabled_access OR lp.has_disabled_access IS NULL OR lp.has_disabled_access = true)
            AND (NOT p_has_poles OR lp.has_poles IS NULL OR lp.has_poles = true)
            -- Branches & Activities
            AND (
                v_branch_acts IS NULL OR cardinality(v_branch_acts) = 0
                OR COALESCE(lp.activities, ARRAY[]::TEXT[]) && v_branch_acts
            )
            AND (
                p_activities IS NULL OR cardinality(p_activities) = 0
                OR COALESCE(lp.activities, ARRAY[]::TEXT[]) && p_activities
            )
            -- Staleness
            AND (
                p_staleness IS NULL OR cardinality(p_staleness) = 0
                OR (CASE
                    WHEN lp.last_updated_at IS NULL THEN 3
                    WHEN extract(epoch FROM (now() - lp.last_updated_at)) / 86400.0 < 365 THEN 0
                    WHEN extract(epoch FROM (now() - lp.last_updated_at)) / 86400.0 < 730 THEN 1
                    WHEN extract(epoch FROM (now() - lp.last_updated_at)) / 86400.0 < 1095 THEN 2
                    ELSE 3
                END) = ANY(p_staleness)
            )
    ),
    scoped AS (
        SELECT
            e.*,
            CASE WHEN cardinality(e.candidate_reasons) > 0 THEN 'candidate' ELSE 'confirmed' END AS match_status
        FROM evaluated e
        WHERE p_include_candidates OR cardinality(e.candidate_reasons) = 0
    ),
    counts AS (
        SELECT
            (SELECT COUNT(*) FROM evaluated WHERE cardinality(candidate_reasons) = 0) AS confirmed_count,
            (SELECT COUNT(*) FROM evaluated WHERE cardinality(candidate_reasons) > 0) AS candidate_available_count,
            (SELECT COUNT(*) FROM scoped) AS total_count,
            (SELECT COUNT(*) FROM scoped WHERE match_status = 'candidate') AS candidate_count,
            (SELECT COUNT(*) FROM scoped WHERE coordinates IS NOT NULL AND (coordinates->>'lat') IS NOT NULL AND (coordinates->>'lng') IS NOT NULL) AS mapped_verified_count
    ),
    paged AS (
        SELECT
            s.id, s.name, s.region, s.province, s.commune, s.address,
            s.activities, s.quick_note, s.coordinates, s.google_maps_link,
            s.beds, s.accantonamento_capacity, s.bathrooms,
            s.has_tents, s.has_refectory, s.has_rover_service, s.has_church,
            s.has_green_space, s.has_equipped_kitchen, s.has_poles,
            s.has_disabled_access, s.has_heating, s.has_water_points,
            s.truck_distance, s.restrictions, s.website, s.facebook, s.instagram,
            s.pricing, s.availability_status, s.avg_rating, s.reviews_count,
            s.price_category, s.views_count, s.last_updated_at, s.last_updated_by,
            s.created_at, s.match_status, s.candidate_reasons
        FROM scoped s
        ORDER BY
            (s.match_status = 'confirmed') DESC,
            s.relevance_score DESC,
            COALESCE(s.last_updated_at, s.created_at) DESC NULLS LAST,
            s.created_at DESC NULLS LAST,
            s.id ASC
        LIMIT v_page_size
        OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'items', COALESCE((SELECT jsonb_agg(to_jsonb(p)) FROM paged p), '[]'::jsonb),
        'confirmedCount', (SELECT confirmed_count FROM counts),
        'candidateCount', (SELECT candidate_count FROM counts),
        'candidateAvailableCount', (SELECT candidate_available_count FROM counts),
        'totalCount', (SELECT total_count FROM counts),
        'mappedVerifiedCount', (SELECT mapped_verified_count FROM counts),
        'unmappedCount', GREATEST(0, (SELECT total_count - mapped_verified_count FROM counts)),
        'page', v_page,
        'pageSize', v_page_size
    ) INTO v_result;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.search_locations_public(
    TEXT, TEXT[], TEXT[], INTEGER, TEXT, INTEGER, INTEGER,
    BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN,
    TEXT[], TEXT[], INTEGER[], BOOLEAN, INTEGER, INTEGER
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.search_locations_public(
    TEXT, TEXT[], TEXT[], INTEGER, TEXT, INTEGER, INTEGER,
    BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN,
    TEXT[], TEXT[], INTEGER[], BOOLEAN, INTEGER, INTEGER
) TO anon, authenticated;

-- 5. Minimal map pins RPC sharing the exact authorized search filters & counts
CREATE OR REPLACE FUNCTION public.get_locations_map_pins(
    p_search TEXT DEFAULT NULL,
    p_regions TEXT[] DEFAULT NULL,
    p_provinces TEXT[] DEFAULT NULL,
    p_participants INTEGER DEFAULT NULL,
    p_overnight TEXT DEFAULT NULL,
    p_min_beds INTEGER DEFAULT NULL,
    p_min_accantonamento INTEGER DEFAULT NULL,
    p_has_kitchen BOOLEAN DEFAULT FALSE,
    p_has_green_space BOOLEAN DEFAULT FALSE,
    p_has_water BOOLEAN DEFAULT FALSE,
    p_has_heating BOOLEAN DEFAULT FALSE,
    p_has_disabled_access BOOLEAN DEFAULT FALSE,
    p_has_poles BOOLEAN DEFAULT FALSE,
    p_branches TEXT[] DEFAULT NULL,
    p_activities TEXT[] DEFAULT NULL,
    p_staleness INTEGER[] DEFAULT NULL,
    p_include_candidates BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_full JSONB;
    v_all_items JSONB := '[]'::jsonb;
    v_page INTEGER := 1;
    v_total INTEGER := 0;
    v_chunk JSONB;
BEGIN
    v_full := public.search_locations_public(
        p_search, p_regions, p_provinces, p_participants, p_overnight,
        p_min_beds, p_min_accantonamento,
        p_has_kitchen, p_has_green_space, p_has_water, p_has_heating,
        p_has_disabled_access, p_has_poles,
        p_branches, p_activities, p_staleness,
        p_include_candidates, 1, 100
    );

    v_total := COALESCE((v_full->>'totalCount')::INTEGER, 0);
    v_chunk := v_full->'items';
    v_all_items := COALESCE(v_chunk, '[]'::jsonb);

    WHILE jsonb_array_length(v_all_items) < v_total AND v_page < 30 LOOP
        v_page := v_page + 1;
        v_chunk := (public.search_locations_public(
            p_search, p_regions, p_provinces, p_participants, p_overnight,
            p_min_beds, p_min_accantonamento,
            p_has_kitchen, p_has_green_space, p_has_water, p_has_heating,
            p_has_disabled_access, p_has_poles,
            p_branches, p_activities, p_staleness,
            p_include_candidates, v_page, 100
        ))->'items';
        EXIT WHEN v_chunk IS NULL OR jsonb_array_length(v_chunk) = 0;
        v_all_items := v_all_items || v_chunk;
    END LOOP;

    RETURN jsonb_build_object(
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', el->>'id',
                'name', el->>'name',
                'region', el->>'region',
                'province', el->>'province',
                'commune', el->>'commune',
                'address', el->>'address',
                'coordinates', el->'coordinates',
                'google_maps_link', el->'google_maps_link',
                'beds', el->'beds',
                'accantonamento_capacity', el->'accantonamento_capacity',
                'has_tents', el->'has_tents',
                'has_heating', el->'has_heating',
                'has_water_points', el->'has_water_points',
                'has_disabled_access', el->'has_disabled_access',
                'truck_distance', el->'truck_distance',
                'restrictions', el->'restrictions',
                'pricing', el->'pricing',
                'avg_rating', el->'avg_rating',
                'reviews_count', el->'reviews_count',
                'match_status', el->'match_status',
                'candidate_reasons', el->'candidate_reasons'
            ))
            FROM jsonb_array_elements(v_all_items) el
        ), '[]'::jsonb),
        'confirmedCount', v_full->'confirmedCount',
        'candidateCount', v_full->'candidateCount',
        'candidateAvailableCount', v_full->'candidateAvailableCount',
        'totalCount', v_full->'totalCount',
        'mappedVerifiedCount', v_full->'mappedVerifiedCount',
        'unmappedCount', v_full->'unmappedCount'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_locations_map_pins(
    TEXT, TEXT[], TEXT[], INTEGER, TEXT, INTEGER, INTEGER,
    BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN,
    TEXT[], TEXT[], INTEGER[], BOOLEAN
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_locations_map_pins(
    TEXT, TEXT[], TEXT[], INTEGER, TEXT, INTEGER, INTEGER,
    BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN,
    TEXT[], TEXT[], INTEGER[], BOOLEAN
) TO anon, authenticated;
