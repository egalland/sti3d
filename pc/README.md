# Relais Codex et suivi du PC

## Galerie automatique à partir de la v36

Dans le dossier du relais généré pour l’instance privée, installer ensemble les fichiers `gallery_*.py`, `relais.py`, `x2d_media.py` et `requirements-gallery.txt`. Conserver les réglages de l’instance et le collecteur associé. Avant de relancer, installer les dépendances dans un sous-dossier dédié avec `py -3.13 -I -m pip install --only-binary=:all: --target deps -r requirements-gallery.txt`. Le module démarre automatiquement si `deps` et `gallery_sync.py` sont présents. Pour suspendre uniquement ce module, arrêter le relais, retirer `gallery_sync.py` puis le relancer.

Le relais vérifie les démarrages, les fins de tâche et l’historique à chaque reprise. Le premier passage inclut la dernière tâche observée du journal local. Le fichier `galerie.json` indique l’heure du dernier passage, les compteurs d’attente, de réussite et d’erreur. Le sous-dossier `Galerie` contient le suivi et les tranchages temporaires, puis les archives GLB en attente de confirmation. Une interruption conserve la file. Un envoi confirmé, un arrêt définitif ou une association manuelle libère la copie locale. Les captures non résolues expirent après 30 jours. Le cache est limité à 384 Mio, le tranchage à 90 Mio, l’archive de sortie à 32 Mio et le plateau à 128 objets. Les formats non pris en charge ou les dépassements peuvent laisser une vignette.

Le relais ne balaie pas le disque. Les sources potentielles proviennent du cache d’envoi et des projets récents de Bambu Studio. La machine est lue sans envoyer d’ordre. Un seul convertisseur fonctionne à la fois avec une limite de temps. La route privée `/api/atelier/modeles` utilise l’authentification du relais existant. Le serveur confirme chaque réussite et vérifie de nouveau le rapprochement au dépôt. Il n’expose aucun fichier ni relevé au PC par cette route. Le dépôt par lot sur `/api/atelier/galerie` reste distinct et nécessite une confirmation.

## Aperçus et timelapses du Journal

Avec le site v34, installer ensemble `print_media.py`, `studio_previews.py`, `x2d_media.py` et le nouveau `relais.py` après avoir arrêté le relais. Le module médias s’active au redémarrage si `print_media.py` est présent. Sur une instance publique ou si le transfert des médias n’est pas souhaité, laisser ce fichier hors du dossier du relais.

Le module nécessite Python 3.13, le collecteur associé, Bambu Studio et un accès local à la X2D. Il vérifie le certificat Bambu sur les ports 990 et 6000. Il lit les aperçus PNG de plateaux dans le cache de Bambu Studio et les timelapses terminés disponibles sur l’imprimante. Les vidéos doivent être au format MP4 et ne pas dépasser 90 Mio. La disponibilité dépend du micrologiciel et des enregistrements conservés. Le module ne modifie aucun fichier ni réglage de la machine.

Le relais vérifie les médias au démarrage puis environ 90 secondes et 5 minutes après une fin d’impression. Un contrôle toutes les 20 minutes complète la reprise. La copie utilise la liaison privée du relais et fonctionne en parallèle du suivi en direct. Le serveur vérifie la correspondance, les empreintes des fichiers et la révision du journal. Les noms de travail et les heures servent au rapprochement. Le code LAN, la série, les chemins locaux et les URL signées restent sur le PC. Le bilan local du dernier passage se trouve dans `medias.json`.

Module facultatif pour Windows avec Python 3.13 et l’application Codex connectée. Le relais peut transmettre à l’atelier privé les informations récentes du [collecteur X2D](../bridge/Lire-moi.md). Pour une analyse demandée depuis la file, il fournit à Codex la fiche, les autres plateaux et les informations de stock disponibles. Le résultat et les compteurs d’utilisation remontent dans l’atelier. L’analyse se fait en lecture seule, sans envoi à l’imprimante.

## Première liaison

