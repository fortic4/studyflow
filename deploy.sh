#!/usr/bin/env bash
set -e

echo "=================================================="
echo "🚀 StudyFlow Automated Production Deployment Script"
echo "=================================================="

# Check Docker installation
if ! command -v docker &> /dev/null; then
    echo "❌ Error: Docker is not installed. Please install Docker first."
    exit 1
fi

if ! command -v docker compose &> /dev/null; then
    echo "❌ Error: Docker Compose is not installed."
    exit 1
fi

# Ensure .env file exists
if [ ! -f .env ]; then
    echo "⚠️ .env file not found. Creating from .env.example..."
    cp .env.example .env
    echo "ℹ️ Please configure .env with your real credentials (AI_API_KEY, TELEGRAM_BOT_TOKEN) if needed."
fi

echo "📦 1. Building and pulling Docker images..."
docker compose build --pull

echo "🛑 2. Stopping existing containers (if any)..."
docker compose down --remove-orphans

echo "🚀 3. Starting services in background..."
docker compose up -d

echo "⏳ 4. Waiting for MariaDB and Backend healthchecks..."
ATTEMPTS=0
MAX_ATTEMPTS=30
while [ $ATTEMPTS -lt $MAX_ATTEMPTS ]; do
    if curl -s -f http://localhost/health > /dev/null 2>&1 || curl -s -f http://localhost:3000/health > /dev/null 2>&1; then
        echo "✅ Services are UP and HEALTHY!"
        break
    fi
    ATTEMPTS=$((ATTEMPTS+1))
    echo "   Waiting for services... ($ATTEMPTS/$MAX_ATTEMPTS)"
    sleep 2
done

echo ""
echo "=================================================="
echo "🎉 StudyFlow is successfully deployed!"
echo "🌐 Web Interface:      http://localhost"
echo "⚙️  Backend API:         http://localhost:3000"
echo "❤️  Health Check:       http://localhost/health"
echo "📊 Containers status:  docker compose ps"
echo "📜 View logs:          docker compose logs -f"
echo "=================================================="
