import type { WebhookEvent } from "../types";
import { WebhookVerificationError } from "./errors";
import { getCrypto } from "./runtime";

/** The header every delivery's signature is in. */
export const SIGNATURE_HEADER = "X-NexaVoxa-Signature";
/** How far a delivery's timestamp may be from your clock, in seconds, by default. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

export interface VerifyOptions {
  /**
   * How far (in seconds, either way) the signature's timestamp may be from your clock.
   * A finite number, 0 or more. Default 300 (five minutes).
   */
  tolerance?: number;
}

/** The raw body of a delivery, exactly as it arrived. */
export type WebhookPayload = string | Uint8Array | ArrayBuffer;

function toBytes(payload: WebhookPayload): Uint8Array {
  if (typeof payload === "string") return new TextEncoder().encode(payload);
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  throw new WebhookVerificationError(
    "Pass the raw request body (a string, Buffer or Uint8Array), not parsed JSON: a parsed and " +
      "re-serialised body never matches the signature.",
  );
}

/** A v1 signature: an HMAC-SHA256, as 64 lowercase hex characters. */
const V1_SIGNATURE = /^[0-9a-f]{64}$/;
/** A timestamp: ASCII digits only. */
const TIMESTAMP = /^[0-9]+$/;

/**
 * The header's timestamp (as sent: it is part of what was signed) and its well-formed v1
 * signatures, as bytes. A v1 value that is not 64 lowercase hex characters is ignored, as are
 * parts other than `t` and `v1`.
 */
function parseHeader(header: string): { timestamp: string; signatures: Uint8Array[] } {
  if (/[\u0080-￿]/.test(header)) {
    throw new WebhookVerificationError(
      `${SIGNATURE_HEADER} has characters that are not ASCII: it is not one of ours.`,
    );
  }
  let timestamp: string | undefined;
  const signatures: Uint8Array[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t") {
      if (timestamp !== undefined) {
        throw new WebhookVerificationError(`${SIGNATURE_HEADER} has more than one timestamp (t=).`);
      }
      timestamp = value;
    } else if (key === "v1" && V1_SIGNATURE.test(value)) {
      signatures.push(fromHex(value));
    }
  }
  if (timestamp === undefined || !TIMESTAMP.test(timestamp)) {
    throw new WebhookVerificationError(`${SIGNATURE_HEADER} has no valid timestamp (t=).`);
  }
  if (signatures.length === 0) {
    throw new WebhookVerificationError(
      `${SIGNATURE_HEADER} has no valid v1 signature (64 lowercase hex characters).`,
    );
  }
  return { timestamp, signatures };
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Equal bytes, compared in time that does not depend on where they differ. */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/**
 * Checks that a webhook delivery came from NexaVoxa, and returns its parsed event.
 *
 * `X-NexaVoxa-Signature` is `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, keyed
 * with the endpoint's signing secret (`whsec_...`). The signature is compared in constant time,
 * and a timestamp more than `tolerance` seconds from your clock is refused, so a captured
 * delivery cannot be replayed later.
 *
 * Throws {@link WebhookVerificationError} for a missing, malformed, wrong or old signature.
 * Uses Web Crypto, so it works in Node, Bun, Deno, edge runtimes and browsers.
 */
export async function verifyWebhook<Data = Record<string, unknown>>(
  payload: WebhookPayload,
  signatureHeader: string | string[] | null | undefined,
  secret: string,
  options: VerifyOptions = {},
): Promise<WebhookEvent<Data>> {
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE_SECONDS;
  if (typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0) {
    throw new WebhookVerificationError("tolerance must be a finite number of seconds, 0 or more.");
  }
  if (typeof secret !== "string" || secret === "") {
    throw new WebhookVerificationError(
      "No webhook signing secret: pass the endpoint's whsec_... secret.",
    );
  }
  const header = Array.isArray(signatureHeader) ? signatureHeader.join(",") : signatureHeader;
  if (typeof header !== "string" || header.trim() === "") {
    throw new WebhookVerificationError(`No ${SIGNATURE_HEADER} header on the request.`);
  }

  const body = toBytes(payload);
  const { timestamp, signatures } = parseHeader(header);

  const encoder = new TextEncoder();
  const prefix = encoder.encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.byteLength + body.byteLength);
  signed.set(prefix, 0);
  signed.set(body, prefix.byteLength);

  const crypto = await getCrypto();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));

  let matched = false;
  for (const candidate of signatures) {
    // Every candidate is compared, so the time taken does not say which one matched.
    if (constantTimeEqual(expected, candidate)) matched = true;
  }
  if (!matched) {
    throw new WebhookVerificationError(
      "The signature does not match: check the secret, and that you passed the raw body.",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  if (!(Math.abs(now - Number(timestamp)) <= tolerance)) {
    throw new WebhookVerificationError(
      `The signature's timestamp is more than ${tolerance} seconds from now: an old or ` +
        "replayed delivery, or a clock that is off.",
    );
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch (cause) {
    throw new WebhookVerificationError("The delivery is signed but its body is not JSON.", {
      cause,
    });
  }
  if (event === null || typeof event !== "object" || Array.isArray(event)) {
    throw new WebhookVerificationError("The delivery is signed but its body is not an event.");
  }
  return event as WebhookEvent<Data>;
}
