import { formatTimeHHMM } from './utils';
import { getLocations, getAllLocationHistory, getAllUsers, getUser, isActiveGroupMember } from './data';
import { calculateAge, getClasseAttuale } from './listaAttesa';
import * as XLSX from 'xlsx';

// ─── TYPES ───────────────────────────────────────────
type Cadenza = 'giornaliera' | 'settimanale' | 'mensile' | 'trimestrale' | 'semestrale' | 'annuale';

// ─── INDEXEDDB DIRECTORY HANDLE STORAGE ───────────────
const DB_NAME = 'orme_backup_db';
const STORE_NAME = 'handles';

function getDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function storeFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
    const db = await getDB();
    return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(handle, 'export_folder');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

export async function getFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
    try {
        const db = await getDB();
        return new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get('export_folder');
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null;
    }
}

// ─── FLATTENING FUNCTIONS FOR EXCEL ──────────────────
export function flattenResource(key: string, rawData: any[]): any[] {
    if (!rawData || rawData.length === 0) return [];
    
    switch (key) {
        case 'luoghi':
            return rawData.map((loc: any) => ({
                Nome: loc.name,
                Regione: loc.region,
                Provincia: loc.province,
                Comune: loc.commune,
                Indirizzo: loc.address,
                PostiLetto: loc.beds ?? '',
                PostiAccantonamento: loc.accantonamentoCapacity ?? '',
                Bagni: loc.bathrooms ?? '',
                Tende: loc.hasTents ? 'Sì' : 'No',
                Refettorio: loc.hasRefectory ? 'Sì' : 'No',
                ServizioRover: loc.hasRoverService ? 'Sì' : 'No',
                CucinaAttrezzata: loc.hasEquippedKitchen ? 'Sì' : 'No',
                PrezzoBase: loc.pricing?.basePrice || '',
                TipoTariffa: loc.pricing?.target === 'per_group' ? 'Gruppo' : 'Persona',
                UnitaPrezzo: loc.pricing?.unit === 'per_night' ? 'Notte' : 'Giorno',
                NotePrezzo: loc.pricing?.description || '',
                Email: (loc.emails && loc.emails.length > 0) ? loc.emails.join('; ') : (loc.email || ''),
                SitoWeb: loc.website || '',
                Facebook: loc.facebook || '',
                Instagram: loc.instagram || '',
                Contatti: (loc.contacts || []).map((c: any) => [c.name, c.role, c.value].filter(Boolean).join(' - ')).join('; '),
                Attivita: (loc.activities || []).join(', '),
                NotaRapida: loc.quickNote || '',
                StatoDisponibilita: loc.availabilityStatus || 'disponibile'
            }));
            
        case 'verbali':
            return rawData.map((v: any) => ({
                Numero: v.numero,
                Data: v.data ? new Date(v.data).toLocaleDateString('it-IT') : '',
                OraInizio: formatTimeHHMM(v.oraInizio) || '',
                OraFine: formatTimeHHMM(v.oraFine) || '',
                Titolo: v.titolo || '',
                ODG: (v.odg || []).map((o: any) => o.titolo).join('\n'),
                Varie: v.varie || ''
            }));
            
        case 'membri':
            return rawData.map((m: any) => ({
                Nome: m.nome,
                Branca: m.branca,
                Ruolo: (m.ruoli || []).join(', '),
                Stato: m.attivo ? 'Attivo' : 'Inattivo'
            }));
            
        case 'presenze':
            // Flatten verbali attendance
            const presenzeRows: any[] = [];
            rawData.forEach((v: any) => {
                const dataStr = v.data ? new Date(v.data).toLocaleDateString('it-IT') : '';
                const presenti = (v.presenti || []).length;
                const assenti = (v.assenti || []).length;
                presenzeRows.push({
                    VerbaleNumero: v.numero,
                    Data: dataStr,
                    Titolo: v.titolo || '',
                    Presenti: presenti,
                    Assenti: assenti,
                    PercentualePresenza: (presenti + assenti) > 0 ? `${Math.round((presenti / (presenti + assenti)) * 100)}%` : '0%'
                });
            });
            return presenzeRows;
            
        case 'storico':
            return rawData.map((h: any) => ({
                Data: h.created_at ? new Date(h.created_at).toLocaleString('it-IT') : '',
                Autore: h.changed_by_username || '',
                Modifica: h.description || ''
            }));
            
        case 'classifica':
            return rawData.map((u: any, idx: number) => ({
                Posizione: idx + 1,
                Nome: `${u.firstName || ''} ${u.lastName || ''}`.trim(),
                Nickname: u.nickname || '',
                Punti: u.points || 0,
                Livello: u.level || 1,
                LuoghiAggiunti: u.locationsAdded || 0
            }));
            
        case 'lista_attesa':
            return rawData.map((l: any) => {
                const birthStr = l.dataNascita || l.data_nascita;
                const age = birthStr ? calculateAge(birthStr) : 0;
                const currentClasse = getClasseAttuale({
                    dataNascita: birthStr,
                    classe: l.classe || '',
                    dataIscrizione: l.dataIscrizione || l.data_iscrizione,
                    createdAt: l.createdAt || l.created_at
                });
                return {
                    'Nome Ragazzo': l.nomeRagazzo || l.nome_ragazzo || '',
                    'Cognome Ragazzo': l.cognomeRagazzo || l.cognome_ragazzo || '',
                    'Data Nascita': birthStr ? new Date(birthStr).toLocaleDateString('it-IT') : '',
                    'Età': age > 0 ? `${age} anni` : '',
                    'Classe Attuale': currentClasse,
                    'Classe all\'Iscrizione': l.classe || '',
                    'Genitore Referente': l.nomeGenitore || l.nome_genitore || '',
                    'Telefono Genitore': l.telefonoGenitore || l.telefono_genitore || '',
                    'Note': l.note || '',
                    'Data Iscrizione': (l.dataIscrizione || l.data_iscrizione) 
                        ? new Date(l.dataIscrizione || l.data_iscrizione).toLocaleDateString('it-IT') 
                        : (l.createdAt || l.created_at ? new Date(l.createdAt || l.created_at).toLocaleDateString('it-IT') : '')
                };
            });
            
        case 'trasporti':
            return rawData.map((t: any) => ({
                NomeDitta: t.companyName,
                Referente: t.contactName || '',
                Telefono: t.phone || '',
                Email: t.email || '',
                RegionePartenza: t.departureRegion,
                ComuneSede: t.departureCommune,
                Indirizzo: t.departureAddress || '',
                CapacitaBus: t.capacity || 50,
                PrezzoPersonaIndicativo: t.pricePerPerson || '',
                PrezzoBasePreventivo: t.basePrice || '',
                KmPreventivo: t.km || '',
                PasseggeriPreventivo: t.numeroPersone || '',
                NotePreventivo: t.notes || ''
            }));
            
        default:
            return rawData;
    }
}

