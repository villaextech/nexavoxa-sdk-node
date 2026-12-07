/**
 * Webhook signature verification against vectors the API itself signed
 * (`tests/fixtures/webhook-vectors.json`: made with the API's own signing function, and each
 * verdict checked with the API's own verifier).
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NexaVoxa, verifyWebhook, WebhookVerificationError } from "../../src/index";

interface Vector {
  name: string;
  secret: string;
  header: string;
  body_base64: string;
  now: number;
  tolerance: number;
  valid: boolean;
}

const here = dirname(fileURLToPath(import.meta.url));
const { vectors } = JSON.parse(
  readFileSync(resolve(here, "../fixtures/webhook-vectors.json"), "utf8"),
) as { vectors: Vector[] };

const client = new NexaVoxa({ apiKey: null });

function atTime(seconds: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(seconds * 1000);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("API-signed vectors", () => {
  it("has both valid and invalid vectors", () => {
    expect(vectors.filter((v) => v.valid).length).toBeGreaterThanOrEqual(4);
    expect(vectors.filter((v) => !v.valid).length).toBeGreaterThanOrEqual(6);
  });

  for (const v of vectors) {
    it(`${v.name}: ${v.valid ? "accepted" : "refused"}`, async () => {
      atTime(v.now);
      const body = Buffer.from(v.body_base64, "base64");
      const run = client.webhooks.verify(body, v.header, v.secret, { tolerance: v.tolerance });
      if (v.valid) {
        const event = await run;
        expect(event.object).toBe("event");
        expect(event.event).toBe("call.ended");
        expect(JSON.parse(body.toString("utf8"))).toEqual(event);
      } else {
        await expect(run).rejects.toBeInstanceOf(WebhookVerificationError);
      }
    });
  }
});

describe("verify", () => {
  const v = vectors.find((x) => x.name === "valid")!;
  const body = Buffer.from(v.body_base64, "base64");

  it("takes the body as a string, Uint8Array or ArrayBuffer", async () => {
    atTime(v.now);
    await expect(verifyWebhook(body.toString("utf8"), v.header, v.secret)).resolves.toBeTruthy();
    await expect(verifyWebhook(new Uint8Array(body), v.header, v.secret)).resolves.toBeTruthy();
    const copy = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
    await expect(verifyWebhook(copy, v.header, v.secret)).resolves.toBeTruthy();
  });

  it("takes the header as Node gives it (string or array), with spaces", async () => {
    atTime(v.now);
    await expect(verifyWebhook(body, [v.header], v.secret)).resolves.toBeTruthy();
    await expect(verifyWebhook(body, v.header.replace(",", ", "), v.secret)).resolves.toBeTruthy();
  });

  it("accepts the header when one of several v1 signatures matches", async () => {
    atTime(v.now);
    const header = `${v.header.split(",")[0]},v1=${"0".repeat(64)},${v.header.split(",")[1]}`;
    await expect(verifyWebhook(body, header, v.secret)).resolves.toBeTruthy();
  });

  it("uses five minutes by default", async () => {
    atTime(v.now + 300);
    await expect(verifyWebhook(body, v.header, v.secret)).resolves.toBeTruthy();
    atTime(v.now + 301);
    await expect(verifyWebhook(body, v.header, v.secret)).rejects.toThrow(/300 seconds/);
  });

  it("tolerance must be a finite number, 0 or more: NaN and Infinity are refused", async () => {
    atTime(v.now);
    for (const tolerance of [Number.NaN, Infinity, -Infinity, -1, "300" as unknown as number]) {
      await expect(verifyWebhook(body, v.header, v.secret, { tolerance }), String(tolerance)).rejects.toThrow(
        WebhookVerificationError,
      );
    }
    await expect(verifyWebhook(body, v.header, v.secret, { tolerance: 0 })).resolves.toBeTruthy();
  });

  it("refuses parsed JSON with a hint to pass the raw body", async () => {
    atTime(v.now);
    await expect(
      verifyWebhook(JSON.parse(body.toString()) as unknown as string, v.header, v.secret),
    ).rejects.toThrow(/raw request body/);
  });

  it("refuses a missing header, secret or a bad tolerance", async () => {
    await expect(verifyWebhook(body, undefined, v.secret)).rejects.toThrow(/No X-NexaVoxa-Signature/);
    await expect(verifyWebhook(body, "", v.secret)).rejects.toThrow(WebhookVerificationError);
    await expect(verifyWebhook(body, v.header, "")).rejects.toThrow(/secret/);
    await expect(verifyWebhook(body, v.header, v.secret, { tolerance: -1 })).rejects.toThrow(
      /tolerance/,
    );
  });

  it("ignores a signature in upper-case hex (the API sends lower case)", async () => {
    atTime(v.now);
    await expect(verifyWebhook(body, v.header.toUpperCase().replace("T=", "t=").replace("V1=", "v1="), v.secret)).rejects.toThrow(
      /no valid v1 signature/,
    );
  });

});

describe("malformed headers are a WebhookVerificationError, never a crash", () => {
  const vv = vectors.find((x) => x.name === "valid")!;
  const raw = Buffer.from(vv.body_base64, "base64");
  const [tPart, v1Part] = vv.header.split(",") as [string, string];

  it.each([
    ["v1 with non-ASCII", `${tPart},v1=éé`],
    ["v1 of the right length in non-ASCII", `${tPart},v1=${"é".repeat(64)}`],
    ["t with a superscript digit", `t=²,${v1Part}`],
    ["t with Arabic-Indic digits", `t=١٢٣,${v1Part}`],
    ["t that is not a number", `t=abc,${v1Part}`],
    ["t negative", `t=-1,${v1Part}`],
    ["t as a float", `t=1.5,${v1Part}`],
    ["a valid header with a non-ASCII part added", `${vv.header},x=ü`],
    ["two timestamps", `${tPart},${tPart},${v1Part}`],
    ["v1 too short", `${tPart},v1=abcd`],
    ["v1 too long", `${tPart},v1=${"a".repeat(66)}`],
    ["v1 not hex", `${tPart},v1=${"z".repeat(64)}`],
    ["only commas and equals", ",,=,=="],
    ["a huge t", `t=${"9".repeat(400)},${v1Part}`],
  ])("%s", async (_name, header) => {
    atTime(vv.now);
    const error = await verifyWebhook(raw, header, vv.secret).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WebhookVerificationError);
  });

  it("ignores a malformed (ASCII) v1 next to a good one", async () => {
    atTime(vv.now);
    await expect(verifyWebhook(raw, `${tPart},v1=xyz,v1=${"A".repeat(64)},${v1Part}`, vv.secret)).resolves.toBeTruthy();
  });

  it("refuses the whole header when any of it is not ASCII, even next to a good v1", async () => {
    atTime(vv.now);
    await expect(verifyWebhook(raw, `${tPart},v1=éé,${v1Part}`, vv.secret)).rejects.toThrow(/not ASCII/);
  });

  it("signs the timestamp exactly as sent (leading zeros are part of it)", async () => {
    const now = 1_800_000_000;
    atTime(now);
    const body = JSON.stringify({ id: "whd_z", object: "event", event: "call.started", data: {} });
    const sig = createHmac("sha256", "whsec_z").update(`0${now}.${body}`).digest("hex");
    await expect(verifyWebhook(body, `t=0${now},v1=${sig}`, "whsec_z")).resolves.toBeTruthy();
    const other = createHmac("sha256", "whsec_z").update(`${now}.${body}`).digest("hex");
    await expect(verifyWebhook(body, `t=0${now},v1=${other}`, "whsec_z")).rejects.toThrow(/does not match/);
  });
});

describe("other checks", () => {
  const v = vectors.find((x) => x.name === "valid")!;
  const body = Buffer.from(v.body_base64, "base64");

  it("refuses a signed body that is not a JSON object", async () => {
    atTime(1_800_000_000);
    const raw = "[1,2,3]";
    const sig = createHmac("sha256", "whsec_x").update(`1800000000.${raw}`).digest("hex");
    await expect(verifyWebhook(raw, `t=1800000000,v1=${sig}`, "whsec_x")).rejects.toThrow(
      /not an event/,
    );
  });

  it("agrees with node:crypto on fresh signatures", async () => {
    const now = 1_800_000_123;
    atTime(now);
    const raw = JSON.stringify({ id: "whd_1", object: "event", event: "call.started", data: {} });
    const sig = createHmac("sha256", "whsec_fresh").update(`${now}.`).update(raw).digest("hex");
    const event = await verifyWebhook(raw, `t=${now},v1=${sig}`, "whsec_fresh");
    expect(event.event).toBe("call.started");
  });

  it("falls back to node:crypto's Web Crypto when there is no global crypto (Node 18)", async () => {
    atTime(v.now);
    vi.stubGlobal("crypto", undefined);
    expect(globalThis.crypto).toBeUndefined();
    await expect(verifyWebhook(body, v.header, v.secret)).resolves.toBeTruthy();
  });

  it("needs no API key and makes no request", async () => {
    atTime(v.now);
    const fetch = vi.fn();
    const keyless = new NexaVoxa({ apiKey: null, fetch });
    await keyless.webhooks.verify(body, v.header, v.secret);
    expect(fetch).not.toHaveBeenCalled();
  });
});
