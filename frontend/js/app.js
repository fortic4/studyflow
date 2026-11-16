/**
 * StudyFlow — Frontend Application
 * Автоматизоване формування звітів DOCX та підготовка до тестів (ВНТУ)
 * 
 * TASK-S1-05: Інтерфейс формування та завантаження DOCX
 * TASK-S1-06: Інтерфейс карток та тренувальних тестів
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

function showToast(message, type = 'info', duration = 4500) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  const iconMap = {
    success: '✅',
    error: '❌',
    info: 'ℹ️',
    warning: '⚠️'
  };

  toast.innerHTML = `
    <span class="toast-icon">${iconMap[type] || 'ℹ️'}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/* ==========================================================================
   2. Backend Health Check
   ========================================================================== */

async function checkBackendHealth() {
  const statusContainer = document.getElementById('backend-status');
  if (!statusContainer) return;

  const dot = statusContainer.querySelector('.status-dot');
  const text = statusContainer.querySelector('.status-text');

  try {
    const res = await fetch(`${API_BASE_URL}/health`, { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      dot.className = 'status-dot status-online';
      text.textContent = 'API ВНТУ онлайн';
      statusContainer.title = `Сервер активний. База даних: ${data.database}`;
    } else {
      dot.className = 'status-dot status-unknown';
      text.textContent = 'API деградовано';
    }
  } catch (err) {
    dot.className = 'status-dot status-offline';
    text.textContent = 'API офлайн';
    statusContainer.title = 'Сервер недоступний. Запустіть backend на порту 3000.';
  

  // Also check AI Model status and JetIQ readiness
  checkAiStatus();
  checkJetiqStatus();
}

async function checkAiStatus() {
  const modelLabel = document.getElementById('ai-model-label');
  const quotaBadge = document.getElementById('ai-quota-badge');
  if (!modelLabel && !quotaBadge) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/ai/status`, { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      if (modelLabel) {
        modelLabel.textContent = `ШІ: ${data.model} ${data.isMockMode ? '(Демо)' : ''}`;
      }
      if (quotaBadge && data.quota) {
        quotaBadge.textContent = `${data.quota.remaining}/${data.quota.dailyLimit}`;
        quotaBadge.title = `Залишок запитів ШІ: ${data.quota.remaining} з ${data.quota.dailyLimit} на добу`;
        if (data.quota.remaining <= 3) {
          quotaBadge.style.backgroundColor = '#ef4444';
        }
      }
      const sideModel = document.getElementById('side-ai-model');
      if (sideModel) {
        sideModel.textContent = `${data.model} ${data.isMockMode ? '(Демо)' : ''}`;
      }
      const sideQuota = document.getElementById('side-ai-quota');
      if (sideQuota && data.quota) {
        sideQuota.textContent = `${data.quota.remaining} / ${data.quota.dailyLimit} запитів`;
      }
    }
  } catch (err) {
    if (modelLabel) modelLabel.textContent = 'ШІ: Офлайн';
  }
}

async function checkJetiqStatus() {
  const modeLabel = document.getElementById('jetiq-mode-label');
  const statusContainer = document.getElementById('jetiq-status');
  if (!modeLabel) return;

  try {
    const res = await fetch(`${API_BASE_URL}/api/jetiq/provider-status`, { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      const modeNames = {
        official_api: 'Офіційний API',
        scraper_session: 'Сесія студента',
        mock_curriculum: 'Кеш ВНТУ'
      };
      const modeText = modeNames[data.mode] || data.mode;
      modeLabel.textContent = `JetIQ: ${modeText}`;
      if (statusContainer) {
        statusContainer.title = `JetIQ: ${data.status}. Авторизація: ${data.authType}.`;
      }
      const sideJetiq = document.getElementById('side-jetiq-status');
      if (sideJetiq) {
        sideJetiq.textContent = `${modeText} (Готовий)`;
      }
    }
  } catch (err) {
    modeLabel.textContent = 'JetIQ: Кеш';
  }
}
}

/* ==========================================================================
   3. TASK-S1-05: Lab Report DOCX Generator Form
   ========================================================================== */

const demoReportData = {
  discipline: "Комп'ютерні мережі",
  labNumber: 1,
  variant: "7",
  theme: "Дослідження та конфігурація статичної маршрутизації в мережах IPv4",
  goal: "Отримати практичні навички конфігурації таблиці статичної маршрутизації в ОС Linux та мережевих маршрутизаторах Cisco, перевірити доступність вузлів за допомогою протоколу ICMP.",
  studentName: "Іваненко Іван Іванович",
  groupName: "1КН-22б",
  studentGender: "male",
  teacherName: "доц. Петренко П. П.",
  reportContent: "1. Спроєктовано схему мережевої взаємодії двох підмереж через граничний маршрутизатор.\n2. Налаштовано мережеві інтерфейси eth0 та eth1.\n3. Додано статичні маршрути через команду ip route add.\n4. Перевірено таблицю маршрутизації та здійснено тестування за допомогою ping і traceroute.",
  conclusion: "Виконуючи дану лабораторну роботу, я оволодів практичними навичками побудови таблиці статичної маршрутизації та аналізу мережевих пакетів. Мету лабораторної роботи повністю досягнуто."
};


/* ==========================================================================
   2.1 Screenshot Attachments Management (VNTU Standard)
   ========================================================================== */

let uploadedScreenshots = [];

function initScreenshotUploader() {
  const dropzone = document.getElementById('screenshot-dropzone');
  const fileInput = document.getElementById('screenshot-file-input');
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('dragover');
    });
  });

  dropzone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt?.files;
    if (files && files.length > 0) {
      handleScreenshotFiles(files);
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      handleScreenshotFiles(fileInput.files);
      fileInput.value = '';
    }
  });
}

function handleScreenshotFiles(files) {
  const validFiles = Array.from(files).filter(file => {
    if (!file.type.startsWith('image/')) {
      showToast(`Файл «${file.name}» не є зображенням`, 'warning');
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast(`Файл «${file.name}» перевищує ліміт 5 МБ`, 'error');
      return false;
    }
    return true;
  });

  if (validFiles.length === 0) return;

  let loadedCount = 0;
  validFiles.forEach(file => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      const base64Data = dataUrl.split(',')[1] || dataUrl;
      const index = uploadedScreenshots.length + 1;
      uploadedScreenshots.push({
        id: 'img_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        name: file.name,
        caption: `Результати виконання завдання ${index}`,
        previewUrl: dataUrl,
        dataBase64: base64Data
      });

      loadedCount++;
      if (loadedCount === validFiles.length) {
        renderScreenshotsGallery();
        showToast(`Додано ${loadedCount} скріншот(ів) для звіту`, 'success');
      }
    };
    reader.readAsDataURL(file);
  });
}

function renderScreenshotsGallery() {
  const gallery = document.getElementById('screenshots-gallery');
  if (!gallery) return;

  gallery.innerHTML = '';
  if (uploadedScreenshots.length === 0) {
    return;
  }

  uploadedScreenshots.forEach((s, idx) => {
    const card = document.createElement('div');
    card.className = 'screenshot-card';
    card.innerHTML = `
      <div class="screenshot-thumb-box">
        <img src="${s.previewUrl}" class="screenshot-thumb" alt="Рисунок ${idx + 1}">
        <button type="button" class="screenshot-remove-btn" title="Видалити скріншот" data-id="${s.id}">✕</button>
      </div>
      <label class="form-label" style="font-size: 0.8rem; margin-bottom: 0.2rem;">Підпис (Рисунок ${idx + 1}):</label>
      <input type="text" class="screenshot-caption-input" value="${escapeHtml(s.caption)}" placeholder="Підпис до рисунка...">
    `;

    const removeBtn = card.querySelector('.screenshot-remove-btn');
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      uploadedScreenshots = uploadedScreenshots.filter(item => item.id !== s.id);
      renderScreenshotsGallery();
      showToast('Скріншот видалено', 'info');
    });

    const captionInput = card.querySelector('.screenshot-caption-input');
    captionInput.addEventListener('input', (e) => {
      s.caption = e.target.value.trim() || `Результати виконання завдання ${idx + 1}`;
    });

    gallery.appendChild(card);
  });
}

function initReportForm() {
  const form = document.getElementById('lab-report-form');
  const fillDemoBtn = document.getElementById('fill-demo-data-btn');
  const resetBtn = document.getElementById('reset-form-btn');
  const submitBtn = document.getElementById('submit-doc-btn');
  const btnSpinner = document.getElementById('btn-spinner');
  const btnIcon = document.getElementById('btn-icon');
  const btnText = document.getElementById('btn-text');
  const alertBox = document.getElementById('form-alert-box');
  const aiDraftBtn = document.getElementById('ai-draft-btn');

  // Initialize screenshot upload dropzone
  initScreenshotUploader();

  // AI Draft Auto-fill Button
  aiDraftBtn?.addEventListener('click', async () => {
    const discipline = document.getElementById('discipline')?.value?.trim();
    const labNumber = Number(document.getElementById('labNumber')?.value) || 1;
    const theme = document.getElementById('theme')?.value?.trim();
    const goal = document.getElementById('goal')?.value?.trim();
    const reportContent = document.getElementById('reportContent')?.value?.trim();

    if (!discipline || !theme) {
      showToast('Вкажіть дисципліну та тему лабораторної для автозаповнення ШІ', 'warning');
      return;
    }

    const origBtnHtml = aiDraftBtn.innerHTML;
    aiDraftBtn.disabled = true;
    aiDraftBtn.innerHTML = '<span class="ai-sparkle-icon">⏳</span> Генерація чернетки...';

    try {
      const res = await fetch(`${API_BASE_URL}/api/reports/ai-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discipline,
          labNumber,
          theme,
          goal,
          notes: reportContent
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `Помилка сервера: ${res.status}`);
      }

      const data = await res.json();
      const draft = data.draft;

      if (draft.goal) {
        document.getElementById('goal').value = draft.goal;
      }
      if (Array.isArray(draft.steps) && draft.steps.length > 0) {
        document.getElementById('reportContent').value = draft.steps.join('\n\n');
      }
      if (draft.conclusion) {
        document.getElementById('conclusion').value = draft.conclusion;
      }

      showToast(`Чернетку звіту згенеровано за допомогою ШІ (${draft.provider})!`, 'success');
      checkAiStatus();
    } catch (err) {
      console.error('[AI Draft Error]', err);
      showToast(`Не вдалося згенерувати чернетку: ${err.message}`, 'error');
    } finally {
      aiDraftBtn.disabled = false;
      aiDraftBtn.innerHTML = origBtnHtml;
    }
  });

  if (!form) return;

  // Fill demo data
  fillDemoBtn?.addEventListener('click', () => {
    document.getElementById('discipline').value = demoReportData.discipline;
    document.getElementById('labNumber').value = demoReportData.labNumber;
    document.getElementById('variant').value = demoReportData.variant;
    document.getElementById('theme').value = demoReportData.theme;
    document.getElementById('goal').value = demoReportData.goal;
    document.getElementById('studentName').value = demoReportData.studentName;
    document.getElementById('groupName').value = demoReportData.groupName;
    document.getElementById('teacherName').value = demoReportData.teacherName;
    document.getElementById('reportContent').value = demoReportData.reportContent;
    document.getElementById('conclusion').value = demoReportData.conclusion;

    const genderRadio = form.querySelector(`input[name="studentGender"][value="${demoReportData.studentGender}"]`);
    if (genderRadio) genderRadio.checked = true;

    clearValidationErrors(form);
    showToast('Форму заповнено даними типової лаби ВНТУ', 'info');
  });

  // Reset form
  resetBtn?.addEventListener('click', () => {
    form.reset();
    clearValidationErrors(form);
    hideAlertBox();
    showToast('Форму очищено', 'info');
  });

  // Form submit handler
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlertBox();

    // 1. Validate fields
    const isValid = validateReportForm(form);
    if (!isValid) {
      showToast('Будь ласка, заповніть усі обов’язкові поля форми', 'error');
      return;
    }

    // 2. Prepare payload
    const formData = new FormData(form);
    const payload = {
      discipline: formData.get('discipline')?.toString().trim(),
      labNumber: Number(formData.get('labNumber')),
      variant: formData.get('variant')?.toString().trim() || undefined,
      theme: formData.get('theme')?.toString().trim(),
      goal: formData.get('goal')?.toString().trim(),
      studentName: formData.get('studentName')?.toString().trim(),
      groupName: formData.get('groupName')?.toString().trim(),
      studentGender: formData.get('studentGender')?.toString().trim(),
      teacherName: formData.get('teacherName')?.toString().trim() || undefined,
      reportContent: formData.get('reportContent')?.toString().trim() || undefined,
      conclusion: formData.get('conclusion')?.toString().trim() || undefined,
    };

    // 3. UI Loading State
    setSubmitLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/reports/generate-docx`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let errorMsg = `Помилка сервера: код ${response.status}`;
        try {
          const errData = await response.json();
          if (errData.message) {
            errorMsg = errData.message;
          }
        } catch (_) {}
        throw new Error(errorMsg);
      }

      // 4. Download Binary Blob
      const blob = await response.blob();
      let filename = `report-lab${payload.labNumber}.docx`;

      const disposition = response.headers.get('Content-Disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (match && match[1]) {
          filename = match[1].replace(/['"]/g, '');
        }
      }

      const downloadUrl = window.URL.createObjectURL(blob);
      const tempLink = document.createElement('a');
      tempLink.href = downloadUrl;
      tempLink.download = filename;
      document.body.appendChild(tempLink);
      tempLink.click();
      window.URL.revokeObjectURL(downloadUrl);
      tempLink.remove();

      showAlertBox(`✅ Звіт успішно згенеровано! Файл «${filename}» завантажено.`, 'success');
      showToast(`Файл «${filename}» успішно сформовано та завантажено`, 'success');
    } catch (error) {
      console.error('[DOCX Generation Error]', error);
      const isNetworkError = error.message.includes('Failed to fetch') || error.name === 'TypeError';
      const userMessage = isNetworkError
        ? "Помилка зв'язку з бекендом. Переконайтеся, що сервер StudyFlow запущено (порт 3000)."
        : error.message;

      showAlertBox(`❌ Не вдалося сформувати звіт: ${userMessage}`, 'error');
      showToast(userMessage, 'error');
    } finally {
      setSubmitLoading(false);
    }
  });

  function setSubmitLoading(isLoading) {
    if (isLoading) {
      submitBtn.disabled = true;
      btnSpinner.style.display = 'inline-block';
      btnIcon.style.display = 'none';
      btnText.textContent = 'Формується звіт...';
    } else {
      submitBtn.disabled = false;
      btnSpinner.style.display = 'none';
      btnIcon.style.display = 'inline-block';
      btnText.textContent = 'Сформувати та завантажити DOCX';
    }
  }

  function showAlertBox(message, type) {
    alertBox.textContent = message;
    alertBox.className = `alert-box alert-${type}`;
    alertBox.style.display = 'block';
  }

  function hideAlertBox() {
    alertBox.style.display = 'none';
    alertBox.textContent = '';
  }
}

function validateReportForm(form) {
  let isValid = true;
  clearValidationErrors(form);

  const requiredFields = [
    { id: 'discipline', name: "Назва дисципліни" },
    { id: 'labNumber', name: "Номер лабораторної" },
    { id: 'theme', name: "Тема роботи" },
    { id: 'goal', name: "Мета роботи" },
    { id: 'studentName', name: "ПІБ студента" },
    { id: 'groupName', name: "Академічна група" },
  ];

  for (const field of requiredFields) {
    const el = document.getElementById(field.id);
    const errEl = document.getElementById(`error-${field.id}`);
    if (!el || !el.value.trim()) {
      isValid = false;
      if (el) el.classList.add('has-error');
      if (errEl) errEl.textContent = `Поле «${field.name}» є обов'язковим`;
    } else if (field.id === 'labNumber') {
      const num = Number(el.value);
      if (Number.isNaN(num) || num < 1) {
        isValid = false;
        el.classList.add('has-error');
        if (errEl) errEl.textContent = 'Вкажіть додатний номер роботи';
      }
    }
  }

  return isValid;
}

