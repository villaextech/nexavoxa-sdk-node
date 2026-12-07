import type { NexaVoxa } from "../client";

export abstract class APIResource {
  protected declare readonly _client: NexaVoxa;

  constructor(client: NexaVoxa) {
    // Not enumerable, so logging a resource does not print the client.
    Object.defineProperty(this, "_client", { value: client, enumerable: false });
  }
}
