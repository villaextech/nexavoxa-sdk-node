import { describe, expect, it } from "vitest";
import { NexaVoxaError, Page } from "../../src/index";
import { jsonResponse, makeClient, type Recorded } from "./helpers";

const call = (id: string) => ({ id, object: "call", status: "completed" });

/** Three pages of calls: c5 c4 | c3 c2 | c1. */
function threePages(request: Recorded): Response {
  const after = request.url.searchParams.get("starting_after");
  if (after === null) return jsonResponse(200, { object: "list", data: [call("c5"), call("c4")], has_more: true });
  if (after === "c4") return jsonResponse(200, { object: "list", data: [call("c3"), call("c2")], has_more: true });
  if (after === "c2") return jsonResponse(200, { object: "list", data: [call("c1")], has_more: false });
  return jsonResponse(400, { error: { code: "bad_request", message: "bad cursor", status: 400 } });
}

describe("paging", () => {
  it("await gives the first page only", async () => {
    const { client, calls } = makeClient(threePages);
    const page = await client.calls.list({ limit: 2 });
    expect(page).toBeInstanceOf(Page);
    expect(page.data.map((c) => c.id)).toEqual(["c5", "c4"]);
    expect(page.hasMore).toBe(true);
    expect(page.nextStartingAfter).toBe("c4");
    expect(page.body.object).toBe("list");
    expect(page.response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("for await walks all three pages, lazily, keeping the filters", async () => {
    const { client, calls } = makeClient(threePages);
    const seen: string[] = [];
    for await (const c of client.calls.list({ limit: 2, status: "completed", agent_id: 42 })) {
      seen.push(c.id);
      // Lazy: the second page is fetched only once the first is used up.
      if (c.id === "c5") expect(calls).toHaveLength(1);
    }
    expect(seen).toEqual(["c5", "c4", "c3", "c2", "c1"]);
    expect(calls).toHaveLength(3);
    expect(calls.map((r) => r.url.searchParams.get("starting_after"))).toEqual([null, "c4", "c2"]);
    for (const r of calls) {
      expect(r.url.searchParams.get("status")).toBe("completed");
      expect(r.url.searchParams.get("agent_id")).toBe("42");
      expect(r.url.searchParams.get("limit")).toBe("2");
    }
  });

  it("stops early when you break, without fetching more", async () => {
    const { client, calls } = makeClient(threePages);
    for await (const c of client.calls.list()) {
      if (c.id === "c4") break;
    }
    expect(calls).toHaveLength(1);
  });

  it("walks pages with getNextPage / hasNextPage / iterPages", async () => {
    const { client } = makeClient(threePages);
    let page = await client.calls.list();
    const sizes = [page.data.length];
    while (page.hasNextPage()) {
      page = await page.getNextPage();
      sizes.push(page.data.length);
    }
    expect(sizes).toEqual([2, 2, 1]);
    await expect(page.getNextPage()).rejects.toBeInstanceOf(NexaVoxaError);

    const first = await client.calls.list();
    const ids: string[][] = [];
    for await (const p of first.iterPages()) ids.push(p.data.map((c) => c.id));
    expect(ids).toEqual([["c5", "c4"], ["c3", "c2"], ["c1"]]);
  });

  it("campaign results page by the last row's `to`", async () => {
    const row = (to: string) => ({ to, status: "answered" });
    const { client, calls } = makeClient((request) => {
      const after = request.url.searchParams.get("starting_after");
      if (after === null)
        return jsonResponse(200, { object: "list", data: [row("+14155550100")], has_more: true });
      return jsonResponse(200, { object: "list", data: [row("+14155550101")], has_more: false });
    });
    const tos: string[] = [];
    for await (const r of client.campaigns.results(7, { limit: 1 })) tos.push(r.to);
    expect(tos).toEqual(["+14155550100", "+14155550101"]);
    expect(calls[1]!.url.search).toContain("starting_after=%2B14155550100");
  });

  it("agents page by numeric id", async () => {
    const { client, calls } = makeClient((request) =>
      request.url.searchParams.get("starting_after") === null
        ? jsonResponse(200, { object: "list", data: [{ id: 9 }], has_more: true })
        : jsonResponse(200, { object: "list", data: [{ id: 3 }], has_more: false }),
    );
    const ids: number[] = [];
    for await (const a of client.agents.list()) ids.push(a.id);
    expect(ids).toEqual([9, 3]);
    expect(calls[1]!.url.searchParams.get("starting_after")).toBe("9");
  });

  it("a list that does not page is one page, with its extra fields", async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse(200, {
        object: "list",
        data: [{ id: "whep_1" }],
        // A list that does not page never has a next page, whatever it says.
        has_more: true,
        events: ["call.started", "call.ended"],
      }),
    );
    const page = await client.webhooks.endpoints.list();
    expect(page.hasMore).toBe(false);
    expect(page.hasNextPage()).toBe(false);
    expect(page.body.events).toEqual(["call.started", "call.ended"]);
    const all: string[] = [];
    for await (const e of client.webhooks.endpoints.list()) all.push(e.id);
    expect(all).toEqual(["whep_1"]);
    expect(calls).toHaveLength(2);
  });

  it("does not loop forever on a cursor that does not move", async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse(200, { object: "list", data: [call("same")], has_more: true }),
    );
    const seen: string[] = [];
    for await (const c of client.calls.list()) seen.push(c.id);
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(seen.length).toBeLessThanOrEqual(2);
  });

  it("stops on has_more true with an empty page", async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse(200, { object: "list", data: [], has_more: true }),
    );
    const seen: unknown[] = [];
    for await (const c of client.calls.list()) seen.push(c);
    expect(seen).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("a page error surfaces from the walk", async () => {
    const { client } = makeClient((request) =>
      request.url.searchParams.get("starting_after") === null
        ? jsonResponse(200, { object: "list", data: [call("c1")], has_more: true })
        : jsonResponse(404, { error: { code: "not_found", message: "gone", status: 404 } }),
    );
    const walk = async () => {
      for await (const _ of client.calls.list({}, { maxRetries: 0 })) void _;
    };
    await expect(walk()).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});
