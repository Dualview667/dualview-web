import {
  FeeBumpTransaction,
  Networks,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { balanceChanges, operationResultCodes, trustlineChanges } from "./balances.js";
import { callTree } from "./decode/calls.js";
import { decodeEnvelope } from "./decode/envelope.js";
import { decodeEvent, decodeMeta } from "./decode/meta.js";
import type { DiagnosticEventJson } from "./decode/meta.js";
import { AssetContracts } from "./decode/sac.js";
import { arm, assetLabel, scValue } from "./decode/values.js";
import { DualviewError, fetchTransaction, isTransactionHash } from "./fetch.js";
import type { FetchOptions, TransactionXdr } from "./fetch.js";
import type { AuthInvocation, DualviewTx, EntryChange, Step, SubCall } from "./model.js";

export { DualviewError, fetchTransaction, isTransactionHash } from "./fetch.js";
export type { FetchOptions, TransactionXdr } from "./fetch.js";
export { formatStroops } from "./decode/values.js";
export * from "./model.js";

export interface ExplainOptions extends Partial<FetchOptions> {
  /** Defaults to testnet. It changes the transaction hash and asset contract ids. */
  networkPassphrase?: string;
}

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

interface ResultJson {
  fee_charged: string;
  result: unknown;
}

function decodeResult(resultXdr: string): {
  feeCharged: bigint;
  resultCode: string;
  successful: boolean;
  operationCodes: (string | undefined)[];
} {
  const json = xdr.TransactionResult.fromXdr(resultXdr, "base64").toJson() as unknown as ResultJson;
  const [resultCode, body] = arm(json.result);
  // A fee bump result wraps the inner result, which holds the operation results.
  const operations = resultCode.startsWith("tx_fee_bump_inner")
    ? arm((body as { result: ResultJson }).result.result)[1]
    : body;
  return {
    feeCharged: BigInt(json.fee_charged),
    resultCode,
    successful: resultCode === "tx_success" || resultCode === "tx_fee_bump_inner_success",
    operationCodes: operationResultCodes(operations),
  };
}

/** Asset labels named by trustlines, asset contract instances and event topics. */
function registerAssets(
  contracts: AssetContracts,
  state: EntryChange[],
  events: ReturnType<typeof decodeEvent>[],
): void {
  for (const change of state) {
    if (change.entryType !== "trustline") continue;
    const label = assetLabel((change.key as { asset: unknown }).asset);
    if (label) contracts.add(label);
  }
  for (const event of events) {
    const label = event.topics.at(-1);
    if (event.contractId && typeof label === "string") contracts.confirm(label, event.contractId);
  }
}

function annotate(steps: Step[], contracts: AssetContracts): void {
  const calls = (list: SubCall[]): void => {
    for (const call of list) {
      call.asset = contracts.assetOf(call.contractId);
      calls(call.calls);
    }
  };
  for (const step of steps) {
    if (step.kind !== "contract") continue;
    step.asset = contracts.assetOf(step.contractId);
    calls(step.calls);
  }
}

function annotateAuth(node: AuthInvocation, contracts: AssetContracts): void {
  node.asset = contracts.assetOf(node.contractId);
  for (const child of node.subInvocations) annotateAuth(child, contracts);
}

/** Places the calls rebuilt from diagnostic events under the invoking step. */
function attachCalls(steps: Step[], roots: SubCall[]): void {
  const step = steps.find((item) => item.kind === "contract");
  if (!step || step.kind !== "contract") return;
  const rootIndex = roots.findIndex(
    (call) => call.contractId === step.contractId && call.functionName === step.functionName,
  );
  const root = roots[rootIndex];
  if (!root) {
    step.calls = roots;
    return;
  }
  step.calls = [...root.calls, ...roots.filter((_, index) => index !== rootIndex)];
}

function addWarnings(tx: DualviewTx): void {
  if (tx.resultCode !== "unknown" && !tx.successful) {
    tx.warnings.push(
      "The transaction failed, so its operations changed nothing. The fee was still charged.",
    );
  }
  for (const row of tx.balances) {
    if (row.delta > 0n && row.asset.includes(":") && StrKey.isValidContract(row.holder)) {
      tx.warnings.push(
        `Contract ${row.holder} received ${row.asset}. Contracts hold asset balances in contract data, without a trustline.`,
      );
    }
  }
  for (const line of tx.trustlines) {
    if (line.change === "created" && line.byContract) {
      tx.warnings.push(
        `A contract call created a ${line.asset} trustline for ${line.account} (CAP-0073), with no ChangeTrust operation.`,
      );
    }
  }
}

/**
 * Decodes saved XDR without any network access. Pass the passphrase of the network the
 * transaction belongs to.
 */
export function decodeTransaction(
  input: TransactionXdr,
  networkPassphrase: string = Networks.TESTNET,
): DualviewTx {
  try {
    const parsed = TransactionBuilder.fromXDR(input.envelopeXdr, networkPassphrase);
    const hash = hex(parsed.hash());
    const innerHash =
      parsed instanceof FeeBumpTransaction ? hex(parsed.innerTransaction.hash()) : undefined;
    const expected = input.hash?.toLowerCase();
    if (expected !== undefined && expected !== hash && expected !== innerHash) {
      throw new DualviewError(
        "envelope hash differs from the requested hash; check the network",
        "invalid_input",
      );
    }
    const envelope = decodeEnvelope(
      xdr.TransactionEnvelope.fromXdr(input.envelopeXdr, "base64").toJson(),
    );
    const result = input.resultXdr ? decodeResult(input.resultXdr) : undefined;
    const meta = input.resultMetaXdr
      ? decodeMeta(xdr.TransactionMeta.fromXdr(input.resultMetaXdr, "base64").toJson())
      : undefined;

    const warnings: string[] = [];
    if (!result) {
      warnings.push("Result XDR is unavailable, so success and the charged fee are unknown.");
    }
    if (!meta) {
      warnings.push("Metadata XDR is unavailable, so ledger changes and events are unknown.");
    }

    const contracts = new AssetContracts(networkPassphrase);
    for (const label of envelope.assets) contracts.add(label);
    const state = meta?.state ?? [];
    const events = (meta?.events ?? []).map(decodeEvent);
    registerAssets(contracts, state, events);
    for (const event of events) event.asset = contracts.assetOf(event.contractId);

    const successful = result?.successful ?? false;
    const diagnostics = meta?.diagnosticEvents.length
      ? meta.diagnosticEvents
      : (input.diagnosticEventsXdr ?? []).map(
          (item) =>
            xdr.DiagnosticEvent.fromXdr(item, "base64").toJson() as unknown as DiagnosticEventJson,
        );
    attachCalls(envelope.steps, callTree(diagnostics));
    annotate(envelope.steps, contracts);
    for (const node of envelope.auth) annotateAuth(node.invocation, contracts);
    envelope.steps.forEach((step, index) => {
      step.resultCode = result?.operationCodes[index];
      if (step.kind === "contract" && successful && meta?.returnValue !== undefined) {
        step.returnValue = scValue(meta.returnValue);
      }
    });

    const model: DualviewTx = {
      hash,
      innerHash,
      ledger: input.ledger ?? 0,
      createdAt: input.createdAt,
      successful,
      resultCode: result?.resultCode ?? "unknown",
      source: envelope.source,
      feeSource: envelope.feeSource,
      fee: {
        charged: result?.feeCharged ?? null,
        max: envelope.feeMax,
        resource: envelope.resource && { ...envelope.resource, charged: meta?.chargedFees },
      },
      extraSigners: envelope.extraSigners,
      signatureHints: envelope.signatureHints,
      steps: envelope.steps,
      auth: envelope.auth,
      // A failed transaction emits no token movements, whatever the events claim.
      balances: balanceChanges(state, result && !successful ? [] : events, contracts, warnings),
      trustlines: trustlineChanges(state, envelope.steps),
      state,
      events,
      warnings,
      raw: {
        envelope: input.envelopeXdr,
        result: input.resultXdr ?? null,
        meta: input.resultMetaXdr ?? null,
      },
    };
    addWarnings(model);
    model.warnings = [...new Set(model.warnings)];
    return model;
  } catch (error) {
    if (error instanceof DualviewError) throw error;
    throw new DualviewError(
      `unable to decode transaction XDR: ${error instanceof Error ? error.message : "unknown error"}`,
      "invalid_input",
    );
  }
}

/** Explains a transaction given as an RPC hash, a base64 envelope or saved XDR artifacts. */
export async function explain(
  input: string | TransactionXdr,
  options: ExplainOptions = {},
): Promise<DualviewTx> {
  if (typeof input !== "string") return decodeTransaction(input, options.networkPassphrase);
  const text = input.trim();
  if (!isTransactionHash(text)) {
    return decodeTransaction({ envelopeXdr: text }, options.networkPassphrase);
  }
  const { rpcUrl } = options;
  if (!rpcUrl) {
    throw new DualviewError("rpcUrl is required to inspect a transaction hash", "invalid_input");
  }
  const fetched = await fetchTransaction(text, { ...options, rpcUrl });
  return decodeTransaction(fetched, options.networkPassphrase);
}
