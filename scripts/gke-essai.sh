#!/usr/bin/env bash
# Une journée sur un vrai GKE avec Datadog, puis plus rien. À lancer dans Google Cloud Shell, qui a déjà tous les outils.
#   bash scripts/gke-essai.sh up      crée le cluster, déploie, envoie des sessions fictives
#   bash scripts/gke-essai.sh down    supprime tout ce que « up » a créé, et montre ce qui resterait
set -euo pipefail
cd "$(dirname "$0")/.."
REGION=europe-west9
PROJECT=$(gcloud config get-value project 2> /dev/null)
[ -n "$PROJECT" ] || { echo "Aucun projet choisi : gcloud config set project MON-PROJET"; exit 1; }
IMAGES="$REGION-docker.pkg.dev/$PROJECT/blackbox"

confirm() {
  read -rp "$1 Écris oui pour continuer : " answer
  [ "$answer" = oui ] || { echo "Rien n'a été fait."; exit 1; }
}

up() {
  confirm "Projet $PROJECT : cette commande crée un cluster, des disques et des images, payés par le crédit d'essai s'il est actif, sinon facturés."
  read -rp "Site Datadog (l'adresse de ton compte, par exemple datadoghq.eu) : " site
  read -rsp "Clé d'API Datadog (elle ne s'affiche pas) : " key; echo
  [ -n "$site" ] && [ -n "$key" ] || { echo "Il faut le site et la clé."; exit 1; }

  gcloud services enable container.googleapis.com artifactregistry.googleapis.com
  gcloud artifacts repositories describe blackbox --location="$REGION" > /dev/null 2>&1 ||
    gcloud artifacts repositories create blackbox --repository-format=docker --location="$REGION"
  gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet
  docker build --target api -t "$IMAGES/api:v1" . && docker push "$IMAGES/api:v1"
  docker build --target migrate -t "$IMAGES/migrate:v1" . && docker push "$IMAGES/migrate:v1"
  docker build -t "$IMAGES/analyzer:v1" apps/analyzer && docker push "$IMAGES/analyzer:v1"

  gcloud container clusters describe blackbox --region="$REGION" > /dev/null 2>&1 ||
    gcloud container clusters create-auto blackbox --region="$REGION"
  gcloud container clusters get-credentials blackbox --region="$REGION"

  kubectl create namespace datadog --dry-run=client -o yaml | kubectl apply -f -
  # Par l'entrée standard : la clé n'apparaît ni dans l'historique ni dans la liste des programmes.
  printf %s "$key" | kubectl -n datadog create secret generic datadog-key --from-file=api-key=/dev/stdin --dry-run=client -o yaml | kubectl apply -f -
  helm repo add datadog https://helm.datadoghq.com --force-update
  helm upgrade --install datadog datadog/datadog -n datadog -f deploy/k8s/datadog-values.yaml --set datadog.site="$site"

  kubectl apply -f deploy/k8s/base/namespace.yaml
  kubectl -n blackbox get secret blackbox > /dev/null 2>&1 || node scripts/k8s-secret.mjs | kubectl create -f -
  kubectl kustomize deploy/k8s/gke-essai | sed "s#/MON-PROJET/#/$PROJECT/#" | kubectl apply -f -
  for w in statefulset/postgres statefulset/kafka deploy/api deploy/analyzer; do
    kubectl -n blackbox rollout status "$w" --timeout=900s # Autopilot crée les machines à la demande
  done
  demo
  kubectl -n blackbox get pods -o wide
  echo "C'est en ligne. Les traces arrivent dans Datadog (APM, service blackbox-api) en quelques minutes."
  echo "QUAND TU AS FINI : bash scripts/gke-essai.sh down"
}

demo() {
  kubectl -n blackbox port-forward service/api 4100:80 > /dev/null &
  tunnel=$!
  trap 'kill "$tunnel" 2> /dev/null || true' EXIT
  timeout 60 sh -c 'until curl -sf http://127.0.0.1:4100/health > /dev/null; do sleep 1; done'
  BLACKBOX_URL=http://127.0.0.1:4100 \
    BLACKBOX_API_KEY=$(kubectl -n blackbox get secret blackbox -o jsonpath='{.data.BLACKBOX_API_KEY}' | base64 -d) \
    node sensors/demo.mjs
}

down() {
  confirm "Projet $PROJECT : cette commande supprime le cluster « blackbox », ses données et ses images. C'est définitif."
  if gcloud container clusters describe blackbox --region="$REGION" > /dev/null 2>&1; then
    gcloud container clusters get-credentials blackbox --region="$REGION"
    # D'abord les espaces de noms : les disques partent avec eux. Supprimer le cluster seul les laisserait, et ils coûtent.
    kubectl delete namespace blackbox datadog --ignore-not-found --timeout=600s
    gcloud container clusters delete blackbox --region="$REGION" --quiet
  fi
  gcloud artifacts repositories delete blackbox --location="$REGION" --quiet || true
  echo "Ce qui reste dans le projet (les deux listes doivent être vides) :"
  gcloud container clusters list
  gcloud compute disks list
}

case "${1:-}" in
  up | demo | down) "$1" ;;
  *) sed -n '2,4p' "$0"; exit 1 ;;
esac
