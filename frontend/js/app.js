/**
 * StudyFlow — Frontend Application
 * TASK-Q-00 / TASK-Q-06 / TASK-Q-08 / TASK-Q-09: Система тестування студентів ВНТУ
 * 
 * 1. Мої предмети (сортування від найнижчого балу)
 * 2. Підготовка: пара квізів («Швидкий» + «Фокус») через спільний банк
 * 3. Інтерактивне тестування з миттєвим розбором першоджерела
 * 4. Нарахування XP, ігрові рівні, бейджі та серії днів
 * 5. Журнал результатів студента (лише власні спроби)
 */

// API Configuration (supports Localhost, Render/Koyeb all-in-one, and GitHub Pages + Cloud API)
function normalizeApiUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

let API_BASE_URL = (() => {
  // 1. Allow instant override via ?api=https://your-app.onrender.com (persisted in localStorage)
  try {
    const params = new URLSearchParams(window.location.search);
    const queryApi = normalizeApiUrl(params.get('api'));
    if (queryApi && /^https?:\/\//i.test(queryApi)) {
      localStorage.setItem('studyflow_api_url', queryApi);
      return queryApi;
    }
  } catch {
    // Ignore URL parse issues
  }

  const host = window.location.hostname;

  // 2. Local development
  if (host === 'localhost' || host === '127.0.0.1') {
    return window.location.port === '3000' ? '' : 'http://localhost:3000';
  }

  // 3. Static frontend hosts (GitHub Pages, Cloudflare Pages, Netlify, Vercel) -> point to Cloud Backend API
  const isStaticHost =
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.vercel.app');

  if (isStaticHost) {
    const saved = normalizeApiUrl(localStorage.getItem('studyflow_api_url'));
    if (saved) return saved;
    const configured = normalizeApiUrl(window.STUDYFLOW_CONFIG && window.STUDYFLOW_CONFIG.apiBaseUrl);
    return configured || 'https://studyflow-api.onrender.com';
  }

  // 4. Same-origin cloud deployment (e.g. opened directly on Render / Koyeb)
  return '';
})();

// Transparent per-student httpOnly cookie + session token header injector + GitHub Pages offline fallback + PWA Service Worker
(() => {
  const nativeFetch = window.fetch.bind(window);

  const OFFLINE_SUBJECTS_SEED = [
    {
      id: 'disc_prog',
      jetiqId: 'vntu_aiit_prog_26',
      title: 'Програмування та алгоритмічні мови',
      department: 'Кафедра АІІТ',
      teacher: 'проф. Довгалець С. М.',
      score: 58,
      scoreSource: 'jetiq',
      isWeak: true,
      progressPercent: 58,
      quizzesAvailableCount: 3,
      weakTopics: ['Покажчики та адресна арифметика в C/C++', 'Динамічні списки', 'Алгоритми сортування'],
      controlForm: 'Модулі / Колоквіум',
      ectsGrade: 'E',
      sum1: 28,
      max1: 45,
      sum2: 30,
      max2: 55,
      materialsCount: 3,
    },
    {
      id: 'disc_testing',
      jetiqId: 'vntu_aiit_testing_26',
      title: "Основи розробки та тестування ПЗ комп'ютеризованих систем",
      department: 'Кафедра АІІТ',
      teacher: 'проф. Богач І. В.',
      score: 64,
      scoreSource: 'jetiq',
      isWeak: true,
      progressPercent: 64,
      quizzesAvailableCount: 3,
      weakTopics: ['Модульне тестування та TDD', 'Класи еквівалентності та граничні значення'],
      controlForm: 'Курсова робота',
      ectsGrade: 'D',
      sum1: 30,
      max1: 45,
      sum2: 34,
      max2: 55,
      materialsCount: 2,
    },
    {
      id: 'disc_db',
      jetiqId: 'vntu_ksu_db_26',
      title: 'Системи управління базами даних',
      department: 'Кафедра КСУ',
      teacher: 'доц. Петренко П. П.',
      score: 76,
      scoreSource: 'jetiq',
      isWeak: false,
      progressPercent: 76,
      quizzesAvailableCount: 3,
      weakTopics: ['Нормалізація 3NF/BCNF', 'Індексація B-Tree', 'Транзакції ACID'],
      controlForm: 'Екзамен',
      ectsGrade: 'C',
      sum1: 36,
      max1: 45,
      sum2: 40,
      max2: 55,
      materialsCount: 2,
    },
    {
      id: 'disc_ict',
      jetiqId: 'vntu_aiit_ict_26',
      title: 'ІКТ в системах автоматизації та моніторинг даних',
      department: 'Кафедри АІІТ та САІТ',
      teacher: 'ст. викл. Дратований М. В.',
      score: 85,
      scoreSource: 'jetiq',
      isWeak: false,
      progressPercent: 85,
      quizzesAvailableCount: 3,
      weakTopics: ['Протоколи MQTT та Modbus TCP'],
      controlForm: 'Диференційований залік',
      ectsGrade: 'B',
      sum1: 40,
      max1: 45,
      sum2: 45,
      max2: 55,
      materialsCount: 1,
    },
  ];

  const OFFLINE_QUESTIONS_BANK = [
    { id: 101, topic: 'Покажчики та пам\'ять', question: 'Яке значення повертає вираз ptr + 3 для покажчика типу int* на 64-розрядній платформі, де sizeof(int) = 4 байти?', options: ['Адресу, збільшену на 3 байти', 'Адресу, збільшену на 12 байтів (3 * sizeof(int))', 'Значення елемента за індексом 3 помножене на 4', 'Адресу, збільшену на 24 байти'], correctOptionIndex: 1, explanation: 'Адресна арифметика в C/C++ автоматично масштабує зсув на розмір базового типу даних sizeof(*ptr).', sourceQuote: 'При додаванні цілого числа n до покажчика адреса збільшується на n * sizeof(*ptr) байтів.' },
    { id: 102, topic: 'Динамічна пам\'ять', question: 'До якого наслідку призводить втрата всіх покажчиків на блок пам\'яті в купі (Heap), виділений через malloc(), без виклику free()?', options: ['Автоматичне прибирання сміття під час виходу з функції', 'Витік оперативної пам\'яті (Memory Leak)', 'Помилка компіляції програми', 'Автоматичне переміщення блока у стек (Stack)'], correctOptionIndex: 1, explanation: 'У C/C++ відсутній вбудований збирач сміття, тому незвільнена динамічна пам\'ять залишається зайнятою до завершення процесу.', sourceQuote: 'Незвільнена пам\'ять у купі призводить до витоку пам\'яті (Memory Leak).' },
    { id: 103, topic: 'Структури та об\'єднання', question: 'Чим принципово відрізняється розміщення полів в об\'єднанні union від структури struct у мові C?', options: ['Поля union зберігаються лише у регістрах процесора', 'Усі поля union розділяють одну спільну початкову адресу пам\'яті, а розмір дорівнює найбільшому полю', 'Об\'єднання union підтримує виключно цілочисельні типи', 'У struct неможливо передавати покажчики'], correctOptionIndex: 1, explanation: 'На відміну від struct, де поля йдуть послідовно, у union усі поля накладаються в одній ділянці пам\'яті.', sourceQuote: 'Усі поля об\'єднання union розміщуються за однією початковою адресою пам\'яті.' },
    { id: 104, topic: 'Динамічні списки', question: 'Яка асимптотична часова складність операції вставки нового вузла на початок однозв\'язного списку push_front(Node** head, int val)?', options: ['O(N)', 'O(1)', 'O(log N)', 'O(N log N)'], correctOptionIndex: 1, explanation: 'Вставка на початок потребує лише переприсвоєння двох покажчиків (newNode->next = *head; *head = newNode) незалежно від довжини списку.', sourceQuote: 'Додавання елемента на початок однозв\'язного списку має константну часову складність O(1).' },
    { id: 105, topic: 'Алгоритми сортування', question: 'Яка ключова перевага алгоритму MergeSort порівняно зі стандартним QuickSort у найгіршому випадку вхідних даних?', options: ['MergeSort не потребує додаткової пам\'яті', 'MergeSort гарантує часову складність O(N log N) навіть у найгіршому випадку, тоді як QuickSort може деградувати до O(N²)', 'MergeSort виконується за лінійний час O(N)', 'MergeSort не використовує рекурсію'], correctOptionIndex: 1, explanation: 'Злиття двох впорядкованих половин завжди виконується за O(N) на кожному з log N рівнів рекурсії.', sourceQuote: 'MergeSort гарантує час O(N log N) за будь-яких вхідних даних ціною O(N) додаткової пам\'яті.' },
    { id: 106, topic: 'Тестування ПЗ', question: 'У чому полягає сутність техніки граничних значень (Boundary Value Analysis) під час проєктування тест-кейсів?', options: ['Перевірка виключно випадкових вхідних чисел', 'Тестування значень безпосередньо на межах класів еквівалентності (min-1, min, min+1, max-1, max, max+1)', 'Перевірка швидкодії бази даних під навантаженням', 'Аналіз синтаксичного дерева вихідного коду'], correctOptionIndex: 1, explanation: 'Більшість дефектів порівняння (< замість <=) проявляються саме на границях допустимих діапазонів.', sourceQuote: 'Граничні значення перевіряють поведінку системи на межах діапазонів класів еквівалентності.' },
    { id: 107, topic: 'Цикл TDD', question: 'Яка правильна послідовність трьох базових фаз розробки через тестування (Test-Driven Development)?', options: ['Build -> Deploy -> Monitor', 'Red (падаючий тест) -> Green (мінімальний робочий код) -> Refactor (оптимізація коду)', 'Write Code -> Manual Test -> Fix Bugs', 'Plan -> Mock -> Release'], correctOptionIndex: 1, explanation: 'Спочатку пишеться автоматизований тест, що падає (Red), потім мінімальна реалізація (Green), після чого код очищується (Refactor).', sourceQuote: 'Цикл TDD складається з кроків Red -> Green -> Refactor.' },
    { id: 108, topic: 'Транзакції СУБД', question: 'Яка властивість набору ACID гарантує, що транзакція у реляційній СКБД виконається або повністю, або жодна її дія не набуде чинності?', options: ['Consistency (Узгодженість)', 'Atomicity (Атомарність)', 'Isolation (Ізольованість)', 'Durability (Довговічність)'], correctOptionIndex: 1, explanation: 'Атомарність забезпечує неподільність транзакції за принципом «усе або нічого» через механізм журналу відкату (Undo Log).', sourceQuote: 'Atomicity гарантує неподільне виконання всіх операцій транзакції.' },
    { id: 109, topic: 'Нормалізація БД', question: 'Яка умова має виконуватися для того, щоб відношення у 2NF відповідало третій нормальній формі (3NF)?', options: ['Відсутність зовнішніх ключів у таблиці', 'Відсутність транзитивних функціональних залежностей неключових атрибутів від первинного ключа', 'Зберігання всіх даних в одній денормалізованій таблиці', 'Наявність лише числового первинного ключа'], correctOptionIndex: 1, explanation: 'У 3NF кожен неключовий атрибут повинен нетранзитивно залежати виключно від первинного ключа.', sourceQuote: 'Третя нормальна форма вимагає усунення транзитивних залежностей між атрибутами.' },
    { id: 110, topic: 'Індексація B-Tree', question: 'Яку часову складність пошуку запису за ключем забезпечує збалансований індекс B+Tree у реляційних СУБД?', options: ['O(N)', 'O(log N)', 'O(N²)', 'O(2^N)'], correctOptionIndex: 1, explanation: 'Висота збалансованого дерева B+Tree зростає логарифмічно відносно кількості рядків таблиці.', sourceQuote: 'Індекси B+Tree забезпечують логарифмічний час пошуку та ефективне сканування діапазонів.' },
    { id: 111, topic: 'Мережеві протоколи IoT', question: 'Яку архітектурну модель обміну повідомленнями використовує легковаговий телеметричний протокол MQTT?', options: ['Клієнт-сервер без посередників за UDP', 'Publish / Subscribe (Видавець / Підписник) через центральний брокер повідомлень', 'Токен-кільце (Token Ring)', 'Пряме широкомовне розсилання ARP'], correctOptionIndex: 1, explanation: 'Давачі публікують телеметрію у топіки брокера MQTT, а підписники отримують оновлення асинхронно.', sourceQuote: 'Протокол MQTT побудований за патерном Publish/Subscribe через брокер.' },
    { id: 112, topic: 'Критерії покриття коду', question: 'Чим покриття гілок (Branch Coverage) суворіше за звичайне покриття операторів (Statement Coverage)?', options: ['Воно вимагає тестування лише коментарів у коді', 'Воно вимагає перевірки істинної (true) та хибної (false) гілок кожної умови if/switch, включно з неявним else', 'Воно вимірює швидкість компіляції проєкту', 'Воно не враховує умовні оператори'], correctOptionIndex: 1, explanation: 'Навіть за 100% покриття рядків (if без else) хибна гілка може залишитися неперевіреною без Branch Coverage.', sourceQuote: 'Branch Coverage вимагає проходження обох результатів (True і False) кожного логічного рішення.' },
  ];

  function getOfflineStore() {
    try {
      return JSON.parse(localStorage.getItem('studyflow_offline_accounts_v1') || '{"accounts":{},"sessions":{}}');
    } catch {
      return { accounts: {}, sessions: {} };
    }
  }

  function saveOfflineStore(store) {
    try {
      localStorage.setItem('studyflow_offline_accounts_v1', JSON.stringify(store));
    } catch {}
  }

  function jsonResp(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const OFFLINE_MATERIALS_CATALOG = [
    {
      id: 'mat_prog_1',
      disciplineId: 'disc_prog',
      disciplineTitle: 'Програмування та алгоритмічні мови',
      title: "Лекція 1. Покажчики, адресна арифметика та динамічна пам'ять у C/C++",
      type: 'lecture',
      typeLabel: 'Конспект лекції',
      teacher: 'проф. Довгалець С. М.',
      semester: 'Осінній 2026/2027',
      topic: 'Покажчики та динамічна пам\'ять',
      pagesOrSlides: '18 стор.',
      summary: 'Пряма та непряма адресація пам\'яті, стек і купа, оператори malloc/free та new/delete.',
      keyPoints: [
        'Адресна арифметика масштабується на sizeof(T)',
        'Оператор & повертає адресу змінної, оператор * розіменовує вказівник',
        'Звільнення пам\'яті через free()/delete запобігає Memory Leak',
      ],
      content: `Вінницький національний технічний університет — Кафедра АІІТ\nВикладач: проф. Довгалець С. М.\n\n1. Покажчики (Pointers): змінна, що зберігає адресу іншого об'єкта в RAM.\n2. Адресна арифметика: ptr + n зміщує адресу на n * sizeof(*ptr) байтів.\n3. Динамічна пам'ять у купі (Heap): malloc(), calloc(), free() у C; new / delete у C++.\n4. Однозв'язний список: push_front за O(1), обов'язкове звільнення вузлів при видаленні.`,
      hasAnalysis: true,
    },
    {
      id: 'mat_test_2',
      disciplineId: 'disc_testing',
      disciplineTitle: "Основи розробки та тестування ПЗ комп'ютеризованих систем",
      title: 'Лекція 2. Модульне тестування, цикл TDD та критерії покриття коду',
      type: 'lecture',
      typeLabel: 'Конспект лекції',
      teacher: 'проф. Богач І. В.',
      semester: 'Осінній 2026/2027',
      topic: 'Модульне тестування та TDD',
      pagesOrSlides: '20 стор.',
      summary: 'Класи еквівалентності, аналіз граничних значень, Statement та Branch Coverage.',
      keyPoints: [
        'Цикл TDD: Red -> Green -> Refactor',
        'Boundary Value Analysis перевіряє межі min-1, min, min+1, max-1, max, max+1',
        'Branch Coverage вимагає проходження True і False кожної умови',
      ],
      content: `Вінницький національний технічний університет — Кафедра АІІТ\nВикладач: проф. Богач І. В.\n\n1. Техніки чорної скриньки: класи еквівалентності та аналіз граничних значень (BVA).\n2. Критерії білої скриньки: Statement Coverage, Branch Coverage, Path Coverage.\n3. Test-Driven Development: написання падаючого тесту (Red), мінімальна реалізація (Green), рефакторинг (Refactor).`,
      hasAnalysis: true,
    },
    {
      id: 'mat_db_1',
      disciplineId: 'disc_db',
      disciplineTitle: 'Системи управління базами даних',
      title: 'Лекція 3. Нормалізація відношень 1NF–BCNF, індекси B+Tree та транзакції ACID',
      type: 'lecture',
      typeLabel: 'Конспект лекції',
      teacher: 'доц. Петренко П. П.',
      semester: 'Осінній 2026/2027',
      topic: 'Нормалізація та ACID',
      pagesOrSlides: '22 стор.',
      summary: 'Усунення аномалій модифікації даних, властивості транзакцій ACID та рівні ізоляції.',
      keyPoints: [
        '3NF усуває транзитивні функціональні залежності',
        'Індекс B+Tree забезпечує пошук за час O(log N)',
        'ACID: Atomicity, Consistency, Isolation, Durability',
      ],
      content: `Вінницький національний технічний університет — Кафедра КСУ\nВикладач: доц. Петренко П. П.\n\n1. Нормальні форми: 1NF (атомарність), 2NF (повна залежність від ключа), 3NF (без транзитивних залежностей).\n2. Індекси B+Tree: збалансоване дерево пошуку за O(log N).\n3. Транзакції ACID та запобігання Dirty Read / Phantom Read.`,
      hasAnalysis: true,
    },
  ];

  async function handleStaticOfflineFallback(urlStr, init = {}) {
    const u = new URL(urlStr, window.location.origin);
    const p = u.pathname.replace(/\/+$/, '');
    const method = (init.method || 'GET').toUpperCase();
    if (p.startsWith('/api/admin')) {
      throw new Error('Адмін-панель потребує активного сервера StudyFlow API');
    }

    const store = getOfflineStore();
    const tok = localStorage.getItem('studyflow_session_token') || '';
    let body = {};
    if (init.body && typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch {}
    }

    const ensureOfflineAccount = (id, profile) => {
      if (!store.accounts[id]) {
        store.accounts[id] = {
          accountId: id,
          profile: {
            ...profile,
            disciplines: OFFLINE_SUBJECTS_SEED.map((d) => ({ ...d, weakTopics: [...d.weakTopics] })),
          },
          game: { totalXp: 0, streakDays: 1, level: 1, completedQuizzesCount: 0, badges: [] },
          results: [],
          sm2Cards: {},
          labDraft: {},
          preferences: { subgroup: 'all' },
          syncRevision: 1,
          updatedAt: new Date().toISOString(),
        };
      } else {
        if (profile.displayName && !store.accounts[id].profile.displayName) store.accounts[id].profile.displayName = profile.displayName;
        if (profile.groupName && !store.accounts[id].profile.groupName) store.accounts[id].profile.groupName = profile.groupName;
      }
      saveOfflineStore(store);
      return store.accounts[id];
    };

    if (p.endsWith('/api/auth/google') && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      let h1 = 0x811c9dc5, h2 = 0x01000193;
      for (let i = 0; i < email.length; i++) {
        const c = email.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
      }
      const id = 'usr_google_' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
      const fallbackName = body.name || email.split('@')[0];
      const acc = ensureOfflineAccount(id, {
        id,
        jetiqUserId: email.split('@')[0],
        displayName: fallbackName,
        groupName: body.groupName || '1АКІТР-26б',
        semester: 'Осінній 2026/2027',
        email,
        isRealAuth: true,
        authMethod: 'google',
      });
      if (typeof body.name === 'string' && body.name.trim()) acc.profile.displayName = body.name.trim();
      if (typeof body.groupName === 'string' && body.groupName.trim()) acc.profile.groupName = body.groupName.trim();
      const newTok = `sf_local_${id}_${Date.now().toString(36)}`;
      store.sessions[newTok] = id;
      saveOfflineStore(store);
      return jsonResp({ success: true, sessionToken: newTok, syncRevision: acc.syncRevision, updatedAt: acc.updatedAt, student: acc.profile, game: acc.game, results: acc.results, sm2Cards: acc.sm2Cards, labDraft: acc.labDraft, preferences: acc.preferences });
    }

    if (p.endsWith('/api/auth/jetiq') && method === 'POST') {
      const login = String(body.login || '01-26-061').trim();
      const id = 'usr_jetiq_' + login.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
      const acc = ensureOfflineAccount(id, {
        id,
        jetiqUserId: login,
        displayName: body.name || (login === '01-26-061' ? 'Білан Андрій Дмитрович' : `Студент ВНТУ (${login})`),
        groupName: body.groupName || '1АКІТР-26б',
        semester: 'Осінній 2026/2027',
        email: `${login.toLowerCase()}@vntu.edu.ua`,
        isRealAuth: true,
        authMethod: 'jetiq_password',
      });
      if (typeof body.name === 'string' && body.name.trim()) acc.profile.displayName = body.name.trim();
      if (typeof body.groupName === 'string' && body.groupName.trim()) acc.profile.groupName = body.groupName.trim();
      const newTok = `sf_local_${id}_${Date.now().toString(36)}`;
      store.sessions[newTok] = id;
      saveOfflineStore(store);
      return jsonResp({ success: true, sessionToken: newTok, syncRevision: acc.syncRevision, updatedAt: acc.updatedAt, student: acc.profile, game: acc.game, results: acc.results, sm2Cards: acc.sm2Cards, labDraft: acc.labDraft, preferences: acc.preferences });
    }

    if (p.endsWith('/api/auth/logout')) {
      delete store.sessions[tok];
      saveOfflineStore(store);
      return jsonResp({ success: true });
    }

    const activeId = store.sessions[tok];
    const acc = activeId ? store.accounts[activeId] : null;

    if (p.endsWith('/api/auth/me')) {
      if (!acc) return jsonResp({ authenticated: false }, 401);
      return jsonResp({ authenticated: true, syncRevision: acc.syncRevision, updatedAt: acc.updatedAt, student: acc.profile, game: acc.game, preferences: acc.preferences });
    }

    if (p.endsWith('/api/account/sync')) {
      if (!acc) return jsonResp({ authenticated: false }, 401);
      if (method === 'PUT' || method === 'POST') {
        if (body.displayName) acc.profile.displayName = String(body.displayName).trim();
        if (body.groupName) acc.profile.groupName = String(body.groupName).trim();
        if (body.labDraft !== undefined) acc.labDraft = body.labDraft || {};
        if (body.preferences) acc.preferences = { ...acc.preferences, ...body.preferences };
        acc.syncRevision += 1;
        acc.updatedAt = new Date().toISOString();
        saveOfflineStore(store);
      }
      return jsonResp({ success: true, authenticated: true, accountId: acc.accountId, syncRevision: acc.syncRevision, updatedAt: acc.updatedAt, student: acc.profile, game: acc.game, results: acc.results, sm2Cards: acc.sm2Cards, labDraft: acc.labDraft, preferences: acc.preferences });
    }

    const effectiveAcc = acc || ensureOfflineAccount('usr_guest_local', {
      id: 'usr_guest_local',
      jetiqUserId: 'vntu',
      displayName: 'Студент ВНТУ',
      groupName: '1АКІТР-26б',
      semester: 'Осінній 2026/2027',
      email: 'student@vntu.edu.ua',
      isRealAuth: true,
      authMethod: 'jetiq_password',
    });

    if (p.endsWith('/api/subjects')) {
      return jsonResp({
        semester: effectiveAcc.profile.semester,
        groupName: effectiveAcc.profile.groupName,
        totalCount: effectiveAcc.profile.disciplines.length,
        weakCount: effectiveAcc.profile.disciplines.filter((d) => d.isWeak).length,
        subjects: effectiveAcc.profile.disciplines,
      });
    }

    if (/\/api\/subjects\/[^/]+\/(prepare|topic-quiz)$/.test(p)) {
      const discId = decodeURIComponent(p.split('/')[3]);
      const disc = effectiveAcc.profile.disciplines.find((d) => d.id === discId) || effectiveAcc.profile.disciplines[0];
      const flashcards = OFFLINE_QUESTIONS_BANK.map((q, idx) => ({
        id: `fc_off_${idx + 1}`,
        front: q.question,
        back: q.options[q.correctOptionIndex],
        explanation: q.explanation,
        hint: q.topic,
        sourceQuote: q.sourceQuote,
        category: q.topic,
        cardType: 'concept',
        cardTypeLabel: 'Ключове поняття',
        difficulty: 'medium',
      }));
      if (p.endsWith('/topic-quiz')) {
        return jsonResp({
          success: true,
          disciplineId: disc.id,
          disciplineTitle: disc.title,
          topicTitle: body.topicTitle || disc.title,
          quiz: { id: `off_t_${Date.now()}`, title: `${disc.title} — ${body.topicTitle || 'Тематичний блок'}`, kind: 'focus', questions: OFFLINE_QUESTIONS_BANK.slice(0, 12) },
          flashcards,
        });
      }
      return jsonResp({
        discipline: disc,
        flashcards,
        availableTopics: [
          { title: 'Блок 1: Покажчики, структури та алгоритми', count: 12 },
          { title: 'Блок 2: Тестування ПЗ та реляційні СУБД', count: 12 },
        ],
        analysisSummary: { totalMaterials: 3, richTextMaterials: 3, indexedJetIqMaterials: 3, coverageScore: 94, estimatedStudyMinutes: 35, conceptsCount: 24, clusters: [] },
        quizzes: {
          quick: { id: `off_q_${Date.now()}`, title: `${disc.title} — Швидкий квіз`, kind: 'quick', questions: OFFLINE_QUESTIONS_BANK.slice(0, 10) },
          focus: { id: `off_f_${Date.now()}`, title: `${disc.title} — Фокус-квіз`, kind: 'focus', questions: OFFLINE_QUESTIONS_BANK.slice(0, 12) },
          exam: { id: `off_e_${Date.now()}`, title: `${disc.title} — Модульний контроль`, kind: 'exam', questions: OFFLINE_QUESTIONS_BANK.slice(0, 12) },
        },
      });
    }

    if (p.endsWith('/api/prep/sm2/review') && method === 'POST') {
      const q = Number(body.quality) || 3;
      const xp = q <= 1 ? 5 : q === 2 ? 10 : q === 3 ? 20 : 30;
      const intervalDays = q < 3 ? 1 : (Number(body.repetitions || 0) === 0 ? 1 : Number(body.repetitions) === 1 ? 3 : 6);
      effectiveAcc.game.totalXp += xp;
      effectiveAcc.game.level = Math.max(1, Math.floor(effectiveAcc.game.totalXp / 150) + 1);
      if (body.cardId) {
        effectiveAcc.sm2Cards[body.cardId] = {
          cardId: body.cardId,
          repetitions: q < 3 ? 0 : (Number(body.repetitions || 0) + 1),
          easeFactor: Number(body.easeFactor || 2.5),
          intervalDays,
          nextReviewDate: new Date(Date.now() + intervalDays * 86400000).toISOString(),
          lastQuality: q,
          updatedAt: new Date().toISOString(),
        };
      }
      effectiveAcc.syncRevision += 1;
      saveOfflineStore(store);
      return jsonResp({ success: true, repetitions: q < 3 ? 0 : (Number(body.repetitions || 0) + 1), easeFactor: 2.5, intervalDays, xpAwarded: xp, totalXp: effectiveAcc.game.totalXp, level: effectiveAcc.game.level });
    }

    if (p.endsWith('/api/cards/session-finish') && method === 'POST') {
      const count = Math.max(1, Number(body.cardsStudied) || 1);
      const easy = Number(body.easyCount) || count;
      const xp = 50 + easy * 5;
      const mastery = Math.round((easy / count) * 100);
      effectiveAcc.game.totalXp += xp;
      effectiveAcc.game.level = Math.max(1, Math.floor(effectiveAcc.game.totalXp / 150) + 1);
      effectiveAcc.game.completedQuizzesCount += 1;
      const disc = effectiveAcc.profile.disciplines.find((d) => d.id === body.disciplineId);
      const rec = {
        id: `fc_${Date.now().toString().slice(-5)}`,
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        subjectTitle: disc ? disc.title : 'Дисципліна ВНТУ',
        quizTitle: `Флеш-картки SM-2 (${count} шт.)`,
        score: easy,
        total: count,
        percentage: mastery,
        xpEarned: xp,
        status: mastery >= 60 ? 'passed' : 'needs_work',
      };
      effectiveAcc.results.unshift(rec);
      effectiveAcc.syncRevision += 1;
      saveOfflineStore(store);
      return jsonResp({ success: true, xpAwarded: xp, mastery, game: effectiveAcc.game, resultRecord: rec });
    }

    if (p.endsWith('/api/cards/export-anki') && method === 'POST') {
      const cards = Array.isArray(body.cards) ? body.cards : [];
      const sep = body.format === 'tsv' ? '\t' : ';';
      const qCsv = (v) => `"${String(v || '').replace(/\r?\n/g, '<br>').replace(/"/g, '""')}"`;
      const lines = [
        `#separator:${body.format === 'tsv' ? 'Tab' : 'Semicolon'}`,
        '#html:true',
        '#tags column:3',
        `Лицьова сторона${sep}Зворотна сторона${sep}Теги`,
        ...cards.map((c) => `${qCsv(c.front)}${sep}${qCsv(c.back)}${sep}StudyFlow_VNTU`),
      ];
      return new Response('\uFEFF' + lines.join('\r\n'), {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
      });
    }

    if (p.endsWith('/api/quiz/submit') && method === 'POST') {
      const answers = Array.isArray(body.answers) ? body.answers : [];
      const total = Math.max(1, answers.length);
      const score = answers.filter((a) => a.isCorrect).length;
      const pct = Math.round((score / total) * 100);
      const ects = pct >= 90 ? 'A' : pct >= 82 ? 'B' : pct >= 74 ? 'C' : pct >= 64 ? 'D' : pct >= 60 ? 'E' : 'FX';
      const xp = 35 + score * 6;
      effectiveAcc.game.totalXp += xp;
      effectiveAcc.game.level = Math.max(1, Math.floor(effectiveAcc.game.totalXp / 150) + 1);
      effectiveAcc.game.completedQuizzesCount += 1;
      const disc = effectiveAcc.profile.disciplines.find((d) => d.id === body.disciplineId);
      if (disc) {
        disc.score = Math.min(100, Math.round((disc.score + pct) / 2));
        disc.progressPercent = disc.score;
        effectiveAcc.profile.disciplines.sort((a, b) => a.score - b.score);
        effectiveAcc.profile.disciplines.forEach((d, i) => { d.isWeak = i < 2; });
      }
      const rec = {
        id: `quiz_${Date.now().toString().slice(-5)}`,
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        subjectTitle: disc ? disc.title : 'Дисципліна ВНТУ',
        quizTitle: `${body.quizTitle || 'Квіз'} · ECTS ${ects}`,
        score,
        total,
        percentage: pct,
        xpEarned: xp,
        status: pct >= 60 ? 'passed' : 'needs_work',
      };
      effectiveAcc.results.unshift(rec);
      effectiveAcc.syncRevision += 1;
      saveOfflineStore(store);
      return jsonResp({ success: true, score, total, percentage: pct, ectsGrade: ects, ectsLabel: ects, xpBreakdown: { finalAwardedXp: xp }, game: effectiveAcc.game, resultRecord: rec });
    }

    if (p.endsWith('/api/student/results')) {
      return jsonResp({ count: effectiveAcc.results.length, results: effectiveAcc.results });
    }

    if (p.endsWith('/api/student/game-profile')) {
      return jsonResp({ ...effectiveAcc.game, levelInfo: { level: effectiveAcc.game.level, title: 'Студент ВНТУ' } });
    }

    if (p.endsWith('/api/materials')) {
      return jsonResp({ count: OFFLINE_MATERIALS_CATALOG.length, materials: OFFLINE_MATERIALS_CATALOG });
    }

    if (p.endsWith('/api/materials/analytics/overview')) {
      return jsonResp({
        success: true,
        overview: {
          disciplineTitle: 'Дисципліни ВНТУ',
          totalMaterials: OFFLINE_MATERIALS_CATALOG.length,
          estimatedTotalMinutes: 75,
          coverageScore: 95,
          analyzedCount: OFFLINE_MATERIALS_CATALOG.length,
          teachers: ['проф. Довгалець С. М.', 'проф. Богач І. В.', 'доц. Петренко П. П.'],
          byType: { lecture: 3, presentation: 0, guideline: 0, syllabus: 0 },
          topTopics: OFFLINE_MATERIALS_CATALOG.map((m) => m.topic),
        },
      });
    }

    if (/\/api\/materials\/[^/]+(\/(analyze|quiz|flashcards|json))?$/.test(p)) {
      const parts = p.split('/').filter(Boolean);
      const matId = decodeURIComponent(parts[2] || '');
      const mat = OFFLINE_MATERIALS_CATALOG.find((m) => m.id === matId) || OFFLINE_MATERIALS_CATALOG[0];
      const action = parts[3] || '';
      const subQuestions = OFFLINE_QUESTIONS_BANK.slice(0, 10);

      if (action === 'json') {
        return jsonResp({
          success: true,
          compiledJson: {
            schemaVersion: '2.0.0',
            materialId: mat.id,
            fingerprint: 'offline-static-cache',
            compiledAt: new Date().toISOString(),
            metadata: { disciplineId: mat.disciplineId, disciplineTitle: mat.disciplineTitle, title: mat.title, cleanTopic: mat.topic, teacher: mat.teacher },
            stats: { modulesCount: 1, conceptsCount: mat.keyPoints.length, formulasCount: 2, quizQuestionsCount: subQuestions.length },
            modules: [{ title: mat.topic, summary: mat.summary }],
            flashcardSeeds: mat.keyPoints,
          },
        });
      }
      if (action === 'quiz') {
        return jsonResp({
          success: true,
          materialId: mat.id,
          disciplineId: mat.disciplineId,
          disciplineTitle: mat.disciplineTitle,
          quiz: { id: `off_mq_${mat.id}`, title: `Квіз: ${mat.title}`, kind: 'focus', questions: subQuestions },
        });
      }
      if (action === 'flashcards') {
        const flashcards = subQuestions.map((q, idx) => ({
          id: `fc_m_${idx + 1}`,
          front: q.question,
          back: q.options[q.correctOptionIndex],
          explanation: q.explanation,
          hint: q.topic,
          sourceQuote: q.sourceQuote,
          category: mat.topic,
          cardType: 'concept',
          cardTypeLabel: 'Ключове поняття',
          difficulty: 'medium',
        }));
        return jsonResp({ success: true, materialId: mat.id, materialTitle: mat.title, disciplineId: mat.disciplineId, disciplineTitle: mat.disciplineTitle, count: flashcards.length, flashcards });
      }
      if (action === 'analyze') {
        return jsonResp({
          success: true,
          analysis: {
            materialId: mat.id,
            disciplineId: mat.disciplineId,
            disciplineTitle: mat.disciplineTitle,
            title: mat.title,
            teacher: mat.teacher,
            executiveSummary: mat.summary,
            difficultyLevel: 2,
            difficultyLabel: 'Середній рівень',
            estimatedMinutes: 12,
            readinessScore: 95,
            analysisSource: 'nlp',
            structureOutline: mat.keyPoints.map((kp, idx) => ({ heading: `Теза ${idx + 1}`, summary: kp })),
            pitfalls: ['Невідповідність граничних умов та типів даних', 'Забуте звільнення ресурсів або ігнорування винятків'],
            keyTakeaways: mat.keyPoints,
            glossary: mat.keyPoints.map((kp, idx) => ({ term: `Положення ${idx + 1}`, definition: kp })),
            defenseQuestions: subQuestions.slice(0, 4).map((q) => ({ question: q.question, expectedAnswer: `${q.options[q.correctOptionIndex]}. ${q.explanation}`, difficulty: 'medium' })),
            commonPitfalls: ['Невідповідність граничних умов та типів даних', 'Забуте звільнення ресурсів або ігнорування винятків'],
            studyPlan: ['Прочитати конспект та зафіксувати ключові формули', 'Пройти квіз на 10+ питань', 'Закріпити терміни в режимі SM-2'],
            quizQuestions: subQuestions,
          },
        });
      }
      return jsonResp({ material: mat, cachedAnalysis: null });
    }

    if (p.endsWith('/api/schedule')) {
      return jsonResp({ groupName: effectiveAcc.profile.groupName, days: [], currentLesson: null, nextLesson: null });
    }

    if (p.endsWith('/api/reports/ai-draft')) {
      const theme = body.theme || `Лабораторна робота №${body.labNumber || 1}`;
      return jsonResp({
        draft: {
          goal: `Дослідити теоретичні засади та набути практичних навичок із теми «${theme}» у межах курсу «${body.discipline || 'Дисципліна ВНТУ'}».`,
          theoreticalSummary: `У ході підготовки опрацьовано базові структури, алгоритмічні підходи та стандарти проєктування програмних модулів за темою «${theme}».`,
          procedure: `1. Ознайомлено з індивідуальним завданням варіанта та вимогами методичних вказівок кафедри ВНТУ.\n2. Розроблено структуру програмного рішення та виконано його реалізацію.\n3. Проведено контрольні запуски на тестових наборах даних і зафіксовано результати роботи.`,
          conclusion: `Під час виконання лабораторної роботи №${body.labNumber || 1} досягнуто поставлену мету, реалізовано та протестовано програмний модуль за темою «${theme}», підтверджено коректність отриманих результатів.`,
        },
      });
    }

    if (p.endsWith('/api/reports/generate-docx') || p.endsWith('/api/reports/generate-pdf')) {
      effectiveAcc.game.totalXp += 45;
      effectiveAcc.game.level = Math.max(1, Math.floor(effectiveAcc.game.totalXp / 150) + 1);
      effectiveAcc.results.unshift({
        id: `rep_${Date.now().toString().slice(-4)}`,
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        subjectTitle: body.discipline || 'Дисципліна ВНТУ',
        quizTitle: `Звіт ЛР №${body.labNumber || 1}: ${(body.theme || '').slice(0, 48)}`,
        score: 1,
        total: 1,
        percentage: 100,
        xpEarned: 45,
        status: 'passed',
      });
      effectiveAcc.syncRevision += 1;
      saveOfflineStore(store);

      const roleText = body.studentGender === 'female' ? 'Виконала студентка' : 'Виконав студент';
      const imgsHtml = Array.isArray(body.attachments)
        ? body.attachments.map((att, i) => `<p style="text-align:center;"><img src="data:image/png;base64,${att.dataBase64}" style="max-width:95%;"/><br/><em>Рисунок ${i + 1} — ${att.caption || ''}</em></p>`).join('')
        : '';
      const wordHtml = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="uk"><head><meta charset="utf-8"><style>@page { size: A4; margin: 20mm 15mm 20mm 30mm; } body { font-family: "Times New Roman", serif; font-size: 14pt; line-height: 1.5; }</style></head><body><div style="text-align:center;page-break-after:always;"><p>Міністерство освіти і науки України<br/>Вінницький національний технічний університет<br/>${body.department || 'Кафедра АІІТ'}</p><br/><br/><br/><h2>ЗВІТ<br/>з лабораторної роботи № ${body.labNumber || 1}</h2><p>з дисципліни «${body.discipline || ''}»</p><p><strong>Тема:</strong> «${body.theme || ''}»</p><p>${body.variant ? 'Варіант № ' + body.variant : ''}</p><br/><br/><div style="text-align:right;"><p>${roleText} групи ${body.groupName || ''}<br/><strong>${body.studentName || ''}</strong></p><p>Перевірив: ${body.teacherTitle || ''} <strong>${body.teacherName || ''}</strong></p></div><br/><br/><p>м. Вінниця — ${new Date().getFullYear()}</p></div><h3>Мета роботи</h3><p>${body.goal || ''}</p><h3>Хід виконання роботи</h3><p>${String(body.reportContent || '').replace(/\n/g, '<br/>')}</p>${imgsHtml}${body.controlQuestions ? '<h3>Відповіді на контрольні запитання</h3><p>' + String(body.controlQuestions).replace(/\n/g, '<br/>') + '</p>' : ''}<h3>Висновок</h3><p>${body.conclusion || ''}</p></body></html>`;
      return new Response(new Blob(['\uFEFF', wordHtml], { type: 'application/msword; charset=utf-8' }), {
        status: 200,
        headers: { 'Content-Type': 'application/msword; charset=utf-8' },
      });
    }

    return jsonResp({ success: true });
  }

  window.fetch = async (input, init = {}) => {
    const token = localStorage.getItem('studyflow_session_token');
    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    const isApiCall = urlStr.includes('/api/') || urlStr.endsWith('/health');
    let reqInit = init;
    if (isApiCall) {
      const headers = new Headers(init.headers || {});
      if (token && !headers.has('X-StudyFlow-Session')) {
        headers.set('X-StudyFlow-Session', token);
      }
      reqInit = {
        ...init,
        credentials: init.credentials || 'include',
        headers,
      };
    }

    let isExternalApi = false;
    try {
      const targetUrl = new URL(urlStr, window.location.origin);
      isExternalApi = targetUrl.origin !== window.location.origin;
    } catch {}

    try {
      const res = await nativeFetch(input, reqInit);
      if (isApiCall && isExternalApi && !urlStr.endsWith('/health')) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504 || (res.status >= 400 && !ct.includes('json'))) {
          return handleStaticOfflineFallback(urlStr, reqInit);
        }
      }
      return res;
    } catch (netErr) {
      if (isApiCall && !urlStr.endsWith('/health')) {
        return handleStaticOfflineFallback(urlStr, reqInit);
      }
      throw netErr;
    }
  };

  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();

/* ==========================================================================
   1. Toast Notifications & Utilities
   ========================================================================== */

function showToast(message, type = 'info', duration = 4000) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  const icons = {
    success: '✅',
    error: '❌',
    info: '💡',
    warning: '⚠️',
  };

  toast.innerHTML = `
    <span class="toast-icon" aria-hidden="true">${icons[type] || '💡'}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="Закрити сповіщення">&times;</button>
  `;

  const closeBtn = toast.querySelector('.toast-close');
  closeBtn?.addEventListener('click', () => {
    toast.classList.add('toast-hiding');
    setTimeout(() => toast.remove(), 250);
  });

  container.appendChild(toast);

  setTimeout(() => {
    if (toast.parentElement) {
      toast.classList.add('toast-hiding');
      setTimeout(() => toast.remove(), 250);
    }
  }, duration);
}

function escapeHtml(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/* ==========================================================================
   2. Backend Health & Student Profile Initialization
   ========================================================================== */

let apiConfigBound = false;
async function checkBackendHealth(retryAttempt = 0) {
  const statusEl = document.getElementById('backend-status');
  if (!statusEl) return;

  if (!apiConfigBound) {
    apiConfigBound = true;
    statusEl.style.cursor = 'pointer';
    statusEl.title = `Поточний сервер API: ${API_BASE_URL || window.location.origin} (натисніть, щоб змінити URL Render API)`;
    statusEl.addEventListener('click', () => {
      const current = API_BASE_URL || window.location.origin;
      const next = window.prompt(
        'Вкажіть адресу вашого хмарного сервера StudyFlow API (наприклад, https://studyflow-api.onrender.com):',
        current
      );
      if (next === null) return;
      const cleaned = normalizeApiUrl(next);
      if (!cleaned) {
        localStorage.removeItem('studyflow_api_url');
      } else {
        localStorage.setItem('studyflow_api_url', cleaned);
        API_BASE_URL = cleaned;
      }
      statusEl.title = `Поточний сервер API: ${API_BASE_URL || window.location.origin}`;
      showToast(`🔗 Сервер API оновлено: ${API_BASE_URL || 'поточний домен'}`, 'info', 2500);
      checkBackendHealth(0);
      loadSubjects();
      loadMaterials();
    });
  }

  const dot = statusEl.querySelector('.status-dot');
  const text = statusEl.querySelector('.status-text');

  if (retryAttempt > 0 && text) {
    text.textContent = '⏳ Пробудження API...';
  }

  try {
    const res = await fetch(`${API_BASE_URL}/api/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.json();

    if (dot) dot.className = 'status-dot status-ok';
    if (text) text.textContent = 'API ВНТУ онлайн';

    if (retryAttempt > 0) {
      showToast('✅ Хмарний сервер StudyFlow прокинувся і готовий до роботи!', 'success', 2800);
      initStudentProfile();
      loadSubjects();
      loadMaterials();
    }
  } catch {
    // On Render free tier cold-start, automatically retry up to 6 times every 5s
    if (API_BASE_URL.includes('onrender.com') && retryAttempt < 6) {
      if (dot) dot.className = 'status-dot status-unknown';
      if (text) text.textContent = '⏳ Запуск хмарного API...';
      setTimeout(() => checkBackendHealth(retryAttempt + 1), 5000);
      return;
    }
    if (dot) dot.className = 'status-dot status-offline';
    if (text) {
      const isStatic = window.location.hostname.endsWith('.github.io') || window.location.hostname.endsWith('.pages.dev') || window.location.hostname.endsWith('.netlify.app');
      text.textContent = isStatic ? 'Автономний режим (PWA)' : 'API офлайн (натисніть)';
    }
  }
}

const syncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('studyflow_account_sync_v1') : null;
let activeAccountId = '';
let activeSyncRevision = 0;
let activeAccountSm2Cards = {};
let lastSyncPullMs = 0;
let cloudPatchDebounce = null;

function broadcastAccountSync(eventType = 'account_updated') {
  try {
    syncChannel?.postMessage({
      type: eventType,
      accountId: activeAccountId,
      syncRevision: activeSyncRevision,
      ts: Date.now(),
    });
  } catch {}
}

syncChannel?.addEventListener('message', (e) => {
  const msg = e?.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'logout' && localStorage.getItem('studyflow_logged_in') !== 'true') {
    resetClientAccountRuntimeState();
    showLoginForm();
    return;
  }
  if (msg.type === 'account_updated' && localStorage.getItem('studyflow_logged_in') === 'true') {
    if (!msg.accountId || msg.accountId === activeAccountId || msg.syncRevision > activeSyncRevision) {
      syncAccountFromServer(true);
    }
  }
});

window.addEventListener('storage', (e) => {
  if (e.key === 'studyflow_session_token' && localStorage.getItem('studyflow_logged_in') === 'true') {
    syncAccountFromServer(true).then(() => {
      loadSubjects();
      loadResultsTable();
    });
  }
});

function getScopedDraftKey() {
  return `studyflow_lab_draft_${activeAccountId || 'guest'}`;
}

function getSavedAccountsList() {
  try {
    const raw = JSON.parse(localStorage.getItem('studyflow_saved_accounts_v1') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveAccountToDeviceSwitcher(student) {
  if (!student || !student.id) return;
  const list = getSavedAccountsList().filter((a) => a.id !== student.id);
  list.unshift({
    id: student.id,
    displayName: student.displayName || 'Студент ВНТУ',
    groupName: student.groupName || 'ВНТУ',
    email: student.email || '',
    jetiqUserId: student.jetiqUserId || '',
    authMethod: student.authMethod || 'jetiq_password',
    lastUsedAt: new Date().toISOString(),
  });
  try {
    localStorage.setItem('studyflow_saved_accounts_v1', JSON.stringify(list.slice(0, 6)));
  } catch {}
  renderSavedAccountsSwitcher();
}

function removeSavedAccountFromSwitcher(accountId) {
  const list = getSavedAccountsList().filter((a) => a.id !== accountId);
  try {
    localStorage.setItem('studyflow_saved_accounts_v1', JSON.stringify(list));
  } catch {}
  renderSavedAccountsSwitcher();
}

function renderSavedAccountsSwitcher() {
  const box = document.getElementById('saved-accounts-section');
  const listEl = document.getElementById('saved-accounts-list');
  if (!box || !listEl) return;

  const list = getSavedAccountsList();
  if (list.length === 0) {
    box.style.display = 'none';
    listEl.innerHTML = '';
    return;
  }

  box.style.display = 'flex';
  listEl.innerHTML = list
    .map((a) => {
      const providerBadge = a.authMethod === 'google' ? 'Google ВНТУ' : 'JetIQ ВНТУ';
      const sub = `${a.groupName} · ${a.email || a.jetiqUserId || providerBadge}`;
      return (
        `<div class="saved-account-chip" data-saved-id="${escapeHtml(a.id)}">` +
          `<div class="saved-account-meta">` +
            `<span class="saved-account-name">🎓 ${escapeHtml(a.displayName)}</span>` +
            `<span class="saved-account-sub">${escapeHtml(sub)}</span>` +
          `</div>` +
          `<div style="display:flex;align-items:center;gap:0.35rem;">` +
            `<span class="card-badge-mini">${escapeHtml(providerBadge)}</span>` +
            `<button type="button" class="btn-remove-saved-acct" data-remove-id="${escapeHtml(a.id)}" title="Прибрати акаунт зі списку">✕</button>` +
          `</div>` +
        `</div>`
      );
    })
    .join('');

  listEl.querySelectorAll('.btn-remove-saved-acct').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeSavedAccountFromSwitcher(btn.getAttribute('data-remove-id'));
    });
  });

  listEl.querySelectorAll('.saved-account-chip').forEach((chip) => {
    chip.addEventListener('click', async () => {
      const id = chip.getAttribute('data-saved-id');
      const acct = getSavedAccountsList().find((x) => x.id === id);
      if (!acct) return;
      if (acct.authMethod === 'google' && acct.email) {
        await handleGoogleLogin(acct.email, acct.displayName, undefined, acct.groupName);
      } else {
        await handleJetIQLogin(acct.jetiqUserId || '01-26-061', 'sso', acct.displayName, acct.groupName);
      }
    });
  });
}

function resetClientAccountRuntimeState() {
  cachedSubjectsList = [];
  cachedPreparedQuizzes = null;
  cachedResultsHistory = [];
  cachedScheduleData = null;
  activeAccountSm2Cards = {};
  masteredCards.clear();
  hardCards.clear();
  reportAttachments = [];
  if (typeof renderReportAttachments === 'function') renderReportAttachments();

  ['rep-theme', 'rep-ai-notes', 'rep-goal', 'rep-content', 'rep-control-questions', 'rep-conclusion'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

function hydrateReportDraftForActiveAccount(cloudDraft) {
  let draft = cloudDraft && Object.keys(cloudDraft).length > 0 ? cloudDraft : null;
  if (!draft) {
    try {
      draft = JSON.parse(localStorage.getItem(getScopedDraftKey()) || 'null');
    } catch {
      draft = null;
    }
  }
  ['rep-theme', 'rep-ai-notes', 'rep-goal', 'rep-content', 'rep-control-questions', 'rep-conclusion'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.value = (draft && typeof draft[id] === 'string') ? draft[id] : '';
    }
  });
  if (typeof syncReportTitlePreview === 'function') {
    syncReportTitlePreview();
  }
}

function applyAccountSyncSnapshot(data) {
  if (!data || !data.student) return;
  const incomingId = data.student.id || '';
  if (incomingId && activeAccountId && incomingId !== activeAccountId) {
    resetClientAccountRuntimeState();
  }
  activeAccountId = incomingId;
  if (typeof data.syncRevision === 'number') {
    activeSyncRevision = data.syncRevision;
  }

  localStorage.setItem('studyflow_user', JSON.stringify(data.student));
  saveAccountToDeviceSwitcher(data.student);
  updateStudentUI(data.student, data.game);

  if (data.sm2Cards && typeof data.sm2Cards === 'object') {
    activeAccountSm2Cards = data.sm2Cards;
  }

  if (data.preferences && typeof data.preferences === 'object') {
    if (data.preferences.subgroup) {
      selectedScheduleSubgroup = data.preferences.subgroup;
    }
    if (typeof data.preferences.cramMode === 'boolean') {
      window.__isCramMode = data.preferences.cramMode;
      document.getElementById('fc-cram-mode-btn')?.classList.toggle('btn-primary', Boolean(window.__isCramMode));
    }
  }

  if (data.labDraft !== undefined) {
    hydrateReportDraftForActiveAccount(data.labDraft);
  }

  if (Array.isArray(data.results)) {
    cachedResultsHistory = data.results;
    if (typeof renderFilteredResultsTable === 'function') renderFilteredResultsTable();
    if (typeof renderResultsAnalyticsChart === 'function') renderResultsAnalyticsChart(cachedResultsHistory);
  }

  const syncDot = document.getElementById('student-sync-dot');
  const syncTxt = document.getElementById('account-sync-status-text');
  const syncRev = document.getElementById('account-sync-rev-badge');
  const timeStr = new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (syncDot) syncDot.title = `Синхронізовано о ${timeStr} (rev ${activeSyncRevision || 1})`;
  if (syncTxt) syncTxt.textContent = `☁️ Синхронізовано о ${timeStr}`;
  if (syncRev) syncRev.textContent = `rev ${activeSyncRevision || 1}`;
}

async function syncAccountFromServer(silent = true) {
  if (localStorage.getItem('studyflow_logged_in') !== 'true') return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/account/sync`);
    if (res.status === 401) {
      localStorage.removeItem('studyflow_logged_in');
      localStorage.removeItem('studyflow_session_token');
      localStorage.removeItem('studyflow_user');
      resetClientAccountRuntimeState();
      showLoginForm();
      return null;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    lastSyncPullMs = Date.now();
    applyAccountSyncSnapshot(data);
    if (!silent) {
      showToast('☁️ Дані облікового запису синхронізовано з хмарою', 'success', 2000);
    }
    return data;
  } catch (err) {
    if (!silent) {
      showToast(`⚠️ Помилка синхронізації: ${err.message}`, 'warning');
    }
    return null;
  }
}

function pushAccountSyncPatch(patch, immediate = false) {
  if (localStorage.getItem('studyflow_logged_in') !== 'true') return Promise.resolve(null);
  const sendNow = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/account/sync`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return null;
      const data = await res.json();
      applyAccountSyncSnapshot(data);
      broadcastAccountSync('account_updated');
      return data;
    } catch {
      return null;
    }
  };

  if (immediate) {
    if (cloudPatchDebounce) clearTimeout(cloudPatchDebounce);
    return sendNow();
  }
  if (cloudPatchDebounce) clearTimeout(cloudPatchDebounce);
  cloudPatchDebounce = setTimeout(sendNow, 650);
  return Promise.resolve(null);
}

