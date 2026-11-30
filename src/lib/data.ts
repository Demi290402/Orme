import { supabase } from './supabase';
import { Location, User, LocationReview, DEFAULT_NOTIFICATION_PREFERENCES } from '@/types';
import { createNotification, dispatchGroupNotification } from './notifications';
import { isOnline, getCachedData, setCachedData, enqueueOfflineWrite } from './offline';
import { findDuplicateLocation } from './duplicateDetection';

// =====================================================
// GRUPPI SCOUT (per registrazione con cascading dropdown)
// =====================================================

export interface GruppoScout {
    id: number;
    region: string;
    scoutZone: string;
    groupName: string;
    joinCode?: string;
}

export async function getGruppiScout(): Promise<GruppoScout[]> {
    const { data, error } = await supabase
        .from('gruppi_scout')
        .select('*')
        .order('region', { ascending: true })
        .order('scout_zone', { ascending: true })
        .order('group_name', { ascending: true });
    if (error) {
        console.error('Error fetching gruppi_scout:', error);
        return [];
    }
    return (data || []).map(g => ({
        id: g.id,
        region: g.region,
        scoutZone: g.scout_zone,
        groupName: g.group_name,
        joinCode: g.join_code,
    }));
}

export async function aggiungiGruppoScout(region: string, scoutZone: string, groupName: string): Promise<GruppoScout> {
    const { data, error } = await supabase
        .from('gruppi_scout')
        .insert({ region, scout_zone: scoutZone, group_name: groupName })
        .select()
        .single();
    if (error) {
        // If already exists (UNIQUE constraint), fetch it instead
        const existing = await supabase
            .from('gruppi_scout')
            .select('*')
            .eq('region', region)
            .eq('scout_zone', scoutZone)
            .eq('group_name', groupName)
            .single();
        if (existing.data) {
            return { id: existing.data.id, region: existing.data.region, scoutZone: existing.data.scout_zone, groupName: existing.data.group_name, joinCode: existing.data.join_code };
        }
        throw error;
    }
    return { id: data.id, region: data.region, scoutZone: data.scout_zone, groupName: data.group_name, joinCode: data.join_code };
}

// =====================================================
// USER MANAGEMENT
// =====================================================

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
    groupId: string; // numeric group id as string (e.g. "1", "2")
    formazione?: any[];
    hasNominaCapo?: boolean;
    joinCodeInput?: string;
    isGroupCreator?: boolean;
}): Promise<User | null> {
    try {
        // 1. Create auth user in Supabase Auth
        const { data: authData, error: authError } = await supabase.auth.signUp({
            email: userData.email,
            password: userData.password,
        });

        if (authError) throw authError;
        if (!authData.user) throw new Error('Failed to create user');

        // Determine initial membership status & valid PIN flag
        let membershipStatus = 'in_attesa';
        let groupRole = 'capo';
        let hasValidPin = false;

        if (userData.isGroupCreator) {
            membershipStatus = 'attivo';
            groupRole = 'capo_gruppo';
            hasValidPin = true;
        } else if (userData.joinCodeInput && userData.joinCodeInput.trim()) {
            const cleanPin = userData.joinCodeInput.trim().toUpperCase();
            try {
                let isValid = false;
                const { data: rpcValid } = await supabase.rpc('verify_group_pin', {
                    target_group_id: userData.groupId,
                    pin_input: cleanPin
                });
                isValid = !!rpcValid;

                if (!isValid && userData.groupName) {
                    const { data: rpcValidName } = await supabase.rpc('verify_group_pin', {
                        target_group_id: userData.groupName,
                        pin_input: cleanPin
                    });
                    isValid = !!rpcValidName;
                }

                if (!isValid) {
                    const { data: gData } = await supabase
                        .from('gruppi_scout')
                        .select('join_code')
                        .or(`id.eq.${userData.groupId},group_name.eq.${userData.groupName}`)
                        .maybeSingle();
                    if (gData?.join_code && gData.join_code.trim().toUpperCase() === cleanPin) {
                        isValid = true;
                    }
                }

                if (isValid) {
                    hasValidPin = true;
                    membershipStatus = 'attivo'; // ACCESSO DIRETTO ATTIVO CON CODICE
                }
            } catch (e) {
                console.warn('verify_group_pin check failed:', e);
            }
        }

        // 2. Create user profile in users table
        const { data: profileData, error: profileError } = await supabase
            .from('users')
            .insert({
                id: authData.user.id,
                email: userData.email,
                first_name: userData.firstName,
                last_name: userData.lastName,
                nickname: userData.nickname || '',
                profile_picture: userData.profilePicture,
                cover_image: userData.coverImage,
                scout_code: userData.scoutCode,
                region: userData.region,
                scout_zone: userData.scoutZone,
                group_name: userData.groupName,
                group_id: userData.groupId,
                formazione: userData.formazione || [],
                has_nomina_capo: userData.hasNominaCapo || false,
                membership_status: membershipStatus,
                group_role: groupRole,
                has_valid_pin: hasValidPin,
                coca_approvals: [],
            })
            .select()
            .single();

        if (profileError) throw profileError;

        // Notifica il gruppo per la nuova richiesta o il nuovo ingresso (secondo le preferenze dei membri)
        if (userData.groupId) {
            if (membershipStatus === 'attivo' && !userData.isGroupCreator) {
                dispatchGroupNotification({
                    groupId: userData.groupId,
                    groupName: userData.groupName,
                    category: 'richiesta_accesso',
                    type: 'nuovo_capo',
                    title: `⚜️ Nuovo capo in CoCa — ${userData.firstName} ${userData.lastName}`,
                    body: `${userData.firstName} ${userData.lastName}${userData.nickname ? ` (${userData.nickname})` : ''} è entrato nella Comunità Capi con codice di accesso.`,
                    data: { userId: authData.user.id },
                    actionUrl: 'https://orme.pages.dev/verbali/membri',
                    actionLabel: 'Visualizza Membri CoCa'
                }).catch(console.error);
            } else if (membershipStatus === 'in_attesa') {
                dispatchGroupNotification({
                    groupId: userData.groupId,
                    groupName: userData.groupName,
                    category: 'richiesta_accesso',
                    type: 'richiesta_accesso',
                    title: `🔔 Nuova richiesta di accesso — ${userData.firstName} ${userData.lastName}`,
                    body: `Il capo ${userData.firstName} ${userData.lastName}${userData.nickname ? ` (${userData.nickname})` : ''} ha richiesto l'accesso alla Comunità Capi del ${userData.groupName || ''}. Servono 2 approvazioni da parte dei capi censiti.`,
                    data: { userId: authData.user.id },
                    actionUrl: 'https://orme.pages.dev/verbali/membri?tab=sicurezza',
                    actionLabel: 'Esamina e Vota la Richiesta'
                }).catch(console.error);
            }
        }

        return mapSupabaseUserToUser(profileData);
    } catch (error) {
        console.error('Registration error:', error);
        if (error instanceof Error) {
            throw new Error(error.message);
        }
        throw new Error('Errore durante la registrazione');
    }
}

export async function loginUser(email: string, password: string): Promise<User | null> {
    try {
        const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password,
        });

        if (error) throw error;
        if (!data.user) return null;

        // Get user profile
        const { data: profileData, error: profileError } = await supabase
            .from('users')
            .select('*')
            .eq('id', data.user.id)
            .single();

        if (profileError) throw profileError;

        if (profileData) {
            setCachedData('currentUser', profileData);
        }

        return mapSupabaseUserToUser(profileData);
    } catch (error) {
        console.error('Login error:', error);
        return null;
    }
}

// In-memory cache and in-flight promise for current user to avoid duplicate calls & lock deadlocks
let memoryCurrentUser: { user: User; timestamp: number } | null = null;
let inFlightCurrentUserPromise: Promise<User> | null = null;
const CURRENT_USER_TTL_MS = 20 * 1000; // 20 secondi di cache in memoria per navigazione immediata

export function invalidateCurrentUserCache(): void {
    memoryCurrentUser = null;
    inFlightCurrentUserPromise = null;
    try {
        localStorage.removeItem('cache_currentUser');
    } catch (e) {}
}

