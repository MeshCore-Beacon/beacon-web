import { useTranslation } from "react-i18next";
import { FoldSection, Field } from "../../components/DetailPanel";
import { formatAbsolute } from "../../lib/formatters";
import { Timestamp } from "../../components/Timestamp";
import { useDisplayUnits } from "../../hooks/useFeatures";
import { formatKm } from "../../lib/units";
import type { MeshMapperRepeater, MeshMapperScope } from "./types";

function ScopeRow({ scope }: { scope: MeshMapperScope }) {
  const { t } = useTranslation();
  const how = [
    scope.observedPackets != null ? t("nodeDetail.observedPackets", { count: scope.observedPackets }) : scope.observedAt != null ? t("nodeDetail.observed") : null,
    scope.reportedAt != null ? t("nodeDetail.reported") : null,
    scope.uploadedAt != null ? t("nodeDetail.uploaded") : null,
  ].filter(Boolean).join(" · ");
  const latest = Math.max(scope.observedAt ?? 0, scope.reportedAt ?? 0, scope.uploadedAt ?? 0);
  return (
    <div className="flex items-baseline gap-2 min-w-0">
      <span className="text-text-normal shrink-0" title={scope.scope}>{scope.scope}</span>
      {how && <span className="text-text-muted text-[11px] truncate min-w-0">{how}</span>}
      {latest > 0 && <Timestamp value={latest} className="ml-auto shrink-0 text-text-dim text-[11px]" />}
    </div>
  );
}

export function MeshMapperSection({ mm }: { mm: MeshMapperRepeater }) {
  const { t, i18n } = useTranslation();
  const { distance } = useDisplayUnits();
  const { site, defaultScope } = mm;
  const rangeKind = mm.range?.disc ? "Disc" : "FirstHop";
  const range = mm.range?.disc ?? mm.range?.firstHop;
  const hasSite = Boolean(site.hardware || site.power || site.powerSource || site.antenna || site.heightM != null || site.notes);
  const hasScopes = mm.scopes.length > 0 || mm.scopesCheckedAt != null;
  // carpeater alone is covered by the badge next to the node name
  if (!hasSite && !hasScopes && mm.admins.length === 0 && !defaultScope && !range) return null;

  const num = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const height = site.heightM != null
    ? [t("nodeDetail.heightAgl", { value: num.format(site.heightM) }), site.heightAslM != null ? t("nodeDetail.heightAsl", { value: num.format(site.heightAslM) }) : null].filter(Boolean).join(" · ")
    : null;

  return (
    <FoldSection
      id="node-meshmapper"
      title={t("nodeDetail.meshmapper")}
      summary={[mm.iata, mm.scopes.length > 0 && t("nodeDetail.scopesCount", { count: mm.scopes.length })].filter(Boolean).join(" · ")}
      info={[
        mm.iata ? t("nodeDetail.fromMeshMapperIn", { iata: mm.iata }) : t("nodeDetail.fromMeshMapper"),
        `${t("nodeDetail.updated")} ${formatAbsolute(mm.fetchedAt)}`,
      ]}
    >
      <div className="flex flex-col gap-0.5 font-mono text-[13px]">
        {(site.hardware || site.power || site.powerSource) && (
          <div className="flex flex-wrap gap-x-4 gap-y-0.5">
            {site.hardware && <Field label={t("nodeDetail.hardware")} value={site.hardware} />}
            {site.power && <Field label={t("nodeDetail.power")} value={site.power} />}
            {site.powerSource && <Field label={t("nodeDetail.powerSource")} value={t(`nodeDetail.powerSources.${site.powerSource}`, { defaultValue: site.powerSource })} />}
          </div>
        )}
        {site.antenna && <Field label={t("nodeDetail.antenna")} value={site.antenna} />}
        {height && <Field label={t("nodeDetail.height")} value={height} />}
        {mm.admins.length > 0 && <Field label={t("nodeDetail.admins")} value={mm.admins.join(", ")} />}
        {defaultScope && (
          <Field
            label={t("nodeDetail.mmDefaultScope")}
            value={
              <>
                {defaultScope.state === "named" && defaultScope.name ? defaultScope.name : t(`nodeDetail.scopeState.${defaultScope.state === "none" ? "none" : "unknown"}`)}
                {(defaultScope.source || defaultScope.updatedAt != null) && (
                  <span className="text-text-dim text-[11px]">
                    {" "}({defaultScope.source && t(`nodeDetail.scopeSource.${defaultScope.source}`, { defaultValue: defaultScope.source })}
                    {defaultScope.source && defaultScope.updatedAt != null && ", "}
                    {defaultScope.updatedAt != null && <Timestamp value={defaultScope.updatedAt} />})
                  </span>
                )}
              </>
            }
          />
        )}
        {range && (
          <Field
            label={t("nodeDetail.range")}
            value={
              <>
                {t(`nodeDetail.range${rangeKind}`, {
                  p80: formatKm(range.p80Km, distance, i18n.language),
                  p50: formatKm(range.p50Km, distance, i18n.language),
                  n: num.format(range.n),
                })}
                {range.newest != null && (
                  <span className="block text-text-dim text-[11px]">
                    {t("nodeDetail.rangeNewest")} <Timestamp value={range.newest} />
                  </span>
                )}
              </>
            }
          />
        )}
        {hasScopes && (
          <div>
            <span className="text-text-dim">{t("nodeDetail.confirmedScopes")}</span>
            <div className="pl-3 flex flex-col gap-0.5">
              {mm.scopes.length > 0 ? (
                mm.scopes.map((s, i) => <ScopeRow key={`${s.scope}-${i}`} scope={s} />)
              ) : (
                <div className="flex items-baseline gap-2">
                  <span className="text-text-muted">{t("nodeDetail.noConfirmedScopes")}</span>
                  <Timestamp value={mm.scopesCheckedAt!} className="ml-auto text-text-dim text-[11px]" />
                </div>
              )}
            </div>
          </div>
        )}
        {site.notes && <p className="mt-1 text-text-muted whitespace-pre-line break-words">{site.notes}</p>}
      </div>
    </FoldSection>
  );
}
