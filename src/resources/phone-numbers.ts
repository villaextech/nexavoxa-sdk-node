import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  AvailableNumber,
  AvailableNumberSearchParams,
  EnableRepliesResult,
  InboundConfigTestParams,
  InboundConfigTestResult,
  ListResponse,
  PhoneNumber,
  PhoneNumberAssignParams,
  PhoneNumberPurchaseParams,
  PhoneNumberRegisterParams,
  PhoneNumberUpdateParams,
  PurchasedNumber,
  ReplyStatus,
  ReplyStatusParams,
} from "../types";
import { APIResource } from "./resource";

/**
 * Inbound numbers: find and buy them, register your own, route each to an agent, or let your
 * server pick the agent for each call (the inbound config webhook).
 *
 * `numberId` is the number's `id` (a trunk id, `ST_...`) or the number itself in E.164 (the `+`
 * is encoded for you).
 */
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

  /**
   * One of your numbers: the agent its calls reach, its `sip_uri`, and its inbound config
   * webhook with the last failure, if any.
   */
  get(numberId: string, options?: RequestOptions): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.get", { params: { number_id: numberId }, options });
  }

  /**
   * Rename a number, or set its inbound config webhook: with `inbound_config_url`, each inbound
   * call first asks your server which agent answers (it has 3 seconds; if it fails, the number's
   * own agent answers). The first time, the answer carries `inbound_config_secret`, shown only
   * once. `inbound_config_url: null` turns the webhook off. Only the fields you set are sent.
   */
  update(
    numberId: string,
    body: PhoneNumberUpdateParams,
    options?: RequestOptions,
  ): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.update", {
      params: { number_id: numberId },
      body,
      options,
    });
  }

  /**
   * Remove a number from NexaVoxa: its route, trunk and settings. It does NOT cancel the number
   * with your carrier: one on your Twilio account stays yours, and billed, until you release it
   * there. Real with a sandbox key too.
   */
  delete(numberId: string, options?: RequestOptions): APIPromise<void> {
    return this._client.request("phoneNumbers.delete", {
      params: { number_id: numberId },
      options,
    });
  }

  /**
   * Stop routing a number to its agent: its calls are no longer answered. It keeps its name and
   * settings; {@link assign} routes it again.
   */
  unassign(numberId: string, options?: RequestOptions): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.unassign", {
      params: { number_id: numberId },
      options,
    });
  }

  /**
   * A new signing secret for the inbound config webhook, in `inbound_config_secret`, shown only
   * this once. Requests are signed with it from now on; the old one stops working at once.
   */
  rotateInboundConfigSecret(numberId: string, options?: RequestOptions): APIPromise<PhoneNumber> {
    return this._client.request("phoneNumbers.rotateInboundConfigSecret", {
      params: { number_id: numberId },
      options,
    });
  }

  /**
   * Send the inbound config webhook a signed sample call and see what a real call would do: the
   * agent that would answer, with its variables, or why the number's own agent would. No call is
   * placed and nothing is charged. `from` is the sample caller (null: a hidden number).
   */
  testInboundConfig(
    numberId: string,
    body?: InboundConfigTestParams,
    options?: RequestOptions,
  ): APIPromise<InboundConfigTestResult> {
    return this._client.request("phoneNumbers.testInboundConfig", {
      params: { number_id: numberId },
      body,
      options,
    });
  }
}
