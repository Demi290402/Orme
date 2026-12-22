import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let dupMod;
let tmpOutFile;

test.before(async () => {
    tmpOutFile = path.join(os.tmpdir(), `orme-duplicate-test-${Date.now()}.mjs`);
    await esbuild.build({
        entryPoints: [path.resolve('src/lib/duplicateDetection.ts')],
        outfile: tmpOutFile,
        bundle: true,
        format: 'esm',
        platform: 'node',
    });
    dupMod = await import(pathToFileURL(tmpOutFile).href);
});

test.after(() => {
    try {
        if (tmpOutFile && fs.existsSync(tmpOutFile)) fs.unlinkSync(tmpOutFile);
    } catch {
        // ignore cleanup
    }
});

test('omonimia territoriale: comuni omonimi in province o regioni diverse non generano falsi duplicati', () => {
    const existingPuglia = {
        id: '11111111-1111-4111-8111-000000000006',
        name: 'Base San Giovanni',
        region: 'Puglia',
        province: 'Foggia',
        commune: 'San Giovanni',
        activities: ['Campo di gruppo'],
        quickNote: 'Fixture Puglia',
        contacts: [],
        avgRating: 4.0,
        reviewsCount: 1,
        priceCategory: 1,
        lastUpdatedAt: '2026-10-01T00:00:00.000Z',
        lastUpdatedBy: 'user-a',
    };

    const candidateLombardia = {
        name: 'Base San Giovanni',
        region: 'Lombardia',
        province: 'Brescia',
        commune: 'San Giovanni',
    };

    const resultDiffProvince = dupMod.findDuplicateLocation(candidateLombardia, [existingPuglia]);
    assert.equal(resultDiffProvince.isDuplicate, false);
    assert.equal(resultDiffProvince.allMatches.length, 0);

    // Same commune + same region, different province (e.g. San Giovanni Rotondo vs Castro LE/BG)
    const candidateDiffRegionOnly = {
        name: 'Base San Giovanni',
        region: 'Lombardia',
        commune: 'San Giovanni',
    };
    const resultDiffRegion = dupMod.findDuplicateLocation(candidateDiffRegionOnly, [existingPuglia]);
    assert.equal(resultDiffRegion.isDuplicate, false);
    assert.equal(resultDiffRegion.allMatches.length, 0);
});

test('omonimia nello stesso comune e provincia canonica (es. FC vs Forlì-Cesena) viene rilevata come avviso/duplicato', () => {
    const existing = {
        id: '11111111-1111-4111-8111-000000000009',
        name: "Casa Forlì Sant'Agata",
        region: 'Emilia-Romagna',
        province: 'Forlì-Cesena',
        commune: "Sant'Agata Feltria",
        activities: ['Campo estivo'],
        quickNote: 'Nota test',
        contacts: [],
        avgRating: 4.3,
        reviewsCount: 1,
        priceCategory: 1,
        lastUpdatedAt: '2026-10-01T00:00:00.000Z',
        lastUpdatedBy: 'user-a',
    };

    const candidateSamePlace = {
        name: "Casa Forli SantAgata",
        region: 'Emilia',
        province: 'FC',
        commune: "Sant'Agata Feltria",
    };

    const resultSame = dupMod.findDuplicateLocation(candidateSamePlace, [existing]);
    assert.ok(resultSame.hasWarning);
    assert.ok(resultSame.bestMatch);
    assert.equal(resultSame.bestMatch.pillars.name, true);
    assert.equal(resultSame.bestMatch.pillars.commune, true);
});
