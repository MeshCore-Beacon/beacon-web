import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Timestamp } from "../../components/Timestamp";
import { CopyButton } from "../../components/CopyButton";
import { formatAbsolute, formatBattery, formatRadioParts, formatUptime, timeAgoParts } from "../../lib/formatters";
import { useTick } from "../../hooks/useTick";
import { observerNoiseFloor } from "./observer-stats";
import { Tooltip } from "../../components/Tooltip";
import { IataChip } from "../../components/IataChip";
import { IconTip } from "../../components/IconTip";
import { brokerHealth, noBrokerSendsSignal } from "./broker-signal";
import type { Observer } from "./types";
import type { ObserverActivity, TelemetryPoint } from "../stats/types";
import { EmojiText } from "../../components/EmojiText";

// Numbers at full size, units and words smaller, so "30d 16h 52m" and "-119 dBm" scan as values.
function Measure({ text }: { text: string }) {
  if (!/\d/.test(text)) return <>{text}</>;
  return <>{text.split(/(-?[\d.,]+)/).filter(Boolean).map((part, i) =>
    /\d/.test(part) ? <span key={i}>{part}</span> : <span key={i} className="text-sm font-semibold text-text-muted">{part}</span>)}</>;
}

const DT = "text-[11px] text-text-dim";
const BROKER_DOT = { gone: "bg-danger", stripped: "bg-warn", ok: "bg-green" } as const;

