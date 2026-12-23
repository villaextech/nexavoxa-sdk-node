/**
 * Every error this library throws once a request is under way is a {@link NexaVoxaError}.
 * (Invalid arguments throw a standard `TypeError` or `RangeError` before anything is sent, and a
 * file that cannot be read for an upload throws the platform's own error.)
 *
 * An error the API answered with is an {@link APIError}, or one of its subclasses chosen by the
 * HTTP status. Branch on `error.code` (stable, e.g. `insufficient_scope`), and quote
 * `error.requestId` to support. A request that never got an answer is an
 * {@link APIConnectionError} (or {@link APITimeoutError}). A success response the SDK cannot read
 * is an {@link APIResponseValidationError}.
 */

/** One problem with one field, as the API lists them in `error.errors`. */
export interface FieldError {
  /** Dotted path of the field at fault (`to`, `contacts.3.to`), or null for the whole request. */
  field: string | null;
  /** What is wrong there, for people. */
  message: string;
  /** `missing_variables` only: the placeholder with no value. */
  name?: string;
  /** `in_use` only: an agent that answers from the knowledge base. */
  agent_id?: number;
  [key: string]: unknown;
}

/** The body of every API error: `{"error": {...}, "detail": "..."}`. */
export interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
    status?: number;
    request_id?: string;
    errors?: FieldError[];
    [key: string]: unknown;
  };
  detail?: unknown;
  [key: string]: unknown;
}

export class NexaVoxaError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
  }
}

export interface APIErrorInit {
  status: number;
  body: unknown;
  headers: Headers;
  message?: string;
}

/** The API answered with an error status (4xx or 5xx). */
export class APIError extends NexaVoxaError {
  /** The HTTP status. */
  readonly status: number;
  /** The API's stable, machine-readable code, e.g. `not_found`. Null when the body had none. */
  readonly code: string | null;
  /** The request's id (from the body or the `X-Request-Id` header). Quote it to support. */
  readonly requestId: string | null;
  /** One entry per field at fault, when the API listed them. */
  readonly errors: FieldError[];
  /** The response body as received (parsed JSON when it was JSON, else the text). */
  readonly body: unknown;
  /** The response headers. */
  readonly headers: Headers;
  /**
   * The response's `Retry-After`, in seconds, or null without one. A {@link RateLimitError}
   * asking for a wait over 60 seconds is not retried by the client: wait this long yourself.
   */
  readonly retryAfter: number | null;

  constructor(init: APIErrorInit) {
    const detail = errorDetail(init.body);
    const requestId = stringOrNull(detail?.request_id) ?? init.headers.get("x-request-id");
    const code = stringOrNull(detail?.code);
    const suffix = requestId ? ` (request ${requestId})` : "";
    let message: string;
    if (typeof init.body === "string" && init.message === undefined) {
      // Not JSON: most likely a proxy's or load balancer's HTML page. A short plain-text excerpt.
      const excerpt = textExcerpt(init.body);
      message = `HTTP ${init.status}${excerpt ? `: ${excerpt}` : ""}${suffix}`;
    } else {
      const text =
        init.message ??
        stringOrNull(detail?.message) ??
        legacyDetail(init.body) ??
        `Request failed with status ${init.status}`;
      message = `${init.status}${code ? ` ${code}` : ""}: ${text}${suffix}`;
    }
    super(message);
    this.status = init.status;
    this.code = code;
    this.requestId = requestId;
    this.errors = Array.isArray(detail?.errors) ? (detail.errors as FieldError[]) : [];
    this.body = init.body;
    this.headers = init.headers;
    const retryAfterMs = parseRetryAfterMs(init.headers);
    this.retryAfter = retryAfterMs === null ? null : retryAfterMs / 1000;
  }

  /** The error's own message from the API, without the status, code and request id. */
  get apiMessage(): string | null {
    return stringOrNull(errorDetail(this.body)?.message) ?? legacyDetail(this.body);
  }

  /** @internal Builds the subclass that matches the status. */
  static from(init: APIErrorInit): APIError {
    const ErrorClass = errorClassFor(init.status);
    return new ErrorClass(init);
  }
}

/** 400: the request can't be used as sent (for example a `starting_after` that is not yours). */
export class BadRequestError extends APIError {}
/** 401: no API key, or it is wrong, revoked or expired. */
export class AuthenticationError extends APIError {}
/** 402: the balance that pays for this is empty (`insufficient_balance`). */
export class InsufficientBalanceError extends APIError {}
/** 403: the key lacks a scope (`insufficient_scope`) or the account may not do this. */
export class PermissionDeniedError extends APIError {}
/** 404: nothing with that id is yours. */
export class NotFoundError extends APIError {}
/**
 * 409: the object is not in a state that allows this (`conflict`, `call_not_live`,
 * `recipient_opted_out` and so on: see `code`), or an Idempotency-Key that was used before.
 * `idempotency_in_progress`: the first request with the key is still running (the client waits
 * and retries it). `idempotency_result_unknown`: the first request with the key failed or got
 * no answer, and may have taken effect, so it was not run again. The client never retries that
 * one: check whether it happened, and if it did not, send it again with a new key.
 */
