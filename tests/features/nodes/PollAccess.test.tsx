import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AccessChip, AccessValue, GrantHint, PollerKey } from "../../../src/features/nodes/PollAccess";
import type { NodePollerTarget } from "../../../src/features/nodes/types";

const KEY = "22fc297792f0b6ffc0bfcfdb7edb0c0aa14e025a365ec0e342e86e3829cb74b6";
const poller = { observerId: "o1", name: "HOWL" };
const target = (over: Partial<NodePollerTarget>) => ({ publicKey: "ab", role: "poller", ...over }) as NodePollerTarget;

describe("AccessChip", () => {
  it("says base for a guest, full for more, and nothing when the access is not known", () => {
    const { container, rerender } = render(<AccessChip poller={{ ...poller, access: "guest" }} />);
    expect(screen.getByText("Base telemetry")).toHaveAttribute("data-chip", "access-base");
    rerender(<AccessChip poller={{ ...poller, access: "read_only" }} />);
    expect(screen.getByText("Full telemetry")).toHaveAttribute("data-chip", "access-full");
    rerender(<AccessChip poller={{ ...poller, access: "read_write" }} />);
    expect(screen.getByText("Full telemetry")).toBeInTheDocument();
    rerender(<AccessChip poller={poller} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("GrantHint", () => {
  it("gives the grant command for a verified key", () => {
    const { container } = render(<GrantHint poller={{ ...poller, access: "guest", pollKey: KEY, pollKeyVerified: true }} />);
    expect(container.querySelector("[data-grant-hint=grant]")).toBeInTheDocument();
    expect(screen.getByText(`setperm ${KEY} 1`)).toBeInTheDocument();
    expect(screen.getByText(/HOWL polls this repeater as a guest/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy undo" })).toBeInTheDocument();
  });

  it("gives no command for a key the poller has not proven, or none at all", () => {
    const { container, rerender } = render(<GrantHint poller={{ ...poller, access: "guest", pollKey: KEY }} />);
    expect(container.querySelector("[data-grant-hint=unverified]")).toBeInTheDocument();
    expect(container.textContent).not.toContain("setperm");
    rerender(<GrantHint poller={{ ...poller, access: "guest", pollKeyVerified: true }} />);
    expect(container.querySelector("[data-grant-hint=unverified]")).toBeInTheDocument();
    expect(container.textContent).not.toContain("setperm");
  });
});

describe("AccessValue", () => {
  it("names the access, notes a password login, and dashes when unknown", () => {
    const { container, rerender } = render(<AccessValue target={target({ access: "guest", keyMode: "own" })} />);
    expect(screen.getByText("Guest")).toHaveAttribute("data-access", "guest");
    expect(container.textContent).not.toContain("password");
    rerender(<AccessValue target={target({ access: "read_only", keyMode: "password" })} />);
    expect(container.textContent).toBe("Read-only · password");
    rerender(<AccessValue target={target({ access: "read_write" })} />);
    expect(screen.getByText("Read/write")).toBeInTheDocument();
    rerender(<AccessValue target={target({})} />);
    expect(container.textContent).toBe("-");
  });
});

describe("PollerKey", () => {
  it("shows the key, marks it only when verified, and draws nothing without one", () => {
    const { container, rerender } = render(<PollerKey pollKey={KEY} verified />);
    expect(screen.getByText(KEY)).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    rerender(<PollerKey pollKey={KEY} />);
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
    rerender(<PollerKey pollKey={undefined} verified />);
    expect(container).toBeEmptyDOMElement();
  });
});
