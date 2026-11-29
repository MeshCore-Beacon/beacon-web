import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NodeDetailPanel, type NodeView } from "../../../src/features/nodes/NodeDetailPanel";
import {
  getNode, getNodeObservations, getNodeNeighbors, getNodePoller, getServerInfo, getObserver, getObserverActivity, getObserverAdverts, getObserverTelemetry,
} from "../../../src/api/client";
import type { Node, NodePoller } from "../../../src/features/nodes/types";
import type { Observer } from "../../../src/features/observers/types";

vi.mock("../../../src/api/client", () => ({
  getNode: vi.fn(), getNodeObservations: vi.fn(), getNodeNeighbors: vi.fn(), getServerInfo: vi.fn(() => new Promise(() => {})),
  getNodeTelemetry: vi.fn(), getNodePolling: vi.fn(), getNodePoller: vi.fn(),
  getObserver: vi.fn(), getObserverTelemetry: vi.fn(), getObserverActivity: vi.fn(), getObserverAdverts: vi.fn(),
  isNotFound: (err: unknown) => (err as { status?: number } | null)?.status === 404,
}));
vi.mock("../../../src/features/stats/EChart", () => ({ EChart: () => <div data-testid="chart" /> }));

const node: Node = {
  id: "node-self", publicKey: "aabbccddeeff", nodeType: 2, nodeTypeName: "repeater", name: "Self Node", lat: null, lng: null,
  iatas: [], locationSource: null, lastAdvertAt: null, supportsMultibytePaths: false, supportsMultibyteTraces: false,
  minFirmwareVersion: null, firstSeen: 1, lastSeen: 2, metadata: null, observerId: "obs-1",
};
const observer = {
  id: "obs-1", displayName: "Roof Observer", iata: "YOW", status: "online", publicKey: "aabbccddeeff", brokers: [],
  firstSeen: 1, lastSeen: 2, observationCount: 10, batteryLevel: 4100, lastStatusAt: Date.now(),
} as unknown as Observer;

const poller: NodePoller = {
  claim: { receivedAt: Date.now() - 60_000, live: true, acceptsRequests: true, slots: { max: 8, used: 1, own: 1, requested: 0, free: 3 } },
  readings24h: 12,
  targets: [{
    nodeId: "node-far", publicKey: "5be1c07a".repeat(8), name: "Far Repeater", requested: false, role: "poller", rank: 0, state: "ok", misses: 0,
    lastAttempt: 1, lastOk: Date.now() - 60_000, claimedSnr: 9, evidenceSnr: 8, evidenceCount: 3, latestReadingAt: Date.now() - 60_000,
  }],
};
const pollingOn = () => vi.mocked(getServerInfo).mockResolvedValue({ features: { polling: true } } as never);

function mount(props: { view?: NodeView; onViewChange?: (v: NodeView) => void; onViewNode?: (id: string) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenObserverDashboard = vi.fn();
  const onViewObserver = vi.fn();
  const result = render(
    <QueryClientProvider client={client}>
      <NodeDetailPanel nodeId="node-self" onClose={vi.fn()} onViewObserver={onViewObserver} onOpenObserverDashboard={onOpenObserverDashboard} {...props} />
    </QueryClientProvider>,
  );
  return { ...result, client, onOpenObserverDashboard, onViewObserver };
}
// /info has answered and the panel has rendered with it, so "no Poller button" means it was decided.
const infoSettled = async (client: QueryClient) => {
  await waitFor(() => expect(client.getQueryState(["server-info"])?.status).toBe("success"));
  await act(async () => {});
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getServerInfo).mockReturnValue(new Promise(() => {}));
  vi.mocked(getNodePoller).mockResolvedValue(poller);
  vi.mocked(getNode).mockResolvedValue(node);
  vi.mocked(getNodeObservations).mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
  vi.mocked(getNodeNeighbors).mockResolvedValue([]);
  vi.mocked(getObserver).mockResolvedValue(observer);
  vi.mocked(getObserverTelemetry).mockResolvedValue({ range: "168h", interval: "6h", points: [{ t: 1_700_000_000_000, batteryMv: 4100, noiseFloorDb: -110 }] } as never);
  vi.mocked(getObserverActivity).mockResolvedValue(undefined as never);
  vi.mocked(getObserverAdverts).mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
});

const toggle = () => screen.getByRole("group", { name: "Node or observer view" });

