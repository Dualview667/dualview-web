/** The unified model. All amounts are integer base units (stroops for classic assets). */

/**
 * A decoded Soroban value. 64-bit and wider integers are `bigint`, byte strings are hex,
 * addresses and symbols are strings, maps with symbol or string keys are objects, and other maps are
 * lists of `{ key, val }`.
 */
export type ScValue =
  | null
  | boolean
  | number
  | bigint
  | string
  | ScValue[]
  | { [key: string]: ScValue };

export interface DualviewTx {
  /** Hash of the envelope. For a fee bump this is the outer hash. */
  hash: string;
  /** Hash of the inner transaction, set for fee bumps only. */
  innerHash?: string;
  /** Ledger sequence, or 0 when decoding raw XDR without one. */
  ledger: number;
  /** Ledger close time in Unix seconds, when the source reported it. */
  createdAt?: number;
  successful: boolean;
  /** Transaction result code, for example `tx_success`, `tx_failed` or `unknown`. */
  resultCode: string;
  /** Source account (G... or M...) of the transaction that carries the operations. */
  source: string;
  /** Account that pays the fee. Differs from `source` for fee bumps. */
  feeSource: string;
  fee: {
    /** `null` when no result XDR was supplied. */
    charged: bigint | null;
    max: bigint;
    resource?: ResourceBreakdown;
  };
  /** Signer keys (G..., T..., X... or P...) required by the `extraSigners` precondition. */
  extraSigners: string[];
  /** Hex signature hints of the envelope signatures, outer signatures first for fee bumps. */
  signatureHints: string[];
  steps: Step[];
  auth: AuthNode[];
  balances: BalanceChange[];
  trustlines: TrustlineChange[];
  state: EntryChange[];
  events: DecodedEvent[];
  warnings: string[];
  raw: RawXdr;
}

export interface RawXdr {
  envelope: string;
  result: string | null;
  meta: string | null;
}

export interface ResourceBreakdown {
  /** Declared limits from the transaction's Soroban data. */
  instructions: number;
  diskReadBytes: number;
  writeBytes: number;
  resourceFee: bigint;
  readOnlyEntries: number;
  readWriteEntries: number;
  /** Fees the network reported in the metadata, when present. */
  charged?: { nonRefundable: bigint; refundable: bigint; rent: bigint };
}

export type Step = ClassicStep | ContractStep;

export interface ClassicStep {
  kind: "classic";
  index: number;
  /** Operation type in XDR-JSON naming, for example `path_payment_strict_send`. */
  type: string;
  source: string;
  summary: string;
  /** The operation body in XDR-JSON form (SEP-51). */
  details: unknown;
  resultCode?: string;
}

export interface ContractStep {
  kind: "contract";
  index: number;
  type: "invoke_contract" | "create_contract" | "upload_wasm";
  source: string;
  summary: string;
  contractId?: string;
  /** Set when the contract is a known Stellar Asset Contract, as `native` or `CODE:ISSUER`. */
  asset?: string;
  functionName?: string;
  args: ScValue[];
  returnValue?: ScValue;
  /** Nested calls, rebuilt from diagnostic events when the node recorded them. */
  calls: SubCall[];
  resultCode?: string;
}

export interface SubCall {
  contractId: string;
  asset?: string;
  functionName: string;
  /**
   * Arguments as logged in the `fn_call` diagnostic event. The host logs a single argument
   * without a wrapping list, so a call with exactly one list argument reads as several, and
   * one with a single `void` argument reads as none.
   */
  args: ScValue[];
  returnValue?: ScValue;
  /** `false` when no matching `fn_return` was logged, which means the call did not finish. */
  completed: boolean;
  calls: SubCall[];
}

export type CredentialType =
  | "source_account"
  | "address"
  | "address_v2"
  | "address_with_delegates";

export interface AuthNode {
  operationIndex: number;
  credentials: CredentialType;
  /** The address that authorizes the tree. */
  address: string;
  nonce?: bigint;
  signatureExpirationLedger?: number;
  /** Whether the entry carries a signature. Source-account entries rely on the envelope. */
  signed: boolean;
  delegates?: AuthDelegate[];
  invocation: AuthInvocation;
}

export interface AuthDelegate {
  address: string;
  signed: boolean;
  delegates: AuthDelegate[];
}

export interface AuthInvocation {
  type: "contract_fn" | "create_contract";
  contractId?: string;
  asset?: string;
  functionName: string;
  args: ScValue[];
  subInvocations: AuthInvocation[];
}

export interface BalanceChange {
  /** G..., C..., or another strkey taken from a token event. */
  holder: string;
  /** `native`, `CODE:ISSUER`, `pool:<hex>` or a token contract id. */
  asset: string;
  /** Absolute balances are unavailable when the delta comes only from events. */
  before: bigint | null;
  after: bigint | null;
  delta: bigint;
  /** `ledger` = read from ledger entry diffs, `event` = summed from token events. */
  source: "ledger" | "event";
}

export interface TrustlineChange {
  account: string;
  asset: string;
  change: "created" | "removed" | "authorized" | "deauthorized" | "limit_changed";
  /** True when a contract call, not a classic operation, produced the change (CAP-0073). */
  byContract: boolean;
}

export interface EntryChange {
  /** Ledger entry type, for example `account`, `contract_data` or `ttl`. */
  entryType: string;
  change: "created" | "updated" | "removed" | "restored";
  /** Operation index, or undefined for transaction-level changes. */
  operationIndex?: number;
  contractId?: string;
  durability?: "persistent" | "temporary";
  /** Identifying fields of the entry in XDR-JSON form. */
  key: unknown;
  /** Entry data in XDR-JSON form, `null` when it did not exist or is unknown. */
  before: unknown;
  after: unknown;
}

export interface DecodedEvent {
  /** `contract`, `system` or `diagnostic`. */
  type: string;
  contractId?: string;
  asset?: string;
  topics: ScValue[];
  data: ScValue;
  /** Operation index, when the metadata attributes the event to one. */
  operationIndex?: number;
}

/** The JSON form of a model value: every bigint becomes a decimal string. */
export type Json<T> = T extends bigint
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

export type DualviewTxJson = Json<DualviewTx>;

export function toJsonModel(tx: DualviewTx): DualviewTxJson {
  return JSON.parse(
    JSON.stringify(tx, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  ) as DualviewTxJson;
}
