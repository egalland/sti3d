// Check the index, including staged versions with unstaged edits. Report only
// paths and categories, never matching lines or suspected credentials.
import { execFileSync } from 'node:child_process';
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 32 * 1024 * 1024 });
const files = git(['ls-files', '--stage', '-z']).toString('utf8').split('\0').filter(Boolean).map(row => {
  const match = /^(100644|100755) ([0-9a-f]+) 0\t([^\r\n]+)$/.exec(row);
  if (!match) throw Error('Index non résolu, lien ou fichier spécial.');
  return {sha: match[2], path: match[3]};
});

const allowedJson = /^(?:package(?:-lock)?|tsconfig|\.openai\/hosting\.example|scripts\/empty|extension\/manifest|drizzle\/meta\/(?:_journal|\d{4}_snapshot))\.json$/;
const forbidden = [
  /(^|\/)(?:\.env[^/]*|\.dev\.vars[^/]*|\.wrangler|\.sites-runtime|local|node_modules|uploads|backups|dist|release|tmp|seed|transfert|work|outputs)(?:\/|$)/i,
  /^(?:\.openai\/(?!hosting\.example\.json$)|public\/(?!(?:type\/OFL\.txt|favicon\.svg)$)|app\/SeedTransfer\.jsx$)/i,
  /\.(?:sqlite\d*|db|3mf|gco(?:de)?|stl|obj|step|glb|gltf|jpg|webp|png|heic|gif|jpeg|avif|pdf|bin|zip|gz|7z|tar|csv|tsv|log|bak|strate|url|har|dpapi|exe|dll|cer|crt|pem|key|pfx|p12|xml|jsonl|ndjson)$/i,
];
const patterns = [
  ['adresse de déploiement', /[\w.-]+\.chatgpt\.site\b|\bappg(?:prj|dep|ver)_\w+/i],
  ['dossier utilisateur', /(?:[a-z]:[\\/]+users[\\/]+|\/(?:home|Users)\/)[^/\\\s]+/i],
  ['clé ou jeton', /-----BEGIN [\w ]*PRIVATE KEY|(?:gh[pousr]_|github_pat_|sk-|AKIA|xox[bp]-|AIza)[0-9A-Za-z_-]{16,}|Bearer\s+[\w.-]{20,}|eyJ[\w-]+\.eyJ[\w-]+\./],
  ['secret configuré', /(?:STRATE_(?:OWNER_EMAIL|PC_DIGEST|MARKET_PUBLIC_KEY|STUDIO_UPDATE|JOURNAL_CSV)|access_code|api_key|password)\s*[:=]\s*["'][^"'$\n]{5,}["']/i],
];
const report = (name, reason) => { console.error(reason + ' — ' + name); process.exitCode = 1; };
// Verify the staged README, even when another version exists in the working tree.
// A clean index (e.g. a checkout in CI) still runs the privacy checks below.
const staged = git(['diff', '--cached', '--name-only', '--no-renames', '-z', '--']).length > 0;
const readmeDiff = git(['diff', '--cached', '--numstat', '--no-renames',
  '--ignore-all-space', '--ignore-blank-lines', '--', 'README.md']).toString('utf8');
if (!files.some(f => f.path === 'README.md') ||
    (staged && !readmeDiff.split('\t').slice(0, 2).some(count => Number(count) > 0))) {
  report('README.md', 'Mettre à jour et indexer la documentation avec les changements');
}
const blobs = git(['cat-file','--batch'], files.map(f => f.sha).join('\n') + '\n');
let pos = 0;
for (const {path, sha} of files) {
  const stop = blobs.indexOf(10, pos);
  const [id, type, len] = blobs.toString('ascii', pos, stop).split(' ');
  if (id !== sha || type !== 'blob' || !/^\d+$/.test(len)) throw Error('Objet Git inaccessible.');
  pos = stop + 1 + Number(len) + 1;
  if (forbidden.some(rule => rule.test(path)) && path !== 'app/api/seed/route.js' ||
      /\.json$/i.test(path) && !allowedJson.test(path)) report(path, 'Fichier hors périmètre');
  const text = blobs.toString('utf8', stop + 1, pos - 1);
  if (text.includes('\0')) report(path, 'Binaire');
  if (path === 'README.md' && !text.trim()) report(path, 'Documentation vide');
  if (path === 'scripts/empty.json' &&
      JSON.stringify(JSON.parse(text)) !== '{"models":[],"prints":[],"spools":[],"settings":{}}') {
    report(path, 'Le catalogue initial doit être vide');
  }
  if (/^drizzle\/.*\.sql$/.test(path) && /\binsert\s+into\b/i.test(text)) report(path, 'Migration contenant des données');
  for (const [label, pattern] of patterns) if (pattern.test(text)) report(path, label);
}
if (!files.some(f => f.path === 'scripts/empty.json')) throw Error('Catalogue initial absent.');
if (!process.exitCode) console.log(files.length + ' fichiers indexés contrôlés. Relire le diff avant publication.');
