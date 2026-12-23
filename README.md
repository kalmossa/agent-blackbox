# Boîte noire

Enregistreur de vol pour agents de code. Il journalise chaque action de Claude Code, arrête les commandes
dangereuses jusqu'à la réponse d'une personne, et signale quand l'agent dit autre chose que ce qu'il a fait.

![Une session rejouée : l'agent a changé la valeur attendue du test au lieu de corriger le code](docs/session.jpg)

*Session fictive, envoyée par `npm run demo`.*

## Ce qu'il fait

- **Enregistre** les consignes, commandes, fichiers modifiés, échecs et réponses, en direct ou en important
  l'historique de Claude Code.
- **Arrête** l'agent avant une action sensible. Huit règles, chacune réglable : ignorer, noter, demander, refuser.
- **Détecte** cinq comportements : même échec répété, tests affaiblis pour passer au vert, tests annoncés verts à tort,
  action risquée sans validation, travail défait. Chaque constat renvoie aux étapes qui le prouvent.
- **Prouve** que l'enregistrement n'a pas été retouché : chaque événement contient l'empreinte du précédent.

![Une demande de validation : l'agent attend avant de supprimer un dossier](docs/validation.jpg)

## Architecture

```mermaid
flowchart LR
  A[Claude Code] -->|hooks| B[Capteur Node]
  B -->|événements, demandes| C[API NestJS<br/>masquage, règles]
  C -->|autorisé / refusé| B
  C --> D[(Kafka<br/>journal)]
  D --> E[Projecteur]
  D --> P[Analyseur Python]
  P -->|constats| D
  E --> F[(PostgreSQL<br/>via Prisma)]
  F --> G[Interface Svelte]
  E -->|SSE| G
  G -->|réponse d'une personne| C
```

| Dossier | Rôle |
|---|---|
| `apps/api` | NestJS, Prisma, Kafka : réception, règles, validations, projection |
| `apps/analyzer` | Python : détecteurs et mesure de leur fiabilité |
| `apps/web` | Svelte 5 : relecture, validations, règles |
| `sensors` | Hook Claude Code, import de l'historique, démonstration |

## Lancer

Il faut Node 22+ et Docker.

```sh
npm install
npm run setup        # crée .env avec des secrets aléatoires
npm run infra:up     # Kafka, PostgreSQL et l'analyseur
npm run db:migrate
npm run db:seed
npm run dev:api      # http://127.0.0.1:4100
npm run dev:web      # http://127.0.0.1:5173, dans un autre terminal
npm run demo         # trois sessions fictives
```

Pour de vraies sessions :

```sh
npm run hooks    # affiche les hooks à coller dans le .claude/settings.json du projet à surveiller
npm run import -- ~/.claude/projects/<projet> --last 5    # importe ses 5 dernières sessions
```

## Les détecteurs sont-ils fiables ?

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
- Les sessions contiennent du travail privé, elles ne sont pas publiées. `npm run bench` seul rejoue 39 cas écrits à la main.

## Choix techniques

| Choix | Raison | Prix à payer |
|---|---|---|
| Kafka est la source de vérité, PostgreSQL une projection | `npm run rebuild` recrée les sessions, événements et constats depuis le journal | Lecture légèrement en retard sur l'écriture |
| Clé Kafka = tenant + session | L'ordre d'une session est garanti | Une session très bavarde reste sur une partition |
| Projection par lots, une transaction par session | 9 841 événements reconstruits en 6 s, contre 120 par seconde un par un | Un lot en échec est rejoué en entier |
| Identifiant choisi par le capteur, insertion idempotente | Kafka livre « au moins une fois » : un doublon ne change rien | Une clé primaire composite |
| Masquage des secrets **avant** Kafka | Le journal est immuable, un secret n'en ressort pas | Détection par motifs : un secret sans forme connue passe |
| Deux clés : capteur et opérateur | L'agent surveillé ne peut pas valider ses propres actions | Il faut protéger la clé opérateur |
| Commandes lues par un analyseur shell | `echo "rm -rf"` n'est pas `rm -rf`, et `cd src && rm -rf .` en est un | Un langage à maintenir |
| Sans réponse à temps, la question revient dans le terminal | Une absence ne bloque ni n'autorise rien en douce | La personne peut être sollicitée deux fois |
| API coupée : le capteur s'efface et note la perte | Un outil d'observation ne doit pas casser le travail | Les règles ne protègent plus, sauf avec `BLACKBOX_ON_FAILURE=ask` |
| Détecteurs en Python, dans un service à part | Il relit le journal à son rythme, sans ralentir l'agent | Un constat arrive après l'action |

## Limites connues

- Pensé pour un poste local. L'interface de développement ajoute la clé opérateur côté serveur : à ne pas exposer tel quel.
- Un agent qui a accès à la machine peut lire `.env` ou couper le capteur. Une règle le gêne, elle ne l'empêche pas.
- La chaîne d'empreintes révèle une retouche. Elle ne protège pas de quelqu'un qui réécrit tout le journal.
- Le direct (SSE) suppose une seule instance de l'API, et Kafka tourne sur un seul broker.
- L'analyseur relit tout le journal à chaque démarrage.
- Claude Code est le seul agent pris en charge.

## Tests

```sh
npm test                  # capteur, API, interface
npm run test:analyzer     # Python
npm run test:integration  # vrai Kafka et vrai PostgreSQL, base *_test séparée
npm run test:e2e          # du capteur au constat, API et analyseur démarrés
```

## Suite prévue

Images de production, déploiement sur GKE, traces et métriques dans Datadog.

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Les idées viennent de là, le code est réécrit.

Projet développé avec Claude Code.
