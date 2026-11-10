# РОЗДІЛ 3. ПРОЄКТУВАННЯ ТА ПРОГРАМНА РЕАЛІЗАЦІЯ ВЕБ-СЕРВІСУ STUDYFLOW

## 3.1. Загальна багаторівнева архітектура системи

Для забезпечення високої надійності, модульності та швидкодії веб-сервіс **StudyFlow** спроєктовано за принципами багатошарової сервісно-орієнтованої архітектури (*Layered Service-Oriented Architecture*). Архітектура системи чітко розмежовує рівні представлення даних, бізнес-логіки та збереження інформації (рисунок 3.1).

```mermaid
flowchart TD
    subgraph ClientTier["🖥️ Рівень клієнта (Client Tier)"]
        Browser["🌐 Веб-браузер користувача<br/>(HTML5 / CSS3 / Vanilla JS)"]
        TgApp["📱 Telegram-клієнт<br/>(iOS, Android, Desktop)"]
    end

    subgraph GatewayTier["🚪 Рівень маршрутизації та безпеки (API Gateway Tier)"]
        NginxProxy["🟢 Nginx Reverse Proxy<br/>(SSL/TLS, Gzip, кешування статики)"]
        HttpRouter["🔵 Node.js HTTP Router & Dispatcher<br/>(CORS, валідація, error handling)"]
    end

    subgraph ServiceTier["⚙️ Рівень бізнес-логіки (Service Tier)"]
        DocxService["📄 DocxService<br/>(Формування .docx за стандартом ВНТУ)"]
        PdfService["📑 PdfService<br/>(Формування .pdf через PDFKit)"]
        AiService["🧠 AiService<br/>(Інтеграція з LLM, промпти, валідація Zod)"]
        BotService["🤖 TelegramBotService<br/>(grammY, Inline-кнопки, сесії)"]
        JetiqService["🎓 JetiqService / Scraper<br/>(Синхронізація дисциплін)"]
    end

    subgraph DataAccessTier["💾 Рівень доступу до даних (Repository Tier)"]
        UserRepo["UserRepository"]
        JetiqRepo["JetiqRepository"]
        KbRepo["KnowledgeBaseRepository"]
        AiCacheRepo["AiCacheRepository (SHA-256)"]
        UsageRepo["UserUsageRepository (Квоти)"]
        FeedbackRepo["QuestionFeedbackRepository"]
    end

    subgraph PersistenceTier["🗄️ Рівень збереження даних (Persistence Tier)"]
        MariaDB[("🟣 СУБД MariaDB 11.4<br/>(Пул з'єднань, індекси, ACID)")]
        ExtLLM["☁️ OpenRouter / Qwen / Gemma API<br/>(Зовнішній LLM-провайдер)"]
    end

    Browser -->|HTTPS REST API| NginxProxy
    TgApp -->|Telegram Bot API (Long-polling)| BotService
    NginxProxy -->|HTTP проксування| HttpRouter

    HttpRouter --> DocxService
    HttpRouter --> PdfService
    HttpRouter --> AiService
    HttpRouter --> JetiqService

    BotService --> DocxService
    BotService --> AiService
    BotService --> FeedbackRepo
    BotService --> JetiqRepo

    AiService --> AiCacheRepo
    AiService --> UsageRepo
    AiService --> KbRepo
    AiService --> ExtLLM

    DocxService --> MariaDB
    PdfService --> MariaDB
    UserRepo & JetiqRepo & KbRepo & AiCacheRepo & UsageRepo & FeedbackRepo -->|Параметризований SQL| MariaDB
```
*Рисунок 3.1 – Багаторівнева архітектурна схема системи StudyFlow*

### Ключові шари системи:
1. **Presentation Layer (Рівень представлення):**
   - *Веб-інтерфейс:* Чистий HTML5 + модульний CSS3 (використання змінних CSS, відсутність залежності від сторонніх важких фреймворків Bootstrap чи Tailwind). Використання нативного `fetch()` для взаємодії з REST API.
   - *Telegram-бот:* Побудований на базі фреймворку `grammY`, підтримує швидку двосторонню взаємодію за допомогою клавіатур та inline-кнопок прямо в месенджері.
