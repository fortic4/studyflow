# Розділ 4. Розгортання програмного забезпечення та інфраструктура системи

Цей документ містить матеріали для **Розділу 4** пояснювальної записки до курсової роботи з дисципліни «Веб-технології та веб-дизайн» (ВНТУ).

---

## 4.1. Вимоги до апаратного та програмного забезпечення

Для стабільного функціонування веб-сервісу **StudyFlow** у виробничому середовищі (Production) визначено такі мінімальні та рекомендовані системні вимоги до сервера:

| Параметр | Мінімальні вимоги | Рекомендовані вимоги |
|---|---|---|
| **Процесор (CPU)** | 2 ядра (x86_64 або ARM64) | 4 ядра (2.4+ GHz) |
| **Оперативна пам'ять (RAM)** | 2 ГБ | 4–8 ГБ (з урахуванням LibreOffice) |
| **Дисковий простір (SSD)** | 20 ГБ вільного місця | 50 ГБ NVMe SSD |
| **Операційна система** | Ubuntu Server 22.04 / 24.04 LTS або Debian 12 | Ubuntu Server 24.04 LTS |
| **Середовище контейнеризації** | Docker Engine 24.0+, Docker Compose v2 | Docker Engine 26.0+ |
| **Мережа** | Статична публічна IP-адреса, порти 80 (HTTP), 443 (HTTPS) | 100+ Мбіт/с, захист від DDoS |

---

## 4.2. Архітектура розгортання та контейнеризація (Docker & Docker Compose)

Архітектура системи базується на принципах мікросервісної та контейнерної ізоляції з використанням трьох ключових сервісів:

```mermaid
flowchart TD
    Client["🌐 Користувач (Браузер / Telegram)"]

    subgraph Server["🖥️ Виробничий сервер (Production Host)"]
        subgraph DockerNetwork["studyflow-network (Docker Bridge)"]
            Nginx["🟢 Reverse Proxy (Nginx Alpine)<br/>Порт: 80 / 443<br/>• Gzip стиснення<br/>• Кешування статики<br/>• Маршрутизація /api"]
            Backend["🔵 Node.js / TypeScript API Service<br/>Порт: 3000<br/>• REST API<br/>• Qwen AI інтеграція<br/>• Telegram Bot Long-polling<br/>• LibreOffice (DOCX/PDF)"]
            MariaDB[("🟣 СУБД MariaDB 11.4<br/>Порт: 3306<br/>• Пул з'єднань<br/>• ai_cache & user_ai_usage<br/>• Навчальна база JetIQ")]
        end

        Volume[("💾 Persistent Volume<br/>mariadb_data")]
    end

    Client -->|HTTP:80 / HTTPS:443| Nginx
    Client -.->|Telegram Bot API| Backend
    Nginx -->|Статичні файли HTML/CSS/JS| Nginx
    Nginx -->|Проксування /api/* та /health| Backend
    Backend -->|Параметризовані SQL-запити| MariaDB
    MariaDB --- Volume
```

### Специфікація контейнерів:
1. **`studyflow-frontend` (Nginx Alpine):**
   - Точка входу в систему. Обслуговує статичні ресурси фронтенду (`frontend/`).
   - Налаштовано стиснення Gzip (рівень 6) для типів `text/css`, `application/javascript`, `image/svg+xml`.
   - Проксує запити `/api/` та `/health` на бекенд зі збереженням заголовків `X-Real-IP`, `X-Forwarded-For`.
2. **`studyflow-backend` (Node.js 20 LTS Runner):**
   - Базується на багатоетапному збиранні (`Multi-stage Dockerfile`).
   - Перший етап (`builder`) компілює TypeScript у директорію `dist/` та видаляє dev-залежності.
   - Другий етап (`runner`) містить встановлений пакет `libreoffice` та системні шрифти (`fonts-liberation`, `fonts-dejavu-core`) для точного конвертування документів `.docx` у `.pdf` відповідно до ДСТУ ВНТУ.
3. **`studyflow-mariadb` (MariaDB 11.4 LTS):**
   - Дані зберігаються в іменованому томі `mariadb_data` для уникнення втрати інформації при перезапуску контейнерів.
   - Автоматична ініціалізація структури таблиць із каталогу `backend/migrations/` під час першого старту.
   - Вбудована перевірка стану працездатності (Healthcheck).

---

## 4.3. Покрокова інструкція з розгортання

### Крок 1. Клонування репозиторію та налаштування змінних оточення
```bash
git clone https://github.com/fortic4/studyflow.git
cd studyflow
cp .env.example .env
```

Відредагуйте файл `.env`:
```ini
DB_HOST=mariadb
DB_PORT=3306
DB_NAME=studyflow_db
DB_USER=studyflow_user
DB_PASSWORD=надійний_пароль_бд
DB_ROOT_PASSWORD=надійний_пароль_root

AI_PROVIDER=openrouter
AI_API_KEY=ваш_ключ_api
AI_MODEL=google/gemma-4-31b-it:free
DAILY_AI_LIMIT_PER_USER=20

TELEGRAM_BOT_TOKEN=токен_бота_від_BotFather
```

### Крок 2. Автоматичний запуск через Docker Compose
Для Linux/macOS:
```bash
chmod +x deploy.sh
./deploy.sh
```

Або стандартною командою:
```bash
docker compose up --build -d
```

### Крок 3. Перевірка статусу сервісів
```bash
docker compose ps
docker compose logs -f backend
```

Перевірка працездатності через HTTP:
```bash
curl http://localhost/health
# Очікувана відповідь: {"status":"ok","service":"studyflow-backend","database":"connected",...}
```

---

## 4.4. Налаштування захищеного з'єднання (HTTPS / SSL) за допомогою Let's Encrypt
Для безпечного використання у ВНТУ з публічним доменним ім'ям (наприклад, `studyflow.vntu.edu.ua`) встановлюється сертифікат `Certbot`:
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d studyflow.vntu.edu.ua
```
Certbot автоматично налаштовує перенаправлення HTTP ➡️ HTTPS та регулярне оновлення сертифікатів через Systemd Timer.
