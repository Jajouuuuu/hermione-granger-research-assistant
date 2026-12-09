import { createClient } from "npm:@supabase/supabase-js@2";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_RE = /^gemini-[\w.-]+$/;
const MAX_BODY = 20 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, code: string, message: string) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return reply(405, "method", "Méthode non autorisée.");

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return reply(503, "not_configured", "La clé Gemini partagée n'est pas installée sur le serveur.");

  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY) return reply(413, "too_large", "Requête trop volumineuse.");

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: request.headers.get("Authorization") ?? "" } },
  });
  const { data: user } = await supabase.auth.getUser();
  if (!user?.user) return reply(401, "unauthorized", "Connecte-toi pour utiliser l'IA.");

  let body: { model?: string; stream?: boolean; payload?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply(400, "body", "Requête illisible.");
  }
  if (!body.model || !MODEL_RE.test(body.model)) return reply(400, "model", "Modèle non autorisé.");

  const limit = Number(Deno.env.get("DAILY_LIMIT") || 400);
  const { data: count, error } = await supabase.rpc("count_ai_request");
  if (error) return reply(500, "usage", `Comptage impossible : ${error.message}`);
  if (limit > 0 && count > limit) {
    return reply(429, "daily_limit", `limite de ${limit} requêtes par jour atteinte pour ton compte (elle se réinitialise à minuit UTC)`);
  }

  const action = body.stream ? "streamGenerateContent?alt=sse" : "generateContent";
  const upstream = await fetch(`${GEMINI}/${body.model}:${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body.payload ?? {}),
  });

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      ...cors,
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-cache",
    },
  });
});
