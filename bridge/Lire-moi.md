# Strate 3D · Suivi local de la X2D sous Windows

Utilise l’archive produite pour ton instance avec `STRATE_ORIGIN`. Les sources publiques utilisent une adresse fictive. Pour le suivi à distance, installe aussi le relais décrit dans `pc/README.md` à la racine du dépôt.

## Suivi sur le site privé

La page Imprimante de Strate 3D utilise le relais Windows associé au site. Une fois la X2D associée, le collecteur local extrait les informations d’affichage dans `direct.json`. Le relais déjà installé sur le PC les transmet à l’espace privé pour consultation sur téléphone ou ordinateur. L’archive seule ne contient ni le relais lié au site ni les secrets de connexion.

Le relevé courant contient l’heure, l’état, le nom court du travail, la progression, les couches, les températures, le code d’erreur et les emplacements de filament lorsqu’ils sont signalés par la machine. Chaque nouveau relevé remplace le précédent. Le code LAN, l’adresse, la série et les identifiants des puces ne sont jamais envoyés au site.

Un navigateur ouvert sur le PC est inutile pour le direct. Le bouton **Relier ce PC** est destiné à la synchronisation du journal décrite ci-dessous. En cas de perte de contact, les mesures expirent. L’association, le suivi et la consultation ne déclenchent aucune impression.

Choisis **un seul mode de suivi** pour éviter que deux agents enregistrent le même travail. Si tu passes de la v2 à la v3, arrête la console avec **Ctrl+C** et termine l’import des anciens relevés avant d’installer la v3.

| Mode | À ouvrir | Fonctionnement |
| --- | --- | --- |
| Site v3 · suivi en arrière-plan | `Installer.cmd` | Démarrage avec ta session Windows, collecte locale et synchronisation via ton navigateur. |
| Site v2 · suivi manuel | `Demarrer.cmd` | Console à garder ouverte et fichier `strate-live.json` à sélectionner ou à importer. |

Les deux modes utilisent les états émis par la X2D sur le réseau local. Le PC doit rester allumé, éveillé et connecté au même réseau de confiance que l’imprimante. **Ne change aucun réglage de la X2D.** L’agent ne lance pas d’impression, ne pilote pas la machine et ne récupère pas l’historique Bambu Cloud. Aucun mot de passe Bambu n’est demandé.

## Historique au démarrage

Sur le site v16 ou supérieur, garde Strate et MakerWorld connectés dans le même profil du navigateur par défaut, avec l’extension Strate 3D pour MakerWorld 1.2 ou supérieure. Une fois le navigateur relié, l’agent peut rouvrir le journal 35 secondes après le démarrage de la session Windows si le site ne l’a pas encore contacté. Le rattrapage s’exécute aussi au retour de veille prolongée ou de connexion. « Délier le navigateur » désactive ce relais dans le profil.

Le bouton **Synchroniser Bambu** du Journal ou de la page Imprimante force la vérification. Depuis un autre appareil, la demande reste en attente jusqu’au passage d’un navigateur relié. Le navigateur doit être connecté à l’espace privé pour valider la sauvegarde. Les tâches que Bambu n’a pas enregistrées ou ne propose plus ne peuvent pas être récupérées ainsi.

Le premier passage reprend la dernière journée inscrite au journal. Les suivants recouvrent deux jours pour détecter les tâches finalisées tardivement. La comparaison de la série se fait sur ce PC. L’extension transmet les noms, plateaux, horaires, résultats et estimations des travaux correspondants. Une impression interrompue sans motif précis passe dans « À vérifier ». Les bobines utilisées pendant l’absence du PC restent à confirmer avant toute déduction.

## Site v3 · première association

1. Vérifie que le PC dispose de **Python 3.13 pour Windows**, avec Tkinter et `pythonw.exe`, et du certificat d’origine de Bambu Studio dans `%ProgramFiles%\Bambu Studio\resources\cert\printer.cer`. Décompresse toute l’archive dans un dossier local.
2. Ouvre **Installer.cmd** dans ta session Windows habituelle. L’installation copie les scripts dans `%LOCALAPPDATA%\Strate3D\app` et crée les raccourcis du compte courant. Elle lance le collecteur sans console permanente et le relance à chaque ouverture de session. Elle n’installe aucun service système. Si aucune association n’existe, le collecteur attend ta saisie.
3. Dans **Démarrer → Strate 3D → Associer la X2D**, saisis l’adresse IPv4 privée, le numéro de série et le code d’accès LAN déjà affichés par l’imprimante. Les trois champs sont masqués. Si tu veux rapprocher les poids de tranchage, choisis aussi un dossier local dédié. Clique sur **Enregistrer**.
4. Sur ce même PC et dans la même session Windows, ouvre le site privé Strate 3D dans ton navigateur habituel. Connecte-toi au compte propriétaire. Dans **Journal** ou **Imprimante**, choisis **Relier ce PC**. Si le navigateur le demande, autorise l’accès local pour ce site. Le navigateur communique avec le collecteur à l’adresse de bouclage `127.0.0.1:49273`. N’ouvre aucun port sur le routeur.
5. Pour contrôler le suivi, ouvre **Associer la X2D**. La fenêtre indique l’état du collecteur, le dernier relevé, le nombre de tâches en attente et la dernière synchronisation. Fermer cette fenêtre laisse le collecteur tourner. L’enregistrement de l’association ne suffit pas à confirmer la réception de données.

