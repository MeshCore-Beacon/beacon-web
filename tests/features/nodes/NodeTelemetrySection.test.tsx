import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NodeTelemetrySection from "../../../src/features/nodes/NodeTelemetrySection";
import { getNodePolling, getNodeTelemetry, getServerInfo } from "../../../src/api/client";
import en from "../../../src/i18n/locales/en.json";
import fr from "../../../src/i18n/locales/fr.json";
import sv from "../../../src/i18n/locales/sv.json";
import type { Node, NodePolling, NodeTelemetry } from "../../../src/features/nodes/types";

vi.mock("../../../src/api/client", () => ({
  getNodeTelemetry: vi.fn(),
  getNodePolling: vi.fn(),
  getServerInfo: vi.fn(),
  isNotFound: (e: unknown) => (e as { status?: number } | null)?.status === 404,
}));
// ECharts needs a real canvas; the section's behaviour is in which cards it draws
vi.mock("../../../src/features/stats/EChart", () => ({
  EChart: ({ option }: { option: unknown }) => <div data-testid="chart" data-option={JSON.stringify(option)} />,
}));

const mockTelemetry = vi.mocked(getNodeTelemetry);
const mockPolling = vi.mocked(getNodePolling);
const mockInfo = vi.mocked(getServerInfo);

const node = { id: "n1", nodeTypeName: "repeater" } as Node;
const point = { t: 1_700_000_000_000, readings: 2, batteryMv: 4200, temperatureC: 16, noiseFloorDb: -97, airtimeTxSecs: 1, airtimeRxSecs: 2 };
const tele = (points: NodeTelemetry["points"], polled = true): NodeTelemetry => ({ range: "168h", interval: "6h", polled, untrustedReadings: 0, points });
const polling = (over: Partial<NodePolling> = {}): NodePolling => ({
  polled: true, latestReadingAt: 1_700_000_000_000, poller: { observerId: "obs-1", name: "HOWL V4.2" }, standbys: [], ...over,
});

function renderSection(onViewObserver = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}><NodeTelemetrySection node={node} onViewObserver={onViewObserver} /></QueryClientProvider>,
  );
  return { ...result, onViewObserver };
}

beforeEach(() => {
  mockTelemetry.mockReset();
  mockPolling.mockReset();
  mockInfo.mockReset();
  mockInfo.mockResolvedValue({ serverVersion: "2.3.0" } as never);
});

