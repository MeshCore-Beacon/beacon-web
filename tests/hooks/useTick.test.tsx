import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTick } from "../../src/hooks/useTick";

let visibility: DocumentVisibilityState;

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("pauses both cadences and updates every reader immediately on return", () => {
  const a = renderHook(() => useTick());
  const b = renderHook(() => useTick());
  const slow = renderHook(() => useTick(60_000));
  const start = Date.now();
  expect(vi.getTimerCount()).toBe(2);
  setVisibility("hidden");
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(125_000));
  expect(a.result.current).toBe(start);
  expect(slow.result.current).toBe(start);
  setVisibility("visible");
  expect(vi.getTimerCount()).toBe(2);
  for (const hook of [a, b, slow]) expect(hook.result.current).toBe(Date.now());
  a.unmount();
  act(() => vi.advanceTimersByTime(10_000));
  expect(b.result.current).toBe(Date.now());
  expect(slow.result.current).toBe(start + 125_000);
  b.unmount();
  slow.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("starts hidden and leaves no timers after the last hidden reader unmounts", () => {
  setVisibility("hidden");
  const a = renderHook(() => useTick());
  const b = renderHook(() => useTick());
  expect(vi.getTimerCount()).toBe(0);
  a.unmount();
  b.unmount();
  setVisibility("visible");
  expect(vi.getTimerCount()).toBe(0);
});
