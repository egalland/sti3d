# Configurer sa propre instance

Les sources visent par défaut le domaine réservé `strate.example.invalid`. La configuration se fait sur des copies dans `local/`, sans modifier les sources suivies par Git. Les téléchargements générés sous `public/` contiennent l’origine sélectionnée. Utiliser uniquement un domaine HTTPS privé que l’on contrôle.

## Préparer les modules

Après `npm ci`, définir l’origine dans la session PowerShell. Remplacer le domaine fictif ci-dessous par celui de l’instance, sans chemin ni barre finale.

```powershell
$env:STRATE_ORIGIN = 'https://atelier.example.invalid'
npm run instance
npm run build
```

- Le site utilise `public/bridge/agent.zip` pour le [collecteur local](bridge/Lire-moi.md) et `public/extensions/strate-makerworld-manuel.zip` pour l’[extension](extension/README.md). Décompresser cette dernière dans un dossier **distinct de local/extension** avant de la charger dans le navigateur. Les deux archives sont recréées à chaque compilation avec l’origine de la session.
- Pour les contrôles Codex et le suivi à distance, suivre le [guide du relais](pc/README.md).
- Garder les données, la configuration, les journaux, les exports, les clés et les archives de distribution dans un espace privé. La version publique démarre sur `scripts/empty.json`. Elle exclut le transfert de la collection d’origine. Pour récupérer sa propre sauvegarde, utiliser les fonctions d’import de l’application.

## Bouton de mise à jour Windows

1. Sur le poste de publication, utiliser PowerShell 7 et le compilateur .NET Framework 4.8. Avec la même origine, lancer `pwsh -File ".\Préparer.ps1"`. Les tests s’exécutent sur des copies. À la première signature, Windows crée une clé non exportable pour ce compte et cette origine. La vérification utilise la partie publique intégrée à l’assistant.
2. Charger la version manuelle produite à partir des mêmes sources. Lancer `local\Activer.cmd`, choisir son dossier décompressé et recharger l’extension une fois. Le lien Windows est limité à son identifiant. Utiliser `local\Désactiver.cmd` pour retirer ce lien. La permission facultative de communication avec l’assistant est demandée au premier clic.
3. Pour chaque évolution, augmenter la version de `extension/manifest.json`, mettre à jour les libellés, les tests de version et la documentation, puis relancer la préparation avec le même compte. Le bouton consulte le paquet signé situé dans `local/release/strate-makerworld.zip`. Conserver ce chemin. Toute modification des autorisations, des fichiers attendus ou de l’origine nécessite un nouvel examen de l’assistant.
4. Si l’instance distribue aussi les mises à jour en ligne, placer **uniquement** le paquet signé intact à l’emplacement privé `/extensions/strate-makerworld.zip`, accessible au client Windows en HTTPS sans redirection. Le téléchargement manuel utilise un autre nom. L’assistant vérifie la signature et la version avant d’installer. Il refuse les archives non signées. Ne jamais déposer l’outil de signature, les clés ni le contenu de `local/` sur GitHub.

La préparation ne lance aucune publication réseau. Pour vérifier une installation existante sous Windows, exécuter `python -B tests/installation.py "chemin du dossier chargé"` depuis la racine. Le contrôle interroge le service de mise à jour de l’instance configurée. Les tests hors ligne restent disponibles via `pwsh -File tests/windows.ps1`.
