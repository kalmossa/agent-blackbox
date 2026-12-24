# Choix techniques

[← Retour au README](../README.md)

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

## Décisions et prix à payer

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

## Un exemple, étape par étape

1. L'agent veut lancer `rm -rf src/ancien`. Avant l'exécution, Claude Code appelle le **capteur**, un petit script.
2. Le capteur envoie la demande à l'**API**, qui masque les secrets et l'écrit dans le **journal** (Kafka).
3. Les **règles** reconnaissent une suppression récursive : l'agent est mis en attente, 55 secondes au plus.
4. L'**interface** affiche la demande. Une personne connectée clique sur « Refuser ».
5. L'agent reçoit le refus et ne lance pas la commande. La décision et son auteur sont inscrits au journal.
6. En parallèle, l'**analyseur** Python relit le journal et cherche les comportements suspects.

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
