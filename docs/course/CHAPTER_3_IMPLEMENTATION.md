# РОЗДІЛ 3. ПРОЄКТУВАННЯ ТА ПРОГРАМНА РЕАЛІЗАЦІЯ ВЕБ-СЕРВІСУ STUDYFLOW

## 3.1. Загальна багаторівнева архітектура системи (C4-модель)

Для забезпечення масштабованості, високої відмовостійкості та слабкої зв'язності компонентів (*Loose Coupling*) веб-сервіс **StudyFlow** спроєктовано за методологією архітектурного моделювання **C4 (Context, Containers, Components, Code)**, запропонованою Саймоном Брауном (Simon Brown).

### 1. Рівень контексту системи (System Context, Level 1)
На найвищому рівні абстракції система StudyFlow взаємодіє із чотирма ключовими зовнішніми акторами та системами (рисунок 3.1):
1. **Студент ВНТУ:** взаємодіє із системою через веб-браузер або мобільний клієнт Telegram.
2. **Викладач / Кафедра АІІТ:** є джерелом нормативних навчальних планів, конспектів лекцій та методичних вказівок.
3. **Університетський портал JetIQ ВНТУ:** зовнішня інформаційна система, звідки імпортуються списки дисциплін, теми лабораторних робіт та розклад занять.
4. **Зовнішній провайдер мовних моделей ШІ (OpenRouter / Qwen / Google Gemini API):** хмарний сервіс інференсу сучасних нейромереж для генерації тестових завдань та текстових чернеток.

```mermaid
flowchart TD
    Student["👨‍🎓 Студент ВНТУ<br/>(Група 1АКІТР-26б)"]
    Teacher["👨‍🏫 Викладач кафедри АІІТ"]

    subgraph StudyFlowSystem["🔷 ІНФОРМАЦІЙНА СИСТЕМА STUDYFLOW"]
        Core["StudyFlow Web Service & Telegram Bot<br/>(Автогенерація звітів, тести з лекцій, кеш ШІ)"]
    end

    JetIQ["🏛️ Корпоративний портал JetIQ ВНТУ<br/>(Навчальні плани, дисципліни, розклад)"]
    AICloud["☁️ LLM Provider (OpenRouter / Qwen API)<br/>(Генеративний штучний інтелект)"]

    Student -->|Створює звіти, проходить тести, ставить оцінки| Core
    Teacher -.->|Формує методичні вказівки та лекції| JetIQ
    Core -->|Синхронізація матеріалів курсів| JetIQ
    Core -->|Запити на генерацію (System Prompt + Контекст)| AICloud
    AICloud -->|Валідовані JSON-відповіді з цитатами| Core
```
*Рисунок 3.1 – Діаграма контексту системи (C4 System Context Diagram, Level 1)*

---

### 2. Рівень контейнерів (Containers Diagram, Level 2)
На рівні контейнерів система StudyFlow поділяється на 4 автономні програмні модулі (рисунок 3.2):
- **Web Application Frontend:** статичні HTML5/CSS3/JS файли, які обслуговуються легковажним веб-сервером Nginx. Виконується на стороні браузера користувача.
- **Telegram Bot Client:** мобільний інтерфейс у месенджері Telegram, що працює через Telegram Bot API у режимі Long-polling.
- **Backend API Service:** монолітний сервер на Node.js та TypeScript, який містить маршрутизатор REST API, бізнес-сервіси (DOCX/PDF/AI) та клієнт СУБД.
- **MariaDB Relational Database:** контейнер реляційної бази даних MariaDB 11.4 LTS, що забезпечує надійне зберігання облікових записів, кешу відповідей ШІ та навчальних матеріалів на постійному томі (*Persistent Volume*).

