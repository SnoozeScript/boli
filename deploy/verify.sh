#!/usr/bin/env bash
# Boli is a platform for creating and running multilingual phone surveys.
# Copyright (C) 2026 SnoozeScript
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published
# by the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

set -euo pipefail
export POSTGRES_PASSWORD=ci-only BETTER_AUTH_SECRET=isolated-test-token-for-boli-only-123456789 PUBLIC_URL=http://localhost:3308
export LIVE_CALLS=false DB_PORT=55438 WEB_PORT=3308
export TEST_DATABASE_URL="postgres://boli:$POSTGRES_PASSWORD@127.0.0.1:$DB_PORT/boli"
stack=(docker compose --project-name "boli-check-$$" -f compose.yml -f compose.local.yml)
cleanup() {
  if [[ $? -ne 0 ]]; then "${stack[@]}" logs --tail 40; fi
  "${stack[@]}" down --volumes
}
trap cleanup EXIT
"${stack[@]}" up -d --wait --wait-timeout 90 db
bun run check
cmp THIRD_PARTY_NOTICES.md dist/THIRD_PARTY_NOTICES.md || {
  echo "Browser notices are out of date. Run bun run notices and commit THIRD_PARTY_NOTICES.md." >&2
  exit 1
}
"${stack[@]}" up --build -d --wait --wait-timeout 120
base="http://127.0.0.1:$WEB_PORT"
curl -fsS "$base/api/health" | grep -q '"ready"'
curl -fsS "$base/THIRD_PARTY_NOTICES.md" | cmp - THIRD_PARTY_NOTICES.md
guide=$(curl -fsSL "$base/docs")
grep -Fq 'id="voice"' <<< "$guide"
grep -Fq 'src="/demo/feedback.mp4"' <<< "$guide"
for asset in guide.css guide.js footer.css; do
  grep -Fq "/docs/$asset?v=" <<< "$guide"
  curl -fsS "$base/docs/$asset" -o /dev/null
done
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/api/workspace/voice")" = 401
page=$(curl -fsS "$base/")
# Vite emits an entry script and may preload several shared chunks.
scripts=$(grep -Eo '/assets/[^"]+\.js' <<< "$page")
while IFS= read -r asset; do
  curl -fsS "$base$asset" -o /dev/null
done <<< "$scripts"
demo=$(curl -fsS "$base/demo/")
grep -Eq 'src="/demo/boli-demo\.mp4\?v=[0-9a-f]{12}"' <<< "$demo"
grep -Fq 'poster="/demo/poster.webp?v=' <<< "$demo"
test "$(curl -fsS -r 0-1 -o /dev/null -w '%{http_code} %{content_type} %{size_download}' "$base/demo/boli-demo.mp4")" = "206 video/mp4 2"
test "$(curl -fsS -r 0-1 -o /dev/null -w '%{http_code} %{content_type} %{size_download}' "$base/demo/feedback.mp4")" = "206 video/mp4 2"
for track in en hi feedback feedback-hi; do
  curl -fsS "$base/demo/$track.vtt" | grep -q '^WEBVTT'
done
walkthrough=$(curl -fsSL "$base/checkpoint3")
grep -Eq 'src="/checkpoint3/boli\.mp4\?v=[0-9a-f]{12}"' <<< "$walkthrough"
grep -Eq 'src="/checkpoint3/boli\.vtt\?v=[0-9a-f]{12}"' <<< "$walkthrough"
grep -Fq '/checkpoint3/player.css?v=' <<< "$walkthrough"
test "$(curl -fsS -r 0-1 -o /dev/null -w '%{http_code} %{content_type} %{size_download}' "$base/checkpoint3/boli.mp4")" = "206 video/mp4 2"
curl -fsS "$base/checkpoint3/boli.vtt" | grep -q '^WEBVTT'
curl -fsS "$base/checkpoint3/poster.webp" -o /dev/null
checkpoint=$(curl -fsSL "$base/checkpoint2")
grep -q '<video' <<< "$checkpoint"
for asset in player.css player.js poster.webp; do
  grep -Fq "/checkpoint2/$asset?v=" <<< "$checkpoint"
done
for clip in boli voice-test walkthrough; do
  test "$(curl -fsS -r 0-1 -o /dev/null -w '%{http_code} %{content_type} %{size_download}' "$base/checkpoint2/$clip.mp4")" = "206 video/mp4 2"
  curl -fsS "$base/checkpoint2/$clip.vtt" | grep -q '^WEBVTT'
done
for stage in draft edit save interview answers; do
  curl -fsS "$base/checkpoint2/$stage.webp" -o /dev/null
done
for icon in favicon.svg favicon.ico apple-touch-icon.png; do
  path=$(echo "$page" | grep -Eo 'href="[^"]+"' | grep -F "href=\"/$icon" | cut -d '"' -f 2)
  curl -fsS "$base$path" | cmp - "src/web/public/$icon"
done
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/.env")" = 404
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/api/workspace/data")" = 401
curl -fsS "$base/api/health" | grep -q "$(bun deploy/revision.ts)"