function clearValidationErrors(form) {
  const inputs = form.querySelectorAll('.form-input, .form-textarea');
  inputs.forEach(input => input.classList.remove('has-error'));

  const errorMsgs = form.querySelectorAll('.field-error-msg');
  errorMsgs.forEach(msg => msg.textContent = '');
}

/* ==========================================================================
   4. TASK-S1-06: Interactive Flashcards & Quizzes
   ========================================================================== */

// Rich initial question bank for VNTU topics (instant availability + offline support)
const vntuKnowledgeBank = {
  "Комп'ютерні мережі: Модель OSI та протокол TCP": {
    flashcards: [
      {
        id: 1,
        front: "Які 7 рівнів входять до еталонної моделі OSI (починаючи з нижнього)?",
        back: "1. Фізичний (Physical)\n2. Канальний (Data Link)\n3. Мережевий (Network)\n4. Транспортний (Transport)\n5. Сеансовий (Session)\n6. Представлення (Presentation)\n7. Прикладний (Application).",
        topic: "Модель OSI"
      },
      {
        id: 2,
        front: "У чому полягає механізм Three-Way Handshake у протоколі TCP?",
        back: "Процес встановлення з'єднання: 1) Клієнт надсилає SYN (Synchronize); 2) Сервер відповідає SYN-ACK; 3) Клієнт підтверджує пакетом ACK. Після цього з'єднання є надійним та активним.",
        topic: "Протокол TCP"
      },
      {
        id: 3,
        front: "Чим протокол TCP відрізняється від UDP?",
        back: "TCP гарантує доставку, черговість пакетів та контроль перевантаження (орієнтований на з'єднання). UDP надсилає дейтаграми без гарантії доставки та підтверджень, але забезпечує мінімальну затримку (стрімінг, VoIP, ігри).",
        topic: "TCP vs UDP"
      },
      {
        id: 4,
        front: "Яке призначення маски підмережі (Subnet Mask) у протоколі IPv4?",
        back: "Маска підмережі вказує, яка частина IP-адреси належить до ідентифікатора мережі (Network ID), а яка — до адреси конкретного вузла (Host ID).",
        topic: "IPv4 адресація"
      },
      {
        id: 5,
        front: "Що таке протокол ARP і яку задачу він вирішує?",
        back: "Address Resolution Protocol транслює логічну IP-адресу мережевого рівня у фізичну MAC-адресу канального рівня в межах локального сегменту мережі.",
        topic: "Протокол ARP"
      }
    ],
    quiz: [
      {
        id: 1,
        question: "На якому рівні моделі OSI функціонують маршрутизатори (Routers)?",
        options: [
          "Фізичний (Physical)",
          "Канальний (Data Link)",
          "Мережевий (Network)",
          "Транспортний (Transport)"
        ],
        correctOptionIndex: 2,
        explanation: "Маршрутизатори працюють на 3-му (Мережевому) рівні моделі OSI, аналізуючи IP-адреси для визначення маршруту доставки пакетів."
      },
      {
        id: 2,
        question: "Який прапорець (Flag) TCP надсилається клієнтом для початку процедури встановлення з'єднання?",
        options: [
          "ACK",
          "SYN",
          "FIN",
          "RST"
        ],
        correctOptionIndex: 1,
        explanation: "Клієнт надсилає прапорець SYN для узгодження початкового порядкового номера (Sequence Number) під час тристороннього рукостискання (3-Way Handshake)."
      },
      {
        id: 3,
        question: "Скільки бітів містить стандартна адреса протоколу IPv4?",
        options: [
          "16 біт",
          "32 біти",
          "64 біти",
          "128 біт"
        ],
        correctOptionIndex: 1,
        explanation: "IPv4 адреса складається з 32 бітів (4 октети по 8 біт, наприклад: 192.168.1.1). IPv6 використовує 128 біт."
      },
      {
        id: 4,
        question: "Який транспортний протокол використовує утиліта DNS для швидких стандартних запитів імен?",
        options: [
          "UDP (порт 53)",
          "TCP (порт 80)",
          "ICMP",
          "IGMP"
        ],
        correctOptionIndex: 0,
        explanation: "Стандартні запити DNS виконуються за протоколом UDP через порт 53 через мінімальний оверхед та швидкість."
      },
      {
        id: 5,
        question: "Яку мету виконує поле TTL (Time To Live) в IP-пакеті?",
        options: [
          "Встановлює швидкість передачі даних",
          "Запобігає нескінченному циркулюванню пакетів у зациклених маршрутах",
          "Визначає пріоритет пакету для QoS",
          "Шифрує вміст корисного навантаження"
        ],
        correctOptionIndex: 1,
        explanation: "Поле TTL зменшується на 1 кожним маршрутизатором. Коли TTL дорівнює 0, пакет знищується і надсилається ICMP Time Exceeded, що зупиняє зациклення."
      }
    ]
  },
  "Бази даних: Нормалізація, 1NF, 2NF, 3NF та SQL": {
    flashcards: [
      {
        id: 1,
        front: "Яка головна вимога до відношення для досягнення Першої нормальної форми (1NF)?",
        back: "Усі атрибути відношення повинні містити лише атомарні (неподільні) значення, а таблиця не повинна містити повторюваних груп або масивів у полях.",
        topic: "1NF"
      },
      {
        id: 2,
        front: "Яка умова переходу від 1NF до Другої нормальної форми (2NF)?",
        back: "Відношення вже повинно знаходитися в 1NF, і кожен неключовий атрибут має функціонально повно залежати від усього первинного ключа (відсутність часткової залежності від частини складеного ключа).",
        topic: "2NF"
      },
      {
        id: 3,
        front: "Яка вимога Третьої нормальної форми (3NF)?",
        back: "Відношення повинно бути у 2NF, і між неключовими атрибутами не повинно бути транзитивних залежностей (неключовий атрибут не повинен залежати від іншого неключового атрибута).",
        topic: "3NF"
      },
      {
        id: 4,
        front: "Що таке ACID у реляційних базах даних?",
        back: "Властивості транзакцій: Atomicity (Атомарність), Consistency (Узгодженість), Isolation (Ізольованість), Durability (Довговічність).",
        topic: "Транзакції"
      },
      {
        id: 5,
        front: "Чим оператор HAVING відрізняється від WHERE у SQL?",
        back: "WHERE фільтрує рядки до виконання групування GROUP BY, а HAVING фільтрує вже згруповані дані за результатами агрегатних функцій (COUNT, SUM, AVG тощо).",
        topic: "SQL фільтрація"
      }
    ],
    quiz: [
      {
        id: 1,
        question: "Яка нормальна форма усуває транзитивні функціональні залежності неключових атрибутів?",
        options: [
          "1NF",
          "2NF",
          "3NF",
          "BCNF"
        ],
        correctOptionIndex: 2,
        explanation: "3NF вимагає відсутності транзитивних залежностей: кожен неключовий стовпець повинен залежати безпосередньо від первинного ключа."
      },
      {
        id: 2,
        question: "Яка властивість ACID гарантує, що транзакція виконається повністю або не виконається взагалі?",
        options: [
          "Atomicity (Атомарність)",
          "Consistency (Узгодженість)",
          "Isolation (Ізольованість)",
          "Durability (Довговічність)"
        ],
        correctOptionIndex: 0,
        explanation: "Атомарність гарантує принцип «все або нічого» — у разі помилки виконується відкат (ROLLBACK)."
      },
      {
        id: 3,
        question: "Який тип зв'язку реалізується за допомогою проміжної асоціативної таблиці (Junction Table)?",
        options: [
          "Один до одного (1:1)",
          "Один до багатьох (1:N)",
          "Багато до багатьох (M:N)",
          "Рекурсивний зв'язок"
        ],
        correctOptionIndex: 2,
        explanation: "Зв'язок «багато до багатьох» (M:N) розбивається на два зв'язки «один до багатьох» за допомогою проміжної таблиці."
      },
      {
        id: 4,
        question: "Який оператор SQL використовується для видалення структури таблиці разом із даними?",
        options: [
          "DELETE TABLE",
          "TRUNCATE TABLE",
          "DROP TABLE",
          "REMOVE TABLE"
        ],
        correctOptionIndex: 2,
        explanation: "DROP TABLE видаляє саму таблицю та її структуру з каталогу БД. DELETE видаляє рядки, а TRUNCATE очищує вміст таблиці."
      },
      {
        id: 5,
        question: "Який вид індексу в реляційних СУБД фізично визначає порядок зберігання рядків у таблиці?",
        options: [
          "Кластеризований індекс (Clustered Index)",
          "Некластеризований індекс (Non-clustered Index)",
          "Повнотекстовий індекс (Full-text)",
          "Хеш-індекс (Hash Index)"
        ],
        correctOptionIndex: 0,
        explanation: "Кластеризований індекс фізично сортує та зберігає рядки даних у таблиці згідно зі значеннями ключа індексу."
      }
    ]
  }
};

