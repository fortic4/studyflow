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
  ImageRun,
  PageNumber,
  NumberFormat,
  PageBreak,
  VerticalAlign,
  PageOrientation,
  TabStopType,
  LeaderType,
} from "docx";
import * as fs from "fs";
import * as path from "path";

const FONT_NAME = "Times New Roman";
const CODE_FONT = "Consolas";

// Standard VNTU A4 Page Margins (ДСТУ 3008:2015):
// Left — 30 mm (1701 twips), Right — 15 mm (850 twips), Top — 20 mm (1134 twips), Bottom — 20 mm (1134 twips)
const VNTU_PAGE_MARGINS = {
  top: 1134,
  bottom: 1134,
  left: 1701,
  right: 850,
};

function markdownToRuns(
  raw: string,
  base: { bold?: boolean; italics?: boolean; size?: number; font?: string } = {}
): TextRun[] {
  const font = base.font || FONT_NAME;
  const size = base.size || 28;
  const cleaned = raw
    .replace(/`/g, "")
    .replace(/\\text\{([^}]*)\}/g, "$1")
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)")
    .replace(/e\^\{-\(([^)]+)\)\/\(([^)]+)\)\}/g, "e^(-$1/$2)")
    .replace(/e\^\{([^}]*)\}/g, "e^($1)")
    .replace(/q_1/g, "q₁")
    .replace(/q_2/g, "q₂")
    .replace(/q_3/g, "q₃")
    .replace(/q_4/g, "q₄")
    .replace(/\\cdot/g, "·")
    .replace(/\\times/g, "×")
    .replace(/\\in/g, "∈")
    .replace(/\\ge/g, "≥")
    .replace(/\\le/g, "≤")
    .replace(/\\lceil/g, "⌈")
    .replace(/\\rceil/g, "⌉")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}")
    .replace(/\\left|\\right/g, "")
    .replace(/\\quad/g, "  ")
    .replace(/\\qquad/g, "    ")
    .replace(/\$/g, "");

  const runs: TextRun[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(cleaned)) !== null) {
    if (m.index > lastIdx) {
      runs.push(
        new TextRun({
          text: cleaned.slice(lastIdx, m.index),
          font,
          size,
          color: "000000",
          bold: base.bold,
          italics: base.italics,
        })
      );
    }
    const tok = m[0];
    if (tok.startsWith("**")) {
      runs.push(
        new TextRun({
          text: tok.slice(2, -2),
          font,
          size,
          color: "000000",
          bold: true,
          italics: base.italics,
        })
      );
    } else {
      runs.push(
        new TextRun({
          text: tok.slice(1, -1),
          font,
          size,
          color: "000000",
          bold: base.bold,
          italics: true,
        })
      );
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < cleaned.length || runs.length === 0) {
    runs.push(
      new TextRun({
        text: cleaned.slice(lastIdx),
        font,
        size,
        color: "000000",
        bold: base.bold,
        italics: base.italics,
      })
    );
  }
  return runs;
}

function p(
  text: string,
  options: {
    bold?: boolean;
    italic?: boolean;
    size?: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    indent?: boolean;
    before?: number;
    after?: number;
    line?: number;
  } = {}
): Paragraph {
  const size = options.size || 28; // 14pt
  const line = options.line !== undefined ? options.line : 360; // 1.5 line spacing
  const align = options.align || AlignmentType.JUSTIFIED;
  const before = options.before !== undefined ? options.before : 0;
  const after = options.after !== undefined ? options.after : 80;
  const firstLine = options.indent !== false ? 708 : 0; // 1.25 cm

  return new Paragraph({
    alignment: align,
    spacing: { before, after, line },
    indent: firstLine > 0 ? { firstLine, left: 0 } : { left: 0 },
    children: markdownToRuns(text, { bold: options.bold, italics: options.italic, size }),
  });
}

function h1(text: string): Paragraph {
  const clean = text.replace(/`/g, "").replace(/\*/g, "");
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 180, line: 360 },
    children: [
      new TextRun({
        text: clean.toUpperCase(),
        font: FONT_NAME,
        size: 28, // 14pt bold uppercase
        bold: true,
        color: "000000",
      }),
    ],
  });
}

