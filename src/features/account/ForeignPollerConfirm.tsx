import { useTranslation } from "react-i18next";
import { FormButton } from "../../components/form/FormButton";

// Asked before a request would add a second poll to a repeater an observer this site doesn't manage already checks.
export function ForeignPollerConfirm({ onCancel, onContinue, size, className = "" }: { onCancel: () => void; onContinue: () => void; size?: "md"; className?: string }) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("nodeDetail.foreignObserver.alsoChecked")} data-foreign-confirm className={`flex flex-col gap-2 ${className}`}>
      <p className="text-[13px] text-text-normal">{t("nodeDetail.foreignObserver.confirm")}</p>
      <div className="flex flex-wrap gap-2">
        <FormButton type="button" variant={size ? "solid" : "primary"} size={size} onClick={onContinue}>{t("nodeDetail.foreignObserver.continue")}</FormButton>
        <FormButton type="button" variant={size ? "outline" : "quiet"} size={size} onClick={onCancel}>{t("nodeDetail.foreignObserver.cancel")}</FormButton>
      </div>
    </div>
  );
}
