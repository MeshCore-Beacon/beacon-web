import { useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getNodesPage, getObserver, getObserverDirectoryPage } from "../../api/client";
import { ACTION_BUTTON_CLASS } from "../../components/action-button";
import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { InfoTip } from "../../components/InfoTip";
import { SearchBar, type SearchFieldOption } from "../../components/SearchBar";
import { Tooltip } from "../../components/Tooltip";
import { useAtlasLimit, useFeatures, useFeaturesLoading } from "../../hooks/useFeatures";
import { useIsMobile, useIsNarrow } from "../../hooks/useMediaQuery";
import { formatHex } from "../../lib/formatters";
import { nodeSearchParams } from "../nodes/node-search";
import type { NodeSummary } from "../nodes/types";
import { observerName } from "../observers/observer-filter";
import { deriveObserverStatus } from "../observers/observer-status";
import type { ObserverDirectoryItem } from "../observers/types";
import { Card } from "../stats/cards";
import { Segmented } from "../stats/Segmented";
import { AtlasCard, type AtlasActions } from "./AtlasCard";
import { ATLAS_FILE_MAX_BYTES, atlasFile, atlasFileName, effectiveRange, homeView, parseAtlas, pinKey, readAtlasFile, resolveObserverNode, withTelemetryTiles, withTiles, withView, type AtlasImport, type AtlasPin, type AtlasRange, type AtlasView, type ObserverTile, type TelemetryTile } from "./atlas";
import { useCardDrag } from "./useCardDrag";
import { useSyncedAtlas } from "./useSyncedAtlas";

const RANGES: AtlasRange[] = ["24h", "3d", "7d"];
const SEARCH_LIMIT = 8;
const SEARCH_MIN = 2;

type ImportNotice = { kind: "invalid" } | { kind: "imported"; count: number; skipped: number };

// Hands the browser a file to save; the object URL is dropped once the download has started.
function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

type Matches =
  | { kind: "node"; items: NodeSummary[]; hasMore: boolean }
  | { kind: "observer"; items: ObserverDirectoryItem[]; hasMore: boolean };

function without(views: Record<string, AtlasView>, key: string): Record<string, AtlasView> {
  const next = { ...views };
  delete next[key];
  return next;
}

