import { Document, Packer, Paragraph, HeadingLevel, AlignmentType } from "docx";

export interface LabReportPayload {
  universityName?: string;
  department?: string;
  discipline: string;
  labNumber: number;
  theme: string;
  goal: string;
  studentName: string;
  groupName: string;
  teacherName?: string;
  reportContent?: string;
  conclusion?: string;
}

/**
 * Builds a formatted DOCX Buffer for university lab reports adhering to VNTU standards.
 */
export const buildLabReportDocxBuffer = async (data: LabReportPayload): Promise<Buffer> => {
  const university = (data.universityName || "Вінницький національний технічний університет").trim();
  const department = (data.department || "Кафедра комп'ютерних наук").trim();
  const teacher = (data.teacherName || "Викладач кафедри").trim();
  const content = (data.reportContent || "1. Теоретичні відомості та хід виконання роботи.\n2. Результати комп'ютерного моделювання/програмування.").trim();
  const conclusion = (data.conclusion || "У ході виконання лабораторної роботи було досягнуто поставленої мети та закріплено практичні навички.").trim();

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134, // ~2 cm
              bottom: 1134,
              left: 1701, // ~3 cm (standard binding)
              right: 850, // ~1.5 cm
            },
          },
        },
        children: [
          new Paragraph({
            text: university.toUpperCase(),
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: department,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: `ЗВІТ ДО ЛАБОРАТОРНОЇ РОБОТИ №${data.labNumber}`,
            heading: HeadingLevel.TITLE,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: `з дисципліни: "${data.discipline}"`,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: `Виконав: студент гр. ${data.groupName} ${data.studentName}`,
            alignment: AlignmentType.RIGHT,
          }),
          new Paragraph({
            text: `Перевірив: ${teacher}`,
            alignment: AlignmentType.RIGHT,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: `Тема: ${data.theme}`,
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            text: `Мета роботи: ${data.goal}`,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: "Хід виконання роботи:",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            text: content,
          }),
          new Paragraph({ text: "" }),
          new Paragraph({
            text: "Висновки:",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            text: conclusion,
          }),
        ],
      },
    ],
  });

  return await Packer.toBuffer(doc);
};
