/**
 * A live call's events (`calls.events`): reading the Server-Sent Events format, ending after
 * `call.ended`, reconnecting with `Last-Event-ID` when the connection drops or goes silent,
 * giving up when reconnects bring nothing, and the errors a caller sees.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APIConnectionError,
  APIResponseValidationError,
  APIUserAbortError,
  ConflictError,
  EventStream,
  NexaVoxaError,
  NotFoundError,
  type CallEvent,
} from "../../src/index";
import { errorResponse, makeClient, type Recorded } from "./helpers";

const CALL_ID = "call_8f3a1c2e9b7d4f60a1e2c3d4";

function event(id: string, name: string, data: object = {}): string {
  const payload = { id, object: "event", event: name, call_id: CALL_ID, created_at: "2026-12-02T15:00:09Z", data };
  return `id: ${id}\nevent: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;
}

/**
 * An event-stream response that sends `chunks` (strings or bytes), then ends, or with
 * `hang: true` stays open. `onCancel` is told when the reader lets go of it.
 */
function streamResponse(
  chunks: Array<string | Uint8Array>,
  { hang = false, onCancel }: { hang?: boolean; onCancel?: () => void } = {},
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      if (!hang) controller.close();
    },
    cancel() {
      onCancel?.();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8", "x-request-id": "req_stream" },
  });
}

async function collect(iterable: AsyncIterable<CallEvent>): Promise<CallEvent[]> {
  const seen: CallEvent[] = [];
  for await (const e of iterable) seen.push(e);
  return seen;
}

/** Settles `promise` without an unhandled rejection while the clock is advanced. */
function settle<T>(promise: PromiseLike<T>) {
  const out: { value?: T; error?: unknown; done: boolean } = { done: false };
  Promise.resolve(promise).then(
    (value) => Object.assign(out, { value, done: true }),
    (error: unknown) => Object.assign(out, { error, done: true }),
  );
  return out;
}

