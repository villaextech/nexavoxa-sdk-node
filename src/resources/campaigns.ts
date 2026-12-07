import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  Campaign,
  CampaignCreateParams,
  CampaignListParams,
  CampaignResult,
  CampaignResultListParams,
  ListResponse,
} from "../types";
import { APIResource } from "./resource";

/** Call a list of contacts with one agent, and follow the results. */
export class Campaigns extends APIResource {
  /**
   * Create a campaign: up to 10,000 contacts, each called once (plus `max_retries` for those
   * who do not answer). It is a draft unless you send `start: true`. A sandbox key simulates the
   * run: nobody is called.
   *
   * A request body over 1 MiB (a very large contact list) is not protected by the
   * Idempotency-Key: the client then does not retry it after a timeout or a dropped connection,
   * and before retrying it yourself, check `campaigns.list()` for the campaign.
   */
  create(body: CampaignCreateParams, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.create", { body, options });
  }

  /** Your campaigns, newest first, with status and progress counts. */
  list(
    query: CampaignListParams = {},
    options?: RequestOptions,
  ): PagePromise<Campaign, ListResponse<Campaign>> {
    return this._client.requestPage("campaigns.list", { query, options });
  }

  /** A campaign's status and progress. */
  get(campaignId: number, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.get", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** Delete a draft, completed or cancelled campaign, with its results. */
  delete(campaignId: number, options?: RequestOptions): APIPromise<void> {
    return this._client.request("campaigns.delete", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** Start a draft campaign: now, or at its `scheduled_at`. */
  start(campaignId: number, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.start", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** Pause a running campaign. Calls in progress finish. */
  pause(campaignId: number, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.pause", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** Resume a paused campaign. Nobody already called is called again. */
  resume(campaignId: number, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.resume", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** Cancel a campaign: nothing more is dialled, and everyone left is `cancelled`. */
  cancel(campaignId: number, options?: RequestOptions): APIPromise<Campaign> {
    return this._client.request("campaigns.cancel", {
      params: { campaign_id: campaignId },
      options,
    });
  }

  /** One row per contact, in the order given: how each call went. Pages by the row's `to`. */
  results(
    campaignId: number,
    query: CampaignResultListParams = {},
    options?: RequestOptions,
  ): PagePromise<CampaignResult, ListResponse<CampaignResult>> {
    return this._client.requestPage("campaigns.results", {
      params: { campaign_id: campaignId },
      query,
      options,
    });
  }
}
