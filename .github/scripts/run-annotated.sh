#!/usr/bin/env bash
# Run a CI test command and, on failure, surface the relevant output as a
# GitHub Actions error annotation plus a step summary. Annotations are
# readable through the public check-runs API, so failures can be diagnosed
# without downloading job logs or artifacts.
#
# Usage: run-annotated.sh "<label>" -- <command> [args...]
# Optional env: ANNOTATE_FILES - space-separated result files (e.g. JSON
# reports) whose contents are included in the failure excerpt when present.
set -uo pipefail

label="${1:-command}"
shift || true
if [ "${1:-}" = "--" ]; then shift; fi

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

"$@" 2>&1 | tee "$log"
code="${PIPESTATUS[0]}"

if [ "$code" -ne 0 ]; then
  excerpt="$(
    {
      echo "exit code: $code"
      echo "--- lines matching fail/error/timeout (last 40) ---"
      grep -iE 'fail|error|reject|diagnostic|assert|timeout|timed out|exception|not found|blocked' "$log" | tail -n 40 || true
      echo "--- last 60 lines of output ---"
      tail -n 60 "$log"
      for f in ${ANNOTATE_FILES:-}; do
        if [ -f "$f" ]; then
          echo "--- $f ---"
          head -c 3000 "$f"
          echo
        fi
      done
    } | tail -c 7000
  )"

  # Escape for the ::error:: workflow command (data part).
  escaped="${excerpt//%/%25}"
  escaped="${escaped//$'\r'/%0D}"
  escaped="${escaped//$'\n'/%0A}"
  title="${label//%/%25}"
  title="${title//:/%3A}"
  title="${title//,/%2C}"
  echo "::error title=${title} failed::${escaped}"

  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    {
      echo "### ❌ ${label} failed (exit ${code})"
      echo
      echo '```text'
      # Avoid breaking out of the code fence.
      printf '%s\n' "${excerpt//\`\`\`/---}"
      echo '```'
    } >> "$GITHUB_STEP_SUMMARY"
  fi
fi

exit "$code"
