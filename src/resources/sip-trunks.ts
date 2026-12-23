import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type { ListResponse, SipTrunk, SipTrunkCreateParams } from "../types";
import { APIResource } from "./resource";

/**
 * The outbound SIP trunks your agents call out on: what `from_trunk_id` names in
 * `calls.create` and `campaigns.create`. Changes here are real with a sandbox key too.
 */
export class SipTrunks extends APIResource {
  /** Your outbound trunks. A call without `from_trunk_id` uses the first one. */
  list(options?: RequestOptions): PagePromise<SipTrunk, ListResponse<SipTrunk>> {
    return this._client.requestPage("sipTrunks.list", { options });
  }

  /**
   * Connect a trunk at your SIP provider so agents can call out on it: its `address` (no
   * `sip:` in front), the `phone_number` calls are placed from, and the `auth_username` and
   * `auth_password` it asks for, if any. Nothing is dialled to check it: a wrong address or
   * password shows up as a failed call.
   */
  create(body: SipTrunkCreateParams, options?: RequestOptions): APIPromise<SipTrunk> {
    return this._client.request("sipTrunks.create", { body, options });
  }

  /** One of your outbound trunks. Its password is never returned: see `has_password`. */
  get(trunkId: string, options?: RequestOptions): APIPromise<SipTrunk> {
    return this._client.request("sipTrunks.get", { params: { trunk_id: trunkId }, options });
  }

  /**
   * Remove a trunk from NexaVoxa; nothing changes at your SIP provider. Refused (a
   * `ConflictError`) while a scheduled, running or paused campaign calls from it.
   */
  delete(trunkId: string, options?: RequestOptions): APIPromise<void> {
    return this._client.request("sipTrunks.delete", { params: { trunk_id: trunkId }, options });
  }
}