export function getCachedCurrentUser(): User | null {
    if (memoryCurrentUser) {
        return memoryCurrentUser.user;
    }
    const cached = getCachedData<any>('currentUser');
    if (cached) {
        return mapSupabaseUserToUser(cached);
    }
    return null;
}

/**
 * Ensures a fresh Supabase auth session. Automatically refreshes access tokens
 * if expired or expiring soon, avoiding silent RLS failures on inactive devices (e.g. tablets).
 */
export async function ensureFreshAuthSession(force = false): Promise<{ valid: boolean; user: any | null; isExpired: boolean }> {
    if (!isOnline()) {
        const cached = getCachedCurrentUser();
        return { valid: !!cached, user: null, isExpired: false };
    }

    try {
        const { data: sessionData } = await supabase.auth.getSession();
        let session = sessionData?.session;

        // Check if token is expired or expiring in under 60 seconds
        const isExpiringSoon = session?.expires_at ? (session.expires_at * 1000 < Date.now() + 60000) : false;

        if (force || !session || isExpiringSoon) {
            try {
                const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
                if (!refreshErr && refreshData?.session) {
                    session = refreshData.session;
                } else if (refreshErr) {
                    console.warn('ensureFreshAuthSession: refreshSession returned error:', refreshErr.message);
                }
            } catch (refErr) {
                console.warn('ensureFreshAuthSession: exception during refreshSession:', refErr);
            }
        }

        if (session?.user) {
            return { valid: true, user: session.user, isExpired: false };
        }

        // Direct getUser fallback check
        try {
            const { data: userData, error: userErr } = await supabase.auth.getUser();
            if (!userErr && userData?.user) {
                return { valid: true, user: userData.user, isExpired: false };
            }
        } catch {
            // ignore
        }

        const hasCached = !!getCachedData('currentUser');
        return { valid: false, user: null, isExpired: hasCached };
    } catch (e) {
        console.warn('ensureFreshAuthSession error:', e);
        const hasCached = !!getCachedData('currentUser');
        return { valid: false, user: null, isExpired: hasCached };
    }
}

/**
 * Checks the full auth session status.
 * If user has a local cached profile but Supabase auth token is completely dead and unrefreshable,
 * flags isExpired = true to prevent "zombie" logged-in states.
 */
export async function checkAuthSession(): Promise<{
    isAuthenticated: boolean;
    isExpired: boolean;
    isOffline: boolean;
    user: User | null;
}> {
    if (!isOnline()) {
        const cached = getCachedCurrentUser();
        return {
            isAuthenticated: !!cached,
            isExpired: false,
            isOffline: true,
            user: cached
        };
    }

    const { valid, user, isExpired } = await ensureFreshAuthSession();

    if (valid && user) {
        try {
            const currentUser = await getUser(undefined, false);
            return {
                isAuthenticated: true,
                isExpired: false,
                isOffline: false,
                user: currentUser
            };
        } catch {
            return {
                isAuthenticated: true,
                isExpired: false,
                isOffline: false,
                user: getCachedCurrentUser()
            };
        }
    }

    return {
        isAuthenticated: false,
        isExpired,
        isOffline: false,
        user: getCachedCurrentUser()
    };
}

/**
 * Forcefully refreshes the session token and reloads the current user profile,
 * bypassing both in-memory and local caches.
 */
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
        } catch (e) {
            console.error('refreshSessionAndUser: error loading user after refresh:', e);
            return { success: false, isExpired: false, user: getCachedCurrentUser() };
        }
    }

    return { success: false, isExpired, user: getCachedCurrentUser() };
}

export async function logoutUser() {
    invalidateCurrentUserCache();
    await supabase.auth.signOut();
}

export async function deleteUserProfile(): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Nessun utente autenticato');

    // Delete from users table first (auth record stays, no admin API)
    const { error } = await supabase
        .from('users')
        .delete()
        .eq('id', user.id);
    if (error) throw error;

    // Sign out
    invalidateCurrentUserCache();
    await supabase.auth.signOut();
}

export async function getUser(id?: string, forceRefresh = false): Promise<User> {
    try {
        if (id) {
            if (!isOnline()) {
                const cachedUsers = getCachedData<any[]>('users') || [];
                const found = cachedUsers.find(u => u.id === id);
                if (found) return mapSupabaseUserToUser(found);
                return { id, firstName: 'Utente', lastName: 'Offline', nickname: 'Offline', email: '', password: '', points: 0, level: 1, badges: [], locationsAdded: 0, contributionsApproved: 0, validationsGiven: 0, rsLocationsAdded: 0, pricingInfoAdded: 0, coordinateInfoAdded: 0, websiteInfoAdded: 0, verbaliRead: 0, locationsSearched: 0, eventiAggiunti: 0, searchesLC: 0, searchesEG: 0, searchesRS: 0, searchesCoCa: 0, searchesGruppo: 0, verbaliReadIds: [], storicoItemsAdded: 0, reviewsAdded: 0, formazione: [], hasNominaCapo: false };
            }
            // Get specific user by ID
            const { data, error } = await supabase
                .from('users')
                .select('*')
                .eq('id', id)
                .single();

            if (error) throw error;
            return mapSupabaseUserToUser(data);
        }

        if (forceRefresh) {
            memoryCurrentUser = null;
            inFlightCurrentUserPromise = null;
        }

        // Return immediately if in-memory cache is fresh and not forcing refresh
        if (!forceRefresh && memoryCurrentUser && (Date.now() - memoryCurrentUser.timestamp < CURRENT_USER_TTL_MS)) {
            return memoryCurrentUser.user;
        }

        // Return in-flight promise if one is already running to deduplicate concurrent calls
        if (inFlightCurrentUserPromise) {
            return inFlightCurrentUserPromise;
        }

        inFlightCurrentUserPromise = (async () => {
            try {
                // If offline, return cached user
                if (!isOnline()) {
                    const cached = getCachedData<any>('currentUser');
                    if (cached) {
                        const mapped = mapSupabaseUserToUser(cached);
                        memoryCurrentUser = { user: mapped, timestamp: Date.now() };
                        return mapped;
                    }
                    throw new Error('No user logged in (offline)');
                }

                // Ensure fresh session and obtain authenticated user
                const sessionCheck = await ensureFreshAuthSession(forceRefresh);
                let authUser: any = sessionCheck.user;

                if (!authUser) {
                    // Race auth.getUser against a 3.5s timeout; fallback to auth.getSession() if it hangs or fails
                    const authPromise = supabase.auth.getUser();
                    const timeoutPromise = new Promise<any>((_, reject) =>
                        setTimeout(() => reject(new Error('supabase.auth.getUser timed out')), 3500)
                    );

                    try {
                        const res = await Promise.race([authPromise, timeoutPromise]);
                        authUser = res?.data?.user;
                    } catch (authErr) {
                        console.warn('supabase.auth.getUser slow or timed out, trying auth.getSession():', authErr);
                        try {
                            const { data: sessionData } = await supabase.auth.getSession();
                            authUser = sessionData?.session?.user;
                        } catch (sessionErr) {
                            console.warn('supabase.auth.getSession also failed:', sessionErr);
                        }
                    }
                }

                if (!authUser) {
                    // Try one last explicit refreshSession
                    try {
                        const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
                        if (!refreshErr && refreshData?.session?.user) {
                            authUser = refreshData.session.user;
                        }
                    } catch (e) {
                        console.warn('Final refreshSession attempt failed:', e);
                    }
                }

                if (!authUser) {
                    const cached = getCachedData<any>('currentUser');
                    if (cached) {
                        const mapped = mapSupabaseUserToUser(cached);
                        memoryCurrentUser = { user: mapped, timestamp: Date.now() };
                        return mapped;
                    }
                    throw new Error('No user logged in');
                }

                // Query profile with a 4s timeout
                const profilePromise = supabase
                    .from('users')
                    .select('*')
                    .eq('id', authUser.id)
                    .single();
                const profileTimeout = new Promise<any>((_, reject) =>
                    setTimeout(() => reject(new Error('users table query timed out')), 4000)
                );

                let profileData: any = null;
                try {
                    const { data, error } = await Promise.race([profilePromise, profileTimeout]);
                    if (error) throw error;
                    profileData = data;
                } catch (profErr) {
                    console.warn('getUser: profile query error, fallback to cached profile:', profErr);
                    const cached = getCachedData<any>('currentUser');
                    if (cached && (cached.id === authUser.id || cached.email === authUser.email)) {
                        const mapped = mapSupabaseUserToUser(cached);
                        memoryCurrentUser = { user: mapped, timestamp: Date.now() };
                        return mapped;
                    }
                    throw profErr;
                }

                // Auto-heal missing group_id if user has group_name
                if (!profileData.group_id && profileData.group_name) {
                    try {
                        const gruppo = await aggiungiGruppoScout(profileData.region || '', profileData.scout_zone || '', profileData.group_name);
                        if (gruppo && gruppo.id) {
                            profileData.group_id = String(gruppo.id);
                            supabase.from('users').update({ group_id: String(gruppo.id) }).eq('id', profileData.id).then(() => {}, (err) => console.warn(err));
                        }
                    } catch (e) {
                        console.warn('Could not auto-resolve group_id in getUser:', e);
                    }
                }

                setCachedData('currentUser', profileData);
                const mappedUser = mapSupabaseUserToUser(profileData);
                memoryCurrentUser = { user: mappedUser, timestamp: Date.now() };
                return mappedUser;
            } finally {
                inFlightCurrentUserPromise = null;
            }
        })();

        return inFlightCurrentUserPromise;
    } catch (error) {
        const cached = getCachedData<any>('currentUser');
        if (cached) {
            const mapped = mapSupabaseUserToUser(cached);
            memoryCurrentUser = { user: mapped, timestamp: Date.now() };
            return mapped;
        }
        throw new Error('No user logged in');
    }
}

