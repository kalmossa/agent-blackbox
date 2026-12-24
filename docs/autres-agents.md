# Brancher d'autres agents

[← Retour au README](../README.md)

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
