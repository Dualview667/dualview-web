import type { DecodedEvent, EntryChange } from "../model.js";
import { arm, scValue } from "./values.js";

export interface ContractEventJson {
  contract_id: string | null;
  type: string;
  body: { v0: { topics: unknown[]; data: unknown } };
}

export interface DiagnosticEventJson {
  in_successful_contract_call: boolean;
  event: ContractEventJson;
}

interface ChangeGroup {
  operationIndex?: number;
  changes: unknown[];
}

export interface LocatedEvent {
  event: ContractEventJson;
  operationIndex?: number;
}

export interface MetaModel {
  state: EntryChange[];
  events: LocatedEvent[];
  diagnosticEvents: DiagnosticEventJson[];
  returnValue?: unknown;
  chargedFees?: { nonRefundable: bigint; refundable: bigint; rent: bigint };
}

interface OperationMetaJson {
  changes: unknown[];
  events?: ContractEventJson[];
}

interface SorobanMetaJson {
  ext?: unknown;
  events?: ContractEventJson[];
  return_value?: unknown;
  diagnostic_events?: DiagnosticEventJson[];
}

interface MetaBodyJson {
  tx_changes?: unknown[];
  tx_changes_before?: unknown[];
  tx_changes_after?: unknown[];
  operations: OperationMetaJson[];
  soroban_meta?: SorobanMetaJson | null;
  events?: { stage: string; event: ContractEventJson }[];
  diagnostic_events?: DiagnosticEventJson[];
}

/** Flattens a `TransactionMeta` (v0 to v4) into ledger changes and events in apply order. */
export function decodeMeta(json: unknown): MetaModel {
  const [version, value] = arm(json);
  const body: MetaBodyJson =
    version === "v0" ? { operations: value as OperationMetaJson[] } : (value as MetaBodyJson);

  const groups: ChangeGroup[] = [
    { changes: [...(body.tx_changes ?? []), ...(body.tx_changes_before ?? [])] },
    ...body.operations.map((operation, operationIndex) => ({
      operationIndex,
      changes: operation.changes,
    })),
    { changes: body.tx_changes_after ?? [] },
  ];

  const soroban = body.soroban_meta ?? undefined;
  // v3 keeps contract events in the Soroban section; v4 keeps them with their operation.
  const transactionEvents = body.events ?? [];
  const events: LocatedEvent[] = [
    ...transactionEvents
      .filter((item) => item.stage !== "after_all_txs" && item.stage !== "after_tx")
      .map((item) => ({ event: item.event })),
    ...body.operations.flatMap((operation, operationIndex) =>
      (operation.events ?? []).map((event) => ({ event, operationIndex })),
    ),
    ...(soroban?.events ?? []).map((event) => ({ event, operationIndex: 0 })),
    ...transactionEvents
      .filter((item) => item.stage === "after_all_txs" || item.stage === "after_tx")
      .map((item) => ({ event: item.event })),
  ];

  const [extension, fees] = arm(soroban?.ext ?? "v0");
  const charged = fees as
    | {
        total_non_refundable_resource_fee_charged: string;
        total_refundable_resource_fee_charged: string;
        rent_fee_charged: string;
      }
    | undefined;

  return {
    state: entryChanges(groups),
    events,
    diagnosticEvents: body.diagnostic_events ?? soroban?.diagnostic_events ?? [],
    returnValue: soroban?.return_value ?? undefined,
    chargedFees:
      extension === "v1" && charged
        ? {
            nonRefundable: BigInt(charged.total_non_refundable_resource_fee_charged),
            refundable: BigInt(charged.total_refundable_resource_fee_charged),
            rent: BigInt(charged.rent_fee_charged),
          }
        : undefined,
  };
}

const KEY_FIELDS: Record<string, string[]> = {
  account: ["account_id"],
  trustline: ["account_id", "asset"],
  offer: ["seller_id", "offer_id"],
  data: ["account_id", "data_name"],
  claimable_balance: ["balance_id"],
  liquidity_pool: ["liquidity_pool_id"],
  contract_data: ["contract", "key", "durability"],
  contract_code: ["hash"],
  config_setting: ["config_setting_id"],
  ttl: ["key_hash"],
};

/** The identifying fields of an entry, matching the shape of its `LedgerKey`. */
function keyOf(entryType: string, data: Record<string, unknown>): Record<string, unknown> {
  const fields = KEY_FIELDS[entryType] ?? Object.keys(data);
  return Object.fromEntries(fields.map((field) => [field, data[field]]));
}

function entryChanges(groups: ChangeGroup[]): EntryChange[] {
  const current = new Map<string, unknown>();
  const result: EntryChange[] = [];
  for (const { changes, operationIndex } of groups) {
    for (const change of changes) {
      const [kind, value] = arm(change);
      const removed = kind === "removed";
      // A removal carries the ledger key itself; every other arm carries a full entry.
      const [entryType, body] = arm(removed ? value : (value as { data: unknown }).data);
      const data = body as Record<string, unknown>;
      const key = keyOf(entryType, data);
      const id = `${entryType}:${JSON.stringify(key)}`;
      if (kind === "state") {
        current.set(id, data);
        continue;
      }
      const before = current.get(id) ?? null;
      const after = removed ? null : data;
      if (removed) current.delete(id);
      else current.set(id, data);
      const contract =
        entryType === "contract_data" ? (data.contract as string | undefined) : undefined;
      result.push({
        entryType,
        change: kind as EntryChange["change"],
        operationIndex,
        contractId: contract,
        durability:
          entryType === "contract_data"
            ? (data.durability as EntryChange["durability"])
            : undefined,
        key,
        before,
        after,
      });
    }
  }
  return result;
}

export function decodeEvent({ event, operationIndex }: LocatedEvent): DecodedEvent {
  const { topics, data } = event.body.v0;
  return {
    type: event.type,
    contractId: event.contract_id ?? undefined,
    topics: topics.map(scValue),
    data: scValue(data),
    operationIndex,
  };
}
