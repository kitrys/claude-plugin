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
- `kitrys/skills/recruter/` (`SKILL.md` et `RECHERCHES.md`) et `/kitrys:recruter` (version 0.29.0) : Kitrys Talents, outils `talents_…`
  (missions, candidats, messages validés par la personne, réponses). Distinct de `prospecter` (clients) et de `vivier-deposer-cv` (CV).
- `/kitrys:analyser` et `/kitrys:comptes` (version 0.30.0) : les fonctionnalités d'un projet existant dans Kitrys, et plusieurs comptes Claude ou
  ChatGPT, sur plusieurs ordinateurs (vous vous connectez toujours vous-même ; Kitrys ne reçoit ni adresse ni jeton)

Essai local : `claude --plugin-dir claude-plugin/kitrys`, avec `KITRYS_MCP_URL=http://localhost:<port>/api/v1/public/mcp` et le jeton d'un
agent créé sur une pile isolée.

## Suivre vos séances Claude Code

Le plugin peut remonter vos séances Claude Code dans un projet Kitrys : vos demandes (le titre seulement par défaut), la liste de
tâches de Claude, ses sous-agents et vos commits. C'est éteint tant que vous n'avez pas fait trois choses :

1. créer une clé « Connecter Claude » en cochant « Suivre mes séances Claude Code » (portée `me:sessions`) ;
2. mettre cette clé dans `KITRYS_TOKEN`, ou dans le fichier `~/.kitrys/jeton` (droits 600) ;
3. rattacher le dossier à un projet : dans Kitrys, ou en répondant à Claude au démarrage (il propose les projets où vous pouvez écrire).

Tant qu'un dossier n'est pas rattaché, **rien n'est envoyé** : les événements attendent dans une file locale
(`~/.kitrys/file-attente.jsonl`, 7 jours et 5 Mo au plus). Le chemin complet du dossier n'est jamais envoyé, seulement une empreinte
de son adresse Git et son nom. Les textes passent par un filtre de secrets (clés, jetons, mots de passe, adresses e-mail, longs
numéros) avant l'envoi et avant leur enregistrement.

- `kitrys/hooks/hooks.json` : les accroches (`SessionStart`, `UserPromptSubmit`, `PreToolUse` sur `Agent|Task`, `PostToolUse`,
  `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied`, `SubagentStop`, `Stop`, `StopFailure`, `SessionEnd`).
- `kitrys/scripts/kitrys-hook.mjs` : le script (Node 18+, sans dépendance, sort toujours avec le code 0 ; journal dans
  `~/.kitrys/journal.log`). `KITRYS_API_URL` change l'adresse de l'API (par défaut `https://api.kitrys.com/api/v1`).
- `kitrys/scripts/secret-filter.mjs` et `secret-filter.cases.json` : le filtre, avec les cas partagés avec le serveur.
- Tests : `node --test claude-plugin/kitrys/scripts/`.

## Ce que Claude attend, tâches, envoi sans perte (version 0.22.0)

Quand un serveur Kitrys récent est joint (`resolve` annonce `features: ['expects', 'wait', 'tasks']`, gardées dans `~/.kitrys/depots.json`),
le plugin dit à Kitrys ce que Claude attend réellement à la fin d'un tour. **Un ancien serveur reçoit exactement ce qu'il recevait avant**
(aucun champ ni type nouveau, interrogation des messages toutes les 3 à 15 s).

- **Fin de tour** : une question à la personne (au milieu du dernier paragraphe, suivie de choix, « Dites-moi si… », « À vous de… »,
  « J'attends votre accord », en français ou en anglais) est une attente de réponse ; les formules de politesse (« N'hésitez pas… »,
  « Let me know if you need anything else »), le code, les citations et les questions rhétoriques n'en sont pas. Sinon : travail en arrière-plan
  encore en cours, réveil prévu, ou « rien n'est attendu ». Un tour coupé par une erreur (`StopFailure`) devient « forfait épuisé » ou « erreur ».
  Le texte suit la règle du résumé : option « résumé » du dossier allumée, 300 signes et les choix ; éteinte, le niveau du dossier, sans choix.
