import { catalog, loadCatalog } from "./catalog.js";
import { classifyQuietly } from "./services/categories.js";
import { importPdf, createPaperWithoutPdf, emptyMetadata } from "./services/papers.js";
import { updatePaper } from "./services/store.js";
import { collections, downloadPdf, searchItems, zoteroConfigured } from "./services/zotero.js";
import { el, setBusy, toast } from "./ui.js";

export function openZoteroImport() {
  if (!zoteroConfigured()) {
    toast("Connecte d'abord Zotero dans les Réglages.", "error");
    location.hash = "#/settings";
    return;
  }
  const dialog = el("dialog", { class: "modal zotero-modal", "aria-label": "Importer depuis Zotero" });
  const collection = el("select", { class: "input", "aria-label": "Collection" }, el("option", { value: "" }, "Toute ma bibliothèque"));
  const query = el("input", { class: "input", type: "search", placeholder: "Titre, auteur, année…", "aria-label": "Chercher dans Zotero" });
  const list = el("div", { class: "zot-list" });
  const more = el("button", { class: "btn", type: "button", hidden: true }, "Afficher plus");
  const count = el("span", { class: "muted small" });
  const submit = el("button", { class: "btn primary", type: "button", disabled: true }, "Importer");
  const picked = new Map();
  let items = [];
  let total = 0;
  let timer = 0;

  const knownKeys = new Set(catalog.docs.map((d) => d.zotero?.key).filter(Boolean));
  const knownDois = new Set(catalog.docs.map((d) => (d.doi || d.metadata?.doi || "").toLowerCase()).filter(Boolean));

  const updateSubmit = () => {
    submit.disabled = !picked.size;
    submit.textContent = picked.size ? `Importer ${picked.size} référence${picked.size > 1 ? "s" : ""}` : "Importer";
  };

  const row = (item) => {
    const known = Boolean(knownKeys.has(item.key) || (item.meta.doi && knownDois.has(item.meta.doi.toLowerCase())));
    const authors = item.meta.authors.length > 2 ? `${item.meta.authors[0].split(",")[0]} et al.` : item.meta.authors.map((a) => a.split(",")[0]).join(" et ");
    return el(
      "label",
      { class: `zot-item${known ? " is-known" : ""}` },
      el("input", {
        type: "checkbox",
        disabled: known,
        checked: picked.has(item.key),
        onchange: (event) => {
          if (event.target.checked) picked.set(item.key, item);
          else picked.delete(item.key);
          updateSubmit();
        },
      }),
      el(
        "span",
        { class: "zot-main" },
        el("span", { class: "zot-title" }, item.meta.title || "(sans titre)"),
        el("span", { class: "muted small" }, [authors, item.meta.year || "", item.meta.journal].filter(Boolean).join(" · ")),
      ),
      el("span", { class: "zot-tags" }, item.hasPdf ? el("span", { class: "badge" }, "PDF") : el("span", { class: "badge badge-warn" }, "sans PDF"), known ? el("span", { class: "badge badge-pass" }, "déjà là") : null),
    );
  };

  const load = async (append = false) => {
    if (!append) {
      items = [];
      list.replaceChildren(el("p", { class: "muted" }, "Recherche dans Zotero…"));
    }
    try {
      const result = await searchItems({ q: query.value.trim(), collection: collection.value, start: items.length });
      items = [...items, ...result.items];
      total = result.total;
      list.replaceChildren(...(items.length ? items.map(row) : [el("p", { class: "muted" }, "Aucune référence trouvée.")]));
      more.hidden = items.length >= total;
      count.textContent = total ? `${items.length} sur ${total}` : "";
    } catch (error) {
      list.replaceChildren(el("p", { class: "error-text" }, error.message));
    }
  };

  query.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(), 400);
  });
  collection.addEventListener("change", () => load());
  more.addEventListener("click", () => load(true));

  submit.addEventListener("click", async () => {
    const chosen = [...picked.values()];
    let done = 0;
    let withoutPdf = 0;
    for (const item of chosen) {
      setBusy(submit, true, `Import ${done + 1}/${chosen.length}…`);
      try {
        const file = item.hasPdf ? await downloadPdf(item.key) : null;
        let paper;
        if (file) {
          paper = await importPdf(file);
          if (paper.created) classifyQuietly(paper.id);
        } else {
          withoutPdf += 1;
          paper = await createPaperWithoutPdf(item.meta);
        }
        await updatePaper(paper.id, (p) => ({
          ...p,
          title: item.meta.title || p.title,
          doi: item.meta.doi || p.doi,
          metadata: { ...emptyMetadata(), ...(p.metadata || {}), ...Object.fromEntries(Object.entries(item.meta).filter(([, v]) => v && (!Array.isArray(v) || v.length))) },
          zotero: { key: item.key, noteKey: null, pdf: Boolean(file) || item.hasPdf, synced_at: new Date().toISOString() },
        }));
        done += 1;
      } catch (error) {
        toast(`${item.meta.title.slice(0, 50)} : ${error.message}`, "error");
      }
    }
    setBusy(submit, false);
    await loadCatalog();
    dialog.close();
    toast(
      `${done} référence${done > 1 ? "s" : ""} importée${done > 1 ? "s" : ""}${withoutPdf ? `, dont ${withoutPdf} sans PDF (joins-le depuis la page de l'article)` : ""}.`,
    );
  });

  dialog.append(
    el(
      "header",
      { class: "modal-head" },
      el("h2", { class: "modal-title" }, "Importer depuis Zotero"),
      el("button", { class: "icon-btn", type: "button", "aria-label": "Fermer", onclick: () => dialog.close() }, "×"),
    ),
    el("div", { class: "row zot-filters" }, collection, query),
    list,
    el("footer", { class: "modal-foot" }, count, more, submit),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  load();
  collections()
    .then((all) => {
      for (const c of all) collection.append(el("option", { value: c.key }, c.parent ? `  ${c.name}` : c.name));
    })
    .catch(() => {});
}