```mermaid
flowchart TD
    subgraph ClientDevices["Клієнтські пристрої"]
        Browser["🌐 Браузер студента<br/>(Desktop / Mobile Safari, Chrome)"]
        Telegram["📱 Telegram App<br/>(iOS / Android / Desktop)"]
    end

    subgraph DockerHost["🖥️ Серверний стек розгортання (Docker Host)"]
        subgraph FrontendContainer["Container: studyflow-frontend"]
            Nginx["🟢 Nginx 1.25 Alpine<br/>Порти: 80 (HTTP), 443 (HTTPS)<br/>• Термінація SSL<br/>• Віддача статики<br/>• Проксування API"]
        end

        subgraph BackendContainer["Container: studyflow-backend"]
            NodeAPI["🔵 Node.js 20 LTS API Service<br/>Порт: 3000 (внутрішній)<br/>• TypeScript REST API<br/>• DocxService & PdfService<br/>• AiService & Zod Engine<br/>• Telegram Bot Polling"]
        end

        subgraph DbContainer["Container: studyflow-mariadb"]
            MariaDB[("🟣 MariaDB 11.4 LTS<br/>Порт: 3306 (внутрішній)<br/>• Таблиці ai_cache, users<br/>• Пул з'єднань, індекси")]
        end
    end

    Browser -->|HTTPS :443| Nginx
    Nginx -->|Статичні ресурси| Browser
    Nginx -->|Проксування /api/* на :3000| NodeAPI
    Telegram <-->|HTTPS Telegram Bot API| NodeAPI
    NodeAPI -->|TCP/IP SQL-пул підключень| MariaDB
```
*Рисунок 3.2 – Діаграма контейнерів системи StudyFlow (C4 Container Diagram, Level 2)*

---

### 3. Рівень компонентів (Components Diagram, Level 3)
Архітектура серверного застосунку базується на патерні розділення обов'язків *Layered Architecture* (рисунок 3.3):

```mermaid
flowchart TD
    subgraph ControllerLayer["1. Рівень маршрутизації (HTTP API Gateway)"]
        Router["HTTP Request Dispatcher (node:http)<br/>• Валідація JSON тіла<br/>• Обробка CORS і заголовків безпеки<br/>• Централізований Error Handler"]
    end

    subgraph ServiceLayer["2. Рівень бізнес-сервісів (Business Services)"]
        DocxSvc["DocxService<br/>Компіляція .docx за ДСТУ ВНТУ"]
        PdfSvc["PdfService<br/>Векторний PDF (PDFKit, 72 pt)"]
        AiSvc["AiService<br/>Промпти, Retry, Zod-валідація"]
        BotSvc["TelegramBot<br/>Inline-клавіатури, сесії, фідбек"]
        JetiqSvc["JetiqClient / Scraper<br/>Парсинг та кешування дисциплін"]
    end

    subgraph RepoLayer["3. Рівень доступу до даних (Repository Layer)"]
        UserRepo["UserRepository"]
        AiCacheRepo["AiCacheRepository (SHA-256)"]
        UsageRepo["UserUsageRepository (Квоти 20/добу)"]
        KbRepo["KnowledgeBaseRepository"]
        JetiqRepo["JetiqRepository"]
        FeedbackRepo["QuestionFeedbackRepository"]
    end

    subgraph DatabaseLayer["4. СУБД"]
        DB[("MariaDB 11.4 Engine")]
    end

    Router --> DocxSvc & PdfSvc & AiSvc & JetiqSvc
    BotSvc --> DocxSvc & AiSvc & JetiqRepo & FeedbackRepo

    AiSvc --> AiCacheRepo & UsageRepo & KbRepo
    DocxSvc & PdfSvc -.-> DB
    UserRepo & AiCacheRepo & UsageRepo & KbRepo & JetiqRepo & FeedbackRepo -->|Параметризований SQL| DB
```
*Рисунок 3.3 – Діаграма компонентів бекенду (C4 Component Diagram, Level 3)*

---

## 3.2. Проєктування реляційної бази даних MariaDB

Для надійного збереження системних даних, обліку користувачів, дедуплікації відповідей ШІ та зберігання бази знань ВНТУ спроєктовано реляційну базу даних у СУБД **MariaDB 11.4 LTS**.

### 1. Нормалізація структури бази даних
Схема бази даних спроєктована із суворим дотриманням вимог **Третьої нормальної форми (3НФ)**:
- **1НФ:** Усі атрибути відношень є атомарними (неподільними). Відсутні повторювані групи або вкладені масиви. Поле `options_json` у таблиці `quiz_questions` зберігається як структурований валідований тип JSON, що оптимізує одночасне читання варіантів відповідей без створення зайвих проміжних таблиць.
- **2НФ:** Кожен неключовий стовпець повною мірою функціонально залежить від первинного ключа таблиці, а не від його частини (актуально для таблиць із складеними ключами, такими як `user_ai_usage` та `question_feedback`).
- **3НФ:** Усі транзитивні функціональні залежності усунуто: атрибути викладачів (`teachers`), курсів (`courses`), лекцій (`lectures`) та лабораторних робіт (`labs`) винесено у відповідні нормалізовані сутності та зв'язано за допомогою зовнішніх ключів (*Foreign Keys*).

