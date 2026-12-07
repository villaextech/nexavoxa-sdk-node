/**
 * Every SDK method, against a mocked fetch: the HTTP method, the path (ids percent-encoded),
 * the query, the body, and the headers (auth, user agent, and an Idempotency-Key exactly where
 * the spec lists one).
 */
import { describe, expect, it } from "vitest";
import { OPERATIONS, VERSION, type NexaVoxa, type OperationName } from "../../src/index";
import {
  bodyJSON,
  jsonResponse,
  makeClient,
  TEST_KEY,
  UUID_V4,
  type Recorded,
} from "./helpers";

interface Case {
  op: OperationName;
  call: (client: NexaVoxa) => PromiseLike<unknown>;
  /** The exact path, as sent (percent-encoding included). */
  path: string;
  /** The exact query string, as sent (without `?`). */
  search?: string;
  /** The JSON body. Absent: no body is sent. */
  body?: unknown;
  /** What the mocked API answers with. Default: 200 with `{ ok: true }`. */
  status?: number;
  check?: (request: Recorded, result: unknown) => void;
}

const AGENT = { id: 42, object: "agent", name: "Front desk" };

const CASES: Case[] = [
  // Agents
  {
    op: "agents.create",
    call: (c) => c.agents.create({ template_id: 2, name: "Front desk" }),
    path: "/v1/agents",
    body: { template_id: 2, name: "Front desk" },
  },
  {
    op: "agents.list",
    call: (c) => c.agents.list({ limit: 5, starting_after: 40 }),
    path: "/v1/agents",
    search: "limit=5&starting_after=40",
  },
  { op: "agents.templates", call: (c) => c.agents.templates(), path: "/v1/agents/templates" },
  { op: "agents.options", call: (c) => c.agents.options(), path: "/v1/agents/options" },
  { op: "agents.get", call: (c) => c.agents.get(42), path: "/v1/agents/42" },
  {
    op: "agents.update",
    call: (c) => c.agents.update(42, { name: "Night desk", llm: { temperature: 0.3 } }),
    path: "/v1/agents/42",
    body: { name: "Night desk", llm: { temperature: 0.3 } },
  },
  { op: "agents.delete", call: (c) => c.agents.delete(42), path: "/v1/agents/42", status: 204 },
  {
    op: "agents.webKeys.create",
    call: (c) =>
      c.agents.webKeys.create(42, {
        allowed_origins: ["https://www.example.com"],
        daily_call_limit: 50,
      }),
    path: "/v1/agents/42/web-keys",
    body: { allowed_origins: ["https://www.example.com"], daily_call_limit: 50 },
  },
  {
    op: "agents.webKeys.list",
    call: (c) => c.agents.webKeys.list(42),
    path: "/v1/agents/42/web-keys",
  },
  {
    op: "agents.webKeys.update",
    call: (c) => c.agents.webKeys.update(42, 17, { enabled: false }),
    path: "/v1/agents/42/web-keys/17",
    body: { enabled: false },
  },
  {
    op: "agents.webKeys.delete",
    call: (c) => c.agents.webKeys.delete(42, 17),
    path: "/v1/agents/42/web-keys/17",
    status: 204,
  },

  // Calls
  {
    op: "calls.create",
    call: (c) =>
      c.calls.create({
        agent_id: 42,
        to: "+14155550100",
        variables: { appointment_time: "Tuesday at 3pm" },
        metadata: { crm_id: "lead_123" },
      }),
    path: "/v1/calls",
    body: {
      agent_id: 42,
      to: "+14155550100",
      variables: { appointment_time: "Tuesday at 3pm" },
      metadata: { crm_id: "lead_123" },
    },
    status: 202,
  },
  {
    op: "calls.list",
    call: (c) =>
      c.calls.list({
        limit: 50,
        agent_id: 42,
        direction: "outbound",
        status: "completed",
        outcome: "booked",
        created_after: new Date("2026-12-01T09:00:00Z"),
        created_before: "2026-12-02T00:00:00Z",
        to: "+14155550100",
        starting_after: null,
      }),
    path: "/v1/calls",
    search:
      "limit=50&agent_id=42&direction=outbound&status=completed&outcome=booked" +
      "&created_after=2026-12-01T09%3A00%3A00.000Z&created_before=2026-12-02T00%3A00%3A00Z" +
      "&to=%2B14155550100",
  },
  {
    op: "calls.get",
    call: (c) => c.calls.get("call_8f3a1c2e/../x?y"),
    path: "/v1/calls/call_8f3a1c2e%2F..%2Fx%3Fy",
  },
  {
    op: "calls.erase",
    call: (c) => c.calls.erase("call_8f3a1c2e"),
    path: "/v1/calls/call_8f3a1c2e",
  },
  {
    op: "calls.recording",
    call: (c) => c.calls.recording("call_8f3a1c2e"),
    path: "/v1/calls/call_8f3a1c2e/recording",
  },
  {
    op: "calls.setOutcome",
    call: (c) => c.calls.setOutcome("call_8f3a1c2e", { outcome: "booked", detail: "Tuesday 3pm" }),
    path: "/v1/calls/call_8f3a1c2e/outcome",
    body: { outcome: "booked", detail: "Tuesday 3pm" },
  },
  {
    op: "calls.createWeb",
    call: (c) => c.calls.createWeb({ agent_id: 42, contact_name: "Maria" }),
    path: "/v1/calls/web",
    body: { agent_id: 42, contact_name: "Maria" },
    status: 201,
  },
  {
    op: "calls.createBrowser",
    call: (c) => c.calls.createBrowser({ public_key: "pk_example", metadata: { page: "home" } }),
    path: "/v1/calls/web/browser",
    body: { public_key: "pk_example", metadata: { page: "home" } },
    status: 201,
    check: (request) => {
      // A web page has no API key, and text/plain keeps the browser from a CORS preflight.
      expect(request.headers.get("authorization")).toBeNull();
      expect(request.headers.get("content-type")).toBe("text/plain;charset=UTF-8");
    },
  },

  // Campaigns
  {
    op: "campaigns.create",
    call: (c) =>
      c.campaigns.create({
        name: "Check-up reminders",
        agent_id: 42,
        contacts: [{ to: "+14155550100", name: "Maria Lopez" }],
      }),
    path: "/v1/campaigns",
    body: {
      name: "Check-up reminders",
      agent_id: 42,
      contacts: [{ to: "+14155550100", name: "Maria Lopez" }],
    },
    status: 201,
  },
  {
    op: "campaigns.list",
    call: (c) => c.campaigns.list({ limit: 10 }),
    path: "/v1/campaigns",
    search: "limit=10",
  },
  { op: "campaigns.get", call: (c) => c.campaigns.get(7), path: "/v1/campaigns/7" },
  {
    op: "campaigns.delete",
    call: (c) => c.campaigns.delete(7),
    path: "/v1/campaigns/7",
    status: 204,
  },
  { op: "campaigns.start", call: (c) => c.campaigns.start(7), path: "/v1/campaigns/7/start" },
  { op: "campaigns.pause", call: (c) => c.campaigns.pause(7), path: "/v1/campaigns/7/pause" },
  { op: "campaigns.resume", call: (c) => c.campaigns.resume(7), path: "/v1/campaigns/7/resume" },
  { op: "campaigns.cancel", call: (c) => c.campaigns.cancel(7), path: "/v1/campaigns/7/cancel" },
  {
    op: "campaigns.results",
    call: (c) => c.campaigns.results(7, { limit: 2, starting_after: "+14155550100" }),
    path: "/v1/campaigns/7/results",
    search: "limit=2&starting_after=%2B14155550100",
  },

  // Phone numbers
  { op: "phoneNumbers.list", call: (c) => c.phoneNumbers.list(), path: "/v1/phone-numbers" },
  {
    op: "phoneNumbers.register",
    call: (c) => c.phoneNumbers.register({ phone_number: "+14155550100", agent_id: 42 }),
    path: "/v1/phone-numbers",
    body: { phone_number: "+14155550100", agent_id: 42 },
    status: 201,
  },
  {
    op: "phoneNumbers.searchAvailable",
    call: (c) => c.phoneNumbers.searchAvailable({ country: "US", area_code: "415", limit: 5 }),
    path: "/v1/phone-numbers/available",
    search: "country=US&area_code=415&limit=5",
  },
  {
    op: "phoneNumbers.purchase",
    call: (c) => c.phoneNumbers.purchase({ phone_number: "+14155550100", label: "Main line" }),
    path: "/v1/phone-numbers/purchase",
    body: { phone_number: "+14155550100", label: "Main line" },
    status: 201,
  },
  {
    op: "phoneNumbers.assign",
    call: (c) => c.phoneNumbers.assign("+14155550100", { agent_id: 42 }),
    path: "/v1/phone-numbers/%2B14155550100/assign",
    body: { agent_id: 42 },
  },
  {
    op: "phoneNumbers.replyStatus",
    call: (c) => c.phoneNumbers.replyStatus({ numbers: ["+14155550100", "+14155550101"] }),
    path: "/v1/phone-numbers/replies",
    search: "numbers=%2B14155550100%2C%2B14155550101",
  },
  {
    op: "phoneNumbers.enableReplies",
    call: (c) => c.phoneNumbers.enableReplies("ST_9c2d4e6f8a1b"),
    path: "/v1/phone-numbers/ST_9c2d4e6f8a1b/enable-replies",
  },

  // Knowledge bases
  {
    op: "knowledgeBases.create",
    call: (c) => c.knowledgeBases.create({ name: "Clinic FAQ", text: "Open 9 to 5." }),
    path: "/v1/knowledge-bases",
    body: { name: "Clinic FAQ", text: "Open 9 to 5." },
    status: 201,
  },
  {
    op: "knowledgeBases.list",
    call: (c) => c.knowledgeBases.list({ limit: 3 }),
    path: "/v1/knowledge-bases",
    search: "limit=3",
  },
  {
    op: "knowledgeBases.get",
    call: (c) => c.knowledgeBases.get("4821_clinic_faq"),
    path: "/v1/knowledge-bases/4821_clinic_faq",
  },
  {
    op: "knowledgeBases.delete",
    call: (c) => c.knowledgeBases.delete("4821_clinic_faq"),
    path: "/v1/knowledge-bases/4821_clinic_faq",
    status: 204,
  },
  {
    op: "knowledgeBases.documents.list",
    call: (c) => c.knowledgeBases.documents.list("4821_clinic_faq", { limit: 2 }),
    path: "/v1/knowledge-bases/4821_clinic_faq/documents",
    search: "limit=2",
  },
  {
    op: "knowledgeBases.documents.add",
    call: (c) =>
      c.knowledgeBases.documents.add("4821_clinic_faq", { text: "Cleanings $90.", doc_id: "prices" }),
    path: "/v1/knowledge-bases/4821_clinic_faq/documents",
    body: { text: "Cleanings $90.", doc_id: "prices" },
    status: 201,
  },
  {
    op: "knowledgeBases.documents.upload",
    call: (c) =>
      c.knowledgeBases.documents.upload("4821_clinic_faq", {
        file: new TextEncoder().encode("Open 9 to 5."),
        filename: "hours.txt",
        title: "Hours",
        doc_id: "hours",
      }),
    path: "/v1/knowledge-bases/4821_clinic_faq/documents/upload",
    status: 202,
    check: (request) => {
      expect(request.body).toBeInstanceOf(Uint8Array);
      expect(request.headers.get("content-type")).toMatch(
        /^multipart\/form-data; boundary=NexaVoxaFormBoundary[0-9a-f]{32}$/,
      );
    },
  },
  {
    op: "knowledgeBases.documents.get",
    call: (c) => c.knowledgeBases.documents.get("4821_clinic_faq", "https://www.example.com/faq"),
    path: "/v1/knowledge-bases/4821_clinic_faq/documents/https%3A%2F%2Fwww.example.com%2Ffaq",
  },
  {
    op: "knowledgeBases.documents.delete",
    call: (c) => c.knowledgeBases.documents.delete("4821_clinic_faq", "prices"),
    path: "/v1/knowledge-bases/4821_clinic_faq/documents/prices",
    status: 204,
  },

  // Webhooks
  {
    op: "webhooks.endpoints.list",
    call: (c) => c.webhooks.endpoints.list(),
    path: "/v1/webhook-endpoints",
  },
  {
    op: "webhooks.endpoints.create",
    call: (c) =>
      c.webhooks.endpoints.create({ url: "https://example.com/hook", events: ["call.ended"] }),
    path: "/v1/webhook-endpoints",
    body: { url: "https://example.com/hook", events: ["call.ended"] },
    status: 201,
  },
  {
    op: "webhooks.endpoints.update",
    call: (c) => c.webhooks.endpoints.update("whep_5d2e", { enabled: false }),
    path: "/v1/webhook-endpoints/whep_5d2e",
    body: { enabled: false },
  },
  {
    op: "webhooks.endpoints.delete",
    call: (c) => c.webhooks.endpoints.delete("whep_5d2e"),
    path: "/v1/webhook-endpoints/whep_5d2e",
    status: 204,
  },
  {
    op: "webhooks.endpoints.rotateSecret",
    call: (c) => c.webhooks.endpoints.rotateSecret("whep_5d2e"),
    path: "/v1/webhook-endpoints/whep_5d2e/rotate-secret",
  },
  {
    op: "webhooks.endpoints.test",
    call: (c) => c.webhooks.endpoints.test("whep_5d2e", { event: "call.started" }),
    path: "/v1/webhook-endpoints/whep_5d2e/test",
    search: "event=call.started",
    status: 202,
  },
  {
    op: "webhooks.listEvents",
    call: (c) => c.webhooks.listEvents(),
    path: "/v1/webhook-endpoints/events",
  },
  {
    op: "webhooks.deliveries.list",
    call: (c) => c.webhooks.deliveries.list("whep_5d2e", { status: "failed", limit: 5 }),
    path: "/v1/webhook-endpoints/whep_5d2e/deliveries",
    search: "status=failed&limit=5",
  },
  {
    op: "webhooks.deliveries.retry",
    call: (c) => c.webhooks.deliveries.retry("whep_5d2e", "whd_7c1e"),
    path: "/v1/webhook-endpoints/whep_5d2e/deliveries/whd_7c1e/retry",
    status: 202,
  },

  // Billing
  { op: "billing.balance", call: (c) => c.billing.balance(), path: "/v1/billing/balance" },
  {
    op: "billing.usage",
    call: (c) =>
      c.billing.usage({ from: new Date("2026-11-01T00:00:00Z"), to: "2026-11-30", group_by: "agent" }),
    path: "/v1/billing/usage",
    search: "from=2026-11-01&to=2026-11-30&group_by=agent",
  },
  {
    op: "billing.createTopUpLink",
    call: (c) => c.billing.createTopUpLink({ amount_cents: 5000 }),
    path: "/v1/billing/top-up-links",
    body: { amount_cents: 5000 },
    status: 201,
  },
];

