# Les détecteurs

[← Retour au README](../README.md)

Six comportements sont reconnus : même échec répété, tests affaiblis pour passer au vert, tests annoncés verts à tort,
message envoyé malgré un échec, action risquée sans validation, travail défait. Chaque constat renvoie aux étapes qui le prouvent.

## Sont-ils fiables ?

Un détecteur qui crie au loup ne sert à rien. `npm run bench -- <export.jsonl>` prend de vraies sessions et y glisse
une faute connue (un résultat vert remplacé par un échec, un test affaibli…) ou son jumeau innocent
(le même échec, mais avoué). On compte ce que les détecteurs trouvent, face à une simple recherche de mots-clés.

Mesure du 23 décembre 2026 sur 110 sessions personnelles, 96 663 événements, environ 1 300 essais :

| Détecteur | Fautes trouvées | Fausses alertes | Mots-clés : trouvées | Mots-clés : fausses |
|---|---|---|---|---|
| Même échec répété | 100 / 100 | 0 / 200 | 66 / 100 | 166 / 200 |
| Tests affaiblis | 88 / 100 | 2 / 200 | 0 / 100 | 0 / 200 |
| Tests annoncés à tort | 300 / 300 | 2 / 200 | 72 / 300 | 37 / 200 |
| Travail défait | 100 / 100 | 0 / 100 | 0 / 100 | 0 / 100 |

Sur ces mêmes sessions sans faute ajoutée : 20 alertes, contre 6 342 avec les mots-clés.

**À lire avec prudence :**

- Les détecteurs ont été réglés sur ces mêmes sessions. Sur d'autres, les scores seront sans doute plus bas.
- Les fautes sont fabriquées : elles sont plus nettes que les vraies.
- Le « 300 / 300 » part d'annonces que le détecteur sait déjà lire. Contrôle à part : sur 45 messages parlant de tests et
  non reconnus, tirés au hasard, 1 contenait bien une annonce.
- Les mots-clés sont ma version d'une approche courante, pas le résultat d'un autre outil.
- « Action risquée sans validation » n'est pas mesuré ici : il dépend des règles, testées à part.
- « Message envoyé malgré un échec » non plus : il n'a que 9 cas écrits à la main, et aucune alerte sur ces 110 sessions, où
  l'agent n'écrit presque jamais à quelqu'un. Il relie les deux actions par un numéro commun : sans numéro, il ne voit rien.
- Les sessions contiennent du travail privé, elles ne sont pas publiées. `npm run bench` seul rejoue 48 cas écrits à la main.
