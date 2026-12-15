import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isNotFound } from "../../api/client";
import { ACTION_BUTTON_CLASS } from "../../components/action-button";
import { Badge } from "../../components/Badge";
import { RoleChip, TypeChip } from "../../components/NodeChips";
import { IataChip } from "../../components/IataChip";
import { InfoTip } from "../../components/InfoTip";
import { Timestamp } from "../../components/Timestamp";
import { Tooltip } from "../../components/Tooltip";
import { formatAbsolute, formatBattery, formatCount, formatHex, formatRadio, formatRadioParts, formatUptime } from "../../lib/formatters";
import { useDisplayUnits } from "../../hooks/useFeatures";
import { useIsNarrow } from "../../hooks/useMediaQuery";
import { useTick } from "../../hooks/useTick";
import type { Observation } from "../../types/api";
import type { NodeView } from "../nodes/NodeDetailPanel";
import type { NodeSummary } from "../nodes/types";
import { deriveObserverStatus } from "../observers/observer-status";
import { usePacketDetail } from "../packets/usePacketDetail";
import { Card, StatCard } from "../stats/cards";
import { useChartColors } from "../stats/chartTheme";
import { average } from "../stats/signal";
import { DEFAULT_TELEMETRY_TILES, DEFAULT_TILES, OBSERVER_TILES, TELEMETRY_TILES, isSensorTile, resolveObserverNode, type AtlasPin, type AtlasSample, type AtlasRange, type AtlasView, type ObserverTile, type TelemetryTile } from "./atlas";
import { AtlasAlertBell } from "./AtlasAlerts";
import { TilePicker } from "./TilePicker";
import { PollerTiles } from "./PollerTiles";
import { ATLAS_REFRESH_MS, useAtlasNode, useAtlasReadings, useAtlasTelemetry, usePollerTab, useTelemetryTab } from "./useAtlas";
import { DOT_LIMIT, sparkValues } from "./telemetry-sample";
import type { ObserverSample, PayloadShare } from "./observer-sample";
import { TileGraph } from "./TileGraph";
import { AIR_QUALITY, NODE_METRICS, OBSERVER_METRICS, percent, perHour, readingPoints, shortUptime, slotPoints, telemetryMetrics, type NodeTile } from "./tile-graph";
import { AccuracyChip } from "../nodes/AccuracyChip";
import { useAtlasObserver } from "./useAtlasObserver";
import type { CardHandleProps } from "./useCardDrag";
import { ViewTabs } from "./ViewTabs";
import { TelemetrySourceTag } from "../nodes/ForeignObserver";
import { telemetrySourceInfo } from "../nodes/telemetrySourceInfo";
import { allLocal } from "../nodes/poller-seats";
import { PollerClaimTags } from "../nodes/NodePollerSection";

export type { AtlasView };

export interface AtlasActions {
  onViewNode: (id: string, view?: NodeView) => void;
  onViewObserver: (id: string) => void;
  onAnalyzePacket: (hash: string, observationId?: number) => void;
}

interface AtlasCardProps extends AtlasActions {
  pin: AtlasPin;
  observerKey?: string; // an observer pin's public key as the account sync knows it
  range: AtlasRange;
  active: boolean;
  view: AtlasView;
  home: AtlasView; // the view this card opens on
  onViewChange: (view: AtlasView) => void;
  onPinView: (view: AtlasView) => void;
  onRemove: () => void;
  onResolved: (id: string, observerId?: string) => void;
  onUpgrade: (node: NodeSummary, observerId: string) => void;
  onTilesChange: (tiles: readonly ObserverTile[]) => void;
  onTelemetryTilesChange: (tiles: readonly TelemetryTile[]) => void;
  handle: Partial<CardHandleProps>;
  editing: boolean;
}

const VIEW_LABEL: Record<AtlasView, string> = { analytics: "atlas.viewAnalytics", heard: "atlas.viewHeard", observer: "atlas.viewObserver", telemetry: "atlas.viewTelemetry", poller: "atlas.viewPoller" };

const TILE_LABEL: Record<ObserverTile, string> = {
  airtime: "atlas.airtime",
  battery: "atlas.battery",
  uptime: "atlas.uptime",
  types: "atlas.packetTypes",
  packets: "observerPage.records",
  snr: "signal.meanSnr",
  rssi: "signal.meanRssi",
  noise: "atlas.noiseFloor",
  queue: "observerPage.queue",
  errors: "observerPage.errors",
};
const TELEMETRY_LABEL: Record<TelemetryTile, string> = {
  battery: "atlas.battery",
  noise: "atlas.noiseFloor",
  uptime: "atlas.uptime",
  airtime: "atlas.airtime",
  temperature: "atlas.telemetry.temperature",
  packets: "atlas.telemetry.packets",
  signal: "atlas.telemetry.signal",
  errors: "atlas.telemetry.errors",
  humidity: "atlas.telemetry.humidity",
  pressure: "atlas.telemetry.pressure",
  gas: "atlas.telemetry.gas",
  power: "atlas.telemetry.power",
  current: "atlas.telemetry.current",
  sensorVoltage: "atlas.telemetry.sensorVoltage",
};
// Accents belong to the slot, so a card keeps its colours whatever its tiles show.
const SLOT_ACCENT = [0, 3, 2, 1];
const RANGE_MS: Record<AtlasRange, number> = { "24h": 86_400_000, "3d": 259_200_000, "7d": 604_800_000 };

