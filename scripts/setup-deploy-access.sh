#!/usr/bin/env bash
# One-time setup, run by the project owner in Google Cloud Shell.
# Lets GitHub Actions deploy Firebase Hosting from this repository's main
# branch, and nothing else. No key is created, so there is no secret to store.
set -euo pipefail

PROJECT=calorie-tracker-2da40
REPO_ID=1229166291 # sagarharia0/calorie-tracking; an ID can't be reused if the name changes
ACCOUNT="github-hosting@$PROJECT.iam.gserviceaccount.com"

NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  --project="$PROJECT"

gcloud iam service-accounts create github-hosting \
  --project="$PROJECT" --display-name="GitHub: deploy Hosting"

gcloud iam workload-identity-pools create github \
  --project="$PROJECT" --location=global --display-name="GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc calorie-tracking \
  --project="$PROJECT" --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main'"

# A new service account can take a few seconds to become visible.
sleep 15

gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:$ACCOUNT" --role=roles/firebasehosting.admin --condition=None >/dev/null

gcloud iam service-accounts add-iam-policy-binding "$ACCOUNT" \
  --project="$PROJECT" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID" >/dev/null

echo "Done. Merges to main can now deploy the site."