### Quand le navigateur est fermé

Les observations sont mises en attente dans `%LOCALAPPDATA%\Strate3D\journal.sqlite3`. Lorsqu’un nouveau travail est en attente et que le site ne consulte plus la file, le collecteur peut rouvrir le journal dans le navigateur par défaut. Les réouvertures sont espacées d’au moins 30 minutes pendant une même exécution. Si ta session a expiré, reconnecte-toi. Si le mauvais profil de navigateur s’ouvre, retourne dans le profil que tu as relié au PC.

La collecte peut continuer sans onglet ouvert. La synchronisation sur le site privé exige un navigateur autorisé et une session propriétaire valide. Une nouvelle observation de la même tâche met à jour son suivi. Une réimpression identifiée séparément conserve sa propre ligne.

### Filaments

Une fois la machine associée, la page **Filaments** du navigateur relié affiche les emplacements observés dans les cinq dernières minutes. Le relevé peut être partiel. L’agent ne transforme pas un pourcentage en grammes. Pour une bobine entamée, renseigne son poids initial et son poids restant avant de la débiter.

Le collecteur peut transmettre une **estimation par bobine** pour une nouvelle impression réussie et suivie intégralement. Il faut un fichier de tranchage rapproché du travail et des données reçues pendant l’impression. Cette fonction ne reconstitue pas les anciens chargements.

- Les grammes indiqués pour chaque filament doivent correspondre exactement au total. La matière et la couleur doivent concorder avec les relevés. Les profils Bambu doivent être compatibles quand les deux sources les indiquent.
- Le premier AMS correspond à **A1 à A4** et un seul support externe à **Ext**. Pour plusieurs filaments ou deux buses déclarées, le rapport de la machine doit associer explicitement chaque filament utilisé à son emplacement. Le collecteur reconnaît le tableau simple `ams_mapping` avec les indices 0 à 3 et 254. Les numéros de buse du fichier ne déterminent jamais cette association.
- En monofilament, si le fichier ne déclare pas de deuxième buse, le même emplacement actif doit à défaut être signalé dès le début de l’impression puis confirmé, sans intervalle supérieur à une minute.
- Si la machine ne fournit pas ces informations, si le chargement change ou si le rapprochement reste incertain, seul le poids total disponible est transmis. Vérifie la répartition dans le journal avant de corriger le stock.

Les indices de correspondance restent en mémoire pendant la tâche. Seule la répartition retenue rejoint la file locale avec l’emplacement, les grammes estimés, la matière et la couleur. Aucun identifiant de puce n’est transmis. La mise à jour du stock relève du site.

### Synchronisation des emplacements AMS

À partir de la v18, ouvre **Filaments → Synchronisation AMS** pour activer ou suspendre le rapprochement. Le relais du PC transmet les profils de l’AMS au site. Le navigateur peut être fermé. Une fois le PC reconnecté, seules les positions signalées à ce moment sont récupérables.

Après deux relevés distincts et concordants, le site associe une bobine disponible si la matière et la teinte la désignent sans ambiguïté. L’ancienne bobine revient en réserve. Les deux mouvements figurent dans l’historique, avec zéro gramme débité. Une permutation exige que les deux positions soient établies. Un relevé partiel ne vide jamais un canal absent. Les supports externes restent manuels.

Si le profil est commun à plusieurs bobines, choisis la bonne fiche dans **Synchronisation AMS** puis **Associer**. Pour un échange invisible de deux bobines de même couleur, utilise **Changement de bobine de même couleur**. Lorsque l’AMS ne reconnaît pas le filament, vérifie la matière et la couleur déclarées à la X2D.

La vue 3D représente le volume de fil sur un support de référence de 1 kg pour les bobines jusqu’à ce poids. La fiche conserve le poids acheté et le reste du lot. Les pourcentages du capteur sont affichés séparément.