async function initStudentProfile() {
  return syncAccountFromServer(true);
}

function updateStudentUI(student, game) {
  const nameEl = document.getElementById('student-name');
  const groupEl = document.getElementById('student-group');
  const xpBadge = document.getElementById('student-xp-badge');
  const streakBadge = document.getElementById('student-streak-badge');
  const semBadge = document.getElementById('subjects-semester-badge');

  if (nameEl && student.displayName) nameEl.textContent = student.displayName;
  if (groupEl && student.groupName) groupEl.textContent = student.groupName;
  if (semBadge) {
    semBadge.textContent = `Група ${student.groupName || 'ВНТУ'} • ${student.semester || 'Поточний семестр'}`;
  }

  // Always synchronize Lab Report Studio student name & group to active account!
  const repStudentEl = document.getElementById('rep-student-name');
  const repGroupEl = document.getElementById('rep-group-name');
  if (repStudentEl && student.displayName) repStudentEl.value = student.displayName;
  if (repGroupEl && student.groupName) repGroupEl.value = student.groupName;
  if (typeof syncReportTitlePreview === 'function') {
    syncReportTitlePreview();
  }

  // Update Account Modal summary fields if present
  const modalEmail = document.getElementById('acct-modal-email');
  const modalXp = document.getElementById('acct-modal-xp');
  if (modalEmail) modalEmail.textContent = student.email || student.jetiqUserId || student.id || '—';

  if (game) {
    if (xpBadge) {
      xpBadge.textContent = `⭐ ${game.totalXp || 0} XP · L${game.level || 1}`;
    }
    if (streakBadge) {
      streakBadge.textContent = `🔥 ${game.streakDays || 1} дн.`;
    }
    if (modalXp) {
      modalXp.textContent = `⭐ ${game.totalXp || 0} XP · Рівень ${game.level || 1} · 🔥 ${game.streakDays || 1} дн.`;
    }
  }
}

function initAccountProfileModal() {
  const pill = document.getElementById('student-pill');
  const modal = document.getElementById('account-profile-modal');
  const closeBtn = document.getElementById('btn-close-account-modal');
  if (!pill || !modal) return;

  const openModal = () => {
    try {
      const saved = JSON.parse(localStorage.getItem('studyflow_user') || 'null');
      if (saved) {
        const n = document.getElementById('acct-edit-name');
        const g = document.getElementById('acct-edit-group');
        const s = document.getElementById('acct-edit-subgroup');
        if (n) n.value = saved.displayName || '';
        if (g) g.value = saved.groupName || '';
        if (s) s.value = selectedScheduleSubgroup || 'all';
      }
    } catch {}
    modal.style.display = 'flex';
  };

  const closeModal = () => {
    modal.style.display = 'none';
  };

  pill.addEventListener('click', openModal);
  pill.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openModal();
    }
  });
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  document.getElementById('btn-acct-save-sync')?.addEventListener('click', async () => {
    const displayName = document.getElementById('acct-edit-name')?.value?.trim() || '';
    const groupName = document.getElementById('acct-edit-group')?.value?.trim() || '';
    const subgroup = document.getElementById('acct-edit-subgroup')?.value || 'all';
    if (!displayName || !groupName) {
      showToast('Заповніть ПІБ та академічну групу', 'warning');
      return;
    }
    selectedScheduleSubgroup = subgroup;
    await pushAccountSyncPatch(
      { displayName, groupName, preferences: { subgroup } },
      true
    );
    await loadSubjects();
    loadStudentScheduleSummary(true);
    closeModal();
    StudyFlowSound.good();
    showToast('✅ Профіль та параметри синхронізовано на всіх ваших сесіях!', 'success', 2600);
  });

  document.getElementById('btn-acct-pull-sync')?.addEventListener('click', async () => {
    await syncAccountFromServer(false);
    await loadSubjects();
    await loadResultsTable();
  });

  document.getElementById('btn-acct-switch-logout')?.addEventListener('click', () => {
    closeModal();
    document.getElementById('btn-logout')?.click();
  });

  // Auto-sync when tab regains focus or another tab updates session
  window.addEventListener('focus', () => {
    if (Date.now() - lastSyncPullMs > 5000 && localStorage.getItem('studyflow_logged_in') === 'true') {
      syncAccountFromServer(true);
    }
  });
}

/* ==========================================================================
   3. SECTION: «Мої предмети» (TASK-Q-06)
   ========================================================================== */

let currentDisciplineId = 'disc_prog';
let currentDisciplineTitle = 'Програмування та алгоритмічні мови';
let preparedQuizzes = null;
let currentQuizKind = 'quick';
let cachedSubjectsList = [];

async function initSubjectsModule() {
  if (localStorage.getItem('studyflow_logged_in') === 'true') {
    await loadSubjects();
  }

  // Delegate click for "Підготуватися" / "Згенерувати квіз"
  document.addEventListener('click', (e) => {
    const target = e.target.closest('.btn-prepare-trigger');
    if (target) {
      const subjectId = target.getAttribute('data-subject-id');
      const subjectTitle = target.getAttribute('data-subject-title') || 'Дисципліна';
      prepareSubjectQuiz(subjectId, subjectTitle, true);
    }
  });
}

