import type { RequestOptions } from "../client";
import type { APIPromise } from "../core/api-promise";
import type { PagePromise } from "../core/pagination";
import { randomUUID, sha256Hex } from "../core/runtime";
import { multipartBody, toFileParts, type Uploadable } from "../core/uploads";
import type {
  DocumentAddParams,
  DocumentListParams,
  KnowledgeBase,
  KnowledgeBaseCreateParams,
  KnowledgeBaseDocument,
  KnowledgeBaseListParams,
  ListResponse,
} from "../types";
import { APIResource } from "./resource";

/** What to upload, and the document's optional `title` and `doc_id`. */
export interface DocumentUploadParams {
  /** The file: a path (Node, Bun, Deno), a Blob or File, bytes, or a stream. */
  file: Uploadable;
  /** The file name the API sees; its extension (`.pdf`, `.txt`, `.md`) tells it the type. */
  filename?: string;
  /** The file's content type. Default: from the file name. */
  contentType?: string;
  /** A label for the document, up to 200 characters. */
  title?: string;
  /** Your id for it: letters, digits, `.`, `_`, `:` and `-`, up to 200. Made for you if absent. */
  doc_id?: string;
}

/** Text, web pages and files your agents answer from. */
export class KnowledgeBases extends APIResource {
  /** A knowledge base's documents. */
  readonly documents: Documents = new Documents(this._client);

  /**
   * Create a knowledge base from `text` (indexed before this returns) and/or `urls` (each read
   * and indexed in the background). A name you have used before adds to that knowledge base.
   */
  create(body: KnowledgeBaseCreateParams, options?: RequestOptions): APIPromise<KnowledgeBase> {
    return this._client.request("knowledgeBases.create", { body, options });
  }

  /** Your knowledge bases, newest first, with document counts by status. */
  list(
    query: KnowledgeBaseListParams = {},
    options?: RequestOptions,
  ): PagePromise<KnowledgeBase, ListResponse<KnowledgeBase>> {
    return this._client.requestPage("knowledgeBases.list", { query, options });
  }

  /** A knowledge base, with its `status` and `status_counts`. */
  get(kbId: string, options?: RequestOptions): APIPromise<KnowledgeBase> {
    return this._client.request("knowledgeBases.get", { params: { kb_id: kbId }, options });
  }

  /** Delete a knowledge base and every document in it. Refused while an agent uses it. */
  delete(kbId: string, options?: RequestOptions): APIPromise<void> {
    return this._client.request("knowledgeBases.delete", { params: { kb_id: kbId }, options });
  }
}

/** The documents of one knowledge base. */
export class Documents extends APIResource {
  /** The knowledge base's documents, newest first, each with its `status`. */
  list(
    kbId: string,
    query: DocumentListParams = {},
    options?: RequestOptions,
  ): PagePromise<KnowledgeBaseDocument, ListResponse<KnowledgeBaseDocument>> {
    return this._client.requestPage("knowledgeBases.documents.list", {
      params: { kb_id: kbId },
      query,
      options,
    });
  }

  /**
   * Add a document: `text` (indexed now, `ready`) or `url` (a public page, `pending` until it is
   * read; the URL becomes the document's id). Indexing is charged to your balance.
   */
  add(
    kbId: string,
    body: DocumentAddParams,
    options?: RequestOptions,
  ): APIPromise<KnowledgeBaseDocument> {
    return this._client.request("knowledgeBases.documents.add", {
      params: { kb_id: kbId },
      body,
      options,
    });
  }

  /**
   * Upload a file (a PDF with selectable text, a .txt or a .md, up to 10 MB) to index in the
   * background. The document comes back `pending`; follow it with {@link get}.
   *
   * A file whose request is over 1 MiB is not protected by the Idempotency-Key, so the client
   * does not retry it after a timeout or a dropped connection. A path that cannot be read
   * throws the platform's own error (for example `ENOENT`).
   *
   * ```ts
   * await client.knowledgeBases.documents.upload(kbId, { file: "./faq.pdf" });
   * await client.knowledgeBases.documents.upload(kbId, {
   *   file: new TextEncoder().encode("Open 9 to 5."),
   *   filename: "hours.txt",
   * });
   * ```
   */
  upload(
    kbId: string,
    params: DocumentUploadParams,
    options?: RequestOptions,
  ): APIPromise<KnowledgeBaseDocument> {
    const prepared = (async () => {
      const file = await toFileParts(params.file, {
        filename: params.filename,
        contentType: params.contentType,
      });
      // The API matches a repeated Idempotency-Key by the body's bytes (for a body up to 1 MiB;
      // a larger one is not protected by the key). With your own key the boundary comes from
      // the key, so sending the same file again with it replays the first answer; otherwise it
      // is random (and each retry of this request reuses it).
      const seed = options?.idempotencyKey;
      const boundary = `NexaVoxaFormBoundary${
        seed === undefined ? (await randomUUID()).replace(/-/g, "") : (await sha256Hex(seed)).slice(0, 32)
      }`;
      const fields: Array<[string, string]> = [];
      if (params.title !== undefined) fields.push(["title", params.title]);
      if (params.doc_id !== undefined) fields.push(["doc_id", params.doc_id]);
      return {
        body: multipartBody(boundary, fields, { field: "file", ...file }),
        contentType: `multipart/form-data; boundary=${boundary}`,
      };
    })();
    return this._client.requestPrepared<KnowledgeBaseDocument>(
      "knowledgeBases.documents.upload",
      prepared.then(({ body, contentType }) => ({
        params: { kb_id: kbId },
        body,
        bodyType: "multipart" as const,
        contentType,
        options,
      })),
    );
  }

  /**
   * A document: its `status`, the reason it failed (`error`), its size and dates. A web page's
   * id is its URL; it is percent-encoded for you.
   */
  get(kbId: string, docId: string, options?: RequestOptions): APIPromise<KnowledgeBaseDocument> {
    return this._client.request("knowledgeBases.documents.get", {
      params: { kb_id: kbId, doc_id: docId },
      options,
    });
  }

  /** Delete a document and its vectors. Agents stop answering from it at once. */
  delete(kbId: string, docId: string, options?: RequestOptions): APIPromise<void> {
    return this._client.request("knowledgeBases.documents.delete", {
      params: { kb_id: kbId, doc_id: docId },
      options,
    });
  }
}
