#!/usr/bin/env bash
# Create or update the Provenance API on Azure Container Apps (Azure for Students, $0).
# Run from the repository root after `az login`:   bash scripts/azure/provision.sh
# Safe to run again: it updates what exists. Reads secrets from .env.cloud (never committed; set
# ENV_FILE to use another file) and never prints them. See docs/deploy.md for each value.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Git Bash would rewrite "/subscriptions/..." into a Windows path before az sees it.
export MSYS_NO_PATHCONV=1

GROUP=provenance-rg
ENVIRONMENT=provenance-env
APP=provenance-api
IDENTITY=provenance-github
IMAGE=ghcr.io/iamathulm/provenance-api:latest
REPO=iamathulm/provenance
ENV_FILE=${ENV_FILE:-.env.cloud}

fail() { echo "provision: $1" >&2; exit 1; }
[ -f "$ENV_FILE" ] || fail "create $ENV_FILE first (see docs/deploy.md)"
value() { sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1 | tr -d '\r'; }
for name in GROQ_API_KEY SESSION_SECRET DATABASE_URL QDRANT_URL QDRANT_API_KEY; do
  [ -n "$(value "$name")" ] || fail "missing $name in $ENV_FILE"
  # On Windows az runs through cmd.exe, which splits arguments at "&".
  case "$(value "$name")" in
    *"&"*) fail "$name contains '&'. For the Neon string, keep only ?sslmode=require (drop &channel_binding=require)." ;;
  esac
done
LOCATION=$(value AZURE_LOCATION); LOCATION=${LOCATION:-centralindia}
LIVE_URL=$(value LIVE_URL); LIVE_URL=${LIVE_URL%/}   # an Origin never ends with "/"
ORIGINS="[\"${LIVE_URL:-http://localhost:3000}\"]"
command -v az > /dev/null || fail "install the Azure CLI and run az login first (docs/deploy.md step 1)"

echo "Preparing the subscription (first run takes a few minutes)..."
az extension add --name containerapp --upgrade --only-show-errors --yes > /dev/null
for provider in Microsoft.App Microsoft.ManagedIdentity; do
  az provider register --namespace "$provider" --wait > /dev/null
done
# Reuse the group if it exists: Azure refuses to re-create it in another region, and its own
# region does not matter (every resource below names AZURE_LOCATION explicitly).
if ! az group show --name "$GROUP" > /dev/null 2>&1; then
  az group create --name "$GROUP" --location "$LOCATION" --only-show-errors > /dev/null
fi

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
  # Changes on every run, so each run starts a new revision that reads the current secrets.
  # (Express environments refuse --revision-suffix, the usual way to force one.)
  "PROVISIONED_AT=$(date -u +%Y%m%dT%H%M%SZ)"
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

# GitHub deploys through a user-assigned managed identity with a federated credential (OIDC, no
# stored password). Unlike an app registration it needs no directory permissions, which student
# tenants often withhold, only rights on this resource group.
echo "Letting GitHub Actions deploy (OIDC, no stored password)..."
SUBSCRIPTION=$(az account show --query id --output tsv)
TENANT=$(az account show --query tenantId --output tsv)
# Reuse it if it exists: its region is irrelevant (it only lets GitHub deploy), and Azure refuses
# to re-create a resource under the same name in another region.
if ! az identity show --name "$IDENTITY" --resource-group "$GROUP" > /dev/null 2>&1; then
  az identity create --name "$IDENTITY" --resource-group "$GROUP" --location "$LOCATION" \
    --only-show-errors > /dev/null
fi
CLIENT=$(az identity show --name "$IDENTITY" --resource-group "$GROUP" --query clientId --output tsv)
PRINCIPAL=$(az identity show --name "$IDENTITY" --resource-group "$GROUP" --query principalId --output tsv)
az role assignment create --assignee-object-id "$PRINCIPAL" --assignee-principal-type ServicePrincipal \
  --role Contributor --scope "/subscriptions/$SUBSCRIPTION/resourceGroups/$GROUP" \
  --only-show-errors > /dev/null
# GitHub signs the deploy job as "repo:OWNER/REPO:environment:production", or, for newer
# repositories, with the numeric IDs ("repo:OWNER@ID/REPO@ID:..."). Trust both forms.
credentials=("github-production=repo:$REPO:environment:production")
ids=$(gh api "repos/$REPO" --jq '"\(.owner.id) \(.id)"' 2> /dev/null || true)
if [ -n "$ids" ]; then
  read -r owner_id repo_id <<< "$ids"
  credentials+=("github-production-ids=repo:${REPO%%/*}@$owner_id/${REPO#*/}@$repo_id:environment:production")
else
  echo "  (GitHub CLI not found: if the deploy's Azure login fails, see docs/deploy.md step 6)"
fi
existing=$(az identity federated-credential list --identity-name "$IDENTITY" --resource-group "$GROUP" \
  --query "[].name" --output tsv)
for credential in "${credentials[@]}"; do
  name=${credential%%=*}
  grep -qx "$name" <<< "$existing" && continue
  az identity federated-credential create --name "$name" --identity-name "$IDENTITY" \
    --resource-group "$GROUP" --issuer https://token.actions.githubusercontent.com \
    --subject "${credential#*=}" --audiences api://AzureADTokenExchange --only-show-errors > /dev/null
done

cat << EOF

Done. API: https://$FQDN   (first request wakes it: up to a minute)
Add these to the GitHub "production" environment as secrets:
  AZURE_CLIENT_ID=$CLIENT
  AZURE_TENANT_ID=$TENANT
  AZURE_SUBSCRIPTION_ID=$SUBSCRIPTION
In Vercel, set API_ORIGIN=https://$FQDN (then redeploy). Once the Vercel URL is known, put it in
$ENV_FILE as LIVE_URL and run this script again so the API accepts requests from it.
EOF