На рисунку 3.4 наведено детальну схему зв'язків між усіма 12 таблицями бази даних StudyFlow.

```mermaid
erDiagram
    users ||--o{ user_ai_usage : "використовує квоти"
    courses ||--o{ labs : "містить роботи"
    labs ||--o{ materials_cache : "має методичні матеріали"
    courses ||--o{ lectures : "включає лекційні теми"
    courses ||--o{ presentations : "містить слайди"
    lectures ||--o{ presentations : "ілюструється"
    courses ||--o{ course_quizzes : "генерує тести"
    course_quizzes ||--o{ quiz_questions : "містить питання"
    quiz_questions ||--o{ question_feedback : "отримує оцінки"

    users {
        int id PK
        varchar username UK
        varchar email UK
        varchar password_hash
        enum role
        timestamp created_at
        timestamp updated_at
    }

    courses {
        varchar id PK
        varchar title
        varchar teacher_name
        int semester
        timestamp created_at
        timestamp updated_at
    }

    labs {
        varchar id PK
        varchar course_id FK
        int lab_number
        varchar theme
        text goal
        longtext task_description
        timestamp created_at
        timestamp updated_at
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
        timestamp created_at
        timestamp updated_at
    }

    lectures {
        varchar id PK
        varchar course_id FK
        int lecture_number
        varchar title
        text summary
        longtext content
        varchar source_url
        timestamp created_at
        timestamp updated_at
    }

    presentations {
        varchar id PK
        varchar course_id FK
        varchar lecture_id FK
        varchar title
        varchar file_type
        varchar file_url
        longtext extracted_text
        timestamp created_at
        timestamp updated_at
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
```
*Рисунок 3.4 – Повна реляційна схема бази даних StudyFlow (12 сутностей)*

---

### 2. Фізичний словник даних (Data Dictionary)
Нижче наведено специфікацію ключових таблиць бази даних.

#### Таблиця 3.1 – Специфікація таблиці `ai_cache` (Кеш відповідей ШІ)
| Назва поля | Тип даних | Обмеження | Опис бізнес-значення |
|---|---|---|---|
| `prompt_hash` | VARCHAR(64) | PRIMARY KEY | Криптографічний SHA-256 хеш від нормалізованого тексту запиту |
| `skill_name` | VARCHAR(50) | NOT NULL, INDEX | Назва генеративного вміння (`lecture_quiz`, `lab_draft`, `flashcard`) |
| `skill_version`| INT | NOT NULL, DEFAULT 1 | Версія структури системного промпту для контролю сумісності |
| `response_text`| LONGTEXT | NOT NULL | Валідований JSON-текст відповіді моделі Qwen |
| `tokens_used` | INT | DEFAULT 0 | Кількість спожитих токенів моделі для обліку витрат |
| `created_at` | TIMESTAMP | DEFAULT CURRENT_TIMESTAMP | Точний час фіксації запису в кеші |
| `expires_at` | TIMESTAMP | NULL, INDEX | Час завершення актуальності кешу (TTL, за замовчуванням 7 днів) |

#### Таблиця 3.2 – Специфікація таблиці `user_ai_usage` (Добові квоти користувачів)
| Назва поля | Тип даних | Обмеження | Опис бізнес-значення |
|---|---|---|---|
| `id` | INT | AUTO_INCREMENT, PK | Унікальний числовий ідентифікатор запису |
| `user_identifier`| VARCHAR(128)| NOT NULL | Хеш IP-адреси студента або числовий `telegram_chat_id` |
| `usage_date` | DATE | NOT NULL, INDEX | Календарна дата використання за UTC |
| `request_count`| INT | NOT NULL, DEFAULT 1 | Кількість виконаних запитів до ШІ за поточну добу |
| `last_request_at`| TIMESTAMP | ON UPDATE CURRENT_TIMESTAMP | Час виконання останнього звернення |
| *Індекси* | UNIQUE KEY | `uk_user_date` (`user_identifier`, `usage_date`) | Гарантує суворо один лічильник на день для кожного студента |

#### Таблиця 3.3 – Специфікація таблиці `question_feedback` (Зворотний зв'язок)
| Назва поля | Тип даних | Обмеження | Опис бізнес-значення |
|---|---|---|---|
| `id` | INT | AUTO_INCREMENT, PK | Ідентифікатор оцінки |
| `question_id` | VARCHAR(64) | NOT NULL, INDEX | Зовнішнє посилання на оцінюване питання |
| `user_id` | VARCHAR(128)| NOT NULL, INDEX | Ідентифікатор студента, який поставив оцінку |
| `rating` | ENUM | 'like', 'dislike' | Тип оцінки (позитивна чи скарга) |
| `created_at` | TIMESTAMP | DEFAULT CURRENT_TIMESTAMP | Час виставлення оцінки |
| *Індекси* | UNIQUE KEY | `uk_qf_user_question` (`question_id`, `user_id`) | Забороняє накрутку голосів одним студентом |

