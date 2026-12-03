// Cloudflare Worker: GET /patent/{number} -> trimmed USPTO ODP record (see trim.js).
// CORS is limited to ALLOWED_ORIGINS; each client gets LIMITER's quota; answers are cached for a day.
// Nothing is logged: no console calls, observability off in wrangler.toml.
import { parsePatentNumber } from "./number.js";
import { trim } from "./trim.js";

const ODP = "https://api.uspto.gov/api/v1/patent/applications/search";
const DAY = 86400;

function cors(origin, env) {
  const ok = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return ok.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Vary": "Origin" } : null;
}

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff", ...headers } });
}

export async function handle(request, env, deps = {}) {
  const fetchFn = deps.fetch || fetch;
  const cache = deps.cache === undefined ? globalThis.caches?.default : deps.cache;
  const origin = request.headers.get("Origin") || "";
  const h = cors(origin, env);
  if (!h) return json({ error: "origin not allowed" }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...h, "Access-Control-Max-Age": String(DAY) } });
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405, h);

  const url = new URL(request.url);
  const m = url.pathname.match(/^\/patent\/([^/]+)$/);
  if (!m) return json({ error: "not found" }, 404, h);
  const number = parsePatentNumber(decodeURIComponent(m[1]));
  if (!number) return json({ error: "not a US patent number" }, 400, h);

  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "anon" });
    if (!success) return json({ error: "too many lookups; try again in a minute" }, 429, { ...h, "Retry-After": "60" });
  }

  // One cache entry per patent, shared by every origin; CORS headers are added per response.
  const key = new Request(`https://cache.internal/patent/${number}`);
  const hit = cache && (await cache.match(key));
  if (hit) return json(await hit.json(), 200, { ...h, "Cache-Control": `public, max-age=${DAY}` });

  const q = new URLSearchParams({ q: `applicationMetaData.patentNumber:${number}`, limit: "1" });
  let r;
  try {
    r = await fetchFn(`${ODP}?${q}`, { headers: { "X-API-KEY": env.USPTO_ODP_API_KEY, Accept: "application/json" } });
  } catch {
    return json({ error: "USPTO lookup failed" }, 502, h);
  }
  if (r.status === 404) return json({ error: "no US patent with that number" }, 404, h);
  if (r.status === 429) return json({ error: "USPTO is busy; try again shortly" }, 503, { ...h, "Retry-After": "30" });
  if (!r.ok) return json({ error: `USPTO answered ${r.status}` }, 502, h);
  const rec = (await r.json())?.patentFileWrapperDataBag?.[0];
  if (!rec) return json({ error: "no US patent with that number" }, 404, h);

  const body = { ...trim(rec), retrieved: new Date().toISOString().slice(0, 10) };
  if (cache) await cache.put(key, new Response(JSON.stringify(body), { headers: { "Cache-Control": `max-age=${DAY}` } }));
  return json(body, 200, { ...h, "Cache-Control": `public, max-age=${DAY}` });
}

export default { fetch: (request, env) => handle(request, env) };
