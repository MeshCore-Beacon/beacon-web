import type { EChartsOption } from "../stats/echarts-setup";
import type { ChartColors } from "../stats/chartTheme";
import { MONO, airtimeOption, metricLineOption, mvToVolts } from "../stats/chartOptions";
import { intervalToMs } from "../stats/transforms";
import { airtimePct } from "./telemetry";
import { toDisplayTemp, type TemperatureUnit } from "../../lib/units";
import { airQualityAccuracy, sensorChannels, sensorValue, type SensorValue } from "./sensors";
import type { NodeTelemetry, NodeTelemetryPoint } from "./types";

// The server skips empty buckets. Put an empty point in each one so the line breaks there
// instead of joining across a missed poll.
export function fillGaps(points: NodeTelemetryPoint[], intervalMs: number | null): NodeTelemetryPoint[] {
  if (intervalMs == null || intervalMs <= 0) return points;
  const out: NodeTelemetryPoint[] = [];
  for (const p of points) {
    const prev = out.at(-1);
    if (prev) for (let t = prev.t + intervalMs; t < p.t; t += intervalMs) out.push({ t, readings: 0 });
    out.push(p);
  }
  return out;
}

// The sensor charts, in the order they are shown. Sensor temperatures join the temperature chart instead.
export const SENSOR_CHARTS = ["humidity", "pressure", "gas", "airQuality", "sensorVoltage", "current", "power", "distance", "moisture", "light"] as const satisfies readonly SensorValue[];
export type SensorChart = (typeof SENSOR_CHARTS)[number];

export interface NodeCharts {
  battery?: EChartsOption;
  temperature?: EChartsOption;
  noise?: EChartsOption;
  airtime?: EChartsOption;
  sensors?: Partial<Record<SensorChart, EChartsOption>>;
  // The calibration status (0 to 3) of the one channel on the air quality chart, for its heading. With
  // several channels each line carries its own.
  airQualityAccuracy?: number;
}

export interface NodeChartLabels {
  battery: string;
  temperature: string;
  noise: string;
  channel: (n: number) => string; // names a sensor channel's line
  accuracy: (n: number) => string; // a gas sensor's calibration status, 0 to 3
}

const has = (points: NodeTelemetryPoint[], pick: (p: NodeTelemetryPoint) => number | undefined) =>
  points.some((p) => pick(p) != null);

type Sample = [number, number | null];

// Dashes guide the eye between sparse polls without adding readings to the tooltip.
function pollGuides(samples: Sample[], points: NodeTelemetryPoint[], below?: Sample[]) {
  const data = [];
  let last = -1;
  for (const [i, point] of points.entries()) {
    if (point.readings === 0) continue;
    if (last >= 0 && i - last >= 2 && i - last <= 3 && samples[last]![1] != null && samples[i]![1] != null) {
      const end = (j: number) => ({ coord: [points[j]!.t, samples[j]![1]! + (below?.[j]?.[1] ?? 0)] });
      data.push([end(last), end(i)]);
    }
    last = i;
  }
  if (!data.length) return;
  return {
    data, silent: true, symbol: "none", label: { show: false },
    lineStyle: { type: "dashed", width: 1, opacity: 0.6 },
  };
}

// A chart is built only when some point carries its field.
export function buildNodeCharts(data: NodeTelemetry, c: ChartColors, labels: NodeChartLabels, tempUnit: TemperatureUnit): NodeCharts {
  const bucketMs = intervalToMs(data.interval);
  const points = fillGaps(data.points, bucketMs);
  function withMarkers(option: EChartsOption): EChartsOption {
    const series = option.series as {
      symbol: string; symbolSize: number; stack?: string; data: Sample[]; markLine?: ReturnType<typeof pollGuides>;
    }[];
    for (const [i, s] of series.entries()) {
      s.symbol = "circle";
      s.symbolSize = 3;
      if (data.range === "24h" && data.interval === "1h") {
        // The TX line sits on top of RX in the stacked airtime chart.
        s.markLine = pollGuides(s.data, points, s.stack ? series[i - 1]?.data : undefined);
      }
    }
    return option;
  }
  const line = (name: string, color: string, accessor: (p: NodeTelemetryPoint) => number | null) =>
    withMarkers(metricLineOption(points, c, { name, color, accessor, connectNulls: false }));
  type Line = { name: string; color: string; accessor: (p: NodeTelemetryPoint) => number | null };
  // One chart with a line per entry, and a legend once there is more than one to tell apart.
  const lines = (all: Line[]): EChartsOption => {
    const option = metricLineOption(points, c, { ...all[0]!, connectNulls: false });
    const series = option.series as unknown[];
    for (const extra of all.slice(1)) series.push(...(metricLineOption(points, c, { ...extra, connectNulls: false }).series as unknown[]));
    if (all.length > 1) {
      option.legend = { right: 6, top: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: c.textNormal, fontFamily: MONO, fontSize: 10 } };
      option.grid = { left: 50, right: 14, top: 24, bottom: 22 };
    }
    return withMarkers(option);
  };
  const channelLines = (value: SensorValue, from: number, convert: (v: number) => number = (v) => v): Line[] =>
    sensorChannels(data.points, value).map((channel, i) => ({
      name: labels.channel(channel),
      color: c.series[(from + i) % c.series.length]!,
      accessor: (p) => { const v = sensorValue(p, channel, value); return v == null ? null : convert(v); },
    }));
  const out: NodeCharts = {};
  if (has(data.points, (p) => p.batteryMv)) out.battery = line(labels.battery, c.primary, (p) => mvToVolts(p.batteryMv));
  const temperatures: Line[] = has(data.points, (p) => p.temperatureC)
    ? [{ name: labels.temperature, color: c.green, accessor: (p) => (p.temperatureC == null ? null : toDisplayTemp(p.temperatureC, tempUnit)) }]
    : [];
  temperatures.push(...channelLines("temperature", 0, (v) => toDisplayTemp(v, tempUnit)));
  if (temperatures.length > 0) out.temperature = lines(temperatures);
  for (const id of SENSOR_CHARTS) {
    const sensorLines = channelLines(id, 0);
    if (id === "airQuality") {
      const accuracies = sensorChannels(data.points, id).map((channel) => airQualityAccuracy(data.points, channel));
      if (accuracies.length === 1) out.airQualityAccuracy = accuracies[0] ?? undefined;
      else sensorLines.forEach((l, i) => { const a = accuracies[i]; if (a != null) l.name = `${l.name} · ${labels.accuracy(a)}`; });
    }
    if (sensorLines.length > 0) (out.sensors ??= {})[id] = lines(sensorLines);
  }
  if (has(data.points, (p) => p.noiseFloorDb)) out.noise = line(labels.noise, c.warn, (p) => p.noiseFloorDb ?? null);
  if (bucketMs != null && (has(data.points, (p) => p.airtimeTxSecs) || has(data.points, (p) => p.airtimeRxSecs))) {
    out.airtime = airtimeOption([], c, bucketMs, false);
    for (const s of out.airtime.series as { name: string; data: unknown }[]) {
      s.data = points.map((p) => [p.t, airtimePct(s.name === "TX" ? p.airtimeTxSecs : p.airtimeRxSecs, p.counterSpanSecs)]);
    }
    withMarkers(out.airtime);
  }
  return out;
}
