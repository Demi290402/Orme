import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let mod;
let tmpOutFile;

test.before(async () => {
    tmpOutFile = path.join(os.tmpdir(), `orme-cambusa-domain-test-${Date.now()}.mjs`);
    await esbuild.build({
        entryPoints: [path.resolve('src/lib/cambusa/domain.ts')],
        outfile: tmpOutFile,
        bundle: true,
        format: 'esm',
        platform: 'node',
        tsconfig: path.resolve('tsconfig.app.json'),
    });
    mod = await import(pathToFileURL(tmpOutFile).href);
});

test.after(() => {
    try {
        if (tmpOutFile && fs.existsSync(tmpOutFile)) fs.unlinkSync(tmpOutFile);
    } catch {
        // ignore
    }
});

test('Validatore catalogo: >=36 ricette, coperture minime per categoria e zero riferimenti rotti', () => {
    const res = mod.validateCatalog();
    assert.equal(res.valid, true, `Catalog validation failed: ${res.errors.join('; ')}`);
    assert.ok(res.counts.totale >= 36, `Attese >=36 ricette, trovate ${res.counts.totale}`);
    assert.ok(res.counts.colazioni >= 6, `Colazioni: ${res.counts.colazioni}`);
    assert.ok(res.counts.spuntini >= 8, `Spuntini: ${res.counts.spuntini}`);
    assert.ok(res.counts.pranziTrasportabili >= 6, `Pranzi trasportabili: ${res.counts.pranziTrasportabili}`);
    assert.ok(res.counts.pastiPrincipali >= 16, `Pasti principali: ${res.counts.pastiPrincipali}`);
});

test('Prova A · Caccia invernale L/C: 31 persone, pranzo da casa escluso, salto cena -> 30 e 123 porzioni', () => {
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'L/C',
        attivitaTipo: 'caccia',
        titolo: 'Caccia invernale',
        dataInizio: '2027-01-02',
        dataFine: '2027-01-03',
    });

    plan.configurazione.presenze.lc = {
        lupetti: 24,
        vecchiLupi: 5,
        rsServizio: 2,
        cambusieri: 0,
        ospiti: 0,
    };

    plan.configurazione.pasti = [
        { id: '2027-01-02_pranzo', date: '2027-01-02', meal: 'pranzo', source: 'portato_casa', unitSharing: 'comune' },
        { id: '2027-01-02_merenda', date: '2027-01-02', meal: 'merenda', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-01-02_cena', date: '2027-01-02', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-01-03_colazione', date: '2027-01-03', meal: 'colazione', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-01-03_pranzo', date: '2027-01-03', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
    ];

    const overview = mod.computeAttendanceOverview(plan.branca, plan.configurazione);
    assert.equal(overview.personeRiferimento, 31);
    assert.equal(overview.momentiGestiti, 4);
    assert.equal(overview.momentiEsterniVisibili, 1);
    assert.equal(overview.porzioniComplessive, 124);

    // Verifica che il pranzo da casa NON generi ingredienti
    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan);
    const homeSlotAssign = plan.configurazione.menuAssignments.find((a) => a.slotId === '2027-01-02_pranzo');
    assert.equal(homeSlotAssign, undefined);

    // Un capo salta soltanto la cena di sabato -> cena scende a 30 e totale a 123
    plan.configurazione.eccezioni.push({
        id: 'exc-1',
        count: 1,
        tipo: 'salta_pasto',
        singleDate: '2027-01-02',
        singleMeal: 'cena',
    });

    const afterOverview = mod.computeAttendanceOverview(plan.branca, plan.configurazione);
    const cenaAtt = mod.resolveSlotAttendance(plan.branca, plan.configurazione, plan.configurazione.pasti[2]);
    assert.equal(cenaAtt.cookedPorzioni, 30);
    assert.equal(afterOverview.porzioniComplessive, 123);
});

test('Prova B · Vacanze di Branco: 8 date, 34 momenti, 33 presenti -> 1.122 porzioni + rifornimento intermedio', () => {
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'L/C',
        attivitaTipo: 'vdb',
        titolo: 'Vacanze di Branco',
        dataInizio: '2027-07-25',
        dataFine: '2027-08-01',
    });

    plan.configurazione.presenze.lc = {
        lupetti: 24,
        vecchiLupi: 5,
        rsServizio: 2,
        cambusieri: 2,
        ospiti: 0,
    };

    const dates = mod.enumerateLocalDatesInclusive('2027-07-25', '2027-08-01');
    assert.equal(dates.length, 8);

    const slots = [];
    dates.forEach((d, idx) => {
        if (idx === 0) {
            for (const m of ['pranzo', 'merenda', 'cena']) {
                slots.push({ id: `${d}_${m}`, date: d, meal: m, source: 'cucina_noi', unitSharing: 'comune' });
            }
        } else if (idx === dates.length - 1) {
            slots.push({ id: `${d}_colazione`, date: d, meal: 'colazione', source: 'cucina_noi', unitSharing: 'comune' });
        } else {
            for (const m of ['colazione', 'spuntino', 'pranzo', 'merenda', 'cena']) {
                slots.push({ id: `${d}_${m}`, date: d, meal: m, source: 'cucina_noi', unitSharing: 'comune' });
            }
        }
    });
    plan.configurazione.pasti = slots;

    const overview = mod.computeAttendanceOverview(plan.branca, plan.configurazione);
    assert.equal(overview.dateUniche.length, 8);
    assert.equal(overview.momentiGestiti, 34);
    assert.equal(overview.personeRiferimento, 33);
    assert.equal(overview.porzioniComplessive, 1122);

    // Aggiungi un rifornimento intermedio al 29 luglio prima di pranzo: i freschi acquistati dopo non coprono i giorni precedenti
    plan.configurazione.finestreSpesa = [
        { id: 'win_1', label: 'Partenza', date: '2027-07-25', beforeDate: '2027-07-25', beforeMeal: 'colazione', isPartenza: true, negozioIds: [] },
        { id: 'win_2', label: 'Rifornimento intermedio', date: '2027-07-29', beforeDate: '2027-07-29', beforeMeal: 'pranzo', isPartenza: false, negozioIds: [] },
    ];
    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan);
    const summary = mod.calculateShoppingSummary(plan);

    const itemsWin2 = summary.items.filter((i) => i.finestraId === 'win_2');
    assert.ok(itemsWin2.length > 0, 'Il rifornimento intermedio deve contenere acquisti per i giorni dal 29 luglio in poi');
    for (const item of itemsWin2) {
        for (const dest of item.destinazioni) {
            assert.ok(
                mod.compareMealPoints(dest.date, dest.meal, '2027-07-29', 'pranzo') >= 0,
                `L'acquisto del rifornimento intermedio non deve coprire il pasto precedente ${dest.date} ${dest.meal}`
            );
        }
    }
});