async function loadSubjects() {
  const grid = document.getElementById('subjects-grid');
  if (!grid) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/subjects`);
    if (!res.ok) throw new Error('Subjects load error');
    const data = await res.json();

    if (data && Array.isArray(data.subjects) && data.subjects.length > 0) {
      cachedSubjectsList = data.subjects;
      renderSubjectsGrid(data.subjects);
      populatePrepDisciplineDropdown(data.subjects);
      if (typeof populateReportDisciplines === 'function') {
        populateReportDisciplines(data.subjects);
      }

      // Auto-load initial quiz for the weakest subject (or shared URL ?subject=...&topic=...)
      try {
        const qp = new URLSearchParams(window.location.search);
        const sharedSubj = qp.get('subject');
        const sharedTopic = qp.get('topic');
        if (sharedSubj && !window.__sfSharedHandled) {
          window.__sfSharedHandled = true;
          const targetSubj = data.subjects.find((s) => s.id === sharedSubj) || data.subjects[0];
          if (sharedTopic) {
            navigateToPage('page-prep');
            launchSubjectTopicQuiz(targetSubj.id, targetSubj.title, sharedTopic);
            return;
          }
          prepareSubjectQuiz(targetSubj.id, targetSubj.title, true);
          return;
        }
      } catch {}

      if (!cachedPreparedQuizzes) {
        prepareSubjectQuiz(data.subjects[0].id, data.subjects[0].title, false);
      }
    }
  } catch (err) {
    console.warn('loadSubjects error:', err);
  }
}

function renderSubjectsGrid(subjects) {
  const grid = document.getElementById('subjects-grid');
  if (!grid) return;

  // Dynamic weak-subjects banner (no hardcoded demo text)
  const weakAlert = document.getElementById('weak-subjects-alert');
  if (weakAlert) {
    const weak = subjects.filter((s) => s.isWeak);
    if (weak.length === 0) {
      weakAlert.style.display = 'none';
    } else {
      weakAlert.style.display = '';
      const list = weak.slice(0, 2).map((s) => `«${escapeHtml(s.title)}» (${escapeHtml(s.score)} б.)`).join(' та ');
      weakAlert.innerHTML =
        `<span class="alert-icon">⚠️</span><div><strong>Увага: ${weak.length} ${weak.length === 1 ? 'предмет потребує' : 'предмети потребують'} підтягування балів!</strong>` +
        `<p class="alert-subtext">Почніть підготовку з ${list}, щоб підняти поточний рейтинг.</p></div>`;
    }
  }

  const frag = document.createDocumentFragment();
  subjects.forEach((s) => {
    const card = document.createElement('div');
    card.className = `subject-card ${s.isWeak ? 'is-weak' : ''}`;
    card.setAttribute('data-subject-id', s.id);

    const ectsBadge = s.ectsGrade ? `<span class="ects-pill">${s.ectsGrade}</span>` : '';
    const mod1Text = (s.sum1 !== null && s.sum1 !== undefined) ? `${s.sum1}/${s.max1 || 45}` : '28/45';
    const mod2Text = (s.sum2 !== null && s.sum2 !== undefined) ? `${s.sum2}/${s.max2 || 55}` : '30/55';
    const controlLabel = s.controlForm || 'Модулі';

    card.innerHTML = `
      <div class="subject-card-header">
        <span class="subject-badge ${s.isWeak ? 'badge-weak' : 'badge-good'}">
          ${s.isWeak ? 'Слабкий предмет ⚠️' : (s.score >= 85 ? 'Високий бал ✨' : 'Стабільний рівень')}
        </span>
        <div class="subject-score-wrapper">
          <span class="subject-score">${s.score} / 100</span>
          ${ectsBadge}
        </div>
      </div>
      <h3 class="subject-title">${escapeHtml(s.title)}</h3>
      <p class="subject-teacher">👨‍🏫 ${escapeHtml(s.teacher)} · ${escapeHtml(s.department)}</p>
      <div class="subject-progress-bg">
        <div class="subject-progress-fill ${s.isWeak ? 'fill-weak' : 'fill-good'}" style="width: ${s.progressPercent}%;"></div>
      </div>
      
      <!-- Modular Points Breakdown -->
      <div class="subject-modules-row" style="display:flex; justify-content:space-between; font-size:0.8rem; color:var(--color-text-muted); margin-bottom:0.5rem; background:#f8fafc; padding:4px 8px; border-radius:6px;">
        <span>М1: <strong>${mod1Text} б.</strong></span>
        <span>М2: <strong>${mod2Text} б.</strong></span>
        <span>${escapeHtml(controlLabel)}</span>
      </div>

      <div class="subject-meta-row">
        <span>${s.weakTopics && s.weakTopics.length > 0 ? 'Слабкі теми: ' + escapeHtml(s.weakTopics.slice(0, 2).join(', ')) : 'Всі теми опрацьовано'}</span>
        <span class="bank-tag">Квізи 10 / 15 / 25</span>
      </div>
      <div class="subject-actions-row" style="flex-wrap: wrap;">
        <button type="button" class="btn ${s.isWeak ? 'btn-primary' : 'btn-outline'} btn-prepare-trigger" data-subject-id="${escapeHtml(s.id)}" data-subject-title="${escapeHtml(s.title)}">
          🎯 Квіз
        </button>
        <button type="button" class="btn btn-outline btn-materials-trigger" data-subject-id="${escapeHtml(s.id)}" data-subject-title="${escapeHtml(s.title)}">
          📁 Матеріали (${s.materialsCount || 0})
        </button>
        <button type="button" class="btn btn-outline btn-report-trigger" data-subject-id="${escapeHtml(s.id)}" data-subject-title="${escapeHtml(s.title)}" title="Сформувати звіт ЛР у DOCX або PDF за стандартом ВНТУ">
          📝 Звіт ЛР
        </button>
      </div>
    `;

    frag.appendChild(card);
  });

  grid.innerHTML = '';
  grid.appendChild(frag);
}

function populatePrepDisciplineDropdown(subjects) {
  const dropdown = document.getElementById('prep-subject-dropdown');
  if (!dropdown || subjects.length === 0) return;

  dropdown.innerHTML = '';
  subjects.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    const ectsPart = s.ectsGrade ? ` [ECTS: ${s.ectsGrade}]` : '';
    const weakPart = s.isWeak ? ' ⚠️ Слабкий' : '';
    opt.textContent = `${s.title} (${s.score} б.${ectsPart}${weakPart})`;
    if (s.id === currentDisciplineId) {
      opt.selected = true;
    }
    dropdown.appendChild(opt);
  });

  const selected = subjects.find((s) => s.id === currentDisciplineId) || subjects[0];
  if (selected) {
    updatePrepDisciplineBanner(selected);
  }
}

function updatePrepDisciplineBanner(d) {
  const scorePill = document.getElementById('prep-selected-score-pill');
  const teacherEl = document.getElementById('prep-detail-teacher');
  const mod1El = document.getElementById('prep-detail-mod1');
  const mod2El = document.getElementById('prep-detail-mod2');
  const controlEl = document.getElementById('prep-detail-control');

  if (scorePill) {
    const ects = d.ectsGrade ? ` · ECTS: ${d.ectsGrade}` : '';
    scorePill.textContent = `Поточний бал: ${d.score} / 100${ects}`;
  }
  if (teacherEl) teacherEl.textContent = d.teacher || 'Кафедра АІІТ';
  if (mod1El) mod1El.textContent = (d.sum1 !== null && d.sum1 !== undefined) ? `${d.sum1} / ${d.max1 || 45} б.` : '28 / 45 б.';
  if (mod2El) mod2El.textContent = (d.sum2 !== null && d.sum2 !== undefined) ? `${d.sum2} / ${d.max2 || 55} б.` : '30 / 55 б.';
  if (controlEl) controlEl.textContent = d.controlForm || 'Модулі / Колоквіум';
}

/* ==========================================================================
   Sound Feedback Engine (Web Audio API — Zero external asset dependencies)
   ========================================================================== */
const StudyFlowSound = (() => {
  let ctx = null;
  let isMuted = localStorage.getItem('studyflow_sound_enabled') === 'false';

  function getAudioCtx() {
    if (!ctx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, type = 'sine', duration = 0.1, gainVal = 0.08) {
    if (isMuted) return;
    try {
      const audio = getAudioCtx();
      if (!audio) return;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audio.currentTime);
      gain.gain.setValueAtTime(gainVal, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + duration);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + duration);
    } catch {
      // Audio autoplay policy fallback
    }
  }

  return {
    isMuted() { return isMuted; },
    toggleMute() {
      isMuted = !isMuted;
      localStorage.setItem('studyflow_sound_enabled', (!isMuted).toString());
      return isMuted;
    },
    flip() {
      playTone(280, 'triangle', 0.07, 0.05);
    },
    hint() {
      playTone(520, 'sine', 0.12, 0.07);
    },
    again() {
      playTone(180, 'sawtooth', 0.18, 0.08);
    },
    hard() {
      playTone(320, 'triangle', 0.14, 0.08);
    },
    good() {
      playTone(580, 'sine', 0.12, 0.09);
      setTimeout(() => playTone(880, 'sine', 0.15, 0.09), 70);
    },
    easy() {
      playTone(660, 'sine', 0.1, 0.09);
      setTimeout(() => playTone(990, 'sine', 0.12, 0.09), 65);
      setTimeout(() => playTone(1320, 'sine', 0.22, 0.1), 130);
    },
    shuffle() {
      playTone(400, 'sine', 0.06, 0.04);
      setTimeout(() => playTone(450, 'sine', 0.06, 0.04), 40);
    },
    fanfare() {
      playTone(523.25, 'triangle', 0.15, 0.1);
      setTimeout(() => playTone(659.25, 'triangle', 0.15, 0.1), 120);
      setTimeout(() => playTone(783.99, 'triangle', 0.2, 0.1), 240);
      setTimeout(() => playTone(1046.50, 'triangle', 0.35, 0.12), 360);
    }
  };
})();

/* ==========================================================================
   4. SECTION: Interactive Multiple-Choice Quiz Arena & SM-2 Flashcards Engine
   ========================================================================== */

let activePrepMode = 'quiz'; // 'quiz' | 'flashcards'
let cachedPreparedQuizzes = null; // { quick, focus, exam }
let quizState = {
  quizId: null,
  title: '',
  kind: 'quick',
  isMaterialQuiz: false,
  materialTitle: '',
  questions: [],
  currentIndex: 0,
  answers: [], // { questionId, selectedOptionIndex, correctOptionIndex, isCorrect, topic, question, options, explanation }
  answeredCurrent: false,
  combo: 0,
  sessionXp: 0,
  startedAtMs: 0,
  timerEnabled: true,
  secondsLeft: 45,
  timerInterval: null,
};

let cardDeck = [];
let originalDeck = [];
let currentCardIndex = 0;
let sessionXp = 0;
const masteredCards = new Set();
const hardCards = new Set();
let isHintShown = false;
let isFilterHardOnly = false;

function switchPrepMode(mode) {
  activePrepMode = mode === 'flashcards' ? 'flashcards' : 'quiz';
  const quizWrapper = document.getElementById('quiz-arena-wrapper');
  const fcWrapper = document.getElementById('flashcards-arena-wrapper');
  const btnQuiz = document.getElementById('btn-mode-quiz');
  const btnFc = document.getElementById('btn-mode-flashcards');

  if (activePrepMode === 'quiz') {
    if (quizWrapper) quizWrapper.style.display = 'flex';
    if (fcWrapper) fcWrapper.style.display = 'none';
    btnQuiz?.classList.add('active');
    btnQuiz?.setAttribute('aria-selected', 'true');
    btnFc?.classList.remove('active');
    btnFc?.setAttribute('aria-selected', 'false');
  } else {
    stopQuizTimer();
    if (quizWrapper) quizWrapper.style.display = 'none';
    if (fcWrapper) fcWrapper.style.display = 'block';
    btnFc?.classList.add('active');
    btnFc?.setAttribute('aria-selected', 'true');
    btnQuiz?.classList.remove('active');
    btnQuiz?.setAttribute('aria-selected', 'false');
  }
}

function stopQuizTimer() {
  if (quizState.timerInterval) {
    clearInterval(quizState.timerInterval);
    quizState.timerInterval = null;
  }
}

function startQuestionTimer() {
  stopQuizTimer();
  const pill = document.getElementById('quiz-timer-pill');
  if (!quizState.timerEnabled) {
    if (pill) {
      pill.textContent = '⏱️ Без ліміту';
      pill.classList.remove('timer-warning');
    }
    return;
  }

  quizState.secondsLeft = 45;
  const renderTimer = () => {
    if (!pill) return;
    const secs = Math.max(0, quizState.secondsLeft);
    pill.textContent = `⏱️ 00:${String(secs).padStart(2, '0')}`;
    if (secs <= 10) pill.classList.add('timer-warning');
    else pill.classList.remove('timer-warning');
  };

  renderTimer();
  quizState.timerInterval = setInterval(() => {
    if (quizState.answeredCurrent || activePrepMode !== 'quiz' || !document.getElementById('page-prep')?.classList.contains('active')) {
      stopQuizTimer();
      return;
    }
    quizState.secondsLeft -= 1;
    renderTimer();
    if (quizState.secondsLeft <= 0) {
      stopQuizTimer();
      handleQuizOptionSelect(-1, true); // Timed out
    }
  }, 1000);
}

function startInteractiveQuiz(quizObj, options = {}) {
  const questions = Array.isArray(quizObj?.questions) ? quizObj.questions : [];
  if (questions.length === 0) {
    showToast('Немає питань для запуску квізу', 'warning');
    return;
  }

  stopQuizTimer();
  quizState = {
    quizId: quizObj.id || `quiz_${Date.now()}`,
    title: quizObj.title || `${currentDisciplineTitle} — Квіз`,
    kind: options.kind || quizObj.kind || 'quick',
    isMaterialQuiz: Boolean(options.isMaterialQuiz),
    materialTitle: options.materialTitle || '',
    questions: questions.map((q, idx) => ({ ...q, id: q.id || idx + 1 })),
    currentIndex: 0,
    answers: [],
    answeredCurrent: false,
    combo: 0,
    sessionXp: 0,
    startedAtMs: Date.now(),
    timerEnabled: quizState.timerEnabled,
    secondsLeft: 45,
    timerInterval: null,
  };

  // Sync kind pills UI
  document.querySelectorAll('.quiz-kind-pill').forEach((p) => {
    p.classList.toggle('active', !quizState.isMaterialQuiz && p.getAttribute('data-quiz-kind') === quizState.kind);
  });

  // Material banner
  const matBanner = document.getElementById('quiz-material-banner');
  const matBannerTitle = document.getElementById('quiz-material-banner-title');
  if (matBanner) {
    if (quizState.isMaterialQuiz && quizState.materialTitle) {
      matBanner.style.display = 'flex';
      if (matBannerTitle) matBannerTitle.textContent = quizState.materialTitle;
    } else {
      matBanner.style.display = 'none';
    }
  }

  const activeView = document.getElementById('quiz-active-view');
  const resultsView = document.getElementById('quiz-results-view');
  if (activeView) activeView.style.display = 'flex';
  if (resultsView) resultsView.style.display = 'none';

  const desc = document.getElementById('prep-section-desc');
  if (desc) {
    if (quizState.isMaterialQuiz && quizState.materialTitle) {
      desc.innerHTML = `Дисципліна: <strong>${escapeHtml(currentDisciplineTitle)}</strong> · Прицільний квіз за матеріалом «${escapeHtml(quizState.materialTitle)}»:`;
    } else if (currentDisciplineTitle) {
      desc.innerHTML = `Обрано дисципліну: <strong>${escapeHtml(currentDisciplineTitle)}</strong>. Проходьте інтерактивний квіз або закріплюйте матеріал у флеш-картках SM-2:`;
    }
  }

  renderCurrentQuizQuestion();
}

function renderCurrentQuizQuestion() {
  const q = quizState.questions[quizState.currentIndex];
  const total = quizState.questions.length;
  if (!q || total === 0) return;

  quizState.answeredCurrent = false;

  // HUD updates
  const counterEl = document.getElementById('quiz-counter-badge');
  const topicEl = document.getElementById('quiz-topic-badge');
  const liveScoreEl = document.getElementById('quiz-live-score');
  const comboEl = document.getElementById('quiz-combo-badge');
  const xpEl = document.getElementById('quiz-xp-live');

  const correctSoFar = quizState.answers.filter((a) => a.isCorrect).length;
  if (counterEl) counterEl.textContent = `Питання ${quizState.currentIndex + 1} з ${total}`;
  if (topicEl) topicEl.textContent = q.topic || currentDisciplineTitle || 'Тема курсу';
  if (liveScoreEl) liveScoreEl.textContent = `✅ ${correctSoFar} / ${quizState.answers.length}`;
  if (xpEl) xpEl.textContent = `⭐ +${quizState.sessionXp} XP`;
  if (comboEl) {
    if (quizState.combo >= 2) {
      comboEl.style.display = 'inline-flex';
      comboEl.textContent = `🔥 Комбо x${quizState.combo}`;
    } else {
      comboEl.style.display = 'none';
    }
  }

  // Segmented progress bar
  const segContainer = document.getElementById('quiz-progress-segments');
  if (segContainer) {
    let segHtml = '';
    for (let i = 0; i < total; i++) {
      let cls = 'quiz-seg';
      if (i < quizState.answers.length) {
        cls += quizState.answers[i].isCorrect ? ' seg-correct' : ' seg-wrong';
      } else if (i === quizState.currentIndex) {
        cls += ' seg-current';
      }
      segHtml += `<span class="${cls}"></span>`;
    }
    segContainer.innerHTML = segHtml;
  }

  // Question prompt
  const qTextEl = document.getElementById('quiz-question-text');
  if (qTextEl) qTextEl.textContent = q.question;

  // Options A, B, C, D
  const optionsGrid = document.getElementById('quiz-options-grid');
  const letters = ['A', 'B', 'C', 'D'];
  if (optionsGrid) {
    optionsGrid.innerHTML = '';
    const frag = document.createDocumentFragment();
    (q.options || []).forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.setAttribute('data-option-index', String(idx));
      btn.innerHTML =
        `<span class="quiz-option-letter">${letters[idx] || idx + 1}</span>` +
        `<span class="quiz-option-text">${escapeHtml(optText)}</span>`;
      btn.addEventListener('click', () => handleQuizOptionSelect(idx, false));
      frag.appendChild(btn);
    });
    optionsGrid.appendChild(frag);
  }

  // Hide feedback panel
  const feedbackPanel = document.getElementById('quiz-feedback-panel');
  if (feedbackPanel) {
    feedbackPanel.style.display = 'none';
    feedbackPanel.classList.remove('feedback-correct', 'feedback-wrong');
  }
  document.getElementById('btn-quiz-like')?.classList.remove('rated');
  document.getElementById('btn-quiz-dislike')?.classList.remove('rated');

  startQuestionTimer();
}

function handleQuizOptionSelect(selectedIndex, timedOut = false) {
  if (quizState.answeredCurrent) return;
  const q = quizState.questions[quizState.currentIndex];
  if (!q) return;

  stopQuizTimer();
  quizState.answeredCurrent = true;

  const isCorrect = !timedOut && selectedIndex === q.correctOptionIndex;
  if (isCorrect) {
    quizState.combo += 1;
    const bonus = quizState.combo >= 3 ? 5 : 0;
    quizState.sessionXp += 15 + bonus;
    StudyFlowSound.good();
  } else {
    quizState.combo = 0;
    StudyFlowSound.again();
  }

  quizState.answers.push({
    questionId: q.id || quizState.currentIndex + 1,
    selectedOptionIndex: selectedIndex,
    correctOptionIndex: q.correctOptionIndex,
    isCorrect,
    topic: q.topic || currentDisciplineTitle,
    question: q.question,
    options: q.options || [],
    explanation: q.explanation || '',
    sourceQuote: q.sourceQuote || '',
  });

  // Update option buttons visual state
  const optionBtns = document.querySelectorAll('#quiz-options-grid .quiz-option-btn');
  optionBtns.forEach((btn) => {
    const idx = Number(btn.getAttribute('data-option-index'));
    btn.disabled = true;
    if (idx === q.correctOptionIndex) {
      btn.classList.add('opt-correct');
    } else if (idx === selectedIndex && !isCorrect) {
      btn.classList.add('opt-wrong');
    } else {
      btn.classList.add('opt-dimmed');
    }
  });

  // Update HUD score & progress segment immediately
  const correctSoFar = quizState.answers.filter((a) => a.isCorrect).length;
  const liveScoreEl = document.getElementById('quiz-live-score');
  const xpEl = document.getElementById('quiz-xp-live');
  const comboEl = document.getElementById('quiz-combo-badge');
  if (liveScoreEl) liveScoreEl.textContent = `✅ ${correctSoFar} / ${quizState.answers.length}`;
  if (xpEl) xpEl.textContent = `⭐ +${quizState.sessionXp} XP`;
  if (comboEl) {
    if (quizState.combo >= 2) {
      comboEl.style.display = 'inline-flex';
      comboEl.textContent = `🔥 Комбо x${quizState.combo}`;
    } else {
      comboEl.style.display = 'none';
    }
  }

  const segs = document.querySelectorAll('#quiz-progress-segments .quiz-seg');
  const curSeg = segs[quizState.currentIndex];
  if (curSeg) {
    curSeg.classList.remove('seg-current');
    curSeg.classList.add(isCorrect ? 'seg-correct' : 'seg-wrong');
  }

  // Reveal feedback & explanation panel
  const feedbackPanel = document.getElementById('quiz-feedback-panel');
  const verdictEl = document.getElementById('quiz-verdict-badge');
  const expEl = document.getElementById('quiz-explanation-text');
  const srcEl = document.getElementById('quiz-source-quote');
  const nextBtn = document.getElementById('btn-quiz-next');

  if (feedbackPanel) {
    feedbackPanel.style.display = 'flex';
    feedbackPanel.classList.add(isCorrect ? 'feedback-correct' : 'feedback-wrong');
  }
  if (verdictEl) {
    if (timedOut) {
      verdictEl.textContent = '⏱️ Час вийшов! Правильний варіант виділено зеленим.';
    } else if (isCorrect) {
      const bonusTxt = quizState.combo >= 3 ? ` (+5 XP комбо!)` : '';
      verdictEl.textContent = `✅ Правильно! +15 XP${bonusTxt}`;
    } else {
      verdictEl.textContent = '❌ Неправильна відповідь. Перегляньте пояснення нижче:';
    }
  }
  if (expEl) expEl.textContent = q.explanation || 'Пояснення наведене у матеріалах курсу ВНТУ.';
  if (srcEl) srcEl.textContent = q.sourceQuote || `Навчальний курс ВНТУ «${currentDisciplineTitle}»`;

  const isLast = quizState.currentIndex >= quizState.questions.length - 1;
  if (nextBtn) {
    nextBtn.textContent = isLast ? 'Завершити квіз і переглянути результат 🏁' : 'Наступне питання ➡';
  }
}

function advanceQuizQuestion() {
  if (!quizState.answeredCurrent) return;
  if (quizState.currentIndex < quizState.questions.length - 1) {
    quizState.currentIndex += 1;
    renderCurrentQuizQuestion();
  } else {
    finishInteractiveQuiz();
  }
}

async function finishInteractiveQuiz() {
  stopQuizTimer();
  const activeView = document.getElementById('quiz-active-view');
  const resultsView = document.getElementById('quiz-results-view');
  if (activeView) activeView.style.display = 'none';
  if (resultsView) {
    resultsView.style.display = 'flex';
    resultsView.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  const total = Math.max(1, quizState.answers.length);
  const correctCount = quizState.answers.filter((a) => a.isCorrect).length;
  const pct = Math.round((correctCount / total) * 100);
  const durationSeconds = Math.max(1, Math.round((Date.now() - quizState.startedAtMs) / 1000));
  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;

  // Local immediate ECTS calculation before server confirms
  const localEcts = pct >= 90 ? 'A' : pct >= 82 ? 'B' : pct >= 74 ? 'C' : pct >= 64 ? 'D' : pct >= 60 ? 'E' : pct >= 35 ? 'FX' : 'F';

  const ectsEl = document.getElementById('quiz-res-ects');
  const ectsCircle = document.getElementById('quiz-res-ects-circle');
  const headlineEl = document.getElementById('quiz-res-headline');
  const subtitleEl = document.getElementById('quiz-res-subtitle');
  const scoreEl = document.getElementById('quiz-res-score');
  const pctEl = document.getElementById('quiz-res-pct');
  const xpEl = document.getElementById('quiz-res-xp');
  const timeEl = document.getElementById('quiz-res-time');

  if (ectsEl) ectsEl.textContent = localEcts;
  if (ectsCircle) {
    ectsCircle.classList.remove('ects-pass', 'ects-fail');
    ectsCircle.classList.add(pct >= 60 ? 'ects-pass' : 'ects-fail');
  }
  if (headlineEl) {
    headlineEl.textContent = pct >= 82 ? '🏆 Блискучий результат!' : pct >= 60 ? '✅ Квіз успішно складено!' : '⚠️ Потрібне додаткове повторення';
  }
  if (subtitleEl) subtitleEl.textContent = `${quizState.title} · Оцінка за шкалою ECTS: ${localEcts}`;
  if (scoreEl) scoreEl.textContent = `${correctCount} / ${total}`;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (xpEl) xpEl.textContent = `+${quizState.sessionXp} XP`;
  if (timeEl) timeEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  // Build weak topics & detailed mistake review list
  const mistakes = quizState.answers.filter((a) => !a.isCorrect);
  const weakBox = document.getElementById('quiz-res-weak-box');
  const weakPills = document.getElementById('quiz-res-weak-topics');
  const mistakesSection = document.getElementById('quiz-res-mistakes-section');
  const mistakesList = document.getElementById('quiz-res-mistakes-list');
  const retryMistakesBtn = document.getElementById('btn-quiz-retry-mistakes');

  if (mistakes.length > 0) {
    const uniqueTopics = [...new Set(mistakes.map((m) => m.topic).filter(Boolean))];
    if (weakBox && weakPills) {
      weakBox.style.display = 'block';
      weakPills.innerHTML = uniqueTopics.map((t) => `<span class="quiz-weak-pill">${escapeHtml(t)}</span>`).join('');
    }
    if (mistakesSection && mistakesList) {
      mistakesSection.style.display = 'flex';
      const letters = ['A', 'B', 'C', 'D'];
      mistakesList.innerHTML = mistakes
        .map((m) => {
          const userAns = m.selectedOptionIndex >= 0
            ? `${letters[m.selectedOptionIndex]}. ${m.options[m.selectedOptionIndex] || ''}`
            : 'Час вийшов (відповідь не обрано)';
          const rightAns = `${letters[m.correctOptionIndex]}. ${m.options[m.correctOptionIndex] || ''}`;
          return (
            `<div class="quiz-mistake-item">` +
              `<div class="quiz-mistake-q">❓ ${escapeHtml(m.question)}</div>` +
              `<div class="quiz-mistake-wrong">❌ Ваша відповідь: ${escapeHtml(userAns)}</div>` +
              `<div class="quiz-mistake-right">✅ Правильна відповідь: ${escapeHtml(rightAns)}</div>` +
              `<div class="quiz-mistake-exp">💡 ${escapeHtml(m.explanation)}</div>` +
            `</div>`
          );
        })
        .join('');
    }
    if (retryMistakesBtn) {
      retryMistakesBtn.style.display = 'inline-flex';
      retryMistakesBtn.textContent = `🔁 Відпрацювати помилки (${mistakes.length})`;
    }
    const mistakesAnkiBtn = document.getElementById('btn-quiz-mistakes-anki');
    if (mistakesAnkiBtn) {
      mistakesAnkiBtn.style.display = 'inline-flex';
      mistakesAnkiBtn.textContent = `📥 Помилки в Anki (${mistakes.length})`;
    }
  } else {
    if (weakBox) weakBox.style.display = 'none';
    if (mistakesSection) mistakesSection.style.display = 'none';
    if (retryMistakesBtn) retryMistakesBtn.style.display = 'none';
    const mistakesAnkiBtn = document.getElementById('btn-quiz-mistakes-anki');
    if (mistakesAnkiBtn) mistakesAnkiBtn.style.display = 'none';
  }

  StudyFlowSound.fanfare();

  // Submit to backend /api/quiz/submit for XP, streak, badges, and results history
  try {
    const res = await fetch(`${API_BASE_URL}/api/quiz/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        disciplineId: currentDisciplineId,
        quizId: quizState.quizId,
        quizTitle: quizState.title,
        quizKind: quizState.isMaterialQuiz ? 'material' : quizState.kind,
        durationSeconds,
        answers: quizState.answers.map((a) => ({
          questionId: a.questionId,
          selectedOptionIndex: a.selectedOptionIndex,
          isCorrect: a.isCorrect,
        })),
      }),
    });
    const data = await res.json();
    if (data && data.success) {
      const awardedXp = data.xpBreakdown?.finalAwardedXp ?? quizState.sessionXp;
      if (xpEl) xpEl.textContent = `+${awardedXp} XP`;
      if (ectsEl && data.ectsGrade) ectsEl.textContent = data.ectsGrade;
      if (subtitleEl && data.ectsGrade) {
        subtitleEl.textContent = `${quizState.title} · ECTS: ${data.ectsGrade} (${data.ectsLabel || ''})`;
      }
      showToast(`🎉 Квіз завершено: ${pct}% (ECTS ${data.ectsGrade || localEcts}) · +${awardedXp} XP!`, 'success', 3500);
      await initStudentProfile();
      broadcastAccountSync('account_updated');
      loadResultsTable();
      loadSubjects();
    }
  } catch (err) {
    console.warn('Quiz submit fallback:', err);
  }
}

async function rateCurrentQuizQuestion(rating) {
  const q = quizState.questions[quizState.currentIndex];
  if (!q) return;
  const qId = `${quizState.quizId}_${q.id || quizState.currentIndex + 1}`;
  document.getElementById('btn-quiz-like')?.classList.toggle('rated', rating === 'like');
  document.getElementById('btn-quiz-dislike')?.classList.toggle('rated', rating === 'dislike');

  try {
    await fetch(`${API_BASE_URL}/api/prep/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: qId, rating }),
    });
    showToast(rating === 'like' ? '👍 Дякуємо за оцінку питання!' : '👎 Зафіксовано. Питання буде перевірено.', 'info', 1800);
  } catch {
    // Non-blocking
  }
}

async function prepareSubjectQuiz(subjectId, subjectTitle, shouldScroll = true, forceNew = false) {
  currentDisciplineId = subjectId;
  currentDisciplineTitle = subjectTitle;

  // Synchronize dropdown
  const dropdown = document.getElementById('prep-subject-dropdown');
  if (dropdown && dropdown.value !== subjectId) {
    dropdown.value = subjectId;
  }

  // Synchronize banner
  const found = cachedSubjectsList.find((s) => s.id === subjectId);
  if (found) {
    updatePrepDisciplineBanner(found);
  }

  showToast(`⚡ Формуємо квіз та картки для «${subjectTitle}»...`, 'info', 1800);

  try {
    const res = await fetch(`${API_BASE_URL}/api/subjects/${encodeURIComponent(subjectId)}/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceNew: Boolean(forceNew) }),
    });
    if (!res.ok) throw new Error('Prepare error');
    const data = await res.json();

    // 1. Store & launch real Interactive Quiz Arena!
    if (data && data.quizzes) {
      cachedPreparedQuizzes = data.quizzes;
      const targetKind = ['quick', 'focus', 'exam'].includes(currentQuizKind) ? currentQuizKind : 'quick';
      const chosenQuiz = data.quizzes[targetKind] || data.quizzes.quick || data.quizzes.focus;
      if (chosenQuiz && Array.isArray(chosenQuiz.questions) && chosenQuiz.questions.length > 0) {
        startInteractiveQuiz(chosenQuiz, { kind: targetKind, isMaterialQuiz: false });
      }
    }

    // 2. Also prepare Flashcard SM-2 deck seamlessly in background
    let cards = [];
    if (data && Array.isArray(data.flashcards) && data.flashcards.length > 0) {
      cards = data.flashcards;
    } else if (data && data.quizzes) {
      const allQ = [
        ...(data.quizzes.quick?.questions || []),
        ...(data.quizzes.focus?.questions || []),
        ...(data.quizzes.exam?.questions || []),
      ];
      const seen = new Set();
      allQ.forEach((q, idx) => {
        if (!seen.has(q.question)) {
          seen.add(q.question);
          cards.push({
            id: `card_${subjectId}_${idx + 1}`,
            disciplineId: subjectId,
            disciplineTitle: subjectTitle,
            category: q.topic || 'Теорія лекцій ВНТУ',
            difficulty: idx < 5 ? 'Базовий рівень' : (idx < 12 ? 'Модульний рівень' : 'Підвищена складність'),
            front: q.question,
            back: q.options[q.correctOptionIndex] || q.explanation,
            explanation: q.explanation,
            sourceQuote: q.sourceQuote || `Навчальний курс ВНТУ «${subjectTitle}»`,
            hint: q.topic ? `Ключове поняття стосується теми: «${q.topic}»` : 'Пригадайте базові визначення лекційного курсу',
            repetitions: 0,
            easeFactor: 2.5,
            intervalDays: 0,
          });
        }
      });
    }

    if (cards.length > 0) {
      loadFlashcardDeck(cards, subjectTitle);
    }

    // Populate Topic Selector dropdown so students can take a quiz on a single topic!
    populatePrepTopicDropdown(data?.availableTopics || [], data?.analysisSummary?.clusters || []);

    // Render Discipline Material Analysis Summary Strip (analyzed materials + topic filter chips)
    renderPrepAnalysisStrip(data?.analysisSummary, subjectId, subjectTitle);

    if (shouldScroll) {
      switchPrepMode('quiz');
      navigateToPage('page-prep');
    }

    const qCount = quizState.questions.length;
    showToast(`🎯 Готово! Квіз (${qCount} питань) та ${cards.length} оптимізованих карток для «${subjectTitle}»`, 'success', 2500);
  } catch (err) {
    showToast(`Помилка завантаження підготовки: ${err.message}`, 'error');
  }
}

