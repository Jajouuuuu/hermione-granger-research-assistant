import { api } from "./api.js";
import { el, formatDate, portrait, spinner, toast } from "./ui.js";

const root = document.getElementById("library");

function authorsLine(doc) {
  const info = doc.metadata;
  if (!info) return doc.filename;
  const authors = info.authors || [];
  const who = authors.length > 2 ? `${authors[0]} et al.` : authors.join(" et ");
  return [who, info.year || null, info.journal].filter(Boolean).join(", ");
}

function card(doc, onOpen, onDelete) {
  const remove = el("button", { class: "link danger", type: "button" }, "Supprimer");
  remove.addEventListener("click", (event) => {
    event.stopPropagation();
    if (remove.dataset.confirm) return onDelete(doc);
    remove.dataset.confirm = "1";
    remove.textContent = "Confirmer la suppression";
    setTimeout(() => {
      delete remove.dataset.confirm;
      remove.textContent = "Supprimer";
    }, 3000);
  });

  return el(
    "article",
    {
      class: "doc-card",
      tabindex: 0,
      onclick: () => onOpen(doc.id),
      onkeydown: (event) => event.key === "Enter" && onOpen(doc.id),
    },
    el("h3", { class: "doc-card-title" }, doc.title),
    el("p", { class: "muted small" }, authorsLine(doc)),
    el(
      "div",
      { class: "doc-card-foot" },
      el("span", { class: "muted small" }, `Ajouté le ${formatDate(doc.added_at)}${doc.pages ? `, ${doc.pages} pages` : ""}`),
      doc.quiz_passed ? el("span", { class: "badge badge-pass" }, `Test validé ${doc.quiz_passed.score}/${doc.quiz_passed.total}`) : null,
      doc.anytype ? el("span", { class: "badge badge-anytype" }, "Dans Anytype") : null,
      remove,
    ),
  );
}

export async function renderLibrary({ onOpen, onUpload }) {
  root.replaceChildren(spinner("Chargement de la bibliothèque…"));
  let docs = [];
  try {
    docs = await api.documents();
  } catch (error) {
    root.replaceChildren(el("div", { class: "empty" }, el("p", {}, error.message)));
    return;
  }

  const onDelete = async (doc) => {
    try {
      await api.remove(doc.id);
      toast("Article supprimé");
      renderLibrary({ onOpen, onUpload });
    } catch (error) {
      toast(error.message, "error");
    }
  };

  const header = el(
    "div",
    { class: "library-head" },
    portrait(),
    el(
      "div",
      {},
      el("h1", { class: "library-title" }, "Mes lectures"),
      el("p", {}, "Glisse un PDF n'importe où dans la fenêtre pour l'ajouter."),
    ),
  );

  if (!docs.length) {
    root.replaceChildren(
      header,
      el(
        "div",
        { class: "library-empty", onclick: onUpload },
        el("p", { class: "strong" }, "Aucun article pour l'instant"),
        el("p", { class: "muted" }, "Importe ton premier PDF pour le lire, le traduire et en discuter."),
      ),
    );
    return;
  }

  root.replaceChildren(header, el("div", { class: "doc-grid" }, docs.map((doc) => card(doc, onOpen, onDelete))));
}
