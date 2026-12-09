FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi
COPY . .
RUN rm -rf datos test graphify-out build .env && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "server.js"]
