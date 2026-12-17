import type {
  AuthDelegate,
  AuthInvocation,
  AuthNode,
  ClassicStep,
  ContractStep,
  ResourceBreakdown,
  Step,
} from "../model.js";
import { arm, assetLabel, formatStroops, isRecord, scValue, shorten } from "./values.js";

interface OperationJson {
  source_account: string | null;
  body: unknown;
}

interface TransactionJson {
  source_account?: string;
  source_account_ed25519?: string;
  fee: number | string;
  cond?: unknown;
  operations: OperationJson[];
  ext?: unknown;
}

interface SignedJson {
  tx: TransactionJson;
  signatures: { hint: string }[];
}

interface FeeBumpJson {
  tx: { fee_source: string; fee: string; inner_tx: { tx: SignedJson } };
  signatures: { hint: string }[];
}

export interface EnvelopeModel {
  source: string;
  feeSource: string;
  feeMax: bigint;
  resource?: ResourceBreakdown;
  extraSigners: string[];
  signatureHints: string[];
  steps: Step[];
  auth: AuthNode[];
  /** Asset labels named anywhere in the envelope, used to recognise asset contracts. */
  assets: string[];
}

interface Footprint {
  read_only: unknown[];
  read_write: unknown[];
}

interface SorobanData {
  resources: {
    footprint: Footprint;
    instructions: number;
    disk_read_bytes: number;
    write_bytes: number;
  };
  resource_fee: string;
}

function invocation(value: unknown): AuthInvocation {
  const node = value as { function: unknown; sub_invocations: unknown[] };
  const subInvocations = node.sub_invocations.map(invocation);
  const [type, body] = arm(node.function);
  if (type === "contract_fn") {
    const call = body as { contract_address: string; function_name: string; args: unknown[] };
    return {
      type: "contract_fn",
      contractId: call.contract_address,
      functionName: call.function_name,
      args: call.args.map(scValue),
      subInvocations,
    };
  }
  return { type: "create_contract", functionName: "create_contract", args: [], subInvocations };
}

function delegates(list: unknown): AuthDelegate[] {
  return (list as { address: string; signature: unknown; nested_delegates: unknown[] }[]).map(
    (item) => ({
      address: item.address,
      signed: item.signature !== "void",
      delegates: delegates(item.nested_delegates),
    }),
  );
}

interface AddressCredentials {
  address: string;
  nonce: string;
  signature_expiration_ledger: number;
  signature: unknown;
}

function authorization(entry: unknown, operationIndex: number, source: string): AuthNode {
  const value = entry as { credentials: unknown; root_invocation: unknown };
  const root = invocation(value.root_invocation);
  const [type, body] = arm(value.credentials);
  if (type === "address" || type === "address_v2" || type === "address_with_delegates") {
    const withDelegates = type === "address_with_delegates";
    const wrapper = body as { address_credentials?: AddressCredentials; delegates?: unknown };
    const signer = (withDelegates ? wrapper.address_credentials : body) as AddressCredentials;
    return {
      operationIndex,
      credentials: type,
      address: signer.address,
      nonce: BigInt(signer.nonce),
      signatureExpirationLedger: signer.signature_expiration_ledger,
      signed: signer.signature !== "void",
      ...(withDelegates ? { delegates: delegates(wrapper.delegates) } : {}),
      invocation: root,
    };
  }
  return {
    operationIndex,
    credentials: "source_account",
    address: source,
    signed: false,
    invocation: root,
  };
}

function contractStep(
  body: unknown,
  source: string,
  index: number,
): { step: ContractStep; auth: AuthNode[] } {
  const operation = body as { host_function: unknown; auth: unknown[] };
  const [type, call] = arm(operation.host_function);
  const auth = operation.auth.map((entry) => authorization(entry, index, source));
  const base = { kind: "contract" as const, index, source, args: [], calls: [] };
  if (type === "invoke_contract") {
    const value = call as { contract_address: string; function_name: string; args: unknown[] };
    return {
      auth,
      step: {
        ...base,
        type: "invoke_contract",
        summary: `Invoke ${value.function_name}`,
        contractId: value.contract_address,
        functionName: value.function_name,
        args: value.args.map(scValue),
      },
    };
  }
  if (type === "upload_contract_wasm") {
    return { auth, step: { ...base, type: "upload_wasm", summary: "Upload contract Wasm" } };
  }
  const created = call as { executable?: unknown; constructor_args?: unknown[] };
  const [executable] = arm(created.executable);
  return {
    auth,
    step: {
      ...base,
      type: "create_contract",
      summary:
        executable === "stellar_asset" ? "Deploy Stellar Asset Contract" : "Create contract",
      args: (created.constructor_args ?? []).map(scValue),
    },
  };
}

