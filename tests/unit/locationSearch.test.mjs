import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let searchMod;
let tmpOutFile;

test.before(async () => {
    tmpOutFile = path.join(os.tmpdir(), `orme-location-search-test-${Date.now()}.mjs`);
    await esbuild.build({
        entryPoints: [path.resolve('src/lib/locationSearch.ts')],
        outfile: tmpOutFile,
        bundle: true,
        format: 'esm',
        platform: 'node',
    });
    searchMod = await import(pathToFileURL(tmpOutFile).href);
});

test.after(() => {
    try {
        if (tmpOutFile && fs.existsSync(tmpOutFile)) fs.unlinkSync(tmpOutFile);
    } catch {
        // ignore cleanup
    }
});

function makeBaseLocation(overrides = {}) {
    return {
        id: '00000000-0000-4000-8000-000000000100',
        name: 'Casa Scout Test',
        region: 'Puglia',
        province: 'Foggia',
        commune: 'San Giovanni Rotondo',
        activities: ['Vacanze di Branco'],
        quickNote: 'Nota breve di test',
        beds: 24,
        accantonamentoCapacity: 15,
        bathrooms: 3,
        hasTents: false,
        hasRefectory: true,
        hasRoverService: false,
        hasChurch: false,
        hasGreenSpace: true,
        hasEquippedKitchen: true,
        hasPoles: false,
        hasDisabledAccess: true,
        hasHeating: true,
        hasWaterPoints: true,
        restrictions: [],
        contacts: [],
        avgRating: 4.5,
        reviewsCount: 1,
        priceCategory: 2,
        lastUpdatedAt: '2026-10-01T10:00:00.000Z',
        lastUpdatedBy: 'user-1',
        ...overrides,
    };
}

test('normalizeSearchText e textMatchesQuery tollerano maiuscole, accenti, apostrofi e abbreviazioni', () => {
    assert.equal(searchMod.normalizeSearchText("Forlì-Cesena"), 'forli cesena');
    assert.equal(searchMod.normalizeSearchText("Sant’Agata Feltria"), 'sant agata feltria');
    assert.equal(searchMod.compactSearchText("L'Aquila"), 'laquila');

    assert.equal(searchMod.textMatchesQuery("Casa Forlì Sant'Agata", 'forli'), true);
    assert.equal(searchMod.textMatchesQuery("Casa Forlì Sant'Agata", 'FORLI'), true);
    assert.equal(searchMod.textMatchesQuery("Sant'Agata Feltria", 'SantAgata'), true);
    assert.equal(searchMod.textMatchesQuery("L'Aquila", 'laquila'), true);
    assert.equal(searchMod.textMatchesQuery('Base San Severo', 'S. Severo'), true);
    assert.equal(searchMod.textMatchesQuery("Base Sant'Agata", 'S. Agata'), true);
    assert.equal(searchMod.textMatchesQuery('Pescasseroli', 'Monopoli'), false);
});

test('canonicalizeRegion e canonicalizeProvince unificano alias, codici e deduplicano varianti sporche', () => {
    assert.equal(searchMod.canonicalizeRegion('vda'), "Valle d'Aosta");
    assert.equal(searchMod.canonicalizeRegion('Valle d Aosta'), "Valle d'Aosta");
    assert.equal(searchMod.canonicalizeRegion('TAA'), 'Trentino-Alto Adige');
    assert.equal(searchMod.canonicalizeRegion('fvg'), 'Friuli-Venezia Giulia');
    assert.equal(searchMod.canonicalizeRegion('emilia'), 'Emilia-Romagna');

    assert.equal(searchMod.canonicalizeProvince('Roma Capitale'), 'Roma');
    assert.equal(searchMod.canonicalizeProvince('rm'), 'Roma');
    assert.equal(searchMod.canonicalizeProvince('BAT'), 'Barletta-Andria-Trani');
    assert.equal(searchMod.canonicalizeProvince('fo'), 'Forlì-Cesena');
    assert.equal(searchMod.canonicalizeProvince('FC'), 'Forlì-Cesena');
    assert.equal(searchMod.canonicalizeProvince('LAquila'), "L'Aquila");

    assert.equal(searchMod.formatProvinceLabel('Roma Capitale'), 'Roma (RM)');
    assert.equal(searchMod.formatProvinceLabel('Forli Cesena'), 'Forlì-Cesena (FC)');

    assert.deepEqual(
        searchMod.deduplicateProvinces(['Roma', 'Roma Capitale', 'RM', 'Forli', 'Forlì-Cesena', 'FC']),
        ['Forlì-Cesena', 'Roma']
    );
});

