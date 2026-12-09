import { db } from "./data/db.js";
import { emit } from "./state.js";

const SECRET_KEYS = ["geminiKey", "openrouterKey", "cohereKey", "zoteroKey", "anytypeKey"];

export const DEFAULTS = {
  targetLang: "fr",
  thesisTopic: "",
  contactEmail: "",
  geminiModel: "gemini-3.5-flash",
  geminiFastModel: "gemini-3.5-flash-lite",
  fallbackOrder: ["openrouter", "cohere"],
  openrouterModel: "google/gemma-4-31b-it:free",
  openrouterFastModel: "google/gemma-4-26b-a4b-it:free",
  mistralModel: "mistral-small-latest",
  mistralFastModel: "mistral-small-latest",
  groqModel: "openai/gpt-oss-120b",
  groqFastModel: "openai/gpt-oss-20b",
  cohereModel: "command-a-plus-05-2026",
  cohereFastModel: "command-r7b-12-2024",
  quizQuestions: 10,
  quizPassScore: 8,
  supplementsInChat: true,
  zoteroUserId: "",
  zoteroUsername: "",
  zoteroCollection: "",
  anytypeUrl: "http://127.0.0.1:31009",
  anytypeVersion: "2025-11-08",
  anytypeSpaceId: "",
  anytypeTypeKey: "page",
  anytypeListId: "",
  anytypeTagProperty: "tag",
  anytypeTagInfo: "info",
  anytypeTagPaleo: "paléo",
  anytypeTagInfoColor: "blue",
  anytypeTagPaleoColor: "orange",
  geminiKey: "",
  openrouterKey: "",
  cohereKey: "",
  zoteroKey: "",
  anytypeKey: "",
};

export const settings = { ...DEFAULTS };

function secretStorageKey(key) {
  return `hermione-secret:${db.user?.id || "local"}:${key}`;
}

function readSecrets() {
  const secrets = {};
  for (const key of SECRET_KEYS) {
    try {
      secrets[key] = localStorage.getItem(secretStorageKey(key)) || "";
    } catch {
      secrets[key] = "";
    }
  }
  return secrets;
}

export async function loadSettings() {
  let stored = null;
  try {
    stored = await db.records.get("settings");
  } catch {}
  Object.assign(settings, DEFAULTS, stored || {}, readSecrets());
  emit("settings-changed", settings);
  return settings;
}

export async function saveSettings(patch) {
  const shared = {};
  for (const [key, value] of Object.entries(patch)) {
    if (SECRET_KEYS.includes(key)) {
      try {
        if (value) localStorage.setItem(secretStorageKey(key), value);
        else localStorage.removeItem(secretStorageKey(key));
      } catch {}
    } else {
      shared[key] = value;
    }
  }
  Object.assign(settings, patch);
  if (Object.keys(shared).length) {
    const current = Object.fromEntries(Object.entries(settings).filter(([k]) => !SECRET_KEYS.includes(k)));
    await db.records.put("settings", "settings", current);
  }
  emit("settings-changed", settings);
}

export const LANGUAGES = {
  fr: { label: "Français", name: "français", short: "FR" },
  en: { label: "English", name: "anglais", short: "EN" },
  nl: { label: "Nederlands", name: "néerlandais", short: "NL" },
  de: { label: "Deutsch", name: "allemand", short: "DE" },
  pt: { label: "Português", name: "portugais", short: "PT" },
};

export function languageName(code = settings.targetLang) {
  return LANGUAGES[code]?.name || "français";
}
