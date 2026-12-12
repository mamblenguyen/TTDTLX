# syntax=docker/dockerfile:1.7
# Một Dockerfile, hai image: --target api  |  --target web
# Giữ nguyên cấu trúc thư mục /app/apps/... vì mã API tìm docs/legal-rules.json theo đường dẫn tương đối.

FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------- Cài phụ thuộc (cache theo lockfile) ----------
FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci

# ---------- Build API ----------
FROM deps AS build-api
COPY apps/api apps/api
RUN npm run build -w apps/api

# ---------- Build Web ----------
# API_URL được "đóng" vào rewrites của Next lúc build -> trong compose API luôn là http://api:4000
FROM deps AS build-web
ARG API_URL=http://api:4000
ARG SITE_NAME="Trung tâm đào tạo lái xe"
ENV API_URL=${API_URL} SITE_NAME=${SITE_NAME} NEXT_TELEMETRY_DISABLED=1
COPY apps/web apps/web
RUN npm run build -w apps/web

# ---------- Runtime: API ----------
FROM base AS api
ENV NODE_ENV=production PORT=4000 UPLOAD_DIR=/data/uploads
COPY --chown=node:node --from=build-api /app/node_modules ./node_modules
COPY --chown=node:node --from=build-api /app/package.json ./package.json
# Chép cả thư mục apps/api (gồm apps/api/node_modules: npm có thể không "hoist" một số gói, vd. web-push)
COPY --chown=node:node --from=build-api /app/apps/api ./apps/api
COPY --chown=node:node docs/legal-rules.json ./docs/legal-rules.json
# Không còn `chown -R /app` (lệnh đó chép lại TOÀN BỘ thư mục ứng dụng thành một lớp ảnh mới ~160 MB mỗi lần build): quyền sở hữu đặt ngay lúc COPY, chỉ chỉnh riêng các thư mục cha.
RUN mkdir -p /data/uploads && chown -R node:node /data && chown node:node /app /app/apps /app/docs
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/auth/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]

# ---------- Runtime: Web ----------
FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 API_URL=http://api:4000
COPY --chown=node:node --from=build-web /app/node_modules ./node_modules
COPY --chown=node:node --from=build-web /app/package.json ./package.json
COPY --chown=node:node --from=build-web /app/apps/web ./apps/web
RUN chown node:node /app /app/apps
USER node
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/admin/dang-nhap').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "../../node_modules/next/dist/bin/next", "start", "-p", "3000"]
