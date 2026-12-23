export {
  NexaVoxa,
  DEFAULT_BASE_URL,
  DEFAULT_MAX_RETRIES,
  DEFAULT_TIMEOUT_MS,
  MAX_IDEMPOTENT_BODY_BYTES,
  MAX_RETRY_AFTER_MS,
  type ClientOptions,
  type Fetch,
  type HeadersInit,
  type RequestOptions,
} from "./client";
export { APIPromise, type WithResponse } from "./core/api-promise";
export {
  APIConnectionError,
  APIError,
  APIResponseValidationError,
  APITimeoutError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InsufficientBalanceError,
  InternalServerError,
  NexaVoxaError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
  WebhookVerificationError,
  type ErrorBody,
  type FieldError,
} from "./core/errors";
export { Page, PagePromise, type PageBody } from "./core/pagination";
export { EventStream, EventStreamPromise } from "./core/streaming";
export { type Uploadable } from "./core/uploads";
export {
  DEFAULT_TOLERANCE_SECONDS,
  SIGNATURE_HEADER,
  verifyWebhook,
  type VerifyOptions,
  type WebhookPayload,
} from "./core/webhook-signature";
export { OPERATIONS, OUT_OF_SCOPE, type Operation, type OperationName } from "./operations";
export type { DocumentUploadParams } from "./resources/knowledge-bases";
export type * from "./types";
export { VERSION } from "./version";

import { NexaVoxa } from "./client";
export default NexaVoxa;
