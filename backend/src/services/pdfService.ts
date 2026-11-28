import fs from "node:fs";
import PDFDocument from "pdfkit";
import { LabReportPayload } from "./docxService";

export interface GenerateLabReportPdfOptions extends LabReportPayload {}

function resolveUnicodeFontSet(): {
  regular: string;
  bold: string;
  italic: string;
  mono: string;
} {
  const findFirst = (candidates: string[], fallback: string): string => {
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return fallback;
  };

  return {
    regular: findFirst(
      [
        "C:\\Windows\\Fonts\\times.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
      ],
      "Times-Roman"
    ),
    bold: findFirst(
      [
        "C:\\Windows\\Fonts\\timesbd.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
      ],
      "Times-Bold"
    ),
    italic: findFirst(
      [
        "C:\\Windows\\Fonts\\timesi.ttf",
        "C:\\Windows\\Fonts\\ariali.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
      ],
      "Times-Italic"
    ),
    mono: findFirst(
      [
        "C:\\Windows\\Fonts\\cour.ttf",
        "C:\\Windows\\Fonts\\consola.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
      ],
      "Courier"
    ),
  };
}

/**
 * Generates a standard VNTU-compliant Lab Report in PDF format.
 * Follows margins: Left 30mm (~85pt), Right 10mm (~28pt), Top 20mm (~57pt), Bottom 20mm (~57pt).
 * 
 * TASK-S2-05: PDF Export alongside DOCX.
 */