// In-memory caches to protect Supabase Free Tier egress
let memoryUsersCache: { data: User[]; timestamp: number } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minuti di validità in memoria

export function invalidateUsersCache(): void {
    memoryUsersCache = null;
}

export async function getAllUsers(forceRefresh = false): Promise<User[]> {
    const cacheKey = 'users';
    if (!isOnline()) {
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabaseUserToUser);
        return [];
    }

    if (!forceRefresh && memoryUsersCache && (Date.now() - memoryUsersCache.timestamp < CACHE_TTL_MS)) {
        return memoryUsersCache.data;
    }

    try {
        const currentUser = await getUser();

        // 1. Prova prima la funzione SECURITY DEFINER RPC get_group_coca_users
        // Questo scavalca qualsiasi restrizione RLS lato client
        try {
            const { data: rpcUsers, error: rpcErr } = await supabase.rpc('get_group_coca_users');
            if (!rpcErr && rpcUsers && Array.isArray(rpcUsers) && rpcUsers.length > 0) {
                setCachedData(cacheKey, rpcUsers);
                const mapped = rpcUsers.map(mapSupabaseUserToUser);
                memoryUsersCache = { data: mapped, timestamp: Date.now() };
                return mapped;
            }
        } catch (e) {
            console.warn('RPC get_group_coca_users non disponibile o fallito, procedo con query diretta:', e);
        }

        // 2. Fallback su query diretta con OR su group_id e group_name
        let query = supabase.from('users').select('*');
        if (currentUser.groupId && currentUser.groupName) {
            query = query.or(`group_id.eq.${currentUser.groupId},group_name.eq.${currentUser.groupName},group_id.eq.${currentUser.groupName}`);
        } else if (currentUser.groupId) {
            query = query.eq('group_id', currentUser.groupId);
        } else if (currentUser.groupName) {
            query = query.eq('group_name', currentUser.groupName);
        }

        const { data, error } = await query.order('points', { ascending: false });

        if (error) throw error;
        setCachedData(cacheKey, data);
        const mapped = data.map(mapSupabaseUserToUser);
        memoryUsersCache = { data: mapped, timestamp: Date.now() };
        return mapped;
    } catch (error) {
        console.error('Error fetching users:', error);
        if (memoryUsersCache) return memoryUsersCache.data;
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabaseUserToUser);
        return [];
    }
}

// =====================================================
// CO.CA. GOVERNANCE & PRIVACY MANAGEMENT
// =====================================================

export async function submitGroupPin(pin: string): Promise<{ success: boolean; message?: string; membership_status?: string; approvals_count?: number; required_count?: number }> {
    const cleanPin = pin.trim().toUpperCase();

    // 1. Prova RPC submit_my_group_pin
    try {
        const { data, error } = await supabase.rpc('submit_my_group_pin', { pin_input: cleanPin });
        if (!error && data) {
            if (data.success) {
                localStorage.removeItem('cache_currentUser');
                await getUser();
            }
            return data;
        }
        if (error) {
            console.warn('RPC submit_my_group_pin error, provo fallback diretto:', error);
        }
    } catch (e) {
        console.warn('RPC submit_my_group_pin error, provo fallback diretto:', e);
    }

    // 2. Fallback diretto: verifica join_code su gruppi_scout
    try {
        const currentUser = await getUser();
        let isValid = false;

        if (currentUser.groupId && !isNaN(Number(currentUser.groupId))) {
            const { data: gData } = await supabase
                .from('gruppi_scout')
                .select('join_code')
                .eq('id', Number(currentUser.groupId))
                .maybeSingle();
            if (gData?.join_code && gData.join_code.trim().toUpperCase() === cleanPin) {
                isValid = true;
            }
        }

        if (!isValid && currentUser.groupName) {
            const { data: gData } = await supabase
                .from('gruppi_scout')
                .select('join_code')
                .eq('group_name', currentUser.groupName)
                .maybeSingle();
            if (gData?.join_code && gData.join_code.trim().toUpperCase() === cleanPin) {
                isValid = true;
            }
        }

        if (!isValid) {
            return { success: false, message: 'Codice di accesso non corretto per questo gruppo' };
        }

        // Codice valido: sblocca subito come 'attivo'
        const { error: updErr } = await supabase
            .from('users')
            .update({
                has_valid_pin: true,
                membership_status: 'attivo'
            })
            .eq('id', currentUser.id);

        if (updErr) throw updErr;

        localStorage.removeItem('cache_currentUser');
        await getUser();

        return {
            success: true,
            membership_status: 'attivo'
        };
    } catch (err: any) {
        throw new Error(err.message || 'Errore durante la convalida del PIN');
    }
}

export async function voteApproveMember(targetUserId: string): Promise<{ success: boolean; message?: string; membership_status?: string; approvals_count?: number; required_count?: number }> {
    // 1. Prova RPC vote_approve_member
    try {
        const { data, error } = await supabase.rpc('vote_approve_member', { target_user_id: targetUserId });
        if (!error && data) {
            return data;
        }
        if (error) {
            console.warn('RPC vote_approve_member error, provo fallback diretto:', error);
        }
    } catch (e) {
        console.warn('RPC vote_approve_member fallito, provo fallback diretto:', e);
    }

    // 2. Fallback diretto con soglia fissa a 2 voti
    const currentUser = await getUser();
    const { data: targetUser, error: tErr } = await supabase
        .from('users')
        .select('*')
        .eq('id', targetUserId)
        .single();

    if (tErr || !targetUser) throw new Error('Utente da approvare non trovato');

    const approvals: string[] = targetUser.coca_approvals || [];
    if (!approvals.includes(currentUser.id)) {
        approvals.push(currentUser.id);
    }

    // Conta membri attivi del gruppo per determinare se serve 1 o 2 voti
    let activeCount = 2;
    try {
        const { data: activeUsers } = await supabase
            .from('users')
            .select('id')
            .or(`group_id.eq.${targetUser.group_id},group_name.eq.${targetUser.group_name}`)
            .eq('membership_status', 'attivo');
        if (activeUsers && activeUsers.length > 0) {
            activeCount = activeUsers.length;
        }
    } catch (e) {
        console.warn('Could not count active users:', e);
    }

    // Soglia: esattamente 2 approvazioni (o 1 se c'è solo 1 membro attivo nel gruppo)
    const requiredCount = Math.min(2, Math.max(1, activeCount));
    const newStatus = approvals.length >= requiredCount ? 'attivo' : 'in_attesa';

    const { error: uErr } = await supabase
        .from('users')
        .update({
            coca_approvals: approvals,
            membership_status: newStatus
        })
        .eq('id', targetUserId);

    if (uErr) throw uErr;

    if (newStatus === 'attivo') {
        createNotification(
            targetUserId,
            targetUser.group_id || currentUser.groupId || '',
            'generic',
            '🎉 Accesso Approvato!',
            'La tua richiesta di accesso alla Comunità Capi è stata approvata. Ora puoi visualizzare i verbali e tutti i dati del gruppo.'
        ).catch(console.error);
    }

    invalidateUsersCache();
    return {
        success: true,
        membership_status: newStatus,
        approvals_count: approvals.length,
        required_count: requiredCount
    };
}

