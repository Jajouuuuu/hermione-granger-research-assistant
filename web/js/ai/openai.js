import { networkError, ProviderUnavailable, RequestRejected } from "./errors.js";
import { example, parseJson } from "./schema.js";

const DOCUMENT_INTRO = "Texte de l'article (extrait du PDF, les marqueurs === Page N === indiquent les pages) :";
const JSON_INSTRUCTION = `

Réponds uniquement avec un objet JSON valide, sans texte avant ni après et sans bloc de code.
Respecte exactement cette structure (mêmes clés, mêmes types), en remplaçant les valeurs d'exemple par ton contenu :
`;
const JSON_RETRY = (error) =>
  `Ta réponse précédente n'était pas un JSON valide (${error}). Renvoie uniquement l'objet JSON demandé, avec exactement les clés indiquées.`;

export const FALLBACKS = {
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    maxChars: 400_000,
    systemRole: "system",
    jsonSchema: false,
    routing: true,
  },
  mistral: {
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    maxChars: 100_000,
    systemRole: "system",
    jsonSchema: false,
    routing: false,
  },
  groq: {
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    maxChars: 24_000,
    systemRole: "system",
    jsonSchema: false,
    routing: false,
  },
  cohere: {
    label: "Cohere",
    baseUrl: "https://api.cohere.ai/compatibility/v1",
    maxChars: 350_000,
    systemRole: "developer",
    jsonSchema: true,
    routing: false,
  },
};

function strip(node) {
  if (Array.isArray(node)) return node.map(strip);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "description") continue;
    out[key] = key === "properties" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, strip(v)])) : strip(value);
  }
  return out;
}

function documentText(doc) {
  let text = `${DOCUMENT_INTRO}\n\n${doc.text()}`;
  for (const item of doc.attachments || []) if (item.text) text += `\n\n=== Matériel supplémentaire « ${item.name} » ===\n${item.text}`;
  return text;
}

export class OpenAICompatProvider {
  constructor(name, settings) {
    const spec = FALLBACKS[name];
    this.name = name;
    this.key = name;
    this.label = spec.label;
    this.spec = spec;
    this.settings = settings;
    this.jsonSchema = spec.jsonSchema;
  }

  get apiKey() {
    return this.settings[`${this.key}Key`];
  }

  get model() {
    return this.settings[`${this.key}Model`];
  }

  get fastModel() {
    return this.settings[`${this.key}FastModel`] || this.model;
  }

  get available() {
    return Boolean(this.apiKey && this.model);
  }

  messages(messages, doc, system) {
    const payload = system ? [{ role: this.spec.systemRole, content: system }] : [];
    messages.forEach((message, index) => {
      let text = message.text;
      if (index === 0 && doc) text = `${documentText(doc)}\n\n---\n\n${text}`;
      payload.push({ role: message.role, content: text });
    });
    const size = payload.reduce((n, m) => n + m.content.length, 0);
    if (size > this.spec.maxChars) throw new ProviderUnavailable("article trop long pour la limite gratuite de ce modèle");
    return payload;
  }

  body(model, messages, extra) {
    const body = { model, messages, ...extra };
    if (this.spec.routing) body.models = [...new Set([model, this.fastModel, "openrouter/free"].filter(Boolean))].slice(0, 3);
    return body;
  }

  send(body) {
    return fetch(`${this.spec.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        ...(this.key === "openrouter" ? { "X-Title": "Hermione" } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async request(body) {
    let response;
    try {
      response = await this.send(body);
    } catch (error) {
      throw networkError(error);
    }
    if (response.ok) return response;
    const text = await response.text().catch(() => "");
    let code = "";
    let message = "";
    try {
      const data = JSON.parse(text);
      code = data?.error?.code || "";
      message = data?.error?.message || "";
    } catch {}
    if (code === "daily_limit") throw new ProviderUnavailable(message);
    if (code === "not_configured") throw new ProviderUnavailable("clé partagée non installée sur le serveur");
    if (response.status === 413) throw new ProviderUnavailable("article trop long pour la limite gratuite de ce modèle");
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after"));
      throw new ProviderUnavailable("limite de requêtes atteinte", Number.isFinite(retry) && retry > 0 ? retry : 60);
    }
    if (response.status === 401 || response.status === 403) throw new ProviderUnavailable("clé API refusée");
    if (response.status === 402) throw new ProviderUnavailable("crédits épuisés pour ce modèle");
    if (response.status >= 500) throw new ProviderUnavailable("service saturé ou indisponible", 30);
    throw new RequestRejected(`requête refusée (${response.status}) : ${text.slice(0, 200)}`);
  }

  async post(body) {
    const response = await this.request(body);
    let content;
    try {
      content = (await response.json()).choices[0].message.content;
    } catch {
      throw new ProviderUnavailable("réponse inattendue du service");
    }
    if (Array.isArray(content)) content = content.map((p) => p?.text || "").join("");
    return content || "";
  }

  async json({ prompt, schema, doc, system, fast, temperature }) {
    const skeleton = JSON.stringify(example(schema), null, 1);
    const messages = this.messages([{ role: "user", text: prompt + JSON_INSTRUCTION + skeleton }], doc, system);
    let format = this.jsonSchema ? { type: "json_object", schema: strip(schema) } : { type: "json_object" };
    const models = fast && this.fastModel !== this.model ? [this.fastModel, this.model] : [this.model, this.model];
    let error = "réponse vide";
    for (let attempt = 0; attempt < models.length; attempt += 1) {
      const conversation = attempt ? [...messages, { role: "user", content: JSON_RETRY(error) }] : messages;
      let content;
      try {
        content = await this.post(this.body(models[attempt], conversation, { temperature, response_format: format }));
      } catch (exc) {
        if (!(exc instanceof RequestRejected) || !format.schema) throw exc;
        this.jsonSchema = false;
        format = { type: "json_object" };
        content = await this.post(this.body(models[attempt], conversation, { temperature, response_format: format }));
      }
      try {
        return parseJson(content, schema);
      } catch (exc) {
        error = String(exc.message || exc).slice(0, 200);
        console.warn(`${this.label} (${models[attempt]}) : JSON illisible (${error})`, content.slice(0, 300));
      }
    }
    throw new ProviderUnavailable(`réponse JSON illisible (${error})`);
  }

  async *stream({ messages, doc, system, temperature }) {
    const response = await this.request(this.body(this.model, this.messages(messages, doc, system), { temperature, stream: true }));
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
          const data = line.slice(5).trim();
          if (data === "[DONE]") return;
          try {
            const delta = JSON.parse(data).choices[0].delta.content;
            if (delta) yield delta;
          } catch {}
        }
      }
    } catch (error) {
      if (error instanceof ProviderUnavailable) throw error;
      throw networkError(error);
    }
  }
}

export class SharedOpenAICompatProvider extends OpenAICompatProvider {
  constructor(name, settings, isAvailable, connection) {
    super(name, settings);
    this.name = `shared-${name}`;
    this.isAvailable = isAvailable;
    this.connection = connection;
  }

  get available() {
    return Boolean(this.model) && this.isAvailable(this.key);
  }

  async send(body) {
    const { url, anonKey, token } = await this.connection();
    return fetch(`${url}/functions/v1/gemini`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: anonKey },
      body: JSON.stringify({ provider: this.key, model: body.model, stream: Boolean(body.stream), payload: body }),
    });
  }
}