- **Autorisations** (`PermissionRequest`) : le hook n'écrit jamais rien (il ne décide pas). Il note « autorisation à donner dans Claude » avec l'outil
  et une courte cible (pour Bash, le champ `description`, jamais la ligne de commande ; pour un fichier, son nom seulement), puis `PostToolUse`,
  `PostToolUseFailure` ou `PermissionDenied` le lèvent. Sans autorisation en attente, ces hooks sortent aussitôt.
- **Envoi sans perte** : un seul envoyeur à la fois (verrou à jeton, rafraîchi), qui reste tant que la file n'est pas vide (10 minutes au plus),
  respecte `Retry-After`, revérifie la file en rendant son verrou. Si le verrou de la file reste pris, l'événement va dans `~/.kitrys/recus/`
  puis est fusionné dans l'ordre (numéros toujours croissants). Un lot refusé est coupé en deux jusqu'à isoler l'événement fautif, gardé à part dans
  `~/.kitrys/refuses.jsonl` (1 Mo au plus). Les refus d'accès (401, 403) mettent l'envoi en pause une heure ; `/kitrys:connecter` la lève.
- **Attente de messages** : le serveur garde la demande ouverte 25 s et répond dès qu'un message arrive ; le plugin le confirme (`ack`) avant de
  réveiller Claude. Attente de 4 h au plus, espacée après 1 h.
- **Commits** : `git -C <dossier> commit` et `cd <dossier> && git commit` sont lus dans le bon dossier ; rien si ce n'est pas un dépôt ou si le
  dépôt n'est pas suivi.
- **Tâches** : l'outil `kitrys_tache` (créer, lister, avancer). Claude s'en sert quand la personne demande une tâche, ou en fin de tour pour noter un
  travail à suivre accepté ou ce que seule la personne peut faire (`pour: "personne"`) ; jamais pour recopier sa propre liste d'étapes. Une tâche
  ouverte du même titre n'est jamais doublée, et Claude ne valide jamais.

### Mise à jour du plugin

Au démarrage d'une séance, si Kitrys annonce une version plus récente, une ligne l'indique (au plus une fois par jour). **Rien n'est mis à jour sans
votre geste** : tapez `/kitrys:mettre-a-jour` (outil `kitrys_mettre_a_jour`), qui lance `claude plugin marketplace update kitrys` puis
`claude plugin update kitrys@kitrys`, puis `/reload-plugins` ou redémarrez Claude Code. Pour des mises à jour automatiques : `/plugin`, onglet
**Marketplaces**, choisir `kitrys`, activer la mise à jour automatique.

Pour les tests, `KITRYS_CLAUDE_BIN` remplace la commande `claude`, et `KITRYS_HOME` le dossier `~/.kitrys`.

## L'équipe d'IA

Le plugin peut faire travailler les autres IA déjà installées sur votre ordinateur (Codex d'abord), selon la méthode et les
pourcentages que vous choisissez dans la page « Brancher Claude » de Kitrys. **Rien n'est confié à une autre IA que Claude tant que
vous ne l'avez pas activé** : le code du lot part alors chez le fournisseur de cette IA.

- **Méthodes** : rapide (le plus vite, plusieurs lots en parallèle), équilibrée, économe (le moins de forfait possible).
- **Détection** : le plugin repère Codex (programme + connexion déjà faite) sans rien lancer et sans jamais lire votre fichier de connexion.
- **Sécurité** : Codex travaille seulement dans un dossier de travail dédié (jamais le dépôt principal ni `main`), ne lit ni `.env`, ni clés,
  ni `~/.ssh`, et ne reçoit aucune variable d'environnement contenant TOKEN, SECRET, PASSWORD ou API_KEY. Il ne fait ni commit ni push.
- **Relecture** : par une séance neuve en lecture seule, toujours ou seulement pour les lots sensibles (réglage Kitrys).
- **Suivi** : Kitrys montre quelle IA a fait chaque tâche. Le registre local est `~/.kitrys/ia.jsonl` (30 jours).
- **Commandes** : `node scripts/kitrys-ia.mjs etat | choisir | confier | suite | fait` (voir la compétence `repartir-entre-ias`).