function h2(text: string): Paragraph {
  const clean = text.replace(/`/g, "").replace(/\*/g, "");
  const isAppendixTitle = /^Додаток\s+[А-ЯІЇЄҐ]/i.test(clean.trim());
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    alignment: isAppendixTitle ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
    spacing: { before: 180, after: 120, line: 360 },
    indent: isAppendixTitle ? { left: 0 } : { firstLine: 708, left: 0 },
    children: [
      new TextRun({
        text: clean,
        font: FONT_NAME,
        size: 28, // 14pt
        bold: true,
        color: "000000",
      }),
    ],
  });
}

function h3(text: string): Paragraph {
  const clean = text.replace(/`/g, "").replace(/\*/g, "");
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    alignment: AlignmentType.JUSTIFIED,
    spacing: { before: 140, after: 100, line: 360 },
    indent: { firstLine: 708, left: 0 },
    children: [
      new TextRun({
        text: clean,
        font: FONT_NAME,
        size: 28, // 14pt
        bold: true,
        color: "000000",
      }),
    ],
  });
}

function figureCaption(text: string): Paragraph {
  const clean = text.replace(/`/g, "").replace(/\*/g, "").replace(/\.$/, "");
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 80, after: 180, line: 360 },
    children: [
      new TextRun({
        text: clean,
        font: FONT_NAME,
        size: 28, // 14pt per VNTU methodics
        color: "000000",
      }),
    ],
  });
}

function tableCaption(text: string): Paragraph {
  const clean = text.replace(/`/g, "").replace(/\*/g, "").replace(/\.$/, "");
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { before: 160, after: 80, line: 360 },
    indent: { left: 0 },
    children: [
      new TextRun({
        text: clean,
        font: FONT_NAME,
        size: 28, // 14pt left-aligned above table per VNTU methodics
        color: "000000",
      }),
    ],
  });
}

function codeBlock(code: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: { before: 20, after: 20, line: 260 },
    indent: { left: 360 },
    children: [
      new TextRun({
        text: code,
        font: CODE_FONT,
        size: 20, // 10pt code listings
      }),
    ],
  });
}

