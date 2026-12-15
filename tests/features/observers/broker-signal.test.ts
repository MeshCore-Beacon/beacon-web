import { describe, expect, it } from "vitest";
import { brokerHealth, noBrokerSendsSignal } from "../../../src/features/observers/broker-signal";

const now = 1_800_000_000_000;
const HOUR = 3_600_000;
const broker = (name: string, ageMs: number, stripsSignal?: boolean) => ({ name, lastSeenAt: now - ageMs, lastPacketAt: now - ageMs, stripsSignal });

describe("brokerHealth", () => {
  it("is ok for a heard broker, whatever its age under a day", () => {
    expect(brokerHealth(broker("broker-a", 60_000), now)).toBe("ok");
    expect(brokerHealth(broker("broker-a", 24 * HOUR), now)).toBe("ok");
    expect(brokerHealth(broker("broker-a", HOUR, false), now)).toBe("ok");
  });
  it("is stripped for a heard broker that strips signal data", () => {
    expect(brokerHealth(broker("broker-a", HOUR, true), now)).toBe("stripped");
  });
  it("is gone past a day, stripping or not", () => {
    expect(brokerHealth(broker("broker-a", 24 * HOUR + 1), now)).toBe("gone");
    expect(brokerHealth(broker("broker-a", 48 * HOUR, true), now)).toBe("gone");
  });
});

describe("noBrokerSendsSignal", () => {
  // seen and delivered ages differ: a broker can send status without delivering packets
  const feed = (name: string, packetAgeMs: number | null, stripsSignal?: boolean, seenAgeMs = 60_000) =>
    ({ name, lastSeenAt: now - seenAgeMs, lastPacketAt: packetAgeMs == null ? 0 : now - packetAgeMs, stripsSignal });

  it("is false without brokers, or when none delivered a packet in the last day", () => {
    expect(noBrokerSendsSignal(undefined, now)).toBe(false);
    expect(noBrokerSendsSignal([], now)).toBe(false);
    expect(noBrokerSendsSignal([feed("broker-a", 25 * HOUR, true)], now)).toBe(false);
    expect(noBrokerSendsSignal([feed("broker-a", null, true)], now)).toBe(false);
  });
  it("is true when every delivering broker strips", () => {
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true), feed("broker-b", 24 * HOUR, true)], now)).toBe(true);
  });
  it("ignores a broker that is seen but delivers no packets", () => {
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true), feed("broker-b", null)], now)).toBe(true);
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true), feed("broker-b", 25 * HOUR)], now)).toBe(true);
  });
  it("goes by packets, not by when the broker was last seen", () => {
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true, 48 * HOUR)], now)).toBe(true);
  });
  it("is false when one delivering broker keeps its signal data", () => {
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true), feed("broker-b", HOUR)], now)).toBe(false);
    expect(noBrokerSendsSignal([feed("broker-a", HOUR, true), feed("broker-b", HOUR, false)], now)).toBe(false);
  });
});
