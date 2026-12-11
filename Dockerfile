# -------------------------------------------------------------
# AniStream HUB - Production Dockerfile
# Optimized, secure, lightweight multi-stage Node.js container
# -------------------------------------------------------------

FROM node:22-alpine AS base

# Install curl and ffmpeg for audio/video streaming & muxing
RUN apk add --no-cache curl ffmpeg tini

# Set working directory
WORKDIR /app

# Set environment
ENV NODE_ENV=production
ENV PORT=5050

# Copy package descriptors
COPY package*.json ./

# Install dependencies cleanly
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Copy application source
COPY server.js ./
COPY public ./public
COPY lib ./lib
COPY releases ./releases

# Use non-root node user for security
RUN chown -R node:node /app
USER node

# Expose default application port
EXPOSE 5050

# Reap orphaned child processes (including health-check processes) so they
# cannot accumulate as zombies when the application is under pressure.
ENTRYPOINT ["tini", "--"]

# Keep the health check in exec form (no shell child) and give curl its own
# deadline shorter than Docker's health-check timeout.
HEALTHCHECK --interval=60s --timeout=10s --start-period=15s --retries=3 \
  CMD ["curl", "--fail", "--silent", "--show-error", "--connect-timeout", "2", "--max-time", "8", "http://127.0.0.1:5050/api/sample-streams"]

CMD ["node", "server.js"]