2. **API Gateway & Routing Layer:**
   - Легковажний асинхронний диспетчер маршрутів на базі вбудованого модуля `node:http`.
   - Централізована обробка заголовків безпеки, підтримка крос-доменних запитів (CORS) та єдиний механізм повернення помилок у форматі JSON.
3. **Application & Domain Services:**
   - Ізольовані сервіси бізнес-логіки: `AiService` (керування моделями ШІ та квотами), `DocxService` (структурування офісного документа), `PdfService` (генерація векторного PDF), `JetiqClient` (робота з університетськими даними).
4. **Data Access Layer (Repositories):**
   - Реалізація патерну *Repository*: кожен репозиторій інкапсулює роботу з відповідною таблицею БД через підготовлені параметризовані SQL-запити.
   - Механізм відмовостійкості (*Circuit Breaker*): за тимчасової відсутності з'єднання з MariaDB репозиторії автоматично перемикаються на in-memory сховище, гарантуючи безперервну роботу тестів та сервісу.

---

## 3.2. Проєктування реляційної бази даних MariaDB

Для збереження системних та академічних даних обрано реляційну систему керування базами даних **MariaDB 11.4 LTS**. MariaDB забезпечує повну підтримку транзакцій (ACID), високу продуктивність під навантаженням та сумісність із сучасними типами даних (зокрема полями JSON).

На рисунку 3.2 наведено діаграму сутностей та зв'язків (Entity-Relationship Diagram) бази даних StudyFlow.

```mermaid
erDiagram
    users {
        int id PK
        varchar username UK
        varchar email UK
        varchar password_hash
        enum role
        timestamp created_at
    }

    courses {
        varchar id PK
        varchar title
        varchar teacher_name
        int semester
        timestamp created_at
    }

    labs {
        varchar id PK
        varchar course_id FK
        int lab_number
        varchar theme
        text goal
        longtext task_description
        timestamp created_at
    }

    materials_cache {
        varchar id PK
        varchar lab_id FK
        varchar material_type
        varchar source_url
        longtext raw_content
        timestamp cached_at
    }

    teachers {
        varchar id PK
        varchar full_name
        varchar department
        varchar email
        varchar academic_title
        varchar jetiq_profile_url
    }

    lectures {
        varchar id PK
        varchar course_id FK
        int lecture_number
        varchar title
        text summary
        longtext content
        varchar source_url
    }

    presentations {
        varchar id PK
        varchar course_id FK
        varchar lecture_id FK
        varchar title
        varchar file_type
        varchar file_url
        longtext extracted_text
    }

    ai_cache {
        varchar prompt_hash PK
        varchar skill_name
        int skill_version
        longtext response_text
        int tokens_used
        timestamp created_at
        timestamp expires_at
    }

    user_ai_usage {
        int id PK
        varchar user_identifier
        date usage_date
        int request_count
        timestamp last_request_at
    }

    course_quizzes {
        varchar id PK
        varchar course_id FK
        varchar topic
        int question_count
        timestamp created_at
    }

    quiz_questions {
        varchar id PK
        varchar quiz_id FK
        text question_text
        json options_json
        int correct_option_index
        text explanation
        text source_quote
        varchar topic
        timestamp created_at
    }

    question_feedback {
        int id PK
        varchar question_id FK
        varchar user_id
        enum rating
        timestamp created_at
    }

    courses ||--o{ labs : "містить"
    labs ||--o{ materials_cache : "має кеш"
    courses ||--o{ lectures : "включає"
    courses ||--o{ presentations : "містить"
    lectures ||--o{ presentations : "ілюструє"
    courses ||--o{ course_quizzes : "генерує"
    course_quizzes ||--o{ quiz_questions : "складається з"
    quiz_questions ||--o{ question_feedback : "отримує оцінки"
```
*Рисунок 3.2 – Схема реляційної бази даних (Entity-Relationship Diagram) системи StudyFlow*

