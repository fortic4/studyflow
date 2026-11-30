import dotenv from "dotenv";
import { AiCacheRepository } from "../repositories/aiCacheRepository";
import { UserUsageRepository } from "../repositories/userUsageRepository";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";
import { QuizRepository } from "../repositories/quizRepository";
import { JetiqRepository } from "../repositories/jetiqRepository";
import { JetIqMaterialSyncService } from "./jetiqMaterialSyncService";
import {
  LectureQuizQuestion,
  validateLectureQuizJson,
} from "./aiValidation";

dotenv.config();

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}


export interface LabReportDraftParams {
  discipline: string;
  labNumber: number;
  theme: string;
  goal?: string;
  notes?: string;
  userIdentifier?: string;
}

export interface LabReportDraft {
  discipline: string;
  labNumber: number;
  theme: string;
  goal: string;
  reportContent: string;
  conclusion: string;
  fromCache?: boolean;
}

export interface Flashcard {
  id: number;
  front: string;
  back: string;
  topic: string;
}

export interface AiChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  isMockMode: boolean;
  // "gemini" uses Google Generative Language API (free tier, no credit needed)
  provider: "openrouter" | "gemini";
}

export class AiServiceError extends Error {
  public readonly statusCode: number;
  public readonly isRetryable: boolean;

  constructor(message: string, statusCode: number = 502, isRetryable: boolean = false) {
    super(message);
    this.name = "AiServiceError";
    this.statusCode = statusCode;
    this.isRetryable = isRetryable;
  }
}

export class AiRateLimitError extends AiServiceError {
  public readonly retryAfterSeconds?: number;

  constructor(message: string = "Rate limit exceeded for Qwen AI API", retryAfterSeconds?: number) {
    super(message, 429, true);
    this.name = "AiRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class AiConfigError extends AiServiceError {
  constructor(message: string) {
    super(message, 500, false);
    this.name = "AiConfigError";
  }
}

export class AiService {
  private static getAiConfig(): AiConfig {
    const rawApiKey = process.env.AI_API_KEY || "";
    const isMock = process.env.AI_MOCK_MODE === "true";

    const provider = (process.env.AI_PROVIDER || "openrouter") === "gemini" ? "gemini" : "openrouter";
    const defaultModel = provider === "gemini" ? "gemini-2.0-flash-lite" : "google/gemma-4-31b-it:free";

    return {
      baseUrl: (process.env.AI_API_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, ""),
      apiKey: rawApiKey.trim(),
      model: process.env.AI_MODEL || defaultModel,
      timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 45000,
      maxRetries: Number(process.env.AI_MAX_RETRIES) || 2,
      isMockMode: isMock,
      provider,
    };
  }

  /**
   * Generates multiple-choice quiz questions for a given topic using Qwen AI.
   */
  public static async generateQuizQuestions(topic: string, count: number = 5, userIdentifier: string = "anonymous"): Promise<QuizQuestion[]> {
    const validatedTopic = topic.trim();
    if (!validatedTopic) {
      throw new AiServiceError("Тема запитань не може бути порожньою", 400);
    }

    const validatedCount = Math.max(1, Math.min(50, Math.floor(count) || 5));
    const config = this.getAiConfig();

    // 1. Check AI Cache (TASK-S2-06)
    const cacheKeyPayload = JSON.stringify({ topic: validatedTopic, count: validatedCount, model: config.model });
    const promptHash = AiCacheRepository.generateHash("topic_quiz", 1, cacheKeyPayload);
    const cachedResponse = await AiCacheRepository.get(promptHash);

    if (cachedResponse) {
      try {
        return this.parseAndValidateQuizQuestions(cachedResponse, validatedTopic, validatedCount);
      } catch {
        console.warn("[AiService] Cached quiz parsing failed, regenerating...");
      }
    }

    // 2. Check and record user quota (TASK-S2-08)
    const quotaResult = await UserUsageRepository.recordUsage(userIdentifier);
    if (!quotaResult.allowed) {
      throw new AiRateLimitError(quotaResult.errorMessage);
    }

    if (config.isMockMode || !config.apiKey || config.apiKey === "your_ai_api_key_placeholder") {
      console.log(`[AiService] Generating mock quiz questions for topic: "${validatedTopic}"`);
      return this.generateMockQuizQuestions(validatedTopic, validatedCount);
    }

    const systemPrompt = [
      "Ти — досвідчений викладач ВНТУ та експерт зі складання академічних тестів для студентів.",
      `Твоє завдання: згенерувати рівно ${validatedCount} тестових питань за вказаною навчальною темою.`,
      "Правила оформлення:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-масивом без будь-яких коментарів, передмов або форматування поза JSON.",
      "2. Кожен елемент масиву повинен бути об'єктом наступної структури:",
      '   { "id": number, "question": string, "options": string[4], "correctOptionIndex": number (0-3), "explanation": string }',
      "3. Питання мають бути змістовними, відповідати університетській програмі ВНТУ.",
      "4. Варіантів відповідей у кожному питанні має бути рівно 4, правильний варіант — рівно один.",
      "5. Мова запитань, варіантів та пояснень: українська.",
    ].join("\n");

    const userPrompt = `Тема: "${validatedTopic}". Згенеруй ${validatedCount} тестових питань у форматі JSON.`;

    const rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      config
    );

    return this.parseAndValidateQuizQuestions(rawResponse, validatedTopic, validatedCount);
  }

