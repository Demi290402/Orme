import { supabase } from './supabase';
import {
    Location,
    LocationContact,
    LocationPrivateContacts,
    User,
    LocationReview,
    GroupInvite,
    DEFAULT_NOTIFICATION_PREFERENCES,
} from '@/types';
import { dispatchGroupNotification } from './notifications';
import {
    isOnline,
    getCachedData,
    setCachedData,
    enqueueOfflineWrite,
    clearAllPrivateClientState,
    getActiveSessionUserId,
    setActiveSessionUserId,
} from './offline';
import { findDuplicateLocation } from './duplicateDetection';
import { sanitizeUrl } from './sanitize';
import {
    PaginatedSearchResponse,
    SearchFilterState,
    runClientCatalogSearch,
} from './locationSearch';

// =====================================================
// HELPERS DI AUTORIZZAZIONE E STATO
// =====================================================

export function isActiveGroupMember(user: User | null | undefined): boolean {
    return Boolean(user && user.membershipStatus === 'attivo' && user.groupId && String(user.groupId).trim().length > 0);
}

export function isGroupAdmin(user: User | null | undefined): boolean {
    return isActiveGroupMember(user) && user?.groupRole === 'capo_gruppo';
}

export class LoginError extends Error {
    code: 'INVALID_CREDENTIALS' | 'SERVER_ERROR' | 'NETWORK_ERROR';
    constructor(code: 'INVALID_CREDENTIALS' | 'SERVER_ERROR' | 'NETWORK_ERROR', message: string) {
        super(message);
        this.name = 'LoginError';
        this.code = code;
    }
}

export class NetworkLoadError extends Error {
    constructor(message = 'Impossibile contattare il catalogo dei luoghi. Verifica la connessione e riprova.') {
        super(message);
        this.name = 'NetworkLoadError';
    }
}

export class OfflineNoCacheError extends Error {
    constructor(message = 'Sei offline e non ci sono luoghi salvati su questo dispositivo.') {
        super(message);
        this.name = 'OfflineNoCacheError';
    }
}

// =====================================================
// GRUPPI SCOUT (directory pubblica — ZERO join_code)
// =====================================================

export interface GruppoScout {
    id: number;
    region: string;
    scoutZone: string;
    groupName: string;
}

export async function getGruppiScout(): Promise<GruppoScout[]> {
    const { data, error } = await supabase
        .from('gruppi_scout_public')
        .select('id, region, scout_zone, group_name')
        .order('region', { ascending: true })
        .order('scout_zone', { ascending: true })
        .order('group_name', { ascending: true });
    if (error) {
        return [];
    }
    return (data || []).map((g: any) => ({
        id: Number(g.id),
        region: g.region,
        scoutZone: g.scout_zone,
        groupName: g.group_name,
    }));
}

/**
 * Crea un nuovo gruppo scout autenticato tramite RPC server-side
 * (assegna automaticamente il creatore come attivo + capo_gruppo).
 */
export async function aggiungiGruppoScout(
    region: string,
    scoutZone: string,
    groupName: string
): Promise<GruppoScout> {
    const { data, error } = await supabase.rpc('create_scout_group_and_join', {
        p_region: region.trim(),
        p_scout_zone: scoutZone.trim(),
        p_group_name: groupName.trim(),
    });
    if (error) {
        throw new Error('Impossibile creare il gruppo scout in questo momento.');
    }
    if (!data?.success || !data?.group_id) {
        throw new Error(data?.message || 'Impossibile creare il gruppo scout.');
    }
    invalidateCurrentUserCache();
    return {
        id: Number(data.group_id),
        region: region.trim(),
        scoutZone: scoutZone.trim(),
        groupName: groupName.trim(),
    };
}

// =====================================================
// USER MANAGEMENT
// =====================================================

// In-memory cache and in-flight promise for current user (NEVER persisted in shared localStorage)
let memoryCurrentUser: { user: User; timestamp: number } | null = null;
let inFlightCurrentUserPromise: Promise<User> | null = null;
const CURRENT_USER_TTL_MS = 20 * 1000;

let memoryUsersCache: { data: User[]; timestamp: number } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

export function invalidateCurrentUserCache(): void {
    memoryCurrentUser = null;
    inFlightCurrentUserPromise = null;
    try {
        localStorage.removeItem('cache_currentUser');
    } catch {
        // ignore
    }
}

export function invalidateUsersCache(): void {
    memoryUsersCache = null;
    try {
        localStorage.removeItem('cache_users');
    } catch {
        // ignore
    }
}

export function getCachedCurrentUser(): User | null {
    if (memoryCurrentUser) {
        return memoryCurrentUser.user;
    }
    return null;
}

export async function registerUser(userData: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    nickname?: string;
    profilePicture?: string;
    coverImage?: string;
    scoutCode?: string;
    region: string;
    scoutZone: string;
    groupName: string;
    groupId: string;
    formazione?: any[];
    hasNominaCapo?: boolean;
    joinCodeInput?: string;
    isGroupCreator?: boolean;
}): Promise<User | null> {
    try {
        // Pulisce qualsiasi stato privato di un account precedente prima di registrare
        await clearAllPrivateClientState({ keepPublicLocations: true });
        invalidateCurrentUserCache();
        invalidateUsersCache();

        // 1. Crea utente in Supabase Auth
        const { data: authData, error: authError } = await supabase.auth.signUp({
            email: userData.email.trim(),
            password: userData.password,
        });

        if (authError) throw authError;
        if (!authData.user) throw new Error('Registrazione non completata');

        // 2. Inserisce il profilo base: i campi di membership/ruolo sono forzati dal server (trigger guard)
        const { error: profileError } = await supabase
            .from('users')
            .insert({
                id: authData.user.id,
                email: userData.email.trim(),
                first_name: userData.firstName.trim(),
                last_name: userData.lastName.trim(),
                nickname: userData.nickname?.trim() || '',
                profile_picture: userData.profilePicture || null,
                cover_image: userData.coverImage || null,
                scout_code: userData.scoutCode?.trim() || null,
                formazione: userData.formazione || [],
                has_nomina_capo: Boolean(userData.hasNominaCapo),
            });

        if (profileError) throw profileError;

        let effectiveGroupId = userData.groupId ? String(userData.groupId).trim() : '';
        let resultingStatus: string | undefined;

        // 3. Creazione nuovo gruppo oppure richiesta / riscatto invito lato server
        if (userData.isGroupCreator) {
            const { data: created, error: createErr } = await supabase.rpc('create_scout_group_and_join', {
                p_region: userData.region.trim(),
                p_scout_zone: userData.scoutZone.trim(),
                p_group_name: userData.groupName.trim(),
            });
            if (createErr || !created?.success) {
                throw new Error(created?.message || 'Errore nella creazione del gruppo scout');
            }
            effectiveGroupId = String(created.group_id);
            resultingStatus = created.membership_status;
        } else if (effectiveGroupId) {
            const { data: reqRes, error: reqErr } = await supabase.rpc('request_group_membership', {
                p_group_id: effectiveGroupId,
                p_invite_code: userData.joinCodeInput?.trim() ? userData.joinCodeInput.trim().toUpperCase() : null,
            });
            if (reqErr) {
                throw new Error('Impossibile completare la richiesta di accesso al gruppo');
            }
            if (reqRes && reqRes.success === false) {
                throw new Error(reqRes.message || 'Codice invito non valido o scaduto');
            }
            resultingStatus = reqRes?.membership_status;
        }

        // 4. Rilegge il profilo autorevole dal server
        const { data: freshProfile, error: freshErr } = await supabase
            .from('users')
            .select('*')
            .eq('id', authData.user.id)
            .single();

        if (freshErr || !freshProfile) throw freshErr || new Error('Profilo non trovato');

        const mapped = mapSupabaseUserToUser(freshProfile);
        memoryCurrentUser = { user: mapped, timestamp: Date.now() };
        setActiveSessionUserId(mapped.id);

        // 5. Notifica la Comunità Capi (solo se l'utente ha effettivamente associato un gruppo)
        if (effectiveGroupId && !userData.isGroupCreator) {
            const fullName = `${mapped.firstName} ${mapped.lastName}`.trim();
            if (resultingStatus === 'attivo') {
                dispatchGroupNotification({
                    groupId: effectiveGroupId,
                    groupName: mapped.groupName,
                    category: 'richiesta_accesso',
                    type: 'nuovo_capo',
                    title: `⚜️ Nuovo capo in CoCa — ${fullName}`,
                    body: `${fullName}${mapped.nickname ? ` (${mapped.nickname})` : ''} è entrato nella Comunità Capi con invito valido.`,
                    data: { userId: mapped.id },
                    actionUrl: '/verbali/membri',
                    actionLabel: 'Visualizza Membri CoCa',
                    idempotencyKey: `join:${effectiveGroupId}:${mapped.id}`,
                }).catch(() => {});
            } else if (resultingStatus === 'in_attesa') {
                // La richiesta in_attesa notifica via Edge Function autorizzata per richiesta_accesso
                dispatchGroupNotification({
                    groupId: effectiveGroupId,
                    groupName: mapped.groupName,
                    category: 'richiesta_accesso',
                    type: 'richiesta_accesso',
                    title: `🔔 Nuova richiesta di accesso — ${fullName}`,
                    body: `Il capo ${fullName}${mapped.nickname ? ` (${mapped.nickname})` : ''} ha richiesto l'accesso alla Comunità Capi.`,
                    data: { userId: mapped.id },
                    actionUrl: '/verbali/membri?tab=sicurezza',
                    actionLabel: 'Esamina e Vota la Richiesta',
                    channels: ['email'],
                    idempotencyKey: `req:${effectiveGroupId}:${mapped.id}`,
                }).catch(() => {});
            }
        }

        return mapped;
    } catch (error: any) {
        if (error instanceof Error) {
            throw new Error(error.message || 'Errore durante la registrazione');
        }
        throw new Error('Errore durante la registrazione');
    }
}

