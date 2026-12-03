import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let sanitizeMod;
let tmpOutFile;

test.before(async () => {
    tmpOutFile = path.join(os.tmpdir(), `orme-sanitize-test-${Date.now()}.mjs`);
    await esbuild.build({
        entryPoints: [path.resolve('src/lib/sanitize.ts')],
        outfile: tmpOutFile,
        bundle: true,
        format: 'esm',
        platform: 'node',
    });
    sanitizeMod = await import(pathToFileURL(tmpOutFile).href);
});

test.after(() => {
    try {
        if (tmpOutFile && fs.existsSync(tmpOutFile)) fs.unlinkSync(tmpOutFile);
    } catch {
        // ignore cleanup
    }
});

test('escapeHtml neutra caratteri HTML e payload XSS per popup Leaflet', () => {
    const raw = `<img src=x onerror="alert('xss')"> & "test" 'ok'`;
    const escaped = sanitizeMod.escapeHtml(raw);
    assert.ok(!escaped.includes('<img'));
    assert.ok(!escaped.includes('<script'));
    assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; &amp; &quot;test&quot; &#39;ok&#39;');
});

test('sanitizeHtml elimina script, iframe, svg, event handler e protocolli javascript:/data:', () => {
    const payloads = [
        `<p>Ciao <strong>Scout</strong></p><script>alert(1)</script>`,
        `<img src="x" onerror="alert(document.cookie)">`,
        `<svg onload="alert(1)"><circle /></svg>`,
        `<iframe src="https://evil.test"></iframe>`,
        `<a href="javascript:alert(1)" onclick="steal()">Clicca</a>`,
        `<a href="data:text/html,<script>alert(1)</script>">Bad</a>`,
        `<div style="background:url(javascript:alert(1)); color: red;">Testo</div>`,
    ];

    for (const p of payloads) {
        const clean = sanitizeMod.sanitizeHtml(p);
        assert.ok(!/<script/i.test(clean), `script leaked in: ${clean}`);
        assert.ok(!/<iframe/i.test(clean), `iframe leaked in: ${clean}`);
        assert.ok(!/<svg/i.test(clean), `svg leaked in: ${clean}`);
        assert.ok(!/\sonerror\s*=/i.test(clean), `onerror leaked in: ${clean}`);
        assert.ok(!/\sonload\s*=/i.test(clean), `onload leaked in: ${clean}`);
        assert.ok(!/\sonclick\s*=/i.test(clean), `onclick leaked in: ${clean}`);
        assert.ok(!/javascript:/i.test(clean), `javascript: leaked in: ${clean}`);
        assert.ok(!/data:text\/html/i.test(clean), `data: leaked in: ${clean}`);
    }

    const safeHtml = sanitizeMod.sanitizeHtml(
        `<p>Quota <strong>10 €</strong> — <a href="https://santagiusta.synthetic.orme.test/info">Sito</a></p><table><tr><td>Cella</td></tr></table>`
    );
    assert.ok(safeHtml.includes('<strong>10 €</strong>'));
    assert.ok(safeHtml.includes('href="https://santagiusta.synthetic.orme.test/info"'));
    assert.ok(safeHtml.includes('rel="noopener noreferrer"'));
    assert.ok(safeHtml.includes('<table>'));
});

test('sanitizeUrl consente solo schemi allowlisted e blocca javascript:, data:, //evil.com', () => {
    assert.equal(sanitizeMod.sanitizeUrl('https://orme.example/base'), 'https://orme.example/base');
    assert.equal(sanitizeMod.sanitizeUrl('www.example.org'), 'https://www.example.org');
    assert.equal(sanitizeMod.sanitizeUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeMod.sanitizeUrl('JAVASCRIPT:alert(1)'), null);
    assert.equal(sanitizeMod.sanitizeUrl('data:text/html;base64,PHNjcmlwdD4='), null);
    assert.equal(sanitizeMod.sanitizeUrl('vbscript:msgbox(1)'), null);
    assert.equal(sanitizeMod.sanitizeUrl('file:///etc/passwd'), null);
    assert.equal(sanitizeMod.sanitizeUrl('//evil.example/phish'), null);
    assert.equal(sanitizeMod.sanitizeUrl('mailto:info@example.org'), null);
    assert.equal(sanitizeMod.sanitizeUrl('mailto:info@example.org', { allowMailto: true }), 'mailto:info@example.org');
});

test('sanitizeInternalRedirect preserva query/hash interni e blocca open redirect', () => {
    assert.equal(
        sanitizeMod.sanitizeInternalRedirect('/verbali/membri?tab=sicurezza#top'),
        '/verbali/membri?tab=sicurezza#top'
    );
    assert.equal(sanitizeMod.sanitizeInternalRedirect('/location/11111111-1111-4111-8111-000000000000'), '/location/11111111-1111-4111-8111-000000000000');
    assert.equal(sanitizeMod.sanitizeInternalRedirect('//evil.example/login'), '/');
    assert.equal(sanitizeMod.sanitizeInternalRedirect('https://evil.example/login'), '/');
    assert.equal(sanitizeMod.sanitizeInternalRedirect('/\\evil.example'), '/');
    assert.equal(sanitizeMod.sanitizeInternalRedirect('javascript:alert(1)'), '/');
});
