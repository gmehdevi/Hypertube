FROM node:18-alpine AS builder
WORKDIR /app

# Backend dependencies
COPY backend/package*.json backend/tsconfig*.json backend/nest-cli.json backend/ormconfig.ts ./backend/
COPY shared ./shared
RUN cd backend && npm install

# Source
COPY backend/src ./backend/src

# Build and ensure dist exists
RUN cd backend && npm run build && test -f dist/backend/src/main.js

FROM node:18-alpine AS runner
WORKDIR /app/backend
ENV NODE_ENV=production

COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/package*.json ./

EXPOSE 3000
CMD ["node", "dist/backend/src/main.js"]