function populatePrepTopicDropdown(availableTopics, clusters) {
  const topicSelect = document.getElementById('prep-topic-dropdown');
  if (!topicSelect) return;

  const topics = Array.isArray(availableTopics) && availableTopics.length > 0
    ? availableTopics.map((t) => t.title)
    : (clusters || []).map((c) => c.name);

  let html = '<option value="">📚 Усі теми курсу (загальний зріз — 10/15/25 питань)</option>';
  const seen = new Set();
  topics.forEach((t) => {
    if (!t || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase());
    html += `<option value="${escapeHtml(t)}">🧩 ${escapeHtml(t)} (12 питань)</option>`;
  });
  topicSelect.innerHTML = html;
}

async function launchSubjectTopicQuiz(subjectId, subjectTitle, topicTitle) {
  if (!topicTitle) {
    return prepareSubjectQuiz(subjectId, subjectTitle, false, false);
  }

  showToast(`🎯 Формуємо розширений квіз (12 питань) і картки за блоком «${topicTitle}»...`, 'info', 1800);
  try {
    const res = await fetch(`${API_BASE_URL}/api/subjects/${encodeURIComponent(subjectId)}/topic-quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicTitle, count: 12 }),
    });
    if (!res.ok) throw new Error('Не вдалося сформувати квіз за обраним блоком');
    const data = await res.json();

    if (Array.isArray(data.flashcards) && data.flashcards.length > 0) {
      loadFlashcardDeck(data.flashcards, `${subjectTitle} · ${data.topicTitle}`);
    }
    if (data.quiz && Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
      startInteractiveQuiz(data.quiz, {
        kind: 'focus',
        isMaterialQuiz: true,
        materialTitle: `${data.topicTitle}`,
      });
    }

    const topicSelect = document.getElementById('prep-topic-dropdown');
    if (topicSelect && [...topicSelect.options].some((o) => o.value === topicTitle)) {
      topicSelect.value = topicTitle;
    }

    StudyFlowSound.good();
    showToast(`🎯 Тему «${data.topicTitle}» завантажено (${data.quiz?.questions?.length || 0} питань · ${data.flashcards?.length || 0} карток)!`, 'success', 2600);
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  }
}

function renderPrepAnalysisStrip(summary, subjectId, subjectTitle) {
  const strip = document.getElementById('prep-analysis-strip');
  if (!strip) return;
  if (!summary) {
    strip.style.display = 'none';
    return;
  }

  const clusters = Array.isArray(summary.clusters) ? summary.clusters : [];
  const topicChips = clusters
    .slice(0, 6)
    .map(
      (c) =>
        `<button type="button" class="prep-topic-chip" data-topic-filter="${escapeHtml(c.name)}" title="Створити квіз і картки лише за цією темою">` +
          `${escapeHtml(c.name)} <span style="opacity:0.7;">(${c.materialCount})</span>` +
        `</button>`
    )
    .join('');

  strip.style.display = 'flex';
  strip.innerHTML =
    `<div class="prep-analysis-meta">` +
      `<span>🧠 <strong>Аналіз матеріалів викладача:</strong> проаналізовано <strong>${summary.totalMaterials}</strong> джерел · витягнуто <strong>${summary.conceptsCount}</strong> унікальних понять · оберіть вузьку тему нижче для точкового квізу:</span>` +
    `</div>` +
    (topicChips
      ? `<div class="prep-topic-chips-row">` +
          `<button type="button" class="prep-topic-chip active" data-topic-filter="">📚 Увесь предмет</button>` +
          `${topicChips}` +
        `</div>`
      : '');

  strip.querySelectorAll('.prep-topic-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      strip.querySelectorAll('.prep-topic-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const topicFilter = chip.getAttribute('data-topic-filter') || '';
      if (!topicFilter) {
        const topicSelect = document.getElementById('prep-topic-dropdown');
        if (topicSelect) topicSelect.value = '';
        prepareSubjectQuiz(subjectId, subjectTitle, false, false);
      } else {
        launchSubjectTopicQuiz(subjectId, subjectTitle, topicFilter);
      }
    });
  });
}

function loadFlashcardDeck(cards, subjectTitle) {
  const hydrated = (cards || []).map((c) => {
    const saved = c && c.id ? activeAccountSm2Cards[c.id] : null;
    if (!saved) return c;
    return {
      ...c,
      repetitions: saved.repetitions ?? c.repetitions ?? 0,
      easeFactor: saved.easeFactor ?? c.easeFactor ?? 2.5,
      intervalDays: saved.intervalDays ?? c.intervalDays ?? 0,
    };
  });
  originalDeck = [...hydrated];
  cardDeck = [...hydrated];
  currentCardIndex = 0;
  sessionXp = 0;
  masteredCards.clear();
  hardCards.clear();
  hydrated.forEach((c) => {
    const saved = c && c.id ? activeAccountSm2Cards[c.id] : null;
    if (!saved) return;
    if (saved.lastQuality >= 3) masteredCards.add(c.id);
    else if (saved.lastQuality <= 2) hardCards.add(c.id);
  });
  isFilterHardOnly = false;
  isHintShown = false;

  const desc = document.getElementById('prep-section-desc');
  if (desc) {
    desc.innerHTML = `Обрано дисципліну: <strong>${escapeHtml(subjectTitle)}</strong>. Засвоюйте матеріал за методом інтервального повторення SM-2:`;
  }

  // Restore card container view and hide completion screen
  const cardBox = document.getElementById('flashcard-box');
  const compView = document.getElementById('fc-completion-view');
  if (cardBox) cardBox.style.display = 'block';
  if (compView) compView.style.display = 'none';

  renderCurrentCard();
}

function renderCurrentCard() {
  if (cardDeck.length === 0) return;
  const card = cardDeck[currentCardIndex];
  const total = cardDeck.length;

  // Header stats
  const counterBadge = document.getElementById('fc-counter-badge');
  const retentionPill = document.getElementById('fc-retention-pill');
  const progressFill = document.getElementById('fc-progress-fill');
  const sessionXpEl = document.getElementById('fc-session-xp');

  if (counterBadge) counterBadge.textContent = `Картка ${currentCardIndex + 1} з ${total}`;
  if (retentionPill) retentionPill.textContent = `🎯 Засвоєно: ${masteredCards.size} / ${total}`;
  if (progressFill) progressFill.style.width = `${((currentCardIndex + 1) / total) * 100}%`;
  if (sessionXpEl) sessionXpEl.textContent = `⭐ +${sessionXp} XP`;

  // Front Face
  const typeBadgeEl = document.getElementById('fc-card-type-badge');
  const catEl = document.getElementById('fc-category');
  const diffEl = document.getElementById('fc-difficulty');
  const qEl = document.getElementById('fc-question');
  const cFront = document.getElementById('fc-counter-front');
  const hintWrapper = document.getElementById('fc-hint-wrapper');
  const hintText = document.getElementById('fc-hint-text');

  if (typeBadgeEl) {
    typeBadgeEl.textContent = card.cardTypeLabel || '📘 Поняття';
    typeBadgeEl.setAttribute('data-card-type', card.cardType || 'term');
  }
  if (catEl) catEl.textContent = card.category || 'Теорія';
  if (diffEl) diffEl.textContent = card.difficulty || 'Модульний рівень';
  if (qEl) qEl.textContent = card.front;
  if (cFront) cFront.textContent = `${currentCardIndex + 1} / ${total}`;
  if (hintWrapper) hintWrapper.style.display = isHintShown ? 'block' : 'none';
  if (hintText) hintText.textContent = card.hint || 'Зверніть увагу на першоджерело лекції';

  // Back Face
  const cBack = document.getElementById('fc-counter-back');
  const aEl = document.getElementById('fc-answer');
  const expEl = document.getElementById('fc-explanation');
  const srcEl = document.getElementById('fc-source-text');

  if (cBack) cBack.textContent = `${currentCardIndex + 1} / ${total}`;
  if (aEl) aEl.textContent = card.back;
  if (expEl) expEl.textContent = card.explanation || 'Матеріал із робочої програми дисципліни ВНТУ.';
  if (srcEl) srcEl.textContent = card.sourceQuote || `Кафедра АІІТ, навчальний курс «${currentDisciplineTitle}»`;

  // Reset 3D flip to front
  const inner = document.getElementById('flashcard-inner');
  if (inner) inner.classList.remove('flipped');
}

function toggleCardFlip(manual = true) {
  const inner = document.getElementById('flashcard-inner');
  if (!inner) return;

  const isFlipped = inner.classList.toggle('flipped');
  if (manual) {
    StudyFlowSound.flip();
  }
}

function toggleHint() {
  const hintWrapper = document.getElementById('fc-hint-wrapper');
  if (!hintWrapper) return;

  isHintShown = !isHintShown;
  hintWrapper.style.display = isHintShown ? 'block' : 'none';
  StudyFlowSound.hint();
  showToast(isHintShown ? '💡 Підказку відкрито' : 'Підказку приховано', 'info', 1500);
}

async function handleSm2Review(quality) {
  if (cardDeck.length === 0) return;
  const card = cardDeck[currentCardIndex];
  if (!card) return;

  const cardBox = document.getElementById('flashcard-box');
  const inner = document.getElementById('flashcard-inner');
  const xpBadge = document.getElementById('fc-session-xp');

  let awardedXp = 5;
  if (quality === 1) {
    // "Знову" (< 1 хв) — schedule to end of deck
    StudyFlowSound.again();
    hardCards.add(card.id);
    masteredCards.delete(card.id);

    // Card shake animation
    cardBox?.classList.add('card-shake');
    setTimeout(() => cardBox?.classList.remove('card-shake'), 450);

    showToast('🔁 Заплановано на негайне повторення в кінці колоди', 'warning', 2000);
    // Push copy to end of current session
    cardDeck.push({ ...card, category: 'Повторення' });
  } else if (quality === 2) {
    // "Важко" (1 день — або повтор у кінці колоди в режимі Експрес-заліку!)
    StudyFlowSound.hard();
    awardedXp = 10;
    sessionXp += awardedXp;
    hardCards.add(card.id);

    cardBox?.classList.add('card-glow-pulse');
    setTimeout(() => cardBox?.classList.remove('card-glow-pulse'), 600);
    if (window.__isCramMode) {
      cardDeck.push({ ...card, category: 'Експрес-залік' });
      showToast('⚡ Режим заліку: картку повернуто в кінець колоди до впевненого засвоєння (+10 XP)', 'warning', 2200);
    } else {
      showToast('🟡 Позначено як складне. Інтервал SM-2: 1 день (+10 XP)', 'info', 2200);
    }
  } else if (quality === 3) {
    // "Добре" (3 дні)
    StudyFlowSound.good();
    awardedXp = 20;
    sessionXp += awardedXp;
    masteredCards.add(card.id);
    hardCards.delete(card.id);

    cardBox?.classList.add('card-glow-pulse');
    setTimeout(() => cardBox?.classList.remove('card-glow-pulse'), 600);
    showToast('🟢 Добре засвоєно! Інтервал SM-2: 3 дні (+20 XP)', 'success', 2200);
  } else if (quality >= 4) {
    // "Відмінно" (6+ днів)
    StudyFlowSound.easy();
    awardedXp = 30;
    sessionXp += awardedXp;
    masteredCards.add(card.id);
    hardCards.delete(card.id);

    cardBox?.classList.add('card-glow-pulse');
    setTimeout(() => cardBox?.classList.remove('card-glow-pulse'), 600);
    showToast('⭐ Чудово! Матеріал надійно закріплено (+30 XP)', 'success', 2500);
  }

  // Trigger XP pulse animation
  if (xpBadge) {
    xpBadge.classList.add('xp-pulse');
    setTimeout(() => xpBadge.classList.remove('xp-pulse'), 250);
  }

  // Call SM-2 backend endpoint
  try {
    fetch(`${API_BASE_URL}/api/prep/sm2/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId: card.id,
        quality,
        topic: card.front,
        repetitions: card.repetitions,
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data && card.id) {
          activeAccountSm2Cards[card.id] = {
            cardId: card.id,
            repetitions: data.repetitions ?? card.repetitions ?? 0,
            easeFactor: data.easeFactor ?? card.easeFactor ?? 2.5,
            intervalDays: data.intervalDays ?? card.intervalDays ?? 0,
            nextReviewDate: data.nextReviewDate || new Date().toISOString(),
            lastQuality: quality,
            updatedAt: new Date().toISOString(),
          };
        }
        if (data && data.totalXp !== undefined) {
          // Live profile sync
          const xpBadgeTop = document.getElementById('student-xp-badge');
          if (xpBadgeTop) {
            xpBadgeTop.textContent = `⭐ ${data.totalXp} XP · L${data.level || 1}`;
          }
        }
      })
      .catch(() => {});
  } catch {
    // Graceful offline fallback
  }

  // Reset hint
  isHintShown = false;

  // Next card or complete
  if (currentCardIndex < cardDeck.length - 1) {
    currentCardIndex++;
    if (inner) inner.classList.remove('flipped');
    renderCurrentCard();
  } else {
    showDeckCompletion();
  }
}

function prevCard() {
  if (currentCardIndex > 0) {
    currentCardIndex--;
    isHintShown = false;
    StudyFlowSound.flip();
    renderCurrentCard();
  } else {
    showToast('Це перша картка колоди', 'info', 1500);
  }
}

function nextCard() {
  if (currentCardIndex < cardDeck.length - 1) {
    currentCardIndex++;
    isHintShown = false;
    StudyFlowSound.flip();
    renderCurrentCard();
  } else {
    showDeckCompletion();
  }
}

function shuffleDeck() {
  if (cardDeck.length <= 1) return;
  // Fisher-Yates shuffle
  for (let i = cardDeck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cardDeck[i], cardDeck[j]] = [cardDeck[j], cardDeck[i]];
  }
  currentCardIndex = 0;
  isHintShown = false;

  const cardBox = document.getElementById('flashcard-box');
  if (cardBox) {
    cardBox.style.transform = 'rotate(-3deg) scale(0.97)';
    setTimeout(() => {
      cardBox.style.transform = '';
    }, 200);
  }

  StudyFlowSound.shuffle();
  showToast('🔀 Колоду успішно перемішано!', 'info', 1800);
  renderCurrentCard();
}

function filterHardCards() {
  if (!isFilterHardOnly) {
    const filtered = originalDeck.filter((c) => hardCards.has(c.id));
    if (filtered.length === 0) {
      showToast('Складних карток немає! Всі картки засвоєно на "Добре/Відмінно".', 'success');
      return;
    }
    cardDeck = filtered;
    currentCardIndex = 0;
    isFilterHardOnly = true;
    const btn = document.getElementById('fc-filter-hard-btn');
    if (btn) btn.classList.add('btn-primary');
    showToast(`⚠️ Відображено ${filtered.length} карток, що потребують повторення`, 'warning');
  } else {
    cardDeck = [...originalDeck];
    currentCardIndex = 0;
    isFilterHardOnly = false;
    const btn = document.getElementById('fc-filter-hard-btn');
    if (btn) btn.classList.remove('btn-primary');
    showToast('Показано всю колоду дисципліни', 'info');
  }
  renderCurrentCard();
}

function openAnkiExportModal() {
  if (cardDeck.length === 0 && originalDeck.length === 0) {
    showToast('Колода порожня', 'warning');
    return;
  }

  const modal = document.getElementById('anki-export-modal');
  const scopeSelect = document.getElementById('anki-scope-select');
  const deckPreview = document.getElementById('anki-deck-preview-label');

  if (scopeSelect) {
    const hardCount = originalDeck.filter((c) => hardCards.has(c.id)).length;
    scopeSelect.innerHTML =
      `<option value="current">Поточна відібрана колода (${cardDeck.length} шт.)</option>` +
      `<option value="all">Уся колода дисципліни без дублікатів (${originalDeck.length} шт.)</option>` +
      (hardCount > 0
        ? `<option value="hard">⚠️ Лише складні картки (${hardCount} шт.)</option>`
        : '');
  }

  if (deckPreview) {
    deckPreview.innerHTML = `Автоматична колода в Anki: <code>StudyFlow ВНТУ::${escapeHtml(currentDisciplineTitle || 'Курс')}</code>`;
  }

  if (modal) {
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  } else {
    executeAnkiExport({ scope: 'current', format: 'csv', includeHints: true, includeExplanations: true });
  }
}

async function executeAnkiExport(opts = {}) {
  const scope = opts.scope || 'current';
  const format = opts.format === 'tsv' ? 'tsv' : 'csv';
  const includeHints = opts.includeHints !== false;
  const includeExplanations = opts.includeExplanations !== false;

  let sourceCards = opts.customCards || (scope === 'all' ? originalDeck : scope === 'hard' ? originalDeck.filter((c) => hardCards.has(c.id)) : cardDeck);

  // Deduplicate by front prompt so repeated SM-2 retry cards never duplicate in Anki!
  const seenFronts = new Set();
  const uniqueCards = [];
  sourceCards.forEach((c) => {
    const key = String(c.front || '').trim().toLowerCase();
    if (key && !seenFronts.has(key)) {
      seenFronts.add(key);
      uniqueCards.push(c);
    }
  });

  if (uniqueCards.length === 0) {
    showToast('Немає карток для вибраного режиму експорту', 'warning');
    return;
  }

  const deckLabel = opts.deckName || currentDisciplineTitle || 'StudyFlow_VNTU';
  showToast(`📥 Формуємо Anki-колоду (${uniqueCards.length} унікальних карток)...`, 'info', 1600);

  try {
    const payloadCards = uniqueCards.map((c) => ({
      front: c.front,
      back: c.back,
      explanation: c.explanation || '',
      hint: c.hint || '',
      sourceQuote: c.sourceQuote || '',
      cardType: c.cardType || 'term',
      cardTypeLabel: c.cardTypeLabel || '',
      difficulty: c.difficulty || '',
      topic: c.category || c.topic || currentDisciplineTitle,
    }));

    const res = await fetch(`${API_BASE_URL}/api/cards/export-anki`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cards: payloadCards,
        disciplineId: currentDisciplineId,
        disciplineTitle: currentDisciplineTitle,
        deckName: deckLabel,
        format,
        includeHints,
        includeExplanations,
      }),
    });

    if (!res.ok) throw new Error('Export error');
    const blob = await res.blob();
    const ext = format === 'tsv' ? 'txt' : 'csv';
    const safeName = String(deckLabel).replace(/[\\/:*?"<>|;\s]+/g, '_').slice(0, 48);
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `StudyFlow_${safeName}_Anki.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    const modal = document.getElementById('anki-export-modal');
    if (modal) {
      modal.style.display = 'none';
      document.body.style.overflow = '';
    }

    StudyFlowSound.good();
    showToast(`✅ Завантажено ${uniqueCards.length} карток у формат Anki (.${ext})!`, 'success', 3000);
  } catch (err) {
    showToast(`Помилка експорту в Anki: ${err.message}`, 'error');
  }
}

function exportAnkiCsv() {
  openAnkiExportModal();
}

async function showDeckCompletion() {
  const cardBox = document.getElementById('flashcard-box');
  const compView = document.getElementById('fc-completion-view');

  if (cardBox) cardBox.style.display = 'none';
  if (compView) {
    compView.style.display = 'block';
    compView.scrollIntoView({ behavior: 'smooth' });
  }

  const total = Math.max(1, originalDeck.length);
  const mastered = masteredCards.size;
  const retentionPct = Math.round((mastered / total) * 100);

  const totalEl = document.getElementById('comp-total-cards');
  const masteredEl = document.getElementById('comp-mastered-cards');
  const xpEl = document.getElementById('comp-earned-xp');
  const pctEl = document.getElementById('comp-retention-pct');

  if (totalEl) totalEl.textContent = total;
  if (masteredEl) masteredEl.textContent = mastered;
  if (xpEl) xpEl.textContent = `+${sessionXp + 50} XP`;
  if (pctEl) pctEl.textContent = `${retentionPct}%`;

  StudyFlowSound.fanfare();
  showToast(`🎉 Вітаємо! Колоду завершено! Нараховано бонус +${sessionXp + 50} XP!`, 'success', 3500);

  // Submit session finish to backend
  try {
    const res = await fetch(`${API_BASE_URL}/api/cards/session-finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        disciplineId: currentDisciplineId,
        cardsStudied: total,
        easyCount: mastered,
        hardCount: hardCards.size,
        durationSeconds: 180,
      }),
    });
    const data = await res.json();
    if (data && data.success) {
      initStudentProfile();
      loadResultsTable();
      loadSubjects();
    }
  } catch (err) {
    console.warn('Could not submit flashcard session finish', err);
  }
}

function initPrepModule() {
  // Dropdown selector change
  const dropdown = document.getElementById('prep-subject-dropdown');
  const topicDropdown = document.getElementById('prep-topic-dropdown');

  dropdown?.addEventListener('change', (e) => {
    const selectedId = e.target.value;
    const found = cachedSubjectsList.find((s) => s.id === selectedId);
    if (found) {
      if (topicDropdown) topicDropdown.value = '';
      prepareSubjectQuiz(found.id, found.title, false);
    }
  });

  // Topic dropdown change — launch targeted quiz + flashcards strictly on that single topic!
  topicDropdown?.addEventListener('change', (e) => {
    const chosenTopic = e.target.value;
    if (!chosenTopic) {
      prepareSubjectQuiz(currentDisciplineId, currentDisciplineTitle, false);
    } else {
      launchSubjectTopicQuiz(currentDisciplineId, currentDisciplineTitle, chosenTopic);
    }
  });

  // "Сформувати квіз" button (respects selected topic if one is picked!)
  const generateBtn = document.getElementById('btn-prep-generate-now');
  generateBtn?.addEventListener('click', () => {
    const selectedId = dropdown?.value || currentDisciplineId;
    const chosenTopic = topicDropdown?.value || '';
    const found = cachedSubjectsList.find((s) => s.id === selectedId);
    if (found) {
      if (chosenTopic) {
        launchSubjectTopicQuiz(found.id, found.title, chosenTopic);
      } else {
        prepareSubjectQuiz(found.id, found.title, true, true);
      }
    }
  });

  // Smart Anki Modal buttons + Quiz Mistakes -> Anki export
  const closeAnkiModal = () => {
    const m = document.getElementById('anki-export-modal');
    if (m) {
      m.style.display = 'none';
      document.body.style.overflow = '';
    }
  };
  document.getElementById('btn-close-anki-modal')?.addEventListener('click', closeAnkiModal);
  document.getElementById('btn-cancel-anki-modal')?.addEventListener('click', closeAnkiModal);
  document.getElementById('anki-export-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'anki-export-modal') closeAnkiModal();
  });
  document.getElementById('btn-confirm-anki-download')?.addEventListener('click', () => {
    const scope = document.getElementById('anki-scope-select')?.value || 'current';
    const format = document.getElementById('anki-format-select')?.value || 'csv';
    const includeHints = Boolean(document.getElementById('anki-opt-hints')?.checked);
    const includeExplanations = Boolean(document.getElementById('anki-opt-explanations')?.checked);
    executeAnkiExport({ scope, format, includeHints, includeExplanations });
  });

  document.getElementById('btn-quiz-mistakes-anki')?.addEventListener('click', () => {
    const mistakes = quizState.answers.filter((a) => !a.isCorrect);
    if (mistakes.length === 0) return;
    const mistakeCards = mistakes.map((m) => ({
      front: m.question,
      back: m.options[m.correctOptionIndex] || '',
      explanation: m.explanation || '',
      sourceQuote: m.sourceQuote || '',
      cardType: 'pitfall',
      cardTypeLabel: '⚠️ Робота над помилками',
      category: m.topic || currentDisciplineTitle,
    }));
    executeAnkiExport({
      customCards: mistakeCards,
      deckName: `${currentDisciplineTitle}::Помилки квізу`,
      format: 'csv',
      includeHints: false,
      includeExplanations: true,
    });
  });

  // Sound toggle button
  const soundBtn = document.getElementById('btn-sound-toggle');
  if (soundBtn) {
    if (StudyFlowSound.isMuted()) {
      soundBtn.classList.add('muted');
      soundBtn.textContent = '🔇 Звук: Вимк.';
    }
    soundBtn.addEventListener('click', () => {
      const isMuted = StudyFlowSound.toggleMute();
      if (isMuted) {
        soundBtn.classList.add('muted');
        soundBtn.textContent = '🔇 Звук: Вимк.';
        showToast('Звукові ефекти вимкнено', 'info', 1500);
      } else {
        soundBtn.classList.remove('muted');
        soundBtn.textContent = '🔊 Звук: Увімк.';
        StudyFlowSound.flip();
        showToast('Звукові ефекти увімкнено', 'success', 1500);
      }
    });
  }

  // Card click flip
  const cardBox = document.getElementById('flashcard-box');
  cardBox?.addEventListener('click', (e) => {
    if (e.target.closest('.sm2-buttons-row') || e.target.closest('.btn-hint-toggle') || e.target.closest('#btn-flip-front')) {
      return;
    }
    toggleCardFlip();
  });

  // Explicit flip button
  const flipFrontBtn = document.getElementById('btn-flip-front');
  flipFrontBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleCardFlip();
  });

  const flipToolbarBtn = document.getElementById('fc-flip-btn');
  flipToolbarBtn?.addEventListener('click', () => {
    toggleCardFlip();
  });

  // Hint button
  const hintBtn = document.getElementById('btn-hint-toggle');
  hintBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleHint();
  });

  // Navigation buttons
  const prevBtn = document.getElementById('fc-prev-btn');
  const nextBtn = document.getElementById('fc-next-btn');
  prevBtn?.addEventListener('click', () => prevCard());
  nextBtn?.addEventListener('click', () => nextCard());

  // Shuffle & Filter Hard & Anki
  const shuffleBtn = document.getElementById('fc-shuffle-btn');
  shuffleBtn?.addEventListener('click', () => shuffleDeck());

  const filterHardBtn = document.getElementById('fc-filter-hard-btn');
  filterHardBtn?.addEventListener('click', () => filterHardCards());

  const cramBtn = document.getElementById('fc-cram-mode-btn');
  cramBtn?.addEventListener('click', () => {
    window.__isCramMode = !window.__isCramMode;
    cramBtn.classList.toggle('btn-primary', Boolean(window.__isCramMode));
    showToast(
      window.__isCramMode
        ? '⚡ Режим «Експрес-залік» увімкнено: картки на «Знову» і «Важко» крутитимуться до 100% засвоєння!'
        : '📚 Стандартний режим інтервального повторення SM-2 відновлено',
      window.__isCramMode ? 'success' : 'info',
      2800
    );
  });

  const ankiBtn = document.getElementById('fc-export-anki-btn');
  ankiBtn?.addEventListener('click', () => exportAnkiCsv());

  // Completion view action buttons
  const compRestartBtn = document.getElementById('btn-comp-restart');
  compRestartBtn?.addEventListener('click', () => {
    loadFlashcardDeck(originalDeck, currentDisciplineTitle);
    showToast('Колоду скинуто. Починаємо спочатку!', 'info');
  });

  const compWeakBtn = document.getElementById('btn-comp-review-weak');
  compWeakBtn?.addEventListener('click', () => {
    const weak = originalDeck.filter((c) => hardCards.has(c.id));
    if (weak.length > 0) {
      loadFlashcardDeck(weak, `${currentDisciplineTitle} (Складні)`);
      showToast(`Повторення ${weak.length} складних карток`, 'warning');
    } else {
      showToast('Всі картки засвоєно на відмінно!', 'success');
      loadFlashcardDeck(originalDeck, currentDisciplineTitle);
    }
  });

  // SM-2 Rating Buttons (4 Quality Levels)
  document.querySelectorAll('.btn-sm2').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const q = Number(btn.getAttribute('data-quality') || '3');
      handleSm2Review(q);
    });
  });

  // Mode Switcher: Interactive Quiz vs Flashcards SM-2
  document.getElementById('btn-mode-quiz')?.addEventListener('click', () => {
    switchPrepMode('quiz');
    StudyFlowSound.flip();
  });
  document.getElementById('btn-mode-flashcards')?.addEventListener('click', () => {
    switchPrepMode('flashcards');
    StudyFlowSound.flip();
  });

  // Quiz Kind Selector Pills (Quick 5 / Focus 10 / Exam 20)
  document.getElementById('quiz-kind-pills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('.quiz-kind-pill');
    if (!pill) return;
    const kind = pill.getAttribute('data-quiz-kind') || 'quick';
    currentQuizKind = kind;
    if (cachedPreparedQuizzes && cachedPreparedQuizzes[kind]) {
      startInteractiveQuiz(cachedPreparedQuizzes[kind], { kind, isMaterialQuiz: false });
      StudyFlowSound.flip();
    } else {
      prepareSubjectQuiz(currentDisciplineId, currentDisciplineTitle, false);
    }
  });

  // Quiz Timer Toggle
  const timerToggleBtn = document.getElementById('btn-quiz-timer-toggle');
  timerToggleBtn?.addEventListener('click', () => {
    quizState.timerEnabled = !quizState.timerEnabled;
    timerToggleBtn.textContent = quizState.timerEnabled ? '⏱️ Таймер: Увімк.' : '⏱️ Таймер: Вимк.';
    if (!quizState.answeredCurrent && quizState.questions.length > 0) {
      startQuestionTimer();
    }
    showToast(quizState.timerEnabled ? '⏱️ Таймер 45с на питання увімкнено' : '⏱️ Таймер вимкнено (вільний темп)', 'info', 1800);
  });

  // Quiz New Variant Button
  document.getElementById('btn-quiz-new-variant')?.addEventListener('click', () => {
    prepareSubjectQuiz(currentDisciplineId, currentDisciplineTitle, false, true);
  });

  // Share Quiz Link Button
  document.getElementById('btn-quiz-share-link')?.addEventListener('click', async () => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const qs = new URLSearchParams({ subject: currentDisciplineId });
    const selectedTopic = document.getElementById('prep-topic-dropdown')?.value || '';
    if (selectedTopic) qs.set('topic', selectedTopic);
    const shareUrl = `${base}?${qs.toString()}#/prep`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      StudyFlowSound.good();
      showToast('🔗 Пряме посилання на квіз скопійовано в буфер обміну!', 'success', 2600);
    } catch {
      window.prompt('Скопіюйте посилання для одногрупників:', shareUrl);
    }
  });

  // Exit Material Quiz back to full discipline quiz
  document.getElementById('btn-quiz-exit-material')?.addEventListener('click', () => {
    if (cachedPreparedQuizzes && cachedPreparedQuizzes[currentQuizKind]) {
      startInteractiveQuiz(cachedPreparedQuizzes[currentQuizKind], { kind: currentQuizKind, isMaterialQuiz: false });
    } else {
      prepareSubjectQuiz(currentDisciplineId, currentDisciplineTitle, false);
    }
  });

  // Quiz Next & Question Rating buttons
  document.getElementById('btn-quiz-next')?.addEventListener('click', () => advanceQuizQuestion());
  document.getElementById('btn-quiz-like')?.addEventListener('click', () => rateCurrentQuizQuestion('like'));
  document.getElementById('btn-quiz-dislike')?.addEventListener('click', () => rateCurrentQuizQuestion('dislike'));

  // Quiz Results Screen Actions
  document.getElementById('btn-quiz-retry-mistakes')?.addEventListener('click', () => {
    const missedIds = new Set(quizState.answers.filter((a) => !a.isCorrect).map((a) => a.questionId));
    const missedQs = quizState.questions.filter((q) => missedIds.has(q.id));
    if (missedQs.length > 0) {
      startInteractiveQuiz(
        {
          id: `${quizState.quizId}_retry`,
          title: `${quizState.title} (Робота над помилками)`,
          kind: quizState.kind,
          questions: missedQs,
        },
        { kind: quizState.kind, isMaterialQuiz: quizState.isMaterialQuiz, materialTitle: quizState.materialTitle }
      );
      showToast(`🔁 Відпрацьовуємо ${missedQs.length} складних питань!`, 'info', 2000);
    }
  });

  document.getElementById('btn-quiz-retake')?.addEventListener('click', () => {
    startInteractiveQuiz(
      {
        id: quizState.quizId,
        title: quizState.title,
        kind: quizState.kind,
        questions: quizState.questions,
      },
      { kind: quizState.kind, isMaterialQuiz: quizState.isMaterialQuiz, materialTitle: quizState.materialTitle }
    );
  });

  document.getElementById('btn-quiz-next-variant')?.addEventListener('click', () => {
    prepareSubjectQuiz(currentDisciplineId, currentDisciplineTitle, false, true);
  });

  document.getElementById('btn-quiz-to-flashcards')?.addEventListener('click', () => {
    switchPrepMode('flashcards');
    showToast('🃏 Перемикання на флеш-картки SM-2 для закріплення матеріалу', 'info', 2000);
  });

  // Global Keyboard Navigation (strictly scoped to #page-prep + Escape closes modals)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeReaderModal();
      const addModal = document.getElementById('add-material-modal');
      if (addModal && addModal.style.display !== 'none') {
        addModal.style.display = 'none';
        document.body.style.overflow = '';
      }
      const schedModal = document.getElementById('schedule-modal');
      if (schedModal && schedModal.style.display !== 'none') {
        schedModal.style.display = 'none';
        document.body.style.overflow = '';
      }
      const ankiModal = document.getElementById('anki-export-modal');
      if (ankiModal && ankiModal.style.display !== 'none') {
        ankiModal.style.display = 'none';
        document.body.style.overflow = '';
      }
      const acctModal = document.getElementById('account-profile-modal');
      if (acctModal && acctModal.style.display !== 'none') {
        acctModal.style.display = 'none';
      }
      return;
    }

    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

    // Do not hijack keys if any modal is open
    const readerOpen = document.getElementById('material-reader-modal')?.style.display === 'flex';
    const addOpen = document.getElementById('add-material-modal')?.style.display === 'flex';
    const schedOpen = document.getElementById('schedule-modal')?.style.display === 'flex';
    const ankiOpen = document.getElementById('anki-export-modal')?.style.display === 'flex';
    const acctOpen = document.getElementById('account-profile-modal')?.style.display === 'flex';
    if (readerOpen || addOpen || schedOpen || ankiOpen || acctOpen) return;

    const prepPage = document.getElementById('page-prep');
    if (!prepPage || prepPage.style.display === 'none' || !prepPage.classList.contains('active')) return;

    // Quiz Mode Shortcuts
    if (activePrepMode === 'quiz') {
      const resultsVisible = document.getElementById('quiz-results-view')?.style.display !== 'none';
      if (resultsVisible) return;

      if (!quizState.answeredCurrent) {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, A: 0, b: 1, B: 1, c: 2, C: 2, d: 3, D: 3 };
        if (Object.prototype.hasOwnProperty.call(keyMap, e.key)) {
          e.preventDefault();
          handleQuizOptionSelect(keyMap[e.key], false);
        }
      } else if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        advanceQuizQuestion();
      }
      return;
    }

    // Flashcards SM-2 Mode Shortcuts
    if (e.code === 'Space') {
      e.preventDefault();
      toggleCardFlip();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      prevCard();
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      nextCard();
    } else if (e.key === '1') {
      e.preventDefault();
      handleSm2Review(1);
    } else if (e.key === '2') {
      e.preventDefault();
      handleSm2Review(2);
    } else if (e.key === '3') {
      e.preventDefault();
      handleSm2Review(3);
    } else if (e.key === '4') {
      e.preventDefault();
      handleSm2Review(4);
    } else if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') {
      e.preventDefault();
      toggleHint();
    } else if (e.key === 's' || e.key === 'S' || e.key === 'і' || e.key === 'І') {
      e.preventDefault();
      shuffleDeck();
    }
  });

  // Initial discipline quiz + deck is auto-loaded by loadSubjects() for the authenticated student
}

