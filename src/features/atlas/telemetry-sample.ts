import type { NodeTelemetry, NodeTelemetryRange } from "../nodes/types";
import { airtimePct } from "../nodes/telemetry";
import { airQualityAccuracy, sensorChannels, sensorValue, type SensorValue } from "../nodes/sensors";
import { HOUR, SENSOR_TILES, type AtlasRange, type SensorTile } from "./atlas";

// The route to ask per card range. 3d is a 72h read where the server offers it (features.atlasTelemetry);
// older servers only know 168h, which is trimmed to the window here.
export function telemetryRange(range: AtlasRange, atlasTelemetry: boolean): NodeTelemetryRange {
  return range === "24h" ? "24h" : range === "3d" && atlasTelemetry ? "72h" : "168h";
}
// 168h defaults to 6h buckets; the 7d card reads it hourly like the other ranges.
export const telemetryInterval = (range: AtlasRange): string | undefined => (range === "7d" ? "1h" : undefined);
const WINDOW_HOURS: Record<AtlasRange, number> = { "24h": 24, "3d": 72, "7d": 168 };

// With fewer readings than this a line looks broken, so the points are drawn as dots.
export const DOT_LIMIT = 8;

export interface TelemetrySeries {
  latest: number | null;
  // One value per reading that carried this metric, oldest first.
  values: number[];
  // The same readings with their times, for the full graph.
  points: { t: number; v: number }[];
}

