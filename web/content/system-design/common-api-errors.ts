const COMMON_ERRORS = `400 Bad Request
{
  "error": "invalid_request",
  "message": "Missing required field or malformed payload"
}

401 Unauthorized
{
  "error": "unauthorized",
  "message": "Missing or invalid authentication token"
}

403 Forbidden
{
  "error": "forbidden",
  "message": "Authenticated but not allowed to perform this action"
}

404 Not Found
{
  "error": "not_found",
  "message": "Requested resource does not exist"
}

409 Conflict
{
  "error": "conflict",
  "message": "Resource already exists or state conflict"
}

429 Too Many Requests
{
  "error": "rate_limited",
  "message": "Rate limit exceeded; retry after backoff"
}

500 Internal Server Error
{
  "error": "internal_error",
  "message": "Unexpected server failure"
}

503 Service Unavailable
{
  "error": "service_unavailable",
  "message": "Dependency unavailable or system overloaded"
}`;

/** Shared HTTP error catalog appended to API design sections. */
export function buildApiErrorsForProblem(_slug: string): string {
  return COMMON_ERRORS;
}