export async function loginUser(email: string, password: string): Promise<User | null> {
    if (!isOnline()) {
        throw new LoginError('NETWORK_ERROR', 'Sei offline. Connettiti a Internet per accedere.');
    }

    const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
    });

    if (error) {
        const status = Number((error as any).status || 0);
        const msg = String(error.message || '').toLowerCase();
        if (
            status === 400 ||
            status === 401 ||
            msg.includes('invalid login credentials') ||
            msg.includes('invalid_grant') ||
            msg.includes('email not confirmed')
        ) {
            throw new LoginError('INVALID_CREDENTIALS', 'Email o password non validi.');
        }
        if (status >= 500) {
            throw new LoginError('SERVER_ERROR', 'Servizio di autenticazione temporaneamente non disponibile. Riprova tra poco.');
        }
        throw new LoginError('NETWORK_ERROR', 'Errore di connessione durante il login. Riprova.');
    }

    if (!data.user) {
        throw new LoginError('INVALID_CREDENTIALS', 'Email o password non validi.');
    }

    // Se è cambiato account rispetto alla sessione precedente, azzera completamente lo stato privato
    const previousUserId = getActiveSessionUserId();
    if (previousUserId && previousUserId !== data.user.id) {
        await clearAllPrivateClientState({ keepPublicLocations: true });
        invalidateCurrentUserCache();
        invalidateUsersCache();
    }

    const { data: profileData, error: profileError } = await supabase
        .from('users')
        .select('*')
        .eq('id', data.user.id)
        .single();

    if (profileError || !profileData) {
        throw new LoginError('SERVER_ERROR', 'Impossibile caricare il profilo utente. Riprova più tardi.');
    }

    const mapped = mapSupabaseUserToUser(profileData);
    memoryCurrentUser = { user: mapped, timestamp: Date.now() };
    setActiveSessionUserId(mapped.id);

    // Se l'account è revocato/uscito o senza gruppo attivo, assicura che non restino residui privati locali
    if (!isActiveGroupMember(mapped)) {
        await clearAllPrivateClientState({ keepPublicLocations: true });
        setActiveSessionUserId(mapped.id);
    }

    return mapped;
}

export async function ensureFreshAuthSession(
    force = false
): Promise<{ valid: boolean; user: any | null; isExpired: boolean }> {
    if (!isOnline()) {
        // Offline: non assumere mai autenticazione valida da cache condivisa;
        // solo se esiste una sessione in-memory nella tab corrente.
        return { valid: Boolean(memoryCurrentUser), user: memoryCurrentUser?.user ?? null, isExpired: false };
    }

    try {
        const { data: sessionData } = await supabase.auth.getSession();
        let session = sessionData?.session;

        const isExpiringSoon = session?.expires_at ? session.expires_at * 1000 < Date.now() + 60000 : false;

        if (force || (session && isExpiringSoon)) {
            try {
                const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
                if (!refreshErr && refreshData?.session) {
                    session = refreshData.session;
                }
            } catch {
                // ignore refresh failure, fall through to getUser
            }
        }

        if (session?.user) {
            return { valid: true, user: session.user, isExpired: false };
        }

        try {
            const { data: userData, error: userErr } = await supabase.auth.getUser();
            if (!userErr && userData?.user) {
                return { valid: true, user: userData.user, isExpired: false };
            }
        } catch {
            // ignore
        }

        const hadPreviousSession = Boolean(memoryCurrentUser || getActiveSessionUserId());
        if (hadPreviousSession) {
            invalidateCurrentUserCache();
            invalidateUsersCache();
            await clearAllPrivateClientState({ keepPublicLocations: true });
        }
        return { valid: false, user: null, isExpired: hadPreviousSession };
    } catch {
        return { valid: false, user: null, isExpired: false };
    }
}

export async function checkAuthSession(): Promise<{
    isAuthenticated: boolean;
    isExpired: boolean;
    isOffline: boolean;
    user: User | null;
}> {
    if (!isOnline()) {
        const memUser = getCachedCurrentUser();
        return {
            isAuthenticated: Boolean(memUser),
            isExpired: false,
            isOffline: true,
            user: memUser,
        };
    }

    const { valid, user, isExpired } = await ensureFreshAuthSession();

    if (valid && user) {
        try {
            const currentUser = await getUser(undefined, true);
            return {
                isAuthenticated: true,
                isExpired: false,
                isOffline: false,
                user: currentUser,
            };
        } catch {
            invalidateCurrentUserCache();
            return {
                isAuthenticated: false,
                isExpired: true,
                isOffline: false,
                user: null,
            };
        }
    }

    return {
        isAuthenticated: false,
        isExpired,
        isOffline: false,
        user: null,
    };
}

export async function refreshSessionAndUser(): Promise<{
    success: boolean;
    isExpired: boolean;
    user: User | null;
}> {
    invalidateCurrentUserCache();
    const { valid, isExpired } = await ensureFreshAuthSession(true);

    if (valid) {
        try {
            const user = await getUser(undefined, true);
            return { success: true, isExpired: false, user };
        } catch {
            return { success: false, isExpired: false, user: null };
        }
    }

    return { success: false, isExpired, user: null };
}

export async function logoutUser(): Promise<void> {
    invalidateCurrentUserCache();
    invalidateUsersCache();
    await clearAllPrivateClientState({ keepPublicLocations: true });
    try {
        await supabase.auth.signOut();
    } catch {
        // Anche offline o in caso di errore rete, la pulizia locale è già garantita sopra
    }
}

export async function deleteUserProfile(): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Nessun utente autenticato');

    const { error } = await supabase.from('users').delete().eq('id', user.id);
    if (error) throw new Error('Impossibile eliminare il profilo utente');

    await logoutUser();
}

export async function getUser(id?: string, forceRefresh = false): Promise<User> {
    if (id) {
        if (!isOnline()) {
            throw new Error('Profilo non disponibile offline');
        }
        const { data, error } = await supabase.from('users').select('*').eq('id', id).single();
        if (error || !data) throw error || new Error('Utente non trovato');
        return mapSupabaseUserToUser(data);
    }

    if (forceRefresh) {
        memoryCurrentUser = null;
        inFlightCurrentUserPromise = null;
    }

    if (!forceRefresh && memoryCurrentUser && Date.now() - memoryCurrentUser.timestamp < CURRENT_USER_TTL_MS) {
        return memoryCurrentUser.user;
    }

    if (inFlightCurrentUserPromise) {
        return inFlightCurrentUserPromise;
    }

    inFlightCurrentUserPromise = (async () => {
        try {
            if (!isOnline()) {
                if (memoryCurrentUser) return memoryCurrentUser.user;
                throw new Error('No user logged in (offline)');
            }

            const sessionCheck = await ensureFreshAuthSession(forceRefresh);
            let authUser: any = sessionCheck.user;

            if (!authUser) {
                const { data: userData } = await supabase.auth.getUser();
                authUser = userData?.user ?? null;
            }

            if (!authUser) {
                invalidateCurrentUserCache();
                throw new Error('No user logged in');
            }

            const previousUserId = getActiveSessionUserId();
            if (previousUserId && previousUserId !== authUser.id) {
                await clearAllPrivateClientState({ keepPublicLocations: true });
                invalidateUsersCache();
            }

            const { data: profileData, error } = await supabase
                .from('users')
                .select('*')
                .eq('id', authUser.id)
                .single();

            if (error || !profileData) {
                throw error || new Error('Profilo non trovato');
            }

            const mappedUser = mapSupabaseUserToUser(profileData);
            memoryCurrentUser = { user: mappedUser, timestamp: Date.now() };
            setActiveSessionUserId(mappedUser.id);

            if (!isActiveGroupMember(mappedUser)) {
                // In caso di revoca/uscita avvenuta sul server, elimina subito i dati privati locali
                await clearAllPrivateClientState({ keepPublicLocations: true });
                setActiveSessionUserId(mappedUser.id);
            }

            return mappedUser;
        } finally {
            inFlightCurrentUserPromise = null;
        }
    })();

    return inFlightCurrentUserPromise;
}

