import { createContext } from "react";

// The poller name the telemetry section already shows, so the request block need not repeat it.
export const PollerShownContext = createContext<string | null>(null);
