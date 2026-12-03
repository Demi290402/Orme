import { supabase } from './supabase';
import { InventarioLuogo, InventarioAttrezzo, EventoAttrezzoRelation } from '@/types';
import { getUser, ensureFreshAuthSession, isActiveGroupMember } from './data';
import { isOnline } from './offline';
import { addPointsWithStats } from './gamification';

export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_INVENTORY_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const SIGNED_URL_TTL_SECONDS = 900; // 15 minuti
const STORAGE_REF_PREFIX = 'storage://inventario_immagini/';

/**
 * Validates file MIME type and size before processing or upload.
 */
export function validateInventoryImageFile(file: Blob): void {
    if (!file || file.size === 0) {
        throw new Error('File immagine vuoto.');
    }
    if (file.size > MAX_INVENTORY_IMAGE_BYTES) {
        throw new Error('Immagine troppo grande (massimo 5 MB).');
    }
    if (file.type && !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
        throw new Error('Formato file non consentito. Usa JPEG, PNG o WebP.');
    }
}

/**
 * Resizes and re-encodes an image via Canvas (JPEG), stripping EXIF/GPS/camera metadata.
 */
export async function resizeAndCompressImage(
    file: File,
    maxWidth = 600,
    maxHeight = 600,
    quality = 0.75
): Promise<Blob> {
    validateInventoryImageFile(file);

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                } else if (height > maxHeight) {
                    width = Math.round((width * maxHeight) / height);
                    height = maxHeight;
                }

                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Canvas context not available'));
                    return;
                }

                // Re-encoding on canvas strips all EXIF / GPS / camera metadata
                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob(
                    (blob) => {
                        if (blob) {
                            resolve(blob);
                        } else {
                            reject(new Error('Impossibile comprimere l\'immagine'));
                        }
                    },
                    'image/jpeg',
                    quality
                );
            };
            img.onerror = () => reject(new Error('Immagine non valida'));
        };
        reader.onerror = () => reject(new Error('Errore lettura file'));
    });
}

/**
 * Uploads an image to the PRIVATE bucket `inventario_immagini` under `<canonicalGroupId>/<uuid>.jpg`.
 * - Enforces active canonical group membership, MIME allowlist, and 5 MB limit.
 * - Never falls back to base64 and never uses public URLs.
 * - Returns an opaque storage reference (`storage://inventario_immagini/<groupId>/<uuid>.jpg`).
 */
export async function uploadAttrezzoImage(file: Blob, _originalName: string): Promise<string> {
    if (!isOnline()) {
        throw new Error('Connettiti a Internet per caricare immagini nell\'inventario.');
    }

    validateInventoryImageFile(file);

    const currentUser = await getUser();
    if (!isActiveGroupMember(currentUser) || !currentUser.groupId) {
        throw new Error('Solo i capi con Comunità Capi attiva possono caricare allegati di gruppo.');
    }

    const groupId = String(currentUser.groupId).trim();
    const objectName = `${groupId}/${crypto.randomUUID()}.jpg`;
    const contentType =
        file.type && ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())
            ? file.type.toLowerCase()
            : 'image/jpeg';

    const { data, error } = await supabase.storage
        .from('inventario_immagini')
        .upload(objectName, file, {
            contentType,
            cacheControl: '300',
            upsert: false,
        });

    if (error || !data?.path) {
        throw new Error('Caricamento immagine non riuscito o non autorizzato.');
    }

    return `${STORAGE_REF_PREFIX}${data.path}`;
}

/**
 * Extracts a private storage path from either `storage://inventario_immagini/...`
 * or an existing signed/public Supabase Storage URL so temporary tokens are never persisted in DB.
 */
export function extractStorageObjectPath(imageRef?: string | null): string | null {
    if (!imageRef || typeof imageRef !== 'string') return null;
    const trimmed = imageRef.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith(STORAGE_REF_PREFIX)) {
        return trimmed.slice(STORAGE_REF_PREFIX.length);
    }

    const match = trimmed.match(/\/storage\/v1\/object\/(?:sign|public|authenticated)\/inventario_immagini\/([^?]+)/i);
    if (match && match[1]) {
        return decodeURIComponent(match[1]);
    }
    return null;
}

