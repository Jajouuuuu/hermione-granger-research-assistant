import { api } from "./api.js";
import { on, state } from "./state.js";
import { downloadBlob } from "./services/util.js";
import { el, formatDate, setBusy, spinner, toast } from "./ui.js";
import * as viewer from "./viewer.js";

const root = document.getElementById("tab-quiz");
let quiz = null;
let anytype = null;
let answers = [];

function passScore() {
  return quiz?.pass_score ?? state.status?.quiz?.pass_score ?? 8;
}

function questionCount() {
  return quiz?.questions.length ?? state.status?.quiz?.questions ?? 10;
}

function anytypeNote() {
  if (anytype) {
    return el("p", { class: "note note-ok" }, `Fiche de lecture créée dans Anytype le ${formatDate(anytype.created_at)}.`);
  }
  if (!state.status?.anytype?.configured) {
    return el("p", { class: "note" }, "Anytype n'est pas connecté : connecte-le dans les Réglages pour que la fiche y soit créée automatiquement. Tu peux aussi télécharger la fiche en Markdown.");
  }
  return null;
}

function ficheButton(label = "Télécharger la fiche de lecture (.md)") {
  const button = el("button", { class: "btn", type: "button" }, label);
  button.addEventListener("click", async () => {
    setBusy(button, true, "Rédaction de la fiche…");
    try {
      const { paper, markdown } = await api.synthesisMarkdown(state.doc.id);
      downloadBlob(new Blob([`# ${paper.title}\n\n${markdown}`], { type: "text/markdown" }), `${paper.title.slice(0, 60).replace(/[^\w\- ]+/g, "")}.md`);
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(button, false);
    }
  });
  return button;
}

function renderIntro() {
  const attempts = quiz?.attempts || [];
  const pending = quiz && !attempts.some((a) => a.quiz_id === quiz.id);
  const start = el("button", { class: "btn primary", type: "button" }, pending ? "Nouveau test" : "Lancer le test");
  start.addEventListener("click", () => generate(start));

  root.replaceChildren(
    el(
      "div",
      { class: "quiz-intro" },
      el("h3", { class: "quiz-title" }, "As-tu bien compris l'article ?"),
      el(
        "p",
        {},
        `Quand tu as fini de lire, réponds à ${questionCount()} questions sur le fond de l'article. Avec au moins ${passScore()} bonnes réponses, l'article passe en « Lu » et la fiche de lecture est créée dans ta bibliothèque Anytype, avec le bon tag.`,
      ),
      anytypeNote(),
      el(
        "div",
        { class: "row" },
        pending ? el("button", { class: "btn", type: "button", onclick: renderQuestions }, "Reprendre le test en cours") : null,
        start,
      ),
      attempts.some((a) => a.passed) ? el("div", { class: "row" }, ficheButton()) : null,
      attempts.length
        ? el(
            "div",
            { class: "attempts" },
            el("h4", {}, "Tentatives"),
            el(
              "ul",
              {},
              attempts
                .slice()
                .reverse()
                .map((a) => el("li", { class: a.passed ? "is-pass" : "is-fail" }, `${a.score}/${a.total}, ${formatDate(a.at)}`)),
            ),
          )
        : null,
    ),
  );
}

async function generate(button) {
  setBusy(button, true, "Préparation des questions…");
  root.querySelector(".quiz-intro")?.append(spinner("Hermione relit l'article pour écrire les questions."));
  try {
    const data = await api.newQuiz(state.doc.id);
    quiz = data.quiz;
    answers = new Array(quiz.questions.length).fill(null);
    renderQuestions();
  } catch (error) {
    toast(error.message, "error");
    renderIntro();
  }
}

