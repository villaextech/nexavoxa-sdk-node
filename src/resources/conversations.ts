import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import type {
  Conversation,
  ConversationItem,
  ConversationItemListParams,
  ConversationListParams,
  ConversationReadParams,
  ConversationReadResult,
  ConversationReplyParams,
  ListResponse,
  Message,
} from "../types";
import { APIResource } from "./resource";

/**
 * Everything between you and one contact in one place: texts, website chat, Facebook,
 * Instagram, calls and notes. A conversation's id is the contact's id.
 */
export class Conversations extends APIResource {
  /**
   * Your conversations, newest activity first, each with its `last_item` and `unread_count`.
   * They page by an opaque place in the list, which iterating sends back for you.
   */
  list(
    query: ConversationListParams = {},
    options?: RequestOptions,
  ): PagePromise<Conversation, ListResponse<Conversation>> {
    return this._client.requestPage("conversations.list", { query, options });
  }

  /**
   * A conversation: the contact, where you can reply (`reply_channels`) and one page of
   * `items`, newest first. For the next page pass `{ starting_after: items.next_starting_after }`,
   * or walk them all with {@link items}. Reading marks nothing read.
   */
  get(
    conversationId: number,
    query: ConversationItemListParams = {},
    options?: RequestOptions,
  ): APIPromise<Conversation> {
    return this._client.request("conversations.get", {
      params: { conversation_id: conversationId },
      query,
      options,
    });
  }

  /**
   * Every item of a conversation, newest first: `for await` walks the pages for you. Each page's
   * `body` is the conversation it came in. (The same request as {@link get}.)
   */
  items(
    conversationId: number,
    query: ConversationItemListParams = {},
    options?: RequestOptions,
  ): PagePromise<ConversationItem, Conversation> {
    return this._client.requestPage("conversations.get", {
      params: { conversation_id: conversationId },
      query,
      options,
    });
  }

  /**
   * Mark a conversation read, for everyone who shares it, the dashboard included. Pass the
   * conversation's `read_up_to` as `up_to` so that something that arrived since you read it
   * stays unread; left out, it is marked read up to now. The mark never moves back.
   */
  markRead(
    conversationId: number,
    body?: ConversationReadParams,
    options?: RequestOptions,
  ): APIPromise<ConversationReadResult> {
    return this._client.request("conversations.markRead", {
      params: { conversation_id: conversationId },
      body,
      options,
    });
  }

  /**
   * Reply on the channel they last wrote on, or the `channel` you name (`sms`, `widget`,
   * `facebook`, `instagram`). Returns the message, and marks the conversation read up to it. A
   * text follows the rules of `messages.send`; a channel you can't use now is a `ConflictError`
   * (see the conversation's `reply_channels`). The Idempotency-Key keeps a retry from sending it
   * twice.
   */
  reply(
    conversationId: number,
    body: ConversationReplyParams,
    options?: RequestOptions,
  ): APIPromise<Message> {
    return this._client.request("conversations.reply", {
      params: { conversation_id: conversationId },
      body,
      options,
    });
  }
}
