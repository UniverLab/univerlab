#!/usr/bin/env bash
# Verify the agent-facing surface is live on a fresh Pages deployment.
#
# Shared by the site release (deploy-production.yml) and the site refresh
# (site-refresh.yml): one script, never a copy. Env: BASE is the deployment's
# own *.pages.dev URL — never univerlab.org, whose bot protection answers
# requests from datacenter IPs with a 403 challenge, which once looked like
# a missing middleware for two releases. The deployment URL serves exactly
# what was just uploaded, Functions included.
set -eo pipefail

# Checked against this deployment's own *.pages.dev URL, not
# univerlab.org: the zone's bot protection answers requests from
# datacenter IPs (GitHub runners included) with a 403 challenge
# (server-timing: chlray), which looked like a missing middleware
# for two releases. The deployment URL serves exactly what was
# just uploaded, Functions included.
BASE="${BASE%/}"
[ -n "$BASE" ] || { echo "::error::verify-live.sh needs BASE (the deployment URL)"; exit 1; }
# `wrangler pages deploy` returns before Pages promotes the new
# deployment onto the production domain, so every assertion here has
# to be able to wait. Without that, a green check means "the previous
# deploy was fine" and a red one may mean nothing at all — the first
# version of this step asserted the two Content-Types once and failed
# on a deploy whose result was correct seconds later.
expect_content_type() {
  url=$1
  expected=$2
  header=${3:-}
  for attempt in $(seq 1 15); do
    if [ -n "$header" ]; then
      ct=$(curl -sS -o /dev/null -w '%{content_type}' -H "$header" "$url" || true)
    else
      ct=$(curl -sS -o /dev/null -w '%{content_type}' "$url" || true)
    fi
    if [ "$ct" = "$expected" ]; then
      echo "ok: $url -> $ct"
      return 0
    fi
    echo "attempt $attempt: $url served '$ct', waiting for the deployment to go live"
    sleep 20
  done
  echo "::error::$url served Content-Type '$ct'; expected exactly '$expected'"
  # What the runner actually got: the POP (cf-ray), cache status and
  # Vary tell an edge or routing problem from a missing middleware.
  if [ -n "$header" ]; then
    curl -sS -D - -o /dev/null -H "$header" "$url" || true
  else
    curl -sS -D - -o /dev/null "$url" || true
  fi
  return 1
}

# The index advertises the skill URL. Read it only from the live
# deployment and wait for it like every assertion in this step:
# wrangler returns before Pages promotes the deployment, so an early
# read can be an empty body. A blank URL must never reach curl.
skill=""
wait_for_skill_url() {
  for attempt in $(seq 1 15); do
    body=$(curl -sS "$index" || true)
    url=$(printf '%s\n' "$body" | sed -n 's/.*"url": *"\([^"]*\)".*/\1/p' | head -1)
    url=${url//https:\/\/univerlab.org/$BASE}
    if [ -n "$url" ]; then
      skill=$url
      return 0
    fi
    echo "attempt $attempt: $index advertised no skill URL yet, waiting for the deployment to go live"
    sleep 20
  done
  echo "::error::$index advertised no skill URL after 15 attempts"
  return 1
}

# Content negotiation: the middleware has to be bundled and running.
# A missing Functions bundle is not a deploy error, which is how this
# shipped broken and stayed green for a week.
expect_content_type "$BASE/" \
  'text/markdown; charset=utf-8' 'Accept: text/markdown'

# Exact match, never a prefix: Pages applies every matching _headers
# rule and joins their values, so an overlapping rule produces
# 'application/json; charset=utf-8, text/markdown; charset=utf-8' —
# right prefix, unparseable value.
index="$BASE/.well-known/agent-skills/index.json"
expect_content_type "$index" 'application/json; charset=utf-8'

# And a skill taken from the index itself, so the assertion follows
# whatever the index actually advertises.
# The index advertises univerlab.org URLs; fetch the same path here.
wait_for_skill_url || exit 1
expect_content_type "$skill" 'text/markdown; charset=utf-8'
