import { it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "../../../src/i18n";
import { ObserverPicker } from "../../../src/features/observers/ObserverPicker";
import { getObserversPage } from "../../../src/api/client";

vi.mock("../../../src/hooks/useRegion", () => ({ useRegion: () => ({ regionKey: "YOW", iatas: ["YOW"] }) }));
vi.mock("../../../src/api/client", () => ({ getObserversPage: vi.fn(async () => ({ items: [], hasMore: false })) }));

beforeEach(() => { vi.mocked(getObserversPage).mockClear(); });

function view(id: string, name: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ObserverPicker id={id} name={name} onSelect={vi.fn()} />
    </QueryClientProvider>,
  );
}

it("shows the placeholder name, not the dropdown's default All label, before a partner is chosen", () => {
  view("", "Choose an observer to compare…");
  const trigger = screen.getByRole("button", { name: /Choose an observer to compare…/ });
  expect(trigger).not.toHaveTextContent("All");
});

it("keeps a trailing space visible while typing and trims only the query sent to the server", async () => {
  vi.useFakeTimers();
  try {
    view("", "Choose an observer");
    fireEvent.click(screen.getByRole("button", { name: /Choose an observer/ }));
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "Node " } });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(input).toHaveValue("Node ");
    expect(getObserversPage).toHaveBeenCalledWith(["YOW"], { name: "Node", limit: 50 }, expect.any(AbortSignal));
  } finally {
    vi.useRealTimers();
  }
});

it("opens one searchable list and selects a result", async () => {
  vi.mocked(getObserversPage).mockResolvedValue({ items: [{ id: "o1", displayName: "Rooftop", iata: "YOW", status: "online" }], hasMore: false, nextCursor: null } as never);
  const onSelect = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ObserverPicker id="" name="Choose" label="Partner" onSelect={onSelect} /></QueryClientProvider>);
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Partner: Choose" }));
  expect(screen.getByRole("searchbox")).toHaveFocus();
  fireEvent.click(await screen.findByRole("option", { name: /Rooftop.*YOW/ }));
  expect(onSelect).toHaveBeenCalledWith("o1");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("never selects stale results while typing or waiting for the next observer page", async () => {
  const onSelect = vi.fn();
  const page = (id: string) => ({ items: [{ id, displayName: id, iata: "YOW", status: "online" }], hasMore: false, nextCursor: null } as never);
  let finish!: (data: Awaited<ReturnType<typeof getObserversPage>>) => void;
  vi.mocked(getObserversPage)
    .mockResolvedValueOnce(page("Rooftop"))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><ObserverPicker id="" name="Choose" label="Partner" onSelect={onSelect} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Partner: Choose" }));
  await screen.findByRole("option", { name: /Rooftop/ });
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "Hill" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSelect).not.toHaveBeenCalled();
  await waitFor(() => expect(getObserversPage).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSelect).not.toHaveBeenCalled();
  finish(page("Hill"));
  await screen.findByRole("option", { name: /Hill/ });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSelect).toHaveBeenCalledWith("Hill");
});

it("aborts an unfinished lookup when the picker closes", async () => {
  vi.mocked(getObserversPage).mockImplementationOnce(() => new Promise(() => {}));
  view("", "Choose an observer");
  const trigger = screen.getByRole("button", { name: /Choose an observer/ });
  fireEvent.click(trigger);
  const signal = vi.mocked(getObserversPage).mock.calls[0][2];
  expect(signal?.aborted).toBe(false);
  fireEvent.click(trigger);
  await waitFor(() => expect(signal?.aborted).toBe(true));
});
