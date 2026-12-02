const STORAGE_KEYS = {
  SHIFT: 'calendar_selected_shift',
  THEME: 'calendar_theme',
  NOTES: 'calendar_notes'
};

// Опорная дата для 5-сменного цикла (10-дневный цикл: День, Ночь, Отсыпной, Выходной и т.д.)
const EPOCH_DATE = new Date(2026, 0, 1);
const SHIFT_OFFSETS = { 'А': 0, 'Б': 2, 'В': 4, 'Г': 6, 'Д': 8 };
const CYCLE_PATTERN = [
  { code: 'Д', label: 'День (08:00–20:00)', type: 'day' },
  { code: 'Н', label: 'Ночь (20:00–08:00)', type: 'night' },
  { code: 'О', label: 'Отсыпной', type: 'off' },
  { code: 'В', label: 'Выходной', type: 'off' },
  { code: 'Д', label: 'День (08:00–20:00)', type: 'day' },
  { code: 'Н', label: 'Ночь (20:00–08:00)', type: 'night' },
  { code: 'О', label: 'Отсыпной', type: 'off' },
  { code: 'В', label: 'Выходной', type: 'off' },
  { code: 'В', label: 'Выходной', type: 'off' },
  { code: 'В', label: 'Выходной', type: 'off' }
];

let selectedShift = localStorage.getItem(STORAGE_KEYS.SHIFT) || 'А';
let notes = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES) || '{}');
let firstLoadedDate = null;
let lastLoadedDate = null;
let activeDateKey = null;

const scrollContainer = document.getElementById('calendar-scroll');
const monthsList = document.getElementById('months-list');
const monthLabel = document.getElementById('current-month-label');
const shiftSelect = document.getElementById('shift-select');

// Звук и тактильный отклик
function feedback(freq = 520) {
  if (navigator.vibrate) navigator.vibrate(15);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch (e) {}
}

function getShiftForDate(dateObj, shiftName) {
  const utc1 = Date.UTC(EPOCH_DATE.getFullYear(), EPOCH_DATE.getMonth(), EPOCH_DATE.getDate());
  const utc2 = Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  const diffDays = Math.floor((utc2 - utc1) / 86400000);
  const offset = SHIFT_OFFSETS[shiftName] || 0;
  const idx = (((diffDays + offset) % 10) + 10) % 10;
  return CYCLE_PATTERN[idx];
}

function formatDateKey(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function createMonthBlock(year, month) {
  const block = document.createElement('section');
  block.className = 'month-block';
  block.dataset.year = year;
  block.dataset.month = month;

  const titleText = new Date(year, month, 1).toLocaleString('ru-RU', {
    month: 'long',
    year: 'numeric'
  });

  const titleEl = document.createElement('div');
  titleEl.className = 'month-title';
  titleEl.textContent = titleText;
  block.appendChild(titleEl);

  const grid = document.createElement('div');
  grid.className = 'days-grid';

  const firstDay = new Date(year, month, 1);
  let startWeekday = firstDay.getDay() - 1;
  if (startWeekday < 0) startWeekday = 6;

  for (let i = 0; i < startWeekday; i++) {
    const empty = document.createElement('div');
    empty.className = 'day-cell empty';
    grid.appendChild(empty);
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();

  for (let d = 1; d <= daysInMonth; d++) {
    const cellDate = new Date(year, month, d);
    const dateKey = formatDateKey(year, month, d);
    const shift = getShiftForDate(cellDate, selectedShift);

    const cell = document.createElement('div');
    cell.className = 'day-cell';
    if (shift.type === 'day') cell.classList.add('shift-day');
    if (shift.type === 'night') cell.classList.add('shift-night');

    if (
      d === today.getDate() &&
      month === today.getMonth() &&
      year === today.getFullYear()
    ) {
      cell.classList.add('today');
    }

    cell.innerHTML = `
      <span class="day-num">${d}</span>
      <span class="shift-tag">${shift.code}</span>
      ${notes[dateKey] ? '<span class="note-dot"></span>' : ''}
    `;

    cell.addEventListener('click', () => openNoteModal(year, month, d, shift));
    grid.appendChild(cell);
  }

  block.appendChild(grid);
  monthObserver.observe(block);
  return block;
}

// Наблюдатель для обновления заголовка текущего видимого месяца при скролле
const monthObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      const y = Number(entry.target.dataset.year);
      const m = Number(entry.target.dataset.month);
      monthLabel.textContent = new Date(y, m, 1).toLocaleString('ru-RU', {
        month: 'long',
        year: 'numeric'
      });
    }
  });
}, {
  root: scrollContainer,
  rootMargin: '-15% 0px -75% 0px'
});

