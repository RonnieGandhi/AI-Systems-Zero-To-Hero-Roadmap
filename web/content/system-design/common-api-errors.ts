/** Shared HTTP error catalog for all HLD problem API sections */
export const COMMON_API_ERRORS_TEXT = `400 Bad Request: invalid input, missing required fields, or malformed JSON payload
401 Unauthorized: missing or invalid authentication token or API key
403 Forbidden: authenticated caller lacks required permissions for this resource
404 Not Found: requested resource ID does not exist
409 Conflict: duplicate write or version conflict, retry with a unique idempotency key
422 Unprocessable Entity: syntactically valid request failed semantic business validation
429 Too Many Requests: rate limit quota exceeded, client should honor Retry-After header
500 Internal Error: unexpected server failure, retry safely with an idempotency key
503 Service Unavailable: downstream dependency is unavailable or overloaded, retry with exponential backoff`;

export const COMMON_API_ERRORS_AUTH = `422 Unprocessable Entity: password does not meet security requirements or MFA verification is required
423 Locked: account temporarily locked after repeated failed login attempts`;

export const COMMON_API_ERRORS_PAYMENT = `402 Payment Required: account balance or payment method has insufficient funds
502 Bad Gateway: payment gateway provider timeout, poll transaction status endpoint`;

export const COMMON_API_ERRORS_REALTIME = `440 Login Timeout: WebSocket connection session expired, client reconnect is required`;

export const COMMON_API_ERRORS_QUEUE = `202 Accepted: asynchronous job queued successfully, poll GET /jobs/{id} for completion status
408 Request Timeout: background job is still executing, continue polling status endpoint`;

export const COMMON_API_ERRORS_SEARCH = `504 Gateway Timeout: search index shard responded slowly, narrow query parameters or retry`;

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