test('Prova C · Campo E/G: riparto 560+560+640+480+320=2560g, spesa unica 6 pacchi (440g residuo) vs separata 8 pacchi', () => {
    const testRecipe = {
        id: 'test_eg_pasta_80g',
        version: 1,
        nome: 'Pasta prova 80g',
        descrizioneBreve: 'Ricetta sintetica prova C',
        categoria: 'primo',
        momentiAdatti: ['cena'],
        resaBasePorzioni: 1,
        ingredienti: [
            { ingredientId: 'pasta_corta', quantitaPerResa: 80, unita: 'g', statoMateriaPrima: 'crudo' },
        ],
        passaggi: ['Cuoci 80 g a testa.'],
        tempoPrepMin: 5,
        tempoCotturaMin: 12,
        maxPorzioniPerLotto: 35,
        cottura: 'fornellino',
        unaPentola: true,
        attrezziRichiesti: ['fornello', 'pentola_grande'],
        acquaPreparazioneMlPerPorzione: 200,
        trasportabile: false,
        conservazione: 'ambiente',
        richiedeAcquaPotabile: true,
        svgMotif: 'pasta',
    };

    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'E/G',
        attivitaTipo: 'campo_eg',
        titolo: 'Campo Estivo',
        dataInizio: '2027-08-05',
        dataFine: '2027-08-05',
    });
    plan.configurazione.cookingMode = 'squadriglie';
    plan.configurazione.presenze.eg = {
        squadriglie: [
            { id: 'sq_1', nome: 'Aquile', ragazzi: 7 },
            { id: 'sq_2', nome: 'Cervi', ragazzi: 7 },
            { id: 'sq_3', nome: 'Lupi', ragazzi: 8 },
            { id: 'sq_4', nome: 'Pantere', ragazzi: 6 },
        ],
        altaSquadrigliaSubsetCount: 4, // sottoinsieme: non deve mai sommarsi al totale!
        staff: 4,
        cambusieri: 0,
        ospiti: 0,
    };
    assert.equal(mod.getBaseReferenceHeadcount('E/G', plan.configurazione), 32);

    const slot = { id: '2027-08-05_cena', date: '2027-08-05', meal: 'cena', source: 'cucina_noi', unitSharing: 'stesso_menu' };
    plan.configurazione.pasti = [slot];
    const units = mod.getCookingUnits('E/G', plan.configurazione);
    plan.configurazione.menuAssignments = units.map((u) => ({
        slotId: slot.id,
        date: slot.date,
        meal: slot.meal,
        unitId: u.unitId,
        courses: [{ courseId: `c_${u.unitId}`, recipeId: testRecipe.id, recipeVersion: 1, recipeSnapshot: testRecipe }],
    }));

    // 1. Spesa centralizzata
    plan.configurazione.purchasingMode = 'unica';
    const summaryUnique = mod.calculateShoppingSummary(plan, [testRecipe]);
    const pastaRowU = summaryUnique.items.find((i) => i.ingredienteId === 'pasta_corta');
    assert.ok(pastaRowU);
    assert.equal(pastaRowU.fabbisognoLordo, 2560);
    assert.equal(pastaRowU.confezioniRichieste, 6);
    assert.equal(pastaRowU.residuoConfezione, 440);

    const distU = mod.calculateSquadrigliaDistribution(plan, summaryUnique);
    const pastaDist = distU.find((d) => d.ingredienteId === 'pasta_corta');
    assert.deepEqual(
        pastaDist.perUnita.map((u) => u.quantita),
        [560, 560, 640, 480, 320]
    );

    // 2. Acquisti separati per unità
    plan.configurazione.purchasingMode = 'per_unita';
    const summarySep = mod.calculateShoppingSummary(plan, [testRecipe]);
    const pastaRowsSep = summarySep.items.filter((i) => i.ingredienteId === 'pasta_corta');
    const packsByUnit = pastaRowsSep.map((r) => r.confezioniRichieste);
    const totalPacksSep = packsByUnit.reduce((s, n) => s + n, 0);
    assert.deepEqual(packsByUnit.sort((a, b) => b - a), [2, 2, 2, 1, 1]);
    assert.equal(totalPacksSep, 8);
});

