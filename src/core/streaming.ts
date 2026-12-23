import { APIPromise } from "./api-promise";
import {
  APIConnectionError,
  APIResponseValidationError,
  APIUserAbortError,
  ConflictError,
  NexaVoxaError,
} from "./errors";
import { sleep } from "./runtime";

/**
 * How long a stream may stay silent before it counts as dropped. The API sends a comment line
 * every 15 seconds, and says to reconnect after 30 seconds of nothing.
 */
export const STREAM_IDLE_TIMEOUT_MS = 30_000;

/** One open connection to an event stream. @internal */
export interface StreamConnection {
  response: Response;
  /** Closes the connection. */
  abort: () => void;
}

/** Opens the stream again, after the event with id `lastEventId`. @internal */
export type OpenStream = (lastEventId: string | null) => Promise<StreamConnection>;

/** One Server-Sent Event, before its data is parsed. @internal */
interface RawEvent {
  id: string | null;
  data: string;
}

/** What `read` throws when {@link EventStream.close} was called. */
class Closed extends Error {}

/**
 * The events of a live call, as they happen (`calls.events`). Iterate it once with
 * `for await`; it ends after the call's last event, `call.ended`.
 *
 * When the connection drops or goes silent for 30 seconds before then (the API also closes a
 * stream after an hour), it reconnects with `Last-Event-ID` and carries on where it stopped. It
 * gives up with an {@link APIConnectionError} once `maxRetries` reconnects in a row have brought
 * no new event. Breaking out of the loop, {@link close}, or the request's `signal` closes it.
 */
