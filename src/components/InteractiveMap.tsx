import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
type LeafletGlobal = typeof L & {
    markerClusterGroup: (options: {
        showCoverageOnHover?: boolean;
        zoomToBoundsOnClick?: boolean;
        iconCreateFunction?: (cluster: { getChildCount: () => number }) => L.DivIcon;
    }) => L.LayerGroup & {
        clearLayers: () => void;
        addLayer: (layer: L.Layer) => void;
        zoomToShowLayer: (layer: L.Layer, callback: () => void) => void;
    };
};

if (typeof window !== 'undefined') {
    (window as unknown as { L: typeof L }).L = L;
}
import 'leaflet.markercluster';

import { Location } from '@/types';
import { extractCoordsFromMapsUrl } from '@/lib/geo';
import { escapeHtml } from '@/lib/sanitize';
import { formatProvinceLabel } from '@/lib/locationSearch';
import { MapPin, ChevronRight, Info, List } from 'lucide-react';

interface InteractiveMapProps {
    locations: Location[];
    totalMatchingCount?: number;
    mappedVerifiedCount?: number;
    unmappedCount?: number;
    onSwitchToList?: () => void;
}

interface MappedLocation {
    location: Location;
    coords: { lat: number; lng: number };
}

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

function createLocationIcon(loc: Location): L.DivIcon {
    let bg = 'bg-scout-blue';
    let emoji = '⚜️';
    if (loc.beds && loc.beds > 0) {
        bg = 'bg-red-700';
        emoji = '🏠';
    } else if (loc.hasTents) {
        bg = 'bg-scout-green';
        emoji = '🏕️';
    }

    return L.divIcon({
        html: `<div class="flex items-center justify-center w-9 h-9 rounded-full ${bg} text-white border-2 border-white shadow-md text-base leading-none select-none">${emoji}</div>`,
        className: 'custom-location-pin',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        popupAnchor: [0, -18],
    });
}

function buildPopupHtml(item: MappedLocation): string {
    const loc = item.location;
    const rating = Number(loc.avgRating) || 0;
    const ratingText = rating > 0 ? rating.toFixed(1) : '—';
    const ormeLabel = loc.reviewsCount === 1 ? 'orma' : 'orme';
    const provLabel = formatProvinceLabel(loc.province);

    let badgesHtml = '';
    if (loc.beds && loc.beds > 0) {
        badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-200 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800">🛏️ ${loc.beds} letti</span>`;
    }
    if (loc.accantonamentoCapacity && loc.accantonamentoCapacity > 0) {
        badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800">🏠 ${loc.accantonamentoCapacity} al coperto</span>`;
    }
    if (loc.hasTents) {
        badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">🏕️ Tende</span>`;
    }
    if (loc.hasDisabledAccess) {
        badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-purple-50 text-purple-900 dark:bg-purple-950/50 dark:text-purple-200 px-2 py-0.5 rounded-md border border-purple-200 dark:border-purple-800">♿ Disabili</span>`;
    }
    if (loc.hasHeating) {
        badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-orange-50 text-orange-900 dark:bg-orange-950/50 dark:text-orange-200 px-2 py-0.5 rounded-md border border-orange-200 dark:border-orange-800">🔥 Riscaldamento</span>`;
    }
    const hasNonPotable = (loc.restrictions || []).some((r) => r.toLowerCase().includes('acqua non potabile'));
    if (loc.hasWaterPoints) {
        if (hasNonPotable) {
            badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-red-100 text-red-900 dark:bg-red-950/50 dark:text-red-200 px-2 py-0.5 rounded-md border border-red-300 dark:border-red-700">⚠️ Acqua non potabile</span>`;
        } else {
            badgesHtml += `<span class="inline-flex items-center gap-1 text-[11px] font-bold bg-cyan-50 text-cyan-900 dark:bg-cyan-950/50 dark:text-cyan-200 px-2 py-0.5 rounded-md border border-cyan-200 dark:border-cyan-800">🚰 Punti d'acqua</span>`;
        }
    }

    const candidateNotice =
        loc.matchStatus === 'candidate'
            ? `<div class="mb-2 p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-[11px] font-bold text-amber-950 dark:text-amber-200 leading-tight">
                ⚠️ Candidato · dati da confermare${loc.candidateReasons?.length ? ': ' + escapeHtml(loc.candidateReasons.join(', ')) : ''}
               </div>`
            : '';

    let priceHtml = '';
    if (loc.pricing && typeof loc.pricing.basePrice === 'number' && loc.pricing.basePrice > 0) {
        const targetStr = loc.pricing.target === 'per_group' ? 'gruppo' : 'persona';
        const unitStr = loc.pricing.unit === 'per_day' ? 'giorno' : 'notte';
        priceHtml = `<div class="text-xs font-bold text-scout-green-dark dark:text-emerald-300 mb-2">💶 ${loc.pricing.basePrice} € / ${targetStr} / ${unitStr}</div>`;
    } else if (loc.pricing && loc.pricing.description && loc.pricing.description.trim().length > 0) {
        priceHtml = `<div class="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">Tariffa indicata nelle note</div>`;
    }

    return `
        <div class="p-2 font-sans w-60 text-gray-900 dark:text-gray-100">
            <h4 class="font-black text-sm text-gray-900 dark:text-white mb-0.5 leading-tight">${escapeHtml(loc.name)}</h4>
            <p class="text-[11px] text-gray-700 dark:text-gray-300 font-semibold mb-2">${escapeHtml(loc.commune)}${provLabel ? ` (${escapeHtml(provLabel)})` : ''} · ${escapeHtml(loc.region)}</p>
            ${candidateNotice}
            <div class="flex items-center gap-1.5 mb-2">
                <span class="text-amber-700 dark:text-amber-300 font-bold text-xs">⭐ ${ratingText}</span>
                <span class="text-[11px] text-gray-700 dark:text-gray-300 font-semibold">(${loc.reviewsCount} ${ormeLabel})</span>
            </div>
            ${priceHtml}
            ${badgesHtml ? `<div class="flex flex-wrap gap-1.5 mb-3">${badgesHtml}</div>` : ''}
            <button
                type="button"
                data-open-location="${escapeHtml(loc.id)}"
                class="w-full text-center bg-scout-green hover:bg-scout-green-dark text-white text-xs font-bold py-2.5 rounded-xl shadow cursor-pointer select-none"
            >
                Apri scheda
            </button>
        </div>
    `;
}

