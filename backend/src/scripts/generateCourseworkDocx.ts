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
  ImageRun,
  PageNumber,
  NumberFormat,
  PageBreak,
} from "docx";
import * as fs from "fs";
import * as path from "path";

const FONT_NAME = "Times New Roman";
const CODE_FONT = "Consolas";

// Standard VNTU Margins (ДСТУ 3008-2015):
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
    spacing: { before: 40, after: 40, line: 240 },
    indent: { left: 500 },
    children: [
      new TextRun({
        text: code,
        font: CODE_FONT,
        size: 19, // 9.5pt
      }),
    ],
  });
}

function createDiagramBox(diagramLines: string[]): Table {
  const cleanLines = diagramLines
    .filter(l => !l.startsWith("```"))
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith("subgraph") && l !== "end");

  const paragraphs = cleanLines.slice(0, 15).map(line => {
    // format diagram arrows and labels
    const displayLine = line
      .replace(/-->/g, " ──▶ ")
      .replace(/-\.->/g, " ╌╌▶ ")
      .replace(/\|([^|]+)\|/g, " [$1] ")
      .replace(/\["/g, " [ ")
      .replace(/"\]/g, " ] ")
      .replace(/<br\/>/g, " ");

    return new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { before: 30, after: 30, line: 240 },
      children: [
        new TextRun({
          text: displayLine,
          font: CODE_FONT,
          size: 18,
          color: "1E293B",
        }),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { fill: "F8FAFC" },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
              left: { style: BorderStyle.SINGLE, size: 12, color: "0284C7" }, // Blue accent border
              right: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" },
            },
            children: paragraphs.length > 0 ? paragraphs : [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: "[Схематична діаграма архітектури / процесів]",
                    font: FONT_NAME,
                    size: 22,
                    italics: true,
                  }),
                ],
              }),
            ],
          }),
        ],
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
  const appCText = readSection("APPENDIX_C_CODE.md");
  const appDText = readSection("APPENDIX_D_TESTS.md");

  // Trim raw Markdown title header from TITLE_AND_INTRO.md because Section 1 generates the VNTU title sheet.
  const annoIdx = titleText.indexOf("## АНОТАЦІЯ");
  const titleBodyText = annoIdx >= 0 ? titleText.slice(annoIdx) : titleText;

  // Helper to clean LaTeX markers for Word output
  const cleanInlineMarkdown = (raw: string): string =>
    raw
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .replace(/\\text\{([^}]*)\}/g, "$1")
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)")
      .replace(/\\cdot/g, "·")
      .replace(/\\times/g, "×")
      .replace(/\\in/g, "∈")
      .replace(/\\ge/g, "≥")
      .replace(/\\lceil/g, "⌈")
      .replace(/\\rceil/g, "⌉")
      .replace(/\\left|\\right/g, "")
      .replace(/\\qquad/g, "   ")
      .replace(/\$/g, "");

  // Helper to parse markdown section into Paragraphs & Tables
  const parseMarkdownContent = (md: string): (Paragraph | Table)[] => {
    const elements: (Paragraph | Table)[] = [];
    const lines = md.split(/\r?\n/);
    let tableBuffer: string[] = [];
    let diagramBuffer: string[] = [];
    let inCodeBlock = false;
    let inMermaid = false;
    let skipNextMermaidBlock = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Embedded diagram image markdown: ![alt](diagrams/file.png)
      const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+\.png)\)$/);
      if (imgMatch && !inCodeBlock && !inMermaid) {
        if (tableBuffer.length > 0) {
          elements.push(createTableFromMarkdown(tableBuffer));
          tableBuffer = [];
        }
        const imgAbsPath = path.join(courseDir, imgMatch[2]);
        if (fs.existsSync(imgAbsPath)) {
          const imgBuf = fs.readFileSync(imgAbsPath);
          const origW = imgBuf.length >= 24 ? imgBuf.readUInt32BE(16) : 900;
          const origH = imgBuf.length >= 24 ? imgBuf.readUInt32BE(20) : 500;
          const maxW = 580;
          const maxH = 540;
          const scale = Math.min(maxW / Math.max(1, origW), maxH / Math.max(1, origH), 1);
          const width = Math.max(120, Math.round(origW * scale));
          const height = Math.max(60, Math.round(origH * scale));
          elements.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 140, after: 80 },
              children: [
                new ImageRun({
                  data: imgBuf,
                  type: "png",
                  transformation: { width, height },
                }),
              ],
            })
          );
          skipNextMermaidBlock = true;
          continue;
        }
      }

      // Mermaid diagrams
      if (line.startsWith("```mermaid")) {
        inMermaid = true;
        diagramBuffer = [];
        continue;
      }
      if (inMermaid) {
        if (line.startsWith("```")) {
          inMermaid = false;
          if (!skipNextMermaidBlock) {
            elements.push(createDiagramBox(diagramBuffer));
            elements.push(new Paragraph({ spacing: { after: 80 } }));
          }
          skipNextMermaidBlock = false;
          diagramBuffer = [];
        } else {
          diagramBuffer.push(line);
        }
        continue;
      }
      if (line.trim().length > 0) {
        skipNextMermaidBlock = false;
      }

      // Code blocks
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
        const itemText = cleanInlineMarkdown(trimmed.substring(2));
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
        const itemText = cleanInlineMarkdown(trimmed);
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
      } else if (trimmed.startsWith("$$") && trimmed.endsWith("$$")) {
        const eqText = cleanInlineMarkdown(trimmed);
        elements.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 100, after: 120, line: 320 },
            children: [
              new TextRun({
                text: eqText,
                font: FONT_NAME,
                size: 28,
                italics: true,
              }),
            ],
          })
        );
      } else {
        const cleanText = cleanInlineMarkdown(trimmed);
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
      spacing: { before: 0, after: 500, line: 320 },
      children: [
        new TextRun({
          text: "на тему: «Розробка системи тестування студентів StudyFlow»",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),

    // Блок виконавців (студенти групи 1АКІТР-26б)
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 40, line: 260 },
      children: [
        new TextRun({
          text: "Виконали: студенти групи 1АКІТР-26б",
          font: FONT_NAME,
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 30, line: 240 },
      children: [
        new TextRun({
          text: "Білан Андрій Дмитрович",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 30, line: 240 },
      children: [
        new TextRun({
          text: "Івашин Костянтин",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 0, after: 140, line: 240 },
      children: [
        new TextRun({
          text: "Гулішевський Олексій Романович",
          font: FONT_NAME,
          size: 28,
        }),
      ],
    }),

    // Керівник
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
      spacing: { before: 0, after: 200, line: 260 },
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
      spacing: { before: 0, after: 500, line: 260 },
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
      spacing: { before: 100, after: 0, line: 260 },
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
  bodyChildren.push(...parseMarkdownContent(titleBodyText));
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
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));
  bodyChildren.push(...parseMarkdownContent(appCText));
  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));
  bodyChildren.push(...parseMarkdownContent(appDText));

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
      // Секція 1: Титульна сторінка (без номерів)
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
          },
        },
        children: titlePageChildren,
      },
      // Секція 2: Основний зміст курсової роботи (з нумерацією з 2-ї сторінки)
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
      console.log("📄 Генерація розширеної пояснювальної записки до курсової роботи (67+ сторінок)...");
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
