FROM node:18-alpine AS builder
WORKDIR /app/frontend

ARG VITE_API_BASE_URL=http://localhost:3000/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

COPY frontend/package*.json frontend/tsconfig*.json frontend/vite.config.ts frontend/index.html frontend/.env.example ./ 
COPY shared /app/shared
RUN npm install

COPY frontend/src ./src

RUN npm run build

FROM nginx:alpine AS runner
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
