# 1) 프런트엔드 빌드 (Vite + React)
FROM node:20-alpine AS web

WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

# 2) 백엔드 + 빌드 결과 서빙 (FastAPI + uvicorn)
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1
ENV PORT=8501

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY backend ./backend
COPY --from=web /web/dist ./dist
COPY data/app.db /app/seed/app.db
COPY data/homepages.json /app/homepages.json
COPY onpod-start.sh /app/onpod-start.sh
RUN chmod 755 /app/onpod-start.sh

EXPOSE 8501

CMD ["/bin/sh", "/app/onpod-start.sh"]
