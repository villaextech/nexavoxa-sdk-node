import { createReadStream, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contentTypeFor } from "../../src/core/uploads";
import { errorResponse, jsonResponse, makeClient, type Recorded } from "./helpers";

const KB = "4821_clinic_faq";
const TEXT = "Open 9 to 5, Monday to Friday. Café ✓";

/** Parses what was sent with the platform's own multipart parser. */
async function parseMultipart(request: Recorded) {
  const contentType = request.headers.get("content-type")!;
  const form = await new Response(request.body as Uint8Array<ArrayBuffer>, {
    headers: { "content-type": contentType },
  }).formData();
  const file = form.get("file") as File;
  return {
    contentType,
    filename: file.name,
    fileType: file.type,
    text: await file.text(),
    title: form.get("title"),
    docId: form.get("doc_id"),
    fields: [...form.keys()],
  };
}

function uploadClient() {
  return makeClient(() =>
    jsonResponse(202, { id: "hours", object: "kb_document", status: "pending" }),
  );
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nexavoxa-upload-"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("uploads", () => {
  it("from a path: the file name and type come from the path", async () => {
    const path = join(dir, "opening hours.md");
    writeFileSync(path, TEXT);
    const { client, calls } = uploadClient();
    const doc = await client.knowledgeBases.documents.upload(KB, { file: path, title: "Hours" });
    expect(doc).toMatchObject({ id: "hours", status: "pending" });
    const sent = await parseMultipart(calls[0]!);
    expect(sent.filename).toBe("opening hours.md");
    expect(sent.fileType).toBe("text/markdown");
    expect(sent.text).toBe(TEXT);
    expect(sent.title).toBe("Hours");
    expect(sent.docId).toBeNull();
  });

  it("from bytes (a Buffer), with a filename", async () => {
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, {
      file: Buffer.from(TEXT),
      filename: "hours.txt",
      doc_id: "hours",
    });
    const sent = await parseMultipart(calls[0]!);
    expect(sent).toMatchObject({ filename: "hours.txt", fileType: "text/plain", text: TEXT, docId: "hours" });
    expect(sent.fields).toEqual(["doc_id", "file"]);
  });

  it("from an ArrayBuffer", async () => {
    const { client, calls } = uploadClient();
    const bytes = new TextEncoder().encode(TEXT);
    await client.knowledgeBases.documents.upload(KB, { file: bytes.buffer, filename: "a.txt" });
    expect((await parseMultipart(calls[0]!)).text).toBe(TEXT);
  });

  it("from a File (its name and type)", async () => {
    const { client, calls } = uploadClient();
    // File is a global from Node 20; Node 18 has it in node:buffer.
    const FileClass = (globalThis.File ?? (await import("node:buffer")).File) as typeof File;
    const file = new FileClass([TEXT], "faq.md", { type: "text/markdown" });
    await client.knowledgeBases.documents.upload(KB, { file });
    expect(await parseMultipart(calls[0]!)).toMatchObject({
      filename: "faq.md",
      fileType: "text/markdown",
      text: TEXT,
    });
  });

  it("from a Blob, with an explicit name and content type", async () => {
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, {
      file: new Blob([TEXT]),
      filename: "notes",
      contentType: "text/plain",
    });
    expect(await parseMultipart(calls[0]!)).toMatchObject({
      filename: "notes",
      fileType: "text/plain",
      text: TEXT,
    });
  });

  it("from a web ReadableStream", async () => {
    const { client, calls } = uploadClient();
    const bytes = new TextEncoder().encode(TEXT);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    });
    await client.knowledgeBases.documents.upload(KB, { file: stream, filename: "s.txt" });
    expect((await parseMultipart(calls[0]!)).text).toBe(TEXT);
  });

  it("from a Node stream (fs.createReadStream brings its file name)", async () => {
    const path = join(dir, "from-stream.txt");
    writeFileSync(path, TEXT);
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, { file: createReadStream(path) });
    expect(await parseMultipart(calls[0]!)).toMatchObject({
      filename: "from-stream.txt",
      fileType: "text/plain",
      text: TEXT,
    });
  });

  it("from any async iterable of chunks", async () => {
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, {
      file: Readable.from(["Open ", "9 to 5."]),
      filename: "it.txt",
    });
    expect((await parseMultipart(calls[0]!)).text).toBe("Open 9 to 5.");
  });

  it("a PDF keeps its bytes exactly", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x00, 0xff, 0x0d, 0x0a]);
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, { file: pdf, filename: "scan.pdf" });
    const request = calls[0]!;
    const form = await new Response(request.body as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": request.headers.get("content-type")! },
    }).formData();
    const file = form.get("file") as File;
    expect(file.type).toBe("application/pdf");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(pdf);
  });

  it("escapes quotes and line breaks in the file name", async () => {
    const { client, calls } = uploadClient();
    await client.knowledgeBases.documents.upload(KB, {
      file: new TextEncoder().encode("x"),
      filename: 'a"b\r\nc.txt',
    });
    const raw = new TextDecoder().decode(calls[0]!.body as Uint8Array);
    expect(raw).toContain('filename="a%22b%0D%0Ac.txt"');
  });

  it("sends the same bytes (same boundary) on a retry, with the same Idempotency-Key", async () => {
    vi.useFakeTimers();
    const { client, calls } = makeClient((_r, i) =>
      i === 0 ? errorResponse(503, "unavailable", "later", {}, { "retry-after": "1" }) : jsonResponse(202, { id: "d" }),
    );
    const pending = client.knowledgeBases.documents.upload(KB, {
      file: new TextEncoder().encode(TEXT),
      filename: "hours.txt",
    });
    await vi.runAllTimersAsync();
    await pending;
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual(calls[0]!.body);
    expect(calls[1]!.headers.get("content-type")).toBe(calls[0]!.headers.get("content-type"));
    expect(calls[1]!.headers.get("idempotency-key")).toBe(calls[0]!.headers.get("idempotency-key"));
  });

  it("two uploads with the same idempotencyKey send the same bytes (so the API replays)", async () => {
    const { client, calls } = uploadClient();
    const send = () =>
      client.knowledgeBases.documents.upload(
        KB,
        { file: new TextEncoder().encode(TEXT), filename: "hours.txt", title: "Hours" },
        { idempotencyKey: "upload-hours-1" },
      );
    await send();
    await send();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual(calls[0]!.body);
    expect(calls[0]!.headers.get("idempotency-key")).toBe("upload-hours-1");
    expect(calls[1]!.headers.get("idempotency-key")).toBe("upload-hours-1");
  });

  it("uploads without a key of your own get different boundaries", async () => {
    const { client, calls } = uploadClient();
    const file = new TextEncoder().encode(TEXT);
    await client.knowledgeBases.documents.upload(KB, { file, filename: "a.txt" });
    await client.knowledgeBases.documents.upload(KB, { file, filename: "a.txt" });
    expect(calls[0]!.headers.get("content-type")).not.toBe(calls[1]!.headers.get("content-type"));
  });

  it("a missing file path is an error before anything is sent", async () => {
    const { client, calls } = uploadClient();
    await expect(
      client.knowledgeBases.documents.upload(KB, { file: join(dir, "nope.pdf") }),
    ).rejects.toThrow(/ENOENT|no such file/i);
    expect(calls).toHaveLength(0);
  });

  it("refuses something that is not a file", async () => {
    const { client } = uploadClient();
    await expect(
      client.knowledgeBases.documents.upload(KB, { file: 42 as unknown as Uint8Array }),
    ).rejects.toThrow(/Unsupported file/);
  });

  it("content types by extension", () => {
    expect(contentTypeFor("a.PDF")).toBe("application/pdf");
    expect(contentTypeFor("a.txt")).toBe("text/plain");
    expect(contentTypeFor("a.md")).toBe("text/markdown");
    expect(contentTypeFor("a.markdown")).toBe("text/markdown");
    expect(contentTypeFor("a.docx")).toBe("application/octet-stream");
    expect(contentTypeFor("noext")).toBe("application/octet-stream");
  });
});
