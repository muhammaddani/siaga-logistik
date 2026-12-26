FROM node:22-alpine AS build
WORKDIR /app
RUN npm install --global pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm --filter @siaga/api deploy --prod --legacy /out

FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 WEB_DIR=/app/web
# Kata sandi diolah scrypt (sekitar 32 MiB dan 0,4 detik masing-masing) di kumpulan jalur Node.js,
# yang bawaannya hanya 4. Tanpa ini, banyak petugas yang masuk bersamaan harus antre lama.
ENV UV_THREADPOOL_SIZE=8
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./
COPY --from=build /app/apps/api/dist ./dist
COPY --from=build /app/apps/api/migrations ./migrations
COPY --from=build /app/apps/web/dist ./web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/readyz || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]
