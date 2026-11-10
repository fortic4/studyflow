import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun } from "docx";

export interface ReportAttachment {
  name?: string;
  caption?: string;
  dataBase64: string;
  width?: number;
  height?: number;
}

export interface LabReportPayload {
  attachments?: ReportAttachment[];
  ministry?: string;
  universityName?: string;
  faculty?: string;
  department?: string;
  discipline: string;
  labNumber: number;
  theme: string;
  variant?: number | string;
  goal: string;
  studentName: string;
  studentRole?: string; // "студент" | "студентка"
  studentGender?: "male" | "female"; // "Виконав" чи "Виконала"
  groupName: string;
  teacherTitle?: string;
  teacherName?: string;
  cityAndYear?: string;
  reportContent?: string;
  conclusion?: string;
}

/**
 * Builds a formatted DOCX Buffer for university lab reports strictly adhering
 * to Vinnytsia National Technical University (VNTU) academic formatting standards.
 */
export const buildLabReportDocxBuffer = async (data: LabReportPayload): Promise<Buffer> => {
  const ministry = (data.ministry || "Міністерство освіти і науки України").trim();
  const university = (data.universityName || "Вінницький національний технічний університет").trim();
  const faculty = (data.faculty || "Факультет інтелектуальних інформаційних технологій та автоматизації").trim();
  const department = (data.department || "Кафедра АІІТ").trim();
  
  const isFemale = data.studentGender === "female" || /ка\b|ова\b|єва\b|івна\b/i.test(data.studentName);
  const studentAction = isFemale ? "Виконала" : "Виконав";
  const studentRole = data.studentRole || (isFemale ? "студентка" : "студент");
  const teacherAction = isFemale ? "Перевірила" : "Перевірив";

  const teacherTitle = (data.teacherTitle || "к.т.н., доц. кафедри АІІТ").trim();
  const teacherName = (data.teacherName || "Викладач кафедри").trim();
  const cityAndYear = (data.cityAndYear || `м. Вінниця, ${new Date().getFullYear()}`).trim();

  const variantStr = data.variant ? `Варіант №${data.variant}` : "";

  // Content formatting
  const rawContent = data.reportContent ||
    "Завдання 1.\n" +
    "Ознайомитися з теоретичними відомостями та архітектурою програмного забезпечення.\n" +
    "Розроблено та протестовано алгоритмічний модуль відповідно до індивідуального завдання (рис. 1).\n\n" +
    "Рисунок 1 – Результат виконання програмного коду\n\n" +
    "Завдання 2.\n" +
    "Виконано контрольні розрахунки та верифікацію отриманих значень. Усі тестові сценарії виконані коректно.";

  const rawConclusion = data.conclusion ||
    `Виконуючи дану лабораторну роботу №${data.labNumber}, було практично засвоєно теоретичний матеріал з дисципліни "${data.discipline}", ` +
    `закріплено навички розробки та аналізу результатів. Мету лабораторної роботи досягнуто.`;

  // Standard font family for VNTU
  const FONT_NAME = "Times New Roman";

  // Build content paragraphs for body
  const contentParagraphs: Paragraph[] = [];
  const contentLines = rawContent.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

  for (const line of contentLines) {
    if (/^Завдання\s+\d+/i.test(line)) {
      contentParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: line,
              bold: true,
              font: FONT_NAME,
              size: 28, // 14pt
            }),
          ],
          spacing: { before: 240, after: 120 },
          indent: { firstLine: 708 }, // 1.25 cm
        })
      );
    } else if (/^Рисунок\s+\d+/i.test(line)) {
      contentParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: line,
              italics: true,
              font: FONT_NAME,
              size: 24, // 12pt caption
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 180 },
        })
      );
    } else {
      contentParagraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: line,
              font: FONT_NAME,
              size: 28, // 14pt
            }),
          ],
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 360, after: 120 }, // 1.5 line spacing
          indent: { firstLine: 708 }, // 1.25 cm
        })
      );
    }
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT_NAME,
            size: 28, // 14pt
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134, // 20 mm
              bottom: 1134, // 20 mm
              left: 1701, // 30 mm (binding)
              right: 850, // 15 mm
            },
          },
        },
        children: [
          // =================== ТИТУЛЬНА СТОРІНКА ===================
          new Paragraph({
            children: [
              new TextRun({
                text: ministry,
                font: FONT_NAME,
                size: 26, // 13pt
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: university,
                bold: true,
                font: FONT_NAME,
                size: 28, // 14pt
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 60 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: faculty,
                font: FONT_NAME,
                size: 26,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: department,
                font: FONT_NAME,
                size: 26,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 720 }, // vertical gap
          }),

          // Центральний блок титулки
          new Paragraph({
            children: [
              new TextRun({
                text: `Лабораторна робота №${data.labNumber}`,
                bold: true,
                font: FONT_NAME,
                size: 32, // 16pt
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 360, after: 120 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `з дисципліни: «${data.discipline}»`,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 320, after: 100 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `на тему: «${data.theme}»`,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 320, after: variantStr ? 80 : 720 },
          }),
          ...(variantStr
            ? [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: variantStr,
                      font: FONT_NAME,
                      size: 28,
                    }),
                  ],
                  alignment: AlignmentType.CENTER,
                  spacing: { line: 320, after: 720 },
                }),
              ]
            : []),

          // Блок підписів виконавця і перевіряючого (справа)
          new Paragraph({
            children: [
              new TextRun({
                text: `${studentAction}:`,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `${studentRole} групи ${data.groupName}`,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: data.studentName,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 240 },
          }),

          new Paragraph({
            children: [
              new TextRun({
                text: `${teacherAction}:`,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: teacherTitle,
                font: FONT_NAME,
                size: 26,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: teacherName,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.RIGHT,
            spacing: { line: 280, after: 1200 }, // spacing to push city/year to bottom
          }),

          // Нижній рядок титулки
          new Paragraph({
            children: [
              new TextRun({
                text: cityAndYear,
                font: FONT_NAME,
                size: 26,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 0 },
          }),

          // =================== ОСНОВНА ЧАСТИНА (СТОРІНКА 2) ===================
          new Paragraph({
            children: [
              new TextRun({
                text: `Лабораторна робота № ${data.labNumber}`,
                bold: true,
                font: FONT_NAME,
                size: 30, // 15pt
              }),
            ],
            alignment: AlignmentType.CENTER,
            pageBreakBefore: true, // Гарантований розрив сторінки після титулки!
            spacing: { before: 200, after: 120 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: data.theme,
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { after: variantStr ? 80 : 200 },
          }),
          ...(variantStr
            ? [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: variantStr,
                      font: FONT_NAME,
                      size: 28,
                    }),
                  ],
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 200 },
                }),
              ]
            : []),

          // Мета роботи
          new Paragraph({
            children: [
              new TextRun({
                text: "Мета роботи: ",
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
              new TextRun({
                text: data.goal,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.JUSTIFIED,
            indent: { firstLine: 708 }, // 1.25 cm
            spacing: { line: 360, after: 240 },
          }),

          // Хід роботи
          new Paragraph({
            children: [
              new TextRun({
                text: "Хід роботи",
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.CENTER,
            spacing: { before: 180, after: 180 },
          }),

          // Вміст завдань
          ...contentParagraphs,

          // Висновок
          new Paragraph({
            children: [
              new TextRun({
                text: "Висновок: ",
                bold: true,
                font: FONT_NAME,
                size: 28,
              }),
              new TextRun({
                text: rawConclusion,
                font: FONT_NAME,
                size: 28,
              }),
            ],
            alignment: AlignmentType.JUSTIFIED,
            indent: { firstLine: 708 },
            spacing: { before: 300, line: 360, after: 240 },
          }),
        ],
      },
    ],
  });

  return await Packer.toBuffer(doc);
};