/* ==========================================================================
   6. SECTION: «Журнал та аналітика успішності» (TASK-Q-10 / TASK-S2-10)
   ========================================================================== */

let cachedResultsHistory = [];
let activeResultsFilter = 'all';

function classifyResultKind(record) {
  const id = String(record.id || '').toLowerCase();
  const title = String(record.quizTitle || '').toLowerCase();
  if (id.startsWith('rep_') || id.startsWith('pdf_') || title.includes('звіт лр')) return 'report';
  if (id.startsWith('fc_') || title.includes('флеш-картки') || title.includes('sm-2')) return 'cards';
  return 'quiz';
}

function renderResultsAnalyticsChart(results) {
  const chartEl = document.getElementById('results-subject-chart');
  if (!chartEl) return;

  const bySubj = new Map();
  // Seed with current student subjects scores so chart is rich from the very start
  cachedSubjectsList.forEach((s) => {
    bySubj.set(s.title, { sumPct: Number(s.score) || 60, count: 1, sessions: 0 });
  });

  (results || []).forEach((r) => {
    const subj = r.subjectTitle || 'Дисципліна ВНТУ';
    const cur = bySubj.get(subj) || { sumPct: 0, count: 0, sessions: 0 };
    cur.sumPct += Number(r.percentage) || 0;
    cur.count += 1;
    cur.sessions += 1;
    bySubj.set(subj, cur);
  });

  if (bySubj.size === 0) {
    chartEl.innerHTML =
      '<div style="text-align:center;color:var(--color-text-muted);padding:1.2rem;">Пройдіть перший тест або опрацюйте колоду карток, щоб побачити статистику успішності 📈</div>';
    return;
  }

  const rows = Array.from(bySubj.entries())
    .map(([title, v]) => ({
      title,
      avg: Math.round(v.sumPct / Math.max(1, v.count)),
      sessions: v.sessions,
    }))
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 8);

  chartEl.innerHTML = rows
    .map((r) => {
      const toneClass = r.avg >= 82 ? 'is-high' : r.avg < 65 ? 'is-low' : '';
      const sessTag = r.sessions > 0 ? ` (${r.sessions} сес.)` : '';
      return (
        `<div class="mastery-bar-row">` +
          `<div class="mastery-bar-label" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}${escapeHtml(sessTag)}</div>` +
          `<div class="mastery-bar-track"><div class="mastery-bar-fill ${toneClass}" style="width:${Math.min(100, Math.max(4, r.avg))}%;"></div></div>` +
          `<div class="mastery-bar-pct">${r.avg}%</div>` +
        `</div>`
      );
    })
    .join('');
}

function renderFilteredResultsTable() {
  const tbody = document.getElementById('results-table-body');
  if (!tbody) return;

  const filtered =
    activeResultsFilter === 'all'
      ? cachedResultsHistory
      : cachedResultsHistory.filter((r) => classifyResultKind(r) === activeResultsFilter);

  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">За обраним фільтром записів поки немає.</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  filtered.forEach((r) => {
    const kind = classifyResultKind(r);
    const resultLabel = kind === 'report' ? 'Готовий документ' : `${r.score} / ${r.total} (${r.percentage}%)`;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><code>${escapeHtml(r.id)}</code></td>
      <td>${escapeHtml(r.date)}</td>
      <td><strong>${escapeHtml(r.subjectTitle)}</strong></td>
      <td>${escapeHtml(r.quizTitle)}</td>
      <td><strong>${escapeHtml(resultLabel)}</strong></td>
      <td><span class="xp-gain">+${r.xpEarned} XP</span></td>
      <td><span class="${r.status === 'passed' ? 'status-badge-success' : 'subject-badge badge-weak'}">${r.status === 'passed' ? 'Зараховано ✅' : 'Потребує повторення ⚠️'}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

async function loadResultsTable() {
  const filterBar = document.getElementById('results-filter-pills');
  if (filterBar && !filterBar.dataset.bound) {
    filterBar.dataset.bound = '1';
    filterBar.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      activeResultsFilter = pill.getAttribute('data-res-filter') || 'all';
      filterBar.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      renderFilteredResultsTable();
    });
  }

  try {
    const [resResp, gameResp] = await Promise.all([
      fetch(`${API_BASE_URL}/api/student/results`),
      fetch(`${API_BASE_URL}/api/student/game-profile`).catch(() => null),
    ]);
    if (!resResp.ok) throw new Error('Results load error');
    const data = await resResp.json();
    const game = gameResp && gameResp.ok ? await gameResp.json() : null;

    if (data && Array.isArray(data.results)) {
      cachedResultsHistory = data.results;
      renderFilteredResultsTable();
      renderResultsAnalyticsChart(cachedResultsHistory);

      const sessionsEl = document.getElementById('res-kpi-sessions');
      const avgEl = document.getElementById('res-kpi-avg');
      if (sessionsEl) sessionsEl.textContent = String(cachedResultsHistory.length);
      if (avgEl && cachedResultsHistory.length > 0) {
        const avgPct = Math.round(
          cachedResultsHistory.reduce((acc, r) => acc + (Number(r.percentage) || 0), 0) / cachedResultsHistory.length
        );
        avgEl.textContent = `${avgPct}%`;
      }
    }

    if (game) {
      const xpEl = document.getElementById('res-kpi-xp');
      const lvlEl = document.getElementById('res-kpi-level');
      const streakEl = document.getElementById('res-kpi-streak');
      if (xpEl) xpEl.textContent = `⭐ ${game.totalXp || 0} XP`;
      if (lvlEl) lvlEl.textContent = `Рівень ${game.level || 1} · ${game.levelInfo?.title || 'Студент ВНТУ'}`;
      if (streakEl) streakEl.textContent = `🔥 ${game.streakDays || 1} дн.`;
    }
  } catch {
    renderResultsAnalyticsChart(cachedResultsHistory);
  }
}

/* ==========================================================================
   7. JetIQ Login, Persistent Auth & Schedule Modules (TASK-Q-01)
   ========================================================================== */

/**
 * Shows the main app sections and navigates to active page
 */
function showMainApp() {
  document.body.classList.add('is-authenticated');
  const loginSection = document.getElementById('jetiq-login-section');
  if (loginSection) loginSection.style.display = 'none';

  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) logoutBtn.style.display = 'inline-flex';

  const studentPill = document.getElementById('student-pill');
  if (studentPill) studentPill.style.display = 'inline-flex';

  const schedBtn = document.getElementById('btn-open-schedule-modal');
  if (schedBtn) schedBtn.style.display = 'inline-flex';

  const navLinks = document.querySelectorAll('.nav .nav-link');
  navLinks.forEach((link) => { link.style.display = ''; });

  // Navigate to hash page or default
  const hash = window.location.hash;
  const hashMap = {
    '#/subjects': 'page-subjects',
    '#/materials': 'page-materials',
    '#/prep': 'page-prep',
    '#/results': 'page-results',
  };
  const targetPage = hashMap[hash] || 'page-subjects';
  navigateToPage(targetPage, false);
  loadStudentScheduleSummary();
}

/**
 * Shows the JetIQ login form and hides student pages
 */
function showLoginForm() {
  document.body.classList.remove('is-authenticated');
  const loginSection = document.getElementById('jetiq-login-section');
  if (loginSection) loginSection.style.display = 'flex';

  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) logoutBtn.style.display = 'none';

  const studentPill = document.getElementById('student-pill');
  if (studentPill) studentPill.style.display = 'none';

  const schedBtn = document.getElementById('btn-open-schedule-modal');
  if (schedBtn) schedBtn.style.display = 'none';

  // Hide nav links while unauthenticated to keep clean login focus
  const navLinks = document.querySelectorAll('.nav .nav-link');
  navLinks.forEach((link) => { link.style.display = 'none'; });

  // Hide all app-page containers while unauthenticated
  const pages = document.querySelectorAll('.app-page');
  pages.forEach((p) => { p.style.display = 'none'; });

  const googleBox = document.getElementById('google-vntu-form-box');
  if (googleBox) googleBox.style.display = 'none';

  renderSavedAccountsSwitcher();
}

/**
 * Handles real JetIQ API login
 */
async function handleJetIQLogin(login, password, customName, customGroup) {
  const errorMsg = document.getElementById('login-error-msg');
  const btn = document.getElementById('btn-jetiq-login');

  if (errorMsg) errorMsg.style.display = 'none';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Автентифікація через JetIQ...';
  }

  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/jetiq`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login, password, name: customName, groupName: customGroup }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Невірний логін або пароль');
    }

    resetClientAccountRuntimeState();
    localStorage.setItem('studyflow_logged_in', 'true');
    if (data.sessionToken) localStorage.setItem('studyflow_session_token', data.sessionToken);
    if (String(data.sessionToken || '').startsWith('sf_local_')) {
      showToast('⚠️ Сервер StudyFlow API недоступний: працює автономний режим, реальні оцінки та розклад з JetIQ не завантажуються.', 'warning', 9000);
    }

    if (data.student) {
      applyAccountSyncSnapshot(data);
      broadcastAccountSync('account_updated');

      const pill = document.getElementById('student-pill');
      if (pill) {
        const existing = pill.querySelector('.auth-mode-badge');
        if (existing) existing.remove();
        const badge = document.createElement('span');
        badge.className = 'auth-mode-badge real-auth';
        badge.textContent = 'JetIQ';
        pill.appendChild(badge);
      }
    }

    showMainApp();
    StudyFlowSound.good();
    showToast(`✅ Вітаємо, ${data.student?.displayName || 'студенте'}! Дані акаунта синхронізовано.`, 'success');

    await loadSubjects();
    await loadMaterials();
    await loadResultsTable();

  } catch (err) {
    if (errorMsg) {
      errorMsg.textContent = `❌ ${err.message}`;
      errorMsg.style.display = 'block';
    }
    showToast(`Помилка входу: ${err.message}`, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔑 Увійти через JetIQ';
    }
  }
}

/**
 * Handles Google OAuth login (@vntu.edu.ua)
 */
async function handleGoogleLogin(email, name, photoUrl, groupName) {
  const errorMsg = document.getElementById('login-error-msg');
  const googleBtn = document.getElementById('btn-google-login');
  if (errorMsg) errorMsg.style.display = 'none';

  if (!email) {
    throw new Error('Вкажіть корпоративну пошту @vntu.edu.ua');
  }

  try {
    if (googleBtn) {
      googleBtn.disabled = true;
      const span = googleBtn.querySelector('span');
      if (span) span.textContent = '⏳ Підключення Google Workspace ВНТУ...';
    }

    const res = await fetch(`${API_BASE_URL}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name, photoUrl, groupName }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Помилка авторизації Google');
    }

    resetClientAccountRuntimeState();
    localStorage.setItem('studyflow_logged_in', 'true');
    if (data.sessionToken) localStorage.setItem('studyflow_session_token', data.sessionToken);

    if (data.student) {
      applyAccountSyncSnapshot(data);
      broadcastAccountSync('account_updated');

      const pill = document.getElementById('student-pill');
      if (pill) {
        const existing = pill.querySelector('.auth-mode-badge');
        if (existing) existing.remove();
        const badge = document.createElement('span');
        badge.className = 'auth-mode-badge real-auth';
        badge.textContent = 'Google ВНТУ';
        pill.appendChild(badge);
      }
    }

    showMainApp();
    StudyFlowSound.good();
    showToast(`🌐 Вхід виконано: ${data.student?.displayName || email} (${data.student?.groupName || 'ВНТУ'})`, 'success', 3000);

    await loadSubjects();
    await loadMaterials();
    await loadResultsTable();
  } catch (err) {
    if (errorMsg) {
      errorMsg.textContent = `❌ ${err.message}`;
      errorMsg.style.display = 'block';
    }
    showToast(`Помилка Google: ${err.message}`, 'error');
  } finally {
    if (googleBtn) {
      googleBtn.disabled = false;
      const span = googleBtn.querySelector('span');
      if (span) span.textContent = 'Увійти через Google (@vntu.edu.ua)';
    }
  }
}

function initLoginForm() {
  const form = document.getElementById('jetiq-login-form');
  const googleBtn = document.getElementById('btn-google-login');
  const logoutBtn = document.getElementById('btn-logout');

  renderSavedAccountsSwitcher();

  googleBtn?.addEventListener('click', () => {
    const box = document.getElementById('google-vntu-form-box');
    if (box) {
      box.style.display = box.style.display === 'none' ? 'flex' : 'none';
      if (box.style.display === 'flex') document.getElementById('google-vntu-email')?.focus();
    }
  });

  document.getElementById('btn-google-vntu-confirm')?.addEventListener('click', async () => {
    const email = document.getElementById('google-vntu-email')?.value?.trim() || '';
    const name = document.getElementById('google-vntu-name')?.value?.trim() || undefined;
    const group = document.getElementById('google-vntu-group')?.value?.trim() || undefined;
    const errorMsg = document.getElementById('login-error-msg');
    if (!/^[^\s@]+@vntu\.(edu\.)?ua$/i.test(email)) {
      if (errorMsg) {
        errorMsg.textContent = '❌ Вкажіть коректну корпоративну пошту у форматі name@vntu.edu.ua';
        errorMsg.style.display = 'block';
      }
      return;
    }
    await handleGoogleLogin(email, name, undefined, group);
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const login = document.getElementById('jetiq-login-input')?.value?.trim() || '';
    const password = document.getElementById('jetiq-password-input')?.value?.trim() || '';
    if (!login) return;
    handleJetIQLogin(login, password);
  });

  logoutBtn?.addEventListener('click', async () => {
    try {
      await fetch(`${API_BASE_URL}/api/auth/logout`, { method: 'POST' });
    } catch {}
    localStorage.removeItem('studyflow_logged_in');
    localStorage.removeItem('studyflow_user');
    localStorage.removeItem('studyflow_session_token');
    activeAccountId = '';
    activeSyncRevision = 0;
    resetClientAccountRuntimeState();
    broadcastAccountSync('logout');
    showLoginForm();
    StudyFlowSound.again();
    showToast('🚪 Сесію завершено. Ви можете увійти в інший обліковий запис.', 'info');
  });
}

/**
 * Live Per-Student JetIQ Schedule & Interactive Next-Class Prep Module (api.php?view=g)
 */
let cachedScheduleData = null;
let selectedScheduleSubgroup = localStorage.getItem('studyflow_subgroup') || 'all';
let selectedScheduleViewFilter = 'all'; // 'all' | 'soon' | 'labs' | 'weak'

async function fetchStudentSchedule(forceRefresh = false) {
  const qs = new URLSearchParams({
    days: '10',
    subgroup: selectedScheduleSubgroup || 'all',
  });
  if (forceRefresh) qs.set('refresh', 'true');

  const res = await fetch(`${API_BASE_URL}/api/schedule?${qs.toString()}`);
  if (!res.ok) throw new Error('Помилка завантаження розкладу з сервера');
  const data = await res.json();
  cachedScheduleData = data;
  return data;
}

async function loadStudentScheduleSummary(forceRefresh = false) {
  const widget = document.getElementById('next-class-widget');
  try {
    const data = await fetchStudentSchedule(forceRefresh);
    if (!widget) return;

    const focusLesson = data.currentLesson || data.nextLesson;
    if (!focusLesson) {
      widget.style.display = 'none';
      return;
    }

    const isLive = Boolean(data.currentLesson && focusLesson === data.currentLesson);
    const statusBadge = isLive
      ? `<span class="sched-live-pill is-live">🔴 Зараз триває · до ${escapeHtml(focusLesson.endTime)}</span>`
      : `<span class="sched-live-pill is-next">⏳ Наступна пара · ${escapeHtml(focusLesson.startsInLabel || focusLesson.startTime)}</span>`;

    const isLab = focusLesson.category === 'lab' || focusLesson.category === 'practice';
    const ctaText = isLab ? '🎯 Квіз на захист пари' : '🚀 Експрес-розминка (10 питань)';
    const discMeta = focusLesson.matchedDiscipline
      ? `<span class="sched-score-pill ${focusLesson.matchedDiscipline.isWeak ? 'is-weak' : ''}">Ваш бал: ${focusLesson.matchedDiscipline.score}/100${focusLesson.matchedDiscipline.ectsGrade ? ' · ' + escapeHtml(focusLesson.matchedDiscipline.ectsGrade) : ''}</span>`
      : '';

    widget.style.display = 'flex';
    widget.innerHTML =
      `<div class="next-class-left">` +
        `<div class="next-class-badges">` +
          `${statusBadge}` +
          `<span class="sched-type-badge type-${escapeHtml(focusLesson.category)}">${escapeHtml(focusLesson.typeLabel)}</span>` +
          `<span class="sched-room-pill">📍 ауд. ${escapeHtml(focusLesson.room)}</span>` +
          `${focusLesson.subgroup ? `<span class="sched-room-pill">${escapeHtml(focusLesson.subgroup)} підгр.</span>` : ''}` +
          `${discMeta}` +
        `</div>` +
        `<h3 class="next-class-title">${escapeHtml(focusLesson.subject)}</h3>` +
        `<p class="next-class-meta">👨‍🏫 ${escapeHtml(focusLesson.teacher)} · ${escapeHtml(focusLesson.pairNumber)} пара (${escapeHtml(focusLesson.startTime)}–${escapeHtml(focusLesson.endTime)}) · Група ${escapeHtml(data.groupName || '')}</p>` +
      `</div>` +
      `<div class="next-class-actions">` +
        `<button type="button" class="btn btn-primary btn-sm" id="btn-next-class-quiz">${ctaText}</button>` +
        `<button type="button" class="btn btn-outline btn-sm" id="btn-next-class-cards">🃏 Картки</button>` +
        `<button type="button" class="btn btn-outline btn-sm" id="btn-next-class-open-sched">📅 Весь розклад</button>` +
      `</div>`;

    document.getElementById('btn-next-class-quiz')?.addEventListener('click', () => {
      prepareForScheduleClass(focusLesson, 'quiz');
    });
    document.getElementById('btn-next-class-cards')?.addEventListener('click', () => {
      prepareForScheduleClass(focusLesson, 'flashcards');
    });
    document.getElementById('btn-next-class-open-sched')?.addEventListener('click', () => {
      const modal = document.getElementById('schedule-modal');
      if (modal) {
        modal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
        renderScheduleModalContent(cachedScheduleData);
      }
    });
  } catch (err) {
    console.warn('Schedule summary warning:', err);
  }
}