### Опис ключових таблиць та їх призначення:
1. **`users`** — збереження облікових записів користувачів (студенти, викладачі, адміністратори) із хешуванням паролів за стандартом bcrypt/argon2.
2. **`courses` та `labs`** — класифікатор навчальних дисциплін та лабораторних робіт із прив'язкою до семестру та викладача. Зв'язок 1:N із каскадним видаленням (`ON DELETE CASCADE`).
3. **`teachers`, `lectures`, `presentations`** — уніфікована навчальна база (Knowledge Base). Зберігає нормалізований текст лекцій та презентацій кафедри, який виступає контекстом для генерації тестів мовними моделями.
4. **`ai_cache`** — таблиця дедуплікації та кешування відповідей ШІ. Первинним ключем є `prompt_hash` (SHA-256 від нормалізованого запиту). Має індекс за полем закінчення терміну дії `expires_at`.
5. **`user_ai_usage`** — таблиця добового лімітування запитів. Забезпечує дотримання квот (20 запитів/день на користувача) завдяки унікальному складеному ключу `(user_identifier, usage_date)`.
6. **`course_quizzes` та `quiz_questions`** — збереження згенерованих тестів із лекцій. Поле `options_json` зберігає масив варіантів відповідей, а `source_quote` — пряму цитату з навчального конспекту ВНТУ для захисту від галюцинацій ШІ.
7. **`question_feedback`** — таблиця зворотного зв'язку за якістю тестів. Зберігає оцінки `like` та `dislike`. Забезпечена унікальним обмеженням `(question_id, user_id)`, що унеможливлює повторне голосування одним користувачем.

---

## 3.3. Реалізація серверної частини (Node.js + TypeScript)

Бекенд системи розроблено на платформі **Node.js 20 LTS** із застосуванням мови програмування **TypeScript 5.6**. Весь проєкт скомпільовано в режимі найвищого рівня контролю типів (`"strict": true`, заборона неявного `any`, сувора перевірка на `null` та `undefined`).

### Структура серверного проєкту:
```
backend/
├── migrations/          # SQL-файли міграцій структури БД (001...005)
├── src/
│   ├── bot/            # Telegram-бот (telegramBot.ts на grammY)
│   ├── db/             # Пул MariaDB, міграції, перевірка з'єднання
│   ├── repositories/   # Шар доступу до даних (Repository Pattern)
│   ├── scripts/        # Автоматизовані тести та верифікаційні сценарії
│   ├── services/       # Бізнес-логіка (AI, DOCX, PDF, JetIQ, Zod-валідація)
│   ├── utils/          # Допоміжні HTTP-утиліти
│   └── index.ts        # Точка входу, HTTP-сервер, реєстрація роутів
├── package.json        # Залежності та npm-скрипти збірки
└── tsconfig.json       # Конфігурація компілятора TypeScript
```

### Забезпечення безпеки SQL-запитів:
З метою 100% захисту від атак типу впровадження SQL-коду (*SQL Injection*) в усіх репозиторіях категорично заборонено використання прямої конкатенації рядків або шаблонних рядків. Усі операції виконуються виключно за допомогою параметризованих викликів:

```typescript
// Приклад безпечного параметризованого запиту в UserRepository:
public static async findByUsername(username: string): Promise<User | null> {
  const pool = getDatabasePool();
  const sql = `
    SELECT id, username, email, password_hash, role, created_at
    FROM users
    WHERE username = ?
    LIMIT 1
  `;
  const rows = await pool.query(sql, [username]);
  return rows.length > 0 ? (rows[0] as User) : null;
}
```

---

## 3.4. Модуль штучного інтелекту: інтеграція з LLM, валідація Zod та кешування

