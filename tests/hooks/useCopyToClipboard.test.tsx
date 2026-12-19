import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCopyToClipboard } from "../../src/hooks/useCopyToClipboard";

const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  if (original) Object.defineProperty(navigator, "clipboard", original);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.useRealTimers();
});

it.each([true, false])("keeps the latest copy result when the first finishes last (latest succeeded %s)", async (success) => {
  let settle!: () => void;
  const first = new Promise<void>((resolve, reject) => {
    settle = success ? () => reject(new Error("denied")) : resolve;
  });
  writeText.mockReturnValueOnce(first).mockImplementationOnce(async () => {
    if (!success) throw new Error("denied");
  });
  const { result } = renderHook(useCopyToClipboard);
  await act(async () => {
    result.current.copy("old");
    result.current.copy("new");
  });
  const expected = success ? "copied" : "failed";
  expect(result.current.state).toBe(expected);
  act(() => vi.advanceTimersByTime(1000));
  await act(async () => settle());
  expect(result.current.state).toBe(expected);
  act(() => vi.advanceTimersByTime(500));
  expect(result.current.state).toBe("idle");
});

it("does not restart the reset timer after unmount", async () => {
  let finish!: () => void;
  writeText.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
  const { result, unmount } = renderHook(useCopyToClipboard);
  result.current.copy("new");
  unmount();
  const timers = vi.getTimerCount();
  await act(async () => finish());
  expect(vi.getTimerCount()).toBe(timers);
});

it("keeps the failure flash when the clipboard is unavailable", async () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  const { result } = renderHook(useCopyToClipboard);
  await act(async () => result.current.copy("text"));
  expect(result.current.state).toBe("failed");
});
