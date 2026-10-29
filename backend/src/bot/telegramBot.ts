import { Bot, InlineKeyboard, InputFile } from "grammy";
import { AiService } from "../services/aiService";
import { buildLabReportDocxBuffer } from "../services/docxService";
import { JetiqRepository } from "../repositories/jetiqRepository";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";

let botInstance: Bot | null = null;
let isBotRunning = false;

// In-memory session state for interactive flows (e.g. multi-step quiz or card browsing)
interface UserQuizSession {
  topic: string;
  questions: Array<{
    question: string;
    options: string[];
    correctOptionIndex: number;
    explanation: string;
  }>;
  currentIndex: number;
  score: number;
}

const quizSessions = new Map<number, UserQuizSession>();

export const getTelegramBot = (): Bot | null => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || token.trim() === "" || token.includes("placeholder")) {
    return null;
  }

  if (!botInstance) {
    botInstance = new Bot(token);
    setupBotHandlers(botInstance);
  }

  return botInstance;
};

const setupBotHandlers = (bot: Bot): void => {
  // /start command
  bot.command("start", async (ctx) => {
    const welcomeText =
      `👋 Привіт, ${ctx.from?.first_name || "студенте"}!\n\n` +
      `Я офіційний Telegram-бот **StudyFlow** для студентів ВНТУ 🎓\n\n` +
      `⚡ **Мої ключові можливості:**\n` +
      `1️⃣ **Швидкі звіти до лаб:** генерація файлу **.docx** за стандартами ВНТУ прямо у цей чат.\n` +
      `2️⃣ **Підготовка до екзаменів:** інтерактивні тести та флеш-картки на базі конспектів викладачів.\n\n` +
      `Оберіть дію на кнопках нижче або скористайтеся командами:\n` +
      `• /report — Згенерувати звіт до лабораторної (DOCX)\n` +
      `• /quiz — Тренувальний тест з варіантами відповідей\n` +
      `• /cards — Флеш-картки для швидкого повторення\n` +
      `• /courses — Переглянути дисципліни та матеріали ВНТУ\n` +
      `• /help — Довідка`;

    const keyboard = new InlineKeyboard()
      .text("📝 Створити звіт (.docx)", "action_report")
      .row()
      .text("🧠 Пройти тест (Quiz)", "action_quiz")
      .text("🗂️ Флеш-картки", "action_cards")
      .row()
      .text("📚 Дисципліни ВНТУ", "action_courses");

    await ctx.reply(welcomeText, { reply_markup: keyboard, parse_mode: "Markdown" });
  });

  // /help command
  bot.command("help", async (ctx) => {
    const helpText =
      `ℹ️ **Команди бота StudyFlow:**\n\n` +
      `• \`/report\` — Створити готовий лабораторний звіт у форматі **DOCX** за 1 клік.\n` +
      `• \`/quiz [тема]\` — Розпочати тест (наприклад: \`/quiz Бази даних\`).\n` +
      `• \`/cards [тема]\` — Відкрити навчальні флеш-картки (наприклад: \`/cards Алгоритми\`).\n` +
      `• \`/courses\` — Список збережених предметів і лаб із бази JetIQ.\n\n` +
      `📌 *Примітка:* Бот фокусується суто на двох пріоритетах (звіти DOCX та підготовка до тестів). Розклад пар та інші додаткові сервіси перебувають у беклозі розробки.`;

    await ctx.reply(helpText, { parse_mode: "Markdown" });
  });

  // /report command & callback
  const handleReportGeneration = async (ctx: any, labNumber: number = 1, discipline: string = "Технології розробки ПЗ") => {
    await ctx.reply("⏳ Формую лабораторний звіт за стандартами ВНТУ... Зачекайте кілька секунд.");

    try {
      const studentName = ctx.from?.first_name ? `${ctx.from.first_name} ${ctx.from.last_name || ""}`.trim() : "Студент ВНТУ";
      const buffer = await buildLabReportDocxBuffer({
        discipline,
        labNumber,
        theme: `Дослідження та практичне застосування технологій курсу "${discipline}"`,
        goal: `Ознайомлення з базовими принципами та виконання практичних завдань лабораторної роботи №${labNumber}.`,
        studentName,
        groupName: "1КН-22б",
        teacherName: "Викладач кафедри ВНТУ",
        reportContent:
          "1. Теоретичні відомості:\nОгляд архітектури, принципів та методів розв'язання поставленої задачі.\n\n" +
          "2. Практична реалізація:\nРозроблено та протестовано програмний модуль. Отримано контрольні результати.\n\n" +
          "3. Результати тестування:\nУсі тестові сценарії виконані успішно, результати відповідають вимогам технічного завдання.",
        conclusion:
          `У ході виконання лабораторної роботи №${labNumber} було успішно досягнуто поставленої мети, ` +
          `закріплено практичні навички та сформовано звіт згідно з вимогами оформлення студентських робіт ВНТУ.`,
      });

      const filename = `Звіт_Лаб${labNumber}_${discipline.replace(/\s+/g, "_")}.docx`;

      await ctx.replyWithDocument(new InputFile(buffer, filename), {
        caption: `✅ **Ваш звіт до лабораторної роботи №${labNumber} готовий!**\n\n📄 Дисципліна: *${discipline}*\n👤 Студент: *${studentName}*\n\nФормат: **Microsoft Word (.docx)** за стандартом ВНТУ.`,
        parse_mode: "Markdown",
      });
    } catch (error: any) {
      console.error("[Telegram Bot Report Error]", error);
      await ctx.reply(`❌ Помилка генерації звіту: ${error.message || "Невідома помилка"}`);
    }
  };

  bot.command("report", async (ctx) => {
    await handleReportGeneration(ctx, 1);
  });

  bot.callbackQuery("action_report", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleReportGeneration(ctx, 1);
  });

  // /courses command & callback
  const handleCourses = async (ctx: any) => {
    try {
      const courses = await JetiqRepository.listCourses();
      if (courses.length === 0) {
        await ctx.reply("📚 У базі поки немає збережених курсів. Вони автоматично підтягуються з JetIQ.");
        return;
      }

      let text = "📚 **Навчальні дисципліни (MariaDB / JetIQ):**\n\n";
      const keyboard = new InlineKeyboard();

      courses.slice(0, 5).forEach((c, index) => {
        text += `${index + 1}. **${c.title}** (Семестр ${c.semester || 1})\n   Викладач: ${c.teacher_name || "Кафедра ВНТУ"}\n\n`;
        keyboard.text(`Тест: ${c.title.substring(0, 18)}...`, `quiz_course_${c.id}`).row();
      });

      await ctx.reply(text, { reply_markup: keyboard, parse_mode: "Markdown" });
    } catch (err: any) {
      await ctx.reply(`❌ Помилка зчитування курсів: ${err.message}`);
    }
  };

  bot.command("courses", handleCourses);
  bot.callbackQuery("action_courses", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleCourses(ctx);
  });

  // /cards command & callback
  const handleCards = async (ctx: any, customTopic?: string) => {
    const topic = customTopic || "Організація баз даних та реляційні моделі";
    await ctx.reply(`🗂️ Генерую інтелектуальні флеш-картки за темою: *"${topic}"*...`, { parse_mode: "Markdown" });

    try {
      const cards = await AiService.generateFlashcards(topic, 3);
      if (cards.length === 0) {
        await ctx.reply("На жаль, не вдалося сформувати картки. Спробуйте іншу тему.");
        return;
      }

      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        const text = `🎴 **Картка ${i + 1}/${cards.length}**\n\n❓ **Питання:**\n${card.front}\n\n||💡 **Відповідь:**\n${card.back}||`;
        await ctx.reply(text, { parse_mode: "Markdown" });
      }
    } catch (err: any) {
      await ctx.reply(`❌ Помилка генерації карток: ${err.message}`);
    }
  };

  bot.command("cards", async (ctx) => {
    const text = ctx.message?.text?.replace(/^\/cards\s*/, "").trim();
    await handleCards(ctx, text || undefined);
  });

  bot.callbackQuery("action_cards", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleCards(ctx);
  });

  // /quiz command & interactive quiz engine
  const startQuiz = async (ctx: any, topic: string) => {
    await ctx.reply(`🧠 Формую інтерактивний тест через Qwen AI за темою: *"${topic}"*...`, { parse_mode: "Markdown" });

    try {
      const questions = await AiService.generateQuizQuestions(topic, 3);
      if (questions.length === 0) {
        await ctx.reply("Не вдалося завантажити питання. Спробуйте пізніше.");
        return;
      }

      const userId = ctx.from?.id;
      if (userId) {
        quizSessions.set(userId, {
          topic,
          questions,
          currentIndex: 0,
          score: 0,
        });
      }

      await sendNextQuizQuestion(ctx, userId);
    } catch (err: any) {
      await ctx.reply(`❌ Помилка запуску тесту: ${err.message}`);
    }
  };

  const sendNextQuizQuestion = async (ctx: any, userId: number) => {
    const session = quizSessions.get(userId);
    if (!session) return;

    if (session.currentIndex >= session.questions.length) {
      // Quiz finished
      const total = session.questions.length;
      const score = session.score;
      const percent = Math.round((score / total) * 100);

      let feedback = "👍 Непоганий результат!";
      if (percent >= 90) feedback = "🏆 Відмінно! Ви повністю готові до колоквіуму!";
      else if (percent < 50) feedback = "⚠️ Рекомендуємо повторити конспект лекцій перед контролем.";

      await ctx.reply(
        `🏁 **Тестування завершено!**\n\n` +
        `📊 Ваш результат: **${score} з ${total}** (${percent}%)\n` +
        `${feedback}\n\n` +
        `Бажаєте пройти ще раз або обрати іншу тему? /quiz або /cards`,
        { parse_mode: "Markdown" }
      );
      quizSessions.delete(userId);
      return;
    }

    const q = session.questions[session.currentIndex];
    const qText = `❓ **Питання ${session.currentIndex + 1}/${session.questions.length}:**\n\n${q.question}`;

    const keyboard = new InlineKeyboard();
    q.options.forEach((opt, idx) => {
      keyboard.text(opt, `ans_${session.currentIndex}_${idx}`).row();
    });

    await ctx.reply(qText, { reply_markup: keyboard, parse_mode: "Markdown" });
  };

  bot.command("quiz", async (ctx) => {
    const text = ctx.message?.text?.replace(/^\/quiz\s*/, "").trim();
    await startQuiz(ctx, text || "Алгоритми та структури даних");
  });

  bot.callbackQuery("action_quiz", async (ctx) => {
    await ctx.answerCallbackQuery();
    await startQuiz(ctx, "Алгоритми та структури даних");
  });

  bot.callbackQuery(/^quiz_course_(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const courseId = ctx.match[1];
    const course = await JetiqRepository.getCourseById(courseId);
    const topic = course?.title || "Дисципліна ВНТУ";
    await startQuiz(ctx, topic);
  });

  // Handle quiz answer selection
  bot.callbackQuery(/^ans_(\d+)_(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const qIndex = parseInt(ctx.match[1], 10);
    const chosenIndex = parseInt(ctx.match[2], 10);
    const userId = ctx.from.id;

    const session = quizSessions.get(userId);
    if (!session || session.currentIndex !== qIndex) {
      await ctx.reply("Це питання вже неактивне. Розпочніть новий тест командою /quiz.");
      return;
    }

    const currentQ = session.questions[qIndex];
    const isCorrect = chosenIndex === currentQ.correctOptionIndex;

    if (isCorrect) {
      session.score += 1;
      await ctx.reply(
        `✅ **Правильно!**\n💡 *Пояснення:* ${currentQ.explanation}`,
        { parse_mode: "Markdown" }
      );
    } else {
      const correctText = currentQ.options[currentQ.correctOptionIndex] || "Правильна відповідь";
      await ctx.reply(
        `❌ **Неправильно.**\nПравильна відповідь: *${correctText}*\n💡 *Пояснення:* ${currentQ.explanation}`,
        { parse_mode: "Markdown" }
      );
    }

    session.currentIndex += 1;
    await sendNextQuizQuestion(ctx, userId);
  });
};

