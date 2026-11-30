import type { TFunction } from "i18next";

// A gas sensor's calibration status in words: it reports 0 to 3, and only 3 is calibrated.
export const accuracyText = (t: TFunction, accuracy: number): string =>
  accuracy >= 3 ? t("nodeDetail.telemetry.calibrated") : t("nodeDetail.telemetry.calibrating", { n: accuracy });
