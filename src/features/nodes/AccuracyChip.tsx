import { useTranslation } from "react-i18next";
import { VARIANT_CLASSES } from "../../components/badge-utils";
import { Tooltip } from "../../components/Tooltip";
import { accuracyText } from "./accuracyText";

// A gas sensor's calibration status, 0 to 3, with what it means on hover or tap. `compact` is the
// figure alone, for a tile's corner; its tip then says the status in words first.
export function AccuracyChip({ accuracy, compact = false }: { accuracy: number; compact?: boolean }) {
  const { t } = useTranslation();
  const size = compact ? "px-1 py-px text-[9px]" : "px-1.5 py-0.5 text-[10px]";
  const status = accuracyText(t, accuracy);
  const help = t("nodeDetail.telemetry.accuracyHelp");
  return (
    <Tooltip wrap focusable label={compact ? <><span className="block font-semibold">{status}</span><span className="mt-1.5 block">{help}</span></> : help}>
      <span data-accuracy={accuracy} className={`inline-flex cursor-help items-center whitespace-nowrap rounded-sm border font-mono font-semibold uppercase tracking-wider ${size} ${VARIANT_CLASSES[accuracy >= 3 ? "live" : "stale"]}`}>
        {compact ? `${Math.min(accuracy, 3)}/3` : status}
      </span>
    </Tooltip>
  );
}
