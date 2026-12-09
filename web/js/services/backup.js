import { db } from "../data/db.js";
import { getShared, updateShared } from "./store.js";
import { nowIso } from "./util.js";

const KINDS = ["paper", "doc", "categories"];

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function fromBase64(data, type) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function exportAll(onProgress) {
  const records = [];
  for (const kind of KINDS) {
    for (const row of await db.records.list(kind)) records.push({ id: row.id, kind, paper_id: row.paper_id ?? null, data: row.data });
  }
  const paths = [];
  for (const record of records) {
    if (record.kind === "paper" && record.data.has_pdf !== false) paths.push([`${record.id}/paper.pdf`, "application/pdf"]);
    if (record.kind === "doc" && record.id.endsWith("/supplements")) {
      for (const item of record.data || []) if (item.path) paths.push([item.path, item.mime]);
    }
  }
  const files = [];
  for (const [index, [path, type]] of paths.entries()) {
    onProgress?.(index + 1, paths.length);
    const blob = await db.files.get(path).catch(() => null);
    if (blob) files.push({ path, type: type || blob.type, data: await toBase64(blob) });
  }
  const bundle = { format: "hermione-backup", version: 1, exported_at: nowIso(), records, files };
  return new Blob([JSON.stringify(bundle)], { type: "application/json" });
}

export async function importBundle(file, onProgress) {
  let bundle;
  try {
    bundle = JSON.parse(await file.text());
  } catch {
    throw new Error("Ce fichier n'est pas une sauvegarde Hermione lisible.");
  }
  if (bundle.format !== "hermione-backup") throw new Error("Ce fichier n'est pas une sauvegarde Hermione.");
  const total = bundle.records.length + bundle.files.length;
  let done = 0;
  let papers = 0;
  for (const file of bundle.files) {
    await db.files.put(file.path, fromBase64(file.data, file.type));
    onProgress?.(++done, total);
  }
  for (const record of bundle.records) {
    if (record.kind === "categories") {
      const incoming = record.data || [];
      await updateShared("categories", (current) => {
        const list = current || [];
        const ids = new Set(list.map((c) => c.id));
        return [...list, ...incoming.filter((c) => !ids.has(c.id))];
      });
    } else if (record.kind === "paper" || record.kind === "doc") {
      await db.records.put(record.id, record.kind, record.data, record.paper_id ?? null);
      if (record.kind === "paper") papers += 1;
    }
    onProgress?.(++done, total);
  }
  await getShared("categories");
  return { papers };
}