Однією з ключових інновацій StudyFlow є модуль `AiService.ts`, який забезпечує інтелектуальну генерацію навчального контенту на базі сучасних мовних моделей (Qwen 2.5 / Gemma 4 31B через OpenRouter або прямий Google Gemini API).

### 1. Захист від галюцинацій та валідація схем через Zod
Для усунення типової проблеми LLM — вигадування фактів та неіснуючих термінів — генерація тестів суворо обмежена контекстом лекції з уніфікованої бази знань. Відповідь моделі зобов'язана пройти сувору валідацію через бібліотеку `zod`:

```typescript
export const LectureQuizQuestionSchema = z.object({
  id: z.number().int().positive(),
  question: z.string().min(5),
  options: z.array(z.string().min(1)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(5),
  sourceQuote: z.string().min(5), // Обов'язкова цитата з конспекту лекції!
  topic: z.string().optional(),
});
```
Якщо модель повертає сирий або частково пошкоджений JSON, спрацьовує автоматичний механізм повторної спроби (*Retry Mechanism*) з передачею моделі точного звіту про помилку валідації. Якщо повторна спроба неуспішна, повертається кешований або безпечний дефолтний набір.

### 2. Двошарове кешування відповідей (SHA-256)
Для мінімізації витрат токенів API та зниження затримки генерації до 20–30 мс реалізовано алгоритм кешування (рисунок 3.3).

```mermaid
sequenceDiagram
    autonumber
    actor Student as Студент (Веб / Бот)
    participant Router as API Gateway
    participant AI as AiService
    participant Cache as AiCacheRepository
    participant DB as MariaDB / Memory
    participant LLM as Qwen / Gemma API

    Student->>Router: POST /api/prep/course-quiz {courseId, topic}
    Router->>AI: generateLectureQuizQuestions()
    AI->>AI: Обчислення SHA-256 хешу від (тема + контекст)
    AI->>Cache: findInCache(promptHash)
    Cache->>DB: SELECT response_text FROM ai_cache WHERE prompt_hash = ?

    alt Cache HIT (Запис існує і не застарів)
        DB-->>Cache: response_text (JSON)
        Cache-->>AI: Cache HIT (< 30 ms)
        AI-->>Router: Повернення згенерованих питань
        Router-->>Student: 200 OK {fromCache: true, questions}
    else Cache MISS (Перший запит)
        DB-->>Cache: NULL
        Cache-->>AI: Cache MISS
        AI->>LLM: POST /chat/completions (System Prompt + Контекст лекції)
        LLM-->>AI: Згенерований JSON
        AI->>AI: Zod Validation (LectureQuizQuestionSchema)
        AI->>Cache: saveToCache(promptHash, responseJson)
        Cache->>DB: INSERT INTO ai_cache ...
        AI-->>Router: Результат генерації
        Router-->>Student: 200 OK {fromCache: false, questions}
    end
```
*Рисунок 3.3 – Діаграма послідовності двошарового кешування запитів до ШІ*

---

## 3.5. Модулі генерації звітів за стандартами ВНТУ (DOCX та PDF)

### 1. Формування файлів DOCX (`docxService.ts`)
Генерація файлів Microsoft Word виконується бібліотекою `docx` (версія 9.14) без необхідності встановлення пакетів MS Office на сервері:
- Встановлюються нормативні розміри полів аркуша: ліве — 1701 twip (30 мм), праве — 850 twip (15 мм), верхнє/нижнє — 1134 twip (20 мм).
- Оформлюється титульна сторінка згідно з ДСТУ ВНТУ: шапка Міністерства освіти і науки України, назва університету, кафедра АІІТ, шифр групи (1АКІТР-26б), ПІБ виконавця та викладача.
- Реалізовано вставку графічних зображень (скріншотів виконання лаб) через об'єкт `ImageRun` із нормативним підписом по центру `Рисунок N – Назва`.

