/** Shared HTTP error catalog for all HLD problem API sections */
export const COMMON_API_ERRORS_TEXT = `400 Bad Request: invalid input, missing fields, or malformed JSON
401 Unauthorized: missing or invalid auth token or API key
403 Forbidden: authenticated but insufficient permissions
404 Not Found: resource ID does not exist
409 Conflict: duplicate write or version conflict; retry with idempotency key
422 Unprocessable Entity: valid syntax but invalid business logic
429 Too Many Requests: rate limit exceeded; honor Retry-After header
500 Internal Error: unexpected server fault; retry with idempotency key
503 Service Unavailable: dependency down or overloaded; use exponential backoff`;

export const COMMON_API_ERRORS_AUTH = `422 Unprocessable Entity: weak password or MFA required
423 Locked: account suspended after failed login attempts`;

export const COMMON_API_ERRORS_PAYMENT = `402 Payment Required: insufficient funds
502 Bad Gateway: payment provider timeout; poll status endpoint`;

export const COMMON_API_ERRORS_REALTIME = `440 Login Timeout: WebSocket session expired; reconnect required`;

export const COMMON_API_ERRORS_QUEUE = `202 Accepted: job queued; poll GET /jobs/{id} for status
408 Request Timeout: job still processing; continue polling`;

export const COMMON_API_ERRORS_SEARCH = `504 Gateway Timeout: index shard slow; narrow query or retry`;

import { ApiErrorDomain } from "@/content/content-types";

/** Build error block from explicit domain tags and custom overrides */
export function buildApiErrors(domains: ApiErrorDomain[] = [], customErrors: string[] = []): string {
  const lines = [COMMON_API_ERRORS_TEXT];

  if (domains.includes("auth")) lines.push(COMMON_API_ERRORS_AUTH);
  if (domains.includes("payment")) lines.push(COMMON_API_ERRORS_PAYMENT);
  if (domains.includes("realtime")) lines.push(COMMON_API_ERRORS_REALTIME);
  if (domains.includes("queue")) lines.push(COMMON_API_ERRORS_QUEUE);
  if (domains.includes("search")) lines.push(COMMON_API_ERRORS_SEARCH);

  for (const custom of customErrors) {
    lines.push(custom);
  }

  return lines.join("\n");
}
