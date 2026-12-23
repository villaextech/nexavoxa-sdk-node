import { APIPromise, type APIResult } from "./core/api-promise";
import {
  APIConnectionError,
  APIError,
  APIResponseValidationError,
  APITimeoutError,
  APIUserAbortError,
  NexaVoxaError,
  parseRetryAfterMs,
} from "./core/errors";
import { Page, PagePromise } from "./core/pagination";
import { isBrowser, randomUUID, readEnv, sleep } from "./core/runtime";
import { EventStream, EventStreamPromise, type StreamConnection } from "./core/streaming";
import { OPERATIONS, type Operation, type OperationName } from "./operations";
import { Agents } from "./resources/agents";
import { Billing } from "./resources/billing";
import { Calls } from "./resources/calls";
import { Campaigns } from "./resources/campaigns";
import { Contacts } from "./resources/contacts";
import { Conversations } from "./resources/conversations";
import { KnowledgeBases } from "./resources/knowledge-bases";
import { Messages } from "./resources/messages";
import { PhoneNumbers } from "./resources/phone-numbers";
import { SipTrunks } from "./resources/sip-trunks";
import { Webhooks } from "./resources/webhooks";
import { VERSION } from "./version";

export const DEFAULT_BASE_URL = "https://api.nexavoxa.com";
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_RETRIES = 2;
/** The longest `Retry-After` the client waits for. A longer one is raised at once, not waited. */
export const MAX_RETRY_AFTER_MS = 60_000;
/**
 * The largest body the API's Idempotency-Key protects: 1 MiB. A larger body gets no idempotency
 * at all, so the client does not replay it after a timeout or a dropped connection.
 */
export const MAX_IDEMPOTENT_BODY_BYTES = 1024 * 1024;
/** The longest timer JavaScript runs correctly (about 24.8 days). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const INITIAL_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 8_000;

const SANDBOX_PREFIX = "nxa_test_";
const INSPECT = Symbol.for("nodejs.util.inspect.custom");

/** Header values; `null` removes a header the client would otherwise send. */
export type HeadersInit = Record<string, string | null | undefined>;

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /**
   * Your API key: `nxa_test_...` for the sandbox (simulated calls, nothing charged), plain
   * `nxa_...` for real calls. Defaults to the `NEXAVOXA_API_KEY` environment variable.
   *
   * Pass `null` for a client without a key, in a web page: only `calls.createBrowser` (with a
   * publishable `pk_...` key) and `webhooks.verify` work then.
   */
  apiKey?: string | null | undefined;
  /** Defaults to the `NEXAVOXA_BASE_URL` environment variable, then `https://api.nexavoxa.com`. */
  baseURL?: string | null | undefined;
  /**
   * How long one attempt may take, in milliseconds. Default 60000 (60 seconds). `Infinity` means
   * no timeout; other values above 2147483647 are refused.
   */
  timeout?: number | undefined;
  /** How many times a failed request may be retried (see "Retries" in the README). Default 2. */
  maxRetries?: number | undefined;
  /**
   * The API version to ask for on every request (`X-NexaVoxa-Version`), such as `2026-09-01`.
   * Left out, the API serves your API key's own version: the one that was current when the key
   * was made. See https://nexavoxa.com/help/integrations/platforms/versions.
   */
  apiVersion?: string | null | undefined;
  /** Headers sent with every request. */
  defaultHeaders?: HeadersInit | undefined;
  /** A `fetch` to use instead of the global one (tests, proxies, custom agents). */
  fetch?: Fetch | undefined;
  /**
   * An API key in a web page or a browser's Web Worker is readable by everyone who opens the
   * page, so the client refuses one there. Set this only if you understand that (an internal
   * tool, a test).
   */
  dangerouslyAllowBrowser?: boolean | undefined;
}

