import { afterEach, describe, expect, it, vi } from "vitest";
import { getPackets, getNodesPage, getObserversPage, getScopes, getKnownRoutesPage, searchKnownRoutes, searchCrossIATARoutes, getChannels, getChannelMessagesPage, getTraces, getTraceDetail, getStatsSeries, getTopObservers, getTopAdvertisers, getTopTalkers, getStatsNodeTypes, getClockDrift, getIataBorder, getObserverActivity, getNodeActivity, getObserverComparison, isNotFound, getNodeTelemetry, getNodePolling, getServerInfo, getBrokerSources } from "../../src/api/client";
import type { Feature, Polygon } from "geojson";
import type { NodeSummary } from "../../src/features/nodes/types";
import type { ObserverSummary } from "../../src/features/observers/types";
import type { ChannelMessage, ChannelSummary } from "../../src/features/channels/types";
import type { KnownRoute, TraceTagSummary, TraceDetail } from "../../src/types/api";
import { getRateLimitedUntil, noteRequestOk } from "../../src/api/rate-limit";
import { RATE_LIMIT_DEFAULT_MS } from "../../src/lib/constants";

// Capture the URL the client fetches and hand back a canned CursorPage.
function mockFetchOnce(body: unknown): () => string {
  let calledUrl = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calledUrl = url;
      return { ok: true, json: async () => body } as Response;
    }),
  );
  return () => calledUrl;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  noteRequestOk();
});

describe("getPackets", () => {
  it("forwards plural filters as comma-separated values (routeType 0 survives, scope is encoded)", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getPackets(["YOW"], { payloadTypes: [2, 4], routeTypes: [0], scopes: ["#bc", "#west"] });

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/packets");
    expect(url.searchParams.get("payloadTypes")).toBe("2,4");
    expect(url.searchParams.get("routeTypes")).toBe("0"); // single value 0 survives
    expect(url.searchParams.get("scopes")).toBe("#bc,#west");
  });

  it("omits the filter params when none are given", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getPackets(["YOW"], { cursor: 100 });

    const url = new URL(getUrl());
    expect(url.searchParams.has("payloadTypes")).toBe(false);
    expect(url.searchParams.has("routeTypes")).toBe(false);
    expect(url.searchParams.has("scopes")).toBe(false);
    expect(url.searchParams.get("cursor")).toBe("100");
    expect(url.searchParams.get("limit")).toBe("50");
    expect(url.searchParams.has("hashPrefix")).toBe(false);
  });

  it("forwards hashPrefix", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getPackets(["YOW"], { hashPrefix: "6ddf62" });

    expect(new URL(getUrl()).searchParams.get("hashPrefix")).toBe("6ddf62");
  });
});