function createTableFromMarkdown(markdownLines: string[]): Table {
  const parsedRows: string[][] = [];
  for (const line of markdownLines) {
    if (/^\|[\s:-]+\|/.test(line.trim()) && line.includes("---")) continue;
    const cells = line
      .split("|")
      .map((c) => c.trim())
      .filter((_c, idx, arr) => idx > 0 && idx < arr.length - 1);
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
        shading: isHeader ? { fill: "F1F5F9" } : undefined,
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: "64748B" },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: "64748B" },
          left: { style: BorderStyle.SINGLE, size: 4, color: "64748B" },
          right: { style: BorderStyle.SINGLE, size: 4, color: "64748B" },
        },
        children: [
          new Paragraph({
            alignment: isHeader ? AlignmentType.CENTER : AlignmentType.LEFT,
            spacing: { before: 60, after: 60, line: 280 },
            children: [
              new TextRun({
                text: cleanText,
                font: FONT_NAME,
                size: 24, // 12pt inside tables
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

  const cleanInlineMarkdown = (raw: string): string =>
    raw
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .replace(/\\text\{([^}]*)\}/g, "$1")
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)")
      .replace(/-\(([^)]+)\)\/\(([^)]+)\)/g, "-$1/$2")
      .replace(/e\^\{-\(([^)]+)\)\/\(([^)]+)\)\}/g, "exp(-$1 / $2)")
      .replace(/\\cdot/g, "·")
      .replace(/\\times/g, "×")
      .replace(/\\in/g, "∈")
      .replace(/\\ge/g, "≥")
      .replace(/\\le/g, "≤")
      .replace(/\\lceil/g, "⌈")
      .replace(/\\rceil/g, "⌉")
      .replace(/\\\{/g, "{")
      .replace(/\\\}/g, "}")
      .replace(/\\left|\\right/g, "")
      .replace(/\\quad/g, "  ")
      .replace(/\\qquad/g, "    ")
      .replace(/\$/g, "");

  const createFormulaBlock = (rawLine: string): Table => {
    const inner = rawLine.replace(/^\$\$|\$\$$/g, "").trim();
    const numMatch = inner.match(/\\qquad\s*(\(\d+\.\d+\))\s*$/);
    const eqNum = numMatch ? numMatch[1] : "";
    const eqBody = (numMatch ? inner.slice(0, numMatch.index) : inner)
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, "($1/$2)")
      .replace(/e\^\{-\(([^)]+)\)\}/g, "e^(−$1)")
      .replace(/e\^\{-([^}]+)\}/g, "e^(−$1)")
      .replace(/\\cdot/g, "·")
      .replace(/\\lceil/g, "⌈")
      .replace(/\\rceil/g, "⌉")
      .replace(/\\ge/g, "≥")
      .replace(/\\le/g, "≤")
      .replace(/\\quad/g, "   ")
      .trim();

    const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };

    const eqRuns: TextRun[] = [];
    const expMatch = eqBody.match(/^(.*?)e\^\(([^)]+)\)(.*)$/);
    if (expMatch) {
      if (expMatch[1]) eqRuns.push(new TextRun({ text: expMatch[1], font: FONT_NAME, size: 28, italics: true, color: "000000" }));
      eqRuns.push(new TextRun({ text: "e", font: FONT_NAME, size: 28, italics: true, color: "000000" }));
      eqRuns.push(new TextRun({ text: expMatch[2], font: FONT_NAME, size: 24, italics: true, superScript: true, color: "000000" }));
      if (expMatch[3]) eqRuns.push(new TextRun({ text: expMatch[3], font: FONT_NAME, size: 28, italics: true, color: "000000" }));
    } else {
      eqRuns.push(new TextRun({ text: eqBody, font: FONT_NAME, size: 28, italics: true, color: "000000" }));
    }

    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideHorizontal: noBorder, insideVertical: noBorder },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 88, type: WidthType.PERCENTAGE },
              borders: noBorders,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 160, after: 160, line: 360 },
                  indent: { left: 1000 },
                  children: eqRuns,
                }),
              ],
            }),
            new TableCell({
              width: { size: 12, type: WidthType.PERCENTAGE },
              borders: noBorders,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 160, after: 160, line: 360 },
                  children: [new TextRun({ text: eqNum, font: FONT_NAME, size: 28, color: "000000" })],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  };

  const parseMarkdownContent = (
    md: string,
    opts: { isLandscape?: boolean; pageBreakBetweenImages?: boolean } = {}
  ): (Paragraph | Table)[] => {
    const elements: (Paragraph | Table)[] = [];
    const lines = md.split(/\r?\n/);
    let tableBuffer: string[] = [];
    let inCodeBlock = false;
    let inMermaid = false;
    let seenFirstImage = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const imgMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+\.png)\)$/);
      if (imgMatch && !inCodeBlock && !inMermaid) {
        if (tableBuffer.length > 0) {
          elements.push(createTableFromMarkdown(tableBuffer));
          tableBuffer = [];
        }
        if (opts.pageBreakBetweenImages && seenFirstImage) {
          elements.push(new Paragraph({ children: [new PageBreak()] }));
        }
        seenFirstImage = true;
        const imgAbsPath = path.join(courseDir, imgMatch[2]);
        if (fs.existsSync(imgAbsPath)) {
          const imgBuf = fs.readFileSync(imgAbsPath);
          const origW = imgBuf.length >= 24 ? imgBuf.readUInt32BE(16) : 900;
          const origH = imgBuf.length >= 24 ? imgBuf.readUInt32BE(20) : 500;
          const maxW = opts.isLandscape ? 840 : 580;
          const maxH = opts.isLandscape ? 490 : 540;
          const scale = Math.min(maxW / Math.max(1, origW), maxH / Math.max(1, origH), 1);
          const width = Math.max(140, Math.round(origW * scale));
          const height = Math.max(70, Math.round(origH * scale));
          elements.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 80 },
              children: [
                new ImageRun({
                  data: imgBuf,
                  type: "png",
                  transformation: { width, height },
                }),
              ],
            })
          );
          continue;
        }
      }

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

      if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
        tableBuffer.push(line);
        continue;
      } else if (tableBuffer.length > 0) {
        elements.push(createTableFromMarkdown(tableBuffer));
        tableBuffer = [];
        elements.push(new Paragraph({ spacing: { after: 100 } }));
      }

      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith("<") && trimmed.endsWith(">")) continue;
      if (trimmed === "---") continue;

      if (trimmed.startsWith("# ")) {
        elements.push(h1(trimmed.substring(2)));
      } else if (trimmed.startsWith("## ")) {
        elements.push(h2(trimmed.substring(3)));
      } else if (trimmed.startsWith("### ")) {
        elements.push(h3(trimmed.substring(4)));
      } else if (/^\*?Рисунок\s+\d/.test(trimmed)) {
        elements.push(figureCaption(trimmed));
      } else if (/^\*?Таблиця\s+[А-ЯІЇЄҐ\d]/i.test(trimmed)) {
        elements.push(tableCaption(trimmed));
      } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        elements.push(p("• " + trimmed.substring(2), { indent: true, align: AlignmentType.JUSTIFIED }));
      } else if (/^\d+\.\s/.test(trimmed)) {
        elements.push(p(trimmed, { indent: true, align: AlignmentType.JUSTIFIED }));
      } else if (trimmed.startsWith("$$") && trimmed.endsWith("$$")) {
        elements.push(createFormulaBlock(trimmed));
      } else {
        elements.push(p(trimmed));
      }
    }

    if (tableBuffer.length > 0) {
      elements.push(createTableFromMarkdown(tableBuffer));
    }

    return elements;
  };

  // ====================== PAGE 1: ТИТУЛЬНИЙ АРКУШ ======================
  const centerLine = (text: string, opts: { bold?: boolean; before?: number; after?: number } = {}) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: opts.before ?? 0, after: opts.after ?? 40, line: 300 },
      children: [new TextRun({ text, font: FONT_NAME, size: 28, bold: opts.bold, color: "000000" })],
    });

  const rightLine = (text: string, opts: { bold?: boolean; before?: number; after?: number; size?: number } = {}) =>
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: opts.before ?? 0, after: opts.after ?? 30, line: 300 },
      children: [new TextRun({ text, font: FONT_NAME, size: opts.size ?? 28, bold: opts.bold, color: "000000" })],
    });

  const titlePageChildren: Paragraph[] = [
    centerLine("Міністерство освіти і науки України"),
    centerLine("Вінницький національний технічний університет"),
    centerLine("Факультет інтелектуальних інформаційних технологій та автоматизації", { after: 120 }),
    rightLine("Кафедра комп’ютерних систем управління", { after: 560 }),

    centerLine("КУРСОВА РОБОТА", { bold: true, after: 80 }),
    centerLine("Пояснювальна записка до курсової роботи"),
    centerLine("з дисципліни «Веб-технології»"),
    centerLine("на тему:"),
    centerLine("Розробка автоматизованої системи для самопідготовки студентів"),
    centerLine("08-01.МП.01.00.013ПЗ", { after: 520 }),

    rightLine("Студентів 1 курсу групи 1АКІТР-26б"),
    rightLine("спеціальності G7 – Автоматизація,"),
    rightLine("комп’ютерно-інтегровані технології та робототехніка"),
    rightLine("Андрій БІЛАН"),
    rightLine("Костянтин ІВАШИН"),
    rightLine("Олексій ГУЛІШЕВСЬКИЙ", { after: 120 }),

    rightLine("Керівник: к.т.н., доцент кафедри КСУ"),
    rightLine("Олег КОВАЛЮК", { after: 180 }),

    rightLine("Національна шкала: _________________"),
    rightLine("Кількість балів: ____ Оцінка: ECTS: ___", { after: 100 }),
    rightLine("Члени комісії:"),
    rightLine("_______ ____________________________"),
    rightLine("(підпис)            (прізвище та ініціали)", { size: 24, after: 80 }),
    rightLine("_______ ____________________________"),
    rightLine("(підпис)            (прізвище та ініціали)", { size: 24, after: 420 }),

    centerLine("Вінниця 2026", { after: 0 }),
    new Paragraph({ children: [new PageBreak()] }),
  ];

  // ====================== PAGE 2: ІНДИВІДУАЛЬНЕ ЗАВДАННЯ ======================
  const individualTaskChildren: Paragraph[] = [
    centerLine("Міністерство освіти і науки України"),
    centerLine("Вінницький національний технічний університет", { after: 60 }),

    rightLine("ЗАТВЕРДЖУЮ"),
    rightLine("Зав. кафедри КСУ, проф., д.т.н."),
    rightLine("________ В’ячеслав КОВТУН"),
    rightLine("”____” _____________ 2026 р.", { after: 140 }),

    centerLine("ІНДИВІДУАЛЬНЕ ЗАВДАННЯ", { bold: true, after: 40 }),
    centerLine("на курсову роботу з дисципліни"),
    centerLine("«Веб-технології»", { after: 100 }),

    p("Студентам Андрію БІЛАНУ, Костянтину ІВАШИНУ, Олексію ГУЛІШЕВСЬКОМУ групи 1АКІТР-26б на тему:", {
      indent: false,
      line: 276,
      after: 60,
    }),
    centerLine("Розробка автоматизованої системи для самопідготовки студентів", { bold: true, after: 100 }),
    p("Постановка задачі.", { indent: false, line: 276, after: 40 }),
    p("1. Провести аналіз предметної області автоматизованого контролю знань та самопідготовки студентів закладу вищої освіти.", { line: 276, after: 40 }),
    p("2. Спроєктувати інформаційну систему з такими функціями: зберігання навчальних даних, автоматизована обробка методичних матеріалів, формування тестових завдань та візуалізація результатів успішності.", { line: 276, after: 40 }),
    p("3. Розробити програмне забезпечення системи (front-end та back-end частини).", { line: 276, after: 40 }),
    p("4. Забезпечити адаптивний дизайн для front-end частини веб-системи.", { line: 276, after: 40 }),
    p("5. Забезпечити контроль за проєктуванням, реалізацією та розгортанням системи, використовуючи систему управління проєктом та систему контролю версій.", {
      line: 276,
      after: 140,
    }),

    p("Дата видачі ”____” ___________ 2026 р.      Керівник ________ Олег КОВАЛЮК", {
      indent: false,
      align: AlignmentType.LEFT,
      line: 276,
      after: 80,
    }),
    rightLine("Завдання отримав ___________ Андрій БІЛАН (менеджер проєкту, розробник)", { after: 50 }),
    rightLine("Завдання отримав ___________ Костянтин ІВАШИН (аналітик, розробник)", { after: 50 }),
    rightLine("Завдання отримав ___________ Олексій ГУЛІШЕВСЬКИЙ (скрам-майстер, розробник)", { after: 0 }),
  ];

  // ====================== SECTION 2 (STARTS AT PAGE 3): ОСНОВНИЙ ТЕКСТ ======================
  const splitSubBlocks = (src: string, marker: string): [string, string] => {
    const idx = src.indexOf(marker);
    return idx >= 0 ? [src.slice(0, idx), src.slice(idx)] : [src, ""];
  };

  const annoIdx = titleText.indexOf("# АНОТАЦІЯ");
  const fromAnno = annoIdx >= 0 ? titleText.slice(annoIdx) : titleText;
  const [annoBlock, fromAbs] = splitSubBlocks(fromAnno, "# ABSTRACT");
  const [absBlock, fromToc] = splitSubBlocks(fromAbs, "# ЗМІСТ");
  const [tocBlock, introBlock] = splitSubBlocks(fromToc, "# ВСТУП");
  const [conclOnly, refsOnly] = splitSubBlocks(conclText, "# СПИСОК ВИКОРИСТАНИХ ДЖЕРЕЛ");

  // Appendix A: split title block vs body (at "### 1. Найменування")
  const appABodyIdx = appAText.indexOf("### 1. Найменування");
  const appABody = appABodyIdx >= 0 ? appAText.slice(appABodyIdx) : appAText;

  const tzTitleSheet: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      indent: { firstLine: 708 },
      spacing: { before: 0, after: 140, line: 360 },
      children: [new TextRun({ text: "Додаток А. Технічне завдання", font: FONT_NAME, size: 28 })],
    }),
    centerLine("Міністерство освіти і науки України"),
    centerLine("Вінницький національний технічний університет"),
    centerLine("Факультет інтелектуальних інформаційних технологій та автоматизації", { after: 100 }),
    rightLine("Кафедра комп’ютерних систем управління", { after: 640 }),

    centerLine("ТЕХНІЧНЕ ЗАВДАННЯ", { bold: true, after: 80 }),
    centerLine("Курсової роботи"),
    centerLine("з дисципліни «Веб-технології»"),
    centerLine("на тему:"),
    centerLine("Розробка автоматизованої системи для самопідготовки студентів", { after: 80 }),
    centerLine("08-01.МП.01.00.013ПЗ", { after: 640 }),

    rightLine("Студентів 1 курсу групи 1АКІТР-26б", { after: 80 }),
    rightLine("спеціальності G7 – Автоматизація,", { after: 60 }),
    rightLine("комп’ютерно-інтегровані технології та робототехніка", { after: 100 }),
    rightLine("Андрій БІЛАН", { after: 80 }),
    rightLine("Костянтин ІВАШИН", { after: 80 }),
    rightLine("Олексій ГУЛІШЕВСЬКИЙ", { after: 760 }),

    centerLine("Вінниця 2026", { after: 0 }),
    new Paragraph({ children: [new PageBreak()] }),
  ];

  // Load exact page map for TOC if previously computed by MS Word COM
  const tocPagesFile = path.join(courseDir, "toc_pages.json");
  const tocPages: Record<string, number> = fs.existsSync(tocPagesFile)
    ? JSON.parse(fs.readFileSync(tocPagesFile, "utf8").replace(/^\uFEFF/, ""))
    : {};

  const buildTocSection = (src: string): Paragraph[] => {
    const out: Paragraph[] = [];
    for (const rawLine of src.split(/\r?\n/)) {
      const t = rawLine.trim();
      if (!t || t === "---") continue;
      if (t === "# ЗМІСТ") {
        out.push(h1("ЗМІСТ"));
        continue;
      }
      const isSub = /^\d+\.\d+\./.test(t) || /^Додаток\s+[А-ЯІЇЄҐ]/i.test(t);
      const pgNum = tocPages[t];
      const children: TextRun[] = [
        new TextRun({ text: t, font: FONT_NAME, size: 28, color: "000000" }),
      ];
      if (pgNum !== undefined) {
        children.push(new TextRun({ text: `\t${pgNum}`, font: FONT_NAME, size: 28, color: "000000" }));
      }
      out.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 15, line: 260 },
          indent: { left: isSub ? 450 : 0 },
          tabStops: [{ type: TabStopType.RIGHT, position: 9350, leader: LeaderType.DOT }],
          children,
        })
      );
    }
    return out;
  };

  const mainTextChildren: (Paragraph | Table)[] = [];

  // Page 3: Анотація
  mainTextChildren.push(...parseMarkdownContent(annoBlock));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Page 4: Abstract
  mainTextChildren.push(...parseMarkdownContent(absBlock));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Page 5: Зміст (with real page numbers on right edge & dot leaders)
  mainTextChildren.push(...buildTocSection(tocBlock));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Page 6+: Вступ
  mainTextChildren.push(...parseMarkdownContent(introBlock));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Розділ 1
  mainTextChildren.push(...parseMarkdownContent(ch1Text));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Розділ 2
  mainTextChildren.push(...parseMarkdownContent(ch2Text));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Розділ 3
  mainTextChildren.push(...parseMarkdownContent(ch3Text));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Розділ 4
  mainTextChildren.push(...parseMarkdownContent(ch4Text));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Висновки
  mainTextChildren.push(...parseMarkdownContent(conclOnly));
  mainTextChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Список використаних джерел
  mainTextChildren.push(...parseMarkdownContent(refsOnly));

  // Section 3: Аркуш "ДОДАТКИ" ідеально по центру сторінки (горизонтально і вертикально)
  const dodatkyDividerChildren: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 0, line: 360 },
      children: [
        new TextRun({
          text: "ДОДАТКИ",
          font: FONT_NAME,
          size: 28,
          bold: true,
          color: "000000",
        }),
      ],
    }),
  ];

  // Section 4: Додатки А, Б, В (портретна орієнтація)
  const appendicesPortraitChildren: (Paragraph | Table)[] = [];
  appendicesPortraitChildren.push(...tzTitleSheet);
  appendicesPortraitChildren.push(...parseMarkdownContent(appABody));
  appendicesPortraitChildren.push(new Paragraph({ children: [new PageBreak()] }));
  appendicesPortraitChildren.push(...parseMarkdownContent(appBText));
  appendicesPortraitChildren.push(new Paragraph({ children: [new PageBreak()] }));
  appendicesPortraitChildren.push(...parseMarkdownContent(appCText));

  // Section 5: Додаток Г (Ілюстративна частина — альбомна орієнтація, 1 схема на аркуш)
  const appendixLandscapeChildren: (Paragraph | Table)[] = [
    ...parseMarkdownContent(appDText, { isLandscape: true, pageBreakBetweenImages: true }),
  ];

  const topRightHeader = new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          new TextRun({
            font: FONT_NAME,
            size: 28,
            color: "000000",
            children: [PageNumber.CURRENT],
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT_NAME,
            size: 28,
            color: "000000",
          },
        },
        heading1: {
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
        heading2: {
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
        heading3: {
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
      },
      paragraphStyles: [
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "Normal",
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
        {
          id: "Heading3",
          name: "Heading 3",
          basedOn: "Normal",
          next: "Normal",
          run: { font: FONT_NAME, size: 28, bold: true, color: "000000" },
        },
      ],
    },
    sections: [
      // Section 1: Титульний аркуш (стор. 1) + Індивідуальне завдання (стор. 2) — без номерів сторінок
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
          },
        },
        children: [...titlePageChildren, ...individualTaskChildren],
      },
      // Section 2: Зі сторінки 3 — номери сторінок у ПРАВОМУ ВЕРХНЬОМУ КУТІ чорним кольором
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
            pageNumbers: {
              start: 3,
              formatType: NumberFormat.DECIMAL,
            },
          },
        },
        headers: { default: topRightHeader },
        children: mainTextChildren,
      },
      // Section 3: Аркуш "ДОДАТКИ" — по центру горизонтально та вертикально
      {
        properties: {
          verticalAlign: VerticalAlign.CENTER,
          page: {
            margin: VNTU_PAGE_MARGINS,
          },
        },
        headers: { default: topRightHeader },
        children: dodatkyDividerChildren,
      },
      // Section 4: Додатки А, Б, В (портрет)
      {
        properties: {
          page: {
            margin: VNTU_PAGE_MARGINS,
          },
        },
        headers: { default: topRightHeader },
        children: appendicesPortraitChildren,
      },
      // Section 5: Додаток Г (Ілюстративна частина — альбомний формат для великих діаграм)
      {
        properties: {
          page: {
            size: {
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: {
              top: 1701,
              bottom: 850,
              left: 1134,
              right: 1134,
            },
          },
        },
        headers: { default: topRightHeader },
        children: appendixLandscapeChildren,
      },
    ],
  });

  return await Packer.toBuffer(doc);
}

if (require.main === module) {
  (async () => {
    try {
      console.log("Генерація пояснювальної записки до курсової роботи StudyFlow (ВНТУ, Кафедра КСУ, 2026)...");
      const buffer = await generateCourseworkDocx();
      const outputDir = path.join(__dirname, "..", "..", "..", "docs", "course");
      const outputPath = path.join(outputDir, "Пояснювальна_записка_StudyFlow_Білан.docx");

      fs.writeFileSync(outputPath, buffer);
      console.log(`УСПІШНО! Документ DOCX збережено: ${outputPath}`);
      console.log(`Розмір файлу: ${buffer.length} байт (~${Math.round(buffer.length / 1024)} КБ)`);
    } catch (err: unknown) {
      console.error("Помилка генерації DOCX документу:", err);
      process.exit(1);
    }
  })();
}
