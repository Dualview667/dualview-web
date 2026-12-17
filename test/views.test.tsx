/** Renders each view from the bundled sample, a contract-to-contract call recorded on testnet. */
import { readFileSync } from "node:fs";
import { explain, toJsonModel } from "@dualview/core";
import type { TransactionXdr } from "@dualview/core";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { formatAmount, formatAsset, formatValue } from "../src/format";
import { Authorization, Balances, RawXdr, Timeline } from "../src/views";

const sample = JSON.parse(
  readFileSync(new URL("../public/fixtures/sample.json", import.meta.url), "utf8"),
) as TransactionXdr;
let tx: ReturnType<typeof toJsonModel>;

beforeAll(async () => {
  tx = toJsonModel(await explain(sample));
});

describe("views of the sample transaction", () => {
  it("shows the invocation and the nested asset contract call", () => {
    const html = renderToStaticMarkup(<Timeline tx={tx} />);
    expect(html).toContain("Invoke relay");
    expect(html).toContain(".transfer(");
    expect(html).toContain("asset contract");
    expect(html).toContain("returned 30000000");
  });

  it("shows the signed authorization tree", () => {
    const html = renderToStaticMarkup(<Authorization tx={tx} />);
    expect(html).toContain("Signed authorization entry");
    expect(html).toContain("relay(");
    expect(html).toContain("transfer(");
  });

  it("shows ledger balances in asset units", () => {
    const html = renderToStaticMarkup(<Balances tx={tx} />);
    expect(html).toContain("DVUSD:");
    expect(html).toContain("-3<");
    expect(html).toContain("+3<");
    expect(html).toContain("ledger entry");
    expect(html).toContain("No trustline changes.");
  });

  it("shows the raw XDR", () => {
    expect(renderToStaticMarkup(<RawXdr tx={tx} />)).toContain(sample.envelopeXdr);
  });
});

describe("formatting", () => {
  it("scales classic assets and keeps token amounts in base units", () => {
    expect(formatAmount("15000000", "native")).toBe("1.5");
    expect(formatAmount("15000000", "CAB")).toBe("15000000");
    expect(formatAsset("native")).toBe("XLM");
    expect(formatValue(null)).toBe("void");
    expect(formatValue({ a: "1" })).toBe('{"a":"1"}');
  });
});