1. Préparer une [instance privée](../Maintenance.md). Copier les fichiers de `local\pc` dans `%LOCALAPPDATA%\Strate3D\Codex`. Les lanceurs supposent une installation de Python 3.13 dans le profil Windows. Vérifier les chemins avant utilisation. Ne pas remplacer un relais existant associé à une autre instance.
2. Depuis ce dossier, exécuter `py -3.13 -I -B relais.py --key`. La clé reste protégée par Windows dans le profil courant. Enregistrer l’empreinte affichée dans le paramètre serveur privé `STRATE_PC_DIGEST`. L’URL `/api/atelier/pc` doit être accessible au relais et conserve son contrôle d’authentification.
3. Utiliser `py -3.13 -I -B relais.py --probe` pour contrôler la liaison, puis `Relancer.cmd` pour traiter les demandes. Pour un démarrage à l’ouverture de session, ajouter un raccourci vers ce lanceur dans `shell:startup`. `Etat.cmd` indique l’état local et `Pause.cmd` demande l’arrêt.
4. Dans la file, ouvrir un plateau et demander un contrôle. Les demandes en attente reprennent lorsque le PC, le relais, Codex et le réseau sont disponibles. Chaque analyse utilise le quota du compte connecté. Vérifier les réglages et confirmer séparément tout lancement physique.

Pour une instance Sites dont l’accès est réservé au propriétaire, exécuter `py -3.13 -I -B relais.py --service` avant la première vérification. Saisir le jeton de service de cette instance dans la console masquée. Windows le conserve dans le Gestionnaire d’identifiants du compte courant. Il complète la clé de liaison et reste lié à l’origine HTTPS configurée. Le relais refuse les redirections. Répéter cette étape si le jeton change.

## Préparation autonome

Mettre à jour ensemble `relais.py`, `service.py`, `preparation.py` et `studio.py` après arrêt du relais. Conserver les identifiants locaux. Installer Bambu Studio avec les profils X2D dans son dossier standard. Une ancienne version du relais ne propose pas l’ouverture du plateau.

1. Dans **File**, choisir le plateau. Nommer les plateaux multiples P1, P2, etc. Le relais cherche le projet modifiable dans la collection associée ou directement dans `Téléchargements` et `Documents\Strate 3D\Sources`, sans parcourir les sous-dossiers.
2. Si nécessaire, utiliser **Joindre un 3MF** avant **Préparer et trancher**. La pièce jointe est conservée sur le site privé, dans la limite de 90 Mio. Le relais vérifie l’empreinte du fichier. Sans pièce jointe ni fichier de collection correspondant, la recherche reste locale.
3. Lire le résultat sous **Contrôle Codex**. Bambu Studio utilise les profils génériques X2D PLA ou PETG pour la simulation monocolore. Un succès indique le temps, le poids et le nom du projet dans `Documents\Strate 3D\Preparations`. Seuls le contexte de la fiche et le compte rendu sont transmis à Codex. Aucun modèle 3D ne lui est envoyé.
4. Ouvrir la copie dans Studio et contrôler le profil réel, la buse de 0,4 mm, la plaque PEI texturée et la bobine proposée. Pour les réglages non pris en charge, les pauses, les changements de couleur ou les avertissements, se reporter au projet original. Le lancement reste séparé.

## Du compte rendu à Bambu Studio

Le bouton **Lancer l’impression** ouvre le dernier tranchage validé de la fiche dans la session Windows du relais. Il fonctionne aussi depuis un autre appareil connecté au site. Seul Bambu Studio envoie le travail à la machine après vérification de l’affectation du filament et confirmation de l’opérateur. Garder la connexion habituelle à Bambu Handy.

Le dossier local `Plateaux` conserve les 24 derniers tranchages disponibles sous forme de fichiers `.gcode.3mf`. Le relais vérifie que le G-code est identique à celui du tranchage, puis protège les références et les empreintes avec Windows. Il refuse les fichiers modifiés et les demandes périmées. Le site transmet la référence du compte rendu. Il ne peut choisir ni un chemin ni une commande. Aucun quota Codex n’est utilisé pour ouvrir Studio.

La demande d’ouverture attend au plus 30 secondes avant sa prise en charge. Si le PC est éteint ou que le relais redémarre, revenir sur la fiche après reconnexion. Pour les anciennes préparations dépourvues de copie locale, refaire le tranchage.

Ne pas publier le dossier de fonctionnement, les résultats ou les paramètres du serveur.
