/* eslint-disable @typescript-eslint/no-explicit-any -- poking into loose ECharts option shapes */
import { describe, expect, it } from "vitest";
import { buildNodeCharts, fillGaps } from "../../../src/features/nodes/nodeTelemetryOptions";
import type { ChartColors } from "../../../src/features/stats/chartTheme";
import type { NodeTelemetry } from "../../../src/features/nodes/types";

const colors: ChartColors = {
  primary: "#3b82f6", primaryDim: "#1e40af", secondary: "#a78bfa", green: "#22c55e", warn: "#f59e0b", danger: "#ef4444",
  textBright: "#fff", textNormal: "#ccc", textMuted: "#999", textDim: "#666", bgBase: "#000", bgSurface: "#111",
  bgRaised: "#222", border: "#333", borderSubtle: "#2a2a2a", series: ["#s0", "#s1", "#s2"],
};
const labels = { battery: "Battery (V)", temperature: "Temperature (°C)", noise: "Noise floor (dBm)", channel: (n: number) => `Channel ${n}`, accuracy: (n: number) => (n >= 3 ? "Calibrated (3/3)" : `Calibrating (${n}/3)`) };
const H = 3_600_000;
const tele = (points: NodeTelemetry["points"], interval = "1h"): NodeTelemetry => ({ range: "24h", interval, polled: true, untrustedReadings: 0, points });

describe("fillGaps", () => {
  it("inserts an empty point for each missing bucket", () => {
    const out = fillGaps([{ t: 0, readings: 1 }, { t: 3 * H, readings: 2 }], H);
    expect(out.map((p) => p.t)).toEqual([0, H, 2 * H, 3 * H]);
    expect(out[1]).toEqual({ t: H, readings: 0 });
  });

  it("leaves contiguous points alone and tolerates no interval", () => {
    const pts = [{ t: 0, readings: 1 }, { t: H, readings: 1 }];
    expect(fillGaps(pts, H)).toEqual(pts);
    expect(fillGaps([{ t: 0, readings: 1 }, { t: 5 * H, readings: 1 }], null)).toHaveLength(2);
  });
});

