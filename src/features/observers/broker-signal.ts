import type { ObserverBroker } from "./types";

// A broker not heard from for this long counts as gone.
export const BROKER_GONE_MS = 24 * 60 * 60 * 1000;

export type BrokerHealth = "gone" | "stripped" | "ok";

// Gone wins over stripped: a silent broker delivers nothing, with or without signal data.
export function brokerHealth(broker: ObserverBroker, now: number): BrokerHealth {
  if (now - broker.lastSeenAt > BROKER_GONE_MS) return "gone";
  return broker.stripsSignal === true ? "stripped" : "ok";
}

// True when brokers are still heard and every one of them strips SNR and RSSI.
export function noBrokerSendsSignal(brokers: ObserverBroker[] | undefined, now: number): boolean {
  const heard = (brokers ?? []).filter((b) => brokerHealth(b, now) !== "gone");
  return heard.length > 0 && heard.every((b) => brokerHealth(b, now) === "stripped");
}