describe("reading events", () => {
  it("yields each event's JSON, skips comments, and ends after call.ended", async () => {
    let read = false;
    const { client, calls } = makeClient(() =>
      streamResponse([
        event("1-1", "call.status", { status: "in_progress" }),
        ": keep-alive\n\n",
        event("1-2", "transcript", { role: "user", text: "Hi", final: true }),
        event("1-3", "call.ended", { status: "completed", disconnect_reason: "user" }),
        event("1-4", "never.read"),
      ], { onCancel: () => (read = true) }),
    );
    const events = await collect(client.calls.events(CALL_ID));
    expect(events.map((e) => e.event)).toEqual(["call.status", "transcript", "call.ended"]);
    expect(events[1]).toEqual({
      id: "1-2",
      object: "event",
      event: "transcript",
      call_id: CALL_ID,
      created_at: "2026-12-02T15:00:09Z",
      data: { role: "user", text: "Hi", final: true },
    });
    expect(calls).toHaveLength(1);
    expect(read).toBe(true); // the connection was let go once call.ended came
  });

  it("sends a GET with the key, Accept: text/event-stream and no Idempotency-Key", async () => {
    const { client, calls } = makeClient(() => streamResponse([event("1", "call.ended")]));
    await collect(client.calls.events(CALL_ID));
    const request = calls[0]!;
    expect(request.method).toBe("GET");
    expect(request.url.pathname).toBe(`/v1/calls/${CALL_ID}/events`);
    expect(request.headers.get("accept")).toBe("text/event-stream");
    expect(request.headers.get("authorization")).toMatch(/^Bearer nxa_test_/);
    expect(request.headers.get("idempotency-key")).toBeNull();
    expect(request.headers.get("last-event-id")).toBeNull();
  });

  it("reads events split anywhere: across chunks, CRLF and CR line ends, multi-byte text", async () => {
    const text = event("2-1", "transcript", { text: "Señor, ¿qué tal? 你好" }).replace(/\n/g, "\r\n");
    const bytes = new TextEncoder().encode(text + event("2-2", "call.ended").replace(/\n/g, "\r"));
    // One byte at a time: every "\r\n" and every multi-byte character is split.
    const chunks = Array.from(bytes, (b) => new Uint8Array([b]));
    const { client } = makeClient(() => streamResponse(chunks));
    const events = await collect(client.calls.events(CALL_ID));
    expect(events.map((e) => e.id)).toEqual(["2-1", "2-2"]);
    expect(events[0]!.data).toEqual({ text: "Señor, ¿qué tal? 你好" });
  });

  it("joins multi-line data with newlines", async () => {
    const payload = JSON.stringify({ id: "3", object: "event", event: "call.ended", data: {} }, null, 1);
    const multi = `id: 3\n${payload.split("\n").map((l) => `data: ${l}`).join("\n")}\n\n`;
    const { client } = makeClient(() => streamResponse([multi]));
    const events = await collect(client.calls.events(CALL_ID));
    expect(events).toHaveLength(1);
    expect(events[0]!.event).toBe("call.ended");
  });

  it("an event whose data is not a JSON object is an APIResponseValidationError", async () => {
    const { client } = makeClient(() => streamResponse(["id: 1\ndata: not json\n\n"]));
    await expect(collect(client.calls.events(CALL_ID))).rejects.toBeInstanceOf(APIResponseValidationError);
  });

  it("an answer that is not an event stream is an APIResponseValidationError at once", async () => {
    const { client } = makeClient(
      () => new Response("<html>Gateway</html>", { status: 200, headers: { "content-type": "text/html" } }),
    );
    const error = await client.calls.events(CALL_ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIResponseValidationError);
    expect(String(error)).toMatch(/text\/event-stream/);
  });

  it("await gives the stream, with the response; withResponse() too", async () => {
    const { client } = makeClient(() => streamResponse([event("1", "call.ended")]));
    const stream = await client.calls.events(CALL_ID);
    expect(stream).toBeInstanceOf(EventStream);
    expect(stream.response.headers.get("x-request-id")).toBe("req_stream");
    expect(stream.lastEventId).toBeNull();
    const events = await collect(stream);
    expect(stream.lastEventId).toBe("1");
    expect(events).toHaveLength(1);
    await expect(collect(stream)).rejects.toBeInstanceOf(NexaVoxaError); // once only

    const { data, requestId } = await client.calls.events(CALL_ID).withResponse();
    expect(data).toBeInstanceOf(EventStream);
    expect(requestId).toBe("req_stream");
  });
});

