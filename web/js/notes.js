import * as annotations from "./annotations.js";
import { api } from "./api.js";
import { emit, on, state } from "./state.js";
import { downloadBlob } from "./services/util.js";
import { el, formatDate, markdown, toast } from "./ui.js";
import * as viewer from "./viewer.js";

const root = document.getElementById("tab-notes");
const editor = el("textarea", {
  class: "notes-editor",
  placeholder: "Tes notes de lecture, en Markdown : idées, questions, liens avec ta thèse…\n\nAstuce : sélectionne un passage du PDF puis « Citer dans mes notes ».",
  "aria-label": "Notes de lecture",
  spellcheck: "true",
});
const preview = el("div", { class: "notes-preview md", hidden: true });
const saved = el("span", { class: "muted small" });
const toggle = el("button", { class: "link", type: "button" }, "Aperçu");
const exportButton = el("button", { class: "link", type: "button" }, "Exporter (.md)");
const list = el("div", { class: "annot-list" });
const counter = el("span", { class: "muted small" });

let timer = 0;
let dirty = false;
let docId = null;

root.append(
  el("section", { class: "notes-block" }, el("header", { class: "notes-head" }, el("h3", { class: "section-title" }, "Mes notes"), saved, toggle, exportButton), editor, preview),
  el(
    "section",
    { class: "notes-block" },
    el("header", { class: "notes-head" }, el("h3", { class: "section-title" }, "Annotations sur l'article"), counter),
    el("p", { class: "muted small" }, "Utilise les outils au-dessus du PDF : surligneur (H), zone de texte (T), stylo (D), gomme (E)."),
    list,
  ),
);

async function persist() {
  if (!dirty || !docId) return;
  const id = docId;
  dirty = false;
  try {
    const data = await api.saveNotes(id, editor.value);
    if (docId === id) saved.textContent = `Enregistré à ${new Date(data.updated_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (error) {
    dirty = true;
    saved.textContent = "Non enregistré";
    toast(error.message, "error");
  }
}

editor.addEventListener("input", () => {
  dirty = true;
  saved.textContent = "Modifications…";
  clearTimeout(timer);
  timer = setTimeout(persist, 800);
});
editor.addEventListener("blur", persist);
window.addEventListener("beforeunload", () => dirty && persist());

toggle.addEventListener("click", () => {
  const showing = preview.hidden;
  preview.hidden = !showing;
  editor.hidden = showing;
  toggle.textContent = showing ? "Modifier" : "Aperçu";
  if (showing) preview.innerHTML = markdown(editor.value || "*Aucune note pour l'instant.*");
});

preview.addEventListener("click", (event) => {
  const link = event.target.closest(".page-link");
  if (!link) return;
  event.preventDefault();
  viewer.scrollToPage(Number(link.dataset.page));
});

exportButton.addEventListener("click", () => {
  const title = state.doc?.title || "notes";
  const lines = [`# ${title}`, "", editor.value.trim()];
  const highlights = state.annotations.filter((a) => a.type === "highlight");
  if (highlights.length) {
    lines.push("", "## Passages surlignés", "");
    for (const a of highlights.sort((x, y) => x.page - y.page)) lines.push(`> ${a.text} [p. ${a.page}]`, a.note ? `\n${a.note}\n` : "");
  }
  const texts = state.annotations.filter((a) => a.type === "text" && a.text);
  if (texts.length) {
    lines.push("", "## Notes sur les pages", "");
    for (const a of texts.sort((x, y) => x.page - y.page)) lines.push(`- p. ${a.page} : ${a.text}`);
  }
  downloadBlob(new Blob([lines.join("\n")], { type: "text/markdown" }), `${title.slice(0, 60).replace(/[^\w\- ]+/g, "")}-notes.md`);
});

const LABELS = { highlight: "Surlignage", text: "Texte", ink: "Dessin" };

function item(annotation) {
  const body =
    annotation.type === "highlight"
      ? [el("p", { class: "annot-quote" }, `« ${annotation.text} »`), annotation.note ? el("p", { class: "annot-note" }, annotation.note) : null]
      : annotation.type === "text"
        ? [el("p", { class: "annot-note" }, annotation.text)]
        : [el("p", { class: "muted small" }, "Trait à main levée")];
  return el(
    "article",
    { class: `annot-item c-${annotation.color}`, dataset: { id: annotation.id } },
    el(
      "header",
      { class: "annot-item-head" },
      el("span", { class: "annot-dot" }),
      el("span", { class: "small strong" }, LABELS[annotation.type]),
      el("button", { class: "link small", type: "button", onclick: () => annotations.scrollTo(annotation) }, `p. ${annotation.page}`),
      el(
        "span",
        { class: "annot-item-actions" },
        annotation.type === "highlight"
          ? el(
              "button",
              {
                class: "link small",
                type: "button",
                onclick: () => {
                  annotations.scrollTo(annotation);
                  setTimeout(() => annotations.openPopover(annotation.id, true), 450);
                },
              },
              annotation.note ? "Modifier la note" : "Ajouter une note",
            )
          : null,
        el("button", { class: "link small danger", type: "button", onclick: () => annotations.remove(annotation.id) }, "Supprimer"),
      ),
    ),
    ...body,
  );
}

function renderList() {
  const items = [...state.annotations].sort((a, b) => a.page - b.page || (a.rects?.[0]?.[1] ?? a.y ?? 0) - (b.rects?.[0]?.[1] ?? b.y ?? 0));
  counter.textContent = items.length ? `${items.length}` : "";
  list.replaceChildren(...(items.length ? items.map(item) : [el("p", { class: "empty-line" }, "Aucune annotation pour l'instant.")]));
}

export async function appendQuote(text, page) {
  emit("open-tab", "notes");
  const quote = `> ${text.replace(/\s+/g, " ").trim()} [p. ${page}]\n\n`;
  const value = editor.value;
  editor.value = value && !value.endsWith("\n\n") ? `${value.replace(/\n*$/, "")}\n\n${quote}` : value + quote;
  if (!preview.hidden) toggle.click();
  dirty = true;
  await persist();
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);
  editor.scrollTop = editor.scrollHeight;
}

on("annotations-changed", renderList);

on("document-open", async (meta) => {
  await persist();
  docId = meta.id;
  editor.value = "";
  saved.textContent = "";
  preview.hidden = true;
  editor.hidden = false;
  toggle.textContent = "Aperçu";
  renderList();
  try {
    const data = await api.notes(meta.id);
    if (docId !== meta.id) return;
    editor.value = data.text || "";
    saved.textContent = data.updated_at ? `Modifié le ${formatDate(data.updated_at)}` : "";
  } catch (error) {
    toast(error.message, "error");
  }
});

on("document-close", persist);