describe("every method", () => {
  it("has a test case, and each case is for a registered operation", () => {
    const tested = CASES.map((c) => c.op).sort();
    expect(tested).toEqual(Object.keys(OPERATIONS).sort());
    expect(new Set(tested).size).toBe(tested.length);
  });

  for (const testCase of CASES) {
    it(`${testCase.op} -> ${OPERATIONS[testCase.op].method} ${OPERATIONS[testCase.op].path}`, async () => {
      const status = testCase.status ?? 200;
      // Lists need a `data` array; other answers ignore the extra fields.
      const answer =
        status === 204 ? null : { ...AGENT, echoed: testCase.op, data: [AGENT], has_more: false };
      const { client, calls } = makeClient(() => jsonResponse(status, answer));
      const result = await testCase.call(client);
      const operation = OPERATIONS[testCase.op];

      expect(calls).toHaveLength(1);
      const request = calls[0]!;
      expect(request.method).toBe(operation.method);
      expect(request.url.origin).toBe("https://api.test.invalid");
      // The raw, still-encoded path and query.
      expect(request.url.pathname).toBe(testCase.path);
      expect(request.url.search.replace(/^\?/, "")).toBe(testCase.search ?? "");

      if (testCase.body === undefined) {
        if (testCase.op !== "knowledgeBases.documents.upload") {
          expect(request.body).toBeUndefined();
          expect(request.headers.get("content-type")).toBeNull();
        }
      } else {
        expect(bodyJSON(request)).toEqual(testCase.body);
      }

      // Auth on every operation but the browser call.
      if (operation.auth) {
        expect(request.headers.get("authorization")).toBe(`Bearer ${TEST_KEY}`);
      }
      expect(request.headers.get("user-agent")).toBe(`nexavoxa-node/${VERSION}`);
      expect(request.headers.get("accept")).toBe("application/json");

      // An Idempotency-Key exactly where the spec lists one.
      const key = request.headers.get("idempotency-key");
      if (operation.idempotent) expect(key).toMatch(UUID_V4);
      else expect(key).toBeNull();

      // The parsed body comes back (nothing for a 204).
      const data =
        result && typeof result === "object" && "data" in (result as object)
          ? (result as { data: unknown }).data
          : result;
      if (status === 204) expect(result).toBeUndefined();
      else expect(data).toBeDefined();
      testCase.check?.(request, result);
    });
  }
});

