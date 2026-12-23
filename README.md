# Boîte noire

**Garde la trace de tout ce que fait un agent IA qui code, l'arrête avant une action dangereuse, et signale quand il
annonce autre chose que ce qu'il a fait.**

Fonctionne avec Claude Code. Le nom vient de la boîte noire d'un avion : on l'ouvre pour savoir ce qui s'est vraiment passé.

![Une session rejouée : l'agent a changé la valeur attendue du test au lieu de corriger le code](docs/session.jpg)

*Session fictive, envoyée par `npm run demo`.*

## En 30 secondes

Un agent de code (Claude Code, par exemple) lance des commandes et modifie des fichiers tout seul, parfois pendant des
heures. À la fin, il écrit « c'est fait, les tests passent ». **Est-ce vrai ? Qu'a-t-il touché ? Aurait-il dû demander ?**

La boîte noire répond à ces trois questions, comme celle d'un avion :

| Moment | Sans | Avec |
|---|---|---|
| Avant une action | L'agent lance `rm -rf` si ses permissions le laissent faire | Il s'arrête, une personne autorise ou refuse |
| Pendant | Un terminal qui défile | Une frise lisible, en direct |
| Après | On croit son résumé | On compare ce qu'il dit à ce qu'il a fait |

**Un cas réel :** sur une de mes sessions, l'agent annonçait « les tests sont passés » alors que 9 tests avaient échoué
juste avant. L'outil l'a signalé, avec un lien vers la preuve.

**Pour qui ?** Une équipe qui laisse des agents travailler et doit pouvoir contrôler, expliquer et retrouver ce qui s'est
passé. **Pour qui ça ne sert pas ?** Quelqu'un qui relit déjà chaque commande une par une.

## Où est l'agent, au juste ?

L'agent IA, c'est **Claude Code** : il lit une demande, choisit des outils (terminal, fichiers), agit, regarde le résultat
et recommence jusqu'à avoir fini. La boîte noire **n'est pas un agent** : elle le surveille. Ses règles et ses détecteurs
sont du code ordinaire, sans IA. C'est voulu : un contrôle doit donner la même réponse à chaque fois, et on doit pouvoir
expliquer pourquoi il a bloqué.

## Un exemple, étape par étape

1. L'agent veut lancer `rm -rf src/ancien`. Avant l'exécution, Claude Code appelle le **capteur**, un petit script.
2. Le capteur envoie la demande à l'**API**, qui masque les secrets et l'écrit dans le **journal** (Kafka).
3. Les **règles** reconnaissent une suppression récursive : l'agent est mis en attente, 55 secondes au plus.
4. L'**interface** affiche la demande. Une personne connectée clique sur « Refuser ».
5. L'agent reçoit le refus et ne lance pas la commande. La décision et son auteur sont inscrits au journal.
6. En parallèle, l'**analyseur** Python relit le journal et cherche les comportements suspects.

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

## Qui peut y accéder ?

Il n'y a pas de site public : par défaut, l'outil tourne sur ta machine et n'écoute que sur `127.0.0.1`. Tu peux aussi
[l'installer sur un serveur](docs/deploiement.md), en HTTPS. Et il faut se connecter,
car d'autres programmes tournent sur cette machine, à commencer par l'agent surveillé.

| Identité | Écrire des événements | Lire | Répondre à l'agent, changer les règles |
|---|---|---|---|
| Capteur (clé d'API) | oui | non | non |
| Lecteur (compte) | non | oui | non |
| Opérateur (compte) | non | oui | oui |

Pas d'inscription en ligne : un compte se crée en ligne de commande, sur la machine.

| Risque | Protection |
|---|---|
| L'agent valide sa propre demande | La clé du capteur ne permet ni de lire ni de répondre |
| Mot de passe volé | Double authentification : code à 6 chiffres, valable une seule fois, et codes de secours |
| Base de données volée | Secrets de double authentification chiffrés, mots de passe hachés avec scrypt et un sel, jetons et clés stockés sous forme d'empreinte |
| Mots de passe essayés en série | 5 essais par compte et 30 par adresse, toutes les 5 minutes |
| Deviner quels comptes existent | Même réponse et même calcul pour un compte inconnu |
| Un autre site agit à ta place (CSRF) | Cookie `SameSite=Strict` et contrôle de l'origine, port compris |
| Script glissé dans une session (XSS) | Politique de contenu stricte, cookie illisible par les scripts |
| Connexion oubliée ouverte | Expire après 12 h, vérifiée à chaque requête, flux en direct compris |
| Secret dans une commande | Masqué avant l'écriture |
| « Qui a autorisé ça ? » | Page **Accès** : connexions, échecs, réponses, règles changées |

Ces accès sont testés sur la vraie API (`apps/api/test/integration`).

La double authentification s'active dans la page **Compte**. Sur un serveur, elle est obligatoire pour répondre aux agents.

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

## Pourquoi ces technologies ?

- **Kafka** : un journal où l'on ajoute sans jamais modifier. Plusieurs programmes le lisent chacun à leur rythme.
- **PostgreSQL et Prisma** : Kafka se lit dans l'ordre, pas par recherche. La base sert à afficher vite.
- **NestJS** : une API découpée en modules, avec un seul endroit qui contrôle les accès.
- **Svelte** : une interface légère qui se met à jour en direct.
- **Kubernetes (GKE)** : décrit les services, les redémarre s'ils tombent et limite qui parle à qui.
- **Datadog** : montre les lenteurs et les erreurs une fois l'outil déployé.
- **Python** : l'analyse et la mesure, séparées de l'API pour ne jamais ralentir l'agent.

Pour un seul utilisateur, Kafka est surdimensionné : PostgreSQL suffirait. Il est là parce que le projet vise le cas de
plusieurs agents et plusieurs lecteurs, et pour pratiquer cette architecture.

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
| Clé pour le capteur, compte pour la personne | L'agent surveillé ne peut pas valider avec ce qu'il trouve dans `.env` | Il faut se connecter |
| Commandes lues par un analyseur shell | `echo "rm -rf"` n'est pas `rm -rf`, et `cd src && rm -rf .` en est un | Un langage à maintenir |
| Sans réponse à temps, la question revient dans le terminal | Une absence ne bloque ni n'autorise rien en douce | La personne peut être sollicitée deux fois |
| API coupée : le capteur s'efface et note la perte | Un outil d'observation ne doit pas casser le travail | Les règles ne protègent plus, sauf avec `BLACKBOX_ON_FAILURE=ask` |
| Détecteurs en Python, dans un service à part | Il relit le journal à son rythme, sans ralentir l'agent | Un constat arrive après l'action |

## Limites connues

- Déploiement GKE jamais lancé sur un vrai projet Google Cloud, seulement sur un cluster Kubernetes jetable en CI. Pas de
  sauvegardes ni de haute disponibilité : voir [docs/deploiement.md](docs/deploiement.md).
- Un agent qui a tous les droits sur la machine peut couper le capteur, modifier la base ou se créer un compte. Une règle le
  gêne, elle ne l'empêche pas. La vraie réponse est d'[héberger la boîte noire ailleurs](docs/deploiement.md) que sur la machine de l'agent.
- Le cookie est envoyé à tous les ports de `127.0.0.1` : un serveur local malveillant pourrait le voir passer.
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

## Lexique

- **Hook** : un script que Claude Code appelle à chaque étape.
- **Projection** : une copie du journal, rangée pour être lue vite, et qu'on peut recréer.
- **Empreinte** : un résumé chiffré d'un contenu. Si le contenu change, l'empreinte change.
- **Tenant** : un client ou une équipe, dont les données sont isolées des autres.
- **SSE** : une connexion gardée ouverte, par laquelle le serveur pousse les nouveautés.

## Suite prévue

Un agent enquêteur : il lirait une session avec des outils, répondrait à « que s'est-il passé ? » et devrait prouver chaque
phrase par une étape. Sa fiabilité serait mesurée avec le même banc d'essai.

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Les idées viennent de là, le code est réécrit.

Projet développé avec Claude Code.
