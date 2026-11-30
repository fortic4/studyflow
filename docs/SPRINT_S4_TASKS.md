# Sprint S4 Backlog & Tasks (18.11 – 24.11.2026)
## Новий фокус: Система квізів і тестів із ігровою мотивацією (StudyFlow Quiz Pivot)

> **Контекст розвороту продукту (Pivot):**  
> 1. **Звіти до лабораторних (DOCX/PDF):** повністю вилучаються з активного інтерфейсу (історія збережена в git-репозиторії).  
> 2. **Тема курсової роботи:** Офіційна тема кафедри АІІТ ВНТУ — **«Розробка системи тестування студентів»** (уточнення постановки, задача K-09).  
> 3. **Головна цінність:** Студент заходить через JetIQ, бачить предмети поточного семестру, відсортовані **від найслабшого балу**, натискає «Підготуватися» та проходить адаптивні квізи з миттєвим розбором, нарахуванням XP, серіями та бейджами.  
> 4. **Спільний банк квізів (Quiz Bank Reuse):** якщо квіз або питання вже існують у банку — студент отримує їх миттєво без виклику ШІ та без витрати квот.

---

## 🗺️ 1. Користувацький шлях та походження даних

```mermaid
flowchart LR
    subgraph Path["Шлях студента"]
        direction LR
        S1["Вхід через JetIQ"] --> S2["Мої предмети<br/>(від слабкого)"]
        S2 --> S3["Підготовка<br/>(пара квізів)"]
        S3 --> S4["Квіз<br/>(з матеріалів)"]
        S4 --> S5["Підсумок<br/>(XP і фідбек)"]
        S5 -.->|прогрес оновлює порядок| S2
    end
```

```mermaid
flowchart LR
    subgraph DataOrigin["Звідки беруться дані"]
        direction LR
        D1["API JetIQ<br/>(вхід, предмети, матеріали)"] --> D2["Backend + ШІ<br/>(генерація, XP, правила)"]
        D2 --> D3["MariaDB<br/>(квізи, спроби, нагороди)"]
    end
```

---

## ⚡ 2. Алгоритм «Підготуватися» та спільний банк квізів

```mermaid
flowchart TD
    A["Студент: «Підготуватися» (предмет D)"] --> B{"Є готовий квіз у банку?<br/>(ще не пройдений студентом)"}
    B -->|ТАК| C["Показати одразу<br/>(без очікування й без ШІ)"]
    B -->|НІ| D{"Хтось уже генерує таке?<br/>(той самий предмет і параметри)"}
    D -->|ТАК| E["Приєднатися до задачі<br/>(чекаємо результат)"]
    D -->|НІ| F["Створити задачу генерації<br/>(ШІ, перевірка, квота студента)"]
    F --> G["Зберегти в спільний банк<br/>(видно всім студентам предмета)"]
    E --> H["Показати студенту і всім наступним"]
    G --> H
    C --> H
    H --> I["«Фокус»: збирається з банку питань<br/>за слабкими темами, без ШІ"]
```

> **Правила банку:**
> * Квота ШІ списується **тільки** у момент генерації нового квізу. Перегляд готового квізу квоту не чіпає.
> * Автора генерації студентам не показуємо («створено системою»).
> * Соціальний доказ («Пройшли 14 студентів · середній бал 72%») відображається тільки при $\ge 5$ завершених проходженнях.

---

## 🎮 3. Ігрова система мотивації (XP, рівні, серії)

### 3.1. Розрахунок XP за квіз
| Складова | Правило | Стартове значення |
|---|---|---|
| Базове завершення | Завершення всіх питань квізу | **+20 XP** |
| Точність | Пропорційно до відсотка правильних відповідей | **+0…30 XP** (30% від %) |
| Перший квіз дня | Бонус за повернення в систему | **+10 XP** |
| Серія днів (Streak) | За кожен день поспіль (до 7 днів) | **+2 XP / день** (макс. +14) |
| Слабкий предмет | Проходження квізу з нижніх двох предметів | **+15 XP** |
| Покращення | Результат кращий за попередній на $\ge 10$ п.п. | **+25 XP** |
| **Денний ліміт** | Максимально можливий заробіток на добу | **150 XP** |

