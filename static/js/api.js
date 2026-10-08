async function request(method, url, body) {
  const options = { method, headers: {} };
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  if (!response.ok) {
    let message = `Erreur ${response.status}`;
    try {
      const data = await response.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (Array.isArray(data.detail)) message = data.detail.map((d) => d.msg).join(", ");
    } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

const STREAM_ERROR = "\u0000";

export const api = {
  status: () => request("GET", "/api/status"),
  documents: () => request("GET", "/api/documents"),
  upload(file) {
    const form = new FormData();
    form.append("file", file);
    return request("POST", "/api/documents", form);
  },
  document: (id) => request("GET", `/api/documents/${id}`),
  remove: (id) => request("DELETE", `/api/documents/${id}`),
  pdfUrl: (id) => `/api/documents/${id}/pdf`,
  metadata: (id) => request("POST", `/api/documents/${id}/metadata`),
  translate: (id, ids) => request("POST", `/api/documents/${id}/translate`, { ids }),
  chatHistory: (id) => request("GET", `/api/documents/${id}/chat`),
  clearChat: (id) => request("DELETE", `/api/documents/${id}/chat`),
  references: (id, refresh = false) => request("GET", `/api/documents/${id}/references${refresh ? "?refresh=true" : ""}`),
  quiz: (id) => request("GET", `/api/documents/${id}/quiz`),
  newQuiz: (id) => request("POST", `/api/documents/${id}/quiz`),
  submitQuiz: (id, quizId, answers) => request("POST", `/api/documents/${id}/quiz/submit`, { quiz_id: quizId, answers }),
  vocabulary: (id) => request("GET", `/api/documents/${id}/vocabulary`),
  addVocabulary: (id, text, paragraphId, side) =>
    request("POST", `/api/documents/${id}/vocabulary`, { text, paragraph_id: paragraphId, side }),
  removeVocabulary: (id, entryId) => request("DELETE", `/api/documents/${id}/vocabulary/${entryId}`),
  exportAnytype: (id, force = false) => request("POST", `/api/documents/${id}/anytype`, { force }),

  async ask(id, message, context, onChunk) {
    const response = await fetch(`/api/documents/${id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, context }),
    });
    if (!response.ok) {
      let detail = `Erreur ${response.status}`;
      try {
        detail = (await response.json()).detail || detail;
      } catch {}
      throw new Error(detail);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const errorAt = text.indexOf(STREAM_ERROR);
      if (errorAt >= 0) throw new Error(text.slice(errorAt + 1));
      onChunk(text);
    }
    return text;
  },
};