describe("buildNodeCharts", () => {
  const full = tele([
    { t: 0, readings: 2, batteryMv: 4200, temperatureC: 16.5, noiseFloorDb: -97, airtimeTxSecs: 36, airtimeRxSecs: 72, counterSpanSecs: 3600 },
    { t: 2 * H, readings: 1, batteryMv: 4100, temperatureC: 17, noiseFloorDb: -96, airtimeTxSecs: 0, airtimeRxSecs: 3.6, counterSpanSecs: 3600 },
  ]);

  it("builds all four charts when every field is present", () => {
    const c = buildNodeCharts(full, colors, labels, "c");
    expect(Object.keys(c).filter((k) => (c as any)[k]).sort()).toEqual(["airtime", "battery", "noise", "temperature"]);
  });

  it("skips a chart whose field is in no point", () => {
    const c = buildNodeCharts(tele([{ t: 0, readings: 1, batteryMv: 4200, temperatureC: 16 }]), colors, labels, "c");
    expect(c.battery).toBeDefined();
    expect(c.temperature).toBeDefined();
    expect(c.noise).toBeUndefined();
    expect(c.airtime).toBeUndefined();
  });

  it("draws temperature in the instance unit", () => {
    const temp = (u: "c" | "f") => (buildNodeCharts(full, colors, labels, u).temperature as any).series[0].data;
    expect(temp("c")).toEqual([[0, 16.5], [H, null], [2 * H, 17]]);
    expect(temp("f")[0][1]).toBeCloseTo(61.7);
    expect(temp("f")[2][1]).toBeCloseTo(62.6);
  });

  it("converts mV to V and breaks the line at an empty bucket", () => {
    const s = (buildNodeCharts(full, colors, labels, "c").battery as any).series[0];
    expect(s.connectNulls).toBe(false);
    expect(s.data).toEqual([[0, 4.2], [H, null], [2 * H, 4.1]]);
  });

  it("guides the eye between sparse 24h polls without creating readings or crossing longer outages", () => {
    const data = tele([
      { t: 0, readings: 1, batteryMv: 4200 },
      { t: 3 * H, readings: 1, batteryMv: 4100 },
      { t: 5 * H, readings: 1, batteryMv: 4000 },
      { t: 11 * H, readings: 1, batteryMv: 3900 },
    ]);
    const s = (buildNodeCharts(data, colors, labels, "c").battery as any).series[0];
    expect(s.data.slice(0, 4)).toEqual([[0, 4.2], [H, null], [2 * H, null], [3 * H, 4.1]]);
    expect(s.markLine).toMatchObject({
      silent: true, lineStyle: { type: "dashed" },
      data: [
        [{ coord: [0, 4.2] }, { coord: [3 * H, 4.1] }],
        [{ coord: [3 * H, 4.1] }, { coord: [5 * H, 4] }],
      ],
    });
    const week = buildNodeCharts({ ...data, range: "168h" }, colors, labels, "c");
    expect((week.battery as any).series[0].markLine).toBeUndefined();
  });

  it("keeps missing measurements separate from empty hours for each channel", () => {
    const data = tele([
      { t: 0, readings: 1, temperatureC: 0, sensors: [{ channel: 2, temperatureC: 5 }] },
      { t: H, readings: 1, temperatureC: 1 },
      { t: 3 * H, readings: 1, temperatureC: 0, sensors: [{ channel: 2, temperatureC: 6 }] },
    ]);
    const [board, sensor] = (buildNodeCharts(data, colors, labels, "c").temperature as any).series;
    expect(board.markLine.data).toEqual([[{ coord: [H, 1] }, { coord: [3 * H, 0] }]]);
    expect(sensor.markLine).toBeUndefined();
  });

  it("draws short gap guides at the stacked airtime heights", () => {
    const [rx, tx] = (buildNodeCharts(full, colors, labels, "c").airtime as any).series;
    expect(rx.markLine.data).toEqual([[{ coord: [0, 2] }, { coord: [2 * H, 0.1] }]]);
    expect(tx.markLine.data).toEqual([[{ coord: [0, 3] }, { coord: [2 * H, 0.1] }]]);
  });

  const air = (points: NodeTelemetry["points"], name: "TX" | "RX" = "TX", interval = "1h") =>
    (buildNodeCharts(tele(points, interval), colors, labels, "c").airtime as any).series.find((x: any) => x.name === name);

  it("charts airtime as percent of the counter span, with a gap", () => {
    const tx = air(full.points, "TX");
    const rx = air(full.points, "RX");
    expect(tx.data).toEqual([[0, 1], [H, null], [2 * H, 0]]);
    expect(rx.data).toEqual([[0, 2], [H, null], [2 * H, 0.1]]);
    expect(tx.connectNulls).toBe(false);
  });

  it("divides by the span, not the bucket", () => {
    // six hours of span in a one-hour bucket: 1944 s is 9%
    expect(air([{ t: 0, readings: 1, airtimeTxSecs: 1944, airtimeRxSecs: 0, counterSpanSecs: 21600 }]).data).toEqual([[0, 9]]);
    expect(air([{ t: 0, readings: 1, airtimeTxSecs: 1944, airtimeRxSecs: 0, counterSpanSecs: 21600 }], "TX", "6h").data).toEqual([[0, 9]]);
  });

  it("gives a point without a span, or with a zero span, no value", () => {
    const pts = [
      { t: 0, readings: 1, airtimeTxSecs: 5, airtimeRxSecs: 5 },
      { t: H, readings: 1, airtimeTxSecs: 5, airtimeRxSecs: 5, counterSpanSecs: 0 },
      { t: 2 * H, readings: 1, airtimeTxSecs: 36, airtimeRxSecs: 36, counterSpanSecs: 3600 },
    ];
    expect(air(pts).data).toEqual([[0, null], [H, null], [2 * H, 1]]);
  });

  it("gives a point that computes above 100 no value", () => {
    const pts = [
      { t: 0, readings: 1, airtimeTxSecs: 3601, airtimeRxSecs: 0, counterSpanSecs: 3600 },
      { t: H, readings: 1, airtimeTxSecs: 3600, airtimeRxSecs: 0, counterSpanSecs: 3600 },
    ];
    expect(air(pts).data).toEqual([[0, null], [H, 100]]);
  });

  it("checks the unrounded value against 100", () => {
    // 100.000463 percent rounds to 100 but is over the ceiling
    expect(air([{ t: 0, readings: 1, airtimeTxSecs: 216001, airtimeRxSecs: 0, counterSpanSecs: 216000 }]).data).toEqual([[0, null]]);
  });

  it("draws small markers on every series so an isolated value between gaps shows", () => {
    const c = buildNodeCharts(tele([
      { t: 0, readings: 1, batteryMv: 4200, temperatureC: 16, noiseFloorDb: -97, airtimeTxSecs: 1, airtimeRxSecs: 1, counterSpanSecs: 3600 },
      { t: 3 * H, readings: 1, batteryMv: 4100, temperatureC: 17, noiseFloorDb: -96, airtimeTxSecs: 1, airtimeRxSecs: 1, counterSpanSecs: 3600 },
    ]), colors, labels, "c");
    for (const key of ["battery", "temperature", "noise", "airtime"] as const) {
      for (const s of (c[key] as any).series) {
        expect(s.data[1][1]).toBeNull();
        expect(s.connectNulls).toBe(false);
        expect(s.symbol).not.toBe("none");
        expect(s.symbolSize).toBeGreaterThanOrEqual(3);
        expect(s.symbolSize).toBeLessThanOrEqual(4);
      }
    }
  });

  it("draws point markers so an isolated value shows", () => {
    expect(air(full.points).symbol).not.toBe("none");
    expect(air(full.points, "RX").symbol).not.toBe("none");
  });
});

