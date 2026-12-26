# Sourced by verify.sh before a UI run. This box fits one browser run at a time, so:
#   1. queue behind any other project's UI verify (one lock shared by every repo),
#   2. leave the claude-rc memory group, so its reaper cannot kill the test server,
#   3. wait until the ports are free and there is enough memory.
# A blocked run finds out in seconds, instead of after minutes of unit tests.
# VERIFY_WAIT_S: how long to wait in total (default 1800; 0 = fail at once).
# Same file in mcphee and mychelin; keep the copies identical.
verify_gate_deadline=0

# gate_scope <script> [args]: re-exec the script in its own memory-capped scope.
# Sessions run inside claude-rc.service, whose reaper SIGKILLs tool processes over
# 400 MB under memory pressure. That killed the test server mid-run on 19, 20 and
# 25 Dec 2026 and looked like flaky tests. In its own scope the run is left alone,
# and if it outgrows the cap the kernel kills the run, never a session.
gate_scope() {
  [[ -z "${VERIFY_SCOPED:-}" ]] || return 0
  export VERIFY_SCOPED=1 XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  systemd-run --user --scope --quiet --collect true 2>/dev/null || return 0
  exec systemd-run --user --scope --quiet --collect -p MemoryMax="${VERIFY_MEM:-2300M}" -p MemorySwapMax=512M -- bash "$@"
}

gate_busy_port() {
  local port
  for port in "$@"; do
    if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "$port"; return 0; fi
  done
  return 1
}
gate_free_mb() { awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo; }

# gate_wait <need_mb> [port...]
gate_wait() {
  local need="$1" reaped=0 said='' why port
  shift
  while :; do
    why=''
    if port="$(gate_busy_port "$@")"; then why="port $port is in use"
    elif (( $(gate_free_mb) < need )); then
      why="$(gate_free_mb) MB free, $need MB needed"
      # Idle Claude sessions are the usual cause; they reopen on their next message.
      # HEAVY_MB is set out of reach so this never kills another session's running tool.
      if ((!reaped)) && command -v claude-rc-reaper >/dev/null; then
        reaped=1
        CLAUDE_RC_PRESSURE_MB=1 CLAUDE_RC_TARGET_MB=1 CLAUDE_RC_HEAVY_MB=999999 claude-rc-reaper || true
        sleep 2; continue
      fi
    fi
    if [[ -z "$why" ]]; then return 0; fi
    if ((SECONDS >= verify_gate_deadline)); then echo "Verify blocked: $why." >&2; return 75; fi
    if [[ "$why" != "$said" ]]; then echo "Waiting: $why."; said="$why"; fi
    sleep 5
  done
}

# gate_enter <need_mb> [port...]: call once, in the main shell. Holds fd 9 until exit.
gate_enter() {
  verify_gate_deadline=$((SECONDS + ${VERIFY_WAIT_S:-1800}))
  exec 9>>"${VERIFY_LOCK:-/tmp/verify-ui-$(id -u).lock}"
  if ! flock -n 9; then
    echo "Waiting: another UI verify is running."
    if ! flock -w "${VERIFY_WAIT_S:-1800}" 9; then echo 'Verify blocked: another UI verify is still running.' >&2; return 75; fi
  fi
  gate_wait "$@"
}