function renderQuestions() {
  if (answers.length !== quiz.questions.length) answers = new Array(quiz.questions.length).fill(null);
  const progress = el("span", { class: "muted small" });
  const submit = el("button", { class: "btn primary", type: "button" }, "Valider mes réponses");

  const update = () => {
    const done = answers.filter((a) => a !== null).length;
    progress.textContent = `${done}/${answers.length} réponses`;
    submit.disabled = done < answers.length;
  };

  const items = quiz.questions.map((q, qi) =>
    el(
      "fieldset",
      { class: "question" },
      el("legend", {}, el("span", { class: "qnum" }, `${qi + 1}`), q.question),
      q.choices.map((choice, ci) =>
        el(
          "label",
          { class: "choice" },
          el("input", {
            type: "radio",
            name: `q${qi}`,
            value: ci,
            checked: answers[qi] === ci,
            onchange: () => {
              answers[qi] = ci;
              update();
            },
          }),
          el("span", {}, choice),
        ),
      ),
    ),
  );

  submit.addEventListener("click", () => grade(submit));
  root.replaceChildren(el("div", { class: "quiz-form" }, ...items), el("div", { class: "quiz-footer" }, progress, submit));
  update();
  root.scrollTop = 0;
}

async function grade(button) {
  setBusy(button, true, "Correction…");
  try {
    const result = await api.submitQuiz(state.doc.id, quiz.id, answers);
    quiz.attempts = [...(quiz.attempts || []), result];
    if (result.anytype) anytype = result.anytype;
    renderResult(result);
  } catch (error) {
    toast(error.message, "error");
    setBusy(button, false);
  }
}

function anytypeStatus(result) {
  if (!result.passed) return null;
  if (result.anytype) {
    return el("p", { class: "note note-ok" }, "La fiche de lecture a été ajoutée à ta bibliothèque Anytype.");
  }
  const retry = el("button", { class: "btn", type: "button" }, "Réessayer l'envoi vers Anytype");
  const box = el("div", { class: "note note-error" }, el("p", {}, result.anytype_error || "Envoi vers Anytype impossible."), retry);
  retry.addEventListener("click", async () => {
    setBusy(retry, true, "Envoi…");
    try {
      anytype = await api.exportAnytype(state.doc.id);
      box.replaceWith(el("p", { class: "note note-ok" }, "La fiche de lecture a été ajoutée à ta bibliothèque Anytype."));
    } catch (error) {
      box.querySelector("p").textContent = error.message;
      setBusy(retry, false);
    }
  });
  return box;
}

function renderResult(result) {
  const verdict = result.passed
    ? "Article compris. Bravo !"
    : `Il faut au moins ${result.pass_score} bonnes réponses. Relis les passages indiqués puis retente un nouveau test.`;

  const corrections = quiz.questions.map((q, qi) => {
    const c = result.corrections[qi];
    return el(
      "div",
      { class: `correction ${c.correct ? "is-correct" : "is-wrong"}` },
      el("p", { class: "correction-q" }, el("span", { class: "qnum" }, `${qi + 1}`), q.question),
      c.correct ? null : el("p", { class: "small" }, `Ta réponse : ${c.given === null ? "aucune" : q.choices[c.given]}`),
      el("p", { class: "small strong" }, `Bonne réponse : ${q.choices[c.answer]}`),
      el("p", { class: "small" }, c.explanation),
      c.page ? el("button", { class: "link", type: "button", onclick: () => viewer.scrollToPage(c.page) }, `Voir p. ${c.page}`) : null,
    );
  });

  const again = el("button", { class: "btn", type: "button" }, "Nouveau test");
  again.addEventListener("click", () => generate(again));

  root.replaceChildren(
    el(
      "div",
      { class: `score ${result.passed ? "is-pass" : "is-fail"}` },
      el("span", { class: "score-value" }, `${result.score}/${result.total}`),
      el("p", {}, verdict),
    ),
    anytypeStatus(result),
    el("div", { class: "corrections" }, ...corrections),
    el("div", { class: "row" }, again, result.passed ? ficheButton() : null),
  );
  root.scrollTop = 0;
}

export async function load() {
  const docId = state.doc.id;
  root.replaceChildren(spinner("Chargement…"));
  try {
    const data = await api.quiz(docId);
    if (state.doc?.id !== docId) return;
    quiz = data.quiz;
    anytype = data.anytype;
    answers = quiz ? new Array(quiz.questions.length).fill(null) : [];
    renderIntro();
  } catch (error) {
    root.replaceChildren(el("div", { class: "empty" }, el("p", {}, error.message)));
  }
}

on("document-open", load);
