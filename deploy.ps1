# StudyFlow Automated Deployment Script for Windows PowerShell
$ErrorActionPreference = "Stop"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "🚀 StudyFlow Automated Production Deployment (Windows)" -ForegroundColor Cyan
Write-Host "=================================================="

# Check Docker installation
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "❌ Error: Docker Desktop is not installed or not running." -ForegroundColor Red
    exit 1
}

# Ensure .env file exists
if (-not (Test-Path .env)) {
    Write-Host "⚠️ .env file not found. Creating from .env.example..." -ForegroundColor Yellow
    Copy-Item .env.example .env
}

Write-Host "📦 1. Building and pulling Docker images..." -ForegroundColor Green
docker compose build

Write-Host "🛑 2. Stopping existing containers..." -ForegroundColor Yellow
docker compose down --remove-orphans

Write-Host "🚀 3. Starting services in background..." -ForegroundColor Green
docker compose up -d

Write-Host "⏳ 4. Waiting for services to become healthy..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

docker compose ps

Write-Host "`n==================================================" -ForegroundColor Cyan
Write-Host "🎉 StudyFlow deployment complete!" -ForegroundColor Green
Write-Host "🌐 Web Interface:     http://localhost"
Write-Host "⚙️  Backend API:        http://localhost:3000"
Write-Host "❤️  Health Check:      http://localhost/health"
Write-Host "📜 Logs:              docker compose logs -f"
Write-Host "==================================================" -ForegroundColor Cyan
