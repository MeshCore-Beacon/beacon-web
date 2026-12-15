import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NodePollerSection } from "../../../src/features/nodes/NodePollerSection";
import { getNodePoller } from "../../../src/api/client";
import type { NodePoller, NodePollerTarget } from "../../../src/features/nodes/types";

vi.mock("../../../src/api/client", () => ({
  getNodePoller: vi.fn(),
  isNotFound: (err: unknown) => (err as { status?: number } | null)?.status === 404,
}));

const now = Date.now();
const key = (prefix: string) => prefix.padEnd(64, "0");
const target = (over: Partial<NodePollerTarget> = {}): NodePollerTarget => ({
  nodeId: "n-a", publicKey: key("5be1c07a"), name: "Alpha", requested: false, role: "poller", rank: 0, state: "ok", misses: 0,
  lastAttempt: now - 60_000, lastOk: now - 120_000, claimedSnr: 11.25, evidenceSnr: 10.4, evidenceCount: 22, latestReadingAt: now - 180_000,
  ...over,
});
const poller = (over: Partial<NodePoller> = {}, claim: Partial<NonNullable<NodePoller["claim"]>> = {}): NodePoller => ({
  claim: { receivedAt: now - 5 * 60_000, live: true, acceptsRequests: true, slots: { max: 8, used: 5, own: 3, requested: 2, free: 1 }, ...claim },
  readings24h: 212,
  targets: [target()],
  ...over,
});

function mount(data: NodePoller, onViewNode = vi.fn()) {
  vi.mocked(getNodePoller).mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><NodePollerSection nodeId="n-self" onViewNode={onViewNode} /></QueryClientProvider>);
  return { onViewNode, client };
}
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const seats = (kind: string) => screen.getByRole("img").querySelectorAll(`[data-seat="${kind}"]`).length;
const card = (name: string) => screen.getByText(name).closest("[data-target]") as HTMLElement;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("NodePollerSection summary", () => {
  it("draws every seat and names them, with the ones not offered", async () => {
    mount(poller());
    const meter = await screen.findByRole("img");
    expect(meter).toHaveAccessibleName("5 of 8 slots used: 3 own, 2 requested, 1 free, 2 not offered");
    expect([seats("own"), seats("requested"), seats("free"), seats("closed")]).toEqual([3, 2, 1, 2]);
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("/ 8")).toBeInTheDocument();
    expect(screen.getByText("2 not offered")).toBeInTheDocument();
  });

  it("leaves 'not offered' out when every seat is used or free", async () => {
    mount(poller({}, { slots: { max: 8, used: 5, own: 3, requested: 2, free: 3 } }));
    const meter = await screen.findByRole("img");
    expect(meter).toHaveAccessibleName("5 of 8 slots used: 3 own, 2 requested, 3 free");
    expect(seats("closed")).toBe(0);
    expect(screen.queryByText(/not offered/)).not.toBeInTheDocument();
  });

  it("never draws more seats than the maximum", async () => {
    mount(poller({}, { slots: { max: 4, used: 5, own: 3, requested: 2, free: 2 } }));
    await screen.findByRole("img");
    expect(screen.getByRole("img").querySelectorAll("[data-seat]")).toHaveLength(4);
  });

  it("shows the claim age, request intake and readings", async () => {
    mount(poller());
    expect(await screen.findByText("Last claim")).toBeInTheDocument();
    expect(screen.getByText("accepting")).toBeInTheDocument();
    expect(screen.getByText("212")).toBeInTheDocument();
    expect(screen.queryByText(/Not currently polling/)).not.toBeInTheDocument();
  });

  it("follows the radio's own slot limit", async () => {
    mount(poller({}, { slots: { max: 12, used: 9, own: 5, requested: 4, free: 3 } }));
    expect(await screen.findByRole("img")).toHaveAccessibleName("9 of 12 slots used: 5 own, 4 requested, 3 free");
    expect(screen.getByText("/ 12")).toBeInTheDocument();
    expect(screen.getByRole("img").querySelectorAll("[data-seat]")).toHaveLength(12);
  });

  it("shows the poll interval only when the claim reports one", async () => {
    const first = mount(poller({}, { pollIntervalMinutes: 60 }));
    expect(await screen.findByText("Poll interval")).toBeInTheDocument();
    expect(screen.getByText("every hour")).toBeInTheDocument();
    first.client.clear();
    document.body.innerHTML = "";
    mount(poller({}, { pollIntervalMinutes: 45 }));
    expect(await screen.findByText("every 45 min")).toBeInTheDocument();
    document.body.innerHTML = "";
    mount(poller({}, { pollIntervalMinutes: null }));
    await screen.findByText("Last claim");
    expect(screen.queryByText("Poll interval")).not.toBeInTheDocument();
  });

  it("shortens a large reading count as the Atlas tile does", async () => {
    mount(poller({ readings24h: 14_732 }));
    expect(await screen.findByText("14.7k")).toBeInTheDocument();
  });

  it("says when requests are not accepted", async () => {
    mount(poller({}, { acceptsRequests: false }));
    expect(await screen.findByText("not accepting")).toBeInTheDocument();
  });

  it("warns about a stale claim and dims the meter and rows", async () => {
    mount(poller({}, { live: false, receivedAt: now - 3 * 3_600_000 }));
    const line = await screen.findByText(/Not currently polling\. Last claim/);
    expect(line).toHaveClass("text-warn");
    expect(line).toHaveTextContent("3h ago");
    expect(screen.getByRole("img").className).toMatch(/opacity-/);
    expect(card("Alpha").parentElement!.className).toMatch(/opacity-/);
  });
});

