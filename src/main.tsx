import { explain, toJsonModel } from "@dualview/core";
import type { DualviewTxJson, TransactionXdr } from "@dualview/core";
import { Networks } from "@stellar/stellar-sdk";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { compact, formatAmount } from "./format";
import { Authorization, Balances, RawXdr, Timeline, views } from "./views";
import type { View } from "./views";
import "./style.css";

type Network = "testnet" | "mainnet";
type InputMode = "hash" | "xdr";

const passphrases = { testnet: Networks.TESTNET, mainnet: Networks.PUBLIC };
const publicRpc = { testnet: "https://soroban-testnet.stellar.org", mainnet: "" };
const query = new URLSearchParams(location.search);
const initialNetwork: Network = query.get("network") === "mainnet" ? "mainnet" : "testnet";
const initialHash = query.get("hash") ?? "";

/** The CLI can pass an RPC URL through `config.json`, which keeps it out of the page address. */
async function configuredRpc(): Promise<string | undefined> {
  try {
    const response = await fetch("./config.json");
    if (!response.ok) return undefined;
    const config = (await response.json()) as { rpcUrl?: unknown };
    return typeof config.rpcUrl === "string" ? config.rpcUrl : undefined;
  } catch {
    return undefined;
  }
}

function App() {
  const [network, setNetwork] = useState<Network>(initialNetwork);
  const [rpc, setRpc] = useState(publicRpc[initialNetwork]);
  const [configured, setConfigured] = useState<string>();
  const [mode, setMode] = useState<InputMode>("hash");
  const [hash, setHash] = useState(initialHash);
  const [raw, setRaw] = useState("");
  const [tx, setTx] = useState<DualviewTxJson>();
  const [sampleLoaded, setSampleLoaded] = useState(false);
  const [view, setView] = useState<View>("Timeline");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);

  async function inspect(work: () => Promise<DualviewTxJson>, sample: boolean) {
    const id = ++request.current;
    setError("");
    setBusy(true);
    try {
      const model = await work();
      if (id !== request.current) return;
      setTx(model);
      setSampleLoaded(sample);
      setView("Timeline");
    } catch (problem) {
      if (id !== request.current) return;
      // Clear the previous result so it is not read as the answer to this request.
      setTx(undefined);
      setError(problem instanceof Error ? problem.message : "Could not inspect this transaction.");
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  const fromHash = (value: string, rpcUrl: string, selected: Network) => async () =>
    toJsonModel(
      await explain(value, { rpcUrl, networkPassphrase: passphrases[selected] }),
    );

  const sample = () =>
    inspect(async () => {
      const response = await fetch("./fixtures/sample.json");
      if (!response.ok) throw new Error("The sample fixture is unavailable.");
      const input = (await response.json()) as TransactionXdr;
      return toJsonModel(await explain(input, { networkPassphrase: Networks.TESTNET }));
    }, true);

  useEffect(() => {
    void (async () => {
      const override = await configuredRpc();
      if (override) {
        setConfigured(override);
        setRpc(override);
      }
      const rpcUrl = override ?? publicRpc[initialNetwork];
      if (!initialHash) await sample();
      else if (rpcUrl) await inspect(fromHash(initialHash, rpcUrl, initialNetwork), false);
      else setError("Enter a Stellar RPC URL for this network, then select Inspect.");
    })();
    // Runs once for the parameters the page was opened with.
  }, []);

  function changeNetwork(selected: Network) {
    setNetwork(selected);
    setRpc(selected === initialNetwork && configured ? configured : publicRpc[selected]);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "hash") {
      if (!/^[0-9a-f]{64}$/i.test(hash.trim())) {
        setError("Enter a 64-character transaction hash.");
        return;
      }
      if (!rpc.trim()) {
        setError("Enter a Stellar RPC URL for this network.");
        return;
      }
      void inspect(fromHash(hash.trim(), rpc.trim(), network), false);
      return;
    }
    void inspect(async () => {
      const text = raw.trim();
      if (!text) {
        throw new Error(
          "Paste an envelope or a JSON object containing envelopeXdr, resultXdr, and resultMetaXdr.",
        );
      }
      const input = text.startsWith("{")
        ? (JSON.parse(text) as TransactionXdr)
        : { envelopeXdr: text };
      if (typeof input?.envelopeXdr !== "string" || !input.envelopeXdr.trim()) {
        throw new Error("The XDR input needs an envelopeXdr string.");
      }
      return toJsonModel(await explain(input, { networkPassphrase: passphrases[network] }));
    }, false);
  }

  const known = tx !== undefined && tx.resultCode !== "unknown";
  return (
    <main className="workspace">
      <header className="masthead">
        <a className="brand" href="./">
          <span aria-hidden="true" className="brand-mark">
            D
          </span>
          Dualview
        </a>
        <span className="workspace-label">Stellar transaction debugger</span>
        <button
          className="secondary sample"
          type="button"
          onClick={() => void sample()}
          disabled={busy}
        >
          Load sample
        </button>
      </header>

      <section className="controls" aria-labelledby="source-title">
        <div className="section-head">
          <h1 id="source-title">Inspect a transaction</h1>
          <span className="network-label">Read-only</span>
        </div>
        <div className="input-tabs" aria-label="Input method">
          <button type="button" aria-pressed={mode === "hash"} onClick={() => setMode("hash")}>
            Transaction hash
          </button>
          <button type="button" aria-pressed={mode === "xdr"} onClick={() => setMode("xdr")}>
            Raw XDR
          </button>
        </div>
        <form onSubmit={submit}>
          <label className="network-field">
            Network
            <select
              value={network}
              onChange={(event) => changeNetwork(event.target.value as Network)}
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet</option>
            </select>
          </label>
          {mode === "hash" ? (
            <>
              <label className="flex-field">
                Hash
                <input
                  value={hash}
                  onChange={(event) => setHash(event.target.value)}
                  placeholder="64-character hash"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="rpc-field">
                RPC URL
                <input
                  value={rpc}
                  onChange={(event) => setRpc(event.target.value)}
                  placeholder="https://your-stellar-rpc"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            </>
          ) : (
            <label className="flex-field">
              Envelope or saved JSON
              <textarea
                value={raw}
                onChange={(event) => setRaw(event.target.value)}
                placeholder="Paste base64 envelope or a saved RPC XDR object"
                rows={3}
                spellCheck={false}
              />
            </label>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Inspecting…" : "Inspect"}
          </button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>

      {tx ? (
        <section aria-label="Transaction details" className="inspector" aria-busy={busy}>
          <div className="transaction-head">
            <div>
              <div className="eyebrow">
                {sampleLoaded ? "Sample transaction (testnet)" : "Transaction"}
              </div>
              <h2 title={tx.hash}>{compact(tx.hash)}</h2>
            </div>
            <div className="transaction-facts">
              <div>
                <span>Ledger</span>
                <strong>{tx.ledger ? tx.ledger.toLocaleString("en-US") : "—"}</strong>
              </div>
              <div>
                <span>Charged fee</span>
                <strong>
                  {tx.fee.charged === null ? "—" : `${formatAmount(tx.fee.charged, "native")} XLM`}
                </strong>
              </div>
              <span className={`status ${known && !tx.successful ? "bad" : ""}`}>
                {known ? (tx.successful ? "Successful" : "Failed") : "Result unavailable"}
              </span>
            </div>
          </div>
          {tx.warnings.length > 0 && (
            <div className="warnings">
              {tx.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}
          <nav className="views" aria-label="Transaction views">
            {views.map((name) => (
              <button
                type="button"
                key={name}
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                {name}
              </button>
            ))}
          </nav>
          {view === "Timeline" && <Timeline tx={tx} />}
          {view === "Authorization" && <Authorization tx={tx} />}
          {view === "Balances" && <Balances tx={tx} />}
          {view === "Raw XDR" && <RawXdr tx={tx} />}
        </section>
      ) : (
        <div className="empty" aria-live="polite">
          {busy
            ? "Loading transaction…"
            : "Enter a hash, paste XDR, or load the sample to see transaction details."}
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