function AlertIcon({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v6" /><circle cx="12" cy="17" r=".5" fill="currentColor" /></svg>;
}

// compact: the node panel's width. The node summary above it already shows the key and the role chips, so they are left out.
export function ObserverSummary({ observer, activity, points, pending = false, actions, badges, compact = false }: { observer: Observer; activity?: ObserverActivity; points: TelemetryPoint[]; pending?: boolean; actions?: ReactNode; badges?: ReactNode; compact?: boolean }) {
  const { t, i18n } = useTranslation(); const now = useTick();
  const summary = activity?.summary;
  const statusFresh = observer.lastStatusAt != null && now - observer.lastStatusAt < 300_000;
  const noSignal = noBrokerSendsSignal(observer.brokers, now);
  const statusOk = statusFresh && !noSignal;
  const statusText = t(`observerPage.${observer.lastStatusAt == null ? "statusMissing" : statusFresh ? "statusRecent" : "statusStale"}`);
  const reportedNoise = observerNoiseFloor(observer);
  const noise = reportedNoise ?? points.at(-1)?.noiseFloorDb;
  const ago = (at: number) => {
    const { count, unit } = timeAgoParts(at);
    return t("timestamp.ago", { duration: t(`timestamp.unit.${unit}`, { count }) });
  };
  const headingId = useId();
  const radio = formatRadioParts({ freqMhz: observer.radioFreqMhz, sf: observer.radioSf, bwKhz: observer.radioBwKhz, cr: observer.radioCr });
  const client = observer.softwareVersion && !(observer.firmwareVersion && observer.softwareVersion.includes(observer.firmwareVersion)) ? observer.softwareVersion : null;
  const device = ([
    [t("observerPage.model"), observer.hardwareModel],
    [t("observerPage.firmware"), observer.firmwareVersion],
    [t("observerPage.client"), client],
    [t("observerPage.radio"), radio],
  ] as const).filter((item): item is readonly [string, string] => !!item[1]);
  const cards: { key: string; label: string; value: string; title?: string }[] = [
    { key: "records", label: t("observerPage.records"), value: summary?.recordedPackets.toLocaleString(i18n.resolvedLanguage) ?? "—" },
    {
      key: "lastHour",
      label: t("observerPage.packetsLastHour"),
      value: summary?.lastCompleteHour.toLocaleString(i18n.resolvedLanguage) ?? "—",
    },
    {
      key: "lastPacket",
      label: t("observerPage.lastPacket"),
      value: summary?.latestRecordedAt != null ? ago(summary.latestRecordedAt) : "—",
      title: summary?.latestRecordedAt != null ? formatAbsolute(summary.latestRecordedAt) : undefined,
    },
    { key: "battery", label: t("observerPage.battery"), value: observer.batteryLevel != null ? formatBattery(observer.batteryLevel) : "—" },
    { key: "uptime", label: t("observerPage.uptime"), value: observer.uptimeSeconds != null ? formatUptime(observer.uptimeSeconds) : "—" },
    {
      key: "noise",
      label: t("observerPage.noise"),
      value: noise != null && Number.isFinite(noise) ? `${noise.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })} dBm` : "—",
    },
  ];
  const Heading = compact ? "h2" : "h1";
  return <>
    <section aria-labelledby={headingId} className={`flex flex-col gap-3 rounded-lg border border-border bg-bg-surface px-3.5 py-3 ${compact ? "" : "sm:flex-row sm:items-start"}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <Heading id={headingId} className={`min-w-0 break-words font-semibold text-text-bright ${compact ? "text-sm" : "text-lg"}`}><EmojiText text={observer.displayName ?? observer.id.slice(0, 8)} /></Heading>
          <IconTip text={[statusText, noSignal && t("observerPage.noSignalBrokers")]} className={statusOk ? "text-green" : observer.lastStatusAt == null && !noSignal ? "text-text-muted" : "text-warn"}>
            {statusOk ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m7 12 3 3 7-7" /></svg> : <AlertIcon size={16} />}
          </IconTip>
          <IataChip>{observer.iata}</IataChip>
          {!compact && badges}
        </div>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 font-mono text-[12px]">
          {device.length > 0 && <>
            <dt className={DT}>{t("observerPage.deviceInfo")}</dt>
            <dd className="flex flex-wrap gap-1.5 text-text-normal">
              {device.map(([label, value]) => <Tooltip key={label} label={label}><span className="rounded-sm bg-bg-raised px-1.5 py-0.5">{value}</span></Tooltip>)}
            </dd>
          </>}
          {observer.publicKey && !compact && <>
            <dt className={DT}>{t("observerPage.publicKey")}</dt>
            <dd className="flex items-center gap-2">
              <Tooltip label={observer.publicKey}><code className="text-text-normal">{observer.publicKey.slice(0, 8)}…{observer.publicKey.slice(-7)}</code></Tooltip>
              <CopyButton value={observer.publicKey} label={t("observerPage.copy")} copiedLabel={t("observerPage.copied")} ariaLabel={t("observerPage.copyKey")} />
            </dd>
          </>}
          {(observer.brokers ?? []).length > 0 && <>
            <dt className={DT}>{t("observerPage.brokers")}</dt>
            <dd className="flex flex-col gap-y-1 text-text-muted">
              {[...observer.brokers].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })).map((b) => {
                const health = brokerHealth(b, now);
                return (
                  <div key={b.name} data-broker={health} className="flex min-w-0 items-center gap-1.5">
                    <Tooltip label={`${t("observerPage.packetArrival")}: ${b.lastPacketAt > 0 ? ago(b.lastPacketAt) : "—"}`} className="min-w-0 items-center gap-1.5">
                      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${BROKER_DOT[health]}`} />
                      <span className="break-all text-text-normal">{b.name}</span>
                    </Tooltip>
                    {health === "stripped" && <IconTip text={t("observerPage.brokerStripsSignal", { broker: b.name })} className="text-warn"><AlertIcon size={13} /></IconTip>}
                    <Timestamp value={b.lastSeenAt} className="shrink-0" />
                  </div>
                );
              })}
            </dd>
          </>}
          <dt className={DT}>{t("observerPage.firstSeen")}</dt>
          <dd className="text-text-normal">{observer.firstSeen ? <Timestamp value={observer.firstSeen} /> : "—"}</dd>
        </dl>
      </div>
      {actions && <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:w-40 sm:flex-col sm:items-stretch">{actions}</div>}
    </section>
    <ul role="list" aria-label={t("observerPage.metrics")} className={compact ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6"}>
      {cards.map(({ key, label, value, title }) => {
        const shown = <span className={`font-mono font-bold tabular-nums text-text-bright ${compact ? "text-base" : "text-xl sm:text-2xl"}`}><Measure text={value} /></span>;
        return <li key={key} className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-bg-surface text-center ${compact ? "px-1.5 py-2" : "px-2 py-3"}`}>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-text-muted">{label}</span>
          {title ? <Tooltip label={title}>{shown}</Tooltip> : shown}
        </li>;
      })}
    </ul>
    {!summary && !pending && <p className="text-sm text-text-muted">{t("observerPage.summaryMissing")}</p>}
  </>;
}
