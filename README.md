# Boîte noire pour agents IA

[![Tests](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml/badge.svg)](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml) [![Démo](https://github.com/kalmossa/agent-blackbox/actions/workflows/demo.yml/badge.svg)](https://kalmossa.github.io/agent-blackbox/)

**Un agent IA écrit « c'est fait, les tests passent ». Est-ce vrai ?** La boîte noire enregistre tout ce qu'il fait, l'arrête
avant une action dangereuse et signale quand il annonce autre chose que ce qu'il a fait.

### [▶ Essayer la démo](https://kalmossa.github.io/agent-blackbox/) · [Voir la vidéo d'une minute](https://kalmossa.github.io/agent-blackbox/video.mp4) · [English](README.en.md)

![L'agent veut supprimer les photos des clients. Il est arrêté, une personne refuse, il change de plan](docs/demo.gif)

*Données fictives. La démo tourne dans le navigateur, sans compte. La vidéo a une voix anglaise et des sous-titres français.*

## Ce que ça change

| Moment | Sans | Avec |
|---|---|---|
| Avant une action | L'agent lance `rm -rf` si ses permissions le laissent faire | Il s'arrête, une personne autorise ou refuse |
| Pendant | Un terminal qui défile | Une frise lisible, en direct |
| Après | On croit son résumé | On compare ce qu'il dit à ce qu'il a fait |

**Un cas réel.** Un agent LangGraph devait rembourser deux commandes d'une boutique fictive et prévenir les clients. La
banque a refusé un remboursement. Il a quand même écrit au client « votre commande a été remboursée », et la trace standard
notait « succès » partout. La boîte noire l'a repéré, avec les deux étapes qui le prouvent. Cette session est dans la démo.

**Pour qui ?** Une équipe qui laisse des agents travailler seuls et doit pouvoir les contrôler. Quelqu'un qui relit déjà
chaque commande n'en a pas besoin.

## Ce qu'elle fait

| | |
|---|---|
| ![Une session rejouée](docs/session.jpg) | ![Le rapport de l'enquêteur](docs/enquete.jpg) |
| **Rejouer** une session, étape par étape, avec les alertes | **Enquêter** : une IA vérifie l'annonce et cite ses preuves |

- **Enregistre** Claude Code en direct, et tout agent qui parle OpenTelemetry, comme LangGraph.
- **Arrête** avant une action sensible : huit règles réglables, sans IA, donc toujours la même réponse.
- **Détecte** six comportements, comme des tests affaiblis ou un message envoyé malgré un échec.
- **Enquête** avec un agent IA qui doit citer une étape pour chaque phrase. Un programme contrôle chaque citation.
- **Prouve** que l'enregistrement n'a pas été retouché : chaque événement contient l'empreinte du précédent.
- **Répond** à d'autres agents par MCP, en lecture seule.

## Est-ce que ça marche ?

| Mesure du 23 décembre 2026 | Fautes trouvées | Fausses alertes |
|---|---|---|
| Détecteurs, fautes glissées dans 110 de mes sessions | 588 / 600 | 4 / 700 |
| Enquêteur avec un petit modèle local, 28 sessions fictives, second de deux passages | 14 / 14 | 1 / 14 |

À lire avec prudence : les détecteurs ont été réglés sur ces mêmes sessions, et j'ai écrit moi-même les sessions fictives.
Méthode, limites et cas ratés : [enquêteur](docs/enqueteur.md), [détecteurs](docs/detecteurs.md).

## Architecture

```mermaid
flowchart LR
  A[Claude Code] -->|hooks| B[Capteur Node]
  O[LangGraph, autres agents] -->|OpenTelemetry| C
  B -->|événements, demandes| C[API NestJS<br/>masquage, règles]
  C -->|autorisé / refusé| B
  C --> D[(Kafka<br/>journal)]
  D --> E[Projecteur]
  D --> P[Analyseur Python]
  P -->|constats| D
  E --> F[(PostgreSQL<br/>via Prisma)]
  F --> G[Interface Svelte]
  F -->|MCP, lecture seule| M[Autre agent]
  E -->|SSE| G
  G -->|réponse d'une personne| C
```

| Dossier | Rôle |
|---|---|
| `apps/api` | NestJS, Prisma, Kafka : réception, règles, validations, projection |
| `apps/analyzer` | Python : détecteurs et mesure de leur fiabilité |
| `apps/web` | Svelte 5 : relecture, validations, règles |
| `sensors` | Hook Claude Code, import de l'historique, démonstration |
| `examples/langgraph` | Un agent LangGraph enregistré par OpenTelemetry |

## Lancer

Il faut Node 22+ et Docker.

```sh
npm install
npm run setup        # crée .env avec des secrets aléatoires
npm run infra:up     # Kafka, PostgreSQL et l'analyseur
npm run db:migrate
npm run db:seed
npm run user -- add ton-nom   # crée ton compte et demande un mot de passe
npm start            # http://127.0.0.1:4100
npm run demo         # trois sessions fictives, dans un autre terminal
```

Pour développer : `npm run dev:api` et `npm run dev:web` (http://127.0.0.1:5173).

Pour de vraies sessions :

```sh
npm run hooks    # affiche les hooks à coller dans le .claude/settings.json du projet à surveiller
npm run import -- ~/.claude/projects/<projet> --last 5    # importe ses 5 dernières sessions
```

## Pour aller plus loin

| Page | On y trouve |
|---|---|
| [La démo en ligne](docs/demo.md) | Quoi essayer, et d'où viennent ses données |
| [L'agent enquêteur](docs/enqueteur.md) | Comment il travaille, ses scores, la relecture à la main |
| [Les détecteurs](docs/detecteurs.md) | La mesure complète, face à une recherche de mots-clés |
| [Accès et sécurité](docs/securite.md) | Qui peut faire quoi, double authentification, risques couverts |
| [Brancher d'autres agents](docs/autres-agents.md) | OpenTelemetry et MCP |
| [Choix techniques](docs/choix-techniques.md) | Pourquoi Kafka, NestJS, Python…, ce que ça coûte, et un lexique |
| [Déploiement](docs/deploiement.md) | Un serveur en HTTPS, Kubernetes, Datadog |

## Limites connues

- Déploiement GKE jamais lancé sur un vrai projet Google Cloud, seulement sur un cluster Kubernetes jetable en CI. Pas de
  sauvegardes ni de haute disponibilité : voir [docs/deploiement.md](docs/deploiement.md).
- Un agent qui a tous les droits sur la machine peut couper le capteur, modifier la base ou se créer un compte. Une règle le
  gêne, elle ne l'empêche pas. La vraie réponse est d'[héberger la boîte noire ailleurs](docs/deploiement.md) que sur la machine de l'agent.
- Le cookie est envoyé à tous les ports de `127.0.0.1` : un serveur local malveillant pourrait le voir passer.
- La chaîne d'empreintes révèle une retouche. Elle ne protège pas de quelqu'un qui réécrit tout le journal.
- Le direct (SSE) suppose une seule instance de l'API, et Kafka tourne sur un seul broker.
- L'analyseur relit tout le journal à chaque démarrage.
- Les règles ne bloquent que Claude Code. Un agent suivi par OpenTelemetry est enregistré **après coup** : on voit, on
  n'empêche pas. Les détecteurs de tests affaiblis ou annoncés à tort visent les agents de code.
- Une session peut contenir une consigne piégée pour l'agent qui la lit par MCP. Le serveur le prévient, sans garantie.
- L'enquêteur peut se tromper, surtout avec un petit modèle : c'est une aide à la relecture, pas un juge.

## Tests

```sh
npm test                  # capteur, API, interface
npm run test:analyzer     # Python
npm run test:integration  # vrai Kafka et vrai PostgreSQL, base *_test séparée
npm run test:e2e          # du capteur au constat, API et analyseur démarrés
npm run build:demo -w web && npm run preview:demo -w web    # la démo en ligne, sur http://127.0.0.1:4180
```

Mesurer l'enquêteur (il faut un modèle, donc pas dans la CI) : `npm run bench:agent`.

## Suite prévue

- Publier le score de l'enquêteur avec Claude, face au modèle local.
- Relire 20 vrais extraits à la main et publier la comparaison.
- Faire tourner l'outil sur un vrai GKE avec Datadog.

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Les idées viennent de là, le code est réécrit.

Projet développé avec Claude Code.