describe("getNodesPage", () => {
  const node: NodeSummary = {
    id: "n1",
    publicKey: "pk",
    nodeType: 1,
    nodeTypeName: "repeater",
    name: "Node 1",
    lat: 1,
    lng: 2,
    iatas: [],
  };

  it("hits /nodes with cursor + limit and returns the full cursor page", async () => {
    const getUrl = mockFetchOnce({ items: [node], nextCursor: 4242, hasMore: true });

    const page = await getNodesPage(["YYZ"], { cursor: 100 });

    const url = getUrl();
    expect(url).toContain("/nodes");
    expect(url).toContain("iatas=YYZ");
    expect(url).toContain("cursor=100");
    expect(url).toContain("limit=50");
    expect(page).toEqual({ items: [node], nextCursor: 4242, hasMore: true });
  });

  it("omits cursor on the first page and defaults the limit to 50", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getNodesPage(undefined);

    const url = getUrl();
    expect(url).not.toContain("cursor=");
    expect(url).toContain("limit=50");
  });

  it("sends sort, order and scope, and order only with a sort", async () => {
    let getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false, sort: "name", order: "desc" });
    const page = await getNodesPage(["YYZ"], { sort: "name", order: "desc", scope: "#bc", pageCursor: "s1:x" });
    let url = getUrl();
    expect(url).toContain("sort=name");
    expect(url).toContain("order=desc");
    expect(url).toContain("scope=%23bc");
    expect(url).toContain("pageCursor=s1%3Ax");
    expect(page.sort).toBe("name");

    getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });
    await getNodesPage(["YYZ"], { order: "desc" });
    url = getUrl();
    expect(url).not.toContain("sort=");
    expect(url).not.toContain("order=");
  });

  it("asks for the oldest heard first", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false, sort: "lastSeen", order: "asc" });
    await getNodesPage(["YYZ"], { sort: "lastSeen", order: "asc" });
    expect(getUrl()).toContain("sort=lastSeen");
    expect(getUrl()).toContain("order=asc");
  });

  it("forwards the pubkeyPrefix search param", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getNodesPage(["YYZ"], { pubkeyPrefix: "a1b2" });

    const url = getUrl();
    expect(url).toContain("/nodes");
    expect(url).toContain("pubkeyPrefix=a1b2");
  });

  it("forwards an exact full-key lookup as pubkey", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getNodesPage(undefined, { pubkey: "ab".repeat(32), limit: 2 });

    const url = new URL(getUrl());
    expect(url.searchParams.get("pubkey")).toBe("ab".repeat(32));
    expect(url.searchParams.has("pubkeyPrefix")).toBe(false);
  });

  it("forwards the Nodes-table filters (type maps to typeName, multibyte flags)", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getNodesPage(["YYZ"], {
      type: "repeater",
      name: "alpha",
      supportsMultibytePaths: "true",
      supportsMultibyteTraces: "false",
    });

    const url = getUrl();
    expect(url).toContain("typeName=repeater");
    expect(url).toContain("name=alpha");
    expect(url).toContain("supportsMultibytePaths=true");
    expect(url).toContain("supportsMultibyteTraces=false");
    expect(url).not.toContain("type="); // server param is typeName, not type
  });
});

describe.each([
  ["getPackets", "/packets", (p: { cursor?: number; pageCursor?: string }) => getPackets(["YOW"], p)],
  ["getNodesPage", "/nodes", (p: { cursor?: number; pageCursor?: string }) => getNodesPage(["YOW"], p)],
  ["getObserversPage", "/observers", (p: { cursor?: number; pageCursor?: string }) => getObserversPage(["YOW"], p)],
])("%s page cursors", (_name, path, call) => {
  it("sends both cursor and pageCursor when both are given", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });
    await call({ cursor: 1792442625019, pageCursor: "v1:1792442625019123:ab01" });
    const url = new URL(getUrl());
    expect(url.pathname).toContain(path);
    expect(url.searchParams.get("cursor")).toBe("1792442625019");
    expect(url.searchParams.get("pageCursor")).toBe("v1:1792442625019123:ab01");
  });
  it("sends no pageCursor when only cursor is given", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });
    await call({ cursor: 100 });
    expect(new URL(getUrl()).searchParams.has("pageCursor")).toBe(false);
  });
  it("returns nextPageCursor from the page untouched", async () => {
    mockFetchOnce({ items: [], nextCursor: 4, nextPageCursor: "v1:4000:ff", hasMore: true });
    await expect(call({})).resolves.toMatchObject({ nextCursor: 4, nextPageCursor: "v1:4000:ff" });
  });
});

describe("getScopes", () => {
  it("hits /scopes with no params and returns the scope-name array", async () => {
    const getUrl = mockFetchOnce(["#bc", "#west"]);

    const scopes = await getScopes();

    const url = getUrl();
    expect(url).toContain("/scopes");
    expect(url).not.toContain("?"); // no query params on the authoritative list
    expect(scopes).toEqual(["#bc", "#west"]);
  });

  it("asks for the selected region's scopes by IATA", async () => {
    const getUrl = mockFetchOnce(["#yow"]);

    await getScopes(["YOW", "YYZ"]);

    expect(new URL(getUrl()).searchParams.get("iatas")).toBe("YOW,YYZ");
  });
});