export async function getAllUsers(forceRefresh = false): Promise<User[]> {
    if (!isOnline()) return [];

    if (!forceRefresh && memoryUsersCache && Date.now() - memoryUsersCache.timestamp < CACHE_TTL_MS) {
        return memoryUsersCache.data;
    }

    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) {
            return [];
        }

        const { data: rpcUsers, error: rpcErr } = await supabase.rpc('get_group_coca_users');
        if (rpcErr || !Array.isArray(rpcUsers)) {
            return [];
        }

        const mapped = rpcUsers.map(mapSupabaseUserToUser);
        memoryUsersCache = { data: mapped, timestamp: Date.now() };
        return mapped;
    } catch {
        return [];
    }
}

// =====================================================
// CO.CA. GOVERNANCE & SERVER-MANAGED INVITES
// =====================================================

export async function listGroupInvites(): Promise<GroupInvite[]> {
    const { data, error } = await supabase.rpc('list_group_invites');
    if (error || !Array.isArray(data)) {
        return [];
    }
    return data.map((row: any) => ({
        id: row.id,
        groupId: String(row.group_id),
        codeHint: row.code_hint,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        maxUses: Number(row.max_uses || 1),
        usesCount: Number(row.uses_count || 0),
        revokedAt: row.revoked_at || null,
    }));
}

export async function createGroupInvite(options?: {
    expiresInHours?: number;
    maxUses?: number;
}): Promise<{
    success: boolean;
    inviteId?: string;
    code?: string;
    codeHint?: string;
    expiresAt?: string;
    maxUses?: number;
    message?: string;
}> {
    const { data, error } = await supabase.rpc('create_group_invite', {
        p_expires_in_hours: options?.expiresInHours ?? 168,
        p_max_uses: options?.maxUses ?? 10,
    });
    if (error) {
        throw new Error('Operazione consentita solo ai Capi Gruppo attivi.');
    }
    if (!data?.success) {
        throw new Error(data?.message || 'Impossibile generare un nuovo codice invito.');
    }
    return {
        success: true,
        inviteId: data.invite_id,
        code: data.code,
        codeHint: data.code_hint,
        expiresAt: data.expires_at,
        maxUses: data.max_uses,
    };
}

export async function revokeGroupInvite(inviteId: string): Promise<{ success: boolean; message?: string }> {
    const { data, error } = await supabase.rpc('revoke_group_invite', {
        p_invite_id: inviteId,
    });
    if (error) {
        throw new Error('Impossibile revocare il codice invito.');
    }
    return { success: Boolean(data?.success), message: data?.message };
}

export async function submitGroupPin(pin: string): Promise<{
    success: boolean;
    message?: string;
    membership_status?: string;
    approvals_count?: number;
    required_count?: number;
}> {
    const cleanPin = pin.trim().toUpperCase();
    if (!cleanPin) {
        return { success: false, message: 'Inserisci un codice invito valido.' };
    }

    const { data, error } = await supabase.rpc('redeem_group_invite', { p_code: cleanPin });
    if (error) {
        return { success: false, message: 'Verifica del codice non riuscita. Riprova.' };
    }
    if (data?.success) {
        invalidateCurrentUserCache();
        invalidateUsersCache();
        await getUser(undefined, true);
    }
    return data || { success: false, message: 'Codice invito non valido o scaduto.' };
}

export async function voteApproveMember(targetUserId: string): Promise<{
    success: boolean;
    message?: string;
    membership_status?: string;
    approvals_count?: number;
    required_count?: number;
}> {
    const { data, error } = await supabase.rpc('vote_approve_member', {
        target_user_id: targetUserId,
    });
    if (error) {
        throw new Error('Impossibile registrare il voto di approvazione.');
    }
    if (!data?.success) {
        throw new Error(data?.message || 'Operazione non autorizzata.');
    }
    invalidateUsersCache();
    return data;
}

export async function concludeMemberService(targetUserId: string): Promise<{ success: boolean; message?: string }> {
    const { data, error } = await supabase.rpc('conclude_member_service', {
        target_user_id: targetUserId,
    });
    if (error) {
        throw new Error('Operazione consentita solo ai Capi Gruppo attivi.');
    }
    if (!data?.success) {
        throw new Error(data?.message || 'Impossibile concludere il servizio del membro.');
    }
    invalidateUsersCache();
    return data;
}

export async function reactivateGroupMember(targetUserId: string): Promise<{ success: boolean; message?: string }> {
    const { data, error } = await supabase.rpc('reactivate_group_member', {
        target_user_id: targetUserId,
    });
    if (error) {
        throw new Error('Operazione consentita solo ai Capi Gruppo attivi.');
    }
    if (!data?.success) {
        throw new Error(data?.message || 'Impossibile riattivare il membro.');
    }
    invalidateUsersCache();
    return data;
}

export async function regenerateGroupPin(groupId: string): Promise<string> {
    const { data, error } = await supabase.rpc('regenerate_group_pin', {
        target_group_id: String(groupId),
    });
    if (error || !data?.success || !data?.pin) {
        throw new Error(data?.message || 'Solo un Capo Gruppo attivo può rigenerare il codice invito.');
    }
    return data.pin;
}

/**
 * I codici invito sono conservati esclusivamente come hash SHA-256 lato server
 * e mostrati una sola volta alla creazione. Questa funzione non legge più alcun PIN in chiaro.
 */
export async function getGroupPin(
    _groupId?: string | null,
    _groupName?: string,
    _scoutZone?: string,
    _region?: string
): Promise<string | null> {
    return null;
}

export async function toggleCapoGruppoRole(targetUserId: string, isCapoGruppo: boolean): Promise<void> {
    const { data, error } = await supabase.rpc('set_member_group_role', {
        target_user_id: targetUserId,
        new_role: isCapoGruppo ? 'capo_gruppo' : 'capo',
    });
    if (error || !data?.success) {
        throw new Error(data?.message || 'Solo un Capo Gruppo attivo può modificare i ruoli.');
    }
    invalidateUsersCache();
}

export async function transferUserGroup(params: {
    region: string;
    scoutZone: string;
    groupName: string;
    groupId: string;
    joinCodeInput?: string;
}): Promise<User> {
    const currentUser = await getUser();
    const prevGroupId = currentUser.groupId ? String(currentUser.groupId).trim() : '';
    const newGroupId = String(params.groupId || '').trim();

    if (!newGroupId) {
        throw new Error('Seleziona un gruppo scout valido.');
    }

    const { data, error } = await supabase.rpc('request_group_membership', {
        p_group_id: newGroupId,
        p_invite_code: params.joinCodeInput?.trim() ? params.joinCodeInput.trim().toUpperCase() : null,
    });

    if (error) {
        throw new Error('Errore durante il cambio gruppo.');
    }
    if (!data?.success) {
        throw new Error(data?.message || 'Codice invito non valido o richiesta rifiutata.');
    }

    // Se cambia gruppo, azzera subito tutti i residui privati locali del gruppo precedente
    if (prevGroupId && prevGroupId !== newGroupId) {
        await clearAllPrivateClientState({ keepPublicLocations: true });
    }

    invalidateCurrentUserCache();
    invalidateUsersCache();
    const freshUser = await getUser(undefined, true);

    const fullName = `${freshUser.firstName} ${freshUser.lastName}`.trim();
    if (data.membership_status === 'attivo') {
        dispatchGroupNotification({
            groupId: newGroupId,
            groupName: freshUser.groupName,
            category: 'richiesta_accesso',
            type: 'nuovo_capo',
            title: `⚜️ Nuovo capo in CoCa — ${fullName}`,
            body: `${fullName}${freshUser.nickname ? ` (${freshUser.nickname})` : ''} è entrato nella Comunità Capi con codice invito.`,
            data: { userId: freshUser.id },
            actionUrl: '/verbali/membri',
            actionLabel: 'Visualizza Membri CoCa',
            idempotencyKey: `transfer-join:${newGroupId}:${freshUser.id}`,
        }).catch(() => {});
    } else if (data.membership_status === 'in_attesa') {
        dispatchGroupNotification({
            groupId: newGroupId,
            groupName: freshUser.groupName,
            category: 'richiesta_accesso',
            type: 'richiesta_accesso',
            title: `🔔 Nuova richiesta di accesso CoCa — ${fullName}`,
            body: `Il capo ${fullName}${freshUser.nickname ? ` (${freshUser.nickname})` : ''} desidera entrare nella Comunità Capi.`,
            data: { userId: freshUser.id },
            actionUrl: '/verbali/membri?tab=sicurezza',
            actionLabel: 'Esamina e Vota la Richiesta',
            channels: ['email'],
            idempotencyKey: `transfer-req:${newGroupId}:${freshUser.id}`,
        }).catch(() => {});
    }

    return freshUser;
}

