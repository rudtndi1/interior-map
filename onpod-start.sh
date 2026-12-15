#!/bin/sh
set -e

# DB 와 등록 자료(uploads)는 /workspace/data 에 두어 재배포에도 남게 한다.
DATA_ROOT=/workspace/data
if mkdir -p "$DATA_ROOT/uploads" 2>/dev/null; then
  if [ ! -f "$DATA_ROOT/app.db" ]; then
    cp /app/seed/app.db "$DATA_ROOT/app.db"
  fi
  rm -rf /app/data
  ln -s "$DATA_ROOT" /app/data
  mkdir -p /app/public
  rm -rf /app/public/uploads
  ln -s "$DATA_ROOT/uploads" /app/public/uploads
else
  mkdir -p /app/data/uploads /app/public/uploads
  if [ ! -f /app/data/app.db ]; then
    cp /app/seed/app.db /app/data/app.db
  fi
fi

# 키는 이미지에 넣지 않고 플랫폼 환경변수로만 받아 .env 파일로 옮긴다.
umask 077
: > /app/.env
for name in DATA_GO_KR_KEY KAKAO_REST_KEY KAKAO_JS_KEY AI_API_KEY AI_API_ENDPOINT AI_MODEL; do
  eval "value=\${$name:-}"
  if [ -n "$value" ]; then
    printf '%s=%s\n' "$name" "$value" >> /app/.env
  fi
done

exec python -m uvicorn backend.main:app --host 0.0.0.0 --port "${PORT:-8501}"
