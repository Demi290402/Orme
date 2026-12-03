import http from 'node:http';
import crypto from 'node:crypto';
import { createSyntheticDataset, SYNTHETIC_PASSWORD, sha256Hex } from './dataset.mjs';

const SIGNING_SECRET = 'synthetic-staging-hmac-secret-only';

function base64Url(input) {
    return Buffer.from(input)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function makeFakeJwt(user) {
    const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = base64Url(
        JSON.stringify({
            sub: user.id,
            email: user.email,
            role: 'authenticated',
            aud: 'authenticated',
            iat: nowSec,
            exp: nowSec + 3600 * 12,
        })
    );
    const sig = base64Url(crypto.createHmac('sha256', SIGNING_SECRET).update(`${header}.${payload}`).digest());
    return `${header}.${payload}.${sig}`;
}

function verifyFakeJwt(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, s] = parts;
    const expected = base64Url(crypto.createHmac('sha256', SIGNING_SECRET).update(`${h}.${p}`).digest());
    if (s !== expected) return null;
    try {
        const json = JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (!json.sub || (json.exp && json.exp < Math.floor(Date.now() / 1000))) return null;
        return json;
    } catch {
        return null;
    }
}

function makeSignedStorageToken(objectPath, expiresAtMs) {
    const payload = `${objectPath}|${expiresAtMs}`;
    const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
    return `${expiresAtMs}.${sig}`;
}

function verifySignedStorageToken(objectPath, token) {
    if (!token || !token.includes('.')) return false;
    const [expStr, sig] = token.split('.');
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Date.now()) return false;
    const expected = crypto.createHmac('sha256', SIGNING_SECRET).update(`${objectPath}|${exp}`).digest('hex');
    return sig === expected;
}

function redactPiiForLlm(text) {
    return String(text || '')
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email-redatta]')
        .replace(/(?:\+39\s*)?(?:0\d{1,3}[\s.-]?\d{5,8}|3\d{2}[\s.-]?\d{3}[\s.-]?\d{3,4})/g, '[telefono-redatto]')
        .replace(/\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi, '[cf-redatto]');
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const PUBLIC_LOCATION_COLS = [
    'id', 'name', 'region', 'province', 'commune', 'address', 'activities', 'quick_note',
    'coordinates', 'beds', 'accantonamento_capacity', 'bathrooms',
    'has_tents', 'has_refectory', 'has_rover_service', 'has_church', 'has_green_space',
    'has_equipped_kitchen', 'has_poles', 'has_disabled_access', 'has_heating', 'has_water_points',
    'truck_distance', 'has_pastures', 'has_insects', 'has_diseases', 'has_little_shade',
    'has_very_busy_area', 'other_attention', 'other_logistics', 'rover_service_description',
    'restrictions', 'other_restrictions', 'website', 'facebook', 'instagram', 'google_maps_link',
    'description', 'pricing', 'availability_status', 'avg_rating', 'reviews_count',
    'price_category', 'views_count', 'last_updated_at', 'last_updated_by', 'created_at',
];

const PRIVILEGED_USER_COLS = new Set([
    'group_id', 'group_name', 'region', 'scout_zone',
    'membership_status', 'group_role', 'has_valid_pin', 'coca_approvals',
]);

const TENANT_PRIVATE_TABLES = new Set([
    'verbali', 'membri', 'impostazioni_verbali', 'bilancio',
    'eventi_calendario', 'storico_eventi', 'inventario_luoghi',
    'inventario_attrezzi', 'preventivi_trasporto',
]);

const SERVER_ONLY_TABLES = new Set([
    'group_invites', 'group_invite_attempts', 'notification_dispatch_log',
    'waitlist_intake_rate_limit', 'akela_usage_limits', 'backups',
]);

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function projectObject(row, cols) {
    const out = {};
    for (const c of cols) {
        if (c in row) out[c] = row[c];
    }
    return out;
}

function parsePostgrestFilters(searchParams) {
    const filters = [];
    for (const [key, value] of searchParams.entries()) {
        if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) continue;
        if (key === 'or') {
            filters.push({ type: 'or', raw: value });
            continue;
        }
        const dotIdx = value.indexOf('.');
        if (dotIdx === -1) continue;
        const op = value.slice(0, dotIdx);
        const val = value.slice(dotIdx + 1);
        filters.push({ type: 'col', col: key, op, val });
    }
    return filters;
}

function matchSingleFilter(row, col, op, val) {
    const cell = row[col];
    if (op === 'eq') return String(cell) === String(val);
    if (op === 'neq') return String(cell) !== String(val);
    if (op === 'ilike') {
        const pattern = String(val).replace(/\*/g, '%').replace(/^%|%$/g, '').toLowerCase();
        return String(cell ?? '').toLowerCase() === pattern || String(cell ?? '').toLowerCase().includes(pattern);
    }
    if (op === 'is') {
        if (val === 'null') return cell === null || cell === undefined;
        if (val === 'true') return cell === true;
        if (val === 'false') return cell === false;
    }
    if (op === 'in') {
        const list = val.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
        return list.includes(String(cell));
    }
    if (op === 'not') {
        const subDot = val.indexOf('.');
        if (subDot === -1) return true;
        return !matchSingleFilter(row, col, val.slice(0, subDot), val.slice(subDot + 1));
    }
    return true;
}

function applyPostgrestFilters(rows, filters) {
    return rows.filter((row) => {
        for (const f of filters) {
            if (f.type === 'col') {
                if (!matchSingleFilter(row, f.col, f.op, f.val)) return false;
            } else if (f.type === 'or') {
                const inner = f.raw.replace(/^\(|\)$/g, '');
                const clauses = inner.split(',');
                const anyMatch = clauses.some((clause) => {
                    const parts = clause.split('.');
                    if (parts.length < 3) return false;
                    return matchSingleFilter(row, parts[0], parts[1], parts.slice(2).join('.'));
                });
                if (!anyMatch) return false;
            }
        }
        return true;
    });
}

function applyOrdering(rows, orderParam) {
    if (!orderParam) return rows;
    const specs = orderParam.split(',').map((part) => {
        const [col, dir] = part.split('.');
        return { col, desc: dir === 'desc' };
    });
    return [...rows].sort((a, b) => {
        for (const { col, desc } of specs) {
            const va = a[col] ?? '';
            const vb = b[col] ?? '';
            if (va < vb) return desc ? 1 : -1;
            if (va > vb) return desc ? -1 : 1;
        }
        return 0;
    });
}

function readRawBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