### 2. Формування файлів PDF (`pdfService.ts`)
Для прямого експорту у PDF без сторонніх конвертерів використано бібліотеку `pdfkit`. Сервіс забезпечує:
- генерацію документа формату A4 (595.28 × 841.89 pt);
- встановлення відступів: ліве поле 85.0 pt (~30 мм), праве 28.3 pt (~10 мм), верхнє/нижнє 56.7 pt (~20 мм);
- підтримку заголовків, списків, розривів сторінок та прикріплених зображень у форматі Base64.

---

## 3.6. Розробка клієнтського веб-інтерфейсу

Клієнтську частину реалізовано на нативних веб-технологіях (HTML5, модульний CSS3, JavaScript ES2022) без використання важких React/Vue бібліотек, що забезпечує:
- час початкового завантаження сторінки менше 0.4 секунди;
- нульові витрати на складання клієнтських бандлів (Webpack/Vite);
- стовідсоткову кросбраузерну сумісність.

### Ключові компоненти інтерфейсу:
1. **Інтерактивна форма генерації звіту:**
   - Поля введення дисципліни, теми, мети роботи, номера варіанта.
   - Кнопка «Сформувати чернетку ШІ»: асинхронно запитує `/api/reports/ai-draft` та заповнює текстові області ходу роботи і висновків.
   - Dropzone для скріншотів із можливістю попереднього перегляду та підписами до рисунків.
   - Кнопки завантаження у двох форматах: «Завантажити DOCX» та «Завантажити PDF».
2. **Компонент 3D-флеш-картки:**
   - Реалізовано за допомогою властивостей CSS `perspective: 1000px`, `transform-style: preserve-3d` та `rotateY(180deg)`.
   - Клік на картку плавно перевертає її, відкриваючи детальне пояснення та відповідь.
3. **Модуль тестування:**
   - Почергове відображення питань із 4 радіокнопками.
   - Миттєве колірне підсвічування: зелений колір (`#22c55e`) — вірно, червоний (`#ef4444`) — помилка з показом правильної відповіді та цитати.

---

## 3.7. Інтерактивний Telegram-бот

Telegram-бот (`telegramBot.ts`) функціонує на базі бібліотеки `grammY` у режимі Long-polling:
- **Команда `/quiz`:** формує сесію тестування з inline-кнопками `[A]`, `[B]`, `[C]`, `[D]`. При виборі варіанта бот миттєво редагує повідомлення, вставляючи обґрунтування та кнопки оцінки `[👍 Зрозуміло]` / `[👎 Некоректне]`.
- **Команда `/cards`:** запускає карусель флеш-карток із кнопками самооцінки `[Знав ✅]` та `[Не знав ❌]` з підрахунком фінальної статистики засвоєння матеріалу.
- **Команда `/deadlines`:** запитує з бази поточні терміни здачі робіт і надсилає структурований список студенту.
- **Команда `/report`:** генерує DOCX-файл звіту та відправляє його безпосередньо у чат як файл документа.

---

## 3.8. Тестування та верифікація працездатності розробленого ПЗ

Система покрита комплексом автоматизованих тестових сценаріїв:
1. **Тест компіляції та типізації (`npm run typecheck` / `npm run build`):**
   - Перевірка суворої відповідності типам TypeScript — 0 помилок.
2. **Тест генератора DOCX (`npm run test:docx`):**
   - Перевірка валідації порожніх полів (очікувано повертає HTTP 400 із переліком відсутніх параметрів).
   - Перевірка генерації документа з валідним навантаженням: перевірка бінарної сигнатури ZIP-архіву (`PK\x03\x04`), розмір вихідного файлу — 10951 байт.
3. **Тест нових функцій Спринту 2 (`npm run test:features`):**
   - Генерація ШІ-чернетки звіту з кроками та висновком.
   - Діагностика статусу ШІ-сервісу та добової квоти (19/20 запитів).
   - Тестування вбудовування скріншотів у звіт DOCX (розмір — 10802 байти).

Усі тести успішно пройдено, що підтверджує надійність розробленого комплексу.