export async function concludeMemberService(targetUserId: string): Promise<{ success: boolean; message?: string }> {
    try {
        const { data, error } = await supabase.rpc('conclude_member_service', { target_user_id: targetUserId });
        if (!error && data) {
            invalidateUsersCache();
            return data;
        }
        if (error) {
            console.warn('RPC conclude_member_service error, provo fallback diretto:', error);
        }
    } catch (e) {
        console.warn('RPC conclude_member_service error, fallback diretto:', e);
    }

    // Fallback diretto
    const { error } = await supabase
        .from('users')
        .update({ membership_status: 'uscito' })
        .eq('id', targetUserId);

    if (error) throw error;
    invalidateUsersCache();
    return { success: true, message: 'Servizio concluso / richiesta rifiutata con successo' };
}

export async function regenerateGroupPin(groupId: string): Promise<string> {
    const { data, error } = await supabase.rpc('regenerate_group_pin', { target_group_id: String(groupId) });
    if (error) throw error;
    return data.pin;
}

export async function getGroupPin(groupId?: string | null, groupName?: string, scoutZone?: string, region?: string): Promise<string | null> {
    if (!groupId && !groupName) return null;

    if (groupId && !isNaN(Number(groupId))) {
        const { data, error } = await supabase
            .from('gruppi_scout')
            .select('join_code')
            .eq('id', Number(groupId))
            .maybeSingle();
        if (!error && data?.join_code) return data.join_code;
    }

    if (groupName) {
        let query = supabase.from('gruppi_scout').select('join_code').eq('group_name', groupName);
        if (scoutZone) query = query.eq('scout_zone', scoutZone);
        if (region) query = query.eq('region', region);
        const { data } = await query.maybeSingle();
        if (data?.join_code) return data.join_code;
    }

    return null;
}

export async function toggleCapoGruppoRole(targetUserId: string, isCapoGruppo: boolean): Promise<void> {
    const { error } = await supabase
        .from('users')
        .update({ group_role: isCapoGruppo ? 'capo_gruppo' : 'capo' })
        .eq('id', targetUserId);
    if (error) throw error;
}

export async function transferUserGroup(params: {
    region: string;
    scoutZone: string;
    groupName: string;
    groupId: string;
    joinCodeInput?: string;
}): Promise<User> {
    const currentUser = await getUser();
    let hasValidPin = false;

    if (params.joinCodeInput && params.joinCodeInput.trim()) {
        const cleanPin = params.joinCodeInput.trim().toUpperCase();
        try {
            // Verifica RPC per ID
            const { data: isValidId } = await supabase.rpc('verify_group_pin', {
                target_group_id: params.groupId,
                pin_input: cleanPin
            });
            hasValidPin = !!isValidId;

            // Verifica RPC per Nome Gruppo
            if (!hasValidPin && params.groupName) {
                const { data: isValidName } = await supabase.rpc('verify_group_pin', {
                    target_group_id: params.groupName,
                    pin_input: cleanPin
                });
                hasValidPin = !!isValidName;
            }

            // Fallback diretto su tabella gruppi_scout
            if (!hasValidPin) {
                let query = supabase.from('gruppi_scout').select('join_code');
                if (params.groupId && !isNaN(Number(params.groupId))) {
                    query = query.or(`id.eq.${params.groupId},group_name.eq.${params.groupName}`);
                } else {
                    query = query.eq('group_name', params.groupName);
                }
                const { data: gData } = await query.maybeSingle();
                if (gData?.join_code && gData.join_code.trim().toUpperCase() === cleanPin) {
                    hasValidPin = true;
                }
            }
        } catch (e) {
            console.warn('verify_group_pin check failed in transferUserGroup:', e);
        }
    }

    // Con codice valido: direttamente 'attivo'; senza codice: 'in_attesa' con 2 voti necessari
    const newStatus = hasValidPin ? 'attivo' : 'in_attesa';

    // Determina se il gruppo selezionato è lo stesso della Comunità Capi precedente
    const prevGroupId = currentUser.groupId ? String(currentUser.groupId).trim() : '';
    const prevGroupName = currentUser.groupName ? currentUser.groupName.trim().toLowerCase() : '';
    const newGroupId = params.groupId ? String(params.groupId).trim() : '';
    const newGroupName = params.groupName ? params.groupName.trim().toLowerCase() : '';

    const isSameGroup = Boolean(
        (prevGroupId && newGroupId && prevGroupId === newGroupId) ||
        (prevGroupName && newGroupName && prevGroupName === newGroupName)
    );

    // Mappa storico punti per Comunità Capi
    const groupPointsMap: Record<string, number> = { ...(currentUser.groupPoints || {}) };

    // Salva i punti correnti per il gruppo che sta lasciando (se ne aveva uno)
    const oldKey = prevGroupId || prevGroupName;
    if (oldKey) {
        groupPointsMap[oldKey] = currentUser.points || 0;
    }

    // Regola:
    // Se rientra nella stessa Comunità Capi -> ritrova i suoi punti
    // Se si iscrive a un'altra Comunità Capi -> riparte da 0 (o ritrova i punti che aveva già in quella specifica CoCa se c'era già stato)
    const newKey = newGroupId || newGroupName;
    let targetPoints = currentUser.points || 0;

    if (!isSameGroup) {
        targetPoints = groupPointsMap[newKey] ?? 0;
        if (newKey) {
            groupPointsMap[newKey] = targetPoints;
        }
    } else if (newKey && groupPointsMap[newKey] !== undefined) {
        targetPoints = Math.max(targetPoints, groupPointsMap[newKey]);
    }

    const updateData: any = {
        region: params.region,
        scout_zone: params.scoutZone,
        group_name: params.groupName,
        group_id: params.groupId,
        membership_status: newStatus,
        group_role: 'capo',
        has_valid_pin: hasValidPin,
        coca_approvals: [],
        points: targetPoints,
    };

    let data: any = null;
    let error: any = null;

    try {
        const res = await supabase
            .from('users')
            .update({ ...updateData, group_points: groupPointsMap })
            .eq('id', currentUser.id)
            .select()
            .single();
        data = res.data;
        error = res.error;
    } catch (e) {
        error = e;
    }

    // Fallback se la colonna group_points non esiste ancora sul database Supabase
    if (error && (String(error.message || '').includes('group_points') || (error as any).code === 'PGRST204')) {
        const fallbackRes = await supabase
            .from('users')
            .update(updateData)
            .eq('id', currentUser.id)
            .select()
            .single();
        data = fallbackRes.data;
        error = fallbackRes.error;
    }

    if (error) throw error;

    // Notifica il nuovo gruppo secondo le preferenze dei membri
    if (params.groupId) {
        if (newStatus === 'attivo') {
            dispatchGroupNotification({
                groupId: params.groupId,
                groupName: params.groupName,
                category: 'richiesta_accesso',
                type: 'nuovo_capo',
                title: `⚜️ Nuovo capo in CoCa — ${currentUser.firstName} ${currentUser.lastName}`,
                body: `${currentUser.firstName} ${currentUser.lastName}${currentUser.nickname ? ` (${currentUser.nickname})` : ''} è entrato nella tua Comunità Capi con codice di accesso.`,
                data: { userId: currentUser.id },
                actionUrl: 'https://orme.pages.dev/verbali/membri',
                actionLabel: 'Visualizza Membri CoCa'
            }).catch(console.error);
        } else {
            dispatchGroupNotification({
                groupId: params.groupId,
                groupName: params.groupName,
                category: 'richiesta_accesso',
                type: 'richiesta_accesso',
                title: `🔔 Nuova richiesta di accesso CoCa — ${currentUser.firstName} ${currentUser.lastName}`,
                body: `Il capo ${currentUser.firstName} ${currentUser.lastName}${currentUser.nickname ? ` (${currentUser.nickname})` : ''} desidera entrare a far parte della Comunità Capi del ${params.groupName || ''}. Servono 2 approvazioni da parte dei capi censiti per convalidare l'accesso.`,
                data: { userId: currentUser.id },
                actionUrl: 'https://orme.pages.dev/verbali/membri?tab=sicurezza',
                actionLabel: 'Esamina e Vota la Richiesta'
            }).catch(console.error);
        }
    }

    localStorage.removeItem('cache_currentUser');
    setCachedData('currentUser', data);
    return mapSupabaseUserToUser(data);
}

