#!/usr/bin/env bash
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$RAIZ/.run"

for arquivo in "$RUN_DIR"/*.pid; do
  [[ -f "$arquivo" ]] || continue
  pid="$(cat "$arquivo")"
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
    echo "Sinal de encerramento enviado: $(basename "$arquivo" .pid)"
  fi
  rm -f "$arquivo"
done

(cd "$RAIZ" && docker compose stop)
echo "Containers e servicos Node encerrados."
