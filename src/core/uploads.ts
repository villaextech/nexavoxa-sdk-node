import { NexaVoxaError } from "./errors";
import { importNodeModule } from "./runtime";

/**
 * A file to upload:
 *
 * - a path (`string`), read from disk: Node, Bun and Deno only;
 * - a `Blob` or `File` (a `File` brings its name and type);
 * - bytes: a `Uint8Array` (a Node `Buffer` is one), an `ArrayBuffer` or another typed array;
 * - a stream: a web `ReadableStream`, or any async iterable of chunks (a Node `Readable`, such
 *   as `fs.createReadStream(path)`).
 *
 * A string is always a path, never the file's contents: to add text, use
 * `client.knowledgeBases.documents.add(kbId, { text })`.
 */
export type Uploadable =
  | string
  | Blob
  | ArrayBuffer
  | ArrayBufferView
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array | string>;

export interface FileParts {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
}

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
};

/** The content type for a file name, from its extension. */
export function contentTypeFor(filename: string): string {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename)?.[1]?.toLowerCase();
  return (ext && CONTENT_TYPES[ext]) || "application/octet-stream";
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

async function collect(chunks: AsyncIterable<Uint8Array | string>): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of chunks) {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.byteLength;
  }
  return concat(parts, length);
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    length += value.byteLength;
  }
  return concat(parts, length);
}

function concat(parts: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<Uint8Array | string> {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Record<symbol, unknown>)[Symbol.asyncIterator] === "function"
  );
}

function isReadableStream(value: unknown): value is ReadableStream<Uint8Array> {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as ReadableStream).getReader === "function"
  );
}

/**
 * Reads an {@link Uploadable} into memory with its name and type. The API needs the
 * `Content-Length` of an upload (and caps files at 10 MB), so a stream is read in full first.
 */
export async function toFileParts(
  file: Uploadable,
  options: { filename?: string | undefined; contentType?: string | undefined } = {},
): Promise<FileParts> {
  let bytes: Uint8Array;
  let name: string | undefined;
  let type: string | undefined;

  if (typeof file === "string") {
    const fs = await importNodeModule<{ readFile(path: string): Promise<Uint8Array> }>(
      "fs/promises",
    ).catch((cause: unknown) => {
      throw new NexaVoxaError(
        "Uploading from a file path needs a runtime with a file system (Node, Bun or Deno). " +
          "Pass a Blob, a File or bytes instead.",
        { cause },
      );
    });
    const data = await fs.readFile(file);
    bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    name = basename(file);
  } else if (typeof Blob !== "undefined" && file instanceof Blob) {
    bytes = new Uint8Array(await file.arrayBuffer());
    name = (file as { name?: unknown }).name as string | undefined;
    type = file.type || undefined;
  } else if (file instanceof ArrayBuffer) {
    bytes = new Uint8Array(file);
  } else if (ArrayBuffer.isView(file)) {
    bytes = new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
  } else if (isReadableStream(file)) {
    bytes = await readStream(file);
  } else if (isAsyncIterable(file)) {
    const path = (file as { path?: unknown }).path;
    if (typeof path === "string") name = basename(path);
    bytes = await collect(file);
  } else {
    throw new NexaVoxaError(
      "Unsupported file: pass a path, a Blob or File, bytes, or a stream.",
    );
  }

  const filename = options.filename ?? (typeof name === "string" && name ? name : "file");
  const contentType = options.contentType ?? type ?? contentTypeFor(filename);
  return { bytes, filename, contentType };
}

/** Quotes a multipart parameter value the way browsers do (HTML's form encoding). */
function quoted(value: string): string {
  return value.replace(/"/g, "%22").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * A `multipart/form-data` body, built into one byte array.
 *
 * Built here rather than with `FormData` so the bytes are the same on every retry: the API's
 * Idempotency-Key compares a retry's body with the first one, and `FormData` picks a new
 * boundary each time it is sent. It also gives the request its `Content-Length`.
 */
export function multipartBody(
  boundary: string,
  fields: Array<[string, string]>,
  file: { field: string } & FileParts,
): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, value] of fields) {
    parts.push(
      encoder.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(name)}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  parts.push(
    encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(file.field)}"; ` +
        `filename="${quoted(file.filename)}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
    ),
  );
  parts.push(file.bytes);
  parts.push(encoder.encode(`\r\n--${boundary}--\r\n`));
  return concat(
    parts,
    parts.reduce((n, p) => n + p.byteLength, 0),
  );
}
