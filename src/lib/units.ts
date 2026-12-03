export type TemperatureUnit = "c" | "f";
export type DistanceUnit = "metric" | "imperial";

// The wire carries Celsius; these convert at the display edge only.
export const toDisplayTemp = (celsius: number, unit: TemperatureUnit): number => (unit === "f" ? (celsius * 9) / 5 + 32 : celsius);

export const fromDisplayTemp = (value: number, unit: TemperatureUnit): number => (unit === "f" ? ((value - 32) * 5) / 9 : value);

export const tempSymbol = (unit: TemperatureUnit): "°C" | "°F" => (unit === "f" ? "°F" : "°C");

export const formatTemp = (celsius: number, unit: TemperatureUnit, digits = 1): string =>
  `${toDisplayTemp(celsius, unit).toFixed(digits)} ${tempSymbol(unit)}`;

const KM_PER_MILE = 1.609344;

// The wire carries kilometres. One decimal below 10, whole numbers from there.
export function formatKm(km: number, unit: DistanceUnit, locale?: string): string {
  const v = unit === "imperial" ? km / KM_PER_MILE : km;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v);
  return `${n} ${unit === "imperial" ? "mi" : "km"}`;
}