describe("NodeDetailPanel Node | Observer switch", () => {
  it("is absent for a node that is not an observer", async () => {
    vi.mocked(getNode).mockResolvedValue({ ...node, observerId: undefined });
    mount();
    await screen.findByText("Self Node");
    expect(screen.queryByRole("group", { name: "Node or observer view" })).not.toBeInTheDocument();
  });

  it("starts on Node and fetches no observer data until the Observer view opens", async () => {
    const { onOpenObserverDashboard } = mount();
    await screen.findByText("Self Node");
    expect(screen.getByRole("button", { name: "Node", pressed: true })).toBeInTheDocument();
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(getObserver).not.toHaveBeenCalled();
    expect(getObserverTelemetry).not.toHaveBeenCalled();
    expect(getObserverAdverts).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Observer" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Roof Observer" })).toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    expect(getObserver).toHaveBeenCalledWith("obs-1");
    // battery and noise drawn; this observer reports no airtime
    await waitFor(() => expect(screen.getAllByTestId("chart")).toHaveLength(2));
    expect(screen.getByText("Airtime TX / RX")).toBeInTheDocument();
    expect(getObserverAdverts).toHaveBeenCalledWith("obs-1", { limit: 50 });
    expect(screen.getByText("Adverts heard")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open dashboard" }));
    expect(onOpenObserverDashboard).toHaveBeenCalledWith("obs-1");
  });

  it("shows no Telemetry section in the Node view of an observer", async () => {
    mount();
    await screen.findByText("Self Node");
    expect(screen.queryByText("Telemetry")).not.toBeInTheDocument();
  });

  it("is controlled when the host passes the view", async () => {
    const onViewChange = vi.fn();
    const { rerender } = mount({ view: "node", onViewChange });
    fireEvent.click(await screen.findByRole("button", { name: "Observer" }));
    expect(onViewChange).toHaveBeenCalledWith("observer");
    expect(screen.getByRole("button", { name: "Node", pressed: true })).toBeInTheDocument();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["node", "node-self"], node);
    rerender(
      <QueryClientProvider client={client}>
        <NodeDetailPanel nodeId="node-self" onClose={vi.fn()} onViewObserver={vi.fn()} view="observer" onViewChange={onViewChange} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { level: 2, name: "Roof Observer" })).toBeInTheDocument();
  });

  it("opens on the Observer view when asked, and falls back to Node for a node with no observer", async () => {
    vi.mocked(getNode).mockResolvedValue({ ...node, observerId: undefined });
    mount({ view: "observer" });
    await screen.findByText("Self Node");
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(getObserver).not.toHaveBeenCalled();
  });
});