/**
 * Aggiorna esclusivamente i campi mutabili del profilo personale e le preferenze.
 * I campi privilegiati (group_id, membership_status, group_role, has_valid_pin, coca_approvals)
 * NON vengono mai inviati dal client e sono protetti da trigger sul database.
 */
export async function updateUser(user: User): Promise<User> {
    if (!isOnline()) {
        throw new Error('Connettiti a Internet per salvare le modifiche al profilo.');
    }

    const currentGroupKey = user.groupId || user.groupName || '';
    const updatedGroupPoints = { ...(user.groupPoints || {}) };
    if (currentGroupKey && user.points !== undefined) {
        updatedGroupPoints[currentGroupKey] = user.points;
    }

    const updateData: Record<string, any> = {
        first_name: user.firstName,
        last_name: user.lastName,
        nickname: user.nickname,
        profile_picture: user.profilePicture ?? null,
        cover_image: user.coverImage ?? null,
        scout_code: user.scoutCode ?? null,
        points: user.points,
        level: user.level,
        badges: user.badges,
        locations_added: user.locationsAdded,
        contributions_approved: user.contributionsApproved,
        validations_given: user.validationsGiven,
        rs_locations_added: user.rsLocationsAdded,
        pricing_info_added: user.pricingInfoAdded,
        coordinate_info_added: user.coordinateInfoAdded,
        website_info_added: user.websiteInfoAdded,
        verbali_read: user.verbaliRead,
        locations_searched: user.locationsSearched,
        searches_lc: user.searchesLC,
        searches_eg: user.searchesEG,
        searches_rs: user.searchesRS,
        searches_coca: user.searchesCoCa,
        searches_gruppo: user.searchesGruppo,
        eventi_aggiunti: user.eventiAggiunti,
        verbali_read_ids: user.verbaliReadIds,
        storico_items_added: user.storicoItemsAdded,
        reviews_added: user.reviewsAdded,
        inventory_updates: user.inventoryUpdates || 0,
        inventory_audits: user.inventoryAudits || 0,
        formazione: user.formazione || [],
        has_nomina_capo: Boolean(user.hasNominaCapo),
        notification_preferences: user.notificationPreferences,
        notification_tone: user.notificationTone,
        group_points: updatedGroupPoints,
    };

    const payload: Record<string, any> = { ...updateData };
    let { data, error } = await supabase
        .from('users')
        .update(payload)
        .eq('id', user.id)
        .select()
        .single();

    if (error && (error as any).code === 'PGRST204') {
        const optionalCols = ['group_points', 'notification_preferences', 'notification_tone'];
        for (const col of optionalCols) {
            if (String(error.message || '').includes(col)) {
                delete payload[col];
            }
        }
        const retry = await supabase.from('users').update(payload).eq('id', user.id).select().single();
        data = retry.data;
        error = retry.error;
    }

    if (error || !data) {
        throw new Error('Impossibile aggiornare il profilo.');
    }

    const mapped = mapSupabaseUserToUser(data);
    memoryCurrentUser = { user: mapped, timestamp: Date.now() };
    invalidateUsersCache();
    return mapped;
}

// =====================================================
// LOCATION MANAGEMENT (PROIEZIONE PUBBLICA vs RECAPITI RISERVATI)
// =====================================================

let memoryLocationsCache: { data: Location[]; timestamp: number } | null = null;

export function invalidateLocationsCache(): void {
    memoryLocationsCache = null;
}

function buildSearchRpcPayload(criteria: Partial<SearchFilterState>) {
    const overnight =
        criteria.overnightMode && criteria.overnightMode !== 'any'
            ? criteria.overnightMode
            : criteria.hasBeds || (criteria.minBeds && criteria.minBeds > 0)
              ? 'beds'
              : criteria.hasAccantonamento || (criteria.minAccantonamento && criteria.minAccantonamento > 0)
                ? 'accantonamento'
                : criteria.hasTents
                  ? 'tents'
                  : null;

    return {
        p_search: criteria.searchTerm?.trim() || null,
        p_regions: criteria.selectedRegions && criteria.selectedRegions.length > 0 ? criteria.selectedRegions : null,
        p_provinces: criteria.selectedProvinces && criteria.selectedProvinces.length > 0 ? criteria.selectedProvinces : null,
        p_participants: criteria.participants && criteria.participants > 0 ? criteria.participants : null,
        p_overnight: overnight,
        p_min_beds: criteria.minBeds && criteria.minBeds > 0 ? criteria.minBeds : null,
        p_min_accantonamento: criteria.minAccantonamento && criteria.minAccantonamento > 0 ? criteria.minAccantonamento : null,
        p_has_kitchen: Boolean(criteria.hasEquippedKitchen),
        p_has_green_space: Boolean(criteria.hasGreenSpace),
        p_has_water: Boolean(criteria.hasWaterPoints),
        p_has_heating: Boolean(criteria.hasHeating),
        p_has_disabled_access: Boolean(criteria.hasDisabledAccess),
        p_has_poles: Boolean(criteria.hasPoles),
        p_branches: criteria.selectedBranches && criteria.selectedBranches.length > 0 ? criteria.selectedBranches : null,
        p_activities: criteria.selectedActivities && criteria.selectedActivities.length > 0 ? criteria.selectedActivities : null,
        p_staleness: criteria.selectedStaleness && criteria.selectedStaleness.length > 0 ? criteria.selectedStaleness : null,
        p_include_candidates: Boolean(criteria.includeCandidates),
    };
}

/**
 * Ricerca paginata e conteggi lato server sul perimetro autorizzato del catalogo pubblico.
 * Restituisce solo proiezione minima (zero contatti privati); offline ricade sulla cache pubblica locale.
 * Distingue errori di rete (`NetworkLoadError`) da offline senza cache (`OfflineNoCacheError`).
 */
export async function searchLocationsCatalog(
    criteria: Partial<SearchFilterState>
): Promise<PaginatedSearchResponse<Location>> {
    const page = Math.max(1, Number(criteria.page) || 1);
    const pageSize = Math.max(1, Math.min(100, Number(criteria.pageSize) || 24));

    if (!isOnline()) {
        const cached = getCachedData<any[]>('locations');
        if (!cached) {
            throw new OfflineNoCacheError();
        }
        const mapped = cached.map((r) => mapSupabasePublicLocationToLocation(stripReservedFieldsFromLocationRow(r)));
        return runClientCatalogSearch(mapped, { ...criteria, page, pageSize });
    }

    const payload = {
        ...buildSearchRpcPayload(criteria),
        p_page: page,
        p_page_size: pageSize,
    };

    const { data, error } = await supabase.rpc('search_locations_public', payload);
    if (error || !data || typeof data !== 'object') {
        throw new NetworkLoadError();
    }

    const rawItems: any[] = Array.isArray((data as any).items) ? (data as any).items : [];
    const items = rawItems.map((row) =>
        mapSupabasePublicLocationToLocation(stripReservedFieldsFromLocationRow(row))
    );

    // Warm public cache quietly ONLY when inspecting default unfiltered catalog page 1 (keeps zero private data)
    return {
        items,
        totalCount: Number((data as any).totalCount ?? items.length),
        confirmedCount: Number((data as any).confirmedCount ?? items.length),
        candidateCount: Number((data as any).candidateCount ?? 0),
        candidateAvailableCount: Number((data as any).candidateAvailableCount ?? 0),
        mappedVerifiedCount: Number((data as any).mappedVerifiedCount ?? 0),
        unmappedCount: Number((data as any).unmappedCount ?? 0),
        page: Number((data as any).page ?? page),
        pageSize: Number((data as any).pageSize ?? pageSize),
        source: 'server',
    };
}