export interface RequestOptions {
  /**
   * The `Idempotency-Key` for an operation that takes one (POST and PATCH, except
   * `calls.createBrowser`): printable ASCII, not blank. When you leave it out, the client makes
   * one, and sends the same key on every retry of the request.
   */
  idempotencyKey?: string | undefined;
  /** Milliseconds one attempt may take (`Infinity`: no timeout). Overrides the client's. */
  timeout?: number | undefined;
  /** Overrides the client's `maxRetries` for this request. */
  maxRetries?: number | undefined;
  /** Overrides the client's `apiVersion` for this request. */
  apiVersion?: string | undefined;
  /** Extra headers; `null` removes one. */
  headers?: HeadersInit | undefined;
  /** Cancels the request (and any wait between retries). For an event stream, stops it. */
  signal?: AbortSignal | undefined;
}

type QueryValue = string | number | boolean | Date | string[] | null | undefined;

/** @internal What a resource method hands the client. */
export interface RequestInput {
  params?: Record<string, string | number> | undefined;
  query?: object | undefined;
  /** A JSON body, the raw bytes of a multipart upload, or the browser call's text body. */
  body?: unknown;
  /** How to send `body`. Default `json`. */
  bodyType?: "json" | "text" | "multipart" | undefined;
  /** For a multipart body built by the caller (it fixes the boundary). */
  contentType?: string | undefined;
  options?: RequestOptions | undefined;
}

/** What one attempt got back. @internal */
interface Exchange {
  response: Response;
  /** The body as text. Empty for an event stream, whose body is left to read. */
  text: string;
  /** Stops the request. For an event stream: closes it. */
  abort: () => void;
}

/**
 * What went wrong with one attempt, for deciding whether to try again.
 * - `status`: the API answered with an error status.
 * - `not-sent`: the connection could not be opened, so the request never reached the API.
 * - `maybe-sent`: a timeout or a dropped connection: the API may have received the request.
 * @internal
 */
export type AttemptFailure =
  | { kind: "status"; status: number; code: string | null }
  | { kind: "not-sent" }
  | { kind: "maybe-sent" };

/**
 * The NexaVoxa API client.
 *
 * ```ts
 * import { NexaVoxa } from "nexavoxa";
 *
 * const client = new NexaVoxa(); // reads NEXAVOXA_API_KEY
 * const call = await client.calls.create({ agent_id: 42, to: "+14155550100" });
 * ```
 */
export class NexaVoxa {
  readonly baseURL: string;
  readonly timeout: number;
  readonly maxRetries: number;
  /** The `X-NexaVoxa-Version` sent on every request, or null to use the API key's version. */
  readonly apiVersion: string | null;
  readonly #apiKey: string | null;
  readonly #defaultHeaders: HeadersInit;
  readonly #fetch: Fetch;

  readonly agents: Agents;
  readonly calls: Calls;
  readonly campaigns: Campaigns;
  readonly phoneNumbers: PhoneNumbers;
  readonly sipTrunks: SipTrunks;
  readonly messages: Messages;
  readonly contacts: Contacts;
  readonly conversations: Conversations;
  readonly knowledgeBases: KnowledgeBases;
  readonly webhooks: Webhooks;
  readonly billing: Billing;

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey === undefined ? readEnv("NEXAVOXA_API_KEY") : options.apiKey;
    if (apiKey === undefined || (apiKey !== null && apiKey.trim() === "")) {
      throw new NexaVoxaError(
        "No API key: pass `apiKey` or set the NEXAVOXA_API_KEY environment variable. " +
          "Make a key in Dashboard > Developers (a nxa_test_ key is a sandbox key: nobody is " +
          "called and nothing is charged).",
      );
    }
    if (apiKey !== null && isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new NexaVoxaError(
        "An API key in a web page can be read by anyone who opens the page. Call the API from " +
          "your server, or start browser calls with a publishable key: " +
          "new NexaVoxa({ apiKey: null }).calls.createBrowser({ public_key: 'pk_...' }). " +
          "To do it anyway, pass dangerouslyAllowBrowser: true.",
      );
    }
    this.#apiKey = apiKey === null ? null : apiKey.trim();

