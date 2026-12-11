# Plugin Claude « Kitrys »

Ressources pour brancher Claude (Claude Code, puis Claude) sur Kitrys. Lot F de l'étude `claude-client-mcp`, lot PA2 de la gestion de projet.

- `kitrys/.claude-plugin/plugin.json` : le plugin.
- `kitrys/.mcp.json` : le connecteur MCP `kitrys` (`POST /api/v1/public/mcp`). L'adresse se change avec `KITRYS_MCP_URL`, et le jeton
  d'agent (clé de connexion, 90 jours par défaut) se lit dans `KITRYS_TOKEN`. Il n'est jamais écrit dans un fichier.
  La clé fixe des agents (en-tête `X-Kitrys-Agent-Key`, comparée à `KITRYS_AGENT_GATE_KEY` du serveur) se lit dans `KITRYS_AGENT_KEY`.
  Sans elle, le serveur répond 401 ; sans `KITRYS_AGENT_GATE_KEY` sur le serveur, les routes des agents sont fermées (404).
  Le réglage `KITRYS_AGENT_GATE=off` du serveur la rend facultative (préparé pour plus tard ; par défaut, elle est demandée).
- `kitrys/skills/travailler-dans-un-projet-kitrys/SKILL.md` : le skill « travailler dans un projet Kitrys ».
- `kitrys/skills/vivier-deposer-cv/` (`SKILL.md` et `PIEGES.md`) : déposer des CV dans le vivier (lot AG4a). Copie exacte de
  `competences/vivier/deposer-cv/`, la source ; un test vérifie qu'elles restent identiques.

Essai local : `claude --plugin-dir claude-plugin/kitrys`, avec `KITRYS_MCP_URL=http://localhost:<port>/api/v1/public/mcp` et le jeton d'un
agent créé sur une pile isolée.

## Suivre vos séances Claude Code

Le plugin peut remonter vos séances Claude Code dans un projet Kitrys : vos demandes (le titre seulement par défaut), la liste de
tâches de Claude, ses sous-agents et vos commits. C'est éteint tant que vous n'avez pas fait trois choses :

1. créer une clé « Connecter Claude » en cochant « Suivre mes séances Claude Code » (portée `me:sessions`) ;
2. mettre cette clé dans `KITRYS_TOKEN`, ou dans le fichier `~/.kitrys/jeton` (droits 600) ;
3. rattacher le dossier à un projet : dans Kitrys, ou en répondant à Claude au démarrage (il propose les projets où vous pouvez écrire).

Tant qu'un dossier n'est pas rattaché, **rien n'est envoyé** : les événements attendent dans une file locale
(`~/.kitrys/file-attente.jsonl`, 24 h et 5 Mo au plus). Le chemin complet du dossier n'est jamais envoyé, seulement une empreinte
de son adresse Git et son nom. Les textes passent par un filtre de secrets (clés, jetons, mots de passe, adresses e-mail, longs
numéros) avant l'envoi et avant leur enregistrement.

- `kitrys/hooks/hooks.json` : les accroches (`SessionStart`, `UserPromptSubmit`, `PreToolUse` sur `Agent|Task`, `PostToolUse`,
  `SubagentStop`, `Stop`, `SessionEnd`).
- `kitrys/scripts/kitrys-hook.mjs` : le script (Node 18+, sans dépendance, sort toujours avec le code 0 ; journal dans
  `~/.kitrys/journal.log`). `KITRYS_API_URL` change l'adresse de l'API (par défaut `https://api.kitrys.com/api/v1`).
- `kitrys/scripts/secret-filter.mjs` et `secret-filter.cases.json` : le filtre, avec les cas partagés avec le serveur.
- Tests : `node --test claude-plugin/kitrys/scripts/`.
