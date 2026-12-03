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
        _dump() { return Object.fromEntries(map.entries()); },
    };
}

let offlineMod;
let tmpOutFile;
let supabaseCalls = [];
let ls;
let ss;
let deletedIndexedDbs = [];
let cacheStoreNames;

test.before(async () => {
    ls = createMemoryStorage();
    ss = createMemoryStorage();
    cacheStoreNames = new Set(['orme-cache-v1', 'orme-cache-v2', 'supabase-db-cache', 'workbox-precache-v2']);
    deletedIndexedDbs = [];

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
        value: { onLine: true },
        configurable: true,
        writable: true,
    });
    globalThis.caches = {
        keys: async () => Array.from(cacheStoreNames),
        delete: async (name) => cacheStoreNames.delete(name),
    };
    globalThis.indexedDB = {
        deleteDatabase: (name) => {
            deletedIndexedDbs.push(name);
            const req = {};
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
        },
    };

    // Bundle src/lib/offline.ts substituting ./supabase with an inline mock tracker
    tmpOutFile = path.join(os.tmpdir(), `orme-offline-test-${Date.now()}.mjs`);
    await esbuild.build({
        entryPoints: [path.resolve('src/lib/offline.ts')],
        outfile: tmpOutFile,
        bundle: true,
        format: 'esm',
        platform: 'node',
        plugins: [
            {
                name: 'mock-supabase',
                setup(build) {
                    build.onResolve({ filter: /^\.\/supabase$/ }, () => ({
                        path: 'mock-supabase',
                        namespace: 'mock-supabase-ns',
                    }));
                    build.onLoad({ filter: /.*/, namespace: 'mock-supabase-ns' }, () => ({
                        contents: `
                            export const supabase = {
                                auth: {
                                    getUser: async () => ({ data: { user: null }, error: null }),
                                },
                                from: (table) => ({
                                    insert: async (data) => {
                                        globalThis.__supabaseCalls.push({ action: 'insert', table, data });
                                        return { error: null };
                                    },
                                    update: (data) => ({
                                        eq: async (k, v) => {
                                            globalThis.__supabaseCalls.push({ action: 'update', table, data, filter: { [k]: v } });
                                            return { error: null };
                                        },
                                    }),
                                    upsert: async (data) => {
                                        globalThis.__supabaseCalls.push({ action: 'upsert', table, data });
                                        return { error: null };
                                    },
                                    delete: () => ({
                                        eq: async (k, v) => {
                                            globalThis.__supabaseCalls.push({ action: 'delete', table, filter: { [k]: v } });
                                            return { error: null };
                                        },
                                    }),
                                }),
                            };
                        `,
                        loader: 'js',
                    }));
                },
            },
        ],
    });

    globalThis.__supabaseCalls = supabaseCalls;
    offlineMod = await import(pathToFileURL(tmpOutFile).href);
});

test.after(() => {
    try {
        if (tmpOutFile && fs.existsSync(tmpOutFile)) fs.unlinkSync(tmpOutFile);
    } catch {
        // ignore
    }
});

test('Cache condivisa rifiuta tutti i dati privati/minori e consente solo la proiezione pubblica locations', () => {
    ls.clear();
    const privateKeys = [
        'lista_attesa',
        'lista_attesa_101',
        'verbali',
        'verbali_101',
        'bilancio',
        'membri',
        'currentUser',
        'users',
        'inventario_attrezzi',
        'servizi_trasporto',
    ];

    for (const k of privateKeys) {
        // Simula anche un residuo legacy preesistente
        ls.setItem(`cache_${k}`, JSON.stringify([{ secret: 'minore-o-privato' }]));
        assert.equal(offlineMod.getCachedData(k), null, `getCachedData("${k}") MUST return null and scrub legacy entry`);
        assert.equal(ls.getItem(`cache_${k}`), null, `Legacy private cache_${k} MUST be scrubbed`);

        offlineMod.setCachedData(k, [{ secret: 'minore' }]);
        assert.equal(ls.getItem(`cache_${k}`), null, `setCachedData("${k}") MUST NOT write private data`);
    }

    // Proiezione pubblica consentita
    offlineMod.setCachedData('locations', [{ id: 'loc-1', name: 'Base Pubblica' }]);
    assert.deepEqual(offlineMod.getCachedData('locations'), [{ id: 'loc-1', name: 'Base Pubblica' }]);
});

