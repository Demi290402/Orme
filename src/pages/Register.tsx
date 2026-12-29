import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { UserPlus, ChevronDown, Plus, Check, AlertCircle, Camera } from 'lucide-react';
import { registerUser, getGruppiScout, GruppoScout } from '@/lib/data';
import { compressAvatar } from '@/lib/imageCompression';
import { Scout3DCtaButton, ScoutCornerDrapeSvg, ScoutCrestSvg } from '@/components/ui/ScoutTactile';
import { cn } from '@/lib/utils';

// =====================================================
// VALIDATION HELPERS
// =====================================================
const ITALIAN_REGIONS = [
    'Abruzzo', 'Basilicata', 'Calabria', 'Campania', 'Emilia-Romagna',
    'Friuli-Venezia Giulia', 'Lazio', 'Liguria', 'Lombardia', 'Marche',
    'Molise', 'Piemonte', 'Puglia', 'Sardegna', 'Sicilia', 'Toscana',
    'Trentino-Alto Adige', 'Umbria', "Valle d'Aosta", 'Veneto'
];

type FieldErrors = Record<string, string>;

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
    if (!val.trim()) return ''; // optional
    if (val.trim().length < 2) return 'Totem deve avere almeno 2 caratteri';
    if (!/^[a-zA-ZÀ-ÿ0-9\s'\-]+$/.test(val.trim())) return 'Totem può contenere solo lettere e numeri';
    return '';
}

function validatePassword(val: string): string {
    if (!val) return 'Password obbligatoria';
    if (val.length < 8) return 'La password deve avere almeno 8 caratteri';
    if (!/[0-9]/.test(val)) return 'La password deve contenere almeno un numero';
    return '';
}

function validateGroupField(val: string, label: string): string {
    if (!val.trim()) return `${label} obbligatorio`;
    if (val.trim().length > 80) return `${label} troppo lungo (max 80 caratteri)`;
    if (/[<>"'%;()&+]/.test(val)) return `${label} contiene caratteri non ammessi`;
    return '';
}

// =====================================================
// CUSTOM DROPDOWN WITH "ADD NEW" OPTION
// =====================================================
interface CascadeDropdownProps {
    label: string;
    placeholder: string;
    options: string[];
    value: string;
    onChange: (val: string) => void;
    disabled?: boolean;
    error?: string;
    addNewLabel?: string;
    onAddNew?: (val: string) => Promise<void>;
    addNewPlaceholder?: string;
}

function CascadeDropdown({ label, placeholder, options, value, onChange, disabled, error, addNewLabel, onAddNew, addNewPlaceholder }: CascadeDropdownProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [isAdding, setIsAdding] = useState(false);
    const [newValue, setNewValue] = useState('');
    const [addError, setAddError] = useState('');
    const [saving, setSaving] = useState(false);

    const handleAddNew = async () => {
        if (!newValue.trim()) return;
        const err = validateGroupField(newValue, label);
        if (err) { setAddError(err); return; }
        setSaving(true);
        try {
            await onAddNew!(newValue.trim());
            onChange(newValue.trim());
            setIsAdding(false);
            setNewValue('');
            setIsOpen(false);
        } catch (e: any) {
            setAddError(e.message || 'Errore');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="relative">
            <label className={cn("block text-xs font-bold mb-1", disabled ? "text-gray-300 dark:text-gray-600" : "text-gray-600 dark:text-gray-300")}>{label}*</label>
            <button
                type="button"
                disabled={disabled}
                onClick={() => { if (!disabled) setIsOpen(!isOpen); }}
                className={cn(
                    "w-full p-2.5 rounded-lg border text-left flex items-center justify-between text-sm transition-all",
                    disabled ? "bg-gray-50 dark:bg-gray-700/50 text-gray-300 dark:text-gray-600 border-gray-100 dark:border-gray-700 cursor-not-allowed" : "bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-600 hover:border-scout-brown cursor-pointer dark:text-gray-200",
                    error ? "border-red-300" : "",
                    isOpen ? "border-scout-brown ring-2 ring-scout-brown/20" : ""
                )}
            >
                <span className={value ? "text-gray-800 dark:text-gray-100 font-medium" : "text-gray-400"}>{value || placeholder}</span>
                <ChevronDown size={14} className={cn("transition-transform", isOpen ? "rotate-180" : "", disabled ? "text-gray-200" : "text-gray-400")} />
            </button>
            {error && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11} />{error}</p>}

            {isOpen && !disabled && (
                <div className="absolute z-50 w-full mt-1 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-600 shadow-xl overflow-hidden">
                    <div className="max-h-48 overflow-y-auto">
                        {options.length === 0 && (
                            <div className="px-3 py-4 text-center text-[12px] text-gray-400 italic">Nessuna opzione disponibile</div>
                        )}
                        {options.map(opt => (
                            <button
                                key={opt}
                                type="button"
                                onClick={() => { onChange(opt); setIsOpen(false); }}
                                className={cn(
                                    "w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center justify-between",
                                    value === opt ? "bg-scout-brown/10 text-scout-brown font-bold" : "hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                                )}
                            >
                                {opt}
                                {value === opt && <Check size={14} className="text-scout-brown" />}
                            </button>
                        ))}
                    </div>
                    {onAddNew && (
                        <div className="border-t border-gray-100 dark:border-gray-700">
                            {!isAdding ? (
                                <button
                                    type="button"
                                    onClick={() => setIsAdding(true)}
                                    className="w-full text-left px-4 py-2.5 text-sm text-scout-brown font-bold flex items-center gap-2 hover:bg-scout-brown/5 transition-colors"
                                >
                                    <Plus size={14} />{addNewLabel}
                                </button>
                            ) : (
                                <div className="p-3 space-y-2">
                                    <input
                                        autoFocus
                                        type="text"
                                        value={newValue}
                                        onChange={e => { setNewValue(e.target.value); setAddError(''); }}
                                        placeholder={addNewPlaceholder}
                                        className="w-full p-2 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-scout-brown"
                                    />
                                    {addError && <p className="text-red-500 text-[11px]">{addError}</p>}
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={handleAddNew}
                                            disabled={saving}
                                            className="flex-1 bg-scout-brown text-white text-xs font-bold py-1.5 rounded-lg hover:bg-amber-900 transition-colors disabled:opacity-50"
                                        >
                                            {saving ? 'Salvataggio...' : 'Aggiungi'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { setIsAdding(false); setNewValue(''); setAddError(''); }}
                                            className="flex-1 bg-gray-100 text-gray-600 text-xs font-bold py-1.5 rounded-lg hover:bg-gray-200 transition-colors"
                                        >
                                            Annulla
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// =====================================================
// INPUT WITH VALIDATION
// =====================================================
function ValidatedInput({ label, type = 'text', value, onChange, error, placeholder, required = true, hint }: {
    label: string; type?: string; value: string; onChange: (v: string) => void;
    error?: string; placeholder?: string; required?: boolean; hint?: string;
}) {
    return (
        <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{label}{required && '*'}</label>
            {hint && <p className="text-[11px] text-gray-400 mb-1">{hint}</p>}
            <input
                type={type}
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                className={cn(
                    "w-full p-3 rounded-xl border outline-none focus:ring-2 transition-all dark:text-white dark:placeholder-gray-400",
                    error
                        ? "border-red-300 bg-red-50 dark:bg-red-900/20 dark:border-red-700 focus:ring-red-200"
                        : "border-gray-200 dark:border-gray-600 dark:bg-gray-700 focus:ring-scout-green focus:border-scout-green"
                )}
            />
            {error && <p className="text-red-500 text-[11px] mt-1 flex items-center gap-1"><AlertCircle size={11} />{error}</p>}
        </div>
    );
}

// =====================================================
// REGISTER PAGE
// =====================================================
export default function Register() {
    const navigate = useNavigate();

    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        nickname: '',
        email: '',
        password: '',
        confirmPassword: '',
    });

    const [region, setRegion] = useState('');
    const [scoutZone, setScoutZone] = useState('');
    const [groupName, setGroupName] = useState('');
    const [joinCodeInput, setJoinCodeInput] = useState('');
    const [profilePicture, setProfilePicture] = useState<string>('');

    const [formazione, setFormazione] = useState<{ corso: string; anno: string; mese: string }[]>([]);
    const [hasNominaCapo, setHasNominaCapo] = useState(false);

    const [gruppi, setGruppi] = useState<GruppoScout[]>([]);
    const [loadingGruppi, setLoadingGruppi] = useState(true);

    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [submitError, setSubmitError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const compressed = await compressAvatar(file);
                setProfilePicture(compressed);
            } catch (err) {
                console.error('Errore compressione immagine profilo:', err);
            }
        }
    };

    // Load existing groups from DB
    useEffect(() => {
        getGruppiScout().then(g => { setGruppi(g); setLoadingGruppi(false); });
    }, []);

    // Derived options for cascading dropdowns
    const regionOptions = [...new Set([
        ...ITALIAN_REGIONS,
        ...gruppi.map(g => g.region)
    ])].sort();

    const zoneOptions = [...new Set(
        gruppi.filter(g => g.region === region).map(g => g.scoutZone)
    )].sort();

    const groupOptions = [...new Set(
        gruppi.filter(g => g.region === region && g.scoutZone === scoutZone).map(g => g.groupName)
    )].sort();

    // Reset downstream when upstream changes
    const handleRegionChange = (val: string) => {
        setRegion(val);
        setScoutZone('');
        setGroupName('');
        setFieldErrors(prev => ({ ...prev, region: '', scoutZone: '', groupName: '' }));
    };

    const handleZoneChange = (val: string) => {
        setScoutZone(val);
        setGroupName('');
        setFieldErrors(prev => ({ ...prev, scoutZone: '', groupName: '' }));
    };

    const handleGroupChange = (val: string) => {
        setGroupName(val);
        setFieldErrors(prev => ({ ...prev, groupName: '' }));
    };

    // Add new zone (requires region already set)
    const handleAddZone = async (val: string) => {
        // Just update local state, actual group creation happens with group selection
        setGruppi(prev => [...prev, { id: -1, region, scoutZone: val, groupName: '' }]);
    };

    // Add new group (registered locally; created server-side via RPC after auth signUp)
    const handleAddGroup = async (val: string) => {
        const clean = val.trim();
        setGruppi(prev => [
            ...prev.filter(g => g.id !== -1 || g.groupName !== ''),
            { id: -1, region, scoutZone, groupName: clean },
        ]);
    };

    // Validate all fields
    const validate = (): boolean => {
        const errors: FieldErrors = {
            firstName: validateName(formData.firstName, 'Nome'),
            lastName: validateName(formData.lastName, 'Cognome'),
            nickname: validateNickname(formData.nickname),
            email: validateEmail(formData.email),
            password: validatePassword(formData.password),
            confirmPassword: formData.confirmPassword !== formData.password ? 'Le password non corrispondono' : '',
            region: validateGroupField(region, 'Regione'),
            scoutZone: validateGroupField(scoutZone, 'Zona'),
            groupName: validateGroupField(groupName, 'Gruppo'),
        };
        setFieldErrors(errors);
        return Object.values(errors).every(e => !e);
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitError('');
        if (!validate()) return;

        setSubmitting(true);
        try {
            // Se il gruppo non esiste nella directory pubblica, viene creato lato server dopo auth.signUp
            const existingGroup = gruppi.find(
                g => g.id > 0 && g.region === region && g.scoutZone === scoutZone && g.groupName === groupName
            );
            const isGroupCreator = !existingGroup;

            await registerUser({
                firstName: formData.firstName.trim(),
                lastName: formData.lastName.trim(),
                nickname: formData.nickname.trim(),
                profilePicture: profilePicture || undefined,
                email: formData.email.trim().toLowerCase(),
                password: formData.password,
                region,
                scoutZone,
                groupName,
                groupId: existingGroup ? String(existingGroup.id) : '',
                formazione: formazione.map(f => ({
                    corso: f.corso,
                    anno: parseInt(f.anno),
                    mese: f.mese ? parseInt(f.mese) : undefined
                })).filter(f => !isNaN(f.anno)),
                hasNominaCapo,
                joinCodeInput: joinCodeInput.trim() || undefined,
                isGroupCreator
            });
            alert('Registrazione completata! Controlla la tua email per confermare l\'account prima di accedere.');
            navigate('/login');
        } catch (err: any) {
            setSubmitError(err.message || 'Errore durante la registrazione');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-scout-beige-light dark:bg-gray-900 p-4 pt-12">
            <div className="orme-3d-panel relative overflow-visible bg-white dark:bg-gray-800 p-8 rounded-3xl w-full max-w-md border-2 border-emerald-300/90 dark:border-emerald-800 mb-12">
                <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0 overflow-hidden rounded-tr-3xl">
                    <ScoutCornerDrapeSvg type="footprints" color="amber" active={false} className="w-24 h-16" />
                </span>
                <span className="pointer-events-none absolute -top-4 left-6 z-10">
                    <ScoutCrestSvg type="wolf_ears" active={true} className="w-11 h-7" />
                </span>

                <div className="flex justify-center mb-6">
                    <div className="bg-scout-brown p-4 rounded-2xl border-2 border-[#3B1602] shadow-[0_4px_0_#3B1602]">
                        <UserPlus size={36} className="text-white" />
                    </div>
                </div>

                <h1 className="text-2xl font-black text-center text-scout-green dark:text-emerald-400 mb-1.5">
                    Unisciti al Cammino
                </h1>
                <p className="text-center text-sm font-medium text-gray-600 dark:text-gray-300 mb-6">
                    Crea il tuo profilo scout per entrare nella tua Comunità Capi.
                </p>

                {submitError && (
                    <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-center text-sm font-bold border border-red-100 flex items-center gap-2">
                        <AlertCircle size={16} className="shrink-0" />{submitError}
                    </div>
                )}

                <form onSubmit={handleRegister} className="space-y-4" noValidate>
                    {/* Foto Profilo (Opzionale) */}
                    <div className="flex flex-col items-center justify-center pb-2">
                        <label className="relative group cursor-pointer block">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-scout-green/30 group-hover:border-scout-green transition-all shadow-md bg-gray-50 dark:bg-gray-700 flex items-center justify-center">
                                {profilePicture ? (
                                    <img src={profilePicture} alt="Foto profilo" className="w-full h-full object-cover" />
                                ) : (
                                    <div className="flex flex-col items-center justify-center text-gray-400 dark:text-gray-400">
                                        <Camera size={30} className="mb-1" />
                                        <span className="text-[9px] font-bold uppercase tracking-wider">Foto</span>
                                    </div>
                                )}
                            </div>
                            <div className="absolute bottom-0 right-0 p-2 bg-scout-green text-white rounded-full shadow-md group-hover:scale-110 transition-transform">
                                <Camera size={13} />
                            </div>
                            <input 
                                type="file" 
                                accept="image/*" 
                                className="hidden" 
                                onChange={handleImageUpload}
                            />
                        </label>
                        <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400 mt-2">
                            Foto Profilo (consigliata)
                        </p>
                        <p className="text-[10px] text-gray-400 text-center">
                            Aiuta i capi della tua CoCa a riconoscerti se accedi senza codice
                        </p>
                    </div>

                    {/* Nome e Cognome */}
                    <div className="grid grid-cols-2 gap-4">
                        <ValidatedInput
                            label="Nome"
                            value={formData.firstName}
                            onChange={v => setFormData(p => ({ ...p, firstName: v }))}
                            error={fieldErrors.firstName}
                        />
                        <ValidatedInput
                            label="Cognome"
                            value={formData.lastName}
                            onChange={v => setFormData(p => ({ ...p, lastName: v }))}
                            error={fieldErrors.lastName}
                        />
                    </div>

                    {/* Nickname */}
                    <ValidatedInput
                        label="Nickname (Totem)"
                        value={formData.nickname}
                        onChange={v => setFormData(p => ({ ...p, nickname: v }))}
                        error={fieldErrors.nickname}
                        required={false}
                        hint="Facoltativo — il nome con cui sei conosciuto nel gruppo"
                    />

                    {/* Dati Gruppo Scout */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-700/50 border border-gray-100 dark:border-gray-600 rounded-2xl space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold text-scout-brown dark:text-amber-400 uppercase tracking-wider">
                                Gruppo Scout di Appartenenza
                            </h3>
                            <span className="text-[10px] font-bold text-scout-green dark:text-emerald-400 bg-scout-green/10 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                                Censisci o Scegli
                            </span>
                        </div>

                        {/* Banner Informativo per Invitati e Nuovi Capi */}
                        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-xl p-3.5 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed space-y-1.5 shadow-xs">
                            <p className="font-black text-emerald-950 dark:text-emerald-300 flex items-center gap-1.5">
                                <span>⚜️</span> Sei stato invitato su Orme da un altro capo?
                            </p>
                            <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                                Scegli liberamente la tua <strong>Regione, Zona e Gruppo AGESCI</strong>. Se il tuo gruppo non è presente nell'elenco, aprilo e seleziona <em>"+ Aggiungi nuovo gruppo"</em> per crearlo e diventarne il capo fondatore!
                            </p>
                            <p className="text-[10px] text-gray-500 dark:text-gray-400 pt-0.5">
                                *Se conosci il Codice fornito dai tuoi Capi Gruppo, inseriscilo qui sotto per entrare immediatamente senza attesa. Senza codice, potrai comunque registrarti e attendere l'approvazione di 2 capi.
                            </p>
                        </div>

                        {loadingGruppi ? (
                            <div className="text-center text-sm text-gray-400 py-4">Caricamento gruppi...</div>
                        ) : (
                            <>
                                {/* Regione */}
                                <CascadeDropdown
                                    label="Regione"
                                    placeholder="Seleziona regione..."
                                    options={regionOptions}
                                    value={region}
                                    onChange={handleRegionChange}
                                    error={fieldErrors.region}
                                    addNewLabel="Aggiungi nuova regione"
                                    addNewPlaceholder="Es: Puglia"
                                    onAddNew={async (val) => { setRegion(val); }}
                                />

                                {/* Zona */}
                                <CascadeDropdown
                                    label="Zona"
                                    placeholder="Prima seleziona la regione..."
                                    options={zoneOptions}
                                    value={scoutZone}
                                    onChange={handleZoneChange}
                                    disabled={!region}
                                    error={fieldErrors.scoutZone}
                                    addNewLabel="Aggiungi nuova zona"
                                    addNewPlaceholder="Es: Bari Sud"
                                    onAddNew={handleAddZone}
                                />

                                {/* Gruppo */}
                                <CascadeDropdown
                                    label="Gruppo"
                                    placeholder="Prima seleziona la zona..."
                                    options={groupOptions}
                                    value={groupName}
                                    onChange={handleGroupChange}
                                    disabled={!region || !scoutZone}
                                    error={fieldErrors.groupName}
                                    addNewLabel="Aggiungi nuovo gruppo"
                                    addNewPlaceholder="Es: Turi 1"
                                    onAddNew={handleAddGroup}
                                />

                                <p className="text-[11px] text-gray-400 dark:text-gray-400">
                                    💡 <em>Il tuo gruppo non compare?</em> Seleziona <strong>"+ Aggiungi nuovo gruppo"</strong> per crearlo subito.
                                </p>

                                {/* PIN di Gruppo */}
                                {groupName && (
                                    <div className="pt-2 border-t border-gray-200 dark:border-gray-600">
                                        <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 mb-1">
                                            Codice di Accesso CoCa (PIN del gruppo)
                                        </label>
                                        <input 
                                            type="text"
                                            value={joinCodeInput}
                                            onChange={e => setJoinCodeInput(e.target.value.toUpperCase())}
                                            placeholder="Es: TRANI1 (facoltativo)"
                                            className="w-full p-2.5 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-700 text-xs md:text-sm font-bold uppercase tracking-wider outline-none focus:border-scout-brown dark:text-white"
                                        />
                                        <p className="text-[11px] text-gray-400 mt-1">
                                            💡 Se inserisci il PIN della CoCa, accedi <strong>immediatamente</strong> alla Comunità Capi. Senza PIN, serviranno <strong>2 approvazioni</strong> da parte di capi attivi del gruppo.
                                        </p>
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Storico Formazione Capi */}
                    <div className="p-4 bg-gray-50 dark:bg-gray-700/50 border border-gray-100 dark:border-gray-600 rounded-2xl space-y-4">
                        <h3 className="text-xs font-bold text-scout-brown dark:text-amber-400 uppercase tracking-wider">Iter di Formazione Capi</h3>
                        <p className="text-[11px] text-gray-400 dark:text-gray-400">Aggiungi i campi di formazione metodologica vissuti e indica se hai ricevuto la Nomina a Capo.</p>
                        
                        <label className="flex items-center gap-2 cursor-pointer bg-white dark:bg-gray-800 p-2.5 rounded-xl border border-gray-200 dark:border-gray-600">
                            <input
                                type="checkbox"
                                checked={hasNominaCapo}
                                onChange={e => setHasNominaCapo(e.target.checked)}
                                className="w-5 h-5 text-scout-green rounded focus:ring-scout-green"
                            />
                            <span className="text-sm font-bold dark:text-gray-200">Nomina a Capo</span>
                        </label>

                        <div className="space-y-2">
                            {formazione.map((f, idx) => (
                                <div key={idx} className="flex gap-2 items-center bg-white dark:bg-gray-800 p-2.5 rounded-xl border border-gray-200 dark:border-gray-600">
                                    <select
                                        value={f.corso}
                                        onChange={e => {
                                            const newFormazione = [...formazione];
                                            newFormazione[idx].corso = e.target.value;
                                            setFormazione(newFormazione);
                                        }}
                                        className="flex-1 p-2 bg-gray-55 dark:bg-gray-700 border border-gray-100 dark:border-gray-700 rounded-lg text-xs outline-none focus:ring-1 focus:ring-scout-green dark:text-white"
                                    >
                                        {['CFT', 'CFM LC', 'CFM EG', 'CFM RS', 'CFA', 'Campo Bibbia', 'CAM LC', 'CAM EG', 'CAM RS'].map(c => (
                                            <option key={c} value={c}>{c}</option>
                                        ))}
                                    </select>
                                    <input
                                        type="number"
                                        placeholder="Anno*"
                                        value={f.anno}
                                        onChange={e => {
                                            const newFormazione = [...formazione];
                                            newFormazione[idx].anno = e.target.value;
                                            setFormazione(newFormazione);
                                        }}
                                        required
                                        className="w-20 p-2 bg-gray-55 dark:bg-gray-700 border border-gray-100 dark:border-gray-700 rounded-lg text-xs outline-none focus:ring-1 focus:ring-scout-green dark:text-white"
                                    />
                                    <select
                                        value={f.mese}
                                        onChange={e => {
                                            const newFormazione = [...formazione];
                                            newFormazione[idx].mese = e.target.value;
                                            setFormazione(newFormazione);
                                        }}
                                        className="w-24 p-2 bg-gray-55 dark:bg-gray-700 border border-gray-100 dark:border-gray-700 rounded-lg text-xs outline-none focus:ring-1 focus:ring-scout-green dark:text-white"
                                    >
                                        <option value="">Mese</option>
                                        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                            <option key={m} value={m}>{new Date(2000, m - 1).toLocaleString('it-IT', { month: 'long' })}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => setFormazione(formazione.filter((_, i) => i !== idx))}
                                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                    >
                                        <span className="text-xs">Rimuovi</span>
                                    </button>
                                </div>
                            ))}
                            <button
                                type="button"
                                onClick={() => setFormazione([...formazione, { corso: 'CFT', anno: '', mese: '' }])}
                                className="w-full bg-scout-green/10 text-scout-green font-bold text-xs py-2 rounded-xl hover:bg-scout-green/20 transition-all border border-dashed border-scout-green/30"
                            >
                                + Aggiungi Corso di Formazione
                            </button>
                        </div>
                    </div>

                    {/* Email */}
                    <ValidatedInput
                        label="Email"
                        type="email"
                        value={formData.email}
                        onChange={v => setFormData(p => ({ ...p, email: v }))}
                        error={fieldErrors.email}
                    />

                    {/* Password */}
                    <ValidatedInput
                        label="Password"
                        type="password"
                        value={formData.password}
                        onChange={v => setFormData(p => ({ ...p, password: v }))}
                        error={fieldErrors.password}
                        placeholder="Minimo 8 caratteri, almeno 1 numero"
                        hint="Minimo 8 caratteri, almeno un numero"
                    />

                    {/* Conferma Password */}
                    <ValidatedInput
                        label="Conferma Password"
                        type="password"
                        value={formData.confirmPassword}
                        onChange={v => setFormData(p => ({ ...p, confirmPassword: v }))}
                        error={fieldErrors.confirmPassword}
                        placeholder="••••••••"
                    />

                    <Scout3DCtaButton
                        type="submit"
                        color="emerald"
                        size="lg"
                        drape="pine"
                        chevronFlow={true}
                        disabled={submitting}
                        className="w-full mt-4"
                    >
                        {submitting ? 'Registrazione in corso...' : 'Registrati'}
                    </Scout3DCtaButton>
                </form>

                <p className="text-center mt-6 text-sm text-gray-500 dark:text-gray-400">
                    Hai già un account? <Link to="/login" className="text-scout-brown dark:text-amber-400 font-bold hover:underline">Accedi</Link>
                </p>
            </div>
        </div>
    );
}
