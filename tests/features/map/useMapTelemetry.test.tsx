import { afterEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useMapTelemetry } from "../../../src/features/map/useMapTelemetry";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const requests: { signal?: AbortSignal | null; finish: (id: string) => void }[] = [];
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    requests.push({
      signal: init?.signal,
      finish: (nodeId) => resolve(new Response(JSON.stringify({ generatedAt: 1, items: [{ nodeId }] }))),
    });
  })));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { requests, wrapper };
}

afterEach(() => vi.unstubAllGlobals());

it("drops obsolete telemetry reads on a region switch or when hidden, then loads again", async () => {
  const { requests, wrapper } = setup();
  const { rerender, result } = renderHook(
    ({ region, on }) => useMapTelemetry([region], region, on),
    { initialProps: { region: "YKF", on: false }, wrapper },
  );
  expect(requests).toHaveLength(0);
  rerender({ region: "YKF", on: true });
  rerender({ region: "YYZ", on: true });
  expect(requests[0].signal?.aborted).toBe(true);
  rerender({ region: "YYZ", on: false });
  expect(requests[1].signal?.aborted).toBe(true);
  expect(result.current.size).toBe(0);
  rerender({ region: "YYZ", on: true });
  requests[2].finish("new");
  await waitFor(() => expect(result.current.has("new")).toBe(true));
});

it("leaves a shared telemetry read alive until the last map unmounts", () => {
  const { requests, wrapper } = setup();
  const useLayer = () => useMapTelemetry(["YKF"], "YKF", true);
  const a = renderHook(useLayer, { wrapper });
  const b = renderHook(useLayer, { wrapper });
  expect(requests).toHaveLength(1);
  a.unmount();
  expect(requests[0].signal?.aborted).toBe(false);
  b.unmount();
  expect(requests[0].signal?.aborted).toBe(true);
});
