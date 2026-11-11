# ДОДАТОК В. ЛІСТИНГИ КЛЮЧОВИХ ПРОГРАМНИХ МОДУЛІВ СИСТЕМИ

## В.1. Модуль HTTP-маршрутизації та обробки запитів (`backend/src/index.ts`)

```typescript
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import { pingDatabase, closeDatabase } from "./db/connection";
import { buildLabReportDocxBuffer } from "./services/docxService";
import { buildLabReportPdfBuffer } from "./services/pdfService";
import { AiService, AiRateLimitError, AiServiceError } from "./services/aiService";
import { jetiqClient } from "./services/jetiqClient";
import { KnowledgeBaseRepository } from "./repositories/knowledgeBaseRepository";
import { AiCacheRepository } from "./repositories/aiCacheRepository";
import { UserUsageRepository } from "./repositories/userUsageRepository";
import { QuestionFeedbackRepository } from "./repositories/questionFeedbackRepository";
import { JetiqRepository } from "./repositories/jetiqRepository";
import { startTelegramBot, stopTelegramBot } from "./bot/telegramBot";

const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_DIR = path.resolve(__dirname, "../../frontend");

export const parseJsonBody = async <T>(req: http.IncomingMessage): Promise<T> => {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
      if (raw.length > 15 * 1024 * 1024) {
        reject(new Error("Request payload exceeds 15MB limit"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
};

export const sendJsonResponse = (
  res: http.ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void => {
  const json = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  res.end(json);
};
```

---

## В.2. Сервіс компіляції лабораторних звітів за стандартами ВНТУ (`backend/src/services/docxService.ts`)

```typescript
import { Document, Packer, Paragraph, TextRun, AlignmentType, ImageRun } from "docx";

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
  groupName: string;
  teacherTitle?: string;
  teacherName?: string;
  cityAndYear?: string;
  reportContent?: string;
  conclusion?: string;
}

export const buildLabReportDocxBuffer = async (data: LabReportPayload): Promise<Buffer> => {
  const ministry = (data.ministry || "Міністерство освіти і науки України").trim();
  const university = (data.universityName || "Вінницький національний технічний університет").trim();
  const faculty = (data.faculty || "Факультет інтелектуальних інформаційних технологій та автоматизації").trim();
  const department = (data.department || "Кафедра АІІТ").trim();
  const FONT_NAME = "Times New Roman";

  const contentParagraphs: Paragraph[] = [];
  const rawContent = data.reportContent || "Завдання 1.\nВиконано дослідження архітектури...";
  const lines = rawContent.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

  for (const line of lines) {
    if (/^Завдання\s+\d+/i.test(line)) {
      contentParagraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line, bold: true, font: FONT_NAME, size: 28 })],
          spacing: { before: 240, after: 120 },
          indent: { firstLine: 708 },
        })
      );
    } else if (/^Рисунок\s+\d+/i.test(line)) {
      contentParagraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line, italics: true, font: FONT_NAME, size: 24 })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 180 },
        })
      );
    } else {
      contentParagraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line, font: FONT_NAME, size: 28 })],
          alignment: AlignmentType.JUSTIFIED,
          spacing: { line: 360, after: 120 },
          indent: { firstLine: 708 },
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134,    // 20 мм
              bottom: 1134, // 20 мм
              left: 1701,   // 30 мм (під брошурування)
              right: 850,   // 15 мм
            },
          },
        },
        children: [
          new Paragraph({
            children: [new TextRun({ text: ministry, font: FONT_NAME, size: 26 })],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 40 },
          }),
          new Paragraph({
            children: [new TextRun({ text: university, bold: true, font: FONT_NAME, size: 28 })],
            alignment: AlignmentType.CENTER,
            spacing: { line: 280, after: 60 },
          }),
          // Інші реквізити титульної сторінки та основний зміст
          ...contentParagraphs,
        ],
      },
    ],
  });

  return await Packer.toBuffer(doc);
};
```

---

## В.3. Модуль генеративного штучного інтелекту та валідації Zod (`backend/src/services/aiService.ts`)