function initCalendar(baseDate = new Date()) {
  monthsList.innerHTML = '';
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();

  firstLoadedDate = new Date(y, m - 2, 1);
  lastLoadedDate = new Date(y, m + 2, 1);

  for (let offset = -2; offset <= 2; offset++) {
    const d = new Date(y, m + offset, 1);
    monthsList.appendChild(createMonthBlock(d.getFullYear(), d.getMonth()));
  }

  // Прокручиваем к центральному (текущему) месяцу без анимации при старте
  requestAnimationFrame(() => {
    const targetBlock = monthsList.children[2];
    if (targetBlock) {
      scrollContainer.scrollTop = targetBlock.offsetTop - scrollContainer.offsetTop;
    }
  });
}

function appendNextMonth() {
  lastLoadedDate = new Date(lastLoadedDate.getFullYear(), lastLoadedDate.getMonth() + 1, 1);
  monthsList.appendChild(createMonthBlock(lastLoadedDate.getFullYear(), lastLoadedDate.getMonth()));
}

function prependPrevMonth() {
  const prevHeight = scrollContainer.scrollHeight;
  const prevTop = scrollContainer.scrollTop;

  firstLoadedDate = new Date(firstLoadedDate.getFullYear(), firstLoadedDate.getMonth() - 1, 1);
  const newBlock = createMonthBlock(firstLoadedDate.getFullYear(), firstLoadedDate.getMonth());
  monthsList.prepend(newBlock);

  // Компенсация высоты, чтобы при прокрутке вверх не было скачка
  scrollContainer.scrollTop = prevTop + (scrollContainer.scrollHeight - prevHeight);
}

// Бесконечная догрузка при скролле вверх и вниз
const edgeObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    if (entry.target.id === 'sentinel-bottom') {
      appendNextMonth();
    } else if (entry.target.id === 'sentinel-top') {
      prependPrevMonth();
    }
  });
}, {
  root: scrollContainer,
  rootMargin: '300px 0px'
});

edgeObserver.observe(document.getElementById('sentinel-top'));
edgeObserver.observe(document.getElementById('sentinel-bottom'));

// Модальное окно заметок
const modal = document.getElementById('note-modal');
const noteInput = document.getElementById('note-input');

function openNoteModal(y, m, d, shift) {
  activeDateKey = formatDateKey(y, m, d);
  document.getElementById('modal-date-title').textContent = new Date(y, m, d).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  document.getElementById('modal-shift-info').textContent = `Смена ${selectedShift}: ${shift.label}`;
  noteInput.value = notes[activeDateKey] || '';
  modal.classList.remove('hidden');
}

document.getElementById('btn-close-modal').onclick = () => modal.classList.add('hidden');

document.getElementById('btn-save-note').onclick = () => {
  const val = noteInput.value.trim();
  if (val) {
    notes[activeDateKey] = val;
  } else {
    delete notes[activeDateKey];
  }
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  feedback(660);
  modal.classList.add('hidden');
  rerenderVisibleMonths();
};

document.getElementById('btn-delete-note').onclick = () => {
  delete notes[activeDateKey];
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  feedback(340);
  modal.classList.add('hidden');
  rerenderVisibleMonths();
};

function rerenderVisibleMonths() {
  const currentScroll = scrollContainer.scrollTop;
  const blocks = Array.from(monthsList.children);
  monthsList.innerHTML = '';
  blocks.forEach((b) => {
    monthsList.appendChild(createMonthBlock(Number(b.dataset.year), Number(b.dataset.month)));
  });
  scrollContainer.scrollTop = currentScroll;
}

// Смена графика
shiftSelect.value = selectedShift;
shiftSelect.onchange = (e) => {
  selectedShift = e.target.value;
  localStorage.setItem(STORAGE_KEYS.SHIFT, selectedShift);
  feedback(580);
  rerenderVisibleMonths();
};

// Кнопка "Сегодня"
document.getElementById('btn-today').onclick = () => {
  feedback(600);
  initCalendar(new Date());
};

// Переключатель темы
const btnTheme = document.getElementById('btn-theme');
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  btnTheme.textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
}
applyTheme(localStorage.getItem(STORAGE_KEYS.THEME) || 'dark');

btnTheme.onclick = () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
  feedback(500);
};

// Регистрация Service Worker для офлайн-работы
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

initCalendar(new Date());