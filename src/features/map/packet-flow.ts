import type { ResolvedHop } from "../../types/api";
import { hasMapLocation } from "./location";

// Pure helpers for drawing a packet's path — the live flow animation (modelled on MeshMapper's
// LiveViz) and the path map share them. No maplibre import, so they stay unit-testable; the hook
// owns the layers, the rAF loop, and the node flashes.

// The full chain for one observation: source → relay hops → destination. An ambiguous endpoint
// (a 1-byte prefix matching several candidate nodes) would force us to guess which node sent or
// received the packet, so only plot endpoints the backend resolved unambiguously.
export function packetChain(
  source: ResolvedHop | null | undefined,
  path: ResolvedHop[],
  destination: ResolvedHop | null | undefined,
): ResolvedHop[] {
  const confident = (hop: ResolvedHop | null | undefined) => (hop?.confidence === "high" ? hop : undefined);
  return [confident(source), ...path, confident(destination)].filter((hop): hop is ResolvedHop => hop != null);
}

export function locatedHopNode(hop: ResolvedHop) {
  if (hop.confidence !== "high" || hop.nodes.length !== 1) return undefined;
  const node = hop.nodes[0]!;
  return hasMapLocation({ lat: node.latitude, lng: node.longitude }) ? node : undefined;
}

// Animate only a completely located, unambiguous chain; skipping a hop would invent a link.
export function resolvedPathNodes(resolvedPath: ResolvedHop[]): { id: string; lng: number; lat: number }[] {
  const seen = new Set<string>();
  const out: { id: string; lng: number; lat: number }[] = [];
  for (const hop of resolvedPath) {
    const node = locatedHopNode(hop);
    if (!node) return [];
    if (!seen.has(node.id)) {
      seen.add(node.id);
      out.push({ id: node.id, lng: node.longitude!, lat: node.latitude! });
    }
  }
  return out;
}

// The stretch of a chain the live flow can honestly animate: the longest uninterrupted run of
// located hops. A gap in the middle still stops a run, so no link is ever drawn across a hop we
// could not resolve. An unresolved hop at either end no longer discards the whole path, though:
// the run that survives is a factual part of the same ordered chain, and packetChain already
// tolerates endpoints the backend could not place. Callers decide the minimum run they will draw.
export function longestLocatedRun(chain: ResolvedHop[]): { id: string; lng: number; lat: number }[] {
  let best: { id: string; lng: number; lat: number }[] = [];
  let run: { id: string; lng: number; lat: number }[] = [];
  for (const hop of chain) {
    const node = locatedHopNode(hop);
    if (!node) {
      run = [];
      continue;
    }
    // A repeated node is one physical station: keep the run going without lengthening it.
    if (run.length > 0 && run[run.length - 1]!.id === node.id) continue;
    run = [...run, { id: node.id, lng: node.longitude!, lat: node.latitude! }];
    if (run.length > best.length) best = run;
  }
  return best;
}

// Position at fractional hop index t (0 .. coords.length-1): the integer part picks the hop segment,
// the fraction interpolates within it. Constant time per hop, so long and short hops feel the same.
export function posAtHop(coords: [number, number][], t: number): [number, number] {
  const n = coords.length - 1;
  if (t <= 0) return coords[0]!;
  if (t >= n) return coords[n]!;
  const s = Math.floor(t);
  const f = t - s;
  const a = coords[s]!;
  const b = coords[s + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// The polyline the dot has traced so far: every hop coord up to the head, plus the head position.
export function trailCoords(coords: [number, number][], headT: number): [number, number][] {
  const seg = Math.floor(headT);
  const out: [number, number][] = [];
  for (let s = 0; s <= seg && s < coords.length; s++) out.push(coords[s]!);
  out.push(posAtHop(coords, headT));
  return out;
}
