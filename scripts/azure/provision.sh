#!/usr/bin/env bash
# Create or update the Provenance API on Azure Container Apps (Azure for Students, $0).
# Run from the repository root after `az login`:   bash scripts/azure/provision.sh
# Safe to run again: it updates what exists. Reads secrets from .env.cloud (never committed) and
# never prints them. See docs/deploy.md for where each value comes from.
set -euo pipefail
cd "$(dirname "$0")/../.."

GROUP=provenance-rg
ENVIRONMENT=provenance-env
APP=provenance-api
IMAGE=ghcr.io/iamathulm/provenance-api:latest
REPO=iamathulm/provenance

[ -f .env.cloud ] || { echo "Create .env.cloud first (see docs/deploy.md)." >&2; exit 1; }
value() { sed -n "s/^$1=//p" .env.cloud | head -n 1 | tr -d '\r'; }
for name in GROQ_API_KEY SESSION_SECRET DATABASE_URL QDRANT_URL QDRANT_API_KEY; do
  [ -n "$(value "$name")" ] || { echo "Missing $name in .env.cloud" >&2; exit 1; }
done
LOCATION=$(value AZURE_LOCATION); LOCATION=${LOCATION:-centralindia}
LIVE_URL=$(value LIVE_URL)
ORIGINS="[\"${LIVE_URL:-http://localhost:3000}\"]"

echo "Preparing the subscription (first run takes a few minutes)..."
az extension add --name containerapp --upgrade --only-show-errors --yes > /dev/null
az provider register --namespace Microsoft.App --wait > /dev/null
az group create --name "$GROUP" --location "$LOCATION" --only-show-errors > /dev/null

if ! az containerapp env show --name "$ENVIRONMENT" --resource-group "$GROUP" > /dev/null 2>&1; then
  echo "Creating the Container Apps environment (no log workspace: nothing billed for logs)..."
  az containerapp env create --name "$ENVIRONMENT" --resource-group "$GROUP" \
    --location "$LOCATION" --logs-destination none --only-show-errors > /dev/null
fi

secrets=(
  "groq-api-key=$(value GROQ_API_KEY)"
  "session-secret=$(value SESSION_SECRET)"
  "database-url=$(value DATABASE_URL)"
  "qdrant-url=$(value QDRANT_URL)"
  "qdrant-api-key=$(value QDRANT_API_KEY)"
)
env_vars=(
  "GROQ_API_KEY=secretref:groq-api-key"
  "SESSION_SECRET=secretref:session-secret"
  "DATABASE_URL=secretref:database-url"
  "QDRANT_URL=secretref:qdrant-url"
  "QDRANT_API_KEY=secretref:qdrant-api-key"
  "APP_ENV=production"
  "DEMO_MODE=true"
  "FORWARDED_HOPS=2"
  "EXPOSE_METRICS=false"
  "QDRANT_COLLECTION=chunks"
  "ALLOWED_ORIGINS=$ORIGINS"
)

if az containerapp show --name "$APP" --resource-group "$GROUP" > /dev/null 2>&1; then
  echo "Updating $APP..."
  az containerapp secret set --name "$APP" --resource-group "$GROUP" \
    --secrets "${secrets[@]}" --only-show-errors > /dev/null
  az containerapp update --name "$APP" --resource-group "$GROUP" \
    --set-env-vars "${env_vars[@]}" --only-show-errors > /dev/null
else
  echo "Creating $APP (1 vCPU, 2 GiB, scales to zero)..."
  az containerapp create --name "$APP" --resource-group "$GROUP" --environment "$ENVIRONMENT" \
    --image "$IMAGE" --command provenance --args cloud \
    --cpu 1.0 --memory 2.0Gi --min-replicas 0 --max-replicas 1 \
    --ingress external --target-port 8000 \
    --secrets "${secrets[@]}" --env-vars "${env_vars[@]}" --only-show-errors > /dev/null
fi
FQDN=$(az containerapp show --name "$APP" --resource-group "$GROUP" \
  --query properties.configuration.ingress.fqdn --output tsv)

echo "Letting GitHub Actions deploy (OIDC, no stored password)..."
SUBSCRIPTION=$(az account show --query id --output tsv)
TENANT=$(az account show --query tenantId --output tsv)
CLIENT=$(az ad app list --display-name provenance-github --query "[0].appId" --output tsv)
if [ -z "$CLIENT" ]; then
  CLIENT=$(az ad app create --display-name provenance-github --query appId --output tsv)
  az ad sp create --id "$CLIENT" --only-show-errors > /dev/null
fi
az role assignment create --assignee "$CLIENT" --role Contributor \
  --scope "/subscriptions/$SUBSCRIPTION/resourceGroups/$GROUP" --only-show-errors > /dev/null
if [ -z "$(az ad app federated-credential list --id "$CLIENT" --query "[?name=='github-production'].name" --output tsv)" ]; then
  az ad app federated-credential create --id "$CLIENT" --parameters "{
    \"name\": \"github-production\",
    \"issuer\": \"https://token.actions.githubusercontent.com\",
    \"subject\": \"repo:$REPO:environment:production\",
    \"audiences\": [\"api://AzureADTokenExchange\"]
  }" --only-show-errors > /dev/null
fi

cat << EOF

Done. API: https://$FQDN   (first request wakes it: up to a minute)
Add these to the GitHub "production" environment as secrets (not secret values, but keep them there):
  AZURE_CLIENT_ID=$CLIENT
  AZURE_TENANT_ID=$TENANT
  AZURE_SUBSCRIPTION_ID=$SUBSCRIPTION
In Vercel, set API_ORIGIN=https://$FQDN (then redeploy). Once the Vercel URL is known, put it in
.env.cloud as LIVE_URL and run this script again so the API accepts requests from it.
EOF
