const listeners = new Map();

export const state = {
  status: null,
  doc: null,
  layout: null,
  paragraphs: new Map(),
  translations: {},
  references: null,
  vocabulary: [],
  annotations: [],
  lang: "fr",
  currentPage: 1,
};

export function on(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
}

export function emit(event, payload) {
  for (const handler of listeners.get(event) || []) handler(payload);
}

export function resetDocument(data) {
  state.doc = data.meta;
  state.layout = data.layout;
  state.paragraphs = new Map(data.layout.paragraphs.map((p) => [p.id, p]));
  state.translations = data.translations || {};
  state.references = null;
  state.vocabulary = data.vocabulary || [];
  state.annotations = [];
  state.currentPage = 1;
}

export function paragraphsOfPage(page, kinds = ["body", "heading", "caption"]) {
  return state.layout.paragraphs.filter((p) => p.page === page && kinds.includes(p.kind));
}