    const baseURL = options.baseURL ?? readEnv("NEXAVOXA_BASE_URL") ?? DEFAULT_BASE_URL;
    this.baseURL = baseURL.replace(/\/+$/, "");
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    validateTimeout(this.timeout);
    validateRetries(this.maxRetries);
    if (options.apiVersion !== undefined && options.apiVersion !== null) {
      validateApiVersion(options.apiVersion);
    }
    this.apiVersion = options.apiVersion ?? null;
    this.#defaultHeaders = { ...(options.defaultHeaders ?? {}) };

    const fetchImpl = options.fetch ?? (globalThis.fetch as Fetch | undefined);
    if (typeof fetchImpl !== "function") {
      throw new NexaVoxaError(
        "No fetch: this runtime has no global fetch (Node 18 or later has one). Pass `fetch`.",
      );
    }
    // Looked up at call time and called on globalThis: a browser's fetch throws "Illegal
    // invocation" when called as a method of another object.
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

    this.agents = new Agents(this);
    this.calls = new Calls(this);
    this.campaigns = new Campaigns(this);
    this.phoneNumbers = new PhoneNumbers(this);
    this.sipTrunks = new SipTrunks(this);
    this.messages = new Messages(this);
    this.contacts = new Contacts(this);
    this.conversations = new Conversations(this);
    this.knowledgeBases = new KnowledgeBases(this);
    this.webhooks = new Webhooks(this);
    this.billing = new Billing(this);
  }

  /** The API key this client sends, or null. Kept out of `console.log` and `JSON.stringify`. */
  get apiKey(): string | null {
    return this.#apiKey;
  }

  /**
   * True for a sandbox key (`nxa_test_...`): calls and campaign runs are simulated, nobody is
   * telephoned and nothing is charged. It still reads and changes your real data otherwise. A
   * live key starts with plain `nxa_`.
   */
  get isSandbox(): boolean {
    return this.#apiKey !== null && this.#apiKey.startsWith(SANDBOX_PREFIX);
  }

  /** What `JSON.stringify(client)` shows: the settings, with the key masked. */
  toJSON(): Record<string, unknown> {
    return {
      apiKey: maskKey(this.#apiKey),
      baseURL: this.baseURL,
      timeout: this.timeout,
      maxRetries: this.maxRetries,
    };
  }

  /** What `console.log(client)` and `util.inspect(client)` show: the key masked. */
  [INSPECT](): string {
    const settings = this.toJSON();
    return `NexaVoxa { apiKey: ${JSON.stringify(settings.apiKey)}, baseURL: ${JSON.stringify(
      this.baseURL,
    )}, timeout: ${this.timeout}, maxRetries: ${this.maxRetries} }`;
  }

  /** @internal Calls one operation and parses its response. */
  request<T>(name: OperationName, input: RequestInput = {}): APIPromise<T> {
    return new APIPromise<T>(this.#send<T>(OPERATIONS[name], input));
  }

  /** @internal Like {@link request}, for a request whose body takes work to build (an upload). */
  requestPrepared<T>(name: OperationName, input: Promise<RequestInput>): APIPromise<T> {
    return new APIPromise<T>(input.then((ready) => this.#send<T>(OPERATIONS[name], ready)));
  }

  /** @internal Calls a list operation and returns its first page. */
  requestPage<Item, Body = { data: Item[]; has_more?: boolean }>(
    name: OperationName,
    input: RequestInput = {},
  ): PagePromise<Item, Body> {
    const operation: Operation = OPERATIONS[name];
    const fetchPage = async (query: object): Promise<APIResult<Page<Item, Body>>> => {
      const { data, response } = await this.#send<Body>(operation, { ...input, query });
      const raw = data as unknown as Record<string, unknown> | null;
      const list = (operation.list ? raw?.[operation.list] : raw) as { data?: unknown } | null;
      if (
        raw === null ||
        typeof raw !== "object" ||
        list === null ||
        typeof list !== "object" ||
        !Array.isArray(list.data)
      ) {
        throw new APIResponseValidationError({
          status: response.status,
          body: data,
          headers: response.headers,
          message: operation.list
            ? `Expected \`${operation.list}\` to be a list with a \`data\` array.`
            : "Expected a list with a `data` array.",
        });
      }
      const page: Page<Item, Body> = new Page<Item, Body>({
        body: data,
        response,
        ...(operation.cursor ? { cursorField: operation.cursor } : {}),
        ...(operation.list ? { listField: operation.list } : {}),
        fetchPage: (startingAfter) => fetchPage({ ...query, starting_after: startingAfter }),
      });
      return { data: page, response };
    };
    return new PagePromise<Item, Body>(fetchPage(input.query ?? {}));
  }

  /**
   * @internal Opens a Server-Sent Events stream (a call's events). The promise settles once the
   * API has answered; iterating the stream reads the events, and reconnects with
   * `Last-Event-ID` when the connection drops before `endEvent`.
   */
  requestStream<Event extends { id?: unknown; event?: unknown }>(
    name: OperationName,
    input: RequestInput & { lastEventId?: string | null | undefined; endEvent: string },
  ): EventStreamPromise<Event> {
    const operation: Operation = OPERATIONS[name];
    const options = input.options ?? {};
    const open = async (lastEventId: string | null): Promise<StreamConnection> => {
      const headers: HeadersInit = { ...(options.headers ?? {}) };
      if (lastEventId !== null) headers["last-event-id"] = lastEventId;
      const exchange = await this.#exchange(
        operation,
        { ...input, options: { ...options, headers } },
        "text/event-stream",
      );
      const type = exchange.response.headers.get("content-type") ?? "";
      if (!/^\s*text\/event-stream\b/i.test(type) || exchange.response.body === null) {
        // Most likely something other than the API answered: show what it said.
        let text = "";
        try {
          text = await exchange.response.text();
        } catch {
          // Nothing more to show.
        } finally {
          exchange.abort();
        }
        throw new APIResponseValidationError({
          status: exchange.response.status,
          body: text,
          headers: exchange.response.headers,
          message: "Expected an event stream (text/event-stream).",
        });
      }
      return { response: exchange.response, abort: exchange.abort };
    };
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const first = (async (): Promise<APIResult<EventStream<Event>>> => {
      if (input.lastEventId !== undefined && input.lastEventId !== null) {
        validateHeaderValue("lastEventId", input.lastEventId);
      }
      const connection = await open(input.lastEventId ?? null);
      const stream = new EventStream<Event>({
        connection,
        open,
        endEvent: input.endEvent,
        lastEventId: input.lastEventId ?? null,
        maxReconnects: maxRetries,
        signal: options.signal,
        backoff,
      });
      return { data: stream, response: connection.response };
    })();
    return new EventStreamPromise<Event>(first);
  }

  /**
   * The URL of an operation, with its path parameters percent-encoded. An id that is empty,
   * whitespace only, `.` or `..` is refused with a `TypeError`: a URL resolves the dots as "this
   * folder" and "the folder above", so the request would go to another endpoint. So is an id
   * that would make the URL another operation's (`messages.get("opt-out-status")`).
   */
  buildURL(operation: Operation, params: Record<string, string | number> = {}, query?: object): string {
    const path = operation.path.replace(/\{([a-z_]+)\}/g, (_, name: string) => {
      const value = params[name] as unknown;
      const text = value === undefined || value === null ? "" : String(value);
      if (text.trim() === "" || text === "." || text === "..") {
        throw new TypeError(
          `${name} must be a non-empty id (not "." or ".."): ${operation.method} ${operation.path} ` +
            `got ${value === undefined || value === null ? String(value) : JSON.stringify(text)}.`,
        );
      }
      return encodeURIComponent(text);
    });
    if (path !== operation.path && STATIC_PATHS.has(`${operation.method} ${path}`)) {
      throw new TypeError(
        `${operation.method} ${operation.path}: the id would make this ${operation.method} ${path}, ` +
          "which is another operation. Pass the object's real id.",
      );
    }
    const search = query ? encodeQuery(query as Record<string, QueryValue>) : "";
    return `${this.baseURL}${path}${search ? `?${search}` : ""}`;
  }

  async #send<T>(operation: Operation, input: RequestInput): Promise<APIResult<T>> {
    const { response, text } = await this.#exchange(operation, input);
    return { data: parseSuccess<T>(response, text), response };
  }

  /**
   * Sends a request, with the retries {@link shouldRetry} allows, and returns the first success.
   * With `stream` (the `Accept` of an event stream), a success's body is left unread.
   */
  async #exchange(operation: Operation, input: RequestInput, stream?: string): Promise<Exchange> {
    const options = input.options ?? {};
    const url = this.buildURL(operation, input.params, input.query);
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const timeout = options.timeout ?? this.timeout;
    validateRetries(maxRetries);
    validateTimeout(timeout);

    const headers = await this.#headers(operation, input, options, stream);
    const body = encodeBody(input);
    const keyed = "idempotency-key" in headers;
    const size = bodySize(body);
    const wait = (ms: number) =>
      sleep(ms, options.signal).catch((reason: unknown) => {
        throw new APIUserAbortError(undefined, { cause: reason });
      });

    for (let attempt = 0; ; attempt++) {
      const retriesLeft = maxRetries - attempt;
      let exchange: Exchange;
      try {
        exchange = await this.#attempt(
          url,
          operation.method,
          headers,
          body,
          timeout,
          options.signal,
          stream !== undefined,
        );
      } catch (error) {
        if (error instanceof APIUserAbortError) throw error;
        const failure: AttemptFailure =
          !(error instanceof APITimeoutError) && error instanceof APIConnectionError && neverSent(error.cause)
            ? { kind: "not-sent" }
            : { kind: "maybe-sent" };
        if (retriesLeft > 0 && shouldRetry(operation.method, failure, keyed, size)) {
          await wait(backoff(attempt));
          continue;
        }
        throw error;
      }

      const { response, text } = exchange;
      if (response.ok) return exchange;

      const parsed = parseJSON(text);
      const error = APIError.from({
        status: response.status,
        body: parsed === undefined ? text : parsed,
        headers: response.headers,
      });
      const failure: AttemptFailure = { kind: "status", status: response.status, code: error.code };
      if (retriesLeft > 0 && shouldRetry(operation.method, failure, keyed, size)) {
        const retryAfter = parseRetryAfterMs(response.headers);
        // A wait longer than the cap is the caller's to decide on: raise it, with `retryAfter`.
        if (retryAfter !== null && retryAfter > MAX_RETRY_AFTER_MS) throw error;
        await wait(retryAfter ?? backoff(attempt));
        continue;
      }
      throw error;
    }
  }

  async #attempt(
    url: string,
    method: string,
    headers: Record<string, string>,
    body: BodyInit | undefined,
    timeout: number,
    signal: AbortSignal | undefined,
    stream: boolean,
  ): Promise<Exchange> {
    if (signal?.aborted) throw new APIUserAbortError(undefined, { cause: signal.reason });
    const controller = new AbortController();
    let timedOut = false;
    const timer =
      timeout === Infinity
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeout);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const release = () => signal?.removeEventListener("abort", onAbort);
    // An event stream that opened stays linked to `signal` until it is closed.
    let open = false;
    try {
      const init: RequestInit = { method, headers, signal: controller.signal };
      if (body !== undefined) init.body = body;
      const response = await this.#fetch(url, init);
      if (stream && response.ok) {
        // The timeout covers the wait for the answer; the stream then runs as long as the call.
        open = true;
        return {
          response,
          text: "",
          abort: () => {
            release();
            controller.abort();
          },
        };
      }
      // The body is read inside the timeout too: a server that stalls mid-body times out.
      const text = response.status === 204 ? "" : await response.text();
      return { response, text, abort: () => controller.abort() };
    } catch (cause) {
      if (signal?.aborted) throw new APIUserAbortError(undefined, { cause });
      if (timedOut) {
        throw new APITimeoutError(`Request timed out after ${timeout} ms.`, { cause });
      }
      throw new APIConnectionError(`Connection error: ${describe(cause)}`, { cause });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (!open) release();
    }
  }

  async #headers(
    operation: Operation,
    input: RequestInput,
    options: RequestOptions,
    accept = "application/json",
  ): Promise<Record<string, string>> {
    const headers: Record<string, string> = { accept };
    if (!isBrowser()) headers["user-agent"] = `nexavoxa-node/${VERSION}`;
    const apiVersion = options.apiVersion ?? this.apiVersion;
    if (options.apiVersion !== undefined) validateApiVersion(options.apiVersion);
    if (apiVersion !== null) headers["x-nexavoxa-version"] = apiVersion;
    if (operation.auth) {
      if (this.#apiKey === null) {
        throw new NexaVoxaError(
          `${operation.method} ${operation.path} needs an API key: this client was made with ` +
            "apiKey: null.",
        );
      }
      headers.authorization = `Bearer ${this.#apiKey}`;
    }
    if (input.body !== undefined) {
      headers["content-type"] =
        input.contentType ??
        (input.bodyType === "text" ? "text/plain;charset=UTF-8" : "application/json");
    }
    if (operation.idempotent) {
      if (options.idempotencyKey !== undefined) validateIdempotencyKey(options.idempotencyKey);
      headers["idempotency-key"] = options.idempotencyKey ?? (await randomUUID());
    } else if (options.idempotencyKey !== undefined) {
      throw new NexaVoxaError(
        `${operation.method} ${operation.path} does not take an Idempotency-Key.`,
      );
    }
    for (const extra of [this.#defaultHeaders, options.headers ?? {}]) {
      for (const [name, value] of Object.entries(extra)) {
        const key = name.toLowerCase();
        if (value === null || value === undefined) delete headers[key];
        else headers[key] = value;
      }
    }
    return headers;
  }
}