  /**
   * Generates educational flashcards for active recall study.
   */
  public static async generateFlashcards(topic: string, count: number = 5, userIdentifier: string = "anonymous"): Promise<Flashcard[]> {
    const validatedTopic = topic.trim();
    if (!validatedTopic) {
      throw new AiServiceError("Тема флеш-карток не може бути порожньою", 400);
    }

    const validatedCount = Math.max(1, Math.min(50, Math.floor(count) || 5));
    const config = this.getAiConfig();

    // 1. Check AI Cache (TASK-S2-06)
    const cacheKeyPayload = JSON.stringify({ topic: validatedTopic, count: validatedCount, model: config.model });
    const promptHash = AiCacheRepository.generateHash("topic_flashcards", 1, cacheKeyPayload);
    const cachedResponse = await AiCacheRepository.get(promptHash);

    if (cachedResponse) {
      try {
        return this.parseAndValidateFlashcards(cachedResponse, validatedTopic, validatedCount);
      } catch {
        console.warn("[AiService] Cached flashcard parsing failed, regenerating...");
      }
    }

    // 2. Check and record user quota (TASK-S2-08)
    const quotaResult = await UserUsageRepository.recordUsage(userIdentifier);
    if (!quotaResult.allowed) {
      throw new AiRateLimitError(quotaResult.errorMessage);
    }

    if (config.isMockMode || !config.apiKey || config.apiKey === "your_ai_api_key_placeholder") {
      console.log(`[AiService] Generating mock flashcards for topic: "${validatedTopic}"`);
      return this.generateMockFlashcards(validatedTopic, validatedCount);
    }

    const systemPrompt = [
      "Ти — академічний асистент ВНТУ, який допомагає студентам повторити матеріал перед колоквіумом чи іспитом.",
      `Твоє завдання: створити рівно ${validatedCount} навчальних флеш-карток за вказаною темою.`,
      "Правила:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-масивом без зайвого тексту.",
      "2. Кожен елемент масиву має мати структуру:",
      '   { "id": number, "front": string, "back": string, "topic": string }',
      "3. Поле 'front' — ключове поняття, термін або чітке запитання.",
      "4. Поле 'back' — точне, стисле визначення або пояснення суті.",
      "5. Мова: українська.",
    ].join("\n");

    const userPrompt = `Тема: "${validatedTopic}". Створи ${validatedCount} флеш-карток у форматі JSON.`;

    const rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      config
    );