// Global by design: pins are radio identities, so the header region picker does not apply here.
export function AtlasPage({ active = true, ...actions }: AtlasActions & { active?: boolean }) {
  const { t } = useTranslation();
  const { saved, update, adjust, storageFailed, synced, observerKeys, notice: syncNotice, clearNotice } = useSyncedAtlas();
  // Same single-row bar the other tabs use on a phone: the search shrinks, nothing wraps.
  const isMobile = useIsMobile();
  // Under 360 px the search takes a row of its own, with the count, range and edit button below.
  const narrow = useIsNarrow();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(false);
  // Nothing left to edit: a card added later must not arrive in edit mode.
  if (editing && saved.pins.length === 0) setEditing(false);
  const [field, setField] = useState("name");
  // Each card keeps the view picked this session; only the pin saves it as where the card opens.
  const [open, setOpen] = useState<Record<string, AtlasView>>({});
  const viewOf = (pin: AtlasPin) => open[pinKey(pin)] ?? homeView(pin);
  const setView = (pin: AtlasPin, view: AtlasView) =>
    setOpen((current) => (view === homeView(pin) ? without(current, pinKey(pin)) : { ...current, [pinKey(pin)]: view }));
  // Switching the field changes what the box means, so stale text must not carry over.
  const changeField = (value: string) => {
    setField(value);
    changeSearch("");
  };

  // Key on the derived params, as the Nodes table does, so a name is never sent as a hex prefix.
  const observerSearch = field === "observer";
  const params = nodeSearchParams(field, search);
  const typed = search.trim();
  const hint = typed.length === 0 ? null
    : typed.length < SEARCH_MIN ? "atlas.searchTooShort"
    : field === "pubkey" && params.pubkeyPrefix === undefined ? "atlas.searchNotHex"
    : null;
  const ready = typed.length > 0 && hint === null;
  const results = useQuery<Matches>({
    queryKey: observerSearch ? ["atlas-search-observers", typed] : ["atlas-search", params.name, params.pubkeyPrefix],
    queryFn: ({ signal }) => observerSearch
      ? getObserverDirectoryPage({ name: typed, limit: SEARCH_LIMIT }, signal).then((page) => ({ kind: "observer", items: page.items, hasMore: page.hasMore }))
      : getNodesPage(undefined, { ...params, limit: SEARCH_LIMIT }, signal).then((page) => ({ kind: "node", items: page.items, hasMore: page.hasMore })),
    enabled: active && ready,
    staleTime: 30_000,
  });

  const limit = useAtlasLimit();
  const infoPending = useFeaturesLoading();
  const full = saved.pins.length >= limit;
  const fields: SearchFieldOption[] = [
    { value: "name", label: t("nodeFilters.fieldName") },
    { value: "pubkey", label: t("nodeFilters.fieldPubkey") },
    { value: "observer", label: t("atlas.fieldObserver") },
  ];
  const { atlas7d } = useFeatures();
  // A saved 7d waits for /info rather than loading as 3d first; a server without 7d then gets 3d.
  const holding = infoPending && saved.range === "7d";
  const range = holding ? saved.range : effectiveRange(saved.range, atlas7d);
  const rangeOptions = RANGES.filter((value) => value !== "7d" || atlas7d || holding).map((value) => ({ value, label: t(`atlas.ranges.${value}`) }));

  // Re-parse so an add goes through the same validation, dedupe and cap as a restore.
  const append = (pin: AtlasPin) =>
    update((value) => parseAtlas(JSON.stringify({ ...value, pins: [...value.pins, pin] })));
  const add = (node: NodeSummary) =>
    append({ kind: "node", id: node.id, publicKey: node.publicKey, name: node.name || "", observerId: node.observerId });
  // An observer whose radio advertises is saved as that node; if the node is pinned already, it
  // just gains the link, so the result reads Saved instead of silently doing nothing.
  const addObserver = useMutation({
    mutationFn: async (row: ObserverDirectoryItem) => {
      const observer = await getObserver(row.id);
      const match = await resolveObserverNode(observer);
      const name = row.displayName || "";
      if (!match) return append({ kind: "observer", observerId: row.id, name });
      const publicKey = match.publicKey.toLowerCase();
      update((value) => value.pins.some((pin) => pin.kind === "node" && pin.publicKey === publicKey)
        ? { ...value, pins: value.pins.map((pin) => (pin.kind === "node" && pin.publicKey === publicKey ? { ...pin, observerId: row.id } : pin)) }
        : parseAtlas(JSON.stringify({ ...value, pins: [...value.pins, { kind: "node", id: match.id, publicKey, name: match.name || name, observerId: row.id }] })));
    },
  });
  // A failed add is about the search it came from; a new search clears it.
  const changeSearch = (value: string) => {
    setSearch(value);
    addObserver.reset();
  };
  const remove = (pin: AtlasPin) =>
    update((value) => ({ ...value, pins: value.pins.filter((other) => pinKey(other) !== pinKey(pin)) }));
  const relink = (pin: AtlasPin, id: string, observerId?: string) =>
    adjust((value) => ({ ...value, pins: value.pins.map((other) => (pinKey(other) === pinKey(pin) && other.kind === "node" ? { ...other, id, observerId } : other)) }));
  const retile = (pin: AtlasPin, tiles: readonly ObserverTile[]) =>
    update((value) => ({ ...value, pins: value.pins.map((other) => (pinKey(other) === pinKey(pin) ? withTiles(other, tiles) : other)) }));
  const retelemetry = (pin: AtlasPin, tiles: readonly TelemetryTile[]) =>
    update((value) => ({ ...value, pins: value.pins.map((other) => (pinKey(other) === pinKey(pin) && other.kind === "node" ? withTelemetryTiles(other, tiles) : other)) }));
  const pinView = (pin: AtlasPin, view: AtlasView) => {
    update((value) => ({ ...value, pins: value.pins.map((other) => (pinKey(other) === pinKey(pin) && other.kind === "node" ? withView(other, view) : other)) }));
    setOpen((current) => without(current, pinKey(pin)));
  };
  // An observer pin whose key now resolves to a node takes that node's place in its own slot, and
  // keeps opening on the Observer view it had.
  const upgrade = (pin: AtlasPin, match: NodeSummary, observerId: string) =>
    adjust((value) => {
      const publicKey = match.publicKey.toLowerCase();
      const tiles = value.pins.find((other) => pinKey(other) === pinKey(pin))?.tiles;
      // Already pinned as a node: that pin takes the observer link, as an Add from search does, and
      // the observer pin's tiles unless it has its own.
      if (value.pins.some((other) => other.kind === "node" && other.publicKey === publicKey)) {
        return { ...value, pins: value.pins
          .filter((other) => pinKey(other) !== pinKey(pin))
          .map((other) => (other.kind === "node" && other.publicKey === publicKey ? { ...other, observerId, ...(!other.tiles && tiles && { tiles }) } : other)) };
      }
      return { ...value, pins: value.pins.map((other) => (pinKey(other) === pinKey(pin)
        ? { kind: "node", id: match.id, publicKey, name: match.name || pin.name, observerId, ...(tiles && { tiles }), view: "observer" }
        : other)) };
    });
  const reorder = (from: number, to: number) =>
    update((value) => {
      const pins = [...value.pins];
      const [moved] = pins.splice(from, 1);
      if (!moved || to < 0 || to >= value.pins.length) return value;
      pins.splice(to, 0, moved);
      return { ...value, pins };
    });
  const drag = useCardDrag(saved.pins.length, reorder);

  // Import replaces the whole Atlas, so a non-empty one asks first.
  const fileInput = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<AtlasImport | null>(null);
  const [notice, setNotice] = useState<ImportNotice | null>(null);
  const applyImport = (result: AtlasImport) => {
    update(() => result.atlas);
    setOpen({});
    setPendingImport(null);
    setNotice({ kind: "imported", count: result.atlas.pins.length, skipped: result.skipped });
  };
  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || infoPending) return;
    setNotice(null);
    setPendingImport(null);
    const result = file.size > ATLAS_FILE_MAX_BYTES ? null : readAtlasFile(await file.text().catch(() => ""), limit);
    if (!result || result.atlas.pins.length === 0) setNotice({ kind: "invalid" });
    else if (saved.pins.length === 0) applyImport(result);
    else setPendingImport(result);
  };
  const cardProps = (index: number) => {
    const props = drag.cardProps(index);
    return { ...props, className: `min-w-0 ${props.className ?? ""}` };
  };
  const pinnedObserver = (id: string) => saved.pins.some((pin) => pin.observerId === id);
  const addButton = (pinned: boolean, label: string, onClick: () => void, busy = false) => (
    <button
      type="button"
      className={ACTION_BUTTON_CLASS}
      disabled={pinned || full || busy}
      aria-label={t(pinned ? "atlas.savedName" : "atlas.addName", { name: label })}
      onClick={onClick}
    >
      {t(pinned ? "atlas.saved" : "atlas.add")}
    </button>
  );
  // Export and Import sit in the toolbar on a wide screen; on a phone they move under the cards so the
  // one-row toolbar keeps its room for search.
  const fileActions = (
    <>
      <Tooltip label={t("atlas.exportHelp")}>
        <button
          type="button"
          className={ACTION_BUTTON_CLASS}
          disabled={saved.pins.length === 0}
          onClick={() => download(atlasFile(saved), atlasFileName())}
        >
          {t("atlas.export")}
        </button>
      </Tooltip>
      <Tooltip label={t("atlas.importHelp")}>
        <button type="button" className={ACTION_BUTTON_CLASS} disabled={infoPending} onClick={() => fileInput.current?.click()}>
          {t("atlas.import")}
        </button>
      </Tooltip>
      <input
        ref={fileInput}
        type="file"
        disabled={infoPending}
        accept="application/json,.json"
        className="hidden"
        aria-label={t("atlas.importFile")}
        onChange={(event) => void chooseFile(event)}
      />
    </>
  );
  const rowClass = "flex items-center justify-between gap-2 border-t border-border-subtle py-1.5 first:border-t-0";

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label={t("tabs.Atlas")}>
      <div
        className={`flex shrink-0 items-center gap-1.5 gap-y-1.5 border-b border-border-subtle bg-bg-base px-4 py-2 ${isMobile && !narrow ? "" : "flex-wrap"}`}
        role="toolbar"
        aria-label={t("atlas.addNodes")}
      >
        <div data-toolbar-search className={narrow ? "flex w-full min-w-0" : "contents"}>
          <SearchBar
            value={search}
            onChange={changeSearch}
            fields={fields}
            field={field}
            onFieldChange={changeField}
            inputLabel={t("atlas.search")}
          />
        </div>
        {!isMobile && <InfoTip text={t("atlas.searchHelp", { min: SEARCH_MIN, limit: limit })} />}
        <span data-toolbar-controls className={`flex shrink-0 items-center gap-2 font-mono text-[11px] text-text-muted ${narrow ? "w-full" : "ml-auto"}`}>
          <Tooltip label={t(synced ? "atlas.syncedToAccount" : "atlas.localOnly")}>
            <span className={`rounded-sm border px-2.5 py-1 ${full ? "border-warn/15 bg-warn/7 text-warn" : "border-border bg-bg-surface"}`}>
              {t(isMobile ? "atlas.savedCountShort" : "atlas.savedCount", { count: saved.pins.length, limit: limit })}
            </span>
          </Tooltip>
          {storageFailed && <span role="status" className="text-warn">{t("atlas.storageFailed")}</span>}
          {!isMobile && fileActions}
          {!isMobile && <span>{t("atlas.range")}</span>}
          <Segmented
            size="xs"
            options={rangeOptions}
            value={range}
            onChange={(range) => update((value) => ({ ...value, range: range as AtlasRange }))}
            ariaLabel={t("atlas.range")}
          />
          {saved.pins.length > 0 && (
            <span data-toolbar-edit className={narrow ? "ml-auto flex" : "contents"}>
            <Tooltip label={t(editing ? "atlas.editDoneHelp" : "atlas.editHelp")}>
              <button
                type="button"
                className={`flex h-[26px] items-center gap-1.5 rounded border px-2 font-mono text-[11px] font-semibold ${editing ? "border-primary bg-primary text-bg-base" : "border-border text-primary hover:bg-bg-raised"}`}
                aria-label={t(editing ? "atlas.editDone" : "atlas.edit")}
                aria-pressed={editing}
                onClick={() => setEditing((value) => !value)}
              >
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
                  <path d="M1.5 9.5l.6-2.4L7.6 1.6l1.8 1.8-5.5 5.5z" />
                </svg>
                {!isMobile && t(editing ? "atlas.editDone" : "atlas.editShort")}
              </button>
            </Tooltip>
            </span>
          )}
        </span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex w-full min-w-0 flex-col gap-3.5 p-4">
          {pendingImport && (
            <div role="alertdialog" aria-label={t("atlas.importTitle")} className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/30 bg-warn/7 px-3.5 py-2.5 font-mono text-xs text-text-normal">
              <span className="min-w-0 flex-1">
                {t("atlas.importConfirm", { count: saved.pins.length, incoming: pendingImport.atlas.pins.length })}
              </span>
              <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => applyImport(pendingImport)}>
                {t("atlas.importReplace")}
              </button>
              <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => setPendingImport(null)}>
                {t("atlas.importCancel")}
              </button>
            </div>
          )}
          {syncNotice && (
            <p role="status" className="flex items-center gap-2 font-mono text-xs text-text-muted">
              <span>{syncNotice}</span>
              <button type="button" className={ACTION_BUTTON_CLASS} onClick={clearNotice}>
                {t("common.close")}
              </button>
            </p>
          )}
          {notice && (
            <p role="status" className={`flex items-center gap-2 font-mono text-xs ${notice.kind === "invalid" ? "text-danger" : "text-text-muted"}`}>
              <span>
                {notice.kind === "invalid" ? t("atlas.importInvalid")
                  : [t("atlas.imported", { count: notice.count }), notice.skipped > 0 && t("atlas.importSkipped", { count: notice.skipped })].filter(Boolean).join(" ")}
              </span>
              <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => setNotice(null)}>
                {t("common.close")}
              </button>
            </p>
          )}
          {typed.length > 0 && (
            <Card title={t("atlas.matches")}>
              <div className="font-mono text-xs">
                {hint ? (
                  <p className="text-text-muted">{t(hint, { min: SEARCH_MIN })}</p>
                ) : results.isPending ? (
                  <p role="status" className="text-text-muted">{t("common.loading")}</p>
                ) : results.isError ? (
                  <p role="alert" className="text-danger">
                    {t("common.loadFailed")}{" "}
                    <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => void results.refetch()}>
                      {t("observerPage.retry")}
                    </button>
                  </p>
                ) : results.data.items.length === 0 ? (
                  <p className="text-text-muted">{t("common.noMatches")}</p>
                ) : results.data.kind === "node" ? (
                  <ul>
                    {results.data.items.map((node) => {
                      const pinned = saved.pins.some((pin) => pin.kind === "node" && pin.publicKey === node.publicKey.toLowerCase());
                      const label = node.name ?? formatHex(node.id);
                      return (
                        <li key={node.publicKey} className={rowClass}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className={`truncate ${node.name ? "text-text-bright" : "italic text-text-dim"}`}>{label}</span>
                            <Badge variant="default">{node.nodeTypeName}</Badge>
                            {node.isObserver && <Badge variant="default">{t("atlas.observerBadge")}</Badge>}
                            {node.isPoller && <Badge variant="default">{t("atlas.pollerBadge")}</Badge>}
                            <Tooltip label={node.publicKey}>
                              <code className="text-text-dim">{formatHex(node.publicKey)}</code>
                            </Tooltip>
                          </span>
                          {addButton(pinned, label, () => add(node))}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <ul>
                    {results.data.items.map((row) => {
                      const label = observerName(row);
                      const online = deriveObserverStatus(row) === "online";
                      return (
                        <li key={row.id} className={rowClass}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${online ? "bg-green" : "bg-text-dim/30"}`} />
                            <span className={`truncate ${row.displayName ? "text-text-bright" : "italic text-text-dim"}`}>{label}</span>
                            {row.observerType && <Badge variant="default">{row.observerType}</Badge>}
                          </span>
                          {addButton(pinnedObserver(row.id), label, () => addObserver.mutate(row), addObserver.isPending)}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {addObserver.isError && <p role="alert" className="mt-1 text-danger">{t("common.loadFailed")}</p>}
                {results.data?.hasMore && !hint && (
                  <p className="mt-1 text-text-muted">{t("atlas.refine", { limit: SEARCH_LIMIT })}</p>
                )}
                {full && !hint && <p className="mt-1 text-warn">{t("atlas.limitReached", { limit: limit })}</p>}
              </div>
            </Card>
          )}
          {saved.pins.length === 0 ? (
            <EmptyState title={t("atlas.emptyTitle")} subtitle={t("atlas.emptyDescription", { limit: limit })} />
          ) : (
            <div className="grid gap-3.5 grid-cols-[repeat(auto-fill,minmax(min(380px,100%),1fr))]">
              {saved.pins.map((pin, index) => (
                <div key={pinKey(pin)} data-atlas-card {...cardProps(index)}>
                  <AtlasCard
                    pin={pin}
                    observerKey={pin.kind === "observer" ? observerKeys[pin.observerId] : undefined}
                    range={range}
                    active={active && !holding}
                    view={viewOf(pin)}
                    home={homeView(pin)}
                    onPinView={(view) => pinView(pin, view)}
                    onViewChange={(view) => setView(pin, view)}
                    onRemove={() => remove(pin)}
                    onResolved={(id, observerId) => relink(pin, id, observerId)}
                    onUpgrade={(match, observerId) => upgrade(pin, match, observerId)}
                    onTilesChange={(tiles) => retile(pin, tiles)}
                    onTelemetryTilesChange={(tiles) => retelemetry(pin, tiles)}
                    handle={drag.handleProps(index)}
                    editing={editing && saved.pins.length > 0}
                    {...actions}
                  />
                </div>
              ))}
            </div>
          )}
          {isMobile && <div className="flex items-center justify-end gap-2">{fileActions}</div>}
        </div>
      </div>
    </section>
  );
}