export async function updateUser(user: User): Promise<User> {
    let resolvedGroupId = user.groupId ? String(user.groupId).trim() : '';
    if (!resolvedGroupId && user.groupName) {
        try {
            const gruppo = await aggiungiGruppoScout(user.region || '', user.scoutZone || '', user.groupName);
            if (gruppo && gruppo.id) {
                resolvedGroupId = String(gruppo.id);
                user.groupId = resolvedGroupId;
            }
        } catch (e) {
            console.warn('Could not auto-resolve group_id on updateUser:', e);
        }
    }

    const updateData = {
        first_name: user.firstName,
        last_name: user.lastName,
        nickname: user.nickname,
        profile_picture: user.profilePicture,
        cover_image: user.coverImage,
        scout_code: user.scoutCode,
        email: user.email,
        region: user.region,
        scout_zone: user.scoutZone,
        group_name: user.groupName,
        group_id: resolvedGroupId || user.groupId,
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
        has_nomina_capo: user.hasNominaCapo || false,
        membership_status: user.membershipStatus || 'attivo',
        group_role: user.groupRole || 'capo',
        has_valid_pin: user.hasValidPin || false,
        coca_approvals: user.cocaApprovals || [],
        notification_preferences: user.notificationPreferences,
        notification_tone: user.notificationTone,
    };

    const currentGroupKey = resolvedGroupId || user.groupId || user.groupName || '';
    const updatedGroupPoints = { ...(user.groupPoints || {}) };
    if (currentGroupKey && user.points !== undefined) {
        updatedGroupPoints[currentGroupKey] = user.points;
    }

    if (!isOnline()) {
        enqueueOfflineWrite('update', 'users', { ...updateData, group_points: updatedGroupPoints }, { id: user.id });
        const cached = getCachedData<any>('currentUser');
        if (cached && cached.id === user.id) {
            setCachedData('currentUser', { ...cached, ...updateData, groupPoints: updatedGroupPoints });
        }
        return user;
    }
    try {
        let payload: any = { ...updateData, group_points: updatedGroupPoints };
        let { data, error } = await supabase
            .from('users')
            .update(payload)
            .eq('id', user.id)
            .select()
            .single();

        if (error) {
            // Strip any missing columns dynamically and retry
            const colsToClean = ['group_points', 'notification_preferences', 'notification_tone'];
            for (const col of colsToClean) {
                if (String(error.message || '').includes(col) || (error as any).code === 'PGRST204') {
                    delete payload[col];
                }
            }
            const fallbackRes = await supabase
                .from('users')
                .update(payload)
                .eq('id', user.id)
                .select()
                .single();
            data = fallbackRes.data;
            error = fallbackRes.error;
        }

        if (error) throw error;
        setCachedData('currentUser', data);
        invalidateUsersCache();
        return mapSupabaseUserToUser(data);
    } catch (error) {
        console.error('Error updating user:', error);
        throw error;
    }
}

// =====================================================
// LOCATION MANAGEMENT
// =====================================================

let memoryLocationsCache: { data: Location[]; timestamp: number } | null = null;

export function invalidateLocationsCache(): void {
    memoryLocationsCache = null;
}

export async function getLocations(forceRefresh = false): Promise<Location[]> {
    const cacheKey = 'locations';
    if (!isOnline()) {
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabaseLocationToLocation);
        return [];
    }

    if (!forceRefresh && memoryLocationsCache && (Date.now() - memoryLocationsCache.timestamp < CACHE_TTL_MS)) {
        return memoryLocationsCache.data;
    }

    try {
        const { data, error } = await supabase
            .from('locations')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;
        setCachedData(cacheKey, data);
        const mapped = data.map(mapSupabaseLocationToLocation);
        memoryLocationsCache = { data: mapped, timestamp: Date.now() };
        return mapped;
    } catch (error) {
        console.error('Error fetching locations:', error);
        if (memoryLocationsCache) return memoryLocationsCache.data;
        const cached = getCachedData<any[]>(cacheKey);
        if (cached) return cached.map(mapSupabaseLocationToLocation);
        return [];
    }
}

export async function getLocation(id: string): Promise<Location | null> {
    try {
        const { data, error } = await supabase
            .from('locations')
            .select('*')
            .eq('id', id)
            .single();

        if (error) throw error;
        return mapSupabaseLocationToLocation(data);
    } catch (error) {
        console.error(`Error fetching location with ID ${id}:`, error);
        return null;
    }
}

