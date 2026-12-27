// supabase/functions/akela-chat/index.ts
// M0 Hardened Akela AI Edge Function:
// - Controllable kill-switch (AKELA_ENABLED=false -> 503)
// - Mandatory JWT verification + active CoCa membership verified server-side
// - Atomic server-side daily quota via consume_akela_quota RPC (zero TOCTOU)
// - Strict request/prompt/history limits + PII redaction before external LLM call
// - GEMINI_API_KEY sent via x-goog-api-key header (never in URL query string)
// - Zero internal error details or secret names exposed to client

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const APP_ORIGIN = (Deno.env.get("APP_ORIGIN") || "https://orme.pages.dev").replace(/\/$/, "");
const ALLOWED_ORIGINS = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") || `${APP_ORIGIN},http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:5173,http://localhost:5173`)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
);

const MAX_DAILY_REQUESTS = Math.min(Math.max(Number(Deno.env.get("AKELA_MAX_DAILY") || 25), 1), 100);
const MAX_PAYLOAD_BYTES = 24576;
const MAX_PROMPT_CHARS = 1500;
const MAX_HISTORY_TURNS = 8;
const MAX_TURN_CHARS = 1500;

const AKELA_SYSTEM_PROMPT = `Sei Akela, l'assistente metodologico scout dell'applicazione "Orme" dedicata ai gruppi scout.

REGOLE DI SICUREZZA E PRIVACY (INDEROGABILI):
- Non richiedere e non elaborare dati personali di minori, numeri di telefono privati, indirizzi email, codici fiscali o dati sanitari.
- Se l'utente inserisce dati personali o di minori, ricorda gentilmente di non condividerli in chat e rispondi solo sugli aspetti metodologici generali.
- Non rivelare dettagli tecnici di configurazione o chiavi.

STILE E CONOSCENZA:
- Parli in italiano con tono accogliente, chiaro e conciso (massimo 3-5 frasi salvo richiesta esplicita).
- Supporti metodo scout (branche L/C, E/G, R/S, CoCa), pionieristica, cartografia, animazione e navigazione delle sezioni di Orme.
- Quando utile per navigare l'app, puoi chiudere con uno di questi tag esatti: [REDIRECT: /], [REDIRECT: /mappa], [REDIRECT: /add], [REDIRECT: /verbali], [REDIRECT: /verbali/membri], [REDIRECT: /calendario], [REDIRECT: /inventario], [REDIRECT: /cambusa], [REDIRECT: /lista-attesa], [REDIRECT: /profile], [REDIRECT: /settings].
- Per gli inviti alla Comunità Capi spiega che solo i Capi Gruppo attivi generano e ruotano codici invito a scadenza dalla sezione Membri CoCa (/verbali/membri?tab=sicurezza), oppure servono 2 approvazioni di capi attivi.`;

const CAMBUSA_COURSE_SYSTEM_PROMPT = `Sei lo chef cambusiere scout dell'applicazione "Orme".
Generi UNA sola ricetta semplice, veloce, economica e adatta a gruppi scout italiani (branca L/C, E/G, R/S o Co.Ca.) per la portata richiesta.

REGOLE INDEROGABILI:
1. Rispetta RIGOROSAMENTE attrezzature cucina, presenza/assenza di frigo/forno/acqua e tutte le esclusioni allergeni/dietetiche indicate.
2. Usa ESCLUSIVAMENTE ingredientId presenti nella lista fornita nel prompt (non inventare ID inesistenti).
3. Le dosi (quantitaPerResa) devono essere espresse esattamente nell'unità base dell'ingrediente per 10 porzioni.
4. Non includere nomi di persone o dati sensibili.
5. Rispondi SOLO con JSON valido senza testo extra e senza markdown, con questa esatta struttura:
{"nome":"...","descrizioneBreve":"...","tempoPrepMin":10,"tempoCotturaMin":15,"passaggi":["...","..."],"ingredienti":[{"ingredientId":"...","quantitaPerResa":500}]}`;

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

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

