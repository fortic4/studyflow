import { Document, Packer, Paragraph, HeadingLevel, AlignmentType } from "docx";

export interface LabReportPayload {
  universityName: string;
  department: string;
  discipline: string;
  labNumber: number;
  theme: string;
  goal: string;
  studentName: string;
  groupName: string;
  teacherName: string;
  reportContent: string;
  conclusion: string;
}

/**
 * Builds a formatted DOCX Buffer for university lab reports.
 */
export const buildLabReportDocxBuffer = async (data: LabReportPayload): Promise<Buffer> => {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: data.universityName.toUpperCase(),
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER,
          }),
          new Paragraph({
            text: `Кафедра: ${data.department}`,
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
            text: `Перевірив: ${data.teacherName}`,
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
            text: data.reportContent,
          }),
          new Paragraph({ text: "" }),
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