async function prepareForScheduleClass(lesson, mode = 'quiz') {
  const modal = document.getElementById('schedule-modal');
  if (modal) {
    modal.style.display = 'none';
    document.body.style.overflow = '';
  }

  showToast(`⚡ Готуємо матеріали до пари «${lesson.subject}» (${lesson.typeLabel})...`, 'info', 2000);

  try {
    const res = await fetch(`${API_BASE_URL}/api/schedule/prepare-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        disciplineId: lesson.matchedDiscipline?.id,
        subjectTitle: lesson.subject,
        lessonType: lesson.typeCode || lesson.typeLabel,
        teacher: lesson.teacher,
      }),
    });
    if (!res.ok) throw new Error('Не вдалося згенерувати підготовку до пари');
    const data = await res.json();

    if (data.disciplineId) {
      currentDisciplineId = data.disciplineId;
      currentDisciplineTitle = data.disciplineTitle || lesson.subject;
      const dropdown = document.getElementById('prep-subject-dropdown');
      if (dropdown && [...dropdown.options].some((o) => o.value === data.disciplineId)) {
        dropdown.value = data.disciplineId;
      }
      const found = cachedSubjectsList.find((s) => s.id === data.disciplineId);
      if (found) updatePrepDisciplineBanner(found);
    }

    if (Array.isArray(data.flashcards) && data.flashcards.length > 0) {
      loadFlashcardDeck(data.flashcards, lesson.subject);
    }
    if (data.quiz && Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
      startInteractiveQuiz(data.quiz, {
        kind: data.quiz.kind || 'quick',
        isMaterialQuiz: true,
        materialTitle: `${lesson.pairNumber} пара (${lesson.typeLabel}) · ${lesson.subject}`,
      });
    }

    switchPrepMode(mode === 'flashcards' ? 'flashcards' : 'quiz');
    navigateToPage('page-prep');
    StudyFlowSound.good();
    showToast(
      mode === 'flashcards'
        ? `🃏 Відкрито ${data.flashcards?.length || 0} карток перед парою «${lesson.subject}»!`
        : `🚀 Експрес-підготовку до пари «${lesson.subject}» запущено!`,
      'success',
      2800
    );
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  }
}

function renderScheduleModalContent(data) {
  const body = document.getElementById('schedule-modal-body');
  const groupBadge = document.getElementById('schedule-group-badge');
  const subtitle = document.getElementById('schedule-api-subtitle');
  const footerNote = document.getElementById('schedule-footer-source');
  if (!body || !data) return;

  if (groupBadge) {
    groupBadge.textContent = `Група ${data.groupName || 'ВНТУ'} · ID ${data.groupId || ''}`;
  }
  if (subtitle) {
    subtitle.innerHTML = `Живі дані з офіційного API JetIQ: <code>api.php?view=g&amp;group_id=${escapeHtml(String(data.groupId || ''))}&amp;f_id=${escapeHtml(String(data.facultyId || ''))}&amp;spring=${escapeHtml(String(data.spring ?? 0))}</code>`;
  }
  if (footerNote) {
    footerNote.textContent =
      data.source === 'jetiq_live'
        ? `✅ Синхронізовано наживо з JetIQ ВНТУ (${data.totalLessons || 0} пар у розкладі)`
        : '📡 Резервний розклад за дисциплінами профілю студента';
  }

  let days = Array.isArray(data.days) ? data.days : [];
  const lessonLookup = new Map();
  let seq = 0;

  // Apply interactive view filter
  const filteredDays = days
    .map((day) => {
      if (selectedScheduleViewFilter === 'soon' && !day.isToday && !day.isTomorrow) {
        return null;
      }
      let lessons = day.lessons || [];
      if (selectedScheduleViewFilter === 'labs') {
        lessons = lessons.filter((l) => l.category === 'lab' || l.category === 'practice');
      } else if (selectedScheduleViewFilter === 'weak') {
        lessons = lessons.filter((l) => Boolean(l.matchedDiscipline?.isWeak));
      }
      if ((selectedScheduleViewFilter === 'labs' || selectedScheduleViewFilter === 'weak') && lessons.length === 0) {
        return null;
      }
      return { ...day, lessons };
    })
    .filter(Boolean);

  // Build Hero Card inside modal for current/next lesson
  let heroHtml = '';
  const heroLesson = data.currentLesson || data.nextLesson;
  if (heroLesson) {
    const heroKey = `hero_${++seq}`;
    lessonLookup.set(heroKey, heroLesson);
    const isLive = Boolean(data.currentLesson && heroLesson === data.currentLesson);
    heroHtml =
      `<div class="sched-hero-card ${isLive ? 'is-live' : ''}">` +
        `<div class="sched-hero-info">` +
          `<div class="next-class-badges">` +
            `<span class="sched-live-pill ${isLive ? 'is-live' : 'is-next'}">${isLive ? '🔴 Зараз іде пара' : '⏳ Найближча пара для підготовки'}</span>` +
            `<span class="sched-room-pill">${escapeHtml(heroLesson.startsInLabel || `${heroLesson.date} о ${heroLesson.startTime}`)}</span>` +
            `<span class="sched-type-badge type-${escapeHtml(heroLesson.category)}">${escapeHtml(heroLesson.typeLabel)}</span>` +
            `<span class="sched-room-pill">📍 ауд. ${escapeHtml(heroLesson.room)}</span>` +
          `</div>` +
          `<div class="sched-hero-subject">${escapeHtml(heroLesson.subject)}</div>` +
          `<div class="sched-hero-teacher">👨‍🏫 ${escapeHtml(heroLesson.teacher)} · ${heroLesson.pairNumber} пара (${escapeHtml(heroLesson.startTime)}–${escapeHtml(heroLesson.endTime)})</div>` +
        `</div>` +
        `<div class="sched-hero-actions">` +
          `<button type="button" class="btn btn-primary btn-sm btn-sched-prep-quiz" data-lesson-key="${heroKey}">🚀 Підготуватись зараз</button>` +
          `<button type="button" class="btn btn-outline btn-sm btn-sched-prep-cards" data-lesson-key="${heroKey}">🃏 Картки</button>` +
        `</div>` +
      `</div>`;
  }

  if (filteredDays.length === 0) {
    body.innerHTML =
      heroHtml +
      `<div class="analysis-loading-state">🔍 За обраним фільтром занять не знайдено. Спробуйте перемкнути вкладку «Усі дні».</div>`;
    return;
  }

  const daysHtml = filteredDays
    .map((day) => {
      const todayBadge = day.isToday
        ? '<span class="sched-day-flag flag-today">Сьогодні</span>'
        : day.isTomorrow
        ? '<span class="sched-day-flag flag-tomorrow">Завтра</span>'
        : '';

      const lessonsHtml =
        day.lessons.length === 0
          ? `<div class="sched-empty-day">${day.isWeekend ? '🌿 Вихідний день — чудовий час для спокійного повторення карток SM-2' : 'Немає пар за розкладом'}</div>`
          : day.lessons
              .map((l) => {
                const lKey = `les_${++seq}`;
                lessonLookup.set(lKey, l);
                const isSport = l.subject.toLowerCase().includes('фізична культура');
                const isLab = l.category === 'lab' || l.category === 'practice';

                const liveTag =
                  l.liveStatus === 'live'
                    ? '<span class="sched-live-pill is-live">🔴 Зараз</span>'
                    : l.liveStatus === 'past'
                    ? '<span class="sched-past-tag">Завершено</span>'
                    : '';

                const scorePill = l.matchedDiscipline
                  ? `<span class="sched-score-pill ${l.matchedDiscipline.isWeak ? 'is-weak' : ''}">${l.matchedDiscipline.score} б.${l.matchedDiscipline.ectsGrade ? ' · ' + escapeHtml(l.matchedDiscipline.ectsGrade) : ''}${l.matchedDiscipline.isWeak ? ' ⚠️' : ''}</span>`
                  : '';

                const meetBtn = l.meetUrl
                  ? `<a href="${escapeHtml(l.meetUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-xs">🎥 Онлайн</a>`
                  : '';

                const matBtn = l.matchedDiscipline
                  ? `<button type="button" class="btn btn-outline btn-xs btn-sched-materials" data-disc-id="${escapeHtml(l.matchedDiscipline.id)}">📁 Матеріали (${l.matchedDiscipline.materialsCount || 0})</button>`
                  : l.methodUrl
                  ? `<a href="${escapeHtml(l.methodUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-xs">🔗 ННР JetIQ</a>`
                  : '';

                const prepBtns = isSport
                  ? ''
                  : `<button type="button" class="btn btn-primary btn-xs btn-sched-prep-quiz" data-lesson-key="${lKey}">${isLab ? '🎯 На захист' : '⚡ Квіз'}</button>` +
                    `<button type="button" class="btn btn-outline btn-xs btn-sched-prep-cards" data-lesson-key="${lKey}">🃏 Картки</button>`;

                return (
                  `<div class="sched-lesson-card status-${escapeHtml(l.liveStatus)} cat-${escapeHtml(l.category)}">` +
                    `<div class="sched-lesson-main">` +
                      `<div class="sched-lesson-top">` +
                        `<span class="sched-time-badge">${l.pairNumber} пара · ${escapeHtml(l.startTime)}–${escapeHtml(l.endTime)}</span>` +
                        `<span class="sched-type-badge type-${escapeHtml(l.category)}">${escapeHtml(l.typeLabel)}</span>` +
                        `<span class="sched-room-pill">📍 ауд. ${escapeHtml(l.room)}</span>` +
                        `${l.subgroup ? `<span class="sched-subgroup-tag">${escapeHtml(l.subgroup)} підгр.</span>` : ''}` +
                        `${scorePill}` +
                        `${liveTag}` +
                      `</div>` +
                      `<div class="sched-lesson-subject">${escapeHtml(l.subject)}</div>` +
                      `<div class="sched-lesson-teacher">👨‍🏫 ${escapeHtml(l.teacher)}</div>` +
                    `</div>` +
                    `<div class="sched-lesson-actions">` +
                      `${prepBtns}` +
                      `${matBtn}` +
                      `${meetBtn}` +
                    `</div>` +
                  `</div>`
                );
              })
              .join('');

      return (
        `<div class="sched-day-card ${day.isToday ? 'is-today' : ''}">` +
          `<div class="sched-day-header">` +
            `<div class="sched-day-title-wrap">` +
              `<span class="sched-date-pill">${escapeHtml(day.date)} · ${escapeHtml(day.dow)}</span>` +
              `${todayBadge}` +
            `</div>` +
            `<span class="sched-week-label">${day.weekNum}-й навчальний тиждень · ${day.lessons.length} пар</span>` +
          `</div>` +
          `<div class="sched-day-lessons">${lessonsHtml}</div>` +
        `</div>`
      );
    })
    .join('');

  body.innerHTML = heroHtml + `<div class="sched-days-list">${daysHtml}</div>`;

  // Delegate interactive clicks inside #schedule-modal-body
  body.onclick = (e) => {
    const quizBtn = e.target.closest('.btn-sched-prep-quiz');
    if (quizBtn) {
      const lesson = lessonLookup.get(quizBtn.getAttribute('data-lesson-key'));
      if (lesson) prepareForScheduleClass(lesson, 'quiz');
      return;
    }

    const cardsBtn = e.target.closest('.btn-sched-prep-cards');
    if (cardsBtn) {
      const lesson = lessonLookup.get(cardsBtn.getAttribute('data-lesson-key'));
      if (lesson) prepareForScheduleClass(lesson, 'flashcards');
      return;
    }

    const matBtn = e.target.closest('.btn-sched-materials');
    if (matBtn) {
      const discId = matBtn.getAttribute('data-disc-id');
      const modal = document.getElementById('schedule-modal');
      if (modal) {
        modal.style.display = 'none';
        document.body.style.overflow = '';
      }
      navigateToPage('page-materials');
      if (discId) filterMaterialsByDisc(discId);
    }
  };
}

function initScheduleModule() {
  const openBtn = document.getElementById('btn-open-schedule-modal');
  const modal = document.getElementById('schedule-modal');
  const closeBtn = document.getElementById('btn-close-schedule');
  const closeFooterBtn = document.getElementById('btn-close-schedule-footer');
  const refreshBtn = document.getElementById('btn-refresh-schedule');
  const subgroupGroup = document.getElementById('sched-subgroup-pills');
  const viewGroup = document.getElementById('sched-view-pills');

  // Sync persisted subgroup pill
  if (subgroupGroup) {
    subgroupGroup.querySelectorAll('.sched-pill').forEach((p) => {
      p.classList.toggle('active', p.getAttribute('data-subgroup') === selectedScheduleSubgroup);
    });
    subgroupGroup.addEventListener('click', async (e) => {
      const pill = e.target.closest('.sched-pill');
      if (!pill) return;
      selectedScheduleSubgroup = pill.getAttribute('data-subgroup') || 'all';
      localStorage.setItem('studyflow_subgroup', selectedScheduleSubgroup);
      pushAccountSyncPatch({ preferences: { subgroup: selectedScheduleSubgroup } }, false);
      subgroupGroup.querySelectorAll('.sched-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      await loadScheduleInModal(false);
      loadStudentScheduleSummary(false);
    });
  }

  // View filter pills
  if (viewGroup) {
    viewGroup.addEventListener('click', (e) => {
      const pill = e.target.closest('.sched-pill');
      if (!pill) return;
      selectedScheduleViewFilter = pill.getAttribute('data-sched-filter') || 'all';
      viewGroup.querySelectorAll('.sched-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      if (cachedScheduleData) {
        renderScheduleModalContent(cachedScheduleData);
      }
    });
  }

  async function loadScheduleInModal(forceRefresh = false) {
    const body = document.getElementById('schedule-modal-body');
    if (!body) return;
    if (forceRefresh || !cachedScheduleData) {
      body.innerHTML = '<div class="analysis-loading-state">⏳ Синхронізація живого розкладу студента з JetIQ API...</div>';
    }
    try {
      const data = await fetchStudentSchedule(forceRefresh);
      renderScheduleModalContent(data);
    } catch (err) {
      body.innerHTML = `<div class="login-error">⚠️ Не вдалося завантажити розклад з JetIQ API: ${escapeHtml(err.message)}</div>`;
    }
  }

  const closeSchedule = () => {
    if (modal) {
      modal.style.display = 'none';
      document.body.style.overflow = '';
    }
  };

  openBtn?.addEventListener('click', () => {
    if (modal) {
      modal.style.display = 'flex';
      document.body.style.overflow = 'hidden';
    }
    loadScheduleInModal(false);
  });

  closeBtn?.addEventListener('click', closeSchedule);
  closeFooterBtn?.addEventListener('click', closeSchedule);

  refreshBtn?.addEventListener('click', async () => {
    await loadScheduleInModal(true);
    await loadStudentScheduleSummary(false);
    showToast('🔄 Живий розклад студента оновлено з JetIQ API!', 'success', 2200);
  });

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeSchedule();
  });
}

/* ==========================================================================
   8. Application Entry Point
   ========================================================================== */

function initThemeToggle() {
  const btn = document.getElementById('btn-theme-toggle');
  const metaTheme = document.querySelector('meta[name="theme-color"]');

  const applyTheme = (theme) => {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (btn) {
      btn.textContent = isDark ? '☀️' : '🌙';
      btn.setAttribute('title', isDark ? 'Увімкнути світлу тему' : 'Увімкнути темну тему');
    }
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0f172a' : '#2563eb');
    }
  };

  const saved = localStorage.getItem('studyflow_theme');
  const initialTheme = saved || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(initialTheme);

  btn?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    localStorage.setItem('studyflow_theme', next);
    applyTheme(next);
    StudyFlowSound.flip();
    showToast(next === 'dark' ? '🌙 Темну тему активовано' : '☀️ Світлу тему активовано', 'info', 1500);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  initThemeToggle();
  checkBackendHealth();

  // Pre-initialize interactive modules
  initPageRouter();
  initLoginForm();
  initAccountProfileModal();
  initScheduleModule();
  initSubjectsModule();
  initReportsModule();
  initMaterialsModule();
  initPrepModule();
  initAdminModule();

  // Direct admin deep-link (#/admin) bypasses student login screen
  if (window.location.hash === '#/admin') {
    openAdminPage();
    return;
  }

  // Check persisted auth session
  const isLoggedIn = localStorage.getItem('studyflow_logged_in') === 'true';
  const savedUser = localStorage.getItem('studyflow_user');
  if (savedUser) {
    try {
      const parsedUser = JSON.parse(savedUser);
      activeAccountId = parsedUser.id || '';
      updateStudentUI(parsedUser);
    } catch {}
  }

  if (isLoggedIn) {
    const syncRes = await initStudentProfile();
    if (!syncRes && localStorage.getItem('studyflow_logged_in') !== 'true') {
      return;
    }
    showMainApp();
    await loadSubjects();
    await loadMaterials();
    await loadResultsTable();
  } else {
    showLoginForm();
  }
});


/* ==========================================================================
   9. Multi-Page SPA Router
   ========================================================================== */

function navigateToPage(pageId, updateHash = true) {
  const pages = document.querySelectorAll('.app-page');
  const navLinks = document.querySelectorAll('.nav-link[data-page], .mobile-nav-item[data-page]');

  pages.forEach((p) => {
    p.classList.remove('active');
    p.style.display = 'none';
  });
  navLinks.forEach((l) => l.classList.remove('active'));

  const targetPage = document.getElementById(pageId);
  if (targetPage) {
    targetPage.classList.add('active');
    targetPage.style.display = '';
  }

  document.querySelectorAll('[data-page="' + pageId + '"]').forEach((link) => {
    link.classList.add('active');
  });

  const hashMap = {
    'page-subjects': '#/subjects',
    'page-reports': '#/reports',
    'page-materials': '#/materials',
    'page-prep': '#/prep',
    'page-results': '#/results',
  };
  if (updateHash && hashMap[pageId]) {
    history.replaceState(null, '', hashMap[pageId]);
  }

  // Smooth scroll to top on page change
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (pageId !== 'page-prep') {
    stopQuizTimer();
  } else if (activePrepMode === 'quiz' && quizState.timerEnabled && quizState.questions.length > 0 && !quizState.answeredCurrent) {
    startQuestionTimer();
  }

  // Auto-load materials when switching to that page
  if (pageId === 'page-materials' && !materialsLoaded) {
    loadMaterials();
  }
  if (pageId === 'page-results') {
    loadResultsTable();
  }
}

function initPageRouter() {
  // Desktop & Mobile Bottom Nav link clicks
  document.querySelectorAll('.nav-link[data-page], .mobile-nav-item[data-page]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const pageId = link.getAttribute('data-page');
      if (pageId) navigateToPage(pageId);
    });
  });

  // Hero CTA links and any data-nav-target buttons
  document.addEventListener('click', (e) => {
    const navTarget = e.target.closest('[data-nav-target]');
    if (navTarget) {
      e.preventDefault();
      const pageId = navTarget.getAttribute('data-nav-target');
      if (pageId) navigateToPage(pageId);
    }

    // Materials trigger from subject cards
    const matTrigger = e.target.closest('.btn-materials-trigger');
    if (matTrigger) {
      const discId = matTrigger.getAttribute('data-subject-id');
      navigateToPage('page-materials');
      if (discId) filterMaterialsByDisc(discId);
    }

    // Lab Report trigger from subject cards
    const repTrigger = e.target.closest('.btn-report-trigger');
    if (repTrigger) {
      const discId = repTrigger.getAttribute('data-subject-id');
      openReportStudioForDiscipline(discId);
    }
  });

  // Hash change
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#/admin') {
      openAdminPage();
      return;
    }
    const hashMap = {
      '#/subjects': 'page-subjects',
      '#/reports': 'page-reports',
      '#/materials': 'page-materials',
      '#/prep': 'page-prep',
      '#/results': 'page-results',
    };
    const target = hashMap[window.location.hash];
    if (target && localStorage.getItem('studyflow_logged_in') === 'true') navigateToPage(target, false);
  });
}

/* ==========================================================================
   9.5. VNTU Lab Report Studio (.DOCX / .PDF + AI Draft + Screenshots)
   ========================================================================== */

let reportAttachments = [];

function populateReportDisciplines(subjects) {
  const select = document.getElementById('rep-discipline-select');
  if (!select || !Array.isArray(subjects)) return;

  let html = '<option value="">-- Оберіть дисципліну зі списку --</option>';
  subjects.forEach((s) => {
    html += `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title)} (${escapeHtml(s.teacher || '')})</option>`;
  });
  select.innerHTML = html;

  const discInput = document.getElementById('rep-discipline-input');
  if (discInput && !discInput.value && subjects[0]) {
    select.value = subjects[0].id;
    applyReportDisciplineSelection(subjects[0]);
  }
}

function applyReportDisciplineSelection(subj) {
  if (!subj) return;
  const discInput = document.getElementById('rep-discipline-input');
  const teacherInput = document.getElementById('rep-teacher-name');
  const deptInput = document.getElementById('rep-department');
  const titleInput = document.getElementById('rep-teacher-title');

  if (discInput) discInput.value = subj.title || '';
  if (deptInput && subj.department) deptInput.value = subj.department;

  if (teacherInput && subj.teacher) {
    const rawTeacher = String(subj.teacher).trim();
    const cleanedName = rawTeacher.replace(/^(проф\.|доц\.|ст\.\s*викл\.|асист\.|к\.т\.н\.|д\.т\.н\.)[\s,.]*/gi, '').trim();
    teacherInput.value = cleanedName || rawTeacher;
    if (titleInput) {
      if (/проф/i.test(rawTeacher)) titleInput.value = `д.т.н., проф. (${subj.department || 'ВНТУ'})`;
      else if (/ст\.\s*викл/i.test(rawTeacher)) titleInput.value = `ст. викл. (${subj.department || 'ВНТУ'})`;
      else titleInput.value = `к.т.н., доц. (${subj.department || 'ВНТУ'})`;
    }
  }
  syncReportTitlePreview();
}

function openReportStudioForDiscipline(subjectId) {
  const found = cachedSubjectsList.find((s) => s.id === subjectId);
  const select = document.getElementById('rep-discipline-select');
  if (found) {
    if (select) select.value = found.id;
    applyReportDisciplineSelection(found);
  }
  navigateToPage('page-reports');
  showToast(`📝 Відкрито конструктор звіту ВНТУ${found ? ': ' + found.title : ''}`, 'info', 2000);
}

function syncReportTitlePreview() {
  // Auto-sync student profile if stored
  const dept = document.getElementById('rep-department')?.value || 'Кафедра АІІТ';
  const labNum = document.getElementById('rep-lab-number')?.value || '1';
  const disc = document.getElementById('rep-discipline-input')?.value || 'Назва дисципліни';
  const theme = document.getElementById('rep-theme')?.value || 'Тема лабораторної роботи';
  const variant = document.getElementById('rep-variant')?.value?.trim() || '';
  const studentName = document.getElementById('rep-student-name')?.value || 'Студент ВНТУ';
  const groupName = document.getElementById('rep-group-name')?.value || '1АКІТР-26б';
  const gender = document.getElementById('rep-gender')?.value || 'male';
  const teacherName = document.getElementById('rep-teacher-name')?.value || 'Викладач кафедри';
  const teacherTitle = document.getElementById('rep-teacher-title')?.value || 'к.т.н., доц.';

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setTxt('prev-dept', dept);
  setTxt('prev-lab-num', `Лабораторна робота № ${labNum}`);
  setTxt('prev-disc', disc);
  setTxt('prev-theme', theme);
  setTxt('prev-variant', variant ? `Варіант № ${variant}` : '');
  setTxt(
    'prev-student-role',
    `${gender === 'female' ? 'Виконала студентка' : 'Виконав студент'} групи ${groupName}`
  );
  const prevStudentEl = document.getElementById('prev-student-name');
  if (prevStudentEl) prevStudentEl.innerHTML = `<strong>${escapeHtml(studentName)}</strong>`;
  setTxt('prev-teacher-title', teacherTitle);
  const prevTeacherEl = document.getElementById('prev-teacher-name');
  if (prevTeacherEl) prevTeacherEl.innerHTML = `<strong>${escapeHtml(teacherName)}</strong>`;
  setTxt('prev-city-year', `м. Вінниця — ${new Date().getFullYear()}`);
}

function renderReportAttachments() {
  const list = document.getElementById('rep-attachments-list');
  if (!list) return;
  if (reportAttachments.length === 0) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = reportAttachments
    .map(
      (att, idx) =>
        `<div class="rep-attachment-item">` +
          `<img src="${att.dataUrl}" alt="Рисунок ${idx + 1}" class="rep-attachment-thumb" />` +
          `<input type="text" class="form-input rep-attachment-caption" data-att-idx="${idx}" value="${escapeHtml(att.caption)}" placeholder="Підпис рисунка (напр. Результат роботи програми)" />` +
          `<button type="button" class="btn btn-outline btn-xs btn-remove-att" data-att-idx="${idx}" title="Видалити скріншот">✕</button>` +
        `</div>`
    )
    .join('');

  list.querySelectorAll('.rep-attachment-caption').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      const idx = Number(e.target.getAttribute('data-att-idx'));
      if (reportAttachments[idx]) reportAttachments[idx].caption = e.target.value;
    });
  });

  list.querySelectorAll('.btn-remove-att').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-att-idx'));
      reportAttachments.splice(idx, 1);
      renderReportAttachments();
    });
  });
}

function addScreenshotFiles(files) {
  Array.from(files || []).forEach((file) => {
    if (!file.type.startsWith('image/')) return;
    if (reportAttachments.length >= 6) {
      showToast('Максимум 6 скріншотів у звіті', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const figNum = reportAttachments.length + 1;
      reportAttachments.push({
        name: file.name || `figure_${figNum}.png`,
        caption: `Результат виконання завдання ${figNum}`,
        dataUrl,
        dataBase64: base64,
      });
      renderReportAttachments();
      showToast(`📸 Додано Рисунок ${figNum} у звіт`, 'success', 1800);
    };
    reader.readAsDataURL(file);
  });
}

async function downloadGeneratedReport(format = 'docx') {
  const discipline = document.getElementById('rep-discipline-input')?.value?.trim();
  const labNumber = Number(document.getElementById('rep-lab-number')?.value) || 1;
  const variant = document.getElementById('rep-variant')?.value?.trim();
  const department = document.getElementById('rep-department')?.value?.trim();
  const studentName = document.getElementById('rep-student-name')?.value?.trim();
  const groupName = document.getElementById('rep-group-name')?.value?.trim();
  const studentGender = document.getElementById('rep-gender')?.value || 'male';
  const teacherName = document.getElementById('rep-teacher-name')?.value?.trim();
  const teacherTitle = document.getElementById('rep-teacher-title')?.value?.trim();
  const theme = document.getElementById('rep-theme')?.value?.trim();
  const goal = document.getElementById('rep-goal')?.value?.trim();
  const reportContent = document.getElementById('rep-content')?.value?.trim();
  const controlQuestions = document.getElementById('rep-control-questions')?.value?.trim();
  const conclusion = document.getElementById('rep-conclusion')?.value?.trim();

  if (!discipline || !theme || !goal || !studentName || !groupName) {
    showToast('Будь ласка, заповніть дисципліну, тему, мету, ПІБ та групу (або натисніть «Авточернетка з ШІ»)', 'warning', 3500);
    return;
  }

  const endpoint = format === 'pdf' ? '/api/reports/generate-pdf' : '/api/reports/generate-docx';
  const btn = document.getElementById(format === 'pdf' ? 'btn-download-pdf' : 'btn-download-docx');
  const origLabel = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = `⏳ Формуємо .${format.toUpperCase()}...`;
  }

  try {
    const res = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        discipline,
        labNumber,
        variant,
        department,
        studentName,
        groupName,
        studentGender,
        teacherName,
        teacherTitle,
        theme,
        goal,
        reportContent: reportContent || undefined,
        controlQuestions: controlQuestions || undefined,
        conclusion: conclusion || undefined,
        attachments: reportAttachments.map((a) => ({
          name: a.name,
          caption: a.caption,
          dataBase64: a.dataBase64,
        })),
      }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.message || `HTTP ${res.status}`);
    }

    const resCt = (res.headers.get('content-type') || '').toLowerCase();
    const effectiveExt = resCt.includes('msword') ? 'doc' : format;
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeGroup = groupName.replace(/[^A-Za-zА-Яа-яІіЇїЄєҐґ0-9_-]/g, '');
    a.href = url;
    a.download = `Zvit_LR${labNumber}_${safeGroup || 'VNTU'}.${effectiveExt}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    StudyFlowSound.fanfare();
    showToast(`🎉 Звіт ЛР №${labNumber} завантажено у форматі .${effectiveExt.toUpperCase()} (+45 XP)!`, 'success', 3200);
    await initStudentProfile();
    broadcastAccountSync('account_updated');
    loadResultsTable();
  } catch (err) {
    showToast(`❌ Помилка генерації звіту: ${err.message}`, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  }
}

function initReportsModule() {
  const form = document.getElementById('lab-report-form');
  if (!form) return;

  // Hydrate student name & group from stored profile if available
  try {
    const saved = JSON.parse(localStorage.getItem('studyflow_user') || 'null');
    if (saved) {
      const sNameEl = document.getElementById('rep-student-name');
      const sGrpEl = document.getElementById('rep-group-name');
      if (sNameEl && saved.displayName) sNameEl.value = saved.displayName;
      if (sGrpEl && saved.groupName) sGrpEl.value = saved.groupName;
    }
  } catch {}

  const discSelect = document.getElementById('rep-discipline-select');
  discSelect?.addEventListener('change', (e) => {
    const found = cachedSubjectsList.find((s) => s.id === e.target.value);
    if (found) applyReportDisciplineSelection(found);
  });

  // Restore auto-saved draft scoped to the active student account
  hydrateReportDraftForActiveAccount(null);

  const persistReportDraft = () => {
    syncReportTitlePreview();
    try {
      const snap = {};
      ['rep-theme', 'rep-ai-notes', 'rep-goal', 'rep-content', 'rep-control-questions', 'rep-conclusion'].forEach((id) => {
        snap[id] = document.getElementById(id)?.value || '';
      });
      localStorage.setItem(getScopedDraftKey(), JSON.stringify(snap));
      pushAccountSyncPatch({ labDraft: snap }, false);
    } catch {}
  };

  form.addEventListener('input', persistReportDraft);
  syncReportTitlePreview();

  // Import Lab Guideline File (.DOCX / .TXT / .JSON) -> Compile to JSON -> Auto-fill form!
  const importGuidelineBtn = document.getElementById('btn-rep-import-guideline');
  const guidelineFileInput = document.getElementById('rep-guideline-file-input');
  importGuidelineBtn?.addEventListener('click', () => guidelineFileInput?.click());
  guidelineFileInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    guidelineFileInput.value = '';
    const reader = new FileReader();
    reader.onload = async () => {
      const orig = importGuidelineBtn.textContent;
      importGuidelineBtn.disabled = true;
      importGuidelineBtn.textContent = '⏳ JSON-парсинг методички...';
      try {
        const res = await fetch(`${API_BASE_URL}/api/reports/parse-guideline-json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            dataBase64: String(reader.result || ''),
            discipline: document.getElementById('rep-discipline-input')?.value || '',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Помилка обробки файлу методички');

        const lt = data.labTemplate;
        if (lt) {
          if (lt.labNumber) document.getElementById('rep-lab-number').value = String(lt.labNumber);
          if (lt.theme) document.getElementById('rep-theme').value = lt.theme;
          if (lt.goal) document.getElementById('rep-goal').value = lt.goal;
          if (Array.isArray(lt.tasks) && lt.tasks.length > 0) {
            document.getElementById('rep-content').value = lt.tasks
              .map((t, i) => `Завдання ${i + 1}.\n${t}\n[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]`)
              .join('\n\n');
          }
          if (Array.isArray(lt.controlQuestions) && lt.controlQuestions.length > 0) {
            document.getElementById('rep-control-questions').value = lt.controlQuestions
              .map((qa, i) => `${i + 1}. ${qa.question}\n${qa.answer}`)
              .join('\n\n');
          }
        }
        persistReportDraft();
        StudyFlowSound.easy();
        showToast(`📦 Методичку «${file.name}» переведено в JSON та підставлено у звіт!`, 'success', 3200);
      } catch (err) {
        showToast(`❌ ${err.message}`, 'error');
      } finally {
        importGuidelineBtn.disabled = false;
        importGuidelineBtn.textContent = orig;
      }
    };
    reader.readAsDataURL(file);
  });

  // AI Draft Auto-Fill button (TASK-S2-04)
  const aiBtn = document.getElementById('btn-rep-ai-draft');
  aiBtn?.addEventListener('click', async () => {
    const discipline = document.getElementById('rep-discipline-input')?.value?.trim();
    const labNumber = Number(document.getElementById('rep-lab-number')?.value) || 1;
    const theme = document.getElementById('rep-theme')?.value?.trim() || `Лабораторна робота №${labNumber}`;
    const goal = document.getElementById('rep-goal')?.value?.trim();
    const notes = document.getElementById('rep-ai-notes')?.value?.trim();

    if (!discipline) {
      showToast('Оберіть або введіть назву дисципліни', 'warning');
      return;
    }
    const themeEl = document.getElementById('rep-theme');
    if (themeEl && !themeEl.value.trim()) themeEl.value = theme;

    aiBtn.disabled = true;
    const orig = aiBtn.textContent;
    aiBtn.textContent = '⏳ Генерація чернетки ШІ...';

    try {
      const res = await fetch(`${API_BASE_URL}/api/reports/ai-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discipline, labNumber, theme, goal, notes }),
      });
      const data = await res.json();
      if (!res.ok || !data.draft) throw new Error(data.message || 'Не вдалося сформувати чернетку');

      const d = data.draft;
      const goalEl = document.getElementById('rep-goal');
      const contentEl = document.getElementById('rep-content');
      const conclEl = document.getElementById('rep-conclusion');

      if (goalEl && d.goal) goalEl.value = d.goal;
      if (contentEl) {
        const parts = [];
        if (d.theoreticalSummary) parts.push(`Короткі теоретичні відомості:\n${d.theoreticalSummary}`);
        if (d.procedure) parts.push(d.procedure);
        else if (d.reportContent) parts.push(d.reportContent);
        if (parts.length > 0) contentEl.value = parts.join('\n\n');
      }
      if (conclEl && d.conclusion) conclEl.value = d.conclusion;

      syncReportTitlePreview();
      StudyFlowSound.good();
      showToast('✨ Чернетку звіту (мета, хід роботи, висновки) успішно сформовано!', 'success', 2800);
    } catch (err) {
      showToast(`❌ ${err.message}`, 'error');
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = orig;
    }
  });

  // Screenshots Dropzone & Ctrl+V Paste
  const dropzone = document.getElementById('rep-screenshots-dropzone');
  const fileInput = document.getElementById('rep-screenshots-input');
  dropzone?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', (e) => {
    addScreenshotFiles(e.target.files);
    fileInput.value = '';
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--color-primary)';
  });
  dropzone?.addEventListener('dragleave', () => {
    dropzone.style.borderColor = '';
  });
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = '';
    if (e.dataTransfer?.files) addScreenshotFiles(e.dataTransfer.files);
  });

  document.addEventListener('paste', (e) => {
    const repPage = document.getElementById('page-reports');
    if (!repPage || repPage.style.display === 'none') return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgFiles = [];
    for (const it of items) {
      if (it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length > 0) {
      addScreenshotFiles(imgFiles);
    }
  });

  // Form submit -> DOCX, Secondary button -> PDF, Reset button
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    downloadGeneratedReport('docx');
  });
  document.getElementById('btn-download-pdf')?.addEventListener('click', () => {
    downloadGeneratedReport('pdf');
  });
  document.getElementById('btn-reset-report-form')?.addEventListener('click', () => {
    document.getElementById('rep-theme').value = '';
    document.getElementById('rep-ai-notes').value = '';
    document.getElementById('rep-goal').value = '';
    document.getElementById('rep-content').value = '';
    const cqEl = document.getElementById('rep-control-questions');
    if (cqEl) cqEl.value = '';
    document.getElementById('rep-conclusion').value = '';
    localStorage.removeItem(getScopedDraftKey());
    pushAccountSyncPatch({ labDraft: null }, true);
    reportAttachments = [];
    renderReportAttachments();
    syncReportTitlePreview();
    showToast('🧹 Поля звіту очищено', 'info', 1500);
  });
}

/* ==========================================================================
   10. Teacher Materials Module & Deep Material Analysis System
   ========================================================================== */

let materialsLoaded = false;
let allMaterials = [];
let currentFilteredMaterials = [];
let currentMaterialDiscFilter = 'all';
let currentMaterialTypeFilter = 'all';
let currentMaterialSearchQuery = '';
let materialsVisibleLimit = 24;
const MATERIALS_PAGE_STEP = 24;

let activeReaderMaterial = null;
const materialAnalysisCache = new Map();

