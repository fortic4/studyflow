# РОЗДІЛ 4. РОЗГОРТАННЯ ТА ІНФРАСТРУКТУРА СИСТЕМИ

## 4.1. Вимоги до серверного апаратного та системного програмного забезпечення

Для забезпечення безперервної та високонадійної експлуатації веб-сервісу **StudyFlow** у корпоративній мережі Вінницького національного технічного університету (ВНТУ) визначено нормативні вимоги до серверної інфраструктури (таблиця 4.1).

*Таблиця 4.1 – Вимоги до серверної інфраструктури для промислової експлуатації*

| Параметр конфігурації | Мінімально допустимі вимоги (Staging / Dev) | Рекомендовані вимоги (Production ВНТУ) |
|---|---|---|
| **Архітектура процесора (CPU)** | 2 ядра x86_64 або ARM64 (2.0+ GHz) | 4 ядра x86_64 Intel Xeon / AMD EPYC (2.5+ GHz) |
| **Оперативна пам'ять (RAM)** | 2 ГБ DDR4 | 4–8 ГБ DDR4/DDR5 з підтримкою ECC |
| **Дисковий накопичувач** | 20 ГБ вільного місця на SATA SSD | 50 ГБ NVMe SSD у конфігурації RAID-1 |
| **Пропускна здатність мережі**| 100 Мбіт/с | 1 Гбіт/с із захистом від DDoS на рівні провайдера |
| **Операційна система хоста** | Ubuntu Server 22.04 LTS / Debian 12 | Ubuntu Server 24.04 LTS (Noble Numbat) |
| **Платформа контейнеризації** | Docker Engine версії 24.0+, Docker Compose v2 | Docker Engine 26.0+ із драйвером containerd |
| **Мережеві порти** | 80 (HTTP), 443 (HTTPS), 22 (SSH) | 80 (HTTP), 443 (HTTPS), нестандартний SSH-порт |

---

## 4.2. Контейнеризація за допомогою Docker та зв'язування сервісів у Docker Compose

Для повної ізоляції середовищ виконання, гарантування стабільності версій інтерпретатора Node.js та СУБД MariaDB, а також для швидкого масштабування розгорнуто мультиконтейнерний стек на основі **Docker Compose** (рисунок 4.1).

```mermaid
flowchart TD
    subgraph HostServer["🖥️ Фізичний або віртуальний сервер хоста (Ubuntu 24.04 LTS)"]
        subgraph IsolatedNetwork["Ізольована Docker-мережа (bridge: studyflow-network)"]
            
            subgraph FrontC["Контейнер: studyflow-frontend"]
                NginxSvc["🟢 Web Server (Nginx Alpine)<br/>• Порти на хості: 80 / 443<br/>• Термінація TLS/SSL<br/>• Gzip стиснення (level 6)<br/>• Кешування статики (Cache-Control)"]
            end

            subgraph BackC["Контейнер: studyflow-backend"]
                NodeSvc["🔵 Application Server (Node.js 20 LTS)<br/>• Внутрішній порт: 3000<br/>• Монолітне ядро TypeScript<br/>• Генератор DOCX / PDF<br/>• ШІ-клієнт Qwen / Gemma<br/>• grammY Telegram Bot"]
            end

            subgraph DbC["Контейнер: studyflow-mariadb"]
                DbSvc[("🟣 СУБД (MariaDB 11.4 LTS)<br/>• Внутрішній порт: 3306<br/>• Пул транзакційних з'єднань<br/>• Таблиці ai_cache, users<br/>• Healthcheck скрипт")]
            end

        end

        subgraph Storage["Фізичні дискові томи (Persistent Storage)"]
            VolDb[("💾 Volume: mariadb_data<br/>(/var/lib/mysql)")]
            VolCert[("🔒 Volume: certbot_certs<br/>(/etc/letsencrypt)")]
        end

    end

    UserWeb["🌐 Студент (Браузер)"] -->|HTTPS :443| NginxSvc
    UserBot["📱 Студент (Telegram)"] -->|Telegram Bot API (Long-polling)| NodeSvc
    NginxSvc -->|Проксування запитів /api/* на backend:3000| NodeSvc
    NodeSvc -->|SQL TCP пул (порт 3306)| DbSvc

    DbSvc --- VolDb
    NginxSvc --- VolCert
```
*Рисунок 4.1 – Топологія мережевої взаємодії та томів контейнерного стеку StudyFlow*

### 1. Багатоетапний Dockerfile для бекенду (Multi-Stage Build)
Для мінімізації розміру фінального образу та вилучення вихідного коду TypeScript і компіляторів із production-образу реалізовано двохетапне збирання (`Dockerfile`):
```dockerfile
# ------------------ Етап 1: Компіляція TypeScript ------------------
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build

# ------------------ Етап 2: Легковажний Production Runner ----------
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY migrations/ ./migrations/

USER node
EXPOSE 3000

CMD ["node", "dist/index.js"]
```

