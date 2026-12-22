import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

function createMemoryStorage() {
    const map = new Map();
    return {
        get length() { return map.size; },
        key(i) { return Array.from(map.keys())[i] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(String(k), String(v)); },
        removeItem(k) { map.delete(String(k)); },
        clear() { map.clear(); },
        _keys() { return Array.from(map.keys()); },
    };
}

let ls;
let ss;
let offlineMod;
let storeMod;
let serviceMod;
let domainMod;
let tmpDir;

const hookState = {
    onLine: true,
    user: { id: 'user-a', groupId: '101', membershipStatus: 'attivo' },
    serverProfile: { group_id: '101', membership_status: 'attivo' },
    authUser: { id: 'user-a' },
    rpcCalls: [],
    rpcResponder: async () => ({ data: { status: 'ok', row: { riga_revisione: 2 } }, error: null }),
};

test.before(async () => {
    ls = createMemoryStorage();
    ss = createMemoryStorage();
    globalThis.localStorage = ls;
    globalThis.sessionStorage = ss;
    globalThis.window = {
        addEventListener: () => {},
        dispatchEvent: () => true,
    };
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init) {
            this.type = type;
            this.detail = init?.detail;
        }
    };
    Object.defineProperty(globalThis, 'navigator', {
        get() {
            return { onLine: hookState.onLine };
        },
        configurable: true,
    });
    globalThis.caches = {
        keys: async () => [],
        delete: async () => true,
    };
    globalThis.indexedDB = {
        deleteDatabase: () => {
            const req = {};
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
        },
    };
    globalThis.__CAMBUSA_TEST_HOOK__ = hookState;

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orme-cambusa-offline-'));

    const plugin = {
        name: 'cambusa-test-mocks',
        setup(build) {
            build.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'mock-sb', namespace: 'mock-ns' }));
            build.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'mock-sb', namespace: 'mock-ns' }));
            build.onResolve({ filter: /^@\/lib\/data$/ }, () => ({ path: 'mock-data', namespace: 'mock-ns' }));
            build.onLoad({ filter: /.*/, namespace: 'mock-ns' }, (args) => {
                if (args.path === 'mock-sb') {
                    return {
                        contents: `
                            export const supabase = {
                                auth: {
                                    getUser: async () => {
                                        const h = globalThis.__CAMBUSA_TEST_HOOK__;
                                        return { data: { user: h.authUser }, error: h.authUser ? null : new Error('No auth') };
                                    },
                                    signOut: async () => ({ error: null }),
                                },
                                from: () => ({
                                    select: () => ({
                                        eq: () => ({
                                            maybeSingle: async () => {
                                                const h = globalThis.__CAMBUSA_TEST_HOOK__;
                                                return { data: h.serverProfile, error: null };
                                            },
                                        }),
                                    }),
                                }),
                                rpc: async (name, args) => {
                                    const h = globalThis.__CAMBUSA_TEST_HOOK__;
                                    h.rpcCalls.push({ name, args });
                                    return h.rpcResponder(name, args);
                                },
                            };
                        `,
                        loader: 'js',
                    };
                }
                if (args.path === 'mock-data') {
                    return {
                        contents: `
                            export const getUser = async () => globalThis.__CAMBUSA_TEST_HOOK__.user;
                            export const isActiveGroupMember = (u) => Boolean(u && u.groupId && u.membershipStatus === 'attivo');
                            export const ensureFreshAuthSession = async () => true;
                        `,
                        loader: 'js',
                    };
                }
                return null;
            });
        },
    };

    const offlineOut = path.join(tmpDir, 'offline.mjs');
    const storeOut = path.join(tmpDir, 'store.mjs');
    const serviceOut = path.join(tmpDir, 'service.mjs');
    const domainOut = path.join(tmpDir, 'domain.mjs');

    await Promise.all([
        esbuild.build({
            entryPoints: [path.resolve('src/lib/offline.ts')],
            outfile: offlineOut,
            bundle: true,
            format: 'esm',
            platform: 'node',
            tsconfig: path.resolve('tsconfig.app.json'),
            plugins: [plugin],
        }),
        esbuild.build({
            entryPoints: [path.resolve('src/lib/cambusa/offlineStore.ts')],
            outfile: storeOut,
            bundle: true,
            format: 'esm',
            platform: 'node',
            tsconfig: path.resolve('tsconfig.app.json'),
            plugins: [plugin],
        }),
        esbuild.build({
            entryPoints: [path.resolve('src/lib/cambusa/service.ts')],
            outfile: serviceOut,
            bundle: true,
            format: 'esm',
            platform: 'node',
            tsconfig: path.resolve('tsconfig.app.json'),
            plugins: [plugin],
        }),
        esbuild.build({
            entryPoints: [path.resolve('src/lib/cambusa/domain.ts')],
            outfile: domainOut,
            bundle: true,
            format: 'esm',
            platform: 'node',
            tsconfig: path.resolve('tsconfig.app.json'),
            plugins: [plugin],
        }),
    ]);

    offlineMod = await import(pathToFileURL(offlineOut).href);
    storeMod = await import(pathToFileURL(storeOut).href);
    serviceMod = await import(pathToFileURL(serviceOut).href);
    domainMod = await import(pathToFileURL(domainOut).href);
});

test.after(() => {
    try {
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
        // ignore
    }
});