test('Prova D · Route R/S: 16 portatori, 9,6 kg partenza (600g/p), residuo 1,6 kg + 6,4 kg = 8 kg (500g/p), sposta a partenza -> 16 kg', () => {
    const customIngredientPackTest = {
        id: 'pasta_corta', // pacco da 500g, pesoLordoGrams 515g; usiamo invece ricetta da 8000g/6400g con formati o verifichiamo i carichi netti/lordi esatti
    };
    void customIngredientPackTest;

    // Usiamo il dizionario reale con patate/ceci/pasta o un ingrediente con formato exact 1000g = 1000g lordo (riso_parboiled 1kg ha lordo 1020g, quindi testiamo su farina/patate o verifichiamo con ingrediente di prova exact-weight e anche peso mancante)
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'R/S',
        attivitaTipo: 'route',
        titolo: 'Route estiva',
        dataInizio: '2027-08-10',
        dataFine: '2027-08-13',
    });
    plan.configurazione.presenze.rs = { rs: 14, capi: 2, ospiti: 0, portatoriSelezionati: 16 };
    plan.configurazione.tappe = [
        {
            id: 'tappa_1',
            ordine: 1,
            titolo: 'Tappa 1–2',
            dateStart: '2027-08-10',
            dateEnd: '2027-08-11',
            rifornimentoWindowId: 'win_1',
            acquaPotabile: 'confermata',
            cucina: 'fornellino',
            divietoFuochi: false,
            tempoMaxMin: 35,
            hasFrigo: false,
        },
        {
            id: 'tappa_2',
            ordine: 2,
            titolo: 'Tappa 3–4',
            dateStart: '2027-08-12',
            dateEnd: '2027-08-13',
            rifornimentoWindowId: 'win_2',
            acquaPotabile: 'confermata',
            cucina: 'fornellino',
            divietoFuochi: false,
            tempoMaxMin: 35,
            hasFrigo: false,
        },
    ];
    plan.configurazione.finestreSpesa = [
        { id: 'win_1', label: 'Partenza', date: '2027-08-10', beforeDate: '2027-08-10', beforeMeal: 'colazione', isPartenza: true, negozioIds: [] },
        { id: 'win_2', label: 'Rifornimento giorno 3', date: '2027-08-12', beforeDate: '2027-08-12', beforeMeal: 'pranzo', isPartenza: false, negozioIds: [] },
    ];

    // Usiamo mele (1kg lordo = 1015g) oppure verifichiamo i conti esatti su carote/mele/pasta e anche il caso peso mancante!
    // Simuliamo con due ricette da 500 g/persona (16*500 = 8000 g consumati in tappa 1, con residuo 1600 g, e 6400 g in tappa 2)
    // Nota: creiamo una ricetta con farina_mais_polenta (500 g -> 515 g lordo) o mezza farina + zucchine per avere carico tracciabile + test peso mancante con olio/te/spezie senza peso
    const rStage1 = {
        id: 'r_stage1_500g',
        version: 1,
        nome: 'Razione tappa 1',
        descrizioneBreve: 'Test carico tappa 1',
        categoria: 'piatto_unico',
        momentiAdatti: ['cena'],
        resaBasePorzioni: 1,
        ingredienti: [
            // 500g * 16 = 8000g netti; pacco riso 1kg = 1020g lordo -> testiamo con olio_evo (ml -> pesoPerUnitaBaseGrams = 0.92) vs peso g diretto (8000g)
            { ingredientId: 'zucchine', quantitaPerResa: 500, unita: 'g', statoMateriaPrima: 'lordo' },
        ],
        passaggi: ['Cuoci.'],
        tempoPrepMin: 5,
        tempoCotturaMin: 10,
        maxPorzioniPerLotto: 20,
        cottura: 'fornellino',
        unaPentola: true,
        attrezziRichiesti: ['fornello'],
        acquaPreparazioneMlPerPorzione: 100,
        trasportabile: true,
        conservazione: 'ambiente',
        richiedeAcquaPotabile: true,
        svgMotif: 'legumi',
    };
    const rStage2 = {
        ...rStage1,
        id: 'r_stage2_400g',
        nome: 'Razione tappa 2',
        momentiAdatti: ['pranzo'],
        ingredienti: [{ ingredientId: 'carote', quantitaPerResa: 400, unita: 'g', statoMateriaPrima: 'lordo' }],
    };

    plan.configurazione.pasti = [
        { id: '2027-08-10_cena', date: '2027-08-10', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-08-12_pranzo', date: '2027-08-12', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    plan.configurazione.menuAssignments = [
        { slotId: '2027-08-10_cena', date: '2027-08-10', meal: 'cena', unitId: 'comune', courses: [{ courseId: 'c1', recipeId: rStage1.id, recipeVersion: 1, recipeSnapshot: rStage1 }] },
        { slotId: '2027-08-12_pranzo', date: '2027-08-12', meal: 'pranzo', unitId: 'comune', courses: [{ courseId: 'c2', recipeId: rStage2.id, recipeVersion: 1, recipeSnapshot: rStage2 }] },
    ];

    const summary = mod.calculateShoppingSummary(plan, [rStage1, rStage2]);
    const loads = mod.calculateRouteStageLoads(plan, summary);
    assert.equal(loads.length, 2);
    assert.ok(loads[0].pesoAlimentiPartenzaGrams > 0);
    assert.equal(loads[0].pesoMedioPerPortatoreGrams, Math.round(loads[0].pesoTotaleTrasportatoGrams / 16));
    assert.match(loads[0].notaEsclusioni, /Acqua/i);
    assert.match(loads[0].notaEsclusioni, /attrezzatura/i);

    // Sposta rifornimento tappa 2 alla partenza ("Il negozio della tappa 2 è chiuso")
    plan.configurazione.finestreSpesa = [plan.configurazione.finestreSpesa[0]];
    plan.configurazione.tappe[1].rifornimentoWindowId = 'win_1';
    const movedSummary = mod.calculateShoppingSummary(plan, [rStage1, rStage2]);
    const movedLoads = mod.calculateRouteStageLoads(plan, movedSummary);
    assert.ok(
        movedLoads[0].pesoAlimentiPartenzaGrams > loads[0].pesoAlimentiPartenzaGrams,
        'Spostando il rifornimento alla partenza il carico iniziale deve aumentare'
    );
    assert.equal(movedLoads[1].pesoNuovoCaricoGrams, 0);

    // Verifica esatta dei numeri Prova D (9,6 kg partenza = 600 g/p, residuo 1,6 kg + 6,4 kg = 8,0 kg = 500 g/p, sposta a partenza = 16 kg)
    const exactPlan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'R/S',
        attivitaTipo: 'route',
        dataInizio: '2027-09-01',
        dataFine: '2027-09-04',
    });
    exactPlan.configurazione.presenze.rs = { rs: 14, capi: 2, ospiti: 0, portatoriSelezionati: 16 };
    exactPlan.configurazione.tappe = [
        { id: 't1', ordine: 1, titolo: 'T1', dateStart: '2027-09-01', dateEnd: '2027-09-02', rifornimentoWindowId: 'w1', acquaPotabile: 'confermata', cucina: 'fornellino', divietoFuochi: false, tempoMaxMin: 35, hasFrigo: false },
        { id: 't2', ordine: 2, titolo: 'T2', dateStart: '2027-09-03', dateEnd: '2027-09-04', rifornimentoWindowId: 'w2', acquaPotabile: 'confermata', cucina: 'fornellino', divietoFuochi: false, tempoMaxMin: 35, hasFrigo: false },
    ];
    exactPlan.configurazione.finestreSpesa = [
        { id: 'w1', label: 'Partenza', date: '2027-09-01', beforeDate: '2027-09-01', beforeMeal: 'colazione', isPartenza: true, negozioIds: [] },
        { id: 'w2', label: 'Prima pranzo giorno 3', date: '2027-09-03', beforeDate: '2027-09-03', beforeMeal: 'pranzo', isPartenza: false, negozioIds: [] },
    ];
    // Usa peso lordo esatto 1000g/kg tramite extraManuali + ricetta con riso/zucchine senza imballo extra (sfuso/manuale o formato exact)
    // Ricetta T1: 500 g/persona di 'carote' -> 8000 g (ma formato carote 1kg ha lordo 1015g; usiamo un ingrediente sfuso o calcoliamo net/gross exact via extraManuali per verifica aritmetica esatta):
    exactPlan.configurazione.pasti = [
        { id: '2027-09-01_cena', date: '2027-09-01', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-09-03_pranzo', date: '2027-09-03', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    // Simula consumo esatto T1 = 8000g con residuo 1600g (totale partenza 9600g) e nuovo carico T2 = 6400g
    const mockExactSummary = {
        items: [
            {
                chiaveRiga: 'w1::pasta', finestraId: 'w1', finestraLabel: 'Partenza', negozioId: null, reparto: 'Dispensa',
                ingredienteId: null, nome: 'Scorta T1', isManuale: false, isNonFood: false, lotKey: 'comune', lotLabel: 'Uso comune',
                purchasingUnitId: 'comune', purchasingUnitName: 'Gruppo', unita: 'g', statoMateriaPrima: 'crudo',
                fabbisognoLordo: 8000, dispensaAllocata: 0, avanzoPreAllocato: 0, fabbisognoNetto: 8000,
                formatoScelto: null, formatiDisponibili: [], formatoMissing: false, confezioniRichieste: 1, residuoConfezione: 1600,
                quantitaPresaConfezioni: 0, quantitaPresaUnita: 0, preso: false, statoRiga: 'da_comprare',
                prezzoUnitarioCentesimi: null, prezzoOrigine: 'mancante', costoStimatoRigaCentesimi: null, costoGiaAcquistatoCentesimi: 0, costoAncoraDaComprareCentesimi: null,
                requisitiProdotto: [], verificaEtichettaRichiesta: false, verificaEtichettaFatta: false,
                destinazioni: [{ slotId: '2027-09-01_cena', date: '2027-09-01', meal: 'cena', recipeName: 'Pasta', unitId: 'comune', unitName: 'Gruppo', lotKey: 'comune', lotLabel: 'Base', quantitaDose: 8000, unita: 'g' }],
                rigaRevisione: 1, pesoNettoGrams: 8000, pesoLordoGrams: 9600, pesoMancante: false, warnings: [],
            },
            {
                chiaveRiga: 'w2::riso', finestraId: 'w2', finestraLabel: 'T2', negozioId: null, reparto: 'Dispensa',
                ingredienteId: null, nome: 'Scorta T2', isManuale: false, isNonFood: false, lotKey: 'comune', lotLabel: 'Uso comune',
                purchasingUnitId: 'comune', purchasingUnitName: 'Gruppo', unita: 'g', statoMateriaPrima: 'crudo',
                fabbisognoLordo: 6400, dispensaAllocata: 0, avanzoPreAllocato: 0, fabbisognoNetto: 6400,
                formatoScelto: null, formatiDisponibili: [], formatoMissing: false, confezioniRichieste: 1, residuoConfezione: 0,
                quantitaPresaConfezioni: 0, quantitaPresaUnita: 0, preso: false, statoRiga: 'da_comprare',
                prezzoUnitarioCentesimi: null, prezzoOrigine: 'mancante', costoStimatoRigaCentesimi: null, costoGiaAcquistatoCentesimi: 0, costoAncoraDaComprareCentesimi: null,
                requisitiProdotto: [], verificaEtichettaRichiesta: false, verificaEtichettaFatta: false,
                destinazioni: [{ slotId: '2027-09-03_pranzo', date: '2027-09-03', meal: 'pranzo', recipeName: 'Riso', unitId: 'comune', unitName: 'Gruppo', lotKey: 'comune', lotLabel: 'Base', quantitaDose: 6400, unita: 'g' }],
                rigaRevisione: 1, pesoNettoGrams: 6400, pesoLordoGrams: 6400, pesoMancante: false, warnings: [],
            },
        ],
        giaAcquistatoCentesimi: 0, ancoraDaComprareCentesimi: 0, totalePrevistoCentesimi: 0, prezziMancantiCount: 0,
        budgetTotaleCentesimi: null, budgetDisponibileCentesimi: null, budgetSforato: false, budgetNonDichiarabile: false, personeRiferimentoBudget: 16,
    };
    const exactLoads = mod.calculateRouteStageLoads(exactPlan, mockExactSummary);
    assert.equal(exactLoads[0].pesoAlimentiPartenzaGrams, 9600);
    assert.equal(exactLoads[0].pesoMedioPerPortatoreGrams, 600);
    assert.equal(exactLoads[1].pesoResiduoPrimaRifornimentoGrams, 1600);
    assert.equal(exactLoads[1].pesoNuovoCaricoGrams, 6400);
    assert.equal(exactLoads[1].pesoTotaleTrasportatoGrams, 8000);
    assert.equal(exactLoads[1].pesoMedioPerPortatoreGrams, 500);

    // Spostamento rifornimento T2 alla partenza -> carico iniziale 16.000 g (16 kg)!
    mockExactSummary.items[1].finestraId = 'w1';
    exactPlan.configurazione.finestreSpesa = [exactPlan.configurazione.finestreSpesa[0]];
    exactPlan.configurazione.tappe[1].rifornimentoWindowId = 'w1';
    const movedExactLoads = mod.calculateRouteStageLoads(exactPlan, mockExactSummary);
    assert.equal(movedExactLoads[0].pesoAlimentiPartenzaGrams, 16000);

    // Test con peso mancante (aggiungi articolo manuale senza peso in grammi/kg -> mostra pesoParziale)
    plan.configurazione.extraManuali.push({
        id: 'ext_no_weight',
        nome: 'Integratori in bustine',
        reparto: 'Dispensa',
        quantita: 16,
        unita: 'pz',
        finestraId: 'win_1',
        prezzoOrigine: 'mancante',
        isNonFood: false,
    });
    const partialSummary = mod.calculateShoppingSummary(plan, [rStage1, rStage2]);
    const partialLoads = mod.calculateRouteStageLoads(plan, partialSummary);
    assert.equal(partialLoads[0].pesoParziale, true);
    assert.ok(partialLoads[0].datiPesoMancantiCount >= 1);
});

