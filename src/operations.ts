/**
 * Every API operation this library calls, and the method that calls it.
 *
 * The registry is the single place a path, an HTTP method, the `Idempotency-Key` rule and the
 * paging cursor are written down: every resource method goes through it. A contract test
 * (`tests/unit/contract.test.ts`) reads `spec/openapi.json` and fails when an operation in the
 * spec has no entry here, when an entry is not in the spec, or when they disagree.
 *
 * Out of scope: `POST /v1/mcp`, the Model Context Protocol endpoint for AI assistants.
 */

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface Operation {
  /** The HTTP method. */
  readonly method: HttpMethod;
  /** The path as the spec writes it, with `{name}` placeholders. */
  readonly path: string;
  /** The spec lists an `Idempotency-Key` header: one is sent on every request (and retry). */
  readonly idempotent: boolean;
  /** The query parameters the operation takes. */
  readonly query: readonly string[];
  /** False only for the browser-call route, which takes a publishable key in the body. */
  readonly auth: boolean;
  /**
   * For a paged list: what the next page's `starting_after` is. `id` or `to`: that field of the
   * last item. `next_starting_after`: the list's own `next_starting_after`, a place in the list
   * that is sent back exactly as it came (conversations). Absent for operations that are not
   * paged.
   */
  readonly cursor?: Cursor;
  /**
   * For a paged list that is one field of the response rather than the whole of it (a
   * conversation's `items`): that field. Absent when the response is the list.
   */
  readonly list?: "items";
}

/** How a paged list says where the next page starts. */
export type Cursor = "id" | "to" | "next_starting_after";

const PAGE = ["limit", "starting_after"] as const;

function op(
  method: HttpMethod,
  path: string,
  extra: {
    idempotent?: boolean;
    query?: readonly string[];
    auth?: boolean;
    cursor?: Cursor;
    list?: "items";
  } = {},
): Operation {
  return {
    method,
    path,
    idempotent: extra.idempotent ?? false,
    query: extra.query ?? [],
    auth: extra.auth ?? true,
    ...(extra.cursor ? { cursor: extra.cursor } : {}),
    ...(extra.list ? { list: extra.list } : {}),
  };
}

