# Strate 3D · agent Windows

Le programme écoute les états envoyés par une Bambu Lab X2D sur le réseau local. Il ne pilote jamais l’imprimante, n’ouvre aucun serveur et n’interroge aucun compte Bambu. Il fonctionne avec Python 3.10+ standard et n’installe aucun service.

## Première utilisation

1. Installe [Python pour Windows](https://www.python.org/downloads/windows/) et [Bambu Studio](https://bambulab.com/fr-fr/download/studio). Pour un premier essai, utilise la configuration réseau habituelle de la machine.
2. Connecte le PC et la X2D au même réseau local de confiance. Décompresse l’archive, puis ouvre `Demarrer.cmd`. On peut aussi lancer `py -3 -I agent.py` depuis ce dossier dans un terminal.
3. Relève l’adresse IPv4 locale et le code d’accès LAN sur l’écran de la machine, dans les paramètres réseau. Le numéro de série est dans les informations de la machine. Saisis ces trois valeurs **dans le terminal local**. Le code est masqué et n’est pas enregistré. Aucun mot de passe Bambu n’est demandé.
4. Si l’emplacement de Bambu Studio est inhabituel, sélectionne le certificat d’origine de ton installation. Son chemin habituel est `C:\Program Files\Bambu Studio\resources\cert\printer.cer`. Ne modifie pas ce fichier.
5. Le premier état reçu crée `%LOCALAPPDATA%\Strate3D\strate-live.json`. Dans Strate 3D, choisis **Suivre le fichier local** depuis Chrome ou Edge, puis colle ce chemin dans la boîte de sélection. L’import ponctuel accepte aussi une copie du relevé. Ne partage jamais ce fichier publiquement, il contient les noms et horaires des travaux.
6. Laisse la console ouverte pour collecter les prochains travaux. Reste sur l’écran de suivi pour l’actualisation automatique. Le navigateur lit la sélection toutes les cinq secondes et gère la copie du dernier relevé sur ton site privé. Le navigateur peut ralentir la lecture en arrière-plan. Fermer l’onglet ou arrêter le suivi coupe cette lecture. La console continue à enregistrer les états localement tant qu’elle reste ouverte.
7. Appuie sur **Ctrl+C** dans le terminal pour arrêter l’agent. Relance-le au besoin. Il relira les observations précédentes. Pour repartir de zéro, arrête-le puis déplace le fichier de relevé dans un dossier privé. Ne lance qu’une instance à la fois.

## Portée et confidentialité

- L’agent ouvre une connexion TLS sortante sur le port local 8883, vérifie la chaîne du certificat et le numéro de série, puis s’abonne uniquement au canal MQTT de rapports. Aucune commande d’impression, de contrôle ou de demande d’état n’est envoyée.
- La lecture dépend du micrologiciel et des champs émis spontanément. L’agent peut recevoir un état, une progression, une durée restante estimée, les codes d’erreur, les emplacements AMS et les profils de bobines externes. Le pourcentage restant d’une bobine est une indication approximative. Aucune déduction automatique de grammes ou de kWh ne provient de ce flux.
- Le journal conserve les **500 derniers travaux vus en cours** dans ce fichier. Un travail déjà terminé au démarrage ne crée aucune entrée rétroactive. Une interruption, un changement de travail ou un état final manquant peuvent laisser des observations partielles. Une annulation n’est identifiée que si le micrologiciel la distingue. Vérifie le résultat avant de l’associer à un modèle. L’intervalle entre deux relevés n’est pas une durée réelle certifiée.
- Pas de récupération de l’historique Bambu Cloud. Bambu Connect permet notamment de transmettre des fichiers. Aucune API publique autonome d’historique complet pour ce site n’a été vérifiée. Aucune vidéo n’est transmise. Pour la caméra, utilise Bambu Studio ou Bambu Handy.
- Un relevé n’inclut ni l’adresse IP, ni le numéro de série de la machine, ni le code LAN en tant que champs. Le nom du travail reste visible. Aucun rapport MQTT brut n’est sauvegardé.

## Si aucun état n’arrive

Vérifie l’adresse, le code et le numéro de série, la connexion au même réseau et l’absence d’isolation entre clients Wi-Fi. Une erreur TLS impose de vérifier la date du PC et l’installation de Bambu Studio. Ne désactive pas la validation TLS et n’ouvre pas de port sur le routeur. Le mode développeur n’est pas requis par cet agent. Si la X2D ne publie pas les états attendus, conserve tes réglages et importe les fichiers 3MF, G-code ou gcode.3mf depuis Bambu Studio. Ces fichiers donnent des estimations à compléter après impression.

## Références

- [Accès au cloud selon Bambu Lab](https://blog.bambulab.com/setting-the-record-straight-on-cloud-access-and-community/)
- [Autorisations et suivi selon Bambu Lab](https://blog.bambulab.com/firmware-update-introducing-new-authorization-control-system-2/)
- [Compatibilité X2D de l’intégration communautaire Home Assistant](https://github.com/greghesp/ha-bambulab/blob/main/README.md)
- [Description communautaire de MQTT](https://github.com/Doridian/OpenBambuAPI/blob/main/mqtt.md) et [validation des certificats](https://github.com/Doridian/OpenBambuAPI/blob/main/tls.md)
- [Exemple de structure d’un rapport X2D](https://github.com/DrozmotiX/ioBroker.bambulab/issues/258)
