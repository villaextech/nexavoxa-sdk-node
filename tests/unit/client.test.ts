import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import NexaVoxaDefault, {
  DEFAULT_BASE_URL,
  NexaVoxa,
  NexaVoxaError,
  VERSION,
} from "../../src/index";
import { jsonResponse, mockFetch } from "./helpers";

const here = dirname(fileURLToPath(import.meta.url));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("configuration", () => {
  it("VERSION matches package.json", () => {
    const pkg = JSON.parse(readFileSync(resolve(here, "../../package.json"), "utf8")) as {
      version: string;
    };
    expect(VERSION).toBe(pkg.version);
  });

  it("is also the default export", () => {
    expect(NexaVoxaDefault).toBe(NexaVoxa);
  });

  it("reads the key and base URL from the environment", async () => {
    vi.stubEnv("NEXAVOXA_API_KEY", "nxa_test_from_env");
    vi.stubEnv("NEXAVOXA_BASE_URL", "http://localhost:8000/");
    const { calls, fetch } = mockFetch(() => jsonResponse(200, {}));
    const client = new NexaVoxa({ fetch });
    expect(client.apiKey).toBe("nxa_test_from_env");
    expect(client.baseURL).toBe("http://localhost:8000");
    await client.billing.balance();
    expect(calls[0]!.url.href).toBe("http://localhost:8000/v1/billing/balance");
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer nxa_test_from_env");
  });

  it("arguments win over the environment", () => {
    vi.stubEnv("NEXAVOXA_API_KEY", "nxa_test_from_env");
    vi.stubEnv("NEXAVOXA_BASE_URL", "http://localhost:8000");
    const client = new NexaVoxa({ apiKey: "nxa_test_arg", baseURL: "https://example.test" });
    expect(client.apiKey).toBe("nxa_test_arg");
    expect(client.baseURL).toBe("https://example.test");
  });

  it("defaults: production URL, 60 s timeout, 2 retries", () => {
    vi.stubEnv("NEXAVOXA_BASE_URL", "");
    const client = new NexaVoxa({ apiKey: "nxa_test_x" });
    expect(client.baseURL).toBe(DEFAULT_BASE_URL);
    expect(DEFAULT_BASE_URL).toBe("https://api.nexavoxa.com");
    expect(client.timeout).toBe(60_000);
    expect(client.maxRetries).toBe(2);
  });

  it("explains a missing key", () => {
    vi.stubEnv("NEXAVOXA_API_KEY", "");
    expect(() => new NexaVoxa()).toThrow(NexaVoxaError);
    expect(() => new NexaVoxa()).toThrow(/NEXAVOXA_API_KEY/);
    expect(() => new NexaVoxa({ apiKey: "   " })).toThrow(/No API key/);
  });

  it("isSandbox follows the key prefix: nxa_test_ is the sandbox, plain nxa_ is live", () => {
    expect(new NexaVoxa({ apiKey: "nxa_test_abc" }).isSandbox).toBe(true);
    expect(new NexaVoxa({ apiKey: "nxa_abc" }).isSandbox).toBe(false);
    expect(new NexaVoxa({ apiKey: null }).isSandbox).toBe(false);
  });

  it("refuses a bad timeout or maxRetries (RangeError, TypeError)", () => {
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: 0 })).toThrow(RangeError);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: -5 })).toThrow(/timeout/);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: Number.NaN })).toThrow(RangeError);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: 2 ** 31 })).toThrow(RangeError);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", timeout: "60" as unknown as number })).toThrow(TypeError);
    expect(new NexaVoxa({ apiKey: "nxa_test_x", timeout: Infinity }).timeout).toBe(Infinity);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", maxRetries: -1 })).toThrow(RangeError);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", maxRetries: 1.5 })).toThrow(/maxRetries/);
  });
});