describe("buildNodeCharts sensors", () => {
  const bme = { channel: 2, temperatureC: 21.4, humidityPct: 45.5, pressureHpa: 1013.2, iaq: 50, iaqAccuracy: 3 };
  const ina = (channel: number, voltageV: number) => ({ channel, voltageV, currentA: 0.122, powerW: 1.061 });
  const names = (option: any) => option.series.map((s: any) => s.name);
  const values = (option: any, i = 0) => option.series[i].data.map((d: any) => d[1]);

  it("builds no sensor chart for readings without sensors", () => {
    const charts = buildNodeCharts(tele([{ t: 0, readings: 1, batteryMv: 4000 }]), colors, labels, "c");
    expect(charts.sensors).toBeUndefined();
  });

  it("builds one chart per value a channel carries, named by channel, and only those", () => {
    const charts = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [bme, ina(3, 8.7)] }]), colors, labels, "c");
    expect(Object.keys(charts.sensors!)).toEqual(["humidity", "pressure", "airQuality", "sensorVoltage", "current", "power"]);
    expect(names(charts.sensors!.humidity)).toEqual(["Channel 2"]);
    expect(values(charts.sensors!.humidity)).toEqual([45.5]);
    expect(values(charts.sensors!.power)).toEqual([1.061]);
    expect((charts.sensors!.humidity as any).legend).toBeUndefined();
  });

  it("draws one line per channel with a legend when two channels carry the same value", () => {
    const charts = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [ina(4, 12.1), ina(3, 8.7)] }, { t: H, readings: 1, sensors: [ina(3, 8.6)] }]), colors, labels, "c");
    const v = charts.sensors!.sensorVoltage as any;
    expect(names(v)).toEqual(["Channel 3", "Channel 4"]);
    expect(values(v, 0)).toEqual([8.7, 8.6]);
    expect(values(v, 1)).toEqual([12.1, null]);
    expect(v.legend).toBeDefined();
    expect(v.series[0].itemStyle.color).not.toBe(v.series[1].itemStyle.color);
    expect(v.series.every((s: any) => s.symbol === "circle" && s.connectNulls === false)).toBe(true);
  });

  it("shows gas resistance in kΩ", () => {
    const charts = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [{ channel: 2, gasOhms: 50_000 }] }]), colors, labels, "c");
    expect(values(charts.sensors!.gas)).toEqual([50]);
    expect(charts.sensors!.airQuality).toBeUndefined();
  });

  it("adds sensor temperatures to the temperature chart, in the instance unit", () => {
    const both = buildNodeCharts(tele([{ t: 0, readings: 1, temperatureC: 10, sensors: [bme] }]), colors, labels, "f");
    expect(names(both.temperature)).toEqual(["Temperature (°C)", "Channel 2"]);
    expect(values(both.temperature, 0)).toEqual([50]);
    expect(values(both.temperature, 1)[0]).toBeCloseTo(70.52, 2);
    const only = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [bme] }]), colors, labels, "c");
    expect(names(only.temperature)).toEqual(["Channel 2"]);
  });

  it("never draws anything about a position", () => {
    const charts = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [{ ...bme, lat: 45.1, lon: -74.2, altitude: 120 } as any] }]), colors, labels, "c");
    expect(Object.keys(charts.sensors!)).toEqual(["humidity", "pressure", "airQuality"]);
  });

  it("draws what it can from sensors that are not what the contract says", () => {
    const odd = [{ t: 0, readings: 1, sensors: {} }, { t: H, readings: 1, sensors: [null, { channel: 2, humidityPct: 41 }] }] as unknown as NodeTelemetry["points"];
    const charts = buildNodeCharts(tele(odd), colors, labels, "c");
    expect(values(charts.sensors!.humidity)).toEqual([null, 41]);
  });

  it("says how far an air quality sensor's calibration has got: one figure for the heading's chip, or on each line for several channels", () => {
    const iaq = (channel: number, iaqAccuracy: number | undefined) => ({ channel, iaq: 100, iaqAccuracy });
    const one = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [iaq(2, 0)] }, { t: H, readings: 1, sensors: [iaq(2, 1)] }, { t: 2 * H, readings: 1 }]), colors, labels, "c");
    expect(one.airQualityAccuracy).toBe(1);
    expect(names(one.sensors!.airQuality)).toEqual(["Channel 2"]);
    const two = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [iaq(2, 3), iaq(3, 2)] }]), colors, labels, "c");
    expect(two.airQualityAccuracy).toBeUndefined();
    expect(names(two.sensors!.airQuality)).toEqual(["Channel 2 · Calibrated (3/3)", "Channel 3 · Calibrating (2/3)"]);
    const unknown = buildNodeCharts(tele([{ t: 0, readings: 1, sensors: [iaq(2, undefined)] }, { t: H, readings: 1, sensors: [{ channel: 2, iaq: 90, iaqAccuracy: 7 }] }]), colors, labels, "c");
    expect(unknown.airQualityAccuracy).toBeUndefined();
  });
});
