import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TypeChip, RoleChip, CautionChip } from "../../src/components/NodeChips";

describe("NodeChips", () => {
  it("tints each known type and matches it case-insensitively", () => {
    const { container } = render(<><TypeChip typeName="REPEATER" /><TypeChip typeName="sensor" /></>);
    const [a, b] = [...container.querySelectorAll("[data-chip=type]")];
    expect(a).toHaveClass("text-secondary");
    expect(b).toHaveClass("text-warn");
  });

  it("shows the translated type label, and spaces for an unknown name with underscores", () => {
    render(<><TypeChip typeName="room_server" /><TypeChip typeName="mystery_box" /></>);
    expect(screen.getByText("Room")).toBeInTheDocument();
    expect(screen.getByText("mystery box")).toBeInTheDocument();
    expect(screen.queryByText(/_/)).not.toBeInTheDocument();
  });

  it("draws a glyph-only role chip with an accessible name, and a worded one in the panel", () => {
    const { rerender } = render(<RoleChip role="observer" glyphOnly />);
    expect(screen.getByRole("img", { name: "Observer" })).toBeInTheDocument();
    expect(screen.queryByText("Observer")).not.toBeInTheDocument();
    rerender(<RoleChip role="poller" />);
    expect(screen.getByText("Poller")).toBeInTheDocument();
  });

  it("names a local poller on the dashed outline, with its own info tip on the worded chip", () => {
    const { rerender } = render(<RoleChip role="poller" glyphOnly local />);
    const glyph = screen.getByRole("img", { name: "Local poller" });
    expect(glyph).toHaveClass("border-dashed", "border-text-muted/60");
    expect(glyph).toHaveAttribute("data-local");
    expect(glyph).not.toHaveAttribute("data-foreign");
    rerender(<RoleChip role="poller" local />);
    expect(screen.getByText("Local poller")).toHaveClass("border-dashed");
    expect(screen.getByRole("button", { name: /Runs in local mode: it polls repeaters its owner set up by hand and follows no server\./ })).toBeInTheDocument();
    rerender(<RoleChip role="observer" local />);
    expect(screen.getByText("Observer")).not.toHaveClass("border-dashed");
  });

  it("upper-cases a worded role chip but keeps caution text in normal case", () => {
    render(<><RoleChip role="poller" /><CautionChip>Careful</CautionChip></>);
    expect(screen.getByText("Poller")).toHaveClass("uppercase");
    expect(screen.getByText("Careful")).toHaveClass("text-[#fb923c]");
    expect(screen.getByText("Careful")).not.toHaveClass("uppercase");
  });
});
