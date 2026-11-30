import type { NodeSensor, NodeTelemetryPoint } from "./types";

// What can be read from a repeater's sensor channels. Gas resistance is shown in kOhm.
export const SENSOR_VALUES = {
  temperature: (s: NodeSensor) => s.temperatureC,
  humidity: (s: NodeSensor) => s.humidityPct,
  pressure: (s: NodeSensor) => s.pressureHpa,
  gas: (s: NodeSensor) => (s.gasOhms == null ? undefined : s.gasOhms / 1000),
  airQuality: (s: NodeSensor) => s.iaq,
  sensorVoltage: (s: NodeSensor) => s.voltageV,
  current: (s: NodeSensor) => s.currentA,
  power: (s: NodeSensor) => s.powerW,
  distance: (s: NodeSensor) => s.distanceM,
  moisture: (s: NodeSensor) => s.percent,
  light: (s: NodeSensor) => s.luminosityLux,
} as const;
export type SensorValue = keyof typeof SENSOR_VALUES;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// A point's sensor channels, without anything that is not one: the response is not checked on the way in.
function sensorsOf(point: NodeTelemetryPoint): NodeSensor[] {
  const raw: unknown = point.sensors;
  return Array.isArray(raw) ? raw.filter((s): s is NodeSensor => typeof s === "object" && s !== null && finite((s as NodeSensor).channel)) : [];
}

// The channels that carry the value somewhere in the points, lowest first.
export function sensorChannels(points: NodeTelemetryPoint[], value: SensorValue): number[] {
  const seen = new Set<number>();
  for (const p of points) for (const s of sensorsOf(p)) if (finite(SENSOR_VALUES[value](s))) seen.add(s.channel);
  return [...seen].sort((a, b) => a - b);
}

export function sensorValue(point: NodeTelemetryPoint, channel: number, value: SensorValue): number | null {
  const sensor = sensorsOf(point).find((s) => s.channel === channel);
  const v = sensor && SENSOR_VALUES[value](sensor);
  return finite(v) ? v : null;
}

// How far a gas sensor's own calibration has got, 0 to 3, at the newest point where the channel sent an air
// quality index. Below 3 the index is still a guess.
export function airQualityAccuracy(points: NodeTelemetryPoint[], channel: number): number | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const sensor = sensorsOf(points[i]!).find((s) => s.channel === channel && finite(s.iaq));
    if (!sensor) continue;
    const a: unknown = sensor.iaqAccuracy;
    return typeof a === "number" && Number.isInteger(a) && a >= 0 && a <= 3 ? a : null;
  }
  return null;
}