```typescript
import { z } from "zod";
import crypto from "node:crypto";
import { AiCacheRepository } from "../repositories/aiCacheRepository";
import { UserUsageRepository } from "../repositories/userUsageRepository";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";

export const LectureQuizQuestionSchema = z.object({
  id: z.number().int().positive(),
  question: z.string().min(5),
  options: z.array(z.string().min(1)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(5),
  sourceQuote: z.string().min(5),
  topic: z.string().optional(),
});

export type LectureQuizQuestion = z.infer<typeof LectureQuizQuestionSchema>;

export class AiService {
  public static async generateLectureQuizQuestions(params: {
    courseId: string;
    topic?: string;
    count: number;
    userIdentifier: string;
  }): Promise<{
    courseId: string;
    topic: string;
    questions: LectureQuizQuestion[];
    fromCache: boolean;
  }> {
    await UserUsageRepository.consumeQuota(params.userIdentifier);

    const context = await KnowledgeBaseRepository.getAiContextForCourse(params.courseId);
    const resolvedTopic = params.topic || "Основні теоретичні концепції дисципліни";

    const promptHash = crypto
      .createHash("sha256")
      .update(`${params.courseId}:${resolvedTopic}:${params.count}:${context}`)
      .digest("hex");

    const cached = await AiCacheRepository.findInCache(promptHash);
    if (cached) {
      const parsed = JSON.parse(cached.responseText) as LectureQuizQuestion[];
      return {
        courseId: params.courseId,
        topic: resolvedTopic,
        questions: parsed,
        fromCache: true,
      };
    }

    const systemPrompt = `Ви — екзаменатор кафедри АІІТ ВНТУ. Сформуйте JSON масив із ${params.count} питань...`;
    const responseText = await this.callLlmApi(systemPrompt, context);
    const validated = z.array(LectureQuizQuestionSchema).parse(JSON.parse(responseText));

    await AiCacheRepository.saveToCache({
      promptHash,
      skillName: "lecture_quiz",
      skillVersion: 1,
      responseText: JSON.stringify(validated),
      tokensUsed: 450,
      ttlDays: 7,
    });

    return {
      courseId: params.courseId,
      topic: resolvedTopic,
      questions: validated,
      fromCache: false,
    };
  }
}
```

---

## В.4. Модуль інтерактивного мобільного Telegram-бота (`backend/src/bot/telegramBot.ts`)

```typescript
import { Bot, InlineKeyboard, Keyboard } from "grammy";
import { QuestionFeedbackRepository } from "../repositories/questionFeedbackRepository";
import { AiService } from "../services/aiService";

export const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN || "");

bot.command("start", async (ctx) => {
  const keyboard = new Keyboard()
    .text("📝 Пройти тест").text("🗂️ Флеш-картки").row()
    .text("📅 Дедлайни").text("ℹ️ Допомога")
    .resized();

  await ctx.reply(
    "👋 Вітаємо у StudyFlow Bot!\nАвтоматизація лабораторних звітів та експрес-підготовка до контролю знань для студентів ВНТУ.",
    { reply_markup: keyboard }
  );
});

bot.command("quiz", async (ctx) => {
  const topic = ctx.match || "Веб-технології";
  const result = await AiService.generateQuizQuestions(topic, 5);

  const q = result[0];
  const inline = new InlineKeyboard();
  q.options.forEach((opt, idx) => {
    inline.text(`[${String.fromCharCode(65 + idx)}] ${opt}`, `ans_${idx}_${q.correctOptionIndex}`).row();
  });

  await ctx.reply(`❓ <b>Питання 1/5:</b>\n${q.question}`, {
    parse_mode: "HTML",
    reply_markup: inline,
  });
});

bot.callbackQuery(/ans_(\d+)_(\d+)/, async (ctx) => {
  const selected = Number(ctx.match[1]);
  const correct = Number(ctx.match[2]);
  const isCorrect = selected === correct;

  const feedbackKeyboard = new InlineKeyboard()
    .text("👍 Зрозуміло", "fb_like")
    .text("👎 Некоректне питання", "fb_dislike");

  await ctx.editMessageText(
    `${isCorrect ? "✅ <b>Вірно!</b>" : "❌ <b>Помилка!</b>"}\n\n` +
    `Ви обрали: [${String.fromCharCode(65 + selected)}]\n` +
    `Правильна відповідь: [${String.fromCharCode(65 + correct)}]\n\n` +
    `<i>Оцініть якість згенерованого питання:</i>`,
    { parse_mode: "HTML", reply_markup: feedbackKeyboard }
  );
  await ctx.answerCallbackQuery();
});
```