export interface TelemetrySample {
  battery: TelemetrySeries;
  noise: TelemetrySeries;
  uptime: TelemetrySeries;
  temperature: TelemetrySeries;
  airtime: TelemetrySeries; // TX + RX, percent of time
  airtimeTx: number | null;
  airtimeRx: number | null;
  packets: TelemetrySeries; // received per hour
  packetsSent: number | null; // per hour, at the same reading as `packets.latest`
  signal: TelemetrySeries; // SNR, dB
  rssi: number | null;
  errors: TelemetrySeries; // receive errors per hour
  // Sensor tiles read the lowest channel that carries the value in the window.
  humidity: TelemetrySeries; // percent
  pressure: TelemetrySeries; // hPa
  gas: TelemetrySeries; // kOhm, or an air quality index when gasIsIndex
  gasIsIndex: boolean;
  gasAccuracy: number | null; // the index's calibration status, 0 to 3; null for a resistance
  power: TelemetrySeries; // W
  current: TelemetrySeries; // A
  sensorVoltage: TelemetrySeries; // V
  sensorChannel: Partial<Record<SensorTile, number>>; // the channel each tile reads; the tiles do not show it
  rebooted: boolean; // uptime fell somewhere in the window
  readings: number; // points in the window, whatever they carry
  latestAt: number | null; // newest reading in the window, epoch ms
  bucketMs: number; // the server's bucket, for telling a missed reading from the next one
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// Counter increases cover `counterSpanSecs`, not the bucket, so a rate divides by that span.
function perHour(count: number | undefined, span: number | undefined): number | null {
  if (!finite(count) || !finite(span) || span <= 0) return null;
  return (count * 3600) / span;
}

function series<P extends { t: number }>(points: P[], pick: (p: P) => number | null | undefined): TelemetrySeries {
  const kept = points.flatMap((p) => {
    const v = pick(p);
    return finite(v) ? [{ t: p.t, v }] : [];
  });
  const values = kept.map((p) => p.v);
  return { latest: values.at(-1) ?? null, values, points: kept };
}

// "1h", "6h", "24h"; an hour when the server sends anything else.
function bucketOf(interval: string | undefined): number {
  const hours = /^(\d+)h$/.exec(interval ?? "");
  return (hours ? Number(hours[1]) : 1) * HOUR;
}

const TILE_VALUE: Record<SensorTile, SensorValue> = { humidity: "humidity", pressure: "pressure", gas: "gas", power: "power", current: "current", sensorVoltage: "sensorVoltage" };

export function summarizeTelemetry(data: NodeTelemetry | undefined, range: AtlasRange, now: number): TelemetrySample {
  const from = now - WINDOW_HOURS[range] * HOUR;
  const points = (data?.points ?? []).filter((p) => finite(p.t) && p.t >= from && p.t <= now + HOUR).sort((a, b) => a.t - b.t);
  const air = points.map((p) => {
    const tx = airtimePct(p.airtimeTxSecs, p.counterSpanSecs);
    const rx = airtimePct(p.airtimeRxSecs, p.counterSpanSecs);
    return { t: p.t, tx, rx, total: tx !== null && rx !== null ? tx + rx : null };
  });
  const lastAir = [...air].reverse().find((a) => a.total !== null);
  const lastPackets = [...points].reverse().find((p) => perHour(p.packetsReceived, p.counterSpanSecs) !== null);
  const lastSignal = [...points].reverse().find((p) => finite(p.lastSnrDb));
  const uptime = series(points, (p) => (finite(p.uptimeSeconds) && p.uptimeSeconds >= 0 ? p.uptimeSeconds : null));
  const sensorChannel: Partial<Record<SensorTile, number>> = {};
  const empty: TelemetrySeries = { latest: null, values: [], points: [] };
  const sensor = (tile: SensorTile, value: SensorValue = TILE_VALUE[tile]): TelemetrySeries => {
    const channel = sensorChannels(points, value)[0];
    if (channel === undefined) return empty;
    sensorChannel[tile] = channel;
    return series(points, (p) => sensorValue(p, channel, value));
  };
  // The lowest gas channel decides: an air quality index when it sends one, its raw resistance otherwise.
  const indexChannel = sensorChannels(points, "airQuality")[0];
  const rawChannel = sensorChannels(points, "gas")[0];
  const gasIsIndex = indexChannel !== undefined && (rawChannel === undefined || indexChannel <= rawChannel);
  const sensors = Object.fromEntries(SENSOR_TILES.map((tile) => [tile, tile === "gas" && gasIsIndex ? sensor(tile, "airQuality") : sensor(tile)])) as Record<SensorTile, TelemetrySeries>;
  return {
    ...sensors,
    gasIsIndex,
    gasAccuracy: gasIsIndex ? airQualityAccuracy(points, indexChannel) : null,
    sensorChannel,
    // A battery never reads zero: a 0 mV reading is "no battery", as on the Observer tiles.
    battery: series(points, (p) => (finite(p.batteryMv) && p.batteryMv > 0 ? p.batteryMv / 1000 : null)),
    noise: series(points, (p) => p.noiseFloorDb),
    uptime,
    temperature: series(points, (p) => p.temperatureC),
    airtime: { ...series(air, (a) => a.total), latest: lastAir?.total ?? null },
    airtimeTx: lastAir?.tx ?? null,
    airtimeRx: lastAir?.rx ?? null,
    packets: series(points, (p) => perHour(p.packetsReceived, p.counterSpanSecs)),
    packetsSent: lastPackets ? perHour(lastPackets.packetsSent, lastPackets.counterSpanSecs) : null,
    signal: series(points, (p) => p.lastSnrDb),
    rssi: lastSignal && finite(lastSignal.lastRssiDb) ? lastSignal.lastRssiDb : null,
    errors: series(points, (p) => perHour(p.receiveErrors, p.counterSpanSecs)),
    rebooted: uptime.values.some((v, i) => i > 0 && v < uptime.values[i - 1]!),
    readings: points.length,
    latestAt: points.at(-1)?.t ?? null,
    bucketMs: bucketOf(data?.interval),
  };
}

// What the tile's sparkline draws. A few readings become isolated dots (a null between each, so the
// sparkline's lone-sample marker draws them); enough readings become a line.
export function sparkValues(values: number[]): (number | null)[] {
  if (values.length >= DOT_LIMIT) return values;
  return values.flatMap((v, i) => (i === 0 ? [v] : [null, v]));
}
