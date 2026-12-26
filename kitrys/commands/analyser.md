---
description: Analyser un projet existant et remplir dans Kitrys ses fonctionnalités, déjà faites ou en attente (sans modifier de fichier)
---

La personne veut voir dans Kitrys ce que son produit sait déjà faire (commande /kitrys:analyser). Ne modifie aucun fichier du dépôt. Ne lis jamais `.env`, clés, mots de passe ni données de personnes.

1. Lis d'abord `kitrys_carte` (`action: "lire"`, `complet: true`), puis le README, les routes, menus, écrans, schéma de données et tests ; ensuite seulement ce qui manque.
2. Domaines (12 au plus) nommés comme un utilisateur les voit ; fonctionnalités (15 au plus par domaine) = ce qu'on peut faire.
   Bon : « Payer en ligne ». Mauvais : « PaymentService », « Refactor du module paiement », « Corriger le bouton Payer ».
3. `[existante]` après le titre : seulement ce qui marche dans le code. L'inachevé n'a pas cette marque (il apparaît en attente). En cas de doute, dis-le à la personne, n'invente rien.
4. 2 à 5 exigences par fonctionnalité (6 au plus), dont les non fonctionnelles utiles. Relie-les aux tests existants.
5. Écris **un domaine à la fois** avec `kitrys_carte`, `action: "ecrire"` ; tout arrive en proposition que la personne accepte dans Kitrys :

```
Nom du projet
  Paiement
    ~ Régler ses achats sans se déplacer.
    Payer en ligne [existante]
      ~ Le client paie son panier par carte.
      ✓ Le paiement est confirmé par un reçu
      ✓ (sécurité) Aucun numéro de carte n'est enregistré
        + Rien dans les journaux
```

6. Tests : lance-les seulement si la personne est d'accord et s'ils ne touchent aucun service réel. Après son acceptation de la structure, lis la carte complète et note avec `action: "tests"` les résultats obtenus (`exigence: "…"`, `ok`, `preuve`). Sinon, laisse « non testé ».
7. Termine en deux phrases simples : ce que le produit sait faire, ce qui reste en attente, et ce dont tu n'es pas sûr.
