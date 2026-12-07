import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { Balance, TopUpLink, TopUpLinkCreateParams, Usage, UsageParams } from "../types";
import { APIResource } from "./resource";

/** A Date as the UTC day the API takes (`YYYY-MM-DD`). */
function utcDay(value: string | Date | null | undefined): string | null | undefined {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

/** Your balance, what you were charged, and card top-up links. */
export class Billing extends APIResource {
  /** Your prepaid balance (USD cents), free credit to claim, and auto-reload settings. */
  balance(options?: RequestOptions): APIPromise<Balance> {
    return this._client.request("billing.balance", { options });
  }

  /** What you were charged, by UTC day or by agent. Default: the last 30 days, by day. */
  usage(query: UsageParams = {}, options?: RequestOptions): APIPromise<Usage> {
    return this._client.request("billing.usage", {
      query: { ...query, from: utcDay(query.from), to: utcDay(query.to) },
      options,
    });
  }

  /**
   * A card payment link (Stripe Checkout) for a person to open and pay; the balance is
   * credited when they do. A sandbox key gets a placeholder link.
   */
  createTopUpLink(body: TopUpLinkCreateParams, options?: RequestOptions): APIPromise<TopUpLink> {
    return this._client.request("billing.createTopUpLink", { body, options });
  }
}
