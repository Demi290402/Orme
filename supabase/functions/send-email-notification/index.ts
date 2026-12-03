// supabase/functions/send-email-notification/index.ts
// M0 Hardened Email Notification Edge Function:
// - Mandatory JWT verification (never trusts anon key or unauthenticated requests)
// - Server-derived canonical group & active membership verification
// - Recipients ALWAYS computed server-side (zero client-supplied recipientEmail/recipientEmails)
// - Idempotency + per-actor rate limiting via notification_dispatch_log
// - Strict HTML escaping + URL origin allowlist + BCC isolation
// - Minimized PII in emails (especially lista_attesa) and zero PII in logs
// - Supports EMAIL_TRANSPORT=mock for isolated tests without real mail delivery

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const APP_ORIGIN = (Deno.env.get("APP_ORIGIN") || "https://orme.pages.dev").replace(/\/$/, "");
const SUPPORT_EMAIL = Deno.env.get("SUPPORT_EMAIL") || "appormescout@gmail.com";
const ALLOWED_ORIGINS = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") || `${APP_ORIGIN},http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:5173,http://localhost:5173`)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
);

const MAX_EMAILS_PER_ACTOR_PER_HOUR = 10;
const ALLOWED_TYPES = new Set([
  "verbale",
  "richiesta_accesso",
  "nuovo_capo",
  "lista_attesa",
  "aggiornamento_luoghi",
  "segnalazione_problema",
  "generic",
]);

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : APP_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeActionUrl(rawUrl: unknown, fallbackPath = "/"): string {
  if (typeof rawUrl === "string" && rawUrl.trim().length > 0) {
    try {
      const parsed = new URL(rawUrl.trim(), APP_ORIGIN);
      const allowedApp = new URL(APP_ORIGIN);
      if (parsed.protocol === "https:" && parsed.origin === allowedApp.origin) {
        return parsed.toString();
      }
      if (rawUrl.trim().startsWith("/") && !rawUrl.trim().startsWith("//")) {
        return `${APP_ORIGIN}${rawUrl.trim()}`;
      }
    } catch {
      // fallback below
    }
  }
  return `${APP_ORIGIN}${fallbackPath}`;
}

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, corsHeaders);
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY");
    const EMAIL_TRANSPORT = (Deno.env.get("EMAIL_TRANSPORT") || "brevo").toLowerCase();

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "SERVICE_UNAVAILABLE" }, 503, corsHeaders);
    }

    // 1. Mandatory JWT Verification
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "UNAUTHORIZED" }, 401, corsHeaders);
    }
    const jwt = authHeader.slice(7).trim();
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(jwt);
    if (authErr || !authData?.user?.id) {
      return jsonResponse({ error: "UNAUTHORIZED" }, 401, corsHeaders);
    }
    const actorId = authData.user.id;

    // 2. Load canonical actor profile server-side
    const { data: actorProfile, error: actorErr } = await supabaseAdmin
      .from("users")
      .select("id, email, first_name, last_name, nickname, group_id, group_name, membership_status, group_role")
      .eq("id", actorId)
      .single();

    if (actorErr || !actorProfile) {
      return jsonResponse({ error: "FORBIDDEN" }, 403, corsHeaders);
    }

    // 3. Parse & validate payload (strictly bounded; recipientEmail/recipientEmails IGNORED!)
    const rawText = await req.text();
    if (rawText.length > 16384) {
      return jsonResponse({ error: "PAYLOAD_TOO_LARGE" }, 413, corsHeaders);
    }
    const payload = JSON.parse(rawText || "{}");
    const type = typeof payload.type === "string" && ALLOWED_TYPES.has(payload.type) ? payload.type : "generic";
    const idempotencyKey = typeof payload.idempotencyKey === "string" && payload.idempotencyKey.trim().length >= 8
      ? payload.idempotencyKey.trim().slice(0, 128)
      : crypto.randomUUID();

    // 4. Specific Authorization per Notification Type
    const canonicalGroupId = actorProfile.group_id ? String(actorProfile.group_id).trim() : "";
    const isActiveMember = actorProfile.membership_status === "attivo" && canonicalGroupId.length > 0;
    const isPendingOwnGroup = actorProfile.membership_status === "in_attesa" && canonicalGroupId.length > 0;

    if (type === "segnalazione_problema") {
      // Any authenticated user can file a support report to server-configured SUPPORT_EMAIL
    } else if (type === "richiesta_accesso" || type === "nuovo_capo") {
      if (!isActiveMember && !isPendingOwnGroup) {
        return jsonResponse({ error: "FORBIDDEN" }, 403, corsHeaders);
      }
    } else {
      // All group operational notifications require active membership in canonical group
      if (!isActiveMember) {
        return jsonResponse({ error: "FORBIDDEN" }, 403, corsHeaders);
      }
    }

    // 5. Rate Limit & Idempotency (fail-closed)
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const { count: recentCount, error: rlErr } = await supabaseAdmin
      .from("notification_dispatch_log")
      .select("id", { count: "exact", head: true })
      .eq("actor_id", actorId)
      .eq("channel", "email")
      .gte("created_at", oneHourAgo);

    if (rlErr) {
      console.error("[send-email-notification] Rate-limit query failed");
      return jsonResponse({ error: "SERVICE_UNAVAILABLE" }, 503, corsHeaders);
    }
    if ((recentCount || 0) >= MAX_EMAILS_PER_ACTOR_PER_HOUR) {
      return jsonResponse({ error: "RATE_LIMITED" }, 429, corsHeaders);
    }

    const logKey = `email:${canonicalGroupId || "support"}:${idempotencyKey}`;
    const { error: idempErr } = await supabaseAdmin
      .from("notification_dispatch_log")
      .insert({
        idempotency_key: logKey,
        group_id: canonicalGroupId || "support",
        actor_id: actorId,
        channel: "email",
        notification_type: type,
        recipient_count: 0,
      });

    if (idempErr) {
      if (String(idempErr.code) === "23505") {
        return jsonResponse({ sent: false, duplicate: true, recipientsCount: 0 }, 200, corsHeaders);
      }
      console.error("[send-email-notification] Dispatch log write failed");
      return jsonResponse({ error: "SERVICE_UNAVAILABLE" }, 503, corsHeaders);
    }

    // 6. Server-Side Recipient Resolution (NEVER trust client-supplied addresses)
    let recipients: string[] = [];
    const prefCategory =
      type === "verbale"
        ? "verbali"
        : type === "lista_attesa"
        ? "lista_attesa"
        : type === "aggiornamento_luoghi"
        ? "aggiornamento_luoghi"
        : type === "richiesta_accesso" || type === "nuovo_capo"
        ? "richiesta_accesso"
        : null;

    if (type === "segnalazione_problema") {
      recipients = [SUPPORT_EMAIL];
    } else {
      const { data: activeUsers, error: uErr } = await supabaseAdmin
        .from("users")
        .select("id, email, notification_preferences")
        .eq("group_id", canonicalGroupId)
        .eq("membership_status", "attivo");

      if (uErr) {
        return jsonResponse({ error: "SERVICE_UNAVAILABLE" }, 503, corsHeaders);
      }

      const { data: archivedMembers } = await supabaseAdmin
        .from("membri")
        .select("user_id")
        .eq("group_id", canonicalGroupId)
        .eq("attivo", false);

      const archivedSet = new Set((archivedMembers || []).map((m: { user_id?: string }) => m.user_id).filter(Boolean));
      const excludeSelf = Boolean(payload.excludeSelf);

      const resolved = new Set<string>();
      for (const u of activeUsers || []) {
        if (excludeSelf && u.id === actorId) continue;
        if (archivedSet.has(u.id)) continue;

        const defaultPref = prefCategory === "verbali" || prefCategory === "richiesta_accesso" ? "entrambe" : "disattivo";
        const pref = prefCategory
          ? (u.notification_preferences?.[prefCategory] || defaultPref)
          : "entrambe";

        if (pref !== "email" && pref !== "entrambe") continue;

        const em = String(u.email || "").trim().toLowerCase();
        if (em && em.includes("@") && !em.endsWith(".example") && !em.includes("example.com")) {
          resolved.add(em);
        }
      }
      recipients = Array.from(resolved);
    }

    if (recipients.length === 0) {
      return jsonResponse({ sent: false, recipientsCount: 0 }, 200, corsHeaders);
    }

    // 7. Build Minimized, Escaped Email Content (ZERO minor PII for lista_attesa!)
    const safeGroupName = escapeHtml(actorProfile.group_name || "Comunità Capi");
    let finalSubject = "[Orme] Notifica Comunità Capi";
    let safeHeading = "Nuova notifica su Orme";
    let safeBody = "È disponibile un nuovo aggiornamento nella tua Comunità Capi su Orme.";
    let safeActionUrl = sanitizeActionUrl(payload.actionUrl, "/");
    let safeActionLabel = "Apri Orme";

    if (type === "lista_attesa") {
      // Strict data minimization: NEVER include minor names, DOB, class, or parent phone in emails!
      finalSubject = `[Orme] Aggiornamento Lista d'Attesa — ${actorProfile.group_name || "Gruppo"}`;
      safeHeading = "Aggiornamento nella Lista d'Attesa";
      safeBody = "È presente una nuova richiesta o modifica nella Lista d'Attesa del gruppo. Per tutelare la privacy dei minori, i dettagli sono consultabili esclusivamente all'interno dell'area riservata di Orme.";
      safeActionUrl = `${APP_ORIGIN}/lista-attesa`;
      safeActionLabel = "Apri Lista d'Attesa";
    } else if (type === "richiesta_accesso") {
      finalSubject = `[Orme] Nuova richiesta di accesso CoCa — ${actorProfile.group_name || "Gruppo"}`;
      safeHeading = "Nuova richiesta di accesso alla Comunità Capi";
      safeBody = "Un nuovo capo ha richiesto l'accesso alla Comunità Capi. Accedi alla sezione Sicurezza & Accessi su Orme per esaminare e votare la richiesta.";
      safeActionUrl = `${APP_ORIGIN}/verbali/membri?tab=sicurezza`;
      safeActionLabel = "Esamina Richiesta";
    } else if (type === "nuovo_capo") {
      finalSubject = `[Orme] Nuovo ingresso in Comunità Capi — ${actorProfile.group_name || "Gruppo"}`;
      safeHeading = "Nuovo ingresso in Comunità Capi";
      safeBody = "Un nuovo capo è stato abilitato nella Comunità Capi. Consulta la sezione Membri CoCa su Orme per i dettagli.";
      safeActionUrl = `${APP_ORIGIN}/verbali/membri`;
      safeActionLabel = "Vai a Membri CoCa";
    } else if (type === "verbale") {
      const cleanTitle = String(payload.subject || payload.title || "Nuovo Verbale CoCa").slice(0, 120);
      finalSubject = `[Orme] ${cleanTitle}`;
      safeHeading = escapeHtml(cleanTitle);
      safeBody = "È stato pubblicato o aggiornato un verbale di Comunità Capi. Accedi a Orme per leggere l'ordine del giorno e le decisioni.";
      safeActionUrl = sanitizeActionUrl(payload.actionUrl, "/verbali");
      safeActionLabel = "Leggi il Verbale su Orme";
    } else if (type === "aggiornamento_luoghi") {
      const cleanTitle = String(payload.title || "Aggiornamento catalogo luoghi").slice(0, 120);
      finalSubject = `[Orme] ${cleanTitle}`;
      safeHeading = escapeHtml(cleanTitle);
      safeBody = escapeHtml(String(payload.body || "Una scheda luogo è stata aggiornata su Orme.").slice(0, 300));
      safeActionUrl = sanitizeActionUrl(payload.actionUrl, "/");
      safeActionLabel = "Apri Scheda Luogo";
    } else if (type === "segnalazione_problema") {
      const cat = String(payload.issueCategory || "Generale").slice(0, 50);
      const title = String(payload.title || "Segnalazione utente").slice(0, 120);
      finalSubject = `[Orme Segnalazione] ${cat}: ${title}`;
      safeHeading = escapeHtml(title);
      safeBody = `Categoria: ${escapeHtml(cat)}<br/>Gruppo: ${safeGroupName}<br/><br/>${escapeHtml(String(payload.body || "").slice(0, 1500))}`;
      safeActionUrl = APP_ORIGIN;
      safeActionLabel = "Apri Orme";
    }

    const htmlContent = `<!DOCTYPE html>
<html lang="it">
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f4f7f5; padding:24px; color:#1f2937;">
  <div style="max-width:560px; margin:0 auto; background:#ffffff; border-radius:16px; padding:28px; border:1px solid #e5e7eb;">
    <p style="font-size:11px; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:#2f855a; margin:0 0 8px;">ORME · ${safeGroupName}</p>
    <h1 style="font-size:20px; margin:0 0 14px; color:#111827;">${safeHeading}</h1>
    <p style="font-size:14px; line-height:1.6; color:#374151; margin:0 0 24px;">${safeBody}</p>
    <a href="${escapeHtml(safeActionUrl)}" style="display:inline-block; background:#2f855a; color:#ffffff; text-decoration:none; font-weight:700; font-size:14px; padding:12px 20px; border-radius:10px;">${escapeHtml(safeActionLabel)}</a>
    <p style="font-size:11px; color:#9ca3af; margin:24px 0 0;">Messaggio automatico generato da Orme. Puoi gestire le tue preferenze nelle Impostazioni.</p>
  </div>
</body>
</html>`;

    const senderEmail = Deno.env.get("BREVO_SENDER_EMAIL") || SUPPORT_EMAIL;
    const senderName = Deno.env.get("BREVO_SENDER_NAME") || "Orme — Comunità Capi";

    // Update recipient_count in log (zero PII logged!)
    await supabaseAdmin
      .from("notification_dispatch_log")
      .update({ recipient_count: recipients.length })
      .eq("idempotency_key", logKey);

    console.log(`[send-email-notification] dispatch type=${type} group=${canonicalGroupId || "support"} recipients=${recipients.length} transport=${EMAIL_TRANSPORT}`);

    if (EMAIL_TRANSPORT === "mock") {
      return jsonResponse({ sent: true, mock: true, recipientsCount: recipients.length }, 200, corsHeaders);
    }

    if (!BREVO_API_KEY) {
      return jsonResponse({ error: "MAILER_NOT_CONFIGURED" }, 503, corsHeaders);
    }

    // Isolate recipient addresses using BCC so members never see each other's emails in To:
    const brevoPayload =
      recipients.length === 1
        ? {
            sender: { name: senderName, email: senderEmail },
            to: [{ email: recipients[0] }],
            subject: finalSubject,
            htmlContent,
          }
        : {
            sender: { name: senderName, email: senderEmail },
            to: [{ email: senderEmail }],
            bcc: recipients.map((email) => ({ email })),
            subject: finalSubject,
            htmlContent,
          };

    const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": BREVO_API_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify(brevoPayload),
    });

    if (!brevoRes.ok) {
      console.error(`[send-email-notification] Upstream mailer error status=${brevoRes.status}`);
      return jsonResponse({ error: "MAIL_DELIVERY_FAILED" }, 502, corsHeaders);
    }

    return jsonResponse({ sent: true, recipientsCount: recipients.length }, 200, corsHeaders);
  } catch {
    console.error("[send-email-notification] Unhandled exception");
    return jsonResponse({ error: "INTERNAL_ERROR" }, 500, corsHeaders);
  }
});