describe("the API key stays out of logs", () => {
  const KEY = "nxa_test_SECRETsecretSECRET0123456789";
  const LIVE = "nxa_LIVEsecretLIVE0123456789";

  it("util.inspect / console.log of the client shows it masked", () => {
    const client = new NexaVoxa({ apiKey: KEY });
    const shown = inspect(client, { depth: 10, showHidden: true });
    expect(shown).not.toContain("SECRET");
    expect(shown).toContain("nxa_test_****");
    expect(inspect(new NexaVoxa({ apiKey: LIVE }), { depth: 10 })).not.toContain("LIVE");
  });

  it("util.inspect of a resource does not show the client or its key", () => {
    const client = new NexaVoxa({ apiKey: KEY });
    for (const resource of [client.calls, client.agents, client.agents.webKeys, client.knowledgeBases.documents, client.webhooks.endpoints]) {
      const shown = inspect(resource, { depth: 10 });
      expect(shown).not.toContain("SECRET");
    }
    expect(Object.keys(client.calls)).not.toContain("_client");
  });

  it("JSON.stringify masks it, and Object.keys does not list it", () => {
    const client = new NexaVoxa({ apiKey: LIVE });
    const json = JSON.stringify(client);
    expect(json).not.toContain("LIVE");
    expect(JSON.parse(json)).toMatchObject({ apiKey: "nxa_****", maxRetries: 2 });
    expect(Object.keys(client)).not.toContain("apiKey");
    expect(JSON.stringify({ client: new NexaVoxa({ apiKey: null }) })).toContain('"apiKey":null');
  });

  it("the key is still readable on purpose", () => {
    expect(new NexaVoxa({ apiKey: KEY }).apiKey).toBe(KEY);
  });
});

describe("a client without an API key (apiKey: null)", () => {
  it("can start a browser call, and nothing that needs a key", async () => {
    const { calls, fetch } = mockFetch(() => jsonResponse(201, { id: "call_web" }));
    const client = new NexaVoxa({ apiKey: null, baseURL: "https://api.test.invalid", fetch });
    await expect(client.calls.createBrowser({ public_key: "pk_x" })).resolves.toMatchObject({
      id: "call_web",
    });
    await expect(client.agents.list()).rejects.toThrow(/needs an API key/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("authorization")).toBeNull();
  });
});

describe("in a web page", () => {
  function pretendBrowser() {
    vi.stubGlobal("window", { document: {} });
  }

  it("refuses an API key unless told otherwise", () => {
    pretendBrowser();
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).toThrow(/dangerouslyAllowBrowser/);
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x", dangerouslyAllowBrowser: true })).not.toThrow();
  });

  it("treats a browser's Web Worker as a web page", () => {
    class WorkerGlobalScope {}
    vi.stubGlobal("WorkerGlobalScope", WorkerGlobalScope);
    vi.stubGlobal("self", new WorkerGlobalScope());
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).toThrow(/dangerouslyAllowBrowser/);
    expect(() => new NexaVoxa({ apiKey: null })).not.toThrow();
  });

  it("does not treat server-side worker runtimes (Cloudflare Workers, Deno, Vercel Edge) as browsers", () => {
    class WorkerGlobalScope {}
    vi.stubGlobal("WorkerGlobalScope", WorkerGlobalScope);
    vi.stubGlobal("self", new WorkerGlobalScope());
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).not.toThrow();
    vi.stubGlobal("navigator", { userAgent: "Deno/2.1" });
    vi.stubGlobal("Deno", { env: { get: () => undefined } });
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).not.toThrow();
    vi.stubGlobal("Deno", undefined);
    vi.stubGlobal("EdgeRuntime", "edge-runtime");
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).not.toThrow();
  });

  it("a WorkerGlobalScope that self is not an instance of is not a worker", () => {
    vi.stubGlobal("WorkerGlobalScope", class WorkerGlobalScope {});
    expect(() => new NexaVoxa({ apiKey: "nxa_test_x" })).not.toThrow();
  });

  it("allows apiKey: null, and sends no User-Agent (it would force a CORS preflight)", async () => {
    pretendBrowser();
    const { calls, fetch } = mockFetch(() => jsonResponse(201, { id: "call_web" }));
    const client = new NexaVoxa({ apiKey: null, fetch });
    await client.calls.createBrowser({ public_key: "pk_x", turnstile_token: "tok" });
    const request = calls[0]!;
    expect(request.headers.get("user-agent")).toBeNull();
    expect(request.headers.get("content-type")).toBe("text/plain;charset=UTF-8");
    expect(request.headers.get("idempotency-key")).toBeNull();
    expect(JSON.parse(request.body as string)).toEqual({ public_key: "pk_x", turnstile_token: "tok" });
  });
});

describe("custom fetch", () => {
  it("is used for every request", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, { object: "balance" }));
    const client = new NexaVoxa({ apiKey: "nxa_test_x", fetch });
    await client.billing.balance();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("the global fetch is called on globalThis (browsers throw Illegal invocation otherwise)", async () => {
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", function (this: unknown) {
      calls.push(this);
      return Promise.resolve(jsonResponse(200, {}));
    });
    const client = new NexaVoxa({ apiKey: "nxa_test_x" });
    await client.billing.balance();
    expect(calls).toEqual([globalThis]);
  });
});
