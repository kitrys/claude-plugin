---
name: repartir-entre-ias
description: Confier un lot de code, de tests, une recherche large ou une revue à une autre IA installée sur l'ordinateur (Codex), selon la méthode et les pourcentages choisis dans Kitrys, puis dire qui a fait quoi.
---

# Répartir le travail entre les IA

À suivre seulement quand le contexte de séance contient « [Kitrys · équipe d’IA] ». Sinon, ne rien confier : Claude fait tout.
La commande est donnée dans ce contexte : `node "<plugin>/scripts/kitrys-ia.mjs" <commande>`.

## Quand confier, quand garder

- **Confier** : un lot de code de plus d'une trentaine de lignes, des tests à écrire, une recherche large dans le code, une seconde revue.
- **Garder** : une petite retouche, le plan, la revue finale des points sensibles (droits, argent, données personnelles, sécurité), la fusion,
  le déploiement, la production, tout ce qui passe par le navigateur ou des connecteurs.
- Si la personne a choisi un modèle pour la tâche (« [Kitrys] Fais cette tâche avec… »), ce choix l'emporte.

## Confier un lot

1. Écrivez un **plan court et autonome** dans un fichier : Codex ne voit ni la conversation, ni la mémoire, ni les consignes du projet.
   Jamais de secret, jamais de données réelles de personnes.
2. Le travail se fait dans un **dossier de travail dédié** (`git worktree add`), sur une branche qui n'est pas main, sans modification en cours.
   Une recherche ou une revue (`--genre recherche|revue`) est en lecture seule et se lance partout.
3. Lancez en arrière-plan : `confier <dossier> <plan.md> --lot "L2" --niveau simple|normal|difficile --genre code|tests|recherche|revue --sid <séance>`
   (avec `--tache <id>` pour passer la tâche Kitrys « en cours »). La commande choisit l'IA ; si elle répond « À faire par Claude : sous-agent `model: …` »,
   faites le lot avec ce sous-agent.
4. Reprise : `suite <dossier> "corrections"` (deux reprises au plus).

## Plusieurs comptes

Codex travaille avec le compte ChatGPT choisi pour le projet dans Kitrys, sinon avec le compte par défaut. Forfait épuisé : ne changez **jamais**
de compte vous-même (ni variable `CODEX_HOME` ou `CLAUDE_CONFIG_DIR`) ; Claude fait le lot ou la tâche attend. Voir les comptes : `/kitrys:comptes`.

## Les trois méthodes

- **Rapide** : des lots indépendants en parallèle, un dossier de travail chacun (3 lots Codex à la fois au plus).
- **Équilibrée** : l'IA la plus en retard sur son pourcentage ; un lot Codex à la fois.
- **Économe** : un seul lot à la fois, au niveau le plus bas qui suffit ; ne relisez pas tout le diff, seulement les « À relire ».

## Après le travail

- Lisez le rapport et le verdict (`VERDICT : CONFORME` ou `À CORRIGER`). « NON VÉRIFIÉ » : relisez vous-même, selon le risque.
- Relancez les tests ciblés, puis **c'est Claude qui commite**. Codex ne fait jamais de commit, de push ni d'installation.
- Forfait épuisé (code 4) : continuez avec un sous-agent Sonnet sans vous arrêter.
- Un lot fait par Claude hors `confier` se note : `fait --ia claude --niveau N`.
- **Dites à la personne quelle IA a fait quoi.** Sur une tâche Kitrys, `kitrys_tache` `avancer` avec `par` : `{ ia: "codex", modele: "…" }`.
