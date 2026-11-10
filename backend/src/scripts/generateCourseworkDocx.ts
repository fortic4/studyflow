import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  Header,
  Footer,
  PageNumber,
  NumberFormat,
  convertInchesToTwip,
  convertMillimetersToTwip,
  PageBreak,
} from "docx";
import * as fs from "fs";
import * as path from "path";

const FONT_NAME = "Times New Roman";
const CODE_FONT = "Consolas";

// Standard VNTU Margins (ДСТУ 3008-2015)
// Ліве — 30 мм (1701 twip), Праве — 15 мм (850 twip), Верхнє — 20 мм (1134 twip), Нижнє — 20 мм (1134 twip)
const VNTU_PAGE_MARGINS = {
  top: 1134,
  bottom: 1134,
  left: 1701,
  right: 850,
};

function p(text: string, options: {
  bold?: boolean;
  italic?: boolean;
  size?: number;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  indent?: boolean;
  before?: number;
  after?: number;
  line?: number;
} = {}): Paragraph {
  const size = options.size || 28; // 14pt = 28 half-points
  const line = options.line !== undefined ? options.line : 360; // 1.5 line spacing (360)
  const align = options.align || AlignmentType.JUSTIFIED;
  const before = options.before !== undefined ? options.before : 0;
  const after = options.after !== undefined ? options.after : 120;
  const firstLine = options.indent !== false ? 708 : 0; // 1.25 cm = 708 twip

  return new Paragraph({
    alignment: align,
    spacing: { before, after, line },
    indent: firstLine > 0 ? { firstLine } : undefined,
    children: [
      new TextRun({
        text,
        font: FONT_NAME,
        size,
        bold: options.bold,
        italics: options.italic,
      }),
    ],
  });
}

function h1(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    alignment: AlignmentType.CENTER,
    spacing: { before: 240, after: 180, line: 360 },
    children: [
      new TextRun({
        text: text.toUpperCase(),
        font: FONT_NAME,
        size: 30, // 15pt
        bold: true,
      }),
    ],
  });
}

function h2(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    alignment: AlignmentType.LEFT,
    spacing: { before: 200, after: 140, line: 360 },
    indent: { firstLine: 708 },
    children: [
      new TextRun({
        text,
        font: FONT_NAME,
        size: 28, // 14pt
        bold: true,
      }),
    ],
  });
}

function h3(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    alignment: AlignmentType.LEFT,
    spacing: { before: 160, after: 100, line: 360 },
    indent: { firstLine: 708 },
    children: [
      new TextRun({
        text,
        font: FONT_NAME,
        size: 28, // 14pt
        bold: true,
        italics: true,
      }),
    ],
  });
}

function caption(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 180, line: 300 },
    children: [
      new TextRun({
        text,
        font: FONT_NAME,
        size: 24, // 12pt
        italics: true,
      }),
    ],
  });
}

function codeBlock(code: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { before: 80, after: 80, line: 240 },
    indent: { left: 708 },
    children: [
      new TextRun({
        text: code,
        font: CODE_FONT,
        size: 20, // 10pt
      }),
    ],
  });
}

