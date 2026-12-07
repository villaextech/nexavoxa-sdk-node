import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  Agent,
  AgentCreateParams,
  AgentListParams,
  AgentOptions,
  AgentTemplate,
  AgentUpdateParams,
  ListResponse,
  WebCallKey,
  WebCallKeyCreateParams,
  WebCallKeyUpdateParams,
} from "../types";
import { APIResource } from "./resource";

/** Voice agents: what they say, how they sound, which tools they use. */
export class Agents extends APIResource {
  /** Publishable keys (`pk_...`) for browser calls to an agent. */
  readonly webKeys: WebKeys = new WebKeys(this._client);

  /**
   * Create an agent, from a `template_id` (see {@link templates}) or a one-sentence
   * `description` that the API drafts the agent from, then any field on top.
   */
  create(body: AgentCreateParams, options?: RequestOptions): APIPromise<Agent> {
    return this._client.request("agents.create", { body, options });
  }

  /** Your agents, newest first. Await for one page, or `for await` to walk them all. */
  list(
    query: AgentListParams = {},
    options?: RequestOptions,
  ): PagePromise<Agent, ListResponse<Agent>> {
    return this._client.requestPage("agents.list", { query, options });
  }

  /** The ready-made agents anyone can start from, plus your organisation's own. */
  templates(options?: RequestOptions): PagePromise<AgentTemplate, ListResponse<AgentTemplate>> {
    return this._client.requestPage("agents.templates", { options });
  }

  /** Providers, models, voices, languages and realtime options to choose from. */
  options(options?: RequestOptions): APIPromise<AgentOptions> {
    return this._client.request("agents.options", { options });
  }

  /** Every setting of one of your agents. */
  get(agentId: number, options?: RequestOptions): APIPromise<Agent> {
    return this._client.request("agents.get", { params: { agent_id: agentId }, options });
  }

  /**
   * Change an agent. Only the fields you send change; groups (`llm`, `tts`, ...) merge key by
   * key, while `tools` and `capture_fields` replace the whole list.
   */
  update(agentId: number, body: AgentUpdateParams, options?: RequestOptions): APIPromise<Agent> {
    return this._client.request("agents.update", {
      params: { agent_id: agentId },
      body,
      options,
    });
  }

  /** Delete an agent. Its calls stay in your call list. */
  delete(agentId: number, options?: RequestOptions): APIPromise<void> {
    return this._client.request("agents.delete", { params: { agent_id: agentId }, options });
  }
}

/** Publishable keys (`pk_...`) that let a web page start browser calls to one agent. */
export class WebKeys extends APIResource {
  /**
   * Make a publishable key. It goes in your page source (it is not a secret), and its calls are
   * billed to the agent's owner: set the caps to what you are willing to pay for.
   */
  create(
    agentId: number,
    body: WebCallKeyCreateParams,
    options?: RequestOptions,
  ): APIPromise<WebCallKey> {
    return this._client.request("agents.webKeys.create", {
      params: { agent_id: agentId },
      body,
      options,
    });
  }

  /** This agent's publishable keys. */
  list(agentId: number, options?: RequestOptions): PagePromise<WebCallKey, ListResponse<WebCallKey>> {
    return this._client.requestPage("agents.webKeys.list", {
      params: { agent_id: agentId },
      options,
    });
  }

  /** Change a publishable key. Only the fields you send change. */
  update(
    agentId: number,
    keyId: number,
    body: WebCallKeyUpdateParams,
    options?: RequestOptions,
  ): APIPromise<WebCallKey> {
    return this._client.request("agents.webKeys.update", {
      params: { agent_id: agentId, key_id: keyId },
      body,
      options,
    });
  }

  /** Remove a publishable key. It stops working at once. */
  delete(agentId: number, keyId: number, options?: RequestOptions): APIPromise<void> {
    return this._client.request("agents.webKeys.delete", {
      params: { agent_id: agentId, key_id: keyId },
      options,
    });
  }
}