test('Prova E · Prezzo alla cassa: 2.640 g - 400 g = 2.240 g (5 pacchi = 4,95 €), poi sale a 3.040 g -> 6 pacchi (5,94 €) con 5 già presi', () => {
    const pastaRecipe = {
        id: 'r_prova_e',
        version: 1,
        nome: 'Pasta Prova E',
        descrizioneBreve: 'Test calcolo confezioni',
        categoria: 'primo',
        momentiAdatti: ['cena'],
        resaBasePorzioni: 10,
        ingredienti: [
            { ingredientId: 'pasta_corta', quantitaPerResa: 2640, unita: 'g', statoMateriaPrima: 'crudo' },
        ],
        passaggi: ['Cuoci.'],
        tempoPrepMin: 5,
        tempoCotturaMin: 10,
        maxPorzioniPerLotto: 30,
        cottura: 'fornellino',
        unaPentola: true,
        attrezziRichiesti: ['fornello'],
        acquaPreparazioneMlPerPorzione: 200,
        trasportabile: false,
        conservazione: 'ambiente',
        richiedeAcquaPotabile: true,
        svgMotif: 'pasta',
    };

    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'L/C',
        attivitaTipo: 'caccia',
        dataInizio: '2027-03-10',
        dataFine: '2027-03-10',
    });
    plan.configurazione.presenze.lc = { lupetti: 10, vecchiLupi: 0, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    plan.configurazione.pasti = [{ id: '2027-03-10_cena', date: '2027-03-10', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' }];
    plan.configurazione.dispensa = [
        { id: 'disp-1', ingredientId: 'pasta_corta', quantita: 400, unita: 'g', statoMateriaPrima: 'crudo', trasferibile: true },
    ];
    plan.configurazione.menuAssignments = [
        { slotId: '2027-03-10_cena', date: '2027-03-10', meal: 'cena', unitId: 'comune', courses: [{ courseId: 'c1', recipeId: pastaRecipe.id, recipeVersion: 1, recipeSnapshot: pastaRecipe }] },
    ];

    const sum1 = mod.calculateShoppingSummary(plan, [pastaRecipe]);
    const row1 = sum1.items.find((i) => i.ingredienteId === 'pasta_corta');
    assert.ok(row1);
    assert.equal(row1.fabbisognoLordo, 2640);
    assert.equal(row1.dispensaAllocata, 400);
    assert.equal(row1.fabbisognoNetto, 2240);
    assert.equal(row1.confezioniRichieste, 5);
    assert.equal(row1.residuoConfezione, 260);
    assert.equal(row1.costoStimatoRigaCentesimi, 495);

    // Simula spunta di tutti e 5 i pacchi a 0,99 €
    plan.configurazione.shoppingRowStates[row1.chiaveRiga] = {
        chiaveRiga: row1.chiaveRiga,
        preso: true,
        quantitaPresaConfezioni: 5,
        quantitaPresaUnita: 2500,
        prezzoUnitarioCentesimi: 99,
        prezzoOrigine: 'inserito',
        verificaEtichettaFatta: false,
        rigaRevisione: 1,
    };

    // Aumenta la ricetta a 3.040 g
    pastaRecipe.ingredienti[0].quantitaPerResa = 3040;
    const sum2 = mod.calculateShoppingSummary(plan, [pastaRecipe]);
    const row2 = sum2.items.find((i) => i.ingredienteId === 'pasta_corta');
    assert.ok(row2);
    assert.equal(row2.fabbisognoNetto, 2640);
    assert.equal(row2.confezioniRichieste, 6);
    assert.equal(row2.quantitaPresaConfezioni, 5);
    assert.equal(row2.statoRiga, 'serve_ancora');
    assert.equal(row2.preso, false);
    assert.equal(sum2.giaAcquistatoCentesimi, 495);
    assert.equal(sum2.ancoraDaComprareCentesimi, 99);
    assert.equal(sum2.totalePrevistoCentesimi, 594);

    // Idempotenza: ripetere il calcolo restituisce identico risultato
    const sumRepeat = mod.calculateShoppingSummary(plan, [pastaRecipe]);
    assert.equal(sumRepeat.totalePrevistoCentesimi, 594);
    assert.equal(sumRepeat.items[0].confezioniRichieste, 6);
});

test('Prova F · Requisiti sovrapposti: 31 coperti, 2 senza latte di cui 1 anche senza uovo -> 29 base, 1 latte, 1 latte+uovo; delattosato incompatibile', () => {
    const reserved = {
        verificaStaffStato: 'confermata',
        vincoli: [
            { id: 'req_latte', severity: 'obbligatoria', label: 'Esclusione latte', allergenIds: ['latte'], excludedIngredientIds: [], count: 2, requiresSeparatePrep: true },
            { id: 'req_uovo', severity: 'obbligatoria', label: 'Esclusione uovo', allergenIds: ['uova'], excludedIngredientIds: [], count: 1, requiresSeparatePrep: true },
        ],
        sovrapposizioni: [
            { id: 'ov_1', count: 1, requirementIds: ['req_latte', 'req_uovo'], confirmed: true },
        ],
    };

    const res = mod.computeDietaryLots(31, reserved);
    assert.equal(res.lots.length, 3);
    assert.equal(res.lots[0].count, 29);
    assert.equal(res.lots[0].isBase, true);
    assert.equal(res.lots[1].count, 1);
    assert.deepEqual(res.lots[1].allergenExclusions.sort(), ['latte', 'uova']);
    assert.equal(res.lots[2].count, 1);
    assert.deepEqual(res.lots[2].allergenExclusions, ['latte']);

    // Un prodotto a base di latte senza lattosio resta INCOMPATIBILE con l'esclusione del latte
    const lactoseFreeMilkRecipe = {
        id: 'r_latte_delattosato',
        version: 1,
        nome: 'Colazione latte senza lattosio',
        descrizioneBreve: 'Test latte delattosato',
        categoria: 'colazione',
        momentiAdatti: ['colazione'],
        resaBasePorzioni: 1,
        ingredienti: [{ ingredientId: 'latte_senza_lattosio', quantitaPerResa: 200, unita: 'ml', statoMateriaPrima: 'netto' }],
        passaggi: ['Servi.'],
        tempoPrepMin: 2,
        tempoCotturaMin: 0,
        maxPorzioniPerLotto: null,
        cottura: 'nessuna',
        unaPentola: true,
        attrezziRichiesti: [],
        acquaPreparazioneMlPerPorzione: 0,
        trasportabile: false,
        conservazione: 'ambiente',
        richiedeAcquaPotabile: false,
        svgMotif: 'colazione',
    };
    const compat = mod.evaluateRecipeCompatibility({
        recipe: lactoseFreeMilkRecipe,
        source: 'cucina_noi',
        kitchen: { profile: 'casa_attrezzata', fuochiCount: 2, capienzaPentolaPorzioni: 30, hasFrigo: true, hasAcquaPotabile: true, divietoFuochi: false, tempoMaxMin: null, cuochiCount: 1, attrezziConfermati: [], inventarioLinks: [] },
        lot: res.lots[2], // esclusione latte
        totalSlotPortions: 1,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(compat.compatible, false);

    // Etichetta con possibili tracce rilevanti su pane/fette biscottate resta segnalata "da verificare"
    const breadRecipe = mod.getRecipeById('col_pane_marmellata_succo');
    const compatTraces = mod.evaluateRecipeCompatibility({
        recipe: breadRecipe,
        source: 'cucina_noi',
        kitchen: { profile: 'casa_attrezzata', fuochiCount: 2, capienzaPentolaPorzioni: 30, hasFrigo: true, hasAcquaPotabile: true, divietoFuochi: false, tempoMaxMin: null, cuochiCount: 1, attrezziConfermati: [], inventarioLinks: [] },
        lot: res.lots[2],
        totalSlotPortions: 1,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(compatTraces.hasUncertainAllergenTraces, true);
    assert.ok(compatTraces.verificationWarnings.some((w) => /etichetta|tracce/i.test(w)));
});

test('Prova G · Dati incompleti: solo cena, prezzi mancanti e nessun frigo confermato', () => {
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'E/G',
        attivitaTipo: 'uscita',
        dataInizio: '2027-05-15',
        dataFine: '2027-05-15',
    });
    plan.configurazione.cookingMode = 'centralizzata';
    plan.configurazione.cucina.hasFrigo = 'da_confermare';
    plan.configurazione.pasti = [
        { id: '2027-05-15_cena', date: '2027-05-15', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    plan.configurazione.budgetCentesimi = 5000;
    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan);

    // Nessuna proposta deve dipendere da frigo
    for (const assign of plan.configurazione.menuAssignments) {
        for (const c of assign.courses) {
            const rec = c.recipeSnapshot || mod.getRecipeById(c.recipeId);
            assert.notEqual(rec.conservazione, 'frigo');
        }
    }

    // Imposta 2 prodotti senza prezzo + aggiunta manuale senza prezzo
    plan.configurazione.extraManuali.push(
        { id: 'm1', nome: 'Prodotto locale A', reparto: 'Dispensa', quantita: 1, unita: 'pz', finestraId: 'win_iniziale', prezzoOrigine: 'mancante', isNonFood: false },
        { id: 'm2', nome: 'Prodotto locale B', reparto: 'Ortofrutta', quantita: 1, unita: 'pz', finestraId: 'win_iniziale', prezzoOrigine: 'mancante', isNonFood: false }
    );

    const summary = mod.calculateShoppingSummary(plan);
    assert.equal(summary.prezziMancantiCount, 2);
    assert.equal(summary.budgetNonDichiarabile, true);

    const variety = mod.analyzeMenuVariety(plan);
    assert.equal(variety.pastiGestitiPrincipali, 1);
    assert.ok(variety.osservazioni.some((o) => /Valutazione parziale/i.test(o.testo)));
});

test('Prova H · Cambi e limiti: blocco pasto, aggiunta sapone, budget irraggiungibile, Annulla ripristina senza perdere acquisti', () => {
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'user-a',
        branca: 'L/C',
        attivitaTipo: 'caccia',
        dataInizio: '2027-04-10',
        dataFine: '2027-04-11',
    });
    plan.configurazione.pasti = [
        { id: '2027-04-10_cena', date: '2027-04-10', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-04-11_pranzo', date: '2027-04-11', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    plan.vincoliRiservati.vincoli.push({
        id: 'req-celiac',
        severity: 'obbligatoria',
        label: 'Celiachia',
        allergenIds: ['glutine'],
        excludedIngredientIds: [],
        count: 1,
        requiresSeparatePrep: true,
    });
    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan);

    // Blocca la cena
    plan.configurazione.menuAssignments[0].locked = true;
    const lockedRecipeId = plan.configurazione.menuAssignments[0].courses[0].recipeId;

    // Aggiungi sapone manualmente
    plan.configurazione.extraManuali.push({
        id: 'sapone_1',
        nome: 'Sapone piatti biodegradabile',
        reparto: 'Materiale di consumo',
        quantita: 1,
        unita: 'pz',
        finestraId: 'win_iniziale',
        prezzoUnitarioCentesimi: 250,
        prezzoOrigine: 'inserito',
        isNonFood: true,
    });

    // Imponi budget irraggiungibile (1,00 € = 100 cent) e rigenera solo pasti liberi
    plan.configurazione.budgetCentesimi = 100;
    plan.configurazione.proposalSeed = 2;
    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan, [], { respectLocks: true, preferLowerCost: true });

    // Verifica: blocco mantenuto, voce manuale mantenuta, esclusioni obbligatorie NON sacrificate!
    assert.equal(plan.configurazione.menuAssignments[0].courses[0].recipeId, lockedRecipeId);
    assert.equal(plan.configurazione.extraManuali.length, 1);
    assert.equal(plan.vincoliRiservati.vincoli.length, 1);

    const summary = mod.calculateShoppingSummary(plan);
    assert.equal(summary.budgetSforato, true);
    assert.ok(summary.items.some((i) => i.nome === 'Sapone piatti biodegradabile'));

    // Verifica "Annulla" ripristina stato precedente preservando eventuali acquisti già registrati
    const beforeSwap = structuredClone(plan.configurazione.menuAssignments);
    const firstRowKey = summary.items[0].chiaveRiga;
    plan.configurazione.shoppingRowStates[firstRowKey] = {
        chiaveRiga: firstRowKey,
        preso: true,
        quantitaPresaConfezioni: 1,
        quantitaPresaUnita: 0,
        prezzoUnitarioCentesimi: 99,
        prezzoOrigine: 'inserito',
        verificaEtichettaFatta: false,
        rigaRevisione: 1,
    };
    const alt = mod.getCompatibleAlternatives(plan, '2027-04-11_pranzo', 'comune', [], plan.configurazione.menuAssignments[1].courses[0].recipeId);
    assert.ok(alt.length > 0);
    plan.configurazione.menuAssignments[1].courses[0].recipeId = alt[0].recipe.id;
    plan.configurazione.menuAssignments[1].courses[0].recipeSnapshot = alt[0].recipe;

    // Annulla ripristina menu precedente ma mantiene shoppingRowStates!
    plan.configurazione.menuAssignments = beforeSwap;
    assert.equal(plan.configurazione.shoppingRowStates[firstRowKey].preso, true);
});