test('Offline write queue rifiuta tabelle private e NON sincronizza MAI record di altro account, altro gruppo o revocato', async () => {
    ls.clear();
    supabaseCalls.length = 0;

    // 1. Tabelle private mai accodate
    for (const privTable of ['lista_attesa', 'verbali', 'users', 'bilancio', 'servizi_trasporto', 'preventivi_trasporto']) {
        const queued = offlineMod.enqueueOfflineWrite('insert', privTable, { secret: '1' }, undefined, {
            userId: 'user-a',
            groupId: '101',
        });
        assert.equal(queued, false, `Private table ${privTable} MUST NOT be queued offline`);
    }
    assert.equal(offlineMod.getOfflineQueue().length, 0);

    // 2. Scrittura su locations senza proprietario rifiutata; con proprietario spoglia contacts/email
    assert.equal(offlineMod.enqueueOfflineWrite('insert', 'locations', { name: 'NoOwner' }), false);
    const queuedLoc = offlineMod.enqueueOfflineWrite(
        'insert',
        'locations',
        { name: 'Base Offline', contacts: [{ value: '+39 333 000' }], email: 'priv@test.it' },
        undefined,
        { userId: 'user-a', groupId: '101' }
    );
    assert.equal(queuedLoc, true);
    const q = offlineMod.getOfflineQueue();
    assert.equal(q.length, 1);
    assert.equal('contacts' in q[0].data, false, 'Private contacts must be stripped even from queued locations');
    assert.equal('email' in q[0].data, false, 'Private email must be stripped from queued locations');

    // 3. Cambio account (user-b, group 202): operazione di user-a SCARTATA, ZERO chiamate Supabase!
    const switchRes = await offlineMod.syncOfflineQueue({
        userId: 'user-b',
        groupId: '202',
        membershipStatus: 'attivo',
    });
    assert.equal(switchRes.synced, 0);
    assert.equal(switchRes.dropped, 1);
    assert.equal(supabaseCalls.length, 0, 'Foreign account queue record MUST NEVER be synced');
    assert.equal(offlineMod.getOfflineQueue().length, 0);

    // 4. Utente revocato (membership_status = 'uscito'): operazione SCARTATA, ZERO chiamate!
    offlineMod.enqueueOfflineWrite('insert', 'locations', { name: 'Base Revoked' }, undefined, {
        userId: 'user-a',
        groupId: '101',
    });
    const revRes = await offlineMod.syncOfflineQueue({
        userId: 'user-a',
        groupId: '101',
        membershipStatus: 'uscito',
    });
    assert.equal(revRes.synced, 0);
    assert.equal(revRes.dropped, 1);
    assert.equal(supabaseCalls.length, 0, 'Revoked account queue record MUST NEVER be synced');

    // 5. Stesso account + gruppo attivo: sincronizzato correttamente!
    offlineMod.enqueueOfflineWrite('insert', 'locations', { name: 'Base Same Active' }, undefined, {
        userId: 'user-a',
        groupId: '101',
    });
    const okRes = await offlineMod.syncOfflineQueue({
        userId: 'user-a',
        groupId: '101',
        membershipStatus: 'attivo',
    });
    assert.equal(okRes.synced, 1);
    assert.equal(okRes.dropped, 0);
    assert.equal(supabaseCalls.length, 1);
});

test('Logout / cambio account / uscita offline rimuove tutte le cache private, bozze, IndexedDB e cache PWA legacy', async () => {
    ls.clear();
    ss.clear();
    deletedIndexedDbs.length = 0;
    cacheStoreNames = new Set(['orme-cache-v1', 'orme-cache-v2', 'supabase-db-cache', 'workbox-precache-v2']);

    // Popola residui privati + preferenza tema + catalogo pubblico
    ls.setItem('theme', 'dark');
    ls.setItem('cache_locations', JSON.stringify([{ id: 'pub-1' }]));
    ls.setItem('cache_lista_attesa', JSON.stringify([{ nome: 'Minore' }]));
    ls.setItem('cache_verbali_101', JSON.stringify([{ titolo: 'Verbale' }]));
    ls.setItem('cache_currentUser', JSON.stringify({ id: 'user-a' }));
    ls.setItem('verbale_draft_101', 'Bozza riservata');
    ls.setItem('offline_write_queue', '[{"table":"locations"}]');
    ls.setItem('orme_last_export_lista_attesa', '123456');
    ls.setItem('akela_user_name', 'Aquila');
    ls.setItem('orme_settings', JSON.stringify({ autoExport: true }));
    ss.setItem('orme_location_filters', '{"searchTerm":"Santa"}');

    // Simula uscita OFFLINE
    globalThis.navigator.onLine = false;
    await offlineMod.clearAllPrivateClientState({ keepPublicLocations: true });

    // Tutti i dati privati devono essere spariti
    assert.equal(ls.getItem('cache_lista_attesa'), null);
    assert.equal(ls.getItem('cache_verbali_101'), null);
    assert.equal(ls.getItem('cache_currentUser'), null);
    assert.equal(ls.getItem('verbale_draft_101'), null);
    assert.equal(ls.getItem('offline_write_queue'), null);
    assert.equal(ls.getItem('orme_last_export_lista_attesa'), null);
    assert.equal(ls.getItem('akela_user_name'), null);
    assert.equal(ls.getItem('orme_settings'), null);
    assert.equal(ss.getItem('orme_location_filters'), null);

    // Tema UI e catalogo pubblico preservati
    assert.equal(ls.getItem('theme'), 'dark');
    assert.ok(ls.getItem('cache_locations'));

    // IndexedDB orme_backup_db rimosso
    assert.ok(deletedIndexedDbs.includes('orme_backup_db'));

    // Cache PWA legacy & supabase-db-cache rimosse; precache asset statici intatto
    assert.equal(cacheStoreNames.has('orme-cache-v1'), false);
    assert.equal(cacheStoreNames.has('orme-cache-v2'), false);
    assert.equal(cacheStoreNames.has('supabase-db-cache'), false);
    assert.equal(cacheStoreNames.has('workbox-precache-v2'), true);

    globalThis.navigator.onLine = true;
});
