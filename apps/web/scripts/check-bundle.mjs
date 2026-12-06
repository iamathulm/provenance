/**
 * Fails when a secret appears in the built web app: `.next/static` is served to every browser and
 * `.next/server` holds the server code, which must hold none either. Run after `next build`.
 * Values of the deployment's own secrets are read from the environment when they are set.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { findSecrets } from "./bundle-secrets.mjs";

const ROOTS = [".next/static", ".next/server"];
const SECRET_VARIABLES = ["SESSION_SECRET", "DATABASE_URL", "QDRANT_API_KEY", "GROQ_API_KEY"];
const TEXT_FILE = /\.(js|mjs|cjs|json|html|css|txt|map|rsc|body|meta)$/;

function* files(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (TEXT_FILE.test(entry.name)) yield path;
  }
}

const extra = SECRET_VARIABLES.map((name) => process.env[name]).filter(Boolean);
let scanned = 0;
const findings = [];

for (const root of ROOTS) {
  try {
    readdirSync(root);
  } catch {
    console.error(`check-bundle: ${root} not found; run \`npm run build\` first.`);
    process.exit(2);
  }
  for (const path of files(root)) {
    scanned += 1;
    const found = findSecrets(readFileSync(path, "utf8"), extra);
    if (found.length > 0) findings.push(`${path}: ${found.join(", ")}`);
  }
}

if (findings.length > 0) {
  console.error(`check-bundle: secrets found in ${findings.length} file(s):\n${findings.join("\n")}`);
  process.exit(1);
}
console.log(`check-bundle: ${scanned} files scanned, no secrets (${extra.length} environment values checked).`);