function initMaterialsModule() {
  initJetIqMaterialSyncUI();

  // Debounced real-time search across all teacher materials
  const searchInput = document.getElementById('materials-search-input');
  let searchDebounce = null;
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        currentMaterialSearchQuery = (e.target.value || '').trim().toLowerCase();
        materialsVisibleLimit = MATERIALS_PAGE_STEP;
        renderFilteredMaterials();
      }, 160);
    });
  }

  // Discipline filter pills
  const discFilters = document.getElementById('materials-disc-filters');
  if (discFilters) {
    discFilters.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      discFilters.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      currentMaterialDiscFilter = pill.getAttribute('data-disc') || 'all';
      materialsVisibleLimit = MATERIALS_PAGE_STEP;
      renderFilteredMaterials();
      loadDisciplineAnalyticsBar(currentMaterialDiscFilter);
    });
  }

  // Type filter pills
  const typeFilters = document.getElementById('materials-type-filters');
  if (typeFilters) {
    typeFilters.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      typeFilters.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      currentMaterialTypeFilter = pill.getAttribute('data-type') || 'all';
      materialsVisibleLimit = MATERIALS_PAGE_STEP;
      renderFilteredMaterials();
    });
  }

  // Single event delegation on #materials-grid (fixes duplicate listener memory leak!)
  const grid = document.getElementById('materials-grid');
  if (grid) {
    grid.addEventListener('click', (e) => {
      const readBtn = e.target.closest('.btn-read-material');
      if (readBtn) {
        const matId = readBtn.getAttribute('data-material-id');
        if (matId) openMaterialReader(matId, 'content');
        return;
      }

      const analyzeBtn = e.target.closest('.btn-analyze-material');
      if (analyzeBtn) {
        const matId = analyzeBtn.getAttribute('data-material-id');
        if (matId) openMaterialReader(matId, 'analysis');
        return;
      }

      const jsonBtn = e.target.closest('.btn-json-material');
      if (jsonBtn) {
        const matId = jsonBtn.getAttribute('data-material-id');
        if (matId) openMaterialReader(matId, 'json');
        return;
      }

      const quizBtn = e.target.closest('.btn-quiz-material');
      if (quizBtn) {
        const matId = quizBtn.getAttribute('data-material-id');
        if (matId) launchMaterialQuiz(matId);
        return;
      }

      const learnBtn = e.target.closest('.btn-learn-material');
      if (learnBtn) {
        const discId = learnBtn.getAttribute('data-disc-id');
        if (discId) {
          const found = cachedSubjectsList.find((s) => s.id === discId);
          if (found) {
            prepareSubjectQuiz(found.id, found.title, true);
          } else {
            navigateToPage('page-prep');
          }
          switchPrepMode('flashcards');
        }
      }
    });
  }

  // Load more pagination button
  document.getElementById('btn-materials-load-more')?.addEventListener('click', () => {
    materialsVisibleLimit += MATERIALS_PAGE_STEP;
    renderMaterialsGrid(currentFilteredMaterials);
  });

  // Reader modal close buttons (fixed ID: btn-close-reader!)
  document.getElementById('btn-close-reader')?.addEventListener('click', closeReaderModal);
  document.getElementById('btn-reader-close-footer')?.addEventListener('click', closeReaderModal);

  // Reader modal backdrop click
  const backdrop = document.getElementById('material-reader-modal');
  if (backdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeReaderModal();
    });
  }

  // Reader modal tabs: content | analysis | quiz
  const readerTabs = document.getElementById('reader-tabs');
  if (readerTabs) {
    readerTabs.addEventListener('click', (e) => {
      const tabBtn = e.target.closest('.reader-tab-btn');
      if (!tabBtn) return;
      const tab = tabBtn.getAttribute('data-reader-tab') || 'content';
      switchReaderTab(tab);
    });
  }

  // Footer Analyze & JSON buttons
  document.getElementById('btn-reader-open-analysis')?.addEventListener('click', () => {
    switchReaderTab('analysis');
  });
  document.getElementById('btn-reader-open-json')?.addEventListener('click', () => {
    switchReaderTab('json');
  });

  // Footer Start Material Quiz button
  document.getElementById('btn-reader-start-quiz')?.addEventListener('click', () => {
    if (activeReaderMaterial?.id) {
      const matId = activeReaderMaterial.id;
      closeReaderModal();
      launchMaterialQuiz(matId);
    }
  });

  // Direct 1-click Anki download from Material Reader footer
  document.getElementById('btn-reader-export-anki')?.addEventListener('click', () => {
    if (!activeReaderMaterial?.id) return;
    window.open(`${API_BASE_URL}/api/materials/${encodeURIComponent(activeReaderMaterial.id)}/export-anki`, '_blank');
    StudyFlowSound.good();
    showToast('📥 Завантажуємо Anki-колоду за цим матеріалом...', 'success', 2400);
  });

  // "Learn flashcards from this material" button — generates targeted SM-2 deck from THIS material!
  document.getElementById('btn-reader-start-flashcards')?.addEventListener('click', () => {
    const matId = activeReaderMaterial?.id;
    const discId = document.getElementById('btn-reader-start-flashcards')?.getAttribute('data-disc-id');
    closeReaderModal();
    if (matId) {
      launchMaterialFlashcards(matId);
      return;
    }
    if (discId) {
      const found = cachedSubjectsList.find((s) => s.id === discId);
      if (found) prepareSubjectQuiz(found.id, found.title, false);
    }
    switchPrepMode('flashcards');
    navigateToPage('page-prep');
  });
}

async function loadMaterials() {
  const grid = document.getElementById('materials-grid');
  if (!grid) return;

  grid.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);padding:2rem;">⏳ Завантаження матеріалів...</p>';

  try {
    const res = await fetch(API_BASE_URL + '/api/materials');
    if (!res.ok) throw new Error('Materials fetch error');
    const data = await res.json();

    if (data && Array.isArray(data.materials)) {
      allMaterials = data.materials;
      materialsLoaded = true;
      materialsVisibleLimit = MATERIALS_PAGE_STEP;
      updateMaterialDisciplinePills(allMaterials);
      renderFilteredMaterials();
      loadDisciplineAnalyticsBar(currentMaterialDiscFilter);
      showToast('📚 Завантажено ' + allMaterials.length + ' матеріалів викладачів', 'success', 2500);
    }
  } catch (err) {
    console.warn('loadMaterials error:', err);
    grid.innerHTML = '<p style="text-align:center;color:var(--color-error);padding:2rem;">❌ Не вдалося завантажити матеріали. Перевірте з\'єднання з API.</p>';
  }
}

async function loadDisciplineAnalyticsBar(discId = 'all') {
  const bar = document.getElementById('materials-analytics-bar');
  if (!bar) return;

  try {
    const qs = discId && discId !== 'all' ? '?disciplineId=' + encodeURIComponent(discId) : '';
    const res = await fetch(API_BASE_URL + '/api/materials/analytics/overview' + qs);
    if (!res.ok) return;
    const data = await res.json();
    const ov = data?.overview;
    if (!ov || ov.totalMaterials === 0) {
      bar.style.display = 'none';
      return;
    }

    const hours = Math.floor(ov.estimatedTotalMinutes / 60);
    const remMins = ov.estimatedTotalMinutes % 60;
    const timeLabel = hours > 0 ? `${hours} год ${remMins} хв` : `${remMins} хв`;

    const topicsHtml = (ov.topTopics || [])
      .slice(0, 5)
      .map((t) => `<span class="analytics-topic-chip">${escapeHtml(t)}</span>`)
      .join('');

    bar.style.display = 'flex';
    bar.innerHTML =
      `<div class="analytics-top-row">` +
        `<div>` +
          `<strong>🧠 Аналітика бази матеріалів: ${escapeHtml(ov.disciplineTitle)}</strong>` +
          `<div style="font-size:0.82rem;color:var(--color-text-muted);">` +
            `📖 Лекцій: ${ov.byType.lecture} · 📊 Слайдів: ${ov.byType.presentation} · 📋 Методичок: ${ov.byType.guideline} · 📑 Силабусів: ${ov.byType.syllabus}` +
          `</div>` +
        `</div>` +
        `<span class="materials-count-pill">Покриття курсу: ${ov.coverageScore}%</span>` +
      `</div>` +
      `<div class="analytics-metrics-grid">` +
        `<div class="analytics-metric-card"><span class="analytics-metric-val">${ov.totalMaterials}</span><span class="analytics-metric-lbl">Усього матеріалів</span></div>` +
        `<div class="analytics-metric-card"><span class="analytics-metric-val">${timeLabel}</span><span class="analytics-metric-lbl">Орієнтовний час вивчення</span></div>` +
        `<div class="analytics-metric-card"><span class="analytics-metric-val">${ov.teachers.length || 1}</span><span class="analytics-metric-lbl">Викладачів у курсі</span></div>` +
        `<div class="analytics-metric-card"><span class="analytics-metric-val">${ov.analyzedCount}</span><span class="analytics-metric-lbl">Проаналізовано AI</span></div>` +
      `</div>` +
      (topicsHtml
        ? `<div class="analytics-topics-row"><strong>🏷️ Ключові теми:</strong> ${topicsHtml}</div>`
        : '');
  } catch {
    // Non-blocking analytics strip
  }
}

function updateMaterialDisciplinePills(materials) {
  const container = document.getElementById('materials-disc-filters');
  if (!container || !Array.isArray(materials) || materials.length === 0) return;

  const counts = {};
  const titles = {};
  materials.forEach((m) => {
    if (m.disciplineId) {
      counts[m.disciplineId] = (counts[m.disciplineId] || 0) + 1;
      if (!titles[m.disciplineId]) {
        titles[m.disciplineId] = m.disciplineTitle || m.disciplineId;
      }
    }
  });

  const shortNames = {
    disc_prog: 'Програмування',
    disc_testing: 'Тестування ПЗ',
    disc_db: 'Бази даних',
    disc_ict: 'ІКТ та моніторинг',
    disc_math: 'Вища математика',
    disc_pm: 'Управління проєктами',
    disc_robotics: 'Робототехніка',
    disc_cloud: 'Хмарні застосунки',
  };

  const formatDisciplineLabel = (discId, fullTitle) => {
    if (shortNames[discId]) return shortNames[discId];
    if (!fullTitle) return discId;
    const lower = fullTitle.toLowerCase();
    if (lower.includes('програмування')) return 'КТП (Програмування)';
    if (lower.includes('вища математика')) return 'Вища математика';
    if (lower.includes('веб')) return 'Веб-технології';
    if (lower.includes('автоматизац')) return 'Основи автоматизації';
    if (lower.includes('графіка')) return 'Комп. графіка';
    if (lower.includes('спротив')) return 'Нац. спротив';
    if (lower.includes('іноземна')) return 'Іноземна мова';
    return fullTitle.length > 22 ? fullTitle.slice(0, 20) + '...' : fullTitle;
  };

  let html = '<button type="button" class="filter-pill ' + (currentMaterialDiscFilter === 'all' ? 'active' : '') + '" data-disc="all">Всі предмети (' + materials.length + ')</button>';

  for (const [discId, count] of Object.entries(counts)) {
    const label = formatDisciplineLabel(discId, titles[discId]);
    const isActive = currentMaterialDiscFilter === discId ? 'active' : '';
    html += '<button type="button" class="filter-pill ' + isActive + '" data-disc="' + escapeHtml(discId) + '">' + escapeHtml(label) + ' (' + count + ')</button>';
  }

  container.innerHTML = html;
}

function renderFilteredMaterials() {
  let filtered = allMaterials;

  if (currentMaterialDiscFilter !== 'all') {
    filtered = filtered.filter((m) => m.disciplineId === currentMaterialDiscFilter);
  }
  if (currentMaterialTypeFilter !== 'all') {
    filtered = filtered.filter((m) => m.type === currentMaterialTypeFilter);
  }
  if (currentMaterialSearchQuery) {
    const q = currentMaterialSearchQuery;
    filtered = filtered.filter(
      (m) =>
        (m.title && m.title.toLowerCase().includes(q)) ||
        (m.topic && m.topic.toLowerCase().includes(q)) ||
        (m.teacher && m.teacher.toLowerCase().includes(q)) ||
        (m.disciplineTitle && m.disciplineTitle.toLowerCase().includes(q)) ||
        (m.summary && m.summary.toLowerCase().includes(q))
    );
  }

  currentFilteredMaterials = filtered;

  const countPill = document.getElementById('materials-showing-count');
  if (countPill) {
    countPill.textContent = `Знайдено: ${filtered.length} з ${allMaterials.length}`;
  }

  renderMaterialsGrid(filtered);
}

function renderMaterialsGrid(materials) {
  const grid = document.getElementById('materials-grid');
  const pagination = document.getElementById('materials-pagination');
  const loadMoreBtn = document.getElementById('btn-materials-load-more');
  if (!grid) return;

  if (materials.length === 0) {
    grid.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);padding:2rem;">🔍 Матеріалів за обраними фільтрами не знайдено.</p>';
    if (pagination) pagination.style.display = 'none';
    return;
  }

  const visibleSlice = materials.slice(0, materialsVisibleLimit);
  const frag = document.createDocumentFragment();

  visibleSlice.forEach((m) => {
    const card = document.createElement('div');
    card.className = 'material-card';
    card.setAttribute('data-material-id', m.id);

    const typeClass = 'material-type-' + m.type;
    const keyPointPreview = m.keyPoints && m.keyPoints.length > 0
      ? '<div class="material-key-points-preview"><strong>📌 Ключові тези:</strong> ' + escapeHtml(m.keyPoints[0]) + '</div>'
      : '';
    const analyzedTag = (m.hasAnalysis || materialAnalysisCache.has(m.id))
      ? '<span class="analysis-badge" style="margin-left:auto;font-size:0.72rem;background:#eff6ff;color:#1d4ed8;">🧠 Проаналізовано</span>'
      : '';

    card.innerHTML =
      '<div class="material-card-header">' +
        '<span class="material-type-badge ' + typeClass + '">' + escapeHtml(m.typeLabel) + '</span>' +
        '<span class="material-pages">' + escapeHtml(m.pagesOrSlides) + '</span>' +
        analyzedTag +
      '</div>' +
      '<div class="material-discipline-tag">' + escapeHtml(m.disciplineTitle) + '</div>' +
      '<h3 class="material-title">' + escapeHtml(m.title) + '</h3>' +
      '<p class="material-teacher-row">👨‍🏫 ' + escapeHtml(m.teacher) + ' · ' + escapeHtml(m.semester) + '</p>' +
      '<p class="material-summary">' + escapeHtml(m.summary) + '</p>' +
      keyPointPreview +
      '<div class="material-actions" style="display:flex;gap:0.45rem;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-primary btn-sm btn-read-material" data-material-id="' + escapeHtml(m.id) + '">📖 Читати</button>' +
        '<button type="button" class="btn btn-outline btn-sm btn-analyze-material" data-material-id="' + escapeHtml(m.id) + '">🧠 Аналіз</button>' +
        '<button type="button" class="btn btn-outline btn-sm btn-quiz-material" data-material-id="' + escapeHtml(m.id) + '">🎯 Квіз</button>' +
      '</div>';

    frag.appendChild(card);
  });

  grid.innerHTML = '';
  grid.appendChild(frag);

  if (pagination && loadMoreBtn) {
    const remaining = materials.length - visibleSlice.length;
    if (remaining > 0) {
      pagination.style.display = 'flex';
      loadMoreBtn.textContent = `⬇ Показати ще ${Math.min(MATERIALS_PAGE_STEP, remaining)} матеріалів (залишилось ${remaining})`;
    } else {
      pagination.style.display = 'none';
    }
  }
}

function filterMaterialsByDisc(discId) {
  currentMaterialDiscFilter = discId;
  materialsVisibleLimit = MATERIALS_PAGE_STEP;
  // Update active filter pill
  const discFilters = document.getElementById('materials-disc-filters');
  if (discFilters) {
    discFilters.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
    const target = discFilters.querySelector('[data-disc="' + discId + '"]');
    if (target) target.classList.add('active');
    else {
      const allPill = discFilters.querySelector('[data-disc="all"]');
      if (allPill) allPill.classList.add('active');
      currentMaterialDiscFilter = 'all';
    }
  }
  if (materialsLoaded) {
    renderFilteredMaterials();
    loadDisciplineAnalyticsBar(currentMaterialDiscFilter);
  } else {
    loadMaterials();
  }
}

function switchReaderTab(tabName) {
  const tabs = document.querySelectorAll('#reader-tabs .reader-tab-btn');
  tabs.forEach((btn) => {
    const active = btn.getAttribute('data-reader-tab') === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const contentPanel = document.getElementById('reader-tab-content');
  const analysisPanel = document.getElementById('reader-tab-analysis');
  const quizPanel = document.getElementById('reader-tab-quiz');
  const jsonPanel = document.getElementById('reader-tab-json');

  if (contentPanel) contentPanel.style.display = tabName === 'content' ? 'block' : 'none';
  if (analysisPanel) analysisPanel.style.display = tabName === 'analysis' ? 'block' : 'none';
  if (quizPanel) quizPanel.style.display = tabName === 'quiz' ? 'block' : 'none';
  if (jsonPanel) jsonPanel.style.display = tabName === 'json' ? 'block' : 'none';

  if ((tabName === 'analysis' || tabName === 'quiz') && activeReaderMaterial?.id) {
    loadMaterialAnalysis(activeReaderMaterial.id, false);
  }
  if (tabName === 'json' && activeReaderMaterial?.id) {
    loadMaterialJsonModel(activeReaderMaterial.id, false);
  }
}

const materialJsonCache = new Map();

async function loadMaterialJsonModel(materialId, forceRefresh = false) {
  const jsonBody = document.getElementById('reader-json-body');
  if (!jsonBody) return;

  if (!forceRefresh && materialJsonCache.has(materialId)) {
    renderMaterialJsonPanel(materialJsonCache.get(materialId));
    return;
  }

  jsonBody.innerHTML =
    '<div class="analysis-loading-state">📦 Конвертуємо матеріал викладача у валідовану структуру CanonicalMaterialJson v2.0...</div>';

  try {
    const qs = forceRefresh ? '?refresh=true' : '';
    const res = await fetch(`${API_BASE_URL}/api/materials/${encodeURIComponent(materialId)}/json${qs}`);
    if (!res.ok) throw new Error('Не вдалося скомпілювати JSON');
    const data = await res.json();
    if (!data?.compiledJson) throw new Error('Порожня JSON-модель');

    materialJsonCache.set(materialId, data.compiledJson);
    renderMaterialJsonPanel(data.compiledJson);
  } catch (err) {
    jsonBody.innerHTML = `<div class="analysis-loading-state" style="color:var(--color-error);">❌ Помилка JSON-обробки: ${escapeHtml(err.message)}</div>`;
  }
}

function renderMaterialJsonPanel(j) {
  const jsonBody = document.getElementById('reader-json-body');
  if (!jsonBody || !j) return;

  const prettyStr = JSON.stringify(j, null, 2);

  jsonBody.innerHTML =
    `<div class="analysis-summary-banner" style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.85rem;">` +
      `<div>` +
        `<strong>📦 Структурована JSON-модель матеріалу (Schema v${escapeHtml(j.schemaVersion)})</strong>` +
        `<div style="font-size:0.82rem;color:var(--color-text-muted);">Відбиток SHA-256: <code>${escapeHtml(j.fingerprint)}</code> · Згенеровано: ${escapeHtml((j.compiledAt || '').slice(0, 19).replace('T', ' '))}</div>` +
      `</div>` +
      `<div style="display:flex;gap:0.45rem;flex-wrap:wrap;">` +
        `<button type="button" class="btn btn-outline btn-sm" id="btn-json-copy">📋 Копіювати JSON</button>` +
        `<button type="button" class="btn btn-primary btn-sm" id="btn-json-download">📥 Завантажити .JSON</button>` +
        `<button type="button" class="btn btn-outline btn-sm" id="btn-json-to-report">📝 У звіт ЛР</button>` +
      `</div>` +
    `</div>` +
    `<div class="json-stats-grid">` +
      `<div class="json-stat-box"><span class="json-stat-val">${j.stats?.modulesCount || 0}</span><span class="json-stat-lbl">Змістових блоків</span></div>` +
      `<div class="json-stat-box"><span class="json-stat-val">${j.stats?.conceptsCount || 0}</span><span class="json-stat-lbl">Понять у JSON</span></div>` +
      `<div class="json-stat-box"><span class="json-stat-val">${j.stats?.formulasCount || 0}</span><span class="json-stat-lbl">Формул / правил</span></div>` +
      `<div class="json-stat-box"><span class="json-stat-val">${j.stats?.quizQuestionsCount || 0}</span><span class="json-stat-lbl">Питань у квіз-банку</span></div>` +
      `<div class="json-stat-box"><span class="json-stat-val">${(j.flashcardSeeds || []).length}</span><span class="json-stat-lbl">Насінин карток SM-2</span></div>` +
    `</div>` +
    `<pre class="json-code-viewer" id="json-raw-pre">${escapeHtml(prettyStr)}</pre>`;

  document.getElementById('btn-json-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prettyStr);
      StudyFlowSound.good();
      showToast('📋 Структурований JSON скопійовано в буфер обміну!', 'success', 2200);
    } catch {
      showToast('Не вдалося скопіювати JSON автоматично', 'warning');
    }
  });

  document.getElementById('btn-json-download')?.addEventListener('click', () => {
    window.open(`${API_BASE_URL}/api/materials/${encodeURIComponent(j.materialId)}/json?download=1`, '_blank');
    StudyFlowSound.good();
    showToast('📥 Завантажуємо файл JSON-моделі...', 'success', 2000);
  });

  document.getElementById('btn-json-to-report')?.addEventListener('click', () => {
    closeReaderModal();
    openReportStudioForDiscipline(j.metadata?.disciplineId);
    const themeEl = document.getElementById('rep-theme');
    const goalEl = document.getElementById('rep-goal');
    const contentEl = document.getElementById('rep-content');
    const cqEl = document.getElementById('rep-control-questions');

    if (j.labTemplate) {
      if (j.labTemplate.labNumber) document.getElementById('rep-lab-number').value = String(j.labTemplate.labNumber);
      if (themeEl) themeEl.value = j.labTemplate.theme || j.metadata?.cleanTopic || '';
      if (goalEl) goalEl.value = j.labTemplate.goal || '';
      if (contentEl && Array.isArray(j.labTemplate.tasks)) {
        contentEl.value = j.labTemplate.tasks
          .map((t, i) => `Завдання ${i + 1}.\n${t}\n[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]`)
          .join('\n\n');
      }
      if (cqEl && Array.isArray(j.labTemplate.controlQuestions)) {
        cqEl.value = j.labTemplate.controlQuestions.map((qa, i) => `${i + 1}. ${qa.question}\n${qa.answer}`).join('\n\n');
      }
    } else {
      if (themeEl) themeEl.value = j.metadata?.cleanTopic || j.metadata?.title || '';
      if (goalEl) goalEl.value = `Дослідити основні положення теми «${j.metadata?.cleanTopic || ''}» та виконати практичну верифікацію.`;
      if (contentEl && Array.isArray(j.modules)) {
        contentEl.value = j.modules
          .map((m, i) => `Завдання ${i + 1}. ${m.title}\n${m.summary}\n[ВСТАВТЕ ВАШІ РЕЗУЛЬТАТИ ТА СКРІНШОТ ЕКРАНА]`)
          .join('\n\n');
      }
    }
    syncReportTitlePreview();
    showToast('📝 Дані з JSON-моделі матеріалу перенесено у конструктор звіту ЛР!', 'success', 2800);
  });
}

async function loadMaterialAnalysis(materialId, forceRefresh = false) {
  const analysisBody = document.getElementById('reader-analysis-body');
  const quizBody = document.getElementById('reader-quiz-body');

  if (!forceRefresh && materialAnalysisCache.has(materialId)) {
    const cached = materialAnalysisCache.get(materialId);
    renderMaterialAnalysisPanel(cached);
    renderMaterialQuizTab(cached);
    return;
  }

  if (analysisBody) {
    analysisBody.innerHTML = '<div class="analysis-loading-state">🧠 Виконуємо глибокий аналіз матеріалу (терміни, питання на захист, підводні камені, квіз)...</div>';
  }
  if (quizBody) {
    quizBody.innerHTML = '<div class="analysis-loading-state">🎯 Формуємо персоналізовані тестові питання...</div>';
  }

  try {
    const res = await fetch(API_BASE_URL + '/api/materials/' + encodeURIComponent(materialId) + '/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceRefresh }),
    });
    if (!res.ok) throw new Error('Analysis error');
    const data = await res.json();
    if (!data?.analysis) throw new Error('No analysis returned');

    materialAnalysisCache.set(materialId, data.analysis);
    renderMaterialAnalysisPanel(data.analysis);
    renderMaterialQuizTab(data.analysis);
    loadDisciplineAnalyticsBar(currentMaterialDiscFilter);
  } catch (err) {
    if (analysisBody) {
      analysisBody.innerHTML = `<div class="analysis-loading-state" style="color:var(--color-error);">❌ Помилка аналізу матеріалу: ${escapeHtml(err.message)}</div>`;
    }
  }
}

function buildTopicSegmentsHtml(a) {
  const segs = Array.isArray(a.topicSegments) ? a.topicSegments : [];
  if (segs.length === 0) return '';

  const cardsHtml = segs
    .map(
      (s) =>
        `<div class="topic-segment-card">` +
          `<div class="topic-segment-head">` +
            `<span class="topic-segment-num">Змістовий блок ${s.index}</span>` +
            `<span class="topic-segment-time">⏱️ ~${s.estimatedMinutes || 12} хв · 12 питань</span>` +
          `</div>` +
          `<div class="topic-segment-title">${escapeHtml(s.title)}</div>` +
          `<div class="topic-segment-desc">${escapeHtml(s.summary)}</div>` +
          `<div class="topic-segment-actions">` +
            `<button type="button" class="btn btn-primary btn-xs btn-launch-seg-quiz" data-mat-id="${escapeHtml(a.materialId)}" data-seg-id="${escapeHtml(s.segmentId)}" data-seg-title="${escapeHtml(s.title)}">🎯 Квіз за блоком (12 пит.)</button>` +
            `<button type="button" class="btn btn-outline btn-xs btn-launch-seg-cards" data-mat-id="${escapeHtml(a.materialId)}" data-seg-id="${escapeHtml(s.segmentId)}" data-seg-title="${escapeHtml(s.title)}">🃏 Картки блоку</button>` +
          `</div>` +
        `</div>`
    )
    .join('');

  return (
    `<div class="analysis-section-card">` +
      `<div class="analysis-section-title">🧩 Великі змістові блоки матеріалу (${segs.length} модулів · по 12 питань у кожному):</div>` +
      `<div class="topic-segments-grid">${cardsHtml}</div>` +
    `</div>`
  );
}

function bindTopicSegmentButtons(container) {
  if (!container) return;
  container.querySelectorAll('.btn-launch-seg-quiz').forEach((btn) => {
    btn.addEventListener('click', () => {
      const matId = btn.getAttribute('data-mat-id');
      const segId = btn.getAttribute('data-seg-id');
      const segTitle = btn.getAttribute('data-seg-title');
      closeReaderModal();
      launchMaterialTopicSegment(matId, segId, segTitle, 'quiz');
    });
  });
  container.querySelectorAll('.btn-launch-seg-cards').forEach((btn) => {
    btn.addEventListener('click', () => {
      const matId = btn.getAttribute('data-mat-id');
      const segId = btn.getAttribute('data-seg-id');
      const segTitle = btn.getAttribute('data-seg-title');
      closeReaderModal();
      launchMaterialTopicSegment(matId, segId, segTitle, 'flashcards');
    });
  });
}

async function launchMaterialTopicSegment(materialId, segmentId, topicTitle, mode = 'quiz') {
  showToast(`🎯 Формуємо розширений ${mode === 'flashcards' ? 'набір карток' : 'квіз (12 питань)'} за блоком «${topicTitle}»...`, 'info', 2000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/materials/${encodeURIComponent(materialId)}/topic-quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ segmentId, topicTitle, count: 12 }),
    });
    if (!res.ok) throw new Error('Не вдалося сформувати завдання за обраним блоком');
    const data = await res.json();

    if (data.disciplineId) {
      currentDisciplineId = data.disciplineId;
      currentDisciplineTitle = data.disciplineTitle || currentDisciplineTitle;
      const dropdown = document.getElementById('prep-subject-dropdown');
      if (dropdown) dropdown.value = data.disciplineId;
      const found = cachedSubjectsList.find((s) => s.id === data.disciplineId);
      if (found) updatePrepDisciplineBanner(found);
    }

    if (Array.isArray(data.flashcards) && data.flashcards.length > 0) {
      loadFlashcardDeck(data.flashcards, `${data.disciplineTitle || ''} · ${data.topicTitle}`);
    }
    if (data.quiz && Array.isArray(data.quiz.questions) && data.quiz.questions.length > 0) {
      startInteractiveQuiz(data.quiz, {
        kind: 'focus',
        isMaterialQuiz: true,
        materialTitle: `${data.materialTitle || ''} → ${data.topicTitle}`,
      });
    }

    switchPrepMode(mode === 'flashcards' ? 'flashcards' : 'quiz');
    navigateToPage('page-prep');
    StudyFlowSound.good();
    showToast(`🚀 Готово! Запущено блок «${data.topicTitle}» (${data.quiz?.questions?.length || 0} питань)`, 'success', 2600);
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  }
}

function renderMaterialAnalysisPanel(a) {
  const body = document.getElementById('reader-analysis-body');
  if (!body || !a) return;

  const stars = '★'.repeat(a.difficultyLevel || 2) + '☆'.repeat(5 - (a.difficultyLevel || 2));
  const sourceBadge = a.analysisSource === 'ai' ? '✨ Qwen AI Аналіз' : '⚡ Інтелектуальний NLP-аналіз';
  const topicSegmentsHtml = buildTopicSegmentsHtml(a);

  const outlineHtml = (a.structureOutline || [])
    .map(
      (sec, idx) =>
        `<div style="padding:0.45rem 0;border-bottom:1px dashed var(--color-border);">` +
          `<strong>${idx + 1}. ${escapeHtml(sec.heading)}</strong>` +
          `<div style="font-size:0.83rem;color:var(--color-text-muted);">${escapeHtml(sec.summary)}</div>` +
        `</div>`
    )
    .join('');

  const glossaryHtml = (a.glossary || [])
    .map(
      (g) =>
        `<div class="glossary-item">` +
          `<div class="glossary-term">${escapeHtml(g.term)}</div>` +
          `<div class="glossary-def">${escapeHtml(g.definition)}</div>` +
        `</div>`
    )
    .join('');

  const defenseHtml = (a.defenseQuestions || [])
    .map(
      (dq, idx) =>
        `<details class="defense-qa-item" ${idx === 0 ? 'open' : ''}>` +
          `<summary>` +
            `<span>❓ ${escapeHtml(dq.question)}</span>` +
            `<span class="analysis-badge">${escapeHtml(dq.difficulty || 'середнє')}</span>` +
          `</summary>` +
          `<div class="defense-qa-answer"><strong>✅ Орієнтир відповіді:</strong> ${escapeHtml(dq.expectedAnswer)}</div>` +
        `</details>`
    )
    .join('');

  const pitfallsHtml = (a.pitfalls || [])
    .map((p) => `<li>⚠️ ${escapeHtml(p)}</li>`)
    .join('');

  const planHtml = (a.studyPlan || [])
    .map((step) => `<li>${escapeHtml(step)}</li>`)
    .join('');

  body.innerHTML =
    `<div class="analysis-summary-banner">` +
      `<div class="analysis-badges-row">` +
        `<span class="analysis-badge">${sourceBadge}</span>` +
        `<span class="analysis-badge">Складність: ${stars} (${escapeHtml(a.difficultyLabel)})</span>` +
        `<span class="analysis-badge">⏱️ ~${a.estimatedMinutes} хв вивчення</span>` +
        `<span class="analysis-badge">📊 Повнота: ${a.readinessScore}%</span>` +
        `<button type="button" class="btn btn-outline btn-sm" id="btn-refresh-material-analysis" style="margin-left:auto;padding:0.2rem 0.6rem;font-size:0.78rem;">🔄 Оновити</button>` +
      `</div>` +
      `<p style="font-size:0.92rem;color:var(--color-text-main);line-height:1.55;">${escapeHtml(a.executiveSummary)}</p>` +
    `</div>` +
    `${topicSegmentsHtml}` +
    `<div class="analysis-section-card">` +
      `<div class="analysis-section-title">📚 Глосарій ключових понять (${(a.glossary || []).length})</div>` +
      `<div class="glossary-grid">${glossaryHtml}</div>` +
    `</div>` +
    `<div class="analysis-section-card">` +
      `<div class="analysis-section-title">🎓 Контрольні питання викладача на захист / колоквіум</div>` +
      `<div class="defense-qa-list">${defenseHtml}</div>` +
    `</div>` +
    `<div class="analysis-section-card">` +
      `<div class="analysis-section-title">🚧 Типові помилки та підводні камені</div>` +
      `<ul class="pitfalls-list">${pitfallsHtml}</ul>` +
    `</div>` +
    `<div class="analysis-section-card">` +
      `<div class="analysis-section-title">🗺️ Структура матеріалу та план підготовки</div>` +
      `${outlineHtml}` +
      `<ol class="study-plan-list" style="margin-top:0.8rem;">${planHtml}</ol>` +
    `</div>`;

  document.getElementById('btn-refresh-material-analysis')?.addEventListener('click', () => {
    loadMaterialAnalysis(a.materialId, true);
  });
  bindTopicSegmentButtons(body);
}

