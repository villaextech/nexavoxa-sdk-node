# Changelog

All notable changes to the `nexavoxa` npm package. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[semantic versioning](https://semver.org).

## 0.2.0 - 2026-12-23

Covers the whole live public API: 85 operations, 29 of them new. Nothing in 0.1.0 was renamed or
removed.

### Added

- Live call control: `calls.events(callId)` follows a running call as an async iterator of typed
  events (`EventStream`), ends after `call.ended`, and reconnects by itself with
  `Last-Event-ID` (pass `lastEventId` to carry on in a new stream). `calls.say`,
  `calls.transfer`, `calls.mute`, `calls.unmute` and `calls.end` control it and return a
  `CallAction`.
- Phone numbers: `get` (by id or by the number itself), `update`, `delete`, `unassign`, and the
  inbound config webhook: `rotateInboundConfigSecret` and `testInboundConfig`. `PhoneNumber` has
  the `inbound_config_url`, `inbound_config_last_error`, `inbound_config_last_error_at` and
  (once) `inbound_config_secret` fields.
- `sipTrunks`: `list`, `create`, `get` and `delete` the outbound trunks calls are placed from.
- `messages`: `send` a text, `list` (pages), `get`, and `optOutStatus` for a number.
- `contacts`: `create`, `list` (pages), `get`, `update` (sends only the fields you set) and
  `delete`.
- `conversations`: `list` (pages, with the API's opaque `next_starting_after` cursor), `get`
  one with a page of its items, `items` to walk all of them, `markRead` and `reply`.
- The `apiVersion` client and per-request option, sent as `X-NexaVoxa-Version`. Not set by
  default: the API then uses your API key's version.
- Types for the new requests and responses (`CallEvent`, `CallAction`, `SipTrunk`, `Message`,
  `Contact`, `Conversation`, `ConversationItem` and the rest), and `next_starting_after` on
  `ListResponse`.

### Changed

- A 409 `idempotency_result_unknown` (the API's answer to a key whose first request failed with
  a 500 or 502, or never answered) is never retried. It is a `ConflictError` with that `code`:
  check whether the action happened, and if it did not, send it again with a new key.
- A 504 `agent_timeout` from a live call command is retried with the same Idempotency-Key, as
  the API asks. Other 5xx answers to writes are still raised, not retried.
- An id that would turn a request into a different operation (such as
  `agents.get("templates")` or `messages.get("opt-out-status")`) is now a `TypeError` before
  anything is sent, instead of calling that other operation.
- `spec/openapi.json` and the generated request types follow the live API document.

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
