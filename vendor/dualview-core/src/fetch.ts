/** Fetch a transaction by hash from a Stellar RPC server (`getTransaction`). */

export interface TransactionXdr {
  /** Base64 TransactionEnvelope. */
  envelopeXdr: string;
  /** Base64 TransactionResult, when known. */
  resultXdr?: string;
  /** Base64 TransactionMeta, when known. */
  resultMetaXdr?: string;
  hash?: string;
  ledger?: number;
  /** Ledger close time in Unix seconds. */
  createdAt?: number;
  /** Base64 DiagnosticEvent values that the RPC returned next to the meta. */
  diagnosticEventsXdr?: string[];
}

export interface FetchOptions {
  rpcUrl: string;
  /** Injectable for tests. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class DualviewError extends Error {
  constructor(
    message: string,
    readonly code: "invalid_input" | "not_found" | "rpc_error",
  ) {
    super(message);
    this.name = "DualviewError";
  }
}

export function isTransactionHash(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value);
}

export async function fetchTransaction(
  hash: string,
  options: FetchOptions,
): Promise<TransactionXdr> {
  if (!isTransactionHash(hash)) {
    throw new DualviewError("transaction hash must be 64 hex characters", "invalid_input");
  }
  const url = new URL(options.rpcUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new DualviewError("rpcUrl must be an http or https URL", "invalid_input");
  }
  const doFetch = options.fetch ?? fetch;
  let body: unknown;
  try {
    const response = await doFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: { hash: hash.toLowerCase() },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
    if (!response.ok) {
      throw new DualviewError(`RPC returned HTTP ${response.status}`, "rpc_error");
    }
    body = await response.json();
  } catch (error) {
    if (error instanceof DualviewError) throw error;
    // The URL may carry an API key, so it is left out of the message.
    throw new DualviewError(
      `RPC request failed: ${error instanceof Error ? error.name : "unknown error"}`,
      "rpc_error",
    );
  }
  return parseGetTransaction(hash.toLowerCase(), body);
}

interface RpcBody {
  error?: { message?: string };
  result?: {
    status?: string;
    ledger?: number;
    createdAt?: number | string;
    envelopeXdr?: string;
    resultXdr?: string;
    resultMetaXdr?: string;
    diagnosticEventsXdr?: string[];
    events?: { diagnosticEventsXdr?: string[] };
  };
}

function parseGetTransaction(hash: string, body: unknown): TransactionXdr {
  const { error, result } = (body ?? {}) as RpcBody;
  if (error) {
    throw new DualviewError(`RPC error: ${error.message ?? "unknown"}`, "rpc_error");
  }
  if (!result || result.status === "NOT_FOUND") {
    throw new DualviewError(
      "transaction not found: check the network, and note that RPC keeps limited history",
      "not_found",
    );
  }
  if (!result.envelopeXdr) {
    throw new DualviewError("RPC response has no envelopeXdr", "rpc_error");
  }
  return {
    hash,
    ledger: result.ledger,
    createdAt: result.createdAt === undefined ? undefined : Number(result.createdAt),
    envelopeXdr: result.envelopeXdr,
    resultXdr: result.resultXdr,
    resultMetaXdr: result.resultMetaXdr,
    diagnosticEventsXdr: result.diagnosticEventsXdr ?? result.events?.diagnosticEventsXdr,
  };
}
