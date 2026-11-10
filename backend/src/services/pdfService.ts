import PDFDocument from "pdfkit";
import { LabReportPayload, ReportAttachment } from "./docxService";

export interface GenerateLabReportPdfOptions extends LabReportPayload {}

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

      // ==========================================
      // PAGE 1: TITLE PAGE (Титульна сторінка ВНТУ)
      // ==========================================
      doc.font("Times-Roman");

      // Ministry & University header
      doc.fontSize(10).text(ministry, { align: "center" });
      doc.fontSize(11).font("Times-Bold").text(university, { align: "center" });
      doc.moveDown(0.5);
      doc.font("Times-Roman").fontSize(10).text(faculty, { align: "center" });
      doc.text(department, { align: "center" });

      doc.moveDown(4);

      // Report Title
      doc.fontSize(14).font("Times-Bold").text("ЗВІТ", { align: "center" });
      doc.fontSize(12).font("Times-Roman").text("до лабораторної роботи №" + options.labNumber, { align: "center" });
      doc.fontSize(11).text("з навчальної дисципліни: «" + options.discipline + "»", { align: "center" });
      doc.moveDown(1);
      doc.fontSize(11).font("Times-Bold").text("Тема: «" + options.theme + "»", { align: "center" });

      if (options.variant) {
        doc.font("Times-Roman").fontSize(10).text("(Варіант №" + options.variant + ")", { align: "center" });
      }

      doc.moveDown(5);

      // Student and Teacher credentials block
      const isFemale = options.studentGender === "female";
      const roleText = options.studentRole || (isFemale ? "студентка" : "студент");
      const executedLabel = isFemale ? "Виконала" : "Виконав";
      const checkedLabel = "Перевірив";

      const rightIndent = 260;
      doc.fontSize(11).font("Times-Roman");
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
      doc.fontSize(14).font("Times-Bold").text("Лабораторна робота №" + options.labNumber, { align: "center" });
      doc.fontSize(12).text("Тема: " + options.theme, { align: "center" });
      doc.moveDown(1.5);

      // Section 1: Мета роботи
      doc.fontSize(12).font("Times-Bold").text("1. Мета роботи");
      doc.fontSize(11).font("Times-Roman").text(options.goal, {
        align: "justify",
        lineGap: 4,
        indent: 28, // 1.25 cm paragraph indent
      });
      doc.moveDown(1);

      // Section 2: Хід виконання
      doc.fontSize(12).font("Times-Bold").text("2. Хід виконання роботи");
      const reportText = options.reportContent || "Хід виконання відповідає завданню лабораторної роботи.";
      const paragraphs = reportText.split("\n").filter((p: string) => p.trim().length > 0);

      paragraphs.forEach((para: string) => {
        doc.fontSize(11).font("Times-Roman").text(para.trim(), {
          align: "justify",
          lineGap: 4,
          indent: 28,
        });
        doc.moveDown(0.4);
      });

      // Section 3: Attachments / Screenshots
      if (options.attachments && options.attachments.length > 0) {
        doc.moveDown(1);
        doc.fontSize(12).font("Times-Bold").text("3. Результати роботи та ілюстративний матеріал");
        doc.moveDown(0.5);

        let figIndex = 1;
        for (const att of options.attachments) {
          try {
            const rawBase64 = att.dataBase64.includes(",")
              ? att.dataBase64.split(",")[1]
              : att.dataBase64;
            const imgBuffer = Buffer.from(rawBase64, "base64");

            const maxWidth = 420;
            const maxHeight = 220;

            doc.image(imgBuffer, {
              fit: [maxWidth, maxHeight],
              align: "center",
            });
            doc.moveDown(0.5);

            // VNTU Caption: Рисунок X – [Підпис]
            doc.fontSize(10).font("Times-Italic").text("Рисунок " + figIndex + " – " + (att.caption || "Результат виконання"), {
              align: "center",
            });
            doc.font("Times-Roman");
            doc.moveDown(1);
            figIndex++;
          } catch (imgErr) {
            console.warn("[PDFService] Could not embed screenshot: " + (imgErr as Error).message);
          }
        }
      }

      // Section: Висновок
      doc.moveDown(1);
      const conclusionTitle = options.attachments && options.attachments.length > 0 ? "4. Висновок" : "3. Висновок";
      doc.fontSize(12).font("Times-Bold").text(conclusionTitle);

      const conclusionText = options.conclusion ||
        ("Виконуючи лабораторну роботу №" + options.labNumber + ", поставлену мету було успішно досягнуто. " +
        "Опановано практичні навички та здійснено верифікацію результатів згідно з вимогами ВНТУ.");

      doc.fontSize(11).font("Times-Roman").text(conclusionText, {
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
