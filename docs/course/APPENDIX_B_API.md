## Додаток Б. Специфікація програмного інтерфейсу REST API та структур даних

Програмна взаємодія між клієнтським веб-застосунком StudyFlow PWA та серверним ядром на платформі Node.js здійснюється за архітектурним стилем REST через захищений протокол HTTPS із обміном даними у форматі JSON та автоматичним стисненням відповідей алгоритмом `gzip`. Зведений перелік реалізованих серверних маршрутів подано в таблиці Б.1.

Таблиця Б.1 – Специфікація програмних маршрутів REST API веб-системи StudyFlow

| HTTP Метод | URL-маршрут | Функціональне призначення маршруту | Авторизація / Захист | Формат відповіді |
|---|---|---|---|---|
| `GET` | `/api/health` | Перевірка стану сервера, версії релізу та режиму сховища даних | Публічний (Keep-Alive) | JSON `{status, version, mode}` |
| `POST` | `/api/auth/jetiq` | Автентифікація за номером заліковки та паролем у JetIQ ВНТУ | Публічний (`401` на збій) | JSON + `Set-Cookie: sf_session` |
| `POST` | `/api/auth/logout` | Завершення сесії студента та очищення серверного контексту | `sf_session` (`HttpOnly`) | JSON `{success}` + `Max-Age=0` |
| `GET` | `/api/auth/me` | Отримання поточного ізольованого профілю та показників XP | `sf_session` | JSON `{authenticated, student, game}` |
| `GET`/`PUT` | `/api/account/sync` | Двостороння синхронізація профілю, карток SM-2 та журналу | `sf_session` + RBAC `403` | JSON `{syncRevision, sm2Cards}` |
| `GET` | `/api/subjects` | Перелік дисциплін студента, відсортованих від найнижчого балу | `sf_session` | JSON `{totalCount, weakCount, subjects}` |
| `POST` | `/api/subjects/:id/prepare` | Отримання варіантів квізів (`quick`/`focus`/`exam`) із банку | `sf_session` | JSON `{quizzes, flashcards, topics}` |
| `POST` | `/api/subjects/:id/topic-quiz` | Формування цільового тесту та карток за конкретною темою | `sf_session` | JSON `{quiz, flashcards}` |
| `GET` | `/api/schedule` | Завантаження живого розкладу занять групи (`view=g`) із JetIQ | `sf_session` | JSON `{currentLesson, nextLesson, days}` |
| `POST` | `/api/schedule/prepare-class` | Генерація експрес-розминки до найближчої пари за розкладом | `sf_session` | JSON `{quiz, flashcards}` |
| `GET`/`POST` | `/api/materials` | Перегляд каталогу та додавання навчальних матеріалів кафедр | `sf_session` | JSON `{count, materials}` |
| `POST` | `/api/materials/upload-file` | Завантаження файлів `.docx`/`.pptx`/`.txt`/`.json` із парсингом | `sf_session` (ліміт 12 МБ) | JSON `{material, compiledJson}` |
| `POST` | `/api/materials/:id/analyze` | Структурний аналіз конспекту (глосарій, запитання, сегменти) | `sf_session` | JSON `{analysis}` |
| `GET` | `/api/materials/:id/json` | Експорт канонічної моделі навчального матеріалу JSON v2.0 | `sf_session` | JSON `{schemaVersion: "2.0.0"}` |
| `POST` | `/api/quiz/submit` | Збереження спроби тестування, обчислення XP та шкали ECTS | `sf_session` | JSON `{score, percentage, ectsGrade, game}` |
| `POST` | `/api/prep/sm2/review` | Перерахунок інтервалу повторення флеш-картки за моделлю SM-2 | `sf_session` | JSON `{intervalDays, easeFactor, nextReviewDate}` |
| `POST` | `/api/cards/export-anki` | Генерація колоди карток у форматі Anki CSV/TSV з UTF-8 BOM | `sf_session` | `text/csv; charset=utf-8` |
| `GET` | `/api/student/results` | Журнал усіх пройдених тестів і карткових сесій студента | `sf_session` + RBAC `403` | JSON `{count, results}` |
| `POST` | `/api/admin/login` | Захищений вхід до консолі `#/admin` (`SHA-256` + lockout) | Облікові дані `.env` | JSON `{adminToken}` |
| `GET` | `/api/admin/overview` | Збір системних KPI, журналу аудиту API та статистики банку | `X-StudyFlow-Admin-Token` | JSON `{metrics, runtime, auditLog}` |

Нижче наведено типові приклади JSON-повідомлень обміну між клієнтом та сервером.

Приклад 1 — відповідь сервера при спробі входу з недійсними обліковими даними JetIQ (`POST /api/auth/jetiq`, статус `HTTP 401`):
```json
{
  "success": false,
  "error": "AUTH_FAILED",
  "message": "Невірний номер заліковки або пароль JetIQ. Перевірте дані та спробуйте ще раз."
}
```

Приклад 2 — структура валідованого тестового запитання спільного банку квізів (`LectureQuizQuestionSchema`):
```json
{
  "id": 1,
  "question": "Який HTTP-атрибут cookie унеможливлює зчитування сесійного токена клієнтським JavaScript-кодом під час XSS-атаки?",
  "options": [
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=86400",
    "Access-Control-Allow-Origin"
  ],
  "correctOptionIndex": 0,
  "explanation": "Прапорець HttpOnly забороняє доступ до cookie через API document.cookie у браузері.",
  "sourceQuote": "Сесійні ідентифікатори передаються виключно у заголовку Set-Cookie з прапорцем HttpOnly.",
  "topic": "Безпека веб-сесій та протокол HTTP"
}
```

Приклад 3 — запит і відповідь маршруту перерахунку інтервалу флеш-картки за алгоритмом SuperMemo-2 (`POST /api/prep/sm2/review`):
```json
{
  "cardId": "fc_web_04",
  "quality": 5,
  "repetitions": 2,
  "easeFactor": 2.6,
  "intervalDays": 6
}
```
```json
{
  "success": true,
  "repetitions": 3,
  "easeFactor": 2.7,
  "intervalDays": 16,
  "xpAwarded": 25
}
```

Наведена специфікація підтверджує уніфікованість контрактів обміну даними між веб-інтерфейсом, сервером застосунків та підсистемою моніторингу.
