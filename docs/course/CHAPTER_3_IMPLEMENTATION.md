# РОЗДІЛ 3. ПРОЄКТУВАННЯ ТА ПРОГРАМНА РЕАЛІЗАЦІЯ СИСТЕМИ STUDYFLOW

## 3.1. Загальна архітектура системи за моделлю C4 (Context та Container рівні)

Програмна система **StudyFlow v1.0** спроєктована за багаторівневою модульною архітектурою з розділеним клієнт-серверним розгортанням. На відміну від монолітних рішень із жорсткою прив'язкою фронтенду до бекенд-сервера, клієнтська частина винесена у легковажний Progressive Web App на статичному CDN (GitHub Pages), що взаємодіє з REST API на сервері додатків (Render Web Service) через захищений CORS-міст із передачею ізольованих cookie-сесій (`credentials: 'include'`).

На рисунку 3.1 зображено архітектуру контейнерів системи StudyFlow відповідно до нотації **C4 Model** (рівень Container).

![Архітектура системи StudyFlow за моделлю C4](diagrams/fig_3_1_c4_architecture.png)

```mermaid
flowchart TB
    Student(["Студент ВНТУ<br/>Веб-браузер / Смартфон"])
    Admin(["Адміністратор / Викладач<br/>Панель #/admin"])

    subgraph Client["Клієнтський рівень — GitHub Pages (HTTPS CDN)"]
        SPA["Web SPA + PWA<br/>HTML5 / CSS3 / Vanilla JS<br/>4 вкладки + Service Worker"]
    end

    subgraph Backend["Серверний рівень — Render Web Service (Node.js + TypeScript)"]
        API["REST API Gateway<br/>backend/src/index.ts<br/>CORS + Gzip + HttpOnly Cookies"]
        Auth["JetIQAuth & AccountState<br/>Ізоляція сесій та RBAC"]
        Engines["Навчальні рушії<br/>QuizBankService + SM2Service<br/>MaterialJsonCompiler + AnkiService"]
        AI["AI / NLP Шар<br/>MaterialAnalysisService + Zod + SHA-256"]
        Bot["Telegram Bot<br/>grammY Framework"]
    end

    subgraph External["Зовнішні сервіси та сховища"]
        JetIQ[("API JetIQ ВНТУ\niq.vntu.edu.ua")]
        DB[("MariaDB 11.4 LTS /\nAccountState JSON")]
        LLM[("OpenRouter / Qwen / Gemma")]
        TG[("Telegram Bot API")]
    end

    Student --> SPA
    Admin --> SPA
    Student -.-> TG
    SPA -->|"HTTPS REST + HttpOnly"| API
    API --> Auth
    API --> Engines
    API --> AI
    Bot --> Engines
    Auth -->|"login / journ_list / view=g"| JetIQ
    Auth --> DB
    Engines --> DB
    AI -->|"Cache MISS"| LLM
    Bot --> TG
```
*Рисунок 3.1 – Багаторівнева контейнерна архітектура системи StudyFlow (C4 Model)*

Ключові архітектурні переваги даного підходу:
- **Незалежне масштабування:** інтерфейс завантажується з найближчого CDN-вузла GitHub Pages та кешується локально через Service Worker (`studyflow-vntu-v16-prod`).
- **Нуль витоків секретів:** студентський браузер ніколи не взаємодіє напряму з LLM-ключами або адміністративними секретами, а `iq.vntu.edu.ua` (який не віддає браузерних заголовків `Access-Control-Allow-Origin`) опитується безпечно через серверний контур Node.js.
- **Відмовостійкість Circuit Breaker:** у разі недоступності MariaDB у хмарному середовищі система безшовно перемикається в `in-memory` режим із атомарним збереженням стану акаунтів у `AccountStateService`.

---

## 3.2. Моделювання даних: схема MariaDB та персистентне сховище стану акаунтів

Реляційне сховище проєктовано у СУБД MariaDB 11.4 LTS у третій нормальній формі (3НФ) з урахуванням специфіки адаптивного тестування, кешування ШІ та ізоляції студентських сесій (`backend/src/repositories/`). Для роботи без підключеного зовнішнього кластера БД розроблено сервіс `AccountStateService` (`backend/src/services/accountStateService.ts`), який підтримує атомарне збереження профілів, XP, історії результатів, карток SM-2 і налаштувань (`accounts_state.json`).

ER-діаграму моделі даних зображено на рисунку 3.2.

![ER-діаграма бази даних системи StudyFlow](diagrams/fig_3_2_er_database.png)

