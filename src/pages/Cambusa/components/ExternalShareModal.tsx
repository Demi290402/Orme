import { useEffect, useState } from 'react';
import {
    Check,
    Copy,
    Link2,
    Loader2,
    MessageCircle,
    ShieldCheck,
    ShoppingBasket,
    Trash2,
    Utensils,
    X,
} from 'lucide-react';
import {
    CambusaExternalShareEntry,
    CreatedExternalShareResult,
    createPlanExternalShare,
    ExternalShareScope,
    listPlanExternalShares,
    revokePlanExternalShare,
} from '@/lib/cambusa/externalShareService';
import { cn } from '@/lib/utils';

interface ExternalShareModalProps {
    pianoId: string;
    planTitle: string;
    onClose: () => void;
}

/**
 * Gestione link di condivisione sicuri per collaboratori esterni alla Co.Ca.
 * (genitori o cambusieri): accesso isolato alla SOLA cambusa selezionata,
 * zero accesso al resto di Orme, scadenza automatica e revoca in 1 clic.
 */
export function ExternalShareModal({ pianoId, planTitle, onClose }: ExternalShareModalProps) {
    const [shares, setShares] = useState<CambusaExternalShareEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [label, setLabel] = useState('Genitori / Cambusieri cucina');
    const [scope, setScope] = useState<ExternalShareScope>('menu_e_spesa');
    const [expiresDays, setExpiresDays] = useState(30);
    const [creating, setCreating] = useState(false);
    const [createdShare, setCreatedShare] = useState<CreatedExternalShareResult | null>(null);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refreshShares = async () => {
        setLoading(true);
        try {
            const list = await listPlanExternalShares(pianoId);
            setShares(list);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void refreshShares();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pianoId]);

    const handleCreate = async () => {
        setCreating(true);
        setError(null);
        setCreatedShare(null);
        try {
            const res = await createPlanExternalShare({
                pianoId,
                label,
                scope,
                expiresDays,
            });
            if (!res.ok) {
                setError(res.error);
                return;
            }
            setCreatedShare(res.share);
            await refreshShares();
        } finally {
            setCreating(false);
        }
    };

    const handleCopy = async (url: string) => {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2500);
        } catch {
            // fallback handled by selectable text input
        }
    };

    const handleRevoke = async (id: string) => {
        const ok = await revokePlanExternalShare(id);
        if (ok) {
            setShares((prev) =>
                prev.map((s) => (s.id === id ? { ...s, revokedAt: new Date().toISOString() } : s))
            );
        }
    };

    const activeShares = shares.filter(
        (s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now()
    );

    return (
        <div
            className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="external-share-modal-title"
        >
            <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-scout-green-dark dark:text-emerald-300">
                            <Link2 size={15} aria-hidden="true" />
                            <span>Collaboratori esterni alla Comunità Capi</span>
                        </div>
                        <h2 id="external-share-modal-title" className="text-xl font-black text-gray-900 dark:text-white mt-0.5">
                            Condividi «{planTitle}» con genitori o cuochi esterni
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Chiudi finestra condivisione esterni"
                        className="min-w-[44px] min-h-[44px] rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Garanzia di isolamento */}
                <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 p-3.5 flex items-start gap-2.5 text-xs">
                    <ShieldCheck size={18} className="text-scout-green shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-emerald-950 dark:text-emerald-100 leading-relaxed">
                        <strong>Accesso isolato al 100%:</strong> chi apre questo link lavora solo su questa singola cambusa senza account Orme e <strong>non può vedere</strong> calendario, verbali, inventario, liste d&apos;attesa, altri eventi o profili della Comunità Capi.
                    </p>
                </div>

                {error && (
                    <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-200">
                        {error}
                    </div>
                )}

                {/* Creazione nuovo link */}
                <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-[#FAF8F4] dark:bg-gray-900/50 p-4 space-y-3.5">
                    <label className="block space-y-1">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                            Etichetta del link (es. chi aiuta)
                        </span>
                        <input
                            type="text"
                            value={label}
                            onChange={(e) => setLabel(e.target.value)}
                            placeholder="Es. Genitori Cucina VdB, Cambusieri esterni..."
                            className="w-full min-h-[44px] px-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm font-semibold text-gray-900 dark:text-white"
                        />
                    </label>

                    <div className="space-y-1.5">
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                            Livello di gestione per questo evento
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <button
                                type="button"
                                onClick={() => setScope('menu_e_spesa')}
                                aria-pressed={scope === 'menu_e_spesa'}
                                className={cn(
                                    'rounded-2xl border p-3 text-left transition-colors cursor-pointer space-y-1',
                                    scope === 'menu_e_spesa'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white'
                                )}
                            >
                                <p className="text-xs font-black flex items-center gap-1.5">
                                    <Utensils size={14} aria-hidden="true" />
                                    <span>In toto: Menu + Spesa</span>
                                </p>
                                <p className={cn('text-[11px] leading-snug', scope === 'menu_e_spesa' ? 'text-white/85' : 'text-gray-500 dark:text-gray-400')}>
                                    Gestisce portate, menu, lista spesa, spunte e prezzi solo per questo evento.
                                </p>
                            </button>

                            <button
                                type="button"
                                onClick={() => setScope('solo_spesa')}
                                aria-pressed={scope === 'solo_spesa'}
                                className={cn(
                                    'rounded-2xl border p-3 text-left transition-colors cursor-pointer space-y-1',
                                    scope === 'solo_spesa'
                                        ? 'bg-scout-green text-white border-scout-green shadow-xs'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white'
                                )}
                            >
                                <p className="text-xs font-black flex items-center gap-1.5">
                                    <ShoppingBasket size={14} aria-hidden="true" />
                                    <span>In parte: Solo Spesa</span>
                                </p>
                                <p className={cn('text-[11px] leading-snug', scope === 'solo_spesa' ? 'text-white/85' : 'text-gray-500 dark:text-gray-400')}>
                                    Vede e spunta solo la lista articoli, inserisce prezzi e aggiunge extra.
                                </p>
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-200">
                            <span>Scadenza automatica:</span>
                            <select
                                value={expiresDays}
                                onChange={(e) => setExpiresDays(Number(e.target.value))}
                                className="min-h-[40px] px-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-bold"
                            >
                                <option value={7}>7 giorni</option>
                                <option value={30}>30 giorni</option>
                                <option value={60}>60 giorni</option>
                            </select>
                        </label>

                        <button
                            type="button"
                            disabled={creating}
                            onClick={() => void handleCreate()}
                            className="min-h-[44px] px-4 rounded-xl bg-scout-green hover:bg-scout-green-dark disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                            {creating ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                            <span>Genera link sicuro</span>
                        </button>
                    </div>
                </div>

                {/* Link appena generato (visibile in chiaro una sola volta) */}
                {createdShare && (
                    <div className="rounded-2xl border-2 border-scout-green bg-emerald-50/70 dark:bg-emerald-950/40 p-4 space-y-2.5">
                        <p className="text-xs font-black text-scout-green-dark dark:text-emerald-300">
                            Link pronto per «{createdShare.label}» (copialo ora: per sicurezza non verrà mostrato di nuovo in chiaro)
                        </p>
                        <input
                            type="text"
                            readOnly
                            value={createdShare.shareUrl}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-gray-900 text-xs font-mono text-gray-900 dark:text-white"
                        />
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => void handleCopy(createdShare.shareUrl)}
                                className="min-h-[40px] px-3.5 rounded-xl bg-scout-green text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                {copied ? <Check size={14} /> : <Copy size={14} />}
                                <span>{copied ? 'Copiato!' : 'Copia link'}</span>
                            </button>
                            <a
                                href={`https://wa.me/?text=${encodeURIComponent(
                                    `Ciao! Ecco il link diretto per aiutarci con la cambusa «${planTitle}»: ${createdShare.shareUrl}`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[40px] px-3.5 rounded-xl bg-[#25D366] text-gray-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                            >
                                <MessageCircle size={14} aria-hidden="true" />
                                <span>Invia su WhatsApp</span>
                            </a>
                        </div>
                    </div>
                )}

                {/* Link attivi revocabili */}
                <div className="space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                        Link esterni attivi ({activeShares.length})
                    </h3>
                    {loading ? (
                        <p className="text-xs text-gray-500">Caricamento link attivi...</p>
                    ) : activeShares.length === 0 ? (
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            Nessun collaboratore esterno attivo per questa cambusa.
                        </p>
                    ) : (
                        <div className="space-y-2">
                            {activeShares.map((sh) => (
                                <div
                                    key={sh.id}
                                    className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 flex items-center justify-between gap-3 bg-gray-50/70 dark:bg-gray-900/40"
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                                            {sh.label}
                                        </p>
                                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                            {sh.scope === 'menu_e_spesa' ? 'Menu + Spesa' : 'Solo Spesa'} · scade il{' '}
                                            {new Date(sh.expiresAt).toLocaleDateString('it-IT')}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void handleRevoke(sh.id)}
                                        className="min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                                    >
                                        <Trash2 size={13} />
                                        <span>Revoca</span>
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
