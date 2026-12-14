#!/bin/bash
# 로컬 정적 서버를 띄우고 같은 명령 안에서 playwright 스크립트를 돌린다 (백그라운드 프로세스가 명령 종료와 함께 죽는 환경 대응)
set -u
cd "$(dirname "$0")/.."
PORT="${PORT:-8811}"
python3 -m http.server "$PORT" --bind 127.0.0.1 >/tmp/http${PORT}.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
for i in $(seq 1 30); do
  if curl -s -o /dev/null "http://127.0.0.1:${PORT}/index.html"; then break; fi
  sleep 0.2
done
export LD_LIBRARY_PATH=/workspace/libroot/usr/lib/x86_64-linux-gnu:/workspace/libroot/lib/x86_64-linux-gnu
export ARCHIVE_URL="http://127.0.0.1:${PORT}/"
python3 "$@"