```mermaid
erDiagram
    USERS ||--o{ QUIZ_ATTEMPTS : submits
    USERS ||--o{ SM2_CARDS : reviews
    USERS ||--o{ USER_AI_USAGE : consumes
    COURSES ||--o{ TEACHER_MATERIALS : contains
    COURSES ||--o{ QUIZ_VARIANTS : has
    QUIZ_VARIANTS ||--o{ QUIZ_QUESTIONS : includes
    QUIZ_QUESTIONS ||--o{ QUESTION_FEEDBACK : receives

    USERS {
        varchar id PK
        varchar jetiq_login
        varchar display_name
        varchar group_name
        int total_xp
        int streak_days
    }
    COURSES {
        varchar id PK
        int jetiq_card_id
        varchar title
        varchar teacher_name
        int current_score
    }
    TEACHER_MATERIALS {
        varchar id PK
        varchar course_id FK
        varchar title
        varchar doc_type
        longtext content_text
        varchar sha256_hash
    }
    QUIZ_VARIANTS {
        varchar id PK
        varchar course_id FK
        varchar kind
        varchar topic_title
        datetime created_at
    }
    QUIZ_QUESTIONS {
        varchar id PK
        varchar variant_id FK
        text question_text
        json options_json
        int correct_idx
        text source_quote
        tinyint is_flagged
    }
    QUIZ_ATTEMPTS {
        varchar id PK
        varchar user_id FK
        varchar course_id
        int score
        int total
        int xp_earned
    }
    SM2_CARDS {
        varchar id PK
        varchar user_id FK
        int repetitions
        float ease_factor
        int interval_days
        datetime next_review_at
    }
    AI_CACHE {
        char64 prompt_hash PK
        longtext response_json
        datetime expires_at
    }
    USER_AI_USAGE {
        varchar user_id PK
        date usage_date PK
        int request_count
    }
    QUESTION_FEEDBACK {
        varchar id PK
        varchar question_id FK
        varchar user_id
        enum vote
    }
```
*Рисунок 3.2 – Концептуально-логічна ER-діаграма даних системи StudyFlow*

*Таблиця 3.1 – Призначення ключових сутностей сховища StudyFlow*

| Сутність / Таблиця | Призначення та бізнес-правила | Ключові індекси / Захист |
|---|---|---|
| `USERS` | Профіль студента ВНТУ, група, XP, рівень і серія днів | Унікальний `id`, ізольований по `sf_session` |
| `COURSES` | Синхронізовані з JetIQ дисципліни, модулі М1/М2 та ECTS | `jetiq_card_id`, сортування за найнижчим балом |
| `TEACHER_MATERIALS` | Лекції, презентації, методички, силабуси кафедр | `course_id`, хеш вмісту для компіляції JSON v2.0 |
| `QUIZ_VARIANTS` / `QUIZ_QUESTIONS` | Варіанти тестів спільного банку (`quick`, `focus`, `exam`) | `is_flagged` для автоприховання після 3 скарг |
| `SM2_CARDS` | Персональний прогрес інтервального повторення SM-2 | Складений ключ `(user_id, card_id)` |
| `AI_CACHE` / `USER_AI_USAGE` | Кеш промптів за `SHA-256` та облік добових квот (20/добу) | `PRIMARY KEY (prompt_hash)` |

---

## 3.3. Реалізація серверного ядра на Node.js/TypeScript та ізольована автентифікація JetIQ API