// ─── FILE WRITER & BROWSER DOWNLOAD HELPERS ───────────
export function triggerFileDownload(filename: string, content: any, type: 'json' | 'xlsx' = 'json') {
    if (type === 'json') {
        const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } else {
        // XLSX
        const wb = XLSX.utils.book_new();
        // If content is already a book object, use it directly. Otherwise construct sheet.
        if (content.Sheets) {
            XLSX.writeFile(content, filename);
        } else {
            const ws = XLSX.utils.json_to_sheet(content);
            XLSX.utils.book_append_sheet(wb, ws, "Dati");
            XLSX.writeFile(wb, filename);
        }
    }
}

async function writeToFolder(
    directoryHandle: FileSystemDirectoryHandle,
    filename: string,
    content: any,
    type: 'json' | 'xlsx'
): Promise<boolean> {
    try {
        const options = { mode: 'readwrite' as const };
        if ((await (directoryHandle as any).queryPermission(options)) !== 'granted') {
            // Cannot request permission asynchronously in some browsers without user interaction
            if ((await (directoryHandle as any).requestPermission(options)) !== 'granted') {
                return false;
            }
        }
        const fileHandle = await directoryHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        
        if (type === 'json') {
            await writable.write(JSON.stringify(content, null, 2));
        } else {
            // Write binary XLSX
            const wb = XLSX.utils.book_new();
            if (content.Sheets) {
                const u8out = XLSX.write(content, { bookType: 'xlsx', type: 'array' });
                await writable.write(u8out);
            } else {
                const ws = XLSX.utils.json_to_sheet(content);
                XLSX.utils.book_append_sheet(wb, ws, "Dati");
                const u8out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
                await writable.write(u8out);
            }
        }
        await writable.close();
        return true;
    } catch (e) {
        console.warn('Scrittura diretta nella cartella fallita:', e);
        return false;
    }
}

