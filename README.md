# Boîte noire

Enregistreur de vol pour agents de code. Chaque action de Claude Code (consigne, commande, fichier
modifié, erreur) est journalisée dans Kafka, puis affichée en direct et rejouable étape par étape.

> **État : étape 1 sur 3.** L'enregistrement et la relecture fonctionnent. Le blocage avant action et le contrôle face à
> la spec sont l'étape 2 ; Datadog et GKE, l'étape 3.

```mermaid
flowchart LR
  A[Claude Code] -->|hooks| B[Capteur Node]
  B -->|HTTP + clé d'API| C[API NestJS<br/>validation, masquage]
  C --> D[(Kafka<br/>journal)]
  D --> E[Projecteur]
  E --> F[(PostgreSQL<br/>via Prisma)]
  E -->|SSE| G[Svelte]
  F --> G
  D -.->|illisible| H[(DLQ)]
```

## Lancer

Il faut Node 22+ et Docker.

```sh
npm install
npm run setup        # crée .env avec des secrets aléatoires
npm run infra:up     # Kafka + PostgreSQL
npm run db:migrate
npm run db:seed
npm run dev:api      # http://127.0.0.1:4100
npm run dev:web      # http://127.0.0.1:5173, dans un autre terminal
```

Pour surveiller un projet, colle la sortie de `node scripts/hook-settings.mjs` dans son
`.claude/settings.json`.

## Choix techniques

| Choix | Raison | Prix à payer |
|---|---|---|
| Kafka est la source de vérité, PostgreSQL une projection | `npm run rebuild` recrée toutes les tables depuis le journal | Lecture légèrement en retard sur l'écriture |
| Clé Kafka = tenant + session | L'ordre d'une session est garanti | Une session très bavarde reste sur une partition |
| Identifiant choisi par le capteur, insertion idempotente | Kafka livre « au moins une fois » : un doublon ne change rien | Une clé primaire composite |
| Masquage des secrets **avant** Kafka | Le journal est immuable, un secret n'en ressort pas | Détection par motifs : un secret sans forme connue passe |
| Le tenant vient de la clé d'API | Un client ne peut pas écrire chez un autre | Une lecture en base par requête |
| Le capteur n'interrompt jamais l'agent | Un outil d'observation ne doit pas casser le travail | Événement perdu si l'API est coupée, noté dans `.local/hook-losses.log` |

## Limites connues

- Le direct (SSE) suppose une seule instance de l'API.
- Un seul broker Kafka en local, donc pas de réplication.
- La table `Tenant` n'est pas dans le journal : `db:seed` la recrée.

## Tests

```sh
npm test                  # masquage, capteur
npm run test:integration  # vrai Kafka et vrai PostgreSQL, base *_test séparée
```

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Aucun code n'en est repris.