/**
 * Recupera la proiezione minima dei pin geografici per la vista Mappa condividendo gli stessi filtri lato server.
 */
export async function getLocationsMapPins(
    criteria: Partial<SearchFilterState>
): Promise<PaginatedSearchResponse<Location>> {
    if (!isOnline()) {
        const cached = getCachedData<any[]>('locations');
        if (!cached) {
            throw new OfflineNoCacheError();
        }
        const mapped = cached.map((r) => mapSupabasePublicLocationToLocation(stripReservedFieldsFromLocationRow(r)));
        return runClientCatalogSearch(mapped, { ...criteria, page: 1, pageSize: 2000 });
    }

    const payload = buildSearchRpcPayload(criteria);
    const { data, error } = await supabase.rpc('get_locations_map_pins', payload);
    if (error || !data || typeof data !== 'object') {
        throw new NetworkLoadError();
    }

    const rawItems: any[] = Array.isArray((data as any).items) ? (data as any).items : [];
    const items = rawItems.map((row) =>
        mapSupabasePublicLocationToLocation(stripReservedFieldsFromLocationRow(row))
    );

    return {
        items,
        totalCount: Number((data as any).totalCount ?? items.length),
        confirmedCount: Number((data as any).confirmedCount ?? items.length),
        candidateCount: Number((data as any).candidateCount ?? 0),
        candidateAvailableCount: Number((data as any).candidateAvailableCount ?? 0),
        mappedVerifiedCount: Number((data as any).mappedVerifiedCount ?? 0),
        unmappedCount: Number((data as any).unmappedCount ?? 0),
        page: 1,
        pageSize: items.length || 1,
        source: 'server',
    };
}

/**
 * Carica il catalogo pubblico delle strutture tramite la vista `locations_public`
 * con paginazione automatica per supportare oltre 1.000 luoghi senza troncamento.
 * Non riceve né mette in cache alcun recapito riservato (telefoni, referenti, email).
 */
export async function getLocations(
    forceRefresh = false,
    options?: { throwOnError?: boolean }
): Promise<Location[]> {
    const cacheKey = 'locations';
    if (!isOnline()) {
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabasePublicLocationToLocation);
        if (options?.throwOnError) {
            throw new Error('Sei offline e il catalogo non è disponibile in cache.');
        }
        return [];
    }

    if (!forceRefresh && memoryLocationsCache && Date.now() - memoryLocationsCache.timestamp < CACHE_TTL_MS) {
        return memoryLocationsCache.data;
    }

    try {
        const PAGE_SIZE = 1000;
        const MAX_PAGES = 50;
        const allRows: any[] = [];
        let from = 0;

        for (let page = 0; page < MAX_PAGES; page++) {
            const { data, error } = await supabase
                .from('locations_public')
                .select('*')
                .order('created_at', { ascending: false })
                .range(from, from + PAGE_SIZE - 1);

            if (error) throw error;
            if (!data || data.length === 0) break;
            allRows.push(...data);
            if (data.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        // Salva in cache condivisa SOLO la proiezione pubblica depurata
        const strippedRows = allRows.map(stripReservedFieldsFromLocationRow);
        setCachedData(cacheKey, strippedRows);

        const mapped = strippedRows.map(mapSupabasePublicLocationToLocation);
        memoryLocationsCache = { data: mapped, timestamp: Date.now() };
        return mapped;
    } catch (error) {
        if (options?.throwOnError) {
            throw error;
        }
        if (memoryLocationsCache) return memoryLocationsCache.data;
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabasePublicLocationToLocation);
        return [];
    }
}

/**
 * Carica la proiezione pubblica di una singola struttura per ID (senza scaricare l'intero catalogo).
 */
export async function getLocation(id: string): Promise<Location | null> {
    if (!id) return null;

    if (!isOnline()) {
        const cached = getCachedData<any[]>('locations') || [];
        const found = cached.find((l) => l.id === id);
        return found ? mapSupabasePublicLocationToLocation(found) : null;
    }

    try {
        const { data, error } = await supabase
            .from('locations_public')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (error || !data) return null;
        return mapSupabasePublicLocationToLocation(stripReservedFieldsFromLocationRow(data));
    } catch {
        return null;
    }
}

/**
 * Recupera i recapiti riservati (telefoni, WhatsApp, nomi referenti, note di contatto, email)
 * dalla tabella `location_private_contacts`.
 * Consentito ESCLUSIVAMENTE a utenti autenticati con membership attiva (`attivo`) e gruppo canonico.
 */
export async function getLocationPrivateContacts(locationId: string): Promise<LocationPrivateContacts | null> {
    if (!locationId || !isOnline()) return null;

    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) {
            return null;
        }

        const { data, error } = await supabase
            .from('location_private_contacts')
            .select('location_id, contacts, email')
            .eq('location_id', locationId)
            .maybeSingle();

        if (error || !data) return null;

        const rawContacts: LocationContact[] = Array.isArray(data.contacts)
            ? data.contacts.filter((c: any) => c && c.type !== 'facebook' && c.type !== 'instagram')
            : [];

        const emailStr = typeof data.email === 'string' ? data.email.trim() : '';
        const emails = emailStr
            ? Array.from(new Set(emailStr.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean)))
            : [];

        return {
            locationId: data.location_id,
            contacts: rawContacts,
            email: emailStr || undefined,
            emails,
        };
    } catch {
        return null;
    }
}

function splitPublicLinksAndPrivateContacts(location: Partial<Location>): {
    website: string | null;
    facebook: string | null;
    instagram: string | null;
    privateContacts: LocationContact[];
    privateEmail: string | null;
} {
    let rawWebsite = location.website?.trim() || '';
    let rawFacebook = location.facebook?.trim() || '';
    let rawInstagram = location.instagram?.trim() || '';

    if (rawWebsite) {
        const lower = rawWebsite.toLowerCase();
        if (lower.includes('facebook.com') || lower.includes('fb.me') || lower.includes('fb.com')) {
            if (!rawFacebook) rawFacebook = rawWebsite;
            rawWebsite = '';
        } else if (lower.includes('instagram.com') || lower.includes('instagr.am')) {
            if (!rawInstagram) rawInstagram = rawWebsite;
            rawWebsite = '';
        }
    }

    const inputContacts = Array.isArray(location.contacts) ? location.contacts : [];
    const privateContacts: LocationContact[] = [];

    for (const c of inputContacts) {
        if (!c || !c.value) continue;
        if (c.type === 'facebook') {
            if (!rawFacebook) rawFacebook = c.value.trim();
            continue;
        }
        if (c.type === 'instagram') {
            if (!rawInstagram) rawInstagram = c.value.trim();
            continue;
        }
        privateContacts.push(c);
    }

    const emailList =
        location.emails && location.emails.length > 0
            ? location.emails.map((e) => e.trim()).filter(Boolean)
            : location.email
                ? location.email.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean)
                : [];

    return {
        website: sanitizeUrl(rawWebsite) || null,
        facebook: sanitizeUrl(rawFacebook) || null,
        instagram: sanitizeUrl(rawInstagram) || null,
        privateContacts,
        privateEmail: emailList.length > 0 ? emailList.join(', ') : null,
    };
}

