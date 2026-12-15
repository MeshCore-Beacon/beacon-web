import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TraceList } from "../../../src/features/traces/TraceList";
import { TraceDetailPanel } from "../../../src/features/traces/TraceDetailPanel";

vi.mock("../../../src/hooks/useRegion", () => ({
  useRegion: () => ({ iatas: undefined, regionKey: "*", isResolved: true }),
}));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const reads: { url: URL; signal?: AbortSignal | null }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      reads.push({ url: new URL(url), signal: init?.signal });
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }),
  );
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { reads, wrapper };
}

afterEach(() => vi.unstubAllGlobals());

it("cancels the old list when the type changes and the active list when Traces closes", async () => {
  const { reads, wrapper } = setup();
  const view = render(<TraceList onAnalyze={() => {}} />, { wrapper });
  await waitFor(() => expect(reads).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Ping" }));
  await waitFor(() => expect(reads).toHaveLength(2));
  expect(reads[1].url.searchParams.get("type")).toBe("PING");
  expect(reads[0].signal?.aborted).toBe(true);
  expect(reads[1].signal?.aborted).toBe(false);
  view.unmount();
  expect(reads[1].signal?.aborted).toBe(true);
});

it("shares a detail read until the last panel switches tag or closes", async () => {
  const { reads, wrapper } = setup();
  const panel = (tag: string) => <TraceDetailPanel tag={tag} onClose={() => {}} onAnalyze={() => {}} />;
  const view = render(<>{panel("aa")}{panel("aa")}</>, { wrapper });
  await waitFor(() => expect(reads).toHaveLength(1));
  view.rerender(<>{panel("aa")}</>);
  expect(reads[0].signal?.aborted).toBe(false);
  view.rerender(<>{panel("bb")}</>);
  await waitFor(() => expect(reads).toHaveLength(2));
  expect(reads[1].url.pathname).toMatch(/\/traces\/bb$/);
  expect(reads[0].signal?.aborted).toBe(true);
  view.unmount();
  expect(reads[1].signal?.aborted).toBe(true);
});
