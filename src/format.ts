import { formatStroops } from "@dualview/core";

export const compact = (value: string): string =>
  value.length > 22 ? `${value.slice(0, 8)}…${value.slice(-7)}` : value;

/** Renders a decoded value on one line. */
export function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null) return "void";
  return JSON.stringify(value) ?? "void";
}

/** `native` becomes XLM and `CODE:ISSUER` keeps a shortened issuer. */
export function formatAsset(asset: string): string {
  if (asset === "native") return "XLM";
  const [code, issuer] = asset.split(":");
  return issuer ? `${code}:${issuer.slice(0, 4)}…${issuer.slice(-4)}` : compact(asset);
}

/**
 * Classic assets and their asset contracts use 7 decimals. Other tokens choose their own,
 * which the transaction does not carry, so their amounts stay in base units.
 */
export function formatAmount(amount: string, asset: string): string {
  const classic = asset === "native" || asset.includes(":");
  return classic && !asset.startsWith("pool:") ? formatStroops(BigInt(amount)) : amount;
}

export const signed = (amount: string): string => (amount.startsWith("-") ? amount : `+${amount}`);

/** Shortens every address inside a formatted value. The full text belongs in a tooltip. */
export const shortAddresses = (text: string): string =>
  text.replace(/\b[GCMBLPW][A-Z2-7]{55,}\b/g, compact);
