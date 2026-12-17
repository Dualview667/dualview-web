import type { ScValue } from "../model.js";

/** Any value of the XDR-JSON encoding (SEP-51). */
export type XdrJson = unknown;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Splits an XDR-JSON union into its arm name and body. Void arms are encoded as a bare
 * string, every other arm as an object with one key.
 */
export function arm(value: XdrJson): [string, unknown] {
  if (typeof value === "string") return [value, undefined];
  if (isRecord(value)) {
    const [entry] = Object.entries(value);
    if (entry) return entry;
  }
  return ["unknown", value];
}

const WIDE_INTEGERS = new Set([
  "u64",
  "i64",
  "u128",
  "i128",
  "u256",
  "i256",
  "timepoint",
  "duration",
]);

/** Converts an XDR-JSON `ScVal` into a plain value. See {@link ScValue}. */
export function scValue(value: XdrJson): ScValue {
  const [type, body] = arm(value);
  if (type === "void") return null;
  if (WIDE_INTEGERS.has(type)) return BigInt(body as string);
  switch (type) {
    case "bool":
      return body as boolean;
    case "u32":
    case "i32":
      return body as number;
    case "bytes":
    case "string":
    case "symbol":
    case "address":
      return body as string;
    case "vec":
      return ((body as unknown[] | null) ?? []).map(scValue);
    case "map":
      return mapValue((body as { key: unknown; val: unknown }[] | null) ?? []);
    case "ledger_key_contract_instance":
      return type;
    default:
      // Errors, contract instances and nonce keys keep their XDR-JSON shape.
      return { [type]: (body ?? null) as ScValue };
  }
}

function mapValue(entries: { key: unknown; val: unknown }[]): ScValue {
  if (entries.every((entry) => ["symbol", "string"].includes(arm(entry.key)[0]))) {
    return Object.fromEntries(
      entries.map((entry) => [arm(entry.key)[1] as string, scValue(entry.val)]),
    );
  }
  return entries.map((entry) => ({ key: scValue(entry.key), val: scValue(entry.val) }));
}

/** Label for an XDR-JSON `Asset` or `TrustLineAsset`: `native`, `CODE:ISSUER` or `pool:<hex>`. */
export function assetLabel(value: XdrJson): string | undefined {
  if (value === "native") return "native";
  const [type, body] = arm(value);
  if (type === "pool_share") return `pool:${String(body)}`;
  if (isRecord(body) && typeof body.asset_code === "string" && typeof body.issuer === "string") {
    return `${body.asset_code}:${body.issuer}`;
  }
  return undefined;
}

export function shorten(value: string): string {
  return value.length > 16 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

/** Formats an integer amount of a classic asset (7 decimals) as a decimal string. */
export function formatStroops(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const value = amount < 0n ? -amount : amount;
  const fraction = (value % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${value / 10_000_000n}${fraction ? `.${fraction}` : ""}`;
}
