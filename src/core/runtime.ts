/**
 * The few things that differ between Node, Bun, Deno, edge runtimes and browsers.
 *
 * Nothing here imports a `node:` module at load time: Node-only modules are loaded with
 * {@link importNodeModule} on the code paths that need them (a file path upload, Web Crypto on a
 * Node 18 without the global), so the library loads in every runtime.
 */

type Env = Record<string, string | undefined>;

interface MaybeGlobals {
  process?: { env?: Env };
  Deno?: { env?: { get(name: string): string | undefined } };
  Bun?: unknown;
  EdgeRuntime?: unknown;
  window?: { document?: unknown };
  self?: unknown;
  WorkerGlobalScope?: unknown;
  navigator?: { userAgent?: unknown };
  crypto?: Crypto;
}

const globals = globalThis as unknown as MaybeGlobals;

/** An environment variable, or undefined where there is no environment (a browser). */
export function readEnv(name: string): string | undefined {
  try {
    const fromProcess = globals.process?.env?.[name];
    if (fromProcess !== undefined) return fromProcess.trim() || undefined;
  } catch {
    // Some runtimes throw on env access without permission.
  }
  try {
    const fromDeno = globals.Deno?.env?.get(name);
    if (fromDeno !== undefined) return fromDeno.trim() || undefined;
  } catch {
    // Deno without --allow-env.
  }
  return undefined;
}

/**
 * True in a web page or a browser's Web Worker: code whose source anyone can read. False in Node,
 * Bun, Deno and server-side worker runtimes (Cloudflare Workers, Vercel Edge).
 */
export function isBrowser(): boolean {
  if (typeof globals.window !== "undefined" && typeof globals.window.document !== "undefined") {
    return true;
  }
  return isBrowserWorker();
}

function isBrowserWorker(): boolean {
  const Scope = globals.WorkerGlobalScope;
  if (typeof Scope !== "function") return false;
  try {
    if (!(globals.self instanceof (Scope as new () => unknown))) return false;
  } catch {
    return false;
  }
  // Server runtimes built on the same Web APIs can have a WorkerGlobalScope too.
  if (globals.Deno !== undefined || globals.Bun !== undefined || globals.EdgeRuntime !== undefined) {
    return false;
  }
  return globals.navigator?.userAgent !== "Cloudflare-Workers";
}

/**
 * Loads a Node built-in at run time. The specifier is built from a variable so bundlers for
 * browsers and edge runtimes do not try to resolve it.
 */
export async function importNodeModule<T>(name: string): Promise<T> {
  const specifier = `node:${name}`;
  return (await import(/* webpackIgnore: true */ /* @vite-ignore */ specifier)) as T;
}

let cryptoPromise: Promise<Crypto> | undefined;

/** Web Crypto: the global where there is one, else Node's (Node 18 without the global). */
export function getCrypto(): Promise<Crypto> {
  if (globals.crypto?.subtle) return Promise.resolve(globals.crypto);
  cryptoPromise ??= importNodeModule<{ webcrypto: Crypto }>("crypto").then((m) => m.webcrypto);
  return cryptoPromise;
}

/** A random (version 4) UUID, for Idempotency-Key. */
export async function randomUUID(): Promise<string> {
  const crypto = await getCrypto();
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The SHA-256 of a string, as lowercase hex. */
export async function sha256Hex(text: string): Promise<string> {
  const crypto = await getCrypto();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Waits `ms` milliseconds, or rejects as soon as `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
