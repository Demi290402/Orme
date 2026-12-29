import { MapPin, Tent, BedDouble, AlertCircle, Wrench, Ban, Star, Home, Euro, HelpCircle } from 'lucide-react';
import { Location, PricingInfo } from '@/types';
import { Link } from 'react-router-dom';
import { cn, getStalenessInfo } from '@/lib/utils';
import { formatProvinceLabel, hasVerifiedLocationCoordinates } from '@/lib/locationSearch';
import { ScoutCornerDrapeSvg } from '@/components/ui/ScoutTactile';

interface LocationCardProps {
    location: Location;
    unreadModificationsCount?: number;
}

const availabilityConfig = {
    maintenance: {
        banner: 'bg-amber-600 text-white dark:bg-amber-700',
        text: 'text-white',
        icon: Wrench,
        label: 'In Manutenzione',
    },
    closed: {
        banner: 'bg-red-700 text-white dark:bg-red-800',
        text: 'text-white',
        icon: Ban,
        label: 'Momentaneamente Chiuso',
    },
};

function formatPriceSummary(pricing?: PricingInfo): string | null {
    if (!pricing) return null;
    if (typeof pricing.basePrice === 'number' && pricing.basePrice > 0) {
        const targetStr = pricing.target === 'per_group' ? 'gruppo' : 'persona';
        const unitStr = pricing.unit === 'per_day' ? 'giorno' : 'notte';
        return `${pricing.basePrice} € / ${targetStr} / ${unitStr}`;
    }
    if (pricing.description && pricing.description.trim().length > 0) {
        return 'Tariffa indicata nelle note';
    }
    return null;
}

function formatLastUpdated(dateStr?: string): string | null {
    if (!dateStr) return null;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return null;
        return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
        return null;
    }
}

