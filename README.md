# STI3D

STI3D réunit les modèles, la file de fabrication, les filaments et le journal d’une imprimante 3D. Cette édition du site **v50** démarre avec un catalogue vide. L’extension MakerWorld **1.5.3**, l’agent X2D, le relais Codex et l’assistant de mise à jour Windows sont fournis en code source.

La v50 ajoute l’[identification des bobines par puce RFID et l’envoi facultatif des profils à Bambu Studio](#changer-une-bobine-dans-filaments).

## Comparer les fournitures en v49

Dans **Fournitures → Stock virtuel**, le prix unitaire le plus bas reste visible hors port. La mention **à vérifier** signale un tarif qui n’a pas pu être confirmé aujourd’hui, à la date de Paris. Si une autre offre a été confirmée, la fiche donne le lien du meilleur tarif du jour et le montant du lot. Les ruptures sont écartées. Le choix du plan et les stocks restent inchangés.

## Actualisation de la collection MakerWorld en v47

Dans le profil Brave ou Chrome de l’atelier, installer l’extension **1.5.3**, activer **Synchronisation automatique** et ouvrir MakerWorld une fois avec le compte voulu. Si le suivi était déjà activé et le compte reconnu, les réglages sont conservés. Le passage depuis la 1.4.2 nécessite aussi la nouvelle version de l’assistant Windows si le bouton de mise à jour est utilisé.

Au démarrage puis environ toutes les 30 minutes, le navigateur consulte la liste personnelle dans un onglet inactif. Les deux sites peuvent être fermés. Le navigateur doit fonctionner et les deux sessions doivent rester connectées. Dans **Collection → MakerWorld**, vérifier la dernière lecture complète, les éventuels transferts en attente et la prochaine échéance. Le bouton **Vérifier maintenant** se trouve dans l’extension.

Depuis la v47, le contrôle traite aussi les collections que MakerWorld ne charge que par groupes de vingt dans un onglet masqué. L’extension interroge le service de favoris de la session sur le même domaine et vérifie le total, les identifiants uniques et les cartes visibles. Elle ne transmet au site ni donnée du profil ni identifiant de connexion. Si le service ne répond pas, l’extension compare les premières cartes avec le dernier relevé. En cas d’écart non résolu, elle tente une lecture complète dans une fenêtre temporaire sans prendre le focus. Une lecture incomplète reste signalée. Une demande de connexion ou une limitation du service interrompt la lecture.

STI3D identifie les modèles par leur lien MakerWorld. Le premier passage rapproche la liste complète du catalogue. Les suivants envoient les nouveautés. Le retrait d’un favori n’efface aucune fiche. Les transferts non confirmés restent dans le navigateur. Les poids et durées se complètent par un import manuel avec les poids. Cette synchronisation ne lance aucune impression et ne modifie ni les bobines ni les réglages Bambu.

## Passage de Strate 3D à STI3D

La v44 adopte le nom **STI3D** et le renard en forme de S. La navigation, la page de connexion et l’enseigne de la galerie utilisent les tracés vectoriels de `app/brand.js`. L’onglet utilise une variante simplifiée.

Les comptes et les données restent inchangés. Les sauvegardes `.strate` existantes restent compatibles. Les nouveaux exports portent le nom STI3D. Le relais Windows, ses dossiers et l’extension MakerWorld conservent leur nom d’installation Strate 3D. Aucune réassociation de l’imprimante n’est nécessaire.

## Adresse et synchronisation de la X2D en v45

Le dépôt est désormais [egalland/sti3d](https://github.com/egalland/sti3d). Pour une copie Git existante en HTTPS, utiliser `git remote set-url origin https://github.com/egalland/sti3d.git`. Chaque installation utilise sa propre adresse HTTPS. Les sources publiques conservent le domaine fictif.

L’extension MakerWorld **1.4.2**, le collecteur local et le relais Windows doivent viser exactement la même adresse. Un changement de domaine nécessite un nouveau paquet signé et la mise à jour des autorisations de l’extension. Conserver les dossiers de l’extension, la file du collecteur et l’association de la X2D. Attendre la fin du tirage avant de redémarrer le collecteur pour préserver le suivi du filament.

Dans le profil Brave associé, recharger l’extension et ouvrir **Journal → Synchro → Relier ce PC**. L’autorisation réseau local est propre à chaque site. Vérifier la réception des états de la X2D et la date de la dernière synchronisation Bambu. Le direct et la reprise de l’historique sont deux fonctions distinctes.

## Changer une bobine dans Filaments

Dans **Filaments → Changer de bobine**, ouvrir le support et choisir la bobine installée. L’ancienne retourne en réserve. Les deux mouvements sont datés, sans changement de poids. Le stock reste utilisable hors ligne. **À vérifier** signale un écart entre le relevé de la X2D et le stock, ou un emplacement sans fiche. Ouvrir le support pour comparer les profils. STI3D conserve le choix manuel jusqu’à concordance.

### De la X2D vers le stock

- Pour les emplacements de l’AMS, activer **Synchronisation AMS**. Pour le support externe, ouvrir **EXT**, sélectionner le bon **Profil Bambu** puis activer **Auto EXT**. Les deux automatismes sont indépendants. Changer de profil externe coupe Auto EXT et annule une éventuelle demande d’envoi pour l’ancien support.
- Le PC relié peut actualiser le stock même si le navigateur est fermé. Le collecteur réseau consulte les rapports de la X2D en lecture seule. Après deux relevés récents, distincts et concordants, une puce RFID déjà associée permet de retrouver la bobine, y compris parmi plusieurs de même couleur. Le PC calcule un pseudonyme par HMAC avec une clé locale. Le numéro brut de la puce reste sur le PC.
- Pour une puce inconnue, l’association automatique exige une seule fiche Bambu disponible sans puce associée, de gamme et de couleur exactes. Les gammes reconnues sont PLA Basic, PLA Matte, PETG Basic et PETG HF. En cas de doute, choisir la fiche dans **Synchronisation AMS**, puis le bouton **Associer** du support. Sans puce, la matière et la couleur doivent permettre un choix unique. Pour EXT, la couleur doit être identique.

### Du stock vers Bambu Studio

1. Installer le [module de profils du relais Windows](pc/README.md#profils-de-filament-dans-bambu-studio). Ouvrir une seule fenêtre de Bambu Studio en français sur **Imprimante → État**, avec la bonne X2D et la buse de **0,4 mm**. La fenêtre peut rester en arrière-plan, sans être réduite. La X2D doit être au repos ou avoir terminé son impression.
2. Vérifier qu’un profil système ou personnel unique correspond exactement à la marque et à la matière dans Studio. Un même profil couvre toutes les teintes de cette référence. Le relais vérifie le code couleur exact, même lorsque Bambu Studio le fait précéder du nom de la teinte. Le relais utilise Windows UI Automation pour modifier uniquement le profil déclaré et la couleur. Il prend en charge les emplacements **A1 à A4** modifiables sans puce et **Externe 2**, le support droit visible dans Studio, identifié par le numéro 255.
3. Activer **Envoi vers Bambu Studio** dans **Changer de bobine**. L’option est désactivée par défaut. Son activation seule n’envoie rien. Un changement rapide crée une demande uniquement si le relevé récent indique un profil différent et modifiable. Pour un écart déjà présent, ouvrir le support et utiliser le bouton d’envoi du support, par exemple **Envoyer EXT à Bambu Studio**.
4. Attendre la confirmation de la X2D. **Profil transmis** indique que le relais a transmis le profil à Studio. **Profil concordant** confirme l’accord avec le relevé. En cas de refus, vérifier le support, le profil local et la fenêtre avant de relancer. Le relais traite chaque demande au plus une fois. Elle expire après 90 secondes. Le relais revérifie le relevé et le choix enregistré juste avant la confirmation.

Désactiver l’option annule les demandes en attente. L’envoi ne charge aucun filament, ne lance aucune impression et ne change ni les paramètres réseau ni la connexion au cloud Bambu. Les règles de décompte du stock restent inchangées.

## Pièces, plateaux et tags

Le Journal s’ouvre sur **Impressions** avec les tâches de la machine, leurs coûts et leurs médias. **Pièces** affiche les tirages réussis, avec une fiche par plateau au départ et les éventuelles pièces archivées hors journal. Le filtre **Tous les tags** propose Perso, Stock, En vente, Vendu, Test, Don, Poubelle et Sans tag. Le tag **Poubelle** se retire comme les autres et ne supprime aucune pièce. La sélection suit le passage entre Journal et Galerie. Ces tags sont des indications de classement. Ils ne créent aucune vente ni aucun mouvement de filament.

**Organiser** permet de nommer une pièce et de séparer les objets d’un plateau. La détection cherche les volumes indépendants sans confondre automatiquement les couleurs et les pièces. Vérifier la liste avant de confirmer. Si le fichier est inséparable, la saisie du nombre de pièces permet le suivi individuel. Le modèle complet reste alors sur la première fiche et les autres conservent l’aperçu.

**Rassembler avec d’autres pièces** réunit plusieurs éléments ou plateaux sur une fiche. En 3D, leurs modèles sont disposés côte à côte à la même échelle et se déplacent ensemble. Le sélecteur de plateau donne accès aux médias d’origine. Un groupe peut recevoir d’autres pièces. **Dissocier** restaure les anciens noms et tags. **Réunir tout le plateau** annule une séparation après dissociation des éventuels groupes.

Les noms, tags, séparations et groupes sont enregistrés avec les données privées et les sauvegardes. Le bilan reste calculé sur les impressions, une seule fois par tâche. Les positions 3D restent propres à chaque appareil.

## Import automatique des nouvelles impressions

Les plateaux multicolores conservent les surfaces planes et les détails peints. Quand la palette du tranchage est disponible, elle prime sur celle du projet. Une ancienne capture automatique peut être corrigée une fois au prochain passage du relais, sans doubler la pièce ni écraser un fichier associé à la main.

Une fois le relais 3D installé, chaque réussite X2D reconnue peut rejoindre la galerie sans import manuel, même sans timelapse. Le PC récupère le tranchage en lecture seule sur la machine ou dans le cache d’envoi de Bambu Studio. Il vérifie le numéro du plateau, l’identité et les horaires du tirage avant de l’associer au journal. Le relais privilégie un projet 3MF local reconnu et reconstitue sinon une forme approchée à partir des trajectoires déposées. Chaque objet identifié se déplace séparément. Les détails, couleurs et contours reconstruits peuvent différer de la pièce physique.

Le site privé reçoit les maillages optimisés en GLB. Les projets de travail et instructions d’impression restent sur le PC. Les modèles déjà associés à la main sont prioritaires. Le relais ne crée aucune tâche et ne déduit aucun filament. Une tâche non terminée, ambiguë ou sans fichier exploitable ne reçoit aucun modèle automatique. Les fichiers en attente sont repris après une interruption si le cache ou l’historique de la machine les contient encore.

La sélection d’un objet signale **Import automatique** et sa provenance. La sauvegarde complète inclut également ces captures. Le PC doit pouvoir accéder à la X2D et au site privé et la réussite doit apparaître dans le journal.

Pour installer le module ou suivre la file locale, consulter [le guide du relais Windows](pc/README.md).

## Galerie 3D et journal compact

Le **Journal** affiche d’abord les tâches récentes. Cliquer sur un en-tête pour trier les lignes, puis cliquer de nouveau pour inverser le sens. Sur petit écran, utiliser le sélecteur et la flèche. Les valeurs inconnues restent en fin de liste. **Synchro** ouvre les réglages et l’état Bambu et X2D sans suspendre la collecte quand le panneau est fermé. **Bilan**, **Filtres** et le menu **Autres actions** regroupent les outils complémentaires.

La **Galerie** présente les impressions réussies à une échelle commune en millimètres. Glisser sur le fond pour tourner, sur un objet pour le déplacer et avec le bouton droit pour déplacer la caméra. Utiliser la molette ou pincer pour zoomer. Un double-clic ou la liste des impressions centre la vue. La sélection donne accès aux dimensions, à la provenance, à l’isolement de la pièce et à ses médias disponibles. Avec le canevas actif, utiliser les flèches pour déplacer une sélection, Maj et les flèches pour tourner la vue, R pour pivoter et 0 pour recadrer. Les positions restent dans le navigateur. **Ranger** rétablit la disposition initiale.

Une nouvelle réussite apparaît avec le modèle lié lorsqu’il est identifiable et lisible. Sinon, la galerie affiche un support d’aperçu sans échelle. Le bouton d’association accepte un STL en millimètres, un GLB ou un 3MF à un seul plateau. Les aperçus et les films ne permettent pas à eux seuls de récupérer un maillage. Les couleurs et les détails des modèles allégés ou reconstruits sont indicatifs. Les sauvegardes complètes incluent l’archive et les fichiers associés.

**Importer** accepte une archive ZIP privée de 90 Mio au maximum contenant `index.json` et les fichiers GLB autonomes à la racine. Le manifeste contient `version` égal à 1 et une liste `items`. Chaque entrée donne une clé `key` (empreinte SHA-256 du film ou date et heure locales uniques au format `AAAA-MM-JJTHH:mm`), une liste `pieces` de noms de GLB indépendants et une source `source` parmi `project`, `probable` et `paths`. Un champ optionnel `extra` avec `title`, `date` et `time` décrit une impression archivée hors journal. Ce chargement ne crée aucune consommation de filament et ne pilote pas la machine. Garder les modèles et les médias hors du dépôt.

Le relais déjà associé peut proposer un lot sur `PUT /api/atelier/galerie` avec le type `application/zip`, son authentification habituelle et l’empreinte `X-Strate-SHA256`. Dans Galerie, **Modèles du PC** vérifie l’archive et présente le nombre d’objets et d’impressions avant confirmation. Seul le propriétaire peut consulter et enregistrer cette proposition. Le dépôt du fichier ne modifie pas la galerie à lui seul.

## Aperçus et timelapses

Dans **Journal**, cliquer sur une miniature pour l’agrandir. Le bouton **Timelapse** ouvre le lecteur de l’impression, avec une commande de téléchargement du MP4. La lecture démarre sur demande, en sourdine. Le filtre **Timelapses** regroupe les impressions filmées. Les sauvegardes complètes incluent les vidéos et peuvent être plus volumineuses.

L’extension MakerWorld 1.4.1 récupère jusqu’à 20 aperçus accessibles par passage. Le [relais Windows](pc/README.md) peut compléter les images de plateau depuis le cache de Bambu Studio et importer les films que la X2D a déjà enregistrés. Pour l’utiliser, mettre à jour le site et le relais. Ce transfert est destiné à une instance privée. Les sources publiques ne contiennent aucun média de l’atelier.

La correspondance utilise la référence Bambu pseudonymisée, l’heure de fin ou, pour les anciens imports, le début et la durée affichée. Les correspondances multiples restent en attente. L’import de médias ne modifie ni les relevés ni les stocks. Il conserve les images choisies manuellement et ne déclenche aucun enregistrement sur la machine.

## Utiliser l’atelier

- **File** permet de planifier les plateaux, de choisir les bobines et de demander une analyse Codex pour préparer, optimiser, finir ou assembler une pièce. Chaque demande explicite utilise le quota du compte du PC. L’envoi à l’imprimante reste une action séparée à valider.
- **Filaments** représente la X2D, l’AMS et la réserve en 3D. La quantité en réserve se cumule par référence. Chaque bobine garde ses mouvements, son poids et sa position. Les correspondances incertaines restent à vérifier.
- **Imprimante et journal** rapprochent les relevés locaux et l’historique disponible chez Bambu. Les tâches en cours ou arrêtées ne débitent pas automatiquement le stock. Vérifier les changements manuels et les consommations estimées.
- **MakerWorld et suivi des coûts** permettent d’importer des modèles, de comparer les besoins en filament et de simuler la rentabilité. Les observations et imports de ventes sont propres à chaque instance.

## Stock virtuel et coffrets à peindre

L’onglet **Fournitures** s’ouvre sur le **Stock virtuel**. Le catalogue privé peut ajouter une illustration à chaque famille de fournitures. Saisir la réserve puis enregistrer. La peinture se compte en millilitres de la teinte la moins fournie.

- Le montant mis en avant compare les prix par unité, hors port. Survoler le symbole des lots, lui donner le focus ou le toucher pour consulter les quantités. Ouvrir la fiche pour voir tous les vendeurs, les prix par lot, les paliers, les dates et l’historique disponible. Une offre écartée pour indisponibilité reste visible.
- **Besoins du plan** (`?vue=plan#supplies`) regroupe les besoins et déduit les réserves. Les tarifs saisis et les quantités en stock restent indépendants des relevés. **Paniers livrés** conserve le comparatif de l’atelier et ses frais de port. Les articles de présentation des coffrets relèvent du plan des séries.
- **À produire en série → Coffrets 3D** (`?serie=coffrets#series`) montre les objets debout, le coffret garni et le volume de chaque modèle. Les vues interactives utilisent les STL et les projets 3MF du catalogue privé. Le téléchargement ne commande aucune impression.
- Dans **Exemple peint**, un rendu en couleurs, deux mélanges et un conseil accompagnent chaque coffret équipé d’une carte. Le PDF fournit quatre cartes de 13 × 9 cm pour ce seul modèle. Le nombre de feuilles A4 et les cartes en plus suivent la quantité prévue ou, si le plan est vide pour ce modèle, un plateau complet. La provision « Protection par colis » inclut déjà la carte. La vue et le téléchargement restent facultatifs et privés. Les fichiers d’impression 3D, les coûts et le stock restent inchangés.
- Dans la vue **Coffret**, le gabarit A4 suit le format de boîte choisi. Les contours correspondent aux objets en position de transport. Imprimer à 100 % et contrôler le trait de référence avant de tester le calage et la fermeture. Dans **Plateaux 3D**, le plateau d’essai regroupe les modèles de plusieurs coffrets pour les tester en un lancement. Il reste indépendant des quantités enregistrées et du stock. Ces options apparaissent quand le catalogue privé fournit les fichiers correspondants.
- Dans **Fournitures**, le choix d’une offre conserve sa référence, y compris lorsque deux coloris ont le même prix et la même quantité. Un nouveau relevé ne remplace pas le tarif enregistré. La liste d’achats signale les écarts et garde le lien de la variante choisie. Chaque nouvelle référence démarre son propre historique.
- Quand les deux montages sont fournis, **Palette emballée** et **Godets maison** affichent la position des accessoires et recalculent les besoins pour tous les kits. Vérifier la place du pinceau, des pots fermés et de la palette conditionnée à l’aide du gabarit. Si le ruban représenté est indisponible, la fiche le signale sans modifier les réserves.
- Choisir le format de présentation commun aux coffrets, puis les palettes prêtes ou les pots à remplir. Les coûts distinguent la boîte de présentation, le ruban, la frisure, la caisse extérieure, les protections et l’envoi au client. Le port fournisseur par défaut inclut la part de livraison du lot de boîtes. Un montant manuel remplace ce total. Vérifier les cotes intérieures, le calage, l’adhérence de la peinture et le poids du colis sur un prototype.
- Les fêtes ont des dates limites indépendantes. Les anciens kits restent accessibles dans **Essais à plat**. Aucune vente n’est déduite d’une image ou d’une vidéo. Sans comparable admissible, un objectif manuel est nécessaire.

### Relevé des fournitures

Le module `scripts/supply_prices.py` utilise Python 3 et `requests`. Il reçoit les références publiques du catalogue par l’entrée standard. Les requêtes se limitent aux domaines admis et respectent les règles de consultation et les délais de chaque domaine. Le module ne reçoit aucune autorisation du site et ne se connecte pas à un compte marchand.

Les actions signées `priceRead` et `priceWrite` séparent les relevés des préférences. Chaque envoi porte sur les références connues et la date de Paris. Les relevés en double fusionnent. Une page inaccessible ou une variante incertaine laisse la dernière valeur datée en place. L’historique conserve jusqu’à 90 contrôles par référence et affiche jusqu’à 14 prix. Les paliers peuvent être suivis indépendamment. Une référence doit changer d’identifiant si le vendeur, la variante ou la quantité change.

L’exécution quotidienne dépend du poste de veille. Les clés locales, les réglages de planification, les fichiers de fabrication, les images et les données de l’atelier ne sont pas distribués avec le code. Lancer `python -B scripts/test_supply_prices.py` pour contrôler les règles de lecture hors ligne.

## À produire en série

L’onglet `#series` compare le coût d’un article vendu, d’un plateau complet et du plan choisi. Un article peut contenir plusieurs éléments imprimés. Les aperçus 3D lisent les projets 3MF à la demande. Les quantités intermédiaires utilisent un tranchage dédié lorsqu’il existe. La simulation indique les lancements individuels nécessaires à défaut de ce fichier.

1. Filtrer les modèles sans personnalisation, puis choisir un produit. Vérifier la période, le prix livré, la livraison et les réserves de fournitures. Les tarifs des bobines et les coûts machine viennent de l’atelier. Les réglages propres aux séries restent indépendants.
2. Examiner les comparables Etsy. La médiane donne un poids par vendeur après dédoublonnage des variantes de chaque fiche. Les modèles proches priment sur les analogies indirectes. Une estimation d’article disponible prime sur la progression d’une boutique pondérée par les avis, puis sur le scénario fondé sur les avis datés et le rapport ventes / évaluations du vendeur. Les publications Instagram restent des références visuelles sans effet sur la demande chiffrée.
3. Vérifier les hypothèses initiales. Les ventes simulées correspondent à 20 % du rythme de la fiche comparable sur les jours de vente restants, puis 50 % sont préparés en avance, arrondis à l’unité. Le stock prêt est déduit. Un objectif manuel peut remplacer l’estimation. Sans volume exploitable ni objectif, le conseil reste nul. La validation du prototype, les quantités disponibles, la fiabilité et la marge limitent la proposition.
4. Comparer les coûts, le seuil de couverture et les invendus. Les matières sont valorisées au prorata, les achats de paquets sont mutualisés entre produits. La marge inclut fabrication, pertes, travail, fournitures, conception, emballage, envoi et frais de vente. Fiscalité, publicité et retours restent à estimer séparément.
5. Enregistrer pour conserver les choix sur le compte propriétaire. La simulation, les téléchargements et le stock de produits finis n’envoient aucun ordre à la machine et ne modifient pas le journal des impressions.

### Catalogue privé des séries

La distribution démarre sans données personnelles. Le propriétaire lit le catalogue et les fichiers par `GET /api/series`. Le paramètre `demand` reçoit la révision du catalogue. Le paramètre `asset` désigne un fichier autorisé par le manifeste actif. Les réglages validés s’enregistrent par `PUT` avec révision et contrôle de concurrence. Les données sont stockées à part dans `series-v1/` et restent hors de l’archive de la collection.

Le poste de veille signe séparément les actions `seriesAsset`, `seriesManifest` et `seriesCheck` sur `POST /api/series`. Il dépose les fichiers adressés par leur empreinte SHA-256, puis le manifeste une fois tous les fichiers présents. Les contrôles de format figurent dans `app/seriesCatalog.js`, les exemples fictifs dans `app/seriesPlan.test.mjs`. Aucun lien Instagram n’est chargé automatiquement. Les observations sociales et les tarifs de fournisseurs sont des relevés datés. Les estimations Etsy sont recalculées à l’ouverture ou à l’actualisation de la veille dans l’onglet.

### Pâques et kits à peindre

Le filtre **Pâques** est disponible lorsque le catalogue privé définit cette saison. Le lien `?serie=paques#series` ouvre directement les kits. Les dates limites des deux fêtes se règlent séparément. Un prix affiché ou un repérage sur Instagram ne déclenche aucune suggestion de stock en l’absence d’un volume ou d’un objectif manuel.

- Le **duo** et le **panier** partagent le mode de peinture, les tarifs et les réserves. Les petits et grands lots modifient les prix et les conditionnements en conservant les quantités disponibles. Le prix des palettes est sélectionné manuellement. Pour les bidons, la réserve correspond au volume de la teinte la moins fournie. Le calcul inclut six couleurs, le surplus de dosage, les godets et le temps de remplissage.
- Le seuil de comparaison tient compte des achats par lots entiers, des remises sur les palettes et du temps de dosage, en partant sans réserve. Un premier avantage peut disparaître au réapprovisionnement suivant. La plage continue est contrôlée jusqu’à 999 kits. Les références, le dosage et les durées sont à ajuster aux conditions réelles.
- La boîte et la protection remplacent le forfait d’emballage sur ces kits. Le port suit le poids du colis fermé pour les modes à domicile et en point de retrait. La saisie directe du montant le fixe jusqu’à la prochaine sélection. Les plateaux mixtes et l’essai en petits lots sont des simulations indépendantes du plan.
- Le patron A4, les STL, les tranchages 3MF et leurs aperçus restent réservés au propriétaire. Vérifier les prototypes, l’adhérence, le conditionnement, le poids et les obligations de sécurité avant toute commercialisation. Le calcul ne vaut pas validation physique ou réglementaire.
- Les repérages volontaires depuis les enregistrements et les comptes découverts via les mentions J’aime restent dans le catalogue privé. Le site ne se connecte pas à Instagram et ne charge aucun lecteur automatiquement.

## Fournitures et liste d’achats

L’onglet **Fournitures** (`#supplies`) rassemble les prix du catalogue privé, les liens des fournisseurs et les réserves. Les réglages sont partagés avec **À produire en série**. Le modèle ou le plateau choisi pour une simulation dans cet onglet ne modifie pas les quantités du plan.

1. Filtrer par famille ou rechercher un nom, une marque ou un fournisseur. Ouvrir une ligne pour comparer les offres et ajuster le prix, le conditionnement ou une dose. Une offre moins chère est signalée selon les lots entiers nécessaires, avant port et minimums de commande. Les références peuvent différer par leur taille ou leur compatibilité.
2. Saisir les réserves disponibles. Par défaut, le calcul suppose une réserve nulle. Pour les six couleurs d’un lot de peinture, indiquer le volume du flacon le moins rempli. Le tarif au litre tient compte des six teintes. Le mode de peinture choisit entre palette prête et bidons avec godets.
3. Vérifier la quantité de colle, de ruban ou de pastilles par article. Une dose nulle désactive le besoin. Un forfait personnalisé déjà enregistré reste prioritaire tant que le prix du lot n’a pas été choisi pour ce modèle.
4. Activer **Prévoir** pour l’outillage à inclure dans les achats. La réserve est déduite des outils souhaités. Les outils restent séparés de la marge unitaire.
5. Ouvrir **Liste d’achats** pour voir les montants par fournisseur et télécharger le récapitulatif texte. Le calcul regroupe les besoins avant de déduire la réserve et d’arrondir au nombre de lots supérieur. La part utilisée mesure le coût au prorata, y compris les boîtes des kits. Le budget d’achat exclut filament, forfaits et frais de livraison.
6. Cliquer sur **Enregistrer** pour conserver les prix, les quantités en réserve et les choix du plan sur le compte propriétaire. Aucune commande, impression ou sortie de stock n’est effectuée.

Les anciens catalogues peuvent omettre l’outillage et les consommables de fixation. Les tarifs et liens réels, les stocks et les préférences sont conservés dans le stockage privé du site.

## Comparer les paniers livrés

Dans **Fournitures**, ouvrir **Paniers livrés**. Cette simulation apparaît si le catalogue privé contient des offres de paniers. Elle fonctionne même avec un plan vide. Les liens `/?panier=atelier#supplies` et `/?panier=serie#supplies` ouvrent directement les deux formats.

- **Un lot de chaque** choisit un conditionnement par type utile, avec les outils. Les pinceaux inclus dans un lot de godets sont décomptés du besoin. Le calcul utilise de la peinture à répartir, les palettes prêtes restent disponibles dans le plan.
- **Série de 10** impose de quoi assembler au moins dix porte-clés à un switch, dix paniers à peindre et dix plaques. Le nombre de kits dépend de la première fourniture épuisée. Le coût par pièce exclut l’outillage, le filament, le travail et le transport.
- Choisir le papier, la contenance minimale des six couleurs, le conditionnement des pinceaux et le nombre maximal de sites. Le comparatif regroupe les lots avant de calculer le port standard et applique une seule fois les seuils de livraison par site. Les offres retenues peuvent provenir de plusieurs vendeurs.
- Les combinaisons dont l’importation reste à chiffrer indiquent un montant provisoire et le seuil à respecter. Pour les intégrer au classement, saisir le total **du seul site concerné**, livraison et droits compris. Ce montant remplace son sous-total livré. Vérifier les prix, les variantes, les conditions de livraison et les quantités avant achat.
- **Télécharger ce panier** fournit une liste de liens et de montants par site. Les simulations restent temporaires, sans modifier le stock, les tarifs du plan ou les paniers chez les vendeurs.

Les offres datées et les conditions de livraison relèvent du catalogue privé. Les versions antérieures du catalogue fonctionnent sans cette section.

## Choisir une idée dans la veille Etsy

**À tester** ouvre une sélection d’idées de prototype. Le raccourci `?veille=tests#etsy` ouvre directement cette vue. La sélection conserve une variante par annonce, avec un signal récent propre à la fiche, un profil compatible X2D, une matière disponible ou à confirmer pendant une impression, et un coût livré estimable. Elle demande au moins 5 € de marge par vente, 3 € par heure machine et l’objectif de marge du relevé. Le classement privilégie les volumes récents, puis le croisement des compteurs et les dates d’avis. Une fiche avec un seul avis est signalée comme fragile. Les restrictions commerciales repérées écartent la référence. Vérifier la conception, les licences et les droits avant toute mise en vente.

Le **prix test livré** additionne le prix hors port de l’objet et le port affiché, plafonné au [tarif Colissimo à domicile](https://www.laposte.fr/tarif-colissimo) estimé en France métropolitaine. La provision comprend 100 g d’emballage par unité de vente. Le barème couvre les colis jusqu’à 2 kg et anticipe les tarifs 2027 dès décembre 2026. Vérifier le barème à chaque changement. Le calcul remplace le port résiduel du relevé par le coût du port complet et recalcule les frais variables. On peut simuler un autre prix, le port réel et des frais supplémentaires dans la fiche. Cette simulation temporaire laisse les relevés, les paramètres et le stock intacts.

**Événements** filtre séparément la collection d’articles, les idées à tester, les boutiques et les estimations. Les titres et catégories existants sont reconnus sans réécriture. Les prochains relevés peuvent aussi inclure `events`, une liste facultative d’identifiants parmi `saint-valentin`, `noel`, `halloween`, `paques`, `meres`, `peres`, `nouvel-an`, `rentree`, `mariage` et `anniversaire`. La famille de produit reste dans `category`. Les fenêtres saisonnières indicatives ne limitent que la sélection. Choisir « Tout l’historique » pour retrouver les anciennes fiches.

Le **compteur Etsy** couvre la boutique entière. L’estimation d’une fiche utilise la hausse des ventes multipliée par la part de la fiche dans les nouveaux avis du vendeur, à dates comparables et avec au moins cinq nouveaux avis boutique. Elle regroupe les variantes et porte sur la durée réellement observée. La simulation sur 30 jours utilise les avis datés visibles et le rapport historique ventes / évaluations du vendeur. Les retards et les extraits incomplets la rendent très incertaine. Un badge ne chiffre aucune vente.

## Préparer un plateau en un clic

Dans **File**, sélectionner un plateau à préparer ou prêt, puis **Préparer et trancher**. Le [relais Windows](pc/README.md) reprend la demande à la prochaine connexion du PC. Bambu Studio simule le tranchage sur une copie et Codex dépose son avis dans la fiche, sans ouvrir de conversation à valider. Le bilan IA compte les analyses dont Codex renvoie les mesures.

Le relais peut utiliser un 3MF de la collection ou retrouver un projet local. Plusieurs téléchargements au contenu identique comptent comme un seul projet. Si des fichiers différents correspondent à la fiche, **Joindre un 3MF** permet de choisir le bon et d’enregistrer une copie sur le site privé lors de la demande. Un lien MakerWorld seul ne télécharge aucun fichier.

La simulation vise les projets Bambu simples en PLA ou PETG monocolore sur X2D avec buse de 0,4 mm et plaque PEI texturée. Les projets multicolores, les pauses ou certains réglages personnalisés nécessitent une vérification dans Studio. Le compte rendu explique les blocages. Le projet produit est modifiable. La préparation ne lance aucune impression et ne débite pas le stock.

## Lancer l’impression avec Bambu Studio

Après vérification du dernier compte rendu, cliquer sur **Lancer l’impression**. Le [relais Windows](pc/README.md) ouvre dans Bambu Studio le plateau déjà tranché. Contrôler la machine, le plateau physique et la bobine, puis choisir **Imprimer le plateau** et **Envoyer** dans Studio. Bambu Handy reste utilisable. Cette ouverture ne sollicite pas Codex, ne lance aucune impression en arrière-plan et ne modifie pas le stock.

Le PC doit être connecté. La demande expire au bout de 30 secondes si le relais ne la prend pas en charge, ou dès que la session du relais change. Si la fiche a changé ou si le fichier tranché manque, refaire la préparation. Les copies modifiables restent séparées du cache de tranchage.

## Démarrer en local

Utiliser Node.js 24 et npm. Depuis la racine du dépôt, exécuter les commandes suivantes.

```sh
npm ci
npm run dev
```

Ouvrir [STI3D en local](http://127.0.0.1:5173/). Le démarrage prépare les polices, les archives et la configuration locale. Il applique les migrations D1. Les redémarrages conservent les données dans `.wrangler/state`. Le mode de développement dispense de l’authentification du propriétaire. Garder son serveur sur l’interface de boucle locale.

Les essais du site fonctionnent sans imprimante ni compte Codex. L’adresse des modules externes est fictive par défaut. Pour les utiliser, suivre le [guide de configuration d’une instance privée](Maintenance.md).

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

L’[agent Windows](bridge/Lire-moi.md) utilise Python 3.13 et le certificat fourni par Bambu Studio pour écouter les rapports MQTT locaux en lecture seule. La disponibilité des états dépend de l’imprimante et du micrologiciel. Le code LAN reste sur le PC. Le [relais Windows](pc/README.md) peut transmettre le suivi en direct à l’instance privée.

Dans le profil Brave relié, garder un onglet STI3D ouvert et les sessions STI3D et MakerWorld connectées. L’agent transmet les relevés au journal toutes les 20 secondes. À l’ouverture du site, au retour dans l’onglet ou à l’entrée dans Journal ou Imprimante, STI3D vérifie aussi l’historique Bambu. Les retours dans la même minute sont regroupés et les autres onglets sont prévenus dès l’enregistrement.

Après une fin ou un arrêt enregistré, la première vérification est prévue à partir de 15 secondes. Si Bambu tarde à publier les détails, STI3D réessaie à 1 min 30 puis 5 min. Les échéances sont calculées à partir du journal enregistré, même en cas de fermeture de l’onglet. Un contrôle toutes les 30 minutes complète ce suivi. Le journal distingue les vérifications automatiques des demandes manuelles. Les poids et répartitions ajoutés à une réussite existante sont comptés comme mises à jour. Le fil externe et les correspondances incertaines restent à vérifier.

PC éteint, le direct s’interrompt. Au retour, l’[extension MakerWorld](extension/README.md) peut compléter les travaux présents dans l’historique Bambu si le navigateur est relié et les sessions ouvertes. **Synchroniser Bambu** relit les 30 derniers jours. Une impression absente de cet historique reste à renseigner dans le journal.

## Vérifier et construire

```sh
npm test
python -B -m unittest discover -s tests -p "test_*.py"
npm run build
npm run check:public
```

Les tests JavaScript utilisent des exemples fictifs. Lancer `python -B -m unittest discover -s bridge` pour tester le collecteur hors ligne. Sous Windows, `pwsh -File tests/windows.ps1` complète les tests avec le bouton de mise à jour sur une copie de travail.

## Mettre à jour le dépôt public

Chaque modification publiée inclut une mise à jour de ce README qui explique le changement et, si nécessaire, son utilisation. Une correction de stock ou l’ajout d’une impression reste dans l’atelier privé.

1. Reporter les changements de code dans une copie publique distincte. Garder le catalogue vide et des exemples fictifs, y compris dans les tests et la documentation.
2. Tester les modifications puis indexer explicitement les fichiers concernés et le README. Exécuter `npm run check:public`. Le contrôle refuse un README absent, vide, oublié dans le dossier de travail ou modifié uniquement par des espaces. Il recherche aussi les fichiers privés et des signes de secrets dans les contenus indexés.
3. Relire `git diff --cached` pour repérer les informations personnelles que les règles automatiques ne détectent pas. Vérifier `git diff --cached --check`, créer un commit descriptif et confirmer la révision sur GitHub après l’envoi.

Après une modification de `db/schema.ts`, exécuter `npm run db:generate` puis vérifier les nouvelles migrations sous `drizzle/`. La commande `npm run db:local` applique les migrations en attente à la base de développement. Les migrations déjà appliquées doivent être conservées.

## Hébergement privé

L’application est personnelle et utilise une base commune à l’instance. Maintenir une politique d’accès limitée au propriétaire sur **toutes les routes et tous les fichiers**. Le serveur en production attend que la plateforme contrôle l’identité et fixe l’en-tête d’identité de confiance. Un hébergement accessible directement sur Internet sans ce contrôle exposerait les données.

Le projet Vinext produit un Worker et des ressources statiques dans `dist/`. Le développement utilise les liaisons locales D1 `DB` et R2 `BUCKET`. L’hébergement doit fournir ses propres liaisons, appliquer les migrations, définir `STRATE_OWNER_EMAIL` côté serveur et imposer des en-têtes d’identité fiables. À la première écriture autorisée, l’instance associe le compte du propriétaire. Les routes du relais et des imports signés utilisent leurs propres contrôles. Elles restent inactives sans configuration.

Garder `.openai/hosting.json`, `public/seed/`, `.wrangler/`, les secrets, les journaux et les sauvegardes hors de Git. Contrôler le contenu du commit avant chaque publication. Les exports et les relevés peuvent contenir des noms de travaux, des prix, des horaires ou des images privées.

Les polices Inter sont fournies sous [SIL Open Font License](public/type/OFL.txt). Le greffon Vite de Sites conserve sa [licence MIT](scripts/vite/sites-vite-plugin.LICENSE).
