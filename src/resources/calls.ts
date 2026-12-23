import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type { EventStreamPromise } from "../core/streaming";
import type {
  BrowserCallCreateParams,
  Call,
  CallAction,
  CallCreateParams,
  CallErasure,
  CallEvent,
  CallEventsParams,
  CallListParams,
  CallMuteParams,
  CallOutcomeSetParams,
  CallRecording,
  CallSayParams,
  CallTransferParams,
  ListResponse,
  WebCall,
  WebCallCreateParams,
} from "../types";
import { APIResource } from "./resource";

/**
 * Phone calls and browser calls: place them, follow and control them while they run, read and
 * erase what was said.
 */
export class Calls extends APIResource {
  /**
   * Place an outbound call: your agent calls `to`. Returns at once; follow the call with
   * {@link get} or the `call.*` webhooks. A sandbox key dials nothing and returns a finished,
   * simulated call.
   *
   * An `Idempotency-Key` is sent and reused on the client's retries. The client retries this
   * only when the API refused it (429, 503), never received it, or when a timed-out request can
   * be replayed by its key; a 5xx is raised, not retried. Pass your own key with
   * `{ idempotencyKey }` to retry safely yourself (the API keeps the first answer for 24 hours).
   */
  create(body: CallCreateParams, options?: RequestOptions): APIPromise<Call> {
    return this._client.request("calls.create", { body, options });
  }

  /** Your calls, newest first. Filters combine and apply to every page. */
  list(query: CallListParams = {}, options?: RequestOptions): PagePromise<Call, ListResponse<Call>> {
    return this._client.requestPage("calls.list", { query, options });
  }

  /** A call: status, cost, transcript, summary, sentiment and captured data. */
  get(callId: string, options?: RequestOptions): APIPromise<Call> {
    return this._client.request("calls.get", { params: { call_id: callId }, options });
  }

  /**
   * Erase what was said on a call (a GDPR or CCPA deletion request): its recording, transcript,
   * summary, sentiment and personalisation, and the webhook deliveries that carried them.
   *
   * This does NOT hang up a call in progress. The call record stays, with its duration and cost.
   */
  erase(callId: string, options?: RequestOptions): APIPromise<CallErasure> {
    return this._client.request("calls.erase", { params: { call_id: callId }, options });
  }

  /**
   * A short-lived link (five minutes) to the call's recording, an OGG file. Fetch a fresh link
   * each time rather than storing one. A call with no recording is a `NotFoundError`.
   */
  recording(callId: string, options?: RequestOptions): APIPromise<CallRecording> {
    return this._client.request("calls.recording", { params: { call_id: callId }, options });
  }

  /** Set what a call achieved. It always wins over the automatic analysis. */
  setOutcome(
    callId: string,
    body: CallOutcomeSetParams,
    options?: RequestOptions,
  ): APIPromise<Call> {
    return this._client.request("calls.setOutcome", {
      params: { call_id: callId },
      body,
      options,
    });
  }

  /**
   * Start a browser call from your server: pass the returned `url` and `token` to the page,
   * which joins with livekit-client within five minutes. Billed like any call.
   */
  createWeb(body: WebCallCreateParams, options?: RequestOptions): APIPromise<WebCall> {
    return this._client.request("calls.createWeb", { body, options });
  }

  /**
   * Start a browser call from a web page, with a publishable key (`pk_...`) in the body and no
   * API key. Meant to run in the browser, on one of the key's `allowed_origins`:
   *
   * ```ts
   * const client = new NexaVoxa({ apiKey: null });
   * const call = await client.calls.createBrowser({ public_key: "pk_..." });
   * ```
   *
   * Sent as `text/plain` JSON, which a browser sends without a CORS preflight. It takes no
   * Idempotency-Key, so a request that may have reached the API is not retried: only a 429, or a
   * connection that could not be opened, is.
   */
  createBrowser(body: BrowserCallCreateParams, options?: RequestOptions): APIPromise<WebCall> {
    return this._client.request("calls.createBrowser", { body, bodyType: "text", options });
  }

  /**
   * Follow a live call as it happens: everything since it began, then each event live, ending
   * after `call.ended` (the transcript, cost and outcome are then on {@link get}).
   *
   * ```ts
   * for await (const event of client.calls.events(callId)) {
   *   if (event.event === "transcript" && event.data.final) console.log(event.data.text);
   * }
   * ```
   *
   * `await` it first to catch a refusal before reading: a call that is over is a
   * `ConflictError` with code `call_not_live`. When the connection drops or goes silent for 30
   * seconds, the stream reconnects after the last event (`Last-Event-ID`) by itself, and gives
   * up with an `APIConnectionError` once `maxRetries` reconnects in a row bring nothing new.
   * Each event is a {@link CallEvent}; ignore kinds you do not know. A sandbox key follows only
   * its own simulated calls.
   */
  events(
    callId: string,
    params: CallEventsParams = {},
    options?: RequestOptions,
  ): EventStreamPromise<CallEvent> {
    return this._client.requestStream<CallEvent>("calls.events", {
      params: { call_id: callId },
      lastEventId: params.lastEventId,
      endEvent: "call.ended",
      options,
    });
  }

  /**
   * Hang up a live call at once, even mid-sentence (it also stops a call that is still ringing).
   * To say goodbye first, use {@link say} with `end_after: true`. A call that is over is a
   * `ConflictError` with code `call_not_live`.
   */
  end(callId: string, options?: RequestOptions): APIPromise<CallAction> {
    return this._client.request("calls.end", { params: { call_id: callId }, options });
  }

  /**
   * Have the agent say `text` on a live call, in its own voice; the conversation goes on from
   * there. `interrupt: true` cuts off what it is saying; `end_after: true` hangs up once it is
   * said. Returns once the line is queued, not once it is said. A muted agent is a
   * `ConflictError` with code `agent_muted`.
   *
   * The command waits up to five seconds for the agent; a 504 `agent_timeout` is retried with
   * the same Idempotency-Key, and the agent says it once.
   */
  say(callId: string, body: CallSayParams, options?: RequestOptions): APIPromise<CallAction> {
    return this._client.request("calls.say", { params: { call_id: callId }, body, options });
  }

  /**
   * Pass the caller to a phone number (E.164) or a SIP address (`sip:sales@example.com`), after
   * the agent's `message` if you send one. Returns once the transfer has started: how it went is
   * a `call.transfer` event (see {@link events}). Phone calls only: a browser call is a
   * `ConflictError` with code `cannot_transfer`.
   */
  transfer(
    callId: string,
    body: CallTransferParams,
    options?: RequestOptions,
  ): APIPromise<CallAction> {
    return this._client.request("calls.transfer", { params: { call_id: callId }, body, options });
  }

  /**
   * Mute the agent (the default: it stops talking but keeps listening) or, with
   * `{ target: "caller" }`, the caller (the agent no longer hears them). A muted call is still
   * billed and its maximum length still applies.
   */
  mute(callId: string, body?: CallMuteParams, options?: RequestOptions): APIPromise<CallAction> {
    return this._client.request("calls.mute", { params: { call_id: callId }, body, options });
  }

  /** Undo {@link mute} for the same `target` (`agent` by default). */
  unmute(callId: string, body?: CallMuteParams, options?: RequestOptions): APIPromise<CallAction> {
    return this._client.request("calls.unmute", { params: { call_id: callId }, body, options });
  }
}