describe("NodePollerSection repeaters", () => {
  it("tags each row with its origin and role", async () => {
    mount(poller({ targets: [
      target(),
      target({ nodeId: "n-b", publicKey: key("b"), name: "Bravo", requested: true, role: "standby", rank: 2 }),
      target({ nodeId: "n-c", publicKey: key("c"), name: "Charlie", role: "unassigned", rank: null }),
    ] }));
    await screen.findByText("Alpha");
    expect(within(card("Alpha")).getByText("Own")).toBeInTheDocument();
    expect(within(card("Alpha")).getByText("Poller")).toBeInTheDocument();
    expect(within(card("Bravo")).getByText("Requested")).toBeInTheDocument();
    expect(within(card("Bravo")).getByText("Standby 2")).toBeInTheDocument();
    expect(within(card("Charlie")).getByText("Not assigned")).toBeInTheDocument();
  });

  it.each([
    ["ok", "Answering", "text-green"],
    ["pending", "Waiting for the first poll", "text-text-muted"],
    ["no_reply", "No reply, 3 in a row", "text-warn"],
    ["not_direct", "Not in direct range", "text-danger"],
    ["login_failed", "Login failed", "text-danger"],
    ["admin_stop", "Stopped: repeater gave admin access", "text-danger"],
    ["brand_new", "brand_new", "text-text-muted"],
  ])("labels the %s state", async (state, label, colour) => {
    mount(poller({ targets: [target({ state, misses: 3 })] }));
    expect((await screen.findByText(label)).closest("[data-state]")).toHaveClass(colour);
  });

  it("shows no state line for an empty state", async () => {
    mount(poller({ targets: [target({ state: "" })] }));
    await screen.findByText("Alpha");
    expect(card("Alpha").querySelector("[data-state]")).toBeNull();
  });

  it("shows the reply, signal, reading and what was heard", async () => {
    mount(poller());
    await screen.findByText("Alpha");
    const c = within(card("Alpha"));
    expect(c.getByText("Last reply").nextElementSibling).toHaveTextContent("2m ago");
    expect(c.getByText("SNR").nextElementSibling).toHaveTextContent("11.25");
    expect(c.getByText("Reading").nextElementSibling).toHaveTextContent("3m ago");
    expect(c.getByText("22 adverts heard, 10.40 dB")).toBeInTheDocument();
  });

  it("shows the reply RSSI in the SNR colour, rounded", async () => {
    mount(poller({ targets: [target({ latestReadingRssi: -87.4 })] }));
    await screen.findByText("Alpha");
    const value = within(card("Alpha")).getByText("RSSI").nextElementSibling;
    expect(value).toHaveTextContent(/^-87$/);
    expect(value).toHaveClass("text-text-normal");
  });

  it("shows the RSSI placeholder when it is null or absent", async () => {
    mount(poller({ targets: [target({ latestReadingRssi: null }), target({ nodeId: "n-b", publicKey: key("b"), name: "Bravo" })] }));
    await screen.findByText("Alpha");
    for (const name of ["Alpha", "Bravo"]) {
      const value = within(card(name)).getByText("RSSI").nextElementSibling;
      expect(value).toHaveTextContent("\u2014");
      expect(value).toHaveClass("text-text-normal");
    }
  });

  it("gives a signed reading a Signed chip beside the card's tags, and nothing otherwise", async () => {
    mount(poller({ targets: [
      target({ latestReadingSigned: true }),
      target({ nodeId: "n-b", publicKey: key("b"), name: "Bravo", latestReadingSigned: false }),
      target({ nodeId: "n-c", publicKey: key("c"), name: "Charlie" }),
    ] }));
    await screen.findByText("Alpha");
    const mark = card("Alpha").querySelector("[data-reading-signed]") as HTMLElement;
    expect(mark).toHaveTextContent(/^Signed$/);
    expect(mark).toHaveClass("text-green");
    expect(within(card("Alpha")).getByText("Own").parentElement).toContainElement(mark);
    expect(within(card("Alpha")).getByText("Reading").nextElementSibling).not.toContainElement(mark);
    const trigger = mark.parentElement!;
    expect(trigger).toHaveAttribute("tabindex", "0");
    expect(trigger).toHaveAccessibleDescription(/signed by the observer with its own key/);
    expect(card("Bravo").querySelector("[data-reading-signed]")).toBeNull();
    expect(card("Charlie").querySelector("[data-reading-signed]")).toBeNull();
  });

  it("keeps a claimed observer's tag on its claim, whatever the reading says", async () => {
    mount(poller({ targets: [
      target({ requested: true, latestReadingRequested: false }),
      target({ nodeId: "n-b", publicKey: key("b"), name: "Bravo", requested: false, latestReadingRequested: true }),
    ] }));
    await screen.findByText("Alpha");
    expect(within(card("Alpha")).getByText("Requested")).toBeInTheDocument();
    expect(within(card("Alpha")).queryByText("Own")).not.toBeInTheDocument();
    expect(within(card("Bravo")).getByText("Own")).toBeInTheDocument();
    expect(within(card("Bravo")).queryByText("Requested")).not.toBeInTheDocument();
    expect(document.querySelector("[data-tag-from-reading]")).toBeNull();
  });

  it.each([
    ["foreign", { foreign: true }],
    ["local", null],
  ] as const)("takes a %s poller's tag from its signed reading, or shows none", async (_kind, claim) => {
    const bare = { requested: false, role: "unassigned" as const, rank: null };
    const targets = [
      target({ ...bare, latestReadingRequested: true }),
      target({ ...bare, nodeId: "n-b", publicKey: key("b"), name: "Bravo", latestReadingRequested: false }),
      target({ ...bare, nodeId: "n-c", publicKey: key("c"), name: "Charlie", latestReadingRequested: null }),
      target({ ...bare, nodeId: "n-d", publicKey: key("d"), name: "Delta" }),
    ];
    mount(claim ? poller({ targets }, claim) : { claim: null, readings24h: 4, foreignReadings24h: 4, targets });
    await screen.findByText("Alpha");
    const asked = within(card("Alpha")).getByText("Requested");
    expect(asked).toHaveClass("text-primary");
    expect(asked).toHaveAttribute("data-tag-from-reading");
    expect(asked.parentElement).toHaveAttribute("tabindex", "0");
    expect(asked.parentElement).toHaveAccessibleDescription("From this observer's last signed reading.");
    expect(within(card("Alpha")).queryByText("Own")).not.toBeInTheDocument();
    const own = within(card("Bravo")).getByText("Own");
    expect(own).toHaveClass("text-text-normal");
    expect(own.parentElement).toHaveAccessibleDescription("From this observer's last signed reading.");
    expect(within(card("Bravo")).queryByText("Requested")).not.toBeInTheDocument();
    for (const name of ["Charlie", "Delta"]) {
      expect(within(card(name)).queryByText("Own")).not.toBeInTheDocument();
      expect(within(card(name)).queryByText("Requested")).not.toBeInTheDocument();
    }
  });

  it("says never and no adverts when there is nothing yet", async () => {
    mount(poller({ targets: [target({ lastOk: null, latestReadingAt: null, claimedSnr: null, evidenceCount: 0, evidenceSnr: null })] }));
    await screen.findByText("Alpha");
    const c = within(card("Alpha"));
    expect(c.getAllByText("never")).toHaveLength(2);
    expect(c.getByText("No adverts heard from it")).toBeInTheDocument();
  });

  it("says heard directly without signal data when the adverts carried none", async () => {
    mount(poller({ targets: [target({ evidenceCount: 4, evidenceSnr: null }), target({ publicKey: key("aa"), name: "Bravo", evidenceCount: 1, evidenceSnr: null })] }));
    await screen.findByText("Alpha");
    expect(within(card("Alpha")).getByText("Heard directly 4 times, no signal data")).toBeInTheDocument();
    expect(within(card("Bravo")).getByText("Heard directly once, no signal data")).toBeInTheDocument();
    expect(screen.queryByText(/adverts? heard/)).not.toBeInTheDocument();
    expect(screen.queryByText("No adverts heard from it")).not.toBeInTheDocument();
  });

  it("warns above the slots when the observer's brokers strip signal data", async () => {
    mount(poller({ signalMissing: true, strippingBrokers: ["broker-a"] }));
    const note = await screen.findByRole("note");
    expect(note).toHaveClass("border-warn/30", "bg-warn/10", "text-warn");
    expect(note).toHaveTextContent("Polling without signal data");
    expect(note).toHaveTextContent("This observer's MQTT server strips SNR and RSSI: broker-a");
    expect(note).toHaveTextContent("It can still poll. For a repeater it heard without signal data, it is only picked when no healthy observer with signal data can hear that repeater. Otherwise it stands by as backup.");
    expect(note.compareDocumentPosition(screen.getByText("slots used")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("names every stripping broker", async () => {
    mount(poller({ signalMissing: true, strippingBrokers: ["broker-a", "broker-b"] }));
    expect(await screen.findByRole("note")).toHaveTextContent("This observer's MQTT servers strip SNR and RSSI: broker-a, broker-b");
  });

  it("leaves the election line off the warning for a foreign claim", async () => {
    mount(poller({ signalMissing: true, strippingBrokers: ["broker-a"] }, { foreign: true }));
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Polling without signal data");
    expect(note).toHaveTextContent("This observer's MQTT server strips SNR and RSSI: broker-a");
    expect(note).not.toHaveTextContent(/It can still poll/);
  });

  it("leaves the election line off the warning for a local poller", async () => {
    mount(poller({ claim: null, foreignReadings24h: 9, signalMissing: true, strippingBrokers: ["broker-a"] }));
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Polling without signal data");
    expect(note).toHaveTextContent("This observer's MQTT server strips SNR and RSSI: broker-a");
    expect(note).not.toHaveTextContent(/It can still poll/);
  });

  it("shows no signal warning when the server does not flag it", async () => {
    mount(poller());
    await screen.findByText("Alpha");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByText("Polling without signal data")).not.toBeInTheDocument();
  });

  it("falls back to the key for a nameless repeater", async () => {
    mount(poller({ targets: [target({ name: null })] }));
    const name = await screen.findByText("5be1c07a");
    expect(name).toHaveClass("italic");
  });

  it("opens the node on click only when the repeater is a known node", async () => {
    const { onViewNode } = mount(poller({ targets: [target(), target({ nodeId: null, publicKey: key("b"), name: "Bravo" })] }));
    await screen.findByText("Alpha");
    fireEvent.click(card("Bravo"));
    expect(onViewNode).not.toHaveBeenCalled();
    expect(card("Bravo")).not.toHaveClass("cursor-pointer");
    fireEvent.click(card("Alpha"));
    expect(onViewNode).toHaveBeenCalledWith("n-a");
  });

  it("gives a known repeater a real button named after it, and none to an unknown one", async () => {
    const { onViewNode } = mount(poller({ targets: [target(), target({ nodeId: null, publicKey: key("b"), name: "Bravo" })] }));
    const open = await screen.findByRole("button", { name: "Alpha" });
    expect(open.tagName).toBe("BUTTON");
    expect(open).toHaveAttribute("type", "button");
    expect(card("Alpha")).toContainElement(open);
    expect(screen.queryByRole("button", { name: "Bravo" })).not.toBeInTheDocument();
    // A native button takes focus from the keyboard, and Enter or Space on it is its click.
    open.focus();
    expect(open).toHaveFocus();
    open.click();
    expect(onViewNode).toHaveBeenCalledTimes(1);
    expect(onViewNode).toHaveBeenCalledWith("n-a");
  });
});

describe("NodePollerSection refresh", () => {
  it("reads again every minute while it is open", async () => {
    vi.useFakeTimers();
    mount(poller());
    await tick(10);
    expect(getNodePoller).toHaveBeenCalledTimes(1);
    vi.mocked(getNodePoller).mockResolvedValue(poller({ readings24h: 300 }));
    await tick(59_000);
    expect(getNodePoller).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(getNodePoller).toHaveBeenCalledTimes(2);
    expect(screen.getByText("300")).toBeInTheDocument();
  });

  it("stops asking once the server has said it has no such route", async () => {
    vi.useFakeTimers();
    vi.mocked(getNodePoller).mockRejectedValue({ status: 404 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={client}><NodePollerSection nodeId="n-self" /></QueryClientProvider>);
    await tick(10);
    expect(container).toBeEmptyDOMElement();
    await tick(180_000);
    expect(getNodePoller).toHaveBeenCalledTimes(1);
  });

  it("waits while the tab is hidden", async () => {
    vi.useFakeTimers();
    mount(poller());
    await tick(10);
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await tick(180_000);
    expect(getNodePoller).toHaveBeenCalledTimes(1);
    hidden.mockRestore();
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await tick(60_000);
    expect(vi.mocked(getNodePoller).mock.calls.length).toBeGreaterThan(1);
  });

  it("keeps the data and says it could not refresh when a later read fails, then clears the note", async () => {
    vi.useFakeTimers();
    mount(poller());
    await tick(10);
    expect(screen.queryByText("Could not refresh")).not.toBeInTheDocument();
    vi.mocked(getNodePoller).mockRejectedValue({ status: 500 });
    await tick(60_000);
    expect(screen.getByRole("status")).toHaveTextContent("Could not refresh");
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    vi.mocked(getNodePoller).mockResolvedValue(poller());
    await tick(60_000);
    expect(screen.queryByText("Could not refresh")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });
});

describe("NodePollerSection states", () => {
  it("says so when the radio has no claim", async () => {
    mount({ claim: null, readings24h: 0, targets: [] });
    expect(await screen.findByText("This radio has no polling claim.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("lists a local poller's repeaters with only what a reading tells, under a note", async () => {
    const bare = { role: "unassigned" as const, rank: null, state: "", lastAttempt: null, lastOk: null, claimedSnr: null, evidenceSnr: null, evidenceCount: 0 };
    const { onViewNode } = mount({ claim: null, readings24h: 9, foreignReadings24h: 9, targets: [target({ ...bare, latestReadingRssi: -91.4, latestReadingSigned: true }), target({ ...bare, nodeId: null, publicKey: key("c0ffee11"), name: "Bravo" })] });
    expect(await screen.findByText("Local mode. This observer reports no claim, so slots and login state are not known.")).toBeInTheDocument();
    expect(document.querySelector("[data-claim-tags] [data-chip=local-observer]")).toHaveTextContent("Local");
    // The tag shares the count's row, as the Signed chip does beside a claim's slot count.
    const row = document.querySelector("[data-claim-tags]")!.parentElement!.parentElement!;
    expect(row).toHaveTextContent(/^\d+\s*readings/);
    expect(screen.getByRole("button", { name: /Runs in local mode: it polls repeaters its owner set up by hand and follows no server\./ })).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText("This radio has no polling claim.")).not.toBeInTheDocument();
    expect(screen.queryByText(/no repeaters to list/)).not.toBeInTheDocument();
    const alpha = card("Alpha");
    expect(alpha.parentElement).not.toHaveClass("opacity-50");
    expect(within(alpha).getByText("RSSI")).toBeInTheDocument();
    expect(within(alpha).getByText("-91")).toBeInTheDocument();
    expect(within(alpha).getByText("Reading")).toBeInTheDocument();
    expect(alpha.querySelector("[data-reading-signed]")).not.toBeNull();
    for (const gone of ["Own", "Not assigned", "Last reply", "SNR", "No adverts heard from it", "never"]) expect(within(alpha).queryByText(gone)).not.toBeInTheDocument();
    expect(alpha.querySelector("[data-state]")).toBeNull();
    fireEvent.click(within(alpha).getByRole("button", { name: "Alpha" }));
    expect(onViewNode).toHaveBeenCalledWith("n-a");
    expect(within(card("Bravo")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps the readings-only line when an older server lists no repeaters for it", async () => {
    mount({ claim: null, readings24h: 4, foreignReadings24h: 4, targets: [] });
    expect(await screen.findByText("It sends readings without a polling claim, so there are no repeaters to list.")).toBeInTheDocument();
    expect(screen.getByText("Local")).toBeInTheDocument();
    expect(document.querySelector("[data-target]")).toBeNull();
  });

  it("says so when it polls nothing yet", async () => {
    mount(poller({ targets: [] }, { slots: { max: 8, used: 0, own: 0, requested: 0, free: 8 } }));
    expect(await screen.findByText("It polls no repeaters yet.")).toBeInTheDocument();
    expect(screen.getByRole("img")).toBeInTheDocument();
  });

  it("shows loading, then an alert with a retry on failure", async () => {
    vi.mocked(getNodePoller).mockRejectedValueOnce({ status: 500 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><NodePollerSection nodeId="n-self" /></QueryClientProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the poller.");
    vi.mocked(getNodePoller).mockResolvedValue(poller());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });
});
