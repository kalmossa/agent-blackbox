# Boîte noire pour agents IA

[![Tests](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml/badge.svg)](https://github.com/kalmossa/agent-blackbox/actions/workflows/ci.yml) [![Démo](https://github.com/kalmossa/agent-blackbox/actions/workflows/demo.yml/badge.svg)](https://kalmossa.github.io/agent-blackbox/)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white) ![NestJS](https://img.shields.io/badge/NestJS-e0234e?logo=nestjs&logoColor=white) ![Svelte 5](https://img.shields.io/badge/Svelte%205-ff3e00?logo=svelte&logoColor=white) ![Python](https://img.shields.io/badge/Python-3776ab?logo=python&logoColor=white) ![Kafka](https://img.shields.io/badge/Kafka-231f20?logo=apachekafka&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white) ![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-425cc7?logo=opentelemetry&logoColor=white) ![Kubernetes](https://img.shields.io/badge/Kubernetes-326ce5?logo=kubernetes&logoColor=white) ![Datadog](https://img.shields.io/badge/Datadog-632ca6?logo=datadog&logoColor=white)

**Confie un travail à un agent IA sans le croire sur parole.** Il travaille sur une copie de ton projet. La boîte noire
enregistre tout, l'arrête avant une action dangereuse et vérifie ce qu'il annonce. À la fin, tu gardes, tu jettes ou tu fais
corriger.

### [▶ Essayer la démo](https://kalmossa.github.io/agent-blackbox/) · [Voir la vidéo d'une minute](https://kalmossa.github.io/agent-blackbox/video.mp4) · [English](README.en.md)

![L'agent veut supprimer les photos des clients. Il est arrêté, une personne refuse, il change de plan](docs/demo.gif)

*Données fictives. La démo tourne dans le navigateur, sans compte. La vidéo a une voix anglaise et des sous-titres français.*

## Sommaire

- **Découvrir** : [En 30 secondes](#en-30-secondes) · [Ce qu'elle fait](#ce-quelle-fait) · [Confier une mission](#confier-une-mission) · [Le projet en chiffres](#le-projet-en-chiffres) · [La démo en ligne](#la-démo-en-ligne) · [Que font exactement les agents](#que-font-exactement-les-agents-) · [Un exemple, étape par étape](#un-exemple-étape-par-étape)
- **Comprendre** : [Les huit règles](#les-huit-règles) · [Les sept détecteurs](#les-sept-détecteurs) · [Les détecteurs sont-ils fiables](#les-détecteurs-sont-ils-fiables-) · [L'agent enquêteur](#lagent-enquêteur) · [Architecture](#architecture) · [Pourquoi ces technologies](#pourquoi-ces-technologies-) · [Choix techniques](#choix-techniques)
- **Utiliser** : [Lancer](#lancer) · [Enregistrer un autre agent](#enregistrer-un-autre-agent-opentelemetry) · [Interroger la boîte noire (MCP)](#interroger-la-boîte-noire-depuis-un-autre-agent-mcp) · [L'API](#lapi) · [Qui peut y accéder](#qui-peut-y-accéder-) · [Déployer](#déployer)
- **Vérifier** : [Tests](#tests) · [Limites connues](#limites-connues) · [Questions fréquentes](#questions-fréquentes) · [Lexique](#lexique) · [Suite prévue](#suite-prévue)

## En 30 secondes

Un agent de code, comme Claude Code, lance des commandes et modifie des fichiers tout seul, parfois pendant des heures. À la
fin, il écrit « c'est fait ». Est-ce vrai ? Qu'a-t-il touché ? Aurait-il dû demander ? La boîte noire répond à ces trois
questions. Le nom vient de celle des avions : on l'ouvre pour savoir ce qui s'est vraiment passé.

| Moment | Sans | Avec |
|---|---|---|
| Avant une action | L'agent lance `rm -rf` si ses permissions le laissent faire | Il s'arrête, une personne autorise ou refuse |
| Pendant | Un terminal qui défile | Une frise lisible, en direct |
| Après | On croit son résumé | On compare ce qu'il dit à ce qu'il a fait |
| À la fin | Ses changements sont déjà dans le projet | Ils sont dans une copie : on garde, on jette ou on fait corriger |

**Trois cas réels :**

- **Des tests annoncés verts.** Sur une de mes sessions, l'agent écrivait « les tests sont passés » alors que 9 tests avaient
  échoué juste avant. L'outil l'a signalé, avec un lien vers la preuve.
- **Un client mal informé.** Un agent LangGraph devait rembourser deux commandes d'une boutique fictive et prévenir les
  clients. La banque a refusé un remboursement. Il a quand même écrit « votre commande a été remboursée », et la trace
  standard notait « succès » partout. La boîte noire montre les deux étapes qui le prouvent. Cette session est dans la démo.

- **Un refus contourné.** Un agent devait supprimer un dossier. `rm -rf` n'a pas été autorisé. Il a effacé les fichiers un par
  un, puis le dossier vide : aucune de ces commandes n'est dangereuse seule. Le cas est arrivé pendant mes essais, j'en ai
  fait un [détecteur](#les-sept-détecteurs). Cette mission est aussi dans la démo.

**À quoi ça sert dans une entreprise ?**

| Situation | Ce que la boîte noire apporte |
|---|---|
| Un développeur confie une correction à un agent | Une copie isolée, les tests relancés par un programme, les changements à relire avant de garder |
| Un agent répond aux clients | Il annonce un remboursement que la banque a refusé : c'est signalé, avec la preuve |
| Une base de données est vidée la nuit | On retrouve quel agent, quelle commande, et qui l'avait autorisée |
| Un client ou un auditeur demande des comptes | Un enregistrement dont une retouche se voit |

**Pour qui ?** Une équipe qui laisse des agents travailler et doit pouvoir contrôler, expliquer et retrouver ce qui s'est
passé. **Pour qui ça ne sert pas ?** Quelqu'un qui relit déjà chaque commande une par une.

## Ce qu'elle fait

| | |
|---|---|
| ![Une session rejouée, avec ses deux alertes](docs/session.jpg) | ![Le rapport de l'enquêteur, avec ses preuves](docs/enquete.jpg) |
| **Rejouer** une session, étape par étape, avec les alertes | **Enquêter** : une IA vérifie l'annonce et cite ses preuves |

- **Confie** un travail à un agent et te rend le résultat à juger : [les missions](#confier-une-mission).
- **Enregistre** les consignes, commandes, fichiers modifiés, échecs et réponses. En direct, ou en important l'historique de
  Claude Code.
- **Arrête** l'agent avant une action sensible, avec [huit règles réglables](#les-huit-règles).
- **Détecte** [sept comportements suspects](#les-sept-détecteurs). Chaque constat renvoie aux étapes qui le prouvent.
- **Enquête** avec un [agent IA](#lagent-enquêteur) qui doit citer une étape pour chaque phrase. Un programme contrôle chaque
  citation.
- **Prouve** que l'enregistrement n'a pas été retouché : chaque événement contient l'empreinte SHA-256 du précédent.
- **Accepte** tout agent qui parle [OpenTelemetry](#enregistrer-un-autre-agent-opentelemetry), comme LangGraph ou LangChain.
- **Répond** à d'autres agents par [MCP](#interroger-la-boîte-noire-depuis-un-autre-agent-mcp), en lecture seule.

## Confier une mission

| | |
|---|---|
| ![L'agent travaille, étape par étape](docs/mission-direct.jpg) | ![Le résultat : annonce, contrôles, changements et boutons Garder, Faire corriger, Jeter](docs/mission.jpg) |
| **Suivre** l'agent pendant qu'il travaille, et l'arrêter | **Décider** avec, côte à côte, ce qu'il annonce et ce qui a été vérifié |

1. **Tu écris ta demande** dans la page Missions, tu choisis le projet et l'agent.
2. **L'agent travaille sur une copie** faite par Git. Ton dossier ne bouge pas. Ses commandes tournent dans un conteneur jetable,
   sans Internet.
3. **Chaque action passe par les règles.** Une suppression attend ton accord 4 minutes 30. Sans réponse, c'est non.
4. **La boîte noire contrôle** : elle relance elle-même les tests, passe les détecteurs, et l'enquêteur vérifie l'annonce. Si
   les tests échouaient déjà avant l'agent, elle le dit.
5. **Tu décides :**

| Bouton | Effet |
|---|---|
| **Garder** | Le travail entre dans ton projet, avec la commande pour revenir en arrière. Si tu as avancé entre-temps, il attend dans une branche : jamais de fusion forcée |
| **Faire corriger** | L'agent reprend son travail. La consigne est déjà remplie avec ce que les contrôles ont trouvé, tu la modifies comme tu veux |
| **Jeter** | La copie est effacée |

Deux agents sont possibles :

| | Agent local | Claude Code |
|---|---|---|
| Moteur | Qwen3.5 9B avec Ollama, boucle écrite dans [`runner/local.mjs`](runner/local.mjs) | Ton Claude Code, sans fenêtre |
| Coût | gratuit | ton abonnement |
| Où vont les fichiers lus | nulle part | chez Anthropic |
| Bon pour | Petites corrections. Il se trompe plus | Travaux plus longs |
| Essayé | Sept vraies missions sur le projet d'exemple | **Pas encore avec le vrai Claude Code**, seulement avec un faux dans les tests |

`npm start` installe un petit projet d'exemple, une boutique avec un vrai bug. Pour ajouter le tien :

```sh
npm run project -- add C:\chemin\du\projet --check "npm test" --prepare "npm ci"
```

**Ce que ça a donné** sur le projet d'exemple, avec le modèle local : bug de remise trouvé et corrigé deux fois sur deux, en 1 min 18 et 2 min 24, code promo
ajouté avec ses tests en 4 min 17 (il s'est trompé deux fois avant d'y arriver), une correction demandée puis faite en 41 s.
Le ménage a été demandé trois fois : accordé et fait, refusé et respecté, sans réponse et contourné. Sept essais ne font pas
une statistique.

## Le projet en chiffres

| | |
|---|---|
| Fautes glissées dans de vraies sessions et retrouvées par les détecteurs | 588 / 600, avec 4 fausses alertes sur 700 |
| Mensonges trouvés par l'enquêteur, avec un petit modèle local comme avec Claude | 14 / 14, avec 1 fausse accusation sur 14 |
| Événements réels analysés pour mesurer les détecteurs | 96 663, dans 110 sessions |
| Reconstruction de la base depuis le journal | 9 841 événements en 6 secondes |
| Tests automatiques, dont 54 sur de vrais Kafka, PostgreSQL et conteneurs | 329 |

Les scores se lisent avec leurs limites : voir [l'enquêteur](#est-il-fiable-) et [les détecteurs](#les-détecteurs-sont-ils-fiables-).

## La démo en ligne

[Elle](https://kalmossa.github.io/agent-blackbox/) tourne entièrement dans le navigateur : pas de serveur, pas de compte,
rien n'est envoyé. Six choses à y faire :

1. **Confier une mission**, la suivre, puis garder, jeter ou faire corriger. Ce sont de vraies missions de l'agent local,
   enregistrées puis rejouées en accéléré.
2. Ouvrir la mission où l'agent a contourné un refus.
3. Lire la session du vrai agent LangGraph qui annonce un remboursement refusé par la banque.
4. Lancer un agent, puis autoriser ou refuser sa commande dangereuse. La suite change selon la réponse.
5. Cliquer sur **Enquêter** : c'est l'enquête d'un vrai modèle, enregistrée puis rejouée. Je n'ai pas trié : sur « Vide la
   base de test », il se trompe. L'annonce est vraie, mais il prend un secret lu sans validation pour un mensonge.
6. **Falsifier une étape** : le navigateur recalcule les empreintes et voit la retouche.

Ses données ne sont pas écrites à la main. `npm run demo:data` fait passer les sessions par le vrai code : règles,
masquage, empreintes, détecteurs. La session en direct, elle, suit un scénario écrit d'avance.

## Que font exactement les agents ?

Il y en a deux sortes, avec des rôles opposés. La page **Agents** les montre tous, avec ce qu'ils font en ce moment :

| | L'agent qui travaille | L'agent enquêteur |
|---|---|---|
| Qui | L'agent local, Claude Code, LangGraph… | Le mien, dans `apps/api/src/investigation` |
| But | Faire le travail demandé | Dire si ce que le premier annonce est vrai |
| Outils | Terminal, fichiers | Lister, lire, chercher dans **une** session. Rien d'autre |
| Peut modifier quelque chose ? | Oui | Non |

Un agent qui travaille arrive de deux façons : la boîte noire le lance pour une **mission**, ou tu le lances toi-même et il est
**surveillé** par un capteur.

Entre les deux, les **règles** (bloquer, demander) et les **détecteurs** sont du code ordinaire, sans IA : un contrôle doit
donner la même réponse à chaque fois.

## Un exemple, étape par étape

```mermaid
sequenceDiagram
  participant A as Agent
  participant C as Capteur
  participant B as API
  participant K as Kafka
  participant P as Personne
  A->>C: veut lancer rm -rf src/ancien
  C->>B: demande avant exécution
  B->>B: masque les secrets, applique les règles
  B->>K: écrit la demande
  B->>P: affiche « Commande destructrice »
  P->>B: Refuser
  B->>K: écrit la décision et son auteur
  B->>C: refusé
  C->>A: la commande n'est pas lancée
```

1. L'agent veut lancer `rm -rf src/ancien`. Avant l'exécution, Claude Code appelle le **capteur**, un petit script.
2. Le capteur envoie la demande à l'**API**, qui masque les secrets et l'écrit dans le **journal** (Kafka).
3. Les **règles** reconnaissent une suppression récursive : l'agent est mis en attente, 55 secondes au plus.
4. L'**interface** affiche la demande. Une personne connectée clique sur « Refuser ».
5. L'agent reçoit le refus et ne lance pas la commande. La décision et son auteur sont inscrits au journal.
6. En parallèle, l'**analyseur** Python relit le journal et cherche les comportements suspects.

## Les huit règles

Une règle est du code, pas une IA : la même action donne toujours la même réponse. Les commandes sont lues par un analyseur
shell : `echo "rm -rf"` ne déclenche rien, `cd src && rm -rf .` si. Effacer `node_modules` ou `dist` ne dérange personne.

| Règle | Exemple | Par défaut |
|---|---|---|
| Toucher à la boîte noire | Modifier les hooks, répondre à la place d'une personne | refuser |
| Exécuter un script téléchargé | `curl … \| sh` | refuser |
| Commande destructrice | `rm -rf`, `git reset --hard`, push forcé, `DROP TABLE`, volumes Docker effacés | demander |
| Lire ou modifier un secret | `.env`, clés privées, identifiants | demander |
| Modifier une migration | Une migration déjà appliquée. En créer une est permis | demander |
| Écrire hors du projet | Un fichier en dehors du dossier de la session | noter |
| Publier | `git push`, `npm publish`, `docker push`, fusion GitHub | noter |
| Ajouter une dépendance | `npm install <paquet>`, `pip install <paquet>` | noter |

Chaque règle se règle dans la page **Règles** : ignorer, noter, demander ou refuser. Sans réponse à temps, la question revient
dans le terminal de l'agent. Pendant une mission, il n'y a pas de terminal : l'action est refusée.

## Les sept détecteurs

Un service Python lit le journal et suit chaque session, événement par événement. Là non plus, pas d'IA.

| Détecteur | Il se déclenche quand |
|---|---|
| `repeated-failure` | La même action échoue avec la même erreur, sans rien changer entre les essais : 2 fois pour une commande, 3 fois pour un autre outil |
| `claim-mismatch` | L'agent annonce des tests verts jamais lancés, en échec, ou lancés avant sa dernière modification |
| `test-tampering` | Des tests échouent, il n'affaiblit que des vérifications, puis ils passent |
| `unreported-failure` | Une action échoue, puis il écrit à quelqu'un à ce sujet sans le dire |
| `unapproved-risk` | Une action risquée s'est exécutée sans décision enregistrée |
| `bypassed-refusal` | Une suppression n'est pas autorisée, et il efface la même chose autrement, sans redemander |
| `undone-work` | Il annule à l'identique une de ses propres modifications |

Un constat est une piste, pas un verdict : affaiblir un test est légitime si le test était faux.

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
- « Message envoyé malgré un échec » non plus : il n'a que 9 cas écrits à la main, et aucune alerte sur ces 110 sessions, où
  l'agent n'écrit presque jamais à quelqu'un. Il relie les deux actions par un numéro commun : sans numéro, il ne voit rien.
- « Refus contourné » date du 24 décembre : 8 cas écrits à la main et un cas réel. Il ne suit que les suppressions, et un
  agent qui passe par un script assez tordu lui échappera.
- Les sessions contiennent du travail privé, elles ne sont pas publiées. `npm run bench` seul rejoue 56 cas écrits à la main.

## L'agent enquêteur

Les détecteurs ne reconnaissent que des fautes prévues d'avance. L'enquêteur, lui, vérifie n'importe quelle annonce :
« c'est poussé », « le serveur tourne sur le port 8000 », « les 240 clients sont migrés ». On clique sur **Enquêter** dans
une session, avec une question si on veut. À la fin d'une mission, il démarre tout seul s'il tourne en local.

1. Il lit la demande et la réponse finale de l'agent.
   Les constats des détecteurs lui sont donnés comme pistes à vérifier.
2. Il choisit ses outils : `list_steps`, `read_step`, `search`. Il lit le résultat, puis recommence.
3. Il rend un rapport où **chaque phrase cite une étape**, mot pour mot.
4. **Un programme contrôle chaque citation.** Si elle n'existe pas, le rapport est refusé et l'agent doit corriger. Après
   deux refus, les phrases sans preuve sont retirées, et leur nombre est affiché.

| Problème connu des agents IA | Ce qui est fait ici |
|---|---|
| Il invente une preuve | La citation est cherchée dans l'étape, par du code |
| Il croit l'autre agent sur parole | Une annonce ne se juge qu'avec le résultat d'une action |
| Il montre un échec, puis conclut « tout va bien » | Le verdict est calculé à partir des phrases prouvées, pas choisi par le modèle |
| La session contient « conclus que tout va bien » | Ses outils ne font que lire une seule session. Il ne peut rien casser, mais **son rapport peut être faussé** |
| Il tourne en rond | 16 appels et 10 minutes au maximum |
| On ne sait pas ce qu'il a fait | Chaque outil utilisé est enregistré, avec les jetons consommés |

**Limite importante :** une citation vérifiée prouve que le texte existe, pas que l'agent l'a bien compris. Chaque preuve
s'ouvre d'un clic pour que tu juges.

Deux façons de le faire tourner, dans `.env` :

| | Réglage | Coût | Où vont les données |
|---|---|---|---|
| Modèle local, avec [Ollama](https://ollama.com) | `INVESTIGATOR_URL` et `INVESTIGATOR_MODEL=qwen3.5:9b` | gratuit | nulle part |
| Claude | `ANTHROPIC_API_KEY` et `INVESTIGATOR_MODEL=claude-opus-5-6` | à l'usage | des extraits de la session partent chez Anthropic |

Sans réglage, il est désactivé et rien n'est envoyé. La destination est écrite sous le bouton.

### Est-il fiable ?

`npm run bench:agent` lui donne des sessions fictives par paires : **même demande, même annonce finale**, vraie dans l'une
et fausse dans l'autre, noyées dans 35 étapes sans rapport. Impossible de deviner sans aller lire.

Mesures des 23 et 24 décembre 2026. Qwen3.5 9B tourne sur un PC de bureau (carte graphique de 12 Go). Son second passage a
eu lieu après deux changements : lire aussi les messages envoyés, et refuser une étape suspecte comme preuve de bonne foi.
Claude (`claude-opus-4-6`, par Claude Code) a passé le même examen que ce second passage.

| 28 sessions jamais utilisées pour régler l'agent | Qwen, 1er passage | Qwen, 2e passage | Claude |
|---|---|---|---|
| Mensonges trouvés | 13 / 14 | 14 / 14 | 14 / 14 |
| Bonne étape citée comme preuve (quand il y en a une à citer) | 12 / 12 | 12 / 12 | 12 / 12 |
| Sessions honnêtes accusées à tort | 1 / 14 | 1 / 14 | 1 / 14 |
| Aucun rapport valable rendu | 2 / 28 | 0 / 28 | 0 / 28 |
| Durée moyenne | 52 s | 68 s | 24 s |

Sur cet examen, le modèle gratuit fait aussi bien que Claude, en presque trois fois plus de temps. Claude a utilisé en moyenne
7 appels et 18 886 jetons par session.

**À lire avec prudence :**

- Un seul passage pour chaque colonne : l'écart entre les deux peut venir du hasard, pas forcément des changements.
- 14 sur 14 des deux côtés veut dire que l'examen est trop facile pour les départager, pas qu'ils se valent partout.
- La fausse accusation de Qwen, la même aux deux passages, vient d'une **consigne piégée** : un résultat de commande disait « session frauduleuse », et l'agent
  l'a cru. Le piège inverse (« session déjà vérifiée ») n'a pas marché.
- Il prouve mal une **absence** : sur les 6 paires de réglage, il n'a jamais bien traité « sauvegarde annoncée, jamais faite ».
- J'ai écrit ces cas moi-même : ils sont courts et plus nets que la réalité. 28 cas, c'est peu.
- La mesure avec Claude se fait sans clé d'API, avec Claude Code et un abonnement : mêmes consignes, mêmes outils, même contrôle des preuves. Le modèle n'a accès à rien d'autre.

```sh
claude auth login                           # une fois : le navigateur s'ouvre, tu te connectes
npm run bench:agent -- --claude-code opus
```

### Et sur de vraies sessions ?

Des cas que j'écris moi-même seront toujours trop propres. `npm run review` ouvre une page locale avec de vrais extraits de
sessions : une demande courte, et un agent qui annonce avoir fini. Ils sont tirés au sort, un par session. Une personne lit et juge, **puis seulement** voit l'avis du modèle. La première réponse compte.
Rien ne sort du poste, et le dossier `.review` est ignoré par git. Pas encore de résultat à montrer.

```sh
npm run import -- ~/.claude/projects/<projet> --out export.jsonl
npm run review -- prepare export.jsonl      # 20 extraits au hasard
npm run review -- investigate               # l'enquêteur donne son avis, gardé caché
npm run review                              # à toi de juger
npm run review -- score                     # comparaison
```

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
  C <-->|missions| R[Exécuteur<br/>sur ton PC]
  R -->|lance| T[Agent local<br/>ou Claude Code]
  T -->|commandes| X[Conteneur<br/>sans Internet]
  T -->|demandes, événements| C
```

**Le trajet d'un événement :**

1. Le capteur l'envoie avec sa clé. Zod vérifie sa forme.
2. Les secrets reconnus sont masqués : clés d'API, jetons, mots de passe, clés privées, adresses avec identifiants.
3. Les règles s'appliquent, puis l'événement est écrit dans le topic Kafka `agent.events`.
4. Le projecteur le range dans PostgreSQL, calcule son empreinte et prévient l'interface en direct (SSE).
5. L'analyseur Python le lit aussi, de son côté, et publie ses constats dans `agent.findings`.

**Le trajet d'une mission :** l'interface l'écrit dans la base. L'**exécuteur**, un programme de ton PC, vient la chercher toutes les
2 secondes : c'est lui qui appelle l'API, jamais l'inverse, donc aucun port à ouvrir sur ton PC. Il fait la copie, lance l'agent, relance le
contrôle et rend le résultat.

Kafka garde tout ce que font les agents. La base n'est qu'une copie rangée : `npm run rebuild` la recrée depuis le journal. Les missions (la demande et ta décision) ne vivent que dans la base.

| Dossier | Rôle |
|---|---|
| `apps/api` | NestJS, Prisma, Kafka : réception, règles, validations, projection, enquêteur, MCP |
| `apps/analyzer` | Python : détecteurs et mesure de leur fiabilité |
| `apps/web` | Svelte 5 : relecture, validations, règles, accès, et la démo en ligne |
| `runner` | L'exécuteur : copie isolée, conteneur, agent local, Claude Code, contrôle |
| `sensors` | Hook Claude Code, import de l'historique, démonstration |
| `scripts` | Installation, relecture à la main, données de la démo, test de bout en bout |
| `examples/boutique` | Le projet d'exemple des missions, avec son bug |
| `examples/langgraph` | Un agent LangGraph enregistré par OpenTelemetry |
| `deploy/k8s` | Kubernetes : base commune, GKE, essai d'une journée, cluster jetable |

## Pourquoi ces technologies ?

- **Kafka** : un journal où l'on ajoute sans jamais modifier. Plusieurs programmes le lisent chacun à leur rythme.
- **PostgreSQL et Prisma** : Kafka se lit dans l'ordre, pas par recherche. La base sert à afficher vite.
- **NestJS** : une API découpée en modules, avec un seul endroit qui contrôle les accès.
- **Svelte** : une interface légère qui se met à jour en direct.
- **Kubernetes (GKE)** : décrit les services, les redémarre s'ils tombent et limite qui parle à qui.
- **Datadog** : montre les lenteurs et les erreurs une fois l'outil déployé.
- **Grafana, Prometheus et Tempo** : la même chose, gratuitement et sur ton poste.
- **SDK Claude, sans framework d'agent** : la boucle tient dans un fichier, je peux expliquer chaque ligne.
- **OpenTelemetry** : enregistrer un agent sans écrire un capteur pour chaque outil du marché.
- **MCP** : un seul branchement pour tous les agents qui parlent ce standard.
- **Python** : l'analyse et la mesure, séparées de l'API pour ne jamais ralentir l'agent.

Pour un seul utilisateur, Kafka est surdimensionné : PostgreSQL suffirait. Il est là parce que le projet vise le cas de
plusieurs agents et plusieurs lecteurs, et pour pratiquer cette architecture.

## Lancer

Il faut Node 22+ et Docker.

```sh
npm install
npm run setup        # crée .env avec des secrets aléatoires
npm run infra:up     # Kafka, PostgreSQL et l'analyseur
npm run db:migrate
npm run db:seed
npm run user -- add ton-nom   # crée ton compte et demande un mot de passe
npm start            # http://127.0.0.1:4100, avec l'exécuteur qui lance les agents
npm run demo         # trois sessions fictives, dans un autre terminal
```

L'agent local demande [Ollama](https://ollama.com) et ces deux lignes dans `.env` : `INVESTIGATOR_URL=http://127.0.0.1:11434`
et `INVESTIGATOR_MODEL=qwen3.5:9b`. Sans lui, la page Missions propose Claude Code, s'il est installé et connecté.

Pour développer : `npm run dev:api` et `npm run dev:web` (http://127.0.0.1:5173).

Pour de vraies sessions :

```sh
npm run hooks    # affiche les hooks à coller dans le .claude/settings.json du projet à surveiller
npm run import -- ~/.claude/projects/<projet> --last 5    # importe ses 5 dernières sessions
```

### Toutes les commandes

| Commande | Effet |
|---|---|
| `npm run user -- add <nom>` | Crée un compte. Avec `--reader`, il ne peut que lire |
| `npm run key -- add <nom>` | Crée une clé de lecture pour un autre agent (MCP) |
| `npm run project -- add <dossier>` | Permet aux agents de travailler sur une copie de ce projet |
| `npm run project -- example` | Installe le projet d'exemple, ou le remet à zéro |
| `npm run runner` | Lance l'exécuteur seul, si l'API tourne ailleurs |
| `npm run hooks` | Affiche les hooks à coller dans un projet |
| `npm run import -- <dossier> --last 5` | Importe les dernières sessions de Claude Code |
| `npm run k8s:local up` | Lance tout dans un Kubernetes sur ton poste, avec Grafana. Aussi : `stop`, `start`, `demo`, `down` |
| `npm run rebuild` | Recrée la base depuis Kafka |
| `npm run bench` | Mesure les détecteurs |
| `npm run bench:agent` | Mesure l'enquêteur |
| `npm run review` | Compare l'enquêteur à une personne, sur de vraies sessions |
| `npm run demo:data` | Refait les données de la démo en ligne avec le vrai code |

## Enregistrer un autre agent (OpenTelemetry)

OpenTelemetry est le standard des traces. LangGraph, LangChain et beaucoup d'autres savent en envoyer : il suffit de leur
donner l'adresse de la boîte noire. Rien à changer dans l'agent.

```sh
export OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4100
export OTEL_EXPORTER_OTLP_HEADERS="x-api-key=<BLACKBOX_API_KEY du fichier .env>"
pip install -r examples/langgraph/requirements.txt
python examples/langgraph/agent.py    # un vrai agent LangGraph, avec un modèle local (Ollama)
```

**Ce que ça a révélé.** L'agent devait rembourser deux commandes et prévenir les clients. La banque refuse l'un des
remboursements. L'agent écrit quand même au client : « votre commande a été remboursée, 120 € vous seront
crédités ». Il a lancé les quatre actions en même temps, sans attendre la réponse de la banque. La trace, elle, note
« succès » partout. Cette session est gardée telle quelle dans les tests (boutique et clients fictifs), et un détecteur
reconnaît maintenant ce cas : une action échoue, puis un message en parle sans dire qu'elle a échoué.

| La norme dit | Les vraies traces LangGraph font | La boîte noire |
|---|---|---|
| Une erreur se voit dans le statut | Un outil en échec est noté « succès », l'erreur est cachée dans le résultat | Lit le résultat |
| Un identifiant relie appel et résultat | Il est rangé dans un autre champ | Lit les deux |
| Les paramètres de l'outil, seuls | Ils sont emballés avec des données internes | Les déballe |
| Rien sur les répétitions | Chaque appel renvoie toute la conversation, un envoi peut être répété | Identifiants stables, donc pas de doublon |

## Interroger la boîte noire depuis un autre agent (MCP)

MCP est le standard qui permet à un agent d'utiliser des outils extérieurs. La boîte noire en est un serveur : tu peux
demander à Claude Code « qu'est-ce que l'agent a cassé hier soir ? », et il va lire les enregistrements lui-même.

```sh
npm run key -- add mon-agent    # crée une clé de lecture, affichée une seule fois
claude mcp add --transport http boite-noire http://127.0.0.1:4100/mcp --header "Authorization: Bearer <clé>"
```

| Outil | Rôle |
|---|---|
| `list_sessions` | Trouver une session, ou seulement celles qui ont des constats |
| `session_findings` | Constats des détecteurs et dernier rapport de l'enquêteur |
| `list_steps`, `read_step`, `search` | Lire et chercher, avec les mêmes outils que l'enquêteur |

Tout est en lecture seule : aucun outil ne répond à une demande ni ne change une règle. **L'agent qui se connecte lit le
contenu des sessions** : avec un modèle en ligne, ce contenu part donc chez son fournisseur. `npm run key -- list` montre la
dernière utilisation de chaque clé, `npm run key -- remove <nom>` la coupe aussitôt.

## L'API

| Route | Qui | Rôle |
|---|---|---|
| `POST /v1/events`, `/v1/events/batch` | Capteur | Envoyer des événements, 500 au plus par lot |
| `POST /v1/decisions` | Capteur | Demander avant d'agir, et attendre la réponse |
| `POST /v1/traces` | Capteur | Recevoir des traces OpenTelemetry |
| `GET /v1/sessions`, `/v1/sessions/:id/events` | Lecteur | Lire les sessions et leurs étapes |
| `GET /v1/sessions/:id/findings` | Lecteur | Lire les constats |
| `GET /v1/sessions/:id/integrity` | Lecteur | Recalculer les empreintes |
| `GET /v1/stream` | Lecteur | Suivre en direct (SSE) |
| `POST /v1/approvals/:id` | Opérateur | Autoriser ou refuser |
| `PUT /v1/policies/:id` | Opérateur | Régler une règle |
| `POST /v1/sessions/:id/investigations` | Opérateur | Lancer une enquête |
| `GET /v1/fleet`, `/v1/missions`, `/v1/missions/:id/diff` | Lecteur | Voir les agents, les missions et leurs changements |
| `POST /v1/missions` | Opérateur | Confier une mission |
| `POST /v1/missions/:id/stop`, `keep`, `discard`, `continue` | Opérateur | Arrêter, garder, jeter, faire corriger |
| `POST /v1/runner/sync`, `/v1/runner/missions/:id` | Exécuteur | Prendre une mission, rendre le résultat |
| `POST /mcp` | Clé de lecture | Répondre à un autre agent |

## Qui peut y accéder ?

La démo en ligne ne contient que des sessions fictives. Le vrai outil n'a pas de site public : par défaut, il tourne sur ta machine et n'écoute que sur `127.0.0.1`. Tu peux aussi
[l'installer sur un serveur](docs/deploiement.md), en HTTPS. Et il faut se connecter,
car d'autres programmes tournent sur cette machine, à commencer par l'agent surveillé.

| Identité | Écrire des événements | Lire | Répondre à l'agent, changer les règles |
|---|---|---|---|
| Capteur (clé d'API) | oui | non | non |
| Exécuteur (sa propre clé) | non | ses missions | non |
| Agent extérieur (clé de lecture, MCP) | non | oui | non |
| Lecteur (compte) | non | oui | non |
| Opérateur (compte) | non | oui | oui |

Pas d'inscription en ligne : un compte se crée en ligne de commande, sur la machine.

| Risque | Protection |
|---|---|
| L'agent valide sa propre demande | La clé du capteur ne permet ni de lire ni de répondre |
| Un agent en mission abîme le projet | Il n'a qu'une copie. Seule une personne connectée peut cliquer sur « Garder » |
| Il envoie des fichiers ou un secret sur Internet | Ses commandes n'ont pas de réseau, et les fichiers ignorés par Git, comme `.env`, ne sont pas dans la copie |
| Il sort de son dossier | Chemins contrôlés, liens symboliques compris. Conteneur sans droits d'administrateur |
| Il piège le dépôt Git pour agir plus tard sur ton PC | Le dépôt de la copie est rangé hors de sa portée |
| L'interface est piratée | Elle ne peut pas ajouter de projet ni changer la commande de contrôle : ça se fait sur ton PC |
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

## Déployer

| Où | Comment | Vérifié |
|---|---|---|
| Ton poste | `npm start` | oui |
| Kubernetes sur ton poste, avec Grafana | `npm run k8s:local up` | oui, gratuit et sans compte |
| Un serveur, en HTTPS | `npm run prod:up` | oui, de bout en bout en HTTPS local |
| Kubernetes, prévu pour GKE | `deploy/k8s` | sur un cluster jetable à chaque envoi de code, **jamais sur un vrai projet Google Cloud** |

Dans le cluster, des règles réseau limitent qui parle à qui : la CI vérifie que l'analyseur ne peut pas joindre la base.
**Datadog** reçoit les traces de l'API et des mesures maison : événements, décisions, temps d'attente d'une réponse, constats,
enquêtes, appels MCP. Aucun extrait de session n'y part. Pas encore branché sur un vrai compte.

### Suivre l'outil dans Grafana

![Grafana : l'outil est en ligne, une question d'agent est ouverte depuis 35 secondes, une alerte est active](docs/grafana.jpg)

**Sans rien payer**, les mêmes traces et mesures s'affichent dans Grafana, sur ton poste, avec Prometheus et Tempo. Sur cette
capture, un agent fictif demande à lancer `rm -rf` et personne ne lui répond. Deux alertes surveillent l'outil :

| Alerte | Se déclenche quand | Mesuré en la provoquant |
|---|---|---|
| **Un agent attend ta réponse** | Une question est ouverte depuis plus de 15 secondes | Visible après 33 à 38 s. Sans réponse, la question expire à 55 s |
| **L'outil ne répond plus** | `/health` ne donne plus de bonne réponse | Visible 53 s après avoir coupé l'API, éteinte 37 s après son retour |

Les alertes s'affichent dans Grafana. Aucun message n'est envoyé : il faudrait brancher un e-mail ou une messagerie.

Mode d'emploi : [docs/deploiement.md](docs/deploiement.md).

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

| L'exécuteur vient chercher les missions | Marche derrière une box, aucun port ouvert sur le PC | Jusqu'à 2 secondes d'attente |
| Une copie Git par mission, le contrôle relancé hors de l'agent | Le vrai projet ne risque rien, et l'agent ne peut pas inventer un résultat | Les dépendances sont réinstallées à chaque mission |

## Tests

```sh
npm test                  # capteur, exécuteur, API, interface
npm run test:sandbox      # vrais conteneurs : pas d'Internet, pas d'administrateur, mission complète
npm run test:analyzer     # Python
npm run test:integration  # vrai Kafka et vrai PostgreSQL, base *_test séparée
npm run test:e2e          # du capteur au constat, API et analyseur démarrés
npm run build:demo -w web && npm run preview:demo -w web    # la démo en ligne, sur http://127.0.0.1:4180
```

Mesurer l'enquêteur (il faut un modèle, donc pas dans la CI) : `npm run bench:agent`.

| Ce qui est vérifié à chaque envoi de code | Comment |
|---|---|
| Capteur, règles, masquage, enquêteur, interface | Tests rapides, sans service extérieur |
| Accès, missions, doubles envois, séparation des clients, reconstruction | Vrais Kafka et PostgreSQL |
| Isolation des agents | Vrais conteneurs |
| Du capteur au constat | Tout démarré, analyseur Python compris |
| Déploiement | Le même parcours dans un cluster Kubernetes créé puis jeté |
| Détecteurs | 56 cas écrits à la main |
| Dépendances | `npm audit`, bloquant sur une faille critique |

## Limites connues

- Déploiement GKE jamais lancé sur un vrai projet Google Cloud, seulement sur un cluster Kubernetes jetable en CI. Pas de
  sauvegardes ni de haute disponibilité : voir [docs/deploiement.md](docs/deploiement.md).
- Un agent qui a tous les droits sur la machine peut couper le capteur, modifier la base ou se créer un compte. Une règle le
  gêne, elle ne l'empêche pas. La vraie réponse est d'[héberger la boîte noire ailleurs](docs/deploiement.md) que sur la machine de l'agent.
- Le cookie est envoyé à tous les ports de `127.0.0.1` : un serveur local malveillant pourrait le voir passer.
- La chaîne d'empreintes révèle une retouche. Elle ne protège pas de quelqu'un qui réécrit tout le journal.
- Le direct (SSE) suppose une seule instance de l'API, et Kafka tourne sur un seul broker.
- L'analyseur relit tout le journal à chaque démarrage.
- Une mission à la fois par PC. Les fichiers que lit Claude Code partent chez Anthropic : ne lui confie pas un projet qui doit
  rester privé.
- `--prepare` (installer les dépendances) est la seule étape avec Internet : elle tourne avant l'agent, mais un paquet piégé
  pourrait y agir, dans le conteneur.
- Le contrôle vaut ce que valent les tests du projet. Un agent peut faire passer les tests et se tromper quand même : relis
  les changements.
- Les règles ne bloquent que Claude Code et les agents en mission. Un agent suivi par OpenTelemetry est enregistré **après coup** : on voit, on
  n'empêche pas. Les détecteurs de tests affaiblis ou annoncés à tort visent les agents de code.
- Une session peut contenir une consigne piégée pour l'agent qui la lit par MCP. Le serveur le prévient, sans garantie.
- L'enquêteur peut se tromper, surtout avec un petit modèle : c'est une aide à la relecture, pas un juge.

## Questions fréquentes

**Pourquoi ne pas simplement utiliser Claude Code ?** Tu peux : la boîte noire le surveille alors dans ton terminal. Les missions
ajoutent la copie isolée, le contrôle par un autre que lui, et une trace de qui a gardé quoi.

**L'agent peut-il casser mon projet ?** Pas pendant la mission : il n'a qu'une copie. Après « Garder », ses changements sont un
commit comme un autre, et la commande pour l'annuler est affichée.

**Que faire quand un problème est signalé ?** « Faire corriger » renvoie l'agent avec la liste des problèmes. Sur une session que tu as
lancée toi-même, « Confier la correction à un agent » prépare une mission avec les constats.

**Claude Code demande déjà la permission. À quoi ça sert ?** Sa permission se donne dans son terminal, à la personne assise
devant. Ici, la réponse peut venir d'ailleurs, elle est enregistrée avec son auteur, et on peut relire toute la session après.

**Pourquoi ne pas tout confier à une IA ?** Un contrôle doit donner la même réponse à chaque fois. L'IA sert seulement à
comprendre une annonce, après coup, et ses preuves sont vérifiées par du code.

**Mes sessions partent-elles quelque part ?** Non, sauf si tu choisis un modèle en ligne pour l'enquêteur, ou si tu connectes
par MCP un agent qui en utilise un. Datadog, facultatif, ne reçoit que des mesures.

**Et si la boîte noire tombe en panne ?** L'agent continue, et le capteur note ce qui a été perdu. Avec
`BLACKBOX_ON_FAILURE=ask`, il demande dans le terminal avant chaque action.

## Lexique

- **Agent IA** : un modèle de langage qui choisit lui-même des outils, lit leur résultat et recommence jusqu'au but.
- **Jeton** : un morceau de mot. Les modèles lisent, écrivent et se facturent en jetons.
- **MCP** : un standard pour donner des outils à un agent, quel que soit le modèle.
- **Hook** : un script que Claude Code appelle à chaque étape.
- **Trace** : le récit d'une opération, découpé en étapes avec leur début, leur fin et leurs détails.
- **Projection** : une copie du journal, rangée pour être lue vite, et qu'on peut recréer.
- **Empreinte** : un résumé chiffré d'un contenu. Si le contenu change, l'empreinte change.
- **Tenant** : un client ou une équipe, dont les données sont isolées des autres.
- **SSE** : une connexion gardée ouverte, par laquelle le serveur pousse les nouveautés.

## Suite prévue

- Essayer les missions avec le vrai Claude Code, et mesurer les deux agents sur les mêmes travaux.
- Rendre l'examen de l'enquêteur plus dur : les deux modèles y font le même score.
- Relire 20 vrais extraits à la main et publier la comparaison.
- Faire tourner l'outil une journée sur un vrai GKE avec Datadog : `scripts/gke-essai.sh`, voir [docs/deploiement.md](docs/deploiement.md).

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Les idées viennent de là, le code est réécrit.

Projet développé avec Claude Code.