function renderMaterialQuizTab(a) {
  const body = document.getElementById('reader-quiz-body');
  if (!body || !a) return;

  const qs = a.quizQuestions || [];
  const topicSegmentsHtml = buildTopicSegmentsHtml(a);
  const previewItems = qs
    .slice(0, 4)
    .map(
      (q, i) =>
        `<div class="quiz-preview-row">` +
          `<strong>${i + 1}. ${escapeHtml(q.question)}</strong>` +
          `<div style="font-size:0.8rem;color:var(--color-text-muted);margin-top:0.2rem;">4 варіанти відповіді · Тема: ${escapeHtml(q.topic || a.title)}</div>` +
        `</div>`
    )
    .join('');

  body.innerHTML =
    `<div class="analysis-summary-banner" style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;">` +
      `<div>` +
        `<strong>🎯 Загальний квіз за всім матеріалом (${qs.length} питань)</strong>` +
        `<div style="font-size:0.84rem;color:var(--color-text-muted);">Або оберіть окрему тему нижче, якщо у файлі викладача зібрано декілька лекцій/тем</div>` +
      `</div>` +
      `<button type="button" class="btn btn-primary" id="btn-launch-material-quiz-tab">🚀 Квіз за всім матеріалом</button>` +
    `</div>` +
    `${topicSegmentsHtml}` +
    `<div style="display:flex;flex-direction:column;gap:0.55rem;">` +
      `<div style="font-weight:600;font-size:0.88rem;color:var(--color-text-muted);">Приклади запитань матеріалу:</div>` +
      `${previewItems}` +
    `</div>`;

  document.getElementById('btn-launch-material-quiz-tab')?.addEventListener('click', () => {
    closeReaderModal();
    launchMaterialQuiz(a.materialId);
  });
  bindTopicSegmentButtons(body);
}

async function launchMaterialQuiz(materialId) {
  showToast('🎯 Генеруємо інтерактивний квіз за обраним матеріалом...', 'info', 2000);
  try {
    const res = await fetch(API_BASE_URL + '/api/materials/' + encodeURIComponent(materialId) + '/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error('Не вдалося згенерувати квіз за матеріалом');
    const data = await res.json();
    if (!data?.quiz?.questions?.length) throw new Error('Питання відсутні');

    if (data.disciplineId) {
      currentDisciplineId = data.disciplineId;
      currentDisciplineTitle = data.disciplineTitle || currentDisciplineTitle;
      const dropdown = document.getElementById('prep-subject-dropdown');
      if (dropdown) dropdown.value = data.disciplineId;
      const found = cachedSubjectsList.find((s) => s.id === data.disciplineId);
      if (found) updatePrepDisciplineBanner(found);
    }

    switchPrepMode('quiz');
    navigateToPage('page-prep');
    startInteractiveQuiz(data.quiz, {
      kind: 'material',
      isMaterialQuiz: true,
      materialTitle: data.quiz.title.replace(/^Квіз за матеріалом:\s*/i, ''),
    });
    StudyFlowSound.good();
    showToast(`🚀 Квіз запущено! ${data.quiz.questions.length} питань за обраним матеріалом.`, 'success', 2500);
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  }
}

async function launchMaterialFlashcards(materialId) {
  showToast('🃏 Формуємо оптимізовані флеш-картки SM-2 за матеріалом...', 'info', 1800);
  try {
    const res = await fetch(API_BASE_URL + '/api/materials/' + encodeURIComponent(materialId) + '/flashcards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error('Не вдалося сформувати флеш-картки за матеріалом');
    const data = await res.json();
    if (!data?.flashcards?.length) throw new Error('Картки відсутні');

    if (data.disciplineId) {
      currentDisciplineId = data.disciplineId;
      currentDisciplineTitle = data.disciplineTitle || currentDisciplineTitle;
      const dropdown = document.getElementById('prep-subject-dropdown');
      if (dropdown) dropdown.value = data.disciplineId;
      const found = cachedSubjectsList.find((s) => s.id === data.disciplineId);
      if (found) updatePrepDisciplineBanner(found);
    }

    loadFlashcardDeck(data.flashcards, `${data.disciplineTitle || currentDisciplineTitle} · ${data.materialTitle || ''}`);
    switchPrepMode('flashcards');
    navigateToPage('page-prep');
    StudyFlowSound.good();
    showToast(`🃏 Готово! ${data.flashcards.length} флеш-карток за матеріалом «${data.materialTitle || ''}»`, 'success', 2800);
  } catch (err) {
    showToast('❌ ' + err.message, 'error');
  }
}

async function openMaterialReader(materialId, initialTab = 'content') {
  const modal = document.getElementById('material-reader-modal');
  if (!modal) return;

  try {
    const res = await fetch(API_BASE_URL + '/api/materials/' + encodeURIComponent(materialId));
    if (!res.ok) throw new Error('Material fetch error');
    const data = await res.json();
    const m = data.material;
    if (!m) throw new Error('No material data');

    activeReaderMaterial = m;
    if (data.cachedAnalysis) {
      materialAnalysisCache.set(m.id, data.cachedAnalysis);
    }

    const titleEl = document.getElementById('reader-title');
    if (titleEl) titleEl.textContent = m.title;

    const discBadge = document.getElementById('reader-discipline-badge');
    if (discBadge) discBadge.textContent = m.disciplineTitle;

    const teacherEl = document.getElementById('reader-teacher');
    if (teacherEl) teacherEl.textContent = m.teacher;

    const pagesEl = document.getElementById('reader-pages');
    if (pagesEl) pagesEl.textContent = m.pagesOrSlides;

    const typeBadge = document.getElementById('reader-type-badge');
    if (typeBadge) typeBadge.textContent = m.typeLabel;

    const sourceLink = document.getElementById('reader-source-link');
    if (sourceLink) {
      if (m.sourceUrl) {
        sourceLink.href = m.sourceUrl;
        sourceLink.style.display = 'inline';
        sourceLink.textContent = m.type === 'syllabus' ? '📥 Завантажити силабус JetIQ (.PDF)' : '🔗 Офіційний репозиторій JetIQ ВНТУ';
      } else {
        sourceLink.style.display = 'none';
      }
    }

    const kpList = document.getElementById('reader-key-points-list');
    if (kpList && m.keyPoints) {
      kpList.innerHTML = m.keyPoints.map((kp) => '<li>' + escapeHtml(kp) + '</li>').join('');
    }

    const contentEl = document.getElementById('reader-content-text');
    if (contentEl) contentEl.textContent = m.content || 'Матеріал недоступний';

    const fcBtn = document.getElementById('btn-reader-start-flashcards');
    if (fcBtn) fcBtn.setAttribute('data-disc-id', m.disciplineId);

    // Show modal & switch to requested tab (content or analysis)
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    switchReaderTab(initialTab);
    StudyFlowSound.hint();
  } catch (err) {
    showToast('❌ Не вдалось завантажити матеріал: ' + err.message, 'error');
  }
}

function closeReaderModal() {
  const modal = document.getElementById('material-reader-modal');
  if (modal) {
    modal.style.display = 'none';
    document.body.style.overflow = '';
  }
}

/* ==========================================================================
   11. JetIQ Material Ingestion & Sync UI
   ========================================================================== */

function initJetIqMaterialSyncUI() {
  const compileAllBtn = document.getElementById('btn-compile-all-json');
  const syncBtn = document.getElementById('btn-sync-jetiq-materials');
  const openAddBtn = document.getElementById('btn-open-add-material-modal');
  const addModal = document.getElementById('add-material-modal');
  const closeAddBtn = document.getElementById('btn-close-add-material');
  const cancelAddBtn = document.getElementById('btn-cancel-add-material');
  const addForm = document.getElementById('form-add-material');
  const fileDropzone = document.getElementById('add-mat-file-dropzone');
  const fileInput = document.getElementById('add-mat-file-input');

  // Batch-compile all materials of current discipline into Canonical JSON v2.0
  if (compileAllBtn) {
    compileAllBtn.addEventListener('click', async () => {
      compileAllBtn.disabled = true;
      const orig = compileAllBtn.textContent;
      compileAllBtn.textContent = '⏳ Компіляція JSON...';
      try {
        const res = await fetch(`${API_BASE_URL}/api/materials/compile-json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ disciplineId: currentMaterialDiscFilter }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Помилка JSON-компіляції');

        StudyFlowSound.easy();
        showToast(
          `📦 Успішно переведено в JSON: ${data.compiledCount} матеріалів (${data.totalModules} блоків · ${data.totalQuizQuestions} питань)!`,
          'success',
          3800
        );
        loadDisciplineAnalyticsBar(currentMaterialDiscFilter);
      } catch (err) {
        showToast(`❌ ${err.message}`, 'error');
      } finally {
        compileAllBtn.disabled = false;
        compileAllBtn.textContent = orig;
      }
    });
  }

  // Fast File Upload (.DOCX, .PPTX, .TXT, .MD, .JSON) -> Extract -> Save -> Compile JSON
  const handleUploadedTeacherFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const discSelect = document.getElementById('add-mat-disc');
      const discId = discSelect ? discSelect.value : 'disc_prog';
      const discTitle = discSelect && discSelect.selectedOptions[0] ? discSelect.selectedOptions[0].textContent : undefined;
      const teacherVal = document.getElementById('add-mat-teacher')?.value?.trim() || undefined;
      const titleVal = document.getElementById('add-mat-title-input')?.value?.trim() || undefined;

      showToast(`📂 Обробляємо файл «${file.name}» та переводимо в JSON...`, 'info', 2500);
      try {
        const res = await fetch(`${API_BASE_URL}/api/materials/upload-file`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            dataBase64: String(reader.result || ''),
            disciplineId: discId,
            disciplineTitle: discTitle,
            teacher: teacherVal,
            title: titleVal,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Помилка обробки файлу');

        if (data.material) {
          allMaterials.unshift(data.material);
          if (data.compiledJson) materialJsonCache.set(data.material.id, data.compiledJson);
          updateMaterialDisciplinePills(allMaterials);
          renderFilteredMaterials();
        }
        if (addModal) {
          addModal.style.display = 'none';
          document.body.style.overflow = '';
        }
        StudyFlowSound.fanfare();
        showToast(`✅ ${data.message}`, 'success', 3800);
        if (data.material?.id) {
          openMaterialReader(data.material.id, 'json');
        }
      } catch (err) {
        showToast(`❌ ${err.message}`, 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  fileDropzone?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) handleUploadedTeacherFile(e.target.files[0]);
    fileInput.value = '';
  });
  fileDropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    fileDropzone.style.borderColor = 'var(--color-primary)';
  });
  fileDropzone?.addEventListener('dragleave', () => {
    fileDropzone.style.borderColor = '';
  });
  fileDropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    fileDropzone.style.borderColor = '';
    if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
      handleUploadedTeacherFile(e.dataTransfer.files[0]);
    }
  });

  // Sync with JetIQ API
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      const originalText = syncBtn.textContent;
      syncBtn.textContent = '⏳ Синхронізація з JetIQ API...';

      try {
        StudyFlowSound.flip();
        showToast("🔄 З'єднання з JetIQ API та опитування навчальних журналів...", 'info', 2500);

        const res = await fetch(API_BASE_URL + '/api/materials/sync-jetiq', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Помилка синхронізації з JetIQ');
        }

        StudyFlowSound.easy();
        showToast('✅ ' + data.message, 'success', 4000);

        if (Array.isArray(data.materials)) {
          allMaterials = data.materials;
          materialsLoaded = true;
          updateMaterialDisciplinePills(allMaterials);
          renderFilteredMaterials();
        } else {
          await loadMaterials();
        }
        await loadSubjects();
      } catch (err) {
        showToast('❌ Помилка синхронізації: ' + err.message, 'error');
      } finally {
        syncBtn.disabled = false;
        syncBtn.textContent = originalText;
      }
    });
  }

  // Open Add Material Modal
  if (openAddBtn && addModal) {
    openAddBtn.addEventListener('click', () => {
      addModal.style.display = 'flex';
      document.body.style.overflow = 'hidden';
      StudyFlowSound.hint();
    });
  }

  // Close Add Material Modal
  function closeAddModal() {
    if (addModal) {
      addModal.style.display = 'none';
      document.body.style.overflow = '';
    }
  }

  if (closeAddBtn) closeAddBtn.addEventListener('click', closeAddModal);
  if (cancelAddBtn) cancelAddBtn.addEventListener('click', closeAddModal);
  if (addModal) {
    addModal.addEventListener('click', (e) => {
      if (e.target === addModal) closeAddModal();
    });
  }

  // Form Submit: Ingest Material
  if (addForm) {
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const discSelect = document.getElementById('add-mat-disc');
      const discId = discSelect ? discSelect.value : 'disc_prog';
      const discTitle = discSelect && discSelect.selectedOptions[0] ? discSelect.selectedOptions[0].textContent : undefined;

      const type = document.getElementById('add-mat-type')?.value || 'lecture';
      const title = document.getElementById('add-mat-title-input')?.value?.trim();
      const teacher = document.getElementById('add-mat-teacher')?.value?.trim();
      const topic = document.getElementById('add-mat-topic')?.value?.trim();
      const sourceUrl = document.getElementById('add-mat-url')?.value?.trim() || undefined;
      const summary = document.getElementById('add-mat-summary')?.value?.trim();
      const content = document.getElementById('add-mat-content')?.value?.trim();
      const rawKp = document.getElementById('add-mat-keypoints')?.value || '';
      const keyPoints = rawKp.split('\n').map((s) => s.trim()).filter(Boolean);

      if (!title || !teacher || !topic || !content) {
        showToast('Будь ласка, заповніть обов\'язкові поля', 'warning');
        return;
      }

      const submitBtn = document.getElementById('btn-submit-add-material');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ Збереження в базу даних...';
      }

      try {
        const payload = {
          disciplineId: discId,
          disciplineTitle: discTitle,
          type,
          title,
          teacher,
          topic,
          sourceUrl,
          summary: summary || topic,
          content,
          keyPoints: keyPoints.length > 0 ? keyPoints : [topic],
        };

        const res = await fetch(API_BASE_URL + '/api/materials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Помилка збереження матеріалу');
        }

        StudyFlowSound.good();
        showToast('✅ Матеріал «' + title + '» успішно внесено до бази знань!', 'success', 3500);

        if (data.material) {
          allMaterials.unshift(data.material);
          renderFilteredMaterials();
        }

        addForm.reset();
        closeAddModal();
      } catch (err) {
        showToast('❌ Помилка внесення матеріалу: ' + err.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '💾 Зберегти в базу даних';
        }
      }
    });
  }
}


/* ==========================================================================
   12. Protected Admin Control Center (#/admin) — telemetry, sessions, materials, bank, audit log
   ========================================================================== */

let adminLiveTimer = null;

function getAdminToken() {
  return sessionStorage.getItem('studyflow_admin_token') || '';
}

async function adminFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('X-StudyFlow-Admin-Token', getAdminToken());
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  if (res.status === 401) {
    sessionStorage.removeItem('studyflow_admin_token');
    stopAdminLive();
    showAdminLoginGate();
    throw new Error('Сесію адміністратора завершено — увійдіть повторно');
  }
  return res;
}

function showAdminLoginGate() {
  document.getElementById('admin-login-gate')?.style.setProperty('display', 'block');
  document.getElementById('admin-dashboard-view')?.style.setProperty('display', 'none');
}

function stopAdminLive() {
  if (adminLiveTimer) {
    clearInterval(adminLiveTimer);
    adminLiveTimer = null;
  }
  const btn = document.getElementById('btn-adm-live-toggle');
  if (btn) btn.textContent = '⚡ Авто (5с): Вимк';
}

function openAdminPage() {
  document.querySelectorAll('.app-page').forEach((p) => {
    p.classList.remove('active');
    p.style.display = 'none';
  });
  const loginSection = document.getElementById('jetiq-login-section');
  if (loginSection) loginSection.style.display = 'none';
  const page = document.getElementById('page-admin');
  if (page) {
    page.classList.add('active');
    page.style.display = '';
  }
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (getAdminToken()) {
    document.getElementById('admin-login-gate')?.style.setProperty('display', 'none');
    document.getElementById('admin-dashboard-view')?.style.setProperty('display', 'flex');
    refreshAdminDashboard();
  } else {
    showAdminLoginGate();
  }
}

function leaveAdminToStudent() {
  stopAdminLive();
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if (localStorage.getItem('studyflow_logged_in') === 'true') {
    showMainApp();
  } else {
    showLoginForm();
  }
}

function admFmtUptime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} год ${m} хв` : `${m} хв ${sec % 60} с`;
}

function renderAdminDashboard(d) {
  const rt = d.runtime;
  const m = rt.metrics;
  const sv = d.services;

  const setTxt = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  setTxt('adm-user-badge', d.adminUser);
  setTxt('adm-env-badge', rt.isCloudRender ? 'CLOUD · RENDER' : (rt.environment || 'LOCAL').toUpperCase());

  const kpi = (val, label, sub) =>
    `<div class="admin-kpi-box"><span class="admin-kpi-val">${escapeHtml(val)}</span>` +
    `<span class="results-kpi-lbl">${escapeHtml(label)}</span><span class="admin-kpi-sub">${escapeHtml(sub || '')}</span></div>`;

  const kpiGrid = document.getElementById('admin-kpi-grid');
  if (kpiGrid) {
    kpiGrid.innerHTML =
      kpi(admFmtUptime(rt.uptimeSeconds), 'Аптайм сервера', `${rt.nodeVersion} · ${rt.platform}`) +
      kpi(String(m.totalApiRequests), 'API-запитів усього', `2xx: ${m.status2xx} · 4xx: ${m.status4xx} · 5xx: ${m.status5xx}`) +
      kpi(`${m.avgLatencyMs} мс`, 'Середня затримка API', `Пам'ять: ${rt.memory.rssMb} МБ (heap ${rt.memory.heapUsedMb}/${rt.memory.heapTotalMb})`) +
      kpi(String(d.users.activeSessionsCount), 'Активні сесії студентів', `Адмін-сесій: ${rt.activeAdminSessions}`) +
      kpi(String(m.quizzesSubmitted), 'Пройдено квізів', `Сесій карток SM-2: ${m.flashcardSessions}`) +
      kpi(String(m.reportsDocxGenerated + m.reportsPdfGenerated), 'Згенеровано звітів ЛР', `DOCX: ${m.reportsDocxGenerated} · PDF: ${m.reportsPdfGenerated}`) +
      kpi(String(d.materials.totalCount), 'Матеріалів викладачів', `Лекцій ${d.materials.byType.lecture} · Презентацій ${d.materials.byType.presentation} · Методичок ${d.materials.byType.guideline} · Силабусів ${d.materials.byType.syllabus}`) +
      kpi(String(m.jsonCompilations), 'JSON-компіляцій', `Завантажено файлів: ${m.materialsUploaded} · Anki-експортів: ${m.ankiExports}`);
  }

  const dot = (ok) => `<span class="status-dot ${ok ? 'status-ok' : 'status-unknown'}" style="display:inline-block;margin-right:0.35rem;"></span>`;
  const strip = document.getElementById('admin-services-strip');
  if (strip) {
    strip.innerHTML =
      `<span>${dot(sv.mariadb === 'connected')}<strong>MariaDB:</strong> ${escapeHtml(sv.mariadb === 'connected' ? 'підключено' : 'in-memory режим')}</span>` +
      `<span>${dot(sv.aiConfigured)}<strong>ШІ (${escapeHtml(sv.aiProvider)}):</strong> ${escapeHtml(sv.aiConfigured ? sv.aiModel : 'NLP-режим без API-ключа')}</span>` +
      `<span>${dot(true)}<strong>JetIQ:</strong> ${escapeHtml(sv.jetiqMode)}</span>` +
      `<span>${dot(sv.telegramBotConfigured)}<strong>Telegram-бот:</strong> ${sv.telegramBotConfigured ? 'активний' : 'не налаштовано'}</span>` +
      `<span>${dot(rt.adminConfiguredViaEnv)}<strong>Облікові дані адміна:</strong> ${rt.adminConfiguredViaEnv ? 'з .env / змінних середовища' : 'тимчасові (задайте ADMIN_PASSWORD!)'}</span>`;
  }

  // Active sessions + recent results
  setTxt('adm-sessions-count-pill', `${d.users.activeSessionsCount} сесій`);
  const sessEl = document.getElementById('adm-sessions-body');
  if (sessEl) {
      const sessRows = d.users.activeStudents
        .map(
          (s) =>
            `<div class="adm-row-item"><div><strong>${escapeHtml(s.displayName)}</strong><div class="admin-kpi-sub">${escapeHtml(s.email)} · ${escapeHtml(s.groupName)} · ${escapeHtml(s.authMethod)} · ⭐ ${s.totalXp ?? 0} XP (L${s.level ?? 1}) · ${s.resultsCount ?? 0} рез.</div></div><code>${escapeHtml(s.tokenPreview)}</code></div>`
        )
        .join('');
      const resRows = d.users.recentResults
        .slice(0, 12)
        .map(
          (r) =>
            `<div class="adm-row-item"><div><strong>${escapeHtml(r.subjectTitle)}</strong><div class="admin-kpi-sub">${escapeHtml(r.studentName ? r.studentName + ' (' + (r.groupName || '') + ') · ' : '')}${escapeHtml(r.quizTitle)}</div></div><span class="xp-gain">${escapeHtml(r.date.slice(5))} · +${r.xpEarned} XP</span></div>`
        )
        .join('');
      sessEl.innerHTML =
        (sessRows || '<div class="admin-kpi-sub">Активних студентських сесій поки немає.</div>') +
        `<div class="admin-kpi-sub" style="margin-top:0.4rem;"><strong>Акаунтів у системі: ${d.users.registeredAccountsCount ?? d.users.activeSessionsCount} · Сумарний XP: ${d.users.globalXp} · Макс. рівень: ${d.users.globalLevel}</strong></div>` +
        resRows;
  }

  // Materials
  const matEl = document.getElementById('adm-materials-body');
  if (matEl) {
    matEl.innerHTML = d.materials.items
      .map(
        (mt) =>
          `<div class="adm-row-item"><div style="min-width:0;"><strong>${escapeHtml(mt.title)}</strong><div class="admin-kpi-sub">${escapeHtml(mt.typeLabel)} · ${escapeHtml(mt.teacher)} · ${mt.contentChars} симв.</div></div>` +
          `<div style="display:flex;gap:0.3rem;flex-shrink:0;">` +
          `<button type="button" class="btn btn-outline btn-xs adm-json-btn" data-id="${escapeHtml(mt.id)}">📦 JSON</button>` +
          `<button type="button" class="btn btn-outline btn-xs adm-del-btn" data-id="${escapeHtml(mt.id)}" data-title="${escapeHtml(mt.title)}">🗑️</button></div></div>`
      )
      .join('') || '<div class="admin-kpi-sub">Матеріалів не знайдено.</div>';

    matEl.querySelectorAll('.adm-json-btn').forEach((b) =>
      b.addEventListener('click', () => {
        window.open(`${API_BASE_URL}/api/materials/${encodeURIComponent(b.dataset.id)}/json?download=1`, '_blank');
      })
    );
    matEl.querySelectorAll('.adm-del-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!window.confirm(`Видалити матеріал «${b.dataset.title}» з бази?`)) return;
        try {
          const r = await adminFetch(`/api/admin/materials/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
          if (!r.ok) throw new Error('Не вдалося видалити матеріал');
          showToast('🗑️ Матеріал видалено', 'success', 2000);
          materialsLoaded = false;
          refreshAdminDashboard();
        } catch (e) {
          showToast(`❌ ${e.message}`, 'error');
        }
      })
    );
  }

  // Quiz bank + flagged questions
  setTxt('adm-bank-count-pill', `${d.quizBank.totalBankQuizzes} варіантів`);
  const bankEl = document.getElementById('adm-quizbank-body');
  if (bankEl) {
    const bankRows = d.quizBank.items
      .map(
        (q) =>
          `<div class="adm-row-item"><div style="min-width:0;"><strong>${escapeHtml(q.title)}</strong><div class="admin-kpi-sub">${escapeHtml(String(q.disciplineId))} · ${escapeHtml(q.kind)}</div></div><span class="card-badge-mini">${q.questionsCount} пит.</span></div>`
      )
      .join('');
    const fbRows = d.feedback.items
      .slice(0, 10)
      .map(
        (f) =>
          `<div class="adm-row-item"><code>${escapeHtml(f.questionId)}</code><span>${f.isFlagged ? '🚩 ' : ''}👍 ${f.likes} · 👎 ${f.dislikes}</span></div>`
      )
      .join('');
    bankEl.innerHTML =
      (bankRows || '<div class="admin-kpi-sub">Банк квізів ще порожній — він наповнюється при проходженні студентами.</div>') +
      `<div class="admin-kpi-sub" style="margin-top:0.4rem;"><strong>Оцінки питань: ${d.feedback.totalRatedQuestions}, позначено проблемних: ${d.feedback.flaggedCount}</strong></div>` +
      fbRows;
  }

  // Event log
  setTxt('adm-events-count-pill', `${rt.recentEvents.length} подій`);
  const evEl = document.getElementById('adm-events-body');
  if (evEl) {
    evEl.innerHTML = rt.recentEvents
      .map((e) => {
        const ok = e.status < 400;
        return (
          `<div class="adm-row-item"><div style="min-width:0;"><span class="adm-event-status ${ok ? 'ok' : 'err'}">${e.status}</span> ` +
          `<strong>${escapeHtml(e.method)}</strong> <code>${escapeHtml(e.path)}</code>` +
          `${e.note ? `<div class="admin-kpi-sub">${escapeHtml(e.note)}</div>` : ''}</div>` +
          `<span class="admin-kpi-sub" style="white-space:nowrap;">${escapeHtml(e.timestamp.slice(11, 19))} · ${e.durationMs} мс</span></div>`
        );
      })
      .join('') || '<div class="admin-kpi-sub">Подій ще немає.</div>';
  }
}

async function refreshAdminDashboard() {
  try {
    const res = await adminFetch('/api/admin/overview');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    renderAdminDashboard(await res.json());
  } catch (err) {
    if (getAdminToken()) showToast(`❌ Помилка оновлення телеметрії: ${err.message}`, 'error');
  }
}

function initAdminModule() {
  const form = document.getElementById('admin-login-form');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('admin-login-error');
    const btn = document.getElementById('btn-admin-submit');
    if (errEl) errEl.style.display = 'none';
    if (btn) btn.disabled = true;
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('admin-username-input')?.value || '',
          password: document.getElementById('admin-password-input')?.value || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Помилка входу');
      sessionStorage.setItem('studyflow_admin_token', data.adminToken);
      document.getElementById('admin-password-input').value = '';
      openAdminPage();
      StudyFlowSound.good();
    } catch (err) {
      if (errEl) {
        errEl.textContent = `❌ ${err.message}`;
        errEl.style.display = 'block';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btn-admin-back-student')?.addEventListener('click', leaveAdminToStudent);
  document.getElementById('btn-adm-to-student')?.addEventListener('click', leaveAdminToStudent);
  document.getElementById('btn-adm-refresh')?.addEventListener('click', refreshAdminDashboard);

  document.getElementById('btn-adm-live-toggle')?.addEventListener('click', () => {
    const btn = document.getElementById('btn-adm-live-toggle');
    if (adminLiveTimer) {
      stopAdminLive();
    } else {
      adminLiveTimer = setInterval(refreshAdminDashboard, 5000);
      if (btn) btn.textContent = '⚡ Авто (5с): Увімк';
    }
  });

  document.getElementById('btn-adm-logout')?.addEventListener('click', async () => {
    try {
      await adminFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // token already invalid
    }
    sessionStorage.removeItem('studyflow_admin_token');
    stopAdminLive();
    showAdminLoginGate();
  });

  document.getElementById('btn-adm-reset-cache')?.addEventListener('click', async () => {
    if (!window.confirm('Очистити банк квізів у пам\'яті та кеш ШІ? Квізи згенеруються заново.')) return;
    try {
      const res = await adminFetch('/api/admin/reset-banks', { method: 'POST' });
      const data = await res.json();
      showToast(`🧹 ${data.message || 'Кеш очищено'}`, 'success', 2500);
      cachedPreparedQuizzes = null;
      refreshAdminDashboard();
    } catch (e) {
      showToast(`❌ ${e.message}`, 'error');
    }
  });

  document.getElementById('btn-adm-compile-json')?.addEventListener('click', async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/materials/compile-json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disciplineId: 'all' }),
      });
      const data = await res.json();
      showToast(`📦 JSON: ${data.compiledCount} матеріалів · ${data.totalQuizQuestions} питань`, 'success', 3000);
      refreshAdminDashboard();
    } catch (e) {
      showToast(`❌ ${e.message}`, 'error');
    }
  });

  document.getElementById('btn-adm-add-material')?.addEventListener('click', () => {
    leaveAdminToStudent();
    navigateToPage('page-materials');
    document.getElementById('btn-open-add-material-modal')?.click();
  });
}
