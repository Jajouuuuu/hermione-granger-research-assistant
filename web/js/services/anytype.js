import { settings } from "../settings-store.js";
import { fold } from "./util.js";

const PAGE_SIZE = 100;

export class AnytypeError extends Error {}

export function anytypeConfigured() {
  return Boolean(settings.anytypeKey && settings.anytypeSpaceId);
}

export async function request(method, path, { body, params, key = settings.anytypeKey } = {}) {
  const url = new URL(`${settings.anytypeUrl.replace(/\/$/, "")}/v1${path}`);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const headers = { "Anytype-Version": settings.anytypeVersion, "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;
  let response;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new AnytypeError(
      "Anytype ne répond pas. Ouvre l'application Anytype sur cet ordinateur. Si elle est ouverte, ton navigateur bloque peut-être l'accès : utilise alors « Télécharger la fiche » et importe-la dans Anytype.",
    );
  }
  if (response.status === 401) throw new AnytypeError("Clé Anytype refusée : reconnecte Anytype dans les Réglages.");
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) throw new AnytypeError(`Anytype a refusé la requête (${response.status}) : ${data?.message || text.slice(0, 200)}`);
  return data;
}

async function paginate(method, path, body) {
  const items = [];
  for (let offset = 0; ; ) {
    const page = await request(method, path, { body, params: { offset, limit: PAGE_SIZE } });
    const data = page?.data || [];
    items.push(...data);
    if (!page?.pagination?.has_more || !data.length) return items;
    offset += data.length;
  }
}

export const anytype = {
  createChallenge: async () => (await request("POST", "/auth/challenges", { body: { app_name: "Hermione" }, key: "" })).challenge_id,
  createApiKey: async (challengeId, code) => (await request("POST", "/auth/api_keys", { body: { challenge_id: challengeId, code }, key: "" })).api_key,
  spaces: () => paginate("GET", "/spaces"),
  types: (space) => paginate("GET", `/spaces/${space}/types`),
  properties: (space) => paginate("GET", `/spaces/${space}/properties`),
  collections: (space) => paginate("POST", `/spaces/${space}/search`, { types: ["collection", "set"] }),
  tags: (space, property) => paginate("GET", `/spaces/${space}/properties/${property}/tags`),
  createTag: async (space, property, name, color) => (await request("POST", `/spaces/${space}/properties/${property}/tags`, { body: { name, color } })).tag,
  createObject: async (space, payload) => (await request("POST", `/spaces/${space}/objects`, { body: payload })).object,
  addToList: (space, list, ids) => request("POST", `/spaces/${space}/lists/${list}/objects`, { body: { objects: ids } }),
};

export async function tagIds(space, wanted) {
  const properties = await anytype.properties(space);
  const key = settings.anytypeTagProperty;
  const prop = properties.find((p) => p.key === key) || properties.find((p) => fold(p.name) === fold(key));
  if (!prop) throw new AnytypeError(`Propriété « ${key} » introuvable dans l'espace Anytype. Vérifie les Réglages.`);
  const names = { info: settings.anytypeTagInfo, paleo: settings.anytypeTagPaleo };
  const colors = { info: settings.anytypeTagInfoColor, paleo: settings.anytypeTagPaleoColor };
  const existing = new Map((await anytype.tags(space, prop.id)).map((t) => [fold(t.name), t]));
  const ids = [];
  for (const tag of wanted) {
    let found = existing.get(fold(names[tag]));
    if (!found) found = await anytype.createTag(space, prop.id, names[tag], colors[tag]);
    ids.push(found.id);
  }
  return { key: prop.key, ids, properties };
}
