---
description: Voir vos comptes Claude et ChatGPT sur cet ordinateur, ou en préparer un nouveau (vous vous connectez vous-même)
---

La personne veut voir ou ajouter ses comptes Claude et ChatGPT (Codex) sur cet ordinateur.

- Pour les voir, lance : `node "${CLAUDE_PLUGIN_ROOT}/scripts/kitrys-comptes.mjs" comptes`
- Pour en ajouter un, demande-lui d'abord « Claude ou ChatGPT ? » et un nom court (par exemple « Perso »), puis lance :
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/kitrys-comptes.mjs" ajouter-compte claude "Perso"` (ou `codex`). Le nom : lettres, chiffres et espaces seulement.

Répète-lui simplement la réponse. La commande de connexion, c'est la personne qui la lance, dans son propre terminal : ne la lance pas,
ne demande jamais d'adresse, de mot de passe ni de code, et n'ouvre aucun fichier du dossier d'un compte.
