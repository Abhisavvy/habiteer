#!/bin/bash
# Nightly database backup (review follow-ups). Run by launchd from
# ~/Library/LaunchAgents/com.habiteer.backup.plist at 02:13; a night the Mac
# slept through runs at the next wake. Keeps the newest 14 backups.
#
# Load:    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.habiteer.backup.plist
# Run now: launchctl kickstart gui/$(id -u)/com.habiteer.backup
# Stop:    launchctl bootout gui/$(id -u)/com.habiteer.backup
set -euo pipefail
cd "$(dirname "$0")/.."
export NVM_DIR="$HOME/.nvm"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
unset NODE_ENV

echo "== $(date '+%Y-%m-%d %H:%M:%S') backup"
npm run --silent db:backup

KEEP=14
ls -1t backups/habiteer-*.json 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -- "$old"
  echo "pruned $old"
done
