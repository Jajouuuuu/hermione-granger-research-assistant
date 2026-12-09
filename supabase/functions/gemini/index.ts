import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_BODY = 20 * 1024 * 1024;
const MODEL_RE = /^[\w.\/:-]{1,120}$/;

const PROVIDERS: Record<string, { secret: string; url: (model: string, stream: boolean) => string; headers: (key: string) => Record<string, string> }> = {
  gemini: {
    secret: "GEMINI_API_KEY",
    url: (model, stream) =>
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`,
    headers: (key) => ({ "x-goog-api-key": key }),
  },
  mistral: {
    secret: "MISTRAL_API_KEY",
    url: () => "https://api.mistral.ai/v1/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
  },
  groq: {
    secret: "GROQ_API_KEY",
    url: () => "https://api.groq.com/openai/v1/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
  },
  openrouter: {
    secret: "OPENROUTER_API_KEY",
    url: () => "https://openrouter.ai/api/v1/chat/completions",
    headers: (key) => ({ Authorization: `Bearer ${key}`, "X-Title": "Hermione" }),
  },
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": "Retry-After",
};

function reply(status: number, code: string, message: string) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function configured() {
  return Object.entries(PROVIDERS)
    .filter(([, provider]) => Deno.env.get(provider.secret))
    .map(([name]) => name);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: request.headers.get("Authorization") ?? "" } },
  });
  const { data: user } = await supabase.auth.getUser();
  if (!user?.user) return reply(401, "unauthorized", "Connecte-toi pour utiliser l'IA.");

  if (request.method === "GET") {
    return new Response(JSON.stringify({ providers: configured() }), { headers: { ...cors, "Content-Type": "application/json" } });
  }
  if (request.method !== "POST") return reply(405, "method", "Méthode non autorisée.");

  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY) return reply(413, "too_large", "Requête trop volumineuse.");

  let body: { provider?: string; model?: string; stream?: boolean; payload?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return reply(400, "body", "Requête illisible.");
  }
  const name = body.provider ?? "gemini";
  const provider = PROVIDERS[name];
  if (!provider) return reply(400, "provider", "Fournisseur inconnu.");
  const key = Deno.env.get(provider.secret);
  if (!key) return reply(503, "not_configured", `La clé partagée ${name} n'est pas installée sur le serveur.`);
  if (!body.model || !MODEL_RE.test(body.model) || (name === "gemini" && !/^(gemini|gemma)-[\w.-]+$/.test(body.model))) {
    return reply(400, "model", "Modèle non autorisé.");
  }

  const limit = Number(Deno.env.get("DAILY_LIMIT") || 400);
  const { data: count, error } = await supabase.rpc("count_ai_request");
  if (error) return reply(500, "usage", `Comptage impossible : ${error.message}`);
  if (limit > 0 && count > limit) {
    return reply(429, "daily_limit", `limite de ${limit} requêtes par jour atteinte pour ton compte (elle se réinitialise à minuit UTC)`);
  }

  const model = (name !== "gemini" && Deno.env.get(`${name.toUpperCase()}_MODEL`)) || body.model;
  const payload = name === "gemini" ? body.payload ?? {} : { ...(body.payload ?? {}), model, stream: Boolean(body.stream) };
  const upstream = await fetch(provider.url(model, Boolean(body.stream)), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...provider.headers(key) },
    body: JSON.stringify(payload),
  });

  const headers: Record<string, string> = {
    ...cors,
    "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
    "Cache-Control": "no-cache",
  };
  const retry = upstream.headers.get("retry-after");
  if (retry) headers["Retry-After"] = retry;
  return new Response(upstream.body, { status: upstream.status, headers });
});