/* ==========================================================================
   5. Interactive State & Controller
   ========================================================================== */

let currentTopic = "Комп'ютерні мережі: Модель OSI та протокол TCP";
let flashcardsList = [];
let currentCardIndex = 0;
let isCardFlipped = false;

let quizList = [];
let currentQuestionIndex = 0;
let quizScore = 0;
let isAnswerSubmitted = false;

function initPrepModule() {
  const topicInput = document.getElementById('quiz-topic-input');
  const countSelect = document.getElementById('quiz-count-select');
  const loadPrepBtn = document.getElementById('load-prep-btn');
  const prepSpinner = document.getElementById('prep-spinner');
  const chipButtons = document.querySelectorAll('.topic-chip');

  // Source toggle (Topic vs Course)
  const prepSourceRadios = document.querySelectorAll('input[name="prepSource"]');
  const colTopic = document.getElementById('col-topic-input');
  const colCourse = document.getElementById('col-course-select');
  const courseSelect = document.getElementById('quiz-course-select');

  prepSourceRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      const isCourse = document.querySelector('input[name="prepSource"]:checked')?.value === 'course';
      if (colTopic) colTopic.style.display = isCourse ? 'none' : 'block';
      if (colCourse) colCourse.style.display = isCourse ? 'block' : 'none';
    });
  });

  // Tabs
  const tabBtnFlashcards = document.getElementById('tab-btn-flashcards');
  const tabBtnQuiz = document.getElementById('tab-btn-quiz');
  const panelFlashcards = document.getElementById('panel-flashcards');
  const panelQuiz = document.getElementById('panel-quiz');

  // Flashcards Elements
  const flashcardBox = document.getElementById('flashcard-box');
  const flashcardInner = document.getElementById('flashcard-inner');
  const fcPrevBtn = document.getElementById('fc-prev-btn');
  const fcNextBtn = document.getElementById('fc-next-btn');
  const fcShuffleBtn = document.getElementById('fc-shuffle-btn');
  const fcExportAnkiBtn = document.getElementById('fc-export-anki-btn');

  // Quiz Elements
  const quizNextBtn = document.getElementById('quiz-next-btn');
  const quizRestartBtn = document.getElementById('quiz-restart-btn');
  const quizChangeTopicBtn = document.getElementById('quiz-change-topic-btn');

  // Switch Tabs
  tabBtnFlashcards?.addEventListener('click', () => switchTab('flashcards'));
  tabBtnQuiz?.addEventListener('click', () => switchTab('quiz'));

  function switchTab(mode) {
    if (mode === 'flashcards') {
      tabBtnFlashcards.classList.add('active');
      tabBtnFlashcards.setAttribute('aria-selected', 'true');
      tabBtnQuiz.classList.remove('active');
      tabBtnQuiz.setAttribute('aria-selected', 'false');

      panelFlashcards.style.display = 'block';
      panelQuiz.style.display = 'none';
    } else {
      tabBtnQuiz.classList.add('active');
      tabBtnQuiz.setAttribute('aria-selected', 'true');
      tabBtnFlashcards.classList.remove('active');
      tabBtnFlashcards.setAttribute('aria-selected', 'false');

      panelQuiz.style.display = 'block';
      panelFlashcards.style.display = 'none';
    }
  }

  // Topic Chips Click
  chipButtons.forEach(chip => {
    chip.addEventListener('click', () => {
      chipButtons.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      const topic = chip.getAttribute('data-topic');
      if (topic && topicInput) {
        topicInput.value = topic;
        loadMaterialsForTopic(topic, Number(countSelect?.value || 5));
      }
    });
  });

  // Load Prep Button (AI / Local Bank)
  loadPrepBtn?.addEventListener('click', () => {
    const topic = topicInput?.value.trim() || currentTopic;
    const count = Number(countSelect?.value || 5);
    loadMaterialsForTopic(topic, count);
  });

  // 3D Flip Card Action
  flashcardBox?.addEventListener('click', toggleCardFlip);
  flashcardBox?.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      toggleCardFlip();
    }
  });

  function toggleCardFlip() {
    isCardFlipped = !isCardFlipped;
    if (isCardFlipped) {
      flashcardInner?.classList.add('is-flipped');
    } else {
      flashcardInner?.classList.remove('is-flipped');
    }
  }

  // Flashcards Controls
  fcPrevBtn?.addEventListener('click', () => {
    if (currentCardIndex > 0) {
      currentCardIndex--;
      renderCurrentFlashcard();
    }
  });

  fcNextBtn?.addEventListener('click', () => {
    if (currentCardIndex < flashcardsList.length - 1) {
      currentCardIndex++;
      renderCurrentFlashcard();
    }
  });

  fcShuffleBtn?.addEventListener('click', () => {
    shuffleArray(flashcardsList);
    currentCardIndex = 0;
    renderCurrentFlashcard();
    showToast('Картки успішно перемішано', 'info');
  });

  // TASK-S2-09: Export current flashcards deck to Anki CSV file
  fcExportAnkiBtn?.addEventListener('click', async () => {
    if (!flashcardsList || flashcardsList.length === 0) {
      showToast('Спочатку згенеруйте або оберіть тему карток для експорту', 'warning');
      return;
    }

    const currentTopic = topicInput?.value?.trim() || 'flashcards';
    showToast('Формування файлу Anki CSV...', 'info');

    try {
      const response = await fetch(`${API_BASE_URL}/api/prep/cards/export-anki-csv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cards: flashcardsList,
          topic: currentTopic,
          courseId: 'vntu-studyflow',
        }),
      });

      if (!response.ok) {
        throw new Error(`Помилка експорту (${response.status})`);
      }

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const sanitizedFilename = currentTopic.toLowerCase().replace(/[^a-z0-9_\-\u0400-\u04FF]+/gi, '_');
      a.download = `anki_cards_${sanitizedFilename}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(downloadUrl);

      showToast('Картки успішно експортовано у формат Anki (CSV)!', 'success');
    } catch (err) {
      console.warn('[Anki Export] Direct post failed, trying GET fallback...', err);
      const safeCourse = encodeURIComponent(currentTopic);
      window.location.href = `${API_BASE_URL}/api/prep/cards/${safeCourse}/export-anki-csv?topic=${safeCourse}`;
    }
  });

  // Quiz Next & Restart
  quizNextBtn?.addEventListener('click', () => {
    if (currentQuestionIndex < quizList.length - 1) {
      currentQuestionIndex++;
      renderCurrentQuestion();
    } else {
      showQuizSummary();
    }
  });

  quizRestartBtn?.addEventListener('click', () => {
    restartQuiz();
  });

  quizChangeTopicBtn?.addEventListener('click', () => {
    topicInput?.focus();
    topicInput?.scrollIntoView({ behavior: 'smooth' });
  });

  // Initial Load
  loadMaterialsForTopic(currentTopic, 5);

  async function loadMaterialsForTopic(topic, count) {
    currentTopic = topic;
    setLoadingState(true);

    try {
      // Try to fetch AI-generated questions and cards from the backend
      const [cardsRes, quizRes] = await Promise.allSettled([
        fetch(`${API_BASE_URL}/api/prep/flashcards`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic, count }),
        }),
        fetch(`${API_BASE_URL}/api/prep/quiz`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic, count }),
        }),
      ]);

      let hasBackendData = false;

      // Handle Flashcards
      if (cardsRes.status === 'fulfilled' && cardsRes.value.ok) {
        const cardsData = await cardsRes.value.json();
        if (Array.isArray(cardsData.cards) && cardsData.cards.length > 0) {
          flashcardsList = cardsData.cards;
          hasBackendData = true;
        }
      }

      // Handle Quiz
      if (quizRes.status === 'fulfilled' && quizRes.value.ok) {
        const quizData = await quizRes.value.json();
        if (Array.isArray(quizData.questions) && quizData.questions.length > 0) {
          quizList = quizData.questions;
          hasBackendData = true;
        }
      }

      if (hasBackendData) {
        showToast(`Матеріали за темою «${topic}» згенеровано через AI!`, 'success');
      } else {
        // Fallback to VNTU knowledge base
        useFallbackKnowledge(topic, count);
        showToast(`Завантажено навчальні матеріали ВНТУ: «${topic}»`, 'info');
      }
    } catch (err) {
      console.warn('[AI Service unavailable, loading local VNTU knowledge bank]', err);
      useFallbackKnowledge(topic, count);
      showToast(`Завантажено матеріали з локальної бази ВНТУ: «${topic}»`, 'info');
    } finally {
      setLoadingState(false);
      currentCardIndex = 0;
      restartQuiz();
      renderCurrentFlashcard();
    }
  }

  function useFallbackKnowledge(topic, count) {
    const defaultData = vntuKnowledgeBank[topic] || vntuKnowledgeBank["Комп'ютерні мережі: Модель OSI та протокол TCP"];
    flashcardsList = [...defaultData.flashcards].slice(0, count);
    quizList = [...defaultData.quiz].slice(0, count);
  }

  function setLoadingState(isLoading) {
    if (prepSpinner) {
      prepSpinner.style.display = isLoading ? 'inline-block' : 'none';
    }
    if (loadPrepBtn) {
      loadPrepBtn.disabled = isLoading;
    }
  }
}