/** Method name (as you call it on the client) -> the operation it calls. */
export const OPERATIONS = {
  // Agents
  "agents.create": op("POST", "/v1/agents", { idempotent: true }),
  "agents.list": op("GET", "/v1/agents", { query: PAGE, cursor: "id" }),
  "agents.templates": op("GET", "/v1/agents/templates"),
  "agents.options": op("GET", "/v1/agents/options"),
  "agents.get": op("GET", "/v1/agents/{agent_id}"),
  "agents.update": op("PATCH", "/v1/agents/{agent_id}", { idempotent: true }),
  "agents.delete": op("DELETE", "/v1/agents/{agent_id}"),
  "agents.webKeys.create": op("POST", "/v1/agents/{agent_id}/web-keys", { idempotent: true }),
  "agents.webKeys.list": op("GET", "/v1/agents/{agent_id}/web-keys"),
  "agents.webKeys.update": op("PATCH", "/v1/agents/{agent_id}/web-keys/{key_id}", {
    idempotent: true,
  }),
  "agents.webKeys.delete": op("DELETE", "/v1/agents/{agent_id}/web-keys/{key_id}"),

  // Calls
  "calls.create": op("POST", "/v1/calls", { idempotent: true }),
  "calls.list": op("GET", "/v1/calls", {
    query: [
      ...PAGE,
      "agent_id",
      "direction",
      "status",
      "outcome",
      "created_after",
      "created_before",
      "to",
    ],
    cursor: "id",
  }),
  "calls.get": op("GET", "/v1/calls/{call_id}"),
  "calls.erase": op("DELETE", "/v1/calls/{call_id}"),
  "calls.recording": op("GET", "/v1/calls/{call_id}/recording"),
  "calls.setOutcome": op("PATCH", "/v1/calls/{call_id}/outcome", { idempotent: true }),
  "calls.createWeb": op("POST", "/v1/calls/web", { idempotent: true }),
  "calls.createBrowser": op("POST", "/v1/calls/web/browser", { auth: false }),
  "calls.events": op("GET", "/v1/calls/{call_id}/events"),
  "calls.end": op("POST", "/v1/calls/{call_id}/end", { idempotent: true }),
  "calls.say": op("POST", "/v1/calls/{call_id}/say", { idempotent: true }),
  "calls.transfer": op("POST", "/v1/calls/{call_id}/transfer", { idempotent: true }),
  "calls.mute": op("POST", "/v1/calls/{call_id}/mute", { idempotent: true }),
  "calls.unmute": op("POST", "/v1/calls/{call_id}/unmute", { idempotent: true }),

  // Campaigns
  "campaigns.create": op("POST", "/v1/campaigns", { idempotent: true }),
  "campaigns.list": op("GET", "/v1/campaigns", { query: PAGE, cursor: "id" }),
  "campaigns.get": op("GET", "/v1/campaigns/{campaign_id}"),
  "campaigns.delete": op("DELETE", "/v1/campaigns/{campaign_id}"),
  "campaigns.start": op("POST", "/v1/campaigns/{campaign_id}/start", { idempotent: true }),
  "campaigns.pause": op("POST", "/v1/campaigns/{campaign_id}/pause", { idempotent: true }),
  "campaigns.resume": op("POST", "/v1/campaigns/{campaign_id}/resume", { idempotent: true }),
  "campaigns.cancel": op("POST", "/v1/campaigns/{campaign_id}/cancel", { idempotent: true }),
  "campaigns.results": op("GET", "/v1/campaigns/{campaign_id}/results", {
    query: PAGE,
    cursor: "to",
  }),

  // Phone numbers
  "phoneNumbers.list": op("GET", "/v1/phone-numbers"),
  "phoneNumbers.register": op("POST", "/v1/phone-numbers", { idempotent: true }),
  "phoneNumbers.searchAvailable": op("GET", "/v1/phone-numbers/available", {
    query: ["country", "area_code", "contains", "limit"],
  }),
  "phoneNumbers.purchase": op("POST", "/v1/phone-numbers/purchase", { idempotent: true }),
  "phoneNumbers.assign": op("POST", "/v1/phone-numbers/{number_id}/assign", { idempotent: true }),
  "phoneNumbers.replyStatus": op("GET", "/v1/phone-numbers/replies", { query: ["numbers"] }),
  "phoneNumbers.enableReplies": op("POST", "/v1/phone-numbers/{number_id}/enable-replies", {
    idempotent: true,
  }),
  "phoneNumbers.get": op("GET", "/v1/phone-numbers/{number_id}"),
  "phoneNumbers.update": op("PATCH", "/v1/phone-numbers/{number_id}", { idempotent: true }),
  "phoneNumbers.delete": op("DELETE", "/v1/phone-numbers/{number_id}"),
  "phoneNumbers.unassign": op("POST", "/v1/phone-numbers/{number_id}/unassign", {
    idempotent: true,
  }),
  "phoneNumbers.rotateInboundConfigSecret": op(
    "POST",
    "/v1/phone-numbers/{number_id}/inbound-config/rotate-secret",
    { idempotent: true },
  ),
  "phoneNumbers.testInboundConfig": op(
    "POST",
    "/v1/phone-numbers/{number_id}/inbound-config/test",
    { idempotent: true },
  ),

  // SIP trunks (outbound)
  "sipTrunks.list": op("GET", "/v1/sip-trunks"),
  "sipTrunks.create": op("POST", "/v1/sip-trunks", { idempotent: true }),
  "sipTrunks.get": op("GET", "/v1/sip-trunks/{trunk_id}"),
  "sipTrunks.delete": op("DELETE", "/v1/sip-trunks/{trunk_id}"),

  // Messages (texts)
  "messages.send": op("POST", "/v1/messages", { idempotent: true }),
  "messages.list": op("GET", "/v1/messages", {
    query: [...PAGE, "number", "direction", "status", "created_after", "created_before"],
    cursor: "id",
  }),
  "messages.get": op("GET", "/v1/messages/{message_id}"),
  "messages.optOutStatus": op("GET", "/v1/messages/opt-out-status", { query: ["number"] }),

  // Contacts
  "contacts.create": op("POST", "/v1/contacts", { idempotent: true }),
  "contacts.list": op("GET", "/v1/contacts", {
    query: [...PAGE, "search", "status", "include_visitors"],
    cursor: "id",
  }),
  "contacts.get": op("GET", "/v1/contacts/{contact_id}"),
  "contacts.update": op("PATCH", "/v1/contacts/{contact_id}", { idempotent: true }),
  "contacts.delete": op("DELETE", "/v1/contacts/{contact_id}"),

  // Conversations
  "conversations.list": op("GET", "/v1/conversations", {
    query: PAGE,
    cursor: "next_starting_after",
  }),
  "conversations.get": op("GET", "/v1/conversations/{conversation_id}", {
    query: PAGE,
    cursor: "next_starting_after",
    list: "items",
  }),
  "conversations.markRead": op("POST", "/v1/conversations/{conversation_id}/read", {
    idempotent: true,
  }),
  "conversations.reply": op("POST", "/v1/conversations/{conversation_id}/reply", {
    idempotent: true,
  }),

  // Knowledge bases
  "knowledgeBases.create": op("POST", "/v1/knowledge-bases", { idempotent: true }),
  "knowledgeBases.list": op("GET", "/v1/knowledge-bases", { query: PAGE, cursor: "id" }),
  "knowledgeBases.get": op("GET", "/v1/knowledge-bases/{kb_id}"),
  "knowledgeBases.delete": op("DELETE", "/v1/knowledge-bases/{kb_id}"),
  "knowledgeBases.documents.list": op("GET", "/v1/knowledge-bases/{kb_id}/documents", {
    query: PAGE,
    cursor: "id",
  }),
  "knowledgeBases.documents.add": op("POST", "/v1/knowledge-bases/{kb_id}/documents", {
    idempotent: true,
  }),
  "knowledgeBases.documents.upload": op("POST", "/v1/knowledge-bases/{kb_id}/documents/upload", {
    idempotent: true,
  }),
  "knowledgeBases.documents.get": op("GET", "/v1/knowledge-bases/{kb_id}/documents/{doc_id}"),
  "knowledgeBases.documents.delete": op(
    "DELETE",
    "/v1/knowledge-bases/{kb_id}/documents/{doc_id}",
  ),

  // Webhooks
  "webhooks.endpoints.list": op("GET", "/v1/webhook-endpoints"),
  "webhooks.endpoints.create": op("POST", "/v1/webhook-endpoints", { idempotent: true }),
  "webhooks.endpoints.update": op("PATCH", "/v1/webhook-endpoints/{endpoint_id}", {
    idempotent: true,
  }),
  "webhooks.endpoints.delete": op("DELETE", "/v1/webhook-endpoints/{endpoint_id}"),
  "webhooks.endpoints.rotateSecret": op(
    "POST",
    "/v1/webhook-endpoints/{endpoint_id}/rotate-secret",
    { idempotent: true },
  ),
  "webhooks.endpoints.test": op("POST", "/v1/webhook-endpoints/{endpoint_id}/test", {
    idempotent: true,
    query: ["event"],
  }),
  "webhooks.listEvents": op("GET", "/v1/webhook-endpoints/events"),
  "webhooks.deliveries.list": op("GET", "/v1/webhook-endpoints/{endpoint_id}/deliveries", {
    query: [...PAGE, "status"],
    cursor: "id",
  }),
  "webhooks.deliveries.retry": op(
    "POST",
    "/v1/webhook-endpoints/{endpoint_id}/deliveries/{delivery_id}/retry",
    { idempotent: true },
  ),

  // Billing
  "billing.balance": op("GET", "/v1/billing/balance"),
  "billing.usage": op("GET", "/v1/billing/usage", { query: ["from", "to", "group_by"] }),
  "billing.createTopUpLink": op("POST", "/v1/billing/top-up-links", { idempotent: true }),
} as const satisfies Record<string, Operation>;

export type OperationName = keyof typeof OPERATIONS;

/** The operations the spec has that this library deliberately does not cover. */
export const OUT_OF_SCOPE: ReadonlyArray<{ method: HttpMethod; path: string; why: string }> = [
  {
    method: "POST",
    path: "/v1/mcp",
    why: "The Model Context Protocol endpoint, for AI assistants (JSON-RPC 2.0), not for this SDK.",
  },
];
