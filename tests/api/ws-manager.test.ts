import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WsManager } from "../../src/api/ws-manager";
import { WS_RECONNECT_GRACE_MS, WS_STABLE_MS } from "../../src/lib/constants";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static OPEN = 1;
  static CLOSED = 3;
  static CONNECTING = 0;
  static CLOSING = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }

  simulateOpen() {
    this.readyState = 1;
    this.onopen?.();
  }

  simulateMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  simulateClose(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

beforeEach(() => {
  MockWebSocket.instances = [];
  vi.stubGlobal("WebSocket", MockWebSocket);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WsManager", () => {
  it("connects and sends subscribe on hello", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    expect(ws.sent).toHaveLength(1);
    const sub = JSON.parse(ws.sent[0]!);
    expect(sub.type).toBe("subscribe");
    expect(sub.scope.iatas).toEqual(["YOW"]);
  });

  it("exposes connected status after hello", () => {
    const mgr = new WsManager("ws://test/ws");
    expect(mgr.getStatus()).toBe("disconnected");

    mgr.connect({ iatas: ["YOW"] });
    expect(mgr.getStatus()).toBe("connecting");

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    expect(mgr.getStatus()).toBe("connected");
  });

  it("calls packet handler on packetObservation event", () => {
    const handler = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onPacketObservation(handler);
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws.simulateMessage({
      v: 1,
      type: "event",
      event: "packetObservation",
      data: { packetHash: "abc123", packet: {}, observation: {} },
    });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0]![0].packetHash).toBe("abc123");
  });

  it("reconnects with jittered backoff on unexpected close", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws.simulateClose(1006);

    expect(mgr.getStatus()).toBe("connecting");
    expect(MockWebSocket.instances).toHaveLength(1);

    vi.advanceTimersByTime(1500);
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it("resubscribes on reconnect", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws1.simulateClose(1006);

    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 456, connectionId: "def" });

    const sub = JSON.parse(ws2.sent[0]!);
    expect(sub.type).toBe("subscribe");
    expect(sub.scope.iatas).toEqual(["YOW"]);
  });

  it("keeps the filter a caller resolved before the socket existed", () => {
    // Child effects run before their parent's: RegionWatcher resolves the selected region first and
    // App opens the socket second. connect() must not replace that filter with its own hold value,
    // or the connection reports live while subscribing to no region at all.
    const mgr = new WsManager("ws://test/ws");
    mgr.updateSubscription({ iatas: ["CVG", "DAY"] });
    mgr.connect();

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    const sub = JSON.parse(ws.sent[0]!);
    expect(sub.type).toBe("subscribe");
    expect(sub.scope.iatas).toEqual(["CVG", "DAY"]);
  });

  it("subscribes to every region when connect() takes no filter", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect();

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    expect(ws.sent).toEqual([]); // nothing to send until a filter arrives

    mgr.updateSubscription({ iatas: undefined });

    const sub = JSON.parse(ws.sent.at(-1)!);
    expect(sub.type).toBe("subscribe");
    expect(sub.scope.iatas).toBeUndefined();
  });

  it("sends a configure frame when resolvePath is enabled while connected", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    mgr.setResolvePath(true);

    const configure = JSON.parse(ws.sent.at(-1)!);
    expect(configure.type).toBe("configure");
    expect(configure.resolvePath).toBe(true);
  });

  it("re-sends the resolvePath configure after a reconnect", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    mgr.setResolvePath(true);
    ws1.simulateClose(1006);

    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 456, connectionId: "def" });

    const frames = ws2.sent.map((s) => JSON.parse(s));
    expect(frames.some((f) => f.type === "configure" && f.resolvePath === true)).toBe(true);
  });

  it("handles a configured reply without throwing", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    expect(() =>
      ws.simulateMessage({ v: 1, type: "configured", id: "cfg-1", resolvePath: true }),
    ).not.toThrow();
  });

  it("drops the subscription without resubscribing for a region with no IATAs", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws.simulateMessage({ v: 1, type: "subscribed", id: "sub-1", subscriptionId: "s-1" });

    mgr.updateSubscription({ iatas: [] });

    const types = ws.sent.slice(1).map((m) => JSON.parse(m).type);
    expect(types).toEqual(["unsubscribe"]);
  });

  it("updates subscription without reconnecting", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws.simulateMessage({ v: 1, type: "subscribed", id: "sub-1", subscriptionId: "s-1" });

    mgr.updateSubscription({ iatas: ["SEA"] });

    expect(MockWebSocket.instances).toHaveLength(1);
    const unsub = JSON.parse(ws.sent[1]!);
    expect(unsub.type).toBe("unsubscribe");
    const newSub = JSON.parse(ws.sent[2]!);
    expect(newSub.scope.iatas).toEqual(["SEA"]);
  });

  it("fires status listeners on state changes", () => {
    const listener = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onStatusChange(listener);
    mgr.connect({ iatas: ["YOW"] });

    expect(listener).toHaveBeenCalledWith("connecting");

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    expect(listener).toHaveBeenCalledWith("connected");
  });

  it("calls lagged handler on lagged message", () => {
    const handler = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onLagged(handler);
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });
    ws.simulateMessage({ v: 1, type: "lagged", droppedCount: 47, since: 100, lastObservationId: 12340 });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler.mock.calls[0]![0].droppedCount).toBe(47);
  });

  it("refreshes the last-event timestamp on lagged and pong messages", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 123, connectionId: "abc" });

    const baseline = mgr.getLastEventTimestamp();

    // a lag notice is still server traffic and should reset the stale timer
    vi.advanceTimersByTime(5000);
    ws.simulateMessage({ v: 1, type: "lagged", droppedCount: 1, since: 0, lastObservationId: 0 });
    const afterLagged = mgr.getLastEventTimestamp();
    expect(afterLagged).toBeGreaterThan(baseline);

    // so should a heartbeat pong
    vi.advanceTimersByTime(5000);
    ws.simulateMessage({ v: 1, type: "pong", id: "p-1" });
    expect(mgr.getLastEventTimestamp()).toBeGreaterThan(afterLagged);
  });

  it("dispatches channelMessage events to handlers", () => {
    const mgr = new WsManager("ws://test/ws");
    const handler = vi.fn();
    mgr.onChannelMessage(handler);

    mgr.connect({ events: ["channelMessage"] });
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });

    const msgData = {
      id: 1,
      packetHash: "abc123",
      channelHash: "f3",
      senderName: "TestNode",
      content: "hello mesh",
      sentAt: 1779804000000, // epoch ms (2026-05-26T14:00:00Z)
    };

    ws.simulateMessage({ v: 1, type: "event", event: "channelMessage", data: msgData });
    expect(handler).toHaveBeenCalledWith(msgData);
  });

  it("unsubscribes a superseded subscription when its late ack arrives", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: undefined }); // "all"

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    // region resolves before the first subscribe is acked — the real-world firehose repro
    mgr.updateSubscription({ iatas: ["YOW"] });

    const sent = () => ws.sent.map((s) => JSON.parse(s));
    const [firstSub, secondSub] = sent().filter((m) => m.type === "subscribe");
    expect(firstSub).toBeTruthy();
    expect(secondSub.scope.iatas).toEqual(["YOW"]);

    // late ack for the superseded "all" subscribe must be unsubscribed immediately
    ws.simulateMessage({ v: 1, type: "subscribed", id: firstSub.id, subscriptionId: "s-all" });
    const unsubs = sent().filter((m) => m.type === "unsubscribe");
    expect(unsubs).toHaveLength(1);
    expect(unsubs[0].subscriptionId).toBe("s-all");

    // the current subscribe's ack is kept, and a later update unsubscribes it
    ws.simulateMessage({ v: 1, type: "subscribed", id: secondSub.id, subscriptionId: "s-yow" });
    mgr.updateSubscription({ iatas: ["YYZ"] });
    const unsubs2 = sent().filter((m) => m.type === "unsubscribe");
    expect(unsubs2).toHaveLength(2);
    expect(unsubs2[1].subscriptionId).toBe("s-yow");
  });

  it("drops a pending subscribe's late ack after switching to a region with no IATAs", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });

    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    mgr.updateSubscription({ iatas: [] });

    const sent = () => ws.sent.map((s) => JSON.parse(s));
    const [sub] = sent().filter((m) => m.type === "subscribe");
    ws.simulateMessage({ v: 1, type: "subscribed", id: sub.id, subscriptionId: "s-yow" });

    const unsubs = sent().filter((m) => m.type === "unsubscribe");
    expect(unsubs).toHaveLength(1);
    expect(unsubs[0].subscriptionId).toBe("s-yow");
  });

  it("ignores close events from a torn-down socket (no reconnect treadmill)", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;

    mgr.disconnect();
    mgr.connect({ iatas: ["YOW"] }); // StrictMode-style connect/disconnect/connect
    expect(MockWebSocket.instances).toHaveLength(2);

    // a late close from the dead socket must not spawn a parallel reconnect loop
    ws1.simulateClose(1006);
    vi.advanceTimersByTime(60_000);
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it("does not double the ping interval on a second hello", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 2, connectionId: "c1" });

    ws.sent = [];
    vi.advanceTimersByTime(30_000);
    expect(ws.sent.map((s) => JSON.parse(s)).filter((m) => m.type === "ping")).toHaveLength(1);
  });

  it("forces a reconnect when pongs stop coming (half-open link)", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });

    // pings go out but nothing ever comes back
    vi.advanceTimersByTime(120_000);
    expect(MockWebSocket.instances.length).toBeGreaterThan(1);
  });

  it("pings a fresh connection after a long outage instead of dropping it", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });

    // the socket dies and stays down for longer than the liveness window
    ws1.simulateClose(1006);
    vi.setSystemTime(Date.now() + 120_000);
    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 2, connectionId: "c2" });

    ws2.sent = [];
    vi.advanceTimersByTime(30_000);
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(ws2.sent.map((s) => JSON.parse(s)).filter((m) => m.type === "ping")).toHaveLength(1);
  });

  it("still reports the pre-outage time as the lag start after a reconnect", () => {
    const handler = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onLagged(handler);
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    ws1.simulateMessage({ v: 1, type: "pong", id: "p" });
    const lastHeard = Date.now();

    ws1.simulateClose(1006);
    vi.setSystemTime(Date.now() + 120_000);
    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 2, connectionId: "c2" });

    expect(handler.mock.calls[0]![0].since).toBe(lastHeard);
  });

  it("clears the stale subscriptionId across reconnects", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    const sub1 = JSON.parse(ws1.sent[0]!);
    ws1.simulateMessage({ v: 1, type: "subscribed", id: sub1.id, subscriptionId: "s-old" });

    ws1.simulateClose(1006);
    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 2, connectionId: "c2" });

    mgr.updateSubscription({ iatas: ["YYZ"] });
    const unsubs = ws2.sent.map((s) => JSON.parse(s)).filter((m) => m.type === "unsubscribe");
    expect(unsubs.map((u) => u.subscriptionId)).not.toContain("s-old");
  });

  it("signals lagged handlers after a reconnect so views can heal the gap", () => {
    const handler = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onLagged(handler);
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    expect(handler).not.toHaveBeenCalled(); // first connect is not a gap

    ws1.simulateClose(1006);
    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage({ v: 1, type: "hello", serverTime: 2, connectionId: "c2" });

    expect(handler).toHaveBeenCalledOnce();
  });

  it("unsubscribes channelMessage handler on cleanup", () => {
    const mgr = new WsManager("ws://test/ws");
    const handler = vi.fn();
    const unsub = mgr.onChannelMessage(handler);
    unsub();

    mgr.connect({ events: ["channelMessage"] });
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ v: 1, type: "hello", serverTime: 1, connectionId: "c1" });
    ws.simulateMessage({
      v: 1,
      type: "event",
      event: "channelMessage",
      data: { id: 1, packetHash: "x", channelHash: "f3", senderName: "N", content: "hi", sentAt: 1779804000000 },
    });

    expect(handler).not.toHaveBeenCalled();
  });
});