export async function addLocation(location: Omit<Location, 'id' | 'lastUpdatedAt' | 'lastUpdatedBy'>) {
    try {
        const currentUser = await getUser();
        
        // Controllo anti-duplicati intelligente multi-fattore (GPS, telefoni, email, toponomastica)
        const existingLocations = await getLocations();
        const dupResult = findDuplicateLocation(location as any, existingLocations);
        if (dupResult.bestMatch && dupResult.bestMatch.confidence === 'critical') {
            const reasonsText = dupResult.bestMatch.reasons.map(r => r.message).join('. ');
            throw new Error(`Questa struttura risulta già registrata su Orme ("${dupResult.bestMatch.location.name}" a ${dupResult.bestMatch.location.commune}): ${reasonsText}. Aggiorna la scheda esistente invece di creare un duplicato.`);
        }

        const locationId = crypto.randomUUID();

        // Separazione sito web e canali social (Facebook, Instagram)
        let cleanWebsite = location.website?.trim() || '';
        let cleanFacebook = (location as any).facebook?.trim() || '';
        let cleanInstagram = (location as any).instagram?.trim() || '';

        // Se nel campo sito web è stato incollato un link social, lo spostiamo nel relativo campo
        if (cleanWebsite) {
            const lowerWeb = cleanWebsite.toLowerCase();
            if (lowerWeb.includes('facebook.com') || lowerWeb.includes('fb.me') || lowerWeb.includes('fb.com')) {
                if (!cleanFacebook) cleanFacebook = cleanWebsite;
                cleanWebsite = '';
            } else if (lowerWeb.includes('instagram.com') || lowerWeb.includes('instagr.am')) {
                if (!cleanInstagram) cleanInstagram = cleanWebsite;
                cleanWebsite = '';
            }
        }

        // Salva i social anche nella struttura JSONB contacts per piena compatibilità Supabase
        const contactsToInsert = Array.isArray(location.contacts) ? [...location.contacts] : [];
        if (cleanFacebook && !contactsToInsert.some(c => c.type === 'facebook')) {
            contactsToInsert.push({ name: 'Facebook', role: 'Social', value: cleanFacebook, type: 'facebook' });
        }
        if (cleanInstagram && !contactsToInsert.some(c => c.type === 'instagram')) {
            contactsToInsert.push({ name: 'Instagram', role: 'Social', value: cleanInstagram, type: 'instagram' });
        }

        const insertData = {
            id: locationId,
            name: location.name,
            region: location.region,
            province: location.province,
            commune: location.commune,
            address: location.address,
            google_maps_link: location.googleMapsLink,
            contacts: contactsToInsert,
            activities: location.activities,
            quick_note: location.quickNote,
            coordinates: location.coordinates,
            beds: location.beds,
            accantonamento_capacity: location.accantonamentoCapacity,
            bathrooms: location.bathrooms,
            has_tents: location.hasTents,
            has_refectory: location.hasRefectory,
            has_rover_service: location.hasRoverService,
            has_church: location.hasChurch,
            has_green_space: location.hasGreenSpace,
            has_equipped_kitchen: location.hasEquippedKitchen,
            has_poles: location.hasPoles,
            has_disabled_access: location.hasDisabledAccess,
            has_heating: location.hasHeating ?? false,
            has_water_points: location.hasWaterPoints ?? false,
            truck_distance: location.truckDistance || null,
            has_pastures: location.hasPastures,
            has_insects: location.hasInsects,
            has_diseases: location.hasDiseases,
            has_little_shade: location.hasLittleShade,
            has_very_busy_area: location.hasVeryBusyArea,
            other_attention: location.otherAttention,
            other_logistics: location.otherLogistics,
            rover_service_description: location.roverServiceDescription,
            restrictions: location.restrictions,
            availability_status: (location as any).availabilityStatus || 'available',
            other_restrictions: location.otherRestrictions,
            website: cleanWebsite,
            email: (location.emails && location.emails.length > 0)
                ? location.emails.map(e => e.trim()).filter(Boolean).join(', ')
                : (location.email || ''),
            description: location.description,
            pricing: location.pricing,
            views_count: 0,
            last_updated_by: currentUser.id,
            group_id: currentUser.groupId,
        };

        if (!isOnline()) {
            enqueueOfflineWrite('insert', 'locations', insertData);
            return mapSupabaseLocationToLocation({ ...insertData, created_at: new Date().toISOString() });
        }

        let currentInsertData: any = { ...insertData };
        let insertedData: any = null;
        let attempts = 0;

        while (attempts < 8) {
            attempts++;
            const { data, error } = await supabase
                .from('locations')
                .insert(currentInsertData)
                .select()
                .single();

            if (!error) {
                insertedData = data;
                break;
            }

            // Se Supabase non trova una colonna nel proprio schema cache
            const missingCol = error.message?.match(/Could not find the '([^']+)' column/i)?.[1]
                || error.details?.match(/column "([^"]+)" of relation "locations" does not exist/i)?.[1]
                || error.message?.match(/column "([^"]+)" of relation "locations" does not exist/i)?.[1];

            if (missingCol && currentInsertData[missingCol] !== undefined) {
                console.warn(`Colonna '${missingCol}' non ancora presente nella tabella locations di Supabase. Riprovo inserimento senza questa colonna.`);
                delete currentInsertData[missingCol];
            } else {
                throw error;
            }
        }

        // Calculate points based on information provided
        let pointsAwarded = 10; // Base points
        const hasCoordinates = location.coordinates && location.coordinates.lat && location.coordinates.lng;
        const hasPricing = location.pricing && (location.pricing.basePrice > 0 || location.pricing.description);
        const hasWebsite = cleanWebsite !== '';
        const hasSocials = Boolean(cleanFacebook !== '' || cleanInstagram !== '');
        const hasMapsLink = location.googleMapsLink && location.googleMapsLink.trim() !== '';
        const hasLocationInfo = hasCoordinates || (location.address && location.address.trim() !== '') || hasMapsLink;

        if (hasLocationInfo) pointsAwarded += 3;
        if (hasPricing) pointsAwarded += 5;
        if (hasWebsite) pointsAwarded += 2;
        if (hasSocials) pointsAwarded += 2; // +2 punti per canali social (Facebook, Instagram)

        // Update user stats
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

        // Invia notifica per nuovo luogo censito (In-app ed email secondo le preferenze dei membri, incluso chi lo aggiunge)
        if (currentUser.groupId) {
            const locId = (insertedData || currentInsertData).id;
            const author = currentUser.nickname || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || 'Un capo';
            const locName = location.name || 'Nuovo luogo';
            const locWhere = location.commune || location.region || 'Italia';
            dispatchGroupNotification({
                groupId: currentUser.groupId,
                groupName: currentUser.groupName,
                category: 'aggiornamento_luoghi',
                type: 'location_added',
                title: `📍 Nuovo luogo censito: ${locName}`,
                body: `${author} ha inserito il luogo "${locName}" in ${locWhere}.`,
                data: { locationId: locId },
                actionUrl: `https://orme.pages.dev/location/${locId}`,
                actionLabel: 'Visualizza Scheda Luogo'
            }).catch(e => console.error("Error creating location notification:", e));
        }

        invalidateLocationsCache();
        return mapSupabaseLocationToLocation(insertedData || { ...insertData, id: locationId });
    } catch (error) {
        console.error('Error adding location:', error);
        throw error;
    }
}

export async function updateLocation(id: string, location: Partial<Location>, detailsSummary: string): Promise<Location | null> {
    try {
        const currentUser = await getUser();
        const supabaseData = convertLocationToSupabaseFormat(location);

        if (!isOnline()) {
            enqueueOfflineWrite('update', 'locations', supabaseData, { id });
            
            // Log history offline
            const historyData = {
                location_id: id,
                user_id: currentUser.id,
                author_name: currentUser.nickname || currentUser.firstName,
                details: detailsSummary,
                created_at: new Date().toISOString()
            };
            enqueueOfflineWrite('insert', 'location_history', historyData);

            const cachedLocations = getCachedData<any[]>('locations') || [];
            const found = cachedLocations.find(l => l.id === id);
            return found ? mapSupabaseLocationToLocation({ ...found, ...supabaseData }) : null;
        }

        let updatePayload: any = {
            ...supabaseData,
            last_updated_at: new Date().toISOString(),
            last_updated_by: currentUser.id
        };
        let updatedData: any = null;
        let attempts = 0;

        while (attempts < 8) {
            attempts++;
            const { data, error } = await supabase
                .from('locations')
                .update(updatePayload)
                .eq('id', id)
                .select()
                .single();

            if (!error) {
                updatedData = data;
                break;
            }

            const missingCol = error.message?.match(/Could not find the '([^']+)' column/i)?.[1]
                || error.details?.match(/column "([^"]+)" of relation "locations" does not exist/i)?.[1]
                || error.message?.match(/column "([^"]+)" of relation "locations" does not exist/i)?.[1];

            if (missingCol && updatePayload[missingCol] !== undefined) {
                console.warn(`Colonna '${missingCol}' non ancora presente nella tabella locations di Supabase. Riprovo update senza questa colonna.`);
                delete updatePayload[missingCol];
            } else {
                throw error;
            }
        }

        // Log to history online
        const { error: historyErr } = await supabase
            .from('location_history')
            .insert({
                location_id: id,
                user_id: currentUser.id,
                author_name: currentUser.nickname || currentUser.firstName,
                details: detailsSummary
            });
        if (historyErr) console.error("Error saving history:", historyErr);

        // Invalidate cache
        invalidateLocationsCache();

        // Invia notifica per aggiornamento scheda luogo (In-app ed email secondo le preferenze dei membri, incluso chi lo modifica)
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
                actionUrl: `https://orme.pages.dev/location/${id}`,
                actionLabel: 'Visualizza Scheda Luogo'
            }).catch(e => console.error("Error creating location update notification:", e));
        }

        return mapSupabaseLocationToLocation(updatedData);
    } catch (error) {
        console.error('Error updating location:', error);
        throw error;
    }
}

export async function deleteLocation(id: string): Promise<boolean> {
    try {
        if (!isOnline()) {
            enqueueOfflineWrite('delete', 'locations', null, { id });
            return true;
        }
        const { error } = await supabase
            .from('locations')
            .delete()
            .eq('id', id);
        if (error) throw error;
        
        // Invalidate cache
        invalidateLocationsCache();
        
        return true;
    } catch (error) {
        console.error('Error deleting location:', error);
        return false;
    }
}

// =====================================================
// REVIEWS & RATINGS (LE ORME)
// =====================================================

