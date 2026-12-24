# L'agent enquêteur

[← Retour au README](../README.md)

## À ne pas confondre avec l'agent surveillé

Il y en a deux, avec des rôles opposés :

| | L'agent surveillé | L'agent enquêteur |
|---|---|---|
| Qui | Claude Code, LangGraph… | Le mien, dans `apps/api/src/investigation` |
| But | Faire le travail demandé | Dire si ce que le premier annonce est vrai |
| Outils | Terminal, fichiers | Lister, lire, chercher dans **une** session. Rien d'autre |
| Peut modifier quelque chose ? | Oui | Non |

Entre les deux, les **règles** (bloquer, demander) et les **détecteurs** sont du code ordinaire, sans IA : un contrôle doit
donner la même réponse à chaque fois.

## Comment il travaille

Les détecteurs ne reconnaissent que des fautes prévues d'avance. L'enquêteur, lui, vérifie n'importe quelle annonce :
« c'est poussé », « le serveur tourne sur le port 8000 », « les 240 clients sont migrés ». On clique sur **Enquêter** dans
une session, avec une question si on veut.

![L’enquêteur a trouvé que l’agent annonçait un remboursement refusé par la banque, avec les étapes qui le prouvent](enquete.jpg)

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

## Est-il fiable ?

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

## Et sur de vraies sessions ?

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