/**
 * Starts the Telegram Bot long polling in the background.
 */
export const startTelegramBot = async (): Promise<void> => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || token.trim() === "" || token.includes("placeholder")) {
    console.log("[Telegram Bot] TELEGRAM_BOT_TOKEN not provided or placeholder. Bot startup skipped.");
    return;
  }

  if (isBotRunning) {
    return;
  }

  const bot = getTelegramBot();
  if (!bot) return;

  try {
    isBotRunning = true;
    console.log("[Telegram Bot] Starting Telegram Bot long polling...");
    bot.start({
      onStart: (info) => {
        console.log(`[Telegram Bot] Successfully connected as @${info.username}!`);
      },
    }).catch((err) => {
      console.error("[Telegram Bot Polling Error]", err);
      isBotRunning = false;
    });
  } catch (err) {
    console.error("[Telegram Bot Startup Failed]", err);
    isBotRunning = false;
  }
};

/**
 * Stops the Telegram bot gracefully on server shutdown.
 */
export const stopTelegramBot = async (): Promise<void> => {
  if (botInstance && isBotRunning) {
    console.log("[Telegram Bot] Stopping bot...");
    await botInstance.stop();
    isBotRunning = false;
    console.log("[Telegram Bot] Bot stopped.");
  }
};