describe("getKnownRoutesPage", () => {
  it("lets the caller abort an outstanding route page", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    })));
    const pending = getKnownRoutesPage({ iatas: ["YYC"] }, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  const route: KnownRoute = {
    id: 7,
    iata: "YYC",
    hopCount: 1,
    hops: [{ nodeId: "n1", hashBytes: "be" }],
    firstSeen: 1,
    lastSeen: 2,
  };

  it("hits /routes, forwards one IATA as iata, hopCount/cursor/cursorId/limit", async () => {
    const getUrl = mockFetchOnce([route]);

    await getKnownRoutesPage({ iatas: ["YYC"], hopCount: 1, cursor: { lastSeen: 1234, id: 7 }, limit: 50 });

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/routes");
    expect(url.searchParams.get("iata")).toBe("YYC");
    expect(url.searchParams.has("iatas")).toBe(false);
    expect(url.searchParams.get("hopCount")).toBe("1");
    expect(url.searchParams.get("cursor")).toBe("1234");
    expect(url.searchParams.get("cursorId")).toBe("7");
    expect(url.searchParams.get("limit")).toBe("50");
  });

  it("sends several IATAs as the comma-separated iatas", async () => {
    const getUrl = mockFetchOnce([route]);

    await getKnownRoutesPage({ iatas: ["SEA", "KLS", "PDX"], cursor: { lastSeen: 1234, id: 7 } });

    const url = new URL(getUrl());
    expect(url.searchParams.get("iatas")).toBe("SEA,KLS,PDX");
    expect(url.searchParams.has("iata")).toBe(false);
    expect(url.searchParams.get("cursorId")).toBe("7");
  });

  it("omits cursor on the first page and defaults the limit to 50", async () => {
    const getUrl = mockFetchOnce([]);

    await getKnownRoutesPage({ iatas: [] });

    const url = getUrl();
    expect(url).toContain("/routes");
    expect(url).not.toContain("cursor=");
    expect(url).toContain("limit=50");
    expect(url).not.toContain("iata");
    expect(url).not.toContain("hopCount=");
  });

  it("wraps a full page: nextCursor is the last route's lastSeen and id", async () => {
    mockFetchOnce([{ ...route, lastSeen: 9 }]);

    // a page that fills the limit means there may be more; the id breaks lastSeen ties
    const page = await getKnownRoutesPage({ limit: 1 });

    expect(page.items).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toEqual({ lastSeen: 9, id: 7 });
  });

  it("wraps a short page: nextCursor null, hasMore false", async () => {
    mockFetchOnce([route]);

    const page = await getKnownRoutesPage({ limit: 50 });

    expect(page.items).toEqual([route]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});

describe("route search", () => {
  it("sends the IATA list to /routes/search", async () => {
    const getUrl = mockFetchOnce([]);
    await searchKnownRoutes(["YYC", "YVR"], "6d", "be");
    const url = new URL(getUrl());
    expect(url.pathname).toContain("/routes/search");
    expect(url.searchParams.get("iatas")).toBe("YYC,YVR");
    expect(url.searchParams.get("from")).toBe("6d");
    expect(url.searchParams.get("to")).toBe("be");
  });

  it("omits iatas for a global /routes/cross search", async () => {
    const getUrl = mockFetchOnce([]);
    await searchCrossIATARoutes(undefined, "6d", "be");
    const url = new URL(getUrl());
    expect(url.pathname).toContain("/routes/cross");
    expect(url.searchParams.has("iatas")).toBe(false);
    expect(url.searchParams.get("fromHash")).toBe("6d");
    expect(url.searchParams.get("toHash")).toBe("be");
  });
});

describe("getChannels", () => {
  it.each([1234, "v1:1700000000000123:50"])("sends cursor %s using the compatible parameter", async (cursor) => {
    const getUrl = mockFetchOnce({ items: [], hasMore: false });
    await getChannels({ cursor });
    const params = new URL(getUrl()).searchParams;
    expect(params.get(typeof cursor === "string" ? "pageCursor" : "cursor")).toBe(String(cursor));
    expect(params.has(typeof cursor === "string" ? "cursor" : "pageCursor")).toBe(false);
  });

  const channel: ChannelSummary = {
    id: 1,
    name: "Public",
    channelHash: "8b",
    lastSeen: 1000,
    isHashtag: false,
    keyKnown: true,
  };

  it("sends a single-IATA region as the singular iata param the server honors", async () => {
    const page = { items: [channel], nextCursor: 900, hasMore: true };
    const getUrl = mockFetchOnce(page);

    const channels = await getChannels({ iatas: ["YYZ"] });

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/channels");
    expect(url.searchParams.get("iata")).toBe("YYZ");
    expect(url.searchParams.has("iatas")).toBe(false);
    expect(channels).toEqual(page);
  });

  it("keeps the comma-joined iatas param for multi-IATA regions", async () => {
    const getUrl = mockFetchOnce({ items: [] });

    await getChannels({ iatas: ["YOW", "YYZ"] });

    const url = new URL(getUrl());
    expect(url.searchParams.get("iatas")).toBe("YOW,YYZ");
    expect(url.searchParams.has("iata")).toBe(false);
  });

  it.each([true, false])("sends keyKnown=%s and omits it when unset", async (keyKnown) => {
    const getUrl = mockFetchOnce({ items: [] });
    await getChannels({ keyKnown });
    expect(new URL(getUrl()).searchParams.get("keyKnown")).toBe(String(keyKnown));
    const getUnset = mockFetchOnce({ items: [] });
    await getChannels();
    expect(new URL(getUnset()).searchParams.has("keyKnown")).toBe(false);
  });

  it("omits both iata params for all regions", async () => {
    const getUrl = mockFetchOnce({ items: [] });

    await getChannels();

    const url = new URL(getUrl());
    expect(url.searchParams.has("iata")).toBe(false);
    expect(url.searchParams.has("iatas")).toBe(false);
  });
});

describe("getChannelMessagesPage", () => {
  const msg: ChannelMessage = {
    id: 12,
    packetHash: "ab",
    channelHash: "cd",
    senderName: "alice",
    content: "hi",
    sentAt: 1000,
  };

  it("hits /channels/{id}/messages and forwards iatas/cursor/limit", async () => {
    const getUrl = mockFetchOnce({ items: [msg] });

    await getChannelMessagesPage(3, { iatas: ["YYZ"], cursor: 99, limit: 50 });

    const url = getUrl();
    expect(url).toContain("/channels/3/messages");
    expect(url).toContain("iatas=YYZ");
    expect(url).toContain("cursor=99");
    expect(url).toContain("limit=50");
  });

  it("omits cursor on the first page and defaults the limit to 50", async () => {
    const getUrl = mockFetchOnce({ items: [] });

    await getChannelMessagesPage(3);

    const url = getUrl();
    expect(url).not.toContain("cursor=");
    expect(url).toContain("limit=50");
  });

  it("wraps a full page: nextCursor is the last (oldest) message id", async () => {
    mockFetchOnce({ items: [{ ...msg, id: 5 }] });

    const page = await getChannelMessagesPage(3, { limit: 1 });

    expect(page.items).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe(5);
  });

  it("wraps a short page: nextCursor null, hasMore false", async () => {
    mockFetchOnce({ items: [msg] });

    const page = await getChannelMessagesPage(3, { limit: 50 });

    expect(page.items).toEqual([msg]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});

describe("getTraces", () => {
  const tag: TraceTagSummary = {
    traceTag: "04dc2b04",
    firstHeardAt: 1,
    lastHeardAt: 2,
    packetCount: 1,
    iataCount: 1,
  };

  it("hits /traces with comma-joined iatas + scope/limit and returns the bare array", async () => {
    const getUrl = mockFetchOnce([tag]);

    const traces = await getTraces(["YOW", "YYZ"], { scope: "#bc", limit: 200 });

    const url = getUrl();
    expect(url).toContain("/traces");
    expect(url).toContain("iatas=YOW%2CYYZ");
    expect(url).toContain("scope=%23bc");
    expect(url).toContain("limit=200");
    expect(traces).toEqual([tag]);
  });

  it("omits iatas for all regions", async () => {
    const getUrl = mockFetchOnce([]);

    await getTraces(undefined);

    const url = getUrl();
    expect(url).toContain("/traces");
    expect(url).not.toContain("iatas=");
  });
});

describe("getTraceDetail", () => {
  it("hits /traces/{tag} and returns the detail", async () => {
    const detail: TraceDetail = { traceTag: "04dc2b04", packets: [] };
    const getUrl = mockFetchOnce(detail);

    const result = await getTraceDetail("04dc2b04");

    expect(getUrl()).toContain("/traces/04dc2b04");
    expect(result).toEqual(detail);
  });
});

describe("getObserversPage", () => {
  const observer: ObserverSummary = { id: "o1", iata: "YYZ", status: "online" };

  it("hits /observers with cursor + limit and returns the full cursor page", async () => {
    const getUrl = mockFetchOnce({ items: [observer], nextCursor: 99, hasMore: true });

    const page = await getObserversPage(["YYZ"], { cursor: 7 });

    const url = getUrl();
    expect(url).toContain("/observers");
    expect(url).toContain("iatas=YYZ");
    expect(url).toContain("cursor=7");
    expect(url).toContain("limit=50");
    expect(page).toEqual({ items: [observer], nextCursor: 99, hasMore: true });
  });

  it("forwards the Observers-table filters and omits cursor on the first page", async () => {
    const getUrl = mockFetchOnce({ items: [], nextCursor: null, hasMore: false });

    await getObserversPage(undefined, { status: "online", type: "rak", broker: "b1", name: "north" });

    const url = getUrl();
    expect(url).not.toContain("cursor=");
    expect(url).toContain("status=online");
    expect(url).toContain("type=rak");
    expect(url).toContain("broker=b1");
    expect(url).toContain("name=north");
  });
});

describe("stats endpoints", () => {
  it("joins the region's IATAs into the iatas param", async () => {
    const getUrl = mockFetchOnce({ hours: [] });

    await getStatsSeries(0, 1000, ["YOW", "YYZ"]);

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/stats/series");
    expect(url.searchParams.get("iatas")).toBe("YOW,YYZ");
  });

  it("omits iatas for all regions and still forwards the rest", async () => {
    const getUrl = mockFetchOnce([]);

    await getTopObservers(undefined, 1700000000000, 15);

    const url = new URL(getUrl());
    expect(url.searchParams.has("iatas")).toBe(false);
    expect(url.searchParams.get("since")).toBe("1700000000000");
    expect(url.searchParams.get("limit")).toBe("15");
  });

  it("hits /stats/top-advertisers with iatas/since/sort/limit", async () => {
    const getUrl = mockFetchOnce([]);

    await getTopAdvertisers(["YOW", "YYZ"], 1700000000000, "direct", 10);

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/stats/top-advertisers");
    expect(url.searchParams.get("iatas")).toBe("YOW,YYZ");
    expect(url.searchParams.get("since")).toBe("1700000000000");
    expect(url.searchParams.get("sort")).toBe("direct");
    expect(url.searchParams.get("limit")).toBe("10");
  });

  it("hits /stats/top-talkers with iatas/since/limit", async () => {
    const getUrl = mockFetchOnce([]);

    await getTopTalkers(["YOW"], 1700000000000, 8);

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/stats/top-talkers");
    expect(url.searchParams.get("iatas")).toBe("YOW");
    expect(url.searchParams.get("since")).toBe("1700000000000");
    expect(url.searchParams.get("limit")).toBe("8");
  });

  it("hits /stats/node-types with the region's IATAs", async () => {
    const getUrl = mockFetchOnce([{ nodeType: 2, nodeTypeName: "repeater", count: 12 }]);

    await getStatsNodeTypes(["YOW", "YYZ"]);

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/stats/node-types");
    expect(url.searchParams.get("iatas")).toBe("YOW,YYZ");
  });

  it("sends an empty region as region= so the server returns zeros instead of every IATA", async () => {
    const getUrl = mockFetchOnce([]);

    await getStatsNodeTypes({ region: "empty-region" });

    const url = new URL(getUrl());
    expect(url.searchParams.get("region")).toBe("empty-region");
    expect(url.searchParams.has("iatas")).toBe(false);
  });

  it("hits /stats/clock-drift with iatas/limit", async () => {
    const getUrl = mockFetchOnce([]);

    await getClockDrift(["YOW", "YYZ"], 100);

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/stats/clock-drift");
    expect(url.searchParams.get("iatas")).toBe("YOW,YYZ");
    expect(url.searchParams.get("limit")).toBe("100");
  });
});

describe("getIataBorder", () => {
  // this endpoint can 204 (empty body) or send a literal `null`, so mock the status explicitly
  function mockStatus(status: number, body: unknown): () => string {
    let calledUrl = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calledUrl = url;
        return {
          ok: status >= 200 && status < 300,
          status,
          statusText: "status",
          headers: new Headers(),
          json: async () => {
            if (status === 204) throw new Error("no body to parse");
            return body;
          },
        } as Response;
      }),
    );
    return () => calledUrl;
  }

  const feature: Feature<Polygon> = {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  };

  it("requests /iatas/{iata}/border", async () => {
    const getUrl = mockStatus(200, feature);
    await getIataBorder("YOW");
    expect(new URL(getUrl()).pathname).toContain("/iatas/YOW/border");
  });

  it("returns null for a 204 (no border configured) without parsing a body", async () => {
    mockStatus(204, undefined);
    await expect(getIataBorder("YOW")).resolves.toBeNull();
  });

  it("treats a literal null body as no border", async () => {
    mockStatus(200, null);
    await expect(getIataBorder("YOW")).resolves.toBeNull();
  });

  it("returns the GeoJSON Feature when a border exists", async () => {
    mockStatus(200, feature);
    await expect(getIataBorder("YOW")).resolves.toEqual(feature);
  });

  it("surfaces a 429 with the same ApiError shape as request()", async () => {
    mockStatus(429, { error: { code: "rate_limited", message: "slow down" } });
    const err = await getIataBorder("YOW").catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "ApiError", status: 429, code: "rate_limited" });
  });
});

