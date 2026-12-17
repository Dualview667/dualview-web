import { StrKey } from "@stellar/stellar-sdk";
import type { SubCall } from "../model.js";
import type { DiagnosticEventJson } from "./meta.js";
import { arm, scValue } from "./values.js";

function contractFromHex(hex: string): string {
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  return StrKey.encodeContract(bytes as Parameters<typeof StrKey.encodeContract>[0]);
}

/**
 * Rebuilds the call tree from the host's `fn_call` and `fn_return` diagnostic events.
 * Returns the outermost calls. A node without a logged return keeps `completed: false`.
 */
export function callTree(events: DiagnosticEventJson[]): SubCall[] {
  const roots: SubCall[] = [];
  const stack: SubCall[] = [];
  for (const { event } of events) {
    if (event.type !== "diagnostic") continue;
    const { topics, data } = event.body.v0;
    const [first, second, third] = topics.map((topic) => arm(topic)[1]);
    if (first === "fn_call") {
      const [dataType, body] = arm(data);
      // The host logs `void` for a call without arguments.
      const args = dataType === "vec" ? (body as unknown[]) : dataType === "void" ? [] : [data];
      const call: SubCall = {
        contractId: contractFromHex(second as string),
        functionName: third as string,
        args: args.map(scValue),
        completed: false,
        calls: [],
      };
      (stack.at(-1)?.calls ?? roots).push(call);
      stack.push(call);
    } else if (first === "fn_return") {
      const call = stack.pop();
      if (call) {
        call.returnValue = scValue(data);
        call.completed = true;
      }
    }
  }
  return roots;
}
