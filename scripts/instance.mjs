import { prepareInstance } from './packages.mjs';

if (!process.env.STRATE_ORIGIN) {
  throw Error('Définir STRATE_ORIGIN avec l’origine HTTPS de ton atelier privé.');
}
prepareInstance(process.env.STRATE_ORIGIN);
console.log('Copie configurée dans local/. Aucun service démarré.');
