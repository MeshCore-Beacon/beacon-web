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

// info overrides the foreign note, for a local-mode observer. bare leaves the note to a tip the row already has.
function OutsideTag({ label, info, chip = "foreign-observer", bare = false }: { label: string; info?: string; chip?: "foreign-observer" | "local-observer"; bare?: boolean }) {
  const { t } = useTranslation();
  const tag = <span data-chip={chip} className={OUTSIDE}>{label}</span>;
  if (bare) return tag;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {tag}
      <InfoTip text={info ?? t("nodeDetail.foreignObserver.info")} />
    </span>
  );
}

export function ForeignObserverTag() {
  const { t } = useTranslation();
  return <OutsideTag label={t("nodeDetail.foreignObserver.tag")} />;
}

// source is for a repeater's reporter, the default for the local-mode observer itself.
export function LocalObserverTag({ source = false }: { source?: boolean }) {
  const { t } = useTranslation();
  return <OutsideTag chip="local-observer" label={t("nodeDetail.foreignObserver.localTag")} info={t(source ? "nodeDetail.foreignObserver.localSourceInfo" : "nodeDetail.foreignObserver.localInfo")} />;
}

// One tag for a telemetry panel, from the server's count of foreign readings behind it.
export function TelemetrySourceTag({ foreign, local = false, bare = false }: { foreign: TelemetryForeign | undefined; local?: boolean; bare?: boolean }) {
  const { t } = useTranslation();
  if (foreign !== "all" && foreign !== "some") return null;
  if (local) return <OutsideTag bare={bare} chip="local-observer" label={t(foreign === "all" ? "nodeDetail.foreignObserver.localSourceAll" : "nodeDetail.foreignObserver.localSourceSome")} info={t("nodeDetail.foreignObserver.localSourceInfo")} />;
  return <OutsideTag bare={bare} label={t(foreign === "all" ? "nodeDetail.foreignObserver.sourceAll" : "nodeDetail.foreignObserver.sourceSome")} />;
}

// What a bare source tag's row says about it in its own tip.
export const telemetrySourceInfo = (local: boolean): string => (local ? "nodeDetail.foreignObserver.localSourceInfo" : "nodeDetail.foreignObserver.info");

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
// `also` is false when no poller of this server checks the node, so these are its only sources.
export function AlsoReportedBy({ foreign, onView, also = true }: { foreign: NodePollingForeign[]; onView?: (observerId: string) => void; also?: boolean }) {
  const { t } = useTranslation();
  if (foreign.length === 0) return null;
  return (
    <div data-also-reported className="mt-2 border-t border-border-subtle pt-2">
      <div className="mb-1 font-mono text-[10px] tracking-wider text-text-dim uppercase">{t(also ? "nodeDetail.foreignObserver.alsoReportedBy" : "nodeDetail.foreignObserver.reportedBy")}</div>
      <ul className="flex flex-col gap-1">
        {foreign.map((f) => (
          <li key={f.observerId} data-foreign-observer className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-text-muted">
            {onView ? (
              <button type="button" onClick={() => onView(f.observerId)} className="text-primary hover:underline"><EmojiText text={f.name} /></button>
            ) : (
              <span className="text-text-normal"><EmojiText text={f.name} /></span>
            )}
            {f.local === true ? <LocalObserverTag source /> : <ForeignObserverTag />}
            {f.signed && <SignedChip />}
            {f.pollHost && <span className="text-text-dim">{t("nodeDetail.foreignObserver.follows", { host: f.pollHost })}</span>}
            {!f.claimed && <span className="text-text-dim">{t(f.local === false ? "nodeDetail.foreignObserver.claimStale" : "nodeDetail.foreignObserver.readingsOnly")}</span>}
            {f.latestReadingAt != null && <Timestamp value={f.latestReadingAt} className="ml-auto text-text-dim" />}
          </li>
        ))}
      </ul>
    </div>
  );
}