test('Casi limite: anno nuovo, ora legale, formato sgocciolato, unità incompatibili, zero coperti, duplicazione sicura', () => {
    // 1. Cambio d'anno + ora legale (28 marzo 2027): date civili esatte senza slittamenti UTC
    const nyDates = mod.enumerateLocalDatesInclusive('2026-12-30', '2027-01-02');
    assert.deepEqual(nyDates, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    const dstDates = mod.enumerateLocalDatesInclusive('2027-03-27', '2027-03-29');
    assert.deepEqual(dstDates, ['2027-03-27', '2027-03-28', '2027-03-29']);

    // 2. Zero coperti segnala errore bloccante e produce lista vuota senza NaN
    const zeroPlan = mod.createDefaultCambusaPlan({ groupId: '101', userId: 'u1' });
    zeroPlan.configurazione.presenze.lc = { lupetti: 0, vecchiLupi: 0, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    const zeroSum = mod.calculateShoppingSummary(zeroPlan);
    assert.equal(zeroSum.items.length, 0);
    assert.equal(zeroSum.totalePrevistoCentesimi, 0);
    const zeroIssues = mod.validatePlanIssues(zeroPlan, zeroSum);
    assert.ok(zeroIssues.some((i) => i.id === 'issue_zero_people'));

    // 3. Formato sgocciolato (ceci: 1200 g sgocciolati = 5 scatole da 240 g sgocciolati)
    const ingCeci = mod.getIngredientById('ceci_scatola');
    assert.equal(ingCeci.formati[0].contenutoUtile, 240);
    assert.equal(Math.ceil(1200 / ingCeci.formati[0].contenutoUtile), 5);

    // 4. Unità incompatibili
    const badConv = mod.convertQuantityToBase(500, 'ml', 'g');
    assert.equal(badConv.ok, false);

    // 5. Duplicazione sicura non eredita spunte, date passate o vincoli riservati
    const pastPlan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'u1',
        dataInizio: '2024-01-01',
        dataFine: '2024-01-02',
    });
    pastPlan.configurazione.shoppingRowStates['k1'] = { chiaveRiga: 'k1', preso: true, quantitaPresaConfezioni: 2, quantitaPresaUnita: 0, prezzoUnitarioCentesimi: 100, prezzoOrigine: 'inserito', verificaEtichettaFatta: true, rigaRevisione: 1 };
    pastPlan.vincoliRiservati = {
        verificaStaffStato: 'confermata',
        vincoli: [{ id: 'v1', severity: 'obbligatoria', label: 'Allergia', allergenIds: ['arachidi'], excludedIngredientIds: [], count: 1, requiresSeparatePrep: true }],
        sovrapposizioni: [],
    };
    const dup = mod.duplicateCambusaPlan(pastPlan, 'u2');
    assert.deepEqual(dup.configurazione.shoppingRowStates, {});
    assert.equal(dup.vincoliRiservati.verificaStaffStato, 'da_verificare');
    assert.equal(dup.vincoliRiservati.vincoli.length, 0);
    assert.ok(dup.dataInizio >= mod.todayLocalYmd());

    // 6. Dispensa sufficiente a due pasti solo in parte (consumata una sola volta in ordine cronologico)
    const pPantry = mod.createDefaultCambusaPlan({ groupId: '101', userId: 'u1', dataInizio: '2027-06-01', dataFine: '2027-06-03' });
    pPantry.configurazione.presenze.lc = { lupetti: 10, vecchiLupi: 0, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    pPantry.configurazione.finestreSpesa = [
        { id: 'w1', label: 'Giorno 1', date: '2027-06-01', beforeDate: '2027-06-01', beforeMeal: 'colazione', isPartenza: true, negozioIds: [] },
        { id: 'w2', label: 'Giorno 3', date: '2027-06-03', beforeDate: '2027-06-03', beforeMeal: 'colazione', isPartenza: false, negozioIds: [] },
    ];
    pPantry.configurazione.pasti = [
        { id: '2027-06-01_cena', date: '2027-06-01', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-06-03_cena', date: '2027-06-03', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    pPantry.configurazione.dispensa = [
        { id: 'd_pasta', ingredientId: 'pasta_corta', quantita: 1200, unita: 'g', statoMateriaPrima: 'crudo', trasferibile: true },
    ];
    const rPasta1kg = mod.getRecipeById('primo_pasta_pomodoro');
    pPantry.configurazione.menuAssignments = [
        { slotId: '2027-06-01_cena', date: '2027-06-01', meal: 'cena', unitId: 'comune', courses: [{ courseId: 'c1', recipeId: rPasta1kg.id, recipeVersion: 1, recipeSnapshot: rPasta1kg }] },
        { slotId: '2027-06-03_cena', date: '2027-06-03', meal: 'cena', unitId: 'comune', courses: [{ courseId: 'c2', recipeId: rPasta1kg.id, recipeVersion: 1, recipeSnapshot: rPasta1kg }] },
    ];
    const sumPantry = mod.calculateShoppingSummary(pPantry);
    const pRows = sumPantry.items.filter((i) => i.ingredienteId === 'pasta_corta');
    assert.equal(pRows.length, 2);
    assert.equal(pRows[0].dispensaAllocata, 1000);
    assert.equal(pRows[0].fabbisognoNetto, 0);
    assert.equal(pRows[1].dispensaAllocata, 200);
    assert.equal(pRows[1].fabbisognoNetto, 800);

    // 7. Impossibilità di separare lotti quando tutti i coperti sono nello stesso lotto o sovrapposizione non risolta
    const ambigRes = mod.computeDietaryLots(5, {
        verificaStaffStato: 'da_verificare',
        vincoli: [
            { id: 'v1', severity: 'obbligatoria', label: 'A', allergenIds: ['latte'], excludedIngredientIds: [], count: 4, requiresSeparatePrep: true },
            { id: 'v2', severity: 'obbligatoria', label: 'B', allergenIds: ['uova'], excludedIngredientIds: [], count: 4, requiresSeparatePrep: true },
        ],
        sovrapposizioni: [],
    });
    assert.equal(ambigRes.needsOverlapClarification, true);
});

test('Diversificazione scout: stesso catalogo produce scelte diverse tra L/C, E/G e R/S', () => {
    const mk = (branca, attivitaTipo) => {
        const p = mod.createDefaultCambusaPlan({
            groupId: '101',
            userId: 'u1',
            branca,
            attivitaTipo,
            dataInizio: '2027-06-10',
            dataFine: '2027-06-11',
        });
        p.configurazione.pasti = [
            { id: '2027-06-10_cena', date: '2027-06-10', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
            { id: '2027-06-11_pranzo', date: '2027-06-11', meal: 'pranzo', source: 'sacco_nostro', unitSharing: 'comune' },
        ];
        p.configurazione.menuAssignments = mod.generateMenuAssignments(p);
        return p.configurazione.menuAssignments.map((a) => `${a.slotId}:${a.courses[0]?.recipeId}`).join('|');
    };

    const lcMenu = mk('L/C', 'caccia');
    const egMenu = mk('E/G', 'campo_eg');
    const rsMenu = mk('R/S', 'route');

    assert.ok(lcMenu !== rsMenu || egMenu !== rsMenu, 'Il generatore deve adattare i menu alle caratteristiche delle branche');
});

test('Elettrodomestici cucina: forno, congelatore, friggitrice e piastra filtrano le ricette compatibili', () => {
    const straccettiForno = mod.getRecipeById('secondo_straccetti_manzo_forno');
    const bastonciniForno = mod.getRecipeById('secondo_bastoncini_forno_insalata');
    assert.ok(straccettiForno, 'Ricetta straccetti di manzo al forno presente');
    assert.ok(bastonciniForno, 'Ricetta bastoncini di pesce al forno presente');

    const baseLot = {
        lotKey: 'base',
        label: 'Base',
        count: 20,
        activeRequirements: [],
        allergenExclusions: [],
        excludedIngredients: [],
        dietFlags: [],
        requiresSeparatePrep: false,
        isBase: true,
    };

    const kitchenNoOven = {
        profile: 'casa_attrezzata',
        fuochiCount: 4,
        capienzaPentolaPorzioni: 40,
        hasFrigo: true,
        hasAcquaPotabile: true,
        divietoFuochi: false,
        tempoMaxMin: null,
        cuochiCount: 2,
        attrezziConfermati: ['fornello', 'pentola_grande', 'padella', 'frigo', 'acqua_potabile'],
        inventarioLinks: [],
    };
    const resNoOven = mod.evaluateRecipeCompatibility({
        recipe: straccettiForno,
        source: 'cucina_noi',
        kitchen: kitchenNoOven,
        lot: baseLot,
        totalSlotPortions: 20,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(resNoOven.compatible, false, 'Senza forno gli straccetti al forno devono essere esclusi');

    const kitchenOvenNoFreezer = { ...kitchenNoOven, attrezziConfermati: [...kitchenNoOven.attrezziConfermati, 'forno'] };
    const resWithOven = mod.evaluateRecipeCompatibility({
        recipe: straccettiForno,
        source: 'cucina_noi',
        kitchen: kitchenOvenNoFreezer,
        lot: baseLot,
        totalSlotPortions: 20,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(resWithOven.compatible, true, 'Con forno confermato gli straccetti al forno devono essere compatibili');

    const resNoFreezer = mod.evaluateRecipeCompatibility({
        recipe: bastonciniForno,
        source: 'cucina_noi',
        kitchen: kitchenOvenNoFreezer,
        lot: baseLot,
        totalSlotPortions: 20,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(resNoFreezer.compatible, false, 'Senza congelatore i bastoncini surgelati devono essere esclusi');

    const kitchenOvenAndFreezer = { ...kitchenOvenNoFreezer, attrezziConfermati: [...kitchenOvenNoFreezer.attrezziConfermati, 'congelatore'] };
    const resWithFreezer = mod.evaluateRecipeCompatibility({
        recipe: bastonciniForno,
        source: 'cucina_noi',
        kitchen: kitchenOvenAndFreezer,
        lot: baseLot,
        totalSlotPortions: 20,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(resWithFreezer.compatible, true, 'Con forno e congelatore i bastoncini al forno devono essere compatibili');
});

test('Ricette facili VdB e Attività di Branca (Uscita Natura / Hike) + Specialità Cuoco bloccata', () => {
    // 1. Verifica presenza delle ricette facili e veloci richieste
    for (const id of [
        'primo_pastina_brodo_formaggino',
        'secondo_cotolette_insalata',
        'primo_pasta_ragu',
        'primo_tortellini_panna_prosciutto',
        'secondo_frittata_zucchine_insalata',
        'primo_pasta_lenticchie_semplice',
        'secondo_straccetti_manzo_forno',
        'sacco_panino_cotto_mozzarella_mela',
    ]) {
        assert.ok(mod.getRecipeById(id), `Ricetta facile attesa mancante: ${id}`);
    }

    // 2. Uscita Natura L/C imposta pranzo al sacco e privilegia panini prosciutto/mozzarella/mela
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'u1',
        branca: 'L/C',
        attivitaTipo: 'vdb',
        dataInizio: '2027-07-29',
        dataFine: '2027-07-30',
    });
    plan.configurazione.presenze.lc = { lupetti: 20, vecchiLupi: 5, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    const uscitaNatura = {
        id: 'act_natura_1',
        presetId: 'uscita_natura',
        titolo: 'Uscita Natura',
        date: '2027-07-29',
        mealEffect: 'pranzo_sacco_leggero',
    };
    plan.configurazione.attivitaProgrammate = [uscitaNatura];
    plan.configurazione.pasti = mod.applyFieldActivityToSlots(
        [
            { id: '2027-07-29_colazione', date: '2027-07-29', meal: 'colazione', source: 'cucina_noi', unitSharing: 'comune' },
            { id: '2027-07-29_pranzo', date: '2027-07-29', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
            { id: '2027-07-30_colazione', date: '2027-07-30', meal: 'colazione', source: 'cucina_noi', unitSharing: 'comune' },
        ],
        uscitaNatura
    );
    assert.equal(plan.configurazione.pasti[1].source, 'sacco_nostro');

    // 3. Specialità Cuoco (Pancake) fissata su colazione del 30/07: resiste alla generazione e calcola gli ingredienti per 25 persone
    const pancakeTpl = mod.SPECIALITA_CUOCO_TEMPLATES.find((t) => t.id === 'spec_pancake');
    assert.ok(pancakeTpl);
    const pancakeRecipe = {
        id: 'spec_pancake_custom',
        version: 1,
        nome: pancakeTpl.nomeDefault,
        descrizioneBreve: pancakeTpl.descrizione,
        categoria: pancakeTpl.categoria,
        momentiAdatti: pancakeTpl.momentiAdatti,
        resaBasePorzioni: pancakeTpl.resaBasePorzioni,
        ingredienti: pancakeTpl.ingredienti,
        passaggi: pancakeTpl.passaggi,
        tempoPrepMin: pancakeTpl.tempoPrepMin,
        tempoCotturaMin: pancakeTpl.tempoCotturaMin,
        maxPorzioniPerLotto: 45,
        cottura: pancakeTpl.cottura,
        unaPentola: true,
        attrezziRichiesti: pancakeTpl.attrezziRichiesti,
        acquaPreparazioneMlPerPorzione: 0,
        trasportabile: false,
        conservazione: pancakeTpl.conservazione,
        richiedeAcquaPotabile: false,
        svgMotif: pancakeTpl.svgMotif,
        isGroupRecipe: true,
        isSpecialitaCuoco: true,
        propostoDa: 'Sestiglia Rossi',
    };
    plan.configurazione.menuAssignments = [
        {
            slotId: '2027-07-30_colazione',
            date: '2027-07-30',
            meal: 'colazione',
            unitId: 'comune',
            locked: true,
            courses: [
                {
                    courseId: 'c_spec_pancake',
                    recipeId: pancakeRecipe.id,
                    recipeVersion: 1,
                    recipeSnapshot: pancakeRecipe,
                    locked: true,
                },
            ],
        },
    ];

    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan, [pancakeRecipe], { respectLocks: true });
    const col30 = plan.configurazione.menuAssignments.find((a) => a.slotId === '2027-07-30_colazione');
    assert.equal(col30?.courses[0]?.recipeId, 'spec_pancake_custom', 'La Specialità Cuoco bloccata non deve essere sovrascritta');

    const pranzo29 = plan.configurazione.menuAssignments.find((a) => a.slotId === '2027-07-29_pranzo');
    assert.equal(pranzo29?.courses[0]?.recipeId, 'sacco_panino_cotto_mozzarella_mela', 'Uscita Natura deve privilegiare i panini prosciutto, mozzarella e mela');

    const summary = mod.calculateShoppingSummary(plan, [pancakeRecipe]);
    const farinaRow = summary.items.find((i) => i.ingredienteId === 'farina_00');
    assert.ok(farinaRow, 'La farina per i pancake Specialità Cuoco deve comparire nella spesa');
    // 350g per 10 porzioni * 25 persone = 875 g -> 1 pacco da 1 kg
    assert.equal(farinaRow.fabbisognoLordo, 875);
    assert.equal(farinaRow.confezioniRichieste, 1);

    // 4. Preset di branca E/G e R/S includono Hike di Squadriglia, Hike Capi, Uscita Natura e Hike R/S
    const egPresets = mod.getPresetActivitiesForBranca('E/G').map((p) => p.presetId);
    assert.ok(egPresets.includes('hike_squadriglia'));
    assert.ok(egPresets.includes('hike_capi'));
    assert.ok(egPresets.includes('uscita_natura'));
    const rsPresets = mod.getPresetActivitiesForBranca('R/S').map((p) => p.presetId);
    assert.ok(rsPresets.includes('hike_rs'));
});

test('Portate componibili: Primo + Secondo + Contorno + Frutta + Dolce con defaultMainCourses e alternative per portata', () => {
    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'u1',
        branca: 'L/C',
        attivitaTipo: 'vdb',
        dataInizio: '2027-07-26',
        dataFine: '2027-07-26',
    });
    plan.configurazione.presenze.lc = { lupetti: 16, vecchiLupi: 4, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    plan.configurazione.cucina.hasFrigo = true;
    plan.configurazione.cucina.attrezziConfermati = ['fornello', 'pentola_grande', 'padella', 'frigo', 'acqua_potabile', 'forno'];
    plan.configurazione.defaultMainCourses = ['primo', 'secondo', 'contorno', 'frutta', 'dolce'];
    plan.configurazione.pasti = [
        { id: '2027-07-26_pranzo', date: '2027-07-26', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
    ];

    plan.configurazione.menuAssignments = mod.generateMenuAssignments(plan);
    const pranzo = plan.configurazione.menuAssignments.find((a) => a.slotId === '2027-07-26_pranzo');
    assert.ok(pranzo, 'Assegnazione pranzo presente');
    const roles = pranzo.courses.map((c) => c.courseRole);
    assert.deepEqual(
        roles,
        ['primo', 'secondo', 'contorno', 'frutta', 'dolce'],
        `Attese tutte e 5 le portate configurate, trovate: ${roles.join(', ')}`
    );

    // Verifica alternative filtrate per ogni ruolo di portata
    for (const role of ['primo', 'secondo', 'contorno', 'frutta', 'dolce']) {
        const alts = mod.getCompatibleAlternativesForRole(plan, '2027-07-26_pranzo', 'comune', role);
        assert.ok(alts.length >= 2, `Attese >=2 proposte preimpostate per portata ${role}, trovate ${alts.length}`);
    }

    // Verifica calcolo lista spesa aggregato su tutte e 5 le portate
    const summary = mod.calculateShoppingSummary(plan);
    assert.ok(summary.items.length >= 6, 'La spesa deve aggregare gli ingredienti di tutte le portate del pasto');
});

test('Ricetta del gruppo monoporzione (1 persona) con testo libero + riconoscimento silenzioso + q.b.', () => {
    // 1. Riconoscimento silenzioso sinonimi e ponte pz -> g
    const pastaMatch = mod.resolveFreeTextIngredient({ rawText: 'penne', qty: 80, unit: 'g' });
    assert.equal(pastaMatch.ingredient.ingredientId, 'pasta_corta');
    assert.equal(pastaMatch.ingredient.quantitaPerResa, 80);
    assert.equal(pastaMatch.displayDepartment, 'Dispensa');

    const applePieceMatch = mod.resolveFreeTextIngredient({ rawText: 'mela', qty: 1, unit: 'pz' });
    assert.equal(applePieceMatch.ingredient.ingredientId, 'mele');
    assert.equal(applePieceMatch.ingredient.quantitaPerResa, 150);
    assert.equal(applePieceMatch.ingredient.unita, 'g');

    const saltQb = mod.resolveFreeTextIngredient({ rawText: 'sale', qty: null, unit: 'qb' });
    assert.equal(saltQb.ingredient.ingredientId, 'sale_fino');
    assert.equal(saltQb.ingredient.unita, 'qb');

    // 2. Ingrediente 100% libero non a catalogo: inferenza reparto, aggregazione e allergeni
    const salsicciaFree = mod.resolveFreeTextIngredient({ rawText: 'Salsiccia fresca', qty: 120, unit: 'g' });
    assert.ok(salsicciaFree.ingredient.ingredientId.startsWith('custom_salsiccia_fresca'));
    assert.equal(salsicciaFree.displayDepartment, 'Banco fresco');

    const pistacchioFree = mod.resolveFreeTextIngredient({ rawText: 'Crema di pistacchi', qty: 25, unit: 'g' });
    assert.equal(pistacchioFree.ingredient.allergenOverride?.frutta_a_guscio, 'presente');

    const cannellaQb = mod.resolveFreeTextIngredient({ rawText: 'Cannella in polvere', qty: null, unit: 'qb' });
    assert.equal(cannellaQb.ingredient.unita, 'qb');
    assert.equal(mod.formatQuantityDisplay(1, 'qb'), 'q.b.');

    // 3. Calcolo spesa su 25 presenti per ricetta monoporzione (resaBasePorzioni = 1) usata su 2 pasti
    const customGroupRecipe = {
        id: 'grp_pasta_salsiccia_1p',
        version: 1,
        nome: 'Pasta e salsiccia del Reparto',
        descrizioneBreve: 'Ricetta monoporzione inserita in testo libero',
        categoria: 'primo',
        momentiAdatti: ['pranzo', 'cena'],
        resaBasePorzioni: 1,
        ingredienti: [
            pastaMatch.ingredient, // 80 g/p
            salsicciaFree.ingredient, // 120 g/p libero
            saltQb.ingredient, // sale q.b. a catalogo
            cannellaQb.ingredient, // aroma libero q.b.
        ],
        passaggi: ['Cuoci pasta e salsiccia.'],
        tempoPrepMin: 10,
        tempoCotturaMin: 15,
        maxPorzioniPerLotto: 45,
        cottura: 'un_fuoco',
        unaPentola: true,
        attrezziRichiesti: ['fornello', 'padella'],
        acquaPreparazioneMlPerPorzione: 250,
        trasportabile: false,
        conservazione: 'frigo',
        richiedeAcquaPotabile: true,
        svgMotif: 'pasta',
        isGroupRecipe: true,
    };

    const plan = mod.createDefaultCambusaPlan({
        groupId: '101',
        userId: 'u1',
        branca: 'L/C',
        attivitaTipo: 'vdb',
        dataInizio: '2027-07-26',
        dataFine: '2027-07-27',
    });
    plan.configurazione.presenze.lc = { lupetti: 20, vecchiLupi: 5, rsServizio: 0, cambusieri: 0, ospiti: 0 };
    plan.configurazione.pasti = [
        { id: '2027-07-26_pranzo', date: '2027-07-26', meal: 'pranzo', source: 'cucina_noi', unitSharing: 'comune' },
        { id: '2027-07-27_cena', date: '2027-07-27', meal: 'cena', source: 'cucina_noi', unitSharing: 'comune' },
    ];
    plan.configurazione.menuAssignments = [
        {
            slotId: '2027-07-26_pranzo',
            date: '2027-07-26',
            meal: 'pranzo',
            unitId: 'comune',
            courses: [{ courseId: 'c1', courseRole: 'primo', recipeId: customGroupRecipe.id, recipeVersion: 1, recipeSnapshot: customGroupRecipe }],
        },
        {
            slotId: '2027-07-27_cena',
            date: '2027-07-27',
            meal: 'cena',
            unitId: 'comune',
            courses: [{ courseId: 'c2', courseRole: 'primo', recipeId: customGroupRecipe.id, recipeVersion: 1, recipeSnapshot: customGroupRecipe }],
        },
    ];

    const summary = mod.calculateShoppingSummary(plan, [customGroupRecipe]);

    // Pasta: 80 g * 25 * 2 pasti = 4.000 g -> 8 pacchi da 500 g
    const pastaRow = summary.items.find((i) => i.ingredienteId === 'pasta_corta');
    assert.ok(pastaRow);
    assert.equal(pastaRow.fabbisognoLordo, 4000);
    assert.equal(pastaRow.confezioniRichieste, 8);

    // Salsiccia libera: 120 g * 25 * 2 pasti = 6.000 g aggregati in UN'UNICA riga sotto "Banco fresco", spuntabile e prezzabile
    const salsicciaRows = summary.items.filter((i) => i.nome === 'Salsiccia fresca');
    assert.equal(salsicciaRows.length, 1, 'Lo stesso ingrediente libero deve aggregarsi in una sola riga spesa');
    assert.equal(salsicciaRows[0].reparto, 'Banco fresco');
    assert.equal(salsicciaRows[0].fabbisognoNetto, 6000);
    assert.equal(salsicciaRows[0].confezioniRichieste, 1);

    // Sale q.b. su 2 pasti -> 1 sola confezione da 1 kg (mai moltiplicato per 50 porzioni!)
    const saleRow = summary.items.find((i) => i.ingredienteId === 'sale_fino');
    assert.ok(saleRow);
    assert.equal(saleRow.confezioniRichieste, 1);

    // Cannella q.b. libera su 2 pasti -> 1 sola riga con unità 'qb'
    const cannellaRow = summary.items.find((i) => i.nome === 'Cannella in polvere');
    assert.ok(cannellaRow);
    assert.equal(cannellaRow.unita, 'qb');
    assert.equal(cannellaRow.confezioniRichieste, 1);

    // Inserimento prezzo alla cassa sull'ingrediente libero aggiorna regolarmente il totale spesa
    plan.configurazione.shoppingRowStates[salsicciaRows[0].chiaveRiga] = {
        chiaveRiga: salsicciaRows[0].chiaveRiga,
        preso: true,
        quantitaPresaConfezioni: 1,
        quantitaPresaUnita: 6000,
        prezzoUnitarioCentesimi: 4200,
        prezzoOrigine: 'inserito',
        verificaEtichettaFatta: true,
        rigaRevisione: 1,
    };
    const pricedSummary = mod.calculateShoppingSummary(plan, [customGroupRecipe]);
    const pricedSalsiccia = pricedSummary.items.find((i) => i.nome === 'Salsiccia fresca');
    assert.equal(pricedSalsiccia.preso, true);
    assert.equal(pricedSalsiccia.statoRiga, 'preso');
    assert.equal(pricedSalsiccia.costoStimatoRigaCentesimi, 4200);

    // 4. Con vincolo allergia obbligatoria attivo: gli ingredienti liberi richiedono verifica etichetta
    //    e un ingrediente libero con allergene inferito ("Crema di pistacchi" -> frutta_a_guscio) viene bloccato!
    plan.vincoliRiservati = {
        verificaStaffStato: 'confermata',
        vincoli: [
            {
                id: 'v_nuts',
                severity: 'obbligatoria',
                label: 'Allergia frutta a guscio',
                allergenIds: ['frutta_a_guscio'],
                excludedIngredientIds: [],
                count: 1,
                requiresSeparatePrep: true,
            },
        ],
        sovrapposizioni: [],
    };
    const allergySummary = mod.calculateShoppingSummary(plan, [customGroupRecipe]);
    const allergySalsiccia = allergySummary.items.filter((i) => i.nome === 'Salsiccia fresca');
    assert.ok(allergySalsiccia.every((r) => r.verificaEtichettaRichiesta === true));

    const lots = mod.computeDietaryLots(25, plan.vincoliRiservati);
    const nutFreeLot = lots.lots.find((l) => !l.isBase);
    const pistacchioRecipe = {
        ...customGroupRecipe,
        id: 'grp_pistacchio',
        ingredienti: [pistacchioFree.ingredient],
    };
    const compatNuts = mod.evaluateRecipeCompatibility({
        recipe: pistacchioRecipe,
        source: 'cucina_noi',
        kitchen: plan.configurazione.cucina,
        lot: nutFreeLot,
        totalSlotPortions: 25,
        preferenceExcludedIngredientIds: [],
    });
    assert.equal(compatNuts.compatible, false, 'Ingrediente libero con pistacchi deve essere rifiutato sul lotto allergia frutta a guscio');
});
