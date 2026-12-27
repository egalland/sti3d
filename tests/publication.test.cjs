const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');

test('Le contrôle vérifie la documentation et les secrets dans la version indexée', t => {
  const tmp = path.join(__dirname, 'tmp');
  fs.mkdirSync(tmp, {recursive: true});
  const parent = fs.realpathSync(tmp);
  const cwd = fs.mkdtempSync(path.join(parent, 'publication-'));
  t.after(() => {
    const actual = fs.realpathSync(cwd);
    assert.equal(path.dirname(actual), parent);
    assert.match(path.basename(actual), /^publication-[a-zA-Z0-9]+$/);
    fs.rmSync(actual, {recursive: true});
  });
  // A local, isolated fixture. Never use an inherited index or Git repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  const options = {cwd, env, windowsHide: true, encoding: 'utf8'};
  const git = (...args) => execFileSync('git', args, options);
  const write = (file, contents) => fs.writeFileSync(path.join(cwd, file), contents);
  const check = (status, pattern) => {
    const result = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/check-public.mjs')], options);
    assert.equal(result.status, status, result.stderr);
    if (pattern) assert.match(result.stderr, pattern);
    assert.doesNotMatch(result.stdout + result.stderr, /EXAMPLE_ONLY_42/);
  };

  git('init', '--quiet');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', path.join(cwd, 'empty-hooks'));
  fs.mkdirSync(path.join(cwd, 'scripts'));
  write('scripts/empty.json', JSON.stringify({models:[], prints:[], spools:[], settings:{}}));
  write('README.md', '# Atelier\n');
  git('add', '--', 'README.md', 'scripts/empty.json');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      'commit', '--quiet', '--no-gpg-sign', '-m', 'Initialisation locale');
  check(0);

  write('atelier.js', 'export const version = 1;\n');
  git('add', '--', 'atelier.js');
  write('README.md', '# Atelier\nNouvelle fonction\n');
  check(1, /README/);
  write('README.md', '#   Atelier\n\n');
  git('add', '--', 'README.md');
  check(1, /README/);
  write('README.md', '# Atelier\nNouvelle fonction\n');
  git('add', '--', 'README.md');
  check(0);

  const fake = 'password=' + '"EXAMPLE_ONLY_42"';
  write('guide.md', fake);
  git('add', '--', 'guide.md');
  write('guide.md', 'Exemple supprimé');
  check(1, /secret configuré/);
  git('add', '--', 'guide.md');
  check(0);
  write('scripts/empty.json', JSON.stringify({models:[{}], prints:[], spools:[], settings:{}}));
  git('add', '--', 'scripts/empty.json');
  check(1, /catalogue initial/);
});