export class EventStream<Event extends { id?: unknown; event?: unknown }>
  implements AsyncIterable<Event>
{
  #connection: StreamConnection | null;
  readonly #open: OpenStream;
  readonly #endEvent: string;
  readonly #maxReconnects: number;
  readonly #signal: AbortSignal | undefined;
  readonly #closer = new AbortController();
  readonly #backoff: (attempt: number) => number;
  #lastEventId: string | null;
  #response: Response;
  #started = false;

  /** @internal */
  constructor(init: {
    connection: StreamConnection;
    open: OpenStream;
    endEvent: string;
    lastEventId: string | null;
    maxReconnects: number;
    signal: AbortSignal | undefined;
    backoff: (attempt: number) => number;
  }) {
    this.#connection = init.connection;
    this.#response = init.connection.response;
    this.#open = init.open;
    this.#endEvent = init.endEvent;
    this.#lastEventId = init.lastEventId;
    this.#maxReconnects = init.maxReconnects;
    this.#signal = init.signal;
    this.#backoff = init.backoff;
  }

  /**
   * The id of the last event read (or the `lastEventId` the stream was opened with). Pass it as
   * `lastEventId` to `calls.events` to carry on from there in a new stream.
   */
  get lastEventId(): string | null {
    return this.#lastEventId;
  }

  /** The HTTP response of the current connection. */
  get response(): Response {
    return this.#response;
  }

  /** Closes the stream: a loop reading it ends, without an error. */
  close(): void {
    this.#closer.abort();
    this.#connection?.abort();
    this.#connection = null;
  }

  get #closed(): boolean {
    return this.#closer.signal.aborted;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Event, void, undefined> {
    if (this.#started) {
      throw new NexaVoxaError("This event stream is already being read: iterate it only once.");
    }
    this.#started = true;
    // Connections in a row that brought no new event.
    let fruitless = 0;
    try {
      for (;;) {
        const connection = this.#connection;
        if (connection === null || this.#closed) return;
        let progressed = false;
        let dropped: unknown;
        try {
          for await (const raw of readEvents(connection, this.#signal, this.#closer.signal)) {
            const event = parseEvent<Event>(raw, connection.response);
            const id = raw.id ?? (typeof event.id === "string" ? event.id : null);
            if (id !== null) this.#lastEventId = id;
            progressed = true;
            yield event;
            if (event.event === this.#endEvent || this.#closed) return;
          }
        } catch (error) {
          if (error instanceof Closed || this.#closed) return;
          if (error instanceof APIResponseValidationError || error instanceof APIUserAbortError) {
            throw error;
          }
          dropped = error;
        } finally {
          connection.abort();
        }
        this.#connection = null;

        // The connection ended before the call did: open it again after the last event.
        fruitless = progressed ? 0 : fruitless + 1;
        if (fruitless > this.#maxReconnects) {
          throw new APIConnectionError(
            `The event stream closed before \`${this.#endEvent}\`` +
              (dropped === undefined ? "" : ` (${describe(dropped)})`) +
              `, after ${fruitless} connection${fruitless === 1 ? "" : "s"} in a row with no new ` +
              "event. Open it again with `lastEventId` to carry on.",
            { cause: dropped },
          );
        }
        try {
          await pause(this.#backoff(fruitless), this.#signal, this.#closer.signal);
        } catch (reason) {
          if (this.#closed) return;
          throw new APIUserAbortError(undefined, { cause: reason });
        }
        let next: StreamConnection;
        try {
          next = await this.#open(this.#lastEventId);
        } catch (error) {
          // Over, and its events are no longer kept: read the call itself for the rest.
          if (error instanceof ConflictError && error.code === "call_not_live") return;
          throw error;
        }
        if (this.#closed) {
          next.abort();
          return;
        }
        this.#connection = next;
        this.#response = next.response;
      }
    } finally {
      this.#connection?.abort();
      this.#connection = null;
    }
  }
}

/**
 * A Promise for an {@link EventStream} that settles once the API has answered (so a 404 or a
 * 409 `call_not_live` is thrown by `await`), and which you can also iterate straight away:
 *
 * ```ts
 * for await (const event of client.calls.events(callId)) { ... }
 * ```
 */
export class EventStreamPromise<Event extends { id?: unknown; event?: unknown }>
  extends APIPromise<EventStream<Event>>
  implements AsyncIterable<Event>
{
  async *[Symbol.asyncIterator](): AsyncGenerator<Event, void, undefined> {
    const stream = await this;
    yield* stream;
  }
}

function parseEvent<Event>(raw: RawEvent, response: Response): Event {
  try {
    const parsed = JSON.parse(raw.data) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Event;
    }
  } catch {
    // Reported below.
  }
  throw new APIResponseValidationError({
    status: response.status,
    body: raw.data,
    headers: response.headers,
    message: "An event's data is not a JSON object.",
  });
}

/**
 * The events of one connection, per the Server-Sent Events format: `field: value` lines, an
 * event ended by a blank line, comment lines (`: keep-alive`) skipped. Throws when the
 * connection drops, or when nothing at all arrives for {@link STREAM_IDLE_TIMEOUT_MS}.
 */
async function* readEvents(
  connection: StreamConnection,
  signal: AbortSignal | undefined,
  closer: AbortSignal,
): AsyncGenerator<RawEvent, void, undefined> {
  const body = connection.response.body;
  if (body === null) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let data: string[] = [];
  let id: string | null = null;
  let done = false;
  try {
    while (!done) {
      const chunk = await read(reader, signal, closer);
      if (chunk === null) {
        done = true;
        buffer += decoder.decode();
      } else {
        buffer += decoder.decode(chunk, { stream: true });
      }
      for (;;) {
        const end = buffer.search(/[\r\n]/);
        if (end === -1) break;
        // A "\r" at the very end may be the first half of a "\r\n" still on its way.
        if (buffer[end] === "\r" && end === buffer.length - 1 && !done) break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(buffer[end] === "\r" && buffer[end + 1] === "\n" ? end + 2 : end + 1);
        if (line === "") {
          if (data.length > 0) yield { id, data: data.join("\n") };
          data = [];
          id = null;
          continue;
        }
        if (line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        let value = colon === -1 ? "" : line.slice(colon + 1);
        if (value.startsWith(" ")) value = value.slice(1);
        if (field === "data") data.push(value);
        else if (field === "id" && !value.includes("\0")) id = value;
      }
    }
    // An event without the blank line that ends it is incomplete: dropped, as the format says.
  } finally {
    reader.cancel().catch(() => undefined);
    connection.abort();
  }
}

/**
 * The next chunk, or null at the end. Throws when the connection drops, after
 * {@link STREAM_IDLE_TIMEOUT_MS} of silence, when `signal` aborts or the stream is closed.
 */
async function read(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
  closer: AbortSignal,
): Promise<Uint8Array | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners: Array<[AbortSignal, () => void]> = [];
  try {
    const stop = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new APIConnectionError(
              `The event stream sent nothing for ${STREAM_IDLE_TIMEOUT_MS / 1000} seconds.`,
            ),
          ),
        STREAM_IDLE_TIMEOUT_MS,
      );
      const watch = (target: AbortSignal | undefined, error: () => Error) => {
        if (!target) return;
        const onAbort = () => reject(error());
        if (target.aborted) onAbort();
        else {
          target.addEventListener("abort", onAbort, { once: true });
          listeners.push([target, onAbort]);
        }
      };
      watch(closer, () => new Closed());
      watch(signal, () => new APIUserAbortError(undefined, { cause: signal?.reason }));
    });
    const result = await Promise.race([reader.read(), stop]);
    return result.done ? null : result.value;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    for (const [target, onAbort] of listeners) target.removeEventListener("abort", onAbort);
  }
}

/** Waits `ms`, or rejects as soon as `signal` or `closer` aborts. */
async function pause(ms: number, signal: AbortSignal | undefined, closer: AbortSignal): Promise<void> {
  if (!signal) return sleep(ms, closer);
  const both = new AbortController();
  const abort = () => both.abort();
  signal.addEventListener("abort", abort, { once: true });
  closer.addEventListener("abort", abort, { once: true });
  if (signal.aborted || closer.aborted) abort();
  try {
    await sleep(ms, both.signal);
  } finally {
    signal.removeEventListener("abort", abort);
    closer.removeEventListener("abort", abort);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
