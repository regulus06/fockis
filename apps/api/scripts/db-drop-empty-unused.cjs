/**
 * db-drop-empty-unused.cjs — removes ONLY EMPTY collections (0 documents)
 * from ONE database that the API does NOT use (default: "fockis").
 *
 * Safety:
 *  - refuses to touch the database the API uses (the one in MONGO_URI);
 *  - re-counts every collection right before removing it and skips any
 *    that has even one document;
 *  - never touches collections that contain data;
 *  - does nothing unless you add --confirm (without it, it only shows the list).
 *
 * Run from apps/api:
 *   node scripts/db-drop-empty-unused.cjs            (preview, changes nothing)
 *   node scripts/db-drop-empty-unused.cjs --confirm  (removes the empty collections)
 *   node scripts/db-drop-empty-unused.cjs --db=otherName [--confirm]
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
  const confirm = process.argv.includes("--confirm");
  const target = (process.argv.find((a) => a.startsWith("--db=")) || "--db=fockis").slice(5);
  const uri = process.env.MONGO_URI || readEnv().MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI was not found in apps/api/.env or the environment.");
    process.exit(1);
  }
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 15000 }).asPromise();
  const apiDb = conn.db.databaseName;
  if (target === apiDb) {
    console.error(`Refusing: "${target}" is the database the API uses.`);
    await conn.close();
    process.exit(1);
  }
  const db = conn.getClient().db(target);
  const cols = (await db.listCollections({}, { nameOnly: false }).toArray()).filter((c) => c.type !== "view" && !c.name.startsWith("system."));
  if (!cols.length) {
    console.log(`Database "${target}" has no collections. Nothing to do.`);
    await conn.close();
    return;
  }

  const empty = [];
  const kept = [];
  for (const c of cols) {
    const n = await db.collection(c.name).countDocuments({}, { limit: 1 });
    (n === 0 ? empty : kept).push(c.name);
  }
  console.log(`API database: "${apiDb}" (not touched)`);
  console.log(`Target database: "${target}" — ${cols.length} collections, ${empty.length} empty, ${kept.length} with data (kept: ${kept.join(", ") || "none"})`);

  if (!confirm) {
    console.log(`\nPREVIEW ONLY — nothing was removed. These ${empty.length} empty collections would be removed:`);
    for (const n of empty) console.log("  - " + n);
    console.log("\nTo remove them, run again with --confirm");
    await conn.close();
    return;
  }

  let removed = 0;
  for (const name of empty) {
    const n = await db.collection(name).countDocuments({}, { limit: 1 });
    if (n !== 0) {
      console.log(`  skipped ${name} (it now has data)`);
      continue;
    }
    await db.collection(name).drop();
    removed++;
  }
  console.log(`\nRemoved ${removed} empty collections from "${target}". Collections with data were kept: ${kept.join(", ") || "none"}.`);
  await conn.close();
})().catch((e) => {
  console.error("Failed:", e.message);
  process.exit(1);
});
