#!/usr/bin/env bash
# Upload a built static site to S3 and refresh CloudFront.
# Usage: infra/sync-site.sh <dist-dir> <bucket> <distribution-id> [--dry-run]
set -euo pipefail

[ $# -ge 3 ] || { sed -n '2,3p' "$0" >&2; exit 2; }
DIST="$1" BUCKET="${2:?bucket name is empty}" DISTRIBUTION="${3:?distribution id is empty}"
DRY_RUN="${4:-}"
[ -s "$DIST/index.html" ] || { echo "no index.html in $DIST; refusing to sync" >&2; exit 1; }

REMOTE="${SITE_REMOTE:-:s3,provider=AWS,env_auth=true,region=us-east-1}:$BUCKET"
# --checksum: Astro rewrites every file on each build, so mtimes are useless.
FLAGS=(--checksum --s3-no-check-bucket --transfers 32 --checkers 64 --stats-one-line --stats 30s -v)
[ -z "$DRY_RUN" ] || FLAGS+=("$DRY_RUN")

ASSETS="Cache-Control: public, max-age=31536000, immutable"
SEARCH="Cache-Control: public, max-age=3600"
PAGES="Cache-Control: public, max-age=0, s-maxage=86400, must-revalidate"

# New assets go up before the pages that use them; stale ones are removed last.
[ ! -d "$DIST/_astro" ] || rclone copy "$DIST/_astro" "$REMOTE/_astro" "${FLAGS[@]}" --header-upload "$ASSETS"
[ ! -d "$DIST/pagefind" ] || rclone sync "$DIST/pagefind" "$REMOTE/pagefind" "${FLAGS[@]}" --header-upload "$SEARCH"
rclone sync "$DIST" "$REMOTE" "${FLAGS[@]}" --delete-after --header-upload "$PAGES" \
  --exclude '/_astro/**' --exclude '/pagefind/**'
[ ! -d "$DIST/_astro" ] || rclone sync "$DIST/_astro" "$REMOTE/_astro" "${FLAGS[@]}" --header-upload "$ASSETS"

if [ -z "$DRY_RUN" ] && [ "$DISTRIBUTION" != none ]; then
  aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION" --paths '/*' \
    --query Invalidation.Id --output text
fi
