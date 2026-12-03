/**
 * Utilities di sanitizzazione centralizzate per HTML consentito, URL, testo popup e redirect interni.
 * Pensate per funzionare sia nel browser (DOMParser) che in ambienti headless/test Node.
 */

const ALLOWED_TAGS = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del',
    'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'blockquote', 'hr',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'a', 'span', 'div', 'sub', 'sup', 'code', 'pre'
]);

const DROP_WITH_CONTENT_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math',
    'form', 'input', 'button', 'select', 'textarea', 'noscript', 'template',
    'meta', 'link', 'base', 'applet'
]);

const SAFE_STYLE_PROPS = new Set([
    'text-align', 'font-weight', 'font-style', 'text-decoration',
    'color', 'background-color', 'margin-left', 'padding-left', 'list-style-type'
]);

const SAFE_STYLE_VALUE_RE = /^[#a-zA-Z0-9\s.,()%/-]+$/;
const UNSAFE_CSS_KEYWORDS_RE = /(expression|url\s*\(|javascript:|vbscript:|data:|behavior|@import|-moz-binding)/i;

/**
 * Escapes HTML special characters for safe interpolation inside template strings
 * (e.g. Leaflet popups, tooltips, exported snippets).
 */
export function escapeHtml(input: unknown): string {
    if (input === null || input === undefined) return '';
    return String(input)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export interface SanitizeUrlOptions {
    allowMailto?: boolean;
    allowTel?: boolean;
    allowRelative?: boolean;
}

function stripControlChars(input: string): string {
    let out = '';
    for (let i = 0; i < input.length; i++) {
        const code = input.charCodeAt(i);
        if (code >= 0x20 && code !== 0x7f) {
            out += input[i];
        }
    }
    return out;
}

/**
 * Validates and normalizes an external or relative URL.
 * Rejects javascript:, data:, vbscript:, file:, protocol-relative //evil.com, and control characters.
 */
export function sanitizeUrl(raw: unknown, options: SanitizeUrlOptions = {}): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    // Strip ASCII control characters before checking protocol
    const normalized = stripControlChars(trimmed).trim();
    if (!normalized) return null;

    // Allow safe single-slash internal relative paths if requested
    if (options.allowRelative && normalized.startsWith('/') && !normalized.startsWith('//')) {
        return normalized;
    }

    // Reject protocol-relative URLs (//evil.com)
    if (normalized.startsWith('//')) return null;

    // If no scheme is specified (e.g. "www.example.com"), allow prefixing https:// only if it looks like a hostname
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized);
    if (!hasScheme) {
        if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(normalized)) {
            return `https://${normalized}`;
        }
        return null;
    }

    try {
        const parsed = new URL(normalized);
        const proto = parsed.protocol.toLowerCase();
        if (proto === 'https:' || proto === 'http:') {
            return parsed.href;
        }
        if (options.allowMailto && proto === 'mailto:') {
            return parsed.href;
        }
        if (options.allowTel && proto === 'tel:') {
            return parsed.href;
        }
        return null;
    } catch {
        return null;
    }
}

/**
 * Ensures post-login redirects stay strictly on an internal relative route.
 * Preserves pathname, query string, and hash while blocking open redirects.
 */
export function sanitizeInternalRedirect(raw: unknown, fallback = '/'): string {
    if (typeof raw !== 'string') return fallback;
    const trimmed = stripControlChars(raw.trim());
    if (!trimmed.startsWith('/')) return fallback;
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
    if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)) return fallback;
    return trimmed;
}

function sanitizeInlineStyle(styleValue: string): string {
    if (!styleValue || UNSAFE_CSS_KEYWORDS_RE.test(styleValue)) return '';
    const kept: string[] = [];
    for (const decl of styleValue.split(';')) {
        const idx = decl.indexOf(':');
        if (idx === -1) continue;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        if (!SAFE_STYLE_PROPS.has(prop)) continue;
        if (!val || !SAFE_STYLE_VALUE_RE.test(val) || UNSAFE_CSS_KEYWORDS_RE.test(val)) continue;
        kept.push(`${prop}: ${val}`);
    }
    return kept.join('; ');
}