export class ConflictError extends APIError {}
/** 422: a field is missing, has the wrong type or is out of range; see `errors`. */
export class UnprocessableEntityError extends APIError {}
/** 429: rate limited, or every call your account may run at once is in progress. */
export class RateLimitError extends APIError {}
/** 5xx: something failed on the API's side, or a provider it depends on did. */
export class InternalServerError extends APIError {}

/**
 * The API answered with success, but the SDK cannot read the response (it is not JSON, or a list
 * has no `data`): most likely something between you and the API answered instead of it.
 */
export class APIResponseValidationError extends NexaVoxaError {
  /** The HTTP status. */
  readonly status: number;
  /** The request's id, from the `X-Request-Id` header, when there was one. */
  readonly requestId: string | null;
  /** The response body as received. */
  readonly body: unknown;
  /** The response headers. */
  readonly headers: Headers;

  constructor(init: { status: number; body: unknown; headers: Headers; message: string }) {
    const requestId = init.headers.get("x-request-id");
    const excerpt = typeof init.body === "string" ? textExcerpt(init.body) : "";
    super(
      `HTTP ${init.status}: ${init.message}${excerpt ? ` Got: ${excerpt}` : ""}` +
        (requestId ? ` (request ${requestId})` : ""),
    );
    this.status = init.status;
    this.requestId = requestId;
    this.body = init.body;
    this.headers = init.headers;
  }
}

/** The request never got an answer: DNS, TCP, TLS or a dropped connection. */
export class APIConnectionError extends NexaVoxaError {
  constructor(message = "Connection error.", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** The request got no answer within the timeout. */
export class APITimeoutError extends APIConnectionError {
  constructor(message = "Request timed out.", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** The request was cancelled through the `signal` you passed. */
export class APIUserAbortError extends NexaVoxaError {
  constructor(message = "Request was aborted.", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/** A webhook delivery's signature is missing, malformed, wrong or too old. */
export class WebhookVerificationError extends NexaVoxaError {}

// Names on the prototypes, written out: a minifier in someone's bundle renames classes, and
// `error.name` should still say what the error is.
const NAMED: Array<[{ prototype: Error }, string]> = [
  [NexaVoxaError, "NexaVoxaError"],
  [APIError, "APIError"],
  [BadRequestError, "BadRequestError"],
  [AuthenticationError, "AuthenticationError"],
  [InsufficientBalanceError, "InsufficientBalanceError"],
  [PermissionDeniedError, "PermissionDeniedError"],
  [NotFoundError, "NotFoundError"],
  [ConflictError, "ConflictError"],
  [UnprocessableEntityError, "UnprocessableEntityError"],
  [RateLimitError, "RateLimitError"],
  [InternalServerError, "InternalServerError"],
  [APIResponseValidationError, "APIResponseValidationError"],
  [APIConnectionError, "APIConnectionError"],
  [APITimeoutError, "APITimeoutError"],
  [APIUserAbortError, "APIUserAbortError"],
  [WebhookVerificationError, "WebhookVerificationError"],
];
for (const [ErrorClass, name] of NAMED) {
  Object.defineProperty(ErrorClass.prototype, "name", {
    value: name,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function errorClassFor(status: number): typeof APIError {
  switch (status) {
    case 400:
      return BadRequestError;
    case 401:
      return AuthenticationError;
    case 402:
      return InsufficientBalanceError;
    case 403:
      return PermissionDeniedError;
    case 404:
      return NotFoundError;
    case 409:
      return ConflictError;
    case 422:
      return UnprocessableEntityError;
    case 429:
      return RateLimitError;
    default:
      return status >= 500 ? InternalServerError : APIError;
  }
}

function errorDetail(body: unknown): NonNullable<ErrorBody["error"]> | null {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const inner = (body as ErrorBody).error;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) return inner;
  }
  return null;
}

function legacyDetail(body: unknown): string | null {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const detail = (body as ErrorBody).detail;
    if (typeof detail === "string" && detail) return detail;
  }
  return null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

const EXCERPT_LENGTH = 200;

/** At most 200 characters of a text or HTML body, with the markup taken out. */
export function textExcerpt(text: string): string {
  const plain = text
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > EXCERPT_LENGTH ? plain.slice(0, EXCERPT_LENGTH) : plain;
}

/**
 * `Retry-After` in milliseconds (whole or decimal seconds, or an HTTP date), or null when it is
 * absent or unreadable. Not capped: the client decides what to do with a long one.
 */
export function parseRetryAfterMs(headers: Headers): number | null {
  const value = headers.get("retry-after")?.trim();
  if (!value) return null;
  let ms: number;
  if (/^[0-9]+(\.[0-9]+)?$/.test(value)) {
    ms = Number(value) * 1000;
  } else {
    const at = Date.parse(value);
    if (Number.isNaN(at)) return null;
    ms = at - Date.now();
  }
  if (!Number.isFinite(ms)) return null;
  return Math.max(ms, 0);
}