export async function addLocation(location: Omit<Location, 'id' | 'lastUpdatedAt' | 'lastUpdatedBy'>) {
    const currentUser = await getUser();
    if (!isActiveGroupMember(currentUser)) {
        throw new Error('Solo i capi con Comunità Capi attiva possono inserire nuovi luoghi.');
    }

    const existingLocations = await getLocations();
    const dupResult = findDuplicateLocation(location as any, existingLocations);
    if (dupResult.bestMatch && dupResult.bestMatch.confidence === 'critical') {
        const reasonsText = dupResult.bestMatch.reasons.map((r) => r.message).join('. ');
        throw new Error(
            `Questa struttura risulta già registrata su Orme ("${dupResult.bestMatch.location.name}" a ${dupResult.bestMatch.location.commune}): ${reasonsText}. Aggiorna la scheda esistente invece di creare un duplicato.`
        );
    }

    const locationId = crypto.randomUUID();
    const { website, facebook, instagram, privateContacts, privateEmail } = splitPublicLinksAndPrivateContacts(location);

    const insertData: Record<string, any> = {
        id: locationId,
        name: location.name.trim(),
        region: location.region.trim(),
        province: location.province.trim(),
        commune: location.commune.trim(),
        address: location.address?.trim() || null,
        google_maps_link: sanitizeUrl(location.googleMapsLink) || null,
        activities: location.activities || [],
        quick_note: location.quickNote?.trim() || null,
        coordinates: location.coordinates ?? null,
        beds: location.beds !== undefined && location.beds !== null ? location.beds : null,
        accantonamento_capacity:
            location.accantonamentoCapacity !== undefined && location.accantonamentoCapacity !== null
                ? location.accantonamentoCapacity
                : null,
        bathrooms: location.bathrooms !== undefined && location.bathrooms !== null ? location.bathrooms : null,
        has_tents: Boolean(location.hasTents),
        has_refectory: Boolean(location.hasRefectory),
        has_rover_service: Boolean(location.hasRoverService),
        has_church: Boolean(location.hasChurch),
        has_green_space: Boolean(location.hasGreenSpace),
        has_equipped_kitchen: Boolean(location.hasEquippedKitchen),
        has_poles: Boolean(location.hasPoles),
        has_disabled_access: Boolean(location.hasDisabledAccess),
        has_heating: Boolean(location.hasHeating),
        has_water_points: Boolean(location.hasWaterPoints),
        truck_distance: location.truckDistance?.trim() || null,
        has_pastures: Boolean(location.hasPastures),
        has_insects: Boolean(location.hasInsects),
        has_diseases: Boolean(location.hasDiseases),
        has_little_shade: Boolean(location.hasLittleShade),
        has_very_busy_area: Boolean(location.hasVeryBusyArea),
        other_attention: location.otherAttention?.trim() || null,
        other_logistics: location.otherLogistics?.trim() || null,
        rover_service_description: location.roverServiceDescription?.trim() || null,
        restrictions: location.restrictions || [],
        availability_status: location.availabilityStatus || 'available',
        other_restrictions: location.otherRestrictions?.trim() || null,
        website,
        facebook,
        instagram,
        description: location.description?.trim() || null,
        pricing: location.pricing ?? null,
        views_count: 0,
        last_updated_by: currentUser.id,
        group_id: currentUser.groupId,
    };

    if (!isOnline()) {
        // Solo i campi pubblici possono essere accodati offline, vincolati a utente e gruppo
        enqueueOfflineWrite('insert', 'locations', insertData, undefined, {
            userId: currentUser.id,
            groupId: String(currentUser.groupId),
        });
        return mapSupabasePublicLocationToLocation({ ...insertData, created_at: new Date().toISOString() });
    }

    const { data: insertedData, error } = await supabase
        .from('locations')
        .insert(insertData)
        .select('id, name, region, province, commune, address, activities, quick_note, coordinates, beds, accantonamento_capacity, bathrooms, has_tents, has_refectory, has_rover_service, has_church, has_green_space, has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points, truck_distance, has_pastures, has_insects, has_diseases, has_little_shade, has_very_busy_area, other_attention, other_logistics, rover_service_description, restrictions, other_restrictions, website, facebook, instagram, google_maps_link, description, pricing, availability_status, avg_rating, reviews_count, price_category, views_count, last_updated_at, last_updated_by, created_at')
        .single();

    if (error || !insertedData) {
        throw new Error('Impossibile salvare il nuovo luogo.');
    }

    // Salva i recapiti riservati nella tabella protetta dedicata
    if (privateContacts.length > 0 || privateEmail) {
        const { error: privErr } = await supabase.from('location_private_contacts').upsert({
            location_id: insertedData.id,
            contacts: privateContacts,
            email: privateEmail,
            updated_by: currentUser.id,
            updated_at: new Date().toISOString(),
        });
        if (privErr) {
            throw new Error('Luogo creato ma salvataggio dei recapiti riservati non riuscito.');
        }
    }

    // Aggiorna statistiche gamification
    let pointsAwarded = 10;
    const hasCoordinates = Boolean(location.coordinates?.lat && location.coordinates?.lng);
    const hasPricing = Boolean(location.pricing && (location.pricing.basePrice > 0 || location.pricing.description));
    const hasWebsite = Boolean(website);
    const hasSocials = Boolean(facebook || instagram);
    const hasLocationInfo = hasCoordinates || Boolean(location.address?.trim()) || Boolean(location.googleMapsLink?.trim());
    if (hasLocationInfo) pointsAwarded += 3;
    if (hasPricing) pointsAwarded += 5;
    if (hasWebsite) pointsAwarded += 2;
    if (hasSocials) pointsAwarded += 2;

    await supabase
        .from('users')
        .update({
            locations_added: currentUser.locationsAdded + 1,
            rs_locations_added: location.hasRoverService ? currentUser.rsLocationsAdded + 1 : currentUser.rsLocationsAdded,
            pricing_info_added: hasPricing ? currentUser.pricingInfoAdded + 1 : currentUser.pricingInfoAdded,
            coordinate_info_added: hasCoordinates ? currentUser.coordinateInfoAdded + 1 : currentUser.coordinateInfoAdded,
            website_info_added: hasWebsite ? currentUser.websiteInfoAdded + 1 : currentUser.websiteInfoAdded,
            points: currentUser.points + pointsAwarded,
        })
        .eq('id', currentUser.id);

    if (currentUser.groupId) {
        const author = currentUser.nickname || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Un capo';
        dispatchGroupNotification({
            groupId: currentUser.groupId,
            groupName: currentUser.groupName,
            category: 'aggiornamento_luoghi',
            type: 'location_added',
            title: `📍 Nuovo luogo censito: ${location.name}`,
            body: `${author} ha inserito il luogo "${location.name}" in ${location.commune || location.region || 'Italia'}.`,
            data: { locationId: insertedData.id },
            actionUrl: `/location/${insertedData.id}`,
            actionLabel: 'Visualizza Scheda Luogo',
            idempotencyKey: `loc-add:${insertedData.id}`,
        }).catch(() => {});
    }

    invalidateLocationsCache();
    return mapSupabasePublicLocationToLocation(insertedData);
}

export async function updateLocation(
    id: string,
    location: Partial<Location>,
    detailsSummary: string
): Promise<Location | null> {
    const currentUser = await getUser();
    if (!isActiveGroupMember(currentUser)) {
        throw new Error('Solo i capi con Comunità Capi attiva possono modificare un luogo.');
    }

    const { publicPayload, hasPrivateChanges, privateContacts, privateEmail } = convertLocationToSupabaseFormat(location);

    if (!isOnline()) {
        if (hasPrivateChanges) {
            throw new Error('I recapiti riservati possono essere aggiornati solo quando sei online.');
        }
        enqueueOfflineWrite('update', 'locations', publicPayload, { id }, {
            userId: currentUser.id,
            groupId: String(currentUser.groupId),
        });
        const cachedLocations = getCachedData<any[]>('locations') || [];
        const found = cachedLocations.find((l) => l.id === id);
        return found ? mapSupabasePublicLocationToLocation({ ...found, ...publicPayload }) : null;
    }

    const updatePayload: Record<string, any> = {
        ...publicPayload,
        last_updated_at: new Date().toISOString(),
        last_updated_by: currentUser.id,
    };

    const { data: updatedData, error } = await supabase
        .from('locations')
        .update(updatePayload)
        .eq('id', id)
        .select('id, name, region, province, commune, address, activities, quick_note, coordinates, beds, accantonamento_capacity, bathrooms, has_tents, has_refectory, has_rover_service, has_church, has_green_space, has_equipped_kitchen, has_poles, has_disabled_access, has_heating, has_water_points, truck_distance, has_pastures, has_insects, has_diseases, has_little_shade, has_very_busy_area, other_attention, other_logistics, rover_service_description, restrictions, other_restrictions, website, facebook, instagram, google_maps_link, description, pricing, availability_status, avg_rating, reviews_count, price_category, views_count, last_updated_at, last_updated_by, created_at')
        .single();

    if (error || !updatedData) {
        throw new Error('Impossibile aggiornare la scheda del luogo.');
    }

    if (hasPrivateChanges) {
        const { error: privErr } = await supabase.from('location_private_contacts').upsert({
            location_id: id,
            contacts: privateContacts,
            email: privateEmail,
            updated_by: currentUser.id,
            updated_at: new Date().toISOString(),
        });
        if (privErr) {
            throw new Error('Impossibile aggiornare i recapiti riservati.');
        }
    }

    await supabase.from('location_history').insert({
        location_id: id,
        user_id: currentUser.id,
        author_name: currentUser.nickname || currentUser.firstName,
        details: detailsSummary,
    });

    invalidateLocationsCache();

    if (currentUser.groupId) {
        const author = currentUser.nickname || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Un capo';
        const locName = location.name || updatedData?.name || 'Luogo scout';
        dispatchGroupNotification({
            groupId: currentUser.groupId,
            groupName: currentUser.groupName,
            category: 'aggiornamento_luoghi',
            type: 'location_updated',
            title: `📍 Luogo aggiornato: ${locName}`,
            body: `${author} ha modificato la scheda di "${locName}" (${detailsSummary || 'modifiche apportate'}).`,
            data: { locationId: id, details: detailsSummary },
            actionUrl: `/location/${id}`,
            actionLabel: 'Visualizza Scheda Luogo',
            idempotencyKey: `loc-upd:${id}:${Date.now()}`,
        }).catch(() => {});
    }

    return mapSupabasePublicLocationToLocation(updatedData);
}

