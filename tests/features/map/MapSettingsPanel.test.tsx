import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { MapSettingsPanel } from "../../../src/features/map/MapSettingsPanel";
import { PacketFlowButton } from "../../../src/features/map/PacketFlowButton";
import i18n from "../../../src/i18n";

function mount() {
  render(<>
    <MapSettingsPanel styleId="dark" onStyleChange={() => {}} typeFilter="" onTypeChange={() => {}}
      clustered onClusteredChange={() => {}} neighborLines="selected" onNeighborLinesChange={() => {}}
      borders onBordersChange={() => {}} terrain={false} onTerrainChange={() => {}} buildShareParams={() => ({})} />
    <PacketFlowButton active={false} onToggle={() => {}} />
  </>);
}

describe("map settings", () => {
  it("renders in English", () => {
    mount();
    expect(screen.getByText("Map Settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Repeater" })).toBeInTheDocument();
    expect(screen.getByText("fainter = heard longer ago")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play live map packet flow" })).toHaveTextContent("Live Map");
  });

  it("renders in French", async () => {
    await i18n.changeLanguage("fr");
    mount();
    expect(screen.getByText("Paramètres de la carte")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Répéteur" })).toBeInTheDocument();
    expect(screen.getByText("Contour de zone")).toBeInTheDocument();
    expect(screen.getByText("Relief")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lancer le flux de paquets en direct sur la carte" })).toHaveTextContent("Carte en direct");
  });

  it("shows clustering off and disabled with a note while Live Map is on", async () => {
    await i18n.changeLanguage("en");
    const onClusteredChange = vi.fn();
    render(
      <MapSettingsPanel styleId="dark" onStyleChange={() => {}} typeFilter="" onTypeChange={() => {}}
        clustered onClusteredChange={onClusteredChange} neighborLines="selected" onNeighborLinesChange={() => {}}
        borders onBordersChange={() => {}} terrain={false} onTerrainChange={() => {}} buildShareParams={() => ({})} liveMap />,
    );
    const group = screen.getByRole("group", { name: "Clustering" });
    const off = within(group).getByRole("button", { name: "Off" });
    expect(off).toHaveAttribute("aria-pressed", "true");
    expect(off).toBeDisabled();
    expect(screen.getByText("Off while Live Map is on")).toBeInTheDocument();
    fireEvent.click(within(group).getByRole("button", { name: "On" }));
    expect(onClusteredChange).not.toHaveBeenCalled();
  });

  it("disables all-node neighbour lines with a note while Live Map is on", async () => {
    await i18n.changeLanguage("en");
    const onNeighborLinesChange = vi.fn();
    render(
      <MapSettingsPanel styleId="dark" onStyleChange={() => {}} typeFilter="" onTypeChange={() => {}}
        clustered onClusteredChange={() => {}} neighborLines="on" onNeighborLinesChange={onNeighborLinesChange}
        borders onBordersChange={() => {}} terrain={false} onTerrainChange={() => {}} buildShareParams={() => ({})} liveMap />,
    );
    const group = screen.getByRole("group", { name: "Neighbor lines" });
    const on = within(group).getByRole("button", { name: "On" });
    expect(on).toBeDisabled();
    expect(within(group).getByRole("button", { name: "Selected" })).toHaveAttribute("aria-pressed", "true");
    expect(within(group).getByRole("button", { name: "Off" })).toBeEnabled();
    expect(screen.getByText("All lines are off while Live Map is on")).toBeInTheDocument();
    fireEvent.click(on);
    expect(onNeighborLinesChange).not.toHaveBeenCalled();
    fireEvent.click(within(group).getByRole("button", { name: "Off" }));
    expect(onNeighborLinesChange).toHaveBeenCalledWith("off");
  });

  it("shows terrain off and reports a switch to on", async () => {
    await i18n.changeLanguage("en");
    const onTerrainChange = vi.fn();
    render(
      <MapSettingsPanel styleId="dark" onStyleChange={() => {}} typeFilter="" onTypeChange={() => {}}
        clustered onClusteredChange={() => {}} neighborLines="selected" onNeighborLinesChange={() => {}}
        borders={false} onBordersChange={() => {}} terrain={false} onTerrainChange={onTerrainChange} buildShareParams={() => ({})} />,
    );
    const group = screen.getByRole("group", { name: "3D terrain and hillshade" });
    expect(within(group).getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(group).getByRole("button", { name: "On" }));
    expect(onTerrainChange).toHaveBeenCalledWith(true);
  });
});

describe("telemetry row", () => {
  const base = { styleId: "dark", onStyleChange: () => {}, typeFilter: "", onTypeChange: () => {}, clustered: true, onClusteredChange: () => {}, neighborLines: "selected" as const, onNeighborLinesChange: () => {}, borders: false, onBordersChange: () => {}, terrain: false, onTerrainChange: () => {}, buildShareParams: () => ({}) };

  it("is absent without onTelemetryChange", async () => {
    await i18n.changeLanguage("en");
    render(<MapSettingsPanel {...base} />);
    expect(screen.queryByRole("group", { name: "Show battery and temperature on the map" })).toBeNull();
  });

  it("shows and reports On when onTelemetryChange is passed", async () => {
    await i18n.changeLanguage("en");
    const onTelemetryChange = vi.fn();
    render(<MapSettingsPanel {...base} telemetry={false} onTelemetryChange={onTelemetryChange} />);
    const group = screen.getByRole("group", { name: "Show battery and temperature on the map" });
    fireEvent.click(within(group).getByRole("button", { name: "On" }));
    expect(onTelemetryChange).toHaveBeenCalledWith(true);
  });
});

describe("pollers only toggle", () => {
  it("reports On and reflects the current state", async () => {
    await i18n.changeLanguage("en");
    const onPollersOnlyChange = vi.fn();
    render(
      <MapSettingsPanel styleId="dark" onStyleChange={() => {}} typeFilter="" onTypeChange={() => {}}
        clustered onClusteredChange={() => {}} neighborLines="selected" onNeighborLinesChange={() => {}}
        borders={false} onBordersChange={() => {}} terrain={false} onTerrainChange={() => {}} buildShareParams={() => ({})}
        pollersOnly={false} onPollersOnlyChange={onPollersOnlyChange} />,
    );
    const group = screen.getByRole("group", { name: "Pollers only" });
    expect(within(group).getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(group).getByRole("button", { name: "On" }));
    expect(onPollersOnlyChange).toHaveBeenCalledWith(true);
  });
});

describe("map settings layout", () => {
  // jsdom has no layout, so this pins the classes that keep a tall panel inside the map.
  it("caps the open panel to the map's height and scrolls its settings inside it", async () => {
    await i18n.changeLanguage("en");
    mount();
    const toggle = screen.getByRole("button", { name: /Map Settings/ });
    if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
    const panel = toggle.parentElement!;
    expect(panel.className).toContain("max-h-[calc(100%-1.5rem)]");
    const body = toggle.nextElementSibling!;
    expect(body.className).toContain("overflow-y-auto");
    expect(body.className).toContain("overscroll-contain");
  });
});
