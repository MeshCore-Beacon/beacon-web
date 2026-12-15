import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ObserverSummary } from "../../../src/features/observers/ObserverSummary";
import type { Observer } from "../../../src/features/observers/types";
import type { ObserverActivity, TelemetryPoint } from "../../../src/features/stats/types";

const observer = { id: "observer", displayName: "Roof", iata: "YKF", brokers: [], lastStatusAt: Date.now() - 600_000 } as unknown as Observer;

describe("compact observer header", () => {
  it("uses an accessible stale icon and omits the traffic text badge", () => {
    render(<ObserverSummary observer={observer} points={[]} />);
    expect(screen.getByRole("button", { name: "Status is stale" })).toHaveClass("text-warn");
    expect(screen.getByText("Status is stale")).toHaveClass("sr-only");
    expect(screen.queryByText(/No recent recorded packets|Packet freshness unavailable/)).not.toBeInTheDocument();
  });
  it("distinguishes recent and absent status without inventing telemetry", () => {
    const { rerender } = render(<ObserverSummary observer={{ ...observer, lastStatusAt: Date.now() }} points={[]} />);
    expect(screen.getByRole("button", { name: "Recent status" })).toHaveClass("text-green");
    rerender(<ObserverSummary observer={{ ...observer, lastStatusAt: null }} points={[]} />);
    expect(screen.getByRole("button", { name: "No status report" })).toHaveClass("text-text-muted");
  });
});

describe("observer summary card notes", () => {
  it("keeps the status icon and IATA chip on the name row", () => {
    render(<ObserverSummary observer={observer} points={[]} />);
    const row = screen.getByRole("heading", { level: 1 }).parentElement!;
    expect(screen.getByRole("button", { name: "Status is stale" }).parentElement!.parentElement).toBe(row);
    expect(screen.getByText("YKF").parentElement).toBe(row);
  });

  it("labels the last complete hour plainly, without a UTC window", () => {
    const activity = { summary: {
      recordedPackets: 5, lastCompleteHour: 3, lastCompleteHourStart: 0, lastCompleteHourEnd: 3_600_000, latestRecordedAt: null,
    } } as unknown as ObserverActivity;
    render(<ObserverSummary observer={observer} activity={activity} points={[]} />);
    const tile = screen.getByText("Packets last hour").closest("li")!;
    expect(tile).toHaveTextContent("3");
    expect(tile).toHaveClass("text-center");
    expect(screen.queryByText(/UTC/)).not.toBeInTheDocument();
  });

  it("labels the noise tile as the last reading and sets the unit apart from the number", () => {
    const points = [{ noiseFloorDb: -91 } as unknown as TelemetryPoint];
    render(<ObserverSummary observer={observer} points={points} />);
    const tile = screen.getByText("Noise floor").closest("li")!;
    expect(screen.queryByText(/Latest telemetry interval|Latest status/)).not.toBeInTheDocument();
    expect(within(tile).getByText("-91")).not.toHaveClass("text-sm");
    expect(within(tile).getByText("dBm")).toHaveClass("text-sm");
  });
});

