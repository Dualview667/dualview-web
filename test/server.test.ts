import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeServer, pageUrl, parseCli } from "../bin/dualview.mjs";

let directory: string;
let port: number;
let server: ReturnType<typeof makeServer>;

beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "dualview-test-"));
  await writeFile(path.join(directory, "index.html"), "<!doctype html>ok");
  server = makeServer(directory, { rpcUrl: "https://rpc.example/key" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.close();
  await rm(directory, { recursive: true, force: true });
});

function get(url: string, options: { method?: string; host?: string } = {}) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const headers = options.host ? { host: options.host } : {};
    request({ host: "127.0.0.1", port, path: url, method: options.method, headers }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
    })
      .on("error", reject)
      .end();
  });
}

describe("local server", () => {
  it("serves the app and the RPC configuration", async () => {
    expect(await get("/")).toEqual({ status: 200, body: "<!doctype html>ok" });
    expect(await get("/config.json")).toMatchObject({
      status: 200,
      body: '{"rpcUrl":"https://rpc.example/key"}',
    });
  });

  it("refuses path traversal, other methods and other host names", async () => {
    expect((await get("/..%2f..%2fpackage.json")).status).toBe(404);
    expect((await get("/%5c..%5cpackage.json")).status).toBe(404);
    expect((await get("/missing.js")).status).toBe(404);
    expect((await get("/", { method: "POST" })).status).toBe(405);
    expect((await get("/config.json", { host: "attacker.example" })).status).toBe(403);
    // Names that only start like a loopback host, as a DNS rebinding attack would use.
    expect((await get("/config.json", { host: "127.0.0.1.nip.io" })).status).toBe(403);
    expect((await get("/config.json", { host: "localhost.attacker.example:4173" })).status).toBe(403);
    expect((await get("/", { host: `localhost:${port}` })).status).toBe(200);
  });
});

describe("command line", () => {
  const hash = "a".repeat(64);

  it("reads the hash, network and RPC URL", () => {
    expect(parseCli([hash, "--network", "mainnet", "--rpc-url", "https://r"], {})).toMatchObject({
      hash,
      network: "mainnet",
      rpcUrl: "https://r",
      port: 4173,
      open: true,
    });
    expect(parseCli(["--no-open"], { DUALVIEW_RPC_URL: "http://env" })).toMatchObject({
      rpcUrl: "http://env",
      open: false,
    });
  });

  it("keeps the RPC URL out of the page address", () => {
    const url = pageUrl(4173, { hash, network: "testnet" });
    expect(url.href).toBe(`http://127.0.0.1:4173/?hash=${hash}&network=testnet`);
  });

  it("rejects invalid values", () => {
    expect(() => parseCli(["abc"], {})).toThrow("64-character");
    expect(() => parseCli(["--network", "local"], {})).toThrow("testnet or mainnet");
    expect(() => parseCli(["--port", "70000"], {})).toThrow("Port");
    expect(() => parseCli(["--rpc-url", "ftp://x"], {})).toThrow("http");
  });
});
