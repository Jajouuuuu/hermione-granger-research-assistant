import { api } from "./api.js";
import { on, state } from "./state.js";
import { el, markdown, portrait, toast } from "./ui.js";
import * as viewer from "./viewer.js";

const SUGGESTIONS = [
  "Résume l'article en 5 points.",
  "Quelle est la question de recherche et quelle est la méthode ?",
  "Quels sont les résultats principaux ?",
  "Quelles sont les limites de cette étude ?",
  "Explique-moi les notions techniques difficiles de l'article.",
];

const root = document.getElementById("tab-chat");
const thread = el("div", { class: "thread", "aria-live": "polite" });
const contextBox = el("div", { class: "chat-context", hidden: true });
const input = el("textarea", { class: "input chat-input", rows: 2, placeholder: "Pose une question sur l'article…", "aria-label": "Question" });
const send = el("button", { class: "btn primary", type: "submit" }, "Envoyer");
const clear = el("button", { class: "link", type: "button" }, "Effacer la conversation");
const form = el("form", { class: "composer" }, contextBox, input, el("div", { class: "composer-row" }, clear, send));
let context = null;
let busy = false;

root.append(thread, form);

function bubble(role, content, ctx) {
  const body = el("div", { class: "bubble-body" });
  if (role === "assistant") body.innerHTML = markdown(content);
  else body.textContent = content;
  return el(
    "div",
    { class: `bubble bubble-${role}` },
    role === "assistant" ? el("div", { class: "bubble-author" }, portrait("is-small"), "Hermione") : null,
    ctx?.text ? el("blockquote", { class: "bubble-quote" }, `p. ${ctx.page} : ${ctx.text.slice(0, 220)}${ctx.text.length > 220 ? "…" : ""}`) : null,
    body,
  );
}

function renderEmpty() {
  thread.replaceChildren(
    el(
      "div",
      { class: "empty" },
      el(
        "div",
        { class: "chat-welcome" },
        portrait("is-medium"),
        el("p", {}, "Pose ta question sur l'article. Hermione répond en citant les pages du PDF."),
      ),
      el(
        "div",
        { class: "suggestions" },
        SUGGESTIONS.map((text) => el("button", { class: "chip", type: "button", onclick: () => submit(text) }, text)),
      ),
    ),
  );
}

function scrollDown() {
  thread.scrollTop = thread.scrollHeight;
}

export async function loadHistory() {
  const docId = state.doc.id;
  setContext(null);
  try {
    const history = await api.chatHistory(docId);
    if (state.doc?.id !== docId) return;
    if (!history.length) return renderEmpty();
    thread.replaceChildren(...history.map((m) => bubble(m.role, m.text, m.context)));
    scrollDown();
  } catch (error) {
    toast(error.message, "error");
  }
}

export function setContext(paragraph) {
  context = paragraph ? { page: paragraph.page, text: paragraph.text } : null;
  contextBox.hidden = !paragraph;
  if (!paragraph) return contextBox.replaceChildren();
  contextBox.replaceChildren(
    el("span", { class: "chat-context-text" }, `p. ${paragraph.page} : ${paragraph.text.slice(0, 160)}${paragraph.text.length > 160 ? "…" : ""}`),
    el("button", { class: "link", type: "button", "aria-label": "Retirer le passage", onclick: () => setContext(null) }, "Retirer"),
  );
}

export async function submit(text) {
  const message = (text ?? input.value).trim();
  if (!message || busy || !state.doc) return;
  busy = true;
  send.disabled = true;
  input.value = "";
  const ctx = context;
  setContext(null);

  if (thread.querySelector(".empty")) thread.replaceChildren();
  thread.append(bubble("user", message, ctx));
  const answer = bubble("assistant", "");
  answer.classList.add("is-streaming");
  answer.querySelector(".bubble-body").append(el("span", { class: "typing" }, "…"));
  thread.append(answer);
  scrollDown();

  const docId = state.doc.id;
  try {
    let tagged = false;
    await api.ask(docId, message, ctx, (partial, provider) => {
      if (!tagged && provider && provider !== "Gemini") {
        tagged = true;
        answer.querySelector(".bubble-author")?.append(el("span", { class: "bubble-via" }, `via ${provider}`));
      }
      answer.querySelector(".bubble-body").innerHTML = markdown(partial);
      scrollDown();
    });
  } catch (error) {
    answer.querySelector(".bubble-body").replaceChildren(el("p", { class: "error-text" }, error.message));
  } finally {
    answer.classList.remove("is-streaming");
    busy = false;
    send.disabled = false;
    input.focus();
  }
}

export function explain(paragraph) {
  setContext(paragraph);
  submit("Explique-moi ce passage simplement, en le replaçant dans l'article.");
}

export function focusInput() {
  input.focus();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  submit();
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    submit();
  }
});

clear.addEventListener("click", async () => {
  if (!state.doc) return;
  await api.clearChat(state.doc.id);
  renderEmpty();
});

thread.addEventListener("click", (event) => {
  const link = event.target.closest(".page-link");
  if (!link) return;
  event.preventDefault();
  viewer.scrollToPage(Number(link.dataset.page));
});

on("document-open", loadHistory);
