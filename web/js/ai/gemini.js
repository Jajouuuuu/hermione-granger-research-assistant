import { LLMError, networkError, ProviderUnavailable } from "./errors.js";
import { toGemini } from "./schema.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const INLINE_LIMIT = 14 * 1024 * 1024;
const encoded = new WeakMap();

function base64(blob) {
  if (encoded.has(blob)) return encoded.get(blob);
  const promise = new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  encoded.set(blob, promise);
  return promise;
}

async function documentParts(doc, limit = INLINE_LIMIT) {
  if (!doc) return [];
  const parts = [];
  let budget = limit;
  const files = [];
  if (doc.pdf && doc.pdf.size <= budget) {
    files.push({ label: null, blob: doc.pdf });
    budget -= doc.pdf.size;
  } else {
    parts.push({ text: `Texte de l'article (extrait du PDF, les marqueurs === Page N === indiquent les pages) :\n\n${doc.text()}` });
  }
  for (const item of doc.attachments || []) {
    if (item.blob && item.mime === "application/pdf" && item.blob.size <= budget) {
      files.push({ label: item.name, blob: item.blob });
      budget -= item.blob.size;
    } else if (item.text) {
      parts.push({ text: `Matériel supplémentaire « ${item.name} » :\n${item.text}` });
    }
  }
  for (const file of files) {
    if (file.label) parts.push({ text: `Matériel supplémentaire joint : « ${file.label} »` });
    parts.push({ inlineData: { mimeType: "application/pdf", data: await base64(file.blob) } });
  }
  return parts;
}

async function failure(response) {
  let message = "";
  let code = "";
  try {
    const data = await response.json();
    message = data?.error?.message || data?.message || "";
    code = data?.error?.code || data?.code || "";
  } catch {}
  if (code === "daily_limit") return new ProviderUnavailable(message || "limite quotidienne de la clé partagée atteinte");
  if (code === "not_configured") return new ProviderUnavailable("la clé partagée n'est pas encore installée sur le serveur");
  if (response.status === 401) return new ProviderUnavailable("session expirée : reconnecte-toi");
  if (response.status === 429) return new ProviderUnavailable("quota gratuit atteint ou service saturé", 60);
  if (response.status >= 500) return new ProviderUnavailable("service saturé ou indisponible", 30);
  if (/api key not valid|API_KEY_INVALID/i.test(message)) return new ProviderUnavailable("clé API refusée");
  if (response.status === 403) return new ProviderUnavailable("accès refusé (clé ou projet Google)");
  if (response.status === 404) return new ProviderUnavailable(`modèle introuvable (${message.slice(0, 120)})`);
  if (response.status === 400 && /too large|exceeds|payload/i.test(message)) return new ProviderUnavailable("PDF trop volumineux pour une requête");
  return new LLMError(`Gemini a refusé la requête (${response.status}) : ${message.slice(0, 200)}`);
}

function extractText(data) {
  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  if (!text && candidate?.finishReason && candidate.finishReason !== "STOP") {
    throw new ProviderUnavailable(`réponse interrompue (${candidate.finishReason})`);
  }
  if (!text && data?.promptFeedback?.blockReason) throw new ProviderUnavailable(`requête bloquée (${data.promptFeedback.blockReason})`);
  return text;
}

export class GeminiProvider {
  constructor(settings) {
    this.settings = settings;
    this.name = "gemini";
    this.label = "Gemini";
    this.inlineLimit = INLINE_LIMIT;
  }

  get available() {
    return Boolean(this.settings.geminiKey);
  }

  async post(model, body, stream) {
    const url = `${BASE}/models/${encodeURIComponent(model)}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.settings.geminiKey },
        body: JSON.stringify(body),
      });
    } catch (error) {
      throw networkError(error);
    }
    if (!response.ok) throw await failure(response);
    return response;
  }

  async body(messages, doc, system, generationConfig) {
    const contents = [];
    const parts = await documentParts(doc, this.inlineLimit);
    messages.forEach((message, index) => {
      const text = { text: message.text };
      contents.push({ role: message.role === "assistant" ? "model" : "user", parts: index === 0 ? [...parts, text] : [text] });
    });
    const body = { contents, generationConfig };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    return body;
  }

  modelFor(fast) {
    return fast ? this.settings.geminiFastModel || this.settings.geminiModel : this.settings.geminiModel;
  }

  async json({ prompt, schema, doc, system, fast, temperature }) {
    const model = this.modelFor(fast);
    const body = await this.body([{ role: "user", text: prompt }], doc, system, {
      temperature,
      responseMimeType: "application/json",
      responseSchema: toGemini(schema),
    });
    const response = await this.post(model, body, false);
    return extractText(await response.json());
  }

  async *stream({ messages, doc, system, temperature }) {
    const body = await this.body(messages, doc, system, { temperature });
    const response = await this.post(this.modelFor(false), body, true);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index).trim();
          buffer = buffer.slice(index + 1);
          if (!line.startsWith("data:")) continue;
          let data;
          try {
            data = JSON.parse(line.slice(5));
          } catch {
            continue;
          }
          const text = (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
          if (text) yield text;
        }
      }
    } catch (error) {
      if (error instanceof LLMError || error instanceof ProviderUnavailable) throw error;
      throw networkError(error);
    }
  }
}

export class SharedGeminiProvider extends GeminiProvider {
  constructor(settings, isAvailable, connection, { lite = false } = {}) {
    super(settings);
    this.name = lite ? "shared-lite" : "shared";
    this.label = lite ? "Gemini Lite" : "Gemini";
    this.lite = lite;
    this.isAvailable = isAvailable;
    this.connection = connection;
    this.inlineLimit = 8 * 1024 * 1024;
  }

  get available() {
    if (this.lite && this.settings.geminiFastModel === this.settings.geminiModel) return false;
    return this.isAvailable("gemini");
  }

  modelFor(fast) {
    return this.lite ? this.settings.geminiFastModel || this.settings.geminiModel : super.modelFor(fast);
  }

  async post(model, body, stream) {
    if (!this.isAvailable("gemini")) throw new ProviderUnavailable("clé partagée réservée aux comptes connectés");
    const { url, anonKey, token } = await this.connection();
    let response;
    try {
      response = await fetch(`${url}/functions/v1/gemini`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: anonKey },
        body: JSON.stringify({ provider: "gemini", model, stream, payload: body }),
      });
    } catch (error) {
      throw networkError(error);
    }
    if (response.status === 404) throw new ProviderUnavailable("la clé partagée n'est pas encore installée sur le serveur");
    if (!response.ok) throw await failure(response);
    return response;
  }
}
