import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AtlasCard } from "../../../src/features/atlas/AtlasCard";
import * as api from "../../../src/api/client";
import { ApiError } from "../../../src/api/client";
import { noteRateLimited, noteRequestOk } from "../../../src/api/rate-limit";
import { ATLAS_REFRESH_MS } from "../../../src/features/atlas/useAtlas";
import { formatHex } from "../../../src/lib/formatters";
import type { Node } from "../../../src/features/nodes/types";
import type { Observer } from "../../../src/features/observers/types";
import type { PacketDetail } from "../../../src/types/api";
import i18n from "../../../src/i18n";

vi.mock("../../../src/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/api/client")>()),
  getNode: vi.fn(),
  getNodeActivity: vi.fn(),
  getNodesPage: vi.fn(),
  getPacketDetail: vi.fn(),
  getObserver: vi.fn(),
  getObserverActivity: vi.fn(),
  getObserverTelemetry: vi.fn(),
  getServerInfo: vi.fn(),
  getNodeTelemetry: vi.fn(),
  getNodePolling: vi.fn(),
  getNodePoller: vi.fn(),
}));

const pin = { kind: "node" as const, id: "11111111-1111-4111-8111-111111111111", publicKey: "ab".repeat(32), name: "Old name" };
const node = { ...pin, name: "Renamed repeater", nodeType: 2, nodeTypeName: "REPEATER", knownNeighborCount: 4, stale: false, lastSeen: Date.now(), iatas: [], lat: null, lng: null } as Node;
const report = { packetHash: "ef".repeat(32), heardAt: Date.now() - 1000 };
const nodeActivity = { windowStart: 0, windowEnd: 0, generatedAt: 0, range: "24h", summary: { observations: 1234, snrAvg: 0, rssiAvg: -106, hopAvg: 2 }, points: [{ t: Date.now() - 3_600_000, observations: 1234, snrAvg: 0, rssiAvg: -106, hopAvg: 2 }], latest: report };
const detail = { packetHash: report.packetHash, originPubkey: pin.publicKey, header: { payloadType: 4 }, observations: [
  { observerId: "observer-a", observerName: "Home listener", id: 1, heardAt: 1, iata: "YKF" },
  { observerId: "observer-a", observerName: "Home listener", id: 2, heardAt: 2, iata: "YKF" },
  { observerId: "observer-b", observerName: "Hill listener", id: 3, heardAt: 3, iata: "YKF" },
] } as unknown as PacketDetail;
const observerId = "33333333-3333-4333-8333-333333333333";
const observer = { id: observerId, status: "online", lastStatusAt: Date.now() - 60_000, iata: "YKF", observerType: "repeater", radioFreqMhz: 915, radioSf: 11, radioBwKhz: 250, publicKey: pin.publicKey, firstSeen: 1, lastSeen: 2, observationCount: 5, brokers: [], uptimeSeconds: 90_000 } as Observer;
const activity = { range: "24h", interval: "1h", radio: null, payloadTypes: [{ payloadType: 4, payloadTypeName: "ADVERT", count: 9 }, { payloadType: 5, payloadTypeName: "GRP_TXT", count: 3 }], points: [{ t: Date.now() - 3_600_000, observations: 12, snrAvg: 6.5, snrMin: null, rssiAvg: null, airtimeMs: null }] };
const telemetry = { range: "24h", interval: "1h", points: [
  { t: Date.now() - 2 * 3_600_000, batteryMv: 4100, noiseFloorDb: -115, airtimeTxSecs: 1000, airtimeRxSecs: 5000, uptimeSeconds: null, queueLength: null, receiveErrors: null },
  { t: Date.now() - 3_600_000, batteryMv: 4120, noiseFloorDb: -117, airtimeTxSecs: 1036, airtimeRxSecs: 5288, uptimeSeconds: null, queueLength: null, receiveErrors: null },
] };
const handlers = {
  onViewNode: vi.fn(),
  onViewObserver: vi.fn(),
  onAnalyzePacket: vi.fn(),
  onViewChange: vi.fn(),
  onRemove: vi.fn(),
  onResolved: vi.fn(),
  onUpgrade: vi.fn(),
  onTilesChange: vi.fn(),
  onTelemetryTilesChange: vi.fn(),
  onPinView: vi.fn(),
};
const info = (polling: boolean, atlasTelemetry = false) => ({ features: { polling, accounts: "off", telemetryRequests: false, alerts: false, atlasTelemetry } }) as never;
const LINE = "Battery and temperature, latest hourly average";
const polling = (extra: object = {}) => ({ polled: true, latestReadingAt: Date.now() - 12 * 60_000, poller: { observerId: "obs-1", name: "Ridge listener" }, standbys: [], ...extra }) as never;
let client: QueryClient;

function mount(overrides: Partial<Parameters<typeof AtlasCard>[0]> = {}) {
  return render(
    <QueryClientProvider client={client}>
      <AtlasCard pin={pin} range="24h" active view="analytics" home="analytics" handle={{}} editing={false} {...handlers} {...overrides} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.clearAllMocks();
  vi.mocked(api.getNode).mockResolvedValue(node);
  vi.mocked(api.getNodeActivity).mockResolvedValue(nodeActivity);
  vi.mocked(api.getPacketDetail).mockResolvedValue(detail);
  vi.mocked(api.getServerInfo).mockResolvedValue(info(false));
  vi.mocked(api.getNodePolling).mockResolvedValue(polling());
});
afterEach(() => client.clear());

