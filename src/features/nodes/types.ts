import type { CursorPage } from "../../types/api";

export interface NodeIATA {
  iata: string;
  lastHeard: number; // unix ms
}

export interface NodeSummary {
  id: string;
  publicKey: string;
  nodeType: number;
  nodeTypeName: string;
  name: string | null;
  lat: number | null;
  lng: number | null;
  radio?: string; // compact "freq,bw,sf" string, e.g. "915,250,11"; absent when unknown
  defaultScope?: string; // most recently matched transport scope name, e.g. "#bc"
  iatas: NodeIATA[];
  knownNeighborCount: number; // distinct first-hop neighbors we've resolved for this node
  neighborIds?: string[]; // first-hop neighbor node ids; only present when the list request opts in (?neighbors)
  // Set when this node also runs as an observer (watches traffic for uplink). isObserver drives the
  // map's observer-pip marker variant; observerId, when present, links to that observer's detail.
  isObserver?: boolean;
  isPoller?: boolean; // a poller is always an observer; absent on older servers (treated as false)
  isForeignPoller?: boolean; // the claim follows another server; absent on older servers and in live updates
  isLocalPoller?: boolean; // sends readings and no claim (firmware local mode); absent on older servers and in live updates
  observerId?: string;
  // Server verdict against its configured local border union; absence is unknown/disabled.
  possiblyForeign?: boolean;
  lastSeen?: number; // epoch ms; servers up to 2.1.0 leave it out
  stale?: boolean; // server-configured freshness threshold; absent on older servers
}

// Latest polled battery/temperature for a node; temperatures are Celsius, either value may be absent.
export interface NodeLatestReading {
  nodeId: string;
  sampledAt: number; // epoch ms
  batteryMv?: number;
  temperatureC?: number;
}

// /nodes orders, server 2.1.0+; lastSeen ascending only from a server whose rows carry lastSeen
export type NodeSort = "name" | "type" | "neighbors" | "lastSeen";

// A /nodes page. sort/order name the order its items are in; a server before 2.1.0 leaves them out
// (and ignores the sort it was asked for).
export interface NodePage extends CursorPage<NodeSummary> {
  sort?: NodeSort;
  order?: "asc" | "desc";
}

export interface Node extends NodeSummary {
  locationSource: string | null;
  lastAdvertAt: number | null; // epoch ms
  supportsMultibytePaths: boolean;
  supportsMultibyteTraces: boolean;
  minFirmwareVersion: string | null;
  firstSeen: number; // epoch ms
  lastSeen: number; // epoch ms
  metadata: Record<string, unknown> | null;
  // Clock drift, repeaters/room servers only; absent for other types or before a qualifying advert.
  // Device minus server time in seconds (+ve = device ahead). clockCheckedAt == lastAdvertAt.
  // clockOutOfSync is the server's verdict against its threshold — don't recompute it client-side.
  clockDriftSeconds?: number;
  clockOutOfSync?: boolean;
  clockCheckedAt?: number; // epoch ms
  // MeshMapper's record for this repeater; node detail only, absent when the import is off or unmatched.
  meshmapper?: MeshMapperRepeater;
}

// Imported from MeshMapper. Times are epoch ms; every string is admin-entered free text.
export interface MeshMapperRepeater {
  iata?: string;
  fetchedAt: number;
  site: MeshMapperSite;
  carpeater: boolean;
  admins: string[];
  scopes: MeshMapperScope[];
  scopesCheckedAt?: number; // set with empty scopes = it answered with none; absent = never asked
  defaultScope?: MeshMapperDefaultScope; // separate from Node.defaultScope (Beacon's own match)
  range?: MeshMapperRange;
}

// How far out the repeater hears mobiles, in km from MeshMapper pings.
export interface MeshMapperRange {
  computedAt?: number;
  disc?: MeshMapperRangeStats; // zero-hop discovery pings
  firstHop?: MeshMapperRangeStats; // wardriving pings whose first hop was this repeater
}

export interface MeshMapperRangeStats {
  n: number;
  newest?: number;
  p50Km: number;
  p80Km: number;
  p95Km: number;
  maxKm: number;
  bySnr?: { strong?: MeshMapperRangeBand; medium?: MeshMapperRangeBand; weak?: MeshMapperRangeBand }; // disc only
}

export interface MeshMapperRangeBand {
  n: number;
  p50Km: number;
  p80Km: number;
}

export interface MeshMapperSite {
  power?: string;
  hardware?: string;
  antenna?: string;
  heightM?: number; // above ground
  heightAslM?: number;
  powerSource?: "mains" | "solar" | "battery" | "poe";
  notes?: string;
}

export interface MeshMapperScope {
  scope: string;
  observedAt?: number;
  observedPackets?: number;
  proof?: "multibyte" | "floor";
  reportedAt?: number;
  uploadedAt?: number;
}

export interface MeshMapperDefaultScope {
  name?: string; // only when state is "named"
  state: "named" | "unknown" | "none";
  updatedAt?: number;
  source?: "advert" | "reported";
}

// First-hop neighbor of a node, from GET /nodes/{id}/neighbors (bare array, no pagination).
export interface NodeNeighbor {
  id: string;
  name?: string;
  publicKey: string; // hex-encoded prefix
  nodeType: number;
  nodeTypeName: string;
  lat?: number;
  lng?: number;
  iata: string;
  observationCount: number;
  firstSeen: number; // epoch ms
  lastSeen: number; // epoch ms
}

export interface NodeActivityPoint {
  t: number; // hour start, epoch ms
  observations: number;
  snrAvg: number | null;
  rssiAvg: number | null;
  hopAvg: number | null;
}