describe("observer identity panel", () => {
  const full = {
    ...observer,
    hardwareModel: "Heltec V3",
    firmwareVersion: "v1.16.0-observer-8fa3870",
    softwareVersion: "meshcore/v1.16.0-observer-8fa3870",
    radioFreqMhz: 910.525, radioSf: 7, radioBwKhz: 62.5, radioCr: 5,
    publicKey: "04ebc137a3e94d78c376ee356293343f1751f3d9e023960af02c14c63b839a29",
    firstSeen: Date.now() - 86_400_000,
    brokers: [{ name: "mqtt1", lastSeenAt: Date.now() - 60_000, lastPacketAt: Date.now() - 60_000 }],
  } as unknown as Observer;

  it("lists real broker names in order, each with its own time", () => {
    const at = Date.now() - 60_000;
    const brokers = ["broker-d", "broker-b", "broker-c", "broker-a"].map((name) => ({ name, lastSeenAt: at, lastPacketAt: at }));
    render(<ObserverSummary observer={{ ...full, brokers }} points={[]} />);
    const list = screen.getByText("broker-b").closest("dd")!;
    expect([...list.children].map((el) => el.textContent?.replace(/\d+\w* ago$/, "").trim())).toEqual(["broker-a", "broker-b", "broker-c", "broker-d"]);
    expect(list).toHaveClass("flex-col");
  });

  describe("brokers that strip signal data", () => {
    const HOUR = 3_600_000;
    const broker = (name: string, ageMs: number, stripsSignal?: boolean) => ({ name, lastSeenAt: Date.now() - ageMs, lastPacketAt: Date.now() - ageMs, stripsSignal });
    const row = (name: string) => screen.getByText(name).closest("[data-broker]") as HTMLElement;
    const dot = (name: string) => row(name).querySelector("span[aria-hidden]")!;
    const STRIPS = "broker-b strips SNR and RSSI. Observations and packets that arrive through it will lack signal data. If you want it included, the administrator of that MQTT server has to change its setup.";
    const NONE = "None of this observer's MQTT servers send signal data (SNR and RSSI). Its observations and packets will lack it. If you want it included, the administrator of the MQTT server has to change its setup.";

    it("colours the dot red when gone, yellow when stripping, green otherwise", () => {
      const brokers = [broker("broker-a", HOUR), broker("broker-b", HOUR, true), broker("broker-c", 25 * HOUR), broker("broker-d", 25 * HOUR, true)];
      render(<ObserverSummary observer={{ ...full, brokers }} points={[]} />);
      expect(dot("broker-a")).toHaveClass("bg-green");
      expect(dot("broker-b")).toHaveClass("bg-warn");
      expect(dot("broker-c")).toHaveClass("bg-danger");
      expect(dot("broker-d")).toHaveClass("bg-danger");
    });

    it("explains a stripping broker from a button, closed until asked", () => {
      const brokers = [broker("broker-a", HOUR), broker("broker-b", HOUR, true), broker("broker-d", 25 * HOUR, true)];
      render(<ObserverSummary observer={{ ...full, lastStatusAt: Date.now(), brokers }} points={[]} />);
      expect(within(row("broker-a")).queryByRole("button")).not.toBeInTheDocument();
      expect(within(row("broker-d")).queryByRole("button")).not.toBeInTheDocument();
      const button = within(row("broker-b")).getByRole("button", { name: STRIPS });
      expect(button).toHaveClass("text-warn");
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      fireEvent.click(button);
      expect(screen.getByRole("tooltip")).toHaveTextContent(STRIPS);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      fireEvent.click(button);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.blur(button);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      fireEvent.mouseEnter(button);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.mouseLeave(button.parentElement!);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Recent status" })).toHaveClass("text-green");
    });

    it("warns on the status icon when no heard broker sends signal data", () => {
      const brokers = [broker("broker-a", 25 * HOUR), broker("broker-b", HOUR, true)];
      render(<ObserverSummary observer={{ ...full, lastStatusAt: Date.now(), brokers }} points={[]} />);
      const status = screen.getByRole("button", { name: `Recent status ${NONE}` });
      expect(status).toHaveClass("text-warn");
      fireEvent.click(status);
      expect(screen.getByRole("tooltip")).toHaveTextContent(`Recent status${NONE}`);
    });

    it("warns when the only broker with signal data is seen but delivers no packets", () => {
      const brokers = [{ name: "broker-a", lastSeenAt: Date.now() - HOUR, lastPacketAt: 0 }, broker("broker-b", HOUR, true)];
      render(<ObserverSummary observer={{ ...full, lastStatusAt: Date.now(), brokers }} points={[]} />);
      expect(screen.getByRole("button", { name: `Recent status ${NONE}` })).toHaveClass("text-warn");
      expect(dot("broker-a")).toHaveClass("bg-green");
    });

    it("shows only the status text in the status popover otherwise", () => {
      render(<ObserverSummary observer={{ ...full, brokers: [broker("broker-a", HOUR), broker("broker-b", HOUR, true)] }} points={[]} />);
      const status = screen.getByRole("button", { name: "Status is stale" });
      fireEvent.click(status);
      expect(screen.getByRole("tooltip")).toHaveTextContent(/^Status is stale$/);
    });
  });

  it("puts device details beside the name instead of a separate card", () => {
    render(<ObserverSummary observer={full} points={[]} />);
    const panel = screen.getByRole("region", { name: "Roof" });
    expect(panel).toContainElement(screen.getByRole("heading", { level: 1, name: "Roof" }));
    expect(panel).toHaveTextContent("Heltec V3");
    expect(panel).toHaveTextContent("v1.16.0-observer-8fa3870");
    expect(panel).toHaveTextContent("910.525 MHz");
    expect(panel).not.toHaveTextContent("meshcore/v1.16.0");
    expect(panel).toHaveTextContent("mqtt1");
    expect(panel).toHaveTextContent("1d ago");
  });

  it("shortens the public key but copies all of it", () => {
    const writeText = vi.fn();
    Object.assign(navigator, { clipboard: { writeText } });
    render(<ObserverSummary observer={full} points={[]} />);
    expect(screen.getByText("04ebc137…b839a29")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy public key" }));
    expect(writeText).toHaveBeenCalledWith(full.publicKey);
  });

  it("stacks observer actions in their own column of the header panel", () => {
    render(<ObserverSummary observer={full} points={[]} actions={<><button>Copy link</button><button>Compare with…</button></>} />);
    const panel = screen.getByRole("region", { name: "Roof" });
    const column = within(panel).getByRole("button", { name: "Compare with…" }).parentElement!;
    expect(column).toContainElement(within(panel).getByRole("button", { name: "Copy link" }));
    expect(column).not.toContainElement(screen.getByRole("heading", { level: 1 }));
    expect(column).toHaveClass("sm:flex-col");
  });

  it("labels each detail", () => {
    render(<ObserverSummary observer={full} points={[]} />);
    const panel = screen.getByRole("region", { name: "Roof" });
    const term = (label: string) => within(panel).getByText(label, { selector: "dt" }).nextElementSibling!;
    expect(term("Device")).toHaveTextContent("Heltec V3");
    expect(term("Public key")).toHaveTextContent("04ebc137…b839a29");
    expect(term("Brokers")).toHaveTextContent("mqtt1");
    expect(term("First seen")).toHaveTextContent("1d ago");
  });

  it("keeps a client version that adds information", () => {
    render(<ObserverSummary observer={{ ...full, softwareVersion: "meshcore-mqtt 2.1" }} points={[]} />);
    expect(screen.getByRole("region", { name: "Roof" })).toHaveTextContent("meshcore-mqtt 2.1");
  });
});
