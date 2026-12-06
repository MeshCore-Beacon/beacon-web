import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { IconTip } from "../../src/components/IconTip";

const original = window.matchMedia;
afterEach(() => { window.matchMedia = original; });

// No hover-capable pointer, as on a phone.
function setTouch() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: !/hover: hover/.test(query), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

it("names the button with its lines and stays closed until asked", () => {
  render(<IconTip text={["First.", false, "Second."]}><svg /></IconTip>);
  expect(screen.getByRole("button", { name: "First. Second." })).toBeInTheDocument();
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

it("opens on focus or click with a mouse and closes on Escape or blur", () => {
  render(<IconTip text="Note."><svg /></IconTip>);
  const button = screen.getByRole("button", { name: "Note." });
  fireEvent.focus(button);
  expect(screen.getByRole("tooltip")).toHaveTextContent("Note.");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBeInTheDocument();
  fireEvent.blur(button);
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

it("toggles on tap and closes on an outside tap or Escape on touch", () => {
  setTouch();
  render(<div><IconTip text="Note."><svg /></IconTip><span>outside</span></div>);
  const button = screen.getByRole("button", { name: "Note." });
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toHaveTextContent("Note.");
  fireEvent.pointerDown(screen.getByText("outside"));
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});
