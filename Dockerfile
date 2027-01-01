# Game server and website in one container. Listens on $PORT (default 2567).
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/
COPY app/package.json app/
COPY site/package.json site/
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/
COPY app/package.json app/
COPY site/package.json site/
RUN npm ci --omit=dev
COPY shared/src shared/src
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 2567
CMD ["npm", "start"]