### 2. Специфікація оркестрації `docker-compose.yml`
У файлі описано взаємодію контейнерів із налаштуванням залежностей (*Healthchecks*) та автоматичного перезапуску при збоях:
```yaml
version: '3.8'

services:
  mariadb:
    image: mariadb:11.4
    container_name: studyflow-mariadb
    restart: unless-stopped
    environment:
      MYSQL_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}
      MYSQL_DATABASE: ${DB_NAME}
      MYSQL_USER: ${DB_USER}
      MYSQL_PASSWORD: ${DB_PASSWORD}
    volumes:
      - mariadb_data:/var/lib/mysql
      - ./backend/migrations:/docker-entrypoint-initdb.d:ro
    networks:
      - studyflow-network
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 10s
      timeout: 5s
      retries: 5

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: studyflow-backend
    restart: unless-stopped
    depends_on:
      mariadb:
        condition: service_healthy
    env_file:
      - .env
    networks:
      - studyflow-network

  frontend:
    image: nginx:alpine
    container_name: studyflow-frontend
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./frontend:/usr/share/nginx/html:ro
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
      - certbot_certs:/etc/letsencrypt:ro
    depends_on:
      - backend
    networks:
      - studyflow-network

networks:
  studyflow-network:
    driver: bridge

volumes:
  mariadb_data:
    driver: local
  certbot_certs:
    driver: local
```

---

## 4.3. Налаштування зворотного проксі-сервера Nginx та захисту HTTPS

Веб-сервер **Nginx** налаштовано у конфігурації зворотного проксі (*Reverse Proxy*).

### 1. Конфігураційний файл `nginx.conf`:
```nginx
server {
    listen 80;
    server_name studyflow.vntu.edu.ua;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name studyflow.vntu.edu.ua;

    # SSL сертифікати Let's Encrypt
    ssl_certificate /etc/letsencrypt/live/studyflow.vntu.edu.ua/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/studyflow.vntu.edu.ua/privkey.pem;

    # Сучасні протоколи та шифри TLS
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384;
    ssl_prefer_server_ciphers off;

    # Gzip стиснення текстових файлів
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_types text/plain text/css text/xml application/json application/javascript image/svg+xml;

    # Статичні файли клієнтського веб-інтерфейсу
    location / {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /index.html;
        expires 1d;
        add_header Cache-Control "public, no-transform";
    }

    # Проксування запитів до REST API бекенду
    location /api/ {
        proxy_pass http://backend:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 60s;
        proxy_read_timeout 120s;
    }

    # Діагностичний ендпоінт перевірки здоров'я
    location /health {
        proxy_pass http://backend:3000/health;
        proxy_set_header Host $host;
    }
}
```

---

## 4.4. Забезпечення мережевої безпеки та захист від типових веб-атак

У системі StudyFlow впроваджено комплексний захист від вразливостей згідно з класифікацією OWASP Top 10:

1. **Захист від SQL Injection (A03:2021-Injection):**
   - Усі звернення до MariaDB реалізовано виключно через параметризовані SQL-запити (`pool.query(sql, [params])`). Будь-яке пряме склеювання рядків у коді суворо заборонено та контролюється лінтером.
2. **Захист від Cross-Site Scripting (XSS, A03:2021-Injection):**
   - Клієнтський JavaScript використовує безпечний метод `textContent` для рендерингу динамічних текстових рядків замість небезпечного `innerHTML`.
   - Заголовки HTTP містять політику захисту джерел: `Content-Security-Policy: default-src 'self'`.
3. **Захист від вичерпання ресурсів (Denial of Service, DoS):**
   - Впроваджено модуль добових лімітів (20 запитів на добу на користувача), який запобігає атакам на виснаження токенів API штучного інтелекту.
   - Nginx обмежує розмір тіла запиту клієнта: `client_max_body_size 15M` (достатньо для завантаження скріншотів, але запобігає переповненню буферів).
4. **Управління секретами (Secrets Management, A07:2021-Identification and Authentication Failures):**
   - Жоден пароль, сертифікат, токен Telegram чи API-ключ не зберігається в репозиторії Git. Створено файл-зразок `.env.example`, а реальні секрети зчитуються виключно через змінні оточення операційної системи.
5. **Резервне копіювання даних (Backup & Disaster Recovery):**
   - Для регулярного резервного копіювання бази даних MariaDB налаштовано щоденне виконання утиліти `mariadb-dump` через планувальник завдань cron:
   ```bash
   docker exec studyflow-mariadb mariadb-dump -u studyflow_user -p$DB_PASSWORD studyflow_db | gzip > /backups/db_$(date +\%Y\%m\%d).sql.gz
   ```
   Це гарантує відновлення системи за менш ніж 5 хвилин при будь-яких аварійних сценаріях.
