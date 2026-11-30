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

// The channels that carry the value somewhere in the points, lowest first.
export function sensorChannels(points: NodeTelemetryPoint[], value: SensorValue): number[] {
  const seen = new Set<number>();
  for (const p of points) for (const s of p.sensors ?? []) if (finite(SENSOR_VALUES[value](s)) && finite(s.channel)) seen.add(s.channel);
  return [...seen].sort((a, b) => a - b);
}

export function sensorValue(point: NodeTelemetryPoint, channel: number, value: SensorValue): number | null {
  const sensor = point.sensors?.find((s) => s.channel === channel);
  const v = sensor && SENSOR_VALUES[value](sensor);
  return finite(v) ? v : null;
}
