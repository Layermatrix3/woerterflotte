FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
USER node
ENV PORT=8787
EXPOSE 8787
CMD ["node", "server/http.js"]
