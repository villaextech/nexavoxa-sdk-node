import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  BrowserCallCreateParams,
  Call,
  CallCreateParams,
  CallErasure,
  CallListParams,
  CallOutcomeSetParams,
  CallRecording,
  ListResponse,
  WebCall,
  WebCallCreateParams,
} from "../types";
import { APIResource } from "./resource";

/** Phone calls and browser calls: place them, follow them, read and erase what was said. */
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
}
