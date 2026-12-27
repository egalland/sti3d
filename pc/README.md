# Relais Codex et suivi du PC

Module facultatif pour Windows avec Python 3.13 et l’application Codex connectée. Le relais peut transmettre à l’atelier privé les informations récentes du [collecteur X2D](../bridge/Lire-moi.md). Pour une analyse demandée depuis la file, il fournit à Codex la fiche, les autres plateaux et les informations de stock disponibles. Le résultat et les compteurs d’utilisation remontent dans l’atelier. L’analyse se fait en lecture seule, sans envoi à l’imprimante.

## Première liaison

1. Préparer une [instance privée](../Maintenance.md). Copier les fichiers de `local\pc` dans `%LOCALAPPDATA%\Strate3D\Codex`. Les lanceurs supposent une installation de Python 3.13 dans le profil Windows. Vérifier les chemins avant utilisation. Ne pas remplacer un relais existant associé à une autre instance.
2. Depuis ce dossier, exécuter `py -3.13 -I -B relais.py --key`. La clé reste protégée par Windows dans le profil courant. Enregistrer l’empreinte affichée dans le paramètre serveur privé `STRATE_PC_DIGEST`. L’URL `/api/atelier/pc` doit être accessible au relais et conserve son contrôle d’authentification.
3. Utiliser `py -3.13 -I -B relais.py --probe` pour contrôler la liaison, puis `Relancer.cmd` pour traiter les demandes. Pour un démarrage à l’ouverture de session, ajouter un raccourci vers ce lanceur dans `shell:startup`. `Etat.cmd` indique l’état local et `Pause.cmd` demande l’arrêt.
4. Dans la file, ouvrir un plateau et demander un contrôle. Les demandes en attente reprennent lorsque le PC, le relais, Codex et le réseau sont disponibles. Chaque analyse utilise le quota du compte connecté. Vérifier les réglages et confirmer séparément tout lancement physique.

Ne pas publier le dossier de fonctionnement, les résultats ou les paramètres du serveur.
