import { available, fallbackLabels, sharedAvailable } from "./ai/llm.js";
import { db } from "./data/db.js";
import { settings } from "./settings-store.js";
import { anytypeConfigured } from "./services/anytype.js";
import * as categories from "./services/categories.js";
import * as chat from "./services/chat.js";
import * as notes from "./services/notes.js";
import * as papers from "./services/papers.js";
import * as quiz from "./services/quiz.js";
import { getReferences } from "./services/references.js";
import { getDoc } from "./services/store.js";
import * as supplements from "./services/supplements.js";
import { exportToAnytype, getSynthesis, synthesisMarkdown } from "./services/synthesis.js";
import { cachedTranslations, translate } from "./services/translation.js";
import * as vocabulary from "./services/vocabulary.js";
import { zoteroConfigured } from "./services/zotero.js";

export const api = {
  status: async () => ({
    llm: available(),
    shared: sharedAvailable(),
    fallbacks: fallbackLabels(),
    model: settings.geminiModel,
    mode: db.mode,
    user: db.user,
    anytype: { configured: anytypeConfigured() },
    zotero: { configured: zoteroConfigured() },
    quiz: { questions: Number(settings.quizQuestions) || 10, pass_score: Number(settings.quizPassScore) || 8 },
  }),

  documents: () => papers.listPapers(),

  async upload(file) {
    const meta = await papers.importPdf(file);
    if (meta.created) categories.classifyQuietly(meta.id);
    else if (!meta.metadata) papers.ensureMetadata(meta.id).catch(() => {});
    return meta;
  },

  async document(id, lang = settings.targetLang) {
    const meta = await papers.getPaper(id);
    const [layout, translations, vocab] = await Promise.all([papers.getLayout(id), cachedTranslations(id, lang), vocabulary.entries(id)]);
    return { meta, layout, translations, vocabulary: vocab };
  },

  paper: (id) => papers.getPaper(id),
  remove: (id) => papers.deletePaper(id),
  pdf: (id) => papers.getPdf(id),
  attachPdf: (id, file) => papers.attachPdf(id, file),
  metadata: (id) => papers.ensureMetadata(id),
  refreshMetadata: (id) => papers.refreshMetadata(id),
  updatePaper: (id, changes) => papers.updatePaper(id, changes),

  translations: (id, lang) => cachedTranslations(id, lang),
  translate: async (id, ids, lang = settings.targetLang) => ({ translations: await translate(id, ids, lang), lang }),

  chatHistory: (id) => chat.history(id),
  clearChat: (id) => chat.clear(id),
  ask: (id, message, context, onChunk) => chat.ask(id, message, context, onChunk),

  references: (id, refresh = false) => getReferences(id, refresh),

  quiz: async (id) => ({ quiz: await quiz.current(id), anytype: (await papers.getPaper(id)).anytype || null }),
  newQuiz: async (id) => ({ quiz: await quiz.generate(id) }),
  async submitQuiz(id, quizId, answers) {
    const result = await quiz.grade(id, quizId, answers);
    if (result.passed && anytypeConfigured()) {
      try {
        result.anytype = await exportToAnytype(id);
      } catch (error) {
        result.anytype_error = error.message;
      }
    } else if (result.passed) {
      result.anytype_error = "Anytype n'est pas connecté : configure-le dans les Réglages, ou télécharge la fiche.";
    }
    return result;
  },
  synthesis: (id, refresh = false) => getSynthesis(id, refresh),
  synthesisMarkdown: (id) => synthesisMarkdown(id),
  exportAnytype: (id, force = false) => exportToAnytype(id, force),

  vocabulary: (id) => vocabulary.entries(id),
  addVocabulary: (id, text, paragraphId, side, pdf) => vocabulary.add(id, text, paragraphId, side, pdf),
  removeVocabulary: (id, entryId) => vocabulary.remove(id, entryId),

  categories: () => categories.allCategories(),
  createCategory: (name) => categories.createCategory(name),
  renameCategory: (id, name) => categories.renameCategory(id, name),
  deleteCategory: (id) => categories.deleteCategory(id),
  classifyAll: () => categories.classifyUnsorted(),
  classify: (id) => categories.classify(id, true),
  setCategory: (id, category) => categories.assignCategory(id, category),

  notes: (id) => notes.getNotes(id),
  saveNotes: (id, text) => notes.saveNotes(id, text),
  annotations: (id) => notes.annotations(id),
  addAnnotation: (id, annotation) => notes.addAnnotation(id, annotation),
  updateAnnotation: (id, annotationId, changes) => notes.updateAnnotation(id, annotationId, changes),
  removeAnnotation: (id, annotationId) => notes.removeAnnotation(id, annotationId),

  supplements: (id) => supplements.list(id),
  addSupplementFiles: (id, files) => supplements.addFiles(id, files),
  addSupplementLink: (id, url, name) => supplements.addLink(id, url, name),
  updateSupplement: (id, suppId, changes) => supplements.update(id, suppId, changes),
  removeSupplement: (id, suppId) => supplements.remove(id, suppId),
  supplementBlob: (item) => supplements.blob(item),
  supplementSuggestions: (id) => supplements.suggestions(id),

  doc: (id, name, fallback) => getDoc(id, name, fallback),
};
