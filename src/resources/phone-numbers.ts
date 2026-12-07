import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  AvailableNumber,
  AvailableNumberSearchParams,
  EnableRepliesResult,
  ListResponse,
  PhoneNumber,
  PhoneNumberAssignParams,
  PhoneNumberPurchaseParams,
  PhoneNumberRegisterParams,
  PurchasedNumber,
  ReplyStatus,
  ReplyStatusParams,
} from "../types";
import { APIResource } from "./resource";

/** Inbound numbers: find and buy them, register your own, route each to an agent. */
export class PhoneNumbers extends APIResource {
  /** Your inbound numbers, the agent each routes to, and the `sip_uri` your carrier sends to. */
  list(options?: RequestOptions): PagePromise<PhoneNumber, ListResponse<PhoneNumber>> {
    return this._client.requestPage("phoneNumbers.list", { options });
  }

  /**
   * Register a number you already have with a SIP provider; point the provider at the returned
   * `sip_uri`. Pass `agent_id` to route it straight away.
   */
  register(body: PhoneNumberRegisterParams, options?: RequestOptions): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.register", { body, options });
  }

  /** Numbers you can buy now on your own connected Twilio account. */
  searchAvailable(
    query: AvailableNumberSearchParams = {},
    options?: RequestOptions,
  ): PagePromise<AvailableNumber, ListResponse<AvailableNumber>> {
    return this._client.requestPage("phoneNumbers.searchAvailable", { query, options });
  }

  /**
   * Buy a number on your own Twilio account (Twilio bills you; real with a sandbox key too) and
   * wire it up. Check `wired`, and `routing_error` when you passed `agent_id`.
   */
  purchase(body: PhoneNumberPurchaseParams, options?: RequestOptions): APIPromise<PurchasedNumber> {
    return this._client.request("phoneNumbers.purchase", { body, options });
  }

  /**
   * Route a number to an agent, replacing its route. `numberId` is the trunk id or the number in
   * E.164 (the `+` is encoded for you).
   */
  assign(
    numberId: string,
    body: PhoneNumberAssignParams,
    options?: RequestOptions,
  ): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.assign", {
      params: { number_id: numberId },
      body,
      options,
    });
  }

  /** For up to 10 numbers: whether texts to them come back to your inbox. */
  replyStatus(query: ReplyStatusParams, options?: RequestOptions): APIPromise<ReplyStatus> {
    return this._client.request("phoneNumbers.replyStatus", { query, options });
  }

  /** Send texts that arrive at a number (on your own Twilio account) to your inbox. */
  enableReplies(numberId: string, options?: RequestOptions): APIPromise<EnableRepliesResult> {
    return this._client.request("phoneNumbers.enableReplies", {
      params: { number_id: numberId },
      options,
    });
  }
}