---

## 3.3. Реалізація серверної частини на базі Node.js та строго типізованого TypeScript

Серверний модуль побудовано за принципом відсутності залежностей від важких веб-фреймворків (Express, Nest.js), що дозволило досягти максимальної продуктивності та прозорості обробки запитів за рахунок вбудованого модуля `node:http`.

### 1. Конфігурація компілятора TypeScript (`tsconfig.json`)
Для забезпечення максимальної якості коду увімкнено суворий режим компілятора:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "moduleResolution": "node",
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "strictFunctionTypes": true,
    "noImplicitThis": true,
    "alwaysStrict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

### 2. Забезпечення стійкості (Circuit Breaker для СУБД)
Для запобігання падінню сервера у разі аварії MariaDB або під час виконання локальних тестів без піднятого контейнера бази реалізовано механізм швидкого перемикання (*Circuit Breaker*):
```typescript
// backend/src/db/connection.ts
let dbCircuitOpen = false;
let lastDbCheck = 0;

export const pingDatabase = async (): Promise<boolean> => {
  const now = Date.now();
  if (dbCircuitOpen && now - lastDbCheck < 15000) {
    return false; // Fast-fail без очікування тайм-ауту сокета
  }
  try {
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    dbCircuitOpen = false;
    return true;
  } catch (err) {
    dbCircuitOpen = true;
    lastDbCheck = now;
    console.warn("[MariaDB Circuit Breaker] БД тимчасово недоступна, активовано in-memory режим");
    return false;
  }
};
```

---

## 3.4. Модуль генеративного штучного інтелекту: промпт-інжиніринг та валідація Zod

Ядром інтелектуальної системи є сервіс `AiService.ts`, який реалізує конвеєр взаємодії з відкритими мовними моделями Qwen-2.5-Coder та Google Gemma-4 через протокол OpenRouter API.

### 1. Захист від галюцинацій та конструювання системних промптів
Для запобігання вигадуванню фактів розроблено спеціалізований системний промпт для генерації тестів:
```text
Ви — екзаменатор кафедри АІІТ Вінницького національного технічного університету.
Ваше завдання — згенерувати контрольний тест виключно на основі наданого фрагмента лекції.
Правила:
1. Заборонено використовувати зовнішні знання, якщо вони суперечать конспекту.
2. Кожне питання повинно мати рівно 4 варіанти відповідей.
3. Обов'язково заповніть атрибут "sourceQuote" точною дослівного цитатою з тексту лекції, яка підтверджує правильний варіант відповіді.
4. Поверніть виключно валідний JSON-масив без коментарів та Markdown-розмітки.
```

### 2. Декларативна валідація за допомогою Zod
Усі згенеровані моделями дані проходять перевірку на рівні TypeScript схем:
```typescript
export const LectureQuizQuestionSchema = z.object({
  id: z.number().int().positive(),
  question: z.string().min(5, "Питання повинно містити мінімум 5 символів"),
  options: z.array(z.string().min(1)).length(4, "Має бути рівно 4 варіанти відповідей"),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(5, "Пояснення повинно бути змістовним"),
  sourceQuote: z.string().min(5, "Цитата першоджерела є обов'язковою"),
  topic: z.string().optional(),
});
```

Якщо нейромережа повернула сирий текст із порушенням схеми, сервіс автоматично виконує одну повторну спробу (*Retry*), передаючи моделі помилки валідації `zodErr.issues`, що забезпечує коефіцієнт успішного парсингу понад 99.4%.

---

## 3.5. Алгоритм двошарового кешування відповідей ШІ та управління квотами

Для забезпечення миттєвої віддачі результатів при однакових запитах та запобігання перевитраті фінансових лімітів розроблено двоетапний алгоритм кешування (рисунок 3.5).

