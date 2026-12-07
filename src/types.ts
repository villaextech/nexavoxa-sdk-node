/**
 * The shapes the API sends and accepts.
 *
 * Request bodies are the spec's own schemas (`src/generated/openapi.ts`, made from
 * `spec/openapi.json` by `npm run gen:types`). Response bodies are written out here from the
 * spec's examples, because the spec describes them only as objects. Every response type keeps
 * the API's snake_case field names and is open (`[key: string]: unknown`): a field the API adds
 * later reaches you as it is, and never breaks parsing.
 */

import type { components } from "./generated/openapi";

type Schemas = components["schemas"];

/** An ISO 8601 date-time string, as the API sends it. */
export type Timestamp = string;

/** A list response. Lists that page also carry `has_more`. */
export interface ListResponse<Item> {
  object: "list";
  data: Item[];
  has_more?: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Request bodies (from the spec)
// ---------------------------------------------------------------------------------------------

export type AgentCreateParams = Schemas["AgentCreate"];
export type AgentUpdateParams = Schemas["AgentUpdate"];
export type AgentGreeting = Schemas["AgentGreeting"];
export type AgentLlm = Schemas["AgentLlm"];
export type AgentStt = Schemas["AgentStt"];
export type AgentTts = Schemas["AgentTts"];
export type AgentConversation = Schemas["AgentConversation"];
export type AgentVoicemail = Schemas["AgentVoicemail"];
export type AgentPrivacy = Schemas["AgentPrivacy"];
export type AgentAnalysis = Schemas["AgentAnalysis"];
export type AgentCaptureField = Schemas["AgentCaptureField"];
export type WebCallKeyCreateParams = Schemas["WebCallKeyCreate"];
export type WebCallKeyUpdateParams = Schemas["WebCallKeyUpdate"];
export type CallCreateParams = Schemas["CallCreate"];
export type CallOverrides = Schemas["CallOverrides"];
export type CallOutcomeSetParams = Schemas["CallOutcomeSet"];
export type WebCallCreateParams = Schemas["WebCallCreate"];
export type CampaignCreateParams = Schemas["CampaignCreate"];
export type CampaignContact = Schemas["CampaignContact"];
export type PhoneNumberRegisterParams = Schemas["PhoneNumberCreate"];
export type PhoneNumberPurchaseParams = Schemas["NumberPurchase"];
export type PhoneNumberAssignParams = Schemas["PhoneNumberAssign"];
export type KnowledgeBaseCreateParams = Schemas["KnowledgeBaseCreate"];
export type DocumentAddParams = Schemas["KnowledgeBaseDocumentCreate"];
export type WebhookEndpointCreateParams = Schemas["WebhookEndpointCreate"];
export type WebhookEndpointUpdateParams = Schemas["WebhookEndpointUpdate"];
export type TopUpLinkCreateParams = Schemas["TopUpLinkCreate"];

/** The body of `POST /v1/calls/web/browser`. Sent from a web page, with a publishable key. */
export interface BrowserCallCreateParams {
  /** The publishable key, `pk_...`. */
  public_key: string;
  /** A token from your own Cloudflare Turnstile widget, when the key's `captcha_enabled` is on. */
  turnstile_token?: string | null;
  /** Echoed back on the call and in webhooks; never sent to the agent. */
  metadata?: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------------------------
// Query parameters (camelCase options are for the SDK; these keep the API's names)
// ---------------------------------------------------------------------------------------------

/** Paging for every list that pages: `limit` (1 to 100, default 20) and the cursor. */
export interface PageParams<Cursor = string> {
  /** Page size, 1 to 100. Default 20. */
  limit?: number;
  /** The cursor of the last item on the previous page. Iterating a list sets it for you. */
  starting_after?: Cursor | null;
}

export type AgentListParams = PageParams<number>;
export type CampaignListParams = PageParams<number>;
export type KnowledgeBaseListParams = PageParams<string>;
export type DocumentListParams = PageParams<string>;
/** Campaign results page by the `to` of the last row. */
export type CampaignResultListParams = PageParams<string>;

export type CallDirection = "outbound" | "inbound" | "web";
export type CallStatus = "queued" | "in_progress" | "completed" | "failed";
export type CallOutcomeValue =
  | "booked"
  | "follow_up"
  | "answered"
  | "transferred"
  | "not_relevant"
  | "no_engagement";

export interface CallListParams extends PageParams<string> {
  /** Only this agent's calls. */
  agent_id?: number | null;
  /** Only calls in this direction. */
  direction?: CallDirection | null;
  /** Only calls with this status. */
  status?: CallStatus | null;
  /** Only calls with this outcome. */
  outcome?: CallOutcomeValue | null;
  /** Only calls placed after this time: ISO 8601 (no offset means UTC), or a Date. */
  created_after?: string | Date | null;
  /** Only calls placed before this time: ISO 8601, or a Date. */
  created_before?: string | Date | null;
  /** Only calls with this other party, in E.164 (the `+` is encoded for you). */
  to?: string | null;
}

export interface DeliveryListParams extends PageParams<string> {
  /** Only deliveries in this state. */
  status?: "pending" | "succeeded" | "failed" | null;
}

export interface AvailableNumberSearchParams {
  /** ISO 3166 country code, e.g. `US`. Default `US`. */
  country?: string;
  /** Only numbers in this area code. */
  area_code?: string | null;
  /** Only numbers with these digits in them. */
  contains?: string | null;
  /** How many to return, 1 to 20. Default 10. */
  limit?: number;
}

export interface ReplyStatusParams {
  /** Up to 10 E.164 numbers: an array, or one comma-separated string. */
  numbers: string | string[];
}

export interface WebhookTestParams {
  /** Which event to send a sample of (`call.ended` when left out). */
  event?: string | null;
}

export interface UsageParams {
  /** First UTC day, `YYYY-MM-DD` (or a Date). Default: 29 days before `to`. */
  from?: string | Date | null;
  /** Last UTC day, `YYYY-MM-DD` (or a Date). Default: today. */
  to?: string | Date | null;
  /** `day`: one line per day and component. `agent`: one per agent. Default `day`. */
  group_by?: "day" | "agent";
}

// ---------------------------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------------------------

export interface Agent {
  id: number;
  object: "agent";
  name: string | null;
  instructions: string | null;
  welcome_message: string | null;
  language: string | null;
  voice: string | null;
  max_duration_secs: number | null;
  knowledge_base_id: string | null;
  greeting: AgentGreeting | null;
  llm: AgentLlm | null;
  stt: AgentStt | null;
  tts: AgentTts | null;
  realtime_options: Record<string, unknown> | null;
  conversation: AgentConversation | null;
  voicemail: AgentVoicemail | null;
  privacy: AgentPrivacy | null;
  analysis: AgentAnalysis | null;
  tools: Array<{ type: string; [key: string]: unknown }> | null;
  capture_fields: AgentCaptureField[] | null;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
  [key: string]: unknown;
}

export interface AgentTemplate {
  id: number;
  object: "agent_template";
  name: string;
  welcome_message: string | null;
  language: string | null;
  [key: string]: unknown;
}

/** What `llm`, `stt`, `tts` and `realtime_options` accept, per provider and model. */
export interface AgentOptions {
  object: "agent_options";
  llm_providers: Record<
    string,
    {
      models: string[];
      speech_to_speech_models: string[];
      realtime_languages: string[] | null;
      realtime_voices: string[] | null;
      [key: string]: unknown;
    }
  >;
  stt_providers: Record<
    string,
    { models: string[]; languages: string[] | null; [key: string]: unknown }
  >;
  tts_providers: Record<
    string,
    { models: string[]; voices: string[] | null; languages: string[] | null; [key: string]: unknown }
  >;
  realtime_options: { models: Record<string, Record<string, unknown>>; [key: string]: unknown };
  greeting_modes: string[];
  [key: string]: unknown;
}

/** A publishable key (`pk_...`) for browser calls to one agent. */
export interface WebCallKey {
  id: number;
  object: "web_call_key";
  agent_id: number;
  name: string;
  public_key: string;
  allowed_origins: string[];
  enabled: boolean;
  daily_call_limit: number;
  max_concurrent: number;
  captcha_enabled: boolean;
  turnstile_site_key: string | null;
  /** Write-only: reads show it masked (`••••abcd`), or null. */
  turnstile_secret: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  last_used_at: Timestamp | null;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------

export interface CallOutcome {
  value: CallOutcomeValue | string;
  detail: string | null;
  /** Who set it: `model` (the post-call analysis) or `owner` (you, or the dashboard). */
  source: string;
  set_at: Timestamp | null;
  [key: string]: unknown;
}

export interface TranscriptTurn {
  role: "assistant" | "user" | string;
  content: string;
  at: Timestamp | null;
  [key: string]: unknown;
}

export interface SentimentEntry {
  label: string;
  score: number;
  text?: string;
  reason?: string;
  t_offset?: number;
  [key: string]: unknown;
}

export interface CapturedRecord {
  id: number;
  status: string;
  data: Record<string, unknown>;
  created_at: Timestamp | null;
  [key: string]: unknown;
}

export interface CallCost {
  total_cents: number | null;
  currency: string;
  billed: boolean;
  breakdown: Array<{
    component: string;
    units: number;
    unit: string;
    cents: number;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

/**
 * A call. Lists, `create` and webhooks carry the common fields; `calls.get` adds the
 * transcript, summary, sentiment, captured data, `cost` and what it was personalised with.
 */
export interface Call {
  id: string;
  object: "call";
  status: CallStatus | string;
  direction: CallDirection | string;
  agent_id: number | null;
  to: string | null;
  from_trunk_id: string | null;
  room_name: string | null;
  started_at: Timestamp | null;
  ended_at: Timestamp | null;
  duration_secs: number | null;
  /** What was charged, in USD cents. Null until the call is billed. */
  cost_cents: number | null;
  has_recording: boolean;
  outcome: CallOutcome | null;
  disconnect_reason: string | null;
  error: string | null;
  metadata: Record<string, unknown>;
  created_at: Timestamp;
  /** `calls.get` and `calls.setOutcome` only. */
  summary?: string | null;
  sentiment?: SentimentEntry[] | null;
  transcript?: TranscriptTurn[] | null;
  captured?: CapturedRecord[] | null;
  /** `calls.get` only. */
  cost?: CallCost | null;
  contact_name?: string | null;
  variables?: Record<string, unknown> | null;
  overrides?: Record<string, unknown> | null;
  [key: string]: unknown;
}

/** What `calls.erase` removed. The call record and its cost stay. */
export interface CallErasure {
  id: string;
  object: "call";
  erased: true;
  /** How many recordings were deleted. */
  recordings: number;
  /** How many webhook deliveries carrying the transcript were deleted. */
  deliveries: number;
  [key: string]: unknown;
}

/** A link to a call's recording (an OGG file), good for five minutes. */
export interface CallRecording {
  object: "recording";
  call_id: string;
  url: string;
  expires_at: Timestamp;
  content_type: string;
  [key: string]: unknown;
}

/** A browser call: hand `url` and `token` to livekit-client in the page. */
export interface WebCall {
  id: string;
  object: "call";
  direction: "web";
  status: string;
  agent_id: number;
  /** The LiveKit server to join. Null for a sandbox key. */
  url: string | null;
  /** The join token: this one call, microphone only. Null for a sandbox key. */
  token: string | null;
  expires_at: Timestamp | null;
  room_name: string | null;
  sandbox: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------------------------

export interface CampaignProgress {
  total: number;
  queued: number;
  in_progress: number;
  completed: number;
  failed: number;
  cancelled: number;
  [key: string]: unknown;
}

export interface Campaign {
  id: number;
  object: "campaign";
  name: string;
  agent_id: number;
  from_trunk_id: string | null;
  /** `draft`, `scheduled`, `running`, `paused`, `completed` or `cancelled`. */
  status: string;
  scheduled_at: Timestamp | null;
  created_at: Timestamp;
  max_concurrent_calls: number;
  max_retries: number;
  sandbox: boolean;
  progress: CampaignProgress;
  [key: string]: unknown;
}

/** One contact of a campaign, and how it went. */
export interface CampaignResult {
  to: string;
  name: string | null;
  /** `pending`, `in_progress`, `answered`, `no_answer`, `failed`, `cancelled` or `simulated`. */
  status: string;
  attempts: number;
  call_id: string | null;
  outcome: CallOutcomeValue | string | null;
  last_attempt_at: Timestamp | null;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Phone numbers
// ---------------------------------------------------------------------------------------------

/** An inbound number (a SIP trunk) and the agent its calls reach. */
export interface PhoneNumber {
  /** The trunk id. */
  id: string;
  object: "phone_number";
  numbers: string[];
  name: string | null;
  agent_id: number | null;
  dispatch_rule_id: string | null;
  /** Where your carrier sends the number's calls. */
  sip_uri: string | null;
  provider: string | null;
  status: string | null;
  last_inbound_at: Timestamp | null;
  [key: string]: unknown;
}

export interface AvailableNumber {
  phone_number: string;
  friendly_name: string | null;
  locality: string | null;
  region: string | null;
  iso_country: string;
  capabilities: { voice: boolean; sms: boolean; [key: string]: unknown };
  [key: string]: unknown;
}

/** A bought number. Check `wired`, and `routing_error` when you passed an `agent_id`. */
export interface PurchasedNumber {
  phone_number: string;
  twilio_sid: string | null;
  sip_trunk_id: string | null;
  sip_uri: string | null;
  wired: boolean;
  wiring_error: string | null;
  agent_id?: number;
  /** The number is yours but not routed yet: `phoneNumbers.assign` routes it. */
  routing_error?: string;
  [key: string]: unknown;
}

export type ReplyStatus = Schemas["ReplyStatusResponse"] & { [key: string]: unknown };
export type ReplyNumberStatus = Schemas["ReplyNumberStatus"];
export type EnableRepliesResult = Schemas["EnableRepliesResponse"] & { [key: string]: unknown };

// ---------------------------------------------------------------------------------------------
// Knowledge bases
// ---------------------------------------------------------------------------------------------

export type DocumentStatus = "pending" | "indexing" | "ready" | "failed";

export interface KnowledgeBaseDocument {
  /** Your `doc_id`, one made for you, or (for a web page) its URL. */
  id: string;
  object: "kb_document";
  knowledge_base_id: string;
  source: "text" | "url" | "file" | string;
  title: string | null;
  url: string | null;
  filename: string | null;
  status: DocumentStatus | string;
  error: { code: string; message: string; [key: string]: unknown } | null;
  chars: number | null;
  sandbox: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
  [key: string]: unknown;
}

export interface KnowledgeBase {
  id: string;
  object: "knowledge_base";
  name: string;
  urls: string[];
  document_count: number;
  /** `indexing` while any document is `pending` or `indexing`, else `ready`. */
  status: "indexing" | "ready" | string;
  status_counts: Record<DocumentStatus, number> & { [key: string]: number };
  documents: number;
  created_at: Timestamp | null;
  updated_at: Timestamp | null;
  /** `knowledgeBases.create` only: every document's status. */
  documents_detail?: KnowledgeBaseDocument[];
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------------------------

export interface WebhookEndpoint {
  id: string;
  object: "webhook_endpoint";
  url: string;
  description: string | null;
  events: string[];
  active: boolean;
  disabled_reason: string | null;
  consecutive_failures: number;
  last_delivery_at: Timestamp | null;
  last_success_at: Timestamp | null;
  created_at: Timestamp;
  /** The signing secret: only in the answers of `create` and `rotateSecret`, shown once. */
  secret?: string;
  [key: string]: unknown;
}

/** `webhooks.endpoints.list()` also says which events exist. */
export interface WebhookEndpointList extends ListResponse<WebhookEndpoint> {
  /** Every event name you can subscribe to. */
  events: string[];
}

export interface WebhookEventType {
  event: string;
  description: string;
  [key: string]: unknown;
}

export interface WebhookEventTypeList extends ListResponse<WebhookEventType> {
  /** Subscribe to this (`"*"`) for every event, including ones added later. */
  wildcard: string;
}

/** What a webhook delivery's body is, and what `webhooks.verify` returns. */
export interface WebhookEvent<Data = Record<string, unknown>> {
  /** The delivery id (`whd_...`): the same on every retry of this delivery. */
  id: string;
  object: "event";
  /** The event name, e.g. `call.ended`. */
  event: string;
  api_version: string;
  created_at: Timestamp;
  /** For `call.*` events, the call object. */
  data: Data;
  [key: string]: unknown;
}

export interface WebhookDelivery {
  id: string;
  object: "webhook_delivery";
  endpoint_id: string;
  event: string;
  call_id: string | null;
  status: "pending" | "succeeded" | "failed" | string;
  attempts: number;
  response_status: number | null;
  response_body: string | null;
  last_error: string | null;
  next_attempt_at: Timestamp | null;
  delivered_at: Timestamp | null;
  created_at: Timestamp;
  payload: WebhookEvent;
  [key: string]: unknown;
}

export interface WebhookTestResult {
  delivery_id: string;
  status: "pending" | string;
  event: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------------------------

export interface Balance {
  object: "balance";
  /** Prepaid balance in USD cents. */
  balance_cents: number;
  currency: string;
  free_credit_claimable_cents: number;
  auto_reload: {
    enabled: boolean;
    threshold_cents: number | null;
    amount_cents: number | null;
    [key: string]: unknown;
  } | null;
  /** True for accounts that are never charged. */
  exempt: boolean;
  [key: string]: unknown;
}

export interface UsageItem {
  /** `group_by: "day"`: the UTC day. */
  date?: string;
  /** `group_by: "agent"`: the agent (null for AI-written text). */
  agent_id?: number | null;
  agent_name?: string | null;
  /** `calls` or `ai_text`. */
  component: string;
  calls: number;
  minutes: number;
  cents: number;
  [key: string]: unknown;
}

export interface Usage {
  object: "usage";
  from: string;
  to: string;
  group_by: "day" | "agent";
  currency: string;
  total_cents: number;
  items: UsageItem[];
  [key: string]: unknown;
}

export interface TopUpLink {
  object: "top_up_link";
  /** A card payment page for a person to open and pay. */
  url: string;
  order_ref: string;
  amount_cents: number;
  currency: string;
  expires_at: Timestamp;
  sandbox: boolean;
  [key: string]: unknown;
}