describe("NodeTelemetrySection", () => {
  it("renders nothing without telemetry and without a poller", async () => {
    mockTelemetry.mockResolvedValue(tele([], false));
    mockPolling.mockResolvedValue(polling({ polled: false, poller: null, latestReadingAt: null }));
    const { container } = renderSection();
    await waitFor(() => expect(mockPolling).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when telemetry is unsupported, even if polling answers", async () => {
    mockTelemetry.mockRejectedValue({ status: 404 });
    mockPolling.mockResolvedValue(polling());
    const { container } = renderSection();
    await waitFor(() => expect(mockPolling).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(mockTelemetry).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing, with no error text, when the first load fails", async () => {
    mockTelemetry.mockRejectedValue({ status: 500 });
    mockPolling.mockResolvedValue(polling());
    const { container } = renderSection();
    await waitFor(() => expect(mockTelemetry).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps the charts and shows one quiet line when a later load fails", async () => {
    mockTelemetry.mockResolvedValue(tele([point]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    await screen.findAllByTestId("chart");
    mockTelemetry.mockRejectedValue({ status: 500 });
    fireEvent.click(screen.getByRole("button", { name: "24h" }));
    expect(await screen.findByText("Failed to load")).toBeInTheDocument();
    expect(screen.getAllByTestId("chart")).toHaveLength(4);
    expect(screen.getAllByText("Failed to load")).toHaveLength(1);
  });

  it("shows one waiting line when a poller is assigned but nothing has arrived", async () => {
    mockTelemetry.mockResolvedValue(tele([], false));
    mockPolling.mockResolvedValue(polling({ polled: false, latestReadingAt: null }));
    renderSection();
    expect(await screen.findByText(/HOWL V4\.2.*waiting for the first reading/)).toBeInTheDocument();
    expect(screen.queryAllByTestId("chart")).toHaveLength(0);
    expect(screen.queryByRole("group", { name: "Telemetry range" })).not.toBeInTheDocument();
  });

  it("draws four charts with full data, defaulting to 7d", async () => {
    mockTelemetry.mockResolvedValue(tele([point]));
    mockPolling.mockResolvedValue(polling({ standbys: [{ observerId: "o2", name: "B", rank: 1 }] }));
    renderSection();
    expect(await screen.findAllByTestId("chart")).toHaveLength(4);
    expect(mockTelemetry.mock.calls[0]?.[1]).toBe("168h");
    expect(screen.getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true");
    const line = screen.getByText("1 standby").closest("[data-poll-line]") as HTMLElement;
    expect(line).toHaveTextContent(/^Polled · .+ · by HOWL V4\.2 · 1 standby$/);
    expect(line.querySelector("[data-fresh]")).toHaveAttribute("data-fresh", "true");
  });

  it("titles the airtime chart as percent of time, in every language", async () => {
    mockTelemetry.mockResolvedValue(tele([{ ...point, counterSpanSecs: 21600 }]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    expect(await screen.findByText("Airtime TX / RX (% of time)")).toBeInTheDocument();
    expect(en.translation.nodeDetail.telemetry.airtime).toBe("Airtime TX / RX (% of time)");
    expect(fr.translation.nodeDetail.telemetry.airtime).toBe("Temps d'antenne TX / RX (% du temps)");
    expect(sv.translation.nodeDetail.telemetry.airtime).toBe("Sändtid TX / RX (% av tiden)");
  });

  it("draws only the charts whose field is present", async () => {
    mockTelemetry.mockResolvedValue(tele([{ t: point.t, readings: 1, batteryMv: 4200, temperatureC: 16 }]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    expect(await screen.findAllByTestId("chart")).toHaveLength(2);
  });

  it("titles and draws the temperature chart in the instance unit", async () => {
    mockInfo.mockResolvedValue({ serverVersion: "2.3.0", display: { temperatureUnit: "f", distanceUnit: "imperial" } } as never);
    mockTelemetry.mockResolvedValue(tele([{ t: point.t, readings: 1, batteryMv: 4200, temperatureC: 20 }]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    expect(await screen.findByText("Temperature (°F)")).toBeInTheDocument();
    const charts = screen.getAllByTestId("chart").map((c) => JSON.parse(c.getAttribute("data-option")!));
    expect(charts.some((o) => o.series[0].data.some((d: number[]) => d[1] === 68))).toBe(true);
  });

  it("titles the temperature chart in Celsius by default", async () => {
    mockTelemetry.mockResolvedValue(tele([point]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    expect(await screen.findByText("Temperature (°C)")).toBeInTheDocument();
  });

  it("links the poller to its observer", async () => {
    mockTelemetry.mockResolvedValue(tele([point]));
    mockPolling.mockResolvedValue(polling());
    const { onViewObserver } = renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "HOWL V4.2" }));
    expect(onViewObserver).toHaveBeenCalledWith("obs-1");
  });

  it("refetches with the chosen range and keeps the control while it loads", async () => {
    mockTelemetry.mockResolvedValue(tele([point]));
    mockPolling.mockResolvedValue(polling());
    renderSection();
    await screen.findAllByTestId("chart");
    mockTelemetry.mockResolvedValue({ ...tele([point]), range: "24h" });
    fireEvent.click(screen.getByRole("button", { name: "24h" }));
    await waitFor(() => expect(mockTelemetry.mock.calls.map((c) => c[1])).toContain("24h"));
    expect(screen.getByRole("button", { name: "24h" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "30d" }));
    await waitFor(() => expect(mockTelemetry.mock.calls.map((c) => c[1])).toContain("720h"));
  });

  describe("foreign observers", () => {
    const lakeside = { observerId: "obs-far", name: "Lakeside", pollHost: "other.example.org", signed: true, claimed: true, latestReadingAt: 1_700_000_000_000 };

    it("adds nothing for a server without the fields", async () => {
      mockTelemetry.mockResolvedValue(tele([point]));
      mockPolling.mockResolvedValue(polling());
      renderSection();
      await screen.findAllByTestId("chart");
      expect(screen.queryByText("Also reported by")).not.toBeInTheDocument();
      expect(screen.queryByText(/foreign/i)).not.toBeInTheDocument();
      expect(screen.queryByText("Also checked by an outside observer")).not.toBeInTheDocument();
    });

    it("lists them under the poller, flags the poller and links each one to its Poller view", async () => {
      mockTelemetry.mockResolvedValue({ ...tele([point]), foreign: "some" });
      const shed = { ...lakeside, observerId: "obs-local", name: "Shed", pollHost: null, signed: false, claimed: false, local: true };
      // A foreign poller that went quiet: its claim is stale, so claimed is false, but it is not local.
      const quiet = { ...lakeside, observerId: "obs-quiet", name: "Quiet", pollHost: null, signed: false, claimed: false, local: false };
      mockPolling.mockResolvedValue(polling({ foreign: [lakeside, shed, quiet] }));
      const { onViewObserver } = renderSection();
      expect(await screen.findByText("Also reported by")).toBeInTheDocument();
      expect(screen.getByText("Also checked by an outside observer")).toBeInTheDocument();
      expect(screen.getByText("Includes foreign readings")).toBeInTheDocument();
      const rows = document.querySelectorAll("[data-foreign-observer]");
      expect(rows).toHaveLength(3);
      expect(rows[2]!.querySelector("[data-chip=local-observer]")).toBeNull();
      expect(rows[2]).toHaveTextContent("Foreign");
      expect(rows[2]).toHaveTextContent("no current claim");
      expect(rows[2]).not.toHaveTextContent("sends readings only");
      expect(rows[0]).toHaveTextContent("Foreign");
      expect(rows[0]).toHaveTextContent("Signed");
      expect(rows[0]).toHaveTextContent("follows other.example.org");
      expect(rows[0]!.querySelector("[data-chip=local-observer]")).toBeNull();
      expect(rows[1]).not.toHaveTextContent("Signed");
      expect(rows[1]).toHaveTextContent("sends readings only");
      expect(rows[1]!.querySelector("[data-chip=local-observer]")).toHaveTextContent("Local");
      expect(rows[1]!.querySelector("[data-chip=foreign-observer]")).toBeNull();
      expect(within(rows[1] as HTMLElement).getByRole("button", { name: /Polled by an observer in local mode, set up by its owner\. This server does not manage it\./ })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Lakeside" }));
      expect(onViewObserver).toHaveBeenCalledWith("obs-far", "poller");
    });

    it("shows the list and no poller for a repeater only foreign observers check", async () => {
      mockTelemetry.mockResolvedValue({ ...tele([point]), foreign: "all" });
      mockPolling.mockResolvedValue(polling({ poller: null, foreign: [lakeside] }));
      renderSection();
      expect(await screen.findByText("Foreign source")).toBeInTheDocument();
      expect(screen.getByText("Lakeside")).toBeInTheDocument();
      expect(screen.queryByText("Also checked by an outside observer")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "HOWL V4.2" })).not.toBeInTheDocument();
    });

    it("calls the source local when every outside reporter sends no claim", async () => {
      const shed = { ...lakeside, observerId: "obs-local", name: "Shed", pollHost: null, signed: false, claimed: false, local: true };
      mockTelemetry.mockResolvedValue({ ...tele([point]), foreign: "all" });
      mockPolling.mockResolvedValue(polling({ poller: null, foreign: [shed] }));
      renderSection();
      expect(await screen.findByText("Local source")).toBeInTheDocument();
      expect(screen.queryByText("Foreign source")).not.toBeInTheDocument();
      expect(screen.queryByText("Foreign")).not.toBeInTheDocument();
    });

    it("shows the list before any reading is stored", async () => {
      mockTelemetry.mockResolvedValue(tele([], false));
      mockPolling.mockResolvedValue(polling({ polled: false, latestReadingAt: null, poller: null, foreign: [lakeside] }));
      renderSection();
      // No poller of this server checks it, so they are not "also".
      expect(await screen.findByText("Reported by")).toBeInTheDocument();
      expect(screen.queryByText("Also reported by")).not.toBeInTheDocument();
      expect(screen.getByText("Lakeside")).toBeInTheDocument();
    });

    it("has every new string in French and Swedish", () => {
      for (const cat of [fr, sv]) {
        const keys = Object.keys(en.translation.nodeDetail.foreignObserver);
        expect(Object.keys(cat.translation.nodeDetail.foreignObserver)).toEqual(keys);
        expect(cat.translation.investigation.via).toBeTruthy();
      }
    });
  });
});