Серверне ядро реалізовано в модулі `backend/src/index.ts` без надлишкових фреймворків безпосередньо поверх стандартного модуля `node:http` та строгої типізації TypeScript (`"strict": true`). У модулі `backend/src/utils/http.ts` інкапсульовано допоміжні механізми:
- динамічне віддзеркалення заголовка `Origin` з `Access-Control-Allow-Credentials: true` (обов'язкова умова для крос-доменних `HttpOnly` cookies між GitHub Pages і Render) та підтримка `Access-Control-Allow-Private-Network: true`;
- автоматичне стиснення відповідей JSON алгоритмом `gzip` (для корисних навантажень понад 1024 байти);
- обмеження розміру тіла запиту (12 МБ) та захист від некоректного JSON.

### Ізоляція та автентифікація через офіційний API JetIQ (`JetIQApiService`)
Авторизація студентів здійснюється виключно через номер залікової книжки та пароль кабінету **JetIQ ВНТУ** (`POST /api/auth/jetiq`). Особливу увагу приділено безпеці облікових даних і розділенню сесій у багатокористувацькому режимі:
1. Пароль студента використовується лише в оперативному `POST`-запиті до `https://iq.vntu.edu.ua/b04213/curriculum/api.php`, **ніколи не зберігається** на диску, у базі даних чи сесіях, а в усіх логах параметри `pwd`/`password`/`session` примусово маскуються регулярним виразом.
2. У структурі `JetIQStudentSession` окремо зберігаються токен сесії `sessionToken` (`raw.session || raw.iq_sid`) та `phpSessionId` (`Set-Cookie: PHPSESSID`), що виключає помилки під час подальших викликів `journ_list`, `journ_view` і розкладу `view=g`.
3. Сервер прив'язує кожну сесію JetIQ до конкретного власника (`JetIQApiService.getSessionForStudent(profile)`); позичання активної сесії іншого студента повністю заборонене.
4. Запит із невірним логіном/паролем JetIQ відхиляється з кодом HTTP `401 AUTH_FAILED` (без створення фіктивних профілів), а при виході (`POST /api/auth/logout`) сервер очищає як клієнтський `HttpOnly` cookie (`Max-Age=0`), так і пам'ять JetIQ-сесії на бекенді.

На рисунку 3.3 наведено UML-діаграму послідовності захищеної автентифікації та завантаження даних студента.

![Послідовність автентифікації через JetIQ та видачі HttpOnly cookie](diagrams/fig_3_3_auth_sequence.png)

```mermaid
sequenceDiagram
    actor User as Студент (Браузер PWA)
    participant API as Backend API (Render)
    participant Auth as JetiqAuth & AccountState
    participant JetIQ as JetIQ API (iq.vntu.edu.ua)

    User->>API: POST /api/auth/jetiq {login, password}
    API->>Auth: loginWithJetIQ(login, password)
    Auth->>JetIQ: POST api.php?login=...&pwd=...
    alt Невірні дані JetIQ
        JetIQ-->>Auth: {"session": "wrong login or password"}
        Auth-->>API: Error (invalid credentials)
        API-->>User: HTTP 401 AUTH_FAILED
    else Успішна авторизація
        JetIQ-->>Auth: sessionToken + PHPSESSID + профіль
        Auth->>JetIQ: GET api.php?action=journ_list + journ_view
        JetIQ-->>Auth: Дисципліни, модулі M1/M2, ECTS
        Auth->>Auth: issueSessionToken() + ізоляція
        Auth-->>API: token + accountSnapshot
        API-->>User: HTTP 200 + Set-Cookie: sf_session (HttpOnly, SameSite=None, Secure)
    end
```
*Рисунок 3.3 – Діаграма послідовності ізольованої автентифікації через JetIQ API та видачі cookie*

---

## 3.4. Конвеєр обробки навчальних матеріалів: парсер JetIQ, JSON v2.0 компілятор і AI-аналіз

Для перетворення розрізнених методичних матеріалів у структуроване джерело знань реалізовано триступеневий конвеєр:
1. **Синхронізація та імпорт (`JetIqMaterialSyncService`):** автоматично знаходить картки навчально-методичного забезпечення кафедри в реєстрі JetIQ (`method/subj3.php`, `by2.php`), а також приймає завантажені студентом або викладачем файли (`.docx`, `.pptx`, `.txt`, `.md`, `.json`).
2. **Компілятор канонічної моделі JSON v2.0 (`MaterialJsonCompilerService`):** розбиває сирий текст конспекту на логічні модулі, виокремлює терміни, формули та правила, розраховує контрольний відбиток SHA-256 і формує детерміновану схему `compiledJson`, готову для побудови тестів або завантаження у форматі `.json`.
3. **Глибокий аналізатор (`MaterialAnalysisService`):** формує структуроване резюме (`executiveSummary`), оцінку складності (`difficultyLevel`, `difficultyLabel`), орієнтовний час опрацювання (`estimatedMinutes`), показник покриття (`readinessScore`), глосарій термінів, питання для захисту (`defenseQuestions`), типові помилки (`pitfalls`) та розбиття на тематичні сегменти (`topicSegments`) з можливістю миттєвого запуску квізу саме за обраним підрозділом (`POST /api/materials/:id/topic-quiz`).

---

## 3.5. Спільний банк квізів, валідація Zod, двошаровий кеш SHA-256 та алгоритм SM-2

Щоб гарантувати миттєву видачу тестів без зайвих звернень до LLM та виключити помилки форматування відповіді, взаємодія сервісів `QuizBankService`, `AiService`, `AiValidation` та `Sm2Service` побудована за алгоритмом, наведеним на рисунку 3.4.

![Алгоритм спільного банку квізів, кешу SHA-256 та SM-2](diagrams/fig_3_4_quiz_sm2_flow.png)

```mermaid
flowchart TD
    Req["Запит студента: Підготовка (предмет D, режим quick/focus/exam)"] --> Bank{"Готовий варіант є у QuizBankService?"}
    Bank -->|ТАК| Filter["Фільтрація flagged-питань і вже пройдених"]
    Filter --> Out["Миттєва видача 10/15/25 питань"]
    Bank -->|НІ| Hash["SHA-256 хешування (дисципліна + контент + рівень)"]
    Hash --> Cache{"Збіг у двошаровому кеші RAM / MariaDB?"}
    Cache -->|HIT| Out
    Cache -->|MISS| LLM["Виклик ШІ (Qwen/Gemma) + системний промпт<br/>(суворо за конспектом, без мета-питань)"]
    LLM --> Zod{"Валідація схемою Zod\n(4 варіанти + sourceQuote)"}
    Zod -->|Помилка| Retry["Автоматичний Retry або NLP fallback"]
    Retry --> Save["Збереження в кеш і QuizBankService"]
    Zod -->|Успіх| Save
    Save --> Out
    Out --> Practice["Проходження квізу / Картки SM-2 -> XP та ECTS"]
```
*Рисунок 3.4 – Алгоритм функціонування спільного банку квізів, кешу SHA-256 та підсистеми SM-2*

Важливим аспектом якості тестового банку є **фільтр контентних питань**: усі питання формуються суворо за змістом самої предметної області (визначення, формули, алгоритми, порівняння, приклади коду), а службові мета-питання («Хто викладач курсу?», «Скільки сторінок у методичці?») програмно відфільтровуються. Додатково кожне питання містить цитату першоджерела (`sourceQuote`), кнопку оцінювання 👍/👎 та автоматичне блокування після накопичення трьох скарг.

---

## 3.6. Клієнтський веб-інтерфейс PWA (4 вкладки), експорт в Anki та гейміфікація

Клієнтська частина (`frontend/index.html`, `frontend/css/styles.css`, `frontend/js/app.js`, `frontend/sw.js`) реалізована виключно засобами **HTML5, CSS3 та нативного JavaScript** без громіздких сторонніх фреймворків, що дозволило досягти мінімального розміру бандла і миттєвого рендерингу.

Після продуктового спрощення інтерфейс складається з чотирьох логічно завершених вкладок (адаптованих як під десктопну сегментовану панель, так і під нижню мобільну навігацію на екранах шириною до `390px`):
1. **«📚 Предмети»:** картки дисциплін студента, автоматично відсортовані від найнижчого рейтингового балу до найвищого, із розбивкою за модулями (`М1`, `М2`), формою контролю, шкалою `ECTS` та віджетом найближчої пари з розкладу JetIQ (`🚀 Експрес-розминка`).
2. **«📁 Матеріали»:** бібліотека лекцій і методичок з пошуком, фільтрацією, завантаженням власних файлів, 4-вкладковим модальним вікном перегляду («Конспект», «AI-Аналіз», «Квіз за темою», «JSON v2.0»).
3. **«🎯 Квізи»:** режим тренувальних тестів (10 / 15 / 25 питань, таймер 45 с на питання, який автоматично ставиться на паузу поза сторінкою квізу, миттєве пояснення з цитатою лекції, шкала прогресу комбо) та інтерактивна колода **3D-флеш-карток SM-2** з кнопками оцінювання складності, режимом «Зубріння» (Cram) та експортом в **Anki (`.csv`/`.tsv` з UTF-8 BOM)**.
4. **«📊 Журнал»:** KPI-метрики досвіду (XP, рівень, серія днів, середня точність), графік засвоєння за дисциплінами та фільтрована таблиця пройдених активностей, синхронізована між відкритими вкладками браузера через `BroadcastChannel`.

---

## 3.7. Модуль інтерактивного Telegram-бота та захищена панель адміністратора

### Інтерактивний Telegram-бот (`backend/src/bot/telegramBot.ts`)
Бот побудовано на типізованій бібліотеці `grammY` із постійною клавіатурою та inline-інтерфейсом:
- команди `/start`, `/help`, `/courses`, `/deadlines`;
- `/quiz [тема]` — покрокове тестування безпосередньо в месенджері з кнопками `[A]–[D]` та миттєвим розбором і оцінкою 👍/👎;
- `/cards [тема]` та `/anki [тема]` — повторення флеш-карток і відправка готового файлу Anki CSV у чат.

### Панель адміністратора (`#/admin`)
Закритий контур керування системою захищено окремою сесією адміністратора (`AdminService`). Перевірка логіна й пароля зі змінних середовища `.env` виконується криптографічно безпечним порівнянням `crypto.timingSafeEqual` над SHA-256 дайджестами з обмеженням частоти спроб (блокування IP на 5 хвилин після 6 невдалих входів). Панель надає 8 живих KPI-показників (аптайм, кількість API-запитів і середня затримка, активні сесії, пройдені квізи, експорти в Anki, кількість матеріалів, JSON-компіляції), журнал аудиту API-подій у реальному часі та інструменти адміністрування бази знань і скидання кешу.
