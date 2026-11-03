import { z } from "zod";

/**
 * Strict Zod schema for a single quiz question generated from lecture material.
 * Ensures questions, options, explanation, and source quote are present and strictly typed.
 */
export const LectureQuizQuestionSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((val) => (typeof val === "string" ? parseInt(val, 10) || 1 : val)),
  question: z.string().min(5, "Текст запитання має бути не менше 5 символів"),
  options: z
    .array(z.string().min(1, "Варіант відповіді не може бути порожнім"))
    .length(4, "Має бути рівно 4 варіанти відповідей (A, B, C, D)"),
  correctOptionIndex: z
    .number()
    .int()
    .min(0, "Індекс правильної відповіді має бути від 0 до 3")
    .max(3, "Індекс правильної відповіді має бути від 0 до 3"),
  explanation: z.string().min(3, "Пояснення має містити аргументацію правильної відповіді"),
  sourceQuote: z.string().min(3, "Цитата з лекції або слайдів є обов'язковою для підтвердження"),
  topic: z.string().optional().default("Тема лекції"),
});

export type LectureQuizQuestion = z.infer<typeof LectureQuizQuestionSchema>;

/**
 * Schema for an array of lecture quiz questions.
 */
export const LectureQuizArraySchema = z.array(LectureQuizQuestionSchema).min(1, "Має бути згенеровано хоча б одне питання");

/**
 * Helper to safely parse and validate an AI response string against the LectureQuizArraySchema.
 */
export const validateLectureQuizJson = (rawJson: string): { success: boolean; data?: LectureQuizQuestion[]; error?: string } => {
  try {
    // 1. Sanitize raw text to extract JSON array
    const cleaned = rawJson
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
    if (!arrayMatch) {
      return { success: false, error: "У відповіді моделі не знайдено валідного JSON-масиву []" };
    }

    const parsedJson = JSON.parse(arrayMatch[0]);
    const validated = LectureQuizArraySchema.safeParse(parsedJson);

    if (!validated.success) {
      const issueDetails = validated.error.issues
        .map((iss) => `${iss.path.join(".")}: ${iss.message}`)
        .join("; ");
      return {
        success: false,
        error: `Помилка валідації схеми Zod: ${issueDetails}`,
      };
    }

    return {
      success: true,
      data: validated.data,
    };
  } catch (parseErr: unknown) {
    const msg = parseErr instanceof Error ? parseErr.message : "JSON parse error";
    return {
      success: false,
      error: `Неможливо розібрати JSON: ${msg}`,
    };
  }
};
