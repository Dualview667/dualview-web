#!/usr/bin/env node
// Copies the decoder sources and the sample transaction from a dualview-library checkout.
//
//   node scripts/sync-core.mjs <path-to-dualview-library>   copy and record the hashes
//   node scripts/sync-core.mjs --check                      verify the committed copy
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const vendor = path.join(root, "vendor", "dualview-core");
const sample = path.join(root, "public", "fixtures", "sample.json");
const manifest = path.join(vendor, "manifest.json");

async function hashes() {
  const entries = await readdir(path.join(vendor, "src"), { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
  files.push(sample);
  const pairs = await Promise.all(
    files.map(async (file) => {
      const text = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
      const name = path.relative(root, file).split(path.sep).join("/");
      return [name, createHash("sha256").update(text).digest("hex")];
    }),
  );
  return Object.fromEntries(pairs.sort(([a], [b]) => a.localeCompare(b)));
}

const [argument] = process.argv.slice(2);
if (argument === "--check") {
  const expected = JSON.parse(await readFile(manifest, "utf8")).files;
  const actual = await hashes();
  const changed = Object.keys({ ...expected, ...actual }).filter(
    (name) => expected[name] !== actual[name],
  );
  if (changed.length) {
    console.error(`Vendored files differ from the manifest:\n  ${changed.join("\n  ")}`);
    console.error("Change the library first, then run scripts/sync-core.mjs with its path.");
    process.exit(1);
  }
  console.log("Vendored decoder matches its manifest.");
} else if (argument) {
  const library = path.resolve(argument);
  const { version } = JSON.parse(await readFile(path.join(library, "package.json"), "utf8"));
  await rm(vendor, { recursive: true, force: true });
  await mkdir(vendor, { recursive: true });
  await mkdir(path.dirname(sample), { recursive: true });
  await cp(path.join(library, "src"), path.join(vendor, "src"), { recursive: true });
  await cp(path.join(library, "LICENSE"), path.join(vendor, "LICENSE"));
  await cp(path.join(library, "test", "fixtures", "contract-auth.json"), sample);
  const record = { package: "@dualview/core", version, files: await hashes() };
  await writeFile(manifest, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`Vendored @dualview/core ${version}.`);
} else {
  console.error("Usage: node scripts/sync-core.mjs <library path> | --check");
  process.exit(2);
}