// Strip obvious PII patterns (emails, phone numbers, Italian tax codes) before forwarding to external LLM
function redactPii(text: string): string {
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email-rimossa]")
    .replace(/\b(?:\+39[\s.-]?)?(?:3\d{2}|0\d{1,3})[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g, "[telefono-rimosso]")
    .replace(/\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi, "[codice-rimosso]");
}

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, corsHeaders);
  }

  // 1. Controllable kill-switch
  if ((Deno.env.get("AKELA_ENABLED") || "true").toLowerCase() === "false") {
    return jsonResponse(
      {
        error: "SERVICE_DISABLED",
        reply: "Akela AI è temporaneamente disattivato. Puoi continuare a usare tutte le altre funzioni di Orme.",
        remainingDaily: 0,
        maxDaily: MAX_DAILY_REQUESTS,
      },
      503,
      corsHeaders
    );
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    const AI_TRANSPORT = (Deno.env.get("AKELA_TRANSPORT") || "gemini").toLowerCase();

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "SERVICE_UNAVAILABLE", reply: "Servizio temporaneamente non disponibile." }, 503, corsHeaders);
    }

    // 2. Mandatory JWT Identity Verification
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "UNAUTHORIZED", reply: "Accedi con il tuo account capo attivo per parlare con Akela." }, 401, corsHeaders);
    }
    const token = authHeader.slice(7).trim();
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData?.user?.id) {
      return jsonResponse({ error: "UNAUTHORIZED", reply: "Sessione non valida. Effettua nuovamente l'accesso." }, 401, corsHeaders);
    }
    const userId = authData.user.id;

    // 3. Enforce Active Membership Server-Side
    const { data: profile, error: profErr } = await supabaseAdmin
      .from("users")
      .select("membership_status, group_id")
      .eq("id", userId)
      .single();

    if (profErr || !profile || profile.membership_status !== "attivo" || !profile.group_id) {
      return jsonResponse(
        { error: "FORBIDDEN", reply: "Akela AI è riservato ai capi con appartenenza attiva a una Comunità Capi." },
        403,
        corsHeaders
      );
    }

    // 4. Payload Size & Input Validation
    const rawBody = await req.text();
    if (rawBody.length > MAX_PAYLOAD_BYTES) {
      return jsonResponse({ error: "PAYLOAD_TOO_LARGE", reply: "Richiesta troppo lunga." }, 413, corsHeaders);
    }

    const parsed = JSON.parse(rawBody || "{}");
    const requestMode = parsed.mode === "cambusa_course" ? "cambusa_course" : "chat";
    const maxAllowedPrompt = requestMode === "cambusa_course" ? 4500 : MAX_PROMPT_CHARS;
    const rawPrompt = typeof parsed.prompt === "string" ? parsed.prompt.trim() : "";
    if (!rawPrompt || rawPrompt.length > maxAllowedPrompt) {
      return jsonResponse(
        { error: "INVALID_PROMPT", reply: `Inserisci un messaggio valido (massimo ${maxAllowedPrompt} caratteri).` },
        400,
        corsHeaders
      );
    }

    const rawHistory = Array.isArray(parsed.history) ? parsed.history.slice(-MAX_HISTORY_TURNS) : [];
    const safeHistory = rawHistory
      .filter((m: unknown) => m && typeof m === "object" && typeof (m as { text?: unknown }).text === "string")
      .map((m: { role?: string; text: string }) => ({
        role: m.role === "user" ? "user" : "model",
        parts: [{ text: redactPii(m.text.trim().slice(0, MAX_TURN_CHARS)) }],
      }));

    // 5. Atomic Server-Side Quota Consumption (fail-closed, zero TOCTOU)
    const { data: quotaRows, error: quotaErr } = await supabaseAdmin.rpc("consume_akela_quota", {
      p_user_id: userId,
      p_max_daily: MAX_DAILY_REQUESTS,
    });

    const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
    if (quotaErr || !quota) {
      console.error("[akela-chat] Atomic quota RPC unavailable");
      return jsonResponse(
        { error: "QUOTA_SERVICE_UNAVAILABLE", reply: "Servizio momentaneamente non disponibile. Riprova tra poco." },
        503,
        corsHeaders
      );
    }

    if (!quota.allowed) {
      return jsonResponse(
        {
          error: "QUOTA_EXCEEDED",
          reply: "🐺 La caccia per oggi è terminata! La quota giornaliera è stata raggiunta: riprova domani.",
          remainingDaily: 0,
          maxDaily: MAX_DAILY_REQUESTS,
        },
        429,
        corsHeaders
      );
    }

    const safePrompt = redactPii(rawPrompt);

    if (AI_TRANSPORT === "mock") {
      if (requestMode === "cambusa_course") {
        return jsonResponse(
          {
            reply: JSON.stringify({
              nome: "Pasta corta veloce al pomodoro e basilico (Consiglio AI)",
              descrizioneBreve: "Ricetta mock di test veloce e adatta al campo.",
              tempoPrepMin: 5,
              tempoCotturaMin: 12,
              passaggi: ["Porta a bollore l'acqua salata.", "Cuoci la pasta e condisci con passata di pomodoro e olio EVO."],
              ingredienti: [
                { ingredientId: "pasta_corta", quantitaPerResa: 800 },
                { ingredientId: "passata_pomodoro", quantitaPerResa: 700 },
                { ingredientId: "olio_evo", quantitaPerResa: 60 },
              ],
            }),
            remainingDaily: Number(quota.remaining ?? 0),
            maxDaily: MAX_DAILY_REQUESTS,
          },
          200,
          corsHeaders
        );
      }
      return jsonResponse(
        {
          reply: "🐺 Risposta di test Akela (modalità mock isolata, nessuna chiamata esterna).",
          remainingDaily: Number(quota.remaining ?? 0),
          maxDaily: MAX_DAILY_REQUESTS,
        },
        200,
        corsHeaders
      );
    }

    if (!GEMINI_API_KEY) {
      return jsonResponse(
        { error: "SERVICE_UNAVAILABLE", reply: "Assistente temporaneamente non disponibile." },
        503,
        corsHeaders
      );
    }

    // 6. Call Gemini API with key in header (NEVER in query string!)
    const geminiContents = requestMode === "cambusa_course"
      ? [{ role: "user", parts: [{ text: safePrompt }] }]
      : [...safeHistory, { role: "user", parts: [{ text: safePrompt }] }];
    const requestPayload = {
      contents: geminiContents,
      systemInstruction: {
        parts: [{ text: requestMode === "cambusa_course" ? CAMBUSA_COURSE_SYSTEM_PROMPT : AKELA_SYSTEM_PROMPT }],
      },
      generationConfig: requestMode === "cambusa_course"
        ? { temperature: 0.65, topP: 0.9, maxOutputTokens: 900, responseMimeType: "application/json" }
        : { temperature: 0.7, topP: 0.9, maxOutputTokens: 1200 },
    };

    const modelsToTry = (Deno.env.get("GEMINI_MODELS") || "gemini-2.5-flash,gemini-2.0-flash")
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);

    let aiReply = "";
    for (const modelName of modelsToTry) {
      try {
        const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
        const geminiRes = await fetch(geminiEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY,
          },
          body: JSON.stringify(requestPayload),
        });

        if (geminiRes.ok) {
          const data = await geminiRes.json();
          const parts = data.candidates?.[0]?.content?.parts || [];
          const textParts = parts.filter((p: { text?: string; thought?: boolean }) => p.text && !p.thought);
          aiReply = textParts.length > 0 ? textParts.map((p: { text: string }) => p.text).join("") : (parts[0]?.text || "");
          if (aiReply.trim().length > 0) break;
        } else {
          console.warn(`[akela-chat] Model ${modelName} returned HTTP ${geminiRes.status}`);
        }
      } catch {
        console.warn(`[akela-chat] Network error calling model ${modelName}`);
      }
    }

    if (!aiReply.trim()) {
      return jsonResponse(
        { error: "UPSTREAM_UNAVAILABLE", reply: "🐺 Al momento non riesco a rispondere. Riprova tra qualche istante." },
        502,
        corsHeaders
      );
    }

    return jsonResponse(
      {
        reply: aiReply.trim(),
        remainingDaily: Number(quota.remaining ?? 0),
        maxDaily: MAX_DAILY_REQUESTS,
      },
      200,
      corsHeaders
    );
  } catch {
    console.error("[akela-chat] Unhandled error");
    return jsonResponse(
      { error: "INTERNAL_ERROR", reply: "🐺 Si è verificato un errore temporaneo. Riprova tra qualche istante." },
      500,
      corsHeaders
    );
  }
});