// Icon-only header actions share one box so the row stays even.
const ICON_BOX = "flex h-[26px] w-7 shrink-0 items-center justify-center";
const ICON_BUTTON = `${ACTION_BUTTON_CLASS} ${ICON_BOX}`;
// Remove rests muted and only turns to danger under the pointer or focus, so it never reads as a primary action.
// It deletes at once, so the margin stands it clear of the drag handle under a thumb.
const REMOVE_BUTTON = `${ICON_BOX} ml-3 rounded border border-border text-text-muted hover:bg-bg-raised hover:text-danger focus-visible:text-danger`;

const MIX_SLICES = 5;

// The tile whose sparkline was opened as a full graph, with its slot's colour.
type GraphTile = { color: string } & (
  | { kind: "node"; id: NodeTile }
  | { kind: "observer"; id: Exclude<ObserverTile, "types"> }
  | { kind: "telemetry"; id: TelemetryTile }
);
const NODE_LABEL: Record<NodeTile, string> = { receptions: "signal.receptions", snr: "signal.meanSnr", rssi: "signal.meanRssi" };
const nodeHourly = (s: AtlasSample): Record<NodeTile, (number | null)[]> => ({ receptions: s.counts, snr: s.snrHourly, rssi: s.rssiHourly });
const observerHourly = (s: ObserverSample): Record<Exclude<ObserverTile, "types">, (number | null)[]> => ({
  airtime: s.airtimeHourly,
  battery: s.batteryHourly,
  uptime: s.uptimeHourly,
  packets: s.counts,
  snr: s.snrHourly,
  rssi: s.rssiHourly,
  noise: s.noiseHourly,
  queue: s.queueHourly,
  errors: s.errorsHourly,
});

// Share bar of the payload types heard, busiest first, with the top ones named underneath.
function newest(a: number | null | undefined, b: number | null | undefined): number | null {
  return a == null ? (b ?? null) : b == null ? a : Math.max(a, b);
}

function TypeMix({ types, colors, unknown, other }: { types: PayloadShare[]; colors: string[]; unknown: string; other: string }) {
  const total = types.reduce((sum, p) => sum + p.count, 0);
  if (total === 0) return <div className="mt-1.5 h-[20px]" />;
  const named = types.map((p) => ({ ...p, name: p.name.toLowerCase() === "unknown" ? unknown : p.name.toLowerCase() }));
  const rest = named.slice(MIX_SLICES).reduce((sum, p) => sum + p.count, 0);
  const slices = [
    ...named.slice(0, MIX_SLICES).map((p, i) => ({ ...p, color: colors[i % colors.length]! })),
    ...(rest ? [{ name: other, count: rest, color: "var(--color-text-dim)" }] : []),
  ];
  const share = (n: number) => `${Math.round((n / total) * 100)}%`;
  return (
    <div className="mt-1.5 flex h-[20px] flex-col justify-between">
      <div className="flex h-1.5 overflow-hidden rounded-full" aria-hidden>
        {slices.map((s) => (
          <span key={s.name} title={`${s.name} ${share(s.count)}`} style={{ width: `${(s.count / total) * 100}%`, background: s.color }} />
        ))}
      </div>
      {/* one line: entries that don't fit wrap out of sight rather than cut mid-word */}
      <p className="flex h-[9px] flex-wrap gap-x-2 overflow-hidden font-mono text-[9px] leading-none text-text-muted">
        {slices.slice(0, 3).map((s) => (
          <span key={s.name} className="whitespace-nowrap">
            <span style={{ color: s.color }}>■</span> {s.name} {share(s.count)}
          </span>
        ))}
      </p>
    </div>
  );
}