### Durées, poids et coûts

- Une tâche doit avoir été vue en activité. Une impression déjà terminée au premier relevé ne peut pas être reconstituée. Une interruption, un début manqué ou une fin incertaine peuvent produire un relevé partiel. Les pauses peuvent compter dans le temps observé. Vérifie les lignes **À vérifier** dans le journal.
- Avec le dossier facultatif, le collecteur cherche un seul fichier `.gcode.3mf` ou `.gcode` compatible, modifié dans les 15 minutes précédant la première observation. Il examine uniquement le dossier choisi, sans descendre dans les sous-dossiers. Le rapprochement concerne les réussites suivies intégralement. Le nom, le plateau et les métadonnées doivent être cohérents. Le fichier reste sur le PC. Sans dossier choisi, aucun dossier de tranchage n’est parcouru.
- Un poids issu du tranchage reste **estimé**. Un fichier seul ne crée aucune impression. Les coûts utilisent les tarifs de l’atelier. L’électricité est estimée à partir d’une durée retenue et de la puissance réglée, sauf si une mesure est disponible. Un poids inconnu laisse le coût complet indéterminé. Le site vérifie les bobines du stock avant toute déduction.
- Ouvre la ligne pour la corriger ou la terminer. Utilise **Tâche** pour une impression absente et **CSV** pour une reprise de l’historique. N’ajoute pas une deuxième ligne pour corriger une observation existante.

### Arrêt, reprise et confidentialité

Dans **Démarrer → Strate 3D**, choisis **Désactiver le suivi** pour demander l’arrêt et retirer le démarrage automatique. Attends quelques secondes avant de le réactiver. **Activer le suivi** le relance et rétablit le démarrage de session. **Démarrer le suivi** permet une relance manuelle si le suivi est déjà activé.

Les trois informations de connexion et le chemin du dossier facultatif sont protégés par Windows pour ton compte dans `pairing.dpapi`. Les noms et les horaires des travaux figurent dans la base locale et, après synchronisation, sur ton site privé. Garde le dossier `%LOCALAPPDATA%\Strate3D` privé.

Pour oublier la machine, ouvre **Associer la X2D → Supprimer l’association** et confirme. Cette action conserve les travaux, les fichiers et les données déjà synchronisées. Pour arrêter aussi le collecteur, désactive le suivi.

## Site v2 · procédure manuelle avec fichier JSON

Ce mode fonctionne avec Python 3.10 ou plus récent. Si tu utilises déjà le suivi v3, désactive-le avant de passer au mode manuel.

1. Décompresse l’archive puis ouvre **Demarrer.cmd**. Tu peux aussi exécuter `py -3 -I agent.py` dans un terminal ouvert dans ce dossier.
2. Indique dans le terminal le chemin du certificat d’origine si nécessaire, puis l’IPv4 privée, le numéro de série et le code LAN. Seul le code est masqué dans ce mode. Il n’est pas enregistré.
3. Le premier état reçu crée `%LOCALAPPDATA%\Strate3D\strate-live.json`. Sur l’écran **Imprimante**, choisis **Suivre le fichier local** dans Chrome ou Edge, puis sélectionne ce fichier. **Importer un relevé** permet une lecture ponctuelle.
4. Laisse la console ouverte. Pour le suivi du fichier, reste sur l’écran Imprimante. La page relit le fichier toutes les cinq secondes, sous réserve du ralentissement éventuel des onglets en arrière-plan. Contrôle les travaux signalés avant validation.
5. **Ctrl+C** arrête la console. L’agent relit les observations au prochain démarrage. Le fichier conserve jusqu’à 500 travaux vus en activité. Il contient des noms et horaires privés. Ne le partage pas publiquement.

## Si aucun relevé n’arrive

- **État indisponible** · En v3, vérifie que le suivi est activé dans ta session Windows. Si le port local est occupé, le collecteur se ferme sans remplacer l’autre programme. Vérifie aussi la permission d’accès local du navigateur et le compte connecté.
- **Accès refusé ou certificat non validé** · Vérifie la date du PC, le certificat d’origine, l’adresse, la série et le code. En v3, enregistre à nouveau l’association après correction. Ne désactive pas la validation TLS. La connexion à la X2D utilise le port 8883, avec vérification du certificat et abonnement au canal de rapports MQTT.
- **Aucune donnée de la machine** · Vérifie la connexion au même réseau et l’absence d’isolation entre clients Wi-Fi. Les états disponibles dépendent du micrologiciel. Si la X2D n’émet pas de données exploitables, conserve ses réglages et renseigne les tâches manuellement. Un fichier de tranchage fournit seulement une prévision.