export default function InteractiveMap({
    locations,
    totalMatchingCount,
    mappedVerifiedCount,
    unmappedCount,
    onSwitchToList,
}: InteractiveMapProps) {
    const navigate = useNavigate();

    const mapContainerRef = useRef<HTMLDivElement>(null);
    const mapInstanceRef = useRef<L.Map | null>(null);
    const clusterGroupRef = useRef<ReturnType<LeafletGlobal['markerClusterGroup']> | null>(null);
    const markersMapRef = useRef<Record<string, L.Marker>>({});

    const [selectedId, setSelectedId] = useState<string | null>(null);

    // Solo posizioni con coordinate verificate o estratte direttamente da link Maps (nessun centroide inventato)
    const { mappedList, localUnmappedCount } = useMemo(() => {
        const mapped: MappedLocation[] = [];
        let missing = 0;

        for (const loc of locations) {
            const lat = loc.coordinates?.lat;
            const lng = loc.coordinates?.lng;
            if (lat != null && lng != null && !isNaN(Number(lat)) && !isNaN(Number(lng))) {
                mapped.push({ location: loc, coords: { lat: Number(lat), lng: Number(lng) } });
            } else if (loc.googleMapsLink) {
                const extracted = extractCoordsFromMapsUrl(loc.googleMapsLink);
                if (extracted) {
                    mapped.push({ location: loc, coords: extracted });
                } else {
                    missing++;
                }
            } else {
                missing++;
            }
        }
        return { mappedList: mapped, localUnmappedCount: missing };
    }, [locations]);

    const effectiveTotal = totalMatchingCount ?? locations.length;
    const effectiveMappedCount = mappedVerifiedCount ?? mappedList.length;
    const effectiveUnmappedCount = unmappedCount ?? localUnmappedCount;

    // 1. Inizializzazione mappa Leaflet con controlli accessibili localizzati in italiano
    useEffect(() => {
        if (!mapContainerRef.current) return;

        if (!mapInstanceRef.current) {
            const map = L.map(mapContainerRef.current, {
                center: [42.0, 12.5],
                zoom: 6,
                zoomControl: true,
            });

            L.tileLayer(OSM_TILE_URL, {
                attribution: OSM_ATTRIBUTION,
                maxZoom: 19,
            }).addTo(map);

            const clusterGroup = (L as unknown as LeafletGlobal).markerClusterGroup({
                showCoverageOnHover: false,
                zoomToBoundsOnClick: true,
                iconCreateFunction: (cluster: { getChildCount: () => number }) => {
                    const count = cluster.getChildCount();
                    return L.divIcon({
                        html: `<div class="flex items-center justify-center w-10 h-10 rounded-full bg-scout-green text-white border-4 border-white dark:border-gray-800 shadow-lg font-black text-xs select-none">${count}</div>`,
                        className: 'custom-marker-cluster',
                        iconSize: [40, 40],
                    });
                },
            });

            clusterGroup.addTo(map);
            clusterGroupRef.current = clusterGroup;
            mapInstanceRef.current = map;

            // Localizza i pulsanti di zoom di Leaflet in italiano per accessibilità e screen reader
            const zoomIn = mapContainerRef.current.querySelector('.leaflet-control-zoom-in');
            const zoomOut = mapContainerRef.current.querySelector('.leaflet-control-zoom-out');
            if (zoomIn) {
                zoomIn.setAttribute('title', 'Ingrandisci mappa');
                zoomIn.setAttribute('aria-label', 'Ingrandisci mappa');
            }
            if (zoomOut) {
                zoomOut.setAttribute('title', 'Riduci mappa');
                zoomOut.setAttribute('aria-label', 'Riduci mappa');
            }
        }

        return () => {
            if (mapInstanceRef.current) {
                mapInstanceRef.current.remove();
                mapInstanceRef.current = null;
                clusterGroupRef.current = null;
                markersMapRef.current = {};
            }
        };
    }, []);

    // 2. Aggiornamento marker sulla mappa
    useEffect(() => {
        const map = mapInstanceRef.current;
        const clusterGroup = clusterGroupRef.current;
        if (!map || !clusterGroup) return;

        clusterGroup.clearLayers();
        markersMapRef.current = {};

        const latLngs: L.LatLng[] = [];

        mappedList.forEach((item) => {
            const { lat, lng } = item.coords;
            const latLng = L.latLng(lat, lng);
            latLngs.push(latLng);

            const icon = createLocationIcon(item.location);
            const markerTitle = `${item.location.name} — ${item.location.commune} (${item.location.region})`;
            const marker = L.marker(latLng, { icon, title: markerTitle, alt: markerTitle });
            marker.bindPopup(buildPopupHtml(item), {
                maxWidth: 270,
                className: 'custom-leaflet-popup',
            });

            marker.on('click', () => {
                setSelectedId(item.location.id);
            });

            markersMapRef.current[item.location.id] = marker;
            clusterGroup.addLayer(marker);
        });

        if (latLngs.length === 1) {
            map.setView(latLngs[0], 12);
        } else if (latLngs.length > 1) {
            map.fitBounds(L.latLngBounds(latLngs), { padding: [40, 40] });
        }
    }, [mappedList]);

    // 3. Click su "Apri scheda" nei popup HTML
    useEffect(() => {
        const container = mapContainerRef.current;
        if (!container) return;

        const handleClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            const btn = target.closest('[data-open-location]');
            if (btn) {
                const locId = btn.getAttribute('data-open-location');
                if (locId) navigate(`/location/${locId}`);
            }
        };

        container.addEventListener('click', handleClick);
        return () => container.removeEventListener('click', handleClick);
    }, [navigate]);

    const handleListItemClick = useCallback((item: MappedLocation) => {
        setSelectedId(item.location.id);
        const map = mapInstanceRef.current;
        const marker = markersMapRef.current[item.location.id];
        const clusterGroup = clusterGroupRef.current;

        if (map && marker && clusterGroup) {
            const latLng = L.latLng(item.coords.lat, item.coords.lng);
            clusterGroup.zoomToShowLayer(marker, () => {
                map.setView(latLng, Math.max(map.getZoom(), 13), { animate: true });
                marker.openPopup();
            });
        }
    }, []);

    return (
        <div className="relative w-full font-sans flex flex-col gap-3">
            {/* Nota onesta su coordinate verificate vs luoghi consultabili in elenco */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-2xl px-4 py-3 text-xs text-amber-950 dark:text-amber-200">
                <div className="flex items-start gap-2.5 leading-relaxed">
                    <Info size={17} className="text-amber-800 dark:text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                        <strong>Mappa basata solo su coordinate verificate:</strong>{' '}
                        <span>
                            mostra <strong>{effectiveMappedCount}</strong> {effectiveMappedCount === 1 ? 'pin verificato' : 'pin verificati'} su{' '}
                            <strong>{effectiveTotal}</strong> risultati corrispondenti.
                        </span>
                        {effectiveUnmappedCount > 0 && (
                            <span>
                                {' '}
                                ({effectiveUnmappedCount}{' '}
                                {effectiveUnmappedCount === 1 ? 'struttura non ha ancora posizione GPS esatta ed è consultabile' : 'strutture non hanno ancora posizione GPS esatta e sono consultabili'} in Elenco).
                            </span>
                        )}
                    </div>
                </div>

                {onSwitchToList && effectiveUnmappedCount > 0 && (
                    <button
                        type="button"
                        onClick={onSwitchToList}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-gray-800 border border-amber-400 dark:border-amber-600 text-amber-950 dark:text-amber-200 font-bold text-xs hover:bg-amber-100/60 cursor-pointer min-h-[38px]"
                    >
                        <List size={14} aria-hidden="true" />
                        Vedi tutti in Elenco
                    </button>
                )}
            </div>

            <div className="flex gap-3">
                {/* Mappa principale */}
                <div className="flex-1 min-w-0">
                    <div
                        id="scout-interactive-map"
                        ref={mapContainerRef}
                        role="region"
                        aria-label="Mappa interattiva dei luoghi scout con posizione verificata"
                        className="w-full h-[60vh] md:h-[68vh] rounded-3xl overflow-hidden shadow-xs border border-gray-250 dark:border-gray-700 z-10"
                    />
                </div>

                {/* Lista accessibile a lato della mappa su desktop */}
                {mappedList.length > 0 && (
                    <aside
                        aria-label="Elenco luoghi posizionati sulla mappa"
                        className="hidden md:flex flex-col w-72 shrink-0 h-[68vh] bg-white dark:bg-gray-800 border border-gray-250 dark:border-gray-700 rounded-3xl overflow-hidden shadow-xs"
                    >
                        <div className="px-4 py-3 border-b border-gray-150 dark:border-gray-700 shrink-0">
                            <h3 className="font-black text-sm text-gray-900 dark:text-white flex items-center gap-1.5">
                                <MapPin size={15} className="text-scout-green-dark dark:text-emerald-400" aria-hidden="true" />
                                Luoghi sulla mappa ({mappedList.length})
                            </h3>
                        </div>
                        <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700/60">
                            {mappedList.map((item) => {
                                const loc = item.location;
                                const isSelected = selectedId === loc.id;
                                const provLabel = formatProvinceLabel(loc.province);
                                return (
                                    <li key={loc.id}>
                                        <button
                                            type="button"
                                            onClick={() => handleListItemClick(item)}
                                            className={`w-full text-left px-4 py-3 transition-colors flex items-center gap-2 group cursor-pointer min-h-[52px] ${
                                                isSelected
                                                    ? 'bg-scout-green/10 dark:bg-emerald-950/40'
                                                    : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'
                                            }`}
                                        >
                                            <div className="shrink-0 text-base leading-none" aria-hidden="true">
                                                {loc.beds && loc.beds > 0 ? '🏠' : loc.hasTents ? '🏕️' : '⚜️'}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p
                                                    className={`text-xs font-bold truncate ${
                                                        isSelected
                                                            ? 'text-scout-green-dark dark:text-emerald-300'
                                                            : 'text-gray-900 dark:text-white'
                                                    }`}
                                                >
                                                    {loc.name}
                                                </p>
                                                <p className="text-[11px] text-gray-600 dark:text-gray-300 font-medium truncate">
                                                    {loc.commune}
                                                    {provLabel ? ` (${provLabel})` : ''} · {loc.region}
                                                </p>
                                                {loc.matchStatus === 'candidate' && (
                                                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 block">
                                                        Candidato · dati da confermare
                                                    </span>
                                                )}
                                            </div>
                                            <ChevronRight
                                                size={14}
                                                aria-hidden="true"
                                                className={`shrink-0 ${
                                                    isSelected ? 'text-scout-green-dark' : 'text-gray-500'
                                                }`}
                                            />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </aside>
                )}
            </div>
        </div>
    );
}
