import type { ObserverBroker } from "./types";

// A broker not heard from for this long counts as gone.
export const BROKER_GONE_MS = 24 * 60 * 60 * 1000;

export type BrokerHealth = "gone" | "stripped" | "ok";

// Gone wins over stripped: a silent broker delivers nothing, with or without signal data.
export function brokerHealth(broker: ObserverBroker, now: number): BrokerHealth {
  if (now - broker.lastSeenAt > BROKER_GONE_MS) return "gone";
  return broker.stripsSignal === true ? "stripped" : "ok";
}

// True when packets arrived in the last day and every broker that delivered them strips SNR and RSSI.
// Goes by lastPacketAt (0 = never), as the server does: a broker that only sends status delivers no signal data.
export function noBrokerSendsSignal(brokers: ObserverBroker[] | undefined, now: number): boolean {
  const delivering = (brokers ?? []).filter((b) => b.lastPacketAt > 0 && now - b.lastPacketAt <= BROKER_GONE_MS);
  return delivering.length > 0 && delivering.every((b) => b.stripsSignal === true);
}