```mermaid
sequenceDiagram
    autonumber
    actor User as Студент (Веб / Telegram)
    participant Server as HTTP API Gateway
    participant AI as AiService
    participant Hash as SHA-256 Engine
    participant Memory as RAM Cache
    participant DB as MariaDB (ai_cache)
    participant LLM as Qwen AI API

    User->>Server: POST /api/prep/course-quiz {courseId, topic}
    Server->>AI: generateLectureQuizQuestions()
    AI->>Hash: Нормалізація запиту + sha256()
    Hash-->>AI: prompt_hash (напр. "83ab18fe...")

    AI->>Memory: Перевірка оперативної пам'яті
    alt Знайдено в RAM
        Memory-->>AI: Cache HIT (< 5 мс)
    else Немає в RAM
        AI->>DB: SELECT response_text FROM ai_cache WHERE prompt_hash = ?
        alt Знайдено в БД MariaDB
            DB-->>AI: Cache HIT (< 25 мс)
            AI->>Memory: Збереження в RAM
        else Повна відсутність у кеші
            AI->>LLM: Запит до нейромережі
            LLM-->>AI: Згенерований JSON
            AI->>DB: INSERT INTO ai_cache VALUES (...)
            AI->>Memory: Збереження в RAM
        end
    end
    AI-->>Server: Відповідь {fromCache: true/false, questions}
    Server-->>User: HTTP 200 OK
```
*Рисунок 3.5 – Послідовність двошарового кешування запитів до штучного інтелекту*

Хеш розраховується за формулою:

$$\text{hash} = \text{SHA256}(\text{normalize}(\text{courseId}) + \text{normalize}(\text{topic}) + \text{skillVersion})$$

Завдяки цьому механізму повторні проходження тестів за популярними темами не витрачають токени API, а відповідь повертається студенту менш ніж за 30 мілісекунд.

---

## 3.6. Сервіси компіляції документів відповідно до стандарту ВНТУ (DOCX та PDF)

### 1. Модуль компіляції Microsoft Word (`docxService.ts`)
Генератор використовує бібліотеку `docx` версії 9.14 для формування бінарних файлів OpenXML (`.docx` є ZIP-архівом із XML-документами `word/document.xml`, `word/styles.xml` тощо):
- **Розрахунок полів у twips:** 1 дюйм = 72 пункти = 1440 твіпів (twips). Відповідно:
  - Ліве поле: $30 \text{ мм} = 1.181 \text{ дюйма} \approx 1701 \text{ twips}$;
  - Праве поле: $15 \text{ мм} = 0.590 \text{ дюйма} \approx 850 \text{ twips}$;
  - Верхнє і нижнє поля: $20 \text{ мм} = 0.787 \text{ дюйма} \approx 1134 \text{ twips}$.
- **Розмір шрифту:** у стандарті OpenXML кегль задається у напівпунктах (*half-points*). Для тексту 14 pt встановлюється значення `size: 28`, для підписів 12 pt — `size: 24`.
- **Міжрядковий інтервал:** полуторний інтервал кодується як `line: 360` (де 240 — одинарний інтервал).
- **Абзацний відступ:** 1.25 см кодується як `firstLine: 708 twips`.

### 2. Модуль компіляції Adobe Acrobat (`pdfService.ts`)
Для створення PDF-документів використано векторний рушій `pdfkit`:
- Формат аркуша A4: $595.28 \times 841.89$ типографських пунктів (pt).
- Відступи перераховуються у пункти: ліве поле — 85.0 pt, праве — 28.3 pt, верхнє та нижнє — по 56.7 pt.
- Реалізовано динамічний розрахунок розриву сторінок та вбудовування зображень скріншотів із конвертацією Base64-стрічок у бінарні буфери.

---

## 3.7. Розробка клієнтського веб-інтерфейсу

Веб-інтерфейс реалізовано за концепцією легковажного адаптивного моноліту на базі семантичного HTML5 та модульного CSS3.

### 1. Реалізація 3D-анімації перевертання флеш-карток
Для реалізації ефекту об'ємного перевертання картки при кліку використано апаратне прискорення CSS 3D Transforms:
```css
.flip-card {
  perspective: 1000px;
  width: 100%;
  max-width: 520px;
  height: 280px;
}
.flip-card-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transition: transform 0.6s cubic-bezier(0.4, 0.2, 0.2, 1);
  transform-style: preserve-3d;
}
.flip-card.flipped .flip-card-inner {
  transform: rotateY(180deg);
}
.flip-card-front, .flip-card-back {
  position: absolute;
  width: 100%;
  height: 100%;
  backface-visibility: hidden;
  border-radius: 12px;
  padding: 24px;
}
.flip-card-back {
  transform: rotateY(180deg);
  background: #f8fafc;
}
```

