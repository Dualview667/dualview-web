import type { Server } from "node:http";

export function makeServer(directory: string, config?: { rpcUrl?: string }): Server;

export function parseCli(
  args: string[],
  env?: Record<string, string | undefined>,
): {
  hash: string | undefined;
  port: number;
  network: "testnet" | "mainnet";
  rpcUrl: string | undefined;
  open: boolean;
  help: boolean;
};

export function pageUrl(port: number, options: { hash?: string; network: string }): URL;
