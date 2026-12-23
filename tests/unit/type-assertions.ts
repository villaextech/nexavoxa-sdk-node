/**
 * Compile-time checks (run by `npm run typecheck`, not by vitest): the SDK's query parameter
 * types have exactly the keys the spec's operations take. Regenerating the spec types
 * (`npm run gen:types`) after the API adds or renames a query parameter fails the type check
 * here until the SDK follows.
 */
import type { operations } from "../../src/generated/openapi";
import type {
  AgentListParams,
  AvailableNumberSearchParams,
  CallListParams,
  CampaignListParams,
  CampaignResultListParams,
  ContactListParams,
  ConversationItemListParams,
  ConversationListParams,
  DeliveryListParams,
  DocumentListParams,
  KnowledgeBaseListParams,
  MessageListParams,
  OptOutStatusParams,
  ReplyStatusParams,
  UsageParams,
  WebhookTestParams,
} from "../../src/index";

type Query<K extends keyof operations> = NonNullable<operations[K]["parameters"]["query"]>;
type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;
type Assert<T extends true> = T;

export type Checks = [
  Assert<SameKeys<AgentListParams, Query<"list_agents_v1_agents_get">>>,
  Assert<SameKeys<CallListParams, Query<"list_calls_v1_calls_get">>>,
  Assert<SameKeys<CampaignListParams, Query<"list_campaigns_v1_campaigns_get">>>,
  Assert<
    SameKeys<
      CampaignResultListParams,
      Query<"list_campaign_results_v1_campaigns__campaign_id__results_get">
    >
  >,
  Assert<SameKeys<KnowledgeBaseListParams, Query<"list_knowledge_bases_v1_knowledge_bases_get">>>,
  Assert<
    SameKeys<DocumentListParams, Query<"list_documents_v1_knowledge_bases__kb_id__documents_get">>
  >,
  Assert<
    SameKeys<
      DeliveryListParams,
      Query<"list_webhook_deliveries_v1_webhook_endpoints__endpoint_id__deliveries_get">
    >
  >,
  Assert<
    SameKeys<
      AvailableNumberSearchParams,
      Query<"search_available_numbers_v1_phone_numbers_available_get">
    >
  >,
  Assert<SameKeys<ReplyStatusParams, Query<"reply_status_v1_phone_numbers_replies_get">>>,
  Assert<SameKeys<UsageParams, Query<"get_usage_v1_billing_usage_get">>>,
  Assert<
    SameKeys<
      WebhookTestParams,
      Query<"test_webhook_endpoint_v1_webhook_endpoints__endpoint_id__test_post">
    >
  >,
  Assert<SameKeys<ContactListParams, Query<"list_contacts_v1_contacts_get">>>,
  Assert<SameKeys<MessageListParams, Query<"list_messages_v1_messages_get">>>,
  Assert<
    SameKeys<OptOutStatusParams, Query<"get_opt_out_status_v1_messages_opt_out_status_get">>
  >,
  Assert<SameKeys<ConversationListParams, Query<"list_conversations_v1_conversations_get">>>,
  Assert<
    SameKeys<
      ConversationItemListParams,
      Query<"get_conversation_v1_conversations__conversation_id__get">
    >
  >,
];