function createTableFromMarkdown(markdownLines: string[]): Table {
  const parsedRows: string[][] = [];
  for (const line of markdownLines) {
    if (line.includes("---")) continue; // separator row
    const cells = line
      .split("|")
      .map((c) => c.trim())
      .filter((c, idx, arr) => idx > 0 && idx < arr.length);
    if (cells.length > 0) {
      parsedRows.push(cells);
    }
  }

  const tableRows: TableRow[] = [];
  const colCount = parsedRows.length > 0 ? parsedRows[0].length : 1;
  const colWidthPct = Math.floor(100 / colCount);

  parsedRows.forEach((row, rowIndex) => {
    const isHeader = rowIndex === 0;
    const cells = row.map((cellText) => {
      // Clean bold markdown markers
      const cleanText = cellText.replace(/\*\*/g, "").replace(/`/g, "");
      return new TableCell({
        width: { size: colWidthPct, type: WidthType.PERCENTAGE },
        shading: isHeader ? { fill: "F0F4F8" } : undefined,
        children: [
          new Paragraph({
            alignment: isHeader ? AlignmentType.CENTER : AlignmentType.LEFT,
            spacing: { before: 60, after: 60, line: 260 },
            children: [
              new TextRun({
                text: cleanText,
                font: FONT_NAME,
                size: 24, // 12pt for tables
                bold: isHeader,
              }),
            ],
          }),
        ],
      });
    });

    tableRows.push(
      new TableRow({
        children: cells,
        tableHeader: isHeader,
      })
    );
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows,
  });
}

/**
 * Builds the complete VNTU Coursework DOCX Document
 */
export async function generateCourseworkDocx(): Promise<Buffer> {
  const courseDir = path.join(__dirname, "..", "..", "..", "docs", "course");

  const readSection = (filename: string): string => {
    const filePath = path.join(courseDir, filename);
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, "utf8");
    }
    console.warn(`File not found: ${filePath}`);
    return "";
  };

  const titleText = readSection("TITLE_AND_INTRO.md");
  const ch1Text = readSection("CHAPTER_1_ANALYSIS.md");
  const ch2Text = readSection("CHAPTER_2_SCRUM.md");
  const ch3Text = readSection("CHAPTER_3_IMPLEMENTATION.md");
  const ch4Text = readSection("CHAPTER_4_DEPLOYMENT.md");
  const conclText = readSection("CONCLUSIONS_AND_REFERENCES.md");
  const appAText = readSection("APPENDIX_A_TZ.md");
  const appBText = readSection("APPENDIX_B_API.md");

  // Helper to parse markdown section into Paragraphs & Tables
  const parseMarkdownContent = (md: string): (Paragraph | Table)[] => {
    const elements: (Paragraph | Table)[] = [];
    const lines = md.split(/\r?\n/);
    let tableBuffer: string[] = [];
    let inCodeBlock = false;
    let inMermaid = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Code blocks and mermaid
      if (line.startsWith("```mermaid")) {
        inMermaid = true;
        continue;
      }
      if (inMermaid) {
        if (line.startsWith("```")) {
          inMermaid = false;
        }
        continue;
      }

      if (line.startsWith("```")) {
        inCodeBlock = !inCodeBlock;
        continue;
      }

      if (inCodeBlock) {
        elements.push(codeBlock(line));
        continue;
      }

      // Tables
      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        tableBuffer.push(line);
        continue;
      } else if (tableBuffer.length > 0) {
        elements.push(createTableFromMarkdown(tableBuffer));
        tableBuffer = [];
        elements.push(new Paragraph({ spacing: { after: 120 } }));
      }

      const trimmed = line.trim();
      if (!trimmed) continue;

      // Skip HTML tags like <br>, <div...>
      if (trimmed.startsWith("<") && trimmed.endsWith(">")) continue;
      if (trimmed === "---") continue;

      // Headings
      if (trimmed.startsWith("# ")) {
        elements.push(h1(trimmed.substring(2)));
      } else if (trimmed.startsWith("## ")) {
        elements.push(h2(trimmed.substring(3)));
      } else if (trimmed.startsWith("### ")) {
        elements.push(h3(trimmed.substring(4)));
      } else if (trimmed.startsWith("*Рисунок") || trimmed.startsWith("Рисунок")) {
        const cleanCaption = trimmed.replace(/\*/g, "");
        elements.push(caption(cleanCaption));
      } else if (trimmed.startsWith("*Таблиця") || trimmed.startsWith("Таблиця")) {
        const cleanTableCap = trimmed.replace(/\*/g, "");
        elements.push(
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 120, after: 60 },
            children: [
              new TextRun({
                text: cleanTableCap,
                font: FONT_NAME,
                size: 24,
                italics: true,
              }),
            ],
          })
        );
      } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        // List item
        const itemText = trimmed.substring(2).replace(/\*\*/g, "");
        elements.push(
          new Paragraph({
            indent: { left: 708, firstLine: 0 },
            spacing: { before: 40, after: 60, line: 360 },
            children: [
              new TextRun({
                text: "• " + itemText,
                font: FONT_NAME,
                size: 28,
              }),
            ],
          })
        );
      } else if (/^\d+\.\s/.test(trimmed)) {
        // Numbered list item
        const itemText = trimmed.replace(/\*\*/g, "");
        elements.push(
          new Paragraph({
            indent: { left: 708, firstLine: 0 },
            spacing: { before: 40, after: 60, line: 360 },
            children: [
              new TextRun({
                text: itemText,
                font: FONT_NAME,
                size: 28,
              }),
            ],
          })
        );
      } else {
        // Regular paragraph
        const cleanText = trimmed.replace(/\*\*/g, "").replace(/`/g, "");
        elements.push(p(cleanText));
      }
    }

    if (tableBuffer.length > 0) {
      elements.push(createTableFromMarkdown(tableBuffer));
    }

    return elements;
  };

  // ====================== SECTION 1: ТИТУЛЬНА СТОРІНКА ======================
  const titlePageChildren: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 60, line: 260 },
      children: [
        new TextRun({
          text: "Міністерство освіти і науки України",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 60, line: 260 },
      children: [
        new TextRun({
          text: "Вінницький національний технічний університет",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 40, line: 240 },
      children: [
        new TextRun({
          text: "Факультет інтелектуальних інформаційних технологій та автоматизації",
          font: FONT_NAME,
          size: 26,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 600, line: 240 },
      children: [
        new TextRun({
          text: "Кафедра автоматизації та інтелектуальних інформаційних технологій",
          font: FONT_NAME,
          size: 26,
        }),
      ],
    }),

    // Центральний заголовок
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 120, line: 320 },
      children: [
        new TextRun({
          text: "ПОЯСНЮВАЛЬНА ЗАПИСКА",
          font: FONT_NAME,
          size: 32, // 16pt
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 60, line: 280 },
      children: [
        new TextRun({
          text: "до курсової роботи з дисципліни «Веб-технології та веб-дизайн»",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 600, line: 320 },
      children: [
        new TextRun({
          text: "на тему: «Розробка веб-сервісу автоматизації підготовки навчальних звітів та контролю знань студентів StudyFlow»",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),

    // Блок виконавця та керівника
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 40, line: 260 },
      children: [
        new TextRun({
          text: "Виконав: студент групи 1АКІТР-26б",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 180, line: 260 },
      children: [
        new TextRun({
          text: "Білан Андрій Дмитрович",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 40, line: 260 },
      children: [
        new TextRun({
          text: "Керівник: к.т.н., доцент кафедри АІІТ",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 300, line: 260 },
      children: [
        new TextRun({
          text: "Паламарчук Євгеній Анатолійович",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),

    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 40, line: 260 },
      children: [
        new TextRun({
          text: "Оцінка: __________________",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 600, line: 260 },
      children: [
        new TextRun({
          text: "Члени комісії: __________ (підпис)",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),

    // Низ титулки
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 0, line: 260 },
      children: [
        new TextRun({
          text: "м. Вінниця — 2026 р.",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),
  ];

  // ====================== SECTION 2: ОСНОВНИЙ ТЕКСТ ======================
  const bodyChildren: (Paragraph | Table)[] = [];

  // 1. Анотація, Зміст, Вступ
  bodyChildren.push(...parseMarkdownContent(titleText));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 2. Розділ 1
  bodyChildren.push(...parseMarkdownContent(ch1Text));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 3. Розділ 2
  bodyChildren.push(...parseMarkdownContent(ch2Text));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 4. Розділ 3
  bodyChildren.push(...parseMarkdownContent(ch3Text));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 5. Розділ 4
  bodyChildren.push(...parseMarkdownContent(ch4Text));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 6. Висновки та література
  bodyChildren.push(...parseMarkdownContent(conclText));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // 7. Додатки
  bodyChildren.push(...parseMarkdownContent(appAText));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));
  bodyChildren.push(...parseMarkdownContent(appBText));

  // Build the complete Word Document
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT_NAME,
            size: 28, // 14pt default
          },
        },
      },
    },
    sections: [
      // Секція 1: Титульна сторінка (без колонтитулів та нумерації)
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
          },
        },
        children: titlePageChildren,
      },
      // Секція 2: Основний зміст курсової роботи (з нумерацією сторінок)
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
            pageNumbers: {
              start: 2,
              formatType: NumberFormat.DECIMAL,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    font: FONT_NAME,
                    size: 24, // 12pt
                    children: [PageNumber.CURRENT],
                  }),
                ],
              }),
            ],
          }),
        },
        children: bodyChildren,
      },
    ],
  });

  return await Packer.toBuffer(doc);
}

// CLI Execution entry point
if (require.main === module) {
  (async () => {
    try {
      console.log("📄 Починаю генерацію пояснювальної записки до курсової роботи у форматі DOCX...");
      const buffer = await generateCourseworkDocx();
      const outputDir = path.join(__dirname, "..", "..", "..", "docs", "course");
      const outputPath = path.join(outputDir, "Пояснювальна_записка_StudyFlow_Білан.docx");

      fs.writeFileSync(outputPath, buffer);
      console.log(`✅ УСПІШНО! Документ DOCX збережено:`);
      console.log(`📍 ${outputPath}`);
      console.log(`📊 Розмір файлу: ${buffer.length} байт (~${Math.round(buffer.length / 1024)} КБ)`);
    } catch (err: unknown) {
      console.error("❌ Помилка генерації DOCX документу:", err);
      process.exit(1);
    }
  })();
}
