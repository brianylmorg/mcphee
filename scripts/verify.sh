#!/usr/bin/env bash
set -euo pipefail

level="${1:-}"
if [[ "$level" == look && "$#" -le 2 ]]; then
  # Screenshots only, for agreeing on how a change looks. Not verification: it skips
  # typecheck and unit tests, and reports to .verify/look.json, never last.json.
  look="${2:-fresh-day}"
  export VERIFY_REPORT=.verify/look.json
elif [[ "$#" != 1 || ( "$level" != fast && "$level" != ui ) ]]; then
  echo 'Usage: bash scripts/verify.sh <fast|ui|look [fixture name]>' >&2
  exit 2
fi
if [[ "$level" != fast ]]; then
  source "$(dirname "${BASH_SOURCE[0]}")/verify-gate.sh"
  gate_scope "${BASH_SOURCE[0]}" "$@"
fi
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Override inherited remote credentials before starting ANY verification child.
# Next's dotenv loader respects already-set process variables, including the empty token.
export TURSO_DATABASE_URL='file:/tmp/mcphee-verify-uninitialized.sqlite'
export TURSO_AUTH_TOKEN=''
unset MCPHEE_DASHBOARD_FIXTURE_DB
export NEXT_TELEMETRY_DISABLED=1
export NODE_OPTIONS='--max-old-space-size=1024'
# Every test file is its own process; let them share parsed libraries.
export NODE_COMPILE_CACHE="$PWD/.verify/cache/node"
# Databases go in RAM: on this disk, fsyncs cost the unit tests more than the tests themselves.
ram_dir=/dev/shm; [[ -w "$ram_dir" ]] || ram_dir=/tmp
verify_tmp="$(mktemp -d "$ram_dir/mcphee-verify-XXXXXXXX")"
export TURSO_DATABASE_URL="file:$verify_tmp/db.sqlite"
export MCPHEE_TEST_DB_DIR="$verify_tmp"
cp next-env.d.ts "$verify_tmp/next-env.d.ts" 2>/dev/null || true
server_pid=''
active_step=''
active_log=''
active_started=0
mkdir -p .verify/logs .verify/shots
node scripts/verify-report.mjs start "$level"

cleanup() {
  local code=$?
  trap - EXIT INT TERM
  if [[ -n "$server_pid" ]]; then
    # The detached group includes pnpm, Next, and its server worker.
    kill -TERM -- "-$server_pid" 2>/dev/null || true
    for ((i=0; i<30; i++)); do
      if ! kill -0 -- "-$server_pid" 2>/dev/null; then break; fi
      sleep 0.1
    done
    kill -KILL -- "-$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  if [[ -n "$active_step" ]]; then
    node scripts/verify-report.mjs step "$active_step" fail "$((SECONDS-active_started))" "$active_log"
  fi
  # `next build` rewrites this tracked file; put it back so a run never dirties the tree.
  if [[ -f "$verify_tmp/next-env.d.ts" ]]; then cp "$verify_tmp/next-env.d.ts" next-env.d.ts; fi
  rm -rf -- "$verify_tmp"
  node scripts/verify-report.mjs finish "$code"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

assert_file_db() {
  if [[ "${TURSO_DATABASE_URL:-}" != file:* ]]; then
    echo 'Refusing verification: TURSO_DATABASE_URL must start with file:; remote databases are forbidden.' >&2
    return 3
  fi
}

step() {
  active_step="$1"
  active_log=".verify/logs/$1.log"
  active_started=$SECONDS
  shift
  assert_file_db
  echo "Running $active_step…"
  local code=0
  "$@" >"$active_log" 2>&1 9>&- || code=$?
  cat "$active_log"
  local status=pass
  if ((code != 0)); then status=fail; fi
  node scripts/verify-report.mjs step "$active_step" "$status" "$((SECONDS-active_started))" "$active_log"
  active_step=''
  return "$code"
}

assert_file_db
if [[ "$level" != fast ]]; then
  # Queue, ports and memory first: a run that cannot finish should not spend minutes finding out.
  gate_started=$SECONDS; gate_code=0
  need_mb="${VERIFY_NEED_MB:-1800}" # what `capped` demands before it starts a build
  gate_enter "$need_mb" 3217 || gate_code=$?
  node scripts/verify-report.mjs step gate "$( ((gate_code)) && echo fail || echo pass)" "$((SECONDS-gate_started))" -
  if ((gate_code)); then exit "$gate_code"; fi
fi
if [[ "$level" != look ]]; then
step typecheck node scripts/verify-typecheck.mjs
# Includes the dashboard tests: each sets its own database URL, so `pnpm test:dashboard` would only repeat them.
step test pnpm test
if [[ -f scripts/feature-map-check.mjs ]]; then
  step feature-map node scripts/feature-map-check.mjs
else
  echo 'Feature map check skipped: scripts/feature-map-check.mjs is absent.' > .verify/logs/feature-map.log
  node scripts/verify-report.mjs step feature-map skip 0 .verify/logs/feature-map.log
fi
fi

if [[ "$level" != fast ]]; then
  # migrate.ts applies every additive schema, then recreates dashboard_version triggers.
  step migrate pnpm db:migrate
  # Fail before launching if the fixed port is already occupied; never test somebody else's server.
  step port node -e 'const s=require("node:net").createServer(); s.once("error",()=>{console.error("Port 3217 is occupied; stop the existing server first.");process.exitCode=1}); s.listen(3217,"127.0.0.1",()=>s.close())'
  # Test the production build. `next dev` compiles on demand, and under load the browser gave up
  # waiting for a chunk (ChunkLoadError in layout.tsx), which looked like a flaky test.
  # Memory can drop while the unit tests run, so wait for it again rather than fail here.
  gate_wait "$need_mb" || exit "$?"
  # The build repeats the typecheck. Skip that only when ours was fully clean: an excused
  # pre-existing error must still face the build, as it will on Vercel.
  types_done=0
  if [[ "$level" == look ]] || ! grep -q 'error TS' .verify/logs/typecheck.log; then types_done=1; fi
  build_app() {
    MCPHEE_VERIFY_TYPES_DONE="$types_done" capped pnpm exec next build --webpack
  }
  step build build_app
  start_server() {
    assert_file_db
    setsid env NODE_ENV=production pnpm exec next start --hostname 127.0.0.1 --port 3217 > .verify/logs/server.log 2>&1 &
    server_pid=$!
    for ((i=0; i<90; i++)); do
      if ! kill -0 "$server_pid" 2>/dev/null; then
        echo 'Next exited before readiness. See .verify/logs/server.log.' >&2
        return 1
      fi
      if curl --silent --fail --max-time 2 http://127.0.0.1:3217/api/version > /dev/null; then return 0; fi
      sleep 1
    done
    echo 'Timed out waiting for Next; see .verify/logs/server.log.' >&2
    return 1
  }
  step server start_server
  # A new UI run must not leave old fixture screenshots looking like fresh evidence.
  [[ "$level" == look ]] || rm -f .verify/shots/{fresh-day,sick-episode,childcare-checked-in,milk-bank,breastfeed-timer}.png
  if [[ "$level" == look ]]; then
    touch "$verify_tmp/look-started"
    step playwright pnpm exec playwright test -g "$look"
    find "$PWD/.verify/shots" -name '*.png' -newer "$verify_tmp/look-started"
  else
    step playwright pnpm exec playwright test
  fi
fi