/* ==========================================================================
   6. Flashcards Rendering
   ========================================================================== */

function renderCurrentFlashcard() {
  const inner = document.getElementById('flashcard-inner');
  const catEl = document.getElementById('fc-category');
  const qEl = document.getElementById('fc-question');
  const aEl = document.getElementById('fc-answer');
  const counterFront = document.getElementById('fc-counter-front');
  const counterBack = document.getElementById('fc-counter-back');
  const navIndicator = document.getElementById('fc-nav-indicator');
  const prevBtn = document.getElementById('fc-prev-btn');
  const nextBtn = document.getElementById('fc-next-btn');

  // Reset flip to front
  isCardFlipped = false;
  inner?.classList.remove('is-flipped');

  if (!flashcardsList || flashcardsList.length === 0) {
    if (qEl) qEl.textContent = 'Немає доступних карток за цією темою';
    if (aEl) aEl.textContent = 'Оберіть іншу тему для генерації';
    return;
  }

  const total = flashcardsList.length;
  const card = flashcardsList[currentCardIndex];

  if (catEl) catEl.textContent = card.topic || 'Теорія ВНТУ';
  if (qEl) qEl.textContent = card.front;
  if (aEl) aEl.textContent = card.back;

  const progressText = `Картка ${currentCardIndex + 1} / ${total}`;
  if (counterFront) counterFront.textContent = progressText;
  if (counterBack) counterBack.textContent = progressText;
  if (navIndicator) navIndicator.textContent = `${currentCardIndex + 1} / ${total}`;

  if (prevBtn) prevBtn.disabled = currentCardIndex === 0;
  if (nextBtn) nextBtn.disabled = currentCardIndex === total - 1;
}

