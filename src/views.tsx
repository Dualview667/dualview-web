import type { DualviewTxJson } from "@dualview/core";
import { compact, formatAmount, formatAsset, formatValue, shortAddresses, signed } from "./format";

type StepJson = DualviewTxJson["steps"][number];
type CallJson = Extract<StepJson, { kind: "contract" }>["calls"][number];
type InvocationJson = DualviewTxJson["auth"][number]["invocation"];

export const views = ["Timeline", "Authorization", "Balances", "Raw XDR"] as const;
export type View = (typeof views)[number];

const Address = ({ value }: { value: string }) => <span title={value}>{compact(value)}</span>;

function ContractName({ contractId, asset }: { contractId?: string; asset?: string }) {
  if (!contractId) return null;
  return (
    <span title={contractId}>
      {asset ? `${formatAsset(asset)} asset contract` : compact(contractId)}
    </span>
  );
}

const argumentList = (args: unknown[]): string => shortAddresses(args.map(formatValue).join(", "));
const fullList = (args: unknown[]): string => args.map(formatValue).join("\n");

function Calls({ calls }: { calls: CallJson[] }) {
  if (!calls.length) return null;
  return (
    <ul className="tree">
      {calls.map((call, index) => (
        <li key={index}>
          <code title={fullList(call.args)}>
            <ContractName contractId={call.contractId} asset={call.asset} />.{call.functionName}(
            {argumentList(call.args)})
          </code>
          {!call.completed && <span className="tag bad">did not return</span>}
          <Calls calls={call.calls} />
        </li>
      ))}
    </ul>
  );
}

export function Timeline({ tx }: { tx: DualviewTxJson }) {
  return (
    <div className="inset">
      <h3>Operations</h3>
      {tx.steps.length ? (
        <ol className="timeline">
          {tx.steps.map((step) => (
            <li key={step.index}>
              <span className="operation-index">{step.index + 1}</span>
              <div>
                <h4>{step.summary}</h4>
                <p>
                  <Address value={step.source} />
                  {step.kind === "contract" && step.contractId && (
                    <>
                      {" → "}
                      <ContractName contractId={step.contractId} asset={step.asset} />
                    </>
                  )}
                </p>
                {step.kind === "contract" && step.args.length > 0 && (
                  <pre title={fullList(step.args)}>
                    {shortAddresses(fullList(step.args))}
                  </pre>
                )}
                {step.kind === "contract" && step.returnValue !== undefined && (
                  <p>returned {formatValue(step.returnValue)}</p>
                )}
                {step.kind === "contract" && <Calls calls={step.calls} />}
              </div>
              <span className={`operation-type ${step.kind}`}>
                {step.kind === "contract" ? "Soroban" : "Classic"}
              </span>
              {step.resultCode && step.resultCode !== "success" && (
                <span className="tag bad">{step.resultCode}</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">No operations in this envelope.</p>
      )}
      <h3>
        Events <span className="count">{tx.events.length}</span>
      </h3>
      {tx.events.length ? (
        <ul className="events">
          {tx.events.map((event, index) => (
            <li key={index}>
              <strong>{formatValue(event.topics[0] ?? event.type)}</strong>
              <span title={event.contractId}>
                {event.asset ? formatAsset(event.asset) : compact(event.contractId ?? event.type)}
              </span>
              <code title={fullList(event.topics)}>
                {event.topics
                  .slice(1)
                  // Asset contract events repeat the asset that is already named.
                  .filter((topic) => topic !== event.asset)
                  .map((topic) => shortAddresses(formatValue(topic)))
                  .join(" · ")}
              </code>
              <code className="event-data">{shortAddresses(formatValue(event.data))}</code>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No events in the supplied metadata.</p>
      )}
    </div>
  );
}

function Invocation({ node }: { node: InvocationJson }) {
  return (
    <li>
      <code title={fullList(node.args)}>
        <ContractName contractId={node.contractId} asset={node.asset} />
        {node.contractId ? "." : ""}
        {node.functionName}({argumentList(node.args)})
      </code>
      {node.subInvocations.length > 0 && (
        <ul className="tree">
          {node.subInvocations.map((child, index) => (
            <Invocation key={index} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function Authorization({ tx }: { tx: DualviewTxJson }) {
  return (
    <div className="inset">
      <h3>
        Soroban authorization <span className="count">{tx.auth.length}</span>
      </h3>
      {tx.auth.length ? (
        tx.auth.map((entry, index) => (
          <div className="raw-card" key={index}>
            <h4>
              <Address value={entry.address} />
            </h4>
            <p className="muted">
              {entry.credentials === "source_account"
                ? "Covered by the source account's envelope signature."
                : `${entry.signed ? "Signed" : "Unsigned"} authorization entry, nonce ${entry.nonce}, valid through ledger ${entry.signatureExpirationLedger}.`}
            </p>
            <ul className="tree">
              <Invocation node={entry.invocation} />
            </ul>
          </div>
        ))
      ) : (
        <p className="muted">This transaction has no Soroban authorization entries.</p>
      )}
      {tx.extraSigners.length > 0 && (
        <>
          <h3>Required extra signers</h3>
          <ul className="tree">
            {tx.extraSigners.map((signer) => (
              <li key={signer}>
                <code>{signer}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted">
        Envelope signature hints: {tx.signatureHints.join(", ") || "none"}. Dualview reports
        signatures and does not verify them.
      </p>
    </div>
  );
}

export function Balances({ tx }: { tx: DualviewTxJson }) {
  return (
    <div className="inset">
      <h3>
        Balance changes <span className="count">{tx.balances.length}</span>
      </h3>
      {tx.balances.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Holder</th>
                <th>Asset</th>
                <th>Before</th>
                <th>After</th>
                <th>Delta</th>
                <th>Read from</th>
              </tr>
            </thead>
            <tbody>
              {tx.balances.map((row) => (
                <tr key={`${row.holder}/${row.asset}`}>
                  <td title={row.holder}>{compact(row.holder)}</td>
                  <td title={row.asset}>{formatAsset(row.asset)}</td>
                  <td>{row.before === null ? "—" : formatAmount(row.before, row.asset)}</td>
                  <td>{row.after === null ? "—" : formatAmount(row.after, row.asset)}</td>
                  <td className={row.delta.startsWith("-") ? "negative" : "positive"}>
                    {signed(formatAmount(row.delta, row.asset))}
                  </td>
                  <td>{row.source === "ledger" ? "ledger entry" : "events"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No balance changes in the supplied metadata.</p>
      )}
      <p className="muted">
        The transaction fee is shown above and is not part of these rows. Rows read from events
        have no opening or closing balance.
      </p>
      <h3>
        Trustline changes <span className="count">{tx.trustlines.length}</span>
      </h3>
      {tx.trustlines.length ? (
        <ul className="events">
          {tx.trustlines.map((line, index) => (
            <li key={index}>
              <strong>{line.change.replace("_", " ")}</strong>
              <span title={line.asset}>{formatAsset(line.asset)}</span>
              <Address value={line.account} />
              {line.byContract && <span className="tag">by contract call</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No trustline changes.</p>
      )}
    </div>
  );
}

export function RawXdr({ tx }: { tx: DualviewTxJson }) {
  return (
    <div className="inset">
      <h3>Raw artifacts</h3>
      {Object.entries(tx.raw).map(([name, value]) => (
        <div className="raw-card" key={name}>
          <h4>{name}</h4>
          {value ? (
            <pre tabIndex={0}>{value}</pre>
          ) : (
            <p className="muted">Unavailable for this input.</p>
          )}
        </div>
      ))}
    </div>
  );
}
