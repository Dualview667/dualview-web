import { Asset } from "@stellar/stellar-sdk";

/**
 * A Stellar Asset Contract id is derived from the asset and the network passphrase, so an
 * asset contract is recognised whenever the asset is named somewhere in the transaction.
 */
export class AssetContracts {
  private readonly labels = new Set<string>();
  private readonly byId = new Map<string, string>();

  constructor(private readonly networkPassphrase: string) {
    this.add("native");
  }

  /** Registers a `native` or `CODE:ISSUER` label. Anything else is ignored. */
  add(label: string): void {
    if (this.labels.has(label)) return;
    const id = contractIdFor(label, this.networkPassphrase);
    if (!id) return;
    this.labels.add(label);
    this.byId.set(id, label);
  }

  /**
   * Registers the asset named in an event topic, only when it derives to the contract that
   * emitted the event, so an unrelated contract cannot pose as an asset.
   */
  confirm(label: string, contractId: string): void {
    if (contractIdFor(label, this.networkPassphrase) === contractId) this.add(label);
  }

  assetOf(contractId: string | undefined): string | undefined {
    return contractId === undefined ? undefined : this.byId.get(contractId);
  }
}

export function contractIdFor(label: string, networkPassphrase: string): string | undefined {
  if (label === "native") return Asset.native().contractId(networkPassphrase);
  const [code, issuer, ...rest] = label.split(":");
  if (!code || !issuer || rest.length > 0) return undefined;
  try {
    return new Asset(code, issuer).contractId(networkPassphrase);
  } catch {
    return undefined;
  }
}
