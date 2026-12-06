/**
 * db-collections-report.cjs — READ-ONLY report of the collections in the
 * MongoDB cluster used by the Fockis API (MONGO_URI in apps/api/.env).
 *
 * It changes nothing: it only lists databases, collections and their
 * approximate document counts, so you can decide which unused collections
 * (if any) to remove to get under the 500-collection limit of Atlas
 * shared/free clusters. The connection string is never printed.
 *
 * Run from apps/api:   node scripts/db-collections-report.cjs
 */

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

function readEnv() {
  const file = path.join(__dirname, "..", ".env");
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
  return env;
}

(async () => {
  const uri = process.env.MONGO_URI || readEnv().MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI was not found in apps/api/.env or the environment.");
    process.exit(1);
  }
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 15000 }).asPromise();
  const client = conn.getClient();
  let dbNames = [];
  try {
    const r = await client.db("admin").admin().listDatabases({ nameOnly: true });
    dbNames = r.databases.map((d) => d.name).filter((n) => !["admin", "local", "config"].includes(n));
  } catch {
    dbNames = [conn.db.databaseName];
  }

  console.log(`The API uses the database: "${conn.db.databaseName}"`);
  console.log(`Databases in this cluster: ${dbNames.join(", ")}`);

  let total = 0;
  const empty = [];
  for (const name of dbNames) {
    const db = client.db(name);
    const cols = await db.listCollections({}, { nameOnly: false }).toArray();
    total += cols.length;
    const rows = [];
    for (const c of cols) {
      let n = "view";
      if (c.type !== "view") {
        try {
          n = await db.collection(c.name).estimatedDocumentCount();
        } catch {
          n = "?";
        }
      }
      rows.push({ name: c.name, n });
      if (n === 0) empty.push(`${name}.${c.name}`);
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    console.log(`\n=== Database "${name}" — ${cols.length} collections${name === conn.db.databaseName ? " (used by the API)" : ""}`);
    for (const r of rows) console.log(`  ${String(r.n).padStart(9)}  ${r.name}`);
  }

  console.log(`\nTOTAL collections in this cluster: ${total} (Atlas shared/free limit: 500)`);
  console.log(`Empty collections (0 documents): ${empty.length}`);
  for (const e of empty) console.log(`  - ${e}`);
  const ws = empty.filter((e) => /\.ws_/.test(e));
  if (ws.length) console.log(`(${ws.length} of them are Personal Workspace collections created but not used yet.)`);
  console.log("\nNothing was changed. Review the list before removing anything.");
  await conn.close();
})().catch((e) => {
  console.error("Report failed:", e.message);
  process.exit(1);
});
