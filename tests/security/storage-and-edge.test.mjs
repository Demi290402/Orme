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
    const data = await res.json();
    return data.access_token;
}

function req(path, { method = 'GET', role = 'ospite', body, rawBody, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (role !== 'ospite') h.Authorization = `Bearer ${tokens[role]}`;
    return fetch(`${baseUrl}${path}`, {
        method,
        headers: h,
        body: rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined),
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
});

test.after(async () => {
    await srv.close();
});

test('Storage privato inventario_immagini: ACL tenant, signed URLs con scadenza, limiti MIME e dimensione 5 MiB', async () => {
    // 1. Accesso pubblico SEMPRE negato
    const pub = await req('/storage/v1/object/public/inventario_immagini/101/tenda-alfa.jpg', { role: 'ospite' });
    assert.equal(pub.status, 403);

    // 2. Non-attivi e altro gruppo negati su download, sign, upload e delete del gruppo 101
    for (const role of ['ospite', 'nogroup', 'pending_a', 'revoked_a', 'member_b']) {
        assert.equal((await req('/storage/v1/object/authenticated/inventario_immagini/101/tenda-alfa.jpg', { role })).status, 403, `${role} auth download 101 must be 403`);
        assert.equal((await req('/storage/v1/object/sign/inventario_immagini/101/tenda-alfa.jpg', { method: 'POST', role, body: { expiresIn: 900 } })).status, 403, `${role} sign 101 must be 403`);
        assert.equal((await req('/storage/v1/object/inventario_immagini/101/injected.jpg', { method: 'POST', role, headers: { 'Content-Type': 'image/jpeg' }, rawBody: Buffer.from('FAKE') })).status, 403, `${role} upload 101 must be 403`);
        assert.equal((await req('/storage/v1/object/inventario_immagini/101/tenda-alfa.jpg', { method: 'DELETE', role })).status, 403, `${role} delete 101 must be 403`);
    }

    // 3. member_a può caricare JPEG nel proprio gruppo 101 e ottenere signed URL funzionante
    const uploadOk = await req('/storage/v1/object/inventario_immagini/101/nuovo.jpg', {
        method: 'POST',
        role: 'member_a',
        headers: { 'Content-Type': 'image/jpeg' },
        rawBody: Buffer.from('VALID-JPEG-BYTES'),
    });
    assert.equal(uploadOk.status, 200);

    const signOk = await req('/storage/v1/object/sign/inventario_immagini/101/nuovo.jpg', {
        method: 'POST',
        role: 'member_a',
        body: { expiresIn: 300 },
    });
    assert.equal(signOk.status, 200);
    const { signedURL } = await signOk.json();
    assert.ok(signedURL.includes('token='));

    const dlSigned = await req(`/storage/v1${signedURL}`, { role: 'ospite' });
    assert.equal(dlSigned.status, 200);
    assert.equal(await dlSigned.text(), 'VALID-JPEG-BYTES');

    // Token alterato o scaduto -> 403
    const dlBadToken = await req('/storage/v1/object/sign/inventario_immagini/101/nuovo.jpg?token=1.badsignature', { role: 'ospite' });
    assert.equal(dlBadToken.status, 403);

    // 4. MIME vietati (HTML / SVG) -> 400; file > 5 MiB -> 413
    const badMimeHtml = await req('/storage/v1/object/inventario_immagini/101/xss.html', {
        method: 'POST',
        role: 'member_a',
        headers: { 'Content-Type': 'text/html' },
        rawBody: Buffer.from('<script>alert(1)</script>'),
    });
    assert.equal(badMimeHtml.status, 400);

    const badMimeSvg = await req('/storage/v1/object/inventario_immagini/101/xss.svg', {
        method: 'POST',
        role: 'member_a',
        headers: { 'Content-Type': 'image/svg+xml' },
        rawBody: Buffer.from('<svg onload="alert(1)"/>'),
    });
    assert.equal(badMimeSvg.status, 400);

    const oversized = await req('/storage/v1/object/inventario_immagini/101/huge.jpg', {
        method: 'POST',
        role: 'member_a',
        headers: { 'Content-Type': 'image/jpeg' },
        rawBody: Buffer.alloc(5 * 1024 * 1024 + 100),
    });
    assert.equal(oversized.status, 413);
});

test('Fake Mailer: 0 email su azioni non autorizzate, destinatari lato server, BCC, idempotenza, rate-limit, 0 PII in email/log', async () => {
    srv.reset();

    // 1. Azioni non autorizzate: ZERO email inviate
    for (const [role, expectedStatus, body] of [
        ['ospite', 401, { groupId: '101', type: 'verbale', body: 'spam' }],
        ['nogroup', 403, { groupId: '101', type: 'verbale', body: 'spam' }],
        ['pending_a', 403, { groupId: '101', type: 'verbale', body: 'spam' }],
        ['revoked_a', 403, { groupId: '101', type: 'verbale', body: 'spam' }],
        ['member_a', 403, { groupId: '202', type: 'verbale', body: 'cross-tenant' }],
    ]) {
        const res = await req('/functions/v1/send-email-notification', { method: 'POST', role, body });
        assert.equal(res.status, expectedStatus, `Role ${role} should receive ${expectedStatus}`);
    }
    let mailerState = await (await req('/__audit/mailer')).json();
    assert.equal(mailerState.outbox.length, 0, 'ZERO emails may be sent on unauthorized calls');

    // 2. Destinatari determinati dal server (client recipientEmails ignorato) + BCC + idempotenza
    const idemKey = 'verbale-101-idem-test';
    const send1 = await req('/functions/v1/send-email-notification', {
        method: 'POST',
        role: 'admin_a',
        body: {
            groupId: '101',
            type: 'verbale',
            subject: 'Verbale 101',
            body: 'Pubblicato verbale n. 1',
            recipientEmails: ['attacker@evil.test', 'member-b@synthetic.orme.test'],
            idempotencyKey: idemKey,
        },
    });
    assert.equal(send1.status, 200);

    // Invio ripetuto con stessa idempotencyKey -> deduplicato!
    const send2 = await req('/functions/v1/send-email-notification', {
        method: 'POST',
        role: 'admin_a',
        body: {
            groupId: '101',
            type: 'verbale',
            subject: 'Verbale 101',
            body: 'Pubblicato verbale n. 1',
            idempotencyKey: idemKey,
        },
    });
    const send2Json = await send2.json();
    assert.equal(send2.status, 200);
    assert.equal(send2Json.deduplicated, true);

    mailerState = await (await req('/__audit/mailer')).json();
    assert.equal(mailerState.outbox.length, 1, 'Duplicate call must NOT send a second email');
    const mail = mailerState.outbox[0];
    assert.deepEqual(mail.to, ['appormescout@gmail.com'], 'Recipients must be isolated in BCC');
    assert.ok(!mail.bcc.includes('attacker@evil.test'), 'Client-injected recipient must be ignored');
    assert.ok(!mail.bcc.includes('member-b@synthetic.orme.test'), 'Other group member must not receive email');
    assert.ok(!mail.bcc.includes('revoked-a@synthetic.orme.test'), 'Revoked member must not receive email');
    assert.ok(!mail.bcc.includes('pending-a@synthetic.orme.test'), 'Pending member must not receive email');
    assert.ok(mail.bcc.includes('admin-a@synthetic.orme.test') && mail.bcc.includes('member-a@synthetic.orme.test'));

    // 3. Lista d'attesa email & log: ZERO PII minori/genitori
    const wlMailRes = await req('/functions/v1/send-email-notification', {
        method: 'POST',
        role: 'admin_a',
        body: {
            groupId: '101',
            type: 'lista_attesa',
            subject: 'Iscritto MinoreSegreto Rossi +39 333 9998877',
            body: 'MinoreSegreto Rossi figlio di GenitoreSegreto tel +39 333 9998877',
            idempotencyKey: 'wl-pii-check-1',
        },
    });
    assert.equal(wlMailRes.status, 200);
    mailerState = await (await req('/__audit/mailer')).json();
    const wlMail = mailerState.outbox[mailerState.outbox.length - 1];
    const serializedMailAndLogs = JSON.stringify({ wlMail, logs: mailerState.logs });
    assert.ok(!serializedMailAndLogs.includes('MinoreSegreto'), 'Minor name MUST NOT appear in email or logs');
    assert.ok(!serializedMailAndLogs.includes('GenitoreSegreto'), 'Parent name MUST NOT appear in email or logs');
    assert.ok(!serializedMailAndLogs.includes('333 9998877'), 'Parent phone MUST NOT appear in email or logs');

    // 4. Rate limit: massimo 10 invii/ora (ne abbiamo già fatti 2, ne facciamo altri 8 -> 11° deve essere 429)
    for (let i = 0; i < 8; i++) {
        const r = await req('/functions/v1/send-email-notification', {
            method: 'POST',
            role: 'admin_a',
            body: { groupId: '101', type: 'verbale', body: `msg ${i}`, idempotencyKey: `rl-${i}` },
        });
        assert.equal(r.status, 200);
    }
    const eleventh = await req('/functions/v1/send-email-notification', {
        method: 'POST',
        role: 'admin_a',
        body: { groupId: '101', type: 'verbale', body: 'over limit', idempotencyKey: 'rl-over' },
    });
    assert.equal(eleventh.status, 429, '11th email within an hour must be rate-limited (429)');
});

test('Intake pubblico Lista d\'Attesa: separato, finestra attiva, risposta generica identica, 0 campi inventati, 0 PII in notifiche/log', async () => {
    srv.reset();

    // 1. Anon SELECT (per dedup) e INSERT diretto negati (403)
    assert.equal((await req('/rest/v1/lista_attesa?select=id&group_id=eq.101', { role: 'ospite' })).status, 403);
    assert.equal((await req('/rest/v1/lista_attesa', { method: 'POST', role: 'ospite', body: { group_id: '101', nome_ragazzo: 'X' } })).status, 403);

    // 2. Finestra chiusa (Gruppo 202 ha is_open = false) -> rifiutato
    const closedRes = await req('/rest/v1/rpc/submit_public_waitlist_entry', {
        method: 'POST',
        role: 'ospite',
        body: {
            p_group_id: '202',
            p_nome_genitore: 'Maria Bianchi',
            p_telefono_genitore: '+39 333 5550001',
            p_nome_ragazzo: 'Giulia',
            p_cognome_ragazzo: 'Bianchi',
            p_data_nascita: '2017-04-10',
            p_classe: null,
            p_note: null,
        },
    });
    const closedJson = await closedRes.json();
    assert.equal(closedJson.accepted, false);

    // 3. Validazione strutturata: data futura rifiutata
    const badDate = await req('/rest/v1/rpc/submit_public_waitlist_entry', {
        method: 'POST',
        role: 'ospite',
        body: {
            p_group_id: '101',
            p_nome_genitore: 'Mario Verdi',
            p_telefono_genitore: '+39 333 5550002',
            p_nome_ragazzo: 'Andrea',
            p_cognome_ragazzo: 'Verdi',
            p_data_nascita: '2099-01-01',
            p_classe: null,
            p_note: null,
        },
    });
    assert.equal((await badDate.json()).accepted, false);

    // 4. Invio valido con campi facoltativi (classe, note) omessi -> NULL (mai inventati!)
    const validPayload = {
        p_group_id: '101',
        p_nome_genitore: 'Anna Neri',
        p_telefono_genitore: '+39 333 7776655',
        p_nome_ragazzo: 'TommasoSegreto',
        p_cognome_ragazzo: 'Neri',
        p_data_nascita: '2017-09-15',
        p_classe: null,
        p_note: null,
    };
    const firstSubmit = await req('/rest/v1/rpc/submit_public_waitlist_entry', {
        method: 'POST',
        role: 'ospite',
        body: validPayload,
    });
    const firstJson = await firstSubmit.json();
    assert.equal(firstJson.accepted, true);

    const stateAfterFirst = await (await req('/__audit/state')).json();
    const insertedEntry = stateAfterFirst.waitlistEntries.find((e) => e.nome_ragazzo === 'TommasoSegreto');
    assert.ok(insertedEntry, 'Waitlist entry must be stored');
    assert.equal(insertedEntry.classe, null, 'Optional classe MUST remain null (never invented)');
    assert.equal(insertedEntry.note, null, 'Optional note MUST remain null (never invented)');

    // 5. Invio ripetuto (duplicato) -> risposta IDENTICA bit-per-bit, 0 duplicati creati!
    const secondSubmit = await req('/rest/v1/rpc/submit_public_waitlist_entry', {
        method: 'POST',
        role: 'ospite',
        body: validPayload,
    });
    const secondJson = await secondSubmit.json();
    assert.deepEqual(secondJson, firstJson, 'Repeat submission MUST return identical generic response');

    const stateAfterSecond = await (await req('/__audit/state')).json();
    assert.equal(stateAfterSecond.waitlistCount, stateAfterFirst.waitlistCount, 'Duplicate MUST NOT insert a second row');
    assert.equal(stateAfterSecond.notificationsCount, stateAfterFirst.notificationsCount, 'Duplicate MUST NOT create duplicate notifications');

    // 6. Verifica assenza PII nelle notifiche in-app e nei server logs
    const notifAndLogsText = JSON.stringify({
        notifications: stateAfterSecond.notifications,
        logs: (await (await req('/__audit/mailer')).json()).logs,
    });
    assert.ok(!notifAndLogsText.includes('TommasoSegreto'), 'Minor name MUST NOT leak into notifications/logs');
    assert.ok(!notifAndLogsText.includes('7776655'), 'Parent phone MUST NOT leak into notifications/logs');
});

test('Akela AI: identità attiva, limiti payload/prompt, redazione PII verso LLM, quota atomica concorrente e kill-switch', async () => {
    srv.reset();

    // 1. Ospite e non-attivi bloccati (401/403)
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'ospite', body: { prompt: 'ciao' } })).status, 401);
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'nogroup', body: { prompt: 'ciao' } })).status, 403);
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'pending_a', body: { prompt: 'ciao' } })).status, 403);
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'revoked_a', body: { prompt: 'ciao' } })).status, 403);

    // 2. Limiti richiesta: prompt > 1500 caratteri -> 400, payload > 24KB -> 413
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'member_a', body: { prompt: 'a'.repeat(1600) } })).status, 400);
    assert.equal((await req('/functions/v1/akela-chat', { method: 'POST', role: 'member_a', body: { prompt: 'ciao', extra: 'x'.repeat(25000) } })).status, 413);

    // 3. Redazione PII prima dell'invio al modello esterno
    const piiRes = await req('/functions/v1/akela-chat', {
        method: 'POST',
        role: 'admin_a',
        body: {
            prompt: 'Contatta mario.rossi@example.it o +39 333 1234567 CF RSSMRA85M01H501Z',
            history: [{ role: 'user', text: 'Email genitore: lucia@test.it tel 3479876543' }],
        },
    });
    assert.equal(piiRes.status, 200);
    const { akelaExternalCalls } = await (await req('/__audit/mailer')).json();
    const serializedLlm = JSON.stringify(akelaExternalCalls);
    assert.ok(!serializedLlm.includes('mario.rossi@example.it'), 'Email leaked to external LLM');
    assert.ok(!serializedLlm.includes('333 1234567'), 'Phone leaked to external LLM');
    assert.ok(!serializedLlm.includes('RSSMRA85M01H501Z'), 'Fiscal code leaked to external LLM');
    assert.ok(!serializedLlm.includes('lucia@test.it'), 'History email leaked to external LLM');
    assert.ok(!serializedLlm.includes('3479876543'), 'History phone leaked to external LLM');

    // 4. Quota atomica concorrente: limite 5, 10 richieste simultanee -> ESATTAMENTE 5x200 e 5x429 (zero TOCTOU)
    await req('/__audit/config', { method: 'POST', body: { akelaDailyMax: 5 } });
    const concurrentResponses = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
            req('/functions/v1/akela-chat', {
                method: 'POST',
                role: 'member_a',
                body: { prompt: `Richiesta parallela #${idx}` },
            })
        )
    );
    const statuses = concurrentResponses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 200).length, 5, `Expected exactly 5 allowed requests, got ${JSON.stringify(statuses)}`);
    assert.equal(statuses.filter((s) => s === 429).length, 5, `Expected exactly 5 rate-limited requests, got ${JSON.stringify(statuses)}`);

    // 5. Kill-switch controllabile
    await req('/__audit/config', { method: 'POST', body: { akelaEnabled: false } });
    const disabledRes = await req('/functions/v1/akela-chat', {
        method: 'POST',
        role: 'admin_a',
        body: { prompt: 'Test kill-switch' },
    });
    assert.equal(disabledRes.status, 503);
    const disabledJson = await disabledRes.json();
    assert.equal(disabledJson.code, 'AKELA_DISABLED');
});
