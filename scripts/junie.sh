#!/usr/bin/env bash
# Run one bounded Junie CLI task headlessly and log it.
# usage: scripts/junie.sh "<task>"
# Claude Code calls this wrapper, never raw `junie`.
# Note: Junie 26.10 has no --trust-project / --log-prompt-usage flags; JSON output
# is captured instead so each run's session id and result are on record.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# -lt 1 || -z "$1" ]]; then
  echo "usage: scripts/junie.sh \"<task>\"" >&2
  exit 2
fi

mkdir -p docs/junie-runs
ts=$(date +%Y%m%d-%H%M%S)
log="docs/junie-runs/$ts.log"

printf '\n## Junie run %s\n**Task:** %s\n**Log:** `%s`\n**Outcome:** _pending review_\n' \
  "$ts" "$1" "$log" >> docs/AI_WORKFLOW_LOG.md

auth=()
if [[ -n "${JUNIE_API_KEY:-}" ]]; then auth=(--auth="$JUNIE_API_KEY"); fi

junie ${auth[@]+"${auth[@]}"} --skip-update-check --project="$PWD" \
  --output-format=json --json-output-file="docs/junie-runs/$ts.json" \
  --task "$1" 2>&1 | tee "$log"

# Append session id, files changed and cost from Junie's JSON output to the workflow log.
python3 - "docs/junie-runs/$ts.json" >> docs/AI_WORKFLOW_LOG.md <<'PY' || true
import ast, json, sys
d = json.load(open(sys.argv[1]))
u = d.get("llmUsage") or []
if isinstance(u, str):
    u = ast.literal_eval(u)
cost = sum(float(m.get("cost") or 0) for m in u)
models = ", ".join(sorted({m.get("model", "?") for m in u}))
files = [c.get("path", str(c)) if isinstance(c, dict) else str(c) for c in d.get("changes") or []]
print(f"**Session:** `{d.get('sessionId')}` · **Models:** {models} · **Cost:** ${cost:.2f}")
print(f"**Files changed by Junie:** {', '.join(files) or 'none'}")
PY