describe("errors when opening the stream", () => {
  it("a call that is over is a ConflictError with code call_not_live, raised by await", async () => {
    const { client, calls } = makeClient(() =>
      errorResponse(409, "call_not_live", "The call is over and there is nothing more to send."),
    );
    const error = await client.calls.events(CALL_ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("call_not_live");
    expect(calls).toHaveLength(1);
  });

  it("a call that is not yours is a NotFoundError, also when iterated straight away", async () => {
    const { client } = makeClient(() => errorResponse(404, "not_found", "No such call."));
    await expect(collect(client.calls.events(CALL_ID))).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    ["a line break", "1\n2"],
    ["blank", " "],
  ])("a lastEventId with %s is refused before anything is sent (TypeError)", async (_name, id) => {
    const { client, calls } = makeClient();
    await expect(client.calls.events(CALL_ID, { lastEventId: id })).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });
});

describe("reconnecting", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(Math, "random").mockReturnValue(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("opens the stream again after the last event when it ends before call.ended", async () => {
    const { client, calls } = makeClient((_request: Recorded, index: number) =>
      index === 0
        ? streamResponse([event("1-1", "call.status"), event("1-2", "transcript")])
        : streamResponse([event("1-3", "call.ended")]),
    );
    const result = settle(collect(client.calls.events(CALL_ID)));
    await vi.runAllTimersAsync();
    expect(result.value!.map((e) => e.id)).toEqual(["1-1", "1-2", "1-3"]);
    expect(calls.map((c) => c.headers.get("last-event-id"))).toEqual([null, "1-2"]);
  });

  it("carries on from the lastEventId it was opened with", async () => {
    const { client, calls } = makeClient((_request: Recorded, index: number) =>
      index === 0 ? streamResponse([": keep-alive\n\n"]) : streamResponse([event("9", "call.ended")]),
    );
    const result = settle(collect(client.calls.events(CALL_ID, { lastEventId: "8" })));
    await vi.runAllTimersAsync();
    expect(result.value!.map((e) => e.id)).toEqual(["9"]);
    expect(calls.map((c) => c.headers.get("last-event-id"))).toEqual(["8", "8"]);
  });

  it("reconnects after 30 seconds of silence", async () => {
    const { client, calls } = makeClient((_request: Recorded, index: number) =>
      index === 0
        ? streamResponse([event("1", "transcript")], { hang: true })
        : streamResponse([event("2", "call.ended")]),
    );
    const result = settle(collect(client.calls.events(CALL_ID)));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(500); // the backoff before reconnecting
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.get("last-event-id")).toBe("1");
    expect(result.value!.map((e) => e.id)).toEqual(["1", "2"]);
  });

  it("gives up with APIConnectionError after maxRetries reconnects that bring nothing", async () => {
    const { client, calls } = makeClient((_request: Recorded, index: number) =>
      index === 0 ? streamResponse([event("1", "transcript")]) : streamResponse([]),
    );
    const result = settle(collect(client.calls.events(CALL_ID, {}, { maxRetries: 2 })));
    await vi.runAllTimersAsync();
    // The first connection, then 3 that bring nothing: 1 after progress, and 2 retries.
    expect(calls).toHaveLength(4);
    expect(result.error).toBeInstanceOf(APIConnectionError);
    expect(String(result.error)).toMatch(/closed before `call.ended`/);
  });

  it("ends quietly when the reconnect finds the call over (409 call_not_live)", async () => {
    const { client, calls } = makeClient((_request: Recorded, index: number) =>
      index === 0
        ? streamResponse([event("1", "transcript")])
        : errorResponse(409, "call_not_live", "The call is over."),
    );
    const result = settle(collect(client.calls.events(CALL_ID)));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(result.error).toBeUndefined();
    expect(result.value!.map((e) => e.id)).toEqual(["1"]);
  });

  it("a connection error when opening is retried like any GET", async () => {
    let n = 0;
    const { client, calls } = makeClient(() => {
      n += 1;
      if (n === 1) throw new TypeError("fetch failed");
      if (n === 2) return errorResponse(503, "unavailable", "Live calls can't be reached.");
      return streamResponse([event("1", "call.ended")]);
    });
    const result = settle(collect(client.calls.events(CALL_ID)));
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(3);
    expect(result.value!.map((e) => e.id)).toEqual(["1"]);
  });
});

describe("stopping", () => {
  it("breaking out of the loop lets go of the connection", async () => {
    let cancelled = false;
    const { client } = makeClient(() =>
      streamResponse([event("1", "transcript"), event("2", "transcript")], {
        hang: true,
        onCancel: () => (cancelled = true),
      }),
    );
    for await (const e of client.calls.events(CALL_ID)) {
      expect(e.id).toBe("1");
      break;
    }
    expect(cancelled).toBe(true);
  });

  it("close() ends the loop without an error, also while it waits for the next event", async () => {
    let cancelled = false;
    const { client, calls } = makeClient(() =>
      streamResponse([event("1", "transcript")], { hang: true, onCancel: () => (cancelled = true) }),
    );
    const stream = await client.calls.events(CALL_ID);
    const seen: string[] = [];
    const loop = (async () => {
      for await (const e of stream) seen.push(e.id);
    })();
    await new Promise((resolve) => setTimeout(resolve, 20));
    stream.close();
    await loop;
    expect(seen).toEqual(["1"]);
    expect(cancelled).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("the request's signal stops it with APIUserAbortError", async () => {
    const controller = new AbortController();
    const { client } = makeClient(() => streamResponse([event("1", "transcript")], { hang: true }));
    const seen: string[] = [];
    const loop = (async () => {
      for await (const e of client.calls.events(CALL_ID, {}, { signal: controller.signal })) {
        seen.push(e.id);
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();
    await expect(loop).rejects.toBeInstanceOf(APIUserAbortError);
    expect(seen).toEqual(["1"]);
  });
});
