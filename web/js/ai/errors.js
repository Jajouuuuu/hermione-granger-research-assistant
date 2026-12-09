export class LLMError extends Error {}

export class ProviderUnavailable extends Error {
  constructor(message, retryAfter = 0) {
    super(message);
    this.retryAfter = retryAfter;
  }
}

export class RequestRejected extends ProviderUnavailable {}

export function networkError(error) {
  if (error?.name === "AbortError") return new LLMError("Requête annulée.");
  return new ProviderUnavailable("connexion impossible (réseau, bloqueur de publicités ou service injoignable)");
}
