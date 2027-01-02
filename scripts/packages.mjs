import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { zipSync } from 'fflate';

export const placeholder = 'https://strate.example.invalid';

// Only exact HTTPS origins. The value also becomes a WebExtension match
// pattern, a C# string and a Python string. No credentials, port or path.
export function origin(value) {
  if (typeof value !== 'string' || new URL(value).origin !== value ||
      !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
    throw Error('STRATE_ORIGIN doit être une origine HTTPS sans barre finale.');
  }
  return value;
}

export const bridge = [
  'agent.py', 'tracking.py', 'pairing.py', 'slicer.py', 'collector.py',
  'owner.py', 'discovery.py', 'install.py', 'Installer.cmd', 'Demarrer.cmd', 'Lire-moi.md',
];
export const extension = [
  'bambu.js', 'batch.js', 'extract.js', 'maker.js', 'popup.css', 'popup.html',
  'popup.js', 'profile.js', 'queue.js', 'receiver.js', 'scroll.js', 'tasks.js',
  'worker.js', 'README.md', 'maj-popup.js', 'maj.js', 'manifest.json',
];
const desktop = [
  'Activer.cmd', 'Désactiver.cmd', 'windows/Paquet.cs', 'windows/Assistant.cs',
  'windows/Publication.cs', 'pc/relais.py', 'pc/Etat.cmd', 'pc/Pause.cmd', 'pc/Relancer.cmd',
  'pc/service.py', 'pc/preparation.py', 'pc/studio.py',
  // Le résolveur est copié par build-profile.cmd. Le collecteur passif n'en dépend pas.
  'bridge/filament_presets.py', 'pc/profile_sync.py', 'pc/StudioProfile.cs', 'pc/build-profile.cmd',
  'pc/x2d_media.py', 'pc/studio_previews.py', 'pc/print_media.py',
  'pc/gallery_sync.py', 'pc/gallery_sources.py', 'pc/gallery_convert.py', 'pc/gallery_mesh.py',
  'pc/gallery_paths.py', 'pc/requirements-gallery.txt',
];
function source(file, site) {
  let text = readFileSync(file, 'utf8').replaceAll(placeholder, site);
  if (file.endsWith('.cmd')) text = text.replace(/\r?\n/g, '\r\n');
  return Buffer.from(text);
}
function save(file, content) {
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, content);
}
export function archive(dir, names, site) {
  origin(site);
  return zipSync(Object.fromEntries(names.map(name => [name, source(dir + '/' + name, site)])),
    {mtime: new Date(2020, 0, 1)});
}
export function prepareDownloads() {
  const site = origin(process.env.STRATE_ORIGIN || placeholder);
  save('public/bridge/agent.zip', archive('bridge', bridge, site));
  // The updater never installs a manual archive. Use a distinct URL.
  save('public/extensions/strate-makerworld-manuel.zip', archive('extension', extension, site));
}
export function prepareInstance(site) {
  origin(site);
  for (const file of [...desktop, ...extension.map(f => 'extension/' + f), ...bridge.map(f => 'bridge/' + f)]) {
    save('local/' + file, source(file, site));
  }
}
