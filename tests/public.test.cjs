const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {unzipSync} = require('fflate');

test('Le démarrage vierge fonctionne sans historique, pièces ou prix personnels', async () => {
  const {loadDb, defaults} = await import('../app/data.js');
  const empty = JSON.parse(fs.readFileSync('scripts/empty.json', 'utf8'));
  assert.deepEqual(empty, {models: [], prints: [], spools: [], settings: {}});
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async path => {
      if (path === '/api/vault') return Response.json({rev: 0, initial: {}});
      assert.equal(path, '/api/seed?file=index.json');
      return Response.json(empty);
    };
    assert.deepEqual(await loadDb(), {rev: 0, db: {...empty, settings: defaults}});
  } finally { globalThis.fetch = real; }
});

test('Les téléchargements ne contiennent que les sources prévues et une origine précise', async () => {
  const {archive, bridge, extension, origin, placeholder} = await import('../scripts/packages.mjs');
  const host = 'https://atelier.example.test';
  for (const invalid of ['http://example.test', 'https://*.example.test', host+'/', host+'?x', host+':123', 'https://demo@example.test']) {
    assert.throws(() => origin(invalid));
  }
  const bytes = archive('extension', extension, host);
  const files = unzipSync(bytes);
  const text = (items, file) => Buffer.from(items[file]).toString('utf8');
  assert.equal(extension.length, 17);
  assert.deepEqual(Object.keys(files).sort(), [...extension].sort());
  assert.equal(JSON.parse(text(files, 'manifest.json')).host_permissions.at(-1), host+'/*');
  assert.ok(text(files, 'receiver.js').includes(host));
  assert.ok(text(files, 'queue.js').includes(host));
  assert.equal(Object.values(files).some(f => Buffer.from(f).includes(placeholder)), false);
  const agent = unzipSync(archive('bridge', bridge, host));
  assert.ok(text(agent, 'collector.py').includes(host));
  assert.ok(agent['install.py'] && agent['Installer.cmd']);
  assert.ok(Object.keys(agent).every(n => /^[a-z-]+\.(py|md|cmd)$/i.test(n)));
});
