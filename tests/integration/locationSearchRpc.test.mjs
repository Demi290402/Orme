import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockSupabaseServer } from '../fixtures/mockSupabaseServer.mjs';
import { SYNTHETIC_IDS, SYNTHETIC_PASSWORD } from '../fixtures/dataset.mjs';

let srv;
let baseUrl;
const tokens = {};

async function loginAs(email) {
    const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: SYNTHETIC_PASSWORD }),
    });
    assert.equal(res.status, 200, `Login failed for ${email}`);
    const data = await res.json();
    return data.access_token;
}

async function callRpc(name, payload, role = 'ospite') {
    const headers = { 'Content-Type': 'application/json' };
    if (role !== 'ospite') {
        headers.Authorization = `Bearer ${tokens[role]}`;
    }
    const res = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    });
    assert.equal(res.status, 200, `RPC ${name} returned ${res.status} for role ${role}`);
    return res.json();
}

test.before(async () => {
    srv = createMockSupabaseServer();
    const info = await srv.listen(0);
    baseUrl = info.url;
    tokens.nogroup = await loginAs('nogroup@synthetic.orme.test');
    tokens.pending_a = await loginAs('pending-a@synthetic.orme.test');
    tokens.member_a = await loginAs('member-a@synthetic.orme.test');
    tokens.admin_a = await loginAs('admin-a@synthetic.orme.test');
    tokens.member_b = await loginAs('member-b@synthetic.orme.test');
    tokens.revoked_a = await loginAs('revoked-a@synthetic.orme.test');
});

test.after(async () => {
    if (srv) await srv.close();
});

test('paginazione server > 1.000 righe: tutte le pagine raggiungibili, #1049 trovabile e zero duplicati', async () => {
    const page1 = await callRpc('search_locations_public', { p_page: 1, p_page_size: 24 }, 'ospite');
    assert.equal(page1.totalCount, 1050);
    assert.equal(page1.items.length, 24);

    const page2 = await callRpc('search_locations_public', { p_page: 2, p_page_size: 24 }, 'ospite');
    assert.equal(page2.page, 2);
    assert.equal(page2.items.length, 24);

    const seenIds = new Set();
    let found1049 = false;
    const totalPages = Math.ceil(page1.totalCount / 24);
    assert.equal(totalPages, 44);

    for (let p = 1; p <= totalPages; p++) {
        const res = p === 1 ? page1 : p === 2 ? page2 : await callRpc('search_locations_public', { p_page: p, p_page_size: 24 }, 'ospite');
        assert.equal(res.totalCount, 1050);
        for (const item of res.items) {
            assert.ok(!seenIds.has(item.id), `Duplicato trovato fra pagine: ${item.id}`);
            seenIds.add(item.id);
            if (item.name.includes('#1049')) found1049 = true;
        }
    }

    assert.equal(seenIds.size, 1050);
    assert.equal(found1049, true, 'Il record #1049 oltre i primi 1.000 deve essere raggiungibile via paginazione');

    // Anche ricercabile direttamente sul server
    const direct1049 = await callRpc('search_locations_public', { p_search: '#1049', p_page: 1, p_page_size: 24 }, 'ospite');
    assert.equal(direct1049.totalCount, 1);
    assert.ok(direct1049.items[0].name.includes('#1049'));
});

test('totali e visibilità rispettano il perimetro autorizzato (ospite/altro gruppo/revocato vs membro gruppo A)', async () => {
    for (const role of ['ospite', 'nogroup', 'pending_a', 'revoked_a', 'member_b']) {
        const res = await callRpc('search_locations_public', { p_page: 1, p_page_size: 10 }, role);
        assert.equal(res.totalCount, 1050, `Role ${role} must see only 1050 public rows`);
        const hiddenSearch = await callRpc('search_locations_public', { p_search: 'Bozza Riservata Solo Alfa 1' }, role);
        assert.equal(hiddenSearch.totalCount, 0, `Role ${role} must NOT see GROUP_DRAFT_101`);
    }

    for (const role of ['member_a', 'admin_a']) {
        const res = await callRpc('search_locations_public', { p_page: 1, p_page_size: 10 }, role);
        assert.equal(res.totalCount, 1051, `Active member ${role} sees 1050 public + 1 group draft`);
        const draftSearch = await callRpc('search_locations_public', { p_search: 'Bozza Riservata Solo Alfa 1' }, role);
        assert.equal(draftSearch.totalCount, 1);
        assert.equal(draftSearch.items[0].id, SYNTHETIC_IDS.LOCATIONS.GROUP_DRAFT_101);
    }
});

