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

// API Configuration
const API_BASE_URL = (() => {
  if (window.location.port === '3000') {
    return '';
  }
  if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return '';
  }
  return 'http://localhost:3000';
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

async function checkBackendHealth() {
  const statusEl = document.getElementById('backend-status');
  if (!statusEl) return;

  const dot = statusEl.querySelector('.status-dot');
  const text = statusEl.querySelector('.status-text');

  try {
    const res = await fetch(`${API_BASE_URL}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (dot) dot.className = 'status-dot status-ok';
    if (text) text.textContent = 'API ВНТУ онлайн';
  } catch {
    if (dot) dot.className = 'status-dot status-offline';
    if (text) text.textContent = 'Офлайн (Локальний банк)';
  }
}

async function initStudentProfile() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/me`);
    if (!res.ok) throw new Error('Auth fetch error');
    const data = await res.json();
    if (data && data.student) {
      updateStudentUI(data.student, data.game);
    }
  } catch (err) {
    console.warn('[StudyFlow] Local profile fallback', err);
  }
}

function updateStudentUI(student, game) {
  const nameEl = document.getElementById('student-name');
  const groupEl = document.getElementById('student-group');
  const xpBadge = document.getElementById('student-xp-badge');
  const streakBadge = document.getElementById('student-streak-badge');

  if (nameEl && student.displayName) nameEl.textContent = student.displayName;
  if (groupEl && student.groupName) groupEl.textContent = student.groupName;

  if (game) {
    if (xpBadge) {
      xpBadge.textContent = `⭐ ${game.totalXp} XP · Рівень ${game.level || 1}`;
    }
    if (streakBadge) {
      streakBadge.textContent = `🔥 ${game.streakDays || 1} дні`;
    }
  }
}

/* ==========================================================================
   3. SECTION: «Мої предмети» (TASK-Q-06)
   ========================================================================== */

let currentDisciplineId = 'disc_networks';
let currentDisciplineTitle = "Комп'ютерні мережі та телекомунікації";
let preparedQuizzes = null;
let currentQuizKind = 'quick';

async function initSubjectsModule() {
  await loadSubjects();

  // Delegate click for "Підготуватися"
  document.addEventListener('click', (e) => {
    const target = e.target.closest('.btn-prepare-trigger');
    if (target) {
      const subjectId = target.getAttribute('data-subject-id');
      const subjectTitle = target.getAttribute('data-subject-title') || 'Дисципліна';
      prepareSubjectQuiz(subjectId, subjectTitle);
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

    if (data && Array.isArray(data.subjects)) {
      renderSubjectsGrid(data.subjects);
    }
  } catch {
    // Keep initial HTML fallback
  }
}

function renderSubjectsGrid(subjects) {
  const grid = document.getElementById('subjects-grid');
  if (!grid) return;

  grid.innerHTML = '';
  subjects.forEach((s) => {
    const card = document.createElement('div');
    card.className = `subject-card ${s.isWeak ? 'is-weak' : ''}`;
    card.setAttribute('data-subject-id', s.id);

    card.innerHTML = `
      <div class="subject-card-header">
        <span class="subject-badge ${s.isWeak ? 'badge-weak' : 'badge-good'}">
          ${s.isWeak ? 'Слабкий предмет ⚠️' : (s.score >= 85 ? 'Високий бал ✨' : 'Стабільний рівень')}
        </span>
        <span class="subject-score">${s.score} / 100</span>
      </div>
      <h3 class="subject-title">${escapeHtml(s.title)}</h3>
      <p class="subject-teacher">👨‍🏫 ${escapeHtml(s.teacher)} · ${escapeHtml(s.department)}</p>
      <div class="subject-progress-bg">
        <div class="subject-progress-fill ${s.isWeak ? 'fill-weak' : 'fill-good'}" style="width: ${s.progressPercent}%;"></div>
      </div>
      <div class="subject-meta-row">
        <span>${s.weakTopics && s.weakTopics.length > 0 ? 'Слабкі теми: ' + escapeHtml(s.weakTopics.slice(0, 2).join(', ')) : 'Всі теми в нормі'}</span>
        <span class="bank-tag">${s.quizzesAvailableCount || 2} квізи в банку</span>
      </div>
      <button type="button" class="btn ${s.isWeak ? 'btn-primary' : 'btn-outline'} btn-block btn-prepare-trigger" data-subject-id="${escapeHtml(s.id)}" data-subject-title="${escapeHtml(s.title)}">
        ⚡ Підготуватися
      </button>
    `;

    grid.appendChild(card);
  });
}

async function prepareSubjectQuiz(subjectId, subjectTitle) {
  currentDisciplineId = subjectId;
  currentDisciplineTitle = subjectTitle;

  showToast(`Отримуємо квізи зі спільного банку для "${subjectTitle}"...`, 'info', 2500);

  try {
    const res = await fetch(`${API_BASE_URL}/api/subjects/${encodeURIComponent(subjectId)}/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error('Prepare error');
    const data = await res.json();

    if (data && data.quizzes) {
      preparedQuizzes = data.quizzes;

      // Scroll to prep section
      const prepSection = document.getElementById('prep');
      if (prepSection) {
        prepSection.scrollIntoView({ behavior: 'smooth' });
      }

      const desc = document.getElementById('prep-section-desc');
      if (desc) {
        desc.innerHTML = `Обрано дисципліну: <strong>${escapeHtml(subjectTitle)}</strong>. Оберіть режим тестування:`;
      }

      showToast(`Квізи для "${subjectTitle}" підготовлено!`, 'success', 3000);

      // Default to Quick quiz
      loadQuizDeck(preparedQuizzes.quick.questions, 'quick', preparedQuizzes.quick.isFromBank);
    }
  } catch (err) {
    showToast(`Помилка підготовки квізу: ${err.message}`, 'error');
  }
}

/* ==========================================================================
   4. SECTION: Interactive Quiz Runner & 3D Flashcards (SM-2)
   ========================================================================== */

let quizList = [];
let currentQuizIndex = 0;
let quizScore = 0;
let isAnswerSubmitted = false;
let recordedAnswers = [];

// Flashcards state
let cardDeck = [];
let currentCardIndex = 0;

function initPrepModule() {
  // Mode selection buttons (Quick vs Focus vs Exam 20+)
  const quickBtn = document.getElementById('btn-start-quick-quiz');
  const focusBtn = document.getElementById('btn-start-focus-quiz');
  const examBtn = document.getElementById('btn-start-exam-quiz');
  const modeQuickCard = document.getElementById('mode-quick-card');
  const modeFocusCard = document.getElementById('mode-focus-card');
  const modeExamCard = document.getElementById('mode-exam-card');

  quickBtn?.addEventListener('click', () => {
    modeQuickCard?.classList.add('active');
    modeFocusCard?.classList.remove('active');
    modeExamCard?.classList.remove('active');
    currentQuizKind = 'quick';
    if (preparedQuizzes?.quick) {
      loadQuizDeck(preparedQuizzes.quick.questions, 'quick', preparedQuizzes.quick.isFromBank);
    }
  });

  focusBtn?.addEventListener('click', () => {
    modeFocusCard?.classList.add('active');
    modeQuickCard?.classList.remove('active');
    modeExamCard?.classList.remove('active');
    currentQuizKind = 'focus';
    if (preparedQuizzes?.focus) {
      loadQuizDeck(preparedQuizzes.focus.questions, 'focus', preparedQuizzes.focus.isFromBank);
    }
  });

  examBtn?.addEventListener('click', () => {
    modeExamCard?.classList.add('active');
    modeQuickCard?.classList.remove('active');
    modeFocusCard?.classList.remove('active');
    currentQuizKind = 'exam';
    if (preparedQuizzes?.exam) {
      loadQuizDeck(preparedQuizzes.exam.questions, 'exam', preparedQuizzes.exam.isFromBank);
    }
  });

  // Tabs (Quiz vs Flashcards)
  const tabBtnQuiz = document.getElementById('tab-btn-quiz');
  const tabBtnFlashcards = document.getElementById('tab-btn-flashcards');
  const panelQuiz = document.getElementById('panel-quiz');
  const panelFlashcards = document.getElementById('panel-flashcards');

  tabBtnQuiz?.addEventListener('click', () => {
    tabBtnQuiz.classList.add('active');
    tabBtnFlashcards?.classList.remove('active');
    if (panelQuiz) panelQuiz.style.display = 'block';
    if (panelFlashcards) panelFlashcards.style.display = 'none';
  });

  tabBtnFlashcards?.addEventListener('click', () => {
    tabBtnFlashcards.classList.add('active');
    tabBtnQuiz?.classList.remove('active');
    if (panelFlashcards) panelFlashcards.style.display = 'block';
    if (panelQuiz) panelQuiz.style.display = 'none';
  });

  // Next question button
  const nextBtn = document.getElementById('quiz-next-btn');
  nextBtn?.addEventListener('click', () => {
    if (currentQuizIndex < quizList.length - 1) {
      currentQuizIndex++;
      renderCurrentQuestion();
    } else {
      showQuizSummary();
    }
  });

  // Restart quiz button
  const restartBtn = document.getElementById('quiz-restart-btn');
  restartBtn?.addEventListener('click', () => {
    restartQuiz();
  });

  // 3D Flashcard Flip & SM-2 buttons
  initFlashcardEvents();

  // Load initial demo quiz
  prepareSubjectQuiz('disc_networks', "Комп'ютерні мережі та телекомунікації");
}

function loadQuizDeck(questions, kind = 'quick', isFromBank = true) {
  quizList = Array.isArray(questions) ? questions : [];
  currentQuizIndex = 0;
  quizScore = 0;
  recordedAnswers = [];
  isAnswerSubmitted = false;

  // Flashcards deck
  cardDeck = quizList.map((q) => ({
    front: q.question,
    back: q.options[q.correctOptionIndex] || q.explanation,
    explanation: q.explanation,
  }));
  currentCardIndex = 0;
  renderCurrentCard();

  const activeView = document.getElementById('quiz-active-view');
  const summaryView = document.getElementById('quiz-summary-view');
  if (activeView) activeView.style.display = 'block';
  if (summaryView) summaryView.style.display = 'none';

  const bankIndicator = document.getElementById('quiz-bank-source-indicator');
  if (bankIndicator) {
    bankIndicator.textContent = isFromBank
      ? '⚡ Зі спільного банку (без витрати квоти)'
      : '🤖 Згенеровано ШІ Qwen (додано в банк)';
  }

  renderCurrentQuestion();
}

function renderCurrentQuestion() {
  if (quizList.length === 0) return;
  isAnswerSubmitted = false;

  const currentQ = quizList[currentQuizIndex];
  const total = quizList.length;

  const counter = document.getElementById('quiz-question-counter');
  const scoreBadge = document.getElementById('quiz-current-score');
  const progressFill = document.getElementById('quiz-progress-fill');
  const questionTitle = document.getElementById('quiz-question-text');
  const optionsContainer = document.getElementById('quiz-options-container');
  const explanationBox = document.getElementById('quiz-explanation-box');
  const nextBtn = document.getElementById('quiz-next-btn');

  if (counter) counter.textContent = `Питання ${currentQuizIndex + 1} з ${total}`;
  if (scoreBadge) scoreBadge.textContent = `Рахунок: ${quizScore} / ${currentQuizIndex}`;
  if (progressFill) progressFill.style.width = `${((currentQuizIndex + 1) / total) * 100}%`;
  if (questionTitle) questionTitle.textContent = currentQ.question;
  if (explanationBox) explanationBox.style.display = 'none';
  if (nextBtn) nextBtn.style.display = 'none';

  if (optionsContainer) {
    optionsContainer.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];

    currentQ.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.innerHTML = `
        <span class="quiz-option-letter">${letters[idx] || idx + 1}</span>
        <span class="quiz-option-text">${escapeHtml(optText)}</span>
      `;

      btn.addEventListener('click', () => handleOptionClick(idx, currentQ));
      optionsContainer.appendChild(btn);
    });
  }
}

function handleOptionClick(selectedIndex, question) {
  if (isAnswerSubmitted) return;
  isAnswerSubmitted = true;

  const optionsContainer = document.getElementById('quiz-options-container');
  const explanationBox = document.getElementById('quiz-explanation-box');
  const explanationText = document.getElementById('quiz-explanation-text');
  const scoreBadge = document.getElementById('quiz-current-score');
  const nextBtn = document.getElementById('quiz-next-btn');

  const optionButtons = optionsContainer?.querySelectorAll('.quiz-option-btn');
  const isCorrect = selectedIndex === question.correctOptionIndex;

  if (isCorrect) {
    quizScore++;
  }

  recordedAnswers.push({
    questionId: question.id || currentQuizIndex + 1,
    selectedOptionIndex: selectedIndex,
    isCorrect,
  });

  if (scoreBadge) {
    scoreBadge.textContent = `Рахунок: ${quizScore} / ${currentQuizIndex + 1}`;
  }

  // Highlight buttons
  optionButtons?.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === question.correctOptionIndex) {
      btn.classList.add('correct');
    } else if (idx === selectedIndex && !isCorrect) {
      btn.classList.add('incorrect');
    }
  });

  // Display explanation with source quote
  if (explanationBox && explanationText) {
    explanationBox.style.display = 'block';
    const quoteHtml = question.sourceQuote
      ? `<div class="lecture-quote-box">📖 <strong>Джерело лекції:</strong> «${escapeHtml(question.sourceQuote)}»</div>`
      : '';
    explanationText.innerHTML = `${escapeHtml(question.explanation)}${quoteHtml}`;
  }

  if (nextBtn) {
    nextBtn.style.display = 'inline-block';
    nextBtn.textContent = currentQuizIndex < quizList.length - 1 ? 'Наступне питання ➡' : 'Завершити тест 🏆';
  }
}

async function showQuizSummary() {
  const activeView = document.getElementById('quiz-active-view');
  const summaryView = document.getElementById('quiz-summary-view');
  const scoreText = document.getElementById('summary-score-text');

  if (activeView) activeView.style.display = 'none';
  if (summaryView) summaryView.style.display = 'block';

  const total = Math.max(1, quizList.length);
  const percentage = Math.round((quizScore / total) * 100);

  if (scoreText) {
    scoreText.textContent = `${quizScore} / ${total} (${percentage}%)`;
  }

  // Submit to backend for XP gamification & results history
  try {
    const res = await fetch(`${API_BASE_URL}/api/quiz/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        disciplineId: currentDisciplineId,
        quizKind: currentQuizKind,
        answers: recordedAnswers,
        durationSeconds: 120,
      }),
    });
    const data = await res.json();

    if (data && data.success) {
      const xpNum = document.getElementById('xp-awarded-num');
      const xpDetails = document.getElementById('xp-breakdown-details');

      if (xpNum) xpNum.textContent = data.xpBreakdown.finalAwardedXp;
      if (xpDetails) {
        const marathonPart = data.xpBreakdown.marathonBonus
          ? ` · <span style="color: #6366f1; font-weight: 600;">Марафон (20+): +${data.xpBreakdown.marathonBonus} XP</span>`
          : '';
        xpDetails.innerHTML = `
          <span>База: +${data.xpBreakdown.baseXp} XP</span> · 
          <span>Точність: +${data.xpBreakdown.accuracyXp} XP</span>${marathonPart} · 
          <span>Слабкий предмет: +${data.xpBreakdown.weakSubjectBonus} XP</span>
        `;
      }

      showToast(`🎉 Вітаємо! Вам нараховано +${data.xpBreakdown.finalAwardedXp} XP!`, 'success');

      // Update student UI & reload table
      initStudentProfile();
      loadResultsTable();
      loadSubjects();
    }
  } catch (err) {
    console.warn('Could not submit quiz results', err);
  }
}

