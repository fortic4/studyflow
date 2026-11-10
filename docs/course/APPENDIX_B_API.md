# ДОДАТОК Б. СПЕЦИФІКАЦІЯ МАРШРУТІВ REST API ТА СТРУКТУРИ ДАНИХ

У цьому додатку наведено повну технічну специфікацію інтерфейсу прикладного програмування (REST API) сервера StudyFlow.

## Б.1. Зведений перелік маршрутів API

| Метод | Шлях (URI) | Призначення | Тіло запиту | Формат відповіді |
|:---:|---|---|---|:---:|
| `GET` | `/` | Діагностика працездатності API Gateway | Відсутнє | `application/json` |
| `GET` | `/health` | Перевірка стану сервера та підключення до MariaDB | Відсутнє | `application/json` |
| `GET` | `/api/courses` | Отримання переліку курсів та дисциплін | `?refresh=true` | `application/json` |
| `GET` | `/api/courses/:id/labs` | Список лабораторних робіт для дисципліни | Відсутнє | `application/json` |
| `GET` | `/api/courses/:id/lectures` | Список лекцій дисципліни | Відсутнє | `application/json` |
| `GET` | `/api/courses/:id/presentations` | Презентації та слайди дисципліни | Відсутнє | `application/json` |
| `GET` | `/api/courses/:id/ai-context` | Нормалізований контекст курсу для ШІ | Відсутнє | `application/json` |
| `POST` | `/api/reports/generate-docx` | Генерація звіту у форматі Microsoft Word | JSON з метаданими звіту | `application/vnd.openxmlformats...` |
| `POST` | `/api/reports/generate-pdf` | Генерація звіту у форматі Adobe PDF | JSON з метаданими звіту | `application/pdf` |
| `POST` | `/api/reports/ai-draft` | ШІ-генерація чернетки звіту | JSON `{discipline, theme...}`| `application/json` |
| `POST` | `/api/prep/quiz` | Генерація питань тесту за вільною темою | JSON `{topic, count}` | `application/json` |
| `POST` | `/api/prep/course-quiz` | Генерація тесту суворо з лекцій викладача | JSON `{courseId, count}` | `application/json` |
| `POST` | `/api/prep/flashcards` | Генерація флеш-карток за темою | JSON `{topic, count}` | `application/json` |
| `GET` | `/api/prep/quota` | Перевірка залишку добової квоти запитів ШІ | `?userId=...` | `application/json` |
| `POST` | `/api/prep/feedback` | Фіксація оцінки 👍 або 👎 на питання тесту | JSON `{questionId, rating}` | `application/json` |
| `GET` | `/api/prep/feedback/:questionId` | Агрегована статистика оцінок питання | Відсутнє | `application/json` |
| `GET` | `/api/deadlines` | Отримання списку активних дедлайнів робіт | Відсутнє | `application/json` |
| `POST` | `/api/admin/cache/clear` | Інвалідація кешу відповідей ШІ | JSON `{skillName}` | `application/json` |

---

## Б.2. Зразки корисних навантажень (Payloads)

### 1. Запит на генерацію чернетки звіту через ШІ (`POST /api/reports/ai-draft`):
```json
{
  "discipline": "Веб-технології та веб-дизайн",
  "labNumber": 2,
  "theme": "Розробка адаптивного клієнтського інтерфейсу",
  "goal": "Оволодіти практичними навичками побудови адаптивних сіток за допомогою CSS Flexbox та Grid Layout",
  "notes": "Використано медіа-запити @media для розширень 360px та 768px"
}
```

**Відповідь сервера (HTTP 200 OK):**
```json
{
  "success": true,
  "draft": {
    "goal": "Оволодіти практичними навичками побудови адаптивних сіток за допомогою CSS Flexbox та Grid Layout",
    "theoreticalBackground": "Сучасні стандарти веб-розробки передбачають побудову інтерфейсів...",
    "steps": [
      {
        "stepNumber": 1,
        "title": "Підготовка розмітки документа HTML5",
        "description": "Створено каркас веб-сторінки з використанням семантичних тегів <header>, <main>, <section>..."
      },
      {
        "stepNumber": 2,
        "title": "Створення адаптивної сітки",
        "description": "Налаштовано CSS Grid контейнер із правилом grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)). [ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]"
      }
    ],
    "conclusion": "Виконуючи лабораторну роботу №2, я успішно опанував методики побудови адаптивних інтерфейсів. Мету лабораторної роботи досягнуто."
  }
}
```

### 2. Запит на генерацію тесту з лекцій викладача (`POST /api/prep/course-quiz`):
```json
{
  "courseId": "web-technologies",
  "topic": "Протоколи HTTP/HTTPS та механізм CORS",
  "count": 3
}
```

**Відповідь сервера (HTTP 200 OK):**
```json
{
  "success": true,
  "courseId": "web-technologies",
  "topic": "Протоколи HTTP/HTTPS та механізм CORS",
  "count": 3,
  "fromCache": true,
  "questions": [
    {
      "id": 1,
      "question": "Яким HTTP-методом браузер надсилає попередній preflight-запит перед CORS-запитом?",
      "options": [
        "OPTIONS",
        "HEAD",
        "TRACE",
        "POST"
      ],
      "correctOptionIndex": 0,
      "explanation": "Браузер автоматично відправляє запит OPTIONS для перевірки заголовків безпеки сервера.",
      "sourceQuote": "Для складних запитів браузер спочатку надсилає попередній preflight-запит методом OPTIONS."
    }
  ]
}
```
