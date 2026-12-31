# Strate 3D pour MakerWorld · 1.5.3

Si tu utilises l’assistant Windows 1.4.2, actualise-le avec le paquet 1.5.3 avant de recharger l’extension. Cette version ajoute l’autorisation de planifier les contrôles avec les alarmes du navigateur. Les domaines accessibles restent les mêmes.

Dans Brave, ouvre l’extension et clique sur **Mettre à jour**. Une seule autorisation facultative est demandée au premier clic pour joindre l’assistant Windows. Lorsque le bouton affiche **! Installer la …**, un clic sauvegarde les fichiers, applique la version signée et recharge l’extension. Le journal et les réglages restent en place. Si une page était en cours de modification, termine la saisie puis actualise-la.

L’assistant Windows s’installe une fois avec **Activer.cmd** dans le dossier local généré par le script de préparation. Choisis le dossier de l’extension déjà chargée dans Brave. Pour retirer le lien Windows, utilise **Désactiver.cmd**. Le contrôle automatique des versions ne déclenche jamais une installation.

La version 1.3 transmet aussi le poids estimé, le profil couleur et l’emplacement de chaque filament quand Bambu les fournit. Les changements manuels sur un même support restent à contrôler.

Extension locale pour Chrome et Brave. Elle ajoute les modèles choisis à [ta collection privée STI3D](https://strate.example.invalid/#collection).

## Installer l’extension

1. Décompresse l’archive dans un dossier que tu conserveras.
2. Ouvre `brave://extensions` dans Brave ou `chrome://extensions` dans Chrome et active le mode développeur.
3. Choisis **Charger l’extension non empaquetée** et sélectionne le dossier contenant `manifest.json`.
4. Épingle Strate 3D dans le menu des extensions. Recharge les onglets MakerWorld et Strate déjà ouverts. Ouvre ton site privé avec ton compte habituel dans ce même profil de navigateur.

## Historique de la X2D

Avec le navigateur relié au journal, garde ta session MakerWorld connectée. À la demande de ton espace Strate, l’extension lit les pages de tes impressions Bambu via ta session habituelle. Elle compare localement la machine à celle associée dans Windows. Le journal privé reçoit une référence pseudonyme, le nom de la tâche, son plateau, les horaires, le résultat et les estimations de matière de cette X2D. Les identifiants de connexion et la série restent hors du journal.

Depuis la version 1.4.1, quand le journal demande les aperçus manquants, l’extension essaie aussi de récupérer les images des tâches reconnues. Elle lit les couvertures sur les serveurs d’images Bambu et MakerWorld sans envoyer de cookie ni de référent. Elle transmet au journal privé uniquement les miniatures PNG réencodées, jusqu’à 20 par passage, en commençant par les plus récentes. Les liens temporaires restent dans l’extension. Un serveur peut refuser la lecture depuis le navigateur. Dans ce cas, l’impression reste synchronisée.

Clique sur **Synchroniser Bambu** dans Journal ou Imprimante pour forcer une lecture. **Délier le navigateur** interrompt les transferts automatiques dans ce profil. Les impressions absentes de l’historique Bambu ne sont pas récupérables par ce moyen. Les tâches arrêtées restent à vérifier.

## Importer toute la collection

1. Sur MakerWorld, ouvre **Collections → Models** ou la collection de ton choix.
2. Ouvre l’extension et clique sur **Importer la collection avec les poids**. Laisse la page ouverte pendant le défilement. Tu peux fermer le panneau de l’extension. Il garde la progression en mémoire.
3. Strate s’ouvre si nécessaire. Connecte-toi avec ton compte habituel et ferme les formulaires en cours. Les modèles sont d’abord enregistrés, puis l’extension lit leurs profils un par un dans un onglet en arrière-plan.
4. Les poids et durées arrivent par lots. Les coûts sont calculés dans Strate à partir du stock et des réglages de l’atelier. L’import ne débite aucune bobine et ne lance aucune impression.

Le profil enregistré dans Strate est prioritaire. Sinon, l’extension utilise le profil indiqué par le lien ou le profil sélectionné par défaut sur MakerWorld. Les ajustements locaux, les fichiers et les profils choisis sont préservés. Un modèle à plusieurs plateaux utilise le total du profil.

Laisse l’onglet de lecture en arrière-plan. Si tu l’actives ou si tu le fermes, la lecture se met en pause. Ouvre l’extension pour choisir **Reprendre**, **Pause** ou **Arrêter**. Si MakerWorld demande une connexion ou une vérification, effectue-la toi-même puis reprends.

En fin d’import, vérifie les profils incomplets. **Réessayer les profils incomplets** relance uniquement ces fiches. Si la liste est signalée comme partielle, ouvre à nouveau la collection et relance l’import. Les doublons sont regroupés par identifiant de modèle. Une donnée absente ne vaut jamais zéro.

## Importer une fiche

- Sur une fiche MakerWorld, sélectionne le profil d’impression. Survole sa carte ou clique dessus jusqu’à voir les grammes dans l’infobulle. Ouvre l’extension, vérifie le nom du profil, le poids et la durée affichés, puis clique sur **Ajouter à Strate**. Si MakerWorld ne fournit pas le poids, tu peux quand même ajouter le modèle.
- Une demande manuelle ouvre Strate s’il est fermé. Le badge indique les transferts en attente. Clique sur **Ouvrir Strate** pour retrouver ton site et laisse-le ouvert jusqu’à confirmation.

## Synchronisation facultative

Le mode automatique est désactivé à la première installation. Active **Synchronisation automatique** dans l’extension et ouvre une fois MakerWorld avec ton compte. L’extension reconnaît le lien personnel de la barre de navigation. Un réglage et un compte déjà reconnus sont conservés. Après un changement de compte, vérifie que la file est vide, désactive puis réactive le suivi et reviens sur MakerWorld avec le bon compte.

Au démarrage puis toutes les 30 minutes environ, l’extension ouvre ta liste personnelle dans un onglet inactif. Elle vérifie le propriétaire, le total et les vingt premières cartes. Pour une liste plus longue, elle lit le profil connecté et les pages de favoris du service MakerWorld avec la session de cet onglet. Le total, les identifiants uniques et les cartes visibles doivent concorder. L’extension ne lit aucun cookie directement. Elle ne transmet ni identifiant de compte ni réponse brute à STI3D. Si ce service est indisponible, elle compare les nouveaux modèles au dernier relevé. En cas d’écart, une fenêtre temporaire en arrière-plan tente de charger la suite. Elle peut apparaître dans la barre des tâches et reste ouverte si tu la reprends. Un index local des identifiants limite ensuite les envois aux nouveautés. L’extension ouvre un onglet temporaire de STI3D si nécessaire. Chaque onglet temporaire est fermé après usage s’il n’a pas été repris, épinglé ou redirigé. Le suivi ne supprime aucune fiche.

Garde le navigateur ouvert avec les deux sessions connectées. Les sites eux-mêmes peuvent rester fermés. Le panneau affiche la dernière vérification, son résultat et la prochaine échéance. **Vérifier maintenant** lance une lecture anticipée. Si une connexion ou une vérification est demandée, termine-la sur le site concerné. Le navigateur peut décaler les contrôles en veille. Une lecture partielle est signalée et les prochaines vérifications reprennent la liste.

Le suivi facultatif des ajouts ne lance aucune lecture en série. Pour compléter toutes les estimations en une fois, lance l’import manuel de la collection.

Quand l’infobulle fournit une liste de machines identifiable, « X2D listée » ou « X2D non listée » indique simplement si cette imprimante y figure. La présence dans cette liste ne garantit pas la réussite de l’impression. Vérifie le profil dans Bambu Studio avant de lancer un travail.

Le nombre de plateaux, les matières et les couleurs accompagnent l’estimation quand les données sont complètes. Si le poids total est arrondi en kilogrammes, l’extension conserve la somme plus précise en grammes quand elle concorde avec cet arrondi. Le détail par couleur provient du fond de chaque échantillon de filament.

Sur une fiche, après un clic de sauvegarde, l’extension attend un état ou un message de confirmation identifiable. Si MakerWorld ne montre pas de confirmation exploitable, consulte ta liste personnelle ou utilise le bouton manuel. Une simple visite de fiche ne suffit pas. L’import d’une collection publique nécessite un clic explicite. Les suppressions sur MakerWorld ne suppriment rien dans Strate.

## Données et limites

Pour la collection, l’extension lit les cartes et les fiches affichées sur MakerWorld. Le titre et le lien sont transmis avec les informations disponibles sur le profil, la durée, la matière, la masse, la licence et le lien de couverture. L’import de la collection ne télécharge ni fichier 3MF ni image. Les estimations absentes ou ambiguës restent vides. Les estimations visibles du profil ne prouvent pas la consommation d’une impression réelle.

Les transferts restent dans le stockage local du navigateur jusqu’à confirmation par Strate, par lots de 60 modèles maximum. Le transfert automatique reprend lors des contrôles périodiques ou à l’ouverture du site privé. Désactiver le mode automatique interrompt les nouvelles détections et laisse les demandes déjà faites dans la file. Avant de désinstaller l’extension ou de changer de compte, vérifie que la file est vide. Sa suppression efface les demandes locales restantes.

Les autorisations d’accès aux sites restent limitées à makerworld.com, www.makerworld.com et au domaine de Strate. Aucune clé à saisir, aucun accès aux cookies. Les identifiants de profil de la collection importée sont repris depuis ton espace privé. Les prix et le stock restent dans Strate. La progression et les fiches du dernier import sont conservées dans le navigateur pour permettre les reprises. L’onglet de lecture ouvre les pages du site et peut donc ajouter des visites à l’historique de navigation.

## Si un transfert reste en attente

Recharge le site privé, termine sa connexion si nécessaire et garde cet onglet ouvert. Une demande interrompue peut prendre jusqu’à environ deux minutes avant la prochaine tentative. Recharge aussi MakerWorld après une mise à jour de l’extension. Si l’affichage du site change, l’import manuel reste disponible pour les pages reconnues.