describe("error responses", () => {
  function mockError(status: number, body: unknown, headers: Record<string, string> = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status,
        statusText: "status",
        headers: new Headers(headers),
        json: async () => body,
      }) as unknown as Response),
    );
  }
  const limited = { error: { code: "rate_limited", message: "slow down" } };

  it("a 429 throws an ApiError carrying status, code and retryAfterMs from the header", async () => {
    mockError(429, limited, { "Retry-After": "12" });
    const err = await getScopes().catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "ApiError", status: 429, code: "rate_limited", retryAfterMs: 12_000 });
  });

  it("a 429 without Retry-After leaves retryAfterMs undefined", async () => {
    mockError(429, limited);
    const err = await getScopes().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429, retryAfterMs: undefined });
  });

  it("a 429 marks the app rate-limited for Retry-After", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    mockError(429, limited, { "Retry-After": "12" });
    await getScopes().catch(() => {});
    expect(getRateLimitedUntil()).toBe(1_012_000);
  });

  it("a 429 without the header uses the default window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    mockError(429, limited);
    await getScopes().catch(() => {});
    expect(getRateLimitedUntil()).toBe(1_000_000 + RATE_LIMIT_DEFAULT_MS);
  });

  it("the next successful request clears the rate-limited state", async () => {
    mockError(429, limited);
    await getScopes().catch(() => {});
    expect(getRateLimitedUntil()).not.toBeNull();

    mockFetchOnce([]);
    await getScopes();
    expect(getRateLimitedUntil()).toBeNull();
  });

  it("a 503 with Retry-After carries retryAfterMs and does not mark rate-limited", async () => {
    mockError(503, { error: { code: "deadline_exceeded", message: "The request ran past its database time limit. Retry later." } }, { "Retry-After": "5" });
    const err = await getScopes().catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "ApiError", status: 503, code: "deadline_exceeded", retryAfterMs: 5_000 });
    expect(getRateLimitedUntil()).toBeNull();
  });

  it("a plain 500 is not treated as rate limiting", async () => {
    mockError(500, { error: { code: "internal", message: "boom" } });
    const err = await getScopes().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 500, code: "internal" });
    expect(getRateLimitedUntil()).toBeNull();
  });
});

