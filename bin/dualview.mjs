#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createReadStream, existsSync, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const USAGE = `Usage: dualview [transaction hash] [options]

  --network testnet|mainnet   network of the transaction (default testnet)
  --rpc-url <url>             Stellar RPC to query (default: DUALVIEW_RPC_URL,
                              or the public testnet RPC; mainnet needs one)
  --port <number>             local port, 0 picks a free one (default 4173)
  --no-open                   print the address without opening a browser
  -h, --help                  show this help`;

/** Only loopback host names are served, so another site cannot reach the server through DNS. */
function isLoopbackHost(header) {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(header ?? "");
}

export function makeServer(directory, config = {}) {
  const root = path.resolve(directory);
  return createServer(async (req, res) => {
    if (!isLoopbackHost(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = decodeURIComponent(url.pathname);
      if (pathname === "/config.json") {
        const body = JSON.stringify(config);
        res.writeHead(200, {
          "content-type": mime[".json"],
          "content-length": Buffer.byteLength(body),
          "cache-control": "no-store",
        });
        res.end(req.method === "HEAD" ? undefined : body);
        return;
      }
      if (pathname.includes("\\") || pathname.includes("\0")) throw new Error("Invalid path");
      const filename = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
      const relative = path.relative(root, filename);
      if (
        relative === ".." ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      ) {
        throw new Error("Invalid path");
      }
      const info = await stat(filename);
      if (!info.isFile()) throw new Error("File unavailable");
      res.writeHead(200, {
        "content-type": mime[path.extname(filename)] ?? "application/octet-stream",
        "content-length": info.size,
        "x-content-type-options": "nosniff",
      });
      if (req.method === "HEAD") res.end();
      else
        createReadStream(filename)
          .on("error", () => res.destroy())
          .pipe(res);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
    }
  });
}

/** Validates the command line. Throws with a message for the user. */
export function parseCli(args, env = {}) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      port: { type: "string", default: "4173" },
      network: { type: "string", default: "testnet" },
      "rpc-url": { type: "string" },
      "no-open": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const hash = positionals[0];
  const port = Number(values.port);
  if (positionals.length > 1 || (hash !== undefined && !/^[a-f0-9]{64}$/i.test(hash))) {
    throw new Error("Provide at most one 64-character transaction hash.");
  }
  if (values.network !== "testnet" && values.network !== "mainnet") {
    throw new Error("Network must be testnet or mainnet.");
  }
  if (!/^\d+$/.test(values.port) || port > 65535) throw new Error("Port must be 0 to 65535.");
  const rpcUrl = values["rpc-url"] || env.DUALVIEW_RPC_URL || undefined;
  if (rpcUrl !== undefined && !/^https?:\/\/\S+$/i.test(rpcUrl)) {
    throw new Error("The RPC URL must start with http:// or https://.");
  }
  return {
    hash,
    port,
    network: values.network,
    rpcUrl,
    open: !values["no-open"],
    help: values.help,
  };
}

export function pageUrl(port, { hash, network }) {
  const url = new URL(`http://127.0.0.1:${port}`);
  if (hash) url.searchParams.set("hash", hash);
  url.searchParams.set("network", network);
  return url;
}

function openBrowser(url) {
  const [program, args] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  const child = spawn(program, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => console.error(`Open this URL in your browser: ${url}`));
  child.unref();
}

function start(args) {
  const options = parseCli(args, process.env);
  if (options.help) {
    console.log(USAGE);
    return;
  }
  const dist = fileURLToPath(new URL("../dist", import.meta.url));
  if (!existsSync(path.join(dist, "index.html"))) {
    throw new Error("Build the web app with npm run build first.");
  }
  const server = makeServer(dist, options.rpcUrl ? { rpcUrl: options.rpcUrl } : {});
  server.on("error", (error) => {
    console.error(`Dualview: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(options.port, "127.0.0.1", () => {
    const url = pageUrl(server.address().port, options);
    console.log(`Dualview listening at ${url}`);
    if (options.open) openBrowser(url.href);
  });
}

// npm installs the command as a symlink, so compare real paths.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    start(process.argv.slice(2));
  } catch (error) {
    console.error(`Dualview: ${error.message}`);
    process.exitCode = 1;
  }
}
