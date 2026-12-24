#!/usr/bin/env bash
# Run one bounded Junie CLI job headlessly and log it. Claude Code calls this, never raw `junie`.
# usage: scripts/junie.sh "<task>"                          build task (new session)
#        scripts/junie.sh review "<what to review>"         read-only code review
#        scripts/junie.sh continue <session-id> "<task>"    follow up in an earlier session
# Standing rules (license, scope, tests) live in AGENTS.md, which Junie loads itself.
set -euo pipefail
cd "$(dirname "$0")/.."

usage() { sed -n '3,5p' "scripts/junie.sh" | sed 's/^# //' >&2; exit 2; }

mode=task; extra=()
case "${1:-}" in
  review)   mode=review; extra=(--review); shift; [[ $# -eq 1 ]] || usage ;;
  continue) mode=continue; [[ $# -eq 3 && -n "$2" ]] || usage; extra=(--session-id="$2"); shift 2 ;;
esac
[[ $# -eq 1 && -n "$1" ]] || usage

mkdir -p docs/junie-runs
ts=$(date +%Y%m%d-%H%M%S)
log="docs/junie-runs/$ts.log"

printf '\n## Junie run %s\n**Mode:** %s\n**Task:** %s\n**Log:** `%s`\n**Outcome:** _pending review_\n' \
  "$ts" "$mode" "$1" "$log" >> docs/AI_WORKFLOW_LOG.md

auth=()
if [[ -n "${JUNIE_API_KEY:-}" ]]; then auth=(--auth="$JUNIE_API_KEY"); fi

junie ${auth[@]+"${auth[@]}"} ${extra[@]+"${extra[@]}"} --skip-update-check --project="$PWD" \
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
files = [c.get("afterRelativePath") or c.get("beforeRelativePath") or c.get("path") or "?" if isinstance(c, dict) else str(c)
         for c in d.get("changes") or []]
print(f"**Session:** `{d.get('sessionId')}` · **Models:** {models} · **Cost:** ${cost:.2f}")
print(f"**Files changed by Junie:** {', '.join(files) or 'none'}")
PY
