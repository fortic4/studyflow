import { Bot, InlineKeyboard, Keyboard, InputFile } from "grammy";
import { AiService } from "../services/aiService";
import { buildLabReportDocxBuffer } from "../services/docxService";
import { JetiqRepository } from "../repositories/jetiqRepository";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";
import { QuestionFeedbackRepository } from "../repositories/questionFeedbackRepository";
import { JetiqScraper } from "../services/jetiqScraper";
import { AnkiService } from "../services/ankiService";

let botInstance: Bot | null = null;
let isBotRunning = false;

// In-memory session state for interactive quiz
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
  messageId?: number;
  isAnswered?: boolean;
}

// In-memory session state for interactive flashcard deck carousel
interface UserCardSession {
  topic: string;
  cards: Array<{
    front: string;
    back: string;
  }>;
  currentIndex: number;
  isFlipped: boolean;
  messageId?: number;
  knownCount?: number;
  unknownCount?: number;
}

const quizSessions = new Map<number, UserQuizSession>();
const cardSessions = new Map<number, UserCardSession>();

/**
 * Returns a persistent bottom reply keyboard for one-click access.
 */
export const getMainReplyKeyboard = (): Keyboard => {
  return new Keyboard()
    .text("📝 Звіт до лаби (.docx)").text("🧠 Тест (Quiz)").row()
    .text("🗂️ Флеш-картки").text("📚 Дисципліни ВНТУ").row()
    .text("🎯 Вибрати тему").text("ℹ️ Допомога")
    .resized()
    .persistent();
};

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
  // Graceful error catcher for Telegram API events
  bot.catch((err) => {
    console.warn("[Telegram Bot Error Caught]", (err.error as any)?.description || err.message);
  });

  // Common subject list for quick interactive selection
  const POPULAR_TOPICS = [
    { title: "🗄️ Бази даних", query: "Організація баз даних та SQL" },
    { title: "💻 ООП (C++ / Java)", query: "Об'єктно-орієнтоване програмування" },
    { title: "🌐 Комп'ютерні мережі", query: "Комп'ютерні мережі та протоколи передачі даних" },
    { title: "⚙️ Операційні системи", query: "Архітектура операційних систем та процеси" },
    { title: "🛡️ Кібербезпека", query: "Основи інформаційної та кібернетичної безпеки" },
    { title: "🤖 Алгоритми та структури", query: "Алгоритми та структури даних" },
  ];

  // Helper to build topics keyboard
  const buildTopicsKeyboard = (actionPrefix: "quiz" | "cards"): InlineKeyboard => {
    const kb = new InlineKeyboard();
    POPULAR_TOPICS.forEach((t, i) => {
      kb.text(t.title, `pick_${actionPrefix}_${i}`);
      if (i % 2 === 1) kb.row();
    });
    return kb;
  };

  // /start command
  bot.command("start", async (ctx) => {
    const welcomeText =
      `👋 Привіт, ${ctx.from?.first_name || "студенте"}!\n\n` +
      `Я офіційний Telegram-бот **StudyFlow** для студентів ВНТУ 🎓\n\n` +
      `⚡ **Мої ключові можливості:**\n` +
      `1️⃣ **Швидкі звіти до лаб:** генерація файлу **.docx** за стандартами ВНТУ прямо у цей чат.\n` +
      `2️⃣ **Підготовка до екзаменів:** інтерактивні тести з **випливаючими поясненнями (Alerts)** та флеш-картки на базі конспектів викладачів.\n\n` +
      `Скористайтеся кнопками меню знизу або швидкими діями нижче:`;

    const inlineKeyboard = new InlineKeyboard()
      .text("📝 Створити звіт (.docx)", "action_report_menu")
      .row()
      .text("🧠 Пройти тест (Quiz)", "action_quiz_menu")
      .text("🗂️ Флеш-картки", "action_cards_menu")
      .row()
      .text("📚 Дисципліни ВНТУ", "action_courses");

    await ctx.reply(welcomeText, {
      reply_markup: inlineKeyboard,
      parse_mode: "Markdown",
    });

    // Also send reply keyboard for convenient one-tap access anytime
    await ctx.reply("💡 Використовуйте зручну навігаційну панель знизу:", {
      reply_markup: getMainReplyKeyboard(),
    });
  });

  // /help command
  bot.command("help", async (ctx) => {
    const helpText =
      `ℹ️ **Команди та можливості StudyFlow Bot:**\n\n` +
      `• 📝 **Звіти до лаб:** натисніть «Створити звіт (.docx)» або введіть \`/report [номер] [предмет]\` — бот сформує титулку та звіт за стандартами ВНТУ.\n` +
      `• 🧠 **Тести з випливаючими відповідями:** \`/quiz [тема]\` — при натисканні відповіді з'явиться спливаюче вікно з поясненням і правильним варіантом.\n` +
      `• 🗂️ **Інтерактивні картки:** \`/cards [тема]\` — переглядайте картки з випливаючими відповідями та перегортанням.\n` +
      `• 📥 **Експорт у Anki (CSV):** \`/anki [тема]\` — отримайте файл CSV із картками для імпорту в додаток Anki.\n` +
      `• 📚 **Дисципліни ВНТУ:** \`/courses\` — курси викладачів із бази JetIQ.\n\n` +
      `📌 *Швидкий доступ:* використовуйте постійне меню внизу чату!`;

    await ctx.reply(helpText, {
      parse_mode: "Markdown",
      reply_markup: getMainReplyKeyboard(),
    });
  });

  // Text message handlers for bottom Reply Keyboard
  bot.hears("📝 Звіт до лаби (.docx)", async (ctx) => {
    await showReportMenu(ctx);
  });

  bot.hears("🧠 Тест (Quiz)", async (ctx) => {
    await showQuizMenu(ctx);
  });

  bot.hears("🗂️ Флеш-картки", async (ctx) => {
    await showCardsMenu(ctx);
  });

  bot.hears("📚 Дисципліни ВНТУ", async (ctx) => {
    await handleCourses(ctx);
  });

  bot.hears("🎯 Вибрати тему", async (ctx) => {
    await showQuizMenu(ctx);
  });

  bot.hears("ℹ️ Допомога", async (ctx) => {
    await ctx.reply(
      `🎓 **StudyFlow ВНТУ — Швидкий помічник у навчанні**\n\n` +
      `Оберіть необхідну дію на панелі або напишіть тему, наприклад:\n` +
      `• \`/quiz Бази даних\`\n` +
      `• \`/cards Комп'ютерні мережі\`\n` +
      `• \`/report 2 Об'єктно-орієнтоване програмування\``,
      { reply_markup: getMainReplyKeyboard() }
    );
  });

  // Report menu with lab number and discipline selection
  const showReportMenu = async (ctx: any) => {
    const kb = new InlineKeyboard()
      .text("Лабораторна №1", "gen_report_1").text("Лабораторна №2", "gen_report_2").row()
      .text("Лабораторна №3", "gen_report_3").text("Лабораторна №4", "gen_report_4").row()
      .text("⚙️ Звіт за власною темою...", "report_custom_hint");

    await ctx.reply("📝 **Оберіть номер лабораторної роботи для генерації звіту (.docx):**", {
      reply_markup: kb,
      parse_mode: "Markdown",
    });
  };

  bot.callbackQuery("action_report_menu", async (ctx) => {
    await ctx.answerCallbackQuery();
    await showReportMenu(ctx);
  });

  bot.callbackQuery("action_report", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleReportGeneration(ctx, 1);
  });

  bot.callbackQuery(/^gen_report_(\d+)$/, async (ctx) => {
    try {
      await ctx.answerCallbackQuery({ text: "Генерую DOCX звіт...", show_alert: false });
    } catch {
      // Callback might expire if server restarted
    }
    const labNum = parseInt(ctx.match[1], 10) || 1;
    await handleReportGeneration(ctx, labNum);
  });

  bot.callbackQuery("report_custom_hint", async (ctx) => {
    await ctx.answerCallbackQuery({
      text: "💡 Напишіть команду: /report [номер_лаби] [назва_предмету]\nНаприклад: /report 2 Бази даних",
      show_alert: true,
    });
  });

  // /report command
  const handleReportGeneration = async (ctx: any, labNumber: number = 1, discipline: string = "Технології розробки ПЗ") => {
    await ctx.reply(`⏳ Формую звіт до **Лабораторної роботи №${labNumber}** (${discipline}) за стандартами ВНТУ...`);

    try {
      const studentName = ctx.from?.first_name ? `${ctx.from.first_name} ${ctx.from.last_name || ""}`.trim() : "Студент ВНТУ";
      const theme = `Дослідження та практичне застосування технологій курсу "${discipline}"`;
      const goal = `Оволодіти практичними навичками розробки та закріпити теоретичні відомості на прикладі виконання лабораторної роботи №${labNumber}.`;

      const buffer = await buildLabReportDocxBuffer({
        discipline,
        labNumber,
        theme,
        variant: 5,
        goal,
        studentName,
        groupName: "1КН-22б",
        faculty: "Факультет інтелектуальних інформаційних технологій та автоматизації",
        department: "Кафедра АІІТ",
        teacherTitle: "к.т.н., доц. кафедри АІІТ",
        teacherName: "Софина О.Ю.",
        reportContent:
          "Завдання 1.\n" +
          "Дослідження та налаштування програмного середовища для виконання завдань лабораторної роботи. " +
          "Створено новий модуль програми та оголошено необхідні структури даних для збереження результатів обчислень (рис. 1).\n\n" +
          "Рисунок 1 – Результат виконання програмного коду\n\n" +
          "Завдання 2.\n" +
          "Реалізація практичної частини індивідуального завдання згідно з варіантом. " +
          "Проведено верифікацію та контрольне тестування розроблених алгоритмів. " +
          "Програма виконалася без помилок і правильно опрацювала всі вхідні тестові дані.",
        conclusion:
          `Виконуючи дану лабораторну роботу №${labNumber}, було практично засвоєно теоретичний матеріал з дисципліни "${discipline}", ` +
          `закріплено навички розробки, налагодження та аналізу результатів. Мету лабораторної роботи досягнуто.`,
      });

      const filename = `Звіт_Лаб${labNumber}_${discipline.replace(/\s+/g, "_")}.docx`;

      await ctx.replyWithDocument(new InputFile(buffer, filename), {
        caption:
          `✅ **Ваш звіт до лабораторної роботи №${labNumber} готовий!**\n\n` +
          `📄 Дисципліна: *${discipline}*\n` +
          `👤 Студент: *${studentName}*\n\n` +
          `Формат: **Microsoft Word (.docx)** (стандарт ВНТУ).`,
        parse_mode: "Markdown",
      });
    } catch (error: any) {
      console.error("[Telegram Bot Report Error]", error);
      await ctx.reply(`❌ Помилка генерації звіту: ${error.message || "Невідома помилка"}`);
    }
  };

  bot.command("report", async (ctx) => {
    const raw = ctx.message?.text?.replace(/^\/report\s*/, "").trim();
    if (!raw) {
      await showReportMenu(ctx);
      return;
    }
    const match = raw.match(/^(\d+)\s*(.*)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      const disc = match[2]?.trim() || "Технології розробки ПЗ";
      await handleReportGeneration(ctx, num, disc);
    } else {
      await handleReportGeneration(ctx, 1, raw);
    }
  });

  // Courses list
  const handleCourses = async (ctx: any) => {
    try {
      const courses = await JetiqRepository.listCourses();
      if (courses.length === 0) {
        await ctx.reply("📚 У базі поки немає збережених курсів. Вони автоматично підтягуються з JetIQ.");
        return;
      }

      let text = "📚 **Навчальні дисципліни (MariaDB / JetIQ):**\nОберіть курс для тестування:\n\n";
      const keyboard = new InlineKeyboard();

      courses.slice(0, 6).forEach((c, index) => {
        text += `${index + 1}. **${c.title}** (Семестр ${c.semester || 1})\n   Викладач: ${c.teacher_name || "Кафедра ВНТУ"}\n\n`;
        keyboard.text(`🧠 Тест: ${c.title.substring(0, 20)}...`, `quiz_course_${c.id}`).row();
      });

      await ctx.reply(text, { reply_markup: keyboard, parse_mode: "Markdown" });
    } catch (err: any) {
      await ctx.reply(`❌ Помилка зчитування курсів: ${err.message}`);
    }
  };

  bot.command("courses", handleCourses);

  // /deadlines command (TASK-S2-03)
  const handleDeadlines = async (ctx: any) => {
    try {
      const labs = await JetiqRepository.listAllLabs();
      const activeDeadlines = labs.filter((l) => Boolean(l.deadline));

      if (activeDeadlines.length === 0) {
        await ctx.reply(
          "📅 **На найближчий час активних дедлайнів не знайдено 📅**\n\nВсі лабораторні роботи виконуються за плановим графіком навчального семестру.",
          { parse_mode: "Markdown", reply_markup: getMainReplyKeyboard() }
        );
        return;
      }

      let text = "📅 **Найближчі дедлайни здачі лабораторних робіт:**\n\n";
      activeDeadlines.slice(0, 5).forEach((d, i) => {
        text += `${i + 1}. **${d.theme || "Лабораторна робота №" + d.lab_number}**\n   Курс: *${d.course_id}*\n   ⏰ Дедлайн: ${d.deadline}\n\n`;
      });

      await ctx.reply(text, { parse_mode: "Markdown", reply_markup: getMainReplyKeyboard() });
    } catch {
      await ctx.reply("📅 **На найближчий час активних дедлайнів не знайдено 📅**", {
        parse_mode: "Markdown",
        reply_markup: getMainReplyKeyboard(),
      });
    }
  };

  bot.command("deadlines", handleDeadlines);
  bot.hears("📅 Дедлайни", handleDeadlines);

  bot.callbackQuery("action_courses", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleCourses(ctx);
  });

  // Quiz menu with topic picker
  const showQuizMenu = async (ctx: any) => {
    const kb = buildTopicsKeyboard("quiz");
    kb.row().text("✍️ Інша тема (ввести команду)", "hint_quiz_cmd");
    await ctx.reply(
      "🧠 **Оберіть дисципліну для інтерактивного тесту:**\n\n" +
      "*(Або введіть \`/quiz [тема]\`, наприклад: \`/quiz Бази даних\`)*",
      { reply_markup: kb, parse_mode: "Markdown" }
    );
  };

  bot.callbackQuery("action_quiz_menu", async (ctx) => {
    await ctx.answerCallbackQuery();
    await showQuizMenu(ctx);
  });

  bot.callbackQuery("hint_quiz_cmd", async (ctx) => {
    await ctx.answerCallbackQuery({
      text: "Введіть команду: /quiz [ваша тема]\nНаприклад: /quiz Мережі та протоколи",
      show_alert: true,
    });
  });

  bot.callbackQuery(/^pick_quiz_(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const idx = parseInt(ctx.match[1], 10);
    const item = POPULAR_TOPICS[idx] || POPULAR_TOPICS[0];
    await startQuiz(ctx, item.query);
  });

  // Cards menu with topic picker
  const showCardsMenu = async (ctx: any) => {
    const kb = buildTopicsKeyboard("cards");
    kb.row().text("✍️ Інша тема (ввести команду)", "hint_cards_cmd");
    await ctx.reply(
      "🗂️ **Оберіть тему для перегляду інтерактивних флеш-карток:**\n\n" +
      "*(Або введіть \`/cards [тема]\`, наприклад: \`/cards Комп'ютерні мережі\`)*",
      { reply_markup: kb, parse_mode: "Markdown" }
    );
  };

  bot.callbackQuery("action_cards_menu", async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCardsMenu(ctx);
  });

  bot.callbackQuery("hint_cards_cmd", async (ctx) => {
    await ctx.answerCallbackQuery({
      text: "Введіть команду: /cards [ваша тема]\nНаприклад: /cards Алгоритми сортування",
      show_alert: true,
    });
  });

  bot.callbackQuery(/^pick_cards_(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const idx = parseInt(ctx.match[1], 10);
    const item = POPULAR_TOPICS[idx] || POPULAR_TOPICS[0];
    await startInteractiveCards(ctx, item.query);
  });

  // --- Interactive Flashcards Carousel Engine ---
  const startInteractiveCards = async (ctx: any, topic: string) => {
    await ctx.reply(`🗂️ Генерую інтерактивні картки через ШІ за темою: *"${topic}"*...`, { parse_mode: "Markdown" });
    try {
      const userIdentifier = ctx.from?.id ? `tg:${ctx.from.id}` : "anonymous";
      const cards = await AiService.generateFlashcards(topic, 4, userIdentifier);
      if (cards.length === 0) {
        await ctx.reply("Не вдалося сформувати картки. Спробуйте іншу тему.");
        return;
      }

      const userId = ctx.from?.id;
      if (userId) {
        cardSessions.set(userId, {
          topic,
          cards: cards.map((c) => ({ front: c.front, back: c.back })),
          currentIndex: 0,
          isFlipped: false,
        });
      }

      await sendCardMessage(ctx, userId);
    } catch (err: any) {
      await ctx.reply(`❌ Помилка завантаження карток: ${err.message}`);
    }
  };

  const sendCardMessage = async (ctx: any, userId: number, editMode: boolean = false) => {
    const session = cardSessions.get(userId);
    if (!session) return;

    const total = session.cards.length;
    const cur = session.cards[session.currentIndex];
    const isFlipped = session.isFlipped;

    let text =
      `🗂️ **Флеш-картка ${session.currentIndex + 1} із ${total}**\n` +
      `📌 Тема: *${session.topic}*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      (isFlipped
        ? `💡 **ВІДПОВІДЬ:**\n\n${cur.back}`
        : `❓ **ПИТАННЯ / ТЕРМІН:**\n\n${cur.front}`) +
      `\n━━━━━━━━━━━━━━━━━━━━`;

    const kb = new InlineKeyboard();
    if (!isFlipped) {
      kb.text("👁️ Випливаюча відповідь (Popup)", "card_popup").row();
      kb.text("🔄 Перевернути картку", "card_flip").row();
    } else {
      kb.text("🔄 Показати термін", "card_flip").row();
    }

    if (session.currentIndex > 0) {
      kb.text("⬅️ Назад", "card_prev");
    }
    if (session.currentIndex < total - 1) {
      kb.text("Вперед ➡️", "card_next");
    }

    kb.row().text("🏁 Завершити", "card_finish").text("📥 Anki (.csv)", "card_export_anki");

    if (editMode) {
      try {
        await ctx.editMessageText(text, { reply_markup: kb, parse_mode: "Markdown" });
      } catch {
        await ctx.reply(text, { reply_markup: kb, parse_mode: "Markdown" });
      }
    } else {
      await ctx.reply(text, { reply_markup: kb, parse_mode: "Markdown" });
    }
  };

  bot.callbackQuery("card_popup", async (ctx) => {
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (!session) {
      await ctx.answerCallbackQuery({ text: "Сесію карток завершено.", show_alert: true }).catch(() => {});
      return;
    }
    const cur = session.cards[session.currentIndex];
    // Show answer as a native popup modal (max 200 chars for Telegram alert)
    const rawCard = `💡 ВІДПОВІДЬ (${session.currentIndex + 1}/${session.cards.length}):\n\n${cur.back}`;
    const cardPopup = rawCard.length > 195 ? rawCard.substring(0, 192) + "..." : rawCard;
    await ctx.answerCallbackQuery({
      text: cardPopup,
      show_alert: true,
    }).catch(() => {});
  });

  
  bot.callbackQuery("card_eval_known", async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Чудово! Відмічено як засвоєно ✅" });
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (session) {
      session.knownCount = (session.knownCount || 0) + 1;
      if (session.currentIndex < session.cards.length - 1) {
        session.currentIndex += 1;
        session.isFlipped = false;
        await sendCardMessage(ctx, userId, true);
      } else {
        await finishCardsSession(ctx, userId);
      }
    }
  });

  bot.callbackQuery("card_eval_unknown", async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Додано на повторення ❌" });
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (session) {
      session.unknownCount = (session.unknownCount || 0) + 1;
      if (session.currentIndex < session.cards.length - 1) {
        session.currentIndex += 1;
        session.isFlipped = false;
        await sendCardMessage(ctx, userId, true);
      } else {
        await finishCardsSession(ctx, userId);
      }
    }
  });

  const finishCardsSession = async (ctx: any, userId: number) => {
    const session = cardSessions.get(userId);
    const total = session?.cards.length || 0;
    const known = session?.knownCount || 0;
    const unknown = session?.unknownCount || 0;
    cardSessions.delete(userId);

    const summaryText =
      `🏁 **Перегляд колоди карток завершено!**\n\n` +
      `📊 Результати самооцінки:\n` +
      `• Засвоєно (Знав): **${known} із ${total}**\n` +
      `• Потребують повторення: **${unknown}**\n\n` +
      `Бажаєте закріпити знання тестом? /quiz або переглянути інші картки: /cards`;

    try {
      await ctx.editMessageText(summaryText, { parse_mode: "Markdown" });
    } catch {
      await ctx.reply(summaryText, { parse_mode: "Markdown" });
    }
  };

  bot.callbackQuery("card_flip", async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (session) {
      session.isFlipped = !session.isFlipped;
      await sendCardMessage(ctx, userId, true);
    }
  });

  bot.callbackQuery("card_next", async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (session && session.currentIndex < session.cards.length - 1) {
      session.currentIndex += 1;
      session.isFlipped = false;
      await sendCardMessage(ctx, userId, true);
    }
  });

  bot.callbackQuery("card_prev", async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = ctx.from?.id;
    const session = cardSessions.get(userId);
    if (session && session.currentIndex > 0) {
      session.currentIndex -= 1;
      session.isFlipped = false;
      await sendCardMessage(ctx, userId, true);
    }
  });

  bot.callbackQuery("card_finish", async (ctx) => {
    const userId = ctx.from?.id;
    cardSessions.delete(userId);
    await ctx.answerCallbackQuery({ text: "Перегляд карток завершено!" });
    try {
      await ctx.editMessageText("🏁 **Перегляд флеш-карток завершено.**\nБажаєте закріпити знання тестом? /quiz", {
        parse_mode: "Markdown",
      });
    } catch {
      await ctx.reply("🏁 Перегляд завершено.");
    }
  });

  // TASK-S2-09: Export current flashcards deck to Anki CSV format
  bot.callbackQuery("card_export_anki", async (ctx) => {
    const userId = ctx.from?.id;
    const session = userId ? cardSessions.get(userId) : undefined;
    if (!session || !session.cards || session.cards.length === 0) {
      await ctx.answerCallbackQuery({ text: "Немає активних карток для експорту." });
      return;
    }

    try {
      await ctx.answerCallbackQuery({ text: "Формуємо файл Anki CSV..." });
      const csvBuffer = AnkiService.exportToAnkiCsvBuffer(session.cards, {
        courseTitle: session.topic,
        defaultTags: ["StudyFlow", "ВНТУ", "TelegramBot"],
      });
      const filename = AnkiService.getSafeFilename(session.topic);
      await ctx.replyWithDocument(new InputFile(csvBuffer, filename), {
        caption:
          `📥 **Флеш-картки для Anki (CSV)**\n` +
          `📌 Тема: *${session.topic}*\n` +
          `Кількість карток: ${session.cards.length}\n\n` +
          `💡 _Формат: UTF-8 з BOM, розділювач крапка з комою (;). Імпортуйте в Anki без будь-яких ручних правок!_`,
        parse_mode: "Markdown",
      });
    } catch (err: any) {
      await ctx.reply(`❌ Помилка експорту в Anki: ${err.message}`);
    }
  });

  // TASK-S2-09: Direct /anki command to generate and download cards for Anki
  bot.command("anki", async (ctx) => {
    const text = ctx.message?.text?.replace(/^\/anki\s*/, "").trim();
    const userId = ctx.from?.id || 0;
    const userIdentifier = `tg_${userId}`;
    const topic = text || "Комп'ютерні мережі";

    try {
      await ctx.reply(`⏳ Генерую картки та формую файл Anki CSV за темою: *"${topic}"*...`, {
        parse_mode: "Markdown",
      });
      const cards = await AiService.generateFlashcards(topic, 5, userIdentifier);
      const csvBuffer = AnkiService.exportToAnkiCsvBuffer(cards, {
        courseTitle: topic,
        defaultTags: ["StudyFlow", "ВНТУ", "Anki"],
      });
      const filename = AnkiService.getSafeFilename(topic);
      await ctx.replyWithDocument(new InputFile(csvBuffer, filename), {
        caption:
          `📥 **Флеш-картки Anki (CSV)** за темою: *${topic}*\n` +
          `Кількість карток: ${cards.length}\n\n` +
          `💡 _Сумісно з офіційним додатком Anki (Desktop, AnkiDroid, AnkiMobile) та Excel._`,
        parse_mode: "Markdown",
      });
    } catch (err: any) {
      await ctx.reply(`❌ Помилка формування Anki CSV: ${err.message}`);
    }
  });

  bot.command("cards", async (ctx) => {
    const text = ctx.message?.text?.replace(/^\/cards\s*/, "").trim();
    if (!text) {
      await showCardsMenu(ctx);
      return;
    }
    await startInteractiveCards(ctx, text);
  });

  bot.callbackQuery("action_cards", async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCardsMenu(ctx);
  });

  // --- Interactive Quiz Engine with Popups & Dynamic Updates ---
  const startQuiz = async (ctx: any, topic: string) => {
    await ctx.reply(`🧠 Формую тест через ШІ за темою: *"${topic}"*...`, { parse_mode: "Markdown" });

    try {
      const userIdentifier = ctx.from?.id ? `tg:${ctx.from.id}` : "anonymous";
      const questions = await AiService.generateQuizQuestions(topic, 3, userIdentifier);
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
          isAnswered: false,
        });
      }

      await sendNextQuizQuestion(ctx, userId, false);
    } catch (err: any) {
      await ctx.reply(`❌ Помилка запуску тесту: ${err.message}`);
    }
  };

  const sendNextQuizQuestion = async (ctx: any, userId: number, editMode: boolean = false) => {
    const session = quizSessions.get(userId);
    if (!session) return;

    if (session.currentIndex >= session.questions.length) {
      // Quiz finished
      const total = session.questions.length;
      const score = session.score;
      const percent = Math.round((score / total) * 100);

      let feedback = "👍 Непоганий результат!";
      if (percent >= 90) feedback = "🏆 Відмінно! Ви повністю готові до контролю знань!";
      else if (percent < 50) feedback = "⚠️ Рекомендуємо повторити навчальні матеріали перед тестом.";

      const finishText =
        `🏁 **Тестування завершено!**\n\n` +
        `📊 Ваш результат: **${score} з ${total}** (${percent}%)\n` +
        `${feedback}\n\n` +
        `Бажаєте пройти ще раз або обрати іншу тему? /quiz або /cards`;

      if (editMode) {
        try {
          await ctx.editMessageText(finishText, { parse_mode: "Markdown" });
        } catch {
          await ctx.reply(finishText, { parse_mode: "Markdown" });
        }
      } else {
        await ctx.reply(finishText, { parse_mode: "Markdown" });
      }

      quizSessions.delete(userId);
      return;
    }

    const q = session.questions[session.currentIndex];
    session.isAnswered = false;

    // Visual progress bar e.g. [🟩🟩⬜]
    const progressBar = Array.from({ length: session.questions.length }, (_, i) =>
      i < session.currentIndex ? "🟩" : i === session.currentIndex ? "🟦" : "⬜"
    ).join("");

    const qText =
      `🧠 **Тест: ${session.topic}**\n` +
      `Прогрес: ${progressBar} (${session.currentIndex + 1}/${session.questions.length})\n\n` +
      `❓ **Питання ${session.currentIndex + 1}:**\n${q.question}\n\n` +
      `*Оберіть одну з відповідей на кнопках нижче (пояснення з'явиться у випливаючому вікні):*`;

    const keyboard = new InlineKeyboard();
    q.options.forEach((opt, idx) => {
      keyboard.text(`🔹 ${opt}`, `ans_${session.currentIndex}_${idx}`).row();
    });

    if (editMode) {
      try {
        await ctx.editMessageText(qText, { reply_markup: keyboard, parse_mode: "Markdown" });
      } catch {
        await ctx.reply(qText, { reply_markup: keyboard, parse_mode: "Markdown" });
      }
    } else {
      await ctx.reply(qText, { reply_markup: keyboard, parse_mode: "Markdown" });
    }
  };

  bot.command("quiz", async (ctx) => {
    const text = ctx.message?.text?.replace(/^\/quiz\s*/, "").trim();
    if (!text) {
      await showQuizMenu(ctx);
      return;
    }
    await startQuiz(ctx, text);
  });

  const startCourseQuiz = async (ctx: any, courseId: string, topicName: string) => {
    await ctx.reply(`🧠 Формую тест за матеріалами лекцій викладача курсу *"${topicName}"*...`, { parse_mode: "Markdown" });

    try {
      const userIdentifier = ctx.from?.id ? `tg:${ctx.from.id}` : "anonymous";
      const result = await AiService.generateLectureQuizQuestions({
        courseId,
        topic: topicName,
        count: 3,
        userIdentifier,
      });

      if (result.questions.length === 0) {
        await ctx.reply("Не вдалося завантажити питання. Спробуйте пізніше.");
        return;
      }

      const userId = ctx.from?.id;
      if (userId) {
        quizSessions.set(userId, {
          topic: `${topicName} (з лекцій)`,
          questions: result.questions.map((q) => ({
            question: q.question,
            options: q.options,
            correctOptionIndex: q.correctOptionIndex,
            explanation: `${q.explanation}\n\n📖 _${q.sourceQuote}_`,
          })),
          currentIndex: 0,
          score: 0,
          isAnswered: false,
        });
      }

      await sendNextQuizQuestion(ctx, userId, false);
    } catch (err: any) {
      await ctx.reply(`❌ Помилка запуску тесту за лекціями: ${err.message}`);
    }
  };

  bot.callbackQuery("action_quiz", async (ctx) => {
    await ctx.answerCallbackQuery();
    await showQuizMenu(ctx);
  });

  bot.callbackQuery(/^quiz_course_(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const courseId = ctx.match[1];
    const course = await JetiqRepository.getCourseById(courseId);
    const topic = course?.title || "Дисципліна ВНТУ";
    await startCourseQuiz(ctx, courseId, topic);
  });

  // Handle quiz answer selection with interactive POPUP ALERT & button feedback
  bot.callbackQuery(/^ans_(\d+)_(\d+)$/, async (ctx) => {
    const qIndex = parseInt(ctx.match[1], 10);
    const chosenIndex = parseInt(ctx.match[2], 10);
    const userId = ctx.from.id;

    const session = quizSessions.get(userId);
    if (!session || session.currentIndex !== qIndex) {
      await ctx.answerCallbackQuery({
        text: "Це питання вже неактивне. Розпочніть новий тест через /quiz.",
        show_alert: true,
      });
      return;
    }

    if (session.isAnswered) {
      await ctx.answerCallbackQuery({
        text: "Ви вже обрали відповідь! Натисніть «Наступне питання».",
        show_alert: false,
      });
      return;
    }

    session.isAnswered = true;
    const currentQ = session.questions[qIndex];
    const isCorrect = chosenIndex === currentQ.correctOptionIndex;
    const correctText = currentQ.options[currentQ.correctOptionIndex] || "Правильна відповідь";

    if (isCorrect) {
      session.score += 1;
    }

    // 🌟 POPUP MODAL (Telegram show_alert popup limited to 200 chars)
    const rawPopup = isCorrect
      ? `✅ ПРАВИЛЬНО!\n\n💡 ${currentQ.explanation}`
      : `❌ НЕПРАВИЛЬНО! Правильно: "${correctText}"\n\n💡 ${currentQ.explanation}`;
    const popupText = rawPopup.length > 195 ? rawPopup.substring(0, 192) + "..." : rawPopup;

    try {
      await ctx.answerCallbackQuery({
        text: popupText,
        show_alert: true, // <-- POPUP MODAL WINDOW!
      });
    } catch {
      await ctx.answerCallbackQuery().catch(() => {});
    }

    // Update buttons in place to show checkmark/cross feedback
    const keyboard = new InlineKeyboard();
    currentQ.options.forEach((opt, idx) => {
      let icon = "⚪";
      if (idx === currentQ.correctOptionIndex) {
        icon = "✅";
      } else if (idx === chosenIndex) {
        icon = "❌";
      }
      keyboard.text(`${icon} ${opt}`, `noop`).row();
    });

    const isLast = session.currentIndex >= session.questions.length - 1;
    keyboard.text(isLast ? "🏁 Завершити тест та показати результат" : "➡️ Наступне питання", "quiz_next").row();

    const resultBadge = isCorrect ? "✅ **Правильно!**" : "❌ **Неправильно.**";
    const updatedText =
      `🧠 **Тест: ${session.topic}**\n\n` +
      `❓ **Питання ${session.currentIndex + 1}:**\n${currentQ.question}\n\n` +
      `${resultBadge}\n` +
      `💡 *Пояснення:* ${currentQ.explanation}\n\n` +
      `*Натисніть кнопку нижче для продовження:*`;

    try {
      await ctx.editMessageText(updatedText, {
        reply_markup: keyboard,
        parse_mode: "Markdown",
      });
    } catch (e) {
      console.warn("[Telegram Bot] Edit quiz message error:", e);
    }
  });

  
  // Question feedback 👍 / 👎 callback handler (TASK-S2-07)
  bot.callbackQuery(/^fb_(like|dislike)_(.+)$/, async (ctx) => {
    const rating = ctx.match[1] as "like" | "dislike";
    const qId = ctx.match[2];
    const userId = String(ctx.from?.id || "anonymous");

    try {
      const result = await QuestionFeedbackRepository.recordFeedback(qId, userId, rating);
      if (result.isFlagged) {
        await ctx.answerCallbackQuery({
          text: "Дякуємо! Питання позначено як сумнівне та відправлено на перевірку ⚠️",
          show_alert: true,
        });
      } else {
        await ctx.answerCallbackQuery({
          text: rating === "like" ? "Дякуємо за вашу оцінку! 👍" : "Відгук зафіксовано. Дякуємо! 👎",
          show_alert: false,
        });
      }
    } catch {
      await ctx.answerCallbackQuery({ text: "Відгук враховано! 👍", show_alert: false }).catch(() => {});
    }
  });

  bot.callbackQuery("quiz_next", async (ctx) => {
    await ctx.answerCallbackQuery();
    const userId = ctx.from?.id;
    const session = quizSessions.get(userId);
    if (!session) return;
    session.currentIndex += 1;
    await sendNextQuizQuestion(ctx, userId, true);
  });

  bot.callbackQuery("noop", async (ctx) => {
    const userId = ctx.from?.id;
    const session = quizSessions.get(userId);
    if (session && session.questions[session.currentIndex]) {
      const q = session.questions[session.currentIndex];
      const rawExpl = `💡 Пояснення:\n${q.explanation}`;
      const explText = rawExpl.length > 195 ? rawExpl.substring(0, 192) + "..." : rawExpl;
      await ctx.answerCallbackQuery({
        text: explText,
        show_alert: true,
      }).catch(() => {});
    } else {
      await ctx.answerCallbackQuery().catch(() => {});
    }
  });

  // /jetiq_sync command: Synchronize lectures, labs & teacher materials into MariaDB
  bot.command("jetiq_sync", async (ctx) => {
    const rawCookie = ctx.message?.text?.replace(/^\/jetiq_sync\s*/, "").trim();
    const cookie = rawCookie || process.env.JETIQ_COOKIE;

    if (!cookie || cookie.includes("placeholder")) {
      const instruction =
        `🔐 **Синхронізація з JetIQ ВНТУ**\n\n` +
        `Для автоматичного викачування лаб, лекцій та матеріалів викладачів потрібна сесійна кука вашого акаунта (\`PHPSESSID\`):\n\n` +
        `1. Увійдіть у свій кабінет на [jetiq.vntu.edu.ua](https://jetiq.vntu.edu.ua).\n` +
        `2. Натисніть **F12** (Консоль розробника) ➡️ вкладка **Application** (або Storage) ➡️ **Cookies** ➡️ скопіюйте значення \`PHPSESSID\`.\n` +
        `3. Надішліть боту команду:\n` +
        `\`/jetiq_sync ВАШ_PHPSESSID\`\n\n` +
        `*(Або збережіть її один раз у файлі \`backend/.env\` як \`JETIQ_COOKIE=...\`)*`;

      await ctx.reply(instruction, { parse_mode: "Markdown" });
      return;
    }

    await ctx.reply("🔄 Підключаюся до JetIQ ВНТУ та починаю викачування навчальних матеріалів... Це займе кілька секунд.");

    const scraper = new JetiqScraper({ cookie });
    const result = await scraper.syncAll();

    if (!result.success) {
      await ctx.reply(`❌ **Не вдалося виконати синхронізацію:**\n${result.warnings.join("\n") || "Сесія JetIQ недійсна."}`);
      return;
    }

    await ctx.reply(
      `✅ **Матеріали успішно синхронізовано з JetIQ!**\n\n` +
      `📚 Дисциплін: **${result.coursesCount}**\n` +
      `👨‍🏫 Викладачів: **${result.teachersCount}**\n` +
      `📝 Лабораторних робіт: **${result.labsCount}**\n` +
      `📖 Конспектів лекцій: **${result.lecturesCount}**\n` +
      `📊 Презентацій/файлів: **${result.presentationsCount}**\n\n` +
      `Тепер ШІ має повний навчальний контекст викладачів для генерації точних звітів та тестів! /quiz або /report`,
      { parse_mode: "Markdown" }
    );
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