export function normalizeStoredImageRef(imageRef?: string | null): string {
    if (!imageRef) return '';
    const path = extractStorageObjectPath(imageRef);
    if (path) return `${STORAGE_REF_PREFIX}${path}`;
    return '';
}

/**
 * Generates a short-lived signed URL (15 min TTL) for a private group inventory image.
 */
export async function resolveAttrezzoImageUrl(imageRef?: string | null): Promise<string> {
    if (!imageRef) return '';
    const objectPath = extractStorageObjectPath(imageRef);
    if (!objectPath) return '';

    try {
        const { data, error } = await supabase.storage
            .from('inventario_immagini')
            .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

        if (error || !data?.signedUrl) return '';
        return data.signedUrl;
    } catch {
        return '';
    }
}

// =====================================================
// CRUD: INVENTARIO LUOGHI (solo gruppo canonico attivo, ZERO cache condivisa)
// =====================================================

export async function getInventarioLuoghi(forceRefresh = false): Promise<InventarioLuogo[]> {
    if (!isOnline()) return [];
    try {
        await ensureFreshAuthSession(forceRefresh);
        const currentUser = await getUser(undefined, forceRefresh).catch(() => null);
        if (!isActiveGroupMember(currentUser) || !currentUser?.groupId) return [];

        const userGroupId = String(currentUser.groupId).trim();

        const { data, error } = await supabase
            .from('inventario_luoghi')
            .select('*')
            .eq('group_id', userGroupId)
            .order('name', { ascending: true });

        if (error) throw error;

        if (!data || data.length === 0) {
            const defaultLuoghi = [
                { group_id: userGroupId, name: 'Sede', color: '#4CAF50', icon: 'Home', description: 'Sede di Gruppo' },
                { group_id: userGroupId, name: 'Magazzino', color: '#8B4513', icon: 'Archive', description: 'Magazzino Materiali' },
            ];
            const { data: seeded, error: seedError } = await supabase
                .from('inventario_luoghi')
                .insert(defaultLuoghi)
                .select();
            if (seedError) return [];
            return (seeded || []).map(mapDbLuogoToLuogo);
        }

        return data.map(mapDbLuogoToLuogo);
    } catch {
        return [];
    }
}

export async function addInventarioLuogo(
    luogo: Omit<InventarioLuogo, 'id' | 'groupId'>
): Promise<InventarioLuogo | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser) || !currentUser.groupId) {
            throw new Error('Solo i capi con Comunità Capi attiva possono modificare l\'inventario.');
        }

        const { data, error } = await supabase
            .from('inventario_luoghi')
            .insert({
                group_id: String(currentUser.groupId),
                name: luogo.name,
                description: luogo.description || '',
                color: luogo.color || '#4CAF50',
                icon: luogo.icon || 'MapPin',
            })
            .select()
            .single();

        if (error) throw error;

        await addPointsWithStats(2, { inventoryUpdates: 1 });
        return mapDbLuogoToLuogo(data);
    } catch {
        return null;
    }
}

export async function updateInventarioLuogo(luogo: InventarioLuogo): Promise<InventarioLuogo | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return null;

        const { data, error } = await supabase
            .from('inventario_luoghi')
            .update({
                name: luogo.name,
                description: luogo.description || '',
                color: luogo.color,
                icon: luogo.icon,
                updated_at: new Date().toISOString(),
            })
            .eq('id', luogo.id)
            .select()
            .single();

        if (error) throw error;

        await addPointsWithStats(2, { inventoryUpdates: 1 });
        return mapDbLuogoToLuogo(data);
    } catch {
        return null;
    }
}

