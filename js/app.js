(function (global) {
  'use strict';

  const Data = global.HafezYar.Data;
  const DateUtil = global.HafezYar.DateUtil;
  const SRS = global.HafezYar.SRS;
  const Storage = global.HafezYar.Storage;

  const {
    APP_VERSION, SURAHS, UNITS, UNIT_META, PAGE_UNITS, SURAH_UNITS,
    getJuzRange, getJuzUnits, toFa, toEnDigits, normalizeArFa, escapeHtml
  } = Data;
  const {
    getTodayStr, daysBetween, shiftDateStr, formatJalali,
    formatHeaderJalali, formatShortWeekday, formatDueCountdown
  } = DateUtil;

  const SECTION_PAGE_SIZE = 25;
  const LVL_NAMES = ['خارج از چرخه', 'بازحفظ', 'مرور فعال', 'ملکه'];

  // Crisp inline SVGs (no raw emojis)
  const SVG_MOON = '<svg class="svg-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const SVG_SUN = '<svg class="svg-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  const SVG_CHECK_CIRCLE = '<svg class="svg-ico-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
  const SVG_BOOK_OPEN = '<svg class="svg-ico-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/></svg>';
  const SVG_TR_ICON = '<svg class="svg-ico-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';

  // Application runtime state
  let state = SRS.createDefaultState();
  let currentTab = 'today';
  let currentSession = 'hifz'; // 'hifz' | 'tr'
  let currentSetupMode = 'surah';
  let pageGridMode = 'hifz'; // 'hifz' | 'tr'
  let queueFilter = 'all';
  let sectionLimits = { 1: SECTION_PAGE_SIZE, 2: SECTION_PAGE_SIZE, 3: SECTION_PAGE_SIZE };
  let lastRenderedDate = getTodayStr();
  let toastTimer = null;
  let searchTimer = null;
  let surahSearchTimer = null;

  // Modal LIFO stack & editing context
  let modalStack = [];
  let modalHistoryCount = 0;
  let editingUid = null;
  let editingOldLevel = 0;
  let modalSelectedLevel = 0;
  let activeJuzModal = 1;
  let pendingSWWorker = null;
  let webViewDismissed = false;
  let quarantineDismissed = false;

  const $ = (id) => document.getElementById(id);

  function triggerHaptic(ms = 12) {
    if (state.settings.haptic && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(ms); } catch (e) {}
    }
  }

  function isInAppBrowser() {
    const ua = navigator.userAgent || '';
    return /(Eitaa|Telegram|Rubika|Bale|Soroush|Instagram|FBAN|FBAV|Line\/|MicroMessenger|; wv\))/i.test(ua);
  }

  function applyDynamicBars(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-w]').forEach((el) => {
      el.style.width = el.dataset.w;
    });
    rootEl.querySelectorAll('[data-h]').forEach((el) => {
      el.style.height = el.dataset.h;
    });
  }

  function resolveDarkTheme() {
    if (state.settings.dark === true) return true;
    if (state.settings.dark === false) return false;
    return !!(global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function applyTheme() {
    const dark = resolveDarkTheme();
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    $('themeIconSlot').innerHTML = dark ? SVG_SUN : SVG_MOON;
    $('themeTextSlot').textContent = dark ? 'روز' : 'شب';
    const metaTc = $('metaThemeColor');
    if (metaTc) metaTc.setAttribute('content', dark ? '#14191F' : '#14532D');
  }

  function showToast(msg, allowUndo = false) {
    const el = $('toast');
    $('toastMsg').textContent = msg;
    const undoBtn = $('toastUndoBtn');
    undoBtn.classList.toggle('hidden', !(allowUndo && Storage.hasUndo()));
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); }, allowUndo ? 5500 : 3400);
  }

  function updateHeaderDate() {
    const today = getTodayStr();
    $('headerDate').textContent = `${formatHeaderJalali(today)} • نسخه ${toFa(APP_VERSION)}`;
    const footer = $('appVersionFooter');
    if (footer) footer.textContent = `حافظ‌یار قرآن • نسخه ${toFa(APP_VERSION)} آفلاین (PWA) • سازگار با نسخه‌های قبل`;
  }

  // ==================== MODAL STACK MANAGER (LIFO + FOCUS TRAP + BACK) ====================
  function openModal(id) {
    const el = $(id);
    if (!el) return;
    if (modalStack.includes(id)) {
      modalStack = modalStack.filter((x) => x !== id);
    } else {
      try {
        history.pushState({ hafezyarModal: id }, '');
        modalHistoryCount++;
      } catch (e) {}
    }
    modalStack.push(id);
    el.style.zIndex = String(80 + modalStack.length);
    el.classList.add('open');

    const focusable = el.querySelector('input, select, textarea, button:not(.close-x)');
    if (focusable && id === 'quickJumpModal') {
      setTimeout(() => focusable.focus(), 90);
    }
  }

  function closeModal(id, fromPopstate = false) {
    const el = $(id);
    if (el) el.classList.remove('open');
    const wasInStack = modalStack.includes(id);
    modalStack = modalStack.filter((x) => x !== id);
    if (!fromPopstate && wasInStack && modalHistoryCount > 0) {
      modalHistoryCount--;
      try { history.back(); } catch (e) {}
    }
  }

  function replaceTopModal(fromId, toId) {
    const fromEl = $(fromId);
    if (fromEl) fromEl.classList.remove('open');
    modalStack = modalStack.filter((x) => x !== fromId);
    const toEl = $(toId);
    if (!toEl) return;
    modalStack.push(toId);
    toEl.style.zIndex = String(80 + modalStack.length);
    toEl.classList.add('open');
  }

  global.addEventListener('popstate', () => {
    if (modalHistoryCount > 0) modalHistoryCount--;
    if (modalStack.length > 0) {
      const topId = modalStack.pop();
      const el = $(topId);
      if (el) el.classList.remove('open');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (modalStack.length === 0) return;
    const topId = modalStack[modalStack.length - 1];
    const topEl = $(topId);
    if (!topEl) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal(topId);
      return;
    }

    // Focus Trap inside open modal
    if (e.key === 'Tab') {
      const focusables = Array.from(topEl.querySelectorAll('button:not(.hidden), input:not(.hidden), select:not(.hidden), textarea:not(.hidden), [tabindex="0"]'))
        .filter((node) => node.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // ==================== SYSTEM BANNERS ====================
  function renderSystemBanners() {
    const wrap = $('systemBannersContainer');
    let html = '';

    if (pendingSWWorker) {
      html += `
        <div class="banner banner-green">
          <div class="banner-text">
            <strong>نسخه جدید حافظ‌یار آماده است</strong>
            <span>برای دریافت نسخه تازه بدون از دست رفتن اطلاعات، به‌روزرسانی را بزنید.</span>
          </div>
          <div class="banner-btns">
            <button type="button" class="btn btn-primary btn-sm" data-action="apply-sw-update">به‌روزرسانی</button>
          </div>
        </div>`;
    }

    if (isInAppBrowser() && !webViewDismissed) {
      html += `
        <div class="banner banner-blue">
          <div class="banner-text">
            <strong>باز شدن در مرورگر داخلی پیام‌رسان</strong>
            <span>برای ماندگاری دائمی داده‌ها و نصب روی صفحه اصلی، این آدرس را در مرورگر Chrome یا Safari باز کنید.</span>
          </div>
          <div class="banner-btns">
            <button type="button" class="btn btn-outline btn-xs" data-action="dismiss-webview-banner" aria-label="بستن">×</button>
          </div>
        </div>`;
    }

    if (!quarantineDismissed && Storage.getQuarantinedRaw()) {
      html += `
        <div class="banner banner-rose">
          <div class="banner-text">
            <strong>حفظ ایمنی داده‌های قبلی</strong>
            <span>در خواندن حافظه قبلی خطایی رخ داد اما متن خام آن قرنطینه شده است. می‌توانید آن را ذخیره کنید.</span>
          </div>
          <div class="banner-btns">
            <button type="button" class="btn btn-outline btn-xs" data-action="download-quarantine">دانلود</button>
            <button type="button" class="btn btn-outline btn-xs" data-action="dismiss-quarantine" aria-label="بستن">×</button>
          </div>
        </div>`;
    }

    wrap.innerHTML = html;
  }

  // ==================== BACKUP REMINDER ====================
  function isBackupOverdue(activePages) {
    if (activePages === 0) return false;
    const today = getTodayStr();
    if (state.meta.backupDismissedDate === today) return false;
    if (!state.meta.lastBackup) {
      return Object.keys(state.history).length >= 3;
    }
    return daysBetween(state.meta.lastBackup, today) >= 7;
  }

  function updateBackupDot(st) {
    const dot = $('settingsBackupDot');
    if (dot) dot.classList.toggle('show', isBackupOverdue(st.activePages));
  }

  // ==================== NAVIGATION ====================
  function switchTab(tabName) {
    currentTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    $('tab-' + tabName).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      const isAct = b.dataset.tab === tabName;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    });
    renderActiveTab();
    global.scrollTo({ top: 0, behavior: 'instant' });
  }

  function switchSession(sess) {
    currentSession = sess === 'tr' ? 'tr' : 'hifz';
    $('sessBtnHifz').classList.toggle('active', currentSession === 'hifz');
    $('sessBtnHifz').setAttribute('aria-selected', String(currentSession === 'hifz'));
    $('sessBtnTr').classList.toggle('active', currentSession === 'tr');
    $('sessBtnTr').setAttribute('aria-selected', String(currentSession === 'tr'));
    $('session-hifz').classList.toggle('hidden', currentSession !== 'hifz');
    $('session-tr').classList.toggle('hidden', currentSession !== 'tr');
    renderToday();
  }

  function switchSetupMode(mode) {
    currentSetupMode = mode;
    ['surah', 'juz', 'pages'].forEach((m) => {
      $('setup-' + m).classList.toggle('hidden', m !== mode);
    });
    document.querySelectorAll('.subtab').forEach((b) => {
      const act = b.dataset.mode === mode;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    renderSetupActiveSubtab();
  }

  function renderSetupActiveSubtab() {
    if (currentSetupMode === 'surah') renderSurahList();
    else if (currentSetupMode === 'juz') renderJuzGrid('setupJuzGrid', SRS.computeStats(state, getTodayStr()));
    else if (currentSetupMode === 'pages') renderPageGrid();
  }

  function renderActiveTab() {
    const today = getTodayStr();
    const st = SRS.computeStats(state, today);
    updateBackupDot(st);
    renderSystemBanners();
    if (currentTab === 'today') renderToday(st);
    else if (currentTab === 'setup') renderSetupActiveSubtab();
    else if (currentTab === 'stats') renderStats(st);
    else if (currentTab === 'settings') renderSettingsUI(st);
  }

  // ==================== TAB 1: TODAY (HIFZ + INDEPENDENT TRANSLATION) ====================
  function buildHifzCardHTML(uid, today, isFocus = false) {
    const meta = UNIT_META[uid];
    const u = state.units[uid];
    const phase = u.phase || SRS.inferPhase(u.level, u.interval, u.count);
    const daysSince = u.lastReview ? Math.max(0, daysBetween(u.lastReview, today)) : null;
    const overdue = SRS.getOverdueDays(u, today);
    const hints = SRS.previewReviewHints(u, today, state, uid);

    let statusInfo = '';
    if (u.level === 1) {
      statusInfo = SRS.LADDER_STEP_NAMES[u.step] || `پله ${toFa(u.step + 1)}`;
    } else if (u.level === 2) {
      if (phase === 'trial') statusInfo = `تثبیت اولیه (${toFa(u.interval)} روزه)`;
      else if (phase === 'relearn') statusInfo = `ترمیم (${toFa(u.interval)} روزه)`;
      else statusInfo = `دوره ${toFa(u.interval)} روزه`;
    } else {
      statusInfo = `دوره ${toFa(u.interval)} روزه`;
    }

    const recencyInfo = (daysSince === null || (u.count || 0) === 0)
      ? 'اولین نوبت'
      : (daysSince === 0 ? 'مرور امروز' : `${toFa(daysSince)} روز پیش`);

    const overduePill = overdue >= 2
      ? `<span class="pill pill-overdue">${toFa(overdue)} روز تأخیر</span>`
      : '';
    const sharedPill = meta.isShared ? `<span class="pill pill-shared">صفحه مشترک</span>` : '';
    const noteHtml = u.note ? `<div class="pc-note-box">${escapeHtml(u.note)}</div>` : '';
    const trFreshHtml = u.trFresh ? `<div class="pc-tr-fresh">معنای این صفحه تازه مرور شده — این بار با توجه به معنا بخوانید</div>` : '';
    const leechHtml = (SRS.isLeechUnit(u, today) && u.trState === 0)
      ? `<div class="pc-leech-bar">
           <span>این صفحه اخیراً چند بار لغزش داشته؛ افزودن به نشست ترجمه؟</span>
           <button type="button" class="btn btn-tr btn-xs" data-action="toggle-tr-card" data-uid="${uid}">افزودن</button>
         </div>`
      : '';

    const trEnrolled = u.trState > 0;
    const trBtnTitle = trEnrolled ? 'در صف نشست ترجمه (برای لغو بزنید)' : 'علامت‌گذاری ابهام معنا برای نشست ترجمه';
    const trBtnText = trEnrolled ? 'در ترجمه' : 'معنا';

    return `
      <article class="page-card lvl-${u.level}${isFocus ? ' focus-card' : ''}" data-card-uid="${uid}">
        <div class="pc-head">
          <div class="pc-main">
            <div class="pc-page-row">
              <span class="pc-page-num">صفحه ${toFa(meta.page)}</span>
              <span class="pc-surah">سوره ${escapeHtml(meta.surahName)}</span>
              ${sharedPill}
            </div>
            <div class="pc-meta">
              <span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>
              <span>جزء ${toFa(meta.juz)}</span>
              <span>• ${statusInfo}</span>
              <span>• ${recencyInfo}</span>
              ${overduePill}
            </div>
          </div>
          <div class="pc-tools">
            <button type="button" class="pc-tool-btn${trEnrolled ? ' is-enrolled' : ''}" data-action="toggle-tr-card" data-uid="${uid}" title="${trBtnTitle}">
              ${SVG_TR_ICON}
              <span>${trBtnText}</span>
            </button>
            <button type="button" class="pc-tool-btn" data-action="open-unit" data-uid="${uid}">ویرایش</button>
          </div>
        </div>
        ${trFreshHtml}
        ${leechHtml}
        ${noteHtml}
        <div class="action-row">
          <button type="button" class="act-btn act-good" data-action="rate-unit" data-uid="${uid}" data-rating="good">
            <span>روان و عالی</span>
            <small>${hints.good}</small>
          </button>
          <button type="button" class="act-btn act-mid" data-action="rate-unit" data-uid="${uid}" data-rating="mid">
            <span>متوسط</span>
            <small>${hints.mid}</small>
          </button>
          <button type="button" class="act-btn act-weak" data-action="rate-unit" data-uid="${uid}" data-rating="weak">
            <span>لغزش / ترمیم</span>
            <small>${hints.weak}</small>
          </button>
        </div>
      </article>`;
  }

  function buildTranslationCardHTML(uid, isQuickCheck) {
    const meta = UNIT_META[uid];
    const u = state.units[uid];
    const stepTag = isQuickCheck
      ? (u.trState === 3 ? 'تثبیت نهایی (روز ۱۰)' : 'مرور کوتاه تثبیت (روز ۳)')
      : 'مطالعه صفحه از کتاب ترجمه';
    const clearHint = isQuickCheck
      ? (u.trState === 2 && u.level === 3 ? '← تثبیت روز ۱۰' : '← تثبیت کامل و خروج')
      : '← یادآوری ۳ روز بعد';

    return `
      <article class="page-card card-tr" data-tr-card-uid="${uid}">
        <div class="pc-head">
          <div class="pc-main">
            <div class="pc-page-row">
              <span class="pc-page-num">صفحه ${toFa(meta.page)}</span>
              <span class="pc-surah">سوره ${escapeHtml(meta.surahName)}</span>
            </div>
            <div class="pc-meta">
              <span class="pill pill-tr">${stepTag}</span>
              <span>جزء ${toFa(meta.juz)}</span>
              ${u.level > 0 ? `<span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>` : ''}
            </div>
          </div>
          <div class="pc-tools">
            <button type="button" class="pc-tool-btn" data-action="rate-tr" data-uid="${uid}" data-outcome="dismiss" title="خارج کردن از چرخه ترجمه">خروج</button>
          </div>
        </div>
        ${u.note ? `<div class="pc-note-box">${escapeHtml(u.note)}</div>` : ''}
        <div class="action-row-2">
          <button type="button" class="act-btn act-tr-ok" data-action="rate-tr" data-uid="${uid}" data-outcome="clear">
            <span>معنا روشن شد</span>
            <small>${clearHint}</small>
          </button>
          <button type="button" class="act-btn act-mid" data-action="rate-tr" data-uid="${uid}" data-outcome="unclear">
            <span>هنوز مبهم است</span>
            <small>۲ روز بعد</small>
          </button>
        </div>
      </article>`;
  }

  function renderToday(precomputedStats) {
    const today = getTodayStr();
    lastRenderedDate = today;
    const st = precomputedStats || SRS.computeStats(state, today);
    const reviewedToday = new Set(state.history[today] || []);
    const doneCount = reviewedToday.size;

    // Session switch counters
    $('sessHifzCount').textContent = toFa(st.totalDue);
    $('sessTrCount').textContent = toFa(st.trQueue.dueTotal);

    // Backup reminder banner
    const bWrap = $('backupReminderContainer');
    if (isBackupOverdue(st.activePages)) {
      const daysText = state.meta.lastBackup
        ? `${toFa(daysBetween(state.meta.lastBackup, today))} روز از آخرین پشتیبان‌گیری گذشته است.`
        : 'برای حفظ سوابق، یک کپی متن پشتیبان در گوگل درایو ذخیره کنید.';
      bWrap.innerHTML = `
        <div class="banner banner-amber">
          <div class="banner-text">
            <strong>یادآور پشتیبان هفتگی</strong>
            <span>${daysText}</span>
          </div>
          <div class="banner-btns">
            <button type="button" class="btn btn-primary btn-sm" data-action="copy-backup">کپی</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="dismiss-backup-banner" aria-label="بستن">×</button>
          </div>
        </div>`;
    } else {
      bWrap.innerHTML = '';
    }

    if (currentSession === 'tr') {
      renderTranslationSession(st, today);
      return;
    }

    // ---- HIFZ SESSION ----
    const totalForDay = doneCount + st.totalDue;
    $('todayProgressText').textContent = totalForDay > 0
      ? `${toFa(doneCount)} از ${toFa(totalForDay)} مورد`
      : '۰ مورد';

    let pct = 0;
    if (st.totalActiveUnits > 0 && st.totalDue === 0) pct = 100;
    else if (totalForDay > 0) pct = Math.min(100, Math.round((doneCount / totalForDay) * 100));
    $('todayProgressBar').style.width = pct + '%';
    $('todayProgressWrap').setAttribute('aria-valuenow', String(pct));
    $('activeCountBadge').textContent = `${toFa(st.activePages)} صفحه در چرخه`;

    if (st.totalActiveUnits === 0) {
      $('todaySubNote').textContent = 'هنوز صفحه‌ای به چرخه مرور اضافه نشده است';
    } else if (st.totalDue === 0) {
      $('todaySubNote').textContent = doneCount > 0
        ? 'همه نوبت‌دارهای امروز کامل شد؛ خداقوت!'
        : 'امروز نوبت مروری ندارید؛ خیالتان راحت باشد';
    } else {
      $('todaySubNote').textContent = `${toFa(st.totalDue)} مورد نوبت‌دار برای امروز باقی مانده است`;
    }

    // Optional gentle Backlog Smoothing banner (only if heavily overdue, e.g. after travel)
    const backlogWrap = $('backlogBannerContainer');
    const backlogThreshold = Math.max(12, Math.round(st.steadyDailyAvg * 2.5));
    if (st.overdueSmoothable >= backlogThreshold) {
      backlogWrap.innerHTML = `
        <div class="banner banner-blue">
          <div class="banner-text">
            <strong>تجمع ${toFa(st.overdueSmoothable)} مرور عقب‌افتاده</strong>
            <span>می‌توانید عقب‌ماندگی مرور فعال و ملکه را آرام در چند روز آینده پخش کنید (بازحفظ دست نمی‌خورد).</span>
          </div>
          <div class="banner-btns">
            <button type="button" class="btn btn-primary btn-sm" data-action="smooth-backlog">پخش آرام</button>
          </div>
        </div>`;
    } else {
      backlogWrap.innerHTML = '';
    }

    // Done today details
    const doneBox = $('doneTodayBox');
    if (doneCount > 0) {
      doneBox.classList.remove('hidden');
      $('doneTodaySummary').textContent = `مرورهای ثبت‌شده امروز (${toFa(doneCount)} مورد)`;
      const sortedDone = Array.from(reviewedToday)
        .filter((id) => UNIT_META[id])
        .sort((a, b) => UNIT_META[a].order - UNIT_META[b].order);
      $('doneTodayList').innerHTML = sortedDone
        .map((uid) => `<button type="button" class="done-tag" data-action="open-unit" data-uid="${uid}">ص ${toFa(UNIT_META[uid].page)} (${escapeHtml(UNIT_META[uid].surahName)})</button>`)
        .join('');
    } else {
      doneBox.classList.add('hidden');
    }

    const container = $('todayQueueContainer');
    const toolbar = $('queueToolbar');
    const filterGroup = $('levelFilterGroup');

    if (st.totalActiveUnits === 0) {
      toolbar.classList.add('hidden');
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-ico-wrap">${SVG_BOOK_OPEN}</div>
          <h3>آماده شروع سبک و منظم هستید؟</h3>
          <p>در حافظ‌یار قرآن، صفحات بر اساس مصحف ۶۰۴ صفحه‌ای ثبت می‌شوند و هر روز فقط نوبت‌دارهای واقعی همان روز به ترتیب صفحات قرآن نمایش داده می‌شوند.</p>
          <button type="button" class="btn btn-primary" data-action="switch-tab" data-tab="setup">ورود به چیدمان سطوح</button>
        </div>`;
      return;
    }

    // Show level filter chips ONLY when 2 or more levels have due items today (zero clutter!)
    const nonZeroLevels = [st.due1 > 0, st.due2 > 0, st.due3 > 0].filter(Boolean).length;
    if (nonZeroLevels <= 1 && queueFilter !== 'all') {
      queueFilter = 'all';
    }
    toolbar.classList.toggle('hidden', st.totalDue === 0);
    filterGroup.classList.toggle('hidden', nonZeroLevels <= 1);

    $('fltBtnAll').textContent = `همه (${toFa(st.totalDue)})`;
    $('fltBtn1').textContent = `بازحفظ (${toFa(st.due1)})`;
    $('fltBtn2').textContent = `فعال (${toFa(st.due2)})`;
    $('fltBtn3').textContent = `ملکه (${toFa(st.due3)})`;
    $('fltBtn1').classList.toggle('hidden', st.due1 === 0);
    $('fltBtn2').classList.toggle('hidden', st.due2 === 0);
    $('fltBtn3').classList.toggle('hidden', st.due3 === 0);
    document.querySelectorAll('[data-action="set-filter"]').forEach((b) => {
      b.classList.toggle('active', b.dataset.filter === queueFilter);
    });

    const focusMode = !!state.settings.focusMode;
    $('viewListBtn').classList.toggle('active', !focusMode);
    $('viewFocusBtn').classList.toggle('active', focusMode);

    // Collect strictly due items in Mushaf order within fixed 3-tier priority: 1 -> 2 -> 3
    const dueByLevel = { 1: [], 2: [], 3: [] };
    for (const uid of UNITS) {
      const u = state.units[uid];
      if (!SRS.isUnitDueToday(u, today)) continue;
      if (queueFilter !== 'all' && String(u.level) !== queueFilter) continue;
      dueByLevel[u.level].push(uid);
    }

    const flatQueue = [...dueByLevel[1], ...dueByLevel[2], ...dueByLevel[3]];
    if (flatQueue.length === 0) {
      const nextInfo = SRS.findNearestNextDueDays(queueFilter, state, today);
      const title = doneCount > 0 ? 'مرورهای نوبت‌دار امروز کامل شد؛ خداقوت!' : 'امروز نوبت مروری ندارید';
      const desc = 'هیچ صفحه نوبت‌داری برای امروز باقی نمانده است.';
      const nextChip = nextInfo.minDays !== null
        ? `<div class="next-due-chip">نزدیک‌ترین نوبت بعدی: ${formatDueCountdown(nextInfo.minDays)}</div>`
        : '';
      container.innerHTML = `
        <div class="card empty-state">
          <div class="empty-ico-wrap">${SVG_CHECK_CIRCLE}</div>
          <h3>${title}</h3>
          <p>${desc}</p>
          ${nextChip}
        </div>`;
      return;
    }

    if (focusMode) {
      const firstUid = flatQueue[0];
      const u = state.units[firstUid];
      container.innerHTML = `
        <div class="focus-wrap">
          <div class="focus-counter">کارت ۱ از ${toFa(flatQueue.length)} مورد باقی‌مانده • بخش ${LVL_NAMES[u.level]}</div>
          ${buildHifzCardHTML(firstUid, today, true)}
        </div>`;
      return;
    }

    const sectionDefs = [
      { lvl: 1, title: 'بازحفظ (نردبان ۵ پله‌ای)', dot: 'd1' },
      { lvl: 2, title: 'مرور فعال (تثبیت میان‌مدت)', dot: 'd2' },
      { lvl: 3, title: 'ملکه (نگهداری بلندمدت)', dot: 'd3' }
    ];

    let html = '';
    for (const sec of sectionDefs) {
      const items = dueByLevel[sec.lvl];
      if (items.length === 0) continue;
      const limit = sectionLimits[sec.lvl] || SECTION_PAGE_SIZE;
      const visible = items.slice(0, limit);
      const remaining = items.length - visible.length;

      html += `
        <div class="sec-header">
          <span class="sec-title"><span class="sec-dot ${sec.dot}"></span>${sec.title}</span>
          <span class="sec-badge">${toFa(items.length)} مورد</span>
        </div>`;
      html += visible.map((uid) => buildHifzCardHTML(uid, today, false)).join('');

      if (remaining > 0) {
        html += `<button type="button" class="btn btn-outline btn-block btn-sm" data-action="show-more-sec" data-level="${sec.lvl}">نمایش ادامه این بخش (${toFa(remaining)} مورد دیگر)</button>`;
      }
    }
    container.innerHTML = html;
  }

  function renderTranslationSession(st, today) {
    const tq = st.trQueue;
    const totalShown = tq.dueTotal;
    const doneNew = tq.studiedTodayCount;

    $('trEnrolledBadge').textContent = `${toFa(tq.totalEnrolled)} صفحه در چرخه ترجمه`;

    if (tq.dailyCap === 0) {
      $('trProgressText').textContent = 'خاموش';
      $('trProgressBar').style.width = '0%';
      $('trSubNote').textContent = 'نشست ترجمه در تنظیمات خاموش شده است';
      $('trQueueContainer').innerHTML = `
        <div class="card empty-state">
          <div class="empty-ico-wrap empty-ico-tr">${SVG_BOOK_OPEN}</div>
          <h3>نشست ترجمه خاموش است</h3>
          <p>هر زمان مایل بودید، می‌توانید از تب تنظیمات سهمیه روزانه نشست ترجمه را روی ۱ تا ۳ صفحه فعال کنید.</p>
          <button type="button" class="btn btn-tr" data-action="switch-tab" data-tab="settings">رفتن به تنظیمات</button>
        </div>`;
      return;
    }

    const totalForDay = doneNew + totalShown;
    const pct = totalForDay > 0 ? Math.min(100, Math.round((doneNew / totalForDay) * 100)) : (tq.totalEnrolled > 0 ? 100 : 0);
    $('trProgressText').textContent = `${toFa(totalShown)} مورد آماده امروز`;
    $('trProgressBar').style.width = pct + '%';
    $('trProgressWrap').setAttribute('aria-valuenow', String(pct));
    $('trSubNote').textContent = totalShown > 0
      ? `سقف صفحه جدید امروز: ${toFa(tq.dailyCap)} صفحه • مرورهای کوتاه تثبیت بدون محدودیت`
      : (tq.totalEnrolled > 0 ? 'تکلیف امروز نشست ترجمه کامل شد' : 'تمام صفحات روی حالت «معنا روشن» هستند');

    const wrap = $('trQueueContainer');
    if (totalShown === 0) {
      const msg = tq.totalEnrolled === 0
        ? 'هیچ صفحه‌ای در صف ترجمه نیست. هر صفحه‌ای که ابهام معنایی داشت، از روی کارت تلاوت یا جدول صفحات با یک لمس به اینجا اضافه کنید.'
        : (tq.waitingCount > 0
            ? `سهمیه امروز کامل شد؛ ${toFa(tq.waitingCount)} صفحه دیگر در صف روزهای آینده آماده هستند.`
            : 'تمام صفحات این صف در نوبت تثبیت روزهای آینده قرار دارند.');
      wrap.innerHTML = `
        <div class="card empty-state">
          <div class="empty-ico-wrap empty-ico-tr">${SVG_CHECK_CIRCLE}</div>
          <h3>${tq.totalEnrolled === 0 ? 'صف نشست ترجمه خالی است' : 'نشست ترجمه امروز تمام شد؛ خداقوت!'}</h3>
          <p>${msg}</p>
        </div>`;
      return;
    }

    let html = '';
    if (tq.reviewItems.length > 0) {
      html += `
        <div class="sec-header">
          <span class="sec-title"><span class="sec-dot dtr"></span>تثبیت سریع معنا (۱ تا ۲ دقیقه)</span>
          <span class="sec-badge">${toFa(tq.reviewItems.length)} مورد</span>
        </div>`;
      html += tq.reviewItems.map((uid) => buildTranslationCardHTML(uid, true)).join('');
    }
    if (tq.newItems.length > 0) {
      html += `
        <div class="sec-header">
          <span class="sec-title"><span class="sec-dot dtr"></span>صفحه جدید برای مطالعه از کتاب ترجمه</span>
          <span class="sec-badge">${toFa(tq.newItems.length)} مورد</span>
        </div>`;
      html += tq.newItems.map((uid) => buildTranslationCardHTML(uid, false)).join('');
    }
    wrap.innerHTML = html;
  }

  // ==================== SYNCHRONOUS REVIEW RECORDING (ZERO RACE CONDITION) ====================
  function handleRateUnit(uid, rating, triggerBtn) {
    if (!UNIT_META[uid]) return;
    const today = getTodayStr();
    // 1. Commit synchronously BEFORE visual animation (prevents race condition on tab switch / close)
    Storage.pushUndoSnapshot(state);
    triggerHaptic(rating === 'good' ? 12 : 18);
    const msg = SRS.applyReview(state, uid, rating, today);
    Storage.saveState(state);
    showToast(msg, true);

    // 2. Smooth targeted card exit, then minimal UI sync
    const cardEl = triggerBtn ? triggerBtn.closest('.page-card') : null;
    if (cardEl && !state.settings.focusMode) {
      cardEl.classList.add('is-leaving');
      setTimeout(() => {
        if (currentTab === 'today') renderToday();
      }, 150);
    } else {
      renderToday();
    }
  }

  function handleRateTranslation(uid, outcome, triggerBtn) {
    if (!UNIT_META[uid]) return;
    const today = getTodayStr();
    Storage.pushUndoSnapshot(state);
    triggerHaptic(12);
    const msg = SRS.applyTranslationReview(state, uid, outcome, today);
    Storage.saveState(state);
    showToast(msg, true);

    const cardEl = triggerBtn ? triggerBtn.closest('.page-card') : null;
    if (cardEl) {
      cardEl.classList.add('is-leaving');
      setTimeout(() => {
        if (currentTab === 'today') renderToday();
      }, 150);
    } else {
      renderToday();
    }
  }

  function handleToggleTrOnCard(uid) {
    if (!UNIT_META[uid]) return;
    const today = getTodayStr();
    const u = state.units[uid];
    const enroll = u.trState === 0;
    Storage.pushUndoSnapshot(state);
    SRS.setTranslationEnrollment(state, uid, enroll, today);
    Storage.saveState(state);
    triggerHaptic(10);
    const meta = UNIT_META[uid];
    showToast(
      enroll
        ? `ص ${toFa(meta.page)} (${meta.surahName}) به نشست ترجمه اضافه شد`
        : `ص ${toFa(meta.page)} (${meta.surahName}) از نشست ترجمه خارج شد`,
      true
    );
    renderActiveTab();
  }

  // ==================== TAB 2: SETUP ====================
  function handleDirectPageJump() {
    const raw = toEnDigits($('directPageInput').value).trim();
    const p = parseInt(raw, 10);
    if (isNaN(p) || p < 1 || p > 604) {
      showToast('لطفاً شماره صفحه معتبر بین ۱ تا ۶۰۴ وارد کنید.', false);
      return;
    }
    $('directPageInput').value = '';
    openPageOrShared(p);
  }

  function renderSurahList() {
    const q = normalizeArFa($('surahSearch').value);
    const filtered = SURAHS.filter((s) => !q || s.normName.includes(q) || String(s.id) === q);

    const html = filtered.map((s) => {
      const uids = SURAH_UNITS[s.id];
      const counts = [0, 0, 0, 0];
      for (const uid of uids) counts[state.units[uid].level]++;
      const uniformLvl = counts.findIndex((c) => c === uids.length);
      const rangeTxt = s.start === s.end
        ? `ص ${toFa(s.start)}`
        : `ص ${toFa(s.start)} تا ${toFa(s.end)} (${toFa(s.end - s.start + 1)} ص)`;

      return `
        <div class="surah-item">
          <div class="surah-top">
            <span class="surah-name">${toFa(s.id)}. سوره ${escapeHtml(s.name)}</span>
            <span class="surah-range">${rangeTxt}</span>
          </div>
          <div class="surah-actions">
            <button type="button" class="mini-lvl m3${uniformLvl === 3 ? ' is-active' : ''}" data-action="assign-surah" data-surah="${s.id}" data-level="3">ملکه</button>
            <button type="button" class="mini-lvl m2${uniformLvl === 2 ? ' is-active' : ''}" data-action="assign-surah" data-surah="${s.id}" data-level="2">فعال</button>
            <button type="button" class="mini-lvl m1${uniformLvl === 1 ? ' is-active' : ''}" data-action="assign-surah" data-surah="${s.id}" data-level="1">بازحفظ</button>
            <button type="button" class="mini-lvl m0${uniformLvl === 0 ? ' is-active' : ''}" data-action="assign-surah" data-surah="${s.id}" data-level="0">خارج</button>
          </div>
        </div>`;
    }).join('');

    $('surahListContainer').innerHTML = html || '<div class="muted-center">سوره‌ای با این نام پیدا نشد.</div>';
  }

  function renderJuzGrid(targetId, st) {
    const el = $(targetId);
    if (!el) return;
    const html = st.juzStats.map((js) => {
      const isDone = js.remainingPages === 0;
      const isNear = !isDone && js.completedPages > 0 && js.remainingPages <= 5;
      const statusText = isDone
        ? 'تکمیل ✓'
        : (js.completedPages === 0 ? `${toFa(js.totalPages)} صفحه` : `${toFa(js.remainingPages)} صفحه مانده`);
      const statusCls = isDone ? 'done' : (isNear ? 'near' : '');
      const w3 = ((js.c3Pages / js.totalPages) * 100).toFixed(1) + '%';
      const w2 = ((js.c2Pages / js.totalPages) * 100).toFixed(1) + '%';
      const w1 = ((js.c1Pages / js.totalPages) * 100).toFixed(1) + '%';

      return `
        <button type="button" class="juz-card${isDone ? ' is-complete' : ''}" data-action="open-juz" data-juz="${js.juz}">
          <div class="juz-head">
            <span class="juz-title">جزء ${toFa(js.juz)}</span>
            <span class="juz-status ${statusCls}">${statusText}</span>
          </div>
          <div class="juz-pages">ص ${toFa(js.sp)}–${toFa(js.ep)} (${toFa(js.completedPages)} از ${toFa(js.totalPages)})</div>
          <div class="stacked-bar">
            <div class="sb-3" data-w="${w3}"></div>
            <div class="sb-2" data-w="${w2}"></div>
            <div class="sb-1" data-w="${w1}"></div>
          </div>
        </button>`;
    }).join('');
    el.innerHTML = html;
    applyDynamicBars(el);
  }

  function populateJuzFilter() {
    const sel = $('gridJuzFilter');
    let html = '<option value="30">جزء ۳۰ (ص ۵۸۲ تا ۶۰۴)</option>';
    for (let j = 1; j <= 29; j++) {
      const [sp, ep] = getJuzRange(j);
      html += `<option value="${j}">جزء ${toFa(j)} (ص ${toFa(sp)} تا ${toFa(ep)})</option>`;
    }
    html += '<option value="all">نمایش کل ۶۰۴ صفحه</option>';
    sel.innerHTML = html;
    sel.value = '1';
  }

  function setPageGridMode(mode) {
    pageGridMode = mode === 'tr' ? 'tr' : 'hifz';
    $('gridModeHifzBtn').className = pageGridMode === 'hifz' ? 'btn btn-sm btn-soft' : 'btn btn-sm btn-outline';
    $('gridModeTrBtn').className = pageGridMode === 'tr' ? 'btn btn-sm btn-tr' : 'btn btn-sm btn-outline';
    renderPageGrid();
  }

  function renderPageGrid() {
    const jVal = $('gridJuzFilter').value;
    const lVal = $('gridLvlFilter').value;
    let sp = 1, ep = 604;
    if (jVal !== 'all') [sp, ep] = getJuzRange(Number(jVal));

    let html = '';
    for (let p = sp; p <= ep; p++) {
      const uids = PAGE_UNITS[p];
      const levels = uids.map((id) => state.units[id].level);
      const hasTr = uids.some((id) => state.units[id].trState > 0);
      if (lVal === 'tr' && !hasTr) continue;
      if (lVal !== 'all' && lVal !== 'tr' && !levels.includes(Number(lVal))) continue;

      const uniqueLvls = Array.from(new Set(levels));
      const cls = uniqueLvls.length === 1 ? `c${uniqueLvls[0]}` : 'cmixed';
      const hasNote = uids.some((id) => !!state.units[id].note);
      const dotNote = hasNote ? '<span class="note-dot"></span>' : '';
      const dotTr = hasTr ? '<span class="tr-dot"></span>' : '';
      const surahLabel = uids.length > 1
        ? `${escapeHtml(UNIT_META[uids[0]].surahName)} +${toFa(uids.length - 1)}`
        : escapeHtml(UNIT_META[uids[0]].surahName);
      const sharedDots = uids.length > 1
        ? `<div class="pg-dots">${levels.map((l) => `<span class="pg-dot d${l}"></span>`).join('')}</div>`
        : '';

      html += `
        <button type="button" class="pg-cell ${cls}${hasTr && pageGridMode === 'tr' ? ' tr-marked' : ''}" data-action="click-grid-page" data-page="${p}">
          ${dotNote}${dotTr}
          <span class="pn">${toFa(p)}</span>
          <span class="ps">${surahLabel}</span>
          ${sharedDots}
        </button>`;
    }
    $('pageGridContainer').innerHTML = html || '<div class="muted-center">صفحه‌ای با این فیلتر یافت نشد.</div>';
  }

  function openPageOrShared(p) {
    const uids = PAGE_UNITS[p];
    if (!uids || uids.length === 0) return;
    if (uids.length === 1) openUnitModal(uids[0]);
    else openSharedPageModal(p);
  }

  function handleGridPageClick(p) {
    const uids = PAGE_UNITS[p];
    if (!uids || uids.length === 0) return;
    if (pageGridMode === 'tr') {
      const today = getTodayStr();
      const anyEnrolled = uids.some((uid) => state.units[uid].trState > 0);
      Storage.pushUndoSnapshot(state);
      for (const uid of uids) SRS.setTranslationEnrollment(state, uid, !anyEnrolled, today);
      Storage.saveState(state);
      triggerHaptic(10);
      renderPageGrid();
      showToast(
        !anyEnrolled
          ? `صفحه ${toFa(p)} به صف نشست ترجمه اضافه شد`
          : `صفحه ${toFa(p)} از صف نشست ترجمه خارج شد`,
        true
      );
      return;
    }
    openPageOrShared(p);
  }

  function openSharedPageModal(p) {
    const uids = PAGE_UNITS[p];
    $('spmTitle').textContent = `صفحه ${toFa(p)} (مشترک بین ${toFa(uids.length)} سوره)`;
    $('spmList').innerHTML = uids.map((uid) => {
      const meta = UNIT_META[uid];
      const u = state.units[uid];
      const extras = [];
      if (u.trState > 0) extras.push('در صف ترجمه');
      if (u.note) extras.push(escapeHtml(u.note));
      return `
        <button type="button" class="shared-unit-row" data-action="open-unit-from-shared" data-uid="${uid}">
          <div>
            <div class="surah-name">سوره ${escapeHtml(meta.surahName)}</div>
            <div class="surah-range">${extras.length > 0 ? extras.join(' • ') : 'برای تغییر سطح یا یادداشت لمس کنید'}</div>
          </div>
          <span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>
        </button>`;
    }).join('');
    openModal('sharedPageModal');
  }

  function openUnitModal(uid, replaceFromId = null) {
    editingUid = uid;
    const meta = UNIT_META[uid];
    const u = state.units[uid];
    editingOldLevel = u.level;
    const today = getTodayStr();
    const nextDays = SRS.getDaysUntilNextDue(u, today);
    const lastTxt = (u.lastReview && (u.count || 0) > 0) ? formatJalali(u.lastReview) : 'ثبت نشده';
    const nextTxt = u.level > 0 ? ` • نوبت بعدی: ${formatDueCountdown(nextDays)}` : '';

    $('umTitle').textContent = `صفحه ${toFa(meta.page)} — سوره ${meta.surahName}`;
    $('umSub').textContent = `جزء ${toFa(meta.juz)}${meta.isShared ? ' • صفحه مشترک' : ''} • آخرین مرور: ${lastTxt} • کل مرورها: ${toFa(u.count || 0)} بار${nextTxt}`;
    $('umNote').value = u.note || '';
    $('umLadderStep').value = String(u.step || 0);
    $('umInterval').value = String(u.interval || SRS.ACTIVE_CYCLE);
    $('umReadySelect').value = 'keep';
    $('umTrEnroll').checked = u.trState > 0;
    setModalLevel(u.level, false);

    if (replaceFromId) replaceTopModal(replaceFromId, 'unitModal');
    else openModal('unitModal');
  }

  function setModalLevel(lvl, adjustDefault = true) {
    modalSelectedLevel = lvl;
    [0, 1, 2, 3].forEach((i) => {
      $('umBtn' + i).classList.toggle('is-selected', i === lvl);
    });
    $('umLadderRow').classList.toggle('hidden', lvl !== 1);
    $('umIntervalRow').classList.toggle('hidden', !(lvl === 2 || lvl === 3));
    $('umReadyRow').classList.toggle('hidden', lvl === 0);

    if (adjustDefault && editingUid) {
      const u = state.units[editingUid];
      if (lvl === editingOldLevel) {
        if (lvl === 1) $('umLadderStep').value = String(u.step || 0);
        if (lvl === 2 || lvl === 3) $('umInterval').value = String(u.interval || SRS.ACTIVE_CYCLE);
      } else {
        if (lvl === 1) $('umLadderStep').value = '1';
        if (lvl === 2) $('umInterval').value = String(SRS.ACTIVE_TRIAL_DAYS);
        if (lvl === 3) $('umInterval').value = String(SRS.MASTER_CYCLE);
      }
    }
  }

  function saveUnitModal() {
    if (!editingUid) return;
    Storage.pushUndoSnapshot(state);
    triggerHaptic(10);
    const today = getTodayStr();
    const u = state.units[editingUid];
    const oldLvl = u.level;
    const oldStep = u.step;
    const readyMode = $('umReadySelect').value;

    u.level = modalSelectedLevel;
    u.note = $('umNote').value.trim().slice(0, 600);
    u.updatedAt = today;

    // Opt-in translation switch
    SRS.setTranslationEnrollment(state, editingUid, $('umTrEnroll').checked, today);

    if (u.level === 1) {
      const selectedStep = Number($('umLadderStep').value) || 0;
      u.step = selectedStep;
      u.phase = 'ladder';
      if (readyMode === 'now') {
        u.interval = SRS.LADDER_GAPS[u.step];
        u.nextDue = today; // Honest: does NOT delete history[today]!
      } else if (readyMode === 'today' || oldLvl !== 1) {
        u.interval = Math.max(1, SRS.LADDER_GAPS[u.step]);
        u.nextDue = shiftDateStr(today, u.interval);
      } else if (selectedStep !== oldStep) {
        u.interval = SRS.LADDER_GAPS[u.step];
        u.nextDue = shiftDateStr(today, Math.max(1, u.interval));
      }
    } else if (u.level === 2 || u.level === 3) {
      u.step = 0;
      const defaultIv = u.level === 2 ? SRS.ACTIVE_TRIAL_DAYS : SRS.MASTER_CYCLE;
      const iv = parseInt(toEnDigits($('umInterval').value), 10);
      u.interval = Math.max(1, Math.min(90, isNaN(iv) ? defaultIv : iv));
      if (u.level === 3) {
        u.phase = 'master';
      } else if (oldLvl !== 2) {
        u.phase = u.interval < SRS.ACTIVE_CYCLE ? 'trial' : 'active';
      } else if (u.phase === 'none' || u.phase === 'ladder' || u.phase === 'master') {
        u.phase = u.interval < SRS.ACTIVE_CYCLE ? 'trial' : 'active';
      }

      if (readyMode === 'now') {
        u.nextDue = today;
      } else if (readyMode === 'today' || oldLvl !== u.level) {
        u.nextDue = shiftDateStr(today, u.interval);
      }
    } else {
      u.phase = 'none';
      u.step = 0;
      u.nextDue = null;
    }

    Storage.saveState(state);
    closeModal('unitModal');
    renderActiveTab();
    const meta = UNIT_META[editingUid];
    const nextDays = SRS.getDaysUntilNextDue(u, today);
    const dueMsg = u.level > 0 ? ` • نوبت بعدی: ${formatDueCountdown(nextDays)}` : '';
    showToast(`تغییرات ص ${toFa(meta.page)} (${meta.surahName}) ذخیره شد${dueMsg}`, true);
  }

  function openJuzModal(j) {
    activeJuzModal = j;
    const st = SRS.computeStats(state, getTodayStr());
    const js = st.juzStats[j - 1];
    $('jmTitle').textContent = `مدیریت جزء ${toFa(j)}`;
    const remTxt = js.remainingPages === 0
      ? 'تمام صفحات این جزء در چرخه مرور هستند.'
      : `${toFa(js.completedPages)} از ${toFa(js.totalPages)} صفحه در چرخه • ${toFa(js.remainingPages)} صفحه تا تکمیل باقی مانده است.`;
    $('jmInfo').textContent = `صفحات ${toFa(js.sp)} تا ${toFa(js.ep)} — ${remTxt}`;
    $('jmRemainingBtn').classList.toggle('hidden', js.remainingPages === 0);
    openModal('juzModal');
  }

  function openJuzInGrid(juzNum, onlyRemaining) {
    if (modalStack.includes('juzModal')) closeModal('juzModal');
    switchTab('setup');
    switchSetupMode('pages');
    setPageGridMode('hifz');
    $('gridJuzFilter').value = String(juzNum);
    $('gridLvlFilter').value = onlyRemaining ? '0' : 'all';
    renderPageGrid();
  }

  function runBulkAssignment(unitIds, lvl, labelText) {
    if (!unitIds || unitIds.length === 0) return;
    Storage.pushUndoSnapshot(state);
    triggerHaptic(10);
    const res = SRS.assignUnitsBulk(state, unitIds, lvl, getTodayStr());
    Storage.saveState(state);
    renderActiveTab();
    const notePart = res.dueNote ? ` • ${res.dueNote}` : '';
    showToast(`${labelText} ← ${LVL_NAMES[lvl]}${notePart}`, true);
  }

  function handleApplyRange(lvl) {
    let s = parseInt(toEnDigits($('rangeStart').value), 10);
    let e = parseInt(toEnDigits($('rangeEnd').value), 10);
    if (isNaN(s) && isNaN(e)) {
      showToast('لطفاً شماره صفحه شروع و پایان را وارد کنید.', false);
      return;
    }
    if (isNaN(e)) e = s;
    if (isNaN(s)) s = e;
    s = Math.max(1, Math.min(604, s));
    e = Math.max(1, Math.min(604, e));
    if (s > e) [s, e] = [e, s];
    const uids = [];
    for (let p = s; p <= e; p++) {
      for (const uid of PAGE_UNITS[p]) uids.push(uid);
    }
    runBulkAssignment(uids, lvl, s === e ? `صفحه ${toFa(s)}` : `صفحات ${toFa(s)} تا ${toFa(e)}`);
  }

  // ==================== TAB 3: REAL PAGE & SURAH STATS ====================
  function renderStats(precomputedStats) {
    const today = getTodayStr();
    const st = precomputedStats || SRS.computeStats(state, today);

    $('stActivePages').innerHTML = `${toFa(st.activePages)} <small>از ۶۰۴</small>`;
    $('stCompleteSurahs').innerHTML = `${toFa(st.completeSurahs)} <small>از ۱۱۴</small>`;
    $('stLvl3Pages').textContent = toFa(st.lvl3Pages);
    $('stLvl2Pages').textContent = toFa(st.lvl2Pages);
    $('stLvl1Pages').textContent = toFa(st.lvl1Pages);

    // Almost-complete Juz motivation card
    const nearCard = $('nearCompleteCard');
    if (st.nearCompleteJuzs.length > 0) {
      nearCard.classList.remove('hidden');
      $('nearCompleteList').innerHTML = st.nearCompleteJuzs.map((js) => `
        <button type="button" class="near-item" data-action="jump-juz-remaining" data-juz="${js.juz}">
          <div>
            <div class="near-title">جزء ${toFa(js.juz)}: فقط ${toFa(js.remainingPages)} صفحه تا تکمیل</div>
            <div class="near-sub">${toFa(js.completedPages)} از ${toFa(js.totalPages)} صفحه در چرخه (ص ${toFa(js.sp)}–${toFa(js.ep)})</div>
          </div>
          <span class="near-cta">مشاهده ${toFa(js.remainingPages)} ص</span>
        </button>`).join('');
    } else {
      nearCard.classList.add('hidden');
    }

    // 7-day trend chart with proper Persian weekday labels
    const days = [];
    let maxDay = 1;
    for (let i = 6; i >= 0; i--) {
      const ds = shiftDateStr(today, -i);
      const cnt = (state.history[ds] || []).length;
      if (cnt > maxDay) maxDay = cnt;
      days.push({ label: i === 0 ? 'امروز' : formatShortWeekday(ds), cnt });
    }
    let activeDays30 = 0;
    for (let i = 0; i < 30; i++) {
      const ds = shiftDateStr(today, -i);
      if ((state.history[ds] || []).length > 0) activeDays30++;
    }
    $('stActivitySummary').textContent = `${toFa(activeDays30)} روز فعال ماه • میانگین ${toFa(st.steadyDailyAvg)} ص/روز`;

    const chartEl = $('weekChart');
    chartEl.innerHTML = days.map((d) => {
      const h = d.cnt === 0 ? 4 : Math.max(8, Math.round((d.cnt / maxDay) * 76));
      return `
        <div class="wc-col">
          <span class="wc-num">${toFa(d.cnt)}</span>
          <div class="wc-bar${d.cnt === 0 ? ' is-empty' : ''}" data-h="${h}px"></div>
          <span class="wc-day">${d.label}</span>
        </div>`;
    }).join('');
    applyDynamicBars(chartEl);

    // Notes directory
    const notedUids = UNITS.filter((uid) => state.units[uid].note && state.units[uid].note.trim().length > 0);
    const notesCard = $('notesDirectoryCard');
    if (notedUids.length > 0) {
      notesCard.classList.remove('hidden');
      $('notesDirectorySummary').textContent = `یادداشت‌های دستی ثبت‌شده (${toFa(notedUids.length)} مورد)`;
      $('notesDirectoryList').innerHTML = notedUids.map((uid) => {
        const meta = UNIT_META[uid];
        const u = state.units[uid];
        return `
          <button type="button" class="note-list-item" data-action="open-unit" data-uid="${uid}">
            <div class="note-list-head">
              <span>ص ${toFa(meta.page)} — سوره ${escapeHtml(meta.surahName)}</span>
              <span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>
            </div>
            <div class="note-list-body">${escapeHtml(u.note)}</div>
          </button>`;
      }).join('');
    } else {
      notesCard.classList.add('hidden');
    }

    renderJuzGrid('statsJuzGrid', st);
  }

  // ==================== TAB 4: SETTINGS, BACKUP & HEALTH ====================
  async function renderSettingsUI(precomputedStats) {
    const st = precomputedStats || SRS.computeStats(state, getTodayStr());

    // Translation daily new cap segmented buttons
    const cap = state.settings.trDailyNew === undefined ? 1 : state.settings.trDailyNew;
    document.querySelectorAll('[data-action="set-tr-cap"]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.cap) === cap);
    });

    // Hide Haptic toggle on platforms that don't support navigator.vibrate (e.g. iOS)
    const hasVibrate = typeof navigator.vibrate === 'function';
    $('hapticSettingRow').classList.toggle('hidden', !hasVibrate);
    $('setHaptic').checked = !!state.settings.haptic;

    // Show Web Share backup button if supported with files
    const shareBtn = $('shareBackupBtn');
    let canFileShare = false;
    try {
      if (navigator.canShare && typeof File === 'function') {
        canFileShare = navigator.canShare({ files: [new File(['{}'], 'test.json', { type: 'application/json' })] });
      }
    } catch (e) {}
    shareBtn.classList.toggle('hidden', !canFileShare);

    const lastBk = state.meta.lastBackup ? formatJalali(state.meta.lastBackup) : 'ثبت نشده';
    const health = await Storage.getStorageHealth(state);

    $('backupStatusGrid').innerHTML = `
      <div class="sys-info-item"><span>آخرین پشتیبان</span><strong>${lastBk}</strong></div>
      <div class="sys-info-item"><span>حجم واقعی داده</span><strong>${toFa(health.sizeKb)} کیلوبایت • ${toFa(st.activePages)} صفحه</strong></div>`;

    const persistTxt = health.persisted === true ? 'حافظه ماندگار فعال' : (health.persisted === false ? 'معمولی' : '—');
    $('healthStatusGrid').innerHTML = `
      <div class="sys-info-item"><span>موتور ذخیره</span><strong>${health.engine}</strong></div>
      <div class="sys-info-item"><span>فضای آزاد مرورگر</span><strong>${toFa(health.quotaText)}</strong></div>
      <div class="sys-info-item"><span>پایداری آفلاین</span><strong>${persistTxt}</strong></div>
      <div class="sys-info-item"><span>صفحات صف ترجمه</span><strong>${toFa(st.trQueue.totalEnrolled)} صفحه</strong></div>`;
  }

  function markBackupCompleted() {
    state.meta.lastBackup = getTodayStr();
    state.meta.backupDismissedDate = null;
    Storage.saveState(state);
    renderActiveTab();
  }

  function copyTextBackup() {
    const txt = JSON.stringify(Storage.buildCompactStateObj(state));
    const onDone = () => {
      markBackupCompleted();
      triggerHaptic(10);
      showToast('متن پشتیبان کپی شد! آماده ذخیره در گوگل درایو یا یادداشت.', false);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(onDone).catch(() => fallbackCopy(txt, onDone));
    } else {
      fallbackCopy(txt, onDone);
    }
  }

  function fallbackCopy(txt, onSuccess) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      if (onSuccess) onSuccess();
    } catch (e) {
      showToast('کپی خودکار انجام نشد؛ از دکمه دانلود JSON استفاده کنید.', false);
    }
    document.body.removeChild(ta);
  }

  async function shareBackupFile() {
    const payload = JSON.stringify(Storage.buildCompactStateObj(state));
    const fname = `hafezyar-quran-v${APP_VERSION}-${formatJalali(getTodayStr(), false).replace(/\//g, '-')}.json`;
    try {
      const file = new File([payload], fname, { type: 'application/json' });
      await navigator.share({
        title: 'پشتیبان حافظ‌یار قرآن',
        text: `پشتیبان حافظ‌یار قرآن (${formatJalali(getTodayStr())})`,
        files: [file]
      });
      markBackupCompleted();
      showToast('فایل پشتیبان با موفقیت اشتراک‌گذاری شد.', false);
    } catch (e) {
      if (e && e.name !== 'AbortError') {
        exportJSON();
      }
    }
  }

  function exportJSON() {
    const payload = JSON.stringify(Storage.buildCompactStateObj(state));
    const fname = `hafezyar-quran-v${APP_VERSION}-backup-${formatJalali(getTodayStr(), false).replace(/\//g, '-')}.json`;
    downloadBlob(payload, fname, 'application/json;charset=utf-8;');
    markBackupCompleted();
    showToast('فایل پشتیبان JSON ذخیره شد.', false);
  }

  function exportCSV() {
    const csvCell = (v) => {
      let s = String(v === null || v === undefined ? '' : v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const trLabels = ['روشن (خارج)', 'در صف مطالعه', 'تثبیت روز ۳', 'تثبیت روز ۱۰'];
    const rows = [
      ['شماره صفحه', 'جزء', 'سوره', 'نوع صفحه', 'سطح تسلط', 'پله بازحفظ', 'دوره مرور (روز)', 'آخرین مرور (شمسی)', 'نوبت بعدی (شمسی)', 'تعداد کل مرور', 'وضعیت ترجمه', 'یادداشت دستی']
    ];
    for (const uid of UNITS) {
      const u = state.units[uid];
      const meta = UNIT_META[uid];
      rows.push([
        meta.page,
        meta.juz,
        meta.surahName,
        meta.isShared ? 'مشترک' : 'مستقل',
        LVL_NAMES[u.level],
        u.level === 1 ? SRS.LADDER_STEP_NAMES[u.step] : '-',
        u.level === 0 ? 0 : SRS.getUnitTargetGap(u),
        (u.lastReview && (u.count || 0) > 0) ? formatJalali(u.lastReview, false) : '',
        (u.level > 0 && u.nextDue) ? formatJalali(u.nextDue, false) : '',
        u.count || 0,
        trLabels[u.trState || 0],
        u.note || ''
      ]);
    }
    const csvContent = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const fname = `hafezyar-quran-v${APP_VERSION}-excel-${formatJalali(getTodayStr(), false).replace(/\//g, '-')}.csv`;
    downloadBlob(csvContent, fname, 'text/csv;charset=utf-8;');
    showToast('فایل اکسل (CSV فارسی) آماده دانلود شد.', false);
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 300);
  }

  function restoreFromText(rawText) {
    try {
      const restored = Storage.parseBackupPayload(rawText);
      Storage.pushUndoSnapshot(state);
      state = restored;
      Storage.saveState(state);
      applyTheme();
      renderActiveTab();
      return true;
    } catch (err) {
      showToast(err.message || 'متن پشتیبان معتبر نیست.', false);
      return false;
    }
  }

  // ==================== QUICK JUMP SEARCH (DEBOUNCED) ====================
  function renderQuickJumpResults() {
    const q = normalizeArFa($('quickJumpInput').value);
    const out = $('quickJumpResults');
    const today = getTodayStr();

    if (!q) {
      out.innerHTML = '<div class="muted-center">شماره صفحه (۱ تا ۶۰۴)، نام سوره یا کلمه‌ای از یادداشت را بنویسید.</div>';
      return;
    }

    let html = '';

    // 1. Exact page match
    const num = parseInt(q, 10);
    if (!isNaN(num) && String(num) === q && num >= 1 && num <= 604) {
      const uids = PAGE_UNITS[num];
      html += `<div class="quick-sec-lbl">صفحه ${toFa(num)} (جزء ${toFa(UNIT_META[uids[0]].juz)})</div>`;
      for (const uid of uids) {
        const u = state.units[uid];
        const meta = UNIT_META[uid];
        const d = SRS.getDaysUntilNextDue(u, today);
        const dueTxt = u.level === 0 ? 'خارج از چرخه' : `نوبت: ${formatDueCountdown(d)}`;
        html += `
          <button type="button" class="shared-unit-row" data-action="open-unit-from-quick" data-uid="${uid}">
            <div>
              <div class="surah-name">ص ${toFa(meta.page)} — سوره ${escapeHtml(meta.surahName)}</div>
              <div class="surah-range">${dueTxt}${u.trState > 0 ? ' • در صف ترجمه' : ''}${u.note ? ' • ' + escapeHtml(u.note) : ''}</div>
            </div>
            <span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>
          </button>`;
      }
    }

    // 2. Surah matches
    const matchingSurahs = SURAHS.filter((s) => s.normName.includes(q) || String(s.id) === q).slice(0, 8);
    if (matchingSurahs.length > 0) {
      html += '<div class="quick-sec-lbl">سوره‌ها</div>';
      for (const s of matchingSurahs) {
        const uids = SURAH_UNITS[s.id];
        const rangeTxt = s.start === s.end ? `ص ${toFa(s.start)}` : `ص ${toFa(s.start)} تا ${toFa(s.end)}`;
        if (uids.length === 1) {
          html += `
            <button type="button" class="shared-unit-row" data-action="open-unit-from-quick" data-uid="${uids[0]}">
              <div>
                <div class="surah-name">${toFa(s.id)}. سوره ${escapeHtml(s.name)}</div>
                <div class="surah-range">${rangeTxt}</div>
              </div>
              <span class="pill pill-${state.units[uids[0]].level}">${LVL_NAMES[state.units[uids[0]].level]}</span>
            </button>`;
        } else {
          html += `
            <button type="button" class="shared-unit-row" data-action="jump-surah-setup" data-surah-name="${escapeHtml(s.name)}">
              <div>
                <div class="surah-name">${toFa(s.id)}. سوره ${escapeHtml(s.name)}</div>
                <div class="surah-range">${rangeTxt} (${toFa(s.end - s.start + 1)} صفحه)</div>
              </div>
              <span class="pill pill-0">چیدمان</span>
            </button>`;
        }
      }
    }

    // 3. Note matches
    const noteMatches = [];
    for (const uid of UNITS) {
      const u = state.units[uid];
      if (u.note && normalizeArFa(u.note).includes(q)) {
        noteMatches.push(uid);
        if (noteMatches.length >= 10) break;
      }
    }
    if (noteMatches.length > 0) {
      html += '<div class="quick-sec-lbl">یادداشت‌های منطبق</div>';
      for (const uid of noteMatches) {
        const u = state.units[uid];
        const meta = UNIT_META[uid];
        html += `
          <button type="button" class="shared-unit-row" data-action="open-unit-from-quick" data-uid="${uid}">
            <div>
              <div class="surah-name">ص ${toFa(meta.page)} — سوره ${escapeHtml(meta.surahName)}</div>
              <div class="surah-range">${escapeHtml(u.note)}</div>
            </div>
            <span class="pill pill-${u.level}">${LVL_NAMES[u.level]}</span>
          </button>`;
      }
    }

    out.innerHTML = html || '<div class="muted-center">موردی یافت نشد.</div>';
  }

  // ==================== EVENT DELEGATION (ZERO INLINE ONCLICK) ====================
  document.addEventListener('click', (e) => {
    // Backdrop click closes modal
    if (e.target && e.target.dataset && e.target.dataset.backdropClose) {
      closeModal(e.target.dataset.backdropClose);
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    switch (action) {
      case 'toggle-theme':
        state.settings.dark = !resolveDarkTheme();
        Storage.saveState(state);
        applyTheme();
        triggerHaptic(8);
        break;

      case 'open-quick-jump':
        $('quickJumpInput').value = '';
        renderQuickJumpResults();
        openModal('quickJumpModal');
        break;

      case 'switch-tab':
        switchTab(btn.dataset.tab);
        break;

      case 'switch-session':
        switchSession(btn.dataset.session);
        break;

      case 'set-filter':
        queueFilter = btn.dataset.filter || 'all';
        sectionLimits = { 1: SECTION_PAGE_SIZE, 2: SECTION_PAGE_SIZE, 3: SECTION_PAGE_SIZE };
        renderToday();
        break;

      case 'set-view':
        state.settings.focusMode = btn.dataset.view === 'focus';
        Storage.saveState(state);
        renderToday();
        break;

      case 'show-more-sec': {
        const lvl = Number(btn.dataset.level);
        sectionLimits[lvl] = (sectionLimits[lvl] || SECTION_PAGE_SIZE) + SECTION_PAGE_SIZE;
        renderToday();
        break;
      }

      case 'rate-unit':
        handleRateUnit(btn.dataset.uid, btn.dataset.rating, btn);
        break;

      case 'rate-tr':
        handleRateTranslation(btn.dataset.uid, btn.dataset.outcome, btn);
        break;

      case 'toggle-tr-card':
        handleToggleTrOnCard(btn.dataset.uid);
        break;

      case 'open-unit':
        openUnitModal(btn.dataset.uid);
        break;

      case 'open-unit-from-shared':
        openUnitModal(btn.dataset.uid, 'sharedPageModal');
        break;

      case 'open-unit-from-quick':
        openUnitModal(btn.dataset.uid, 'quickJumpModal');
        break;

      case 'jump-surah-setup':
        closeModal('quickJumpModal');
        switchTab('setup');
        switchSetupMode('surah');
        $('surahSearch').value = btn.dataset.surahName || '';
        renderSurahList();
        break;

      case 'jump-direct-page':
        handleDirectPageJump();
        break;

      case 'switch-setup':
        switchSetupMode(btn.dataset.mode);
        break;

      case 'assign-surah': {
        const sid = Number(btn.dataset.surah);
        const lvl = Number(btn.dataset.level);
        const s = Data.SURAH_BY_ID[sid];
        if (s) runBulkAssignment(SURAH_UNITS[sid], lvl, `سوره ${s.name}`);
        break;
      }

      case 'apply-range':
        handleApplyRange(Number(btn.dataset.level));
        break;

      case 'set-grid-mode':
        setPageGridMode(btn.dataset.gridmode);
        break;

      case 'click-grid-page':
        handleGridPageClick(Number(btn.dataset.page));
        break;

      case 'open-juz':
        openJuzModal(Number(btn.dataset.juz));
        break;

      case 'apply-juz-bulk':
        closeModal('juzModal');
        runBulkAssignment(getJuzUnits(activeJuzModal), Number(btn.dataset.level), `جزء ${toFa(activeJuzModal)}`);
        break;

      case 'open-juz-remaining':
        openJuzInGrid(activeJuzModal, true);
        break;

      case 'open-juz-all':
        openJuzInGrid(activeJuzModal, false);
        break;

      case 'jump-juz-remaining':
        openJuzInGrid(Number(btn.dataset.juz), true);
        break;

      case 'pick-modal-level':
        setModalLevel(Number(btn.dataset.level), true);
        break;

      case 'save-unit-modal':
        saveUnitModal();
        break;

      case 'close-modal':
        closeModal(btn.dataset.modal);
        break;

      case 'set-tr-cap':
        state.settings.trDailyNew = Number(btn.dataset.cap);
        Storage.saveState(state);
        triggerHaptic(8);
        renderActiveTab();
        showToast(
          state.settings.trDailyNew === 0
            ? 'نشست ترجمه خاموش شد.'
            : `سهمیه روزانه نشست ترجمه روی ${toFa(state.settings.trDailyNew)} صفحه جدید تنظیم شد.`,
          false
        );
        break;

      case 'copy-backup':
        copyTextBackup();
        break;

      case 'share-backup':
        shareBackupFile();
        break;

      case 'open-paste-backup':
        $('pasteBackupInput').value = '';
        openModal('pasteModal');
        break;

      case 'restore-pasted':
        if (restoreFromText($('pasteBackupInput').value)) {
          closeModal('pasteModal');
          showToast('اطلاعات از متن پشتیبان با موفقیت بازیابی شد.', true);
        }
        break;

      case 'export-json':
        exportJSON();
        break;

      case 'export-csv':
        exportCSV();
        break;

      case 'undo': {
        const prev = Storage.popUndoSnapshot();
        if (prev) {
          state = prev;
          Storage.saveState(state);
          applyTheme();
          renderActiveTab();
          triggerHaptic(10);
          showToast('آخرین تغییر برگردانده شد.', Storage.hasUndo());
        }
        break;
      }

      case 'smooth-backlog': {
        Storage.pushUndoSnapshot(state);
        const moved = SRS.applyBacklogSmoothing(state, getTodayStr());
        Storage.saveState(state);
        renderToday();
        showToast(`${toFa(moved)} مورد عقب‌افتاده به‌آرامی در چند روز آینده پخش شد.`, true);
        break;
      }

      case 'dismiss-backup-banner':
        state.meta.backupDismissedDate = getTodayStr();
        Storage.saveState(state);
        renderToday();
        break;

      case 'apply-sw-update':
        if (pendingSWWorker) {
          pendingSWWorker.postMessage({ type: 'SKIP_WAITING' });
        }
        break;

      case 'dismiss-webview-banner':
        webViewDismissed = true;
        renderSystemBanners();
        break;

      case 'download-quarantine': {
        const raw = Storage.getQuarantinedRaw();
        if (raw) downloadBlob(raw, 'hafezyar-quarantined-backup.txt', 'text/plain;charset=utf-8;');
        break;
      }

      case 'dismiss-quarantine':
        quarantineDismissed = true;
        Storage.clearQuarantine();
        renderSystemBanners();
        break;
    }
  });

  // Form inputs & change listeners
  $('directPageInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleDirectPageJump();
    }
  });

  $('quickJumpInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderQuickJumpResults, 140);
  });

  $('surahSearch').addEventListener('input', () => {
    clearTimeout(surahSearchTimer);
    surahSearchTimer = setTimeout(renderSurahList, 120);
  });

  $('gridJuzFilter').addEventListener('change', renderPageGrid);
  $('gridLvlFilter').addEventListener('change', renderPageGrid);

  $('setHaptic').addEventListener('change', () => {
    state.settings.haptic = !!$('setHaptic').checked;
    Storage.saveState(state);
    triggerHaptic(8);
  });

  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (restoreFromText(ev.target.result)) {
        showToast('فایل پشتیبان با موفقیت بازیابی شد.', true);
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });

  // Day rollover check (only active when visible — saves battery!)
  function checkDayRollover() {
    const today = getTodayStr();
    if (today !== lastRenderedDate) {
      lastRenderedDate = today;
      updateHeaderDate();
      renderActiveTab();
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkDayRollover();
  });
  global.addEventListener('focus', checkDayRollover);

  // Persistent storage request (Android Chrome protection)
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }

  // Graceful Service Worker registration (no surprise mid-work reloads!)
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;

    global.addEventListener('load', () => {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        if (reg.waiting && hadController) {
          pendingSWWorker = reg.waiting;
          renderSystemBanners();
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              pendingSWWorker = nw;
              renderSystemBanners();
            }
          });
        });
      }).catch((err) => Storage.logDiag('SW reg err: ' + err.message));

      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !reloading) {
          reloading = true;
          global.location.reload();
        }
      });
    });
  }

  // Multi-tab sync
  Storage.subscribeMultiTab(async () => {
    state = await Storage.loadInitialState();
    applyTheme();
    renderActiveTab();
  });

  // Bootstrap
  async function init() {
    updateHeaderDate();
    populateJuzFilter();
    state = await Storage.loadInitialState();
    applyTheme();
    renderActiveTab();
    registerServiceWorker();
  }

  init();
})(window);