describe("WsManager reconnect backoff", () => {
  // Math.random = 0.5 zeroes the jitter so delays are exact
  function connectOnce() {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    return mgr;
  }

  it("keeps escalating when the server accepts then closes at once (no 1 s treadmill)", () => {
    connectOnce();
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateClose(1006);
    vi.advanceTimersByTime(1000);
    expect(MockWebSocket.instances).toHaveLength(2);

    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateClose(1006);
    vi.advanceTimersByTime(1999);
    expect(MockWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(3);

    const ws3 = MockWebSocket.instances[2]!;
    ws3.simulateOpen();
    ws3.simulateClose(1006);
    vi.advanceTimersByTime(3999);
    expect(MockWebSocket.instances).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(4);
  });

  it("resets the backoff after a link that held for WS_STABLE_MS", () => {
    connectOnce();
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateClose(1006);
    vi.advanceTimersByTime(1000);

    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    vi.advanceTimersByTime(10_000);
    ws2.simulateClose(1006);
    vi.advanceTimersByTime(1000);
    expect(MockWebSocket.instances).toHaveLength(3);
  });

  it("jumps to and stays at the max backoff on a 1013 shed close", () => {
    connectOnce();
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateClose(1013);
    vi.advanceTimersByTime(29_999);
    expect(MockWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(2);

    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateClose(1006);
    vi.advanceTimersByTime(29_999);
    expect(MockWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(3);
  });
});

describe("WsManager pause and resume", () => {
  const hello = { v: 1, type: "hello", serverTime: 1, connectionId: "c" };

  it("closes the socket on pause and stays closed", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage(hello);
    mgr.pause();
    expect(ws.readyState).toBe(MockWebSocket.CLOSED);
    expect(mgr.getStatus()).toBe("disconnected");
    vi.advanceTimersByTime(120_000);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it("cancels a pending reconnect", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    MockWebSocket.instances[0]!.simulateClose(1006);
    mgr.pause();
    vi.advanceTimersByTime(120_000);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it("reconnects at once on resume and signals lagged so views backfill", () => {
    const handler = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.onLagged(handler);
    mgr.connect({ iatas: ["YOW"] });
    const ws1 = MockWebSocket.instances[0]!;
    ws1.simulateOpen();
    ws1.simulateMessage(hello);
    mgr.pause();
    mgr.updateSubscription({ iatas: ["YUL"] });

    expect(mgr.resume()).toBe(true);
    expect(MockWebSocket.instances).toHaveLength(2);
    const ws2 = MockWebSocket.instances[1]!;
    ws2.simulateOpen();
    ws2.simulateMessage(hello);
    expect(JSON.parse(ws2.sent[0]!).scope.iatas).toEqual(["YUL"]);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("does nothing on resume without a pause, or on pause before connect", () => {
    const idle = new WsManager("ws://test/ws");
    idle.pause();
    expect(idle.resume()).toBe(false);
    expect(MockWebSocket.instances).toHaveLength(0);

    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    expect(mgr.resume()).toBe(false);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it("forgets a pause on disconnect", () => {
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    mgr.pause();
    mgr.disconnect();
    expect(mgr.resume()).toBe(false);
  });
});

describe("WsManager reconnect grace", () => {
  const hello = { v: 1, type: "hello", serverTime: 1, connectionId: "c" };

  // A link that has held long enough to count as healthy, with its status changes recorded.
  function healthyLink() {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const statuses: string[] = [];
    const mgr = new WsManager("ws://test/ws");
    mgr.onStatusChange((s) => statuses.push(s));
    mgr.connect({ iatas: ["YOW"] });
    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage(hello);
    vi.advanceTimersByTime(WS_STABLE_MS);
    statuses.length = 0;
    return { mgr, ws, statuses };
  }

  it("hides a quick reconnect after a healthy link drops", () => {
    const { mgr, ws, statuses } = healthyLink();
    ws.simulateClose(1006);
    expect(mgr.getStatus()).toBe("connected");
    vi.advanceTimersByTime(1000);
    const next = MockWebSocket.instances[1]!;
    next.simulateOpen();
    next.simulateMessage(hello);
    vi.advanceTimersByTime(WS_RECONNECT_GRACE_MS);
    expect(statuses).toEqual([]);
    expect(mgr.getStatus()).toBe("connected");
  });

  it("shows the reconnect once it outlasts the grace, as its latest state", () => {
    const { mgr, ws, statuses } = healthyLink();
    ws.simulateClose(1006);
    vi.advanceTimersByTime(1000);
    MockWebSocket.instances[1]!.onerror?.();
    expect(mgr.getStatus()).toBe("connected");
    vi.advanceTimersByTime(WS_RECONNECT_GRACE_MS - 1000);
    expect(statuses).toEqual(["error"]);
  });

  it("shows a drop at once when the link was not yet healthy", () => {
    const listener = vi.fn();
    const mgr = new WsManager("ws://test/ws");
    mgr.connect({ iatas: ["YOW"] });
    const ws = MockWebSocket.instances[0]!;
    ws.simulateOpen();
    ws.simulateMessage(hello);
    mgr.onStatusChange(listener);
    ws.simulateClose(1006);
    expect(listener).toHaveBeenCalledWith("connecting");
  });

  it("reports a disconnect during the grace straight away", () => {
    const { mgr, ws } = healthyLink();
    ws.simulateClose(1006);
    mgr.disconnect();
    expect(mgr.getStatus()).toBe("disconnected");
    vi.advanceTimersByTime(WS_RECONNECT_GRACE_MS);
    expect(mgr.getStatus()).toBe("disconnected");
  });
});
