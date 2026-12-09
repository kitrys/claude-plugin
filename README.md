# Plugin Kitrys pour Claude

Suivez vos séances Claude Code dans **Projets Claude** sur [kitrys.com](https://kitrys.com) : vos demandes deviennent des tâches,
les étapes de Claude des sous-tâches (kanban, Gantt, graphe). Répondez aux questions de Claude, donnez-lui une consigne ou confiez-lui
une tâche du backlog depuis Kitrys.

## Installer

1. Ajoutez ce dépôt comme catalogue de plugins :
   - app Claude (page Plugins → bouton *Add* → *Add marketplace*) : `kitrys/claude-plugin`
   - ou dans Claude Code : `/plugin marketplace add kitrys/claude-plugin`
2. Installez le plugin **kitrys** (`/plugin install kitrys@kitrys`).
3. Dans Claude Code, depuis votre dossier, tapez **`/kitrys:connecter`** : une page Kitrys s'ouvre, vérifiez le code et cliquez
   sur **Autoriser**. C'est tout : aucune clé à copier, et le dossier se rattache seul à son projet.

Les textes passent par un filtre de secrets avant l'envoi, et vous choisissez le niveau de texte gardé (titre seulement par défaut).
Facultatif : pour voir la part de votre tranche de 5 h utilisée par chaque tâche, mettez dans les réglages de Claude Code
`"statusLine": { "type": "command", "command": "node ~/.kitrys/statusline.mjs" }`.

## English

Track your Claude Code sessions in **Claude Projects** on kitrys.com. Add this repository as a plugin marketplace
(`/plugin marketplace add kitrys/claude-plugin`), install `kitrys@kitrys`, then type `/kitrys:connecter` in Claude Code and click Authorize on the Kitrys page that opens. No key to copy.
