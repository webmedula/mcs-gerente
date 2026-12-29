# mcs-gerente v1 — sem banco e sem dependencia nativa: imagem simples.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
# v1.16.0: ffmpeg + fonte para montar o video do post do dia
RUN apk add --no-cache ffmpeg font-dejavu
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
# v1.11.0: manual dos sistemas (base do chat dos paineis) e a pagina do chat
COPY manual ./manual
COPY chat ./chat
COPY assets ./assets
EXPOSE 3020
CMD ["node", "dist/index.js"]