/* ==========================================================================
   7. Quiz Rendering & Interaction
   ========================================================================== */

function restartQuiz() {
  currentQuestionIndex = 0;
  quizScore = 0;
  isAnswerSubmitted = false;

  document.getElementById('quiz-active-view').style.display = 'block';
  document.getElementById('quiz-summary-view').style.display = 'none';

  renderCurrentQuestion();
}

function renderCurrentQuestion() {
  isAnswerSubmitted = false;

  const total = quizList.length;
  const currentQ = quizList[currentQuestionIndex];

  // UI elements
  const progressFill = document.getElementById('quiz-progress-fill');
  const qCounter = document.getElementById('quiz-question-counter');
  const scoreBadge = document.getElementById('quiz-current-score');
  const qTitle = document.getElementById('quiz-question-text');
  const optionsContainer = document.getElementById('quiz-options-container');
  const explanationBox = document.getElementById('quiz-explanation-box');
  const explanationText = document.getElementById('quiz-explanation-text');
  const nextBtn = document.getElementById('quiz-next-btn');

  if (!currentQ) return;

  // Progress update
  const progressPercent = Math.round(((currentQuestionIndex + 1) / total) * 100);
  if (progressFill) progressFill.style.width = `${progressPercent}%`;
  if (qCounter) qCounter.textContent = `Питання ${currentQuestionIndex + 1} з ${total}`;
  if (scoreBadge) scoreBadge.textContent = `Правильних: ${quizScore} / ${currentQuestionIndex}`;

  if (qTitle) qTitle.textContent = currentQ.question;
  if (explanationBox) explanationBox.style.display = 'none';
  if (nextBtn) {
    nextBtn.style.display = 'none';
    nextBtn.textContent = currentQuestionIndex === total - 1 ? 'Завершити тест 🏁' : 'Наступне питання ➡';
  }

  // Render 4 Options
  if (optionsContainer) {
    optionsContainer.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];

    currentQ.options.forEach((optText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.setAttribute('data-index', idx);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');

      btn.innerHTML = `
        <span class="quiz-option-letter">${letters[idx] || (idx + 1)}</span>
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

  const optionButtons = optionsContainer.querySelectorAll('.quiz-option-btn');
  const isCorrect = selectedIndex === question.correctOptionIndex;

  if (isCorrect) {
    quizScore++;
  }

  // Update visual classes for all options
  optionButtons.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === question.correctOptionIndex) {
      btn.classList.add('is-correct');
      btn.querySelector('.quiz-option-letter').textContent = '✓';
    } else if (idx === selectedIndex && !isCorrect) {
      btn.classList.add('is-incorrect');
      btn.querySelector('.quiz-option-letter').textContent = '✗';
    }
  });

  // Update Score
  if (scoreBadge) {
    scoreBadge.textContent = `Правильних: ${quizScore} / ${currentQuestionIndex + 1}`;
  }

  // Show explanation
  if (explanationBox && explanationText) {
    explanationText.textContent = question.explanation || 'Правильна відповідь визначена згідно з навчальною програмою дисципліни.';
    explanationBox.style.display = 'block';
  }

  // Reveal Next Button
  if (nextBtn) {
    nextBtn.style.display = 'inline-flex';
    nextBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function showQuizSummary() {
  const activeView = document.getElementById('quiz-active-view');
  const summaryView = document.getElementById('quiz-summary-view');
  const scoreText = document.getElementById('summary-score-text');
  const subtitle = document.getElementById('summary-subtitle');
  const icon = document.getElementById('summary-icon');

  if (activeView) activeView.style.display = 'none';
  if (summaryView) summaryView.style.display = 'block';

  const total = quizList.length;
  const percentage = Math.round((quizScore / total) * 100);

  // TASK-S2-10: Record attempt for performance analytics
  recordQuizAttempt(currentTopic, quizScore, total);

  if (scoreText) {
    scoreText.textContent = `${quizScore} / ${total} (${percentage}%)`;
  }

  if (percentage >= 80) {
    if (icon) icon.textContent = '🏆';
    if (subtitle) subtitle.textContent = 'Відмінний результат! Ви повністю готові до контролю знань або екзамену!';
  } else if (percentage >= 60) {
    if (icon) icon.textContent = '👍';
    if (subtitle) subtitle.textContent = 'Добре! Основні концепції засвоєно, але рекомендуємо переглянути картки для закріплення.';
  } else {
    if (icon) icon.textContent = '📚';
    if (subtitle) subtitle.textContent = 'Варто додатково повторити навчальні матеріали та пройти тест ще раз.';
  }
}

function shuffleArray(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

/* ==========================================================================
   8. App Initialization
   ========================================================================== */


function initRealtimeClock() {
  const clockEl = document.getElementById('realtime-clock');
  if (!clockEl) return;
  function update() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    clockEl.textContent = `${h}:${m}:${s}`;
  }
  update();
  setInterval(update, 1000);
}

document.addEventListener('DOMContentLoaded', () => {
  initRealtimeClock();
  checkBackendHealth();
  initReportForm();
  initPrepModule();
  initAnalyticsModule();
});


/* ==========================================================================
   9. TASK-S2-10: Results Analytics & SVG Chart Visualizer
   ========================================================================== */

const STORAGE_KEY_QUIZ_RESULTS = 'studyflow_quiz_results_v1';

// Default realistic sample topics from VNTU curriculum
const vntuDemoResults = [
  { topic: "Комп'ютерні мережі: Модель OSI та протокол TCP", discipline: "networks", score: 5, totalQuestions: 5, percentage: 100 },
  { topic: "Комп'ютерні мережі: Модель OSI та протокол TCP", discipline: "networks", score: 4, totalQuestions: 5, percentage: 80 },
  { topic: "Бази даних: Нормалізація, 1NF, 2NF, 3NF та SQL", discipline: "databases", score: 4, totalQuestions: 5, percentage: 80 },
  { topic: "Бази даних: Нормалізація, 1NF, 2NF, 3NF та SQL", discipline: "databases", score: 3, totalQuestions: 5, percentage: 60 },
  { topic: "Операційні системи: Процеси, потоки та віртуальна пам'ять", discipline: "os", score: 5, totalQuestions: 5, percentage: 100 },
  { topic: "Операційні системи: Процеси, потоки та віртуальна пам'ять", discipline: "os", score: 4, totalQuestions: 5, percentage: 80 },
  { topic: "Архітектура комп'ютерів: Конвеєризація та кеш-пам'ять", discipline: "architecture", score: 2, totalQuestions: 5, percentage: 40 },
  { topic: "Архітектура комп'ютерів: Конвеєризація та кеш-пам'ять", discipline: "architecture", score: 3, totalQuestions: 5, percentage: 60 }
];

function recordQuizAttempt(topic, score, totalQuestions) {
  if (!topic || totalQuestions <= 0) return;
  const percentage = Math.round((score / totalQuestions) * 100);

  // Map topic to discipline
  let discipline = "networks";
  const lower = topic.toLowerCase();
  if (lower.includes("баз") || lower.includes("sql") || lower.includes("нормаліз")) {
    discipline = "databases";
  } else if (lower.includes("операційн") || lower.includes("процес") || lower.includes("пам'ять")) {
    discipline = "os";
  } else if (lower.includes("архітектур") || lower.includes("кеш") || lower.includes("конвеєр")) {
    discipline = "architecture";
  }

  const record = {
    topic,
    discipline,
    score,
    totalQuestions,
    percentage,
    createdAt: new Date().toISOString()
  };

  // 1. Local Storage persistence
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY_QUIZ_RESULTS) || '[]');
    list.push(record);
    localStorage.setItem(STORAGE_KEY_QUIZ_RESULTS, JSON.stringify(list));
  } catch (err) {
    console.warn('[Analytics] Failed to save to localStorage:', err);
  }

  // 2. Server API persistence
  fetch(`${API_BASE_URL}/api/prep/quiz-results`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      discipline,
      score,
      totalQuestions
    })
  })
    .then((res) => {
      if (res.ok) {
        showToast("📊 Результат тесту враховано в аналітиці успішності!", "success");
      }
    })
    .catch((err) => {
      console.info('[Analytics] Backend offline, result saved in localStorage.');
    })
    .finally(() => {
      refreshAnalyticsUI();
    });
}

function initAnalyticsModule() {
  const loadDemoBtn = document.getElementById('analytics-load-demo-btn');
  const emptyDemoBtn = document.getElementById('analytics-empty-demo-btn');
  const clearBtn = document.getElementById('analytics-clear-btn');
  const disciplineSelect = document.getElementById('analytics-discipline-select');

  loadDemoBtn?.addEventListener('click', loadDemoAnalytics);
  emptyDemoBtn?.addEventListener('click', loadDemoAnalytics);

  clearBtn?.addEventListener('click', clearAnalyticsData);

  disciplineSelect?.addEventListener('change', () => {
    refreshAnalyticsUI();
  });

  // Initial load
  refreshAnalyticsUI();
}

function loadDemoAnalytics() {
  try {
    const existing = JSON.parse(localStorage.getItem(STORAGE_KEY_QUIZ_RESULTS) || '[]');
    const merged = [...existing, ...vntuDemoResults];
    localStorage.setItem(STORAGE_KEY_QUIZ_RESULTS, JSON.stringify(merged));
  } catch (err) {
    console.warn('[Analytics] localStorage error:', err);
  }

  // Also seed backend asynchronously
  Promise.allSettled(
    vntuDemoResults.map((r) =>
      fetch(`${API_BASE_URL}/api/prep/quiz-results`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(r)
      })
    )
  ).finally(() => {
    refreshAnalyticsUI();
    showToast("✨ Завантажено демонстраційні результати ВНТУ!", "success");
  });
}

function clearAnalyticsData() {
  if (!confirm("Очистити історію всіх результатів тестувань?")) return;

  localStorage.removeItem(STORAGE_KEY_QUIZ_RESULTS);

  fetch(`${API_BASE_URL}/api/prep/quiz-results`, {
    method: 'DELETE'
  })
    .catch((err) => console.warn('[Analytics] Server clear error:', err))
    .finally(() => {
      refreshAnalyticsUI();
      showToast("Історію тестувань очищено", "info");
    });
}

async function refreshAnalyticsUI() {
  const emptyView = document.getElementById('analytics-empty-state');
  const activeView = document.getElementById('analytics-active-view');
  const disciplineSelect = document.getElementById('analytics-discipline-select');
  const selectedDiscipline = disciplineSelect?.value || 'all';

  let analyticsData = null;

  // Try to load from backend first
  try {
    const res = await fetch(`${API_BASE_URL}/api/prep/quiz-results/analytics`);
    if (res.ok) {
      analyticsData = await res.json();
    }
  } catch (err) {
    // Backend offline, fallback to localStorage
  }

  // Fallback / merge with localStorage
  if (!analyticsData || !analyticsData.topics || analyticsData.topics.length === 0) {
    analyticsData = computeLocalStorageAnalytics();
  }

  if (!analyticsData || analyticsData.totalAttempts === 0 || analyticsData.topics.length === 0) {
    if (emptyView) emptyView.style.display = 'block';
    if (activeView) activeView.style.display = 'none';

    updateMetricText('metric-total-attempts', '0');
    updateMetricText('metric-avg-score', '—');
    updateMetricText('metric-best-topic', '—');
    updateMetricText('metric-needs-practice', '—');
    return;
  }

  if (emptyView) emptyView.style.display = 'none';
  if (activeView) activeView.style.display = 'block';

  // Filter topics by discipline if selected
  let filteredTopics = analyticsData.topics;
  if (selectedDiscipline !== 'all') {
    filteredTopics = analyticsData.topics.filter((t) => {
      if (t.discipline === selectedDiscipline) return true;
      const lower = t.topic.toLowerCase();
      if (selectedDiscipline === 'networks') return lower.includes('мереж') || lower.includes('osi') || lower.includes('tcp');
      if (selectedDiscipline === 'databases') return lower.includes('баз') || lower.includes('sql') || lower.includes('нормаліз');
      if (selectedDiscipline === 'os') return lower.includes('операційн') || lower.includes('процес') || lower.includes('пам\'ять');
      if (selectedDiscipline === 'architecture') return lower.includes('архітектур') || lower.includes('кеш');
      return false;
    });
  }

  // Update top metrics
  updateMetricText('metric-total-attempts', `${analyticsData.totalAttempts}`);
  updateMetricText('metric-avg-score', `${analyticsData.overallAverage}%`);
  updateMetricText('metric-best-topic', analyticsData.bestTopic || '—');
  updateMetricText('metric-needs-practice', analyticsData.needsPracticeTopic || '—');

  // Render SVG Chart and detailed breakdown list
  renderSvgBarChart(filteredTopics);
  renderDetailedBreakdown(filteredTopics);
}

function updateMetricText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function computeLocalStorageAnalytics() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY_QUIZ_RESULTS) || '[]');
    if (!Array.isArray(list) || list.length === 0) {
      return { totalAttempts: 0, overallAverage: 0, bestTopic: null, needsPracticeTopic: null, topics: [] };
    }

    const topicMap = new Map();
    for (const item of list) {
      const t = item.topic || 'Загальна тема';
      const arr = topicMap.get(t) || [];
      arr.push(item);
      topicMap.set(t, arr);
    }

    const topics = [];
    for (const [topic, items] of topicMap.entries()) {
      const count = items.length;
      const sum = items.reduce((acc, it) => acc + (Number(it.percentage) || 0), 0);
      const avg = Math.round(sum / count);
      const max = Math.max(...items.map((it) => Number(it.percentage) || 0));
      const latest = items[items.length - 1];

      topics.push({
        topic,
        discipline: latest.discipline || null,
        attemptsCount: count,
        averageScore: avg,
        highestScore: max,
        latestScore: latest.percentage,
        lastAttemptAt: latest.createdAt || new Date().toISOString()
      });
    }

    topics.sort((a, b) => b.averageScore - a.averageScore);

    const totalAttempts = list.length;
    const overallAverage = Math.round(list.reduce((acc, it) => acc + (Number(it.percentage) || 0), 0) / totalAttempts);
    const bestTopic = topics[0]?.topic || null;
    const needsPracticeTopic = topics[topics.length - 1]?.topic || null;

    return {
      totalAttempts,
      overallAverage,
      bestTopic,
      needsPracticeTopic,
      topics
    };
  } catch (err) {
    return { totalAttempts: 0, overallAverage: 0, bestTopic: null, needsPracticeTopic: null, topics: [] };
  }
}

function renderSvgBarChart(topics) {
  const container = document.getElementById('analytics-svg-container');
  if (!container) return;

  if (!topics || topics.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 2.5rem; color: var(--color-text-muted);">
        Не знайдено результатів для обраної дисципліни.
      </div>
    `;
    return;
  }

  const svgWidth = 800;
  const svgHeight = 320;
  const paddingLeft = 55;
  const paddingRight = 30;
  const paddingTop = 25;
  const paddingBottom = 75;

  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;

  // Grid lines: 0%, 25%, 50%, 75%, 100%
  const levels = [0, 25, 50, 75, 100];
  let gridLinesSvg = '';

  for (const lvl of levels) {
    const y = paddingTop + chartHeight - (lvl / 100) * chartHeight;
    gridLinesSvg += `
      <line x1="${paddingLeft}" y1="${y}" x2="${svgWidth - paddingRight}" y2="${y}" class="chart-grid-line" />
      <text x="${paddingLeft - 10}" y="${y + 4}" class="chart-axis-text" text-anchor="end">${lvl}%</text>
    `;
  }

  // Draw Bars
  const numTopics = topics.length;
  const slotWidth = chartWidth / numTopics;
  const maxBarWidth = 65;
  const barWidth = Math.min(maxBarWidth, Math.max(28, slotWidth * 0.62));

  let barsSvg = '';

  topics.forEach((t, index) => {
    const score = Math.max(0, Math.min(100, t.averageScore));
    const barHeight = Math.max(4, (score / 100) * chartHeight);
    const x = paddingLeft + index * slotWidth + (slotWidth - barWidth) / 2;
    const y = paddingTop + chartHeight - barHeight;

    let barColor = '#16a34a'; // Green >= 80%
    if (score < 60) {
      barColor = '#dc2626'; // Red < 60%
    } else if (score < 80) {
      barColor = '#d97706'; // Amber 60-79%
    }

    // Clean label truncation
    let shortLabel = t.topic;
    if (shortLabel.includes(':')) {
      const parts = shortLabel.split(':');
      shortLabel = parts[parts.length - 1].trim();
    }
    if (shortLabel.length > 18) {
      shortLabel = shortLabel.substring(0, 16) + '…';
    }

    barsSvg += `
      <g class="chart-bar-group" tabindex="0" role="graphics-symbol" aria-label="${escapeHtml(t.topic)}: ${score}%">
        <title>${escapeHtml(t.topic)}&#10;Середній бал: ${score}%&#10;Спроб: ${t.attemptsCount}&#10;Остання оцінка: ${t.latestScore}%</title>
        <!-- Bar rectangle -->
        <rect
          x="${x}"
          y="${y}"
          width="${barWidth}"
          height="${barHeight}"
          rx="5"
          ry="5"
          fill="${barColor}"
          class="chart-bar-rect"
        />
        <!-- Value text above bar -->
        <text
          x="${x + barWidth / 2}"
          y="${y - 8}"
          class="chart-bar-score"
        >${score}%</text>
        <!-- X-axis Label -->
        <text
          x="${x + barWidth / 2}"
          y="${paddingTop + chartHeight + 22}"
          class="chart-bar-label"
          title="${escapeHtml(t.topic)}"
        >${escapeHtml(shortLabel)}</text>
        <text
          x="${x + barWidth / 2}"
          y="${paddingTop + chartHeight + 38}"
          class="chart-axis-text"
          text-anchor="middle"
        >(${t.attemptsCount} спр.)</text>
      </g>
    `;
  });

  container.innerHTML = `
    <svg
      viewBox="0 0 ${svgWidth} ${svgHeight}"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Стовпчикова діаграма середнього балу по темах"
    >
      ${gridLinesSvg}
      ${barsSvg}
      <!-- Baseline -->
      <line
        x1="${paddingLeft}"
        y1="${paddingTop + chartHeight}"
        x2="${svgWidth - paddingRight}"
        y2="${paddingTop + chartHeight}"
        stroke="#94a3b8"
        stroke-width="1.5"
      />
    </svg>
  `;
}

function renderDetailedBreakdown(topics) {
  const container = document.getElementById('analytics-topics-list');
  if (!container) return;

  if (!topics || topics.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = topics
    .map((t) => {
      const score = t.averageScore;
      let badgeClass = 'badge-success';
      let progressColor = 'var(--color-success)';
      let statusText = 'Відмінно';

      if (score < 60) {
        badgeClass = 'badge-error';
        progressColor = 'var(--color-error)';
        statusText = 'Потребує повторення';
      } else if (score < 80) {
        badgeClass = 'badge-warning';
        progressColor = 'var(--color-warning)';
        statusText = 'Добре';
      }

      return `
        <div class="topic-breakdown-row">
          <div class="row-main-info">
            <div class="row-title-bar">
              <span class="row-topic-title">${escapeHtml(t.topic)}</span>
              <span class="card-badge-mini ${badgeClass}">${statusText}</span>
            </div>
            <div class="row-meta">
              Спроб тестування: <strong>${t.attemptsCount}</strong> • Найвищий бал: <strong>${t.highestScore}%</strong> • Останній результат: <strong>${t.latestScore}%</strong>
            </div>
          </div>
          <div class="row-progress-container">
            <div class="row-progress-bar-bg" aria-hidden="true">
              <div class="row-progress-bar-fill" style="width: ${score}%; background-color: ${progressColor};"></div>
            </div>
            <span class="row-score-badge" style="color: ${progressColor};">${score}%</span>
          </div>
          <div class="row-actions">
            <button
              type="button"
              class="btn btn-outline btn-sm row-train-btn"
              data-topic="${escapeHtml(t.topic)}"
              title="Розпочати тестування за цією темою"
            >
              Тренувати ➡
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  // Attach quick-train buttons
  container.querySelectorAll('.row-train-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const topic = btn.getAttribute('data-topic');
      const topicInput = document.getElementById('quiz-topic-input');
      const loadPrepBtn = document.getElementById('load-prep-btn');
      const prepSection = document.getElementById('prep');

      if (topic && topicInput) {
        topicInput.value = topic;
        prepSection?.scrollIntoView({ behavior: 'smooth' });
        loadPrepBtn?.click();
      }
    });
  });
}
