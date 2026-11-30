import { useQuery } from "@tanstack/react-query";
import { getServerInfo } from "../api/client";
import { ATLAS_LIMIT_FALLBACK, ATLAS_LIMIT_MAX } from "../features/atlas/atlas";
import type { DistanceUnit, TemperatureUnit } from "../lib/units";

export interface Features {
  polling: boolean;
  accounts: "off" | "local" | "portal";
  registration: boolean;
  telemetryRequests: boolean;
  alerts: boolean;
  atlasTelemetry: boolean;
  atlas7d: boolean;
  atlasPoller: boolean;
  sensors: boolean;
  mapTelemetry: boolean;
  alertChannels: { email: boolean; push: boolean };
  // Servers from before the channel switches send no alertChannels and no overview channels.
  alertChannelsSent: boolean;
  portalUrl?: string;
}

const OFF: Features = { polling: false, accounts: "off", registration: false, telemetryRequests: false, alerts: false, atlasTelemetry: false, atlas7d: false, atlasPoller: false, sensors: false, mapTelemetry: false, alertChannels: { email: false, push: false }, alertChannelsSent: false };

// Shares VersionGate's /info query. Until it loads, on an older server, or on a failure, every feature reads as off.
function useInfo() {
  return useQuery({
    queryKey: ["server-info"],
    queryFn: () => getServerInfo(),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

// True only until /info first settles, so a view can tell "not loaded yet" from "accounts off".
export function useFeaturesLoading(): boolean {
  return useInfo().isPending;
}

export function useFeatures(): Features {
  const f = useInfo().data?.features;
  if (!f) return OFF;
  return {
    polling: f.polling === true,
    accounts: f.accounts === "local" || f.accounts === "portal" ? f.accounts : "off",
    registration: f.registration === true,
    telemetryRequests: f.telemetryRequests === true,
    alerts: f.alerts === true,
    atlasTelemetry: f.atlasTelemetry === true,
    atlas7d: f.atlas7d === true,
    atlasPoller: f.atlasPoller === true,
    sensors: f.sensors === true,
    mapTelemetry: f.mapTelemetry === true,
    alertChannels: { email: f.alertChannels?.email === true, push: f.alertChannels?.push === true },
    alertChannelsSent: typeof f.alertChannels === "object" && f.alertChannels !== null,
    portalUrl: typeof f.portalUrl === "string" && f.portalUrl !== "" ? f.portalUrl : undefined,
  };
}

// The Atlas card cap from /info, or 12 when an older server does not send one.
export function useAtlasLimit(): number {
  const n = useInfo().data?.limits?.atlas;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= ATLAS_LIMIT_MAX ? n : ATLAS_LIMIT_FALLBACK;
}

// The instance's display units from /info; Celsius and metric when absent or unrecognised.
export function useDisplayUnits(): { temperature: TemperatureUnit; distance: DistanceUnit } {
  const d = useInfo().data?.display;
  return {
    temperature: d?.temperatureUnit === "f" ? "f" : "c",
    distance: d?.distanceUnit === "imperial" ? "imperial" : "metric",
  };
}
