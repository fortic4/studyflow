# Scrum & AI Agents Collaboration Guide — StudyFlow

Цей посібник регламентує спільну роботу команди (Product Owner, Backend Devs, Frontend Dev, UI/UX Designer) та їхніх ШІ-агентів у проєкті **StudyFlow**.

---

## 1. Організація спільного робочого простору

| Інструмент | Призначення | Відповідальний |
|---|---|---|
| **GitHub Repository** (`studyflow`) | Єдине джерело коду (Monorepo: `backend/`, `frontend/`, `docs/`) | Вся команда |
| **GitHub Projects (Board)** | Scrum-борд задач: `Backlog`, `Sprint`, `In progress`, `Review`, `Done` | Product Owner / Scrum Master |
| **Figma Project** | Дизайн-система, макети та UI-компоненти | UI/UX Designer |
| **Discord / Telegram** | Асинхронні щоденні стендапи (Daily Standups), блокери та обговорення | Вся команда |

---

## 2. Ролі учасників та їхні ШІ-агенти

```text
[Product Owner] + (Scrum/PM Agent)
      │
      ├──> [Backend Devs] + (Dev & DB Agent)   ──> Node.js, TS, MariaDB, DOCX, Qwen AI
      ├──> [Frontend Dev] + (UI Agent)         ──> HTML5, CSS3, Fetch API
      └──> [UI/UX Designer] + (Design Agent)   ──> Figma (екрани Звітів та Тестів)
```

### 2.1. Product Owner (PO) & Scrum Agent
- **Обов'язки людини:** пріоритизація задач, фіксація вимог, рев'ю спринту та прийомка інкрементів.
- **Роль ШІ-агента:** формування User Stories, розбиття задач на підзадачі з оцінкою (S/M/L), контроль дотримання фокусу на 2 пріоритетах (звіти та екзамени).

### 2.2. Backend Розробники & Dev/DB Agent
- **Обов'язки людини:** написання логіки сервера, взаємодія з MariaDB, інтеграція з API JetIQ та Qwen, експорт звітів у DOCX.
- **Роль ШІ-агента:** генерація типізованого коду (TypeScript strict), складання безпечних параметризованих SQL-запитів, написання сервісу формування документів `.docx` (через бібліотеку `docx`).

### 2.3. Frontend Розробник & UI Agent
- **Обов'язки людини:** верстка інтерфейсу за макетами Figma, підключення API запитів (`fetch`).
- **Роль ШІ-агента:** семантична розмітка HTML5, побудова адаптивної CSS-системи без сторонніх важких фреймворків, обробка помилок у формах.

### 2.4. UI/UX Designer & Design Agent
- **Обов'язки людини:** створення концепту інтерфейсу у Figma, прототипування двох головних сценаріїв.
- **Роль ШІ-агента:** генерація структури wireframes, підбір дизайн-токенів (кольори, типографіка, відступи), підготовка специфікацій для розробників.

---

## 3. Золоті правила для ШІ-агентів (System Guidelines)

Кожен розробник або дизайнер передає у системний промпт свого ШІ-інструменту наступні правила:

1. **Фокус на двох пріоритетах:**
   - Пріоритет 1: Швидкі звіти до лабораторних робіт з вивантаженням у форматі **DOCX**.
   - Пріоритет 2: Підготовка до колоквіумів/екзаменів (режими флеш-карток та інтерактивних тестів).
   - Усі сторонні ідеї одразу пропонувати в `Backlog`.
2. **Git Workflow:**
   - ШІ-агенти ніколи не комітять прямо в `main`.
   - Одна задача = одна гілка (`feature/<issue-number>-<name>`) = один Pull Request у гілку `dev`.
   - Завжди заповнювати `pull_request_template.md`.
3. **Безпека та конфіденційність:**
   - Жодних реальних паролів, токенів чи API-ключів у коді або промптах (тільки `.env`).
   - SQL-запити до MariaDB — **виключно параметризовані** (`pool.query(sql, [params])`).
   - Деструктивні команди (`DROP TABLE`, `DELETE WITHOUT WHERE`) заборонені.
4. **Формат звітів:**
   - Документи генеруються сервером за допомогою бібліотеки `docx` із дотриманням стандартів оформлення робіт ВНТУ (шрифт Times New Roman, відступи 1.5, поля).

---

## 4. Специфікація модуля генерації DOCX (Backend)

Генерація звітів реалізується через Node.js модуль `docx`. Приклад базової архітектури:

```typescript
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from "docx";

export interface LabReportData {
  university: string;
  department: string;
  discipline: string;
  labNumber: number;
  theme: string;
  goal: string;
  studentName: string;
  group: string;
  teacherName: string;
  content: string;
  conclusion: string;
}

export const generateLabReportDocx = async (data: LabReportData): Promise<Buffer> => {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: data.university.toUpperCase(),
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: `Кафедра: ${data.department}`,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: `ЗВІТ\nдо лабораторної роботи №${data.labNumber}`,
            heading: HeadingLevel.TITLE,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: `з дисципліни: "${data.discipline}"`,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: `Тема: ${data.theme}`,
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            text: `Мета роботи: ${data.goal}`,
          }),
          new Paragraph({
            text: "Хід роботи:",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            text: data.content,
          }),
          new Paragraph({
            text: "Висновки:",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            text: data.conclusion,
          }),
        ],
      },
    ],
  });

  return await Packer.toBuffer(doc);
};
```

---

## 5. Scrum-цикл та церемонії

### 5.1. Двотижневий спринт
- **День 1 (Понеділок):** Sprint Planning. Оцінка задач (S/M/L) та перенесення з `Backlog` у `Sprint`.
- **Щодня (Асинхронно в чаті до 12:00):**
  - Що зробив учора?
  - Що зроблю сьогодні?
  - Чи є блокери (наприклад, відсутність даних з JetIQ)?
- **Останній день (П'ятниця другого тижня):**
  - **Sprint Review (Demo):** демонстрація робочого функціоналу PO (генерація реального `.docx` файлу або запуск карток).
  - **Retrospective:** що покращити в комунікації та роботі агентів на наступний спринт.
