import { CambusaPlan, RecipeDefinition, ShoppingSummary } from './types';
import { formatDateRangeIt } from './dates';
import { formatEuroCents, formatQuantityDisplay } from './ingredients';
import { calculateRouteStageLoads, calculateSquadrigliaDistribution } from './shopping';
import { getRecipeById } from './catalog';
import { computeDietaryLots, getCookingUnits, resolveSlotAttendance } from './attendance';

export type ShareScope = 'lista_spesa' | 'cucina_lc' | 'squadriglia_eg' | 'distinta_rs' | 'menu_riepilogo';

/**
 * Genera un testo condivisibile controllato e minimizzato:
 * - Nessuna diagnosi, nessun nome di ragazzo, nessun conteggio sensibile o nota riservata.
 * - Mantiene solo le specifiche operative essenziali e segnala eventuale uso limitato.
 */
export function buildMinimizedShareText(params: {
    plan: CambusaPlan;
    summary: ShoppingSummary;
    scope: ShareScope;
    unitId?: string;
    customRecipes?: RecipeDefinition[];
}): { title: string; text: string; limitedNotice?: string } {
    const { plan, summary, scope, unitId, customRecipes = [] } = params;
    const period = formatDateRangeIt(plan.dataInizio, plan.dataFine);
    const customMap = new Map(customRecipes.map((r) => [r.id, r]));

    if (scope === 'lista_spesa') {
        const lines: string[] = [
            `CAMBUSA · ${plan.titolo} (${plan.branca})`,
            `Periodo: ${period} · Rev. ${plan.revisione}`,
            '',
        ];
        const byDept = new Map<string, typeof summary.items>();
        for (const it of summary.items) {
            if (it.preso && it.statoRiga === 'preso') continue;
            if (!byDept.has(it.reparto)) byDept.set(it.reparto, []);
            byDept.get(it.reparto)!.push(it);
        }
        for (const [dept, rows] of byDept.entries()) {
            lines.push(`[${dept.toUpperCase()}]`);
            for (const r of rows) {
                const packStr = r.formatoScelto ? `${r.confezioniRichieste} × ${r.formatoScelto.label}` : formatQuantityDisplay(r.fabbisognoNetto, r.unita);
                const reqStr = r.requisitiProdotto.length > 0 ? ` — ${r.requisitiProdotto.join('; ')}` : '';
                lines.push(`- ${r.nome}: ${packStr}${reqStr}`);
            }
            lines.push('');
        }
        if (summary.totalePrevistoCentesimi > 0) {
            lines.push(`Stima spesa: ${formatEuroCents(summary.totalePrevistoCentesimi)}${summary.prezziMancantiCount > 0 ? ` (${summary.prezziMancantiCount} prezzi mancanti)` : ''}`);
        }
        return {
            title: `Lista spesa · ${plan.titolo}`,
            text: lines.join('\n').trim(),
            limitedNotice: 'Riepilogo minimizzato per gli acquisti: eventuali verifiche etichette e separazioni vanno confermate con lo staff.',
        };
    }

    if (scope === 'squadriglia_eg' && unitId) {
        const units = getCookingUnits(plan.branca, plan.configurazione);
        const unit = units.find((u) => u.unitId === unitId);
        const unitName = unit?.unitName || 'Squadriglia';
        const dist = calculateSquadrigliaDistribution(plan, summary);
        const lines: string[] = [
            `DISTINTA ${unitName.toUpperCase()} · ${plan.titolo}`,
            `Periodo: ${period} · Rev. ${plan.revisione}`,
            '',
            'MENU DELLA SQUADRIGLIA:',
        ];

        for (const slot of plan.configurazione.pasti) {
            const assign = plan.configurazione.menuAssignments.find(
                (a) => a.slotId === slot.id && (a.unitId === unitId || a.unitId === 'comune')
            );
            if (!assign) continue;
            const dishes = assign.courses
                .map((c) => (c.recipeSnapshot || customMap.get(c.recipeId) || getRecipeById(c.recipeId))?.nome || c.recipeId)
                .join(' + ');
            lines.push(`- ${slot.date} ${slot.meal}: ${dishes}`);
        }

        lines.push('', 'CONSEGNE E DOSI:');
        for (const row of dist) {
            const uRow = row.perUnita.find((u) => u.unitId === unitId);
            if (!uRow || uRow.quantita <= 0) continue;
            const reqNote = uRow.requisiti.length > 0 ? ` [${uRow.requisiti.join(', ')}]` : '';
            lines.push(`- ${row.nome}: ${formatQuantityDisplay(uRow.quantita, row.unita)}${reqNote}`);
        }

        return {
            title: `Distinta ${unitName} · ${plan.titolo}`,
            text: lines.join('\n').trim(),
            limitedNotice: 'Scheda limitata alla sola squadriglia selezionata (senza dati di altre squadriglie o note sanitarie).',
        };
    }

    if (scope === 'distinta_rs') {
        const loads = calculateRouteStageLoads(plan, summary);
        const lines: string[] = [
            `DISTINTA ROUTE · ${plan.titolo}`,
            `Periodo: ${period} · Rev. ${plan.revisione}`,
            '',
        ];
        for (const l of loads) {
            lines.push(`${l.titolo} (${l.dateStart} → ${l.dateEnd})`);
            lines.push(`- Carico alimentare: ${(l.pesoTotaleTrasportatoGrams / 1000).toLocaleString('it-IT', { maximumFractionDigits: 2 })} kg (${l.pesoMedioPerPortatoreGrams} g/portatore su ${l.portatoriCount})`);
            if (l.pesoParziale) {
                lines.push(`- Peso parziale (${l.datiPesoMancantiCount} voci senza peso)`);
            }
            lines.push(`- ${l.notaEsclusioni}`, '');
        }
        return {
            title: `Distinta route · ${plan.titolo}`,
            text: lines.join('\n').trim(),
        };
    }

    // menu_riepilogo o cucina_lc
    const lines: string[] = [
        `CAMBUSA · ${plan.titolo} (${plan.branca})`,
        `Periodo: ${period} · Rev. ${plan.revisione}`,
        '',
    ];
    for (const slot of plan.configurazione.pasti) {
        const att = resolveSlotAttendance(plan.branca, plan.configurazione, slot);
        if (att.cookedPorzioni <= 0) continue;
        const assigns = plan.configurazione.menuAssignments.filter((a) => a.slotId === slot.id);
        const names = assigns
            .flatMap((a) => a.courses.map((c) => (c.recipeSnapshot || customMap.get(c.recipeId) || getRecipeById(c.recipeId))?.nome || c.recipeId))
            .join(' + ');
        const lots = computeDietaryLots(att.cookedPorzioni, plan.vincoliRiservati);
        const lotInfo = lots.lots.length > 1 ? ` [${lots.lots.map((l) => l.isBase ? `Base ${l.count}` : `Variante (${l.count})`).join(' · ')}]` : '';
        lines.push(`- ${slot.date} ${slot.meal} (${att.cookedPorzioni} porz.): ${names || 'Da definire'}${lotInfo}`);
    }

    return {
        title: `Menu · ${plan.titolo}`,
        text: lines.join('\n').trim(),
        limitedNotice: 'Condivisione limitata a menu e porzioni anonime; eventuali dettagli operativi di preparazione vanno verificati con lo staff.',
    };
}

export function triggerCambusaPrint(): void {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
    }
}
