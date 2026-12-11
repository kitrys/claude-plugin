---
description: Ranger les tâches du projet Kitrys de ce dossier dans des modules (sans écrire de code)
---

La personne veut que tu ranges le projet Kitrys de ce dossier. Ne modifie aucun fichier du dépôt et n'écris pas de code.

1. Appelle l'outil MCP `kitrys_carte` avec `action: "lire"`. Tu obtiens la carte en texte avec les identifiants : « [n:…] » pour un module, « - … [t:…] » pour une tâche, et le bloc « À ranger » avec les tâches sans module.
2. Range **toutes** les tâches de « À ranger » : crée les modules utiles (trois ou quatre mots, clairs, pas plus de 8 modules à la racine), mets chaque tâche sous le bon module (ou sous-module), regroupe les tâches voisines. Donne un nom clair au projet (première ligne) sauf si la carte dit que la personne l'a déjà nommé. Ne déplace pas les tâches que la personne a placées à la main.
3. Écris le résultat **en une seule fois** avec `kitrys_carte`, `action: "ecrire"`, `texte` = la carte entière réécrite (2 espaces par niveau ; garde les identifiants « [n:…] » et « [t:…] » tels quels, même pour un projet de plus de cent tâches). Si une instruction de la personne est listée, ajoute son `instructionId`.
4. Si le serveur répond par une erreur de texte, corrige la ligne indiquée et réécris la carte entière.
5. Termine par une phrase simple : combien de tâches rangées, dans quels modules. Le premier rangement est d'abord proposé à la personne, qui le valide dans Kitrys.