export async function getReviews(locationId: string): Promise<LocationReview[]> {
    const { data, error } = await supabase
        .from('location_reviews')
        .select(`
            *,
            users (
                nickname,
                profile_picture
            )
        `)
        .eq('location_id', locationId)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('Error fetching reviews:', error);
        return [];
    }

    return (data || []).map(r => ({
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
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Devi essere autenticato per lasciare una recensione');

    const { error } = await supabase
        .from('location_reviews')
        .upsert({
            location_id: review.locationId,
            user_id: user.id,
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
        }, { onConflict: 'location_id,user_id' });

    if (error) throw error;
}

// =====================================================
// METADATA HELPERS
// =====================================================

export async function getRegions(): Promise<string[]> {
    const { data, error } = await supabase
        .from('users')
        .select('region')
        .not('region', 'is', null);
    if (error) return [];
    return [...new Set(data.map(d => d.region))].sort();
}

export async function getZones(region?: string): Promise<string[]> {
    let query = supabase.from('users').select('scout_zone').not('scout_zone', 'is', null);
    if (region) query = query.eq('region', region);
    const { data, error } = await query;
    if (error) return [];
    return [...new Set(data.map(d => d.scout_zone))].sort();
}

export async function getGroups(zone?: string): Promise<string[]> {
    let query = supabase.from('users').select('group_name').not('group_name', 'is', null);
    if (zone) query = query.eq('scout_zone', zone);
    const { data, error } = await query;
    if (error) return [];
    return [...new Set(data.map(d => d.group_name))].sort();
}

// =====================================================
// HELPER FUNCTIONS
// =====================================================

function mapSupabaseUserToUser(data: any): User {
    return {
        id: data.id,
        email: data.email,
        password: '', // Never expose password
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
        region: data.region,
        scoutZone: data.scout_zone,
        groupName: data.group_name,
        groupId: data.group_id,
        formazione: data.formazione || [],
        hasNominaCapo: data.has_nomina_capo || false,
        membershipStatus: data.membership_status || 'attivo',
        groupRole: data.group_role || 'capo',
        cocaApprovals: data.coca_approvals || [],
        hasValidPin: data.has_valid_pin || false,
        groupPoints: data.group_points || {},
        notificationPreferences: data.notification_preferences ? { ...DEFAULT_NOTIFICATION_PREFERENCES, ...data.notification_preferences } : DEFAULT_NOTIFICATION_PREFERENCES,
        notificationTone: data.notification_tone || 'default',
    };
}

export async function getLocationHistory(locationId: string): Promise<any[]> {
    const cacheKey = `location_history_${locationId}`;
    if (!isOnline()) {
        const cached = getCachedData<any[]>(cacheKey);
        return cached || [];
    }
    try {
        const { data, error } = await supabase
            .from('location_history')
            .select('*')
            .eq('location_id', locationId)
            .order('created_at', { ascending: false });

        if (error) throw error;
        setCachedData(cacheKey, data);
        return data;
    } catch (error) {
        console.error('Error fetching location history:', error);
        const cached = getCachedData<any[]>(cacheKey);
        return cached || [];
    }
}

export async function getAllLocationHistory(): Promise<any[]> {
    const cacheKey = 'all_location_history';
    if (!isOnline()) {
        const cached = getCachedData<any[]>(cacheKey);
        return cached || [];
    }
    try {
        const { data, error } = await supabase
            .from('location_history')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;
        setCachedData(cacheKey, data);
        return data;
    } catch (error) {
        console.error('Error fetching all location history:', error);
        const cached = getCachedData<any[]>(cacheKey);
        return cached || [];
    }
}

export async function getUserLocationViews(): Promise<Record<string, string>> {
    const cacheKey = 'user_location_views';
    if (!isOnline()) {
        const cached = getCachedData<Record<string, string>>(cacheKey);
        return cached || {};
    }
    try {
        const currentUser = await getUser();
        const { data, error } = await supabase
            .from('user_location_views')
            .select('location_id, last_viewed_at')
            .eq('user_id', currentUser.id);

        if (error) throw error;
        
        const viewsMap: Record<string, string> = {};
        data?.forEach((row: any) => {
            viewsMap[row.location_id] = row.last_viewed_at;
        });
        
        setCachedData(cacheKey, viewsMap);
        return viewsMap;
    } catch (error) {
        console.error('Error fetching user location views:', error);
        const cached = getCachedData<Record<string, string>>(cacheKey);
        return cached || {};
    }
}

export async function upsertLocationView(locationId: string): Promise<void> {
    try {
        const currentUser = await getUser();
        const nowStr = new Date().toISOString();
        
        // Cache update
        const cacheKey = 'user_location_views';
        const cached = getCachedData<Record<string, string>>(cacheKey) || {};
        cached[locationId] = nowStr;
        setCachedData(cacheKey, cached);

        if (!isOnline()) {
            enqueueOfflineWrite('upsert', 'user_location_views', {
                user_id: currentUser.id,
                location_id: locationId,
                last_viewed_at: nowStr
            }, { user_id: currentUser.id, location_id: locationId });
            return;
        }

        const { error } = await supabase
            .from('user_location_views')
            .upsert({
                user_id: currentUser.id,
                location_id: locationId,
                last_viewed_at: nowStr
            });

        if (error) throw error;
    } catch (error) {
        console.error('Error upserting location view:', error);
    }
}

/**
 * Registra una visita / visualizzazione univoca per una scheda luogo.
 * Incrementa il contatore SOLO se l'utente non ha mai visualizzato questo luogo in precedenza
 * (visualizzazione univoca per utente, persistente tra sessioni e dispositivi).
 */
export async function recordLocationVisit(locationId: string, isFirstTime?: boolean): Promise<number> {
    if (!locationId) return 0;

    // Recupera l'ID dell'utente corrente (se autenticato)
    let userId = 'guest';
    try {
        const currentUser = await getUser();
        if (currentUser?.id) userId = currentUser.id;
    } catch {
        // Utente non autenticato o offline
    }

    const uniqueStorageKey = `unique_location_view_${userId}_${locationId}`;
    const alreadyViewedInStorage = typeof localStorage !== 'undefined' && localStorage.getItem(uniqueStorageKey) === '1';

    // Recupera conteggio attuale dalla cache locale
    const cachedLocations = getCachedData<Location[]>('locations') || [];
    const locIndex = cachedLocations.findIndex(l => l.id === locationId);
    let currentViews = locIndex !== -1 ? (cachedLocations[locIndex].viewsCount || 0) : 0;

    // Controlla se la scheda è già presente nella mappa user_location_views dell'utente
    const userViewsMap = getCachedData<Record<string, string>>('user_location_views') || {};
    const alreadyInUserViews = Boolean(userViewsMap[locationId]);

    // Se l'utente ha già visualizzato la scheda in passato (o da parametro isFirstTime === false, o da localStorage, o da user_location_views)
    const isDefiniteDuplicate = isFirstTime === false || alreadyViewedInStorage || (userId !== 'guest' && alreadyInUserViews && isFirstTime !== true);

    if (isDefiniteDuplicate) {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(uniqueStorageKey, '1');
        }
        return currentViews;
    }

    // Segna la visita univoca in localStorage in modo permanente
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(uniqueStorageKey, '1');
    }

    // Incrementa subito in locale per reattività istantanea
    currentViews += 1;
    if (locIndex !== -1) {
        cachedLocations[locIndex].viewsCount = currentViews;
        setCachedData('locations', cachedLocations);
    }

    if (!isOnline()) {
        return currentViews;
    }

    try {
        // 1. Prova prima con la funzione RPC ottimizzata record_unique_location_view
        const { data: rpcCount, error: rpcError } = await supabase
            .rpc('record_unique_location_view', { 
                loc_id: locationId, 
                u_id: userId !== 'guest' ? userId : null 
            });

        if (!rpcError && typeof rpcCount === 'number') {
            if (locIndex !== -1) {
                cachedLocations[locIndex].viewsCount = rpcCount;
                setCachedData('locations', cachedLocations);
            }
            return rpcCount;
        }

        // 2. Se non presente, prova con increment_location_views (che nel nuovo schema esegue record_unique_location_view)
        const { data: legacyRpcCount, error: legacyRpcError } = await supabase
            .rpc('increment_location_views', { loc_id: locationId });

        if (!legacyRpcError && typeof legacyRpcCount === 'number') {
            if (locIndex !== -1) {
                cachedLocations[locIndex].viewsCount = legacyRpcCount;
                setCachedData('locations', cachedLocations);
            }
            return legacyRpcCount;
        }

        // 3. Fallback diretto: controlla se esiste già a database in user_location_views
        if (userId !== 'guest') {
            const { data: existingView } = await supabase
                .from('user_location_views')
                .select('location_id')
                .eq('user_id', userId)
                .eq('location_id', locationId)
                .maybeSingle();

            if (existingView) {
                // Già registrato a database da una sessione precedente: non incrementare
                const { data: row } = await supabase
                    .from('locations')
                    .select('views_count')
                    .eq('id', locationId)
                    .single();
                const dbCount = Number(row?.views_count || 0);
                if (locIndex !== -1) {
                    cachedLocations[locIndex].viewsCount = dbCount;
                    setCachedData('locations', cachedLocations);
                }
                return dbCount;
            }
        }

        // Se non esisteva a database, esegue l'incremento di views_count
        const { data: row } = await supabase
            .from('locations')
            .select('views_count')
            .eq('id', locationId)
            .single();

        const newDbCount = Number(row?.views_count || 0) + 1;
        await supabase
            .from('locations')
            .update({ views_count: newDbCount })
            .eq('id', locationId);

        if (locIndex !== -1) {
            cachedLocations[locIndex].viewsCount = newDbCount;
            setCachedData('locations', cachedLocations);
        }
        return newDbCount;
    } catch (err) {
        console.error('Error recording unique location visit:', err);
        return currentViews;
    }
}

