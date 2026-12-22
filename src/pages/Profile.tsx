import React, { useEffect, useState } from 'react';
import { Camera, MapPin, Award, Trophy, Edit2, X, Save, Download, CheckCircle, AlertCircle, Trash2, Settings, Crown, Clock, Compass, CheckCircle2 } from 'lucide-react';
import { getUser, updateUser, logoutUser, deleteUserProfile, getGruppiScout, transferUserGroup, GruppoScout, checkAuthSession } from '@/lib/data';
import { getLevelInfo, BADGES } from '@/lib/gamification';
import { hasAnyPendingCambusaOps } from '@/lib/cambusa/offlineStore';
import { User } from '@/types';
import { useNavigate } from 'react-router-dom';
import UserAvatar from '@/components/UserAvatar';
import { cn, getDefaultCover } from '@/lib/utils';
import { compressAvatar, compressCover } from '@/lib/imageCompression';

// =====================================================
// VALIDATION HELPERS
// =====================================================
function validateEmail(email: string): string {
    const re = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;
    if (!email) return 'Email obbligatoria';
    if (!re.test(email)) return 'Formato email non valido (es: nome@dominio.it)';
    return '';
}
function validateName(val: string, label: string): string {
    if (!val.trim()) return `${label} obbligatorio`;
    if (val.trim().length < 2) return `${label} deve avere almeno 2 caratteri`;
    if (!/^[a-zA-ZÀ-ÿ\s'\-]+$/.test(val.trim())) return `${label} può contenere solo lettere, spazi e trattini`;
    return '';
}
function validateNickname(val: string): string {
    if (!val.trim()) return '';
    if (val.trim().length < 2) return 'Totem deve avere almeno 2 caratteri';
    if (!/^[a-zA-ZÀ-ÿ0-9\s'\-]+$/.test(val.trim())) return 'Totem può contenere solo lettere e numeri';
    return '';
}
function validateGroupField(val: string, label: string): string {
    if (!val.trim()) return '';
    if (val.trim().length > 80) return `${label} troppo lungo (max 80 caratteri)`;
    if (/[<>"'%;()&+]/.test(val)) return `${label} contiene caratteri non ammessi`;
    return '';
}

export default function Profile() {
    const [user, setUser] = useState<User | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [sessionExpired, setSessionExpired] = useState(false);
    const navigate = useNavigate();
    const [selectedBadge, setSelectedBadge] = useState<any>(null);
    const [editErrors, setEditErrors] = useState<Record<string, string>>({});
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [editForm, setEditForm] = useState({
        firstName: '',
        lastName: '',
        nickname: '',
        email: '',
        profilePicture: '',
        coverImage: '',
        scoutCode: '',
        region: '',
        scoutZone: '',
        groupName: '',
        formazione: [] as any[],
        hasNominaCapo: false
    });

    useEffect(() => {
        const loadData = async () => {
            try {
                const authStatus = await checkAuthSession();
                setSessionExpired(authStatus.isExpired);
                const currentUser = await getUser();
                setUser(currentUser);
                setEditForm({
                    firstName: currentUser.firstName,
                    lastName: currentUser.lastName,
                    nickname: currentUser.nickname,
                    email: currentUser.email,
                    profilePicture: currentUser.profilePicture || '',
                    coverImage: currentUser.coverImage || '',
                    scoutCode: currentUser.scoutCode || '',
                    region: currentUser.region || '',
                    scoutZone: currentUser.scoutZone || '',
                    groupName: currentUser.groupName || '',
                    formazione: currentUser.formazione || [],
                    hasNominaCapo: currentUser.hasNominaCapo || false
                });
            } catch (error) {
                console.error('Error loading profile data:', error);
            }
        };

        loadData();
    }, []);

    // Group transfer state
    const [showTransfer, setShowTransfer] = useState(false);
    const [gruppi, setGruppi] = useState<GruppoScout[]>([]);
    const [selectedGroup, setSelectedGroup] = useState<GruppoScout | null>(null);
    const [transferPin, setTransferPin] = useState('');
    const [transferLoading, setTransferLoading] = useState(false);
    const [transferError, setTransferError] = useState('');

    const handleOpenTransfer = async () => {
        setShowTransfer(true);
        setTransferError('');
        try {
            const g = await getGruppiScout();
            setGruppi(g);
        } catch (e) {
            console.error('Error fetching gruppi:', e);
        }
    };

    const handleExecuteTransfer = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedGroup) return;
        setTransferError('');
        setTransferLoading(true);

        try {
            const updated = await transferUserGroup({
                region: selectedGroup.region,
                scoutZone: selectedGroup.scoutZone,
                groupName: selectedGroup.groupName,
                groupId: String(selectedGroup.id),
                joinCodeInput: transferPin.trim() || undefined
            });
            setUser(updated);
            setShowTransfer(false);
            alert(`Richiesta inviata! Ora sei associato a ${selectedGroup.groupName} in attesa di approvazione.`);
        } catch (err: any) {
            setTransferError(err.message || 'Errore durante il trasferimento');
        } finally {
            setTransferLoading(false);
        }
    };

    const validateEdit = (): boolean => {
        const errors: Record<string, string> = {
            firstName: validateName(editForm.firstName, 'Nome'),
            lastName: validateName(editForm.lastName, 'Cognome'),
            nickname: validateNickname(editForm.nickname),
            email: validateEmail(editForm.email),
            region: validateGroupField(editForm.region, 'Regione'),
            scoutZone: validateGroupField(editForm.scoutZone, 'Zona'),
            groupName: validateGroupField(editForm.groupName, 'Nome Gruppo'),
        };
        setEditErrors(errors);
        return Object.values(errors).every(e => !e);
    };

    const handleSave = async (customForm?: any) => {
        if (!user) return;
        if (!customForm && !validateEdit()) return;
        const updatedUser = {
            ...user,
            ...(customForm || editForm)
        };
        try {
            await updateUser(updatedUser);
            setUser(updatedUser);
            setIsEditing(false);
            setEditErrors({});
            if (customForm) {
                setEditForm(prev => ({ ...prev, ...customForm }));
            }
        } catch (error) {
            console.error('Error updating user:', error);
            alert('Errore durante l\'aggiornamento del profilo');
        }
    };

    if (!user) return <div>Caricamento...</div>;

    const levelInfo = getLevelInfo(user.points);
    const progressPercent = levelInfo.next
        ? ((user.points - levelInfo.current.min) / (levelInfo.current.max - levelInfo.current.min)) * 100
        : 100;

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, field: 'profilePicture' | 'coverImage') => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                // Compressione client-side automatica senza limiti frustranti di dimensione file
                const compressed = field === 'profilePicture'
                    ? await compressAvatar(file)
                    : await compressCover(file);

                if (!isEditing) {
                    // Quick update if not in main edit modal
                    handleSave({ [field]: compressed });
                } else {
                    setEditForm(prev => ({ ...prev, [field]: compressed }));
                }
            } catch (err) {
                console.error('Errore compressione foto:', err);
                alert('Impossibile elaborare l\'immagine. Prova con una foto diversa.');
            } finally {
                e.target.value = '';
            }
        }
    };

    return (
        <div className="pb-20 relative">
            {/* Edit Modal */}
            {isEditing && (
                <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-gray-800 dark:border dark:border-gray-700 shadow-xl rounded-2xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                        <div className="flex justify-between items-center">
                            <h2 className="text-xl font-bold dark:text-white">Modifica Profilo</h2>
                            <button onClick={() => { setIsEditing(false); setEditErrors({}); }} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full dark:text-gray-300">
                                <X size={24} />
                            </button>
                        </div>

                        <div className="space-y-3">
                            {/* Nome e Cognome */}
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nome*</label>
                                    <input
                                        type="text"
                                        value={editForm.firstName}
                                        onChange={e => setEditForm((prev: any) => ({ ...prev, firstName: e.target.value }))}
                                        className={cn("w-full p-2 rounded-xl border dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-scout-green", editErrors.firstName ? "border-red-300 bg-red-50 dark:bg-red-900/20" : "border-gray-200 dark:border-gray-700")}
                                    />
                                    {editErrors.firstName && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11}/>{editErrors.firstName}</p>}
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Cognome*</label>
                                    <input
                                        type="text"
                                        value={editForm.lastName}
                                        onChange={e => setEditForm((prev: any) => ({ ...prev, lastName: e.target.value }))}
                                        className={cn("w-full p-2 rounded-xl border dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-scout-green", editErrors.lastName ? "border-red-300 bg-red-50 dark:bg-red-900/20" : "border-gray-200 dark:border-gray-700")}
                                    />
                                    {editErrors.lastName && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11}/>{editErrors.lastName}</p>}
                                </div>
                            </div>

                            {/* Nickname */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nickname (Totem)</label>
                                <input
                                    type="text"
                                    value={editForm.nickname}
                                    onChange={e => setEditForm((prev: any) => ({ ...prev, nickname: e.target.value }))}
                                    className={cn("w-full p-2 rounded-xl border dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-scout-green", editErrors.nickname ? "border-red-300 bg-red-50 dark:bg-red-900/20" : "border-gray-200 dark:border-gray-700")}
                                />
                                {editErrors.nickname && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11}/>{editErrors.nickname}</p>}
                            </div>

                            {/* Email */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Email*</label>
                                <input
                                    type="email"
                                    value={editForm.email}
                                    onChange={e => setEditForm((prev: any) => ({ ...prev, email: e.target.value }))}
                                    className={cn("w-full p-2 rounded-xl border dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-scout-green", editErrors.email ? "border-red-300 bg-red-50 dark:bg-red-900/20" : "border-gray-200 dark:border-gray-700")}
                                />
                                {editErrors.email && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11}/>{editErrors.email}</p>}
                            </div>

                            {/* Codice Socio */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Codice Socio</label>
                                <input
                                    type="text"
                                    value={editForm.scoutCode}
                                    onChange={e => setEditForm((prev: any) => ({ ...prev, scoutCode: e.target.value }))}
                                    className={cn("w-full p-2 rounded-xl border dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-scout-green", "border-gray-200 dark:border-gray-700")}
                                />
                            </div>

                            {/* Dati Gruppo Scout */}
                            <div className="p-3.5 bg-gray-50 dark:bg-gray-900 rounded-xl space-y-2 dark:border dark:border-gray-700">
                                <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest">Gruppo Scout</p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsEditing(false);
                                            handleOpenTransfer();
                                        }}
                                        className="text-xs font-bold text-scout-green hover:underline cursor-pointer flex items-center gap-1"
                                    >
                                        <Compass size={12} /> Trasferimento
                                    </button>
                                </div>
                                <p className="text-sm font-black text-gray-800 dark:text-gray-200">
                                    {user.groupName || 'Nessun gruppo'} <span className="font-normal text-xs text-gray-500">({user.scoutZone} - {user.region})</span>
                                </p>
                                <p className="text-[10px] text-gray-400 leading-normal">
                                    🔒 I verbali e i dati interni sono legati al gruppo. Per cambiare gruppo e tutelare la privacy, utilizza la procedura di <strong>Trasferimento</strong>.
                                </p>
                            </div>

                            {/* Storico Formazione Capi */}
                            <div className="p-3 bg-gray-50 dark:bg-gray-900 rounded-xl space-y-3 dark:border dark:border-gray-700">
                                <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest">Iter di Formazione</p>
                                
                                <label className="flex items-center gap-2 cursor-pointer bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200 dark:border-gray-700">
                                    <input
                                        type="checkbox"
                                        checked={editForm.hasNominaCapo}
                                        onChange={e => setEditForm((prev: any) => ({ ...prev, hasNominaCapo: e.target.checked }))}
                                        className="w-4 h-4 text-scout-green rounded focus:ring-scout-green"
                                    />
                                    <span className="text-xs font-bold dark:text-gray-300">Nomina a Capo</span>
                                </label>

                                <div className="space-y-2">
                                    {(editForm.formazione || []).map((f, idx) => (
                                        <div key={idx} className="flex gap-1.5 items-center bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200 dark:border-gray-700">
                                            <select
                                                value={f.corso}
                                                onChange={e => {
                                                    const newForm = [...editForm.formazione];
                                                    newForm[idx].corso = e.target.value;
                                                    setEditForm((prev: any) => ({ ...prev, formazione: newForm }));
                                                }}
                                                className="flex-1 p-1 bg-gray-55 dark:bg-gray-700 border border-gray-150 rounded text-xs dark:text-white"
                                            >
                                                {['CFT', 'CFM LC', 'CFM EG', 'CFM RS', 'CFA', 'Campo Bibbia', 'CAM LC', 'CAM EG', 'CAM RS'].map(c => (
                                                    <option key={c} value={c}>{c}</option>
                                                ))}
                                            </select>
                                            <input
                                                type="number"
                                                placeholder="Anno"
                                                value={f.anno}
                                                onChange={e => {
                                                    const newForm = [...editForm.formazione];
                                                    newForm[idx].anno = e.target.value;
                                                    setEditForm((prev: any) => ({ ...prev, formazione: newForm }));
                                                }}
                                                required
                                                className="w-16 p-1 bg-gray-55 dark:bg-gray-700 border border-gray-150 rounded text-xs dark:text-white"
                                            />
                                            <select
                                                value={f.mese || ''}
                                                onChange={e => {
                                                    const newForm = [...editForm.formazione];
                                                    newForm[idx].mese = e.target.value ? parseInt(e.target.value) : undefined;
                                                    setEditForm((prev: any) => ({ ...prev, formazione: newForm }));
                                                }}
                                                className="w-16 p-1 bg-gray-55 dark:bg-gray-700 border border-gray-150 rounded text-xs dark:text-white"
                                            >
                                                <option value="">Mese</option>
                                                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                                    <option key={m} value={m}>{m}</option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newForm = editForm.formazione.filter((_, i) => i !== idx);
                                                    setEditForm((prev: any) => ({ ...prev, formazione: newForm }));
                                                }}
                                                className="p-1 text-red-500 hover:bg-red-50 rounded"
                                            >
                                                <span className="text-[10px]">X</span>
                                            </button>
                                        </div>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const newForm = [...(editForm.formazione || []), { corso: 'CFT', anno: new Date().getFullYear().toString(), mese: '' }];
                                            setEditForm((prev: any) => ({ ...prev, formazione: newForm }));
                                        }}
                                        className="w-full bg-scout-green/10 text-scout-green font-bold text-[10px] py-1.5 rounded-lg hover:bg-scout-green/20 transition-all border border-dashed border-scout-green/30"
                                    >
                                        + Aggiungi Corso
                                    </button>
                                </div>
                            </div>
                        </div>

                        <button
                            onClick={() => handleSave()}
                            className="w-full bg-scout-green text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2"
                        >
                            <Save size={20} />
                            Salva Modifiche
                        </button>
                    </div>
                </div>
            )}

            {/* Badge Detail Modal */}
            {selectedBadge && (
                <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-6" onClick={() => setSelectedBadge(null)}>
                    <div className="bg-white dark:bg-gray-800 dark:border dark:border-gray-700 rounded-3xl w-full max-w-sm p-8 text-center space-y-4 animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                        <div className="text-6xl mb-4">{selectedBadge.icon}</div>
                        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{selectedBadge.name}</h2>
                        <div className="p-4 bg-gray-50 dark:bg-gray-900 rounded-2xl text-gray-600 dark:text-gray-300 leading-relaxed font-medium">
                            {selectedBadge.description}
                        </div>
                        <div className="pt-4">
                            <button
                                onClick={() => setSelectedBadge(null)}
                                className="w-full bg-scout-blue dark:bg-blue-600 text-white font-bold py-3 rounded-xl hover:bg-scout-blue-dark dark:hover:bg-blue-700"
                            >
                                Chiudi
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Session Expired Banner */}
            {sessionExpired && (
                <div className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-900 dark:text-amber-200 shadow-sm animate-in fade-in duration-200">
                    <div className="flex items-start gap-2.5 text-xs">
                        <AlertCircle size={20} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-0" />
                        <div>
                            <p className="font-bold">Sessione di accesso scaduta su questo dispositivo</p>
                            <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                                I dati visibili sono salvati nella memoria locale. Per sincronizzare verbali, calendario e salvare modifiche, rinnova l'accesso.
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={async () => {
                            const email = user?.email || '';
                            await logoutUser();
                            navigate('/login?expired=true', { state: { email, expired: true } });
                        }}
                        className="shrink-0 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors self-end sm:self-auto"
                    >
                        Riaccedi ora
                    </button>
                </div>
            )}

            {/* Cover Image Section */}
            <div className="relative h-48 md:h-64 rounded-b-3xl md:rounded-3xl overflow-hidden bg-gray-200 group">
                <img
                    src={user.coverImage || getDefaultCover(user.id)}
                    alt="Cover"
                    className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent"></div>

                <label className="absolute bottom-4 right-4 bg-white/20 backdrop-blur-md p-2 rounded-full hover:bg-white/40 text-white cursor-pointer transition-all active:scale-95 group-hover:bg-white/30">
                    <Camera size={20} />
                    <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImageUpload(e, 'coverImage')}
                    />
                </label>
            </div>

            {/* Profile Header */}
            <div className="relative px-6 mb-6 flex flex-col items-center md:items-end md:flex-row md:gap-6">
                <div className="-mt-16 shrink-0">
                    <UserAvatar
                        user={user}
                        size="xl"
                        isOwnProfile
                        onImageChange={(e) => handleImageUpload(e, 'profilePicture')}
                    />
                </div>

                <div className="mt-4 text-center md:text-left md:mt-0 flex-1 w-full">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                            <div>
                                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{user.firstName} {user.lastName}</h1>
                                <p className="text-gray-500 dark:text-gray-400 font-medium">@{user.nickname || 'Nessun nickname'}</p>
                                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                    {user.scoutCode && (
                                        <p className="text-[10px] text-scout-green dark:text-emerald-500 font-bold bg-green-50 dark:bg-emerald-900/20 px-2 py-0.5 rounded-full border border-green-100 dark:border-emerald-800/30">
                                            Socio: {user.scoutCode}
                                        </p>
                                    )}
                                    {user.groupName && (
                                        <p className="text-[10px] text-scout-brown dark:text-orange-500 font-bold bg-orange-50 dark:bg-orange-950/20 px-2 py-0.5 rounded-full border border-orange-100 dark:border-orange-900/30 uppercase flex items-center gap-1">
                                            {user.groupRole === 'capo_gruppo' && <Crown size={10} className="text-amber-500" />}
                                            {user.groupName} ({user.scoutZone})
                                        </p>
                                    )}
                                    {user.membershipStatus === 'attivo' && (
                                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                                            <CheckCircle2 size={10} /> Attivo in CoCa
                                        </span>
                                    )}
                                    {user.membershipStatus === 'in_attesa' && (
                                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 flex items-center gap-1">
                                            <Clock size={10} /> In attesa approvazione
                                        </span>
                                    )}
                                    {user.membershipStatus === 'uscito' && (
                                        <span className="text-[10px] font-bold text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full border border-gray-200 dark:border-gray-700">
                                            Servizio Concluso
                                        </span>
                                    )}
                                </div>
                            </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                            <button
                                onClick={handleOpenTransfer}
                                className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center justify-center gap-1.5 text-xs transition-all cursor-pointer"
                                title="Cambia Gruppo Scout o richiedi trasferimento"
                            >
                                <Compass size={15} />
                                Cambia Gruppo
                            </button>
                            <button
                                onClick={() => setIsEditing(true)}
                                className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 px-4 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center justify-center gap-1.5 text-xs transition-all cursor-pointer"
                            >
                                <Edit2 size={15} />
                                Modifica Profilo
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Level Progress */}
            <div className="mx-6 mb-8 bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
                <div className="flex justify-between items-end mb-2">
                    <div>
                        <span className="text-sm text-gray-500 dark:text-gray-400">Livello Attuale</span>
                        <h3 className="text-xl font-bold" style={{ color: levelInfo.current.color }}>{levelInfo.current.name}</h3>
                    </div>
                    <div className="text-right">
                        <span className="text-2xl font-bold text-gray-900 dark:text-white">{user.points}</span>
                        <span className="text-sm text-gray-400 dark:text-gray-500"> pt</span>
                    </div>
                </div>

                <div className="w-full bg-gray-100 dark:bg-gray-900 rounded-full h-3 mb-2 overflow-hidden">
                    <div
                        className="h-3 rounded-full transition-all duration-1000"
                        style={{ width: `${progressPercent}%`, backgroundColor: levelInfo.current.color }}
                    ></div>
                </div>

                {levelInfo.next && (
                    <p className="text-xs text-center text-gray-400 dark:text-gray-500">
                        Mancano <span className="font-bold text-gray-600 dark:text-gray-300">{levelInfo.pointsToNext}</span> punti per {levelInfo.next.name}
                    </p>
                )}
            </div>

            {/* Stats Grid */}
            <div className="mx-6 grid grid-cols-3 gap-3 mb-8">
                <div className="bg-scout-green/10 dark:bg-emerald-900/20 p-3 rounded-xl flex flex-col items-center justify-center">
                    <MapPin className="text-scout-green dark:text-emerald-500 mb-2" size={20} />
                    <span className="text-xl font-bold text-gray-900 dark:text-white">{user.locationsAdded}</span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider text-center">Aggiunti</span>
                </div>
                <div className="bg-scout-brown/10 dark:bg-amber-900/20 p-3 rounded-xl flex flex-col items-center justify-center">
                    <Edit2 className="text-scout-brown dark:text-amber-500 mb-2" size={20} />
                    <span className="text-xl font-bold text-gray-900 dark:text-white">{user.validationsGiven}</span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider text-center">Modificati</span>
                </div>
                <div className="bg-scout-blue/10 dark:bg-blue-900/20 p-3 rounded-xl flex flex-col items-center justify-center">
                    <Award className="text-scout-blue dark:text-blue-500 mb-2" size={20} />
                    <span className="text-xl font-bold text-gray-900 dark:text-white">{user.contributionsApproved}</span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider text-center">Approvati</span>
                </div>
            </div>

            {/* Sezione Formazione */}
            <div className="mx-6 mb-8 bg-white dark:bg-gray-800 p-6 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
                <h3 className="text-lg font-bold mb-4 flex items-center justify-between text-scout-brown dark:text-amber-500">
                    <span className="flex items-center gap-2">
                        <Award className="text-scout-green dark:text-emerald-500" />
                        Iter di Formazione Capi
                    </span>
                    {user.hasNominaCapo && (
                        <span className="bg-scout-green text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-sm">
                            Nomina a Capo ⚜️
                        </span>
                    )}
                </h3>
                
                {user.formazione && user.formazione.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {user.formazione.map((f, idx) => (
                            <div key={idx} className="bg-gray-55 dark:bg-gray-900/60 p-3 rounded-xl border border-gray-100 dark:border-gray-750 flex items-center justify-between">
                                <div>
                                    <h4 className="font-bold text-sm text-gray-800 dark:text-gray-200">{f.corso}</h4>
                                    <p className="text-xs text-gray-400">
                                        Concluso nel {f.mese ? `${new Date(2000, f.mese - 1).toLocaleString('it-IT', { month: 'long' })} ` : ''}{f.anno}
                                    </p>
                                </div>
                                <span className="text-lg">🎓</span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-gray-400 dark:text-gray-500 italic text-center py-4">
                        Nessun corso di formazione registrato nel profilo.
                    </p>
                )}
            </div>

            {/* Badges Section */}
            <div className="mx-6 mb-10">
                <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                    <Trophy className="text-yellow-500" />
                    I tuoi Badges
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                    {Object.entries(BADGES).map(([key, badge]) => {
                        const isEarned = user.badges.includes(key);
                        const currentStat = (user as any)[badge.statKey] || 0;
                        const progress = Math.min(currentStat, badge.goal);

                        return (
                            <div
                                key={key}
                                onClick={() => setSelectedBadge(badge)}
                                className={cn(
                                    "flex flex-col items-center text-center p-3 rounded-2xl border transition-all cursor-pointer active:scale-95",
                                    isEarned ? "bg-white dark:bg-gray-800 border-yellow-200 dark:border-yellow-900 shadow-sm" : "bg-gray-50 dark:bg-gray-900 border-gray-100 dark:border-gray-800 opacity-60"
                                )}
                            >
                                <div className={cn("text-3xl mb-1", !isEarned && "filter grayscale opacity-50")}>
                                    {badge.icon}
                                </div>
                                <span className={cn("text-[10px] font-bold leading-tight line-clamp-1", isEarned ? "text-gray-900 dark:text-gray-100" : "text-gray-400 dark:text-gray-600")}>
                                    {badge.name}
                                </span>

                                <div className="mt-2 w-full">
                                    <div className="text-[9px] text-gray-400 mb-1 flex justify-between">
                                        <span>{progress}/{badge.goal}</span>
                                        {isEarned && <CheckCircle size={8} className="text-green-500 dark:text-green-400" />}
                                    </div>
                                    <div className="h-1 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                                        <div
                                            className={cn("h-full rounded-full", isEarned ? "bg-yellow-400" : "bg-scout-blue/40")}
                                            style={{ width: `${(progress / badge.goal) * 100}%` }}
                                        ></div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Data & Settings Card */}
            <div className="mx-6 p-6 bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700">
                <div className="flex items-center justify-between">
                    <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                        <Settings className="text-scout-blue dark:text-blue-400" size={18} />
                        Impostazioni e Dati
                    </h3>
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 mb-4 leading-relaxed">
                    Gestisci il tuo tema, le notifiche, scarica i tuoi dati o configura estrazioni automatiche.
                </p>
                <button
                    onClick={() => navigate('/settings')}
                    className="w-full flex items-center justify-between bg-scout-blue/5 dark:bg-blue-900/20 border border-scout-blue/20 dark:border-blue-800/30 rounded-xl px-4 py-3 hover:bg-scout-blue/10 dark:hover:bg-blue-900/30 transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <Download size={16} className="text-scout-blue dark:text-blue-400" />
                        <span className="text-sm font-bold text-scout-blue dark:text-blue-400">Apri Impostazioni</span>
                    </div>
                    <span className="text-scout-blue dark:text-blue-400 text-xs font-black">→</span>
                </button>
            </div>

            {/* Logout Button */}
            <div className="mx-6 mt-12 mb-4">
                <button
                    onClick={async () => {
                        const hasPendingCambusa = hasAnyPendingCambusaOps(user?.id);
                        const msg = hasPendingCambusa
                            ? 'Hai spunte della cambusa salvate offline non ancora sincronizzate. Uscendo verranno rimosse dal dispositivo: vuoi davvero uscire?'
                            : 'Vuoi davvero uscire?';
                        if (confirm(msg)) {
                            await logoutUser();
                            window.location.href = '/login';
                        }
                    }}
                    className="w-full py-3 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-500 font-bold rounded-xl border border-red-100 dark:border-red-900/50 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                >
                    Esci dal Profilo
                </button>
            </div>

            {/* Delete Account Button */}
            <div className="mx-6 mb-10">
                <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="w-full py-2.5 text-gray-400 dark:text-gray-500 text-sm font-medium rounded-xl border border-dashed border-gray-200 dark:border-gray-700 hover:border-red-300 dark:hover:border-red-800 hover:text-red-500 dark:hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition-all flex items-center justify-center gap-2"
                >
                    <Trash2 size={15} />
                    Elimina il mio account
                </button>
            </div>

            {/* Delete Confirmation Modal */}
            {showDeleteConfirm && (
                <div className="fixed inset-0 bg-black/60 z-[80] flex items-center justify-center p-4" onClick={() => setShowDeleteConfirm(false)}>
                    <div className="bg-white dark:bg-gray-800 dark:border dark:border-gray-700 rounded-2xl w-full max-w-sm p-6 space-y-4 shadow-xl" onClick={e => e.stopPropagation()}>
                        <div className="text-center">
                            <div className="w-14 h-14 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-3">
                                <Trash2 size={24} className="text-red-500 dark:text-red-400" />
                            </div>
                            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Elimina Account</h2>
                            <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 leading-relaxed">
                                Questa azione è <strong>irreversibile</strong>. I tuoi dati del profilo verranno eliminati definitivamente.
                            </p>
                        </div>

                        <div className="bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-xl p-4">
                            <p className="text-xs font-bold text-red-600 dark:text-red-400 mb-2">Per confermare, scrivi <span className="bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 rounded font-mono">ELIMINA</span></p>
                            <input
                                type="text"
                                value={deleteConfirmText}
                                onChange={e => setDeleteConfirmText(e.target.value)}
                                placeholder="ELIMINA"
                                className="w-full p-2.5 border border-red-200 dark:border-red-800/50 rounded-lg text-sm outline-none focus:ring-2 focus:ring-red-500 dark:bg-gray-900 dark:text-white font-mono text-center tracking-widest"
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => { setShowDeleteConfirm(false); setDeleteConfirmText(''); }}
                                className="flex-1 py-2.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-bold rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                            >
                                Annulla
                            </button>
                            <button
                                disabled={deleteConfirmText !== 'ELIMINA' || deleting}
                                onClick={async () => {
                                    if (deleteConfirmText !== 'ELIMINA') return;
                                    setDeleting(true);
                                    try {
                                        await deleteUserProfile();
                                        window.location.href = '/login';
                                    } catch (err: any) {
                                        alert('Errore durante l\'eliminazione: ' + (err.message || err));
                                        setDeleting(false);
                                    }
                                }}
                                className="flex-1 py-2.5 bg-red-500 text-white font-bold rounded-xl hover:bg-red-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {deleting ? 'Eliminazione...' : 'Elimina'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Group Transfer Modal */}
            {showTransfer && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 max-w-md w-full shadow-2xl border border-gray-150 dark:border-gray-700 space-y-4 animate-in fade-in zoom-in-95 duration-200">
                        <div className="flex items-center justify-between">
                            <h3 className="font-black text-lg text-gray-900 dark:text-white flex items-center gap-2">
                                <Compass size={20} className="text-scout-green" />
                                Trasferimento Gruppo Scout
                            </h3>
                            <button 
                                type="button"
                                onClick={() => setShowTransfer(false)}
                                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 font-bold text-sm cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="p-3 bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-900/40 text-left text-xs text-amber-900 dark:text-amber-200 space-y-1">
                            <p className="font-extrabold flex items-center gap-1">
                                <AlertCircle size={14} /> Attenzione alla privacy:
                            </p>
                            <p className="text-[11px] leading-relaxed">
                                Se ti trasferisci a un nuovo gruppo, perderai l'accesso ai verbali, cambusa, inventario e dati riservati di <strong>{user.groupName}</strong>. 
                                Manterrai tutti i tuoi punti, i tuoi badge e i luoghi che hai censito.
                            </p>
                        </div>

                        <form onSubmit={handleExecuteTransfer} className="space-y-4">
                            <div>
                                <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">Nuovo Gruppo Scout</label>
                                <select
                                    value={selectedGroup ? String(selectedGroup.id) : ''}
                                    onChange={(e) => {
                                        const found = gruppi.find(g => String(g.id) === e.target.value);
                                        setSelectedGroup(found || null);
                                    }}
                                    className="w-full p-2.5 border border-gray-200 dark:border-gray-700 dark:bg-gray-900 rounded-xl text-xs md:text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-scout-green"
                                >
                                    <option value="">-- Seleziona Gruppo di Destinazione --</option>
                                    {gruppi.filter(g => String(g.id) !== user.groupId).map(g => (
                                        <option key={g.id} value={g.id}>
                                            {g.groupName} ({g.scoutZone} - {g.region})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="text-[10px] font-bold text-gray-400 uppercase mb-1 block">PIN del nuovo gruppo (opzionale)</label>
                                <input 
                                    type="text"
                                    value={transferPin}
                                    onChange={(e) => setTransferPin(e.target.value.toUpperCase())}
                                    placeholder="Es: TRANI1"
                                    className="w-full p-2.5 border border-gray-200 dark:border-gray-700 dark:bg-gray-900 rounded-xl text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-scout-green"
                                />
                                <p className="text-[10px] text-gray-400 mt-1">
                                    Con il PIN serviranno 2 approvazioni di capi del nuovo gruppo per sbloccare i dati riservati; senza PIN ne serviranno 4.
                                </p>
                            </div>

                            {transferError && (
                                <p className="text-xs text-red-500 font-bold">{transferError}</p>
                            )}

                            <div className="flex gap-2 justify-end pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowTransfer(false)}
                                    className="px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs font-bold rounded-xl cursor-pointer"
                                >
                                    Annulla
                                </button>
                                <button
                                    type="submit"
                                    disabled={!selectedGroup || transferLoading}
                                    className="px-5 py-2 bg-scout-green text-white text-xs font-bold rounded-xl hover:bg-scout-green-dark disabled:opacity-50 cursor-pointer shadow-xs"
                                >
                                    {transferLoading ? 'Trasferimento...' : 'Conferma Trasferimento'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