export function createMockSupabaseServer(initialConfig = {}) {
    let db = createSyntheticDataset();
    let config = {
        akelaEnabled: true,
        akelaDailyMax: 25,
        force500Paths: [],
        ...initialConfig,
    };

    const fakeMailerOutbox = [];
    const serverLogs = [];
    const akelaExternalCalls = [];
    const requestLog = [];

    function logEvent(category, message) {
        serverLogs.push({ timestamp: new Date().toISOString(), category, message });
    }

    function getCaller(req) {
        const authHeader = req.headers.authorization || '';
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (!match) return null;
        const payload = verifyFakeJwt(match[1].trim());
        if (!payload) return null;
        const user = db.users.find((u) => u.id === payload.sub);
        return user || null;
    }

    function isActiveMember(user) {
        return Boolean(user && user.membership_status === 'attivo' && user.group_id);
    }

    function isGroupAdmin(user) {
        return isActiveMember(user) && user.group_role === 'capo_gruppo';
    }

    const BASE_CORS_HEADERS = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, range, prefer, accept, accept-profile, content-profile, x-supabase-api-version, x-upsert, cache-control, x-client-timestamp',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD',
        'Access-Control-Expose-Headers': 'content-range, x-total-count',
    };

    function sendJson(res, status, data, extraHeaders = {}) {
        const body = JSON.stringify(data);
        res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            ...BASE_CORS_HEADERS,
            ...extraHeaders,
        });
        res.end(body);
    }

    function sendRestResult(req, res, rows, totalCount = null) {
        const accept = req.headers.accept || '';
        const isSingle = accept.includes('application/vnd.pgrst.object+json');
        const rangeHeader = req.headers.range;
        const reqUrl = new URL(req.url, 'http://127.0.0.1');
        const qOffset = reqUrl.searchParams.get('offset') !== null ? Math.max(0, Number(reqUrl.searchParams.get('offset'))) : null;
        const qLimit = reqUrl.searchParams.get('limit') !== null ? Math.max(0, Number(reqUrl.searchParams.get('limit'))) : null;

        let sliced = rows;
        const total = totalCount ?? rows.length;
        const headers = {};

        if (rangeHeader && /^(\d+)-(\d+)$/.test(rangeHeader)) {
            const [, startStr, endStr] = rangeHeader.match(/^(\d+)-(\d+)$/);
            const start = Number(startStr);
            const end = Number(endStr);
            sliced = rows.slice(start, end + 1);
            headers['Content-Range'] = sliced.length > 0 ? `${start}-${start + sliced.length - 1}/${total}` : `*/${total}`;
        } else if (qOffset !== null || qLimit !== null) {
            const start = qOffset ?? 0;
            sliced = qLimit !== null ? rows.slice(start, start + qLimit) : rows.slice(start);
            headers['Content-Range'] = sliced.length > 0 ? `${start}-${start + sliced.length - 1}/${total}` : `*/${total}`;
        } else {
            headers['Content-Range'] = rows.length > 0 ? `0-${rows.length - 1}/${total}` : `*/${total}`;
        }

        if (isSingle) {
            if (sliced.length === 0) {
                return sendJson(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows' });
            }
            return sendJson(res, 200, sliced[0], headers);
        }
        return sendJson(res, 200, sliced, headers);
    }

    const server = http.createServer(async (req, res) => {
        if (req.method === 'OPTIONS') {
            const requested = req.headers['access-control-request-headers'];
            res.writeHead(204, {
                ...BASE_CORS_HEADERS,
                'Access-Control-Allow-Headers': requested
                    ? `${BASE_CORS_HEADERS['Access-Control-Allow-Headers']}, ${requested}`
                    : BASE_CORS_HEADERS['Access-Control-Allow-Headers'],
            });
            res.end();
            return;
        }

        const url = new URL(req.url, 'http://127.0.0.1');
        const pathname = url.pathname;
        const caller = getCaller(req);

        requestLog.push({
            method: req.method,
            path: pathname,
            query: url.search,
            callerId: caller?.id || 'anon',
            ts: Date.now(),
        });

        // Forced 500 fault injection for error-handling tests
        if (config.force500Paths.some((p) => pathname.startsWith(p))) {
            return sendJson(res, 500, { error: 'Simulated staging server failure' });
        }

        try {
            // ─── AUDIT CONTROL ENDPOINTS ───────────────────────────
            if (pathname === '/__audit/reset' && req.method === 'POST') {
                db = createSyntheticDataset();
                fakeMailerOutbox.length = 0;
                serverLogs.length = 0;
                akelaExternalCalls.length = 0;
                requestLog.length = 0;
                config = { akelaEnabled: true, akelaDailyMax: 25, force500Paths: [] };
                return sendJson(res, 200, { ok: true });
            }

            if (pathname === '/__audit/config' && req.method === 'POST') {
                const raw = await readRawBody(req);
                const patch = JSON.parse(raw.toString('utf8') || '{}');
                config = { ...config, ...patch };
                return sendJson(res, 200, { ok: true, config });
            }

            if (pathname === '/__audit/mailer' && req.method === 'GET') {
                return sendJson(res, 200, {
                    outbox: fakeMailerOutbox,
                    logs: serverLogs,
                    akelaExternalCalls,
                    requests: requestLog.slice(-100),
                });
            }

            if (pathname === '/__audit/state' && req.method === 'GET') {
                return sendJson(res, 200, {
                    waitlistCount: db.lista_attesa.length,
                    waitlistEntries: db.lista_attesa,
                    notificationsCount: db.notifications.length,
                    notifications: db.notifications,
                    invitesCount: db.group_invites.length,
                });
            }

            // ─── AUTH ENDPOINTS ────────────────────────────────────
            if (pathname === '/auth/v1/token' && req.method === 'POST') {
                const raw = await readRawBody(req);
                const body = JSON.parse(raw.toString('utf8') || '{}');
                const grantType = url.searchParams.get('grant_type') || 'password';

                if (grantType === 'refresh_token') {
                    const user = caller || db.users.find((u) => `refresh-${u.id}` === body.refresh_token);
                    if (!user) return sendJson(res, 401, { error: 'invalid_grant', error_description: 'Invalid refresh token' });
                    const token = makeFakeJwt(user);
                    return sendJson(res, 200, {
                        access_token: token,
                        token_type: 'bearer',
                        expires_in: 43200,
                        expires_at: Math.floor(Date.now() / 1000) + 43200,
                        refresh_token: `refresh-${user.id}`,
                        user: { id: user.id, email: user.email, role: 'authenticated' },
                    });
                }

                const email = String(body.email || '').trim().toLowerCase();
                const password = String(body.password || '');
                const user = db.users.find((u) => u.email.toLowerCase() === email);
                if (!user || password !== SYNTHETIC_PASSWORD) {
                    return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
                }
                const token = makeFakeJwt(user);
                return sendJson(res, 200, {
                    access_token: token,
                    token_type: 'bearer',
                    expires_in: 43200,
                    expires_at: Math.floor(Date.now() / 1000) + 43200,
                    refresh_token: `refresh-${user.id}`,
                    user: { id: user.id, email: user.email, role: 'authenticated' },
                });
            }

            if (pathname === '/auth/v1/signup' && req.method === 'POST') {
                const raw = await readRawBody(req);
                const body = JSON.parse(raw.toString('utf8') || '{}');
                const email = String(body.email || '').trim().toLowerCase();
                if (!email || !body.password) {
                    return sendJson(res, 400, { error: 'invalid_signup' });
                }
                const existing = db.users.find((u) => u.email.toLowerCase() === email);
                if (existing) {
                    return sendJson(res, 422, { msg: 'User already registered' });
                }
                const newId = crypto.randomUUID();
                const authUser = { id: newId, email, role: 'authenticated' };
                const token = makeFakeJwt(authUser);
                return sendJson(res, 200, {
                    access_token: token,
                    token_type: 'bearer',
                    expires_in: 43200,
                    refresh_token: `refresh-${newId}`,
                    user: authUser,
                });
            }

            if (pathname === '/auth/v1/user' && req.method === 'GET') {
                if (!caller) return sendJson(res, 401, { message: 'Invalid JWT' });
                return sendJson(res, 200, { id: caller.id, email: caller.email, role: 'authenticated' });
            }

            if (pathname === '/auth/v1/logout' && req.method === 'POST') {
                res.writeHead(204, BASE_CORS_HEADERS);
                res.end();
                return;
            }

            // ─── RPC ENDPOINTS (/rest/v1/rpc/<name>) ───────────────
            if (pathname.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
                const fnName = pathname.slice('/rest/v1/rpc/'.length);
                const raw = await readRawBody(req);
                const args = JSON.parse(raw.toString('utf8') || '{}');

                if (fnName === 'verify_group_pin') {
                    return sendJson(res, 404, { code: 'PGRST202', message: 'Function verify_group_pin does not exist' });
                }

                if (fnName === 'submit_public_waitlist_entry') {
                    const groupId = String(args.p_group_id || '').trim();
                    const nomeGenitore = String(args.p_nome_genitore || '').trim();
                    const telGenitore = String(args.p_telefono_genitore || '').trim();
                    const nomeRagazzo = String(args.p_nome_ragazzo || '').trim();
                    const cognomeRagazzo = String(args.p_cognome_ragazzo || '').trim();
                    const dataNascita = String(args.p_data_nascita || '').trim();
                    const classe = args.p_classe ? String(args.p_classe).trim() : null;
                    const note = args.p_note ? String(args.p_note).trim() : null;

                    const group = db.gruppi_scout.find((g) => String(g.id) === groupId || g.group_name === groupId);
                    if (!group) {
                        return sendJson(res, 200, { accepted: false, message: 'Gruppo scout non trovato.' });
                    }
                    const canonicalGid = String(group.id);
                    const settings = db.impostazioni_iscrizione.find((s) => s.group_id === canonicalGid);
                    if (settings) {
                        const nowMs = Date.now();
                        if (settings.is_open === false) {
                            return sendJson(res, 200, { accepted: false, message: 'Le iscrizioni per questo gruppo sono attualmente chiuse.' });
                        }
                        if (settings.open_from && nowMs < new Date(settings.open_from).getTime()) {
                            return sendJson(res, 200, { accepted: false, message: 'La finestra di iscrizione non è ancora aperta.' });
                        }
                        if (settings.open_until && nowMs > new Date(settings.open_until).getTime()) {
                            return sendJson(res, 200, { accepted: false, message: 'La finestra di iscrizione è chiusa.' });
                        }
                    }

                    if (
                        nomeGenitore.length < 2 || nomeGenitore.length > 120 ||
                        telGenitore.length < 6 || telGenitore.length > 30 ||
                        nomeRagazzo.length < 2 || nomeRagazzo.length > 80 ||
                        cognomeRagazzo.length < 2 || cognomeRagazzo.length > 80 ||
                        !/^\d{4}-\d{2}-\d{2}$/.test(dataNascita)
                    ) {
                        return sendJson(res, 200, { accepted: false, message: 'Compila correttamente tutti i campi obbligatori.' });
                    }

                    const birthDate = new Date(dataNascita);
                    const nowDate = new Date();
                    if (isNaN(birthDate.getTime()) || birthDate > nowDate || birthDate.getFullYear() < 1995) {
                        return sendJson(res, 200, { accepted: false, message: 'Data di nascita non valida.' });
                    }

                    // Rate limit (max 25/hour per group + fingerprint)
                    const fingerprint = sha256Hex(`${canonicalGid}|${nomeRagazzo.toLowerCase()}|${cognomeRagazzo.toLowerCase()}|${dataNascita}`);
                    const oneHourAgo = Date.now() - 3600 * 1000;
                    const recentAttempts = db.waitlist_intake_rate_limit.filter(
                        (a) => a.group_id === canonicalGid && a.ts > oneHourAgo
                    ).length;
                    if (recentAttempts >= 25) {
                        return sendJson(res, 200, { accepted: false, message: 'Troppi invii recenti. Riprova più tardi.' });
                    }
                    db.waitlist_intake_rate_limit.push({ group_id: canonicalGid, fingerprint, ts: Date.now() });

                    // Server-side dedup — IDENTICAL generic response whether first time or repeat!
                    const isDup = db.lista_attesa.some(
                        (e) =>
                            e.group_id === canonicalGid &&
                            e.nome_ragazzo.toLowerCase() === nomeRagazzo.toLowerCase() &&
                            e.cognome_ragazzo.toLowerCase() === cognomeRagazzo.toLowerCase() &&
                            e.data_nascita === dataNascita
                    );

                    const genericResponse = {
                        accepted: true,
                        message: 'Richiesta ricevuta correttamente. Il gruppo scout ti contatterà all\'apertura delle iscrizioni.',
                    };

                    if (!isDup) {
                        const newEntry = {
                            id: crypto.randomUUID(),
                            group_id: canonicalGid,
                            nome_genitore: nomeGenitore,
                            telefono_genitore: telGenitore,
                            nome_ragazzo: nomeRagazzo,
                            cognome_ragazzo: cognomeRagazzo,
                            data_nascita: dataNascita,
                            classe, // NULL if omitted — never invented!
                            data_iscrizione: new Date().toISOString().slice(0, 10),
                            note, // NULL if omitted — never invented!
                            created_at: new Date().toISOString(),
                        };
                        db.lista_attesa.push(newEntry);

                        // Minimized in-app notification for active members — ZERO minor/parent PII!
                        for (const u of db.users) {
                            if (u.group_id === canonicalGid && u.membership_status === 'attivo') {
                                const pref = u.notification_preferences?.lista_attesa || 'disattivo';
                                if (pref === 'entrambe' || pref === 'in_app') {
                                    db.notifications.push({
                                        id: crypto.randomUUID(),
                                        user_id: u.id,
                                        group_id: canonicalGid,
                                        type: 'lista_attesa',
                                        title: '📋 Nuova richiesta in Lista d\'Attesa',
                                        body: 'È pervenuta una nuova iscrizione dal modulo pubblico. Accedi ad Orme per consultarla in area protetta.',
                                        data: { entry_id: newEntry.id },
                                        is_read: false,
                                        created_at: new Date().toISOString(),
                                    });
                                }
                            }
                        }
                        logEvent('waitlist_intake', `Recorded new waitlist entry for group=${canonicalGid}`);
                    } else {
                        logEvent('waitlist_intake', `Deduplicated repeat waitlist submission for group=${canonicalGid}`);
                    }

                    return sendJson(res, 200, genericResponse);
                }

                // All remaining RPCs require authentication
                if (!caller) {
                    return sendJson(res, 401, { code: '42501', message: 'Authentication required' });
                }

                if (fnName === 'get_group_coca_users') {
                    if (!isActiveMember(caller)) return sendJson(res, 200, []);
                    const list = db.users
                        .filter((u) => u.group_id === caller.group_id)
                        .sort((a, b) => (b.points || 0) - (a.points || 0));
                    return sendJson(res, 200, list);
                }

                if (fnName === 'list_group_invites') {
                    if (!isActiveMember(caller)) return sendJson(res, 200, []);
                    const list = db.group_invites
                        .filter((i) => i.group_id === caller.group_id)
                        .map(({ code_hash: _h, ...rest }) => rest);
                    return sendJson(res, 200, list);
                }

                if (fnName === 'create_group_invite') {
                    if (!isGroupAdmin(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Solo un Capo Gruppo attivo può generare codici invito.' });
                    }
                    const expiresInHours = Math.max(1, Math.min(720, Number(args.p_expires_in_hours || 168)));
                    const maxUses = Math.max(1, Math.min(50, Number(args.p_max_uses || 10)));
                    const plainCode = crypto.randomBytes(6).toString('hex').toUpperCase();
                    const invite = {
                        id: crypto.randomUUID(),
                        group_id: caller.group_id,
                        code_hash: sha256Hex(plainCode),
                        code_hint: `${plainCode.slice(0, 4)}…${plainCode.slice(-4)}`,
                        created_by: caller.id,
                        created_at: new Date().toISOString(),
                        expires_at: new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString(),
                        max_uses: maxUses,
                        uses_count: 0,
                        revoked_at: null,
                    };
                    db.group_invites.push(invite);
                    return sendJson(res, 200, {
                        success: true,
                        invite_id: invite.id,
                        code: plainCode,
                        code_hint: invite.code_hint,
                        expires_at: invite.expires_at,
                        max_uses: invite.max_uses,
                    });
                }

                if (fnName === 'revoke_group_invite') {
                    if (!isGroupAdmin(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Solo un Capo Gruppo attivo può revocare codici invito.' });
                    }
                    const inv = db.group_invites.find((i) => i.id === args.p_invite_id && i.group_id === caller.group_id);
                    if (!inv) return sendJson(res, 200, { success: false, message: 'Invito non trovato' });
                    inv.revoked_at = new Date().toISOString();
                    return sendJson(res, 200, { success: true });
                }

                if (fnName === 'redeem_group_invite' || fnName === 'submit_my_group_pin') {
                    const code = String(args.p_code || args.pin_input || '').trim().toUpperCase();
                    if (!caller.group_id) {
                        return sendJson(res, 200, { success: false, message: 'Seleziona prima un gruppo scout.' });
                    }
                    if (caller.membership_status === 'uscito') {
                        return sendJson(res, 200, { success: false, message: 'Account revocato: contatta il Capo Gruppo.' });
                    }
                    // Rate limit: max 5 failed attempts in 15 min
                    const fifteenMinAgo = Date.now() - 15 * 60 * 1000;
                    const recentFailed = db.group_invite_attempts.filter(
                        (a) => a.user_id === caller.id && !a.succeeded && a.ts > fifteenMinAgo
                    ).length;
                    if (recentFailed >= 5) {
                        return sendJson(res, 200, { success: false, message: 'Troppi tentativi falliti. Riprova tra 15 minuti.' });
                    }

                    const codeHash = sha256Hex(code);
                    const inv = db.group_invites.find(
                        (i) =>
                            i.group_id === caller.group_id &&
                            i.code_hash === codeHash &&
                            !i.revoked_at &&
                            new Date(i.expires_at).getTime() > Date.now() &&
                            i.uses_count < i.max_uses
                    );
                    if (!inv) {
                        db.group_invite_attempts.push({ user_id: caller.id, succeeded: false, ts: Date.now() });
                        return sendJson(res, 200, { success: false, message: 'Codice invito non valido, scaduto o già esaurito.' });
                    }

                    inv.uses_count += 1;
                    caller.membership_status = 'attivo';
                    caller.has_valid_pin = true;
                    caller.coca_approvals = [];
                    db.group_invite_attempts.push({ user_id: caller.id, succeeded: true, ts: Date.now() });
                    return sendJson(res, 200, { success: true, membership_status: 'attivo' });
                }

                if (fnName === 'vote_approve_member') {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Non autorizzato' });
                    }
                    const target = db.users.find((u) => u.id === args.target_user_id && u.group_id === caller.group_id);
                    if (!target || target.membership_status !== 'in_attesa') {
                        return sendJson(res, 200, { success: false, message: 'Richiesta non trovata' });
                    }
                    if (!target.coca_approvals.includes(caller.id)) {
                        target.coca_approvals.push(caller.id);
                    }
                    const activeCount = db.users.filter((u) => u.group_id === caller.group_id && u.membership_status === 'attivo').length;
                    const required = Math.min(2, Math.max(1, activeCount));
                    if (target.coca_approvals.length >= required) {
                        target.membership_status = 'attivo';
                    }
                    return sendJson(res, 200, {
                        success: true,
                        membership_status: target.membership_status,
                        approvals_count: target.coca_approvals.length,
                        required_count: required,
                    });
                }

                if (fnName === 'conclude_member_service') {
                    if (!isGroupAdmin(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Solo un Capo Gruppo attivo può revocare un membro.' });
                    }
                    const target = db.users.find((u) => u.id === args.target_user_id && u.group_id === caller.group_id);
                    if (!target) return sendJson(res, 200, { success: false, message: 'Membro non trovato' });
                    if (target.id === caller.id) {
                        return sendJson(res, 200, { success: false, message: 'Non puoi revocare te stesso.' });
                    }
                    target.membership_status = 'uscito';
                    target.group_role = 'capo';
                    return sendJson(res, 200, { success: true });
                }

                if (fnName === 'reactivate_group_member') {
                    if (!isGroupAdmin(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Solo un Capo Gruppo attivo può riattivare un membro.' });
                    }
                    const target = db.users.find((u) => u.id === args.target_user_id && u.group_id === caller.group_id);
                    if (!target) return sendJson(res, 200, { success: false, message: 'Membro non trovato' });
                    target.membership_status = 'attivo';
                    return sendJson(res, 200, { success: true });
                }

                if (fnName === 'set_member_group_role') {
                    if (!isGroupAdmin(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Solo un Capo Gruppo attivo può modificare i ruoli.' });
                    }
                    const target = db.users.find((u) => u.id === args.target_user_id && u.group_id === caller.group_id);
                    if (!target) return sendJson(res, 200, { success: false, message: 'Membro non trovato' });
                    target.group_role = args.new_role === 'capo_gruppo' ? 'capo_gruppo' : 'capo';
                    return sendJson(res, 200, { success: true });
                }

                if (fnName === 'record_unique_location_view') {
                    const loc = db.locations.find((l) => l.id === args.loc_id);
                    if (!loc) return sendJson(res, 200, 0);
                    const exists = db.user_location_views.some((v) => v.user_id === caller.id && v.location_id === loc.id);
                    if (!exists) {
                        db.user_location_views.push({ user_id: caller.id, location_id: loc.id, last_viewed_at: new Date().toISOString() });
                        loc.views_count = (loc.views_count || 0) + 1;
                    }
                    return sendJson(res, 200, loc.views_count);
                }

                if (fnName === 'dispatch_group_in_app_notification') {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { success: false, message: 'Non autorizzato' });
                    }
                    const idemKey = String(args.p_idempotency_key || '');
                    if (idemKey && db.notification_dispatch_log.some((l) => l.idempotency_key === idemKey)) {
                        return sendJson(res, 200, { success: true, deduplicated: true, inserted: 0 });
                    }
                    if (idemKey) {
                        db.notification_dispatch_log.push({ idempotency_key: idemKey, channel: 'in_app', sender_user_id: caller.id, group_id: caller.group_id, ts: Date.now() });
                    }
                    let inserted = 0;
                    for (const u of db.users) {
                        if (u.group_id === caller.group_id && u.membership_status === 'attivo') {
                            if (args.p_exclude_self && u.id === caller.id) continue;
                            db.notifications.push({
                                id: crypto.randomUUID(),
                                user_id: u.id,
                                group_id: caller.group_id,
                                type: args.p_type || 'generic',
                                title: args.p_title || '',
                                body: args.p_body || '',
                                data: args.p_data ?? null,
                                is_read: false,
                                created_at: new Date().toISOString(),
                            });
                            inserted++;
                        }
                    }
                    return sendJson(res, 200, { success: true, inserted });
                }

                return sendJson(res, 404, { code: 'PGRST202', message: `Unknown RPC ${fnName}` });
            }

            // ─── PRIVATE STORAGE ENDPOINTS ─────────────────────────
            if (pathname.startsWith('/storage/v1/object/')) {
                const sub = pathname.slice('/storage/v1/object/'.length);

                // Public URLs are ALWAYS denied on private bucket inventario_immagini
                if (sub.startsWith('public/inventario_immagini/')) {
                    return sendJson(res, 403, { statusCode: '403', error: 'Bucket is private' });
                }

                // Signed URL generation: POST /storage/v1/object/sign/inventario_immagini/<path>
                if (req.method === 'POST' && sub.startsWith('sign/inventario_immagini/')) {
                    const objPath = decodeURIComponent(sub.slice('sign/inventario_immagini/'.length));
                    const folderGroupId = objPath.split('/')[0];
                    if (!isActiveMember(caller) || folderGroupId !== caller.group_id) {
                        return sendJson(res, 403, { statusCode: '403', error: 'Forbidden' });
                    }
                    const fullKey = `inventario_immagini/${objPath}`;
                    if (!db.storageObjects.has(fullKey)) {
                        return sendJson(res, 404, { statusCode: '404', error: 'Object not found' });
                    }
                    const raw = await readRawBody(req);
                    const body = JSON.parse(raw.toString('utf8') || '{}');
                    const expiresIn = Math.min(3600, Math.max(1, Number(body.expiresIn || 900)));
                    const token = makeSignedStorageToken(objPath, Date.now() + expiresIn * 1000);
                    return sendJson(res, 200, {
                        signedURL: `/object/sign/inventario_immagini/${encodeURIComponent(objPath)}?token=${token}`,
                    });
                }

                // Signed URL download: GET /storage/v1/object/sign/inventario_immagini/<path>?token=...
                if (req.method === 'GET' && sub.startsWith('sign/inventario_immagini/')) {
                    const objPath = decodeURIComponent(sub.slice('sign/inventario_immagini/'.length));
                    const token = url.searchParams.get('token');
                    if (!verifySignedStorageToken(objPath, token)) {
                        return sendJson(res, 403, { statusCode: '403', error: 'Invalid or expired signed URL' });
                    }
                    const obj = db.storageObjects.get(`inventario_immagini/${objPath}`);
                    if (!obj) return sendJson(res, 404, { error: 'Not found' });
                    res.writeHead(200, { 'Content-Type': obj.contentType, 'Access-Control-Allow-Origin': '*' });
                    res.end(obj.body);
                    return;
                }

                // Authenticated download: GET /storage/v1/object/authenticated/inventario_immagini/<path>
                if (req.method === 'GET' && sub.startsWith('authenticated/inventario_immagini/')) {
                    const objPath = decodeURIComponent(sub.slice('authenticated/inventario_immagini/'.length));
                    const folderGroupId = objPath.split('/')[0];
                    if (!isActiveMember(caller) || folderGroupId !== caller.group_id) {
                        return sendJson(res, 403, { statusCode: '403', error: 'Forbidden' });
                    }
                    const obj = db.storageObjects.get(`inventario_immagini/${objPath}`);
                    if (!obj) return sendJson(res, 404, { error: 'Not found' });
                    res.writeHead(200, { 'Content-Type': obj.contentType, 'Access-Control-Allow-Origin': '*' });
                    res.end(obj.body);
                    return;
                }

                // Upload: POST /storage/v1/object/inventario_immagini/<path>
                if ((req.method === 'POST' || req.method === 'PUT') && sub.startsWith('inventario_immagini/')) {
                    const objPath = decodeURIComponent(sub.slice('inventario_immagini/'.length));
                    const folderGroupId = objPath.split('/')[0];
                    if (!isActiveMember(caller) || folderGroupId !== caller.group_id) {
                        return sendJson(res, 403, { statusCode: '403', error: 'Forbidden tenant storage upload' });
                    }
                    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
                    if (!ALLOWED_IMAGE_MIME.has(contentType)) {
                        return sendJson(res, 400, { statusCode: '400', error: 'Unsupported MIME type' });
                    }
                    const body = await readRawBody(req);
                    if (body.length > MAX_IMAGE_BYTES) {
                        return sendJson(res, 413, { statusCode: '413', error: 'Payload too large (max 5 MiB)' });
                    }
                    db.storageObjects.set(`inventario_immagini/${objPath}`, { contentType, body, size: body.length });
                    return sendJson(res, 200, { Key: `inventario_immagini/${objPath}`, path: objPath });
                }

                // Delete: DELETE /storage/v1/object/inventario_immagini/<path>
                if (req.method === 'DELETE' && sub.startsWith('inventario_immagini/')) {
                    const objPath = decodeURIComponent(sub.slice('inventario_immagini/'.length));
                    const folderGroupId = objPath.split('/')[0];
                    if (!isActiveMember(caller) || folderGroupId !== caller.group_id) {
                        return sendJson(res, 403, { statusCode: '403', error: 'Forbidden' });
                    }
                    db.storageObjects.delete(`inventario_immagini/${objPath}`);
                    return sendJson(res, 200, { message: 'Deleted' });
                }

                return sendJson(res, 403, { error: 'Storage path denied' });
            }

            // ─── EDGE FUNCTION: send-email-notification (FAKE MAILER) ─
            if (pathname === '/functions/v1/send-email-notification' && req.method === 'POST') {
                if (!caller) {
                    return sendJson(res, 401, { error: 'Autenticazione richiesta' });
                }
                const raw = await readRawBody(req);
                const body = JSON.parse(raw.toString('utf8') || '{}');
                const type = String(body.type || 'generic');

                if (type === 'segnalazione_problema') {
                    // Any authenticated user can report a bug — fixed server recipient!
                    const idemKey = body.idempotencyKey ? `email:${caller.id}:${body.idempotencyKey}` : null;
                    if (idemKey && db.notification_dispatch_log.some((l) => l.idempotency_key === idemKey)) {
                        return sendJson(res, 200, { ok: true, deduplicated: true });
                    }
                    if (idemKey) db.notification_dispatch_log.push({ idempotency_key: idemKey, channel: 'email', sender_user_id: caller.id, group_id: caller.group_id || 'support', ts: Date.now() });

                    fakeMailerOutbox.push({
                        type,
                        to: ['appormescout@gmail.com'],
                        bcc: [],
                        subject: String(body.subject || '[Segnalazione Orme]').slice(0, 180),
                        html: `<p>${escapeHtml(body.body || '')}</p>`,
                        ts: new Date().toISOString(),
                    });
                    logEvent('mailer', `Sent issue report from user=${caller.id}`);
                    return sendJson(res, 200, { ok: true, transport: 'mock', sentCount: 1 });
                }

                if (type === 'richiesta_accesso') {
                    if (!caller.group_id || caller.membership_status !== 'in_attesa') {
                        return sendJson(res, 403, { error: 'Operazione non autorizzata' });
                    }
                } else {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { error: 'Operazione consentita solo ai capi con Comunità Capi attiva' });
                    }
                    if (body.groupId && String(body.groupId) !== String(caller.group_id)) {
                        return sendJson(res, 403, { error: 'Gruppo non autorizzato' });
                    }
                }

                // Rate limit: 10 email sends per hour per user
                const hourAgo = Date.now() - 3600 * 1000;
                const recentEmailSends = db.notification_dispatch_log.filter(
                    (l) => l.channel === 'email' && l.sender_user_id === caller.id && l.ts > hourAgo
                ).length;
                if (recentEmailSends >= 10) {
                    return sendJson(res, 429, { error: 'Troppi invii recenti' });
                }

                const idemKey = body.idempotencyKey ? `email:${caller.group_id}:${body.idempotencyKey}` : null;
                if (idemKey && db.notification_dispatch_log.some((l) => l.idempotency_key === idemKey)) {
                    return sendJson(res, 200, { ok: true, deduplicated: true, sentCount: 0 });
                }

                // Server-determined recipients ONLY (client recipientEmail/recipientEmails are IGNORED!)
                const prefKey = type === 'verbale' ? 'verbali' : (type === 'nuovo_capo' ? 'richiesta_accesso' : type);
                const recipients = db.users
                    .filter((u) => {
                        if (u.group_id !== caller.group_id || u.membership_status !== 'attivo') return false;
                        if (body.excludeUserId && u.id === body.excludeUserId) return false;
                        const pref = u.notification_preferences?.[prefKey] || 'disattivo';
                        return pref === 'entrambe' || pref === 'email';
                    })
                    .map((u) => u.email.toLowerCase());

                db.notification_dispatch_log.push({
                    idempotency_key: idemKey || `auto:${crypto.randomUUID()}`,
                    channel: 'email',
                    sender_user_id: caller.id,
                    group_id: caller.group_id,
                    ts: Date.now(),
                });

                if (recipients.length === 0) {
                    return sendJson(res, 200, { ok: true, sentCount: 0 });
                }

                // PII minimization for lista_attesa emails
                const finalSubject =
                    type === 'lista_attesa'
                        ? 'Aggiornamento Lista d\'Attesa — Orme'
                        : String(body.subject || body.title || 'Notifica Orme').slice(0, 180);
                const finalBody =
                    type === 'lista_attesa'
                        ? 'È stato registrato un aggiornamento nella Lista d\'Attesa del gruppo. Accedi ad Orme per consultare i dettagli in area protetta.'
                        : String(body.body || '').slice(0, 2000);

                // BCC isolation: recipient list in bcc, sender in to
                fakeMailerOutbox.push({
                    type,
                    to: ['appormescout@gmail.com'],
                    bcc: Array.from(new Set(recipients)),
                    subject: finalSubject,
                    html: `<div><h1>${escapeHtml(finalSubject)}</h1><p>${escapeHtml(finalBody)}</p></div>`,
                    ts: new Date().toISOString(),
                });
                logEvent('mailer', `Dispatched ${type} email for group=${caller.group_id} recipients=${recipients.length}`);

                return sendJson(res, 200, { ok: true, transport: 'mock', sentCount: recipients.length });
            }

            // ─── EDGE FUNCTION: akela-chat (ATOMIC QUOTA + KILL-SWITCH) ─
            if (pathname === '/functions/v1/akela-chat' && req.method === 'POST') {
                if (!config.akelaEnabled) {
                    return sendJson(res, 503, { error: 'Akela è temporaneamente disabilitato.', code: 'AKELA_DISABLED' });
                }
                if (!caller) {
                    return sendJson(res, 401, { error: 'Autenticazione richiesta' });
                }
                if (!isActiveMember(caller)) {
                    return sendJson(res, 403, { error: 'Akela è riservato ai capi con Comunità Capi attiva.' });
                }
                const raw = await readRawBody(req);
                if (raw.length > 24 * 1024) {
                    return sendJson(res, 413, { error: 'Richiesta troppo grande' });
                }
                const body = JSON.parse(raw.toString('utf8') || '{}');
                const prompt = String(body.prompt || '').trim();
                if (!prompt || prompt.length > 1500) {
                    return sendJson(res, 400, { error: 'Prompt non valido o troppo lungo' });
                }
                const history = Array.isArray(body.history) ? body.history.slice(-8) : [];

                // ATOMIC QUOTA CHECK & INCREMENT (synchronous before any async boundary -> immune to TOCTOU!)
                const today = new Date().toISOString().slice(0, 10);
                const quotaKey = `${caller.id}:${today}`;
                const used = db.akela_usage_limits.get(quotaKey) || 0;
                if (used >= config.akelaDailyMax) {
                    return sendJson(res, 429, { error: 'Quota giornaliera esaurita', code: 'QUOTA_EXCEEDED', remainingDaily: 0, maxDaily: config.akelaDailyMax });
                }
                const nextUsed = used + 1;
                db.akela_usage_limits.set(quotaKey, nextUsed);

                // Redact PII before forwarding to external model
                const redactedPrompt = redactPiiForLlm(prompt);
                const redactedHistory = history.map((h) => ({
                    role: h.role === 'model' ? 'model' : 'user',
                    text: redactPiiForLlm(String(h.text || '').slice(0, 1000)),
                }));

                // Simulate async external LLM latency AFTER atomic quota reservation
                await new Promise((r) => setTimeout(r, 15));

                akelaExternalCalls.push({
                    userId: caller.id,
                    prompt: redactedPrompt,
                    history: redactedHistory,
                    ts: new Date().toISOString(),
                });
                logEvent('akela', `Responded to user=${caller.id} used=${nextUsed}/${config.akelaDailyMax}`);

                return sendJson(res, 200, {
                    reply: `🐺 Risposta sintetica Akela per la richiesta ricevuta.`,
                    remainingDaily: config.akelaDailyMax - nextUsed,
                    maxDaily: config.akelaDailyMax,
                });
            }

            // ─── POSTGREST TABLE/VIEW ENDPOINTS (/rest/v1/<table>) ─
            if (pathname.startsWith('/rest/v1/')) {
                const table = pathname.slice('/rest/v1/'.length);
                const filters = parsePostgrestFilters(url.searchParams);
                const order = url.searchParams.get('order');
                const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : null;
                const selectParam = url.searchParams.get('select') || '*';

                if (SERVER_ONLY_TABLES.has(table)) {
                    return sendJson(res, 403, { code: '42501', message: `Access denied on ${table}` });
                }

                // 1. Public directory view (NEVER includes join_code)
                if (table === 'gruppi_scout_public') {
                    if (req.method !== 'GET') return sendJson(res, 403, { code: '42501', message: 'Read-only view' });
                    let rows = db.gruppi_scout.map((g) => ({
                        id: g.id,
                        region: g.region,
                        scout_zone: g.scout_zone,
                        group_name: g.group_name,
                    }));
                    rows = applyPostgrestFilters(rows, filters);
                    rows = applyOrdering(rows, order);
                    return sendRestResult(req, res, rows);
                }

                // 2. Base gruppi_scout table (join_code column revoked, writes denied)
                if (table === 'gruppi_scout') {
                    if (req.method !== 'GET') return sendJson(res, 403, { code: '42501', message: 'Use RPC to manage groups' });
                    if (selectParam === '*' || selectParam.includes('join_code')) {
                        return sendJson(res, 403, { code: '42501', message: 'permission denied for column join_code' });
                    }
                    let rows = db.gruppi_scout.map((g) => ({
                        id: g.id,
                        region: g.region,
                        scout_zone: g.scout_zone,
                        group_name: g.group_name,
                    }));
                    rows = applyPostgrestFilters(rows, filters);
                    rows = applyOrdering(rows, order);
                    return sendRestResult(req, res, rows);
                }

                // 3. Public locations view (ZERO contacts/email!)
                if (table === 'locations_public') {
                    if (req.method !== 'GET') return sendJson(res, 403, { code: '42501', message: 'Read-only view' });
                    let rows = db.locations.map((l) => projectObject(l, PUBLIC_LOCATION_COLS));
                    rows = applyPostgrestFilters(rows, filters);
                    rows = applyOrdering(rows, order);
                    return sendRestResult(req, res, rows);
                }

                // 4. Locations base table (column-level revoke on contacts/email + active member write + admin delete)
                if (table === 'locations') {
                    if (req.method === 'GET') {
                        if (selectParam.includes('contacts') || selectParam.includes('email')) {
                            return sendJson(res, 403, { code: '42501', message: 'permission denied for reserved contact columns' });
                        }
                        let rows = db.locations.map((l) => projectObject(l, PUBLIC_LOCATION_COLS));
                        rows = applyPostgrestFilters(rows, filters);
                        rows = applyOrdering(rows, order);
                        return sendRestResult(req, res, rows);
                    }
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Active membership required' });
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const payload = JSON.parse(raw.toString('utf8') || '{}');
                        const items = Array.isArray(payload) ? payload : [payload];
                        const inserted = [];
                        for (const item of items) {
                            if (item.group_id && String(item.group_id) !== String(caller.group_id)) {
                                return sendJson(res, 403, { code: '42501', message: 'Cross-group location insert denied' });
                            }
                            const rec = {
                                id: item.id || crypto.randomUUID(),
                                ...item,
                                group_id: caller.group_id,
                                last_updated_by: caller.id,
                                last_updated_at: new Date().toISOString(),
                                created_at: new Date().toISOString(),
                            };
                            delete rec.contacts;
                            delete rec.email;
                            db.locations.unshift(rec);
                            inserted.push(projectObject(rec, PUBLIC_LOCATION_COLS));
                        }
                        return sendRestResult(req, res, inserted);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        delete patch.contacts;
                        delete patch.email;
                        const matched = applyPostgrestFilters(db.locations, filters);
                        for (const row of matched) Object.assign(row, patch, { last_updated_at: new Date().toISOString() });
                        return sendRestResult(req, res, matched.map((r) => projectObject(r, PUBLIC_LOCATION_COLS)));
                    }
                    if (req.method === 'DELETE') {
                        if (!isGroupAdmin(caller)) return sendJson(res, 403, { code: '42501', message: 'Only Capo Gruppo can delete locations' });
                        const matched = applyPostgrestFilters(db.locations, filters);
                        const unauthorized = matched.some((r) => String(r.group_id) !== String(caller.group_id));
                        if (unauthorized) return sendJson(res, 403, { code: '42501', message: 'Cannot delete location of another group' });
                        const ids = new Set(matched.map((r) => r.id));
                        db.locations = db.locations.filter((r) => !ids.has(r.id));
                        return sendJson(res, 200, []);
                    }
                }

                // 5. Reserved private contacts table (ONLY active group members!)
                if (table === 'location_private_contacts') {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { code: '42501', message: 'Reserved contacts require active group membership' });
                    }
                    if (req.method === 'GET') {
                        const rows = applyPostgrestFilters(db.location_private_contacts, filters);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'POST' || req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const payload = JSON.parse(raw.toString('utf8') || '{}');
                        const existing = db.location_private_contacts.find((c) => c.location_id === payload.location_id);
                        if (existing) {
                            Object.assign(existing, payload);
                            return sendRestResult(req, res, [existing]);
                        }
                        db.location_private_contacts.push(payload);
                        return sendRestResult(req, res, [payload]);
                    }
                }

                // 6. Users table (strict self/active-group read + privileged column trigger guard)
                if (table === 'users') {
                    if (!caller) return sendJson(res, 403, { code: '42501', message: 'Authentication required' });
                    if (req.method === 'GET') {
                        let visible = db.users.filter(
                            (u) => u.id === caller.id || (isActiveMember(caller) && u.group_id === caller.group_id)
                        );
                        visible = applyPostgrestFilters(visible, filters);
                        visible = applyOrdering(visible, order);
                        return sendRestResult(req, res, visible);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        // Trigger guard_users_privileged_columns
                        for (const col of Object.keys(patch)) {
                            if (PRIVILEGED_USER_COLS.has(col)) {
                                return sendJson(res, 403, { code: '42501', message: `Direct modification of privileged column ${col} is forbidden` });
                            }
                        }
                        const matched = applyPostgrestFilters(db.users, filters);
                        if (matched.some((u) => u.id !== caller.id)) {
                            return sendJson(res, 403, { code: '42501', message: 'Cannot update other users' });
                        }
                        for (const u of matched) Object.assign(u, patch);
                        return sendRestResult(req, res, matched);
                    }
                    if (req.method === 'DELETE') {
                        const matched = applyPostgrestFilters(db.users, filters);
                        if (matched.some((u) => u.id !== caller.id)) {
                            return sendJson(res, 403, { code: '42501', message: 'Cannot delete other users' });
                        }
                        db.users = db.users.filter((u) => u.id !== caller.id);
                        return sendJson(res, 200, []);
                    }
                }

                // 7. Lista attesa (NO anon SELECT or INSERT! Strictly active member same group!)
                if (table === 'lista_attesa') {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { code: '42501', message: 'Direct access to lista_attesa requires active group membership' });
                    }
                    if (req.method === 'GET') {
                        let rows = db.lista_attesa.filter((r) => r.group_id === caller.group_id);
                        rows = applyPostgrestFilters(rows, filters);
                        rows = applyOrdering(rows, order);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        const items = Array.isArray(body) ? body : [body];
                        const inserted = [];
                        for (const item of items) {
                            if (String(item.group_id) !== String(caller.group_id)) {
                                return sendJson(res, 403, { code: '42501', message: 'Cross-tenant insert denied' });
                            }
                            const rec = { id: item.id || crypto.randomUUID(), ...item, created_at: new Date().toISOString() };
                            db.lista_attesa.push(rec);
                            inserted.push(rec);
                        }
                        return sendRestResult(req, res, inserted);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        if (patch.group_id && String(patch.group_id) !== String(caller.group_id)) {
                            return sendJson(res, 403, { code: '42501', message: 'Cross-tenant group_id move denied' });
                        }
                        const matched = applyPostgrestFilters(db.lista_attesa, filters);
                        if (matched.some((r) => r.group_id !== caller.group_id)) {
                            return sendJson(res, 403, { code: '42501', message: 'Cross-tenant update denied' });
                        }
                        for (const r of matched) Object.assign(r, patch);
                        return sendRestResult(req, res, matched);
                    }
                    if (req.method === 'DELETE') {
                        const matched = applyPostgrestFilters(db.lista_attesa, filters);
                        if (matched.some((r) => r.group_id !== caller.group_id)) {
                            return sendJson(res, 403, { code: '42501', message: 'Cross-tenant delete denied' });
                        }
                        const ids = new Set(matched.map((r) => r.id));
                        db.lista_attesa = db.lista_attesa.filter((r) => !ids.has(r.id));
                        return sendJson(res, 200, []);
                    }
                }

                // 8. Tenant-private tables (strict USING + WITH CHECK on canonical group_id + active membership)
                if (TENANT_PRIVATE_TABLES.has(table)) {
                    if (!isActiveMember(caller)) {
                        return sendJson(res, 403, { code: '42501', message: `Active membership required for ${table}` });
                    }
                    const rowsRef = db[table];
                    if (req.method === 'GET') {
                        let rows = rowsRef.filter((r) => String(r.group_id) === String(caller.group_id));
                        rows = applyPostgrestFilters(rows, filters);
                        rows = applyOrdering(rows, order);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        const items = Array.isArray(body) ? body : [body];
                        const inserted = [];
                        for (const item of items) {
                            if (String(item.group_id) !== String(caller.group_id)) {
                                return sendJson(res, 403, { code: '42501', message: `Cross-tenant insert denied on ${table}` });
                            }
                            const rec = { id: item.id || crypto.randomUUID(), ...item, created_at: new Date().toISOString() };
                            rowsRef.push(rec);
                            inserted.push(rec);
                        }
                        return sendRestResult(req, res, inserted);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        if (patch.group_id && String(patch.group_id) !== String(caller.group_id)) {
                            return sendJson(res, 403, { code: '42501', message: `Cross-tenant group_id move denied on ${table}` });
                        }
                        const matched = applyPostgrestFilters(rowsRef, filters);
                        if (matched.some((r) => String(r.group_id) !== String(caller.group_id))) {
                            return sendJson(res, 403, { code: '42501', message: `Cross-tenant update denied on ${table}` });
                        }
                        for (const r of matched) Object.assign(r, patch);
                        return sendRestResult(req, res, matched);
                    }
                    if (req.method === 'DELETE') {
                        const matched = applyPostgrestFilters(rowsRef, filters);
                        if (matched.some((r) => String(r.group_id) !== String(caller.group_id))) {
                            return sendJson(res, 403, { code: '42501', message: `Cross-tenant delete denied on ${table}` });
                        }
                        const ids = new Set(matched.map((r) => r.id));
                        db[table] = rowsRef.filter((r) => !ids.has(r.id));
                        return sendJson(res, 200, []);
                    }
                }

                // 9. Public read / active group write: impostazioni_iscrizione
                if (table === 'impostazioni_iscrizione') {
                    if (req.method === 'GET') {
                        const rows = applyPostgrestFilters(db.impostazioni_iscrizione, filters);
                        return sendRestResult(req, res, rows);
                    }
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Forbidden' });
                    const raw = await readRawBody(req);
                    const body = JSON.parse(raw.toString('utf8') || '{}');
                    if (body.group_id && String(body.group_id) !== String(caller.group_id)) {
                        return sendJson(res, 403, { code: '42501', message: 'Cross-tenant denied' });
                    }
                    const existing = db.impostazioni_iscrizione.find((s) => s.group_id === caller.group_id);
                    if (existing) {
                        Object.assign(existing, body);
                        return sendRestResult(req, res, [existing]);
                    }
                    db.impostazioni_iscrizione.push({ ...body, group_id: caller.group_id });
                    return sendRestResult(req, res, [body]);
                }

                // 10. Servizi trasporto & storico prezzi
                if (table === 'servizi_trasporto') {
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Active membership required' });
                    if (req.method === 'GET') {
                        const rows = applyOrdering(applyPostgrestFilters(db.servizi_trasporto, filters), order);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        if (String(body.group_id) !== String(caller.group_id)) return sendJson(res, 403, { code: '42501', message: 'Cross-tenant insert denied' });
                        const rec = { id: body.id || crypto.randomUUID(), ...body, created_at: new Date().toISOString() };
                        db.servizi_trasporto.push(rec);
                        return sendRestResult(req, res, [rec]);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        const matched = applyPostgrestFilters(db.servizi_trasporto, filters);
                        if (matched.some((r) => String(r.group_id) !== String(caller.group_id))) return sendJson(res, 403, { code: '42501', message: 'Owner group required' });
                        for (const r of matched) Object.assign(r, patch);
                        return sendRestResult(req, res, matched);
                    }
                    if (req.method === 'DELETE') {
                        if (!isGroupAdmin(caller)) return sendJson(res, 403, { code: '42501', message: 'Admin required' });
                        const matched = applyPostgrestFilters(db.servizi_trasporto, filters);
                        if (matched.some((r) => String(r.group_id) !== String(caller.group_id))) return sendJson(res, 403, { code: '42501', message: 'Owner group admin required' });
                        const ids = new Set(matched.map((r) => r.id));
                        db.servizi_trasporto = db.servizi_trasporto.filter((r) => !ids.has(r.id));
                        return sendJson(res, 200, []);
                    }
                }

                if (table === 'storico_prezzi_trasporto') {
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Active membership required' });
                    if (req.method === 'GET') {
                        return sendRestResult(req, res, applyPostgrestFilters(db.storico_prezzi_trasporto, filters));
                    }
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        const items = Array.isArray(body) ? body : [body];
                        db.storico_prezzi_trasporto.push(...items);
                        return sendRestResult(req, res, items);
                    }
                    return sendJson(res, 403, { code: '42501', message: 'Denied' });
                }

                // 11. Location reviews, history, views, notifications, segnalazioni
                if (table === 'location_reviews') {
                    if (req.method === 'GET') {
                        const rows = applyPostgrestFilters(db.location_reviews, filters).map((r) => {
                            const author = db.users.find((u) => u.id === r.user_id);
                            return { ...r, users: author ? { nickname: author.nickname, profile_picture: null } : null };
                        });
                        return sendRestResult(req, res, rows);
                    }
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Active membership required' });
                    const raw = await readRawBody(req);
                    const body = JSON.parse(raw.toString('utf8') || '{}');
                    if (body.user_id && body.user_id !== caller.id) return sendJson(res, 403, { code: '42501', message: 'Cannot spoof review author' });
                    const rec = { id: crypto.randomUUID(), ...body, user_id: caller.id, created_at: new Date().toISOString() };
                    db.location_reviews.push(rec);
                    return sendRestResult(req, res, [rec]);
                }

                if (table === 'location_history') {
                    if (!isActiveMember(caller)) return sendJson(res, 403, { code: '42501', message: 'Active membership required' });
                    if (req.method === 'GET') return sendRestResult(req, res, applyPostgrestFilters(db.location_history, filters));
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        db.location_history.push({ id: crypto.randomUUID(), ...body, user_id: caller.id, created_at: new Date().toISOString() });
                        return sendRestResult(req, res, [body]);
                    }
                }

                if (table === 'user_location_views') {
                    if (!caller) return sendJson(res, 403, { code: '42501', message: 'Authentication required' });
                    if (req.method === 'GET') {
                        const rows = applyPostgrestFilters(db.user_location_views.filter((v) => v.user_id === caller.id), filters);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        db.user_location_views.push({ ...body, user_id: caller.id });
                        return sendRestResult(req, res, [body]);
                    }
                }

                if (table === 'notifications') {
                    if (!caller) return sendJson(res, 403, { code: '42501', message: 'Authentication required' });
                    if (req.method === 'POST') {
                        return sendJson(res, 403, { code: '42501', message: 'Direct client inserts into notifications are forbidden' });
                    }
                    if (req.method === 'GET') {
                        const rows = applyOrdering(applyPostgrestFilters(db.notifications.filter((n) => n.user_id === caller.id), filters), order);
                        return sendRestResult(req, res, rows);
                    }
                    if (req.method === 'PATCH') {
                        const raw = await readRawBody(req);
                        const patch = JSON.parse(raw.toString('utf8') || '{}');
                        const allowedCols = Object.keys(patch).every((k) => k === 'is_read');
                        if (!allowedCols) return sendJson(res, 403, { code: '42501', message: 'Only is_read can be updated' });
                        const matched = applyPostgrestFilters(db.notifications.filter((n) => n.user_id === caller.id), filters);
                        for (const n of matched) n.is_read = Boolean(patch.is_read);
                        return sendRestResult(req, res, matched);
                    }
                }

                if (table === 'segnalazioni_problemi') {
                    if (!caller) return sendJson(res, 403, { code: '42501', message: 'Authentication required' });
                    if (req.method === 'POST') {
                        const raw = await readRawBody(req);
                        const body = JSON.parse(raw.toString('utf8') || '{}');
                        db.segnalazioni_problemi.push({ id: crypto.randomUUID(), ...body, user_id: caller.id });
                        return sendRestResult(req, res, [body]);
                    }
                    if (req.method === 'GET') {
                        return sendRestResult(req, res, db.segnalazioni_problemi.filter((s) => s.user_id === caller.id));
                    }
                }

                return sendJson(res, 404, { error: `Unknown table ${table}` });
            }

            return sendJson(res, 404, { error: 'Not found' });
        } catch (err) {
            return sendJson(res, 500, { error: 'Internal mock server error', detail: String(err?.message || err) });
        }
    });

    return {
        server,
        getState: () => ({ db, fakeMailerOutbox, serverLogs, akelaExternalCalls, requestLog }),
        setConfig: (patch) => { config = { ...config, ...patch }; },
        reset: () => {
            db = createSyntheticDataset();
            fakeMailerOutbox.length = 0;
            serverLogs.length = 0;
            akelaExternalCalls.length = 0;
            requestLog.length = 0;
            config = { akelaEnabled: true, akelaDailyMax: 25, force500Paths: [] };
        },
        async listen(port = 0) {
            await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
            const addr = server.address();
            return { port: addr.port, url: `http://127.0.0.1:${addr.port}` };
        },
        async close() {
            await new Promise((resolve) => server.close(resolve));
        },
    };
}

// Allow standalone CLI execution for isolated staging preview
if (process.argv[1] && process.argv[1].endsWith('mockSupabaseServer.mjs')) {
    const port = Number(process.env.MOCK_SUPABASE_PORT || 54321);
    const instance = createMockSupabaseServer();
    instance.listen(port).then(({ url }) => {
        console.log(`[M0 Isolated Staging Server] Listening on ${url} (1,050 synthetic locations + Santa Giusta synthetic + Fake Mailer + Private Storage)`);
    });
}