export async function deleteInventarioLuogo(id: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return false;

        const { error } = await supabase.from('inventario_luoghi').delete().eq('id', id);
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

// =====================================================
// CRUD: INVENTARIO ATTREZZI (signed URLs a breve durata)
// =====================================================

export async function getInventarioAttrezzi(forceRefresh = false): Promise<InventarioAttrezzo[]> {
    if (!isOnline()) return [];
    try {
        await ensureFreshAuthSession(forceRefresh);
        const currentUser = await getUser(undefined, forceRefresh).catch(() => null);
        if (!isActiveGroupMember(currentUser) || !currentUser?.groupId) return [];

        const { data, error } = await supabase
            .from('inventario_attrezzi')
            .select('*')
            .eq('group_id', String(currentUser.groupId))
            .order('name', { ascending: true });

        if (error) throw error;

        const items = (data || []).map(mapDbAttrezzoToAttrezzo);
        const resolved = await Promise.all(
            items.map(async (item) => {
                if (!item.imageUrl) return item;
                const signed = await resolveAttrezzoImageUrl(item.imageUrl);
                return { ...item, imageUrl: signed };
            })
        );
        return resolved;
    } catch {
        return [];
    }
}

export async function addInventarioAttrezzo(
    attrezzo: Omit<InventarioAttrezzo, 'id' | 'groupId'>
): Promise<InventarioAttrezzo | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser) || !currentUser.groupId) {
            throw new Error('Solo i capi con Comunità Capi attiva possono aggiungere attrezzature.');
        }

        const storedImageRef = normalizeStoredImageRef(attrezzo.imageUrl);

        const { data, error } = await supabase
            .from('inventario_attrezzi')
            .insert({
                group_id: String(currentUser.groupId),
                name: attrezzo.name,
                category: attrezzo.category,
                description: attrezzo.description || '',
                tags: attrezzo.tags || [],
                status: attrezzo.status || 'disponibile',
                luogo_id: attrezzo.luogoId,
                image_url: storedImageRef,
                quantity: attrezzo.quantity || 1,
                is_dangerous: attrezzo.isDangerous || false,
                is_consumable: attrezzo.isConsumable || false,
                last_checked_at: new Date().toISOString(),
                last_checked_by: currentUser.id,
            })
            .select()
            .single();

        if (error) throw error;

        await addPointsWithStats(2, { inventoryUpdates: 1 });
        const mapped = mapDbAttrezzoToAttrezzo(data);
        if (mapped.imageUrl) {
            mapped.imageUrl = await resolveAttrezzoImageUrl(mapped.imageUrl);
        }
        return mapped;
    } catch {
        return null;
    }
}

export async function updateInventarioAttrezzo(
    attrezzo: InventarioAttrezzo
): Promise<InventarioAttrezzo | null> {
    if (!isOnline()) return null;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return null;

        const storedImageRef = normalizeStoredImageRef(attrezzo.imageUrl);

        const { data, error } = await supabase
            .from('inventario_attrezzi')
            .update({
                name: attrezzo.name,
                category: attrezzo.category,
                description: attrezzo.description || '',
                tags: attrezzo.tags || [],
                status: attrezzo.status,
                luogo_id: attrezzo.luogoId,
                image_url: storedImageRef,
                quantity: attrezzo.quantity,
                is_dangerous: attrezzo.isDangerous,
                is_consumable: attrezzo.isConsumable,
                last_checked_at: new Date().toISOString(),
                last_checked_by: currentUser.id,
                updated_at: new Date().toISOString(),
            })
            .eq('id', attrezzo.id)
            .select()
            .single();

        if (error) throw error;

        await addPointsWithStats(2, { inventoryUpdates: 1 });
        const mapped = mapDbAttrezzoToAttrezzo(data);
        if (mapped.imageUrl) {
            mapped.imageUrl = await resolveAttrezzoImageUrl(mapped.imageUrl);
        }
        return mapped;
    } catch {
        return null;
    }
}

