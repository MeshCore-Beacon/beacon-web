import { useTranslation } from "react-i18next";
import { CopyButton } from "../../components/CopyButton";
import type { NodePolling, NodePollerTarget } from "./types";

type Poller = NonNullable<NodePolling["poller"]>;

const CHIP = "inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-px font-mono text-[10px] font-semibold tracking-wider uppercase";

export function PolledChip() {
  const { t } = useTranslation();
  return (
    <span data-chip="polled" className={`${CHIP} border-green/30 bg-green/8 text-green`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-green" />
      {t("nodeDetail.telemetry.polledShort")}
    </span>
  );
}

// What the poller's login was given. Guest access gets the note on how to share more, under the chips.
export function AccessChip({ poller }: { poller: Poller }) {
  const { t } = useTranslation();
  if (!poller.access) return null;
  if (poller.access !== "guest") {
    return <span data-chip="access-full" className={`${CHIP} border-green/30 bg-green/8 text-green`}>{t("nodeDetail.telemetry.access.full")}</span>;
  }
  return <span data-chip="access-base" className={`${CHIP} border-warn/40 bg-warn/8 text-warn`}>{t("nodeDetail.telemetry.access.base")}</span>;
}

// How the repeater's admin can let the poller read every sensor. Shown only for a key the observer has proven.
export function GrantHint({ poller }: { poller: Poller }) {
  const { t } = useTranslation();
  const key = poller.pollKey;
  if (!key || !poller.pollKeyVerified) {
    return (
      <div data-grant-hint="unverified" className="mt-2 rounded border border-border-subtle bg-bg-raised px-2.5 py-2 font-mono text-[11px] leading-relaxed text-text-muted">
        {t("nodeDetail.telemetry.access.unverified", { name: poller.name })}
      </div>
    );
  }
  const grant = `setperm ${key} 1`;
  const revoke = `setperm ${key} 0`;
  const points = ["runBy", "gives", "reads", "cannot", "location", "lasts"] as const;
  return (
    <div data-grant-hint="grant" className="mt-2 rounded border border-border-subtle bg-bg-raised px-2.5 py-2 font-mono text-[11px] leading-relaxed">
      <p className="text-text-normal">{t("nodeDetail.telemetry.access.intro", { name: poller.name })}</p>
      <div className="mt-2 flex items-start gap-2 rounded border border-border bg-bg-base px-2 py-1.5">
        <code className="min-w-0 flex-1 break-all text-text-bright">{grant}</code>
        <CopyButton value={grant} />
      </div>
      <details className="group/why mt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[10px] font-semibold tracking-wider text-text-muted uppercase [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="text-[9px] text-text-dim transition-transform group-open/why:rotate-90">▸</span>
          {t("nodeDetail.telemetry.access.what")}
        </summary>
        <ul className="mt-1.5 flex flex-col gap-1.5 text-text-muted">
          {points.map((p) => (
            <li key={p}>
              <span className="text-text-normal">{t(`nodeDetail.telemetry.access.${p}Label`)}</span>{" "}
              {t(`nodeDetail.telemetry.access.${p}`, { name: poller.name })}
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-text-dim">
          <span>{t("nodeDetail.telemetry.access.undo")}</span>
          <CopyButton value={revoke} label={t("nodeDetail.telemetry.access.copyUndo")} />
        </div>
      </details>
    </div>
  );
}

const ACCESS_TEXT = { guest: "text-warn", read_only: "text-green", read_write: "text-warn" } as const;

// What a repeater gave this poller, on its card in the Poller view.
export function AccessValue({ target }: { target: NodePollerTarget }) {
  const { t } = useTranslation();
  const access = target.access;
  if (!access) return <span className="text-text-dim">-</span>;
  const label = access === "guest" ? t("nodeDetail.pollerView.accessGuest") : access === "read_only" ? t("nodeDetail.pollerView.accessReadOnly") : t("nodeDetail.pollerView.accessReadWrite");
  return (
    <span data-access={access} className={ACCESS_TEXT[access]}>
      {label}
      {target.keyMode === "password" && <span className="font-normal text-text-muted"> · {t("nodeDetail.pollerView.accessPassword")}</span>}
    </span>
  );
}

// The poller's own key, for its owner to hand to a repeater's admin.
export function PollerKey({ pollKey, verified, className = "" }: { pollKey: string | null | undefined; verified?: boolean; className?: string }) {
  const { t } = useTranslation();
  if (!pollKey) return null;
  return (
    <div data-poll-key className={`font-mono ${className}`}>
      <div className="flex items-center gap-2 text-[10px] font-medium tracking-wider text-text-dim uppercase">
        <span>{t("nodeDetail.pollerView.pollingKey")}</span>
        {verified && <span className={`${CHIP} border-green/30 bg-green/8 text-green`}>{t("nodeDetail.pollerView.keyVerified")}</span>}
      </div>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-text-bright">
        <span className="min-w-0 truncate">{pollKey}</span>
        <CopyButton value={pollKey} className="shrink-0" />
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-text-muted">{t("nodeDetail.pollerView.pollingKeyNote")}</p>
    </div>
  );
}
