import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { exportBackup, importBackup, validate } from "./backup.js";

function fixture() {
  const binaries = new Map();
  function file(name, type, content) {
    const bytes = Buffer.from(content);
    const hash = createHash("sha256").update(bytes).digest("hex");
    binaries.set(hash, new Blob([bytes], { type }));
    return { name, type, size: bytes.length, hash, seed: true, gzip: true, libraryId: "libfile_fixture" };
  }
  const cover = file("aperçu.webp", "image/webp", "abc");
  const model = file("Essai.stl", "application/octet-stream", [1, 4, 7, 255, 0, 24]);
  const db = {
    models: [{
      id: "m", name: "Essai", category: "Divers", source: "Personnel", status: "success",
      tags: ["A"], makerworld: "https://makerworld.com/fr/models/1", history: [],
      photos: [{ ...cover, name: "photo.webp" }], cover,
      versions: [{ id: "v", label: "v1", meta: { g: 10, s: 450 }, files: [model], cover }]
    }],
    prints: [{
      id: "p", modelId: "m", versionId: "v", date: "2025-02-18", status: "success",
      qty: 1, g: 9, allocations: [{ spoolId: "s", g: 9 }], kwh: null
    }],
    spools: [{ id: "s", remaining: 991, total: 1000, material: "PLA", brand: "Test", price: 25, history: [] }],
    settings: { watts: 80, kwh: 0.21, kg: 22 },
    live: { state: "IDLE", trays: [], jobs: [] }
  };
  return { db, binaries, read: async desc => binaries.get(desc.hash) };
}
test("binary round trip preserves records and file names, removes all old locators and deduplicates", async () => {
  const { db, binaries, read } = fixture();
  const events = [], writes = new Map(), progress = s => events.push(s);
  const archive = await exportBackup(db, { read, progress });
  const result = await importBackup(archive, {
    progress, async write(blob, d) {
      assert(!d.seed && !d.gzip && !d.libraryId);
      assert(!writes.has(d.hash));
      writes.set(d.hash, await blob.arrayBuffer());
    }
  });
  assert.equal(events.length, 6);
  assert.equal(writes.size, binaries.size);
  for (const [hash, content] of binaries) assert.deepEqual(writes.get(hash), await content.arrayBuffer());
  const expected = JSON.parse(JSON.stringify(db, (k, v) => ["seed","gzip","libraryId"].includes(k) ? undefined : v));
  assert.deepEqual(result, expected);
  assert.equal(db.models[0].cover.seed, true);
});

test("supports a new library with no files and preserves zeroes", async () => {
  const db = { models: [], spools: [], prints: [], settings: { kwh: 0 } };
  const b = await exportBackup(db, { read: assert.fail });
  assert.deepEqual(await importBackup(b, { write: assert.fail }), db);
});

test("no write before all hashes and boundaries are verified", async () => {
  const { db, read } = fixture();
  const b = await exportBackup(db, { read });
  const bytes = Buffer.from(await b.arrayBuffer());
  const damaged = index => {
    const copy = Buffer.from(bytes);
    copy[index] ^= 1;
    return new Blob([copy]);
  };
  let writes = 0;
  for (const corrupt of [
    b.slice(0, 22), b.slice(0, -1), new Blob([b, "x"]),
    damaged(0), damaged(8), damaged(12), damaged(16), damaged(50), damaged(b.size - 1)
  ]) {
    await assert.rejects(importBackup(corrupt, { write: () => { writes++; } }));
  }
  assert.equal(writes, 0);
});

test("bad payload and failed storage cannot return a successful backup or restore", async () => {
  const { db, read } = fixture();
  await assert.rejects(exportBackup(db, { read: () => new Blob(["xxx"]) }), /SHA-256/);
  const b = await exportBackup(db, { read });
  await assert.rejects(importBackup(b, { write: () => { throw new Error("storage"); } }), /storage/);
});

test("semantic validation rejects broken references, duplicate IDs, unsafe links, paths, and sizes", () => {
  for (const mutate of [
    db => { db.models[0].makerworld = "https://makerworld.com.example.org"; },
    db => { db.models[0].makerworld = "javascript:alert(1)"; },
    db => { db.models[0].makerworld = "https://makerworld.com@example.org"; },
    db => { db.models[0].cover.name = "../x"; },
    db => { db.models[0].cover.size = 95 * 1024 * 1024; },
    db => { db.models[0].photos[0].size++; },
    db => { db.models[0].photos[0].hash = "../a"; },
    db => { db.models.push(db.models[0]); },
    db => { db.prints[0].date = "2025-02-30"; },
    db => { db.prints[0].modelId = "absent"; },
    db => { db.prints[0].versionId = "absent"; },
    db => { db.spools[0].remaining = -1; },
    db => { db.spools = []; },
    db => { db.settings = JSON.parse('{"__proto__":{"bad":true}}'); }
  ]) {
    const { db } = fixture();
    assert.equal(validate(db), true);
    mutate(db);
    assert.throws(() => validate(db));
  }
});
