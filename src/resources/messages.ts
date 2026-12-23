import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  ListResponse,
  Message,
  MessageListParams,
  MessageSendParams,
  OptOutStatus,
  OptOutStatusParams,
} from "../types";
import { APIResource } from "./resource";

/** Text messages (SMS) from your own Twilio number: send them, follow them, list them. */
export class Messages extends APIResource {
  /**
   * Text `to` from the Twilio number you connected (Twilio charges you for it). A new number is
   * added to your contacts. Someone who replied STOP is not texted: that is a `ConflictError`
   * with code `recipient_opted_out`. A text Twilio refuses still comes back, with `status`
   * `failed` and the reason in `error`; otherwise `status` starts as `queued` (follow it with
   * {@link get}). A sandbox key gets a simulated message: nothing is sent or stored.
   *
   * An `Idempotency-Key` is sent and reused on the client's retries, so a retry can't text the
   * person twice. Pass your own with `{ idempotencyKey }` to retry safely yourself.
   */
  send(body: MessageSendParams, options?: RequestOptions): APIPromise<Message> {
    return this._client.request("messages.send", { body, options });
  }

  /**
   * Every text to or from your contacts, newest first, whoever sent it. Filters combine and
   * apply to every page. Texts you receive are listed once replies are on for the number
   * (`phoneNumbers.enableReplies`).
   */
  list(
    query: MessageListParams = {},
    options?: RequestOptions,
  ): PagePromise<Message, ListResponse<Message>> {
    return this._client.requestPage("messages.list", { query, options });
  }

  /** A text and its delivery status: `queued`, `sent`, `delivered`, `failed` or `received`. */
  get(messageId: number, options?: RequestOptions): APIPromise<Message> {
    return this._client.request("messages.get", { params: { message_id: messageId }, options });
  }

  /**
   * Whether `number` replied STOP to you, so {@link send} refuses it. Only they can undo it, by
   * texting START.
   */
  optOutStatus(query: OptOutStatusParams, options?: RequestOptions): APIPromise<OptOutStatus> {
    return this._client.request("messages.optOutStatus", { query, options });
  }
}
