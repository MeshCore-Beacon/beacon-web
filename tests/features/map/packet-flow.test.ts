import { describe, it, expect } from "vitest";
import { packetChain, resolvedPathNodes, longestLocatedRun, posAtHop, trailCoords } from "../../../src/features/map/packet-flow";
import type { ResolvedHop } from "../../../src/types/api";

function hop(id: string, lng: number, lat: number): ResolvedHop {
  return { confidence: "high", nodes: [{ id, publicKey: "pk", longitude: lng, latitude: lat }] };
}

describe("packetChain", () => {
  const relay = hop("r", -75, 45);

  it("wraps the relay hops in a high-confidence source and destination", () => {
    const src = hop("s", -70, 40);
    const dst = hop("d", -80, 50);
    expect(packetChain(src, [relay], dst)).toEqual([src, relay, dst]);
  });

  it("drops ambiguous and unresolved endpoints", () => {
    const ambiguous: ResolvedHop = { confidence: "ambiguous", nodes: [{ id: "x", publicKey: "pk", longitude: -70, latitude: 40 }] };
    expect(packetChain(ambiguous, [relay], { confidence: "none", nodes: [] })).toEqual([relay]);
  });

  it("accepts null or absent endpoints and leaves relay hops untouched", () => {
    const ambiguousRelay: ResolvedHop = { confidence: "ambiguous", nodes: [{ id: "y", publicKey: "pk", longitude: -76, latitude: 46 }] };
    expect(packetChain(null, [relay, ambiguousRelay], undefined)).toEqual([relay, ambiguousRelay]);
  });
});

describe("resolvedPathNodes", () => {
  it("suppresses an animation when a gap would invent a link", () => {
    const path: ResolvedHop[] = [hop("a", -75, 45), { confidence: "none", nodes: [] }, hop("a", -75, 45), hop("b", -76, 46)];
    expect(resolvedPathNodes(path)).toEqual([]);
    expect(resolvedPathNodes([hop("a", -75, 45), hop("a", -75, 45), hop("b", -76, 46)])).toEqual([{ id: "a", lng: -75, lat: 45 }, { id: "b", lng: -76, lat: 46 }]);
  });

  it("skips hops with no located candidate", () => {
    expect(resolvedPathNodes([{ confidence: "ambiguous", nodes: [{ id: "x", publicKey: "pk" }] }])).toEqual([]);
  });

  it("rejects reset/invalid and ambiguous locations while accepting valid zero axes", () => {
    const candidates: ResolvedHop = { confidence: "ambiguous", nodes: [...hop("reset", 0, 0).nodes, ...hop("invalid", 10, 91).nodes, ...hop("valid", 0, 45).nodes] };
    expect(resolvedPathNodes([hop("unknown", 0, 0), candidates, hop("bad", Infinity, 10)])).toEqual([]);
    expect(resolvedPathNodes([hop("valid", 0, 45)])).toEqual([{ id: "valid", lng: 0, lat: 45 }]);
  });
});

describe("longestLocatedRun", () => {
  const unresolved: ResolvedHop = { confidence: "none", nodes: [] };

  it("returns the whole chain when every hop is located", () => {
    expect(longestLocatedRun([hop("a", -75, 45), hop("b", -76, 46)])).toEqual([
      { id: "a", lng: -75, lat: 45 },
      { id: "b", lng: -76, lat: 46 },
    ]);
  });

  it("keeps a located stretch that an unresolved end would otherwise discard", () => {
    expect(longestLocatedRun([unresolved, hop("a", -75, 45), hop("b", -76, 46), unresolved])).toEqual([
      { id: "a", lng: -75, lat: 45 },
      { id: "b", lng: -76, lat: 46 },
    ]);
  });

  it("still refuses to draw across an interior gap, keeping the longer side", () => {
    const chain = [hop("a", -75, 45), hop("b", -76, 46), unresolved, hop("c", -77, 47)];
    expect(longestLocatedRun(chain)).toEqual([
      { id: "a", lng: -75, lat: 45 },
      { id: "b", lng: -76, lat: 46 },
    ]);
  });

  it("ends a run on an ambiguous hop or a candidate with no usable position", () => {
    const ambiguous: ResolvedHop = { confidence: "ambiguous", nodes: [...hop("x", -70, 40).nodes, ...hop("y", -71, 41).nodes] };
    const unlocated: ResolvedHop = { confidence: "high", nodes: [{ id: "z", publicKey: "pk" }] };
    expect(longestLocatedRun([hop("a", -75, 45), ambiguous, hop("b", -76, 46)])).toEqual([{ id: "a", lng: -75, lat: 45 }]);
    expect(longestLocatedRun([hop("a", -75, 45), unlocated, hop("b", -76, 46)])).toEqual([{ id: "a", lng: -75, lat: 45 }]);
  });

  it("treats a repeated station as one hop rather than ending the run", () => {
    expect(longestLocatedRun([hop("a", -75, 45), hop("a", -75, 45), hop("b", -76, 46)])).toEqual([
      { id: "a", lng: -75, lat: 45 },
      { id: "b", lng: -76, lat: 46 },
    ]);
  });

  it("returns a lone located hop so the caller can apply its own minimum", () => {
    expect(longestLocatedRun([unresolved, hop("a", -75, 45), unresolved])).toEqual([{ id: "a", lng: -75, lat: 45 }]);
  });
});

describe("posAtHop", () => {
  const coords: [number, number][] = [[0, 0], [10, 0], [10, 10]];

  it("returns hop endpoints at integer t and interpolates within a segment", () => {
    expect(posAtHop(coords, 0)).toEqual([0, 0]);
    expect(posAtHop(coords, 1)).toEqual([10, 0]);
    expect(posAtHop(coords, 2)).toEqual([10, 10]);
    expect(posAtHop(coords, 0.5)).toEqual([5, 0]); // halfway through hop 0
    expect(posAtHop(coords, 1.5)).toEqual([10, 5]); // halfway through hop 1
  });

  it("clamps beyond either end", () => {
    expect(posAtHop(coords, -1)).toEqual([0, 0]);
    expect(posAtHop(coords, 9)).toEqual([10, 10]);
  });
});

describe("trailCoords", () => {
  const coords: [number, number][] = [[0, 0], [10, 0], [10, 10]];

  it("traces every crossed hop plus the current head position", () => {
    expect(trailCoords(coords, 1.5)).toEqual([[0, 0], [10, 0], [10, 5]]);
  });
});
