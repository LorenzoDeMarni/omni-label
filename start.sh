#!/usr/bin/env bash
# start.sh — start the backend and frontend together
#
# Usage:
#   bash start.sh
#
# Starts:
#   - FastAPI backend  on http://localhost:8000  (override with BACKEND_PORT=...)
#   - Next.js frontend on http://localhost:3000  (override with FRONTEND_PORT=...)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"

# ── Verify install ────────────────────────────────────────────────────────────

if [ ! -d "$REPO_ROOT/.venv" ]; then
  error "Backend venv (.venv) not found. Run: bash install.sh"
  exit 1
fi

if [ ! -d "$REPO_ROOT/frontend/node_modules" ]; then
  error "Frontend node_modules not found. Run: bash install.sh"
  exit 1
fi

# ── Make sure the ports are free ──────────────────────────────────────────────
# A server left over from an earlier run of this script is stopped. Anything
# else on the port is left alone, and we explain how to use another port.

port_pid() {
  # lsof misses some listeners (e.g. Node on the IPv6 wildcard), so fall back to fuser.
  local pid=""
  if command -v lsof &>/dev/null; then
    pid="$(lsof -t -i "tcp:$1" -sTCP:LISTEN 2>/dev/null | head -n1 || true)"
  fi
  if [ -z "$pid" ] && command -v fuser &>/dev/null; then
    pid="$(fuser "$1/tcp" 2>/dev/null | awk '{print $1}' || true)"
  fi
  echo "$pid"
}

proc_is_ours() {
  local pid="$1" cwd=""
  ps -o args= -p "$pid" 2>/dev/null | grep -qF "$REPO_ROOT" && return 0
  if [ -r "/proc/$pid/cwd" ]; then
    cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
  elif command -v lsof &>/dev/null; then
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
  fi
  case "$cwd" in "$REPO_ROOT"*) return 0 ;; esac
  return 1
}

free_port() {
  local port="$1" var="$2" pid
  pid="$(port_pid "$port")"
  [ -z "$pid" ] && return 0

  if proc_is_ours "$pid"; then
    warn "Stopping a leftover Omni-Label server on port $port ..."
    kill "$pid" 2>/dev/null || true
    sleep 0.5
    return 0
  fi

  error "Port $port is already used by another program ($(ps -o comm= -p "$pid" 2>/dev/null || echo "PID $pid"))."
  echo ""
  echo "  Stop that program, or start Omni-Label on another port:"
  echo "    $var=$((port + 1)) bash start.sh"
  echo ""
  exit 1
}

free_port "$BACKEND_PORT" BACKEND_PORT
free_port "$FRONTEND_PORT" FRONTEND_PORT

# ── Export dataset env var ────────────────────────────────────────────────────

export OMNI_LABEL_DATASET="$REPO_ROOT/dataset"

# ── Start backend ─────────────────────────────────────────────────────────────

info "Starting backend on http://localhost:$BACKEND_PORT ..."
BACKEND_LOG="$REPO_ROOT/.backend.log"

"$REPO_ROOT/.venv/bin/uvicorn" app.main:app \
  --host 127.0.0.1 \
  --port "$BACKEND_PORT" \
  --app-dir "$REPO_ROOT/backend" \
  --log-level warning \
  > "$BACKEND_LOG" 2>&1 &

BACKEND_PID=$!
echo "$BACKEND_PID" > "$REPO_ROOT/.backend.pid"
info "Backend PID: $BACKEND_PID  (logs: .backend.log)"

# ── Start frontend ────────────────────────────────────────────────────────────

info "Starting frontend on http://localhost:$FRONTEND_PORT ..."
FRONTEND_LOG="$REPO_ROOT/.frontend.log"

# Clear stale build cache so Next.js always compiles fresh
rm -rf "$REPO_ROOT/frontend/.next"

cd "$REPO_ROOT/frontend"
NEXT_PUBLIC_API_BASE="http://localhost:$BACKEND_PORT/api/v1" \
  npm run dev -- --port "$FRONTEND_PORT" \
  > "$FRONTEND_LOG" 2>&1 &

FRONTEND_PID=$!
echo "$FRONTEND_PID" > "$REPO_ROOT/.frontend.pid"
cd "$REPO_ROOT"
info "Frontend PID: $FRONTEND_PID  (logs: .frontend.log)"

# ── Wait for backend to be ready ─────────────────────────────────────────────

info "Waiting for backend to become ready ..."
ATTEMPTS=0
MAX_ATTEMPTS=20
while [ $ATTEMPTS -lt $MAX_ATTEMPTS ]; do
  if curl -sf "http://localhost:$BACKEND_PORT/healthz" > /dev/null 2>&1; then
    break
  fi
  sleep 0.5
  ATTEMPTS=$((ATTEMPTS + 1))
done

if ! curl -sf "http://localhost:$BACKEND_PORT/healthz" > /dev/null 2>&1; then
  warn "Backend may not have started yet — check .backend.log"
else
  info "Backend is up."
fi

# ── Wait for frontend to be ready ────────────────────────────────────────────

info "Waiting for the labeler to compile ..."
ATTEMPTS=0
until curl -s -o /dev/null "http://localhost:$FRONTEND_PORT" 2>/dev/null; do
  if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
    error "The frontend stopped while starting. Last lines of .frontend.log:"
    tail -n 15 "$FRONTEND_LOG" >&2
    kill "$BACKEND_PID" 2>/dev/null || true
    exit 1
  fi
  ATTEMPTS=$((ATTEMPTS + 1))
  if [ $ATTEMPTS -ge 60 ]; then
    warn "The labeler is taking a while to start — check .frontend.log"
    break
  fi
  sleep 0.5
done

# ── Print summary ─────────────────────────────────────────────────────────────

echo ""
echo -e "${GREEN}${BOLD}════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}  Omni-Label Local is running!${NC}"
echo -e "${GREEN}${BOLD}════════════════════════════════════════════════════════${NC}"
echo ""
echo "  Labeler:  http://localhost:$FRONTEND_PORT"
echo "  Backend:  http://localhost:$BACKEND_PORT"
echo ""
echo "  Press Ctrl+C to stop both servers."
echo ""
echo -e "${YELLOW}  Logs:${NC}"
echo "    Backend:  tail -f .backend.log"
echo "    Frontend: tail -f .frontend.log"
echo ""

# ── Cleanup on Ctrl+C ─────────────────────────────────────────────────────────

cleanup() {
  echo ""
  info "Stopping servers ..."
  kill "$BACKEND_PID" 2>/dev/null || true
  kill "$FRONTEND_PID" 2>/dev/null || true
  rm -f "$REPO_ROOT/.backend.pid" "$REPO_ROOT/.frontend.pid"
  info "Done."
}
trap cleanup INT TERM

# Keep the script alive so Ctrl+C works
wait