export async function deleteLocation(id: string): Promise<boolean> {
    if (!isOnline()) {
        return false;
    }
    try {
        const currentUser = await getUser();
        if (!isGroupAdmin(currentUser)) {
            return false;
        }
        const { error } = await supabase.from('locations').delete().eq('id', id);
        if (error) return false;
        invalidateLocationsCache();
        return true;
    } catch {
        return false;
    }
}

// =====================================================
// REVIEWS & RATINGS (LE ORME)
// =====================================================

export async function getReviews(locationId: string): Promise<LocationReview[]> {
    const { data, error } = await supabase
        .from('location_reviews')
        .select('*')
        .eq('location_id', locationId)
        .order('created_at', { ascending: false });

    if (error) {
        return [];
    }

    return (data || []).map((r: any) => ({
        id: r.id,
        locationId: r.location_id,
        userId: r.user_id,
        userNickname: r.users?.nickname,
        userProfilePicture: r.users?.profile_picture,
        ombra: r.ombra,
        acquaPotabile: r.acqua_potabile,
        legna: r.legna,
        fuochi: r.fuochi,
        suolo: r.suolo,
        servizi: r.servizi,
        prezzo: r.prezzo,
        sicurezza: r.sicurezza,
        isolamento: r.isolamento,
        commento: r.commento,
        createdAt: r.created_at,
    }));
}

export async function saveReview(review: Partial<LocationReview>): Promise<void> {
    const currentUser = await getUser();
    if (!isActiveGroupMember(currentUser)) {
        throw new Error('Devi appartenere a una Comunità Capi attiva per lasciare una recensione.');
    }

    const { error } = await supabase.from('location_reviews').upsert(
        {
            location_id: review.locationId,
            user_id: currentUser.id,
            ombra: review.ombra,
            acqua_potabile: review.acquaPotabile,
            legna: review.legna,
            fuochi: review.fuochi,
            suolo: review.suolo,
            servizi: review.servizi,
            prezzo: review.prezzo,
            sicurezza: review.sicurezza,
            isolamento: review.isolamento,
            commento: review.commento,
        },
        { onConflict: 'location_id,user_id' }
    );

    if (error) throw new Error('Impossibile salvare la recensione.');
}

// =====================================================
// METADATA HELPERS (da directory pubblica gruppi_scout_public)
// =====================================================

export async function getRegions(): Promise<string[]> {
    const groups = await getGruppiScout();
    return [...new Set(groups.map((g) => g.region).filter(Boolean))].sort();
}

export async function getZones(region?: string): Promise<string[]> {
    const groups = await getGruppiScout();
    const filtered = region ? groups.filter((g) => g.region === region) : groups;
    return [...new Set(filtered.map((g) => g.scoutZone).filter(Boolean))].sort();
}

export async function getGroups(zone?: string): Promise<string[]> {
    const groups = await getGruppiScout();
    const filtered = zone ? groups.filter((g) => g.scoutZone === zone) : groups;
    return [...new Set(filtered.map((g) => g.groupName).filter(Boolean))].sort();
}

// =====================================================
// HISTORY & LOCATION VIEWS
// =====================================================

export async function getLocationHistory(locationId: string): Promise<any[]> {
    if (!isOnline()) return [];
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return [];
        const { data, error } = await supabase
            .from('location_history')
            .select('*')
            .eq('location_id', locationId)
            .order('created_at', { ascending: false });
        if (error) return [];
        return data || [];
    } catch {
        return [];
    }
}

export async function getAllLocationHistory(): Promise<any[]> {
    if (!isOnline()) return [];
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return [];
        const { data, error } = await supabase
            .from('location_history')
            .select('*')
            .order('created_at', { ascending: false });
        if (error) return [];
        return data || [];
    } catch {
        return [];
    }
}

export async function getUserLocationViews(): Promise<Record<string, string>> {
    if (!isOnline()) return {};
    try {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData?.session?.user;
        if (!authUser) return {};

        const { data, error } = await supabase
            .from('user_location_views')
            .select('location_id, last_viewed_at')
            .eq('user_id', authUser.id);

        if (error || !data) return {};
        const viewsMap: Record<string, string> = {};
        data.forEach((row: any) => {
            viewsMap[row.location_id] = row.last_viewed_at;
        });
        return viewsMap;
    } catch {
        return {};
    }
}

export async function upsertLocationView(locationId: string): Promise<void> {
    if (!isOnline()) return;
    try {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = sessionData?.session?.user;
        if (!authUser) return;

        await supabase.from('user_location_views').upsert({
            user_id: authUser.id,
            location_id: locationId,
            last_viewed_at: new Date().toISOString(),
        });
    } catch {
        // ignore view tracking errors
    }
}

/**
 * Registra una visualizzazione univoca lato server per utenti autenticati tramite RPC sicura
 * (auth.uid() determinato dal server, nessun parametro u_id spoofabile, nessuna scrittura anonima).
 */
export async function recordLocationVisit(locationId: string, _isFirstTime?: boolean): Promise<number> {
    if (!locationId || !isOnline()) return 0;

    try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData?.session?.user) {
            return 0;
        }

        const { data: rpcCount, error } = await supabase.rpc('record_unique_location_view', {
            loc_id: locationId,
        });

        if (!error && typeof rpcCount === 'number') {
            return rpcCount;
        }
        return 0;
    } catch {
        return 0;
    }
}

// =====================================================
// MAPPERS
// =====================================================

function mapSupabaseUserToUser(data: any): User {
    return {
        id: data.id,
        email: data.email,
        password: '',
        firstName: data.first_name,
        lastName: data.last_name,
        nickname: data.nickname || '',
        profilePicture: data.profile_picture,
        coverImage: data.cover_image,
        scoutCode: data.scout_code,
        points: data.points || 0,
        level: data.level || 1,
        badges: data.badges || [],
        locationsAdded: data.locations_added || 0,
        contributionsApproved: data.contributions_approved || 0,
        validationsGiven: data.validations_given || 0,
        rsLocationsAdded: data.rs_locations_added || 0,
        pricingInfoAdded: data.pricing_info_added || 0,
        coordinateInfoAdded: data.coordinate_info_added || 0,
        websiteInfoAdded: data.website_info_added || 0,
        verbaliRead: data.verbali_read || 0,
        locationsSearched: data.locations_searched || 0,
        searchesLC: data.searches_lc || 0,
        searchesEG: data.searches_eg || 0,
        searchesRS: data.searches_rs || 0,
        searchesCoCa: data.searches_coca || 0,
        searchesGruppo: data.searches_gruppo || 0,
        eventiAggiunti: data.eventi_aggiunti || 0,
        verbaliReadIds: data.verbali_read_ids || [],
        storicoItemsAdded: data.storico_items_added || 0,
        reviewsAdded: data.reviews_added || 0,
        inventoryUpdates: data.inventory_updates || 0,
        inventoryAudits: data.inventory_audits || 0,
        region: data.region || undefined,
        scoutZone: data.scout_zone || undefined,
        groupName: data.group_name || undefined,
        groupId: data.group_id ? String(data.group_id) : undefined,
        formazione: data.formazione || [],
        hasNominaCapo: Boolean(data.has_nomina_capo),
        // FAIL-CLOSED: non defaultare MAI a 'attivo' se null/mancante!
        membershipStatus: data.membership_status ?? undefined,
        groupRole: data.group_role ?? undefined,
        cocaApprovals: data.coca_approvals || [],
        hasValidPin: Boolean(data.has_valid_pin),
        groupPoints: data.group_points || {},
        notificationPreferences: data.notification_preferences
            ? { ...DEFAULT_NOTIFICATION_PREFERENCES, ...data.notification_preferences }
            : DEFAULT_NOTIFICATION_PREFERENCES,
        notificationTone: data.notification_tone || 'default',
    };
}