export default function LocationCard({ location, unreadModificationsCount }: LocationCardProps) {
    const staleness = getStalenessInfo(location.lastUpdatedAt);
    const status = location.availabilityStatus || 'available';
    const avail = status !== 'available' ? availabilityConfig[status as 'maintenance' | 'closed'] : null;
    const priceText = formatPriceSummary(location.pricing);
    const lastUpdatedFormatted = formatLastUpdated(location.lastUpdatedAt);
    const provLabel = formatProvinceLabel(location.province);
    const hasCoords = hasVerifiedLocationCoordinates(location);
    const isCandidate = location.matchStatus === 'candidate';
    const candidateReasons = location.candidateReasons || [];

    const hasReviews = location.reviewsCount > 0;
    const avgRatingNumber = Number(location.avgRating || 0);

    const bedsLabel =
        location.bedsMin !== undefined && location.bedsMax !== undefined && location.bedsMax > location.bedsMin
            ? `${location.bedsMin}–${location.bedsMax} letti`
            : typeof location.beds === 'number' && location.beds > 0
              ? `${location.beds} letti`
              : null;

    return (
        <Link
            to={`/location/${location.id}`}
            className="block relative group select-none w-full min-w-0 max-w-full rounded-3xl"
        >
            <article
                className={cn(
                    'orme-3d-panel orme-3d-card-hover bg-white dark:bg-gray-800 rounded-3xl border-2 relative overflow-hidden flex flex-col justify-between h-full w-full min-w-0 max-w-full',
                    isCandidate
                        ? 'border-amber-400 dark:border-amber-600'
                        : avail
                          ? 'border-amber-400 dark:border-amber-700'
                          : 'border-emerald-200/90 dark:border-gray-700 hover:border-emerald-500 dark:hover:border-emerald-500/80'
                )}
            >
                {!isCandidate && !avail && (
                    <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0">
                        <ScoutCornerDrapeSvg
                            type={location.hasTents ? 'pine' : 'contours'}
                            color={location.hasTents ? 'emerald' : 'sky'}
                            active={false}
                            className="w-16 h-11"
                        />
                    </span>
                )}
                {/* Fascia Candidato da Confermare (mai presentata come corrispondenza certa) */}
                {isCandidate && (
                    <div className="bg-amber-100 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200 border-b border-amber-300 dark:border-amber-700 px-3.5 py-2 text-xs font-bold flex items-start gap-2">
                        <HelpCircle size={15} className="text-amber-800 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                            Candidato · dati da confermare
                            {candidateReasons.length > 0 ? `: ${candidateReasons.join(' · ')}` : ''}
                        </span>
                    </div>
                )}

                {/* Banner disponibilità speciale */}
                {avail && (
                    <div className={`flex items-center justify-center gap-1.5 py-1.5 px-3 font-bold text-xs ${avail.banner}`}>
                        <avail.icon size={14} className={avail.text} aria-hidden="true" />
                        <span className={avail.text}>{avail.label}</span>
                    </div>
                )}

                <div className="p-4 sm:p-5 flex-1 flex flex-col min-w-0 w-full overflow-hidden">
                    {/* 1. Nome del Luogo */}
                    <div className="flex items-start justify-between gap-2 min-w-0 w-full">
                        <h3 className="font-bold text-base sm:text-xl text-gray-900 dark:text-gray-100 group-hover:text-scout-green-dark dark:group-hover:text-emerald-300 transition-colors leading-snug min-w-0 flex-1 break-words">
                            {location.name}
                        </h3>

                        {unreadModificationsCount !== undefined && unreadModificationsCount > 0 && (
                            <span
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-red-100 dark:bg-red-950/50 text-red-800 dark:text-red-200 border border-red-300 dark:border-red-700 whitespace-nowrap"
                                title={`${unreadModificationsCount} novità non lette`}
                            >
                                <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                                <span>{unreadModificationsCount === 1 ? 'Novità' : `${unreadModificationsCount} novità`}</span>
                            </span>
                        )}
                    </div>

                    {/* 2. Località canonica: Comune (Provincia XX) · Regione */}
                    <div className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-semibold flex items-center gap-1.5 mt-1 min-w-0 w-full">
                        <MapPin size={14} className="text-scout-green-dark dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="truncate min-w-0 flex-1">
                            {location.commune}
                            {provLabel ? ` (${provLabel})` : ''} · {location.region}
                        </span>
                    </div>

                    {/* 3. Breve descrizione */}
                    {location.quickNote && (
                        <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 line-clamp-2 leading-relaxed mt-2.5 break-words min-w-0 w-full">
                            {location.quickNote}
                        </p>
                    )}

                    {/* 4. Tariffa indicata */}
                    {priceText && (
                        <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-scout-green-dark dark:text-emerald-300 mt-2.5 min-w-0 w-full">
                            <Euro size={14} className="shrink-0" aria-hidden="true" />
                            <span>{priceText}</span>
                        </div>
                    )}

                    <div className="flex-1 min-h-3" />

                    {/* 5. Caratteristiche e dotazioni */}
                    <div className="flex flex-wrap gap-1.5 pt-3 mt-1 border-t border-gray-150 dark:border-gray-700/60 text-xs font-semibold min-w-0 w-full">
                        {bedsLabel && (
                            <span className="bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-blue-200">
                                <BedDouble size={13} aria-hidden="true" />
                                {bedsLabel}
                            </span>
                        )}
                        {location.accantonamentoCapacity !== undefined && location.accantonamentoCapacity > 0 && (
                            <span className="bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-amber-200">
                                <Home size={13} aria-hidden="true" />
                                {location.accantonamentoCapacity} al coperto
                            </span>
                        )}
                        {location.hasTents && (
                            <span className="bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-emerald-200">
                                <Tent size={13} aria-hidden="true" />
                                Tende
                            </span>
                        )}
                        {location.beds === undefined && location.accantonamentoCapacity === undefined && !location.hasTents && (
                            <span className="bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-amber-200 dark:border-amber-700">
                                <HelpCircle size={13} aria-hidden="true" />
                                Capienza da verificare
                            </span>
                        )}
                        {!hasCoords && (
                            <span className="bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-gray-300 dark:border-gray-600">
                                <MapPin size={12} aria-hidden="true" />
                                Posizione da confermare
                            </span>
                        )}
                        {(location.restrictions || []).some((r) => r.toLowerCase().includes('acqua non potabile')) && (
                            <span className="bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200 dark:border-red-700 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-red-300 font-bold">
                                <AlertCircle size={13} aria-hidden="true" />
                                Acqua non potabile
                            </span>
                        )}
                        {location.restrictions && location.restrictions.length > 0 && (
                            <span className="bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1 border border-red-200">
                                <AlertCircle size={13} aria-hidden="true" />
                                {location.restrictions.length} {location.restrictions.length === 1 ? 'regola' : 'regole'}
                            </span>
                        )}
                    </div>

                    {/* 6. Piede Card: Recensioni e Data di Modifica */}
                    <div className="flex items-center justify-between gap-2 pt-2.5 mt-2 border-t border-gray-150 dark:border-gray-700/60 text-xs min-w-0 w-full flex-wrap sm:flex-nowrap">
                        <div className="flex items-center gap-1.5">
                            {hasReviews ? (
                                <>
                                    <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                                        <Star size={13} className="fill-amber-400 text-amber-600" aria-hidden="true" />
                                        {avgRatingNumber.toFixed(1)}
                                    </span>
                                    <span className="text-gray-700 dark:text-gray-300 font-medium">
                                        ({location.reviewsCount})
                                    </span>
                                </>
                            ) : (
                                <span className="text-gray-600 dark:text-gray-300 text-[11px] font-medium whitespace-nowrap">
                                    Nessuna esperienza ancora
                                </span>
                            )}
                        </div>

                        {lastUpdatedFormatted && (
                            <div
                                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300 shrink-0 ml-auto"
                                title={`Ultima modifica registrata: ${lastUpdatedFormatted}`}
                            >
                                <span className={cn('w-2 h-2 rounded-full shrink-0', staleness.color)} aria-hidden="true" />
                                <span className="whitespace-nowrap">Aggiornato: {lastUpdatedFormatted}</span>
                            </div>
                        )}
                    </div>
                </div>
            </article>
        </Link>
    );
}
