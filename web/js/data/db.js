import { config } from "../../config.js";
import { cloudFiles, cloudRecords } from "./cloud.js";
import { localFiles, localRecords } from "./local.js";

const MODE_KEY = "hermione-mode";

export const db = {
  mode: null,
  user: null,
  client: null,
  records: null,
  files: null,
};

export function cloudConfigured() {
  return Boolean(config.supabaseUrl && config.supabaseAnonKey);
}

async function client() {
  if (db.client) return db.client;
  const { createClient } = await import("../../vendor/supabase.esm.js");
  db.client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  db.client.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") db.recovery = true;
  });
  return db.client;
}

function useLocal() {
  db.mode = "local";
  db.user = { id: "local", email: null };
  db.records = localRecords("local");
  db.files = localFiles("local");
}

function useCloud(user) {
  db.mode = "cloud";
  db.user = { id: user.id, email: user.email };
  db.records = cloudRecords(db.client, user.id);
  db.files = cloudFiles(db.client, user.id);
}

function preferredMode() {
  try {
    return localStorage.getItem(MODE_KEY);
  } catch {
    return null;
  }
}

function rememberMode(mode) {
  try {
    if (mode) localStorage.setItem(MODE_KEY, mode);
    else localStorage.removeItem(MODE_KEY);
  } catch {}
}

export async function restoreSession() {
  if (!cloudConfigured() || preferredMode() === "local") {
    useLocal();
    return true;
  }
  const supabase = await client();
  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;
  useCloud(data.session.user);
  return true;
}

function authError(error) {
  const text = error?.message || String(error);
  if (/invalid login credentials/i.test(text)) return "E-mail ou mot de passe incorrect.";
  if (/email not confirmed/i.test(text)) return "Confirme d'abord ton adresse e-mail grâce au lien reçu.";
  if (/already registered/i.test(text)) return "Un compte existe déjà avec cette adresse : connecte-toi.";
  if (/password should be/i.test(text)) return "Le mot de passe doit contenir au moins 6 caractères.";
  if (/email rate limit/i.test(text)) return "Supabase a atteint sa limite d'envoi d'e-mails (quelques-uns par heure tant qu'aucun service d'e-mail n'est configuré). Réessaie plus tard, ou demande à l'administratrice de créer ton compte.";
  if (/rate limit/i.test(text)) return "Trop de tentatives : réessaie dans quelques minutes.";
  return text;
}

export async function signIn(email, password) {
  const supabase = await client();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(authError(error));
  rememberMode("cloud");
  useCloud(data.user);
}

export async function signUp(email, password) {
  const supabase = await client();
  const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new Error(authError(error));
  if (!data.session) return false;
  rememberMode("cloud");
  useCloud(data.user);
  return true;
}

export async function sendMagicLink(email) {
  const supabase = await client();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new Error(authError(error));
}

export async function resetPassword(email) {
  const supabase = await client();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) throw new Error(authError(error));
}

export async function changePassword(password) {
  const supabase = await client();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(authError(error));
  db.recovery = false;
}

export function continueLocally() {
  rememberMode("local");
  useLocal();
}

export async function signOut() {
  rememberMode(null);
  if (db.mode === "cloud" && db.client) await db.client.auth.signOut();
  location.hash = "#/";
  location.reload();
}
