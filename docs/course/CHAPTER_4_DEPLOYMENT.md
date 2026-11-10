# РОЗДІЛ 4. РОЗГОРТАННЯ ТА ІНФРАСТРУКТУРА СИСТЕМИ

## 4.1. Вимоги до апаратного та системного програмного забезпечення

Для безперебійної експлуатації веб-сервісу **StudyFlow** в університетській мережі ВНТУ визначено системні вимоги до серверної інфраструктури (таблиця 4.1).

*Таблиця 4.1 – Вимоги до апаратного та системного забезпечення*

| Параметр | Мінімальні вимоги (Staging / Тест) | Рекомендовані вимоги (Production ВНТУ) |
|---|---|---|
| **Процесор (CPU)** | 2 ядра x86_64 / ARM64 (2.0+ GHz) | 4 ядра x86_64 (2.4+ GHz) |
| **Оперативна пам'ять (RAM)** | 2 ГБ | 4–8 ГБ DDR4 |
| **Дисковий накопичувач** | 20 ГБ вільного місця на SSD | 50 ГБ NVMe SSD у RAID-1 |
| **Мережевий інтерфейс** | 100 Мбіт/с | 1 Гбіт/с із захистом від DDoS |
| **Операційна система** | Ubuntu Server 22.04 LTS / Debian 12 | Ubuntu Server 24.04 LTS |
| **Середовище контейнеризації** | Docker Engine 24.0+, Docker Compose v2 | Docker Engine 26.0+ |

---

## 4.2. Контейнеризація за допомогою Docker та стек Docker Compose

Для усунення проблеми несумісності середовищ (*«It works on my machine»*) та забезпечення швидкого розгортання в ізольованих контейнерах створено мультиконтейнерний стек (рисунок 4.1).

```mermaid
flowchart TD
    subgraph Host["🖥️ Хост-сервер (Linux Ubuntu 24.04)"]
        subgraph BridgeNet["Docker Network: studyflow-network"]
            NginxBox["📦 Container 1: studyflow-frontend (Nginx Alpine)<br/>• Порти: 80, 443<br/>• Статика, Gzip, SSL termination"]
            BackendBox["📦 Container 2: studyflow-backend (Node.js 20 LTS)<br/>• Порт: 3000 (внутрішній)<br/>• REST API, Qwen AI, Telegram Bot"]
            DbBox[("📦 Container 3: studyflow-mariadb (MariaDB 11.4)<br/>• Порт: 3306 (внутрішній)<br/>• Пул з'єднань, кеш, міграції")]
        end
        VolumeDisk[("💾 Persistent Volume<br/>mariadb_data")]
    end

    UserExt["🌐 Клієнти (Браузер / Telegram API)"] -->|HTTP / HTTPS| NginxBox
    NginxBox -->|Проксування /api/ та /health| BackendBox
    BackendBox -->|Внутрішня мережа bridge| DbBox
    DbBox --- VolumeDisk
```
*Рисунок 4.1 – Топологія контейнерного розгортання стеку StudyFlow*

### 1. Багатоетапний Dockerfile для бекенду (Multi-Stage Build)
Для мінімізації розміру фінального образу використано двоетапне збирання:
- **Етап 1 (`builder`):** встановлення всіх залежностей, компіляція TypeScript у директорію `dist/` за допомогою `tsc`.
- **Етап 2 (`runner`):** базовий легковажний образ `node:20-alpine`, копіювання лише скомпільованих файлів та production-залежностей (`npm ci --omit=dev`). Розмір підсумкового образу зменшено з 680 МБ до 125 МБ.

### 2. Конфігурація оркестрації `docker-compose.yml`
У файлі `docker-compose.yml` описано спільний життєвий цикл трьох сервісів:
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
```

---

## 4.3. Налаштування зворотного проксі Nginx та захищеного каналу HTTPS

Веб-сервер **Nginx** функціонує як зворотний проксі-сервер (*Reverse Proxy*), забезпечуючи:
1. **SSL/TLS Termination:** шифрування трафіку сучасними шифрами TLSv1.2 та TLSv1.3. Безкоштовний сертифікат генерується автоматично через утиліту Let's Encrypt Certbot:
   ```bash
   sudo certbot --nginx -d studyflow.vntu.edu.ua
   ```
2. **Gzip-стиснення:** налаштовано рівень компресії 6 для текстових ресурсів (`text/css`, `application/javascript`, `image/svg+xml`), що скорочує мережевий трафік на 65–70%.
3. **Кешування статичних файлів:** встановлено заголовок `Cache-Control: public, max-age=86400` для ілюстрацій, шрифтів та стилів.
4. **Маршрутизація API:** проксування всіх запитів із префіксом `/api/` та `/health` на контейнер бекенду `http://backend:3000` із збереженням IP-адреси клієнта (`X-Real-IP`, `X-Forwarded-For`).

---

## 4.4. Забезпечення інформаційної безпеки системи

У системі StudyFlow впроваджено комплексний багаторівневий захист:
1. **Захист від SQL Injection:** використання суто параметризованих запитів у СУБД MariaDB без прямого склеювання рядків.
2. **Захист від XSS (Cross-Site Scripting):** екранування текстового контенту при рендерингу у веб-інтерфейсі та використання безпечного методу `textContent` замість `innerHTML` для динамічних рядків користувача.
3. **Захист від несанкціонованого вичерпання ресурсів (Rate Limiting & Quotas):** впровадження добового обмеження (20 запитів на добу на клієнта) із поверненням статусу `429 Too Many Requests`.
4. **Безпечне збереження конфігурацій (Secrets Management):** жоден пароль, токен Telegram чи API-ключ не зберігається у репозиторії Git. Конфігурація зчитується виключно зі змінних оточення операційної системи (`.env`).
