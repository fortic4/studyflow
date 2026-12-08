# ДОДАТОК Б. СПЕЦИФІКАЦІЯ МАРШРУТІВ REST API ТА СТРУКТУР ДАНИХ

## Б.1. Зведений перелік маршрутів REST API StudyFlow v1.0

| HTTP Метод | URL-маршрут | Функціональне призначення | Вхідні дані / Авторизація | Формат відповіді |
|:---:|---|---|---|---|
| `GET` | `/api/health` / `/health` | Моніторинг стану API, режиму БД та версії | Публічний (Render Health / Keep-Alive) | JSON `{status: "ok", version, mode}` |
| `POST` | `/api/auth/jetiq` | Живий вхід через JetIQ ВНТУ та видача `sf_session` | JSON `{login, password}` | JSON + `Set-Cookie: sf_session` (або `401`) |
| `POST` | `/api/auth/logout` | Завершення сесії та очищення JetIQ-сесії в пам'яті | `sf_session` cookie / заголовок | JSON `{success: true}` + `Max-Age=0` |
| `GET` | `/api/auth/me` | Отримання поточного ізольованого профілю й стану | `sf_session` / `X-StudyFlow-Session` | JSON `{authenticated, student, game}` |
| `GET`/`PUT` | `/api/account/sync` | Синхронізація профілю, підгрупи, карток SM-2 та журналу | `sf_session` (`403` на чужий `userId`) | JSON `{syncRevision, student, sm2Cards}` |
| `GET` | `/api/subjects` | Список дисциплін студента (від найнижчого балу) | `sf_session` | JSON `{totalCount, weakCount, subjects}` |
| `POST` | `/api/subjects/:id/prepare` | Підготовка квізів (quick/focus/exam) і карток з банку | `sf_session` | JSON `{quizzes, flashcards, topics}` |
| `POST` | `/api/subjects/:id/topic-quiz` | Тематичний тест і картки за обраним модулем/темою | JSON `{topicTitle, count}` | JSON `{quiz, flashcards}` |
| `GET` | `/api/schedule` | Живий розклад занять групи (`view=g`) та наступна пара | `sf_session`, query `subgroup` | JSON `{currentLesson, nextLesson, days}` |
| `POST` | `/api/schedule/prepare-class` | Експрес-розминка з предмету найближчої пари | JSON `{subject, category, lessonKey}` | JSON `{quiz, flashcards}` |
| `GET`/`POST` | `/api/materials` | Перелік і додавання навчальних матеріалів кафедр | Фільтр `disciplineId`, `type` | JSON `{count, materials}` |
| `POST` | `/api/materials/upload-file` | Імпорт `.docx`/`.pptx`/`.txt`/`.json` з витягом тексту | JSON `{fileName, dataBase64}` | JSON `{material, compiledJson}` |
| `POST` | `/api/materials/:id/analyze` | Глибокий NLP/AI-аналіз (глосарій, пастки, захист) | `:id` матеріалу | JSON `{analysis}` |
| `GET` | `/api/materials/:id/json` | Отримання або завантаження моделі **JSON v2.0** | query `?download=1` | JSON `{schemaVersion: "2.0.0", ...}` |
| `POST` | `/api/quiz/submit` | Фіксація результатів тесту, нарахування XP і ECTS | JSON `{disciplineId, answers[]}` | JSON `{score, percentage, ectsGrade, game}` |
| `POST` | `/api/prep/sm2/review` | Перерахунок інтервалу картки за алгоритмом **SM-2** | JSON `{cardId, quality, repetitions, easeFactor}` | JSON `{intervalDays, easeFactor, nextReviewDate}` |
| `POST` | `/api/cards/export-anki` | Генерація файлу Anki (CSV/TSV з UTF-8 BOM) | JSON `{cards[], format, deckName}` | `text/csv; charset=utf-8` |
| `GET` | `/api/student/results` | Персональний журнал тестування й сесій SM-2 | `sf_session` (`403` на чужий `userId`) | JSON `{count, results}` |
| `POST` | `/api/admin/login` | Авторизація адміністратора панелі `#/admin` | JSON `{username, password}` | JSON `{adminToken}` |
| `GET` | `/api/admin/overview` | Системна телеметрія, аудит-лог і банк питань | Header `X-StudyFlow-Admin-Token` | JSON `{metrics, runtime, users, materials}` |

---

## Б.2. Зразки корисних навантажень (Payloads)

### 1. Авторизація через JetIQ (`POST /api/auth/jetiq`):
```json
{
  "login": "01-26-061",
  "password": "********"
}
```
У разі невірного пароля сервер відповідає `HTTP 401`:
```json
{
  "success": false,
  "error": "AUTH_FAILED",
  "message": "Невірний номер заліковки або пароль JetIQ. Перевірте дані та спробуйте ще раз."
}
```

### 2. Перерахунок інтервалу повторення SM-2 (`POST /api/prep/sm2/review`):
```json
{
  "cardId": "fc_prog_1",
  "quality": 4,
  "repetitions": 1,
  "easeFactor": 2.5,
  "intervalDays": 1
}
```
Відповідь сервера:
```json
{
  "success": true,
  "repetitions": 2,
  "easeFactor": 2.5,
  "intervalDays": 6,
  "xpAwarded": 30
}
```
