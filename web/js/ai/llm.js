import { emit } from "../state.js";
import { settings } from "../settings-store.js";
import { LLMError, ProviderUnavailable } from "./errors.js";
import { config } from "../../config.js";
import { db } from "../data/db.js";
import { GeminiProvider, SharedGeminiProvider } from "./gemini.js";
import { FALLBACKS, OpenAICompatProvider, SharedOpenAICompatProvider } from "./openai.js";
import { parseJson } from "./schema.js";

export { LLMError };

const pausedUntil = new Map();
const gemini = new GeminiProvider(settings);

const SHARED_FALLBACKS = ["mistral", "groq", "openrouter"];
let sharedNames = new Set(["gemini"]);

const cloudReady = () => db.mode === "cloud" && Boolean(db.client) && config.sharedAi !== false;
const sharedReady = (name) => cloudReady() && sharedNames.has(name);

async function sharedConnection() {
  const { data } = await db.client.auth.getSession();
  if (!data.session) throw new ProviderUnavailable("session expirée : reconnecte-toi");
  return { url: config.supabaseUrl.replace(/\/$/, ""), anonKey: config.supabaseAnonKey, token: data.session.access_token };
}

export async function refreshSharedProviders() {
  if (!cloudReady()) return [];
  try {
    const { url, anonKey, token } = await sharedConnection();
    const response = await fetch(`${url}/functions/v1/gemini`, { headers: { Authorization: `Bearer ${token}`, apikey: anonKey } });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.providers)) sharedNames = new Set(data.providers);
      console.info(`[Hermione IA] modèles partagés installés sur le serveur : ${[...sharedNames].join(", ") || "aucun"}`);
    } else {
      console.warn(`[Hermione IA] la fonction gemini ne liste pas ses modèles (${response.status}) : redéploie-la avec la dernière version pour activer les secours partagés.`);
    }
  } catch {}
  return [...sharedNames];
}

const shared = new SharedGeminiProvider(settings, sharedReady, sharedConnection);
const sharedLite = new SharedGeminiProvider(settings, sharedReady, sharedConnection, { lite: true });
const fallbacks = Object.fromEntries(Object.keys(FALLBACKS).map((name) => [name, new OpenAICompatProvider(name, settings)]));
const sharedFallbacks = SHARED_FALLBACKS.map((name) => new SharedOpenAICompatProvider(name, settings, sharedReady, sharedConnection));

function providers() {
  const order = (settings.fallbackOrder || []).filter((name) => fallbacks[name]);
  return [gemini, shared, sharedLite, ...sharedFallbacks, ...order.map((name) => fallbacks[name])];
}

export function available() {
  return providers().some((p) => p.available);
}

export function fallbackLabels() {
  return [...new Set(providers()
    .slice(2)
    .filter((p) => p.available)
    .map((p) => p.label))];
}

export function sharedAvailable() {
  return shared.available;
}

function candidates(errors) {
  const ready = providers().filter((p) => p.available);
  if (!ready.length) throw new LLMError("Aucune IA disponible : connecte-toi à ton compte, ou ajoute une clé Gemini dans les Réglages.");
  const now = Date.now();
  const rested = ready.filter((p) => (pausedUntil.get(p.name) || 0) <= now);
  if (!rested.length) return ready;
  for (const p of ready) if (!rested.includes(p)) errors.push(`${p.label} : en pause après une saturation`);
  return rested;
}

function failed(provider, error, errors) {
  console.warn(`[Hermione IA] ${provider.label} indisponible : ${error.message}`);
  errors.push(`${provider.label} : ${error.message}`);
  if (error.retryAfter) pausedUntil.set(provider.name, Date.now() + error.retryAfter * 1000);
}

function modelOf(provider, fast) {
  if (provider.modelFor) return provider.modelFor(fast);
  return fast ? provider.fastModel : provider.model;
}

function used(provider, fast = false) {
  console.info(`[Hermione IA] réponse de ${provider.label} (${modelOf(provider, fast)})`);
  emit("provider-used", provider.label);
}

function giveUp(errors) {
  const daily = errors.some((e) => e.includes("par jour"));
  const advice = daily ? "Réessaie demain, ou ajoute ta propre clé Gemini dans les Réglages." : "Réessaie dans une minute.";
  return new LLMError(`Aucun modèle n'a pu répondre. ${errors.join(" ; ")}. ${advice}`);
}

export async function json(prompt, schema, { doc = null, system = null, fast = false, temperature = 0.3 } = {}) {
  const errors = [];
  for (const provider of candidates(errors)) {
    try {
      const raw = await provider.json({ prompt, schema, doc, system, fast, temperature });
      const result = typeof raw === "string" ? parseJson(raw, schema) : raw;
      used(provider, fast);
      return result;
    } catch (error) {
      if (error instanceof ProviderUnavailable) {
        failed(provider, error, errors);
        continue;
      }
      if (error instanceof LLMError) throw error;
      failed(provider, new ProviderUnavailable(`réponse illisible (${error.message})`), errors);
    }
  }
  throw giveUp(errors);
}

export async function* stream(messages, { doc = null, system = null, temperature = 0.4, onProvider = null } = {}) {
  const errors = [];
  for (const provider of candidates(errors)) {
    let started = false;
    try {
      for await (const chunk of provider.stream({ messages, doc, system, temperature })) {
        if (!started) {
          started = true;
          used(provider);
          onProvider?.(provider.label);
        }
        yield chunk;
      }
      if (started) return;
      throw new ProviderUnavailable("réponse vide");
    } catch (error) {
      if (started) throw new LLMError(`${provider.label} s'est interrompu en cours de réponse : ${error.message}.`);
      if (error instanceof ProviderUnavailable) {
        failed(provider, error, errors);
        continue;
      }
      throw error;
    }
  }
  throw giveUp(errors);
}
