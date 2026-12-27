import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createMockSupabaseServer } from '../fixtures/mockSupabaseServer.mjs';
import { SYNTHETIC_IDS, SYNTHETIC_PASSWORD } from '../fixtures/dataset.mjs';

const PLAN_101 = '22222222-2222-4222-8222-000000000101';
const PLAN_202 = '22222222-2222-4222-8222-000000000202';
const RIGA_101_1 = '22222222-2222-4222-8222-100000000001';
const RIGA_202_1 = '22222222-2222-4222-8222-200000000001';

async function signInAs(url, email) {
    const client = createClient(url, 'synthetic-anon-key', {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.signInWithPassword({
        email,
        password: SYNTHETIC_PASSWORD,
    });
    assert.equal(error, null, `Login failed for ${email}: ${error?.message}`);
    assert.ok(data?.user?.id);
    return { client, user: data.user };
}

test('Cambusa RLS: isolamento 7 ruoli + omonimo su tutte le tabelle e RPC', async () => {
    const srv = createMockSupabaseServer();
    const { url } = await srv.listen(0);

    try {
        const anon = createClient(url, 'synthetic-anon-key', {
            auth: { persistSession: false, autoRefreshToken: false },
        });
        const { client: nogroup } = await signInAs(url, 'nogroup@synthetic.orme.test');
        const { client: pending } = await signInAs(url, 'pending-a@synthetic.orme.test');
        const { client: revoked } = await signInAs(url, 'revoked-a@synthetic.orme.test');
        const { client: memberB } = await signInAs(url, 'member-b@synthetic.orme.test');
        const { client: homonymA } = await signInAs(url, 'member-alfa-toscana@synthetic.orme.test');
        const { client: adminA } = await signInAs(url, 'admin-a@synthetic.orme.test');
        const { client: memberA } = await signInAs(url, 'member-a@synthetic.orme.test');

        // 1. Anonimo, senza gruppo, pending, revocato non accedono a nulla
        for (const [label, client] of [
            ['anon', anon],
            ['nogroup', nogroup],
            ['pending', pending],
            ['revoked', revoked],
        ]) {
            for (const table of [
                'cambusa_piani',
                'cambusa_piano_autorizzazioni',
                'cambusa_vincoli_riservati',
                'cambusa_spesa_righe',
                'cambusa_ricette_gruppo',
                'cambusa_prezzi_gruppo',
            ]) {
                const { data, error } = await client.from(table).select('*');
                assert.ok(
                    error || (Array.isArray(data) && data.length === 0),
                    `${label} non dovrebbe leggere ${table}`
                );
            }
            const rpcRes = await client.rpc('get_cambusa_accessible_summaries');
            assert.ok(
                rpcRes.error || (Array.isArray(rpcRes.data) && rpcRes.data.length === 0),
                `${label} non deve ricevere summaries cambusa`
            );
        }

        // 2. Altro gruppo (202) e omonimo group_name (303) non vedono né modificano record gruppo 101
        for (const [label, client] of [
            ['memberB(202)', memberB],
            ['homonymA(303)', homonymA],
        ]) {
            const { data: p101 } = await client.from('cambusa_piani').select('*').eq('id', PLAN_101);
            assert.equal(p101?.length || 0, 0, `${label} non deve vedere cambusa_piani del gruppo 101`);

            const { data: v101 } = await client.from('cambusa_vincoli_riservati').select('*').eq('piano_id', PLAN_101);
            assert.equal(v101?.length || 0, 0, `${label} non deve vedere vincoli del gruppo 101`);

            const { data: r101 } = await client.from('cambusa_spesa_righe').select('*').eq('piano_id', PLAN_101);
            assert.equal(r101?.length || 0, 0, `${label} non deve vedere righe spesa del gruppo 101`);

            const { error: insErr } = await client.from('cambusa_piani').insert({
                group_id: '101',
                titolo: 'Tentativo cross-tenant',
                branca: 'E/G',
                data_inizio: '2027-01-01',
                data_fine: '2027-01-02',
            });
            assert.ok(insErr, `${label} non può inserire piani nel gruppo 101`);

            const { error: updErr } = await client
                .from('cambusa_spesa_righe')
                .update({ preso: true })
                .eq('id', RIGA_101_1);
            assert.ok(updErr, `${label} non può modificare righe spesa del gruppo 101`);

            const { error: rpcCrossErr } = await client.rpc('sync_cambusa_spesa_checkoff', {
                p_riga_id: RIGA_101_1,
                p_expected_revision: 1,
                p_op_id: 'cross-op',
                p_preso: true,
                p_quantita_presa_confezioni: 4,
                p_quantita_presa_unita: 2000,
            });
            assert.ok(rpcCrossErr, `${label} non può invocare sync su riga del gruppo 101`);
        }

        // 3. Creatore Gruppo 101 (adminA) vede piano, vincoli, ricette, prezzi, ma non gruppo 202 né spostamento tra gruppi
        const { data: adminPlans } = await adminA.from('cambusa_piani').select('*');
        assert.equal(adminPlans.length, 1);
        assert.equal(adminPlans[0].id, PLAN_101);

        const { data: adminVincoli } = await adminA.from('cambusa_vincoli_riservati').select('*').eq('piano_id', PLAN_101);
        assert.equal(adminVincoli.length, 1);

        const { error: moveErr } = await adminA
            .from('cambusa_piani')
            .update({ group_id: '202' })
            .eq('id', PLAN_101);
        assert.ok(moveErr, 'Impossibile spostare piano cambusa verso gruppo 202');

        const { error: crossEvErr } = await adminA.from('cambusa_piani').insert({
            group_id: '101',
            evento_id: 'evt-202-1',
            titolo: 'Collegamento cross-gruppo',
            branca: 'E/G',
            data_inizio: '2027-01-01',
            data_fine: '2027-01-02',
        });
        assert.ok(crossEvErr, 'Impossibile collegare evento calendario di altro gruppo');

        const { error: crossGrantErr } = await adminA.from('cambusa_piano_autorizzazioni').insert({
            piano_id: PLAN_101,
            group_id: '101',
            user_id: SYNTHETIC_IDS.USERS.MEMBER_B,
            permesso: 'solo_spesa',
        });
        assert.ok(crossGrantErr, 'Impossibile autorizzare utente di altro gruppo');

        const { error: pendingGrantErr } = await adminA.from('cambusa_piano_autorizzazioni').insert({
            piano_id: PLAN_101,
            group_id: '101',
            user_id: SYNTHETIC_IDS.USERS.PENDING_A,
            permesso: 'solo_spesa',
        });
        assert.ok(pendingGrantErr, 'Impossibile autorizzare membro non attivo');

        // 4. Condivisione Comunità Capi (memberA, stesso gruppo attivo 101):
        //    accede in lettura e modifica a piano, vincoli anonimi e lista spesa (nessun branchismo),
        //    ma resta completamente isolato dal gruppo 202.
        const { data: mSummaries, error: mSumErr } = await memberA.rpc('get_cambusa_accessible_summaries');
        assert.equal(mSumErr, null);
        assert.equal(mSummaries.length, 1);
        assert.equal(mSummaries[0].caller_permesso, 'gestore');

        const { data: mDirectPlans, error: mPlanErr } = await memberA.from('cambusa_piani').select('*');
        assert.equal(mPlanErr, null);
        assert.equal(mDirectPlans.length, 1, 'Ogni membro attivo della Co.Ca. del gruppo 101 vede le cambuse del gruppo');
        assert.equal(mDirectPlans[0].id, PLAN_101);

        const { data: mVincoli, error: mVincoliErr } = await memberA.from('cambusa_vincoli_riservati').select('*');
        assert.equal(mVincoliErr, null);
        assert.equal(mVincoli.length, 1, 'La Co.Ca. attiva accede ai vincoli anonimi del proprio gruppo');

        const { error: mUpdatePlanErr } = await memberA
            .from('cambusa_piani')
            .update({ titolo: 'Campo Squadriglie Alfa 1 (aggiornato Co.Ca.)' })
            .eq('id', PLAN_101);
        assert.equal(mUpdatePlanErr, null, 'Ogni membro attivo Co.Ca. può modificare la cambusa del proprio gruppo');

        const { data: mCrossPlans } = await memberA.from('cambusa_piani').select('*').eq('id', PLAN_202);
        assert.equal(mCrossPlans?.length || 0, 0, 'memberA (101) non deve MAI vedere piani del gruppo 202');

        const { data: mRows, error: mRowsErr } = await memberA.from('cambusa_spesa_righe').select('*').eq('piano_id', PLAN_101);
        assert.equal(mRowsErr, null);
        assert.equal(mRows.length, 1);

        // Verifica anche che memberB veda il proprio piano 202 e non 101
        const { data: bRows } = await memberB.from('cambusa_spesa_righe').select('*');
        assert.equal(bRows.length, 1);
        assert.equal(bRows[0].id, RIGA_202_1);
    } finally {
        await srv.close();
    }
});

test('Cambusa Sync RPC: idempotenza op_id e rilevamento conflitto revisione', async () => {
    const srv = createMockSupabaseServer();
    const { url } = await srv.listen(0);

    try {
        const { client: adminA } = await signInAs(url, 'admin-a@synthetic.orme.test');
        const { client: memberA } = await signInAs(url, 'member-a@synthetic.orme.test');

        // 1. solo_spesa sincronizza spunta su revisione 1 -> passa a revisione 2
        const op1 = 'op-sync-111';
        const { data: res1, error: err1 } = await memberA.rpc('sync_cambusa_spesa_checkoff', {
            p_riga_id: RIGA_101_1,
            p_expected_revision: 1,
            p_op_id: op1,
            p_preso: true,
            p_quantita_presa_confezioni: 4,
            p_quantita_presa_unita: 2000,
        });
        assert.equal(err1, null);
        assert.equal(res1.status, 'ok');
        assert.equal(res1.row.riga_revisione, 2);
        assert.equal(res1.row.preso, true);
        assert.equal(res1.row.stato_riga, 'preso');

        // 2. Retry con stesso op_id -> idempotent_ok senza incrementare ulteriormente la revisione
        const { data: resIdem } = await memberA.rpc('sync_cambusa_spesa_checkoff', {
            p_riga_id: RIGA_101_1,
            p_expected_revision: 1,
            p_op_id: op1,
            p_preso: true,
            p_quantita_presa_confezioni: 4,
            p_quantita_presa_unita: 2000,
        });
        assert.equal(resIdem.status, 'idempotent_ok');
        assert.equal(resIdem.row.riga_revisione, 2);

        // 3. Altro dispositivo offline con expectedRevision=1 e opId diverso -> conflitto con serverRow
        const { data: resConf } = await adminA.rpc('sync_cambusa_spesa_checkoff', {
            p_riga_id: RIGA_101_1,
            p_expected_revision: 1,
            p_op_id: 'op-sync-222',
            p_preso: false,
            p_quantita_presa_confezioni: 1,
            p_quantita_presa_unita: 500,
        });
        assert.equal(resConf.status, 'conflict');
        assert.equal(resConf.serverRow.riga_revisione, 2);
        assert.equal(resConf.serverRow.preso, true);

        // 4. Regressione PostgREST PGRST102: upsert misto (riga esistente + nuova riga senza `id`)
        //    deve riuscire con chiavi uniformi e preservare l'`id` della riga esistente,
        //    mentre un batch con chiavi non uniformi deve essere rifiutato (PGRST102).
        const { error: badMixErr } = await adminA
            .from('cambusa_spesa_righe')
            .upsert(
                [
                    { id: RIGA_101_1, piano_id: PLAN_101, group_id: '101', chiave_riga: 'fin-1::pasta_corta::base::comune', finestra_id: 'fin-1', reparto: 'Dispensa', nome: 'Pasta', unita: 'g' },
                    { piano_id: PLAN_101, group_id: '101', chiave_riga: 'fin-1::pastina_brodo::base::comune', finestra_id: 'fin-1', reparto: 'Dispensa', nome: 'Pastina', unita: 'g' },
                ],
                { onConflict: 'piano_id,chiave_riga' }
            );
        assert.ok(badMixErr, 'PostgREST deve rifiutare batch upsert con chiavi eterogenee (PGRST102)');

        const { data: existingBefore } = await adminA
            .from('cambusa_spesa_righe')
            .select('id, chiave_riga')
            .eq('id', RIGA_101_1)
            .single();
        assert.ok(existingBefore?.chiave_riga);

        const { data: okMixRows, error: okMixErr } = await adminA
            .from('cambusa_spesa_righe')
            .upsert(
                [
                    { piano_id: PLAN_101, group_id: '101', chiave_riga: existingBefore.chiave_riga, finestra_id: 'fin-1', reparto: 'Dispensa', nome: 'Pasta aggiornata', unita: 'g' },
                    { piano_id: PLAN_101, group_id: '101', chiave_riga: 'fin-1::pastina_brodo::base::comune', finestra_id: 'fin-1', reparto: 'Dispensa', nome: 'Pastina per brodo', unita: 'g' },
                ],
                { onConflict: 'piano_id,chiave_riga' }
            )
            .select('*');
        assert.equal(okMixErr, null, `Upsert uniforme senza id deve riuscire: ${okMixErr?.message}`);
        assert.equal(okMixRows.length, 2);
        const keptRow = okMixRows.find((r) => r.chiave_riga === existingBefore.chiave_riga);
        assert.equal(keptRow.id, RIGA_101_1, 'La riga esistente deve mantenere il proprio ID persistente');
    } finally {
        await srv.close();
    }
});

test('Cambusa Condivisione Esterna (Genitori / Cambusieri): isolamento assoluto evento singolo, scope solo_spesa vs menu_e_spesa e revoca immediata', async () => {
    const srv = createMockSupabaseServer();
    const { url } = await srv.listen(0);

    try {
        const anon = createClient(url, 'synthetic-anon-key', {
            auth: { persistSession: false, autoRefreshToken: false },
        });
        const { client: adminA } = await signInAs(url, 'admin-a@synthetic.orme.test');
        const { client: memberB } = await signInAs(url, 'member-b@synthetic.orme.test');

        // 1. Anonimo non può MAI leggere cambusa_external_shares né creare link né leggere altri dati Orme
        const { error: anonShareTableErr } = await anon.from('cambusa_external_shares').select('*');
        assert.ok(anonShareTableErr, 'anon non può leggere direttamente cambusa_external_shares');

        const { error: anonCreateErr } = await anon.rpc('create_cambusa_external_share', {
            p_piano_id: PLAN_101,
            p_label: 'Tentativo anonimo',
            p_scope: 'menu_e_spesa',
            p_expires_days: 7,
        });
        assert.ok(anonCreateErr, 'anon non può creare link di condivisione');

        const { error: crossCreateErr } = await memberB.rpc('create_cambusa_external_share', {
            p_piano_id: PLAN_101,
            p_label: 'Tentativo cross-gruppo',
            p_scope: 'menu_e_spesa',
            p_expires_days: 7,
        });
        assert.ok(crossCreateErr, 'Un altro gruppo non può creare link per PLAN_101');

        // 2. Co.Ca. Gruppo 101 crea un link `solo_spesa` e un link `menu_e_spesa` per PLAN_101
        const { data: soloShare, error: soloErr } = await adminA.rpc('create_cambusa_external_share', {
            p_piano_id: PLAN_101,
            p_label: 'Genitori Spesa Sabato',
            p_scope: 'solo_spesa',
            p_expires_days: 7,
        });
        assert.equal(soloErr, null);
        assert.ok(soloShare?.token && soloShare.token.length >= 32);

        const { data: fullShare, error: fullErr } = await adminA.rpc('create_cambusa_external_share', {
            p_piano_id: PLAN_101,
            p_label: 'Cuochi esterni VdB',
            p_scope: 'menu_e_spesa',
            p_expires_days: 30,
        });
        assert.equal(fullErr, null);
        assert.ok(fullShare?.token && fullShare.token.length >= 32);

        // 3. Token `solo_spesa` (usato da utente ANONIMO senza account Orme):
        //    vede SOLO la lista spesa di PLAN_101 (niente configurazione né vincoli riservati),
        //    può spuntare RIGA_101_1, NON può toccare RIGA_202_1 né modificare il menu!
        const { data: loadedSolo, error: loadSoloErr } = await anon.rpc('get_cambusa_by_external_token', {
            p_token: soloShare.token,
        });
        assert.equal(loadSoloErr, null);
        assert.equal(loadedSolo.status, 'ok');
        assert.equal(loadedSolo.plan.id, PLAN_101);
        assert.equal(loadedSolo.plan.configurazione, undefined, 'solo_spesa non deve esporre configurazione completa del piano');
        assert.equal(loadedSolo.vincoli, null, 'solo_spesa non deve esporre vincoli alimentari riservati');
        assert.equal(loadedSolo.spesa_righe.length, 1);

        // Spunta consentita su RIGA_101_1
        const { data: checkOk, error: checkOkErr } = await anon.rpc('guest_sync_cambusa_checkoff', {
            p_token: soloShare.token,
            p_riga_id: RIGA_101_1,
            p_expected_revision: 1,
            p_op_id: 'guest-op-1',
            p_preso: true,
            p_quantita_presa_confezioni: 2,
            p_quantita_presa_unita: 1000,
        });
        assert.equal(checkOkErr, null);
        assert.equal(checkOk.status, 'ok');
        assert.equal(checkOk.row.preso, true);

        // Tentativo di spuntare riga di ALTRO piano (PLAN_202) tramite token di PLAN_101 -> bloccato (not_found)
        const { data: crossRowRes } = await anon.rpc('guest_sync_cambusa_checkoff', {
            p_token: soloShare.token,
            p_riga_id: RIGA_202_1,
            p_expected_revision: 1,
            p_op_id: 'guest-op-cross',
            p_preso: true,
            p_quantita_presa_confezioni: 1,
            p_quantita_presa_unita: 500,
        });
        assert.equal(crossRowRes.status, 'not_found', 'Il token di PLAN_101 non deve mai toccare righe di PLAN_202');

        // 4. Token `menu_e_spesa` legge e aggiorna configurazione di PLAN_101,
        //    ma resta completamente isolato da tutte le altre tabelle di Orme
        const { data: loadedFull, error: loadFullErr } = await anon.rpc('get_cambusa_by_external_token', {
            p_token: fullShare.token,
        });
        assert.equal(loadFullErr, null);
        assert.equal(loadedFull.status, 'ok');
        assert.equal(loadedFull.plan.id, PLAN_101);
        assert.ok(loadedFull.plan.configurazione, 'menu_e_spesa riceve configurazione di questa sola cambusa');

        const { data: savedGuest, error: saveGuestErr } = await anon.rpc('guest_save_cambusa_plan', {
            p_token: fullShare.token,
            p_configurazione: {
                ...loadedFull.plan.configurazione,
                defaultMainCourses: ['primo', 'secondo', 'dolce'],
            },
            p_spesa_righe: [
                {
                    chiave_riga: 'manual::extra-guest-1',
                    finestra_id: 'fin-1',
                    reparto: 'Materiale di consumo',
                    nome: 'Carta forno portata dai genitori',
                    is_manuale: true,
                    is_non_alimentare: true,
                    unita: 'pz',
                    fabbisogno_lordo: 2,
                    dispensa_allocata: 0,
                    fabbisogno_netto: 2,
                    confezioni_richieste: 2,
                    quantita_presa_confezioni: 0,
                    quantita_presa_unita: 0,
                    preso: false,
                    stato_riga: 'da_comprare',
                    prezzo_origine: 'mancante',
                },
            ],
            p_stale_row_ids: [],
        });
        assert.equal(saveGuestErr, null);
        assert.equal(savedGuest.status, 'ok');
        assert.ok(savedGuest.spesa_righe.some((r) => r.chiave_riga === 'manual::extra-guest-1'));

        // Anche durante/dopo sessione ospite, anon ha ZERO accesso a verbali, calendario, inventario, lista_attesa, bilancio, altri piani
        for (const privateTable of ['verbali', 'eventi_calendario', 'inventario_attrezzi', 'lista_attesa', 'cambusa_piani']) {
            const { data: leakData, error: leakErr } = await anon.from(privateTable).select('*');
            assert.ok(
                leakErr || (Array.isArray(leakData) && leakData.length === 0),
                `L'ospite esterno non deve mai accedere alla tabella ${privateTable}`
            );
        }

        // 5. Revoca immediata del link: memberB NON può revocare il link di 101; adminA lo revoca e il token muore subito
        const { error: crossRevokeErr } = await memberB.rpc('revoke_cambusa_external_share', {
            p_share_id: fullShare.id,
        });
        assert.ok(crossRevokeErr, 'Un altro gruppo non può revocare i link del gruppo 101');

        const { data: revokedOk, error: revokeErr } = await adminA.rpc('revoke_cambusa_external_share', {
            p_share_id: fullShare.id,
        });
        assert.equal(revokeErr, null);
        assert.equal(revokedOk, true);

        const { data: afterRevoke } = await anon.rpc('get_cambusa_by_external_token', {
            p_token: fullShare.token,
        });
        assert.equal(afterRevoke.status, 'invalid_or_expired', 'Un token revocato deve essere negato immediatamente');

        const { error: writeAfterRevokeErr } = await anon.rpc('guest_save_cambusa_plan', {
            p_token: fullShare.token,
            p_configurazione: {},
            p_spesa_righe: [],
            p_stale_row_ids: [],
        });
        assert.ok(writeAfterRevokeErr, 'Scrittura tramite token revocato deve fallire con 403');
    } finally {
        await srv.close();
    }
});