test('Cambusa Offline: prima apertura offline fallisce pulita e opt-in esclude sempre vincoli riservati/PII', async () => {
    ls.clear();
    hookState.user = { id: 'user-a', groupId: '101', membershipStatus: 'attivo' };
    hookState.onLine = false;

    const coldRes = await serviceMod.loadCambusaPlanById('piano-non-salvato');
    assert.equal(coldRes.status, 'offline_not_available');
    assert.equal(ls.getItem('offline_write_queue'), null);

    // Salva copia opt-in su piano con vincoli riservati allergie
    const plan = domainMod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'L/C',
        attivitaTipo: 'caccia',
        titolo: 'Caccia Test Offline',
        dataInizio: '2026-12-26',
        dataFine: '2026-12-27',
    });
    plan.id = 'piano-offline-1';
    plan.vincoliRiservati = {
        verificaStaffStato: 'da_verificare',
        vincoli: [
            {
                id: 'v1',
                livello: 'obbligatorio',
                tipo: 'allergene',
                scope: 'tutti',
                target: 'arachidi',
                personaCount: 1,
                confermato: true,
                verificatoLabelRichiesta: true,
            },
        ],
        sovrapposizioni: [],
    };
    const summary = domainMod.calculateShoppingSummary(plan);
    const snap = storeMod.saveOfflineSnapshot('user-a', plan, summary, 'gestore');
    assert.ok(snap);
    assert.equal(snap.pendingVerificationsOnlineRequired, true);

    const rawStored = ls.getItem(storeMod.buildOfflineKey('user-a', '101', 'piano-offline-1'));
    assert.ok(rawStored);
    assert.equal(rawStored.includes('arachidi'), false, 'La copia offline non deve contenere allergie/vincoli riservati');
    assert.equal(rawStored.includes('vincoliRiservati'), false);

    // Riapertura offline con copia opt-in
    const loadedOffline = await serviceMod.loadCambusaPlanById('piano-offline-1');
    assert.equal(loadedOffline.status, 'offline_snapshot');
    assert.equal(loadedOffline.plan.vincoliRiservati.vincoli.length, 0);
    assert.equal(loadedOffline.plan.vincoliRiservati.verificaStaffStato, 'da_verificare');

    // Altro gruppo / altro utente non vede la copia offline di user-a
    hookState.user = { id: 'user-b', groupId: '202', membershipStatus: 'attivo' };
    const crossOffline = await serviceMod.loadCambusaPlanById('piano-offline-1');
    assert.equal(crossOffline.status, 'offline_not_available');
});

test('Cambusa Offline Sync: revoca scarta la coda senza RPC, conflitto rilevato, logout pulisce tutto', async () => {
    ls.clear();
    hookState.rpcCalls = [];
    hookState.onLine = true;
    hookState.user = { id: 'user-a', groupId: '101', membershipStatus: 'attivo' };
    hookState.authUser = { id: 'user-a' };
    hookState.serverProfile = { group_id: '101', membership_status: 'attivo' };

    storeMod.enqueueCambusaCheckoffOp({
        opId: 'op-offline-1',
        userId: 'user-a',
        groupId: '101',
        pianoId: 'piano-1',
        rigaId: 'riga-1',
        chiaveRiga: 'k-1',
        expectedRevision: 1,
        desiredState: {
            preso: true,
            quantitaPresaConfezioni: 2,
            quantitaPresaUnita: 1000,
            prezzoUnitarioCentesimi: 150,
            prezzoOrigine: 'inserito',
            verificaEtichettaFatta: true,
            negozioId: null,
        },
        createdAt: Date.now(),
    });
    assert.equal(storeMod.hasAnyPendingCambusaOps('user-a'), true);

    // 1. Se server indica utente revocato -> 0 RPC inviate e coda scartata
    hookState.serverProfile = { group_id: '101', membership_status: 'uscito' };
    const revokedSync = await storeMod.syncPendingCambusaOps({
        userId: 'user-a',
        groupId: '101',
        pianoId: 'piano-1',
        membershipStatus: 'attivo',
    });
    assert.equal(hookState.rpcCalls.length, 0);
    assert.equal(revokedSync.dropped, 1);
    assert.equal(storeMod.hasAnyPendingCambusaOps('user-a'), false);

    // 2. Rimetto operazione e simulo conflitto di revisione lato server
    hookState.serverProfile = { group_id: '101', membership_status: 'attivo' };
    storeMod.enqueueCambusaCheckoffOp({
        opId: 'op-offline-2',
        userId: 'user-a',
        groupId: '101',
        pianoId: 'piano-1',
        rigaId: 'riga-1',
        chiaveRiga: 'k-1',
        expectedRevision: 1,
        desiredState: {
            preso: true,
            quantitaPresaConfezioni: 3,
            quantitaPresaUnita: 1500,
            prezzoUnitarioCentesimi: null,
            prezzoOrigine: 'mancante',
            verificaEtichettaFatta: false,
            negozioId: null,
        },
        createdAt: Date.now(),
    });
    hookState.rpcResponder = async () => ({
        data: {
            status: 'conflict',
            serverRow: { preso: false, quantita_presa_confezioni: 1, riga_revisione: 4 },
        },
        error: null,
    });

    const conflictSync = await storeMod.syncPendingCambusaOps({
        userId: 'user-a',
        groupId: '101',
        pianoId: 'piano-1',
        membershipStatus: 'attivo',
    });
    assert.equal(conflictSync.conflicts.length, 1);
    assert.equal(conflictSync.conflicts[0].serverRevisione, 4);

    // 3. Logout / clearAllPrivateClientState elimina snapshot e code ops cambusa
    ls.setItem('cambusa_offline::user-a::101::piano-1', '{"test":true}');
    ls.setItem('cambusa_ops::user-a::101::piano-1', '[{"opId":"x"}]');
    await offlineMod.clearAllPrivateClientState();
    assert.equal(
        ls._keys().some((k) => k.startsWith('cambusa_offline::') || k.startsWith('cambusa_ops::')),
        false,
        'Logout deve eliminare tutte le cache ed operazioni pendenti cambusa'
    );
});
