import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { prepareDownloads } from './packages.mjs';

for (const dir of ['.openai', '.sites-runtime', 'public/type']) {
  mkdirSync(dir, { recursive: true });
}
for (const [source, target] of [
  ['.openai/hosting.example.json', '.openai/hosting.json'],
]) {
  if (!existsSync(target)) copyFileSync(source, target, constants.COPYFILE_EXCL);
}

for (const name of ['inter-400Regular.woff', 'inter-700Bold.woff']) {
  const contents = readFileSync('fonts/' + name + '.b64', 'ascii');
  writeFileSync('public/type/' + name, Buffer.from(contents, 'base64'));
}

prepareDownloads();

// Local Wrangler migration target. Keep the binding in sync with vite.config.ts.
writeFileSync('.sites-runtime/local.json', JSON.stringify({
  name: 'strate-3d-local',
  compatibility_date: '2026-05-15',
  d1_databases: [{
    binding: 'DB', database_name: 'site-creator-d1',
    database_id: '00000000-0000-4000-8000-000000000000',
    migrations_dir: '../drizzle',
  }],
}));