const code = (asset: unknown): string => {
  const label = assetLabel(asset);
  if (label === "native") return "XLM";
  return label?.split(":")[0] ?? "asset";
};
const amount = (value: unknown): string => formatStroops(BigInt(value as string));
const who = (value: unknown): string => shorten(String(value));

function classicSummary(type: string, body: unknown): string {
  const op = (isRecord(body) ? body : {}) as Record<string, unknown>;
  switch (type) {
    case "payment":
      return `Pay ${amount(op.amount)} ${code(op.asset)} to ${who(op.destination)}`;
    case "create_account":
      return `Create account ${who(op.destination)} with ${amount(op.starting_balance)} XLM`;
    case "path_payment_strict_send":
      return `Send ${amount(op.send_amount)} ${code(op.send_asset)}, receive at least ${amount(op.dest_min)} ${code(op.dest_asset)}`;
    case "path_payment_strict_receive":
      return `Send at most ${amount(op.send_max)} ${code(op.send_asset)}, receive ${amount(op.dest_amount)} ${code(op.dest_asset)}`;
    case "change_trust":
      return BigInt(op.limit as string) === 0n
        ? `Remove trustline for ${code(op.line)}`
        : `Set trustline for ${code(op.line)}`;
    case "manage_sell_offer":
    case "create_passive_sell_offer":
      return `Offer to sell ${amount(op.amount)} ${code(op.selling)} for ${code(op.buying)}`;
    case "manage_buy_offer":
      return `Offer to buy ${amount(op.buy_amount)} ${code(op.buying)} with ${code(op.selling)}`;
    case "clawback":
      return `Claw back ${amount(op.amount)} ${code(op.asset)} from ${who(op.from)}`;
    case "extend_footprint_ttl":
      return `Extend TTL to ${String(op.extend_to)} ledgers`;
    default:
      return type.replaceAll("_", " ");
  }
}

/** Collects asset labels from operation bodies and from trustline keys in the footprint. */
function collectAssets(value: unknown, found: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectAssets(item, found);
  } else if (isRecord(value)) {
    if (typeof value.asset_code === "string" && typeof value.issuer === "string") {
      found.add(`${value.asset_code}:${value.issuer}`);
    }
    for (const item of Object.values(value)) collectAssets(item, found);
  }
}

export function decodeEnvelope(json: unknown): EnvelopeModel {
  const [kind, body] = arm(json);
  let signed: SignedJson;
  let feeSource: string | undefined;
  let feeMax: bigint | undefined;
  let outerHints: string[] = [];
  if (kind === "tx_fee_bump") {
    const bump = body as FeeBumpJson;
    signed = bump.tx.inner_tx.tx;
    feeSource = bump.tx.fee_source;
    feeMax = BigInt(bump.tx.fee);
    outerHints = bump.signatures.map((item) => item.hint);
  } else {
    signed = body as SignedJson;
  }
  const tx = signed.tx;
  const source = tx.source_account ?? tx.source_account_ed25519 ?? "";

  const auth: AuthNode[] = [];
  const steps = tx.operations.map((operation, index): Step => {
    const operationSource = operation.source_account ?? source;
    const [type, opBody] = arm(operation.body);
    if (type === "invoke_host_function") {
      const decoded = contractStep(opBody, operationSource, index);
      auth.push(...decoded.auth);
      return decoded.step;
    }
    const step: ClassicStep = {
      kind: "classic",
      index,
      type,
      source: operationSource,
      summary: classicSummary(type, opBody),
      details: opBody ?? null,
    };
    return step;
  });

  const assets = new Set<string>(["native"]);
  collectAssets(tx.operations, assets);

  const [, extension] = arm(tx.ext);
  const data = extension as SorobanData | undefined;
  let resource: ResourceBreakdown | undefined;
  if (data?.resources) {
    const { footprint, instructions, disk_read_bytes, write_bytes } = data.resources;
    collectAssets(footprint, assets);
    resource = {
      instructions,
      diskReadBytes: disk_read_bytes,
      writeBytes: write_bytes,
      resourceFee: BigInt(data.resource_fee),
      readOnlyEntries: footprint.read_only.length,
      readWriteEntries: footprint.read_write.length,
    };
  }

  const [condition, preconditions] = arm(tx.cond ?? "none");
  const extraSigners =
    condition === "v2" ? ((preconditions as { extra_signers: string[] }).extra_signers ?? []) : [];

  return {
    source,
    feeSource: feeSource ?? source,
    feeMax: feeMax ?? BigInt(tx.fee),
    resource,
    extraSigners,
    signatureHints: [...outerHints, ...signed.signatures.map((item) => item.hint)],
    steps,
    auth,
    assets: [...assets],
  };
}
