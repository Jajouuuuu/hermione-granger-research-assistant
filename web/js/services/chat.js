import { stream } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { languageName, settings } from "../settings-store.js";
import { documentContext } from "./papers.js";
import { getDoc, putDoc, removeDoc } from "./store.js";
import { nowIso } from "./util.js";

const MAX_TURNS = 30;

export const history = (paperId) => getDoc(paperId, "chat", []);

export const clear = (paperId) => removeDoc(paperId, "chat");

export async function ask(paperId, message, context, onChunk) {
  const past = await history(paperId);
  const withSupplements = Boolean(settings.supplementsInChat && (await getDoc(paperId, "supplements", [])).some((s) => s.kind === "file" && s.include !== false));
  const doc = await documentContext(paperId, { supplements: withSupplements });
  const messages = [
    { role: "user", text: prompts.CHAT_PRIMER },
    { role: "assistant", text: prompts.CHAT_PRIMER_ACK },
  ];
  for (const turn of past.slice(-MAX_TURNS * 2)) messages.push({ role: turn.role, text: turn.prompt || turn.text });
  const prompt = context ? prompts.EXPLAIN_CONTEXT(context.page ?? "?", context.text, message) : message;
  messages.push({ role: "user", text: prompt });

  let text = "";
  let provider = "";
  for await (const chunk of stream(messages, {
    doc,
    system: prompts.CHAT_SYSTEM(prompts.thesisLine(settings.thesisTopic), languageName(), withSupplements),
    temperature: 0.4,
    onProvider: (label) => (provider = label),
  })) {
    text += chunk;
    onChunk(text, provider);
  }
  const at = nowIso();
  await putDoc(paperId, "chat", [...past, { role: "user", text: message, prompt, context, at }, { role: "assistant", text, provider, at }]);
  return { text, provider };
}
