export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export const uid = (length = 12) => crypto.randomUUID().replace(/-/g, "").slice(0, length);

export async function sha256(blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fold(text) {
  return (text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export function slugify(name) {
  return fold(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "categorie";
}

export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export function similarity(a, b) {
  const x = fold(a).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const y = fold(b).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (t) => {
    const out = new Map();
    for (let i = 0; i < t.length - 1; i += 1) {
      const g = t.slice(i, i + 2);
      out.set(g, (out.get(g) || 0) + 1);
    }
    return out;
  };
  const gx = grams(x);
  const gy = grams(y);
  let shared = 0;
  for (const [g, n] of gx) shared += Math.min(n, gy.get(g) || 0);
  return (2 * shared) / (x.length - 1 + (y.length - 1));
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