    return this.parseAndValidateFlashcards(rawResponse, validatedTopic, validatedCount);
  }

  /**
   * Sends a chat completion request to Qwen API (OpenRouter/Hugging Face) with exponential backoff retries.
   */
  private static async sendChatCompletion(
    messages: AiChatMessage[],
    config: AiConfig
  ): Promise<string> {
    const endpoint = `${config.baseUrl}/chat/completions`;
    let lastError: Error | null = null;


    // --- Gemini API (Google Generative Language — free tier) ---
    if (config.provider === "gemini") {
      return await this.sendGeminiCompletion(messages, config);
    }
    // --- OpenRouter / OpenAI-compatible API ---
    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
            "HTTP-Referer": "https://studyflow.vntu.edu.ua",
            "X-Title": "StudyFlow VNTU",
          },
          body: JSON.stringify({
            model: config.model,
            messages,
            temperature: 0.3,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (response.status === 429) {
          const retryHeader = response.headers.get("retry-after");
          const retrySeconds = retryHeader ? Number.parseInt(retryHeader, 10) || 2 : 2;

          if (attempt < config.maxRetries) {
            const waitMs = Math.max(retrySeconds * 1000, (2 ** attempt) * 1000);
            console.warn(
              `[AiService] 429 Rate limit encountered. Retrying in ${waitMs}ms (attempt ${attempt + 1}/${config.maxRetries})...`
            );
            await this.sleep(waitMs);
            continue;
          }

          throw new AiRateLimitError(
            "Перевищено ліміт запитів до Qwen AI API. Зачекайте деякий час та спробуйте знову.",
            retrySeconds
          );
        }

        if (response.status === 401 || response.status === 403) {
          throw new AiConfigError(
            `Помилка автентифікації у Qwen AI API (HTTP ${response.status}). Перевірте правильність AI_API_KEY у .env.`
          );
        }

        if (!response.ok) {
          const errorText = await response.text().catch(() => "");
          const isRetryable = response.status >= 500 && response.status < 600;

          if (isRetryable && attempt < config.maxRetries) {
            const waitMs = (2 ** attempt) * 1000;
            console.warn(
              `[AiService] Provider HTTP ${response.status} error. Retrying in ${waitMs}ms (attempt ${attempt + 1}/${config.maxRetries})...`
            );
            await this.sleep(waitMs);
            continue;
          }

          throw new AiServiceError(
            `Qwen AI API повернув помилку HTTP ${response.status}: ${errorText || response.statusText}`,
            response.status >= 500 ? 502 : response.status,
            isRetryable
          );
        }

        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };

        const content = data.choices?.[0]?.message?.content;
        if (!content || typeof content !== "string") {
          throw new AiServiceError(
            "Отримано порожню або некоректну відповідь від Qwen AI API",
            502
          );
        }

        return content;
      } catch (err: unknown) {
        clearTimeout(timeoutId);

        if (err instanceof AiServiceError) {
          if (!err.isRetryable || attempt >= config.maxRetries) {
            throw err;
          }
          lastError = err;
        } else if (err instanceof Error && err.name === "AbortError") {
          lastError = new AiServiceError(
            `Час очікування відповіді від Qwen AI (${config.timeoutMs}ms) вичерпано`,
            504,
            true
          );
          if (attempt >= config.maxRetries) {
            throw lastError;
          }
        } else {
          const message = err instanceof Error ? err.message : "Невідома мережева помилка";
          lastError = new AiServiceError(
            `Мережева помилка зв'язку з Qwen AI API: ${message}`,
            502,
            true
          );
          if (attempt >= config.maxRetries) {
            throw lastError;
          }
        }

        const waitMs = (2 ** attempt) * 1000;
        console.warn(
          `[AiService] Request failure: ${lastError.message}. Retrying in ${waitMs}ms...`
        );
        await this.sleep(waitMs);
      }
    }

    throw lastError || new AiServiceError("Невдала спроба звернення до Qwen AI API після повторів", 502);
  }


  /**
   * Sends a request to Google Generative Language API (Gemini) directly.
   * Free tier: 15 RPM, 1M TPM — no credits required, just a Google API key.
   */
  private static async sendGeminiCompletion(
    messages: AiChatMessage[],
    config: AiConfig
  ): Promise<string> {
    const model = config.model || "gemini-2.0-flash-lite";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.apiKey}`;

    // Convert OpenAI-style messages to Gemini format
    const systemMsg = messages.find((m) => m.role === "system");
    const userMsgs = messages.filter((m) => m.role !== "system");

    const requestBody: Record<string, unknown> = {
      contents: userMsgs.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 2048,
      },
    };

    if (systemMsg) {
      requestBody.systemInstruction = {
        parts: [{ text: systemMsg.content }],
      };
    }

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (response.status === 429) {
          const waitMs = Math.pow(2, attempt) * 2000;
          if (attempt < config.maxRetries) {
            console.warn(`[AiService/Gemini] 429 Rate limit. Retrying in ${waitMs}ms...`);
            await this.sleep(waitMs);
            continue;
          }
          throw new AiRateLimitError("Перевищено ліміт запитів до Gemini API. Зачекайте та спробуйте знову.", 60);
        }

        if (!response.ok) {
          const errorText = await response.text().catch(() => "");
          throw new AiServiceError(
            `Gemini API помилка HTTP ${response.status}: ${errorText.substring(0, 200)}`,
            response.status >= 500 ? 502 : response.status,
            response.status >= 500
          );
        }

        const data = await response.json() as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };

        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          throw new AiServiceError("Gemini API повернув порожню відповідь", 502);
        }

        return text;
      } catch (err: unknown) {
        clearTimeout(timeoutId);
        if (err instanceof AiServiceError) {
          if (!err.isRetryable || attempt >= config.maxRetries) throw err;
          lastError = err;
        } else if (err instanceof Error && err.name === "AbortError") {
          lastError = new AiServiceError(`Gemini API таймаут (${config.timeoutMs}ms)`, 504, true);
          if (attempt >= config.maxRetries) throw lastError;
        } else {
          const msg = err instanceof Error ? err.message : "Невідома помилка";
          lastError = new AiServiceError(`Gemini API мережева помилка: ${msg}`, 502, true);
          if (attempt >= config.maxRetries) throw lastError;
        }
        const waitMs = Math.pow(2, attempt) * 1000;
        console.warn(`[AiService/Gemini] Retry ${attempt + 1}/${config.maxRetries} after ${waitMs}ms...`);
        await this.sleep(waitMs);
      }
    }

    throw lastError || new AiServiceError("Gemini API: вичерпано всі спроби", 502);
  }

  /**
   * Strips markdown fences and extracts pure JSON payload.
   */
  public static extractJsonString(raw: string): string {
    let cleaned = raw.trim();

    // Match code block ```json ... ``` or ``` ... ```
    const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch && codeBlockMatch[1]) {
      cleaned = codeBlockMatch[1].trim();
    }

    // If still contains outer text, locate outermost [ ... ] or { ... }
    const firstBracket = cleaned.indexOf("[");
    const lastBracket = cleaned.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      return cleaned.substring(firstBracket, lastBracket + 1);
    }

    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      return cleaned.substring(firstBrace, lastBrace + 1);
    }

    return cleaned;
  }

  /**
   * Safely parses and validates QuizQuestion[] from LLM response.
   */
  public static parseAndValidateQuizQuestions(
    rawText: string,
    topic: string,
    expectedCount: number
  ): QuizQuestion[] {
    const jsonStr = this.extractJsonString(rawText);

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new AiServiceError(
        "Не вдалося розібрати JSON-відповідь від Qwen AI: синтаксична помилка формату",
        502
      );
    }

    let items: unknown[] = [];
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      if (Array.isArray(record.questions)) {
        items = record.questions;
      } else if (Array.isArray(record.quiz)) {
        items = record.quiz;
      } else if (Array.isArray(record.data)) {
        items = record.data;
      }
    }

    if (items.length === 0) {
      throw new AiServiceError(
        "Qwen AI повернув порожній список запитань для заданої теми",
        502
      );
    }

    const questions: QuizQuestion[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (typeof item !== "object" || item === null) continue;

      const record = item as Record<string, unknown>;
      const questionText = typeof record.question === "string" ? record.question.trim() : "";
      if (!questionText) continue;

      let options: string[] = [];
      if (Array.isArray(record.options)) {
        options = record.options
          .map((opt) => (typeof opt === "string" ? opt.trim() : String(opt || "").trim()))
          .filter((opt) => opt.length > 0);
      }

      if (options.length < 2) continue;

      let correctIndex = typeof record.correctOptionIndex === "number"
        ? Math.floor(record.correctOptionIndex)
        : 0;

      if (correctIndex < 0 || correctIndex >= options.length) {
        correctIndex = 0;
      }

      const explanation = typeof record.explanation === "string" && record.explanation.trim()
        ? record.explanation.trim()
        : `Правильна відповідь: "${options[correctIndex]}" за темою "${topic}".`;

      questions.push({
        id: questions.length + 1,
        question: questionText,
        options,
        correctOptionIndex: correctIndex,
        explanation,
      });

      if (questions.length >= expectedCount) {
        break;
      }
    }

    if (questions.length === 0) {
      throw new AiServiceError(
        "Жодне запитання у відповіді Qwen AI не відповідало схемі QuizQuestion",
        502
      );
    }

    return questions;
  }

  /**
   * Safely parses and validates Flashcard[] from LLM response.
   */
  public static parseAndValidateFlashcards(
    rawText: string,
    topic: string,
    expectedCount: number
  ): Flashcard[] {
    const jsonStr = this.extractJsonString(rawText);

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new AiServiceError(
        "Не вдалося розібрати JSON-відповідь від Qwen AI: синтаксична помилка формату карток",
        502
      );
    }

    let items: unknown[] = [];
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      if (Array.isArray(record.cards)) {
        items = record.cards;
      } else if (Array.isArray(record.flashcards)) {
        items = record.flashcards;
      } else if (Array.isArray(record.data)) {
        items = record.data;
      }
    }

    if (items.length === 0) {
      throw new AiServiceError(
        "Qwen AI повернув порожній список карток для заданої теми",
        502
      );
    }

    const cards: Flashcard[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (typeof item !== "object" || item === null) continue;

      const record = item as Record<string, unknown>;
      const front = typeof record.front === "string"
        ? record.front.trim()
        : (typeof record.term === "string" ? record.term.trim() : "");
      const back = typeof record.back === "string"
        ? record.back.trim()
        : (typeof record.definition === "string" ? record.definition.trim() : "");

      if (!front || !back) continue;

      cards.push({
        id: cards.length + 1,
        front,
        back,
        topic: typeof record.topic === "string" && record.topic.trim() ? record.topic.trim() : topic,
      });

      if (cards.length >= expectedCount) {
        break;
      }
    }

    if (cards.length === 0) {
      throw new AiServiceError(
        "Жодна флеш-картка у відповіді Qwen AI не відповідала структурі Flashcard",
        502
      );
    }

    return cards;
  }

  private static readonly SUBSTANTIVE_MOCK_BANK: Array<{
    q: string;
    opts: [string, string, string, string];
    correctIdx: number;
    exp: string;
  }> = [
    {
      q: "Яку асимптотичну складність у середньому має операція пошуку за ключем у хеш-таблиці?",
      opts: ["O(1)", "O(n²)", "O(2^n)", "O(n!)"],
      correctIdx: 0,
      exp: "Завдяки обчисленню хеш-функції індекс комірки визначається за константний час O(1).",
    },
    {
      q: "Який підхід гарантує захист реляційної СКБД від атак типу SQL Injection?",
      opts: ["Конкатенація рядків запиту", "Параметризовані запити (Prepared Statements)", "Вимкнення зовнішніх ключів", "Використання курсорів"],
      correctIdx: 1,
      exp: "Параметризовані запити відокремлюють SQL-команду від значень параметрів користувача.",
    },
    {
      q: "Яка послідовність пакетів встановлює надійне з'єднання в протоколі TCP (3-Way Handshake)?",
      opts: ["FIN → ACK → RST", "GET → 200 OK → ACK", "SYN → SYN-ACK → ACK", "UDP → ICMP → ARP"],
      correctIdx: 2,
      exp: "Клієнт надсилає SYN, сервер відповідає SYN-ACK, а клієнт завершує рукостискання пакетом ACK.",
    },
    {
      q: "За якої умови система лінійних алгебраїчних рівнянь (СЛАР) є сумісною за теоремою Кронекера–Капеллі?",
      opts: ["det(A) = 0", "Ранг основної матриці дорівнює рангу розширеної матриці", "Кількість рівнянь перевищує 10", "Усі коефіцієнти додатні"],
      correctIdx: 1,
      exp: "СЛАР має хоча б один розв'язок тоді й лише тоді, коли rank(A) = rank(A|B).",
    },
    {
      q: "Який HTTP-код статусу сигналізує про успішне створення нового ресурсу на сервері?",
      opts: ["201 Created", "304 Not Modified", "401 Unauthorized", "502 Bad Gateway"],
      correctIdx: 0,
      exp: "Код 201 Created повертається після успішного POST-запиту, який створив новий запис.",
    },
    {
      q: "Яка властивість транзакції ACID гарантує повний відкат змін у разі збою однієї з операцій?",
      opts: ["Durability", "Isolation", "Atomicity (Атомарність)", "Sharding"],
      correctIdx: 2,
      exp: "Атомарність забезпечує принцип «все або нічого» під час виконання транзакції.",
    },
    {
      q: "Яка складова ПІД-регулятора відповідає за усунення усталеної (статичної) похибки регулювання?",
      opts: ["Пропорційна (P)", "Інтегральна (I)", "Диференціальна (D)", "Релейна"],
      correctIdx: 1,
      exp: "Інтегральна ланка накопичує похибку в часі до повного вирівнювання виходу із заданою уставкою.",
    },
    {
      q: "Який рівень автоматизованих тестів має складати основу піраміди тестування ПЗ?",
      opts: ["Ручні UI-тести", "Модульні тести (Unit Tests)", "Наскрізні E2E-тести", "Навантажувальні тести"],
      correctIdx: 1,
      exp: "Unit-тести виконуються найшвидше та локалізують дефект на рівні конкретної функції або класу.",
    },
    {
      q: "Який алгоритм сортування забезпечує гарантовану часову складність O(n log n) у найгіршому випадку?",
      opts: ["Bubble Sort", "Selection Sort", "Merge Sort (Сортування злиттям)", "BogoSort"],
      correctIdx: 2,
      exp: "Merge Sort рекурсивно ділить масив навпіл і зливає відсортовані частини за O(n log n).",
    },
    {
      q: "Скільки робочих IP-адрес для вузлів (хостів) доступно в мережі IPv4 з маскою /24?",
      opts: ["256", "254", "128", "510"],
      correctIdx: 1,
      exp: "Із 256 адрес дві зарезервовані: адреса мережі та широкомовна адреса (broadcast), тому 256 − 2 = 254.",
    },
    {
      q: "Який оператор SQL фільтрує згруповані рядки за результатом агрегатної функції COUNT() або SUM()?",
      opts: ["WHERE", "ORDER BY", "HAVING", "LIMIT"],
      correctIdx: 2,
      exp: "Оператор HAVING застосовується після GROUP BY для фільтрації агрегованих значень.",
    },
    {
      q: "Яка вимога визначає перебування реляційної таблиці у третій нормальній формі (3NF)?",
      opts: ["Відсутність транзитивних залежностей неключових атрибутів від первинного ключа", "Відсутність первинного ключа", "Зберігання JSON у всіх колонках", "Дублювання зовнішніх ключів"],
      correctIdx: 0,
      exp: "У 3NF кожен неключовий атрибут залежить безпосередньо й виключно від первинного ключа.",
    },
  ];

  /**
   * Deterministic mock questions generator for development and testing without paid API credentials.
   */
  public static generateMockQuizQuestions(topic: string, count: number): QuizQuestion[] {
    const questions: QuizQuestion[] = [];
    for (let i = 0; i < count; i++) {
      const seed = this.SUBSTANTIVE_MOCK_BANK[i % this.SUBSTANTIVE_MOCK_BANK.length];
      questions.push({
        id: i + 1,
        question: seed.q,
        options: [...seed.opts],
        correctOptionIndex: seed.correctIdx,
        explanation: `${seed.exp} (${topic})`,
      });
    }
    return questions;
  }

  /**
   * Deterministic mock flashcards generator for development and testing.
   */
  public static generateMockFlashcards(topic: string, count: number): Flashcard[] {
    const cards: Flashcard[] = [];
    for (let i = 1; i <= count; i++) {
      cards.push({
        id: i,
        front: `Термін #${i}: Ключове поняття з теми "${topic}"`,
        back: `Визначення #${i}: Стислий теоретичний опис сутності та практичного застосування в навчальному курсі ВНТУ.`,
        topic,
      });
    }
    return cards;
  }

  private static sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * TASK-S2-01: Generates tests strictly from real lecturer materials (lectures, slides)
   * with Zod schema validation, hallucination protection (sourceQuote), and 1-attempt retry.
   * Leverages AiCacheRepository (TASK-S2-06) and UserUsageRepository (TASK-S2-08).
   */
  public static async generateLectureQuizQuestions(params: {
    courseId: string;
    topic?: string;
    count?: number;
    userIdentifier?: string;
  }): Promise<{
    questions: LectureQuizQuestion[];
    fromCache: boolean;
    courseId: string;
    topic: string;
    quizId: string;
  }> {
    const { courseId, userIdentifier = "anonymous" } = params;
    if (!courseId || !courseId.trim()) {
      throw new AiServiceError("Ідентифікатор дисципліни 'courseId' є обов'язковим", 400);
    }

    const cleanCourseId = courseId.trim();
    const effectiveTopic = (params.topic && params.topic.trim()) || "Матеріали лекцій дисципліни";
    const validatedCount = Math.max(1, Math.min(50, Math.floor(params.count || 5)));
    const config = this.getAiConfig();

    // 1. TASK-Q-04: Fetch unified lecture & presentation context via JetIQ adapter + KnowledgeBase
    const contextBundle = await JetIqMaterialSyncService.buildAiLectureContext({
      disciplineId: cleanCourseId,
      topic: params.topic,
      maxChars: 12000,
    });
    const lectureContext = contextBundle.contextText;

    // 2. Check AI Cache (TASK-S2-06) — keyed by contentVersionHash so new JetIQ materials auto-refresh cache
    const cachePayload = JSON.stringify({
      courseId: cleanCourseId,
      topic: effectiveTopic,
      count: validatedCount,
      contentVersionHash: contextBundle.contentVersionHash,
      model: config.model,
    });
    const promptHash = AiCacheRepository.generateHash("lecture_quiz", 1, cachePayload);
    const cachedResponse = await AiCacheRepository.get(promptHash);

    if (cachedResponse) {
      const validation = validateLectureQuizJson(cachedResponse);
      if (validation.success && validation.data) {
        return {
          questions: validation.data,
          fromCache: true,
          courseId: cleanCourseId,
          topic: effectiveTopic,
          quizId: `cached_${promptHash.substring(0, 12)}`,
        };
      }
    }

    // 3. Check and record user quota (TASK-S2-08)
    const quotaResult = await UserUsageRepository.recordUsage(userIdentifier);
    if (!quotaResult.allowed) {
      throw new AiRateLimitError(quotaResult.errorMessage);
    }

    const quizId = `quiz_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    // 4. Handle mock mode or placeholder API key
    if (config.isMockMode || (!config.apiKey || config.apiKey === "your_ai_api_key_placeholder")) {
      if (config.isMockMode) {
        const mockQuestions = this.generateMockLectureQuizQuestions(
          cleanCourseId,
          effectiveTopic,
          validatedCount,
          lectureContext
        );
        await AiCacheRepository.set(promptHash, "lecture_quiz", 1, JSON.stringify(mockQuestions));
        await QuizRepository.saveCourseQuiz(quizId, cleanCourseId, effectiveTopic, mockQuestions);
        return {
          questions: mockQuestions,
          fromCache: false,
          courseId: cleanCourseId,
          topic: effectiveTopic,
          quizId,
        };
      }
      throw new AiConfigError(
        "AI_API_KEY не налаштовано або містить плейсхолдер. Задайте дійсний API ключ у файлі .env або увімкніть AI_MOCK_MODE=true для локального тестування."
      );
    }

    // 5. Build prompt for Qwen AI with real lecture materials and anti-hallucination mandate
    const systemPrompt = [
      "Ти — досвідчений викладач ВНТУ та екзаменатор.",
      `Твоє завдання: згенерувати рівно ${validatedCount} тестових питань за матеріалами лекцій та слайдів викладача.`,
      "КРИТИЧНО ВАЖЛИВІ ПРАВИЛА:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-масивом без будь-яких пояснень чи Markdown огорож поза JSON.",
      "2. Кожен елемент масиву має суворо відповідати структурі:",
      '   { "id": number, "question": string, "options": string[4], "correctOptionIndex": number (0-3), "explanation": string, "sourceQuote": string, "topic": string }',
      "3. ЗАХИСТ ВІД ГАЛЮЦИНАЦІЙ: поле 'sourceQuote' ПОВИННО містити точну цитату або фрагмент з наданих навчальних матеріалів, що прямо підтверджує правильність відповіді.",
      "4. Рівно 4 варіанти відповідей у кожному питанні, рівно один правильний варіант.",
      "5. Мова запитань, варіантів та пояснень: українська.",
    ].join("\n");

    const userPrompt = [
      `Дисципліна: "${cleanCourseId}". Тема: "${effectiveTopic}".`,
      `Кількість питань: ${validatedCount}.`,
      "НАВЧАЛЬНИЙ КОНТЕКСТ З ЛЕКЦІЙ ТА СЛАЙДІВ КАФЕДРИ ВНТУ:",
      lectureContext.length > 0
        ? lectureContext
        : `Лекція присвячена основам курсу "${cleanCourseId}" за навчальною програмою ВНТУ.`,
      "Згенеруй JSON-масив тестових питань строго за наведеним контекстом:",
    ].join("\n\n");

    let rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      config
    );

    let validation = validateLectureQuizJson(rawResponse);

    // TASK-S2-01: Automatic 1-attempt retry on invalid JSON/schema error
    if (!validation.success) {
      console.warn(`[AiService] Lecture quiz validation failed (${validation.error}). Executing retry attempt 1...`);
      const retryUserPrompt = `${userPrompt}\n\nУВАГА: попередня відповідь була невалідною: ${validation.error}. Надай ТІЛЬКИ коректний JSON-масив із полями: id, question, options (рівно 4), correctOptionIndex, explanation, sourceQuote, topic.`;
      rawResponse = await this.sendChatCompletion(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: retryUserPrompt },
        ],
        config
      );
      validation = validateLectureQuizJson(rawResponse);
    }

    if (!validation.success || !validation.data) {
      throw new AiServiceError(
        `Не вдалося згенерувати валідний тест за лекціями після повторної спроби: ${validation.error}`,
        502
      );
    }

    const validQuestions = validation.data;

    // Cache the validated result
    await AiCacheRepository.set(promptHash, "lecture_quiz", 1, JSON.stringify(validQuestions));

    // Persist to MariaDB (TASK-S2-01)
    await QuizRepository.saveCourseQuiz(quizId, cleanCourseId, effectiveTopic, validQuestions);

    return {
      questions: validQuestions,
      fromCache: false,
      courseId: cleanCourseId,
      topic: effectiveTopic,
      quizId,
    };
  }

  /**
   * Deterministic mock lecture questions generator for tests and offline development.
   */
  public static generateMockLectureQuizQuestions(
    courseId: string,
    topic: string,
    count: number,
    contextSnippet: string
  ): LectureQuizQuestion[] {
    const questions: LectureQuizQuestion[] = [];
    const cleanSource = contextSnippet
      ? contextSnippet.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 20)?.slice(0, 110) || `Курс ${courseId}`
      : `Курс ${courseId}`;

    // Extract direct definitions from contextSnippet first if present
    const defLines = (contextSnippet || "")
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*▪\d.)\s]+/, "").trim())
      .map((l) => l.match(/^([A-Za-zА-Яа-яІіЇїЄєҐґ0-9/()\-+ ]{3,48})\s*(?:—|–|:|\s-\s)\s*(.{20,200})$/))
      .filter((m): m is RegExpMatchArray => Boolean(m));

    for (let i = 0; i < defLines.length && questions.length < count; i++) {
      const term = defLines[i][1].trim();
      const def = defLines[i][2].trim();
      const seed = this.SUBSTANTIVE_MOCK_BANK[i % this.SUBSTANTIVE_MOCK_BANK.length];
      questions.push({
        id: questions.length + 1,
        question: `Яке визначення правильно розкриває сутність поняття «${term}»?`,
        options: [def, seed.opts[1], seed.opts[2], seed.opts[3]],
        correctOptionIndex: 0,
        explanation: `«${term}» — ${def}`,
        sourceQuote: `${term}: ${def.slice(0, 95)}`,
        topic,
      });
    }

    for (let i = 0; questions.length < count; i++) {
      const seed = this.SUBSTANTIVE_MOCK_BANK[i % this.SUBSTANTIVE_MOCK_BANK.length];
      questions.push({
        id: questions.length + 1,
        question: seed.q,
        options: [...seed.opts],
        correctOptionIndex: seed.correctIdx,
        explanation: seed.exp,
        sourceQuote: cleanSource,
        topic,
      });
    }

    return questions;
  }


  /**
   * TASK-S2-04: Auto-generates structured academic lab report draft (aim, execution, conclusion)
   * with [ВСТАВТЕ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА] placeholders, without hallucinating fake numbers.
   */
  public static async generateLabReportDraft(params: LabReportDraftParams): Promise<LabReportDraft> {
    const { discipline, labNumber, theme, userIdentifier = "anonymous" } = params;
    if (!discipline || !discipline.trim()) {
      throw new AiServiceError("Назва дисципліни є обов'язковою", 400);
    }
    if (!theme || !theme.trim()) {
      throw new AiServiceError("Тема лабораторної роботи є обов'язковою", 400);
    }

    const cleanDiscipline = discipline.trim();
    const cleanTheme = theme.trim();
    const labNum = Math.max(1, Math.floor(labNumber) || 1);
    const config = this.getAiConfig();

    // 1. Check AI Cache
    const cachePayload = JSON.stringify({
      discipline: cleanDiscipline,
      labNum,
      theme: cleanTheme,
      notes: params.notes || "",
      model: config.model,
    });
    const promptHash = AiCacheRepository.generateHash("report_draft", 1, cachePayload);
    const cachedResponse = await AiCacheRepository.get(promptHash);

    if (cachedResponse) {
      try {
        const parsed = JSON.parse(cachedResponse) as LabReportDraft;
        parsed.fromCache = true;
        return parsed;
      } catch {
        console.warn("[AiService] Cached draft parsing failed, regenerating...");
      }
    }

    // 2. Check and record user quota (TASK-S2-08)
    const quotaResult = await UserUsageRepository.recordUsage(userIdentifier);
    if (!quotaResult.allowed) {
      throw new AiRateLimitError(quotaResult.errorMessage);
    }

    // 3. Mock mode fallback
    if (config.isMockMode || (!config.apiKey || config.apiKey === "your_ai_api_key_placeholder")) {
      const mockDraft = this.generateMockLabReportDraft(params);
      await AiCacheRepository.set(promptHash, "report_draft", 1, JSON.stringify(mockDraft));
      return { ...mockDraft, fromCache: false };
    }

    // 4. Prompt Qwen AI with strict VNTU standards
    const systemPrompt = [
      "Ти — академічний керівник та викладач Вінницького національного технічного університету (ВНТУ).",
      "Твоє завдання: скласти детальний, структурований проект звіту до лабораторної роботи відповідно до вимог ВНТУ.",
      "КРИТИЧНІ ПРАВИЛА:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-об'єктом наступної структури:",
      '   { "goal": string, "reportContent": string, "conclusion": string }',
      "2. У полі 'goal': сформулюй чітку академічну мету роботи (2-3 речення).",
      "3. У полі 'reportContent': розбий виконання на пункти (Завдання 1, Завдання 2...).",
      "   ЗАБОРОНЕНО вигадувати заміри або специфічні числові дані студента! Якщо потрібен скріншот або персональний результат, став позначку: [ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА].",
      "4. У полі 'conclusion': сформулюй академічний висновок (3-4 речення), який підсумовує досягнення мети та практичні навички.",
      "5. Мова: українська.",
    ].join("\n");

    const userPrompt = [
      `Дисципліна: "${cleanDiscipline}".`,
      `Лабораторна робота №${labNum}.`,
      `Тема: "${cleanTheme}".`,
      params.goal ? `Початкова мета від студента: "${params.goal}"` : "",
      params.notes ? `Тези та коментарі студента про хід роботи: "${params.notes}"` : "",
      "Сформуй професійний проект звіту у форматі JSON:",
    ].filter(Boolean).join("\n\n");

    const rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      config
    );

    let parsedResult: any;
    try {
      const jsonStr = this.extractJsonString(rawResponse);
      parsedResult = JSON.parse(jsonStr);
    } catch {
      // 1-attempt retry on invalid JSON
      const retryResponse = await this.sendChatCompletion(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt + "\n\nУВАГА: поверни ТІЛЬКИ коректний JSON-об'єкт із ключами goal, reportContent, conclusion без зайвих слів." },
        ],
        config
      );
      const jsonStr = this.extractJsonString(retryResponse);
      parsedResult = JSON.parse(jsonStr);
    }

    const draft: LabReportDraft = {
      discipline: cleanDiscipline,
      labNumber: labNum,
      theme: cleanTheme,
      goal: typeof parsedResult.goal === "string" ? parsedResult.goal.trim() : `Дослідити та практично засвоїти принципи за темою "${cleanTheme}".`,
      reportContent: typeof parsedResult.reportContent === "string" ? parsedResult.reportContent.trim() : "Завдання 1.\nОзнайомлення з теоретичним матеріалом.\n[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]",
      conclusion: typeof parsedResult.conclusion === "string" ? parsedResult.conclusion.trim() : `Під час виконання лабораторної роботи №${labNum} було успішно досягнуто поставленої мети за дисципліною "${cleanDiscipline}".`,
      fromCache: false,
    };

    await AiCacheRepository.set(promptHash, "report_draft", 1, JSON.stringify(draft));
    return draft;
  }

  /**
   * Deterministic mock lab report draft generator for testing and offline development.
   */
  public static generateMockLabReportDraft(params: LabReportDraftParams): LabReportDraft {
    const { discipline, labNumber, theme } = params;
    return {
      discipline,
      labNumber,
      theme,
      goal: params.goal || `Отримати практичні навички та засвоїти теоретичні засади за темою "${theme}" в рамках дисципліни "${discipline}".`,
      reportContent: [
        "Завдання 1. Аналіз теоретичних відомостей та підготовка робочого середовища",
        `Вивчено нормативні методичні матеріали та програмний стек відповідно до вимог лабораторної роботи №${labNumber}.`,
        "[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]",
        "",
        "Завдання 2. Реалізація функціонального модуля за варіантом",
        "Розроблено програмний код для обробки вхідних параметрів. Виконано налагодження та компіляцію програми.",
        "Рисунок 1 – Результат виконання розробленої програми",
        "[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]",
        "",
        "Завдання 3. Тестування та верифікація результатів",
        "Проведено серію перевірочних запусків для граничних значень. Результати відповідають очікуваним показникам.",
      ].join("\n"),
      conclusion: [
        `Виконуючи лабораторну роботу №${labNumber} з дисципліни "${discipline}", було детально досліджено тему "${theme}".`,
        "Було успішно реалізовано поставлені практичні завдання, проведено тестування та зафіксовано результати виконання.",
        "Поставлену мету роботи досягнуто в повному обсязі.",
      ].join(" "),
      fromCache: false,
    };
  }

  /**
   * Returns current AI service operational status & quota details.
   */
  /**
   * Retrieves or generates flashcards for a specific course or topic,
   * taking into account course lectures and presentations when available.
   * Leverages AiCacheRepository (TASK-S2-06) and UserUsageRepository (TASK-S2-08).
   */
  public static async getOrGenerateCourseFlashcards(params: {
    courseId: string;
    topic?: string;
    count?: number;
    userIdentifier?: string;
  }): Promise<{
    cards: Flashcard[];
    courseId: string;
    courseTitle: string;
    topic: string;
    fromCache: boolean;
  }> {
    const { courseId, userIdentifier = "anonymous" } = params;
    const cleanCourseId = (courseId || "default_course").trim();
    const validatedCount = Math.max(1, Math.min(30, Math.floor(params.count || 5)));

    // 1. Resolve course title from MariaDB or fallback
    let courseTitle = cleanCourseId;
    try {
      const courseRecord = await JetiqRepository.getCourseById(cleanCourseId);
      if (courseRecord && courseRecord.title) {
        courseTitle = courseRecord.title;
      }
    } catch {
      // MariaDB fallback
    }

    const effectiveTopic = (params.topic && params.topic.trim()) || courseTitle || "Основи дисципліни";
    const config = this.getAiConfig();

    // 2. Fetch real lecture context if course exists in KnowledgeBase
    let lectureContext = "";
    try {
      lectureContext = await KnowledgeBaseRepository.getAiContextForCourse(cleanCourseId);
    } catch {
      // Fallback
    }

    // 3. Check AI Cache (TASK-S2-06)
    const cacheKeyPayload = JSON.stringify({
      courseId: cleanCourseId,
      topic: effectiveTopic,
      count: validatedCount,
      hasContext: lectureContext.length > 0,
      model: config.model,
    });
    const promptHash = AiCacheRepository.generateHash("course_flashcards", 1, cacheKeyPayload);
    const cachedResponse = await AiCacheRepository.get(promptHash);

    if (cachedResponse) {
      try {
        const cards = this.parseAndValidateFlashcards(cachedResponse, effectiveTopic, validatedCount);
        return {
          cards,
          courseId: cleanCourseId,
          courseTitle,
          topic: effectiveTopic,
          fromCache: true,
        };
      } catch {
        console.warn("[AiService] Failed to parse cached course flashcards, regenerating...");
      }
    }

    // 4. Check user quota (TASK-S2-08)
    const quotaResult = await UserUsageRepository.recordUsage(userIdentifier);
    if (!quotaResult.allowed) {
      throw new AiRateLimitError(quotaResult.errorMessage);
    }

    // 5. Handle mock mode or placeholder API key
    if (config.isMockMode || (!config.apiKey || config.apiKey === "your_ai_api_key_placeholder")) {
      if (config.isMockMode) {
        const mockCards = this.generateMockFlashcards(effectiveTopic, validatedCount);
        await AiCacheRepository.set(promptHash, "course_flashcards", 1, JSON.stringify(mockCards));
        return {
          cards: mockCards,
          courseId: cleanCourseId,
          courseTitle,
          topic: effectiveTopic,
          fromCache: false,
        };
      }
      throw new AiConfigError(
        "AI_API_KEY не налаштовано або містить плейсхолдер. Задайте дійсний API ключ у файлі .env або увімкніть AI_MOCK_MODE=true для локального тестування."
      );
    }

    // 6. Prompt AI with lecture context if available
    const systemPrompt = [
      "Ти — академічний асистент та викладач ВНТУ.",
      `Твоє завдання: створити рівно ${validatedCount} навчальних флеш-карток для повторення та підготовки до іспиту/колоквіуму за матеріалами курсу "${courseTitle}".`,
      lectureContext ? `\nМатеріали курсу:\n${lectureContext.substring(0, 3000)}\n` : "",
      "Правила:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-масивом без будь-яких зайвих слів.",
      "2. Кожен елемент масиву має структуру:",
      '   { "id": number, "front": string, "back": string, "topic": string }',
      "3. Поле 'front' — ключове поняття, термін, формула або чітке запитання.",
      "4. Поле 'back' — точне, стисле формулювання відповіді чи визначення суті.",
      "5. Мова: українська.",
    ].join("\n");

    const userPrompt = `Курс: "${courseTitle}". Тема: "${effectiveTopic}". Згенеруй ${validatedCount} флеш-карток у форматі JSON.`;

    const rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      config
    );

    const cards = this.parseAndValidateFlashcards(rawResponse, effectiveTopic, validatedCount);
    await AiCacheRepository.set(promptHash, "course_flashcards", 1, JSON.stringify(cards));

    return {
      cards,
      courseId: cleanCourseId,
      courseTitle,
      topic: effectiveTopic,
      fromCache: false,
    };
  }

  public static async getServiceStatus(userIdentifier: string = "anonymous") {
    const config = this.getAiConfig();
    const quota = await UserUsageRepository.checkQuota(userIdentifier);
    const configured = Boolean(config.apiKey && !config.apiKey.includes("placeholder"));
    return {
      status: "operational",
      provider: config.provider,
      model: config.model,
      configured,
      isMockMode: config.isMockMode || !configured,
      quota: {
        dailyLimit: quota.limit,
        used: quota.currentCount,
        remaining: quota.remainingCount,
        resetsAt: quota.resetsAt,
      },
      cachedTTLHours: AiCacheRepository.DEFAULT_TTL_HOURS,
    };
  }

  /**
   * Sends a structured JSON completion request when AI is configured and returns the extracted JSON string.
   * Returns null if AI is in mock mode or unconfigured, allowing fast deterministic fallback.
   */
  public static async generateRawStructuredJson(params: {
    systemPrompt: string;
    userPrompt: string;
  }): Promise<string | null> {
    const config = this.getAiConfig();
    if (config.isMockMode || !config.apiKey || config.apiKey.includes("placeholder")) {
      return null;
    }

    const rawResponse = await this.sendChatCompletion(
      [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
      config
    );

    return this.extractJsonString(rawResponse);
  }

  /**
   * Generates real multiple-choice quiz questions grounded in teacher materials using AI when configured.
   * Returns null if AI is unconfigured/mock or fails validation, letting callers use local NLP synthesis.
   */
  public static async generateMaterialGroundedQuiz(params: {
    disciplineTitle: string;
    count: number;
    weakTopics?: string[];
    materialsDigest: string;
    userIdentifier?: string;
  }): Promise<LectureQuizQuestion[] | null> {
    const config = this.getAiConfig();
    if (config.isMockMode || !config.apiKey || config.apiKey.includes("placeholder")) {
      return null;
    }

    const quotaResult = await UserUsageRepository.recordUsage(params.userIdentifier || "anonymous");
    if (!quotaResult.allowed) {
      return null;
    }

    const validatedCount = Math.max(10, Math.min(25, Math.floor(params.count) || 10));
    const systemPrompt = [
      "Ти — досвідчений викладач ВНТУ та автор інтерактивних екзаменаційних тестів.",
      `Згенеруй рівно ${validatedCount} змістовних предметних тестових питань з вибором однієї правильної відповіді безпосередньо по суті теорії, формул, алгоритмів, протоколів і правил із наданих лекцій/презентацій.`,
      "СУВОРІ ПРАВИЛА:",
      "1. Відповідай ВИКЛЮЧНО валідним JSON-масивом без Markdown-огорож.",
      '2. Кожен елемент: { "id": number, "question": string, "options": string[4], "correctOptionIndex": number (0..3), "explanation": string, "sourceQuote": string, "topic": string }.',
      "3. КАТЕГОРИЧНО ЗАБОРОНЕНО ставити мета-питання на кшталт «Що було розглянуто в цій лекції?», «Яка тема згадується на слайдах?», «Згідно з цим матеріалом...». Запитуй САМІ знання предмету!",
      "4. Рівномірно розподіляй правильні відповіді між індексами 0, 1, 2 та 3 (НЕ став завжди 0!).",
      "5. Усі 4 варіанти мають бути реалістичними та академічно правдоподібними. Мова: українська.",
    ].join("\n");

    const weakNote =
      params.weakTopics && params.weakTopics.length > 0
        ? `Особливий акцент на слабкі теми студента: ${params.weakTopics.join(", ")}.`
        : "";

    const userPrompt = [
      `Дисципліна: «${params.disciplineTitle}».`,
      weakNote,
      `Кількість питань: ${validatedCount}.`,
      "МАТЕРІАЛИ ВИКЛАДАЧІВ:",
      params.materialsDigest.slice(0, 5500),
    ]
      .filter(Boolean)
      .join("\n\n");

    try {
      const rawResponse = await this.sendChatCompletion(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        config
      );
      const validation = validateLectureQuizJson(rawResponse);
      if (validation.success && validation.data && validation.data.length > 0) {
        return validation.data;
      }
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[AiService] Material-grounded AI quiz fallback: ${msg}`);
      return null;
    }
  }

}

export const generateLabReportDraft = AiService.generateLabReportDraft.bind(AiService);


export const generateLectureQuizQuestions = AiService.generateLectureQuizQuestions.bind(AiService);


export const generateQuizQuestions = AiService.generateQuizQuestions.bind(AiService);
export const generateFlashcards = AiService.generateFlashcards.bind(AiService);
export const getOrGenerateCourseFlashcards = AiService.getOrGenerateCourseFlashcards.bind(AiService);
