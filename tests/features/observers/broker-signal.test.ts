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
  it("is false without brokers, or when all are gone", () => {
    expect(noBrokerSendsSignal(undefined, now)).toBe(false);
    expect(noBrokerSendsSignal([], now)).toBe(false);
    expect(noBrokerSendsSignal([broker("broker-a", 25 * HOUR, true)], now)).toBe(false);
  });
  it("is true when every heard broker strips", () => {
    expect(noBrokerSendsSignal([broker("broker-a", HOUR, true), broker("broker-b", 2 * HOUR, true)], now)).toBe(true);
  });
  it("ignores gone brokers", () => {
    expect(noBrokerSendsSignal([broker("broker-a", HOUR, true), broker("broker-b", 25 * HOUR)], now)).toBe(true);
  });
  it("is false when one heard broker keeps its signal data", () => {
    expect(noBrokerSendsSignal([broker("broker-a", HOUR, true), broker("broker-b", HOUR)], now)).toBe(false);
  });
});
