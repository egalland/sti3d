# Strate 3D

Une collection personnelle de modèles et un journal de fabrication pour imprimante 3D. Le dépôt démarre avec un catalogue vide. Aucune donnée de production, photo, pièce, sauvegarde ou information de connexion n’est incluse.

## Démarrer en local

Utiliser Node.js 24 et npm. Depuis la racine du dépôt, exécuter les commandes suivantes.

```sh
npm ci
npm run dev
```

Ouvrir [Strate 3D en local](http://127.0.0.1:5173/). Le démarrage prépare les polices, l’archive de l’agent Windows, le catalogue vide et la configuration locale. Il applique les migrations D1 en local. Les redémarrages conservent les données dans `.wrangler/state`. Le serveur de développement sert uniquement aux essais sur cette machine. Garder son accès sur l’interface de boucle locale.

Commencer par importer un STL, un 3MF ou un G-code. Renseigner les tarifs, la puissance moyenne, les bobines et les paramètres de simulation dans l’application. Les valeurs proposées par défaut sont modifiables.

## Données et fonctionnement

- La collection regroupe les versions, les fichiers de fabrication, les rendus et les photos. L’analyse se fait dans le navigateur. Les informations disponibles dépendent du format et des métadonnées fournies par le trancheur.
- Les temps et quantités du trancheur restent des estimations. Une impression doit être confirmée pour affecter les statistiques et les bobines indiquées. La consommation électrique peut être saisie en kWh ou estimée par durée et puissance moyenne.
- Les coûts et scénarios de vente dépendent des hypothèses saisies. Vérifier les frais et la marge retenue avant de fixer un prix.
- Les fichiers ont une limite de 90 Mio chacun. L’empreinte SHA‑256 permet de réutiliser un binaire identique. R2 contient les objets et instantanés au format JSON. D1 indexe les révisions pour détecter les modifications concurrentes.
- L’export `.strate` regroupe le catalogue et les fichiers associés. Vérifier le résultat avant une restauration et garder une copie séparée. Le format vérifie les empreintes des fichiers. Les données restent en clair dans l’archive. Préférer un ordinateur pour les grosses collections.

## Journal des impressions

L’onglet `#journal` rassemble les impressions de la collection, les tâches sans modèle et les relevés locaux. Utiliser **Tâche** pour consigner une impression sans débiter le stock, y compris un modèle MakerWorld. Utiliser **Avec stock** pour préciser la version, les pièces et les bobines. Une lecture locale reste à vérifier. Pour éviter de compter deux fois une impression déjà saisie, associer le relevé depuis la tâche existante.

Le journal accepte un CSV UTF-8 séparé par des points-virgules. Coller les lignes ou déposer un fichier unique pour afficher le nombre de tâches nouvelles et de doublons avant confirmation. Les colonnes de départ sont les suivantes.

```csv
date;heure;machine;plateau;duree_affichee;statut;titre
```

- Fournir les dates en AAAA-MM-JJ, les heures locales de Paris en HH:MM et les durées en HH:MM:SS ou avec une unité explicite (h, min, s). Les heures décimales sont acceptées.
- Les colonnes supplémentaires reconnues sont `duree_estimee`, `poids_estime_g`, `duree_reelle`, `poids_reel_g`, `kwh`, `quantite`, `matiere`, `makerworld` et `note`. Laisser les valeurs inconnues vides.
- Deux lignes ayant la même date, heure, machine, plateau et titre constituent un doublon. Une correction conserve l’identité de la ligne importée. Deux tentatives à des heures différentes restent distinctes.
- Les bilans incluent les réussites, échecs et annulations. La durée mesurée remplace la durée affichée. Une prévision seule ne produit aucune durée mesurée. Les tarifs courants s’appliquent aux estimations du journal. Les impressions avec stock conservent leurs tarifs enregistrés. Les sous-totaux incomplets sont signalés.

Une instance réservée au propriétaire peut recevoir un petit CSV initial dans le paramètre serveur privé `STRATE_JOURNAL_CSV`. Le serveur prépare les lignes après le contrôle d’accès. Une première sauvegarde conserve le journal et son marqueur d’initialisation dans la même révision que le reste de la base. Retirer le paramètre après vérification de cette révision. Ne jamais déposer le fichier, le contenu de ce paramètre ou une sauvegarde dans Git.

## Suivi Bambu Lab

L’[agent Windows](bridge/Lire-moi.md) est facultatif. Il utilise Python 3.10 ou plus et le certificat fourni par Bambu Studio pour écouter les rapports MQTT locaux en lecture seule. La disponibilité des états dépend de l’imprimante et du micrologiciel. Le navigateur peut suivre le fichier choisi depuis Chrome ou Edge, ou importer un relevé ponctuel. Le code LAN reste sur le PC.

L’agent collecte les travaux observés pendant son fonctionnement. Il ne récupère pas l’historique Bambu Cloud, ne transmet pas la caméra et ne pilote pas l’imprimante. Les fichiers de Bambu Studio restent utilisables sans agent.

## Vérifier et construire

```sh
npm test
npm run build
```

Les tests JavaScript utilisent des données synthétiques. Pour tester séparément le protocole de l’agent sans imprimante, exécuter `python -m unittest discover -s bridge` sous Python 3.10 ou plus.

Après une modification de `db/schema.ts`, exécuter `npm run db:generate` puis vérifier les nouvelles migrations sous `drizzle/`. La commande `npm run db:local` applique les migrations en attente à la base de développement. Les migrations déjà appliquées doivent être conservées.

## Hébergement privé

L’application est personnelle et utilise une base commune à l’instance. Maintenir une politique d’accès limitée au propriétaire sur **toutes les routes et tous les fichiers**. Le serveur en production attend que la plateforme contrôle l’identité et fixe l’en-tête d’identité de confiance. Un hébergement accessible directement sur Internet sans ce contrôle exposerait les données.

Le projet Vinext produit un Worker et des ressources statiques dans `dist/`. Le développement utilise les liaisons locales D1 `DB` et R2 `BUCKET`. Pour héberger une instance privée, la plateforme doit fournir ses propres liaisons, appliquer les migrations et protéger les accès. La configuration générée pour le développement ne contient aucun identifiant de projet réel.

Garder `.openai/hosting.json`, `public/seed/`, `.wrangler/`, les secrets, les journaux et les sauvegardes hors de Git. Contrôler le contenu du commit avant chaque publication. Les exports et les relevés peuvent contenir des noms de travaux, des prix, des horaires ou des images privées.

Les polices Inter sont fournies sous [SIL Open Font License](public/type/OFL.txt). Le greffon Vite de Sites conserve sa [licence MIT](scripts/vite/sites-vite-plugin.LICENSE).
