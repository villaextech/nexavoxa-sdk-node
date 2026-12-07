// Packs the built package, installs the tarball into an empty folder outside the repo, and
// checks that both `require("nexavoxa")` and `import "nexavoxa"` load it and make one call
// (against a fake fetch: nothing goes over the network). Also type-checks an ESM consumer with
// `moduleResolution: nodenext`.
//
// Run `npm run build` first. Usage: node scripts/smoke.mjs [--keep]
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keep = process.argv.includes("--keep");

// npm is a .cmd script on Windows, so it needs a shell there; node (whose path may hold spaces) does not.
function run(command, args, cwd) {
  const shell = command === "npm" && process.platform === "win32";
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(`${command} ${args.join(" ")} failed (exit ${result.status})`);
  }
  return result.stdout;
}

if (!existsSync(join(root, "dist", "index.js")) || !existsSync(join(root, "dist", "index.cjs"))) {
  console.error("dist/ is missing: run `npm run build` first.");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "nexavoxa-smoke-"));
let failed = false;
try {
  const packed = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", dir], root));
  const tarball = join(dir, packed[0].filename);
  const files = packed[0].files.map((f) => f.path).sort();
  console.log(`packed ${packed[0].filename}: ${files.length} files (${files.join(", ")})`);
  for (const unwanted of files.filter((f) => !/^(dist\/|README\.md$|CHANGELOG\.md$|LICENSE$|package\.json$)/.test(f))) {
    throw new Error(`unexpected file in the package: ${unwanted}`);
  }

  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "smoke", private: true }));
  run("npm", ["install", tarball, "--no-audit", "--no-fund", "--ignore-scripts"], dir);

  // One fake fetch for both consumers: answers GET /v1/agents and 404s everything else.
  const fakeFetch = `async (url, init) => {
    const headers = new Headers(init && init.headers);
    if (headers.get("authorization") !== "Bearer nxa_test_smoke") throw new Error("no key sent");
    if (String(url) === "https://api.example.test/v1/agents?limit=1") {
      return new Response(JSON.stringify({ object: "list", data: [{ id: 7, name: "Front desk" }], has_more: false }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: { code: "not_found", message: "No such call.", status: 404, request_id: "req_smoke" } }), {
      status: 404, headers: { "content-type": "application/json" },
    });
  }`;
  const body = (label) => `
    const client = new NexaVoxa({ apiKey: "nxa_test_smoke", baseURL: "https://api.example.test", maxRetries: 0, fetch: ${fakeFetch} });
    if (!client.isSandbox) throw new Error("isSandbox");
    if (typeof VERSION !== "string" || typeof verifyWebhook !== "function") throw new Error("exports");
    const page = await client.agents.list({ limit: 1 });
    if (page.data[0].name !== "Front desk" || page.hasMore) throw new Error("list: " + JSON.stringify(page.body));
    const error = await client.calls.get("call_missing").catch((e) => e);
    if (!(error instanceof NotFoundError) || error.requestId !== "req_smoke") throw new Error("error: " + error);
    if (inspect(client).includes("smoke") || JSON.stringify(client).includes("smoke")) throw new Error("the key shows in logs");
    const bad = await client.calls.get("..").catch((e) => e);
    if (!(bad instanceof TypeError)) throw new Error("a '..' id was not refused: " + bad);
    console.log("${label} ok: nexavoxa " + VERSION);
  `;
  writeFileSync(
    join(dir, "cjs.cjs"),
    `const { NexaVoxa, NotFoundError, VERSION, verifyWebhook } = require("nexavoxa");
     const { inspect } = require("node:util");
     if (require("nexavoxa").default !== NexaVoxa) throw new Error("default export");
     (async () => { ${body("require (CJS)")} })().catch((e) => { console.error(e); process.exit(1); });`,
  );
  writeFileSync(
    join(dir, "esm.mjs"),
    `import NexaVoxa, { NexaVoxa as Named, NotFoundError, VERSION, verifyWebhook } from "nexavoxa";
     import { inspect } from "node:util";
     if (NexaVoxa !== Named) throw new Error("default export");
     ${body("import (ESM)")}`,
  );
  process.stdout.write(run(process.execPath, ["cjs.cjs"], dir));
  process.stdout.write(run(process.execPath, ["esm.mjs"], dir));

  // The published types, as a strict ESM TypeScript consumer sees them.
  writeFileSync(
    join(dir, "consumer.mts"),
    `import NexaVoxa, { APIError, type Agent, type CallCreateParams } from "nexavoxa";
     const client = new NexaVoxa({ apiKey: "nxa_test_smoke" });
     const params: CallCreateParams = { agent_id: 1, to: "+14155550100" };
     export async function main(): Promise<Agent[]> {
       try { await client.calls.create(params); } catch (e) { if (e instanceof APIError) console.log(e.code); }
       const agents: Agent[] = [];
       for await (const agent of client.agents.list({ limit: 10 })) agents.push(agent);
       return agents;
     }`,
  );
  // The same through the `require` condition (index.d.cts).
  writeFileSync(
    join(dir, "consumer.cts"),
    `import { NexaVoxa, NotFoundError, type Call } from "nexavoxa";
     const client = new NexaVoxa({ apiKey: "nxa_test_smoke" });
     export async function one(id: string): Promise<Call | null> {
       return client.calls.get(id).catch((e: unknown) => (e instanceof NotFoundError ? null : Promise.reject(e)));
     }`,
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noEmit: true, strict: true, module: "nodenext", moduleResolution: "nodenext",
        target: "es2022", lib: ["es2022", "dom"], types: [],
      },
      files: ["consumer.mts", "consumer.cts"],
    }),
  );
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  run(process.execPath, [tsc, "-p", "tsconfig.json"], dir);
  console.log("types ok: strict nodenext TypeScript consumers compile (ESM .mts and CJS .cts)");
} catch (error) {
  failed = true;
  console.error(String(error && error.message ? error.message : error));
} finally {
  if (keep) console.log(`kept ${dir}`);
  else rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
