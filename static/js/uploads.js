import { api } from "./api.js";
import { catalog, loadCatalog, patchDoc } from "./catalog.js";
import { on, state } from "./state.js";
import { el, toast } from "./ui.js";

const CONCURRENCY = 3;
const LABELS = {
  waiting: "En attente",
  uploading: "Import…",
  done: "Ajouté",
  duplicate: "Déjà dans ta bibliothèque",
  error: "Erreur",
};

const tray = el("section", { class: "upload-tray", hidden: true, "aria-live": "polite", "aria-label": "Imports en cours" });
const title = el("h2", { class: "upload-title" });
const list = el("ol", { class: "upload-list" });
const close = el("button", { class: "icon-btn", type: "button", "aria-label": "Fermer", title: "Fermer" }, "×");
tray.append(el("header", { class: "upload-head" }, title, close), list);
document.body.append(tray);
close.addEventListener("click", () => {
  if (!items.some(isBusy)) {
    items.length = 0;
    tray.hidden = true;
  } else tray.classList.toggle("is-collapsed");
});

const items = [];
let watcher = null;
let hideTimer = null;

on("catalog-changed", () => {
  if (!tray.hidden) render();
});

tray.addEventListener("pointerenter", () => clearTimeout(hideTimer));

function isBusy(item) {
  return item.status === "waiting" || item.status === "uploading";
}

function row(item) {
  const known = item.meta && catalog.docs.find((d) => d.id === item.meta.id);
  const name = item.meta && (item.status === "done" || item.status === "duplicate")
    ? el("a", { class: "upload-name", href: `#/doc/${item.meta.id}`, title: item.file.name }, known?.title || item.meta.title || item.file.name)
    : el("span", { class: "upload-name", title: item.file.name }, item.file.name);
  return el(
    "li",
    { class: `upload-item is-${item.status}` },
    el("span", { class: "upload-dot", "aria-hidden": "true" }),
    name,
    el("span", { class: "upload-state", title: item.error || "" }, item.error || LABELS[item.status]),
  );
}

function render() {
  const busy = items.filter(isBusy).length;
  const done = items.filter((i) => i.status === "done").length;
  title.textContent = busy
    ? `Import de ${items.length - busy + 1} sur ${items.length}`
    : `${done} article${done > 1 ? "s" : ""} ajouté${done > 1 ? "s" : ""}`;
  close.setAttribute("aria-label", busy ? "Réduire" : "Fermer");
  close.title = close.getAttribute("aria-label");
  list.replaceChildren(...items.map(row));
  tray.hidden = !items.length;
  tray.style.setProperty("--progress", items.length ? (items.length - busy) / items.length : 0);
}

async function send(item) {
  item.status = "uploading";
  render();
  try {
    const meta = await api.upload(item.file);
    item.meta = meta;
    item.status = meta.created ? "done" : "duplicate";
    patchDoc(meta);
  } catch (error) {
    item.status = "error";
    item.error = error.message;
  }
  render();
}

async function drain() {
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    let item;
    while ((item = items.find((i) => i.status === "waiting"))) await send(item);
  });
  await Promise.all(workers);
}

function watchCategories() {
  clearTimeout(watcher);
  let tries = 12;
  const tick = async () => {
    await loadCatalog();
    const pending = items.some((i) => i.status === "done" && !catalog.docs.find((d) => d.id === i.meta.id)?.category);
    if (pending && state.status?.llm && --tries > 0) watcher = setTimeout(tick, 5000);
  };
  watcher = setTimeout(tick, 4000);
}

export async function uploadFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
  if (pdfs.length < files.length) toast(`${files.length - pdfs.length} fichier(s) ignoré(s) : seuls les PDF sont acceptés.`, "error");
  if (!pdfs.length) return;

  if (pdfs.length === 1 && !items.some(isBusy)) {
    toast(`Import de ${pdfs[0].name}…`);
    try {
      const meta = await api.upload(pdfs[0]);
      if (!meta.created) toast("Cet article est déjà dans ta bibliothèque.");
      patchDoc(meta);
      location.hash = `#/doc/${meta.id}`;
    } catch (error) {
      toast(error.message, "error");
    }
    return;
  }

  clearTimeout(hideTimer);
  if (!items.some(isBusy)) items.length = 0;
  for (const file of pdfs) items.push({ file, status: "waiting" });
  tray.classList.remove("is-collapsed");
  render();
  await drain();
  const added = items.filter((i) => i.status === "done").length;
  if (!items.some((i) => isBusy(i) || i.status === "error")) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (items.some(isBusy)) return;
      items.length = 0;
      tray.hidden = true;
    }, 12000);
  }
  if (added) {
    toast(`${added} article${added > 1 ? "s" : ""} ajouté${added > 1 ? "s" : ""} : Hermione les range dans les catégories.`);
    watchCategories();
  }
}
