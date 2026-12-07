# NexaVoxa Node.js SDK

The official TypeScript and JavaScript library for the [NexaVoxa](https://nexavoxa.com) API:
voice agents that make and answer phone calls, browser calls, call campaigns, phone numbers,
knowledge bases, webhooks and billing. It covers every operation of the public REST API, with no
dependencies and ESM and CommonJS builds. It uses `fetch` and Web Crypto, so it runs in Node.js
18 or later, Bun, Deno and edge runtimes such as Cloudflare Workers.

- typed requests and responses;
- lists that page themselves (`for await`);
- automatic retries with backoff, honouring `Retry-After`;
- an `Idempotency-Key` on every write, reused on each retry. A write is retried only when the
  API refused it or never received it, or when a timed-out request can be replayed safely by its
  key; a server error on a write is raised, not retried. Bodies over 1 MiB (very large campaigns
  or uploads) are not covered by the key: see [Limits](#limits);
- typed errors carrying the HTTP status, error code and request id;
- webhook signature verification;
- sandbox keys (`nxa_test_...`): calls are simulated, so nobody is phoned and no call is charged.

The MCP endpoint (`POST /v1/mcp`) is for AI assistants and is not wrapped here; see the
[MCP guide](https://nexavoxa.com/help/integrations/platforms/mcp).

Documentation: the [API reference](https://nexavoxa.com/help/api-reference) and the
[API quickstart](https://nexavoxa.com/help/integrations/platforms/api-quickstart). For Python
there is [`nexavoxa` on PyPI](https://pypi.org/project/nexavoxa/), with the same behaviour.

## Install

```sh
npm install nexavoxa
```

## Quick start

Create an API key in the dashboard under Developers. A **sandbox** key (`nxa_test_...`) places
simulated calls: nobody is phoned and nothing is charged, so start with one. Live keys start with
`nxa_` and place real calls.

```ts
import NexaVoxa from "nexavoxa";

const client = new NexaVoxa({ apiKey: process.env.NEXAVOXA_API_KEY }); // nxa_test_...

const agents = await client.agents.list();
const agent = agents.data[0]!;

const call = await client.calls.create({
  agent_id: agent.id,
  to: "+14155550100",
  variables: { first_name: "Sam" },
});
console.log(call.id, call.status);

const done = await client.calls.get(call.id);
console.log(done.summary, done.transcript);
```

With no `apiKey` option the client reads `NEXAVOXA_API_KEY` from the environment.

CommonJS:

```js
const { NexaVoxa } = require("nexavoxa");
const client = new NexaVoxa();
```

## Resources

Request bodies and query parameters use the API's own field names (`agent_id`, `starting_after`).
Method names and client options are camelCase. Every method also takes a last
[`options`](#per-request-options) argument.

### Agents

```ts
const templates = await client.agents.templates();
const options = await client.agents.options(); // providers, models, voices, languages

const agent = await client.agents.create({
  template_id: templates.data[0]!.id,
  name: "Front desk",
});
// or from a description: { description: "Books cleanings for a dental clinic." }

await client.agents.update(agent.id, {
  welcome_message: "Hi, this is Bright Smile Dental. How can I help?",
  max_duration_secs: 600,
});
const one = await client.agents.get(agent.id);
for await (const a of client.agents.list()) console.log(a.id, a.name);
await client.agents.delete(agent.id);
```

Publishable keys (`pk_...`) let a web page start a browser call with one agent:

```ts
const key = await client.agents.webKeys.create(agent.id, {
  name: "Website",
  allowed_origins: ["https://www.example.com"],
  daily_call_limit: 200,
});
const keys = await client.agents.webKeys.list(agent.id);
await client.agents.webKeys.update(agent.id, key.id, { enabled: false });
await client.agents.webKeys.delete(agent.id, key.id);
```

### Calls

```ts
const call = await client.calls.create({
  agent_id: 42,
  to: "+14155550100",
  contact_name: "Sam Lee",
  variables: { appointment: "Tuesday 3pm" },
  metadata: { crm_id: "lead_981" }, // echoed back on the call and in webhooks
});

const full = await client.calls.get(call.id); // transcript, summary, captured data, cost

for await (const c of client.calls.list({
  status: "completed",
  created_after: new Date("2026-12-01"),
  to: "+14155550100",
})) {
  console.log(c.id, c.duration_secs, c.outcome?.value);
}

await client.calls.setOutcome(call.id, { outcome: "booked", detail: "Cleaning on Tuesday" });

const recording = await client.calls.recording(call.id); // a short-lived download URL
console.log(recording.url);

// Erase what was said (recording, transcript, summary, sentiment, and the webhook deliveries
// carrying the transcript), for a GDPR or CCPA deletion request. The call record and its cost
// stay. This does not hang up a call in progress.
await client.calls.erase(call.id);
```

Browser calls. From your server, with your API key, then hand `url` and `token` to the page,
which joins with [`livekit-client`](https://www.npmjs.com/package/livekit-client):

```ts
const web = await client.calls.createWeb({ agent_id: 42, metadata: { visitor: "v_123" } });
// send web.url and web.token to the browser
```

Or straight from a web page, with a publishable key and no API key:

```ts
const browserClient = new NexaVoxa({ apiKey: null });
const web = await browserClient.calls.createBrowser({ public_key: "pk_..." });
```

### Campaigns

```ts
const campaign = await client.campaigns.create({
  name: "December reminders",
  agent_id: 42, // the agent needs max_duration_secs set
  contacts: [
    { to: "+14155550100", name: "Sam Lee", variables: { appointment: "Tuesday 3pm" } },
    { to: "+14155550101", name: "Ana Ruiz" },
  ],
  max_concurrent_calls: 2,
});

await client.campaigns.start(campaign.id);
await client.campaigns.pause(campaign.id);
await client.campaigns.resume(campaign.id);
const progress = (await client.campaigns.get(campaign.id)).progress;

for await (const result of client.campaigns.results(campaign.id)) {
  console.log(result.to, result.status, result.outcome);
}

await client.campaigns.cancel(campaign.id);
for await (const c of client.campaigns.list()) console.log(c.name, c.status);
await client.campaigns.delete(campaign.id);
```

### Phone numbers

```ts
const numbers = await client.phoneNumbers.list();

// A number you already have with your SIP provider:
const registered = await client.phoneNumbers.register({
  phone_number: "+14155550102",
  name: "Main line",
  agent_id: 42,
});

// Or buy one on your connected carrier account:
const available = await client.phoneNumbers.searchAvailable({ country: "US", area_code: "415" });
const bought = await client.phoneNumbers.purchase({
  phone_number: available.data[0]!.phone_number,
  agent_id: 42,
});

await client.phoneNumbers.assign(registered.id, { agent_id: 43 });

// Text replies to your numbers:
const status = await client.phoneNumbers.replyStatus({ numbers: ["+14155550102"] });
await client.phoneNumbers.enableReplies(registered.id);
```

### Knowledge bases

```ts
const kb = await client.knowledgeBases.create({
  name: "Clinic FAQ",
  text: "We are open 9 to 5, Monday to Friday.",
  urls: ["https://www.example.com/faq"],
});

await client.knowledgeBases.documents.add(kb.id, { text: "We take most insurance plans." });
await client.knowledgeBases.documents.add(kb.id, { url: "https://www.example.com/prices" });
await client.knowledgeBases.documents.upload(kb.id, { file: "./price-list.pdf" });

for await (const doc of client.knowledgeBases.documents.list(kb.id)) {
  console.log(doc.id, doc.status);
}
// A web page's document id is its URL; it is percent-encoded for you.
const page = await client.knowledgeBases.documents.get(kb.id, "https://www.example.com/prices");
await client.knowledgeBases.documents.delete(kb.id, page.id);

await client.agents.update(42, { knowledge_base_id: kb.id });

const kbs = await client.knowledgeBases.list();
const one = await client.knowledgeBases.get(kb.id);
await client.knowledgeBases.delete(kb.id);
```

### Webhooks

```ts
const events = await client.webhooks.listEvents(); // every event name, and the "*" wildcard

const endpoint = await client.webhooks.endpoints.create({
  url: "https://www.example.com/nexavoxa-webhook",
  events: ["call.ended", "call.failed"],
});
// endpoint.secret (whsec_...) is returned only here (and by rotateSecret): store it.

await client.webhooks.endpoints.test(endpoint.id, { event: "call.ended" });
for await (const d of client.webhooks.deliveries.list(endpoint.id, { status: "failed" })) {
  await client.webhooks.deliveries.retry(endpoint.id, d.id);
}

const rotated = await client.webhooks.endpoints.rotateSecret(endpoint.id);
await client.webhooks.endpoints.update(endpoint.id, { enabled: false });
const endpoints = await client.webhooks.endpoints.list();
await client.webhooks.endpoints.delete(endpoint.id);
```

To check a delivery, see [Verifying webhooks](#verifying-webhooks).

### Billing

```ts
const balance = await client.billing.balance();
console.log(balance.balance_cents / 100, balance.currency);

const usage = await client.billing.usage({
  from: new Date("2026-12-01"),
  to: new Date("2026-12-31"),
  group_by: "agent",
});

// A card payment page for a person to open (a placeholder with a sandbox key):
const link = await client.billing.createTopUpLink({ amount_cents: 5000 });
console.log(link.url);
```

## Paging

Lists that page (`agents.list`, `calls.list`, `campaigns.list`, `campaigns.results`,
`knowledgeBases.list`, `knowledgeBases.documents.list`, `webhooks.deliveries.list`) return a
`PagePromise`:

```ts
// Await it for one page:
const page = await client.calls.list({ limit: 50 });
page.data; // up to 50 calls
page.hasMore; // whether there are more

if (page.hasNextPage()) {
  const next = await page.getNextPage();
}

// Or iterate it for every item of every page. Pages are fetched one at a time, as you go.
for await (const call of client.calls.list({ limit: 100 })) {
  console.log(call.id);
}

// Or page by page:
for await (const p of page.iterPages()) console.log(p.data.length);
```

The cursor is sent as `starting_after` for you. The other lists (`agents.templates`,
`agents.webKeys.list`, `phoneNumbers.list`, `phoneNumbers.searchAvailable`,
`webhooks.endpoints.list`, `webhooks.listEvents`) come back whole, with the same `Page` shape and
the full response in `page.body` (for example `page.body.events`).

## Errors

A response the API refuses throws an `APIError` subclass:

| Status | Class |
| --- | --- |
| 400 | `BadRequestError` |
| 401 | `AuthenticationError` |
| 402 | `InsufficientBalanceError` |
| 403 | `PermissionDeniedError` |
| 404 | `NotFoundError` |
| 409 | `ConflictError` |
| 422 | `UnprocessableEntityError` |
| 429 | `RateLimitError` |
| 5xx | `InternalServerError` |
| others | `APIError` |

```ts
import { APIError, InsufficientBalanceError, NotFoundError, UnprocessableEntityError } from "nexavoxa";

try {
  await client.calls.create({ agent_id: 42, to: "+14155550100" });
} catch (error) {
  if (error instanceof InsufficientBalanceError) {
    // top up, then try again
  } else if (error instanceof UnprocessableEntityError) {
    for (const field of error.errors) console.log(field.field, field.message);
  } else if (error instanceof APIError) {
    console.log(error.status, error.code, error.apiMessage, error.requestId);
  } else {
    throw error;
  }
}
```

Every `APIError` has `status`, `code` (such as `validation_error` or `insufficient_balance`),
`apiMessage`, `errors` (one entry per bad field, when the API lists them), `requestId` (quote it
when you contact support), `retryAfter` (the `Retry-After` header in seconds, or null), `headers`
and the raw `body`. When something other than the API answers (a proxy's HTML error page), the
message is `HTTP <status>` and a short plain-text excerpt; the whole page is in `body`.

Other errors:

- `APIConnectionError`: the request did not get an answer. `APITimeoutError` is a subclass of it.
- `APIUserAbortError`: your `signal` aborted the request.
- `APIResponseValidationError`: the API answered with success, but the response cannot be read
  (it is not JSON, or a list has no `data`). It has `status`, `requestId` and `body`.
- `WebhookVerificationError`: see [Verifying webhooks](#verifying-webhooks).

Every error raised once a request is under way extends `NexaVoxaError`. Invalid arguments and
unreadable files raise standard errors instead, before anything is sent: a `TypeError` or
`RangeError` for a bad argument (a blank `idempotencyKey`, an id of `..`, a timeout out of range),
and the platform's own error (such as `ENOENT`) for a file that cannot be read for an upload.

## Retries

A failed request is retried up to twice by default, with exponential backoff (0.5 s, 1 s, 2 s and
so on, up to 8 s, with jitter). What is retried depends on whether sending the request again could
do something twice.

**Reads and deletes** (GET and DELETE) are retried after a connection error, a timeout, or a 408,
429, 500, 502, 503 or 504. A retried DELETE whose first attempt worked but whose answer was lost
raises `NotFoundError`: the SDK does not turn that into a success, so treat a 404 from a delete you
retried as "already gone".

**Writes** (POST and PATCH) carry an Idempotency-Key, and are retried only when the API refused
them or never received them, or when a request that timed out can be safely replayed by its key:

- a 429 or 503 (the API sends these before acting), or a 409 `idempotency_in_progress` (the
  first attempt is still running);
- a connection that could not be opened, so nothing was sent;
- a timeout or a dropped connection, only when the body is at most 1 MiB: the API then answers the
  retry from the first attempt instead of running it again.

A 500, 502 or 504 on a write is raised, not retried: the API does not keep a failed answer against
the key, so a retry would run the write again. Check (for example with `calls.list`) before you
retry one yourself. `calls.createBrowser` has no Idempotency-Key, so it is retried only after a
429 or a connection that could not be opened.

When the API sends `Retry-After` (as it does on a 429), the client waits that long. A wait over 60
seconds is not waited: the error is raised at once, with `error.retryAfter` in seconds, for you to
schedule the retry.

```ts
const client = new NexaVoxa({ maxRetries: 4 }); // or 0 to turn retries off
await client.calls.get("call_abc", { maxRetries: 0 }); // per request
```

## Idempotency

Every POST and PATCH (except `calls.createBrowser`) is sent with an `Idempotency-Key` header. The
SDK makes a random one per call and reuses it for that call's retries. Pass your own (printable
ASCII, up to 255 characters) to make a write safe to repeat across process restarts, for example
the id of the job that places a call:

```ts
const { data, response } = await client.calls
  .create({ agent_id: 42, to: "+14155550100" }, { idempotencyKey: "reminder-job-981" })
  .withResponse();

response.headers.get("idempotent-replayed"); // "true" when this is the stored answer to an earlier request
```

The API keeps the first answer for 24 hours (per API key) and returns it to any request with the
same key and the same body. The same key with a different body is refused with a 422
`idempotency_key_reused`. Uploads sent with your own key are built byte for byte the same each
time, so they replay too. What the API does not keep: an answer of 5xx, 429, 401, 402 or 403 (the
same key then runs the request again), and anything for a body over 1 MiB (see
[Limits](#limits)).

## Limits

A request body over 1 MiB (1,048,576 bytes), such as a very large campaign or a big upload, is not
protected by the Idempotency-Key: the API runs every copy it receives. The client therefore does
not retry such a request after a timeout or a dropped connection (only after a 429, a 503 or a
connection that could not be opened). For a very large campaign, keep each request under 1 MiB
where you can (split the contacts over several campaigns), and before retrying one yourself, check
`campaigns.list()` for a campaign that was already created.

## Uploads

`knowledgeBases.documents.upload` takes a PDF with selectable text, a `.txt` or a `.md` file, up
to 10 MB. The file can be:

```ts
await client.knowledgeBases.documents.upload(kb.id, { file: "./faq.pdf" }); // a path (Node, Bun, Deno)
await client.knowledgeBases.documents.upload(kb.id, { file: input.files![0]! }); // a File or Blob, e.g. from <input type="file">
await client.knowledgeBases.documents.upload(kb.id, {
  file: new TextEncoder().encode("Open 9 to 5."), // bytes: Uint8Array, Buffer or ArrayBuffer
  filename: "hours.txt", // the extension tells the API the type
  title: "Opening hours",
  doc_id: "hours",
});
await client.knowledgeBases.documents.upload(kb.id, {
  file: fs.createReadStream("./faq.pdf"), // a Node stream, web ReadableStream or async iterable
});
```

The file is read into memory before it is sent (the API needs its length). A path needs a runtime
with a file system; elsewhere, pass a `Blob` or bytes. A path that cannot be read throws the
platform's own error (such as `ENOENT`), before anything is sent. A request over 1 MiB is not
protected by the Idempotency-Key (see [Limits](#limits)).

## Verifying webhooks

Each delivery is signed with your endpoint's secret in the `X-NexaVoxa-Signature` header.
`client.webhooks.verify` (or the standalone `verifyWebhook`) checks it and returns the event. It
needs the **raw** request body, exactly as received, not parsed JSON:

```ts
import express from "express";
import { verifyWebhook, WebhookVerificationError } from "nexavoxa";

const app = express();

app.post("/nexavoxa-webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook(
      req.body, // a Buffer, thanks to express.raw
      req.headers["x-nexavoxa-signature"],
      process.env.NEXAVOXA_WEBHOOK_SECRET!, // whsec_...
    );
    if (event.event === "call.ended") {
      console.log("call ended", event.data.id);
    }
    res.sendStatus(200);
  } catch (error) {
    if (error instanceof WebhookVerificationError) return res.sendStatus(400);
    throw error;
  }
});
```

In a Fetch-style handler (Next.js route handlers, Cloudflare Workers, Deno, Bun):

```ts
import { verifyWebhook } from "nexavoxa";

export async function POST(request: Request) {
  const event = await verifyWebhook(
    await request.text(),
    request.headers.get("x-nexavoxa-signature"),
    process.env.NEXAVOXA_WEBHOOK_SECRET!,
  );
  return new Response(null, { status: 200 });
}
```

A signature older (or newer) than 5 minutes is refused; change that with
`{ tolerance: seconds }` (a finite number, 0 or more). A malformed header (a timestamp that is not
digits, a `v1` that is not 64 lowercase hex characters, anything not ASCII) is a
`WebhookVerificationError` too. Deliveries are retried, and `event.id` stays the same across retries, so
use it to skip one you have handled. Verifying needs no API key and makes no request.

## Timeouts

Each attempt times out after 60 seconds by default and throws `APITimeoutError` (after any
retries; see [Retries](#retries) for when a timed-out write is retried):

```ts
const client = new NexaVoxa({ timeout: 20_000 }); // milliseconds
await client.knowledgeBases.documents.upload(kb.id, { file: "./big.pdf" }, { timeout: 120_000 });
```

`timeout: Infinity` means no timeout. Other values must be above 0 and at most 2147483647 ms
(about 24 days); anything else is a `RangeError`.

To cancel a request, pass an `AbortSignal`; the request's promise then rejects with
`APIUserAbortError`:

```ts
import { APIUserAbortError } from "nexavoxa";

const controller = new AbortController();
const pending = client.calls.list({}, { signal: controller.signal });
controller.abort();
try {
  await pending;
} catch (error) {
  if (!(error instanceof APIUserAbortError)) throw error;
}
```

## Configuration

```ts
const client = new NexaVoxa({
  apiKey: "nxa_test_...", // default: process.env.NEXAVOXA_API_KEY
  baseURL: "https://api.nexavoxa.com", // default: process.env.NEXAVOXA_BASE_URL, then this
  timeout: 60_000, // per attempt, in milliseconds
  maxRetries: 2,
  defaultHeaders: { "X-My-App": "reminders/1.4" }, // sent on every request
  fetch: myFetch, // a fetch of your own (a proxy, a test double)
});

client.isSandbox; // true for a sandbox key (nxa_test_...); live keys start with plain nxa_
```

The client keeps the key out of logs: `console.log(client)` and `JSON.stringify(client)` show it
masked (`nxa_test_****`). `client.apiKey` still returns it, if you need it.

### Per-request options

Every method takes an `options` argument last:

```ts
await client.calls.create(body, {
  idempotencyKey: "reminder-job-981", // POST and PATCH only
  timeout: 10_000,
  maxRetries: 0,
  headers: { "X-Trace-Id": "abc" }, // null removes a header
  signal: controller.signal,
});
```

### The HTTP response

Every call returns a promise with `.withResponse()`, which also gives you the HTTP `Response` and
the request id:

```ts
const { data, response, requestId } = await client.agents.get(42).withResponse();
response.status; // 200
response.headers.get("content-type");
```

### Browsers

Never put an API key in a web page: anyone could read it. The client refuses to start with an API
key in a browser, including a browser's Web Worker (not in Cloudflare Workers, Deno or other
server runtimes). To start calls from a page, use a publishable key with
`new NexaVoxa({ apiKey: null })` and `calls.createBrowser`. If you understand the risk (an
internal tool, say), pass `dangerouslyAllowBrowser: true`.

## Operations

Every public operation of the API and the method that calls it.

| Operation | Method |
| --- | --- |
| `POST /v1/agents` | `client.agents.create(body)` |
| `GET /v1/agents` | `client.agents.list(query?)` (pages) |
| `GET /v1/agents/templates` | `client.agents.templates()` |
| `GET /v1/agents/options` | `client.agents.options()` |
| `GET /v1/agents/{agent_id}` | `client.agents.get(agentId)` |
| `PATCH /v1/agents/{agent_id}` | `client.agents.update(agentId, body)` |
| `DELETE /v1/agents/{agent_id}` | `client.agents.delete(agentId)` |
| `POST /v1/agents/{agent_id}/web-keys` | `client.agents.webKeys.create(agentId, body)` |
| `GET /v1/agents/{agent_id}/web-keys` | `client.agents.webKeys.list(agentId)` |
| `PATCH /v1/agents/{agent_id}/web-keys/{key_id}` | `client.agents.webKeys.update(agentId, keyId, body)` |
| `DELETE /v1/agents/{agent_id}/web-keys/{key_id}` | `client.agents.webKeys.delete(agentId, keyId)` |
| `POST /v1/calls` | `client.calls.create(body)` |
| `GET /v1/calls` | `client.calls.list(query?)` (pages) |
| `GET /v1/calls/{call_id}` | `client.calls.get(callId)` |
| `DELETE /v1/calls/{call_id}` | `client.calls.erase(callId)` |
| `GET /v1/calls/{call_id}/recording` | `client.calls.recording(callId)` |
| `PATCH /v1/calls/{call_id}/outcome` | `client.calls.setOutcome(callId, body)` |
| `POST /v1/calls/web` | `client.calls.createWeb(body)` |
| `POST /v1/calls/web/browser` | `client.calls.createBrowser(body)` (publishable key, no API key) |
| `POST /v1/campaigns` | `client.campaigns.create(body)` |
| `GET /v1/campaigns` | `client.campaigns.list(query?)` (pages) |
| `GET /v1/campaigns/{campaign_id}` | `client.campaigns.get(campaignId)` |
| `DELETE /v1/campaigns/{campaign_id}` | `client.campaigns.delete(campaignId)` |
| `POST /v1/campaigns/{campaign_id}/start` | `client.campaigns.start(campaignId)` |
| `POST /v1/campaigns/{campaign_id}/pause` | `client.campaigns.pause(campaignId)` |
| `POST /v1/campaigns/{campaign_id}/resume` | `client.campaigns.resume(campaignId)` |
| `POST /v1/campaigns/{campaign_id}/cancel` | `client.campaigns.cancel(campaignId)` |
| `GET /v1/campaigns/{campaign_id}/results` | `client.campaigns.results(campaignId, query?)` (pages) |
| `GET /v1/phone-numbers` | `client.phoneNumbers.list()` |
| `POST /v1/phone-numbers` | `client.phoneNumbers.register(body)` |
| `GET /v1/phone-numbers/available` | `client.phoneNumbers.searchAvailable(query?)` |
| `POST /v1/phone-numbers/purchase` | `client.phoneNumbers.purchase(body)` |
| `POST /v1/phone-numbers/{number_id}/assign` | `client.phoneNumbers.assign(numberId, body)` |
| `GET /v1/phone-numbers/replies` | `client.phoneNumbers.replyStatus({ numbers })` |
| `POST /v1/phone-numbers/{number_id}/enable-replies` | `client.phoneNumbers.enableReplies(numberId)` |
| `POST /v1/knowledge-bases` | `client.knowledgeBases.create(body)` |
| `GET /v1/knowledge-bases` | `client.knowledgeBases.list(query?)` (pages) |
| `GET /v1/knowledge-bases/{kb_id}` | `client.knowledgeBases.get(kbId)` |
| `DELETE /v1/knowledge-bases/{kb_id}` | `client.knowledgeBases.delete(kbId)` |
| `GET /v1/knowledge-bases/{kb_id}/documents` | `client.knowledgeBases.documents.list(kbId, query?)` (pages) |
| `POST /v1/knowledge-bases/{kb_id}/documents` | `client.knowledgeBases.documents.add(kbId, body)` |
| `POST /v1/knowledge-bases/{kb_id}/documents/upload` | `client.knowledgeBases.documents.upload(kbId, { file })` |
| `GET /v1/knowledge-bases/{kb_id}/documents/{doc_id}` | `client.knowledgeBases.documents.get(kbId, docId)` |
| `DELETE /v1/knowledge-bases/{kb_id}/documents/{doc_id}` | `client.knowledgeBases.documents.delete(kbId, docId)` |
| `GET /v1/webhook-endpoints` | `client.webhooks.endpoints.list()` |
| `POST /v1/webhook-endpoints` | `client.webhooks.endpoints.create(body)` |
| `PATCH /v1/webhook-endpoints/{endpoint_id}` | `client.webhooks.endpoints.update(endpointId, body)` |
| `DELETE /v1/webhook-endpoints/{endpoint_id}` | `client.webhooks.endpoints.delete(endpointId)` |
| `POST /v1/webhook-endpoints/{endpoint_id}/rotate-secret` | `client.webhooks.endpoints.rotateSecret(endpointId)` |
| `POST /v1/webhook-endpoints/{endpoint_id}/test` | `client.webhooks.endpoints.test(endpointId, query?)` |
| `GET /v1/webhook-endpoints/events` | `client.webhooks.listEvents()` |
| `GET /v1/webhook-endpoints/{endpoint_id}/deliveries` | `client.webhooks.deliveries.list(endpointId, query?)` (pages) |
| `POST /v1/webhook-endpoints/{endpoint_id}/deliveries/{delivery_id}/retry` | `client.webhooks.deliveries.retry(endpointId, deliveryId)` |
| `GET /v1/billing/balance` | `client.billing.balance()` |
| `GET /v1/billing/usage` | `client.billing.usage(query?)` |
| `POST /v1/billing/top-up-links` | `client.billing.createTopUpLink(body)` |

Not in this SDK: `POST /v1/mcp`, for AI assistants (see the
[MCP guide](https://nexavoxa.com/help/integrations/platforms/mcp)).

## Types

Request and response types are exported by name:

```ts
import type { Agent, Call, CallCreateParams, Campaign, WebhookEvent } from "nexavoxa";
```

Request types are generated from the API's OpenAPI document. Response types list the fields the
API documents and allow more, so a field the API adds later is still there at run time.

## Versioning

This is version 0.1.0, the first release. It follows [semantic versioning](https://semver.org):
while the version is 0.x, a minor release (0.2.0) may change the SDK's interface, and patch
releases (0.1.1) only fix things. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT
