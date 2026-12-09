import { api } from "./api.js";
import { saveSettings, settings } from "./settings-store.js";
import { on, state } from "./state.js";
import { downloadBlob } from "./services/util.js";
import { el, spinner, toast } from "./ui.js";

const root = document.getElementById("tab-supplements");
let items = [];
let suggestions = [];

function size(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

const KIND_LABELS = [
  [/pdf/, "PDF"],
  [/sheet|excel|csv|tab-separated/, "Tableur"],
  [/word|document/, "Texte"],
  [/^image\//, "Image"],
  [/^video\//, "Vidéo"],
  [/zip|compressed/, "Archive"],
  [/^text\//, "Texte"],
];

function kindLabel(item) {
  if (item.kind === "link") return "Lien";
  return KIND_LABELS.find(([re]) => re.test(item.mime))?.[1] || "Fichier";
}

function readable(item) {
  return item.kind === "file" && (item.mime === "application/pdf" || /^text\/|csv|json|markdown/.test(item.mime) || /\.(txt|csv|tsv|md|json)$/i.test(item.name));
}

async function open(item) {
  if (item.kind === "link") return window.open(item.url, "_blank", "noopener");
  const blob = await api.supplementBlob(item);
  if (!blob) return toast("Fichier introuvable.", "error");
  if (/^(application\/pdf|image\/|text\/|video\/)/.test(item.mime)) {
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } else downloadBlob(blob, item.name);
}

function card(item) {
  const include = readable(item)
    ? el(
        "label",
        { class: "check small", title: "L'assistant lit ce fichier en plus de l'article" },
        el("input", {
          type: "checkbox",
          checked: item.include !== false,
          onchange: async (event) => {
            items = await api.updateSupplement(state.doc.id, item.id, { include: event.target.checked });
          },
        }),
        el("span", {}, "Lu par l'assistant"),
      )
    : item.kind === "file"
      ? el("span", { class: "muted small" }, "Format non lu par l'assistant")
      : null;
  return el(
    "article",
    { class: "supp-card" },
    el("span", { class: "supp-kind" }, kindLabel(item)),
    el(
      "div",
      { class: "supp-main" },
      el("button", { class: "supp-name", type: "button", title: item.url || item.name, onclick: () => open(item) }, item.name),
      el("p", { class: "muted small" }, [item.kind === "link" ? new URL(item.url).hostname : size(item.size)].filter(Boolean).join(" · ")),
      include,
    ),
    el(
      "div",
      { class: "supp-actions" },
      item.kind === "file"
        ? el(
            "button",
            {
              class: "link small",
              type: "button",
              onclick: async () => {
                const blob = await api.supplementBlob(item);
                if (blob) downloadBlob(blob, item.name);
              },
            },
            "Télécharger",
          )
        : null,
      el(
        "button",
        {
          class: "link small danger",
          type: "button",
          onclick: async () => {
            items = await api.removeSupplement(state.doc.id, item.id);
            render();
          },
        },
        "Retirer",
      ),
    ),
  );
}

async function addFiles(files) {
  if (!files?.length || !state.doc) return;
  const docId = state.doc.id;
  root.querySelector(".supp-drop")?.classList.add("is-busy");
  try {
    items = await api.addSupplementFiles(docId, [...files]);
    toast(`${files.length} fichier${files.length > 1 ? "s" : ""} ajouté${files.length > 1 ? "s" : ""}`);
  } catch (error) {
    toast(error.message, "error");
  }
  if (state.doc?.id === docId) render();
}

function render() {
  const input = el("input", { type: "file", multiple: true, hidden: true, onchange: (event) => addFiles(event.target.files) });
  const drop = el(
    "div",
    { class: "supp-drop", tabindex: 0, role: "button", onclick: () => input.click(), onkeydown: (event) => event.key === "Enter" && input.click() },
    el("p", { class: "strong" }, "Ajouter du matériel supplémentaire"),
    el("p", { class: "muted small" }, "Glisse ici tes fichiers (PDF, tableurs, CSV, images, vidéos…) ou clique pour les choisir."),
    input,
  );
  for (const type of ["dragenter", "dragover"]) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
      drop.classList.add("is-over");
    });
  }
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    drop.classList.remove("is-over");
    addFiles(event.dataTransfer.files);
  });

  const url = el("input", { class: "input", type: "url", placeholder: "https://… (page des données, dépôt, vidéo)", "aria-label": "Lien" });
  const linkForm = el("form", { class: "row supp-link" }, url, el("button", { class: "btn", type: "submit" }, "Ajouter le lien"));
  linkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      items = await api.addSupplementLink(state.doc.id, url.value);
      render();
    } catch (error) {
      toast(error.message, "error");
    }
  });

  const chatToggle = el("label", { class: "check" }, el("input", { type: "checkbox", checked: settings.supplementsInChat, onchange: (e) => saveSettings({ supplementsInChat: e.target.checked }) }), el("span", {}, "L'assistant lit le matériel supplémentaire avec l'article"));

  const known = new Set(items.map((i) => i.url));
  const proposals = suggestions.filter((s) => !known.has(s.url));
  root.replaceChildren(
    ...[
    drop,
    linkForm,
    chatToggle,
    items.length ? el("div", { class: "supp-list" }, items.map(card)) : el("p", { class: "empty-line" }, "Aucun matériel supplémentaire pour cet article."),
    proposals.length
      ? el(
          "section",
          { class: "meta-block" },
          el("h3", { class: "section-title" }, "Liens repérés dans l'article"),
          el("p", { class: "muted small" }, "Ces liens apparaissent près des mentions de matériel supplémentaire. Télécharge les fichiers depuis l'éditeur puis ajoute-les ici."),
          proposals.map((s) =>
            el(
              "div",
              { class: "supp-suggestion" },
              el("a", { class: "link", href: s.url, target: "_blank", rel: "noopener" }, s.url),
              el("span", { class: "muted small" }, `p. ${s.page}`),
              el(
                "button",
                {
                  class: "link small",
                  type: "button",
                  onclick: async () => {
                    items = await api.addSupplementLink(state.doc.id, s.url, "");
                    render();
                  },
                },
                "Garder ce lien",
              ),
            ),
          ),
        )
      : null,
    ].filter(Boolean),
  );
}

async function load() {
  if (!state.doc) return;
  const docId = state.doc.id;
  root.replaceChildren(spinner("Chargement…"));
  try {
    [items, suggestions] = await Promise.all([api.supplements(docId), api.supplementSuggestions(docId).catch(() => [])]);
    if (state.doc?.id === docId) render();
  } catch (error) {
    root.replaceChildren(el("p", { class: "empty-line" }, error.message));
  }
}

on("tab-shown", (name) => name === "supplements" && load());
on("document-open", () => {
  items = [];
  suggestions = [];
  root.replaceChildren();
});