function sanitizeDomNode(node: Node, doc: Document): Node | null {
    if (node.nodeType === 3 /* TEXT_NODE */) {
        return doc.createTextNode(node.textContent || '');
    }

    if (node.nodeType !== 1 /* ELEMENT_NODE */) {
        return null;
    }

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (DROP_WITH_CONTENT_TAGS.has(tag)) {
        return null;
    }

    // Disallowed tag: unwrap safe children (preserving text), discarding the unsafe tag itself
    if (!ALLOWED_TAGS.has(tag)) {
        const frag = doc.createDocumentFragment();
        for (const child of Array.from(el.childNodes)) {
            const cleanChild = sanitizeDomNode(child, doc);
            if (cleanChild) frag.appendChild(cleanChild);
        }
        return frag;
    }

    const cleanEl = doc.createElement(tag);

    // Copy only allowlisted attributes per tag
    if (tag === 'a') {
        const rawHref = el.getAttribute('href');
        const safeHref = sanitizeUrl(rawHref, { allowMailto: true, allowTel: false, allowRelative: true });
        if (safeHref) {
            cleanEl.setAttribute('href', safeHref);
            if (safeHref.startsWith('http://') || safeHref.startsWith('https://')) {
                cleanEl.setAttribute('target', '_blank');
                cleanEl.setAttribute('rel', 'noopener noreferrer');
            }
        }
    }

    if (tag === 'td' || tag === 'th') {
        const colspan = el.getAttribute('colspan');
        const rowspan = el.getAttribute('rowspan');
        if (colspan && /^\d{1,2}$/.test(colspan)) cleanEl.setAttribute('colspan', colspan);
        if (rowspan && /^\d{1,2}$/.test(rowspan)) cleanEl.setAttribute('rowspan', rowspan);
    }

    const rawStyle = el.getAttribute('style');
    if (rawStyle) {
        const safeStyle = sanitizeInlineStyle(rawStyle);
        if (safeStyle) cleanEl.setAttribute('style', safeStyle);
    }

    for (const child of Array.from(el.childNodes)) {
        const cleanChild = sanitizeDomNode(child, doc);
        if (cleanChild) cleanEl.appendChild(cleanChild);
    }

    return cleanEl;
}

/**
 * Fallback sanitizer when DOMParser is unavailable (e.g. pure Node unit tests).
 * Strips dangerous blocks, event handlers, dangerous protocols, and non-allowlisted tags.
 */
function sanitizeHtmlFallback(dirty: string): string {
    let out = dirty;
    // Drop dangerous tags with their contents
    for (const tag of DROP_WITH_CONTENT_TAGS) {
        const blockRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
        out = out.replace(blockRe, '');
        const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
        out = out.replace(selfRe, '');
    }

    // Remove HTML comments
    out = out.replace(/<!--[\s\S]*?-->/g, '');

    // Rebuild tags keeping only allowlisted tags and safe attributes
    out = out.replace(/<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g, (_match, slash: string, rawTag: string, rawAttrs: string) => {
        const tag = rawTag.toLowerCase();
        if (!ALLOWED_TAGS.has(tag)) return '';
        if (slash) return `</${tag}>`;

        const attrs: string[] = [];
        if (tag === 'a') {
            const hrefMatch = rawAttrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
            const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
            const safeHref = sanitizeUrl(rawHref, { allowMailto: true, allowTel: false, allowRelative: true });
            if (safeHref) {
                attrs.push(`href="${escapeHtml(safeHref)}"`);
                if (safeHref.startsWith('http://') || safeHref.startsWith('https://')) {
                    attrs.push('target="_blank"');
                    attrs.push('rel="noopener noreferrer"');
                }
            }
        }
        if (tag === 'td' || tag === 'th') {
            const cs = rawAttrs.match(/\bcolspan\s*=\s*["']?(\d{1,2})["']?/i);
            const rs = rawAttrs.match(/\browspan\s*=\s*["']?(\d{1,2})["']?/i);
            if (cs) attrs.push(`colspan="${cs[1]}"`);
            if (rs) attrs.push(`rowspan="${rs[1]}"`);
        }
        const styleMatch = rawAttrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (styleMatch) {
            const safeStyle = sanitizeInlineStyle(styleMatch[1] ?? styleMatch[2] ?? '');
            if (safeStyle) attrs.push(`style="${escapeHtml(safeStyle)}"`);
        }
        const isSelfClosing = tag === 'br' || tag === 'hr';
        const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
        return isSelfClosing ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
    });

    return out;
}

/**
 * Sanitizes rich HTML content (verbali ODG/ritorni/varie, location pricing descriptions, pasted HTML)
 * using an explicit tag/attribute/protocol allowlist.
 */
export function sanitizeHtml(dirty: unknown): string {
    if (typeof dirty !== 'string' || !dirty) return '';

    if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
        try {
            const parser = new DOMParser();
            const parsed = parser.parseFromString(dirty, 'text/html');
            const container = document.createElement('div');
            for (const child of Array.from(parsed.body.childNodes)) {
                const clean = sanitizeDomNode(child, document);
                if (clean) container.appendChild(clean);
            }
            return container.innerHTML;
        } catch {
            return sanitizeHtmlFallback(dirty);
        }
    }

    return sanitizeHtmlFallback(dirty);
}

/**
 * Extracts plain text from an HTML fragment after sanitization (useful for exports / previews).
 */
export function stripHtmlToText(dirty: unknown): string {
    const clean = sanitizeHtml(dirty);
    if (!clean) return '';
    if (typeof DOMParser !== 'undefined') {
        try {
            const doc = new DOMParser().parseFromString(clean, 'text/html');
            return (doc.body.textContent || '').trim();
        } catch {
            // fall through
        }
    }
    return clean.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