### 3.2. Рівні та шкала прогресу
* **Рівень 1:** 0 XP  
* **Рівень 2:** 100 XP  
* **Рівень 3:** 250 XP  
* **Рівень 4:** 450 XP  
* **Рівень 5:** 700 XP  
* **Рівень 6:** 1000 XP  
* **Рівень 7:** 1350 XP  
* **Рівень 8:** 1750 XP (поріг зростає на +50 на кожному наступному кроці)

### 3.3. Стартові 10 бейджів
1. `first_step` — «Перший крок» (перший завершений квіз)
2. `warm_up` — «Розігрів» (3 квізи за один день)
3. `flawless` — «Без помилок» (100% правильних у квізі на 5+ питань)
4. `streak_3` — «Серія 3 дні»
5. `streak_7` — «Серія 7 днів»
6. `streak_30` — «Серія 30 днів»
7. `weak_boost` — «Підтяг слабкого» (+10 п.п. по слабкому предмету)
8. `full_coverage` — «Усі предмети» (пройдено хоч 1 квіз з кожного предмета семестру)
9. `pioneer` — «Піонер банку» (перший студент, який згенерував новий квіз для курсу)
10. `feedback_master` — «Майстер фідбеку» (залишено 5 оцінок та відгуків)

---

## 📋 4. Scrum Sprint S4 Live Board (18.11 – 24.11.2026)

**Ціль Спринту 4:**
> Студент проходить повний наскрізний шлях: «Вхід через JetIQ (Mock/API) ➡️ Мої предмети (сортування від слабкого) ➡️ Підготуватися (пошук у банку або генерація) ➡️ Проходження квізу ➡️ Підсумок з XP та рівнем ➡️ Мої результати» із захистом доступу лише до власних даних.

| Task ID | Задача / Опис | Потік | Оцінка | Виконавець | Статус | Гілка (Branch) |
|---|---|---|---|---|---|---|
| **`TASK-Q-00`** | Рефокус: прибрати генерацію звітів, оновити навігацію на сайт квізів | ⚙️ Фундамент | S (0.5d) | Team | 🟢 **Ready** | `feature/TASK-Q-00-refocus` |
| **`TASK-Q-01`** | Вхід через JetIQ (OAuth / Token / Реальний API / Mock-провайдер) | 🔐 Auth & JetIQ | L (1.5d) | Backend Lead | 🟢 **Ready** | `feature/TASK-Q-01-jetiq-auth` |
| **`TASK-Q-02`** | Сесії в `httpOnly` cookie, ролі, доступ виключно до власних результатів | 🔐 Auth & JetIQ | M (1.0d) | Backend | 🟢 **Ready** | `feature/TASK-Q-02-sessions-rbac` |
| **`TASK-Q-03`** | Синхронізація предметів та семестру студента (`disciplines`, `user_disciplines`) | 🔐 Auth & JetIQ | M (1.0d) | Backend / DB | 🟢 **Ready** | `feature/TASK-Q-03-disciplines-sync` |
| **`TASK-Q-05`** | Облік балу студента: значення JetIQ або фолбек середнього наших квізів (`quiz_avg`) | 🔐 Auth & JetIQ | M (0.5d) | Backend | 🟢 **Ready** | `feature/TASK-Q-05-student-scores` |
| **`TASK-Q-04`** | Контекст матеріалів лекцій для генератора ШІ через адаптер JetIQ | 🟣 Ядро ШІ | M (1.0d) | AI Backend | 🟢 **Ready** | `feature/TASK-Q-04-lecture-context` |
| **`TASK-Q-06`** | Головний екран «Мої предмети» (сортування від найнижчого балу, виділення слабкого) | 🎨 Web UI | M (1.0d) | Frontend Lead | 🟢 **Ready** | `feature/TASK-Q-06-subjects-screen` |
| **`TASK-Q-07`** | Алгоритм «Підготуватися»: банк, захист від дублів, пара «Швидкий» + «Фокус» + «20+ Марафон» | 🟣 Ядро ШІ | L (1.5d) | Backend + AI | 🟢 **Ready** | `feature/TASK-Q-07-prepare-bank` |
| **`TASK-Q-08`** | Інтерфейс карток SM-2: 3D переворот, наукові інтервали, Web Audio фідбек, Anki експорт | 🎨 Web UI | M (1.0d) | Fullstack | 🟢 **Ready** | `feature/TASK-Q-08-sm2-flashcards` |
| **`TASK-Q-09`** | Движок XP та екран підсумку: нарахування досвіду, розрахунок рівня, розбір тем | 🎮 Гейміфікація | M (1.0d) | Fullstack | 🟢 **Ready** | `feature/TASK-Q-09-xp-summary` |
| **`TASK-Q-10`** | Екран «Мої результати» (представлення `v_student_results`, фільтрація за сесією) | 🎨 Web UI | S (0.5d) | Frontend | 🟢 **Ready** | `feature/TASK-Q-10-student-results` |
| **`TASK-K-09`** | Оновлення теми та постановки задачі курсової: «Система тестування студентів» | ⚪ Курсова | S (0.5d) | Білан А. Д. | ⚪ To Do | `docs/course/TITLE_AND_INTRO.md` |
| **`TASK-K-06`** | Порівняльний аналіз аналогів: Kahoot, Quizlet, Moodle, Duolingo | ⚪ Курсова | S (0.5d) | Гулішевський О. | ⚪ To Do | `docs/course/CHAPTER_1_ANALYSIS.md` |
| **`TASK-K-01/02`**| Актуалізація журналу Scrum та діаграми Ганта на Спринт 4 | ⚪ Курсова | S (0.5d) | Team | ⚪ To Do | `docs/course/CHAPTER_2_SCRUM.md` |