test('proiezione minima server esclude sempre recapiti e campi personali dalla ricerca pubblica', async () => {
    const res = await callRpc('search_locations_public', { p_search: 'Santa Giusta', p_page: 1, p_page_size: 10 }, 'ospite');
    assert.equal(res.totalCount, 1);
    const item = res.items[0];
    assert.equal(item.id, SYNTHETIC_IDS.LOCATIONS.SANTA_GIUSTA_SYNTH);

    const serialized = JSON.stringify(res).toLowerCase();
    assert.ok(!('contacts' in item));
    assert.ok(!('email' in item));
    assert.ok(!('emails' in item));
    assert.ok(!serialized.includes('referente.sintetico'));
    assert.ok(!serialized.includes('3990000'));

    const pins = await callRpc('get_locations_map_pins', { p_search: 'Santa Giusta', p_limit: 50 }, 'ospite');
    assert.equal(pins.totalCount, 1);
    assert.equal(pins.mappedVerifiedCount, 1);
    assert.ok(!('contacts' in pins.items[0]));
    assert.ok(!('email' in pins.items[0]));
});

test('filtri composti Puglia + 24 + letti + cucina + riscaldamento + candidati + accenti/alias + mappa onesta', async () => {
    const strict = await callRpc(
        'search_locations_public',
        {
            p_regions: ['Puglia'],
            p_participants: 24,
            p_overnight: 'beds',
            p_has_kitchen: true,
            p_has_heating: true,
            p_include_candidates: false,
        },
        'ospite'
    );
    assert.ok(strict.items.some((i) => i.id === SYNTHETIC_IDS.LOCATIONS.BEDS_20_30));
    assert.ok(!strict.items.some((i) => i.id === SYNTHETIC_IDS.LOCATIONS.PUGLIA_CANDIDATE));
    assert.ok(strict.candidateAvailableCount >= 1);

    const withCand = await callRpc(
        'search_locations_public',
        {
            p_regions: ['Puglia'],
            p_participants: 24,
            p_overnight: 'beds',
            p_has_kitchen: true,
            p_has_heating: true,
            p_include_candidates: true,
            p_page_size: 100,
        },
        'ospite'
    );
    const cand = withCand.items.find((i) => i.id === SYNTHETIC_IDS.LOCATIONS.PUGLIA_CANDIDATE);
    assert.ok(cand, 'Candidate Masseria Puglia Da Confermare deve comparire con p_include_candidates=true');
    assert.equal(cand.match_status, 'candidate');
    assert.ok(cand.candidate_reasons.some((r) => r.includes('da confermare')));

    // Acqua non potabile esclusa
    const waterSearch = await callRpc(
        'search_locations_public',
        { p_search: 'Sorgente Non Potabile', p_has_water: true, p_include_candidates: true },
        'ospite'
    );
    assert.equal(waterSearch.totalCount, 0);

    // Accenti, apostrofi, alias provincia e abbreviazione S.
    const forliRes = await callRpc('search_locations_public', { p_search: 'forli' }, 'ospite');
    assert.ok(forliRes.items.some((i) => i.id === SYNTHETIC_IDS.LOCATIONS.FORLI_ACCENT));

    const romaAliasRes = await callRpc('search_locations_public', { p_provinces: ['Roma Capitale'] }, 'ospite');
    assert.ok(romaAliasRes.items.some((i) => i.id === SYNTHETIC_IDS.LOCATIONS.ROMA_ALIAS));

    const abbrRes = await callRpc('search_locations_public', { p_search: 'S. Giovanni' }, 'ospite');
    assert.ok(abbrRes.items.some((i) => i.id === SYNTHETIC_IDS.LOCATIONS.HOMONYM_1));

    // Mappa conta onestamente schede senza coordinate (NO_COORDS / CANDIDATE_POS)
    const noCoordsSearch = await callRpc('search_locations_public', { p_search: 'Senza Coordinate' }, 'ospite');
    assert.equal(noCoordsSearch.totalCount, 1);
    assert.equal(noCoordsSearch.mappedVerifiedCount, 0);
    assert.equal(noCoordsSearch.unmappedCount, 1);

    const noCoordsPins = await callRpc('get_locations_map_pins', { p_search: 'Senza Coordinate' }, 'ospite');
    assert.equal(noCoordsPins.totalCount, 1);
    assert.equal(noCoordsPins.mappedVerifiedCount, 0);
    assert.equal(noCoordsPins.unmappedCount, 1);
    assert.equal(noCoordsPins.items.length, 0);
});
