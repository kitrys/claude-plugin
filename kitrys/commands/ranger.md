---
description: Ranger les tâches du projet Kitrys de ce dossier dans des modules (sans écrire de code)
---

La personne veut que tu ranges le projet Kitrys de ce dossier. Ne modifie aucun fichier du dépôt et n'écris pas de code.

1. Appelle l'outil MCP `kitrys_carte` avec `action: "lire"`. Tu obtiens par défaut une **vue courte** (les modules avec leur nombre de tâches, et seulement les tâches de « À ranger » arrivées depuis le dernier rangement ; les lignes « · » sont des repères) ; ajoute `complet: true` pour la carte entière. Tu obtiens la carte en texte avec les identifiants : « [n:…] » pour un module, « - … [t:…] » pour une tâche, et le bloc « À ranger » avec les tâches sans module.
2. Range **toutes** les tâches de « À ranger » : crée les modules utiles (trois ou quatre mots, clairs, pas plus de 8 modules à la racine), mets chaque tâche sous le bon module (ou sous-module), regroupe les tâches voisines. Donne un nom clair au projet (première ligne) sauf si la carte dit que la personne l'a déjà nommé. Ne déplace pas les tâches que la personne a placées à la main.
2 bis. **Découpe tout module de plus de 8 tâches** (lignes marquées « · à découper (N tâches) » dans la vue courte) en sous-modules nommés. Deux niveaux de modules au plus : un module de racine peut avoir des sous-modules ; un sous-module trop chargé se découpe en remontant ses groupes au même niveau que lui, sous le module de racine.
2 ter. **Donne un titre court** (60 signes au plus, un résumé clair de la tâche) à chaque tâche « Demande : … » en réécrivant sa ligne « - titre court [t:…] » : le serveur le prend pour titre et garde la demande d'origine à part (elle reste visible dans Kitrys). Garde l'identifiant tel quel.
3. Écris le résultat **en une seule fois** avec `kitrys_carte`, `action: "ecrire"`, `texte` = **seulement ce qui bouge** : les modules (nouveaux ou existants, avec leur « [n:…] ») et les tâches rangées (« - … [t:…] »). L'écriture partielle est acceptée : ce que tu n'écris pas n'est ni supprimé ni déplacé. 2 espaces par niveau ; garde les identifiants tels quels. Si une instruction de la personne est listée, ajoute son `instructionId`.
3 bis. Si une tâche porte plus de 8 étapes en vrac (lignes « · étape [s:…] » sous elle), regroupe-les : ajoute `groupes` à l'appel (`[{ tache: "t:…", titre: "nom court du groupe", etapes: ["s:…", …] }]`) ; chaque groupe devient une tâche nommée, rangée au même module, qui reçoit ses étapes. Rien n'est supprimé. Les lignes « · » ne se recopient pas dans `texte`.
4. Si le serveur répond par une erreur de texte, corrige la ligne indiquée et réécris la carte entière.
5. Termine par une phrase simple : combien de tâches rangées, dans quels modules. Le premier rangement est d'abord proposé à la personne, qui le valide dans Kitrys.