function convertLocationToSupabaseFormat(location: Partial<Location>): any {
    const data: any = {};
    if (location.name !== undefined) data.name = location.name;
    if (location.region !== undefined) data.region = location.region;
    if (location.province !== undefined) data.province = location.province;
    if (location.commune !== undefined) data.commune = location.commune;
    if (location.address !== undefined) data.address = location.address;
    if (location.googleMapsLink !== undefined) data.google_maps_link = location.googleMapsLink;
    if (location.contacts !== undefined) data.contacts = location.contacts;
    if (location.activities !== undefined) data.activities = location.activities;
    if (location.quickNote !== undefined) data.quick_note = location.quickNote;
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
    if (location.truckDistance !== undefined) data.truck_distance = location.truckDistance;
    if (location.hasPastures !== undefined) data.has_pastures = location.hasPastures;
    if (location.hasInsects !== undefined) data.has_insects = location.hasInsects;
    if (location.hasDiseases !== undefined) data.has_diseases = location.hasDiseases;
    if (location.hasLittleShade !== undefined) data.has_little_shade = location.hasLittleShade;
    if (location.hasVeryBusyArea !== undefined) data.has_very_busy_area = location.hasVeryBusyArea;
    if (location.otherAttention !== undefined) data.other_attention = location.otherAttention;
    if (location.otherLogistics !== undefined) data.other_logistics = location.otherLogistics;
    if (location.roverServiceDescription !== undefined) data.rover_service_description = location.roverServiceDescription;
    if (location.restrictions !== undefined) data.restrictions = location.restrictions;
    if (location.availabilityStatus !== undefined) data.availability_status = location.availabilityStatus;
    if (location.otherRestrictions !== undefined) data.other_restrictions = location.otherRestrictions;

    // Gestione sito web e canali social (Facebook, Instagram)
    let web = location.website !== undefined ? location.website.trim() : (data.website || '');
    let fb = (location as any).facebook !== undefined ? (location as any).facebook.trim() : '';
    let ig = (location as any).instagram !== undefined ? (location as any).instagram.trim() : '';

    if (web) {
        const lowerWeb = web.toLowerCase();
        if (lowerWeb.includes('facebook.com') || lowerWeb.includes('fb.me') || lowerWeb.includes('fb.com')) {
            if (!fb) fb = web;
            web = '';
        } else if (lowerWeb.includes('instagram.com') || lowerWeb.includes('instagr.am')) {
            if (!ig) ig = web;
            web = '';
        }
    }

    // Salva i social anche nella struttura contacts JSONB per compatibilità
    let contactsToSave = Array.isArray(location.contacts) ? [...location.contacts] : (data.contacts ? [...data.contacts] : []);
    contactsToSave = contactsToSave.filter((c: any) => c.type !== 'facebook' && c.type !== 'instagram');
    if (fb) {
        contactsToSave.push({ name: 'Facebook', role: 'Social', value: fb, type: 'facebook' });
    }
    if (ig) {
        contactsToSave.push({ name: 'Instagram', role: 'Social', value: ig, type: 'instagram' });
    }

    if (location.contacts !== undefined || (location as any).facebook !== undefined || (location as any).instagram !== undefined) {
        data.contacts = contactsToSave;
    }
    if (location.website !== undefined || web !== (location.website || '')) {
        data.website = web;
    }

    if (location.emails !== undefined) {
        data.email = location.emails.map(e => e.trim()).filter(Boolean).join(', ');
    } else if (location.email !== undefined) {
        data.email = location.email;
    }
    if (location.description !== undefined) data.description = location.description;
    if (location.pricing !== undefined) data.pricing = location.pricing;
    if (location.viewsCount !== undefined) data.views_count = location.viewsCount;
    return data;
}

function mapSupabaseLocationToLocation(data: any): Location {
    const rawContacts = (() => {
        let c = data.contacts;
        if (!c) return [];
        if (typeof c === 'string') {
            try { c = JSON.parse(c); } catch { return []; }
        }
        return Array.isArray(c) ? c : [];
    })();

    let facebook = data.facebook || rawContacts.find((c: any) => c.type === 'facebook')?.value || undefined;
    let instagram = data.instagram || rawContacts.find((c: any) => c.type === 'instagram')?.value || undefined;

    // Se website contiene profili Facebook o Instagram, lo scorporiamo lasciando website vuoto
    let website = data.website?.trim() || undefined;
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
        address: data.address,
        contacts: rawContacts,
        activities: data.activities,
        quickNote: data.quick_note,
        coordinates: (() => {
            const c = data.coordinates;
            if (!c) return undefined;
            let obj = c;
            if (typeof c === 'string') {
                try { obj = JSON.parse(c); } catch { return undefined; }
            }
            const lat = Number(obj?.lat);
            const lng = Number(obj?.lng);
            if (isNaN(lat) || isNaN(lng)) return undefined;
            return { lat, lng };
        })(),
        beds: data.beds,
        accantonamentoCapacity: data.accantonamento_capacity,
        bathrooms: data.bathrooms,
        hasTents: data.has_tents,
        hasRefectory: data.has_refectory,
        hasRoverService: data.has_rover_service,
        hasChurch: data.has_church,
        hasGreenSpace: data.has_green_space,
        hasEquippedKitchen: data.has_equipped_kitchen,
        hasPoles: data.has_poles,
        hasDisabledAccess: data.has_disabled_access || false,
        hasHeating: data.has_heating || false,
        hasWaterPoints: data.has_water_points || false,
        truckDistance: data.truck_distance || '',
        hasPastures: data.has_pastures,
        hasInsects: data.has_insects,
        hasDiseases: data.has_diseases,
        hasLittleShade: data.has_little_shade,
        hasVeryBusyArea: data.has_very_busy_area,
        otherAttention: data.other_attention,
        otherLogistics: data.other_logistics,
        roverServiceDescription: data.rover_service_description,
        restrictions: data.restrictions,
        otherRestrictions: data.other_restrictions,
        website,
        facebook,
        instagram,
        googleMapsLink: data.google_maps_link,
        email: data.email,
        emails: (() => {
            const list: string[] = [];
            if (Array.isArray(data.emails)) {
                data.emails.forEach((e: any) => {
                    if (typeof e === 'string' && e.trim() && !list.includes(e.trim())) {
                        list.push(e.trim());
                    }
                });
            }
            if (data.email && typeof data.email === 'string') {
                const parts = data.email.split(/[,;\s]+/).map((s: string) => s.trim()).filter(Boolean);
                parts.forEach((s: string) => {
                    if (!list.includes(s)) list.push(s);
                });
            }
            return list;
        })(),
        description: data.description,
        pricing: data.pricing,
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
