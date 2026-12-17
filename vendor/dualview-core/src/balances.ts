import type { AssetContracts } from "./decode/sac.js";
import { arm, assetLabel, isRecord, scValue } from "./decode/values.js";
import type {
  BalanceChange,
  DecodedEvent,
  EntryChange,
  Step,
  TrustlineChange,
} from "./model.js";

interface LedgerAmount {
  holder: string;
  asset: string;
  amount: bigint;
}

const AUTHORIZED_FLAG = 1;

const pair = (holder: string, asset: string): string => `${holder}/${asset}`;

/** Reads the balance a ledger entry holds, for accounts, trustlines and asset contracts. */
function ledgerAmount(
  entryType: string,
  value: unknown,
  contracts: AssetContracts,
): LedgerAmount | undefined {
  if (!isRecord(value)) return undefined;
  if (entryType === "account") {
    return {
      holder: value.account_id as string,
      asset: "native",
      amount: BigInt(value.balance as string),
    };
  }
  if (entryType === "trustline") {
    const asset = assetLabel(value.asset);
    if (!asset) return undefined;
    return {
      holder: value.account_id as string,
      asset,
      amount: BigInt(value.balance as string),
    };
  }
  if (entryType === "contract_data") {
    // Asset contracts keep contract-held balances under the key ["Balance", address].
    const asset = contracts.assetOf(value.contract as string);
    if (!asset) return undefined;
    const key = scValue(value.key);
    const stored = scValue(value.val);
    if (!Array.isArray(key) || key[0] !== "Balance" || typeof key[1] !== "string") return undefined;
    if (!isRecord(stored) || typeof stored.amount !== "bigint") return undefined;
    return { holder: key[1], asset, amount: stored.amount };
  }
  return undefined;
}

/** Holder and asset of a removed entry whose earlier data is unknown. */
function removedPair(change: EntryChange): { holder: string; asset: string } | undefined {
  const key = change.key as Record<string, unknown>;
  if (change.entryType === "account") return { holder: key.account_id as string, asset: "native" };
  if (change.entryType === "trustline") {
    const asset = assetLabel(key.asset);
    if (asset) return { holder: key.account_id as string, asset };
  }
  return undefined;
}

function eventAmount(data: DecodedEvent["data"]): bigint | undefined {
  if (typeof data === "bigint") return data;
  // Muxed destinations use a map with `amount` and `to_muxed_id`.
  if (isRecord(data) && typeof data.amount === "bigint") return data.amount;
  return undefined;
}

const isAddress = (value: unknown): value is string =>
  typeof value === "string" && /^[GCMBLW][A-Z2-7]{55,}$/.test(value);

function eventDeltas(event: DecodedEvent): [string, bigint][] {
  const [name, first, second] = event.topics;
  const amount = eventAmount(event.data);
  if (amount === undefined || amount < 0n) return [];
  if (name === "transfer" && isAddress(first) && isAddress(second)) {
    return [
      [first, -amount],
      [second, amount],
    ];
  }
  // CAP-0067 logs [mint|clawback, holder, asset]; older SEP-41 tokens put the admin first.
  const holder = isAddress(second) ? second : first;
  if (!isAddress(holder)) return [];
  if (name === "mint") return [[holder, amount]];
  if (name === "burn" && isAddress(first)) return [[first, -amount]];
  if (name === "clawback") return [[holder, -amount]];
  return [];
}

/**
 * Computes balance deltas. Ledger entry diffs are authoritative; token events only fill the
 * (holder, asset) pairs for which the metadata has no balance entry, so nothing counts twice.
 */
export function balanceChanges(
  state: EntryChange[],
  events: DecodedEvent[],
  contracts: AssetContracts,
  warnings: string[],
): BalanceChange[] {
  const ledger = new Map<string, { holder: string; asset: string; before: bigint; after: bigint }>();
  for (const change of state) {
    // Transaction-level changes bump the sequence number and, in metadata v3, refund the
    // Soroban fee. Neither is an operation's movement, and the fee charge itself is never in
    // the metadata, so these changes would show half of the fee.
    if (change.operationIndex === undefined) continue;
    const before = ledgerAmount(change.entryType, change.before, contracts);
    const after = ledgerAmount(change.entryType, change.after, contracts);
    const found = after ?? before ?? (change.change === "removed" ? removedPair(change) : undefined);
    if (!found) continue;
    const { holder, asset } = found;
    if (change.change !== "created" && change.change !== "restored" && !before) {
      warnings.push(`An earlier balance is unavailable for ${holder} (${asset}).`);
      continue;
    }
    const start = change.change === "created" ? 0n : (before ?? after)!.amount;
    const id = pair(holder, asset);
    const row = ledger.get(id);
    if (row) row.after = after?.amount ?? 0n;
    else ledger.set(id, { holder, asset, before: start, after: after?.amount ?? 0n });
  }

  const fromEvents = new Map<string, { holder: string; asset: string; delta: bigint }>();
  for (const event of events) {
    if (event.type !== "contract" || !event.contractId) continue;
    const asset = event.asset ?? event.contractId;
    for (const [holder, delta] of eventDeltas(event)) {
      const id = pair(holder, asset);
      if (ledger.has(id)) continue;
      const row = fromEvents.get(id);
      if (row) row.delta += delta;
      else fromEvents.set(id, { holder, asset, delta });
    }
  }

  return [
    ...Array.from(
      ledger.values(),
      (row): BalanceChange => ({ ...row, delta: row.after - row.before, source: "ledger" }),
    ),
    ...Array.from(
      fromEvents.values(),
      (row): BalanceChange => ({ ...row, before: null, after: null, source: "event" }),
    ),
  ].filter((row) => row.delta !== 0n);
}

export function trustlineChanges(state: EntryChange[], steps: Step[]): TrustlineChange[] {
  const result: TrustlineChange[] = [];
  for (const change of state) {
    if (change.entryType !== "trustline") continue;
    const key = change.key as Record<string, unknown>;
    const asset = assetLabel(key.asset);
    if (!asset) continue;
    const account = key.account_id as string;
    const byContract =
      change.operationIndex !== undefined && steps[change.operationIndex]?.kind === "contract";
    const add = (kind: TrustlineChange["change"]) =>
      result.push({ account, asset, change: kind, byContract });
    if (change.change === "created") add("created");
    else if (change.change === "removed") add("removed");
    else if (isRecord(change.before) && isRecord(change.after)) {
      const was = (change.before.flags as number) & AUTHORIZED_FLAG;
      const is = (change.after.flags as number) & AUTHORIZED_FLAG;
      if (was !== is) add(is ? "authorized" : "deauthorized");
      if (change.before.limit !== change.after.limit) add("limit_changed");
    }
  }
  return result;
}

/** The result code of each operation, in XDR-JSON naming. */
export function operationResultCodes(results: unknown): (string | undefined)[] {
  if (!Array.isArray(results)) return [];
  return results.map((item) => {
    const [type, body] = arm(item);
    if (type !== "op_inner") return type;
    const [, inner] = arm(body);
    return arm(inner)[0];
  });
}