describe("getObserverActivity", () => {
  it("requests the observer's heard-activity series for a range and bucket interval", async () => {
    const getUrl = mockFetchOnce({ range: "24h", interval: "15m", radio: null, payloadTypes: [], points: [] });

    await getObserverActivity("obs-1", "24h", "15m");

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/observers/obs-1/activity");
    expect(url.searchParams.get("range")).toBe("24h");
    expect(url.searchParams.get("interval")).toBe("15m");
  });
});

describe("getNodeActivity", () => {
  it("requests a node's hourly activity for a range", async () => {
    const getUrl = mockFetchOnce({ range: "72h", summary: { observations: 0, snrAvg: null, rssiAvg: null, hopAvg: null }, points: [], latest: null });

    await getNodeActivity("node-1", "72h");

    const url = new URL(getUrl());
    expect(url.pathname).toContain("/nodes/node-1/activity");
    expect(url.searchParams.get("range")).toBe("72h");
  });
});

describe("isNotFound", () => {
  it("is true only for a 404 from the API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 404,
        statusText: "Not Found",
        headers: new Headers(),
        json: async () => ({ error: { code: "not_found", message: "no such observer" } }),
      })),
    );

    const err = await getObserverActivity("obs-1", "24h", "15m").catch((e: unknown) => e);

    expect(isNotFound(err)).toBe(true);
    expect(isNotFound(new Error("network down"))).toBe(false);
  });
});

