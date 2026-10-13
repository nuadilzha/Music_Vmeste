FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/config ./config
COPY --from=build --chown=node:node /app/src/shared/seo.ts ./src/shared/seo.ts
COPY --from=build --chown=node:node /app/src/shared/music.ts ./src/shared/music.ts
COPY --from=build --chown=node:node /app/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force && mkdir data uploads && chown node:node data uploads
USER node
EXPOSE 3001
VOLUME ["/app/data", "/app/uploads"]
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
