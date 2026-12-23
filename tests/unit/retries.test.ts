/**
 * Retries with a fake clock: what is retried (the same policy as the Python SDK), how long the
 * client waits (Retry-After honoured up to 60 s, a longer one raised at once, else exponential
 * backoff), that retries are bounded, and that a retried write keeps its Idempotency-Key and
 * its exact bytes.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APIConnectionError,
  APITimeoutError,
  APIUserAbortError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  MAX_IDEMPOTENT_BODY_BYTES,
  NexaVoxa,
  RateLimitError,
} from "../../src/index";
import { shouldRetry } from "../../src/client";
import { randomUUID } from "../../src/core/runtime";
import { BASE, TEST_KEY, errorResponse, jsonResponse, makeClient, type Recorded } from "./helpers";

beforeAll(async () => {
  // Node 18 has no global `crypto`: the first Idempotency-Key loads node:crypto with a dynamic
  // import, which takes a turn of the real event loop. Load it now, so a write is sent within
  // one flush of the fake clock on every supported Node version, as the tests below expect.
  await randomUUID();
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  vi.spyOn(Math, "random").mockReturnValue(0); // no jitter: backoff is exact
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Settles `promise` without an unhandled rejection while the clock is advanced. */
function settle<T>(promise: PromiseLike<T>) {
  const out: { value?: T; error?: unknown; done: boolean } = { done: false };
  Promise.resolve(promise).then(
    (value) => Object.assign(out, { value, done: true }),
    (error: unknown) => Object.assign(out, { error, done: true }),
  );
  return out;
}

function sequence(...responses: Array<Response | (() => Response) | Error>) {
  return (_request: Recorded, index: number): Response => {
    const next = responses[Math.min(index, responses.length - 1)]!;
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next() : next.clone();
  };
}

/** What Node's fetch throws when the connection could not be opened: nothing was sent. */
function refused(): Error {
  const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
    code: "ECONNREFUSED",
  });
  return new TypeError("fetch failed", { cause });
}

/** What Node's fetch throws when the connection drops mid-request: it may have been received. */
function reset(): Error {
  const cause = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
  return new TypeError("fetch failed", { cause });
}

const CALL = { agent_id: 1, to: "+14155550100" };
/** A knowledge base body over 1 MiB: the API's Idempotency-Key does not protect it. */
const BIG_KB = { name: "Big", text: "x".repeat(MAX_IDEMPOTENT_BODY_BYTES + 10) };

describe("Retry-After", () => {
  it("waits the seconds a 429 asks for, then retries", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(429, "rate_limited", "Slow down.", {}, { "retry-after": "2" }),
        () => jsonResponse(200, { id: 42 }),
      ),
    );
    const result = settle(client.agents.get(42));
    await vi.advanceTimersByTimeAsync(1999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.runAllTimersAsync();
    expect(result.value).toMatchObject({ id: 42 });
  });

  it("reads an HTTP date", async () => {
    const at = new Date(Date.now() + 5000).toUTCString();
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(503, "unavailable", "Later.", {}, { "retry-after": at }),
        () => jsonResponse(200, { object: "balance" }),
      ),
    );
    const result = settle(client.billing.balance());
    await vi.advanceTimersByTimeAsync(4999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.runAllTimersAsync();
    expect(result.value).toMatchObject({ object: "balance" });
  });

  it("waits a Retry-After of exactly 60 seconds", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(429, "rate_limited", "Slow down.", {}, { "retry-after": "60" }),
        () => jsonResponse(200, { id: 42 }),
      ),
    );
    const result = settle(client.agents.get(42));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.runAllTimersAsync();
    expect(result.value).toMatchObject({ id: 42 });
  });

  it("raises a Retry-After over 60 seconds at once, carrying retryAfter", async () => {
    const { client, calls } = makeClient(() =>
      errorResponse(429, "rate_limited", "Slow down.", {}, { "retry-after": "120" }),
    );
    const result = settle(client.agents.get(42));
    await vi.advanceTimersByTimeAsync(0);
    expect(result.done).toBe(true);
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(RateLimitError);
    expect((result.error as RateLimitError).retryAfter).toBe(120);
  });

  it("raises a long Retry-After on a write too, without waiting", async () => {
    const { client, calls } = makeClient(() =>
      errorResponse(503, "unavailable", "Down for maintenance.", {}, { "retry-after": "3600" }),
    );
    const result = settle(client.calls.create(CALL));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(InternalServerError);
    expect((result.error as InternalServerError).retryAfter).toBe(3600);
  });

  it("falls back to backoff when Retry-After is unreadable", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(429, "rate_limited", "x", {}, { "retry-after": "soon" }),
        () => jsonResponse(200, { id: 42 }),
      ),
    );
    settle(client.agents.get(42));
    await vi.advanceTimersByTimeAsync(499);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
  });
});