describe("a region with no IATAs", () => {
  it("returns empty results without asking the server, which would answer for every IATA", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const empty = { items: [], nextCursor: null, hasMore: false };

    await expect(getPackets([])).resolves.toEqual(empty);
    await expect(getNodesPage([])).resolves.toEqual(empty);
    await expect(getObserversPage([])).resolves.toEqual(empty);
    await expect(getChannels({ iatas: [] })).resolves.toEqual(empty);
    await expect(getChannelMessagesPage(1, { iatas: [] })).resolves.toEqual(empty);
    await expect(getTraces([])).resolves.toEqual([]);
    await expect(getScopes([])).resolves.toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// The analyzer's scrape block lets browser /api calls through on their Referer, so leave it alone.
describe("API fetches keep the browser's referrer", () => {
  it("passes no options but an abort signal, on every fetch path", async () => {
    const inits: (RequestInit | undefined)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        inits.push(init);
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ items: [], nextCursor: null, hasMore: false }) } as Response;
      }),
    );

    await getPackets(["YOW"]);
    await getObserverComparison(undefined, { observerA: "a", observerB: "b", since: 0, until: 1 }, new AbortController().signal);
    await getIataBorder("YOW");

    expect(inits).toHaveLength(3);
    for (const init of inits) expect(Object.keys(init ?? {}).filter((k) => k !== "signal")).toEqual([]);
  });
});

