import { NexaVoxa, type ClientOptions } from "../../src/index";

export const TEST_KEY = "nxa_test_unit_test_key_not_real";
export const BASE = "https://api.test.invalid";

export interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  /** The body as sent (string for JSON/text, bytes for an upload). */
  body: string | Uint8Array | undefined;
}

export type Responder = (request: Recorded, index: number) => Response | Promise<Response>;

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  if (status === 204) return new Response(null, { status, headers });
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "x-request-id": "req_from_header", ...headers },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message = "Something is wrong.",
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return jsonResponse(
    status,
    { error: { code, message, status, request_id: "req_from_body", ...extra }, detail: message },
    headers,
  );
}

/** A fetch that records every request and answers with `responder`. */
export function mockFetch(responder: Responder = () => jsonResponse(200, { ok: true })) {
  const calls: Recorded[] = [];
  const fetch = async (input: string, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers as Record<string, string>);
    let body: string | Uint8Array | undefined;
    if (typeof init.body === "string") body = init.body;
    else if (init.body instanceof Uint8Array) body = init.body;
    else if (init.body !== undefined && init.body !== null) throw new Error("unexpected body type");
    const recorded: Recorded = { method: init.method ?? "GET", url: new URL(input), headers, body };
    calls.push(recorded);
    if (init.signal?.aborted) throw init.signal.reason;
    return responder(recorded, calls.length - 1);
  };
  return { calls, fetch };
}

export function makeClient(responder?: Responder, options: ClientOptions = {}) {
  const mock = mockFetch(responder);
  const client = new NexaVoxa({ apiKey: TEST_KEY, baseURL: BASE, fetch: mock.fetch, ...options });
  return { client, calls: mock.calls };
}

export function bodyJSON(request: Recorded): unknown {
  if (typeof request.body !== "string") throw new Error("body is not a string");
  return JSON.parse(request.body);
}

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