// One pinned radio, laid out as the Signal tab's KPI row so Atlas and Analytics read the same way.
// A node that also observes gets a third view; an observer-only pin has just that view.
export function AtlasCard({
  pin,
  observerKey,
  range,
  active,
  view: requested,
  home,
  onViewChange,
  onPinView,
  onRemove,
  onResolved,
  onUpgrade,
  onTilesChange,
  onTelemetryTilesChange,
  handle,
  editing,
  onViewNode,
  onViewObserver,
  onAnalyzePacket,
}: AtlasCardProps) {
  const { t } = useTranslation();
  const { temperature: tempUnit } = useDisplayUnits();
  const narrow = useIsNarrow();
  const c = useChartColors();
  const nodePin = pin.kind === "node" ? pin : null;
  const { query, node, sample, activity } = useAtlasNode(nodePin, range, active);
  const now = useTick(ATLAS_REFRESH_MS);
  const tab = useTelemetryTab(node?.id ?? null, node?.nodeTypeName, active, requested === "analytics" || requested === "telemetry", requested === "telemetry");
  // A card with the Telemetry tab shows the polled readings there; the one-line summary is for a card without it.
  const readings = useAtlasReadings(node?.id ?? null, node?.nodeTypeName, active && requested === "analytics" && !tab.available && !tab.settling);
  const observerId = pin.kind === "observer" ? pin.observerId : (node?.observerId ?? pin.observerId ?? null);
  const obs = useAtlasObserver(observerId, range, active, requested === "observer", pin.kind === "observer");
  const observer = obs.observer.data;
  // A card pinned to Telemetry keeps its tab while the answer is still coming in, then falls back to Analytics if there is none.
  const hasTab = pin.kind === "node" && (tab.available || (requested === "telemetry" && tab.settling));
  const pollerTab = usePollerTab(nodePin ? node : undefined, observerId, active);
  const poller = pollerTab.poller;
  const hasPoller = pin.kind === "node" && (pollerTab.available || (requested === "poller" && (pollerTab.settling || pollerTab.failed)));
  const views: AtlasView[] = pin.kind === "observer" ? ["observer"] : [
    "analytics",
    "heard",
    ...(observerId ? (["observer"] as const) : []),
    ...(hasTab ? (["telemetry"] as const) : []),
    ...(hasPoller ? (["poller"] as const) : []),
  ];
  const view: AtlasView = (requested === "telemetry" || requested === "poller") && !views.includes(requested) ? "analytics" : requested;
  const tel = useAtlasTelemetry(node?.id ?? null, range, active && view === "telemetry");

  const latest = sample.latest;
  const heard = usePacketDetail(view === "heard" && latest ? latest.packetHash : null);
  const detail = heard.data;
  // Never show another node's observers if the packet record resolved to a different origin.
  const sameOrigin = !detail?.originPubkey || detail.originPubkey.toLowerCase() === nodePin?.publicKey;
  const observers = useMemo(() => {
    if (!detail || !sameOrigin) return [];
    const latestByObserver = new Map<string, Observation>();
    for (const row of detail.observations) {
      const previous = latestByObserver.get(row.observerId);
      if (!previous || row.heardAt > previous.heardAt) latestByObserver.set(row.observerId, row);
    }
    return [...latestByObserver.values()].sort((a, b) => b.heardAt - a.heardAt);
  }, [detail, sameOrigin]);

  // A pin recovered under a new server ID, or newly linked to an observer, is saved back. A node
  // record without the link (older server) keeps whatever link the pin already has.
  useEffect(() => {
    if (!nodePin || !node) return;
    const linked = node.observerId ?? nodePin.observerId;
    if (node.id !== nodePin.id || linked !== nodePin.observerId) onResolved(node.id, linked);
  }, [node, nodePin, onResolved]);

  // An observer that now advertises becomes a node pin so the card gains the node views. A query,
  // not an effect, so the lookup runs once per poll rather than on every parent render.
  const upgradeTo = useQuery({
    queryKey: ["atlas-observer-node", pin.kind === "observer" ? (observer?.publicKey ?? null) : null],
    queryFn: ({ signal }) => resolveObserverNode(observer!, signal),
    // A cached key survives a rate limit; poll it only while the observer's own reads are enabled.
    enabled: pin.kind === "observer" && obs.observer.isEnabled && !!observer?.publicKey,
    staleTime: ATLAS_REFRESH_MS,
    refetchInterval: ATLAS_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (pin.kind === "observer" && upgradeTo.data) onUpgrade(upgradeTo.data, pin.observerId);
  }, [pin, upgradeTo.data, onUpgrade]);

  const name = (pin.kind === "node" ? node?.name : observer?.displayName) || pin.name;
  const shownName = name || formatHex(pin.kind === "node" ? (node?.id ?? pin.id) : pin.observerId);
  const hours = sample.counts.length;
  const activeHours = sample.present.filter(Boolean).length;
  const status = observer ? deriveObserverStatus(observer) : null;
  // The observer detail carries the radio as separate fields; the summary shape has the compact string.
  const radio = observer && (formatRadio(observer.radio) ?? formatRadioParts({ freqMhz: observer.radioFreqMhz, sf: observer.radioSf, bwKhz: observer.radioBwKhz, cr: observer.radioCr }));

  const compact = observer?.radio?.split(",").map(Number);
  const radioShort = observer && formatRadioParts(compact?.length === 3 && compact.every(Number.isFinite)
    ? { freqMhz: compact[0], sf: compact[2] }
    : { freqMhz: observer.radioFreqMhz, sf: observer.radioSf });

  // The list view is fixed to the tiles' height and scrolls inside it, so flipping never resizes the card.
  const body = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number>();
  const changeView = (next: AtlasView) => {
    if (view !== "heard") setHeld(body.current?.offsetHeight);
    onViewChange(next);
  };

  const fresh = pin.kind === "node" ? (node ? !node.stale : null) : status ? status === "online" : null;
  const freshLabel = fresh === null ? "" : pin.kind === "node" ? t(fresh ? "atlas.recent" : "atlas.stale") : t(fresh ? "atlas.online" : "atlas.offline");
  const tags: ReactNode[] = [];
  if (node) {
    tags.push(<TypeChip key="type" typeName={node.nodeTypeName} />);
    if (node.isObserver || node.isPoller || node.observerId) tags.push(<RoleChip key="observer" role="observer" />);
    if (node.isPoller) tags.push(<RoleChip key="poller" role="poller" foreign={node.isForeignPoller === true} local={node.isLocalPoller === true} />);
  }
  if (pin.kind === "observer" && observer?.observerType) tags.push(<Badge key="type" variant="default">{observer.observerType}</Badge>);

  // The sheet opens on the view that matches the card's tab.
  const openSheet = () => {
    if (pin.kind === "observer") onViewObserver(pin.observerId);
    else if (node && (view === "poller" || view === "observer")) onViewNode(node.id, view);
    else if (node) onViewNode(node.id);
  };
  const openLabel = t(pin.kind === "observer" ? "atlas.openObserver" : "atlas.openNode");
  const openName = t(pin.kind === "observer" ? "atlas.openObserverNamed" : "atlas.openNodeNamed", { name: shownName });

  // The dot's meaning rides on the name: its tip shows on hover or focus of either, and the name is described by it.
  const dotId = useId();
  // One tag rides beside the name; more get a row of their own so the name never loses its line.
  // Under 360 px there is no room beside the name, so one tag drops to the row too.
  const title = (
    <span data-card-name className="flex min-h-[26px] min-w-0 items-center gap-2">
      <Tooltip label={freshLabel} off={fresh === null} className="min-w-0 items-center gap-2">
        {fresh !== null && <span role="img" aria-label={freshLabel} className={`h-1.5 w-1.5 shrink-0 rounded-full ${fresh ? "bg-green" : "bg-warn"}`} />}
        {fresh !== null && <span id={dotId} hidden>{freshLabel}</span>}
        <button
          type="button"
          disabled={pin.kind === "node" && !node}
          onClick={openSheet}
          aria-describedby={fresh !== null ? dotId : undefined}
          className={`min-w-0 truncate normal-case disabled:text-text-muted disabled:no-underline ${
            name ? "text-primary hover:underline" : "italic text-text-dim"
          }`}
        >
          {shownName}
        </button>
      </Tooltip>
      {tags.length === 1 && !narrow && <span className="flex shrink-0">{tags}</span>}
    </span>
  );
  const tagRow = tags.length > 1 || (tags.length === 1 && narrow) ? <div data-card-tags className="flex flex-wrap items-center gap-1.5">{tags}</div> : undefined;

  const actions = (
    <span data-card-actions className="flex shrink-0 items-center gap-1 self-start">
      {editing ? (
        <>
          {views.length > 1 && (
            <Tooltip label={t(view === home ? "atlas.viewPinned" : "atlas.pinViewHelp")}>
              <button
                type="button"
                className={`${ICON_BUTTON} ${view === home ? "bg-primary/10" : ""}`}
                aria-label={t("atlas.pinView")}
                aria-pressed={view === home}
                onClick={() => view !== home && onPinView(view)}
              >
                <svg width="10" height="14" viewBox="0 0 10 14" fill={view === home ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                  <path d="M2.5 1h5v1.5l-1 1V7l2 2v1h-7V9l2-2V3.5l-1-1z" />
                  <path d="M5 10v3.3" />
                </svg>
              </button>
            </Tooltip>
          )}
          <Tooltip label={t("atlas.dragToReorder")} hideOnPress>
            <button
              type="button"
              className={`${ICON_BUTTON} cursor-grab touch-none active:cursor-grabbing`}
              aria-label={t("atlas.dragToReorder")}
              {...handle}
            >
              <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
                <circle cx="2.5" cy="2" r="1.3" /><circle cx="7.5" cy="2" r="1.3" />
                <circle cx="2.5" cy="7" r="1.3" /><circle cx="7.5" cy="7" r="1.3" />
                <circle cx="2.5" cy="12" r="1.3" /><circle cx="7.5" cy="12" r="1.3" />
              </svg>
            </button>
          </Tooltip>
          <Tooltip label={t("atlas.remove")}>
            <button type="button" className={REMOVE_BUTTON} aria-label={t("atlas.remove")} onClick={onRemove}>
              <svg width="10" height="14" viewBox="0 0 10 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
                <path d="M1.5 3.5l7 7M8.5 3.5l-7 7" />
              </svg>
            </button>
          </Tooltip>
        </>
      ) : (
        <>
          <Tooltip label={openLabel}>
            <button type="button" className={ICON_BUTTON} aria-label={openName} disabled={pin.kind === "node" && !node} onClick={openSheet}>
              <svg width="10" height="14" viewBox="0 0 10 14" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 3.5H1.5v8h7V9" />
                <path d="M5.5 2.5h3.5V6M9 2.5L4.5 7" />
              </svg>
            </button>
          </Tooltip>
          <AtlasAlertBell pin={pin} name={shownName} observerKey={observer?.publicKey ?? observerKey} box={ICON_BOX} />
        </>
      )}
    </span>
  );

  // One line that never wraps: the right side gives way first, then the left, a failure never does,
  // and the tip carries every fact in full.
  const footer = (left: ReactNode, right: ReactNode, state: { loading: boolean; failed: boolean; refreshFailed?: boolean }, tip: (string | false | null | undefined)[]) => (
    <div data-card-footer className="flex items-center gap-3 whitespace-nowrap font-mono text-[11px] text-text-muted">
      {left}
      {state.refreshFailed ? <span role="status" className="shrink-0 text-warn">{t("common.refreshFailed")}</span> : state.failed ? <span className="shrink-0 text-danger">{t("common.loadFailed")}</span> : state.loading ? <span role="status" className="shrink-0">{t("common.loading")}</span> : null}
      {right !== "" && <span className="ml-auto min-w-0 shrink-[999] truncate">{right}</span>}
      <span className="flex shrink-0"><InfoTip text={tip} /></span>
    </div>
  );

  // Every footer leads with the same shape: a dot (lit while the fact is fresh), what it is, and how long ago.
  const lead = (fresh: boolean | null, label: string, at: number | null | undefined, lit = "bg-green") => (
    <span className="flex min-w-0 items-center gap-1.5">
      {fresh !== null && <span aria-hidden data-fresh={String(fresh)} className={`h-1.5 w-1.5 shrink-0 rounded-full ${fresh ? lit : "bg-text-dim/30"}`} />}
      <span className="flex min-w-0 items-baseline">
        <span className="truncate">{label}</span>
        {at != null && <span className="shrink-0 whitespace-pre">{" · "}<Timestamp value={at} /></span>}
      </span>
    </span>
  );

  const retry = (refetch: () => Promise<unknown>) => (
    <p role="alert" className="text-sm text-danger">
      {t("common.loadFailed")}{" "}
      <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => void refetch()}>
        {t("observerPage.retry")}
      </button>
    </p>
  );
  const dash = "—";

  const tiles = pin.tiles ?? DEFAULT_TILES;
  // The battery tile stands in as uptime for a radio with no battery, so either tile can be showing it.
  const uptimeOnTile = tiles.includes("uptime") || (tiles.includes("battery") && obs.sample.battery === null);
  const statusLabel = status && t(status === "online" ? "atlas.online" : "atlas.offline");
  const meanHops = `${t("atlas.meanHops")} ${average(sample.hops)}`;
  const neighbors = node ? t("nodeDetail.neighborsCount", { count: node.knownNeighborCount }) : "";
  const heardFresh = !!node && node.lastSeen > 0 && now - node.lastSeen <= RANGE_MS[range];
  const hopsAndNeighbors = [sample.hops !== null && t("atlas.hops", { value: average(sample.hops) }), node && t("atlas.neighbors", { count: node.knownNeighborCount })].filter(Boolean).join(" · ");
  const free = OBSERVER_TILES.filter((id) => !tiles.includes(id)).map((id) => ({ value: id, label: t(TILE_LABEL[id]) }));
  const telemetryTiles = nodePin?.telemetryTiles ?? DEFAULT_TELEMETRY_TILES;
  const telSample = tel.sample;
  const telMetrics = useMemo(() => telemetryMetrics(tempUnit), [tempUnit]);
  const [graph, setGraph] = useState<GraphTile | null>(null);
  const sparkButton = (label: string, tile: GraphTile) => ({ onSparkClick: () => setGraph(tile), sparkLabel: t("atlas.graph.open", { name: label }) });
  const observerSample = obs.sample;
  const gasIsIndex = telSample.gasIsIndex;
  const telemetryLabel = useCallback((id: TelemetryTile) => (id === "gas" && gasIsIndex ? "atlas.telemetry.airQuality" : TELEMETRY_LABEL[id]), [gasIsIndex]);
  const telemetrySpec = useCallback((id: TelemetryTile) => (id === "gas" && gasIsIndex ? AIR_QUALITY : telMetrics[id]), [gasIsIndex, telMetrics]);
  // Memoized so the open graph is redrawn when the data changes, not on every render of the card.
  const graphed = useMemo(() => {
    if (!graph) return null;
    if (graph.kind === "node") return { metric: t(NODE_LABEL[graph.id]), spec: NODE_METRICS[graph.id], points: slotPoints(nodeHourly(sample)[graph.id], range, now) };
    if (graph.kind === "observer") return { metric: t(TILE_LABEL[graph.id]), spec: OBSERVER_METRICS[graph.id], points: slotPoints(observerHourly(observerSample)[graph.id], range, now) };
    return { metric: t(telemetryLabel(graph.id)), spec: telemetrySpec(graph.id), points: readingPoints(telSample[graph.id].points, telSample.bucketMs) };
  }, [graph, sample, observerSample, telSample, telemetryLabel, telemetrySpec, range, now, t]);
  // A tile whose value this repeater never sends is not offered: temperature, and each sensor tile.
  const offered = (id: TelemetryTile) => (id !== "temperature" && !isSensorTile(id)) || telSample[id].values.length > 0;
  const freeTelemetry = TELEMETRY_TILES.filter((id) => !telemetryTiles.includes(id) && offered(id))
    .map((id) => ({ value: id, label: t(telemetryLabel(id)) }));
  const telemetryTile = (id: TelemetryTile, slot: number) => {
    const accent = c.series[SLOT_ACCENT[slot]!]!;
    const common = {
      compact: true,
      accent,
      ...sparkButton(t(telemetryLabel(id)), { kind: "telemetry", id, color: accent }),
      label: (
        <TilePicker
          label={t(telemetryLabel(id))}
          options={freeTelemetry}
          up={slot >= 2}
          onPick={(next) => onTelemetryTilesChange(telemetryTiles.map((old, i) => (i === slot ? (next as TelemetryTile) : old)))}
          onReset={nodePin?.telemetryTiles && (() => onTelemetryTilesChange(DEFAULT_TELEMETRY_TILES))}
        />
      ),
    };
    const s = telSample;
    const m = telMetrics;
    const tile = (
      series: { latest: number | null; values: number[] },
      format: (v: number) => string,
      options: { peak?: boolean; sublabel?: ReactNode; counter?: boolean; title?: (v: number) => string } = {},
    ) => (
      <StatCard
        {...common}
        wrapSublabel
        value={series.latest === null ? dash : options.title ? <span title={options.title(series.latest)}>{format(series.latest)}</span> : format(series.latest)}
        spark={sparkValues(series.values)}
        markPeak={options.peak && series.values.length >= DOT_LIMIT}
        sublabel={series.latest === null ? t(options.counter && s.readings > 0 ? "atlas.telemetry.needsPair" : "atlas.telemetry.noReadings") : options.sublabel}
      />
    );
    switch (id) {
      case "battery":
        return tile(s.battery, m.battery.format);
      case "noise":
        return tile(s.noise, m.noise.format);
      case "uptime":
        return tile(s.uptime, shortUptime, { title: m.uptime.format, sublabel: s.rebooted ? t("atlas.telemetry.restarted") : null });
      case "airtime":
        return tile(s.airtime, m.airtime.format, { peak: true, counter: true, sublabel: s.airtimeTx !== null && s.airtimeRx !== null ? `TX ${percent(s.airtimeTx)} · RX ${percent(s.airtimeRx)}` : null });
      case "temperature":
        return tile(s.temperature, m.temperature.format);
      case "packets":
        return tile(s.packets, m.packets.format, { peak: true, counter: true, sublabel: s.packetsSent !== null ? t("atlas.telemetry.sentPerHour", { value: perHour(s.packetsSent) }) : null });
      case "signal":
        return tile(s.signal, m.signal.format, { sublabel: s.rssi !== null ? `${Math.round(s.rssi)} dBm` : null });
      case "errors":
        return tile(s.errors, m.errors.format, { peak: true, counter: true });
      case "humidity": case "pressure": case "gas": case "power": case "current": case "sensorVoltage":
        return tile(s[id], telemetrySpec(id).format, { sublabel: id === "gas" && s.gasAccuracy !== null ? <AccuracyChip accuracy={s.gasAccuracy} compact /> : null });
    }
  };
  // polled only says a reading was ever stored; an assigned poller is what means it is polled now.
  const polledNow = tab.polling?.poller != null;
  // The newer of the two: the readings refresh on their own, so a new one shows before the polling route catches up.
  const lastReading = newest(tab.polling?.latestReadingAt, telSample.latestAt);
  const pollerName = tab.polling?.poller?.name;
  const pollState = !tab.polling ? null : polledNow ? (pollerName ? t("atlas.telemetry.polledBy", { name: pollerName }) : t("atlas.telemetry.polled")) : t("atlas.telemetry.notPolled");
  // The footer always says when the last reading was. Readings from an observer this server does not manage are
  // tagged there, and with nobody here polling the tag stands in for "Not polled": the repeater is polled, only
  // not by this server.
  const outsideSource = tel.foreign === "all" || tel.foreign === "some";
  const localSource = allLocal(tab.polling?.foreign);
  const windowLabel = obs.sample.partial ? t("atlas.observerPartialCoverage") : t(`atlas.ranges.${range}`);
  const observerTile = (id: ObserverTile, slot: number) => {
    const sample = obs.sample;
    // Today's stand-in for a radio with no battery, unless the card already has an uptime tile.
    const shown = id === "battery" && sample.battery === null && !tiles.includes("uptime") ? "uptime" : id;
    const accent = c.series[SLOT_ACCENT[slot]!]!;
    const common = {
      compact: true,
      accent,
      ...(shown !== "types" && sparkButton(t(TILE_LABEL[shown]), { kind: "observer", id: shown, color: accent })),
      label: (
        <TilePicker
          label={t(TILE_LABEL[shown])}
          options={free}
          up={slot >= 2}
          onPick={(next) => onTilesChange(tiles.map((old, i) => (i === slot ? (next as ObserverTile) : old)))}
          onReset={pin.tiles && (() => onTilesChange(DEFAULT_TILES))}
        />
      ),
    };
    switch (shown) {
      case "airtime":
        return (
          <StatCard
            {...common}
            value={sample.airtime === null ? dash : percent(sample.airtime)}
            spark={sample.airtimeHourly}
            markPeak
            interpolateGaps
            sublabel={
              sample.airtimeSource === "radio"
                ? `TX ${percent(sample.airtimeTx!)} · RX ${percent(sample.airtimeRx!)}`
                : sample.airtimeSource === "heard"
                  ? t("atlas.airtimeHeard")
                  : undefined
            }
          />
        );
      case "battery":
        return <StatCard {...common} value={sample.battery === null ? dash : formatBattery(sample.battery)} spark={sample.batteryHourly} interpolateGaps />;
      case "uptime":
        return <StatCard {...common} value={sample.uptime === null ? dash : formatUptime(sample.uptime)} spark={sample.uptimeHourly} />;
      case "types":
        return (
          <StatCard
            {...common}
            value={sample.heard === null ? dash : formatCount(sample.heard)}
            sublabel={windowLabel}
            visual={<TypeMix types={sample.types} colors={c.series} unknown={t("observerPage.unknown")} other={t("atlas.otherTypes")} />}
          />
        );
      case "packets":
        return <StatCard {...common} value={sample.heard === null ? dash : formatCount(sample.heard)} spark={sample.counts} markPeak sublabel={windowLabel} />;
      case "snr":
        return <StatCard {...common} value={average(sample.snr, "dB")} spark={sample.snrHourly} />;
      case "rssi":
        return <StatCard {...common} value={average(sample.rssi, "dBm")} spark={sample.rssiHourly} />;
      case "noise":
        return <StatCard {...common} value={sample.noise === null ? dash : OBSERVER_METRICS.noise.format(sample.noise)} spark={sample.noiseHourly} interpolateGaps />;
      case "queue":
        return <StatCard {...common} value={sample.queue === null ? dash : OBSERVER_METRICS.queue.format(sample.queue)} spark={sample.queueHourly} interpolateGaps />;
      case "errors":
        return <StatCard {...common} value={sample.errors === null ? dash : formatCount(sample.errors)} spark={sample.errorsHourly} markPeak />;
    }
  };

  return (
    <Card title={title} right={actions} below={tagRow} className={`flex h-full flex-col ${editing ? "border-dashed" : ""}`}>
      {views.length > 1 && (
        <ViewTabs className="mb-3" ariaLabel={t("atlas.view")} views={views} value={view} onChange={changeView} label={(value) => t(VIEW_LABEL[value])} />
      )}
      {pin.kind === "node" && query.isPending && <p role="status" className="text-sm text-text-muted">{t("common.loading")}</p>}
      {pin.kind === "node" && query.isError && isNotFound(query.error) && (
        <p role="alert" className="text-sm text-text-muted">{t("nodeDetail.notFound")}</p>
      )}
      {pin.kind === "node" && query.isError && !isNotFound(query.error) && retry(query.refetch)}
      {pin.kind === "observer" && obs.observer.isPending && <p role="status" className="text-sm text-text-muted">{t("common.loading")}</p>}
      {pin.kind === "observer" && obs.observer.isError && isNotFound(obs.observer.error) && (
        <p role="alert" className="text-sm text-text-muted">{t("atlas.observerGone")}</p>
      )}
      {pin.kind === "observer" && obs.observer.isError && !isNotFound(obs.observer.error) && retry(obs.observer.refetch)}
      {view === "analytics" && node && (
        <div ref={body} className="flex flex-1 flex-col gap-3">
          <div className="grid flex-1 grid-cols-2 gap-3">
            <StatCard
              compact
              label={t("signal.receptions")}
              value={sample.total === null ? dash : formatCount(sample.total)}
              accent={c.series[0]!}
              spark={sample.counts}
              markPeak
              sublabel={sample.partial ? t("atlas.observerPartialCoverage") : t(`atlas.ranges.${range}`)}
              {...sparkButton(t(NODE_LABEL.receptions), { kind: "node", id: "receptions", color: c.series[0]! })}
            />
            <StatCard
              compact
              label={t("signal.meanSnr")}
              value={average(sample.snr, "dB")}
              accent={c.series[2]!}
              spark={sample.snrHourly}
              {...sparkButton(t(NODE_LABEL.snr), { kind: "node", id: "snr", color: c.series[2]! })}
            />
            <StatCard
              compact
              label={t("signal.meanRssi")}
              value={average(sample.rssi, "dBm")}
              accent={c.series[1]!}
              spark={sample.rssiHourly}
              {...sparkButton(t(NODE_LABEL.rssi), { kind: "node", id: "rssi", color: c.series[1]! })}
            />
            <StatCard
              compact
              label={t("signal.hoursWithRecords")}
              value={`${activeHours}/${hours}`}
              accent={c.series[3]!}
              presence={sample.present}
            />
          </div>
          {readings && (
            <p aria-label={t("atlas.readingsLabel")} className="font-mono text-[11px] leading-4 text-text-muted">{readings}</p>
          )}
          {footer(
            node.lastSeen > 0 && lead(heardFresh, t("atlas.heard"), node.lastSeen),
            hopsAndNeighbors,
            activity,
            [
              node.lastSeen > 0 && `${t("atlas.lastSeen")} ${formatAbsolute(node.lastSeen)}`,
              sample.hops !== null && meanHops,
              neighbors,
              activity.unsupported && t("atlas.activityUnsupported"),
              t("atlas.sampleHelp"),
            ],
          )}
        </div>
      )}
      {view === "heard" && node && (
        <div className="flex flex-col overflow-hidden font-mono text-xs" style={{ height: held }}>
          {activity.loading ? (
            <p role="status" className="text-text-muted">{t("common.loading")}</p>
          ) : !latest ? (
            <p className="text-text-muted">{t(activity.unsupported ? "atlas.activityUnsupported" : activity.failed ? "common.loadFailed" : "atlas.noReports")}</p>
          ) : heard.isPending ? (
            <p role="status" className="text-text-muted">{t("common.loading")}</p>
          ) : heard.isError || !sameOrigin ? (
            <p className="text-text-muted">{t("atlas.heardUnavailable")}</p>
          ) : (
            <>
              <p className="mb-1 text-text-muted">
                {t("atlas.observers", { count: observers.length })} <Timestamp value={latest.heardAt} />
              </p>
              <ul className="min-h-0 flex-1 overflow-y-auto">
                {observers.map((row) => (
                  <li key={row.observerId} className="flex items-center justify-between gap-2 border-t border-border-subtle py-1">
                    <button
                      type="button"
                      className="min-w-0 truncate text-left text-primary hover:underline"
                      onClick={() => onViewObserver(row.observerId)}
                    >
                      {row.observerName || formatHex(row.observerId)}
                    </button>
                    <IataChip className="shrink-0">{row.iata}</IataChip>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className={`${ACTION_BUTTON_CLASS} mt-2 self-start`}
                onClick={() => onAnalyzePacket(latest.packetHash)}
              >
                {t("atlas.openPacket")}
              </button>
            </>
          )}
        </div>
      )}
      {view === "telemetry" && node && (
        <div ref={body} className="flex flex-1 flex-col gap-3">
          <div className="grid flex-1 grid-cols-2 gap-3">{telemetryTiles.map((id, slot) => <Fragment key={id}>{telemetryTile(id, slot)}</Fragment>)}</div>
          {footer(
            <>
              {polledNow
                ? lead(true, t("atlas.telemetry.polledShort"), lastReading)
                : lastReading != null
                  ? lead(tab.polling && !outsideSource ? false : null, t("atlas.telemetry.lastReading"), lastReading)
                  : tab.polling && !outsideSource && lead(false, t("atlas.telemetry.notPolledShort"), null)}
              {outsideSource && <span data-telemetry-source className="flex shrink-0"><TelemetrySourceTag bare foreign={tel.foreign} local={localSource} /></span>}
            </>,
            polledNow ? (pollerName ? t("atlas.telemetry.byPoller", { name: pollerName }) : "") : tab.polling && !outsideSource && lastReading != null ? t("atlas.telemetry.notPolledShort") : "",
            tel,
            [(polledNow || !outsideSource) && pollState, outsideSource && t(telemetrySourceInfo(localSource)), lastReading != null && `${t("atlas.telemetry.lastReading")} ${formatAbsolute(lastReading)}`, t("atlas.telemetry.help")],
          )}
        </div>
      )}
      {view === "observer" && observerId && (pin.kind === "observer" ? observer : node) && (
        <div ref={body} className="flex flex-1 flex-col gap-3">
          <div className="grid flex-1 grid-cols-2 gap-3">{tiles.map((id, slot) => <Fragment key={id}>{observerTile(id, slot)}</Fragment>)}</div>
          {footer(
            statusLabel
              ? lead(status === "online", statusLabel, observer?.lastStatusAt)
              : observer?.lastStatusAt != null && lead(null, t("atlas.lastStatus"), observer.lastStatusAt),
            radioShort ?? radio,
            obs,
            [
              [statusLabel, observer?.lastStatusAt != null && `${t("atlas.lastStatus")} ${formatAbsolute(observer.lastStatusAt)}`].filter(Boolean).join(" · "),
              radio,
              !uptimeOnTile && obs.sample.uptime !== null && `${t("atlas.uptime")} ${formatUptime(obs.sample.uptime)}`,
              obs.unsupported && t("atlas.observerUnsupported"),
              t("atlas.observerHelp"),
            ],
          )}
        </div>
      )}
      {view === "poller" && node && pollerTab.failed && retry(pollerTab.refetch)}
      {view === "poller" && node && !pollerTab.failed && (
        <div ref={body} className="flex flex-1 flex-col gap-3">
          {poller && <PollerClaimTags data={poller} className="justify-end" />}
          <PollerTiles poller={poller} />
          {footer(
            poller?.claim ? lead(poller.claim.live, poller.claim.live ? t("atlas.poller.polling", { count: poller.targets.filter((target) => target.role === "poller").length }) : t("atlas.poller.idle"), null, "bg-[#ffb454]")
              : poller && lead(null, t("atlas.poller.localMode"), null),
            "",
            pollerTab,
            [
              poller?.claim && `${t("nodeDetail.pollerView.lastClaim")} ${formatAbsolute(poller.claim.receivedAt)}`,
              poller?.claim && t("nodeDetail.pollerView.slotsUsedOf", { used: poller.claim.slots.used, max: poller.claim.slots.max }),
              poller && !poller.claim ? t("nodeDetail.pollerView.localNote") : t("atlas.poller.help"),
            ],
          )}
        </div>
      )}
      {graph && graphed && (
        <TileGraph name={shownName} metric={graphed.metric} range={range} color={graph.color} points={graphed.points} spec={graphed.spec} missing={dash} onClose={() => setGraph(null)} />
      )}
    </Card>
  );
}