describe("getNodeTelemetry and getNodePolling", () => {
  it("sends the server's default interval for each range", async () => {
    for (const [range, interval] of [["24h", "1h"], ["168h", "6h"], ["720h", "24h"]] as const) {
      const url = mockFetchOnce({ points: [] });
      await getNodeTelemetry("n 1", range);
      const u = new URL(url());
      expect(u.pathname).toBe("/api/v1/nodes/n%201/telemetry");
      expect(u.searchParams.get("range")).toBe(range);
      expect(u.searchParams.get("interval")).toBe(interval);
      expect(u.searchParams.has("include")).toBe(false);
    }
  });

  it("sends an explicit interval in place of the default", async () => {
    const url = mockFetchOnce({ points: [] });
    await getNodeTelemetry("n1", "168h", undefined, "1h");
    const u = new URL(url());
    expect(u.searchParams.get("range")).toBe("168h");
    expect(u.searchParams.get("interval")).toBe("1h");
  });

  it("asks for the polling answer by node id", async () => {
    const url = mockFetchOnce({ polled: false });
    await getNodePolling("abc");
    expect(new URL(url()).pathname).toBe("/api/v1/nodes/abc/polling");
  });

  it("reads features from /info when present", async () => {
    mockFetchOnce({ serverVersion: "2.3.0", features: { polling: true } });
    const info = await getServerInfo();
    expect(info.features?.polling).toBe(true);
  });
});

describe("getBrokerSources", () => {
  it("reads the source brokers", async () => {
    const getUrl = mockFetchOnce([{ name: "letsmesh" }, { name: "meshmapper" }]);
    await expect(getBrokerSources()).resolves.toEqual([{ name: "letsmesh" }, { name: "meshmapper" }]);
    expect(new URL(getUrl()).pathname).toMatch(/\/brokers\/sources$/);
  });

  it("falls back to the server's own connections on a 404", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(new URL(url).pathname);
      if (url.includes("/brokers/sources")) return { ok: false, status: 404, statusText: "Not Found", headers: new Headers(), json: async () => ({ error: { code: "not_found", message: "" } }) } as Response;
      return { ok: true, json: async () => [{ name: "mqtt1", connected: true }, { name: "mqtt2", connected: false }] } as Response;
    }));
    await expect(getBrokerSources()).resolves.toEqual([{ name: "mqtt1" }, { name: "mqtt2" }]);
    expect(urls.at(-1)).toMatch(/\/brokers$/);
  });

  it("does not fall back on another error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, statusText: "Oops", headers: new Headers(), json: async () => ({}) }) as Response));
    await expect(getBrokerSources()).rejects.toMatchObject({ status: 500 });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });
});