describe("request options", () => {
  it("sends the caller's own Idempotency-Key", async () => {
    const { client, calls } = makeClient(() => jsonResponse(202, { id: "call_1" }));
    await client.calls.create({ agent_id: 42, to: "+14155550100" }, { idempotencyKey: "order-981" });
    expect(calls[0]!.headers.get("idempotency-key")).toBe("order-981");
  });

  it("makes a new key for each new request", async () => {
    const { client, calls } = makeClient(() => jsonResponse(202, { id: "call_1" }));
    await client.calls.create({ agent_id: 42, to: "+14155550100" });
    await client.calls.create({ agent_id: 42, to: "+14155550100" });
    expect(calls[0]!.headers.get("idempotency-key")).not.toBe(
      calls[1]!.headers.get("idempotency-key"),
    );
  });

  it("refuses an Idempotency-Key on an operation that takes none", async () => {
    const { client, calls } = makeClient();
    await expect(client.calls.get("call_1", { idempotencyKey: "x" })).rejects.toThrow(
      /does not take an Idempotency-Key/,
    );
    expect(calls).toHaveLength(0);
  });

  it("adds and removes headers per request and per client", async () => {
    const { client, calls } = makeClient(undefined, {
      defaultHeaders: { "X-Partner": "acme", "User-Agent": "my-app/1.0" },
    });
    await client.agents.get(1, { headers: { "X-Trace": "t1", "x-partner": null } });
    const headers = calls[0]!.headers;
    expect(headers.get("x-trace")).toBe("t1");
    expect(headers.get("x-partner")).toBeNull();
    expect(headers.get("user-agent")).toBe("my-app/1.0");
  });

  it("refuses an empty id before sending anything (TypeError)", async () => {
    const { client, calls } = makeClient();
    await expect(client.agents.get("" as unknown as number)).rejects.toThrow(TypeError);
    await expect(client.agents.get(undefined as unknown as number)).rejects.toThrow(/agent_id/);
    expect(calls).toHaveLength(0);
  });

  it.each([" ", "\t \n"])("refuses a whitespace-only id %j before sending anything", async (id) => {
    const { client, calls } = makeClient(() => jsonResponse(204, null));
    await expect(client.calls.get(id)).rejects.toBeInstanceOf(TypeError);
    await expect(client.knowledgeBases.documents.delete("kb_1", id)).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it.each([".", ".."])(
    "refuses %j as an id: a URL would resolve it to another endpoint, encoded or not",
    async (id) => {
      const { client, calls } = makeClient(() => jsonResponse(204, null));
      await expect(client.knowledgeBases.documents.delete("kb_1", id)).rejects.toBeInstanceOf(TypeError);
      await expect(client.agents.webKeys.delete(42, id as unknown as number)).rejects.toBeInstanceOf(TypeError);
      await expect(client.calls.get(id)).rejects.toBeInstanceOf(TypeError);
      await expect(client.knowledgeBases.delete(id)).rejects.toBeInstanceOf(TypeError);
      expect(calls).toHaveLength(0);
    },
  );

  it("allows ids that merely contain dots", async () => {
    const { client, calls } = makeClient(() => jsonResponse(204, null));
    await client.knowledgeBases.documents.delete("kb_1", "...");
    await client.knowledgeBases.documents.delete("kb_1", "faq.v2");
    await client.knowledgeBases.documents.delete("kb_1", "../etc");
    expect(calls.map((c) => c.url.pathname)).toEqual([
      "/v1/knowledge-bases/kb_1/documents/...",
      "/v1/knowledge-bases/kb_1/documents/faq.v2",
      "/v1/knowledge-bases/kb_1/documents/..%2Fetc",
    ]);
  });

  it("withResponse() gives the raw response and request id", async () => {
    const { client } = makeClient(() =>
      jsonResponse(200, AGENT, { "x-request-id": "req_abc", "idempotent-replayed": "true" }),
    );
    const { data, response, requestId } = await client.agents.get(42).withResponse();
    expect(data).toMatchObject({ id: 42 });
    expect(requestId).toBe("req_abc");
    expect(response.headers.get("idempotent-replayed")).toBe("true");
  });

  it("keeps fields the SDK does not know about", async () => {
    const { client } = makeClient(() =>
      jsonResponse(200, { ...AGENT, brand_new_field: { nested: [1, 2] } }),
    );
    const agent = await client.agents.get(42);
    expect(agent.brand_new_field).toEqual({ nested: [1, 2] });
  });
});
