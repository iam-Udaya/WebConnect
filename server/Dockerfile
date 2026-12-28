FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=5000

WORKDIR /app

# Install production dependencies only (lockfile-exact)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy application source (.dockerignore keeps .env, uploads and tests out)
COPY --chown=node:node . .

# Writable uploads directory owned by the unprivileged user
RUN mkdir -p uploads && chown -R node:node uploads

# Never run the server as root
USER node

EXPOSE 5000

CMD ["node", "server.js"]
