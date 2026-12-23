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
  /** A whole answer of the case's own (an event stream), instead of `status` and a JSON body. */
  respond?: () => Response;
  /** The `Accept` header sent. Default `application/json`. */
  accept?: string;
  check?: (request: Recorded, result: unknown) => void;
}

const AGENT = { id: 42, object: "agent", name: "Front desk" };

/** A call's event stream that ends with `call.ended`, as `GET /v1/calls/{call_id}/events` sends it. */
function callEventStream(): Response {
  const event = (id: string, name: string, data: object) =>
    `id: ${id}\nevent: ${name}\ndata: ${JSON.stringify({
      id,
      object: "event",
      event: name,
      call_id: "call_8f3a1c2e",
      created_at: "2026-12-02T15:00:12.480000+00:00",
      data,
    })}\n\n`;
  return new Response(
    event("1764687603000-2", "transcript", { role: "assistant", text: "Hi.", final: true }) +
      ": keep-alive\n\n" +
      event("1764687603000-3", "call.ended", { status: "completed", disconnect_reason: "user" }),
    { status: 200, headers: { "content-type": "text/event-stream", "x-request-id": "req_stream" } },
  );
}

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
  {
    op: "calls.events",
    call: async (c) => {
      const seen: string[] = [];
      for await (const e of c.calls.events("call_8f3a1c2e", { lastEventId: "1764687603000-1" })) {
        seen.push(`${e.event}:${e.id}`);
      }
      return seen;
    },
    path: "/v1/calls/call_8f3a1c2e/events",
    accept: "text/event-stream",
    respond: callEventStream,
    check: (request, result) => {
      expect(request.headers.get("last-event-id")).toBe("1764687603000-1");
      expect(result).toEqual(["transcript:1764687603000-2", "call.ended:1764687603000-3"]);
    },
  },
  {
    op: "calls.end",
    call: (c) => c.calls.end("call_8f3a1c2e"),
    path: "/v1/calls/call_8f3a1c2e/end",
  },
  {
    op: "calls.say",
    call: (c) =>
      c.calls.say("call_8f3a1c2e", {
        text: "We can also see you on Wednesday at 10am.",
        interrupt: true,
      }),
    path: "/v1/calls/call_8f3a1c2e/say",
    body: { text: "We can also see you on Wednesday at 10am.", interrupt: true },
  },
  {
    op: "calls.transfer",
    call: (c) =>
      c.calls.transfer("call_8f3a1c2e", {
        to: "+14155550199",
        message: "I'll put you through to billing now.",
      }),
    path: "/v1/calls/call_8f3a1c2e/transfer",
    body: { to: "+14155550199", message: "I'll put you through to billing now." },
  },
  {
    op: "calls.mute",
    call: (c) => c.calls.mute("call_8f3a1c2e", { target: "caller" }),
    path: "/v1/calls/call_8f3a1c2e/mute",
    body: { target: "caller" },
  },
  {
    op: "calls.unmute",
    call: (c) => c.calls.unmute("call_8f3a1c2e"),
    path: "/v1/calls/call_8f3a1c2e/unmute",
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
  {
    op: "phoneNumbers.get",
    call: (c) => c.phoneNumbers.get("+14155550100"),
    path: "/v1/phone-numbers/%2B14155550100",
  },
  {
    op: "phoneNumbers.update",
    call: (c) =>
      c.phoneNumbers.update("ST_9c2d4e6f8a1b", {
        name: "Main line",
        inbound_config_url: "https://api.example.com/nexavoxa/inbound",
      }),
    path: "/v1/phone-numbers/ST_9c2d4e6f8a1b",
    body: { name: "Main line", inbound_config_url: "https://api.example.com/nexavoxa/inbound" },
  },
  {
    op: "phoneNumbers.delete",
    call: (c) => c.phoneNumbers.delete("ST_9c2d4e6f8a1b"),
    path: "/v1/phone-numbers/ST_9c2d4e6f8a1b",
    status: 204,
  },
  {
    op: "phoneNumbers.unassign",
    call: (c) => c.phoneNumbers.unassign("+14155550100"),
    path: "/v1/phone-numbers/%2B14155550100/unassign",
  },
  {
    op: "phoneNumbers.rotateInboundConfigSecret",
    call: (c) => c.phoneNumbers.rotateInboundConfigSecret("ST_9c2d4e6f8a1b"),
    path: "/v1/phone-numbers/ST_9c2d4e6f8a1b/inbound-config/rotate-secret",
  },
  {
    op: "phoneNumbers.testInboundConfig",
    call: (c) => c.phoneNumbers.testInboundConfig("ST_9c2d4e6f8a1b", { from: "+14155550123" }),
    path: "/v1/phone-numbers/ST_9c2d4e6f8a1b/inbound-config/test",
    body: { from: "+14155550123" },
  },

  // SIP trunks
  { op: "sipTrunks.list", call: (c) => c.sipTrunks.list(), path: "/v1/sip-trunks" },
  {
    op: "sipTrunks.create",
    call: (c) =>
      c.sipTrunks.create({
        name: "Main line",
        address: "example.pstn.twilio.com",
        phone_number: "+14155550100",
        auth_username: "nexavoxa",
        auth_password: "EXAMPLE_not_a_real_password",
      }),
    path: "/v1/sip-trunks",
    body: {
      name: "Main line",
      address: "example.pstn.twilio.com",
      phone_number: "+14155550100",
      auth_username: "nexavoxa",
      auth_password: "EXAMPLE_not_a_real_password",
    },
    status: 201,
  },
  {
    op: "sipTrunks.get",
    call: (c) => c.sipTrunks.get("ST_a1b2c3d4e5f6"),
    path: "/v1/sip-trunks/ST_a1b2c3d4e5f6",
  },
  {
    op: "sipTrunks.delete",
    call: (c) => c.sipTrunks.delete("ST_a1b2c3d4e5f6"),
    path: "/v1/sip-trunks/ST_a1b2c3d4e5f6",
    status: 204,
  },

  // Messages
  {
    op: "messages.send",
    call: (c) => c.messages.send({ to: "+14155550123", body: "Your cleaning is on Tuesday." }),
    path: "/v1/messages",
    body: { to: "+14155550123", body: "Your cleaning is on Tuesday." },
    status: 201,
  },
  {
    op: "messages.list",
    call: (c) =>
      c.messages.list({
        limit: 2,
        starting_after: 8124,
        number: "+14155550123",
        direction: "inbound",
        status: "received",
        created_after: new Date("2026-12-01T09:00:00Z"),
        created_before: "2026-12-03T00:00:00Z",
      }),
    path: "/v1/messages",
    search:
      "limit=2&starting_after=8124&number=%2B14155550123&direction=inbound&status=received" +
      "&created_after=2026-12-01T09%3A00%3A00.000Z&created_before=2026-12-03T00%3A00%3A00Z",
  },
  { op: "messages.get", call: (c) => c.messages.get(8124), path: "/v1/messages/8124" },
  {
    op: "messages.optOutStatus",
    call: (c) => c.messages.optOutStatus({ number: "+14155550123" }),
    path: "/v1/messages/opt-out-status",
    search: "number=%2B14155550123",
  },

  // Contacts
  {
    op: "contacts.create",
    call: (c) =>
      c.contacts.create({ phone: "+14155550123", name: "Maria Lopez", tags: ["cleaning"] }),
    path: "/v1/contacts",
    body: { phone: "+14155550123", name: "Maria Lopez", tags: ["cleaning"] },
    status: 201,
  },
  {
    op: "contacts.list",
    call: (c) =>
      c.contacts.list({ limit: 10, search: "maria", status: "active", include_visitors: true }),
    path: "/v1/contacts",
    search: "limit=10&search=maria&status=active&include_visitors=true",
  },
  { op: "contacts.get", call: (c) => c.contacts.get(318), path: "/v1/contacts/318" },
  {
    op: "contacts.update",
    call: (c) => c.contacts.update(318, { status: "customer", notes: null }),
    path: "/v1/contacts/318",
    body: { status: "customer", notes: null },
  },
  {
    op: "contacts.delete",
    call: (c) => c.contacts.delete(318),
    path: "/v1/contacts/318",
    status: 204,
  },

  // Conversations
  {
    op: "conversations.list",
    call: (c) => c.conversations.list({ limit: 5, starting_after: "2026-12-02T15:14:20Z~318" }),
    path: "/v1/conversations",
    search: "limit=5&starting_after=2026-12-02T15%3A14%3A20Z%7E318",
  },
  {
    op: "conversations.get",
    call: (c) => c.conversations.get(318, { limit: 2 }),
    path: "/v1/conversations/318",
    search: "limit=2",
  },
  {
    op: "conversations.markRead",
    call: (c) => c.conversations.markRead(318, { up_to: "2026-12-02T15:14:20.118404Z" }),
    path: "/v1/conversations/318/read",
    body: { up_to: "2026-12-02T15:14:20.118404Z" },
  },
  {
    op: "conversations.reply",
    call: (c) => c.conversations.reply(318, { body: "See you on Tuesday.", channel: "sms" }),
    path: "/v1/conversations/318/reply",
    body: { body: "See you on Tuesday.", channel: "sms" },
    status: 201,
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
      const { client, calls } = makeClient(testCase.respond ?? (() => jsonResponse(status, answer)));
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
      expect(request.headers.get("accept")).toBe(testCase.accept ?? "application/json");
      // No API version unless you ask for one: the API key's own applies.
      expect(request.headers.get("x-nexavoxa-version")).toBeNull();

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

  it("sends X-NexaVoxa-Version when the client or the request names one", async () => {
    const { client, calls } = makeClient(undefined, { apiVersion: "2026-09-01" });
    expect(client.apiVersion).toBe("2026-09-01");
    await client.agents.get(1);
    await client.calls.say("call_1", { text: "Hi" }, { apiVersion: "2027-01-15" });
    await client.agents.get(1, { headers: { "X-NexaVoxa-Version": null } });
    expect(calls.map((c) => c.headers.get("x-nexavoxa-version"))).toEqual([
      "2026-09-01",
      "2027-01-15",
      null,
    ]);
  });

  it("refuses an apiVersion that is not a date before sending anything (TypeError)", async () => {
    expect(() => makeClient(undefined, { apiVersion: "latest" })).toThrow(TypeError);
    expect(makeClient(undefined, { apiVersion: null }).client.apiVersion).toBeNull();
    const { client, calls } = makeClient();
    await expect(client.agents.get(1, { apiVersion: "2026-9-1" })).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("keeps fields the SDK does not know about", async () => {
    const { client } = makeClient(() =>
      jsonResponse(200, { ...AGENT, brand_new_field: { nested: [1, 2] } }),
    );
    const agent = await client.agents.get(42);
    expect(agent.brand_new_field).toEqual({ nested: [1, 2] });
  });
});

describe("PATCH sends only the fields you set", () => {
  it("contacts.update: a field left out or undefined is not sent; null is (it clears)", async () => {
    const { client, calls } = makeClient(() => jsonResponse(200, { id: 318 }));
    await client.contacts.update(318, { name: undefined, email: null, tags: [] });
    expect(calls[0]!.body).toBe('{"email":null,"tags":[]}');
  });

  it("phoneNumbers.update: inbound_config_url null turns the webhook off; name stays out", async () => {
    const { client, calls } = makeClient(() => jsonResponse(200, { id: "ST_1" }));
    await client.phoneNumbers.update("ST_1", { name: undefined, inbound_config_url: null });
    expect(bodyJSON(calls[0]!)).toEqual({ inbound_config_url: null });
    expect(calls[0]!.headers.get("idempotency-key")).toMatch(UUID_V4);
  });
});

describe("optional bodies", () => {
  it.each([
    ["calls.mute", (c: NexaVoxa) => c.calls.mute("call_1"), "/v1/calls/call_1/mute"],
    ["calls.unmute", (c: NexaVoxa) => c.calls.unmute("call_1"), "/v1/calls/call_1/unmute"],
    [
      "phoneNumbers.testInboundConfig",
      (c: NexaVoxa) => c.phoneNumbers.testInboundConfig("ST_1"),
      "/v1/phone-numbers/ST_1/inbound-config/test",
    ],
    ["conversations.markRead", (c: NexaVoxa) => c.conversations.markRead(318), "/v1/conversations/318/read"],
  ])("%s without one sends no body (the API's defaults apply)", async (_name, call, path) => {
    const { client, calls } = makeClient(() => jsonResponse(200, { ok: true }));
    await call(client);
    expect(calls[0]!.url.pathname).toBe(path);
    expect(calls[0]!.body).toBeUndefined();
    expect(calls[0]!.headers.get("content-type")).toBeNull();
    expect(calls[0]!.headers.get("idempotency-key")).toMatch(UUID_V4);
  });

  it("testInboundConfig sends from: null (a caller who hides their number)", async () => {
    const { client, calls } = makeClient(() => jsonResponse(200, { ok: true }));
    await client.phoneNumbers.testInboundConfig("ST_1", { from: null });
    expect(calls[0]!.body).toBe('{"from":null}');
  });
});

describe("an id never turns into another operation's path", () => {
  it("messages.optOutStatus has its own path, and opt-out-status is not a message id", async () => {
    const { client, calls } = makeClient(() => jsonResponse(200, { object: "opt_out_status" }));
    await client.messages.optOutStatus({ number: "+14155550123" });
    expect(calls[0]!.url.pathname).toBe("/v1/messages/opt-out-status");
    await expect(
      client.messages.get("opt-out-status" as unknown as number),
    ).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["phoneNumbers.get", (c: NexaVoxa) => c.phoneNumbers.get("available")],
    ["phoneNumbers.get", (c: NexaVoxa) => c.phoneNumbers.get("replies")],
    ["agents.get", (c: NexaVoxa) => c.agents.get("templates" as unknown as number)],
    ["agents.get", (c: NexaVoxa) => c.agents.get("options" as unknown as number)],
  ])("%s refuses an id that names a fixed path (TypeError, nothing sent)", async (_name, call) => {
    const { client, calls } = makeClient();
    await expect(call(client)).rejects.toThrow(/another operation/);
    expect(calls).toHaveLength(0);
  });

  it("the same word is fine where no operation of that method has the path", async () => {
    const { client, calls } = makeClient(() => jsonResponse(200, { id: "x" }));
    // GET /v1/calls/web is not an operation (POST /v1/calls/web is), so "web" is a call id here.
    await client.calls.get("web");
    await client.phoneNumbers.unassign("available");
    expect(calls.map((c) => c.url.pathname)).toEqual([
      "/v1/calls/web",
      "/v1/phone-numbers/available/unassign",
    ]);
  });
});

describe("conversations.items", () => {
  it("is the conversations.get request, read as a list of the conversation's items", async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse(200, {
        id: 318,
        object: "conversation",
        contact: { id: 318, display_name: "Maria Lopez" },
        items: {
          object: "list",
          data: [{ object: "conversation_item", type: "note", note: { id: 1, body: "Hi" } }],
          has_more: false,
          next_starting_after: null,
        },
      }),
    );
    const page = await client.conversations.items(318, { limit: 50 });
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.url.pathname).toBe("/v1/conversations/318");
    expect(calls[0]!.url.search).toBe("?limit=50");
    expect(page.data.map((i) => i.type)).toEqual(["note"]);
    expect(page.body.contact.display_name).toBe("Maria Lopez");
    expect(page.hasMore).toBe(false);
  });
});