export async function buildLabReportPdfBuffer(
  options: GenerateLabReportPdfOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margins: {
          left: 85, // 30 mm
          right: 28, // 10 mm
          top: 57, // 20 mm
          bottom: 57, // 20 mm
        },
        info: {
          Title: "Звіт до лабораторної роботи №" + options.labNumber,
          Author: options.studentName,
          Subject: options.discipline,
          Creator: "StudyFlow VNTU Automated Report Generator",
        },
      });

      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", (err: Error) => reject(err));

      const ministry = options.ministry || "МІНІСТЕРСТВО ОСВІТИ І НАУКИ УКРАЇНИ";
      const university = options.universityName || "ВІННИЦЬКИЙ НАЦІОНАЛЬНИЙ ТЕХНІЧНИЙ УНІВЕРСИТЕТ";
      const faculty = options.faculty || "Факультет комп'ютерних систем та автоматики";
      const department = options.department || "Кафедра автоматики та інформаційно-вимірювальної техніки";
      const currentYear = new Date().getFullYear();
      const cityAndYear = options.cityAndYear || ("Вінниця – " + currentYear);

      const fonts = resolveUnicodeFontSet();

      // ==========================================
      // PAGE 1: TITLE PAGE (Титульна сторінка ВНТУ)
      // ==========================================
      doc.font(fonts.regular);

      // Ministry & University header
      doc.fontSize(11).text(ministry, { align: "center" });
      doc.fontSize(12).font(fonts.bold).text(university, { align: "center" });
      doc.moveDown(0.5);
      doc.font(fonts.regular).fontSize(11).text(faculty, { align: "center" });
      doc.text(department, { align: "center" });

      doc.moveDown(4);

      // Report Title
      doc.fontSize(14).font(fonts.bold).text("ЗВІТ", { align: "center" });
      doc.fontSize(12).font(fonts.regular).text("до лабораторної роботи №" + options.labNumber, { align: "center" });
      doc.fontSize(11).text("з навчальної дисципліни: «" + options.discipline + "»", { align: "center" });
      doc.moveDown(1);
      doc.fontSize(11).font(fonts.bold).text("Тема: «" + options.theme + "»", { align: "center" });

      if (options.variant) {
        doc.font(fonts.regular).fontSize(10).text("(Варіант №" + options.variant + ")", { align: "center" });
      }

      doc.moveDown(5);

      // Student and Teacher credentials block
      const isFemale = options.studentGender === "female";
      const roleText = options.studentRole || (isFemale ? "студентка" : "студент");
      const executedLabel = isFemale ? "Виконала" : "Виконав";
      const checkedLabel = "Перевірив";

      const rightIndent = 260;
      doc.fontSize(11).font(fonts.regular);
      doc.text(executedLabel + ": " + roleText + " гр. " + options.groupName, rightIndent);
      doc.text(options.studentName, rightIndent);
      doc.moveDown(0.7);

      if (options.teacherName) {
        doc.text(checkedLabel + ": " + (options.teacherTitle || "викладач"), rightIndent);
        doc.text(options.teacherName, rightIndent);
      }

      // City and Year at bottom
      doc.text(cityAndYear, 85, 750, { align: "center", width: 480 });

      // ==========================================
      // PAGE 2+: REPORT CONTENT (Хід роботи, результати, висновки)
      // ==========================================
      doc.addPage();

      // Heading
      doc.fontSize(14).font(fonts.bold).text("Лабораторна робота №" + options.labNumber, { align: "center" });
      doc.fontSize(12).text("Тема: " + options.theme, { align: "center" });
      doc.moveDown(1.5);

      // Section 1: Мета роботи
      doc.fontSize(12).font(fonts.bold).text("1. Мета роботи");
      doc.fontSize(11).font(fonts.regular).text(options.goal, {
        align: "justify",
        lineGap: 4,
        indent: 28,
      });
      doc.moveDown(1);

      // Section 2: Хід виконання (supports fenced ``` code blocks)
      doc.fontSize(12).font(fonts.bold).text("2. Хід виконання роботи");
      const reportText = options.reportContent || "Хід виконання відповідає завданню лабораторної роботи.";
      const rawLines = reportText.split(/\r?\n/);
      let inCodeBlock = false;

      for (const line of rawLines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("```")) {
          inCodeBlock = !inCodeBlock;
          doc.moveDown(0.3);
          continue;
        }
        if (inCodeBlock) {
          doc.fontSize(9.5).font(fonts.mono).text(line.replace(/\t/g, "  ") || " ", {
            indent: 18,
            lineGap: 1.5,
          });
          continue;
        }
        if (!trimmed) continue;
        doc.fontSize(11).font(/^Завдання\s*\d*/i.test(trimmed) ? fonts.bold : fonts.regular).text(trimmed, {
          align: "justify",
          lineGap: 4,
          indent: 28,
        });
        doc.moveDown(0.35);
      }

      let nextSecNo = 3;

      // Section: Attachments / Screenshots
      if (options.attachments && options.attachments.length > 0) {
        doc.moveDown(0.8);
        doc.fontSize(12).font(fonts.bold).text(`${nextSecNo}. Результати роботи та ілюстративний матеріал`);
        nextSecNo += 1;
        doc.moveDown(0.5);

        let figIndex = 1;
        for (const att of options.attachments) {
          try {
            const rawBase64 = att.dataBase64.includes(",")
              ? att.dataBase64.split(",")[1]
              : att.dataBase64;
            const imgBuffer = Buffer.from(rawBase64, "base64");

            doc.image(imgBuffer, {
              fit: [420, 220],
              align: "center",
            });
            doc.moveDown(0.5);

            doc.fontSize(10).font(fonts.italic).text("Рисунок " + figIndex + " – " + (att.caption || "Результат виконання"), {
              align: "center",
            });
            doc.font(fonts.regular);
            doc.moveDown(0.9);
            figIndex++;
          } catch (imgErr) {
            console.warn("[PDFService] Could not embed screenshot: " + (imgErr as Error).message);
          }
        }
      }

      // Section: Control Questions & Answers (if provided)
      if (options.controlQuestions && options.controlQuestions.trim().length > 0) {
        doc.moveDown(0.8);
        doc.fontSize(12).font(fonts.bold).text(`${nextSecNo}. Відповіді на контрольні запитання`);
        nextSecNo += 1;
        doc.moveDown(0.4);
        const qaLines = options.controlQuestions.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const ql of qaLines) {
          doc.fontSize(11).font(fonts.regular).text(ql, {
            align: "justify",
            lineGap: 4,
            indent: 28,
          });
          doc.moveDown(0.3);
        }
      }

      // Section: Висновок
      doc.moveDown(0.8);
      doc.fontSize(12).font(fonts.bold).text(`${nextSecNo}. Висновок`);

      const conclusionText = options.conclusion ||
        ("Виконуючи лабораторну роботу №" + options.labNumber + ", поставлену мету було успішно досягнуто. " +
        "Опановано практичні навички та здійснено верифікацію результатів згідно з вимогами ВНТУ.");

      doc.fontSize(11).font(fonts.regular).text(conclusionText, {
        align: "justify",
        lineGap: 4,
        indent: 28,
      });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