// ─── CORE AUTO EXPORT CHECKER & RUNNER ────────────────
export async function checkAndRunAutoExport(force: boolean = false): Promise<void> {
    try {
        const saved = localStorage.getItem('orme_settings');
        if (!saved) return;

        const prefs = JSON.parse(saved);
        if (!prefs.autoExport) return;

        const currentUser = await getUser().catch(() => null);
        if (!isActiveGroupMember(currentUser)) return;

        const configs = prefs.autoExportConfigs || {};
        const now = Date.now();

        // Map configs to look at due resources
        const keysToRun: string[] = [];

        Object.entries(configs).forEach(([key, conf]: [string, any]) => {
            if (!conf.enabled) return;

            if (force) {
                keysToRun.push(key);
                return;
            }

            const lastRunKey = `orme_last_export_${key}`;
            const lastRun = Number(localStorage.getItem(lastRunKey) || '0');
            const cadenza: Cadenza = conf.cadenza || 'mensile';

            let thresholdMs = 30 * 24 * 60 * 60 * 1000; // default 30 days
            if (cadenza === 'giornaliera') thresholdMs = 24 * 60 * 60 * 1000;
            else if (cadenza === 'settimanale') thresholdMs = 7 * 24 * 60 * 60 * 1000;
            else if (cadenza === 'mensile') thresholdMs = 30 * 24 * 60 * 60 * 1000;
            else if (cadenza === 'trimestrale') thresholdMs = 90 * 24 * 60 * 60 * 1000;
            else if (cadenza === 'semestrale') thresholdMs = 180 * 24 * 60 * 60 * 1000;
            else if (cadenza === 'annuale') thresholdMs = 365 * 24 * 60 * 60 * 1000;

            if (now - lastRun >= thresholdMs) {
                keysToRun.push(key);
            }
        });

        if (keysToRun.length === 0) return;

        console.log('Avvio estrazione automatica per risorse:', keysToRun);

        // Try getting the folder handle from IndexedDB
        const folderHandle = await getFolderHandle();
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '_');
        const formato = 'xlsx';

        for (const key of keysToRun) {
            let data: any = null;
            if (key === 'luoghi') {
                data = await getLocations();
            } else if (key === 'verbali') {
                const { getVerbali } = await import('./verbali');
                data = await getVerbali();
            } else if (key === 'membri') {
                const { getMembriCoCa } = await import('./verbali');
                data = await getMembriCoCa();
            } else if (key === 'presenze') {
                const { getVerbali } = await import('./verbali');
                data = await getVerbali(); // Verbali contains attendance info
            } else if (key === 'storico') {
                data = await getAllLocationHistory();
            } else if (key === 'classifica') {
                const users = await getAllUsers();
                data = users.filter(u => u.membershipStatus === 'attivo').sort((a, b) => b.points - a.points);
            } else if (key === 'lista_attesa') {
                const { getListaAttesa } = await import('./listaAttesa');
                data = await getListaAttesa();
            } else if (key === 'trasporti') {
                const { getServiziTrasporto } = await import('./trasporti');
                data = await getServiziTrasporto();
            }

            if (!data) continue;

            // Get custom filename prefix configured for this key
            const resourceConfig = configs[key] || {};
            const prefix = (resourceConfig.fileName || key).trim();
            const filename = `${prefix}_${dateStr}.xlsx`;

            // Construct XLSX Workbook
            const wb = XLSX.utils.book_new();
            const sheetRows = flattenResource(key, data);
            const ws = XLSX.utils.json_to_sheet(sheetRows);
            const sheetName = key.slice(0, 30).toUpperCase();
            XLSX.utils.book_append_sheet(wb, ws, sheetName);

            let writtenSuccessfully = false;
            if (folderHandle) {
                writtenSuccessfully = await writeToFolder(folderHandle, filename, wb, formato);
            }

            if (!writtenSuccessfully) {
                console.log(`Fallito salvataggio diretto in cartella per ${key}. Eseguo download di fallback.`);
                triggerFileDownload(filename, wb, formato);
            }

            // Mark success times in local storage
            localStorage.setItem(`orme_last_export_${key}`, String(Date.now()));
        }

    } catch (err) {
        console.error('Errore durante estrazione automatica:', err);
    }
}