function stripReservedFieldsFromLocationRow(row: any): any {
    if (!row || typeof row !== 'object') return row;
    const { contacts: _c, email: _e, emails: _es, ...rest } = row;
    return rest;
}

function convertLocationToSupabaseFormat(location: Partial<Location>): {
    publicPayload: Record<string, any>;
    hasPrivateChanges: boolean;
    privateContacts: LocationContact[];
    privateEmail: string | null;
} {
    const data: Record<string, any> = {};
    if (location.name !== undefined) data.name = location.name;
    if (location.region !== undefined) data.region = location.region;
    if (location.province !== undefined) data.province = location.province;
    if (location.commune !== undefined) data.commune = location.commune;
    if (location.address !== undefined) data.address = location.address || null;
    if (location.googleMapsLink !== undefined) data.google_maps_link = sanitizeUrl(location.googleMapsLink) || null;
    if (location.activities !== undefined) data.activities = location.activities;
    if (location.quickNote !== undefined) data.quick_note = location.quickNote || null;
    if (location.coordinates !== undefined) data.coordinates = location.coordinates;
    if (location.beds !== undefined) data.beds = location.beds;
    if (location.accantonamentoCapacity !== undefined) data.accantonamento_capacity = location.accantonamentoCapacity;
    if (location.bathrooms !== undefined) data.bathrooms = location.bathrooms;
    if (location.hasTents !== undefined) data.has_tents = location.hasTents;
    if (location.hasRefectory !== undefined) data.has_refectory = location.hasRefectory;
    if (location.hasRoverService !== undefined) data.has_rover_service = location.hasRoverService;
    if (location.hasChurch !== undefined) data.has_church = location.hasChurch;
    if (location.hasGreenSpace !== undefined) data.has_green_space = location.hasGreenSpace;
    if (location.hasEquippedKitchen !== undefined) data.has_equipped_kitchen = location.hasEquippedKitchen;
    if (location.hasPoles !== undefined) data.has_poles = location.hasPoles;
    if (location.hasDisabledAccess !== undefined) data.has_disabled_access = location.hasDisabledAccess;
    if (location.hasHeating !== undefined) data.has_heating = location.hasHeating;
    if (location.hasWaterPoints !== undefined) data.has_water_points = location.hasWaterPoints;
    if (location.truckDistance !== undefined) data.truck_distance = location.truckDistance || null;
    if (location.hasPastures !== undefined) data.has_pastures = location.hasPastures;
    if (location.hasInsects !== undefined) data.has_insects = location.hasInsects;
    if (location.hasDiseases !== undefined) data.has_diseases = location.hasDiseases;
    if (location.hasLittleShade !== undefined) data.has_little_shade = location.hasLittleShade;
    if (location.hasVeryBusyArea !== undefined) data.has_very_busy_area = location.hasVeryBusyArea;
    if (location.otherAttention !== undefined) data.other_attention = location.otherAttention || null;
    if (location.otherLogistics !== undefined) data.other_logistics = location.otherLogistics || null;
    if (location.roverServiceDescription !== undefined) data.rover_service_description = location.roverServiceDescription || null;
    if (location.restrictions !== undefined) data.restrictions = location.restrictions;
    if (location.availabilityStatus !== undefined) data.availability_status = location.availabilityStatus;
    if (location.otherRestrictions !== undefined) data.other_restrictions = location.otherRestrictions || null;
    if (location.description !== undefined) data.description = location.description || null;
    if (location.pricing !== undefined) data.pricing = location.pricing;

    const { website, facebook, instagram, privateContacts, privateEmail } = splitPublicLinksAndPrivateContacts(location);

    if (location.website !== undefined) data.website = website;
    if (location.facebook !== undefined || facebook) data.facebook = facebook;
    if (location.instagram !== undefined || instagram) data.instagram = instagram;

    const hasPrivateChanges =
        location.contacts !== undefined || location.email !== undefined || location.emails !== undefined;

    return {
        publicPayload: data,
        hasPrivateChanges,
        privateContacts,
        privateEmail,
    };
}

function toOptionalBoolean(val: unknown): boolean | undefined {
    if (val === true) return true;
    if (val === false) return false;
    return undefined;
}

function mapSupabasePublicLocationToLocation(data: any): Location {
    let facebook = data.facebook ? sanitizeUrl(data.facebook) || undefined : undefined;
    let instagram = data.instagram ? sanitizeUrl(data.instagram) || undefined : undefined;
    let website = data.website ? sanitizeUrl(data.website) || undefined : undefined;

    if (website) {
        const lowerWeb = website.toLowerCase();
        if (lowerWeb.includes('facebook.com') || lowerWeb.includes('fb.me') || lowerWeb.includes('fb.com')) {
            if (!facebook) facebook = website;
            website = undefined;
        } else if (lowerWeb.includes('instagram.com') || lowerWeb.includes('instagr.am')) {
            if (!instagram) instagram = website;
            website = undefined;
        }
    }

    return {
        id: data.id,
        name: data.name,
        region: data.region,
        province: data.province,
        commune: data.commune,
        address: data.address || undefined,
        // Recapiti personali SEMPRE vuoti nella proiezione pubblica
        contacts: [],
        email: undefined,
        emails: [],
        activities: Array.isArray(data.activities) ? data.activities : [],
        quickNote: data.quick_note || '',
        coordinates: (() => {
            const c = data.coordinates;
            if (!c) return undefined;
            let obj = c;
            if (typeof c === 'string') {
                try {
                    obj = JSON.parse(c);
                } catch {
                    return undefined;
                }
            }
            const lat = Number(obj?.lat);
            const lng = Number(obj?.lng);
            if (isNaN(lat) || isNaN(lng)) return undefined;
            return { lat, lng };
        })(),
        beds: data.beds ?? undefined,
        bedsMin: data.beds_min ?? undefined,
        bedsMax: data.beds_max ?? undefined,
        accantonamentoCapacity: data.accantonamento_capacity ?? undefined,
        bathrooms: data.bathrooms ?? undefined,
        hasTents: toOptionalBoolean(data.has_tents),
        hasRefectory: toOptionalBoolean(data.has_refectory),
        hasRoverService: toOptionalBoolean(data.has_rover_service),
        hasChurch: toOptionalBoolean(data.has_church),
        hasGreenSpace: toOptionalBoolean(data.has_green_space),
        hasEquippedKitchen: toOptionalBoolean(data.has_equipped_kitchen),
        hasPoles: toOptionalBoolean(data.has_poles),
        hasDisabledAccess: toOptionalBoolean(data.has_disabled_access),
        hasHeating: toOptionalBoolean(data.has_heating),
        hasWaterPoints: toOptionalBoolean(data.has_water_points),
        matchStatus: data.match_status === 'candidate' ? 'candidate' : (data.match_status === 'confirmed' ? 'confirmed' : undefined),
        candidateReasons: Array.isArray(data.candidate_reasons) ? data.candidate_reasons : undefined,
        truckDistance: data.truck_distance || '',
        hasPastures: Boolean(data.has_pastures),
        hasInsects: Boolean(data.has_insects),
        hasDiseases: Boolean(data.has_diseases),
        hasLittleShade: Boolean(data.has_little_shade),
        hasVeryBusyArea: Boolean(data.has_very_busy_area),
        otherAttention: data.other_attention || undefined,
        otherLogistics: data.other_logistics || undefined,
        roverServiceDescription: data.rover_service_description || undefined,
        restrictions: Array.isArray(data.restrictions) ? data.restrictions : [],
        otherRestrictions: data.other_restrictions || undefined,
        website,
        facebook,
        instagram,
        googleMapsLink: sanitizeUrl(data.google_maps_link) || undefined,
        description: data.description || undefined,
        pricing: data.pricing || undefined,
        lastUpdatedAt: data.last_updated_at,
        lastUpdatedBy: data.last_updated_by,
        availabilityStatus: data.availability_status || 'available',
        avgRating: Number(data.avg_rating) || 0,
        reviewsCount: data.reviews_count || 0,
        priceCategory: data.price_category || 0,
        viewsCount: Number(data.views_count ?? data.views ?? 0),
    };
}

// Keep old exports for compatibility
export const MOCK_USERS: User[] = [];
export const MOCK_LOCATIONS: Location[] = [];
