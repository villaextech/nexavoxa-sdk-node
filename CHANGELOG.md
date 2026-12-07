# Changelog

All notable changes to the `nexavoxa` npm package. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[semantic versioning](https://semver.org).

## 0.1.0 - 2026-12-07

The first release.

### Added

- `NexaVoxa` client for every public API operation (56 operations): agents and their
  publishable web keys, calls (including browser calls), campaigns, phone numbers, knowledge
  bases and their documents, webhook endpoints, events and deliveries, and billing.
- TypeScript types for requests (generated from the API's OpenAPI document) and responses.
- ESM and CommonJS builds with type declarations. No runtime dependencies; runs on Node.js 18
  or later, and on runtimes with `fetch` and Web Crypto.
- Paging: await a list for one page, or `for await` it for every item.
- Typed errors by HTTP status, with the API's error `code`, field errors, request id and
  `retryAfter`; `APIResponseValidationError` for a success response that cannot be read.
- An `Idempotency-Key` on every write, and retries with exponential backoff that honour
  `Retry-After` (up to 60 seconds; a longer one is raised). Reads and deletes are retried after
  connection errors, timeouts, 408, 429, 500, 502, 503 and 504. Writes are retried only when the
  API refused them (429, 503, 409 `idempotency_in_progress`) or never received them, or after a
  timeout when the key protects them (bodies up to 1 MiB); a 5xx on a write is raised.
- Knowledge base file uploads from a path, `Blob`/`File`, bytes or a stream.
- `verifyWebhook` / `client.webhooks.verify` to check the `X-NexaVoxa-Signature` header.
- Per-request timeouts (`Infinity` for none), retries, headers, idempotency keys and abort
  signals.
- The API key is masked when the client is logged or serialised.