// GET /nodes/{id}/activity: hourly buckets, ascending, only hours that have rows.
export interface NodeActivity {
  windowStart: number;
  windowEnd: number;
  generatedAt: number;
  // as on ObserverActivity: rollups cover hours before rolledUntil, raw rows from rawFrom
  rolledUntil?: number;
  rawFrom?: number;
  range: string;
  summary: { observations: number; snrAvg: number | null; rssiAvg: number | null; hopAvg: number | null };
  points: NodeActivityPoint[];
  latest: { packetHash: string; heardAt: number } | null;
}

export interface NodeObservation {
  id: number;
  packetHash: string;
  payloadType: number;
  payloadTypeName: string;
  iata: string;
  heardAt: number; // epoch ms
  rssi?: number | null;
  snr?: number | null;
  hopCount?: number;
}

// Polled repeater readings, bucketed by the server; every field after `readings` is absent when no reading carried it.
export interface NodeTelemetryPoint {
  t: number; // epoch ms
  readings: number;
  batteryMv?: number;
  temperatureC?: number;
  noiseFloorDb?: number;
  lastRssiDb?: number;
  lastSnrDb?: number;
  uptimeSeconds?: number;
  queueLength?: number;
  airtimeTxSecs?: number;
  airtimeRxSecs?: number;
  packetsReceived?: number;
  packetsSent?: number;
  receiveErrors?: number;
  counterSpanSecs?: number; // seconds the counter increments cover; divide by this, not the bucket length
  sensors?: NodeSensor[]; // per-channel averages, lowest channel first; absent when the bucket had none
}

// One sensor channel of a repeater. Channel 1 is its own board, added sensors take 2 and up; the firmware
// names none of them, so a channel is known by what it carries.
export interface NodeSensor {
  channel: number;
  temperatureC?: number;
  humidityPct?: number;
  pressureHpa?: number;
  gasOhms?: number; // raw gas resistance, or
  iaq?: number; // an air quality index (0 to 500) with its accuracy, 0 to 3
  iaqAccuracy?: number;
  voltageV?: number;
  currentA?: number;
  powerW?: number; // voltage times current
  distanceM?: number;
  percent?: number;
  luminosityLux?: number;
}

export type NodeTelemetryRange = "24h" | "72h" | "168h" | "720h";

export interface NodeTelemetry {
  range: string;
  interval: string;
  polled: boolean;
  untrustedReadings: number;
  foreign?: TelemetryForeign; // absent before 2.3.1, read as "none"
  points: NodeTelemetryPoint[];
}

// How many of the charted readings came from observers this server does not manage.
export type TelemetryForeign = "none" | "some" | "all";

// An observer this server does not manage that checks the node. claimed is false when its claim is stale or names
// other repeaters. local, from server 2.3.4, is true when it has no claim at all and only sends readings.
export interface NodePollingForeign {
  observerId: string;
  name: string;
  pollHost: string | null;
  signed: boolean;
  claimed: boolean;
  local?: boolean;
  latestReadingAt: number | null; // epoch ms
}

export interface NodePolling {
  polled: boolean;
  latestReadingAt: number | null; // epoch ms
  // From server 2.3.5: the key the poller logs in with, whether it proved it holds it, and what its last login
  // was given. access is null until a login is answered; all four are absent on an older server.
  poller: {
    observerId: string;
    name: string;
    pollKey?: string | null; // 64 lowercase hex
    pollKeyVerified?: boolean;
    access?: "guest" | "read_only" | "read_write" | null;
    keyMode?: "own" | "password" | null;
  } | null;
  standbys: { observerId: string; name: string; rank: number }[];
  foreign?: NodePollingForeign[]; // absent before 2.3.1, read as empty
}

export interface NodePollerTarget {
  nodeId: string | null;
  publicKey: string; // 64 lowercase hex
  name: string | null;
  requested: boolean;
  role: "poller" | "standby" | "unassigned";
  rank: number | null; // 0 poller, 1+ standby, null unassigned
  state: string; // ok, pending, no_reply, not_direct, login_failed, admin_stop, "" or a newer value
  misses: number;
  lastAttempt: number | null; // epoch ms
  lastOk: number | null;
  claimedSnr: number | null;
  // A count with a null SNR: its adverts were heard directly, through a feed that carries no signal data.
  evidenceSnr: number | null;
  evidenceCount: number;
  latestReadingAt: number | null;
  // Both absent before 2.3.1. Rssi is the poller's dBm for the newest reading's reply.
  latestReadingRssi?: number | null;
  latestReadingSigned?: boolean;
  // What the newest signed reading says: true on a user's request, false the operator's own, null or absent when it does not say.
  latestReadingRequested?: boolean | null;
  // What this repeater's last answered login gave the poller; absent on an older server.
  access?: "guest" | "read_only" | "read_write" | null;
  keyMode?: "own" | "password" | null;
}

// claim is null for a radio that is not polling, and for a local-mode one, whose targets then carry only the reading fields. pollIntervalMinutes is absent or null when nothing reports it.
// signed, foreign, pollHost and foreignReadings24h are absent before 2.3.1.
export interface NodePoller {
  claim: {
    receivedAt: number; live: boolean; acceptsRequests: boolean; pollIntervalMinutes?: number | null;
    signed?: boolean; foreign?: boolean; pollHost?: string | null;
    slots: { max: number; used: number; own: number; requested: number; free: number };
  } | null;
  readings24h: number;
  foreignReadings24h?: number;
  // Set when every broker this observer reports through strips SNR and RSSI. Both absent on an older server.
  signalMissing?: boolean;
  strippingBrokers?: string[];
  targets: NodePollerTarget[];
  pollKey?: string | null; // the key this poller logs in to repeaters with, 64 lowercase hex
  pollKeyVerified?: boolean;
}
