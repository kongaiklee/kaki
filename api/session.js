// /api/session - mints a short-lived Realtime client secret for the browser.
// Web-standard form: a fetch(request) handler returning a Response, using fetch only, so the same code runs on
// Vercel (export default { fetch }), under dev-server.mjs, and ports to another host in minutes (CPO hedge, MANDATES
// "What RS0 found"). The real key stays here, read from the environment (app/.env locally, Vercel Environment
// Variables live). The browser only ever sees the ephemeral "ek_..." value, which expires in 600 seconds.
// CORS: answers pages served from https://*.chatgpt.site (a ChatGPT Site) as well as same-origin.

import { sessionBody, sessionRungs, rungInfo, FIRST_MESSAGE, MODEL, INSTRUCTIONS, TOOLS } from "../lib/kaki.js";

const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*chatgpt\.site$/i;

function corsHeaders(request) {
  const origin = request.headers.get("origin");
  if (origin && ALLOWED_ORIGIN.test(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    };
  }
  return { Vary: "Origin" };
}

function json(request, status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(request) },
  });
}

export async function mintSession(request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return json(request, 500, {
      error: "OPENAI_API_KEY is not set. Locally: put it in app/.env. On Vercel: Project Settings, Environment Variables, then redeploy.",
    });
  }
  try {
    // The page passes its own switches: ?turn=low|medium|server and ?heard=1 (lib/kaki.js).
    let q; try { q = new URL(request.url).searchParams; } catch { q = new URLSearchParams(); }
    // ?heard is on unless ?heard=0 (RS15 confirmed the field); ?model=mini compares the faster model.
    const opts = { turn: q.get("turn") || "", heard: q.get("heard") !== "0", model: q.get("model") || "" };
    const RUNGS = sessionRungs(opts);
    // Try the turn-taking config rungs in order (lib/kaki.js); fall back only when OpenAI rejects the request (400).
    let r, text, data, rung = 0, rejected = [];
    for (; rung < RUNGS; rung++) {
      r = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(sessionBody(rung, opts)),
      });
      text = await r.text();
      try { data = JSON.parse(text); } catch { data = { raw: text }; }
      if (r.status !== 400) break;
      rejected.push((data && data.error && data.error.message) || text.slice(0, 200));
    }
    if (rung >= RUNGS) rung = RUNGS - 1;
    if (rejected.length) console.warn("client_secrets rejected rung(s):", rejected.join(" | "));
    if (!r.ok) {
      // Pass OpenAI's error message through so the page can show why (never the key).
      return json(request, r.status, { error: (data && data.error && data.error.message) || text.slice(0, 500), model: MODEL });
    }
    const value = data.value || (data.client_secret && data.client_secret.value);
    if (!value) return json(request, 502, { error: "No client secret value in the OpenAI response.", model: MODEL });
    // RS1 section 1: if the effective session came back without the tools, the page re-sends them in a
    // session.update when the data channel opens (both routes are documented).
    const eff = data.session && data.session.tools;
    const session_update = Array.isArray(eff) && eff.length
      ? null
      : { type: "realtime", instructions: INSTRUCTIONS, tools: TOOLS, tool_choice: "auto" };
    return json(request, 200, { value, expires_at: data.expires_at || null, model: MODEL, first_message: FIRST_MESSAGE, session_update, turn_rung: rung, ...rungInfo(rung, opts), rejected });
  } catch (e) {
    return json(request, 502, { error: "Could not reach OpenAI: " + (e && e.message ? e.message : String(e)) });
  }
}

// Vercel's recommended no-framework form, verbatim shape from its docs ("Create your first Vercel Function"):
// export default { fetch(request) { return new Response(...) } }  - per nodes/working/RESEARCH_web_assets.md section 3.
export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
    if (request.method !== "GET" && request.method !== "POST") return json(request, 405, { error: "Use GET." });
    return mintSession(request);
  },
};
