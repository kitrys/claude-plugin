# Plugin Kitrys pour Claude

Suivez vos séances Claude Code dans **Projets Claude** sur [kitrys.com](https://kitrys.com) : vos demandes deviennent des tâches,
les étapes de Claude des sous-tâches (kanban, Gantt, graphe). Répondez aux questions de Claude, donnez-lui une consigne ou confiez-lui
une tâche du backlog depuis Kitrys.

## Installer

1. Sur kitrys.com, ouvrez **Projets Claude** et cliquez sur **Créer ma clé** ; copiez-la.
2. Ajoutez ce dépôt comme catalogue de plugins :
   - app Claude (Réglages → Plugins → Add → *Add from a repository*) : `kitrys/claude-plugin`
   - ou dans Claude Code : `/plugin marketplace add kitrys/claude-plugin`
3. Installez le plugin **kitrys** (`/plugin install kitrys@kitrys`) et collez votre clé quand elle est demandée.
4. Relancez Claude Code, ouvrez votre dossier, puis rattachez-le à un projet dans Kitrys.

Rien n'est envoyé tant qu'un dossier n'est pas rattaché. Les textes passent par un filtre de secrets avant l'envoi, et vous choisissez
le niveau de texte gardé (titre seulement par défaut).

## English

Track your Claude Code sessions in **Claude Projects** on kitrys.com. Add this repository as a plugin marketplace
(`/plugin marketplace add kitrys/claude-plugin`), install `kitrys@kitrys`, and paste the key created in Kitrys.
