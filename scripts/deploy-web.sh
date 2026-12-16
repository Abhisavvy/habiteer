#!/usr/bin/env bash
# Builds Habiteer for the web and publishes it to GitHub Pages (the gh-pages
# branch), at https://abhisavvy.github.io/habiteer/. The desktop view.
#
#   npm run web:deploy
#
# Only EXPO_PUBLIC_* values reach the bundle: the Supabase URL and anon key,
# which ship in the app anyway. User data stays behind sign-in and RLS.
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

WEB_BASE_URL=/habiteer EXPO_PUBLIC_WEB_BASE_URL=/habiteer npx expo export --platform web --output-dir "$OUT" --clear
# GitHub Pages serves 404.html for unknown paths, so deep links reach the app's router.
cp "$OUT/index.html" "$OUT/404.html"
# Without this, Pages runs Jekyll, which drops the _expo/ folder.
touch "$OUT/.nojekyll"

cd "$OUT"
git init -q -b gh-pages
git add -A
git commit -q -m "Deploy web $(date -u +%Y-%m-%dT%H:%MZ)"
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push -q -f "$REMOTE" gh-pages
echo "Published. It is live at https://abhisavvy.github.io/habiteer/ within a minute or two."
