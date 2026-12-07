import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import {
  verifyWebhook,
  type VerifyOptions,
  type WebhookPayload,
} from "../core/webhook-signature";
import type {
  DeliveryListParams,
  ListResponse,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointCreateParams,
  WebhookEndpointList,
  WebhookEndpointUpdateParams,
  WebhookEvent,
  WebhookEventType,
  WebhookEventTypeList,
  WebhookTestParams,
  WebhookTestResult,
} from "../types";
import { APIResource } from "./resource";

/** Signed POSTs to your server when calls start, end or fail, and more. */
export class Webhooks extends APIResource {
  /** The URLs events are sent to. */
  readonly endpoints: WebhookEndpoints = new WebhookEndpoints(this._client);
  /** What was sent to an endpoint, and what came back. */
  readonly deliveries: WebhookDeliveries = new WebhookDeliveries(this._client);

  /** Every event you can subscribe to, and what it means. */
  listEvents(options?: RequestOptions): PagePromise<WebhookEventType, WebhookEventTypeList> {
    return this._client.requestPage("webhooks.listEvents", { options });
  }

  /**
   * Check that a delivery came from NexaVoxa and return its event. Pass the RAW body (not
   * parsed JSON), the `X-NexaVoxa-Signature` header and the endpoint's `whsec_...` secret.
   * Throws `WebhookVerificationError` when the signature is missing, wrong or older than
   * `tolerance` seconds (default 300). Needs no API key, and makes no request.
   */
  verify<Data = Record<string, unknown>>(
    payload: WebhookPayload,
    signatureHeader: string | string[] | null | undefined,
    secret: string,
    options?: VerifyOptions,
  ): Promise<WebhookEvent<Data>> {
    return verifyWebhook<Data>(payload, signatureHeader, secret, options);
  }
}

export class WebhookEndpoints extends APIResource {
  /**
   * Subscribe an `https://` URL to `events` (or `["*"]`, the default, for every event now and
   * later). The answer carries the signing `secret`, shown only this once: store it.
   */
  create(
    body: WebhookEndpointCreateParams,
    options?: RequestOptions,
  ): APIPromise<WebhookEndpoint> {
    return this._client.request("webhooks.endpoints.create", { body, options });
  }

  /** Your webhook endpoints. The page's `body.events` lists every event name. */
  list(options?: RequestOptions): PagePromise<WebhookEndpoint, WebhookEndpointList> {
    return this._client.requestPage("webhooks.endpoints.list", { options });
  }

  /** Change the URL, events or description, or turn the endpoint off (`enabled: false`) and on. */
  update(
    endpointId: string,
    body: WebhookEndpointUpdateParams,
    options?: RequestOptions,
  ): APIPromise<WebhookEndpoint> {
    return this._client.request("webhooks.endpoints.update", {
      params: { endpoint_id: endpointId },
      body,
      options,
    });
  }

  /** Remove a webhook endpoint: nothing more is sent to it. */
  delete(endpointId: string, options?: RequestOptions): APIPromise<void> {
    return this._client.request("webhooks.endpoints.delete", {
      params: { endpoint_id: endpointId },
      options,
    });
  }

  /**
   * A new signing secret, shown only this once. Deliveries are signed with it from now on, and
   * the old one stops working at once.
   */
  rotateSecret(endpointId: string, options?: RequestOptions): APIPromise<WebhookEndpoint> {
    return this._client.request("webhooks.endpoints.rotateSecret", {
      params: { endpoint_id: endpointId },
      options,
    });
  }

  /** Send a signed sample of `event` (`call.ended` by default) to the endpoint. */
  test(
    endpointId: string,
    query: WebhookTestParams = {},
    options?: RequestOptions,
  ): APIPromise<WebhookTestResult> {
    return this._client.request("webhooks.endpoints.test", {
      params: { endpoint_id: endpointId },
      query,
      options,
    });
  }
}

export class WebhookDeliveries extends APIResource {
  /** What was sent to this endpoint and what it answered, newest first. */
  list(
    endpointId: string,
    query: DeliveryListParams = {},
    options?: RequestOptions,
  ): PagePromise<WebhookDelivery, ListResponse<WebhookDelivery>> {
    return this._client.requestPage("webhooks.deliveries.list", {
      params: { endpoint_id: endpointId },
      query,
      options,
    });
  }

  /** Send a delivery again, now, whatever its state. */
  retry(
    endpointId: string,
    deliveryId: string,
    options?: RequestOptions,
  ): APIPromise<WebhookDelivery> {
    return this._client.request("webhooks.deliveries.retry", {
      params: { endpoint_id: endpointId, delivery_id: deliveryId },
      options,
    });
  }
}