describe("bounded retries", () => {
  it("gives up after maxRetries (2 by default): 3 attempts, then RateLimitError", async () => {
    const { client, calls } = makeClient(() =>
      errorResponse(429, "rate_limited", "Slow down.", {}, { "retry-after": "1" }),
    );
    const result = settle(client.agents.list());
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(3);
    expect(result.error).toBeInstanceOf(RateLimitError);
    expect((result.error as RateLimitError).code).toBe("rate_limited");
    expect((result.error as RateLimitError).retryAfter).toBe(1);
  });

  it("does not retry a 429 concurrency_limit forever either", async () => {
    const { client, calls } = makeClient(() =>
      errorResponse(429, "concurrency_limit", "Busy.", {}, { "retry-after": "30" }),
    );
    const result = settle(client.calls.create(CALL, { maxRetries: 1 }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect((result.error as RateLimitError).code).toBe("concurrency_limit");
  });

  it("maxRetries: 0 sends once", async () => {
    const { client, calls } = makeClient(() => errorResponse(500, "internal_error"), {
      maxRetries: 0,
    });
    const result = settle(client.agents.get(1));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(InternalServerError);
  });

  it("backs off exponentially: 0.5 s, then 1 s", async () => {
    const { client, calls } = makeClient(() => errorResponse(502, "upstream_error"));
    const result = settle(client.agents.get(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
    await vi.runAllTimersAsync();
    expect(result.error).toBeInstanceOf(InternalServerError);
  });

  it("jitters the backoff down by at most a quarter", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    const { client, calls } = makeClient(
      sequence(() => errorResponse(500, "internal_error"), () => jsonResponse(200, {})),
    );
    settle(client.agents.get(1));
    await vi.advanceTimersByTimeAsync(374);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(calls).toHaveLength(2);
  });
});

describe("GET and DELETE", () => {
  it("retry 408, 429, 500, 502, 503 and 504", async () => {
    for (const status of [408, 429, 500, 502, 503, 504]) {
      const { client, calls } = makeClient(
        sequence(() => errorResponse(status, "x"), () => jsonResponse(200, { ok: 1 })),
      );
      const result = settle(client.agents.get(1));
      await vi.runAllTimersAsync();
      expect(calls, String(status)).toHaveLength(2);
      expect(result.value).toEqual({ ok: 1 });
    }
  });

  it("do not retry other 5xx (501, 505) or 4xx", async () => {
    for (const status of [400, 401, 403, 404, 409, 422, 501, 505]) {
      const { client, calls } = makeClient(() => errorResponse(status, "x"));
      settle(client.agents.get(1));
      await vi.runAllTimersAsync();
      expect(calls, String(status)).toHaveLength(1);
    }
  });

  it("retry a dropped connection and a refused one", async () => {
    for (const failure of [reset(), refused(), new TypeError("fetch failed")]) {
      const { client, calls } = makeClient(sequence(failure, () => jsonResponse(200, { id: 1 })));
      const result = settle(client.agents.get(1));
      await vi.runAllTimersAsync();
      expect(calls).toHaveLength(2);
      expect(result.value).toEqual({ id: 1 });
    }
  });

  it("DELETE is retried like GET (a 502, then the answer)", async () => {
    const { client, calls } = makeClient(
      sequence(() => errorResponse(502, "upstream_error"), () => jsonResponse(204, null)),
    );
    const result = settle(client.agents.delete(1));
    await vi.runAllTimersAsync();
    expect(calls.map((c) => c.method)).toEqual(["DELETE", "DELETE"]);
    expect(result.done && result.error === undefined).toBe(true);
  });

  it("a retried DELETE whose first answer was lost can raise NotFound: it is not made a success", async () => {
    const { client, calls } = makeClient(
      sequence(reset(), () => errorResponse(404, "not_found", "No agent 1.")),
    );
    const result = settle(client.agents.delete(1));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.error).toMatchObject({ status: 404, code: "not_found" });
  });

  it("gives up on a connection that keeps failing: APIConnectionError", async () => {
    const { client, calls } = makeClient(() => {
      throw new TypeError("fetch failed");
    });
    const result = settle(client.agents.get(1));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(3);
    expect(result.error).toBeInstanceOf(APIConnectionError);
    expect(result.error).not.toBeInstanceOf(APITimeoutError);
  });
});

describe("writes (POST and PATCH)", () => {
  it.each([500, 502, 504])("a %i is raised, not retried: one request", async (status) => {
    const { client, calls } = makeClient(() => errorResponse(status, "internal_error"));
    const result = settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(InternalServerError);
  });

  it("a 500 on a PATCH is not retried either", async () => {
    const { client, calls } = makeClient(() => errorResponse(500, "internal_error"));
    settle(client.agents.update(1, { name: "x" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
  });

  it.each([
    [400, "bad_request"],
    [401, "unauthorized"],
    [402, "insufficient_balance"],
    [403, "insufficient_scope"],
    [404, "not_found"],
    [408, "request_timeout"],
    [409, "conflict"],
    [422, "validation_error"],
  ])("a %i %s is not retried", async (status, code) => {
    const { client, calls } = makeClient(() => errorResponse(status, code));
    const result = settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toMatchObject({ status, code });
  });

  it.each([429, 503])("a %i (refused before acting) is retried, with the same key and bytes", async (status) => {
    const { client, calls } = makeClient(
      sequence(() => errorResponse(status, "x", "busy", {}, { "retry-after": "1" }), () =>
        jsonResponse(202, { id: "call_1" }),
      ),
    );
    const result = settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.value).toMatchObject({ id: "call_1" });
    expect(calls[1]!.headers.get("idempotency-key")).toBe(calls[0]!.headers.get("idempotency-key"));
    expect(calls[1]!.body).toEqual(calls[0]!.body);
  });

  it("409 idempotency_in_progress is retried, with the same Idempotency-Key and body", async () => {
    const { client, calls } = makeClient(
      sequence(
        () =>
          errorResponse(409, "idempotency_in_progress", "Still running.", {}, { "retry-after": "1" }),
        () => jsonResponse(202, { id: "call_1" }),
      ),
    );
    const result = settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.value).toMatchObject({ id: "call_1" });
    const keys = calls.map((c) => c.headers.get("idempotency-key"));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(calls[1]!.body).toEqual(calls[0]!.body);
  });

  it("a connection that could not be opened is retried (nothing was sent)", async () => {
    const { client, calls } = makeClient(sequence(refused(), () => jsonResponse(202, { id: "c" })));
    const result = settle(client.calls.create(CALL, { idempotencyKey: "k-1" }));
    await vi.runAllTimersAsync();
    expect(calls.map((c) => c.headers.get("idempotency-key"))).toEqual(["k-1", "k-1"]);
    expect(result.value).toMatchObject({ id: "c" });
  });

  it("every address refusing (an AggregateError) counts as not sent", async () => {
    const both = new TypeError("fetch failed", {
      cause: new AggregateError([
        Object.assign(new Error("connect ECONNREFUSED ::1:443"), { code: "ECONNREFUSED" }),
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), { code: "ECONNREFUSED" }),
      ]),
    });
    const { client, calls } = makeClient(sequence(both, () => jsonResponse(202, { id: "c" })));
    settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
  });

  it("a dropped connection on a keyed write of at most 1 MiB is retried, keeping the key", async () => {
    const { client, calls } = makeClient(sequence(reset(), () => jsonResponse(202, { id: "call_1" })));
    settle(client.calls.create(CALL, { idempotencyKey: "k-1" }));
    await vi.runAllTimersAsync();
    expect(calls.map((c) => c.headers.get("idempotency-key"))).toEqual(["k-1", "k-1"]);
    expect(calls[1]!.body).toEqual(calls[0]!.body);
  });

  it("a timeout on a keyed write of at most 1 MiB is retried with the same key", async () => {
    const seen: Array<{ key: string | null; body: unknown }> = [];
    const fetch = (_input: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        seen.push({ key: new Headers(init.headers as Record<string, string>).get("idempotency-key"), body: init.body });
        if (seen.length === 1) {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        } else {
          resolve(jsonResponse(202, { id: "call_1" }));
        }
      });
    const client = new NexaVoxa({ apiKey: TEST_KEY, baseURL: BASE, fetch, timeout: 1000 });
    const result = settle(client.calls.create(CALL));
    await vi.runAllTimersAsync();
    expect(seen).toHaveLength(2);
    expect(seen[0]!.key).toBeTruthy();
    expect(seen[1]!.key).toBe(seen[0]!.key);
    expect(seen[1]!.body).toBe(seen[0]!.body);
    expect(result.value).toMatchObject({ id: "call_1" });
  });

  it("a write whose Idempotency-Key header was removed is not retried after a timeout", async () => {
    const { client, calls } = makeClient(sequence(reset(), () => jsonResponse(202, { id: "c" })));
    const result = settle(client.calls.create(CALL, { headers: { "Idempotency-Key": null } }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("idempotency-key")).toBeNull();
    expect(result.error).toBeInstanceOf(APIConnectionError);
  });
});

describe("writes over 1 MiB (the Idempotency-Key does not protect them)", () => {
  it("a timeout is not retried", async () => {
    let attempts = 0;
    const fetch = (_input: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        attempts += 1;
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const client = new NexaVoxa({ apiKey: TEST_KEY, baseURL: BASE, fetch, timeout: 1000 });
    const result = settle(client.knowledgeBases.create(BIG_KB));
    await vi.runAllTimersAsync();
    expect(attempts).toBe(1);
    expect(result.error).toBeInstanceOf(APITimeoutError);
  });

  it("a dropped connection is not retried", async () => {
    const { client, calls } = makeClient(sequence(reset(), () => jsonResponse(201, { id: "kb" })));
    const result = settle(client.knowledgeBases.create(BIG_KB));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APIConnectionError);
  });

  it("an upload over 1 MiB is not retried after a dropped connection", async () => {
    const { client, calls } = makeClient(sequence(reset(), () => jsonResponse(202, { id: "d" })));
    const file = new Uint8Array(MAX_IDEMPOTENT_BODY_BYTES + 1).fill(120);
    const result = settle(client.knowledgeBases.documents.upload("kb", { file, filename: "big.txt" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APIConnectionError);
  });

  it.each([429, 503])("a %i is still retried", async (status) => {
    const { client, calls } = makeClient(
      sequence(() => errorResponse(status, "x", "busy", {}, { "retry-after": "1" }), () =>
        jsonResponse(201, { id: "kb" }),
      ),
    );
    settle(client.knowledgeBases.create(BIG_KB));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
  });

  it("a connection that could not be opened is still retried", async () => {
    const { client, calls } = makeClient(sequence(refused(), () => jsonResponse(201, { id: "kb" })));
    settle(client.knowledgeBases.create(BIG_KB));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
  });

  it("1 MiB exactly is still protected (a dropped connection is retried)", () => {
    expect(shouldRetry("POST", { kind: "maybe-sent" }, true, MAX_IDEMPOTENT_BODY_BYTES)).toBe(true);
    expect(shouldRetry("POST", { kind: "maybe-sent" }, true, MAX_IDEMPOTENT_BODY_BYTES + 1)).toBe(false);
    expect(
      shouldRetry("POST", { kind: "status", status: 409, code: "idempotency_in_progress" }, true, MAX_IDEMPOTENT_BODY_BYTES + 1),
    ).toBe(false);
  });
});

describe("the browser call (no Idempotency-Key)", () => {
  it("is not retried after a dropped connection: it may have started a call", async () => {
    const { client, calls } = makeClient(() => {
      throw reset();
    });
    const result = settle(client.calls.createBrowser({ public_key: "pk_x" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APIConnectionError);
  });

  it("is retried when the connection could not be opened", async () => {
    const { client, calls } = makeClient(sequence(refused(), () => jsonResponse(201, { id: "w" })));
    const result = settle(client.calls.createBrowser({ public_key: "pk_x" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.value).toMatchObject({ id: "w" });
  });

  it("is retried after a 429", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(429, "rate_limited", "busy", {}, { "retry-after": "1" }),
        () => jsonResponse(201, { id: "call_web" }),
      ),
    );
    const result = settle(client.calls.createBrowser({ public_key: "pk_x" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.value).toMatchObject({ id: "call_web" });
  });

  it("is not retried after a 500, 502, 503 or 504", async () => {
    for (const status of [500, 502, 503, 504]) {
      const { client, calls } = makeClient(() => errorResponse(status, "x"));
      settle(client.calls.createBrowser({ public_key: "pk_x" }));
      await vi.runAllTimersAsync();
      expect(calls, String(status)).toHaveLength(1);
    }
  });
});

describe("the caller's Idempotency-Key", () => {
  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["a tab", "\t"],
    ["non-ASCII", "clé-1"],
    ["an emoji", "key-🙂"],
    ["a line break", "a\nb"],
  ])("%s is refused with a TypeError before anything is sent", async (_name, key) => {
    const { client, calls } = makeClient();
    await expect(client.calls.create(CALL, { idempotencyKey: key })).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("an upload with a blank key is refused before anything is sent", async () => {
    const { client, calls } = makeClient();
    await expect(
      client.knowledgeBases.documents.upload(
        "kb",
        { file: new TextEncoder().encode("x"), filename: "a.txt" },
        { idempotencyKey: " " },
      ),
    ).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it("printable ASCII is sent as is", async () => {
    const { client, calls } = makeClient(() => jsonResponse(202, { id: "c" }));
    await client.calls.create(CALL, { idempotencyKey: "job 981/reminder:1" });
    expect(calls[0]!.headers.get("idempotency-key")).toBe("job 981/reminder:1");
  });
});

describe("timeouts and cancelling", () => {
  /** A fetch that only ever ends when its signal aborts. */
  function hanging() {
    const calls: number[] = [];
    const fetch = (_input: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        calls.push(Date.now());
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    return { calls, fetch };
  }

  it("times out each attempt of a GET, retries, then throws APITimeoutError", async () => {
    const { calls, fetch } = hanging();
    const client = new NexaVoxa({ apiKey: "nxa_test_x", fetch, timeout: 1000, maxRetries: 1 });
    const result = settle(client.agents.get(1));
    await vi.advanceTimersByTimeAsync(999);
    expect(result.done).toBe(false);
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.error).toBeInstanceOf(APITimeoutError);
    expect(String((result.error as Error).message)).toMatch(/timed out after 1000 ms/);
  });

  it("per-request timeout overrides the client's", async () => {
    const { calls, fetch } = hanging();
    const client = new NexaVoxa({ apiKey: "nxa_test_x", fetch, timeout: 60_000, maxRetries: 0 });
    const result = settle(client.agents.get(1, { timeout: 50 }));
    await vi.advanceTimersByTimeAsync(50);
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APITimeoutError);
  });

  it("timeout: Infinity means no timeout (the request waits as long as it takes)", async () => {
    let answer: ((r: Response) => void) | undefined;
    const fetch = (_input: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        answer = resolve;
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const client = new NexaVoxa({ apiKey: "nxa_test_x", fetch, timeout: Infinity });
    const result = settle(client.agents.get(1));
    await vi.advanceTimersByTimeAsync(30 * 86_400_000);
    expect(result.done).toBe(false);
    answer!(jsonResponse(200, { id: 1 }));
    await vi.runAllTimersAsync();
    expect(result.value).toEqual({ id: 1 });
  });

  it("a timeout above 2^31-1 ms is refused (RangeError), on the client and per request", async () => {
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: 2 ** 31 })).toThrow(RangeError);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: 2 ** 31 - 1 })).not.toThrow();
    const { client, calls } = makeClient();
    await expect(client.agents.get(1, { timeout: 1e12 })).rejects.toBeInstanceOf(RangeError);
    await expect(client.agents.get(1, { timeout: Infinity })).resolves.toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it("a signal cancels the request, and it is not retried", async () => {
    const { calls, fetch } = hanging();
    const client = new NexaVoxa({ apiKey: "nxa_test_x", fetch });
    const controller = new AbortController();
    const result = settle(client.agents.get(1, { signal: controller.signal }));
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APIUserAbortError);
  });

  it("a signal also cancels the wait between retries", async () => {
    const controller = new AbortController();
    const { client, calls } = makeClient(() =>
      errorResponse(429, "rate_limited", "x", {}, { "retry-after": "30" }),
    );
    const result = settle(client.agents.get(1, { signal: controller.signal }));
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(APIUserAbortError);
  });
});

describe("a 409 that is not idempotency_in_progress", () => {
  it("is a ConflictError, sent once", async () => {
    const { client, calls } = makeClient(() => errorResponse(409, "conflict", "Not a draft."));
    const result = settle(client.campaigns.start(7));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(ConflictError);
  });
});

describe("a 400", () => {
  it("is a BadRequestError, sent once", async () => {
    const { client, calls } = makeClient(() => errorResponse(400, "bad_request"));
    const result = settle(client.agents.list({ starting_after: 99 }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(BadRequestError);
  });
});

describe("409 idempotency_result_unknown (the first request may have taken effect)", () => {
  const unknown = () =>
    errorResponse(
      409,
      "idempotency_result_unknown",
      "The first request with this Idempotency-Key did not finish. Check, then use a new key.",
    );

  it.each([
    ["calls.create", (c: NexaVoxa): PromiseLike<unknown> => c.calls.create(CALL)],
    ["messages.send", (c: NexaVoxa) => c.messages.send({ to: "+14155550123", body: "Hi" })],
    ["contacts.update (PATCH)", (c: NexaVoxa) => c.contacts.update(318, { status: "customer" })],
    ["calls.say", (c: NexaVoxa) => c.calls.say("call_1", { text: "Hi" })],
  ])("is raised at once from %s, never retried, as a ConflictError with its code", async (_name, call) => {
    const { client, calls } = makeClient(unknown);
    const result = settle(call(client));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
    expect(result.error).toBeInstanceOf(ConflictError);
    expect((result.error as ConflictError).code).toBe("idempotency_result_unknown");
    expect((result.error as ConflictError).status).toBe(409);
    expect((result.error as ConflictError).requestId).toBe("req_from_body");
  });

  it("ends the retries of a timed-out write: the replay that gets it is not retried again", async () => {
    const { client, calls } = makeClient(sequence(reset(), unknown, () => jsonResponse(202, { id: "c" })));
    const result = settle(client.calls.create(CALL, { idempotencyKey: "k-1", maxRetries: 5 }));
    await vi.runAllTimersAsync();
    expect(calls.map((c) => c.headers.get("idempotency-key"))).toEqual(["k-1", "k-1"]);
    expect((result.error as ConflictError).code).toBe("idempotency_result_unknown");
  });

  it("ends the retries after a 409 idempotency_in_progress too", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(409, "idempotency_in_progress", "Still running.", {}, { "retry-after": "1" }),
        unknown,
        () => jsonResponse(202, { id: "c" }),
      ),
    );
    const result = settle(client.calls.create(CALL, { maxRetries: 5 }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect((result.error as ConflictError).code).toBe("idempotency_result_unknown");
  });

  it("ends the retries after a 503 too", async () => {
    const { client, calls } = makeClient(
      sequence(() => errorResponse(503, "unavailable", "Later.", {}, { "retry-after": "1" }), unknown),
    );
    const result = settle(client.messages.send({ to: "+14155550123", body: "Hi" }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.get("idempotency-key")).toBe(calls[0]!.headers.get("idempotency-key"));
    expect((result.error as ConflictError).code).toBe("idempotency_result_unknown");
  });

  it("shouldRetry says no for it on every method, body size and key", () => {
    const failure = { kind: "status", status: 409, code: "idempotency_result_unknown" } as const;
    for (const method of ["GET", "DELETE", "POST", "PATCH"]) {
      for (const keyed of [true, false]) {
        expect(shouldRetry(method, failure, keyed, 10), `${method} keyed=${keyed}`).toBe(false);
      }
    }
  });

  it("no other 409 is retried either (only idempotency_in_progress)", () => {
    for (const code of ["conflict", "call_not_live", "recipient_opted_out", "agent_busy", null]) {
      expect(shouldRetry("POST", { kind: "status", status: 409, code }, true, 10), String(code)).toBe(false);
    }
  });
});

describe("504 agent_timeout from a live call command", () => {
  it("is retried with the same Idempotency-Key and body: the agent does each command once", async () => {
    const { client, calls } = makeClient(
      sequence(
        () => errorResponse(504, "agent_timeout", "The agent did not answer within five seconds."),
        () => jsonResponse(200, { id: "cmd_1", object: "call_action", status: "started" }),
      ),
    );
    const result = settle(client.calls.say("call_1", { text: "One moment.", interrupt: true }));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.get("idempotency-key")).toBe(calls[0]!.headers.get("idempotency-key"));
    expect(calls[1]!.body).toEqual(calls[0]!.body);
    expect(result.value).toMatchObject({ id: "cmd_1" });
  });

  it("gives up after maxRetries, raising the 504", async () => {
    const { client, calls } = makeClient(() => errorResponse(504, "agent_timeout"));
    const result = settle(client.calls.end("call_1"));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(3);
    expect(result.error).toBeInstanceOf(InternalServerError);
    expect((result.error as InternalServerError).code).toBe("agent_timeout");
  });

  it("another 504 on a write is still raised, not retried", async () => {
    const { client, calls } = makeClient(() => errorResponse(504, "gateway_timeout"));
    settle(client.calls.end("call_1"));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(1);
  });

  it("is not retried without a key, or for a body over 1 MiB", () => {
    const failure = { kind: "status", status: 504, code: "agent_timeout" } as const;
    expect(shouldRetry("POST", failure, true, 10)).toBe(true);
    expect(shouldRetry("POST", failure, false, 10)).toBe(false);
    expect(shouldRetry("POST", failure, true, MAX_IDEMPOTENT_BODY_BYTES + 1)).toBe(false);
  });
});
