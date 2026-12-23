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

/**
 * A list response. Lists that page also carry `has_more`, and `next_starting_after`: what to
 * send as `starting_after` for the next page (null on the last page). Iterating a list sends it
 * for you.
 */
export interface ListResponse<Item> {
  object: "list";
  data: Item[];
  has_more?: boolean;
  next_starting_after?: string | number | null;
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
export type PhoneNumberUpdateParams = Schemas["PhoneNumberUpdate"];
export type InboundConfigTestParams = Schemas["InboundConfigTest"];
export type SipTrunkCreateParams = Schemas["SipTrunkCreate"];
export type CallSayParams = Schemas["CallSay"];
export type CallTransferParams = Schemas["CallTransfer"];
export type CallMuteParams = Schemas["CallMute"];
export type MessageSendParams = Schemas["MessageCreate"];
export type ContactCreateParams = Schemas["ContactCreate"];
export type ContactUpdateParams = Schemas["ContactUpdate"];
export type ConversationReplyParams = Schemas["ConversationReply"];
export type ConversationReadParams = Schemas["ConversationRead"];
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

/** Where to pick up a call's events: after the event with this `id`. */
export interface CallEventsParams {
  /**
   * The `id` of the last event you handled (`stream.lastEventId`), sent as `Last-Event-ID`: the
   * stream starts after it. Left out, it starts from the beginning of the call.
   */
  lastEventId?: string | null;
}

export type MessageDirection = "inbound" | "outbound";
export type MessageStatus = "received" | "queued" | "sent" | "delivered" | "failed";

export interface MessageListParams extends PageParams<number> {
  /** Only texts to or from this person, in E.164 (the `+` is encoded for you). */
  number?: string | null;
  /** `inbound` for texts you received, `outbound` for texts you sent. */
  direction?: MessageDirection | null;
  /** Only texts with this status. */
  status?: MessageStatus | null;
  /** Only texts sent or received after this time: ISO 8601 (no offset means UTC), or a Date. */
  created_after?: string | Date | null;
  /** Only texts sent or received before this time: ISO 8601, or a Date. */
  created_before?: string | Date | null;
}

export interface OptOutStatusParams {
  /** The number to check, in E.164 (the `+` is encoded for you). */
  number: string;
}

export type ContactStatus = "new" | "active" | "customer" | "lost";

export interface ContactListParams extends PageParams<number> {
  /** Part of a name, an email address or a tag, or at least three digits of the number. */
  search?: string | null;
  /** Only contacts with this status. */
  status?: ContactStatus | null;
  /** Also list website-chat visitors who left neither a number nor an email. Default false. */
  include_visitors?: boolean;
}

/** Conversations page by an opaque `next_starting_after`, sent back exactly as it came. */
export type ConversationListParams = PageParams<string>;
/** A conversation's `items` page by `items.next_starting_after`, sent back as it came. */
export type ConversationItemListParams = PageParams<string>;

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

/**
 * What a live call command (`end`, `say`, `transfer`, `mute`, `unmute`) did. `status` is `done`,
 * or `started` for what takes a while (ending, transferring, speaking); `id` is the `command_id`
 * of the matching `command.result` event.
 */
export interface CallAction {
  /** The command's id (`cmd_...`). */
  id: string;
  object: "call_action";
  call_id: string;
  action: "end" | "say" | "transfer" | "mute" | "unmute" | string;
  status: "done" | "started" | string;
  agent_muted: boolean;
  caller_muted: boolean;
  sandbox: boolean;
  [key: string]: unknown;
}

/** The kinds of event a live call sends. New kinds can be added: ignore one you do not know. */
export type CallEventType =
  | "call.status"
  | "transcript"
  | "agent.state"
  | "tool.started"
  | "tool.finished"
  | "mute.changed"
  | "call.transfer"
  | "command.result"
  | "call.ended";

/**
 * One event of a live call, from `calls.events`. `data` depends on `event`:
 *
 * - `call.status`: `status` (`queued` or `in_progress`);
 * - `transcript`: `segment_id`, `role` (`assistant` or `user`), `text`, `final`, `interrupted`.
 *   A caller's turn can come in parts with the same `segment_id`, each replacing the one
 *   before, until `final: true`. Put turns in order by `created_at`, when the turn began;
 * - `agent.state`: `state` (`initializing`, `idle`, `listening`, `thinking`, `speaking`);
 * - `tool.started`: `tool_call_id`, `name`; `tool.finished`: the same and `status`;
 * - `mute.changed`: `agent_muted`, `caller_muted`;
 * - `call.transfer`: `status` (`started`, `completed` or `failed`);
 * - `command.result`: `command_id`, `action`, `ok`, `error_code`;
 * - `call.ended`, always the last: `status`, `disconnect_reason`.
 */
export interface CallEvent<Data = Record<string, unknown>> {
  /** The event's id: what `lastEventId` resumes after. */
  id: string;
  object: "event";
  event: CallEventType | string;
  call_id: string;
  created_at: Timestamp;
  data: Data;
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
  /** The inbound config webhook that picks the agent for each call, or null. */
  inbound_config_url?: string | null;
  /** Why the webhook last failed (the number's own agent answered instead), or null. */
  inbound_config_last_error?: string | null;
  inbound_config_last_error_at?: Timestamp | null;
  /**
   * The webhook's signing secret: only in the answer of the `update` that first sets
   * `inbound_config_url`, and of `rotateInboundConfigSecret`, shown once.
   */
  inbound_config_secret?: string;
  [key: string]: unknown;
}

/** What `phoneNumbers.testInboundConfig` found: what a real call would have done. */
export interface InboundConfigTestResult {
  object: "inbound_config_test";
  /** Whether your server answered usably. */
  ok: boolean;
  /** Why not, when `ok` is false: the number's own agent would answer. */
  error: string | null;
  /** The agent that would answer. */
  agent_id: number | null;
  contact_name: string | null;
  variables: Record<string, unknown> | null;
  overrides: Record<string, unknown> | null;
  /** The HTTP status your server answered with. */
  response_status: number | null;
  duration_ms: number | null;
  /** The signed sample sent to your server (`data.test` is true). */
  request: WebhookEvent;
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
// SIP trunks
// ---------------------------------------------------------------------------------------------

/** An outbound SIP trunk: what `from_trunk_id` names. Its password is never returned. */
export interface SipTrunk {
  /** The trunk id (`ST_...`). */
  id: string;
  object: "sip_trunk";
  name: string;
  /** Your provider's SIP host. */
  address: string;
  numbers: string[];
  auth_username: string | null;
  has_password: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------

/** A text message, sent or received. */
export interface Message {
  id: number;
  object: "message";
  /** `sms` here; website chat, Facebook and Instagram in a conversation's items. */
  channel: "sms" | "widget" | "facebook" | "instagram" | string;
  direction: MessageDirection | string;
  from: string | null;
  to: string | null;
  contact_id: number | null;
  /** Empty once your data-retention period has removed the words. */
  body: string;
  /** `queued`, `sent`, `delivered` or `failed` for a text you sent; `received` for one you got. */
  status: MessageStatus | string;
  /** Why it failed: `code` is Twilio's error code, `message` is the API's. */
  error: { code: string | number | null; message: string | null; [key: string]: unknown } | null;
  /**
   * What sent it, such as `owner` (sent with `messages.send`) or `inbox` (a conversation
   * reply); null for a text you received.
   */
  source: string | null;
  /** A sandbox key's simulated message: nothing was sent or stored. */
  sandbox: boolean;
  created_at: Timestamp;
  [key: string]: unknown;
}

/** Whether a number replied STOP to you. Only they can undo it, by texting START. */
export interface OptOutStatus {
  object: "opt_out_status";
  number: string;
  opted_out: boolean;
  opted_out_at: Timestamp | null;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------------------------

/** Someone who called, texted or wrote to you, or whom you added. */
export interface Contact {
  id: number;
  object: "contact";
  name: string | null;
  /** Always set: the name, else the number, else the email. */
  display_name: string;
  phone: string | null;
  email: string | null;
  status: ContactStatus | string;
  /** How they came: `call`, `manual` and so on. */
  source: string | null;
  tags: string[];
  /** True after they replied STOP. */
  sms_opted_out: boolean;
  sms_opted_out_at: Timestamp | null;
  call_count: number;
  first_seen_at: Timestamp | null;
  last_seen_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  /** Not in lists: `contacts.get`, `create` and `update` only. */
  notes?: string | null;
  /**
   * `contacts.create` only: true when it was added, false when you already had them (it is
   * returned unchanged).
   */
  created?: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------------------------

/** The contact a conversation is with. */
export interface ConversationContact {
  id: number;
  name: string | null;
  display_name: string;
  phone: string | null;
  email: string | null;
  status: ContactStatus | string;
  sms_opted_out: boolean;
  [key: string]: unknown;
}

/** Where you can answer in a conversation, and why not. */
export interface ReplyChannel {
  channel: "sms" | "widget" | "facebook" | "instagram" | string;
  can_reply: boolean;
  reason: string | null;
  [key: string]: unknown;
}

/** A call in a conversation. The content is left out where you may not open the call. */
export interface ConversationCall {
  /** Null when `calls.get` would not show you the call. */
  id: string | null;
  agent_name: string | null;
  duration_secs: number | null;
  outcome: CallOutcomeValue | string | null;
  /** False: the summary, the caller's words and the recording are left out. */
  content_visible: boolean;
  outcome_detail?: string | null;
  summary?: string | null;
  caller_said?: string | null;
  has_recording?: boolean;
  [key: string]: unknown;
}

/**
 * One thing in a conversation. `type` says which of `message` (a text, website chat, Facebook
 * or Instagram message), `call`, `missed_call` or `note` (your team's own, never sent) is set.
 */
export interface ConversationItem {
  object: "conversation_item";
  type: "message" | "call" | "missed_call" | "note" | string;
  created_at: Timestamp;
  message: Message | null;
  call: ConversationCall | null;
  missed_call: { id: number; reason: string | null; texted_back: boolean; [key: string]: unknown } | null;
  note: { id: number; body: string; author: string | null; [key: string]: unknown } | null;
  [key: string]: unknown;
}

/**
 * Everything between you and one contact. Its `id` is the contact's id. Lists carry
 * `last_item`; `conversations.get` adds where you can reply and a page of `items`.
 */
export interface Conversation {
  id: number;
  object: "conversation";
  contact: ConversationContact;
  /** What they sent or rang about since it was last marked read. */
  unread_count: number;
  /** `conversations.list` only: the newest thing in it. */
  last_item?: {
    type: string;
    channel: string | null;
    direction: string | null;
    preview: string | null;
    created_at: Timestamp;
    [key: string]: unknown;
  } | null;
  /** `conversations.get` only. */
  last_read_at?: Timestamp | null;
  /** `conversations.get` only: send it to `markRead` as `up_to`. */
  read_up_to?: Timestamp | null;
  reply_channels?: ReplyChannel[];
  default_channel?: string | null;
  /** `conversations.get` only: newest first, one page (`conversations.items` walks them all). */
  items?: ListResponse<ConversationItem>;
  [key: string]: unknown;
}

/** What `conversations.markRead` left unread. */
export interface ConversationReadResult {
  id: number;
  object: "conversation";
  unread_count: number;
  last_read_at: Timestamp | null;
  [key: string]: unknown;
}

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
