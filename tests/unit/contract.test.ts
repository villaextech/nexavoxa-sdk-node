/**
 * The SDK against the API's OpenAPI document (`spec/openapi.json` at the repository root).
 *
 * Every operation in the spec (except the MCP endpoint, out of scope on purpose) maps to exactly
 * one SDK method, every SDK method maps to an operation in the spec, and they agree on the
 * Idempotency-Key, the query parameters, the path parameters, auth and paging. A new endpoint
 * in the spec fails this test until it has a method.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NexaVoxa, OPERATIONS, OUT_OF_SCOPE, type Operation } from "../../src/index";

interface SpecParameter {
  name: string;
  in: "query" | "path" | "header" | "cookie";
  required?: boolean;
}
interface SpecOperation {
  operationId: string;
  parameters?: SpecParameter[];
  security?: unknown[];
  requestBody?: { content: Record<string, unknown> };
}

const here = dirname(fileURLToPath(import.meta.url));
const spec = JSON.parse(readFileSync(resolve(here, "../../spec/openapi.json"), "utf8")) as {
  paths: Record<string, Record<string, SpecOperation>>;
};

const METHODS = ["get", "post", "put", "patch", "delete"] as const;
const specOperations: Array<{ method: string; path: string; op: SpecOperation }> = [];
for (const [path, item] of Object.entries(spec.paths)) {
  for (const method of METHODS) {
    const op = item[method];
    if (op) specOperations.push({ method: method.toUpperCase(), path, op });
  }
}

const key = (method: string, path: string) => `${method} ${path}`;
const outOfScope = new Set(OUT_OF_SCOPE.map((o) => key(o.method, o.path)));
const registry = Object.entries(OPERATIONS) as Array<[string, Operation]>;

function specFor(operation: Operation): SpecOperation | undefined {
  return spec.paths[operation.path]?.[operation.method.toLowerCase()];
}

describe("contract with spec/openapi.json", () => {
  it("reads the spec", () => {
    expect(specOperations.length).toBeGreaterThan(50);
  });

  it("covers every operation in the spec (except the out-of-scope ones) exactly once", () => {
    const missing: string[] = [];
    const duplicated: string[] = [];
    for (const { method, path } of specOperations) {
      if (outOfScope.has(key(method, path))) continue;
      const matches = registry.filter(([, o]) => o.method === method && o.path === path);
      if (matches.length === 0) missing.push(key(method, path));
      if (matches.length > 1) duplicated.push(`${key(method, path)}: ${matches.map(([n]) => n)}`);
    }
    expect(missing, "operations in the spec with no SDK method").toEqual([]);
    expect(duplicated, "operations with more than one SDK method").toEqual([]);
  });

  it("has nothing that is not in the spec", () => {
    const unknown = registry
      .filter(([, o]) => specFor(o) === undefined)
      .map(([name, o]) => `${name}: ${key(o.method, o.path)}`);
    expect(unknown).toEqual([]);
  });

  it("lists as out of scope only operations that exist (POST /v1/mcp)", () => {
    for (const o of OUT_OF_SCOPE) expect(spec.paths[o.path]?.[o.method.toLowerCase()]).toBeDefined();
    expect([...outOfScope]).toEqual(["POST /v1/mcp"]);
  });

  it("accounts for every spec operation: covered + out of scope = all", () => {
    expect(registry.length + OUT_OF_SCOPE.length).toBe(specOperations.length);
  });

  for (const [name, operation] of registry) {
    describe(name, () => {
      const op = specFor(operation);

      it("is a method on the client", () => {
        const client = new NexaVoxa({ apiKey: "nxa_test_contract", fetch: async () => new Response() });
        let target: unknown = client;
        for (const part of name.split(".")) target = (target as Record<string, unknown>)[part];
        expect(typeof target).toBe("function");
      });

      it("sends an Idempotency-Key exactly when the spec lists one", () => {
        const takesKey = (op?.parameters ?? []).some(
          (p) => p.in === "header" && p.name.toLowerCase() === "idempotency-key",
        );
        expect(operation.idempotent).toBe(takesKey);
      });

      it("knows the spec's query parameters", () => {
        const query = (op?.parameters ?? []).filter((p) => p.in === "query").map((p) => p.name);
        expect([...operation.query].sort()).toEqual(query.sort());
      });

      it("fills exactly the spec's path parameters", () => {
        const specPath = (op?.parameters ?? []).filter((p) => p.in === "path").map((p) => p.name);
        const inTemplate = [...operation.path.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
        expect(inTemplate.sort()).toEqual(specPath.sort());
      });

      it("authenticates exactly when the spec asks for a key", () => {
        expect(operation.auth).toBe((op?.security ?? []).length > 0);
      });

      it("pages exactly when the spec takes starting_after", () => {
        const pages = (op?.parameters ?? []).some((p) => p.name === "starting_after");
        expect(operation.cursor !== undefined).toBe(pages);
      });
    });
  }
});
