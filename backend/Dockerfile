# Multi-stage Dockerfile for StudyFlow Backend Service
# Stage 1: Build TypeScript source
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package descriptors and install all dependencies (including devDependencies)
COPY package*.json tsconfig.json ./
RUN npm ci

# Copy backend source code and migrations
COPY src/ ./src/
COPY migrations/ ./migrations/

# Compile TypeScript
RUN npm run build

# Prune dev dependencies for production
RUN npm prune --production

# -------------------------------------------------------------
# Stage 2: Production runtime with LibreOffice for DOCX/PDF
# -------------------------------------------------------------
FROM node:20-slim AS runner

# Install LibreOffice & fonts for PDF conversion of VNTU lab reports
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice \
    fonts-liberation \
    fonts-dejavu-core \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Copy production node_modules and built dist from builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/migrations ./migrations

# Expose backend port
EXPOSE 3000

# Health check probe
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

# Start StudyFlow Backend API
CMD ["node", "dist/index.js"]
