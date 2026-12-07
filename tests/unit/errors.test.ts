import { describe, expect, it } from "vitest";
import {
  APIError,
  APIResponseValidationError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InsufficientBalanceError,
  InternalServerError,
  NexaVoxaError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
} from "../../src/index";
import { errorResponse, jsonResponse, makeClient } from "./helpers";

async function failWith(response: () => Response): Promise<APIError> {
  const { client } = makeClient(response, { maxRetries: 0 });
  try {
    await client.agents.get(1);
  } catch (error) {
    return error as APIError;
  }
  throw new Error("expected an error");
}

describe("error mapping", () => {
  it.each([
    [400, "bad_request", BadRequestError],
    [401, "unauthorized", AuthenticationError],
    [402, "insufficient_balance", InsufficientBalanceError],
    [403, "insufficient_scope", PermissionDeniedError],
    [404, "not_found", NotFoundError],
    [409, "conflict", ConflictError],
    [422, "validation_error", UnprocessableEntityError],
    [429, "rate_limited", RateLimitError],
    [500, "internal_error", InternalServerError],
    [502, "upstream_error", InternalServerError],
    [503, "unavailable", InternalServerError],
  ])("%i %s -> %o", async (status, code, ErrorClass) => {
    const error = await failWith(() => errorResponse(status, code, "Words for people."));
    expect(error).toBeInstanceOf(ErrorClass);
    expect(error).toBeInstanceOf(APIError);
    expect(error).toBeInstanceOf(NexaVoxaError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe((ErrorClass as { name: string }).name);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(error.apiMessage).toBe("Words for people.");
    expect(error.requestId).toBe("req_from_body");
    expect(error.message).toBe(`${status} ${code}: Words for people. (request req_from_body)`);
  });

  it("other statuses are a plain APIError (411, 413, 415)", async () => {
    for (const [status, code] of [
      [411, "length_required"],
      [413, "file_too_large"],
      [415, "unsupported_file_type"],
    ] as const) {
      const error = await failWith(() => errorResponse(status, code));
      expect(error.constructor).toBe(APIError);
      expect(error.code).toBe(code);
    }
  });

  it("carries errors[], the raw body and the headers", async () => {
    const error = await failWith(() =>
      errorResponse(
        422,
        "missing_variables",
        "Pass a value for each placeholder.",
        { errors: [{ field: "variables.first_name", message: "No value.", name: "first_name" }] },
        { "x-ratelimit-remaining": "7" },
      ),
    );
    expect(error.errors).toEqual([
      { field: "variables.first_name", message: "No value.", name: "first_name" },
    ]);
    expect(error.body).toMatchObject({ detail: "Pass a value for each placeholder." });
    expect(error.headers.get("x-ratelimit-remaining")).toBe("7");
  });

  it("takes the request id from X-Request-Id when the body has none", async () => {
    const error = await failWith(() =>
      jsonResponse(404, { error: { code: "not_found", message: "No agent 1.", status: 404 } }, {
        "x-request-id": "req_header_only",
      }),
    );
    expect(error.requestId).toBe("req_header_only");
  });

  it("reads the older {detail} shape", async () => {
    const error = await failWith(() =>
      new Response(JSON.stringify({ detail: "Not Found" }), { status: 404 }),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.code).toBeNull();
    expect(error.apiMessage).toBe("Not Found");
    expect(error.requestId).toBeNull();
  });

  it("survives a body that is not JSON (a proxy's HTML page)", async () => {
    const error = await failWith(
      () => new Response("<html>502 Bad Gateway</html>", { status: 502, headers: { "x-request-id": "req_p" } }),
    );
    expect(error).toBeInstanceOf(InternalServerError);
    expect(error.body).toBe("<html>502 Bad Gateway</html>");
    expect(error.code).toBeNull();
    expect(error.requestId).toBe("req_p");
    expect(error.message).toBe("HTTP 502: 502 Bad Gateway (request req_p)");
    expect(error.apiMessage).toBeNull();
  });

  it("keeps at most 200 characters of an HTML body, with the markup and scripts taken out", async () => {
    const html =
      "<!DOCTYPE html><html><head><style>body{color:red}</style><script>var secret = 1;</script>" +
      "<title>Gateway</title></head><body><h1>Gateway   Timeout</h1><p>" +
      "x".repeat(600) +
      "</p></body></html>";
    const error = await failWith(() => new Response(html, { status: 504 }));
    expect(error).toBeInstanceOf(InternalServerError);
    expect(error.message.startsWith("HTTP 504: Gateway Gateway Timeout x")).toBe(true);
    expect(error.message).not.toMatch(/[<>]|secret|color:red/);
    expect(error.message.length).toBeLessThanOrEqual("HTTP 504: ".length + 200);
    expect(error.body).toBe(html); // the whole body is still there to inspect
  });

  it("an empty non-JSON error body says just the status", async () => {
    const error = await failWith(() => new Response("", { status: 503 }));
    expect(error.message).toBe("HTTP 503");
  });

  it("a 2xx that is not JSON is an APIResponseValidationError (a NexaVoxaError), not a crash", async () => {
    const { client } = makeClient(
      () => new Response("<html><b>OK</b></html>", { status: 200, headers: { "x-request-id": "req_v" } }),
    );
    const error = await client.agents.get(1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIResponseValidationError);
    expect(error).toBeInstanceOf(NexaVoxaError);
    expect(error).not.toBeInstanceOf(APIError);
    expect(error).toMatchObject({ status: 200, requestId: "req_v", body: "<html><b>OK</b></html>" });
    expect((error as Error).message).toBe("HTTP 200: The response is not JSON. Got: OK (request req_v)");
  });

  it("a list without a data array is an APIResponseValidationError", async () => {
    const { client } = makeClient(() => jsonResponse(200, { object: "list", items: [] }));
    const error = await client.agents.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIResponseValidationError);
    expect(error).toMatchObject({ status: 200, requestId: "req_from_header" });
  });

  it("carries Retry-After in seconds on any API error", async () => {
    const error = await failWith(() =>
      errorResponse(429, "rate_limited", "Slow down.", {}, { "retry-after": "17" }),
    );
    expect(error.retryAfter).toBe(17);
    const none = await failWith(() => errorResponse(404, "not_found"));
    expect(none.retryAfter).toBeNull();
  });

  it("insufficient_scope is a PermissionDeniedError you can branch on", async () => {
    const error = await failWith(() =>
      errorResponse(403, "insufficient_scope", "This API key does not have the agents:read scope."),
    );
    expect(error instanceof PermissionDeniedError && error.code === "insufficient_scope").toBe(true);
  });
});