export async function deleteInventarioAttrezzo(id: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return false;

        const { error } = await supabase.from('inventario_attrezzi').delete().eq('id', id);
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

export async function auditInventarioAttrezzi(
    updates: { id: string; status: any; quantity: number }[]
): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const currentUser = await getUser();
        if (!isActiveGroupMember(currentUser)) return false;
        const now = new Date().toISOString();

        for (const item of updates) {
            await supabase
                .from('inventario_attrezzi')
                .update({
                    status: item.status,
                    quantity: item.quantity,
                    last_checked_at: now,
                    last_checked_by: currentUser.id,
                })
                .eq('id', item.id);
        }

        await addPointsWithStats(15, { inventoryAudits: 1 });
        return true;
    } catch {
        return false;
    }
}

function mapDbLuogoToLuogo(row: any): InventarioLuogo {
    return {
        id: row.id,
        groupId: row.group_id,
        name: row.name,
        description: row.description,
        color: row.color,
        icon: row.icon,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

function mapDbAttrezzoToAttrezzo(row: any): InventarioAttrezzo {
    return {
        id: row.id,
        groupId: row.group_id,
        name: row.name,
        category: row.category,
        description: row.description,
        tags: row.tags || [],
        status: row.status,
        luogoId: row.luogo_id,
        imageUrl: row.image_url,
        quantity: row.quantity || 1,
        isDangerous: row.is_dangerous || false,
        isConsumable: row.is_consumable || false,
        lastCheckedAt: row.last_checked_at,
        lastCheckedBy: row.last_checked_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export async function getAttrezziForEvento(eventoId: string): Promise<EventoAttrezzoRelation[]> {
    if (!isOnline()) return [];
    try {
        const { data, error } = await supabase
            .from('inventario_evento_attrezzi')
            .select(`
                evento_id,
                attrezzo_id,
                quantity,
                checked_out,
                checked_in,
                inventario_attrezzi:attrezzo_id (*)
            `)
            .eq('evento_id', eventoId);

        if (error) throw error;

        return (data || []).map((row: any) => ({
            eventoId: row.evento_id,
            attrezzoId: row.attrezzo_id,
            quantity: row.quantity,
            checkedOut: row.checked_out,
            checkedIn: row.checked_in,
            attrezzo: row.inventario_attrezzi ? mapDbAttrezzoToAttrezzo(row.inventario_attrezzi) : undefined,
        }));
    } catch {
        return [];
    }
}

export async function saveAttrezzoForEvento(
    eventoId: string,
    attrezzoId: string,
    quantity: number
): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const { error } = await supabase
            .from('inventario_evento_attrezzi')
            .upsert({ evento_id: eventoId, attrezzo_id: attrezzoId, quantity }, { onConflict: 'evento_id,attrezzo_id' });
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

export async function removeAttrezzoFromEvento(eventoId: string, attrezzoId: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const { error } = await supabase
            .from('inventario_evento_attrezzi')
            .delete()
            .eq('evento_id', eventoId)
            .eq('attrezzo_id', attrezzoId);
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

export async function toggleCheckedOutAttrezzoEvento(
    eventoId: string,
    attrezzoId: string,
    checkedOut: boolean
): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const { error } = await supabase
            .from('inventario_evento_attrezzi')
            .update({ checked_out: checkedOut, checked_in: false })
            .eq('evento_id', eventoId)
            .eq('attrezzo_id', attrezzoId);
        if (error) throw error;
        if (checkedOut) {
            await addPointsWithStats(2, { inventoryUpdates: 1 });
        }
        return true;
    } catch {
        return false;
    }
}

export async function toggleCheckedInAttrezzoEvento(
    eventoId: string,
    attrezzoId: string,
    checkedIn: boolean
): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const { error } = await supabase
            .from('inventario_evento_attrezzi')
            .update({ checked_in: checkedIn })
            .eq('evento_id', eventoId)
            .eq('attrezzo_id', attrezzoId);
        if (error) throw error;
        if (checkedIn) {
            await addPointsWithStats(2, { inventoryUpdates: 1 });
        }
        return true;
    } catch {
        return false;
    }
}
