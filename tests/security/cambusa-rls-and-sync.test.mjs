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
