import { useTranslation } from "react-i18next";
import { InfoTip } from "../../components/InfoTip";
import { Timestamp } from "../../components/Timestamp";
import { Tooltip } from "../../components/Tooltip";
import { EmojiText } from "../../components/EmojiText";
import type { NodePollingForeign, TelemetryForeign } from "./types";

// Observers this server does not manage. Not possiblyForeign (a node outside the borders), which is the orange caution chip,
// so these use a dashed neutral outline and no caution glyph.
const TAG = "inline-flex shrink-0 items-center rounded-sm border px-1.5 py-px font-mono text-[10px] font-semibold tracking-wider uppercase";
const OUTSIDE = `${TAG} border-dashed border-text-muted/60 text-text-normal`;

function OutsideTag({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span data-chip="foreign-observer" className={OUTSIDE}>{label}</span>
      <InfoTip text={t("nodeDetail.foreignObserver.info")} />
    </span>
  );
}

export function ForeignObserverTag() {
  const { t } = useTranslation();
  return <OutsideTag label={t("nodeDetail.foreignObserver.tag")} />;
}

// One tag for a telemetry panel, from the server's count of foreign readings behind it.
export function TelemetrySourceTag({ foreign }: { foreign: TelemetryForeign | undefined }) {
  const { t } = useTranslation();
  if (foreign !== "all" && foreign !== "some") return null;
  return <OutsideTag label={t(foreign === "all" ? "nodeDetail.foreignObserver.sourceAll" : "nodeDetail.foreignObserver.sourceSome")} />;
}

export function AlsoCheckedTag() {
  const { t } = useTranslation();
  return <span data-also-checked className={`${OUTSIDE} normal-case tracking-normal`}>{t("nodeDetail.foreignObserver.alsoChecked")}</span>;
}

// There is no failed state: the server drops a claim whose signature does not check out.
export function SignedChip() {
  const { t } = useTranslation();
  return (
    <Tooltip wrap label={t("nodeDetail.foreignObserver.signedHint")} focusable>
      <span data-chip="signed" className={`${TAG} border-green/30 bg-green/8 text-green`}>{t("nodeDetail.foreignObserver.signed")}</span>
    </Tooltip>
  );
}

// The node panel's "Also reported by" group. Each entry opens that observer on its Poller view.
export function AlsoReportedBy({ foreign, onView }: { foreign: NodePollingForeign[]; onView?: (observerId: string) => void }) {
  const { t } = useTranslation();
  if (foreign.length === 0) return null;
  return (
    <div data-also-reported className="mt-2 border-t border-border-subtle pt-2">
      <div className="mb-1 font-mono text-[10px] tracking-wider text-text-dim uppercase">{t("nodeDetail.foreignObserver.alsoReportedBy")}</div>
      <ul className="flex flex-col gap-1">
        {foreign.map((f) => (
          <li key={f.observerId} data-foreign-observer className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-text-muted">
            {onView ? (
              <button type="button" onClick={() => onView(f.observerId)} className="text-primary hover:underline"><EmojiText text={f.name} /></button>
            ) : (
              <span className="text-text-normal"><EmojiText text={f.name} /></span>
            )}
            <ForeignObserverTag />
            {f.signed && <SignedChip />}
            {f.pollHost && <span className="text-text-dim">{t("nodeDetail.foreignObserver.follows", { host: f.pollHost })}</span>}
            {!f.claimed && <span className="text-text-dim">{t("nodeDetail.foreignObserver.readingsOnly")}</span>}
            {f.latestReadingAt != null && <Timestamp value={f.latestReadingAt} className="ml-auto text-text-dim" />}
          </li>
        ))}
      </ul>
    </div>
  );
}
