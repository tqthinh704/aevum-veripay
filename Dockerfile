FROM node:22-alpine AS builder
WORKDIR /app/web
COPY web/package.json ./
RUN npm install
COPY web/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app/web
COPY --from=builder /app/web/package.json ./
COPY --from=builder /app/web/node_modules ./node_modules
COPY --from=builder /app/web/dist ./dist
COPY --from=builder /app/web/server.mjs ./server.mjs
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs"]
