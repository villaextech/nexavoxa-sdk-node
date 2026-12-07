/**
 * End-to-end tests against a running NexaVoxa API. Skipped unless these are set:
 *
 *   NEXAVOXA_E2E_BASE_URL       the API, e.g. http://localhost:8000
 *   NEXAVOXA_E2E_API_KEY        a SANDBOX key (nxa_test_...): nobody is called, nothing charged
 *   NEXAVOXA_E2E_LIVE_API_KEY   optional: a live key, used for read-only calls only
 *   NEXAVOXA_E2E_AGENT_ID       optional: the agent to use (default: your newest agent)
 *   NEXAVOXA_E2E_SKIP_PHONE_NUMBERS=1  skip routes that need a working carrier/SIP setup
 *
 * Everything created here is deleted again. A campaign is created as a draft and never started.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ConflictError,
  NexaVoxa,
  NotFoundError,
  Page,
  UnprocessableEntityError,
  type Agent,
  type Call,
} from "../../src/index";

const BASE = process.env.NEXAVOXA_E2E_BASE_URL;
const KEY = process.env.NEXAVOXA_E2E_API_KEY;
const LIVE_KEY = process.env.NEXAVOXA_E2E_LIVE_API_KEY;
const AGENT_ID = process.env.NEXAVOXA_E2E_AGENT_ID ? Number(process.env.NEXAVOXA_E2E_AGENT_ID) : undefined;
const SKIP_PHONE = process.env.NEXAVOXA_E2E_SKIP_PHONE_NUMBERS === "1";
const enabled = Boolean(BASE && KEY);

const TO = "+14155550100"; // a 555 number: fictional
const run = randomUUID().slice(0, 8);
// A local API can be slow (indexing a knowledge base embeds text), so give each test room.
const TIMEOUT = { timeout: 120_000 };

describe.skipIf(!enabled)("end to end (sandbox key)", TIMEOUT, () => {
  let client: NexaVoxa;
  let agent: Agent;
  const cleanups: Array<() => Promise<unknown>> = [];

  beforeAll(async () => {
    client = new NexaVoxa({ apiKey: KEY!, baseURL: BASE!, maxRetries: 2 });
    expect(client.isSandbox).toBe(true);
    if (AGENT_ID !== undefined) {
      agent = await client.agents.get(AGENT_ID);
    } else {
      const page = await client.agents.list({ limit: 1 });
      expect(page.data.length).toBeGreaterThan(0);
      agent = page.data[0]!;
    }
  }, 60_000);

  afterAll(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup().catch(() => undefined);
  }, 120_000);

  describe("agents", () => {
    it("lists agents (first page, and walking every page one at a time)", async () => {
      const page = await client.agents.list({ limit: 1 });
      expect(page).toBeInstanceOf(Page);
      expect(page.data[0]?.object).toBe("agent");
      const ids: number[] = [];
      for await (const a of client.agents.list({ limit: 1 })) {
        ids.push(a.id);
        if (ids.length >= 3) break;
      }
      expect(ids).toContain(agent.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("gets the agent", async () => {
      const got = await client.agents.get(agent.id);
      expect(got).toMatchObject({ id: agent.id, object: "agent" });
      expect(typeof got.created_at).toBe("string");
    });

    it("reads templates and options", async () => {
      const templates = await client.agents.templates();
      expect(Array.isArray(templates.data)).toBe(true);
      const options = await client.agents.options();
      expect(options.object).toBe("agent_options");
      expect(Object.keys(options.llm_providers).length).toBeGreaterThan(0);
    });

    it("creates an agent from a template, changes it, and deletes it", async (ctx) => {
      const templates = await client.agents.templates();
      const template = templates.data[0];
      if (!template) return ctx.skip();
      const created = await client.agents.create({
        template_id: template.id,
        name: `sdk-ts e2e ${run}`,
      });
      cleanups.push(() => client.agents.delete(created.id));
      expect(created).toMatchObject({ object: "agent", name: `sdk-ts e2e ${run}` });
      const updated = await client.agents.update(created.id, { max_duration_secs: 300 });
      expect(updated.max_duration_secs).toBe(300);
      await client.agents.delete(created.id);
      await expect(client.agents.get(created.id)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("makes, lists, changes and removes a publishable web key", async () => {
      const key = await client.agents.webKeys.create(agent.id, {
        name: `sdk-ts e2e ${run}`,
        allowed_origins: ["https://www.example.com"],
        daily_call_limit: 5,
      });
      cleanups.push(() => client.agents.webKeys.delete(agent.id, key.id));
      expect(key.public_key).toMatch(/^pk_/);
      const keys = await client.agents.webKeys.list(agent.id);
      expect(keys.data.map((k) => k.id)).toContain(key.id);
      const changed = await client.agents.webKeys.update(agent.id, key.id, { enabled: false });
      expect(changed.enabled).toBe(false);
      await client.agents.webKeys.delete(agent.id, key.id);
    });
  });

  describe("calls", () => {
    let call: Call;

    it("places a sandbox call and gets it", async () => {
      const { data, requestId, response } = await client.calls
        .create({ agent_id: agent.id, to: TO, metadata: { run } })
        .withResponse();
      call = data;
      expect(response.status).toBe(202);
      expect(requestId).toMatch(/\S/);
      expect(call).toMatchObject({ object: "call", agent_id: agent.id, to: TO });
      expect(call.id).toMatch(/^call_/);
      const got = await client.calls.get(call.id);
      expect(got.id).toBe(call.id);
      expect(got.metadata).toMatchObject({ run });
    });

    it("lists calls with filters (to with a +, agent, direction)", async () => {
      const page = await client.calls.list({
        agent_id: agent.id,
        to: TO,
        direction: "outbound",
        limit: 5,
      });
      expect(page.data.length).toBeGreaterThan(0);
      for (const c of page.data) {
        expect(c.to).toBe(TO);
        expect(c.agent_id).toBe(agent.id);
      }
      expect(page.data.map((c) => c.id)).toContain(call.id);
    });

    it("lists calls placed after a Date", async () => {
      const since = new Date(Date.now() - 10 * 60_000);
      const page = await client.calls.list({ created_after: since, limit: 100 });
      expect(page.data.map((c) => c.id)).toContain(call.id);
    });

    it("replays a write sent twice with the same Idempotency-Key", async () => {
      const idempotencyKey = `sdk-ts-e2e-${run}`;
      const body = { agent_id: agent.id, to: TO, metadata: { run, replay: true } };
      const first = await client.calls.create(body, { idempotencyKey }).withResponse();
      const second = await client.calls.create(body, { idempotencyKey }).withResponse();
      expect(second.data.id).toBe(first.data.id);
      expect(second.response.headers.get("idempotent-replayed")).toBe("true");
      // The same key with another body is refused.
      await expect(
        client.calls.create({ ...body, metadata: { other: true } }, { idempotencyKey }),
      ).rejects.toMatchObject({ status: 422, code: "idempotency_key_reused" });
    });

    it("sets the outcome", async (ctx) => {
      const current = await client.calls.get(call.id);
      if (current.status !== "completed") return ctx.skip();
      const updated = await client.calls.setOutcome(call.id, { outcome: "follow_up", detail: "e2e" });
      expect(updated.outcome).toMatchObject({ value: "follow_up" });
    });

    it("a sandbox call has no recording: NotFoundError", async () => {
      await expect(client.calls.recording(call.id)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("starts a sandbox browser call from the server (no token, nothing dialled)", async () => {
      const web = await client.calls.createWeb({ agent_id: agent.id, metadata: { run } });
      expect(web).toMatchObject({ object: "call", direction: "web", agent_id: agent.id });
    });

    it("erases what was said on the call (and keeps the record)", async () => {
      const erased = await client.calls.erase(call.id);
      expect(erased).toMatchObject({ id: call.id, erased: true });
      const after = await client.calls.get(call.id);
      expect(after.id).toBe(call.id);
    });

    it("a browser call with an unknown publishable key is a NotFoundError", async () => {
      const keyless = new NexaVoxa({ apiKey: null, baseURL: BASE! });
      await expect(
        keyless.calls.createBrowser({ public_key: `pk_unknown_${run}` }),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("webhooks", () => {
    it("lists events, creates, lists, tests, rotates, changes and deletes an endpoint", async () => {
      const events = await client.webhooks.listEvents();
      expect(events.data.map((e) => e.event)).toContain("call.ended");
      expect(events.body.wildcard).toBe("*");

      const endpoint = await client.webhooks.endpoints.create({
        url: "https://example.com/hook",
        events: ["call.ended"],
        description: `sdk-ts e2e ${run}`,
      });
      cleanups.push(() => client.webhooks.endpoints.delete(endpoint.id));
      expect(endpoint.secret).toMatch(/^whsec_/);

      const list = await client.webhooks.endpoints.list();
      expect(list.data.map((e) => e.id)).toContain(endpoint.id);
      expect(list.body.events).toContain("call.ended");

      const test = await client.webhooks.endpoints.test(endpoint.id, { event: "call.started" });
      expect(test).toMatchObject({ status: "pending", event: "call.started" });
      const deliveries = await client.webhooks.deliveries.list(endpoint.id, { limit: 5 });
      expect(deliveries.data.map((d) => d.id)).toContain(test.delivery_id);
      const retried = await client.webhooks.deliveries.retry(endpoint.id, test.delivery_id);
      expect(retried.id).toBe(test.delivery_id);

      const rotated = await client.webhooks.endpoints.rotateSecret(endpoint.id);
      expect(rotated.secret).toMatch(/^whsec_/);
      expect(rotated.secret).not.toBe(endpoint.secret);

      const paused = await client.webhooks.endpoints.update(endpoint.id, { enabled: false });
      expect(paused.active).toBe(false);

      await client.webhooks.endpoints.delete(endpoint.id);
      const after = await client.webhooks.endpoints.list();
      expect(after.data.map((e) => e.id)).not.toContain(endpoint.id);
    });
  });

  describe("knowledge bases", () => {
    it("creates one, uploads and adds documents, lists, gets and deletes them", async () => {
      const kb = await client.knowledgeBases.create({
        name: `sdk-ts e2e ${run}`,
        text: "Bright Smile Dental is open 9 to 5, Monday to Friday.",
      });
      cleanups.push(() => client.knowledgeBases.delete(kb.id));
      expect(kb.object).toBe("knowledge_base");

      const got = await client.knowledgeBases.get(kb.id);
      expect(got.id).toBe(kb.id);
      const all = await client.knowledgeBases.list({ limit: 100 });
      expect(all.data.map((k) => k.id)).toContain(kb.id);

      const uploadParams = {
        file: new TextEncoder().encode("Cleanings cost $90. Whitening costs $250."),
        filename: "prices.txt",
        title: "Prices",
        doc_id: `prices-${run}`,
      };
      const idempotencyKey = `sdk-ts-e2e-upload-${run}`;
      const uploaded = await client.knowledgeBases.documents
        .upload(kb.id, uploadParams, { idempotencyKey })
        .withResponse();
      expect(uploaded.data).toMatchObject({ id: `prices-${run}`, object: "kb_document" });
      // The same upload with the same key is the same request: the API replays the answer.
      const again = await client.knowledgeBases.documents
        .upload(kb.id, uploadParams, { idempotencyKey })
        .withResponse();
      expect(again.response.headers.get("idempotent-replayed")).toBe("true");
      expect(again.data.id).toBe(uploaded.data.id);

      const added = await client.knowledgeBases.documents.add(kb.id, {
        text: "We take most insurance plans.",
        doc_id: `insurance-${run}`,
      });
      expect(added.id).toBe(`insurance-${run}`);

      // A web page's id is its URL: slashes and colons in a path parameter.
      const url = `https://www.example.com/faq-${run}`;
      const page = await client.knowledgeBases.documents.add(kb.id, { url });
      expect(page.id).toBe(url);
      const pageDoc = await client.knowledgeBases.documents.get(kb.id, url);
      expect(pageDoc.url).toBe(url);

      const docs: string[] = [];
      for await (const d of client.knowledgeBases.documents.list(kb.id, { limit: 1 })) docs.push(d.id);
      expect(docs).toEqual(expect.arrayContaining([`prices-${run}`, `insurance-${run}`, url]));

      const one = await client.knowledgeBases.documents.get(kb.id, `prices-${run}`);
      expect(one.title).toBe("Prices");

      await client.knowledgeBases.documents.delete(kb.id, url);
      await client.knowledgeBases.documents.delete(kb.id, `prices-${run}`);
      await expect(
        client.knowledgeBases.documents.get(kb.id, `prices-${run}`),
      ).rejects.toBeInstanceOf(NotFoundError);

      await client.knowledgeBases.delete(kb.id);
      await expect(client.knowledgeBases.get(kb.id)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe("campaigns", () => {
    it("creates a draft (never started), reads it, and deletes it", async () => {
      const campaign = await client.campaigns.create({
        name: `sdk-ts e2e ${run}`,
        agent_id: agent.id,
        contacts: [{ to: TO, name: "Test Contact" }],
      });
      cleanups.push(() => client.campaigns.delete(campaign.id));
      expect(campaign).toMatchObject({ object: "campaign", status: "draft" });

      const got = await client.campaigns.get(campaign.id);
      expect(got.progress.total).toBe(1);
      const list = await client.campaigns.list({ limit: 100 });
      expect(list.data.map((c) => c.id)).toContain(campaign.id);
      const results = await client.campaigns.results(campaign.id);
      expect(results.data.map((r) => r.to)).toEqual([TO]);

      // A draft cannot be paused or resumed: the API says so, and nothing changes.
      await expect(client.campaigns.pause(campaign.id)).rejects.toBeInstanceOf(ConflictError);
      await expect(client.campaigns.resume(campaign.id)).rejects.toBeInstanceOf(ConflictError);

      await client.campaigns.delete(campaign.id);
      await expect(client.campaigns.get(campaign.id)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("reports every bad contact at once", async () => {
      await expect(
        client.campaigns.create({
          name: `sdk-ts e2e bad ${run}`,
          agent_id: agent.id,
          contacts: [{ to: "not a number" }, { to: TO }],
        }),
      ).rejects.toSatisfy((error: unknown) => {
        const e = error as UnprocessableEntityError;
        return e instanceof UnprocessableEntityError && e.errors.some((f) => f.field?.includes("contacts.0"));
      });
    });
  });

  describe("billing", () => {
    it("reads the balance and usage", async () => {
      const balance = await client.billing.balance();
      expect(balance).toMatchObject({ object: "balance", currency: "USD" });
      expect(typeof balance.balance_cents).toBe("number");
      const usage = await client.billing.usage({
        from: new Date(Date.now() - 7 * 86_400_000),
        to: new Date(),
        group_by: "agent",
      });
      expect(usage).toMatchObject({ object: "usage", group_by: "agent" });
    });

    it("makes a placeholder top-up link with a sandbox key", async () => {
      const link = await client.billing.createTopUpLink({ amount_cents: 500 });
      expect(link).toMatchObject({ object: "top_up_link", amount_cents: 500, sandbox: true });
    });
  });

  describe("phone numbers", () => {
    it("reads reply status for numbers", async () => {
      const status = await client.phoneNumbers.replyStatus({ numbers: [TO] });
      expect(typeof status.twilioConnected).toBe("boolean");
    });

    it.skipIf(SKIP_PHONE)("lists numbers", async () => {
      const numbers = await client.phoneNumbers.list();
      expect(Array.isArray(numbers.data)).toBe(true);
    });
  });

  describe("errors", () => {
    it("a made-up id is a NotFoundError with a request id", async () => {
      const error = await client.calls.get(`call_doesnotexist${run}`).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NotFoundError);
      const e = error as NotFoundError;
      expect(e.status).toBe(404);
      expect(e.code).toBe("not_found");
      expect(e.requestId).toMatch(/\S/);
      expect(e.headers.get("x-request-id")).toBe(e.requestId);
    });

    it("a missing field is a 422 validation_error listing the field", async () => {
      const error = await client.calls
        .create({ agent_id: agent.id } as unknown as Parameters<typeof client.calls.create>[0])
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnprocessableEntityError);
      const e = error as UnprocessableEntityError;
      expect(e.code).toBe("validation_error");
      expect(e.errors.map((f) => f.field)).toContain("to");
    });

    it("a bad number is a 422 validation_error", async () => {
      const error = await client.calls
        .create({ agent_id: agent.id, to: "12345" })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnprocessableEntityError);
      const e = error as UnprocessableEntityError;
      expect(e.code).toBe("validation_error");
      expect(e.apiMessage).toMatch(/\bto\b/);
    });

    it("a wrong key is an AuthenticationError", async () => {
      const bad = new NexaVoxa({ apiKey: "nxa_test_wrong", baseURL: BASE! });
      await expect(bad.agents.list()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    });
  });
});

describe.skipIf(!(enabled && LIVE_KEY))("end to end (live key, read-only)", TIMEOUT, () => {
  it("is not a sandbox key, and reads", async () => {
    const live = new NexaVoxa({ apiKey: LIVE_KEY!, baseURL: BASE! });
    expect(live.isSandbox).toBe(false);
    const agents = await live.agents.list({ limit: 1 });
    expect(agents.data.length).toBeGreaterThanOrEqual(0);
    const balance = await live.billing.balance();
    expect(balance.object).toBe("balance");
    const calls = await live.calls.list({ limit: 1 });
    expect(Array.isArray(calls.data)).toBe(true);
  });
});