---

## 🗄️ 5. Схема бази даних MariaDB (Міграція `007_create_quiz_system_pivot.sql`)

```sql
-- Користувачі та JetIQ прив'язка
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  jetiq_user_id VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(160) NOT NULL,
  group_name VARCHAR(32) NULL,
  role ENUM('student','teacher','admin') NOT NULL DEFAULT 'student',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Дисципліни
CREATE TABLE IF NOT EXISTS disciplines (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  jetiq_discipline_id VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  department VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Зв'язок студента з дисциплінами та балами
CREATE TABLE IF NOT EXISTS user_disciplines (
  user_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  semester VARCHAR(32) NOT NULL,
  jetiq_score DECIMAL(5,2) NULL,
  quiz_avg_score DECIMAL(5,2) NULL,
  score_source ENUM('jetiq','quiz_avg') NOT NULL DEFAULT 'quiz_avg',
  score_synced_at DATETIME NULL,
  PRIMARY KEY (user_id, discipline_id, semester),
  CONSTRAINT fk_ud_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_ud_disc FOREIGN KEY (discipline_id) REFERENCES disciplines (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Спільний банк квізів
CREATE TABLE IF NOT EXISTS quizzes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  discipline_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  kind ENUM('quick','focus','teacher') NOT NULL,
  source ENUM('ai','teacher') NOT NULL DEFAULT 'ai',
  status ENUM('draft','approved','hidden','stale') NOT NULL DEFAULT 'approved',
  scope ENUM('shared','personal') NOT NULL DEFAULT 'shared',
  owner_user_id BIGINT UNSIGNED NULL,
  params_hash CHAR(64) NOT NULL,
  variant_no INT NOT NULL DEFAULT 1,
  content_version_hash CHAR(64) NOT NULL,
  times_taken INT NOT NULL DEFAULT 0,
  avg_percent DECIMAL(5,2) NULL,
  rating_up INT NOT NULL DEFAULT 0,
  rating_down INT NOT NULL DEFAULT 0,
  last_used_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_variant (discipline_id, params_hash, variant_no),
  CONSTRAINT fk_q_disc FOREIGN KEY (discipline_id) REFERENCES disciplines (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Захист від дублювання генерації
CREATE TABLE IF NOT EXISTS quiz_generation_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  discipline_id BIGINT UNSIGNED NOT NULL,
  params_hash CHAR(64) NOT NULL,
  status ENUM('queued','running','done','failed') NOT NULL DEFAULT 'queued',
  requested_by BIGINT UNSIGNED NOT NULL,
  quiz_id BIGINT UNSIGNED NULL,
  error TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  INDEX idx_qgr_status (discipline_id, params_hash, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ігрові показники студента
CREATE TABLE IF NOT EXISTS user_game (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  xp_total INT NOT NULL DEFAULT 0,
  level SMALLINT NOT NULL DEFAULT 1,
  streak_current SMALLINT NOT NULL DEFAULT 0,
  streak_best SMALLINT NOT NULL DEFAULT 0,
  last_active_date DATE NULL,
  quizzes_completed INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_ug_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Журнал транзакцій XP
CREATE TABLE IF NOT EXISTS xp_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(32) NOT NULL,
  xp INT NOT NULL,
  attempt_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_xp_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Бейджі
CREATE TABLE IF NOT EXISTS badges (
  code VARCHAR(32) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  description VARCHAR(255) NOT NULL,
  icon VARCHAR(16) NOT NULL DEFAULT '🏅'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_badges (
  user_id BIGINT UNSIGNED NOT NULL,
  badge_code VARCHAR(32) NOT NULL,
  awarded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, badge_code),
  CONSTRAINT fk_ub_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_ub_badge FOREIGN KEY (badge_code) REFERENCES badges (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

## 📅 6. Розклад та графік Спринту 4 (18.11 – 24.11.2026)

```mermaid
gantt
    title Спринт 4: Наскрізний зріз Quiz-системи (18.11 - 24.11.2026)
    dateFormat  YYYY-MM-DD
    axisFormat  %d.%m

    section Події Scrum
    Sprint Planning (Ср 18.11)         :milestone, p1, 2026-11-18, 0d
    Daily Scrums (об 11:00)            :active, d1, 2026-11-18, 7d
    Refinement Спринту 5 (Пт 20.11)    :milestone, p2, 2026-11-20, 0d
    Code Freeze (Пн 23.11)             :milestone, p3, 2026-11-23, 0d
    Review, Демо для викладача (Вт 24.11) :milestone, p4, 2026-11-24, 0d

    section 🔐 Дані та Доступ
    Q-00 Рефокус системи (прибрати звіти) :q0, 2026-11-18, 1d
    Q-01 Вхід через JetIQ (OAuth / Mock)  :q1, 2026-11-18, 2d
    Q-02 Сесії та доступ лише до своїх даних :q2, 2026-11-19, 2d
    Q-03 Предмети поточного семестру      :q3, 2026-11-19, 2d
    Q-05 Бали студента (JetIQ чи quiz_avg):q5, 2026-11-20, 1d
    Q-04 Матеріали для контексту ШІ       :q4, 2026-11-20, 2d

    section 🧠 Квізи та Банк
    Q-07 Підготуватися (банк + генерація) :q7, 2026-11-20, 3d
    Q-08 Проходження квізу й фіксація спроби :q8, 2026-11-21, 2d
    Q-09 Підсумок, XP та рівні            :q9, 2026-11-22, 2d
    Q-10 Таблиця «Мої результати»         :q10, 2026-11-23, 1d

    section 🎨 Інтерфейс
    Q-06 Екран «Мої предмети» (від слабких) :q6, 2026-11-20, 2d

    section ⚪ Курсова робота
    K-09 Оновлення ТЗ під тестування     :k9, 2026-11-19, 2d
    K-06 Аналіз аналогів (Kahoot/Duolingo):k6, 2026-11-21, 2d
    K-01/02 Scrum-журнал та Гант С4       :k1, 2026-11-23, 1d
```

---

## 🛡️ 7. Оновлений Definition of Done (DoD) для Спринту 4
1. **Безпека сесій:** Ідентифікатор студента **ніколи** не береться з параметрів запиту `?userId=...` або тіла запиту; тільки з валідованої сесії `req.session.userId`.
2. **Ізоляція даних:** Написано автоматизований тест, де студент `A` намагається отримати результати студента `B` і отримує `403 Forbidden` або порожній список.
3. **Паролі:** Жодні студентські паролі не зберігаються в MariaDB та не логуються в консоль/файли.
4. **Контракт Mock / API:** Заміна режиму `JETIQ_SOURCE=mock` на `JETIQ_SOURCE=api` повертає однакову структуру об'єктів `Discipline`, `Material`, `Score`.
5. **Адаптивність UI:** Всі екрани («Мої предмети», проходження тесту, підсумок XP) перевірено на 360px, 768px, 1280px.
