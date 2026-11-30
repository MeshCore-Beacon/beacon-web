// The catalog key of what a bare source tag's row says about it in its own tip.
export const telemetrySourceInfo = (local: boolean): string => (local ? "nodeDetail.foreignObserver.localSourceInfo" : "nodeDetail.foreignObserver.info");
