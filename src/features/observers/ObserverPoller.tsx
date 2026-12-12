import { useId } from "react";
import { useTranslation } from "react-i18next";
import { LocalPollerSummary, PollerClaimTags, PollerLoadError, PollerRefreshNote, PollerSignalNote, PollerSlots, PollerTargets } from "../nodes/NodePollerSection";
import { useNodePoller } from "../nodes/useNodeTelemetry";
import { isLocalPoller } from "../nodes/poller-seats";
import { PollerKey } from "../nodes/PollAccess";

const LABEL = "mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-text-normal";

// The dashboard's Poller block. Nothing is drawn while loading, without a claim or readings, or on a
// server without the route; a failed load says so.
export function ObserverPoller({ nodeId, onViewNode }: { nodeId: string; onViewNode?: (nodeId: string) => void }) {
  const { t } = useTranslation();
  const headingId = useId();
  const query = useNodePoller(nodeId, true);
  const data = query.data;
  const heading = <h2 id={headingId} className="mt-2 text-lg font-semibold text-text-bright">{t("nodes.poller")}</h2>;
  if (query.state === "failed") {
    return (
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        {heading}
        <PollerLoadError isFetching={query.isFetching} onRetry={() => void query.refetch()} />
      </section>
    );
  }
  if (!data || (!data.claim && !isLocalPoller(data))) return null;
  const tags = <PollerClaimTags data={data} />;
  if (!data.claim) {
    return (
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        {heading}
        {query.refreshFailed && <PollerRefreshNote />}
        <PollerSignalNote data={data} />
        <div className={`grid grid-cols-1 gap-x-6 gap-y-4 rounded-lg border border-border bg-bg-surface p-3.5 ${data.targets.length > 0 ? "xl:grid-cols-[280px_minmax(0,1fr)]" : ""}`}>
          <div>
            <h3 className={LABEL}>{t("nodeDetail.pollerView.readings24h")}</h3>
            <LocalPollerSummary data={data} tags={tags} />
          </div>
          {data.targets.length > 0 && (
            <div className="min-w-0">
              <h3 className={LABEL}>{t("nodeDetail.pollerView.targets")}</h3>
              <PollerTargets data={data} onViewNode={onViewNode} className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2" />
            </div>
          )}
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      {heading}
      {query.refreshFailed && <PollerRefreshNote />}
      <PollerSignalNote data={data} />
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-lg border border-border bg-bg-surface p-3.5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <div>
          <h3 className={LABEL}>{t("nodeDetail.pollerView.slots")}</h3>
          <PollerSlots claim={data.claim} readings24h={data.readings24h} foreignReadings24h={data.foreignReadings24h} tags={tags} />
          <PollerKey pollKey={data.pollKey} verified={data.pollKeyVerified} className="mt-2.5 border-t border-border-subtle pt-2.5" />
        </div>
        <div className="min-w-0">
          <h3 className={LABEL}>{t("nodeDetail.pollerView.targets")}</h3>
          <PollerTargets data={data} onViewNode={onViewNode} className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2" />
        </div>
      </div>
    </section>
  );
}
