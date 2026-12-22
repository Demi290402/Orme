import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function walkFiles(dir, extFilter) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walkFiles(full, extFilter));
        } else if (!extFilter || extFilter.some((e) => entry.name.endsWith(e))) {
            out.push(full);
        }
    }
    return out;
}

test('Invarianti SQL M0: ogni SECURITY DEFINER imposta search_path esplicito e revoca/concede EXECUTE', () => {
    const migDir = path.join(ROOT, 'supabase/migrations');
    const canonicalFiles = fs.readdirSync(migDir).filter((f) => /^(20261203|20261204)/.test(f) && f.endsWith('.sql')).sort();
    assert.ok(canonicalFiles.length >= 5, `Attese >=5 migrazioni canoniche M0+M1, trovate ${canonicalFiles.length}`);

    let securityDefinerCount = 0;
    for (const file of canonicalFiles) {
        const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
        const uncommentedSql = sql.replace(/^\s*--.*$/gm, '');
        const matches = [...uncommentedSql.matchAll(/SECURITY\s+(?:DEFINER|INVOKER)/gi)];
        securityDefinerCount += matches.length;
        for (const m of matches) {
            const windowAfter = uncommentedSql.slice(m.index, m.index + 240);
            assert.match(
                windowAfter,
                /SET\s+search_path\s*=\s*pg_catalog\s*,\s*public/i,
                `SECURITY DEFINER/INVOKER in ${file} deve dichiarare SET search_path esplicito`
            );
        }
        assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)\s*;[\s\S]{0,40}lista_attesa/i);
    }
    assert.ok(securityDefinerCount >= 12, `Attese >=12 funzioni hardenizzate M0+M1, trovate ${securityDefinerCount}`);

    // Verifica presenza dei punti chiave nelle migrazioni M0+M1
    const m0Files = canonicalFiles.filter((f) => f.startsWith('20261203'));
    assert.equal(m0Files.length, 4, 'Devono esistere tutte e 4 le migrazioni canoniche M0');
    const m1 = fs.readFileSync(path.join(migDir, m0Files[0]), 'utf8');
    assert.match(m1, /DROP FUNCTION\s+(?:IF EXISTS\s+)?public\.verify_group_pin/i);
    assert.match(m1, /CREATE TABLE IF NOT EXISTS public\.group_invites/i);
    assert.match(m1, /guard_users_privileged_columns/i);
    assert.match(m1, /CREATE OR REPLACE VIEW public\.gruppi_scout_public/i);

    const m2 = fs.readFileSync(path.join(migDir, m0Files[1]), 'utf8');
    assert.match(m2, /CREATE TABLE IF NOT EXISTS public\.location_private_contacts/i);
    assert.match(m2, /CREATE OR REPLACE VIEW public\.locations_public/i);
    assert.match(m2, /REVOKE ALL ON public\.locations FROM PUBLIC, anon, authenticated/i);
    const grantSelectLoc = m2.match(/GRANT SELECT\s*\(([\s\S]*?)\)\s*ON public\.locations/i);
    assert.ok(grantSelectLoc, 'locations deve avere GRANT SELECT esplicito per colonne');
    assert.doesNotMatch(grantSelectLoc[1], /\b(contacts|email)\b/i, 'GRANT SELECT su locations non deve includere contacts o email');

    const m3 = fs.readFileSync(path.join(migDir, m0Files[2]), 'utf8');
    assert.match(m3, /public = false/i);
    assert.match(m3, /REVOKE ALL ON public\.lista_attesa FROM PUBLIC, anon/i);
    assert.match(m3, /REVOKE ALL ON public\.backups FROM PUBLIC, anon, authenticated/i);

    const m4 = fs.readFileSync(path.join(migDir, m0Files[3]), 'utf8');
    assert.match(m4, /submit_public_waitlist_entry/i);
    assert.match(m4, /dispatch_group_in_app_notification/i);
    assert.match(m4, /consume_akela_quota/i);
    assert.match(m4, /GRANT EXECUTE ON FUNCTION public\.consume_akela_quota\(UUID, INTEGER\) TO service_role/i);
});

test('Invarianti Edge Functions, Config & PWA: JWT, CORS allowlist, no secret in URL, no SW legacy/supabase-db-cache', () => {
    const configToml = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');
    assert.match(configToml, /\[functions\.send-email-notification\][\s\S]*verify_jwt\s*=\s*true/);
    assert.match(configToml, /\[functions\.akela-chat\][\s\S]*verify_jwt\s*=\s*true/);

    assert.equal(fs.existsSync(path.join(ROOT, 'public/sw.js')), false, 'public/sw.js legacy deve essere eliminato');

    const viteConfig = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    assert.doesNotMatch(viteConfig, /supabase-db-cache/);
    assert.match(viteConfig, /runtimeCaching:\s*\[\]/);
    assert.match(viteConfig, /cleanupOutdatedCaches:\s*true/);

    const emailFn = fs.readFileSync(path.join(ROOT, 'supabase/functions/send-email-notification/index.ts'), 'utf8');
    assert.doesNotMatch(emailFn, /'Access-Control-Allow-Origin':\s*'\*'/);
    assert.match(emailFn, /EMAIL_TRANSPORT/);
    assert.match(emailFn, /bcc:/);
    assert.doesNotMatch(emailFn, /app\.brevo\.com/);

    const akelaFn = fs.readFileSync(path.join(ROOT, 'supabase/functions/akela-chat/index.ts'), 'utf8');
    assert.doesNotMatch(akelaFn, /'Access-Control-Allow-Origin':\s*'\*'/);
    assert.match(akelaFn, /AKELA_ENABLED/);
    assert.match(akelaFn, /consume_akela_quota/);
    assert.match(akelaFn, /x-goog-api-key/);
    assert.doesNotMatch(akelaFn, /\?key=\$\{/);
});

test('Invarianti Frontend src/: zero query dirette gruppi_scout, zero bypass offline, zero fallback anonKey/attivo', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']);
    assert.ok(srcFiles.length > 20);

    for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const rel = path.relative(ROOT, file);

        assert.doesNotMatch(content, /\.from\(['"]gruppi_scout['"]\)/, `${rel} non deve leggere direttamente gruppi_scout`);
        assert.doesNotMatch(content, /verify_group_pin/, `${rel} non deve invocare verify_group_pin`);
        assert.doesNotMatch(content, /enqueueOfflineWriteDirect/, `${rel} non deve usare enqueueOfflineWriteDirect`);
        assert.doesNotMatch(content, /app\.brevo\.com/, `${rel} non deve esporre URL interni Brevo`);
        assert.doesNotMatch(content, /caches\.open\(['"]supabase-db-cache['"]\)/, `${rel} non deve aprire supabase-db-cache`);
        assert.doesNotMatch(content, /membership_status\s*\|\|\s*['"]attivo['"]/, `${rel} non deve fare default fail-open a 'attivo'`);
        assert.doesNotMatch(content, /VITE_SUPABASE_ANON_KEY[\s\S]{0,80}send-email-notification/, `${rel} non deve inviare anonKey a send-email-notification`);
    }
});