### 2. Адаптивність (Mobile-First Responsive Design)
Стилі адаптовано під три ключові типи пристроїв за допомогою медіа-запитів `@media`:
- **Мобільні екрани (360px – 767px):** одноколонкова вертикальна розмітка, повнорозмірні сенсорні кнопки (висота не менше 44px для зручного натискання пальцем), приховані другорядні віджети.
- **Планшети (768px – 1279px):** гнучка сітка з двома колонками, форма введення займає 60% ширини, блок попереднього перегляду — 40%.
- **Десктопи (1280px і вище):** повнофункціональний дашборд із фіксованим меню швидкого доступу та розширеною областю перегляду документа.

---

## 3.8. Проєктування та розробка інтерактивного Telegram-бота

Мобільний бот розроблено на базі фреймворку `grammY` (файл `telegramBot.ts`), який використовує переваги типізації TypeScript та забезпечує неблокуючу обробку оновлень.

### 1. Життєвий цикл сесії тестування
На рисунку 3.6 наведено діаграму станів (*UML State Machine Diagram*) проходження тесту користувачем у чаті Telegram.

```mermaid
stateDiagram-v2
    [*] --> Idle: Користувач у чаті
    Idle --> ChoosingTopic: Команда /quiz або кнопка меню
    ChoosingTopic --> InQuiz: Вибір дисципліни
    state InQuiz {
        [*] --> ShowingQuestion: Генерація / Кеш
        ShowingQuestion --> AnswerSelected: Натискання [A], [B], [C] або [D]
        AnswerSelected --> ShowingFeedback: Редагування повідомлення (✅/❌, цитата)
        ShowingFeedback --> ShowingQuestion: Наступне питання
        ShowingFeedback --> QuizFinished: Останнє питання блоку
    }
    QuizFinished --> ShowingSummary: Підсумковий бал, рекомендація
    ShowingSummary --> Idle: Повернення до головного меню
```
*Рисунок 3.6 – Діаграма станів сесії інтерактивного тестування у Telegram-боті*

### 2. Обробка зворотного зв'язку (система 👍/👎)
Кожне повідомлення з правильною відповіддю супроводжується двома inline-кнопками: `[👍 Зрозуміло]` та `[👎 Некоректне]`. При натисканні на кнопку `[👎 Некоректне]` обробник викликає метод:
```typescript
await QuestionFeedbackRepository.recordFeedback(questionId, userId, "dislike");
```
Якщо загальна кількість скарг від різних користувачів досягає 3, питання автоматично маркується як дефектне:
```sql
UPDATE quiz_questions SET is_flagged = 1 WHERE id = ?;
```
Це гарантує постійне самоочищення бази питань без необхідності ручної модерації викладачем.

---

## 3.9. Комплексне тестування та верифікація працездатності програмного забезпечення

Тестування комплексу StudyFlow включало модульне, інтеграційне та системне тестування.

### 1. Верифікація компілятора та статичний аналіз
Запуск перевірки типів `npm run typecheck` підтвердив 100% відповідність коду правилам суворої типізації без використання явних чи неявних приведень до `any`.

### 2. Автоматизоване тестування генерації DOCX (`testDocxEndpoint.ts`)
- **Негативний тест:** Відправка порожнього POST-запиту на `/api/reports/generate-docx`. Сервер коректно повертає HTTP 400 Bad Request із масивом відсутніх полів: `["discipline", "labNumber", "theme", "goal", "studentName", "groupName"]`.
- **Позитивний тест:** Відправка повного валідного об'єкта. Сервер повертає потік даних розміром 10951 байт. Перевірка перших 4 байтів підтверджує валідну магічну сигнатуру файлу ZIP-архіву DOCX: `0x50 0x4B 0x03 0x04` (`PK\x03\x04`).

### 3. Автоматизоване тестування нових функцій Спринту 2 (`testNewFeatures.ts`)
- **Тест ШІ-автозвіту:** Генерація чернетки звіту з теми «Дослідження методів автентифікації у веб-застосунках». Перевірено наявність 4 обов'язкових розділів та маркерів `[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ]`.
- **Тест кешування:** Перший запит фіксує статус `[AI Cache] MISS`, запис зберігається в MariaDB. Другий ідентичний запит повертає статус `[AI Cache] HIT` за 28 мс.
- **Тест квот:** 21-й запит того самого користувача за поточну добу повертає HTTP 429 Too Many Requests із поясненням українською мовою.

Результати всіх тестів підтвердили відповідність розробленої системи критеріям приймання (*Acceptance Criteria*) обох спринтів.
