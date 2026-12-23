import { APIPromise, type APIResult } from "./api-promise";
import { NexaVoxaError } from "./errors";

/** How a {@link Page} asks for the page after it. @internal */
export type FetchPage<Item, Body> = (
  startingAfter: string | number,
) => Promise<APIResult<Page<Item, Body>>>;

/**
 * A list response: `data` plus, for lists that page, `has_more` and `next_starting_after`
 * (null on the last page).
 */
export interface PageBody<Item> {
  data: Item[];
  has_more?: boolean;
  next_starting_after?: string | number | null;
}

/**
 * One page of a list, which can walk the rest.
 *
 * `data` is this page's items. `for await (const item of page)` yields every item from this
 * page on, fetching the next page only when the current one is used up, and stops when the API
 * says `has_more: false`.
 */
export class Page<Item, Body = PageBody<Item>> implements AsyncIterable<Item> {
  /** This page's items. */
  readonly data: Item[];
  /** Whether the API has more items after this page. */
  readonly hasMore: boolean;
  /**
   * The whole response body (for a list's extra fields, such as `events`, or the conversation a
   * page of `conversations.items` came in).
   */
  readonly body: Body;
  /** The HTTP response this page came in. */
  readonly response: Response;
  readonly #cursorField: "id" | "to" | "next_starting_after" | undefined;
  readonly #next: unknown;
  readonly #fetchPage: FetchPage<Item, Body> | undefined;

  /** @internal */
  constructor(init: {
    body: Body;
    response: Response;
    cursorField?: "id" | "to" | "next_starting_after";
    /** The field of `body` that holds the list, when the body is not the list itself. */
    listField?: string;
    fetchPage?: FetchPage<Item, Body>;
  }) {
    const raw = listOf<Item>(init.body, init.listField);
    this.body = init.body;
    this.response = init.response;
    this.data = Array.isArray(raw.data) ? raw.data : [];
    this.#cursorField = init.cursorField;
    this.#next = raw.next_starting_after;
    this.#fetchPage = init.fetchPage;
    // A list that does not page sends everything at once.
    this.hasMore = init.cursorField !== undefined && raw.has_more === true;
  }

  /**
   * What to send as `starting_after` for the next page: the last item's `id` (`to` for campaign
   * results), or for conversations the list's own `next_starting_after`, exactly as it came.
   * Null when there is no next page.
   */
  get nextStartingAfter(): string | number | null {
    if (!this.hasMore || this.#cursorField === undefined) return null;
    let cursor: unknown;
    if (this.#cursorField === "next_starting_after") {
      cursor = this.#next;
    } else {
      const last = this.data[this.data.length - 1] as Record<string, unknown> | undefined;
      cursor = last?.[this.#cursorField];
    }
    return typeof cursor === "string" || typeof cursor === "number" ? cursor : null;
  }

  hasNextPage(): boolean {
    return this.nextStartingAfter !== null && this.#fetchPage !== undefined;
  }

  /** The next page. Throws when there is none: check {@link hasNextPage} first. */
  async getNextPage(): Promise<Page<Item, Body>> {
    const cursor = this.nextStartingAfter;
    if (cursor === null || this.#fetchPage === undefined) {
      throw new NexaVoxaError("There is no next page: check hasNextPage() first.");
    }
    return (await this.#fetchPage(cursor)).data;
  }

  /** Every page from this one on. */
  iterPages(): AsyncGenerator<Page<Item, Body>, void, undefined> {
    return walkPages(this);
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Item, void, undefined> {
    for await (const page of this.iterPages()) {
      for (const item of page.data) yield item;
    }
  }
}

/** The list in a response: the body itself, or one field of it. */
function listOf<Item>(body: unknown, field: string | undefined): Partial<PageBody<Item>> {
  const list = field === undefined ? body : (body as Record<string, unknown> | null)?.[field];
  return list !== null && typeof list === "object" ? (list as Partial<PageBody<Item>>) : {};
}

async function* walkPages<Item, Body>(
  first: Page<Item, Body>,
): AsyncGenerator<Page<Item, Body>, void, undefined> {
  let page = first;
  yield page;
  while (page.hasNextPage()) {
    const before = page.nextStartingAfter;
    page = await page.getNextPage();
    yield page;
    // A cursor that does not move would ask for the same page forever.
    if (page.hasNextPage() && page.nextStartingAfter === before) return;
  }
}

/**
 * A Promise for the first {@link Page} of a list, which you can also iterate to walk every
 * item of every page:
 *
 * ```ts
 * const page = await client.calls.list({ limit: 50 });        // the first page
 * for await (const call of client.calls.list({ status: "completed" })) { ... } // every call
 * ```
 */
export class PagePromise<Item, Body = PageBody<Item>>
  extends APIPromise<Page<Item, Body>>
  implements AsyncIterable<Item>
{
  async *[Symbol.asyncIterator](): AsyncGenerator<Item, void, undefined> {
    const page = await this;
    yield* page;
  }
}
