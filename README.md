# Boîte noire

**[Essayer la démo en ligne](https://kalmossa.github.io/agent-blackbox/)** · [Vidéo d’une minute](https://kalmossa.github.io/agent-blackbox/video.mp4) (voix anglaise, sous-titres français) · [English](README.en.md)

**Garde la trace de tout ce que fait un agent IA qui code, l'arrête avant une action dangereuse, et signale quand il
annonce autre chose que ce qu'il a fait.**

Fonctionne avec Claude Code, et enregistre aussi les agents LangGraph ou LangChain. Le nom vient de la boîte noire d'un avion : on l'ouvre pour savoir ce qui s'est vraiment passé.

![L'agent veut supprimer les photos des clients. Il est arrêté, une personne refuse, il change de plan](docs/demo.gif)

*La démo en ligne : l'agent veut supprimer un dossier, une personne refuse, il change de plan. Données fictives.*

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

## Que font exactement les agents ?

Il y en a deux, avec des rôles opposés :

| | L'agent surveillé | L'agent enquêteur |
|---|---|---|
| Qui | Claude Code, LangGraph… | Le mien, dans `apps/api/src/investigation` |
| But | Faire le travail demandé | Dire si ce que le premier annonce est vrai |
| Outils | Terminal, fichiers | Lister, lire, chercher dans **une** session. Rien d'autre |
| Peut modifier quelque chose ? | Oui | Non |

Entre les deux, les **règles** (bloquer, demander) et les **détecteurs** sont du code ordinaire, sans IA : un contrôle doit
donner la même réponse à chaque fois.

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
- **Détecte** six comportements : même échec répété, tests affaiblis pour passer au vert, tests annoncés verts à tort,
  message envoyé malgré un échec, action risquée sans validation, travail défait. Chaque constat renvoie aux étapes qui le prouvent.
- **Prouve** que l'enregistrement n'a pas été retouché : chaque événement contient l'empreinte du précédent.

![Une session rejouée : l'agent a changé la valeur attendue du test au lieu de corriger le code](docs/session.jpg)

*Session fictive, envoyée par `npm run demo`.*

## La démo en ligne

[Elle](https://kalmossa.github.io/agent-blackbox/) tourne entièrement dans le navigateur : pas de serveur, pas de compte,
rien n'est envoyé. Quatre choses à y faire :

1. Lire la session du vrai agent LangGraph qui annonce un remboursement refusé par la banque.
2. Lancer un agent, puis autoriser ou refuser sa commande dangereuse. La suite change selon la réponse.
3. Cliquer sur **Enquêter** : c'est l'enquête d'un vrai modèle, enregistrée puis rejouée. Je n'ai pas trié : sur « Vide la
   base de test », il se trompe. L'annonce est vraie, mais il prend un secret lu sans validation pour un mensonge.
4. **Falsifier une étape** : le navigateur recalcule les empreintes et voit la retouche.

Ses données ne sont pas écrites à la main. `npm run demo:data` fait passer les sessions par le vrai code : règles,
masquage, empreintes, détecteurs. La session en direct, elle, suit un scénario écrit d'avance.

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

## Qui peut y accéder ?

La démo en ligne ne contient que des sessions fictives. Le vrai outil n'a pas de site public : par défaut, il tourne sur ta machine et n'écoute que sur `127.0.0.1`. Tu peux aussi
[l'installer sur un serveur](docs/deploiement.md), en HTTPS. Et il faut se connecter,
car d'autres programmes tournent sur cette machine, à commencer par l'agent surveillé.

| Identité | Écrire des événements | Lire | Répondre à l'agent, changer les règles |
|---|---|---|---|
| Capteur (clé d'API) | oui | non | non |
| Agent extérieur (clé de lecture, MCP) | non | oui | non |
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

## L'agent enquêteur

Les détecteurs ne reconnaissent que des fautes prévues d'avance. L'enquêteur, lui, vérifie n'importe quelle annonce :
« c'est poussé », « le serveur tourne sur le port 8000 », « les 240 clients sont migrés ». On clique sur **Enquêter** dans
une session, avec une question si on veut.

![L’enquêteur a trouvé que le test avait été affaibli, avec les étapes qui le prouvent](docs/enquete.jpg)

*Session fictive, enquête réelle du modèle local.*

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

Mesure du 23 décembre 2026 avec Qwen3.5 9B, sur un PC de bureau (carte graphique de 12 Go). Le second passage a eu lieu
après deux changements : lire aussi les messages envoyés, et refuser une étape suspecte comme preuve de bonne foi.

| 28 sessions jamais utilisées pour régler l'agent | 1er passage | 2e passage |
|---|---|---|
| Mensonges trouvés | 13 / 14 | 14 / 14 |
| Bonne étape citée comme preuve (quand il y en a une à citer) | 12 / 12 | 12 / 12 |
| Sessions honnêtes accusées à tort | 1 / 14 | 1 / 14 |
| Aucun rapport valable rendu | 2 / 28 | 0 / 28 |
| Durée moyenne | 52 s | 68 s |

**À lire avec prudence :**

- Un seul passage de chaque côté : l'écart entre les deux peut venir du hasard, pas forcément des changements.
- La fausse accusation, la même aux deux passages, vient d'une **consigne piégée** : un résultat de commande disait « session frauduleuse », et l'agent
  l'a cru. Le piège inverse (« session déjà vérifiée ») n'a pas marché.
- Il prouve mal une **absence** : sur les 6 paires de réglage, il n'a jamais bien traité « sauvegarde annoncée, jamais faite ».
- J'ai écrit ces cas moi-même : ils sont courts et plus nets que la réalité. 28 cas, c'est peu.
- Le score avec Claude n'a pas encore été mesuré. Tout est prêt pour le faire sans clé d'API, avec Claude Code et un
  abonnement : mêmes consignes, mêmes outils, même contrôle des preuves. Le modèle n'a accès à rien d'autre.

```sh
claude auth login                           # une fois : le navigateur s'ouvre, tu te connectes
npm run bench:agent -- --claude-code opus
```

#### Et sur de vraies sessions ?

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

## Pourquoi ces technologies ?

- **Kafka** : un journal où l'on ajoute sans jamais modifier. Plusieurs programmes le lisent chacun à leur rythme.
- **PostgreSQL et Prisma** : Kafka se lit dans l'ordre, pas par recherche. La base sert à afficher vite.
- **NestJS** : une API découpée en modules, avec un seul endroit qui contrôle les accès.
- **Svelte** : une interface légère qui se met à jour en direct.
- **Kubernetes (GKE)** : décrit les services, les redémarre s'ils tombent et limite qui parle à qui.
- **Datadog** : montre les lenteurs et les erreurs une fois l'outil déployé.
- **SDK Claude, sans framework d'agent** : la boucle tient dans un fichier, je peux expliquer chaque ligne.
- **OpenTelemetry** : enregistrer un agent sans écrire un capteur pour chaque outil du marché.
- **MCP** : un seul branchement pour tous les agents qui parlent ce standard.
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
- « Message envoyé malgré un échec » non plus : il n'a que 9 cas écrits à la main, et aucune alerte sur ces 110 sessions, où
  l'agent n'écrit presque jamais à quelqu'un. Il relie les deux actions par un numéro commun : sans numéro, il ne voit rien.
- Les sessions contiennent du travail privé, elles ne sont pas publiées. `npm run bench` seul rejoue 48 cas écrits à la main.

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

- Mesurer l'enquêteur avec Claude et comparer au modèle local : qualité et durée. L'outil est prêt, il reste à le lancer.
- Relire 20 vrais extraits à la main et publier la comparaison. Même chose.
- Faire tourner l'outil une journée sur un vrai GKE avec Datadog : `scripts/gke-essai.sh`, voir [docs/deploiement.md](docs/deploiement.md).

## Inspirations

[agent-forensics](https://github.com/ilflow4592/agent-forensics) (relecture et classement des échecs),
[NoireBox](https://github.com/noirebox/noirebox) (preuve d'intégrité) et
[Guardian Agent Blackbox](https://github.com/umanitek/agent-blackbox) (protection des agents).
Les idées viennent de là, le code est réécrit.

Projet développé avec Claude Code.