/**
 * Whether a failed attempt may be sent again. The same rules as the Python SDK:
 *
 * - GET and DELETE: connection errors, timeouts, 408, 429, 500, 502, 503 and 504.
 * - POST and PATCH (writes, which carry an Idempotency-Key):
 *   - 429 and 503, which the API sends before acting, and a 409 `idempotency_in_progress`
 *     (the first request with the key is still running: the retry gets its answer);
 *   - a connection that could not be opened (the request never left);
 *   - a timeout or dropped connection, only when the key protects the request: it has one and
 *     its body is at most 1 MiB (the API ignores the key for a larger body);
 *   - a 504 `agent_timeout` from a live call command, when the key protects it: the agent does
 *     each command once, however often it is sent with the same key;
 *   - never a 500, 502 or other 504: the write may have taken effect, and the API answers the
 *     same key with a 409 `idempotency_result_unknown` instead of running it again;
 *   - never any other 409, `idempotency_result_unknown` included: it is the caller's to check
 *     whether the first request took effect, and to send it again with a new key if it did not.
 * - A write without a key (`calls.createBrowser`): only a connection that could not be opened,
 *   and a 429.
 * @internal
 */
export function shouldRetry(
  method: string,
  failure: AttemptFailure,
  keyed: boolean,
  bodyBytes: number,
): boolean {
  if (method === "GET" || method === "DELETE") {
    return failure.kind !== "status" || [408, 429, 500, 502, 503, 504].includes(failure.status);
  }
  if (failure.kind === "not-sent") return true;
  const protectedByKey = keyed && bodyBytes <= MAX_IDEMPOTENT_BODY_BYTES;
  if (failure.kind === "maybe-sent") return protectedByKey;
  if (!keyed) return failure.status === 429;
  if (failure.status === 429 || failure.status === 503) return true;
  if (failure.status === 504) return failure.code === "agent_timeout" && protectedByKey;
  return failure.status === 409 && failure.code === "idempotency_in_progress" && protectedByKey;
}

