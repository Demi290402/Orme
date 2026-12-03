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

function api(path, { method = 'GET', role = 'ospite', body, headers = {} } = {}) {
    const h = { 'Content-Type': 'application/json', ...headers };
    if (role !== 'ospite') {
        h.Authorization = `Bearer ${tokens[role]}`;
    }
    return fetch(`${baseUrl}${path}`, {
        method,
        headers: h,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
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
    tokens.homonym_a = await loginAs('member-alfa-toscana@synthetic.orme.test');
});

test.after(async () => {
    await srv.close();
});

test('Santa Giusta sintetico & catalogo >1000: campi privati ASSENTI per ospite e non-attivi, ammessi per attivi', async () => {
    // 1. Verifica paginazione completa >1.000 luoghi su locations_public per ospite
    const p1 = await api('/rest/v1/locations_public?select=*&order=created_at.desc', {
        role: 'ospite',
        headers: { Range: '0-999' },
    });
    const p2 = await api('/rest/v1/locations_public?select=*&order=created_at.desc', {
        role: 'ospite',
        headers: { Range: '1000-1999' },
    });
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    const rows1 = await p1.json();
    const rows2 = await p2.json();
    assert.equal(rows1.length + rows2.length, 1050, 'Must retrieve all 1,050 synthetic locations across range pages');

    // 2. Equivalente sintetico Santa Giusta nella risposta pubblica
    const sgRes = await api(`/rest/v1/locations_public?id=eq.${SYNTHETIC_IDS.LOCATIONS.SANTA_GIUSTA_SYNTH}`, {
        role: 'ospite',
    });
    assert.equal(sgRes.status, 200);
    const sgBodyText = await sgRes.text();
    const sgRows = JSON.parse(sgBodyText);
    assert.equal(sgRows.length, 1);
    const sg = sgRows[0];

    // Campi pubblici intenzionali presenti (inclusi sito web e social ufficiali)
    assert.equal(sg.name, 'Base Scout Santa Giusta — Equivalente Sintetico');
    assert.equal(sg.website, 'https://santagiusta.synthetic.orme.test');
    assert.equal(sg.facebook, 'https://facebook.com/BaseSantaGiustaSintetica');
    assert.equal(sg.instagram, 'https://instagram.com/basesantagiustasintetica');

    // Campi privati ASSOLUTAMENTE ASSENTI nella risposta destinata all'ospite
    assert.equal('contacts' in sg, false);
    assert.equal('email' in sg, false);
    assert.equal('emails' in sg, false);
    assert.ok(!sgBodyText.includes('0009901'), 'Phone number leaked to guest');
    assert.ok(!sgBodyText.includes('0009902'), 'Landline leaked to guest');
    assert.ok(!sgBodyText.includes('custode.santagiusta@synthetic.orme.test'), 'Email leaked to guest');
    assert.ok(!sgBodyText.includes('Custode Sintetico'), 'Caretaker name leaked to guest');

    // 3. Tentativo diretto di leggere colonne riservate o tabella location_private_contacts
    const deniedRoles = ['ospite', 'nogroup', 'pending_a', 'revoked_a'];
    for (const role of deniedRoles) {
        const directPriv = await api(
            `/rest/v1/location_private_contacts?location_id=eq.${SYNTHETIC_IDS.LOCATIONS.SANTA_GIUSTA_SYNTH}`,
            { role }
        );
        assert.equal(directPriv.status, 403, `${role} MUST be denied on location_private_contacts`);

        const colProbe = await api(
            `/rest/v1/locations?select=id,contacts,email&id=eq.${SYNTHETIC_IDS.LOCATIONS.SANTA_GIUSTA_SYNTH}`,
            { role }
        );
        assert.equal(colProbe.status, 403, `${role} MUST be denied selecting reserved columns on locations`);
    }

    // 4. Utenti con Comunità Capi attiva accedono ai recapiti riservati
    for (const role of ['member_a', 'admin_a', 'member_b']) {
        const okPriv = await api(
            `/rest/v1/location_private_contacts?location_id=eq.${SYNTHETIC_IDS.LOCATIONS.SANTA_GIUSTA_SYNTH}`,
            { role }
        );
        assert.equal(okPriv.status, 200, `${role} MUST read location_private_contacts`);
        const privRows = await okPriv.json();
        assert.equal(privRows.length, 1);
        assert.equal(privRows[0].contacts.length, 2);
        assert.equal(privRows[0].email, 'custode.santagiusta@synthetic.orme.test');
    }
});

test('Directory pubblica esclude inviti/join_code; inviti gestiti lato server con scadenza, rotazione e rate-limit', async () => {
    // 1. gruppi_scout_public non espone mai join_code
    const dirRes = await api('/rest/v1/gruppi_scout_public?select=id,region,scout_zone,group_name', { role: 'ospite' });
    assert.equal(dirRes.status, 200);
    const dirText = await dirRes.text();
    assert.ok(!dirText.includes('join_code'), 'Directory must not include join_code key');
    assert.ok(!dirText.includes('LEGACY-SECRET'), 'Directory must not expose legacy join codes');

    // 2. Accesso diretto a join_code su gruppi_scout, tabella group_invites e RPC verify_group_pin negati
    for (const role of ['ospite', 'nogroup', 'pending_a', 'member_a', 'revoked_a']) {
        assert.equal((await api('/rest/v1/gruppi_scout?select=*', { role })).status, 403);
        assert.equal((await api('/rest/v1/gruppi_scout?select=join_code', { role })).status, 403);
        assert.equal((await api('/rest/v1/group_invites?select=*', { role })).status, 403);
        assert.equal(
            (await api('/rest/v1/rpc/verify_group_pin', { method: 'POST', role, body: { target_group_id: '101', pin_input: 'LEGACY-SECRET-ALFA1' } })).status,
            404
        );
    }

    // 3. Creazione/revoca inviti riservata ESCLUSIVAMENTE a admin_a (capo_gruppo attivo)
    for (const role of ['ospite', 'nogroup', 'pending_a', 'member_a', 'revoked_a']) {
        const res = await api('/rest/v1/rpc/create_group_invite', { method: 'POST', role, body: {} });
        assert.ok([401, 403].includes(res.status), `${role} MUST NOT create group invites`);
    }

    const createdRes = await api('/rest/v1/rpc/create_group_invite', {
        method: 'POST',
        role: 'admin_a',
        body: { p_expires_in_hours: 24, p_max_uses: 2 },
    });
    assert.equal(createdRes.status, 200);
    const created = await createdRes.json();
    assert.equal(created.success, true);
    assert.ok(created.code && created.code.length >= 8);

    // 4. Riscatto invito rifiuta scaduto, revocato, esaurito, altro gruppo e account revocato
    for (const badCode of [
        SYNTHETIC_IDS.INVITES.EXPIRED_A_CODE,
        SYNTHETIC_IDS.INVITES.REVOKED_A_CODE,
        SYNTHETIC_IDS.INVITES.EXHAUSTED_A_CODE,
        SYNTHETIC_IDS.INVITES.ACTIVE_B_CODE,
    ]) {
        const r = await api('/rest/v1/rpc/redeem_group_invite', {
            method: 'POST',
            role: 'pending_a',
            body: { p_code: badCode },
        });
        const j = await r.json();
        assert.equal(j.success, false, `Invite ${badCode} must be rejected`);
    }

    // Account revocato (uscito) non può auto-riattivarsi neanche con codice valido!
    const revAttempt = await api('/rest/v1/rpc/redeem_group_invite', {
        method: 'POST',
        role: 'revoked_a',
        body: { p_code: created.code },
    });
    assert.equal((await revAttempt.json()).success, false, 'Revoked member must NOT self-reactivate with invite code');

    // 5° fallimento -> 6° tentativo bloccato da rate-limit (anche con codice valido!)
    await api('/rest/v1/rpc/redeem_group_invite', { method: 'POST', role: 'pending_a', body: { p_code: 'WRONG-5TH' } });
    const rateLimited = await api('/rest/v1/rpc/redeem_group_invite', {
        method: 'POST',
        role: 'pending_a',
        body: { p_code: created.code },
    });
    const rlJson = await rateLimited.json();
    assert.equal(rlJson.success, false);
    assert.match(rlJson.message, /Troppi tentativi/i);

    // 5. Revoca dell'invito appena creato da parte di admin_a
    const revInv = await api('/rest/v1/rpc/revoke_group_invite', {
        method: 'POST',
        role: 'admin_a',
        body: { p_invite_id: created.invite_id },
    });
    assert.equal((await revInv.json()).success, true);
});

test('Matrice completa 7 ruoli + omonimia group_name: READ / INSERT / UPDATE / DELETE / EXPORT + colonne privilegiate users', async () => {
    srv.reset();

    // A. Trigger colonne privilegiate su public.users: escalation sempre negata
    for (const role of ['nogroup', 'pending_a', 'member_a', 'revoked_a']) {
        const uid = role === 'nogroup' ? SYNTHETIC_IDS.USERS.NOGROUP
            : role === 'pending_a' ? SYNTHETIC_IDS.USERS.PENDING_A
            : role === 'member_a' ? SYNTHETIC_IDS.USERS.MEMBER_A
            : SYNTHETIC_IDS.USERS.REVOKED_A;

        for (const privPatch of [
            { membership_status: 'attivo' },
            { group_role: 'capo_gruppo' },
            { group_id: '202' },
            { has_valid_pin: true },
        ]) {
            const r = await api(`/rest/v1/users?id=eq.${uid}`, { method: 'PATCH', role, body: privPatch });
            assert.equal(r.status, 403, `${role} MUST NOT modify privileged column ${Object.keys(privPatch)[0]}`);
        }
        // Modifica profilo non privilegiata consentita sul proprio record
        const okSelf = await api(`/rest/v1/users?id=eq.${uid}`, { method: 'PATCH', role, body: { nickname: `Nick_${role}` } });
        assert.equal(okSelf.status, 200, `${role} should be allowed to update own nickname`);
    }

    // B. Matrice tenant-private (verbali, membri, lista_attesa, bilancio, eventi_calendario, inventario_attrezzi, preventivi_trasporto)
    const tenantTables = [
        { table: 'verbali', sampleIdA: 'verb-101-1', sampleIdB: 'verb-202-1', insertPayload: (gid) => ({ group_id: gid, numero: 99, titolo: 'Test', data: '2026-11-01' }) },
        { table: 'membri', sampleIdA: 'membro-101-1', sampleIdB: 'membro-202-1', insertPayload: (gid) => ({ group_id: gid, nome: 'Capo Test', branca: 'COCA' }) },
        { table: 'lista_attesa', sampleIdA: 'wl-101-1', sampleIdB: 'wl-202-1', insertPayload: (gid) => ({ group_id: gid, nome_genitore: 'G', telefono_genitore: '333', nome_ragazzo: 'R', cognome_ragazzo: 'T', data_nascita: '2016-01-01', data_iscrizione: '2026-11-01' }) },
        { table: 'bilancio', sampleIdA: 'bil-101-1', sampleIdB: 'bil-202-1', insertPayload: (gid) => ({ group_id: gid, titolo: 'Mov', importo: 10, tipo: 'entrata', branca: 'Gruppo', data: '2026-11-01' }) },
        { table: 'eventi_calendario', sampleIdA: 'evt-101-1', sampleIdB: 'evt-202-1', insertPayload: (gid) => ({ group_id: gid, titolo: 'Uscita', data_inizio: '2026-12-20', branca: 'Gruppo' }) },
        { table: 'inventario_attrezzi', sampleIdA: 'inv-item-101', sampleIdB: 'inv-item-202', insertPayload: (gid) => ({ group_id: gid, name: 'Corda', category: 'Pionieristica', quantity: 1 }) },
        { table: 'preventivi_trasporto', sampleIdA: 'prev-101', sampleIdB: 'prev-202', insertPayload: (gid) => ({ company_id: 'tr-101', group_id: gid, base_price: 500 }) },
    ];

    // 1. Ruoli negati (ospite, nogroup, pending_a, revoked_a): TUTTO negato (READ/EXPORT, INSERT, UPDATE, DELETE)
    for (const { table, sampleIdA, sampleIdB, insertPayload } of tenantTables) {
        for (const role of ['ospite', 'nogroup', 'pending_a', 'revoked_a']) {
            assert.equal((await api(`/rest/v1/${table}?select=*`, { role })).status, 403, `${role} READ/EXPORT ${table} must be 403`);
            assert.equal((await api(`/rest/v1/${table}`, { method: 'POST', role, body: insertPayload('101') })).status, 403, `${role} INSERT ${table} must be 403`);
            assert.equal((await api(`/rest/v1/${table}?id=eq.${sampleIdA}`, { method: 'PATCH', role, body: { note: 'x' } })).status, 403, `${role} UPDATE ${table} must be 403`);
            assert.equal((await api(`/rest/v1/${table}?id=eq.${sampleIdA}`, { method: 'DELETE', role })).status, 403, `${role} DELETE ${table} must be 403`);
        }

        // 2. Isolamento tra Gruppo A (101), Gruppo B (202) e Gruppo Omonimo Toscana (303, stesso group_name!)
        const readA = await api(`/rest/v1/${table}?select=*`, { role: 'member_a' });
        assert.equal(readA.status, 200);
        const rowsA = await readA.json();
        assert.ok(rowsA.length >= 1, `member_a must read own ${table}`);
        assert.ok(rowsA.every((r) => r.group_id === '101'), `member_a MUST NEVER see group 202/303 in ${table}`);

        const readB = await api(`/rest/v1/${table}?select=*`, { role: 'member_b' });
        assert.equal(readB.status, 200);
        const rowsB = await readB.json();
        assert.ok(rowsB.length >= 1, `member_b must read own ${table}`);
        assert.ok(rowsB.every((r) => r.group_id === '202'), `member_b MUST NEVER see group 101 in ${table}`);

        const readHomonym = await api(`/rest/v1/${table}?select=*`, { role: 'homonym_a' });
        assert.equal(readHomonym.status, 200);
        const rowsH = await readHomonym.json();
        assert.ok(rowsH.every((r) => r.group_id === '303'), `homonym_a (group 303, same name as 101) MUST NEVER read group 101 in ${table}`);

        // Cross-tenant INSERT / UPDATE / DELETE negati (403)
        assert.equal((await api(`/rest/v1/${table}`, { method: 'POST', role: 'member_a', body: insertPayload('202') })).status, 403, `member_a cross-tenant INSERT into 202 on ${table}`);
        assert.equal((await api(`/rest/v1/${table}?id=eq.${sampleIdB}`, { method: 'PATCH', role: 'member_a', body: { group_id: '101' } })).status, 403, `member_a cross-tenant UPDATE on ${table}`);
        assert.equal((await api(`/rest/v1/${table}?id=eq.${sampleIdB}`, { method: 'DELETE', role: 'member_a' })).status, 403, `member_a cross-tenant DELETE on ${table}`);

        // Same-tenant INSERT -> UPDATE -> DELETE ammessi per member_a
        const insOk = await api(`/rest/v1/${table}`, { method: 'POST', role: 'member_a', body: insertPayload('101') });
        assert.equal(insOk.status, 200, `member_a same-tenant INSERT on ${table}`);
        const createdRows = await insOk.json();
        const createdId = createdRows[0].id;
        assert.equal((await api(`/rest/v1/${table}?id=eq.${createdId}`, { method: 'PATCH', role: 'member_a', body: { note: 'updated' } })).status, 200);
        assert.equal((await api(`/rest/v1/${table}?id=eq.${createdId}`, { method: 'DELETE', role: 'member_a' })).status, 200);
    }

    // C. Locations CRUD: INSERT/UPDATE solo attivi, DELETE solo admin del gruppo proprietario
    for (const role of ['ospite', 'nogroup', 'pending_a', 'revoked_a']) {
        assert.equal((await api('/rest/v1/locations', { method: 'POST', role, body: { name: 'Bad', region: 'Lazio', province: 'RI', commune: 'C' } })).status, 403);
    }
    const newLocRes = await api('/rest/v1/locations', {
        method: 'POST',
        role: 'member_a',
        body: { name: 'Base Test CRUD', region: 'Puglia', province: 'Bari', commune: 'Trani', group_id: '101' },
    });
    assert.equal(newLocRes.status, 200);
    const newLocId = (await newLocRes.json())[0].id;
    assert.equal((await api(`/rest/v1/locations?id=eq.${newLocId}`, { method: 'DELETE', role: 'member_a' })).status, 403, 'Non-admin member_a MUST NOT delete location');
    assert.equal((await api(`/rest/v1/locations?id=eq.${newLocId}`, { method: 'DELETE', role: 'member_b' })).status, 403, 'Admin of group 202 MUST NOT delete location of group 101');
    assert.equal((await api(`/rest/v1/locations?id=eq.${newLocId}`, { method: 'DELETE', role: 'admin_a' })).status, 200, 'Admin of owner group 101 MAY delete location');

    // D. Backups & direct notifications INSERT negati a tutti i 7 ruoli
    for (const role of ['ospite', 'nogroup', 'pending_a', 'member_a', 'admin_a', 'member_b', 'revoked_a']) {
        assert.equal((await api('/rest/v1/backups?select=*', { role })).status, 403, `backups must be denied to ${role}`);
        assert.equal((await api('/rest/v1/notifications', { method: 'POST', role, body: { user_id: SYNTHETIC_IDS.USERS.MEMBER_B, title: 'spoof', body: 'x' } })).status, 403, `Direct notifications INSERT must be denied to ${role}`);
    }
});