test('evaluateLocationMatch distingue rigidamente posti letto, spazio al coperto e tende', () => {
    const baseMonteChiaro = makeBaseLocation({
        id: '11111111-1111-4111-8111-000000000001',
        name: 'Casa Scout Monte Chiaro',
        beds: 24,
        accantonamentoCapacity: 15,
        hasTents: false,
    });

    const resBeds = searchMod.evaluateLocationMatch(baseMonteChiaro, {
        selectedRegions: ['Puglia'],
        participants: 24,
        overnightMode: 'beds',
        hasEquippedKitchen: true,
        hasHeating: true,
    });
    assert.equal(resBeds.matched, true);
    assert.equal(resBeds.matchStatus, 'confirmed');

    // 24 persone al coperto NON devono essere soddisfatte da 24 letti se accantonamentoCapacity = 15
    const resAcc = searchMod.evaluateLocationMatch(baseMonteChiaro, {
        selectedRegions: ['Puglia'],
        participants: 24,
        overnightMode: 'accantonamento',
    });
    assert.equal(resAcc.matched, false);

    // Richiesta tende deve escludere chi ha hasTents === false
    const resTents = searchMod.evaluateLocationMatch(baseMonteChiaro, {
        selectedRegions: ['Puglia'],
        participants: 24,
        overnightMode: 'tents',
    });
    assert.equal(resTents.matched, false);
});

test('candidati con dati da confermare restano separati dalle corrispondenze certe e acqua non potabile resta esclusa', () => {
    const candidatePuglia = makeBaseLocation({
        id: '11111111-1111-4111-8111-000000000008',
        name: 'Masseria Puglia Da Confermare',
        beds: undefined,
        accantonamentoCapacity: undefined,
        hasTents: false,
        hasHeating: undefined,
        hasDisabledAccess: undefined,
    });

    const nonPotable = makeBaseLocation({
        id: '11111111-1111-4111-8111-000000000003',
        name: 'Terreno Sorgente Non Potabile',
        region: 'Umbria',
        province: 'Perugia',
        commune: 'Norcia',
        beds: 0,
        accantonamentoCapacity: 0,
        hasTents: true,
        hasWaterPoints: true,
        restrictions: ['Acqua non potabile'],
    });

    const withoutCandidates = searchMod.runClientCatalogSearch([candidatePuglia, nonPotable], {
        selectedRegions: ['Puglia'],
        participants: 24,
        overnightMode: 'beds',
        hasHeating: true,
        includeCandidates: false,
    });
    assert.equal(withoutCandidates.totalCount, 0);
    assert.equal(withoutCandidates.confirmedCount, 0);
    assert.equal(withoutCandidates.candidateAvailableCount, 1);

    const withCandidates = searchMod.runClientCatalogSearch([candidatePuglia, nonPotable], {
        selectedRegions: ['Puglia'],
        participants: 24,
        overnightMode: 'beds',
        hasHeating: true,
        includeCandidates: true,
    });
    assert.equal(withCandidates.totalCount, 1);
    assert.equal(withCandidates.confirmedCount, 0);
    assert.equal(withCandidates.candidateCount, 1);
    assert.equal(withCandidates.items[0].matchStatus, 'candidate');
    assert.ok(withCandidates.items[0].candidateReasons.some((r) => r.includes('da confermare')));

    // Acqua non potabile non passa mai il filtro hasWaterPoints nemmeno includendo i candidati
    const waterSearch = searchMod.runClientCatalogSearch([nonPotable], {
        hasWaterPoints: true,
        includeCandidates: true,
    });
    assert.equal(waterSearch.totalCount, 0);
});

test('persistenza URL non sensibile serializza e ripristina i filtri senza PII', () => {
    assert.equal(searchMod.parseSearchFiltersFromUrl(''), null);
    assert.equal(searchMod.parseSearchFiltersFromUrl('?transport=true'), null);

    const state = {
        ...searchMod.createDefaultSearchFilterState('list'),
        searchTerm: "Sant'Agata",
        viewMode: 'map',
        selectedRegions: ['Puglia'],
        selectedProvinces: ['Roma Capitale'],
        participants: 24,
        overnightMode: 'beds',
        hasEquippedKitchen: true,
        hasHeating: true,
        includeCandidates: true,
        page: 2,
    };

    const query = searchMod.serializeSearchFiltersToUrl(state, 'list');
    assert.ok(!query.includes('@'));
    assert.ok(!query.toLowerCase().includes('email'));

    const parsed = searchMod.parseSearchFiltersFromUrl(query, 'list');
    assert.ok(parsed);
    assert.equal(parsed.selectedStaleness, undefined);
    assert.equal(parsed.searchTerm, "Sant'Agata");
    assert.equal(parsed.viewMode, 'map');
    assert.deepEqual(parsed.selectedRegions, ['Puglia']);
    assert.deepEqual(parsed.selectedProvinces, ['Roma']);
    assert.equal(parsed.participants, 24);
    assert.equal(parsed.overnightMode, 'beds');
    assert.equal(parsed.hasEquippedKitchen, true);
    assert.equal(parsed.hasHeating, true);
    assert.equal(parsed.includeCandidates, true);
    assert.equal(parsed.page, 2);
});