function restartQuiz() {
  loadQuizDeck(quizList, currentQuizKind);
}

/* ==========================================================================
   5. Flashcard 3D Navigation & SM-2
   ========================================================================== */

function initFlashcardEvents() {
  const box = document.getElementById('flashcard-box');
  const inner = document.getElementById('flashcard-inner');
  const prevBtn = document.getElementById('fc-prev-btn');
  const nextBtn = document.getElementById('fc-next-btn');

  box?.addEventListener('click', (e) => {
    if (e.target.closest('.sm2-buttons-row')) return; // Ignore SM-2 buttons
    inner?.classList.toggle('flipped');
  });

  prevBtn?.addEventListener('click', () => {
    if (currentCardIndex > 0) {
      currentCardIndex--;
      inner?.classList.remove('flipped');
      renderCurrentCard();
    }
  });

  nextBtn?.addEventListener('click', () => {
    if (currentCardIndex < cardDeck.length - 1) {
      currentCardIndex++;
      inner?.classList.remove('flipped');
      renderCurrentCard();
    }
  });

  // SM-2 Spaced Repetition Buttons
  document.querySelectorAll('.btn-sm2').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const quality = btn.getAttribute('data-quality') || '3';
      const card = cardDeck[currentCardIndex];
      if (!card) return;

      try {
        const res = await fetch(`${API_BASE_URL}/api/prep/sm2/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cardId: `card_${currentCardIndex}_${Date.now()}`,
            quality: Number(quality),
            topic: card.front,
          }),
        });
        const data = await res.json();
        if (data && data.intervalFormatted) {
          showToast(`SM-2: Повторення призначено ${data.intervalFormatted} (EF: ${data.easeFactor})`, 'success');
        }
      } catch {
        showToast('Оцінку SM-2 враховано', 'info');
      }

      // Automatically go to next card
      if (currentCardIndex < cardDeck.length - 1) {
        currentCardIndex++;
        inner?.classList.remove('flipped');
        renderCurrentCard();
      }
    });
  });
}

function renderCurrentCard() {
  if (cardDeck.length === 0) return;
  const card = cardDeck[currentCardIndex];
  const total = cardDeck.length;

  const qEl = document.getElementById('fc-question');
  const aEl = document.getElementById('fc-answer');
  const cFront = document.getElementById('fc-counter-front');
  const cBack = document.getElementById('fc-counter-back');
  const navIndicator = document.getElementById('fc-nav-indicator');

  if (qEl) qEl.textContent = card.front;
  if (aEl) aEl.textContent = card.back;
  if (cFront) cFront.textContent = `Картка ${currentCardIndex + 1} / ${total}`;
  if (cBack) cBack.textContent = `Картка ${currentCardIndex + 1} / ${total}`;
  if (navIndicator) navIndicator.textContent = `${currentCardIndex + 1} / ${total}`;
}

/* ==========================================================================
   6. SECTION: «Мої результати» Table (TASK-Q-10)
   ========================================================================== */

async function loadResultsTable() {
  const tbody = document.getElementById('results-table-body');
  if (!tbody) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/student/results`);
    if (!res.ok) throw new Error('Results load error');
    const data = await res.json();

    if (data && Array.isArray(data.results)) {
      tbody.innerHTML = '';
      data.results.forEach((r) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><code>${escapeHtml(r.id)}</code></td>
          <td>${escapeHtml(r.date)}</td>
          <td><strong>${escapeHtml(r.subjectTitle)}</strong></td>
          <td>${escapeHtml(r.quizTitle)}</td>
          <td><strong>${r.score} / ${r.total} (${r.percentage}%)</strong></td>
          <td><span class="xp-gain">+${r.xpEarned} XP</span></td>
          <td><span class="${r.status === 'passed' ? 'status-badge-success' : 'subject-badge badge-weak'}">${r.status === 'passed' ? 'Складено ✅' : 'Потребує повторення ⚠️'}</span></td>
        `;
        tbody.appendChild(tr);
      });
    }
  } catch {
    // Keep initial HTML fallback
  }
}

/* ==========================================================================
   7. JetIQ Login (TASK-Q-01)
   ========================================================================== */

/**
 * Shows the main app sections and hides the login form
 */
function showMainApp() {
  const loginSection = document.getElementById('jetiq-login-section');
  const heroSection = document.getElementById('hero-section');
  const sections = document.querySelectorAll('.feature-section:not(.jetiq-login-section)');

  if (loginSection) loginSection.style.display = 'none';
  if (heroSection) heroSection.style.display = '';

  sections.forEach((s) => {
    s.style.display = '';
  });
}

/**
 * Hides main app and shows login form
 */
function showLoginForm() {
  const loginSection = document.getElementById('jetiq-login-section');
  const heroSection = document.getElementById('hero-section');
  const sections = document.querySelectorAll('.feature-section:not(.jetiq-login-section)');

  if (loginSection) loginSection.style.display = '';
  if (heroSection) heroSection.style.display = 'none';

  sections.forEach((s) => {
    s.style.display = 'none';
  });
}

/**
 * Handles real JetIQ API login
 */
async function handleJetIQLogin(login, password) {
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
      body: JSON.stringify({ login, password }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Невірний логін або пароль');
    }

    // Success! Update UI with real student data
    if (data.student) {
      updateStudentUI(data.student, data.game);

      // Add real auth badge to pill
      const pill = document.getElementById('student-pill');
      if (pill && data.student.isRealAuth) {
        const existing = pill.querySelector('.auth-mode-badge');
        if (existing) existing.remove();
        const badge = document.createElement('span');
        badge.className = 'auth-mode-badge real-auth';
        badge.textContent = 'JetIQ';
        pill.appendChild(badge);
      }
    }

    showMainApp();
    showToast(`✅ Вітаємо, ${data.student?.displayName || 'студенте'}! Дані з JetIQ завантажено.`, 'success');

    // Load everything with real data
    await loadSubjects();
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
async function handleGoogleLogin(email, name, photoUrl) {
  const errorMsg = document.getElementById('login-error-msg');
  const googleBtn = document.getElementById('btn-google-login');
  if (errorMsg) errorMsg.style.display = 'none';

  if (!email) {
    const selected = window.prompt(
      'Введіть або підтвердіть ваш корпоративний Google-акаунт ВНТУ (@vntu.edu.ua):',
      'bilan.a.d@vntu.edu.ua'
    );
    if (!selected) return;
    email = selected.trim();
  }

  try {
    if (googleBtn) {
      googleBtn.disabled = true;
      const span = googleBtn.querySelector('span');
      if (span) span.textContent = '⏳ Перевірка акаунту Google...';
    }

    const res = await fetch(`${API_BASE_URL}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name, photoUrl }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Помилка авторизації Google');
    }

    if (data.student) {
      updateStudentUI(data.student, data.game);

      const pill = document.getElementById('student-pill');
      if (pill) {
        const existing = pill.querySelector('.auth-mode-badge');
        if (existing) existing.remove();
        const badge = document.createElement('span');
        badge.className = 'auth-mode-badge real-auth';
        badge.textContent = 'Google VNTU';
        pill.appendChild(badge);
      }
    }

    showMainApp();
    showToast(`🌐 Успішний вхід через Google: ${data.student?.displayName || email}`, 'success');

    await loadSubjects();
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

/**
 * Handles mock/demo login (no JetIQ required)
 */
async function handleMockLogin() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/jetiq`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: '1akit_bilan' }),
    });

    const data = await res.json();
    if (data.student) {
      updateStudentUI(data.student, data.game);

      // Add mock badge to pill
      const pill = document.getElementById('student-pill');
      if (pill) {
        const existing = pill.querySelector('.auth-mode-badge');
        if (existing) existing.remove();
        const badge = document.createElement('span');
        badge.className = 'auth-mode-badge mock-auth';
        badge.textContent = 'Demo';
        pill.appendChild(badge);
      }
    }

    showMainApp();
    showToast('🧪 Демо-режим: використовуються тестові дані 1АКІТР-26б', 'info');

    await loadSubjects();
    await loadResultsTable();
  } catch {
    showMainApp();
  }
}

function initLoginForm() {
  const form = document.getElementById('jetiq-login-form');
  const mockBtn = document.getElementById('btn-mock-login');
  const googleBtn = document.getElementById('btn-google-login');

  googleBtn?.addEventListener('click', () => {
    handleGoogleLogin();
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const login = document.getElementById('jetiq-login-input')?.value?.trim();
    const password = document.getElementById('jetiq-password-input')?.value;

    if (!login || !password) {
      const errorMsg = document.getElementById('login-error-msg');
      if (errorMsg) {
        errorMsg.textContent = 'Введіть логін та пароль';
        errorMsg.style.display = 'block';
      }
      return;
    }

    handleJetIQLogin(login, password);
  });

  mockBtn?.addEventListener('click', () => {
    handleMockLogin();
  });
}

/* ==========================================================================
   8. Application Entry Point
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  checkBackendHealth();

  // Show login form first, hide the rest
  showLoginForm();
  initLoginForm();

  // Pre-initialize modules (they will be shown after login)
  initPrepModule();
});