describe("NodeDetailPanel Poller view", () => {
  const pollerNode = { ...node, isPoller: true };

  it("offers Poller for a poller when polling is on, and shows its repeaters", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    const onViewNode = vi.fn();
    mount({ onViewNode });
    fireEvent.click(await screen.findByRole("button", { name: "Poller" }));
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    expect(vi.mocked(getNodePoller).mock.calls[0]?.[0]).toBe("node-self");
    fireEvent.click(screen.getByText("Far Repeater"));
    expect(onViewNode).toHaveBeenCalledWith("node-far");
  });

  it("is not offered to an observer that is not a poller", async () => {
    pollingOn();
    const { client } = mount();
    await screen.findByText("Self Node");
    await infoSettled(client);
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
    expect(getNodePoller).not.toHaveBeenCalled();
  });

  it("falls back to Node when a Poller view is asked of an observer the poller read does not call foreign", async () => {
    pollingOn();
    vi.mocked(getNodePoller).mockResolvedValue({ claim: null, readings24h: 0, targets: [] });
    const { client } = mount({ view: "poller" });
    await screen.findByText("Self Node");
    await infoSettled(client);
    await waitFor(() => expect(getNodePoller).toHaveBeenCalled());
    expect(await screen.findByText("Details")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
  });

  it("opens the Poller view of a foreign observer, with its tags and no request seats", async () => {
    pollingOn();
    vi.mocked(getNodePoller).mockResolvedValue({
      ...poller,
      claim: { ...poller.claim!, acceptsRequests: false, signed: true, foreign: true, pollHost: "other.example.org", slots: { max: 8, used: 1, own: 1, requested: 0, free: 0 } },
      targets: poller.targets.map((target) => ({ ...target, role: "unassigned" as const, rank: null })),
      foreignReadings24h: 12,
    });
    mount({ view: "poller" });
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Poller", pressed: true })).toBeInTheDocument();
    expect(screen.getByText("Signed")).toBeInTheDocument();
    // The header chip names it foreign; the slots section does not say it again.
    expect(document.querySelector("[data-claim-tags] [data-chip=foreign-observer]")).toBeNull();
    expect(screen.getByText("follows other.example.org")).toBeInTheDocument();
    expect(screen.queryByText("Not assigned")).not.toBeInTheDocument();
    expect(screen.queryByText("Requests")).not.toBeInTheDocument();
    expect(document.querySelector("[data-seat]")).toBeNull();
  });

  it("offers Poller for a local poller and lists the repeaters its readings name", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue({ ...pollerNode, isLocalPoller: true });
    vi.mocked(getNodePoller).mockResolvedValue({
      claim: null, readings24h: 5, foreignReadings24h: 5,
      targets: poller.targets.map((target) => ({ ...target, role: "unassigned" as const, rank: null, state: "", lastAttempt: null, lastOk: null, claimedSnr: null, evidenceSnr: null, evidenceCount: 0 })),
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Poller" }));
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
    expect(screen.getByText("Local mode. This observer reports no claim, so slots and login state are not known.")).toBeInTheDocument();
    expect(document.querySelector("[data-claim-tags] [data-chip=local-observer]")).toHaveTextContent("Local");
    expect(document.querySelector("[data-seat]")).toBeNull();
  });

  it("shows the reading count of an observer that sends readings without a claim, as an older server answers", async () => {
    pollingOn();
    vi.mocked(getNodePoller).mockResolvedValue({ claim: null, readings24h: 5, foreignReadings24h: 5, targets: [] });
    mount({ view: "poller" });
    expect(await screen.findByText("It sends readings without a polling claim, so there are no repeaters to list.")).toBeInTheDocument();
    expect(screen.getByText("Local")).toBeInTheDocument();
    expect(screen.queryByText("Foreign")).not.toBeInTheDocument();
    expect(screen.queryByText("Signed")).not.toBeInTheDocument();
    expect(screen.queryByText("This radio has no polling claim.")).not.toBeInTheDocument();
  });

  it("is not offered while polling is off", async () => {
    vi.mocked(getServerInfo).mockResolvedValue({ features: { polling: false } } as never);
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    const { client } = mount({ view: "poller" });
    await screen.findByText("Self Node");
    await infoSettled(client);
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(getNodePoller).not.toHaveBeenCalled();
  });

  it("opens on the Poller view when asked", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    mount({ view: "poller" });
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Poller", pressed: true })).toBeInTheDocument();
  });

  it("offers Poller only once the read has answered, so it never flashes on a server without the route", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    let answer!: (value: NodePoller) => void;
    vi.mocked(getNodePoller).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { client } = mount();
    await screen.findByText("Self Node");
    await infoSettled(client);
    await waitFor(() => expect(getNodePoller).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Observer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
    await act(async () => { answer(poller); });
    expect(await screen.findByRole("button", { name: "Poller", pressed: false })).toBeInTheDocument();
  });

  it("never offers Poller when the read comes back 404", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    let refuse!: (reason: unknown) => void;
    vi.mocked(getNodePoller).mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
    const { client } = mount();
    await screen.findByText("Self Node");
    await infoSettled(client);
    await waitFor(() => expect(getNodePoller).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
    await act(async () => { refuse({ status: 404 }); });
    await waitFor(() => expect(client.getQueryState(["node-poller", "node-self"])?.status).toBe("success"));
    expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument();
  });

  it("holds a requested Poller view while the read is still out", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    let answer!: (value: NodePoller) => void;
    vi.mocked(getNodePoller).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    mount({ view: "poller" });
    expect(await screen.findByRole("button", { name: "Poller", pressed: true })).toBeInTheDocument();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    await act(async () => { answer(poller); });
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
  });

  it("keeps a requested Poller view on a failed read and shows the error with a retry", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    vi.mocked(getNodePoller).mockRejectedValue({ status: 500 });
    mount({ view: "poller" });
    expect(await screen.findByText("Could not load the poller.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Poller", pressed: true })).toBeInTheDocument();
    vi.mocked(getNodePoller).mockResolvedValue(poller);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Far Repeater")).toBeInTheDocument();
  });

  it("drops the option and shows the node view when the server has no poller route", async () => {
    pollingOn();
    vi.mocked(getNode).mockResolvedValue(pollerNode);
    vi.mocked(getNodePoller).mockRejectedValue({ status: 404 });
    mount({ view: "poller" });
    expect(await screen.findByText("Details")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Poller" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Node", pressed: true })).toBeInTheDocument();
  });
});