/** `METHOD /path` of every operation whose path has no `{id}`: an id must not turn into one. */
const STATIC_PATHS: ReadonlySet<string> = new Set(
  Object.values(OPERATIONS as Record<string, Operation>)
    .filter((o) => !o.path.includes("{"))
    .map((o) => `${o.method} ${o.path}`),
);

/** Error codes of a connection that was never opened, so nothing was sent. */
const NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EAI_NONAME",
  "EAI_FAIL",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ENETUNREACH",
  "ENETDOWN",
  "EADDRNOTAVAIL",
  "UND_ERR_CONNECT_TIMEOUT",
  // Bun
  "ConnectionRefused",
  "FailedToOpenSocket",
]);

/** True when `error` (or what caused it) says the connection was never opened. */
function neverSent(error: unknown, depth = 0): boolean {
  if (depth > 5 || error === null || typeof error !== "object") return false;
  const { code, cause, errors } = error as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof code === "string" && NOT_SENT_CODES.has(code)) return true;
  // Several addresses tried (IPv6 and IPv4): never sent only if every one failed to connect.
  if (Array.isArray(errors) && errors.length > 0 && errors.every((e) => neverSent(e, depth + 1))) {
    return true;
  }
  return neverSent(cause, depth + 1);
}

function validateTimeout(timeout: number): void {
  if (typeof timeout !== "number") {
    throw new TypeError("timeout must be a number of milliseconds.");
  }
  if (timeout === Infinity) return;
  if (!(timeout > 0) || timeout > MAX_TIMEOUT_MS) {
    throw new RangeError(
      `timeout must be above 0 and at most ${MAX_TIMEOUT_MS} milliseconds, or Infinity for none.`,
    );
  }
}

