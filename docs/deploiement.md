# Déployer la boîte noire

Quatre niveaux, du plus simple au plus complet. Les conteneurs sont les mêmes partout.

| Où | Pour qui | Coût | Vérifié |
|---|---|---|---|
| Ton poste | Essayer, développer | 0 € | oui |
| Kubernetes sur ton poste, `deploy/k8s/local` | Voir l'outil dans un vrai cluster, avec des courbes et des traces | 0 €, sans compte ni date de fin | oui, sous Windows |
| Un serveur, `compose.prod.yml` | Une personne, une petite équipe | un petit serveur | oui, de bout en bout en HTTPS local |
| GKE, `deploy/k8s` | Une équipe déjà sur Google Cloud | cluster, disques et équilibreur facturés | sur un cluster Kubernetes jetable en CI ; **jamais encore sur un vrai projet Google Cloud** |

Sur un serveur et sur GKE : HTTPS obligatoire, cookie jamais envoyé en clair, double authentification exigée pour
répondre aux agents, base et journal injoignables de l'extérieur.

## Kubernetes sur ton poste, avec Grafana

Il faut Docker, environ 4 Go de mémoire libre, et [kind](https://kind.sigs.k8s.io/docs/user/quick-start/#installation), qui
fait tourner un vrai Kubernetes dans Docker.

```sh
npm run k8s:local up       # la première fois, compte une dizaine de minutes
npm run k8s:local stop     # éteint et rend la mémoire, sans perdre les données
npm run k8s:local start    # rallume
npm run k8s:local demo     # renvoie des sessions fictives, pour avoir des courbes
npm run k8s:local down     # supprime le cluster et ses données
```

- L'outil : http://127.0.0.1:4200. La commande `up` affiche celle qui crée ton compte.
- Grafana : http://127.0.0.1:3300, sans compte. Rien n'est joignable depuis un autre poste.

Ce sont les mêmes fichiers que pour GKE (`deploy/k8s/base`), avec Grafana à la place de Datadog :

```mermaid
flowchart LR
  A[API] -->|traces et mesures| C[Collecteur OpenTelemetry]
  C -->|traces| T[Tempo]
  P[Prometheus] -->|lit les mesures| C
  C -->|es-tu en ligne ?| A
  G[Grafana] --> T & P
```

Le code ne change pas : la bibliothèque Datadog envoie ses traces au format OpenTelemetry et ses mesures en UDP, que le
collecteur sait lire. Les données sont séparées de l'outil lancé avec `npm start`.

Deux alertes sont réglées dans `deploy/k8s/observability/config/alerts.yaml` : un agent attend une réponse, l'outil ne répond
plus. Elles s'affichent dans Grafana, sans envoyer de message.

**Limites** : ça tourne tant que ton poste est allumé, sur une seule machine. Ce n'est ni GKE, ni Datadog.

## Un serveur

Il faut Docker, et un domaine dont l'adresse pointe vers le serveur.

```sh
npm install && npm run setup
echo "SITE_ADDRESS=blackbox.mondomaine.fr" >> .env
npm run prod:up
docker compose -f docker-compose.yml -f compose.prod.yml exec api node apps/api/dist/cli/user.js add ton-nom
```

Caddy obtient et renouvelle seul le certificat. Sans `SITE_ADDRESS`, il sert `https://localhost` avec un certificat
local, que le navigateur signale.

## GKE

Remplace `MON-PROJET` et `blackbox.example.com`, ici et dans `deploy/k8s/gke`.

```sh
gcloud services enable container.googleapis.com artifactregistry.googleapis.com
gcloud artifacts repositories create blackbox --repository-format=docker --location=europe-west9
gcloud container clusters create-auto blackbox --region=europe-west9
gcloud container clusters get-credentials blackbox --region=europe-west9
gcloud compute addresses create blackbox --global     # fais pointer ton domaine vers cette adresse

R=europe-west9-docker.pkg.dev/MON-PROJET/blackbox
gcloud auth configure-docker europe-west9-docker.pkg.dev
docker build --target api -t $R/api:v1 . && docker push $R/api:v1
docker build --target migrate -t $R/migrate:v1 . && docker push $R/migrate:v1
docker build -t $R/analyzer:v1 apps/analyzer && docker push $R/analyzer:v1

kubectl apply -f deploy/k8s/base/namespace.yaml
npm run -s k8s:secret | kubectl create -f -
kubectl apply -k deploy/k8s/gke
kubectl -n blackbox exec -it deploy/api -- node apps/api/dist/cli/user.js add ton-nom
```

Pour tout arrêter et ne plus payer :

```sh
kubectl delete -k deploy/k8s/gke      # efface aussi les données
gcloud container clusters delete blackbox --region=europe-west9
gcloud compute addresses delete blackbox --global
```

### Un essai d'une journée, avec Datadog

Pour voir l'outil tourner sur un vrai GKE sans rien garder : pas de domaine, pas d'adresse publique, et une commande qui
supprime tout. Écrit et contrôlé en CI, **pas encore lancé sur un vrai projet**.

**Avant de commencer**

- Google Cloud : l'[essai gratuit](https://docs.cloud.google.com/free/docs/free-cloud-features) donne 300 $ pour 90 jours.
  Il demande une carte à l'inscription. Google indique ne rien facturer tant que tu ne passes pas toi-même en compte payant,
  mais peut bloquer un petit montant pour vérifier la carte.
- Datadog : [essai de 14 jours](https://www.datadoghq.com/free-datadog-trial/), puis une clé dans Organization Settings, API Keys.

**Le jour même**, dans [Cloud Shell](https://shell.cloud.google.com), un terminal dans le navigateur qui a déjà les outils :

```sh
git clone https://github.com/kalmossa/agent-blackbox && cd agent-blackbox
gcloud config set project MON-PROJET
bash scripts/gke-essai.sh up      # demande ton accord, puis la clé Datadog
```

Captures utiles : la page du cluster et ses charges de travail dans Google Cloud, `kubectl -n blackbox get pods`, puis dans
Datadog le service `blackbox-api` (APM) et une trace qui traverse HTTP, Kafka et PostgreSQL. Cache l'identifiant du projet et
ton adresse. `bash scripts/gke-essai.sh demo` renvoie des sessions fictives, pour avoir des courbes.

**Avant de fermer** :

```sh
bash scripts/gke-essai.sh down    # supprime tout, et montre ce qui resterait
```

## Brancher un poste sur l'outil déployé

Sur le poste où tourne l'agent, dans `.env` : `BLACKBOX_URL=https://ton-domaine` et la `BLACKBOX_API_KEY` du serveur.
C'est la bonne disposition : l'agent ne peut plus toucher ni à la base, ni au journal, ni aux comptes.

## Agent enquêteur

Désactivé tant que `INVESTIGATOR_MODEL` est vide. Avec Claude, la clé va dans un secret, jamais dans un fichier du dépôt :

```sh
kubectl -n blackbox create secret generic investigator \
  --from-literal=INVESTIGATOR_MODEL=claude-opus-5-6 --from-literal=ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY"
kubectl -n blackbox rollout restart deploy/api
```

Avec `compose.prod.yml`, les mêmes variables se mettent dans `.env`. Pour un modèle Ollama sur la même machine :
`INVESTIGATOR_URL=http://host.docker.internal:11434`.

## Datadog

L'API envoie des traces (HTTP, PostgreSQL, Kafka) et des chiffres : événements reçus, décisions, constats, temps
d'attente d'une personne. Ni commande, ni contenu de session : seulement des durées, des types et des identifiants.

1. Installe l'agent Datadog dans le cluster, avec sa clé.
2. Passe `DD_TRACE_ENABLED` à `true` dans `deploy/k8s/gke/api.yaml`, puis relance `kubectl apply -k deploy/k8s/gke`.

Vérifié face à un faux agent local qui affiche ce qu'il reçoit, pas encore avec un vrai compte.

## Ce que ce déploiement ne fait pas

- **Haute disponibilité** : une seule API, un seul Kafka. Une panne coupe l'outil, et la perte du disque de Kafka perd le
  journal. Les agents, eux, continuent.
- **Sauvegardes** : à ajouter avant tout usage sérieux.
- **Plusieurs instances de l'API** : il faudrait partager le direct et le compteur d'essais, avec Redis par exemple.