describe("AtlasCard", () => {
  it("renders the Signal tab tiles for one node with its type and freshness badges", async () => {
    mount();
    expect(await screen.findByRole("button", { name: "Renamed repeater" })).toBeInTheDocument();
    expect(screen.getByText("Repeater")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Recent" })).toHaveClass("bg-green");
    expect(screen.getByText("Recent")).not.toBeVisible();
    expect(screen.getByText("Observations")).toBeInTheDocument();
    expect(screen.getByText("Mean SNR")).toBeInTheDocument();
    expect(await screen.findByText("0.0 dB")).toBeInTheDocument();
    expect(screen.getByText("1.2k")).toBeInTheDocument();
    expect(screen.getByText("-106.0 dBm")).toBeInTheDocument();
    expect(screen.getByText("Active hours")).toBeInTheDocument();
    expect(screen.getByText("1/24")).toBeInTheDocument();
    expect(screen.getByText("24h")).toBeInTheDocument();
    expect(screen.getByText("2.0 hops · 4 neighbors")).toBeInTheDocument();
    expect(api.getNodeActivity).toHaveBeenCalledWith(pin.id, "24h", expect.any(AbortSignal));
    expect(screen.queryByText(/battery|telemetry/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Renamed repeater" }));
    expect(handlers.onViewNode).toHaveBeenCalledWith(pin.id);
  });

  it("shows the stale badge and the server's type name even when the type is unknown", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, stale: true, nodeType: 9, nodeTypeName: "WEIRD" });
    mount();
    expect(await screen.findByRole("img", { name: "Stale" })).toHaveClass("bg-warn");
    expect(screen.getByText("WEIRD")).toBeInTheDocument();
    expect(screen.queryByText(/atlas\.roles/)).not.toBeInTheDocument();
  });

  it("reports a server ID that differs from the pin so the page can update it", async () => {
    const recovered = "22222222-2222-4222-8222-222222222222";
    vi.mocked(api.getNode).mockResolvedValue({ ...node, id: recovered });
    mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    expect(handlers.onResolved).toHaveBeenCalledWith(recovered, undefined);
  });

  it("leaves the pin alone when the server ID still matches", async () => {
    mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    expect(handlers.onResolved).not.toHaveBeenCalled();
  });

  it("keeps the header to one line: the name and badges, then icon buttons pinned to the top right", async () => {
    mount({ editing: true });
    await screen.findByRole("button", { name: "Renamed repeater" });
    const remove = screen.getByRole("button", { name: "Remove" });
    const actions = remove.closest("[data-card-actions]")!;
    expect(actions).toHaveClass("shrink-0", "self-start");
    expect(actions.parentElement).not.toHaveClass("flex-wrap");
    expect(within(actions as HTMLElement).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Open on this tab", "Drag to reorder, or use the arrow keys", "Remove"]);
    expect(remove).toHaveTextContent("");
    expect(remove).toHaveClass("text-text-muted", "hover:text-danger", "focus-visible:text-danger");
    expect(remove).not.toHaveClass("text-primary");
  });

  it("says what the freshness dot means on the name: as its description and as a tip on focus", async () => {
    mount();
    const name = await screen.findByRole("button", { name: "Renamed repeater" });
    expect(name).toHaveAccessibleDescription("Recent");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    act(() => name.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("Recent");
    act(() => name.blur());
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("names the card in its open button, for a node and for an observer", async () => {
    const first = mount();
    expect(await screen.findByRole("button", { name: "Open node Renamed repeater" })).toBeInTheDocument();
    first.unmount();
    vi.mocked(api.getObserver).mockResolvedValue({ ...observer, displayName: "Hill listener" } as Observer);
    mount({ pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer" });
    expect(await screen.findByRole("button", { name: "Open observer Hill listener" })).toBeInTheDocument();
  });

  it("stands the remove button clear of the drag handle", async () => {
    mount({ editing: true });
    const remove = await screen.findByRole("button", { name: "Remove" });
    expect(remove).toHaveClass("ml-3");
    expect(remove.closest("[data-card-actions]")!.lastElementChild).toContainElement(remove);
    expect(screen.getByRole("button", { name: "Drag to reorder, or use the arrow keys" })).not.toHaveClass("ml-3");
  });

  it("shows only Open outside edit mode: pin, drag and remove wait for it", async () => {
    mount();
    const open = await screen.findByRole("button", { name: "Open node Renamed repeater" });
    expect(within(open.closest("[data-card-actions]") as HTMLElement).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Open node Renamed repeater"]);
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("puts the view switch on its own full-width row under the header", async () => {
    mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    const picker = screen.getByRole("group", { name: "Card view" });
    expect(picker).toHaveClass("w-full");
    expect(picker.closest("[data-card-actions]")).toBeNull();
    const [open, closed] = within(picker).getAllByRole("button");
    expect(open!.parentElement).toHaveClass("flex-1");
    expect(closed!.parentElement).toHaveClass("w-11");
    expect(closed).toHaveAccessibleName("Heard by");
    expect(closed).toHaveTextContent("");
  });

  it("gives the Analytics view a one-line footer and lists every fact in the tip", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(node.lastSeen);
    try {
      mount();
      const footer = (await screen.findByText("Heard")).closest("[data-card-footer]") as HTMLElement;
      expect(footer).not.toHaveClass("flex-wrap");
      expect(within(footer).getByText("Heard")).toHaveClass("truncate");
      expect(within(footer).getByText("Heard").parentElement).toHaveTextContent(/^Heard · 0s ago$/);
      expect(within(footer).getByText("0s ago").parentElement).toHaveClass("shrink-0", "whitespace-pre");
      expect(await within(footer).findByText("2.0 hops · 4 neighbors")).toHaveClass("truncate");
      const tip = within(footer).getByText(/More information:/);
      expect(tip).toHaveTextContent(/Last seen \d{4}-\d{2}-\d{2}/);
      expect(tip).toHaveTextContent("Mean hops 2.0");
      expect(tip).toHaveTextContent("Neighbors (4)");
      expect(tip).toHaveTextContent("Stored observations of packets");
    } finally {
      clock.mockRestore();
    }
  });

  it("lights the Analytics dot only when the node was heard inside the window", async () => {
    const first = mount();
    const lit = (await screen.findByText("Heard")).closest("[data-card-footer]")!.querySelector("[data-fresh]")!;
    expect(lit).toHaveAttribute("data-fresh", "true");
    expect(lit).toHaveClass("bg-green");
    first.unmount();
    client.clear();
    vi.mocked(api.getNode).mockResolvedValue({ ...node, lastSeen: Date.now() - 30 * 3_600_000 });
    mount();
    const dim = (await screen.findByText("Heard")).closest("[data-card-footer]")!.querySelector("[data-fresh]")!;
    expect(dim).toHaveAttribute("data-fresh", "false");
    expect(dim).toHaveClass("bg-text-dim/30");
  });

  it("leaves the hops out of the Analytics footer when there are none", async () => {
    vi.mocked(api.getNodeActivity).mockResolvedValue({ ...nodeActivity, summary: { ...nodeActivity.summary, hopAvg: null } } as never);
    mount();
    expect(await screen.findByText("4 neighbors")).toBeInTheDocument();
    expect(screen.queryByText(/hops/)).not.toBeInTheDocument();
  });

  it("fills its grid row so neighbouring cards stay the same height whatever their titles wrap to", async () => {
    mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    const tiles = screen.getByText("Observations").closest(".grid")!;
    expect(tiles).toHaveClass("flex-1");
    expect(tiles.parentElement).toHaveClass("flex-1");
    expect(tiles.closest(".rounded-lg.border.p-3\\.5")).toHaveClass("flex", "h-full", "flex-col");
    expect(await screen.findByText("-106.0 dBm")).toHaveClass("text-xl");
  });

  it("labels an unnamed node by its ID prefix, dimmed, as the Nodes page does", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, name: "" });
    mount({ pin: { ...pin, name: "" } });
    const title = await screen.findByRole("button", { name: formatHex(pin.id) });
    expect(title).toHaveClass("italic");
  });

  it("says the node is gone instead of offering a retry when the server has no such key", async () => {
    vi.mocked(api.getNode).mockRejectedValue(new ApiError(404, "not_found", "missing"));
    vi.mocked(api.getNodesPage).mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    mount({ editing: true });
    expect(await screen.findByText("Node not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  it("renders dashes for an empty sample without NaN", async () => {
    vi.mocked(api.getNodeActivity).mockResolvedValue({ ...nodeActivity, summary: { observations: 0, snrAvg: null, rssiAvg: null, hopAvg: null }, points: [], latest: null });
    mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    expect(await screen.findByText("0")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("0/24")).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.getByText("24h")).toBeInTheDocument();
  });

  it("flips the body between the tiles and the heard-by list instead of growing the card", async () => {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 240 });
    const view = mount({ editing: true });
    await screen.findByRole("button", { name: "Renamed repeater" });
    expect(api.getPacketDetail).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Move/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag to reorder, or use the arrow keys" })).toBeInTheDocument();
    const picker = screen.getByRole("group", { name: "Card view" });
    expect(within(picker).getByRole("button", { name: "Analytics" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(picker).getByRole("button", { name: "Heard by" }));
    expect(handlers.onViewChange).toHaveBeenCalledWith("heard");
    view.rerender(
      <QueryClientProvider client={client}>
        <AtlasCard pin={pin} range="24h" active view="heard" home="analytics" handle={{}} editing {...handlers} />
      </QueryClientProvider>,
    );
    const summary = await screen.findByText(/2 observers heard the latest packet/);
    expect(summary).toHaveTextContent(/ago$/);
    expect(screen.getByRole("button", { name: "Heard by" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Mean SNR")).not.toBeInTheDocument();
    expect(summary.parentElement).toHaveStyle({ height: "240px" });
    expect(summary.nextElementSibling).toHaveClass("overflow-y-auto");
    expect(screen.getAllByRole("button", { name: "Home listener" })).toHaveLength(1);
    expect(screen.getAllByText("YKF")[0]).toHaveClass("bg-primary/6");
    fireEvent.click(screen.getByRole("button", { name: "Home listener" }));
    expect(handlers.onViewObserver).toHaveBeenCalledWith("observer-a");
    fireEvent.click(screen.getByRole("button", { name: "Open packet" }));
    expect(handlers.onAnalyzePacket).toHaveBeenCalledWith(report.packetHash);
    delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight;
  });

  it("hides observer links for a different origin identity and explains expired packets", async () => {
    vi.mocked(api.getPacketDetail).mockResolvedValue({ ...detail, originPubkey: "cd".repeat(32) });
    mount({ view: "heard" });
    expect(await screen.findByText("Packet details are unavailable or expired.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open packet" })).not.toBeInTheDocument();
  });

  it("says so when the window is marked partly unread and when it holds no packet", async () => {
    const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    vi.mocked(api.getNodeActivity).mockResolvedValue({ ...nodeActivity, rawFrom: hour - 3 * 3_600_000, latest: null });
    const view = mount();
    expect(await screen.findByText("Partial history")).toBeInTheDocument();
    view.unmount();
    mount({ view: "heard" });
    expect(await screen.findByText("No observations in this window.")).toBeInTheDocument();
    expect(api.getPacketDetail).not.toHaveBeenCalled();
  });

  it("explains when the server lacks node activity, in both node views, and leaves the tiles as dashes", async () => {
    vi.mocked(api.getNodeActivity).mockRejectedValue(new ApiError(404, "not_found", "no"));
    const view = mount();
    expect(await screen.findByText(/More information:.*does not provide node activity/)).toBeInTheDocument();
    expect(screen.queryByText(/ dBm?$/)).not.toBeInTheDocument();
    expect(screen.getByText("0/24")).toBeInTheDocument();
    view.unmount();
    mount({ view: "heard" });
    expect(await screen.findByText("This server does not provide node activity.")).toBeInTheDocument();
  });

  it("reports a failed activity load without hiding the node", async () => {
    vi.mocked(api.getNodeActivity).mockRejectedValue(new ApiError(500, "boom", "boom"));
    mount();
    expect(await screen.findByText("Failed to load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renamed repeater" })).toBeEnabled();
  });

  it("keeps an unavailable node removable and draggable", async () => {
    vi.mocked(api.getNode).mockRejectedValue(new Error("down"));
    mount({ editing: true, handle: { "data-grip": "yes" } as Record<string, string> });
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to load");
    expect(screen.getByRole("button", { name: "Drag to reorder, or use the arrow keys" })).toHaveAttribute("data-grip", "yes");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(handlers.onRemove).toHaveBeenCalled();
    expect(screen.queryByText("Mean SNR")).not.toBeInTheDocument();
  });

  it("offers the Observer view only when the node is also an observer, and tells the page the link", async () => {
    const first = mount();
    await screen.findByRole("button", { name: "Renamed repeater" });
    const picker = screen.getByRole("group", { name: "Card view" });
    expect(within(picker).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Analytics", "Heard by"]);
    expect(handlers.onResolved).not.toHaveBeenCalled();
    first.unmount();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    mount({ pin: { ...pin, id: "22222222-2222-4222-8222-222222222222" } });
    await waitFor(() => expect(handlers.onResolved).toHaveBeenCalledWith(node.id, observerId));
    expect(within(screen.getByRole("group", { name: "Card view" })).getAllByRole("button")).toHaveLength(3);
  });

  it("renders the Observer view tiles from activity and telemetry in the same frame", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getObserverActivity).mockResolvedValue(activity as never);
    vi.mocked(api.getObserverTelemetry).mockResolvedValue(telemetry as never);
    mount({ view: "observer" });
    expect(await screen.findByText("Airtime")).toBeInTheDocument();
    await screen.findByText("12");
    expect(screen.getByText("9.0%")).toBeInTheDocument();
    expect(screen.getByText("TX 1.0% · RX 8.0%")).toBeInTheDocument();
    expect(screen.getByText("Packet types")).toBeInTheDocument();
    expect(screen.getByText(/advert 75%/)).toBeInTheDocument();
    expect(screen.getByText(/grp_txt 25%/)).toBeInTheDocument();
    expect(screen.queryByText("Packets heard")).not.toBeInTheDocument();
    expect(screen.getByText("-117 dBm")).toBeInTheDocument();
    expect(screen.getByText("4.12V")).toBeInTheDocument();
    expect(screen.getByText("Online")).toBeInTheDocument();
    const footer = screen.getByText("Online").closest("[data-card-footer]") as HTMLElement;
    expect(footer).not.toHaveClass("flex-wrap");
    expect(screen.getByText("Online")).toHaveClass("truncate");
    expect(screen.getByText("Online").parentElement).toHaveTextContent(/^Online · 1m ago$/);
    expect(footer.querySelector("[data-fresh]")).toHaveAttribute("data-fresh", "true");
    expect(within(footer).getByText("915 MHz · SF11")).toHaveClass("truncate");
    const tip = within(footer).getByText(/More information:/);
    expect(tip).toHaveTextContent(/Online · Last status \d{4}-\d{2}-\d{2}/);
    expect(tip).toHaveTextContent("915 MHz · SF11 · 250 kHz");
    expect(tip).toHaveTextContent("Uptime 1d 1h 0m");
    expect(within(footer).queryByText(/Uptime/, { ignore: ".sr-only" })).not.toBeInTheDocument();
    expect(screen.getByText("Airtime").closest(".grid")).toHaveClass("flex-1", "grid-cols-2");
    expect(screen.queryByText("Mean SNR")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Observer" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps a failed observer series visible on the footer line", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getObserverActivity).mockRejectedValue(new ApiError(500, "boom", "boom"));
    vi.mocked(api.getObserverTelemetry).mockResolvedValue(telemetry as never);
    mount({ view: "observer" });
    const note = await screen.findByText("Failed to load");
    expect(note).toHaveClass("text-danger", "shrink-0");
    expect(note.closest("[data-card-footer]")).not.toBeNull();
    expect(screen.getByText("915 MHz · SF11")).toBeInTheDocument();
  });

  it("shows dashes and explains when the server lacks the observer endpoints", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getObserverActivity).mockRejectedValue(new ApiError(404, "not_found", "no"));
    vi.mocked(api.getObserverTelemetry).mockRejectedValue(new ApiError(404, "not_found", "no"));
    mount({ view: "observer" });
    expect(await screen.findByText(/More information:.*does not provide observer activity/)).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(3);
    expect(screen.getByText("1d 1h 0m")).toBeInTheDocument();
  });

  it("renders an observer-only pin with its status badge, a dashboard link and no picker", async () => {
    vi.mocked(api.getObserver).mockResolvedValue({ ...observer, publicKey: "" });
    vi.mocked(api.getObserverActivity).mockResolvedValue(activity as never);
    vi.mocked(api.getObserverTelemetry).mockResolvedValue(telemetry as never);
    mount({ pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer" });
    expect(await screen.findByText("repeater")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hill listener" }));
    expect(handlers.onViewObserver).toHaveBeenCalledWith(observerId);
    expect(screen.getByRole("img", { name: "Online" })).toHaveClass("bg-green");
    expect(screen.getByText("repeater").closest("[data-card-name]")).not.toBeNull();
    expect(screen.queryByRole("group", { name: "Card view" })).not.toBeInTheDocument();
    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(api.getNode).not.toHaveBeenCalled();
  });

  it("looks an observer pin's node up once per poll, not on every parent render", async () => {
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getNodesPage).mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    const observerPin = { kind: "observer" as const, observerId, name: "Hill listener" };
    const view = mount({ pin: observerPin, view: "observer" });
    await waitFor(() => expect(api.getNodesPage).toHaveBeenCalledTimes(1));
    for (let i = 0; i < 3; i++) {
      view.rerender(
        <QueryClientProvider client={client}>
          <AtlasCard pin={{ ...observerPin }} range="24h" active view="observer" home="observer" handle={{}} {...handlers} onUpgrade={vi.fn()} />
        </QueryClientProvider>,
      );
    }
    await screen.findByText("repeater");
    expect(api.getNodesPage).toHaveBeenCalledTimes(1);
    expect(handlers.onUpgrade).not.toHaveBeenCalled();
  });

  it("says it is loading the observer series and keeps a saved link a node record does not carry", async () => {
    vi.mocked(api.getNode).mockResolvedValue({ ...node, id: "22222222-2222-4222-8222-222222222222" });
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getObserverActivity).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getObserverTelemetry).mockReturnValue(new Promise(() => {}));
    mount({ pin: { ...pin, observerId }, view: "observer" });
    expect(await screen.findByText("Airtime")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    await waitFor(() => expect(handlers.onResolved).toHaveBeenCalledWith("22222222-2222-4222-8222-222222222222", observerId));
  });

  describe("pinned view control", () => {
    const toggle = () => screen.getByRole("button", { name: "Open on this tab" });

    it("is pressed on the tab the card opens on and does nothing there", async () => {
      mount({ editing: true });
      await screen.findByRole("button", { name: "Renamed repeater" });
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(toggle()).toHaveClass("bg-primary/10");
      fireEvent.click(toggle());
      expect(handlers.onPinView).not.toHaveBeenCalled();
    });

    it("pins the tab being looked at when that is not where the card opens", async () => {
      mount({ editing: true, view: "heard" });
      await screen.findByRole("button", { name: "Renamed repeater" });
      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      expect(toggle()).not.toHaveClass("bg-primary/10");
      fireEvent.click(toggle());
      expect(handlers.onPinView).toHaveBeenCalledWith("heard");
      expect(handlers.onViewChange).not.toHaveBeenCalled();
    });

    it("sits beside the view switch and is missing from a card with one view", async () => {
      const first = mount({ editing: true, view: "heard", home: "heard" });
      await screen.findByRole("button", { name: "Renamed repeater" });
      expect(toggle()).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("group", { name: "Card view" }).parentElement).toContainElement(toggle());
      first.unmount();
      vi.mocked(api.getObserver).mockResolvedValue({ ...observer, publicKey: "" });
      mount({ editing: true, pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer", home: "observer" });
      await screen.findByText("repeater");
      expect(screen.queryByRole("button", { name: "Open on this tab" })).not.toBeInTheDocument();
    });

    it("has a French label", async () => {
      await act(() => i18n.changeLanguage("fr"));
      mount({ editing: true });
      expect(await screen.findByRole("button", { name: "Ouvrir sur cet onglet" })).toBeInTheDocument();
      await act(() => i18n.changeLanguage("en"));
    });
  });

  describe("observer view tiles", () => {
    const observerPin = { kind: "observer" as const, observerId, name: "Hill listener" };
    const signalActivity = { ...activity, points: [{ ...activity.points[0]!, rssiAvg: -97.25 }] };
    const queueTelemetry = { ...telemetry, points: telemetry.points.map((p, i) => ({ ...p, queueLength: 3 + i, receiveErrors: 40 + 5 * i })) };
    const labels = () => screen.getAllByRole("button", { name: /^Change tile: / }).map((b) => b.getAttribute("aria-label")!.replace("Change tile: ", ""));
    beforeEach(() => {
      vi.mocked(api.getObserver).mockResolvedValue({ ...observer, publicKey: "" });
      vi.mocked(api.getObserverActivity).mockResolvedValue(signalActivity as never);
      vi.mocked(api.getObserverTelemetry).mockResolvedValue(queueTelemetry as never);
    });

    it("shows today's four tiles for a pin with no saved layout, and no reset", async () => {
      mount({ pin: observerPin, view: "observer" });
      await screen.findByText("12");
      expect(labels()).toEqual(["Airtime", "Battery", "Packet types", "Noise floor"]);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Change tile: Airtime" }));
      expect(screen.getByRole("listbox")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reset tiles" })).not.toBeInTheDocument();
    });

    it("offers only the metrics not already on the card and swaps the chosen slot", async () => {
      mount({ pin: observerPin, view: "observer" });
      await screen.findByText("12");
      const trigger = screen.getByRole("button", { name: "Change tile: Battery" });
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      const list = screen.getByRole("listbox", { name: "Change tile: Battery" });
      expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["Uptime", "Packets heard", "Mean SNR", "Mean RSSI", "Queue length", "Receive errors"]);
      fireEvent.click(within(list).getByRole("option", { name: "Mean SNR" }));
      expect(handlers.onTilesChange).toHaveBeenCalledWith(["airtime", "snr", "types", "noise"]);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(handlers.onRemove).not.toHaveBeenCalled();
    });

    it("opens each picker under its own label, and above it for the bottom row so it stays in the card", async () => {
      mount({ pin: observerPin, view: "observer" });
      await screen.findByText("12");
      const panel = (name: string) => {
        fireEvent.click(screen.getByRole("button", { name: `Change tile: ${name}` }));
        return screen.getByRole("listbox", { name: `Change tile: ${name}` }).closest(".absolute")!;
      };
      expect(panel("Airtime")).toHaveClass("left-0", "top-full");
      expect(panel("Battery")).toHaveClass("left-0", "top-full");
      expect(panel("Packet types")).toHaveClass("left-0", "bottom-full");
      expect(panel("Noise floor")).toHaveClass("left-0", "bottom-full");
    });

    it("renders a saved layout with the new series and resets it", async () => {
      mount({ pin: { ...observerPin, tiles: ["snr", "rssi", "queue", "errors"] }, view: "observer" });
      expect(await screen.findByText("6.5 dB")).toBeInTheDocument();
      expect(labels()).toEqual(["Mean SNR", "Mean RSSI", "Queue length", "Receive errors"]);
      expect(screen.getByText("-97.3 dBm")).toBeInTheDocument();
      expect(screen.getByText("4")).toBeInTheDocument();
      expect(screen.getByText("5")).toBeInTheDocument();
      expect(screen.queryByText("Airtime")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reset tiles" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Change tile: Queue length" }));
      const reset = screen.getByRole("button", { name: "Reset tiles" });
      expect(reset.parentElement).toHaveClass("border-t");
      expect(screen.getByRole("listbox")).not.toContainElement(reset);
      fireEvent.click(reset);
      expect(handlers.onTilesChange).toHaveBeenCalledWith(["airtime", "battery", "types", "noise"]);
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });

    it("shows packets heard per hour and uptime as their own tiles, and no second uptime for a missing battery", async () => {
      vi.mocked(api.getObserverTelemetry).mockResolvedValue({ ...telemetry, points: telemetry.points.map((p) => ({ ...p, batteryMv: null })) } as never);
      mount({ pin: { ...observerPin, tiles: ["packets", "uptime", "battery", "noise"] }, view: "observer" });
      expect(await screen.findByText("12")).toBeInTheDocument();
      expect(labels()).toEqual(["Packets heard", "Uptime", "Battery", "Noise floor"]);
      expect(screen.getAllByText("1d 1h 0m")).toHaveLength(1);
      expect(screen.queryByText(/advert/)).not.toBeInTheDocument();
    });

    it("leaves the node Analytics view without pickers", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
      mount({ pin: { ...pin, observerId, tiles: ["snr", "rssi", "queue", "errors"] } });
      await screen.findByText("Mean SNR");
      expect(screen.queryByRole("button", { name: /^Change tile: / })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reset tiles" })).not.toBeInTheDocument();
    });

    it("uses French labels for the picker and reset", async () => {
      await act(() => i18n.changeLanguage("fr"));
      mount({ pin: { ...observerPin, tiles: ["snr", "battery", "types", "noise"] }, view: "observer" });
      fireEvent.click(await screen.findByRole("button", { name: "Changer la tuile : SNR moyen" }));
      expect(screen.getByRole("button", { name: "Réinitialiser les tuiles" })).toBeInTheDocument();
      await act(() => i18n.changeLanguage("en"));
    });
  });

  it("pauses an observer's node lookup during Retry-After and adopts a match after expiry", async () => {
    vi.useFakeTimers();
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getObserverActivity).mockResolvedValue(activity as never);
    vi.mocked(api.getObserverTelemetry).mockResolvedValue(telemetry as never);
    vi.mocked(api.getNodesPage).mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    const card = mount({ pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer" });
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    try {
      await tick(10);
      expect(api.getNodesPage).toHaveBeenCalledTimes(1);
      act(() => noteRateLimited(3 * ATLAS_REFRESH_MS));
      await tick(2 * ATLAS_REFRESH_MS);
      expect(api.getNodesPage).toHaveBeenCalledTimes(1);
      vi.mocked(api.getNodesPage).mockResolvedValue({ items: [node], hasMore: false, nextCursor: null });
      await tick(ATLAS_REFRESH_MS);
      await tick(10);
      expect(handlers.onUpgrade).toHaveBeenCalledWith(expect.objectContaining({ id: node.id }), observerId);
    } finally {
      card.unmount();
      noteRequestOk();
      vi.useRealTimers();
    }
  });

  it("upgrades an observer-only pin to a node pin when its key now resolves to a node", async () => {
    vi.mocked(api.getObserver).mockResolvedValue(observer);
    vi.mocked(api.getNodesPage).mockResolvedValue({ items: [node], hasMore: false, nextCursor: null });
    mount({ pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer" });
    await waitFor(() => expect(handlers.onUpgrade).toHaveBeenCalledWith(expect.objectContaining({ id: node.id }), observerId));
  });

  describe("Telemetry tab", () => {
    const TAB = { name: "Telemetry" };
    const reading = (hoursAgo: number, extra: object) => ({ t: Date.now() - hoursAgo * 3_600_000, readings: 1, ...extra });
    // Counters are increases over counterSpanSecs; one uptime drop is a reboot; no point carries a temperature.
    const week = { range: "24h", interval: "1h", polled: true, untrustedReadings: 0, points: [
      reading(8, { batteryMv: 4150, noiseFloorDb: -112, uptimeSeconds: 900_000, airtimeTxSecs: 36, airtimeRxSecs: 360, packetsReceived: 400, packetsSent: 20, receiveErrors: 5, counterSpanSecs: 21_600, lastSnrDb: 9, lastRssiDb: -30 }),
      reading(2, { batteryMv: 4226, noiseFloorDb: -97, uptimeSeconds: 3_600, airtimeTxSecs: 72, airtimeRxSecs: 720, packetsReceived: 1_200, packetsSent: 60, receiveErrors: 10, counterSpanSecs: 21_600, lastSnrDb: 12, lastRssiDb: -20 }),
    ] };
    beforeEach(() => {
      vi.mocked(api.getServerInfo).mockResolvedValue(info(true));
      vi.mocked(api.getNodeTelemetry).mockResolvedValue(week as never);
    });

    it("appears for a polled repeater and leaves the other two tabs as they were", async () => {
      mount();
      expect(await screen.findByRole("button", TAB)).toBeInTheDocument();
      expect(within(screen.getByRole("group", { name: "Card view" })).getAllByRole("button").map((r) => r.getAttribute("aria-label"))).toEqual(["Analytics", "Heard by", "Telemetry"]);
    });

    it("appears for a room server whose polling route says it is polled, without asking for history", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, nodeType: 3, nodeTypeName: "room_server" });
      mount();
      expect(await screen.findByRole("button", TAB)).toBeInTheDocument();
      expect(api.getNodeTelemetry).not.toHaveBeenCalled();
    });

    it("appears for a node no longer polled when the last 30 days hold readings", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: false, poller: null }));
      mount();
      expect(await screen.findByRole("button", TAB)).toBeInTheDocument();
      expect(api.getNodeTelemetry).toHaveBeenCalledWith(pin.id, "720h", expect.any(AbortSignal));
    });

    it("does not appear when it is not polled and has no readings", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: false, poller: null }));
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [] } as never);
      mount();
      await screen.findByText("Observations");
      await waitFor(() => expect(api.getNodeTelemetry).toHaveBeenCalled());
      expect(screen.queryByRole("button", TAB)).not.toBeInTheDocument();
      expect(within(screen.getByRole("group", { name: "Card view" })).getAllByRole("button")).toHaveLength(2);
    });

    it("does not appear, and asks for nothing, for a companion or with polling off", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, nodeType: 1, nodeTypeName: "companion" });
      const first = mount();
      await screen.findByText("Observations");
      expect(screen.queryByRole("button", TAB)).not.toBeInTheDocument();
      first.unmount();
      vi.mocked(api.getNode).mockResolvedValue(node);
      vi.mocked(api.getServerInfo).mockResolvedValue(info(false));
      client.clear();
      mount();
      await screen.findByText("Observations");
      expect(screen.queryByRole("button", TAB)).not.toBeInTheDocument();
      expect(api.getNodeTelemetry).not.toHaveBeenCalled();
      expect(api.getNodePolling).not.toHaveBeenCalled();
    });

    it("removes the battery and temperature line from the other tabs", async () => {
      mount();
      await screen.findByRole("button", TAB);
      await screen.findByText("Observations");
      expect(screen.queryByLabelText(LINE)).not.toBeInTheDocument();
      expect(api.getNodeTelemetry).not.toHaveBeenCalledWith(pin.id, "24h", expect.anything());
    });

    it("asks for no readings until the tab is showing, then for one query in the card's range", async () => {
      mount();
      await screen.findByRole("button", TAB);
      expect(api.getNodeTelemetry).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", TAB));
      expect(handlers.onViewChange).toHaveBeenCalledWith("telemetry");
    });

    it("shows the four default tiles with latest values and units", async () => {
      mount({ view: "telemetry" });
      expect(await screen.findByText("4.23V")).toBeInTheDocument();
      expect(screen.getByText("-97 dBm")).toBeInTheDocument();
      // 3600 s up, after a restart
      expect(screen.getByText("1h 0m")).toBeInTheDocument();
      expect(screen.getByText("Restarted")).toBeInTheDocument();
      // 720 s over 21600 s is 3.3 %, 72 s is 0.3 %, together 3.7 %
      expect(screen.getByText("3.7%")).toBeInTheDocument();
      expect(screen.getByText("TX 0.3% · RX 3.3%")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^Change tile/ }).map((b) => b.textContent)).toEqual(["Battery▾", "Noise floor▾", "Uptime▾", "Airtime▾"]);
      expect(api.getNodeTelemetry).toHaveBeenCalledWith(pin.id, "24h", expect.any(AbortSignal));
    });

    it("tags the readings when some or all came from a foreign observer, and not otherwise", async () => {
      const { unmount } = mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      expect(document.querySelector("[data-telemetry-source]")).toBeNull();
      unmount();
      client.clear();
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, foreign: "all" } as never);
      mount({ view: "telemetry" });
      const tag = await screen.findByText("Foreign source");
      expect(screen.getByText("4.23V")).toBeInTheDocument();
      // It sits in the bottom row with the polling line, under the tiles, and that row has one info tip.
      const row = tag.closest("[data-card-footer]") as HTMLElement;
      expect(row).not.toBeNull();
      expect(within(row).getAllByRole("button")).toHaveLength(1);
      expect(within(row).getByRole("button")).toHaveTextContent(/observer this site doesn't manage/);
      // Nobody here polls it, and the tag says who does: the row does not also call it not polled.
      expect(within(row).queryByText("Not polled")).toBeNull();
      expect(within(row).getByRole("button")).not.toHaveTextContent(/Not being polled/);
    });

    it("lets the source tag stand in for Not polled when nobody here polls the repeater", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ poller: null }));
      const { unmount } = mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      const plain = screen.getByText("Not polled").closest("[data-card-footer]") as HTMLElement;
      // Polled or not, the row says when the last reading was.
      expect(within(plain).getByText("Last reading")).toBeInTheDocument();
      expect(plain.textContent).toMatch(/Last reading · .*ago/);
      unmount();
      client.clear();
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, foreign: "all" } as never);
      mount({ view: "telemetry" });
      const row = (await screen.findByText("Foreign source")).closest("[data-card-footer]") as HTMLElement;
      expect(within(row).queryByText("Not polled")).toBeNull();
      expect(within(row).getByRole("button")).not.toHaveTextContent(/Not being polled/);
      expect(within(row).getByRole("button")).toHaveTextContent(/observer this site doesn't manage/);
      expect(within(row).getByText("Last reading")).toBeInTheDocument();
      expect(row.textContent).toMatch(/Last reading · .*ago/);
    });

    it("draws two readings as dots, not a line", async () => {
      const { container } = mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      expect(container.querySelectorAll("polyline")).toHaveLength(0);
      expect(container.querySelectorAll("line[data-sample]").length).toBeGreaterThanOrEqual(8);
    });

    it("draws many readings as a line", async () => {
      const points = Array.from({ length: 12 }, (_, i) => reading(12 - i, { batteryMv: 4000 + i * 10 }));
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points } as never);
      const { container } = mount({ view: "telemetry" });
      await screen.findByText("4.11V");
      expect(container.querySelectorAll("polyline").length).toBeGreaterThan(0);
    });

    it("shows a dash and says so for a tile with nothing in the window", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: week.points.map((p) => ({ ...p, noiseFloorDb: undefined })) } as never);
      mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      expect(screen.getAllByText("No readings in this window")).toHaveLength(1);
    });

    it("offers temperature only when a reading carries one", async () => {
      mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      fireEvent.click(screen.getByRole("button", { name: "Change tile: Battery" }));
      const options = within(screen.getByRole("listbox", { name: "Change tile: Battery" })).getAllByRole("option").map((o) => o.textContent);
      expect(options).toEqual(["Packets", "Signal", "Errors"]);
    });

    it("shows the temperature tile in the instance unit", async () => {
      const warm = { ...week, points: week.points.map((p) => ({ ...p, temperatureC: 15.25 })) };
      vi.mocked(api.getNodeTelemetry).mockResolvedValue(warm as never);
      const tiles = { pin: { ...pin, telemetryTiles: ["temperature", "noise", "uptime", "airtime"] }, view: "telemetry" as const };
      const { unmount } = mount(tiles);
      expect(await screen.findByText("15.3 °C")).toBeInTheDocument();
      unmount();
      client.clear();
      vi.mocked(api.getServerInfo).mockResolvedValue({ features: { polling: true }, display: { temperatureUnit: "f", distanceUnit: "imperial" } } as never);
      mount(tiles);
      expect(await screen.findByText("59.5 °F")).toBeInTheDocument();
    });

    it("offers temperature when a reading has one, and picking a tile reports the new four", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: week.points.map((p) => ({ ...p, temperatureC: 15.25 })) } as never);
      mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      fireEvent.click(screen.getByRole("button", { name: "Change tile: Battery" }));
      fireEvent.click(screen.getByRole("option", { name: "Temperature" }));
      expect(handlers.onTelemetryTilesChange).toHaveBeenCalledWith(["temperature", "noise", "uptime", "airtime"]);
    });

    it("names the gas tile for the air quality index it shows, with a calibration chip that explains itself and no channel caption", async () => {
      const bme = (iaqAccuracy: number) => ({ ...week, points: week.points.map((p) => ({ ...p, sensors: [{ channel: 2, humidityPct: 21.5, pressureHpa: 984.3, iaq: 138, iaqAccuracy }] })) });
      vi.mocked(api.getNodeTelemetry).mockResolvedValue(bme(1) as never);
      const tiles = { pin: { ...pin, telemetryTiles: ["gas", "humidity", "pressure", "battery"] }, view: "telemetry" as const };
      const { unmount } = mount(tiles);
      expect(await screen.findByText("IAQ 138")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change tile: Air quality" })).toBeInTheDocument();
      const chip = screen.getByText("1/3");
      expect(chip).toHaveAttribute("data-accuracy", "1");
      expect(chip.closest(".flex-wrap")!.firstElementChild).toHaveTextContent("Air quality");
      expect(chip.className).toContain("text-warn");
      expect(screen.queryByText(/Channel 2/)).toBeNull();
      fireEvent.mouseEnter(chip.parentElement!);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(/Calibrating \(1\/3\).*calibrates itself over hours to days/);
      fireEvent.mouseLeave(chip.parentElement!);
      expect(screen.getByText("21.5%")).toBeInTheDocument();
      expect(screen.getByText("984.3 hPa")).toBeInTheDocument();
      unmount();
      client.clear();
      vi.mocked(api.getNodeTelemetry).mockResolvedValue(bme(3) as never);
      mount(tiles);
      expect((await screen.findByText("3/3")).className).toContain("text-green");
    });

    it("shows packets, signal and errors per the readings", async () => {
      mount({ pin: { ...pin, telemetryTiles: ["packets", "signal", "errors", "battery"] }, view: "telemetry" });
      expect(await screen.findByText("200/h")).toBeInTheDocument();
      expect(screen.getByText("sent 10/h")).toBeInTheDocument();
      expect(screen.getByText("12.0 dB")).toBeInTheDocument();
      expect(screen.getByText("-20 dBm")).toBeInTheDocument();
      expect(screen.getByText("1.7/h")).toBeInTheDocument();
    });

    it("offers a reset when the tiles are not the default", async () => {
      mount({ pin: { ...pin, telemetryTiles: ["packets", "signal", "errors", "battery"] }, view: "telemetry" });
      await screen.findByText("200/h");
      fireEvent.click(screen.getByRole("button", { name: "Change tile: Packets" }));
      fireEvent.click(screen.getByRole("button", { name: "Reset tiles" }));
      expect(handlers.onTelemetryTilesChange).toHaveBeenCalledWith(["battery", "noise", "uptime", "airtime"]);
    });

    it("shows at most two units of uptime, with the full value in the title", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [reading(1, { uptimeSeconds: 164 * 86_400 + 12 * 3_600 + 7 * 60 })] } as never);
      mount({ view: "telemetry" });
      const value = await screen.findByText("164d 12h");
      expect(value).toHaveAttribute("title", "164d 12h 7m");
    });

    it("says counters need two status readings when the window has readings but no pair", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [reading(1, { batteryMv: 4100 })] } as never);
      mount({ view: "telemetry" });
      await screen.findByText("4.10V");
      expect(screen.getAllByText("Needs two status readings")).toHaveLength(1);
      expect(screen.getAllByText("No readings in this window")).toHaveLength(2);
    });

    it("centres a single reading in the sparkline", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [reading(1, { batteryMv: 4100 })] } as never);
      const { container } = mount({ view: "telemetry" });
      await screen.findByText("4.10V");
      const dot = container.querySelector("line[data-sample]")!;
      expect(dot.getAttribute("y1")).toBe("10");
      expect(dot.getAttribute("x1")).toBe("60");
    });

    it("says when it was polled, with a lit dot, and who polls it on the right", async () => {
      mount({ view: "telemetry" });
      const footer = (await screen.findByText("Polled")).closest("[data-card-footer]") as HTMLElement;
      expect(footer).not.toHaveClass("flex-wrap");
      expect(within(footer).getByText("Polled").parentElement).toHaveTextContent(/^Polled · 12m ago$/);
      expect(within(footer).getByText("by Ridge listener")).toHaveClass("truncate");
      expect(footer.querySelector("[data-fresh]")).toHaveAttribute("data-fresh", "true");
      const tip = within(footer).getByText(/More information:/);
      expect(tip).toHaveTextContent("Polled by Ridge listener");
      expect(tip).toHaveTextContent(/Last reading \d{4}-\d{2}-\d{2}/);
    });

    it("says it is not polled, with a dim dot and nothing on the right, when polling stopped", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: false, poller: null, latestReadingAt: Date.now() - 3 * 86_400_000 }));
      mount({ view: "telemetry" });
      const footer = (await screen.findByText("Not polled")).closest("[data-card-footer]") as HTMLElement;
      expect(footer.querySelector("[data-fresh]")).toHaveAttribute("data-fresh", "false");
      expect(within(footer).queryByText(/^by /)).not.toBeInTheDocument();
      expect(within(footer).getByText(/More information:/)).toHaveTextContent("Not being polled right now");
    });

    // The server's polled flag means a reading was ever stored; only an assigned poller means it is polled now.
    it("says it is not polled when readings exist but nobody is assigned", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: true, poller: null, latestReadingAt: Date.now() - 3 * 86_400_000 }));
      mount({ view: "telemetry" });
      expect(await screen.findByText("Not polled")).toBeInTheDocument();
    });

    // The readings refresh every minute; a new one shows in the footer before the polling route catches up.
    it("shows the newer of the polling route's last reading and the readings' own", async () => {
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [...week.points, reading(0.05, { batteryMv: 4200 })] } as never);
      mount({ view: "telemetry" });
      const footer = (await screen.findByText("Polled")).closest("[data-card-footer]") as HTMLElement;
      await waitFor(() => expect(within(footer).getByText("Polled").parentElement).toHaveTextContent(/^Polled · 3m ago$/));
    });

    it("refetches the polling route with the readings while on the Telemetry tab", async () => {
      vi.useFakeTimers();
      const card = mount({ view: "telemetry" });
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      try {
        await tick(10);
        const before = vi.mocked(api.getNodePolling).mock.calls.length;
        expect(before).toBeGreaterThan(0);
        await tick(ATLAS_REFRESH_MS);
        expect(vi.mocked(api.getNodePolling).mock.calls.length).toBeGreaterThan(before);
      } finally {
        card.unmount();
        vi.useRealTimers();
      }
    });

    it("keeps the battery line off Analytics after the Telemetry tab loaded the same readings", async () => {
      const { rerender } = mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      rerender(
        <QueryClientProvider client={client}>
          <AtlasCard pin={pin} range="24h" active view="analytics" home="analytics" handle={{}} {...handlers} />
        </QueryClientProvider>,
      );
      await screen.findByText("Observations");
      expect(screen.queryByLabelText(LINE)).not.toBeInTheDocument();
    });

    it("asks for 72h on a 3d card when the server supports it", async () => {
      vi.mocked(api.getServerInfo).mockResolvedValue(info(true, true));
      mount({ view: "telemetry", range: "3d" });
      await screen.findByText("4.23V");
      expect(api.getNodeTelemetry).toHaveBeenCalledWith(pin.id, "72h", expect.any(AbortSignal));
    });

    it("asks for 168h on a 3d card on an older server and trims it to the last 72 hours", async () => {
      const old = [reading(100, { batteryMv: 3000 }), reading(5, { batteryMv: 4100 })];
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: old } as never);
      mount({ view: "telemetry", range: "3d" });
      await screen.findByText("4.10V");
      expect(api.getNodeTelemetry).toHaveBeenCalledWith(pin.id, "168h", expect.any(AbortSignal));
    });

    it("asks for 168h in hourly buckets on a 7d card", async () => {
      vi.mocked(api.getServerInfo).mockResolvedValue(info(true, true));
      mount({ view: "telemetry", range: "7d" });
      await screen.findByText("4.23V");
      expect(api.getNodeTelemetry).toHaveBeenCalledWith(pin.id, "168h", expect.any(AbortSignal), "1h");
      expect(api.getNodeTelemetry).not.toHaveBeenCalledWith(pin.id, "168h", expect.any(AbortSignal));
    });

    it("falls back to Analytics for a pinned Telemetry view the card does not have", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: false, poller: null }));
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ ...week, points: [] } as never);
      mount({ view: "telemetry", home: "telemetry" });
      expect(await screen.findByText("Observations")).toBeInTheDocument();
    });

    it("never touches the saved Atlas", async () => {
      const saved = JSON.stringify({ version: 2, pins: [{ kind: "node", ...pin }], range: "24h" });
      localStorage.setItem("beacon-atlas-v2", saved);
      const write = vi.spyOn(Storage.prototype, "setItem");
      mount({ view: "telemetry" });
      await screen.findByText("4.23V");
      expect(write).not.toHaveBeenCalled();
      expect(localStorage.getItem("beacon-atlas-v2")).toBe(saved);
      write.mockRestore();
      localStorage.clear();
    });
  });

  describe("header tags", () => {
    const chips = (root: Element | null) => [...(root?.querySelectorAll("[data-chip]") ?? [])].map((e) => e.getAttribute("data-chip"));

    it("keeps a lone tag on the name's line, which never wraps", async () => {
      const { container } = mount();
      const name = await screen.findByRole("button", { name: "Renamed repeater" });
      const line = name.closest("[data-card-name]")!;
      expect(chips(line)).toEqual(["type"]);
      expect(line).not.toHaveClass("flex-wrap");
      expect(name).toHaveClass("truncate");
      expect(container.querySelector("[data-card-tags]")).toBeNull();
    });

    it("gives a lone tag its own row on a phone under 360 px", async () => {
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: /359px/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
      try {
        const { container } = mount();
        const name = await screen.findByRole("button", { name: "Renamed repeater" });
        expect(chips(name.closest("[data-card-name]"))).toEqual([]);
        expect(chips(container.querySelector("[data-card-tags]"))).toEqual(["type"]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("moves every tag to a row under the name once there are two", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
      vi.mocked(api.getObserver).mockResolvedValue(observer);
      const { container } = mount();
      const name = await screen.findByRole("button", { name: "Renamed repeater" });
      expect(chips(name.closest("[data-card-name]"))).toEqual([]);
      expect(chips(container.querySelector("[data-card-tags]"))).toEqual(["type", "observer"]);
    });

    it("tags a poller as a poller and an observer", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isPoller: true });
      const { container } = mount();
      await screen.findByRole("button", { name: "Renamed repeater" });
      expect(chips(container.querySelector("[data-card-tags]"))).toEqual(["type", "observer", "poller"]);
    });

    it("names a foreign poller on one dashed chip", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isPoller: true, isForeignPoller: true });
      const { container } = mount();
      await screen.findByRole("button", { name: "Renamed repeater" });
      const tags = container.querySelector("[data-card-tags]")!;
      expect(chips(tags)).toEqual(["type", "observer", "poller"]);
      expect(tags.querySelector("[data-chip=poller]")).toHaveTextContent("Foreign poller");
      expect(tags.querySelector("[data-chip=poller]")).toHaveClass("border-dashed");
    });

    it("names a local poller on one dashed chip", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isPoller: true, isLocalPoller: true });
      const { container } = mount();
      await screen.findByRole("button", { name: "Renamed repeater" });
      const chip = container.querySelector("[data-card-tags] [data-chip=poller]");
      expect(chip).toHaveTextContent("Local poller");
      expect(chip).toHaveClass("border-dashed");
    });

    it("marks an offline observer pin with a warn dot", async () => {
      vi.mocked(api.getObserver).mockResolvedValue({ ...observer, status: "offline", lastStatusAt: Date.now() - 86_400_000 });
      mount({ pin: { kind: "observer", observerId, name: "Hill listener" }, view: "observer" });
      expect(await screen.findByRole("img", { name: "Offline" })).toHaveClass("bg-warn");
    });
  });

  describe("Poller tab", () => {
    const TAB = { name: "Poller" };
    const target = (name: string, role: string, state = "ok") => ({ nodeId: null, publicKey: name.padEnd(64, "0"), name, requested: false, role, rank: 0, state, misses: 0, lastAttempt: null, lastOk: null, claimedSnr: null, evidenceSnr: null, evidenceCount: 0, latestReadingAt: null });
    const poller = (claim: object = {}, targets = [target("a", "poller"), target("b", "poller", "no_reply"), target("c", "standby", "pending"), target("d", "unassigned", "login_failed")]) => ({
      claim: { receivedAt: Date.now() - 10 * 60_000, live: true, acceptsRequests: true, slots: { max: 8, used: 3, own: 1, requested: 2, free: 1 }, ...claim },
      readings24h: 46,
      targets,
    }) as never;
    const tabs = () => within(screen.getByRole("group", { name: "Card view" })).getAllByRole("button").map((tab) => tab.getAttribute("aria-label"));
    const tile = (label: string) => screen.getByText(label).parentElement!.parentElement!;

    beforeEach(() => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, isPoller: true, observerId });
      vi.mocked(api.getObserver).mockResolvedValue(observer);
      vi.mocked(api.getObserverActivity).mockResolvedValue(activity as never);
      vi.mocked(api.getObserverTelemetry).mockResolvedValue(telemetry as never);
      vi.mocked(api.getServerInfo).mockResolvedValue(info(true));
      vi.mocked(api.getNodePolling).mockResolvedValue(polling({ polled: false, poller: null }));
      vi.mocked(api.getNodeTelemetry).mockResolvedValue({ range: "720h", interval: "1h", points: [] } as never);
      vi.mocked(api.getNodePoller).mockResolvedValue(poller());
    });

    it("comes last, after Observer, on a poller's card", async () => {
      mount();
      expect(await screen.findByRole("button", TAB)).toHaveAttribute("aria-pressed", "false");
      expect(tabs()).toEqual(["Analytics", "Heard by", "Observer", "Poller"]);
    });

    it("comes after Telemetry when the card has that tab too", async () => {
      vi.mocked(api.getNodePolling).mockResolvedValue(polling());
      mount();
      await screen.findByRole("button", TAB);
      await waitFor(() => expect(tabs()).toEqual(["Analytics", "Heard by", "Observer", "Telemetry", "Poller"]));
    });

    it("is not offered for a node that is no poller, with polling off, or without an observer link", async () => {
      const absent = async () => {
        const view = mount();
        await screen.findByText("1.2k");
        await act(async () => {});
        expect(screen.queryByRole("button", TAB)).not.toBeInTheDocument();
        view.unmount();
        client.clear();
      };
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, observerId });
      await absent();
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, isPoller: true, observerId });
      vi.mocked(api.getServerInfo).mockResolvedValue(info(false));
      await absent();
      vi.mocked(api.getServerInfo).mockResolvedValue(info(true));
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isPoller: true });
      await absent();
      expect(api.getNodePoller).not.toHaveBeenCalled();
    });

    it("is not offered on a server without the route, and a card pinned to it falls back to Analytics", async () => {
      vi.mocked(api.getNodePoller).mockRejectedValue(new ApiError(404, "not_found", "no"));
      mount({ view: "poller", home: "poller" });
      expect(await screen.findByText("1.2k")).toBeInTheDocument();
      expect(tabs()).toEqual(["Analytics", "Heard by", "Observer"]);
      expect(screen.getByRole("button", { name: "Analytics" })).toHaveAttribute("aria-pressed", "true");
    });

    it("is not offered for a radio with no claim", async () => {
      vi.mocked(api.getNodePoller).mockResolvedValue({ claim: null, readings24h: 0, targets: [] });
      mount({ view: "poller", home: "poller" });
      expect(await screen.findByText("1.2k")).toBeInTheDocument();
      expect(tabs()).toEqual(["Analytics", "Heard by", "Observer"]);
    });

    it("is offered for a local poller, with its repeaters counted in place of the ones answering", async () => {
      vi.mocked(api.getNode).mockResolvedValue({ ...node, isObserver: true, isPoller: true, isLocalPoller: true, observerId });
      const bare = (name: string) => ({ ...target(name, "unassigned", ""), latestReadingAt: Date.now() - 60_000 });
      vi.mocked(api.getNodePoller).mockResolvedValue({ claim: null, readings24h: 9, foreignReadings24h: 9, targets: [bare("a"), bare("b")] } as never);
      const { container } = mount({ view: "poller", home: "poller" });
      expect(await screen.findByText("Repeaters")).toBeInTheDocument();
      expect(tabs()).toEqual(["Analytics", "Heard by", "Observer", "Poller"]);
      expect(within(tile("Repeaters")).getByText("2")).toBeInTheDocument();
      expect(screen.queryByText("Answering")).not.toBeInTheDocument();
      expect(container.querySelector("[data-state]")).toBeNull();
      expect(within(tile("Slots")).getByText("\u2014")).toBeInTheDocument();
      expect(within(tile("Readings")).getByText("9")).toBeInTheDocument();
      expect(within(tile("Last claim")).getByText("\u2014")).toBeInTheDocument();
      const footer = container.querySelector("[data-card-footer]") as HTMLElement;
      expect(within(footer).getByText("Local mode")).toBeInTheDocument();
      expect(within(footer).getByRole("button", { name: /Local mode\. This observer reports no claim, so slots and login state are not known\./ })).toBeInTheDocument();
      expect(document.querySelector("[data-claim-tags] [data-chip=local-observer]")).toHaveTextContent("Local");
    });

    it("keeps a pinned card on the tab while the answer is coming in", async () => {
      let answer!: (value: never) => void;
      vi.mocked(api.getNodePoller).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
      mount({ view: "poller", home: "poller" });
      expect(await screen.findByRole("button", TAB)).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Observations")).not.toBeInTheDocument();
      await act(async () => { answer(poller()); });
      expect(await screen.findByText("3/8")).toBeInTheDocument();
    });

    it("shows slots, repeaters answering, readings and the claim on four fixed tiles", async () => {
      const { container } = mount({ view: "poller" });
      expect(await screen.findByText("3/8")).toBeInTheDocument();
      expect(within(tile("Slots")).getByText("1 own · 2 req")).toBeInTheDocument();
      const meter = within(tile("Slots")).getByRole("img", { name: "1 own, 2 requested, 1 free, 4 not offered" });
      expect([...meter.children].map((seat) => seat.getAttribute("data-seat"))).toEqual(["own", "requested", "requested", "free", "closed", "closed", "closed", "closed"]);
      expect(within(tile("Answering")).getByText("1")).toBeInTheDocument();
      expect(within(tile("Answering")).getByText("of 4")).toBeInTheDocument();
      expect([...container.querySelectorAll("[data-state]")].map((dot) => dot.className.match(/bg-[\w/-]+/)![0])).toEqual(["bg-green", "bg-warn", "bg-text-dim/40", "bg-danger"]);
      expect(within(tile("Readings")).getByText("46")).toBeInTheDocument();
      expect(within(tile("Readings")).getByText("24h")).toBeInTheDocument();
      expect(within(tile("Last claim")).getByText("10m ago")).toBeInTheDocument();
      expect(container.querySelector("[data-claim]")).not.toHaveClass("text-warn");
      expect(within(tile("Last claim")).getByText("accepting requests")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Change tile/ })).not.toBeInTheDocument();
    });

    it("shows the Signed chip above the tiles, without repeating Foreign, and nothing for an unsigned claim", async () => {
      const first = mount({ view: "poller" });
      expect(await screen.findByText("3/8")).toBeInTheDocument();
      expect(document.querySelector("[data-claim-tags]")).toBeNull();
      first.unmount();
      client.clear();
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ signed: true, foreign: true, acceptsRequests: false }));
      mount({ view: "poller" });
      expect(await screen.findByText("Signed")).toBeInTheDocument();
      const tags = document.querySelector("[data-claim-tags]")!;
      expect(tags.querySelector("[data-chip=signed]")).toHaveTextContent("Signed");
      expect(tags.querySelector("[data-chip=foreign-observer]")).toBeNull();
      expect(screen.getByText("3/8")).toBeInTheDocument();
    });

    it("draws the free seats the server reports, not the ones left over, up to the radio's own limit", async () => {
      const meter = () => within(tile("Slots")).getByRole("img");
      const kinds = () => [...meter().children].map((seat) => seat.getAttribute("data-seat"));
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ slots: { max: 8, used: 2, own: 2, requested: 0, free: 0 } }));
      const first = mount({ view: "poller" });
      expect(await screen.findByText("2/8")).toBeInTheDocument();
      expect(meter()).toHaveAccessibleName("2 own, 0 requested, 0 free, 6 not offered");
      expect(kinds()).toEqual(["own", "own", "closed", "closed", "closed", "closed", "closed", "closed"]);
      first.unmount();
      client.clear();
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ slots: { max: 12, used: 9, own: 5, requested: 4, free: 3 } }));
      mount({ view: "poller" });
      expect(await screen.findByText("9/12")).toBeInTheDocument();
      expect(kinds()).toEqual([...Array(5).fill("own"), ...Array(4).fill("requested"), ...Array(3).fill("free")]);
    });

    it("keeps a pinned card on the tab when the load fails, with the error and a retry", async () => {
      vi.mocked(api.getNodePoller).mockRejectedValue(new ApiError(500, "internal", "down"));
      mount({ view: "poller", home: "poller" });
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Failed to load");
      expect(screen.getByRole("button", TAB)).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Observations")).not.toBeInTheDocument();
      vi.mocked(api.getNodePoller).mockResolvedValue(poller());
      fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("3/8")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("does not add the tab to a card on another view when the load fails", async () => {
      vi.mocked(api.getNodePoller).mockRejectedValue(new ApiError(500, "internal", "down"));
      mount();
      expect(await screen.findByText("1.2k")).toBeInTheDocument();
      await waitFor(() => expect(client.getQueryState(["node-poller", pin.id])?.status).toBe("error"));
      expect(tabs()).toEqual(["Analytics", "Heard by", "Observer"]);
    });

    it("keeps the tiles and says it could not refresh when a later read fails", async () => {
      const { container } = mount({ view: "poller", home: "poller" });
      expect(await screen.findByText("3/8")).toBeInTheDocument();
      expect(screen.queryByText("Could not refresh")).not.toBeInTheDocument();
      vi.mocked(api.getNodePoller).mockRejectedValue(new ApiError(500, "internal", "down"));
      await act(async () => { await client.refetchQueries({ queryKey: ["node-poller", pin.id] }); });
      expect(await screen.findByText("Could not refresh")).toHaveClass("text-warn");
      expect(container.querySelector("[data-card-footer]")).toContainElement(screen.getByText("Could not refresh"));
      expect(screen.getByText("3/8")).toBeInTheDocument();
      expect(screen.getByRole("button", TAB)).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText("Failed to load")).not.toBeInTheDocument();
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ slots: { max: 8, used: 4, own: 2, requested: 2, free: 1 } }));
      await act(async () => { await client.refetchQueries({ queryKey: ["node-poller", pin.id] }); });
      expect(await screen.findByText("4/8")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText("Could not refresh")).not.toBeInTheDocument());
    });

    it("says when the radio takes no requests", async () => {
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ acceptsRequests: false }));
      mount({ view: "poller" });
      expect(await screen.findByText("not accepting requests")).toBeInTheDocument();
    });

    it("marks a stale claim and says it is not polling", async () => {
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({ live: false, receivedAt: Date.now() - 3 * 3_600_000 }));
      const { container } = mount({ view: "poller" });
      expect(await screen.findByText("3h ago")).toBeInTheDocument();
      expect(container.querySelector("[data-claim]")).toHaveClass("text-warn");
      expect(screen.getByText("not currently polling")).toBeInTheDocument();
      expect(screen.queryByText("accepting requests")).not.toBeInTheDocument();
      const footer = container.querySelector("[data-card-footer]") as HTMLElement;
      expect(within(footer).getByText("Not currently polling")).toBeInTheDocument();
      expect(footer.querySelector("[data-fresh]")).toHaveAttribute("data-fresh", "false");
    });

    it("has one footer line saying how many repeaters it polls; the open button goes to the Poller view", async () => {
      const { container } = mount({ view: "poller" });
      await screen.findByText("3/8");
      expect(container.querySelectorAll("[data-card-footer]")).toHaveLength(1);
      const footer = container.querySelector("[data-card-footer]") as HTMLElement;
      expect(within(footer).getByText("Polling 2 repeaters")).toBeInTheDocument();
      expect(footer.querySelector("[data-fresh]")).toHaveClass("bg-[#ffb454]");
      expect(within(footer).queryByRole("button", { name: "Poller view" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open node Renamed repeater" }));
      expect(handlers.onViewNode).toHaveBeenCalledWith(pin.id, "poller");
    });

    it("uses the singular for one repeater", async () => {
      vi.mocked(api.getNodePoller).mockResolvedValue(poller({}, [target("a", "poller")]));
      mount({ view: "poller" });
      expect(await screen.findByText("Polling 1 repeater")).toBeInTheDocument();
    });

    it("leaves the Observer tab with its one footer line", async () => {
      const { container } = mount({ view: "observer" });
      await screen.findByRole("button", TAB);
      await screen.findAllByText("12");
      expect(container.querySelector("[data-card-poller]")).toBeNull();
      expect(container.querySelectorAll("[data-card-footer]")).toHaveLength(1);
      expect(screen.queryByText(/Polling \d/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Poller view" })).not.toBeInTheDocument();
    });
  });
});