function validateRetries(maxRetries: number): void {
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new RangeError("maxRetries must be a whole number, 0 or more.");
  }
}

function validateIdempotencyKey(key: unknown): void {
  validateHeaderValue("idempotencyKey", key);
}

function validateHeaderValue(name: string, value: unknown): void {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${name} must be a non-blank string.`);
  }
  if (!/^[\x20-\x7e]+$/.test(value)) {
    throw new TypeError(`${name} must be printable ASCII (it is sent as a header).`);
  }
}

function validateApiVersion(version: unknown): void {
  if (typeof version !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(version)) {
    throw new TypeError(
      `apiVersion must be an API version, a date such as "2026-09-01": got ${JSON.stringify(version)}.`,
    );
  }
}

function maskKey(apiKey: string | null): string | null {
  if (apiKey === null) return null;
  return `${apiKey.startsWith(SANDBOX_PREFIX) ? SANDBOX_PREFIX : "nxa_"}****`;
}

function encodeQuery(query: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (value instanceof Date) search.append(key, value.toISOString());
    else if (Array.isArray(value)) search.append(key, value.join(","));
    else search.append(key, String(value));
  }
  return search.toString();
}

function encodeBody(input: RequestInput): BodyInit | undefined {
  if (input.body === undefined) return undefined;
  if (input.bodyType === "multipart") return input.body as Uint8Array<ArrayBuffer>;
  // `text` is the browser call: JSON sent as text/plain, which a browser sends without a
  // CORS preflight. The API reads both.
  return JSON.stringify(input.body);
}

function bodySize(body: BodyInit | undefined): number {
  if (body === undefined) return 0;
  if (typeof body === "string") return new TextEncoder().encode(body).byteLength;
  return (body as Uint8Array).byteLength;
}

function parseJSON(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function parseSuccess<T>(response: Response, text: string): T {
  if (response.status === 204 || text === "") return undefined as T;
  const parsed = parseJSON(text);
  if (parsed === undefined) {
    throw new APIResponseValidationError({
      status: response.status,
      body: text,
      headers: response.headers,
      message: "The response is not JSON.",
    });
  }
  return parsed as T;
}

/** Exponential backoff with jitter: about 0.5 s, 1 s, 2 s ... up to 8 s. */
export function backoff(attempt: number): number {
  const base = Math.min(INITIAL_RETRY_DELAY_MS * 2 ** attempt, MAX_RETRY_DELAY_MS);
  return base * (1 - Math.random() * 0.25);
}

function describe(cause: unknown): string {
  if (cause instanceof Error) {
    const inner = (cause as { cause?: unknown }).cause;
    return inner instanceof Error ? `${cause.message} (${inner.message})` : cause.message;
  }
  return String(cause);
}
