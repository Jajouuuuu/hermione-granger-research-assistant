import { json } from "../ai/llm.js";
import * as prompts from "../ai/prompts.js";
import { languageName, settings } from "../settings-store.js";
import { documentContext } from "./papers.js";
import { getDoc, putDoc, updatePaper } from "./store.js";
import { nowIso, uid } from "./util.js";

export class QuizError extends Error {}

function shuffle(question) {
  const choices = question.choices.slice(0, 4);
  const answer = Math.min(Math.max(question.answer, 0), choices.length - 1);
  const order = choices.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { question: question.question, choices: order.map((i) => choices[i]), answer: order.indexOf(answer), explanation: question.explanation, page: question.page };
}

function publicQuiz(quiz) {
  if (!quiz) return null;
  return {
    id: quiz.id,
    created_at: quiz.created_at,
    pass_score: quiz.pass_score,
    questions: quiz.questions.map((q) => ({ question: q.question, choices: q.choices })),
    attempts: quiz.attempts || [],
  };
}

export async function current(paperId) {
  return publicQuiz(await getDoc(paperId, "quiz"));
}

export async function generate(paperId) {
  const count = Number(settings.quizQuestions) || 10;
  const result = await json(prompts.QUIZ_PROMPT(count, languageName()), prompts.QUIZ_SCHEMA, { doc: await documentContext(paperId), temperature: 0.7 });
  const questions = result.questions.filter((q) => q.choices.length >= 2).map(shuffle).slice(0, count);
  if (questions.length < count) throw new QuizError("Le modèle a généré un test incomplet. Relance la génération.");
  const previous = (await getDoc(paperId, "quiz")) || {};
  const quiz = { id: uid(10), created_at: nowIso(), pass_score: Math.min(Number(settings.quizPassScore) || 8, count), questions, attempts: previous.attempts || [] };
  await putDoc(paperId, "quiz", quiz);
  return publicQuiz(quiz);
}

export async function grade(paperId, quizId, answers) {
  const quiz = await getDoc(paperId, "quiz");
  if (!quiz || quiz.id !== quizId) throw new QuizError("Ce test n'est plus valide. Lance un nouveau test.");
  if ((quiz.attempts || []).some((a) => a.quiz_id === quizId)) throw new QuizError("Ce test a déjà été corrigé. Lance un nouveau test.");
  const corrections = quiz.questions.map((q, i) => {
    const given = answers[i] ?? null;
    return { given, answer: q.answer, correct: given === q.answer, explanation: q.explanation, page: q.page };
  });
  const score = corrections.filter((c) => c.correct).length;
  const passed = score >= quiz.pass_score;
  const attempt = { quiz_id: quizId, score, total: corrections.length, passed, at: nowIso() };
  quiz.attempts = [...(quiz.attempts || []), attempt];
  await putDoc(paperId, "quiz", quiz);
  if (passed) await updatePaper(paperId, { quiz_passed: { score, total: corrections.length, at: attempt.at }, read_status: "done" });
  return { ...attempt, pass_score: quiz.pass_score, corrections };
}
