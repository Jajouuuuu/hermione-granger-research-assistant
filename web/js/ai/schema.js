export const s = {
  str: (description) => ({ type: "string", ...(description ? { description } : {}) }),
  int: (description) => ({ type: "integer", ...(description ? { description } : {}) }),
  list: (items) => ({ type: "array", items }),
  enumOf: (values) => ({ type: "string", enum: values }),
  obj: (properties, required = Object.keys(properties)) => ({ type: "object", properties, required }),
};

export function toGemini(node) {
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") out.type = value.toUpperCase();
    else if (key === "properties") out.properties = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toGemini(v)]));
    else if (key === "items") out.items = toGemini(value);
    else out[key] = value;
  }
  if (node.type === "object") out.propertyOrdering = Object.keys(node.properties || {});
  return out;
}

export function example(node) {
  if (node.type === "object") return Object.fromEntries(Object.entries(node.properties).map(([k, v]) => [k, example(v)]));
  if (node.type === "array") return [example(node.items)];
  if (node.type === "integer" || node.type === "number") return 0;
  if (node.type === "boolean") return false;
  if (node.enum) return node.enum[0];
  return "...";
}

export function coerce(value, node, path = "racine") {
  if (node.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} : objet attendu`);
    const out = {};
    for (const [key, child] of Object.entries(node.properties)) {
      if (value[key] === undefined || value[key] === null) {
        if ((node.required || []).includes(key) && child.type !== "array" && child.type !== "string" && child.type !== "integer") {
          throw new Error(`${path}.${key} manquant`);
        }
        out[key] = child.type === "array" ? [] : child.type === "integer" ? 0 : child.type === "object" ? coerce({}, child, `${path}.${key}`) : "";
      } else {
        out[key] = coerce(value[key], child, `${path}.${key}`);
      }
    }
    return out;
  }
  if (node.type === "array") {
    if (!Array.isArray(value)) throw new Error(`${path} : liste attendue`);
    return value.map((item, i) => coerce(item, node.items, `${path}[${i}]`));
  }
  if (node.type === "integer") {
    const number = typeof value === "number" ? value : parseInt(String(value).replace(/[^\d-]/g, ""), 10);
    return Number.isFinite(number) ? Math.round(number) : 0;
  }
  if (node.type === "string") {
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  }
  return value;
}

export function parseJson(content, schema) {
  const text = (content || "").trim().replace(/^```(?:json)?\s*|```\s*$/gm, "").trim();
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0);
  if (!starts.length) throw new Error("aucun JSON dans la réponse");
  const start = Math.min(...starts);
  const data = parseLeading(text.slice(start));

  const candidates = [data];
  if (data && typeof data === "object" && !Array.isArray(data) && Object.keys(data).length === 1) candidates.push(Object.values(data)[0]);
  const lists = Object.entries(schema.properties || {}).filter(([, v]) => v.type === "array");
  if (Array.isArray(data) && lists.length === 1) candidates.push({ [lists[0][0]]: data });

  let error;
  for (const candidate of candidates) {
    try {
      return coerce(candidate, schema);
    } catch (exc) {
      error = exc;
    }
  }
  throw error || new Error("structure inattendue");
}

function parseLeading(text) {
  try {
    return JSON.parse(text);
  } catch {}
  const open = text[0];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(0, i + 1));
    }
  }
  throw new Error("JSON incomplet");
}
