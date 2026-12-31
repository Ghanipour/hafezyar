(function (global) {
  'use strict';

  const Data = global.HafezYar.Data;
  const DateUtil = global.HafezYar.DateUtil;
  const { UNITS, UNIT_META, PAGE_UNITS, SURAH_UNITS, SURAHS, getJuzRange, toFa } = Data;
  const { DATE_RE, daysBetween, shiftDateStr } = DateUtil;

  // Locked scientific constants (v3.0)
  const LADDER_GAPS = [0, 1, 2, 4, 7];
  const LADDER_STEP_NAMES = [
    'پله ۱ (روز ۰)',
    'پله ۲ (۱ روزه)',
    'پله ۳ (۲ روزه)',
    'پله ۴ (۴ روزه)',
    'پله ۵ (۷ روزه)'
  ];
  const ACTIVE_TRIAL_DAYS = 2;
  const ACTIVE_CYCLE = 10;
  const MASTER_CYCLE = 30;
  const MASTER_MID_DAYS = 21;
  const MASTER_STEP1 = 45;
  const MASTER_MAX = 60;
  const DEFAULT_EASE = 1.4;
  const MIN_EASE = 1.2;
  const MAX_EASE = 1.8;
  const LEECH_WINDOW_DAYS = 30;
  const LEECH_THRESHOLD = 3;
  const TR_STEP1_DAYS = 3;
  const TR_STEP2_DAYS = 10;
  const TR_RETRY_DAYS = 2;

  const VALID_PHASES = new Set(['none', 'ladder', 'trial', 'active', 'relearn', 'master']);

  function defaultUnitData() {
    return {
      level: 0,
      phase: 'none',
      step: 0,
      interval: ACTIVE_CYCLE,
      ease: DEFAULT_EASE,
      lapses: [],
      lastReview: null,
      nextDue: null,
      count: 0,
      note: '',
      trState: 0,
      trDue: null,
      trAddedAt: null,
      trFresh: false,
      updatedAt: null
    };
  }

  function inferPhase(level, interval, count) {
    if (level === 0) return 'none';
    if (level === 1) return 'ladder';
    if (level === 3) return 'master';
    if (interval < ACTIVE_CYCLE) return count > 0 ? 'relearn' : 'trial';
    return 'active';
  }

  function getUnitTargetGap(u) {
    if (!u || u.level === 0) return 9999;
    if (u.level === 1) {
      const iv = Number(u.interval);
      if (!isNaN(iv) && iv > 0) return iv;
      return LADDER_GAPS[u.step] || 0;
    }
    if (u.level === 2) return Math.max(1, Number(u.interval) || ACTIVE_CYCLE);
    if (u.level === 3) return Math.max(1, Number(u.interval) || MASTER_CYCLE);
    return 9999;
  }

  function sanitizeUnit(raw) {
    const d = defaultUnitData();
    if (!raw || typeof raw !== 'object') return d;

    const lvl = Number(raw.level);
    d.level = [0, 1, 2, 3].includes(lvl) ? lvl : 0;

    const step = Number(raw.step);
    d.step = (!isNaN(step) && step >= 0 && step <= 4) ? Math.floor(step) : 0;

    const iv = Number(raw.interval);
    d.interval = (!isNaN(iv) && iv >= 0 && iv <= 120)
      ? Math.floor(iv)
      : (d.level === 1 ? LADDER_GAPS[d.step] : (d.level === 3 ? MASTER_CYCLE : ACTIVE_CYCLE));

    const ease = Number(raw.ease);
    d.ease = (!isNaN(ease) && ease >= MIN_EASE && ease <= MAX_EASE)
      ? Math.round(ease * 100) / 100
      : DEFAULT_EASE;

    const cnt = Number(raw.count);
    d.count = (!isNaN(cnt) && cnt >= 0) ? Math.floor(cnt) : 0;

    d.lastReview = (typeof raw.lastReview === 'string' && DATE_RE.test(raw.lastReview)) ? raw.lastReview : null;

    // Explicit phase (auto-migrated cleanly from v2.3/v2.4)
    if (typeof raw.phase === 'string' && VALID_PHASES.has(raw.phase)) {
      // Ensure phase matches level consistency
      if (d.level === 0) d.phase = 'none';
      else if (d.level === 1) d.phase = 'ladder';
      else if (d.level === 3) d.phase = 'master';
      else d.phase = (raw.phase === 'trial' || raw.phase === 'active' || raw.phase === 'relearn')
        ? raw.phase
        : inferPhase(d.level, d.interval, d.count);
    } else {
      d.phase = inferPhase(d.level, d.interval, d.count);
    }

    // Explicit nextDue (auto-migrated cleanly from v2.3/v2.4 lastReview + interval)
    if (d.level === 0) {
      d.nextDue = null;
    } else if (typeof raw.nextDue === 'string' && DATE_RE.test(raw.nextDue)) {
      d.nextDue = raw.nextDue;
    } else if (d.lastReview) {
      const gap = getUnitTargetGap(d);
      d.nextDue = shiftDateStr(d.lastReview, gap);
    } else {
      // In v2.4, lastReview === null meant queued for today
      d.nextDue = null;
    }

    // Lapses array (dates of recent weak ratings)
    if (Array.isArray(raw.lapses)) {
      d.lapses = raw.lapses.filter((x) => typeof x === 'string' && DATE_RE.test(x)).slice(-6);
    }

    d.note = typeof raw.note === 'string' ? raw.note.slice(0, 600) : '';

    // Opt-in translation cycle (default: 0 = ok / outside translation cycle)
    const trS = Number(raw.trState);
    d.trState = [0, 1, 2, 3].includes(trS) ? trS : 0;
    d.trDue = (d.trState > 0 && typeof raw.trDue === 'string' && DATE_RE.test(raw.trDue)) ? raw.trDue : null;
    d.trAddedAt = (typeof raw.trAddedAt === 'string' && DATE_RE.test(raw.trAddedAt)) ? raw.trAddedAt : null;
    d.trFresh = !!raw.trFresh;
    d.updatedAt = (typeof raw.updatedAt === 'string' && DATE_RE.test(raw.updatedAt)) ? raw.updatedAt : null;

    return d;
  }

  function createDefaultState() {
    const units = Object.create(null);
    for (const uid of UNITS) units[uid] = defaultUnitData();
    return {
      version: 3,
      settings: {
        dark: null, // null = follow OS theme on first visit
        haptic: true,
        trDailyNew: 1,
        focusMode: false
      },
      meta: {
        lastBackup: null,
        backupDismissedDate: null
      },
      units,
      history: {},
      trHistory: {}
    };
  }

  function hydrateState(parsed) {
    const def = createDefaultState();
    if (!parsed || typeof parsed !== 'object') return def;

    const s = parsed.settings || {};
    const trDailyRaw = parseInt(s.trDailyNew, 10);
    const merged = {
      version: 3,
      settings: {
        dark: (s.dark === true || s.dark === false) ? s.dark : null,
        haptic: s.haptic === undefined ? true : !!s.haptic,
        trDailyNew: (!isNaN(trDailyRaw) && trDailyRaw >= 0 && trDailyRaw <= 3) ? trDailyRaw : 1,
        focusMode: !!s.focusMode
      },
      meta: {
        lastBackup: (parsed.meta && typeof parsed.meta.lastBackup === 'string' && DATE_RE.test(parsed.meta.lastBackup))
          ? parsed.meta.lastBackup : null,
        backupDismissedDate: (parsed.meta && typeof parsed.meta.backupDismissedDate === 'string' && DATE_RE.test(parsed.meta.backupDismissedDate))
          ? parsed.meta.backupDismissedDate : null
      },
      units: def.units,
      history: {},
      trHistory: {}
    };

    if (parsed.units && typeof parsed.units === 'object') {
      for (const uid of UNITS) {
        if (parsed.units[uid]) merged.units[uid] = sanitizeUnit(parsed.units[uid]);
      }
      if (parsed.history && typeof parsed.history === 'object') {
        for (const dt of Object.keys(parsed.history)) {
          if (!DATE_RE.test(dt) || !Array.isArray(parsed.history[dt])) continue;
          const cleanList = Array.from(new Set(parsed.history[dt].filter((id) => !!UNIT_META[id])));
          if (cleanList.length > 0) merged.history[dt] = cleanList;
        }
      }
    } else if (parsed.pages && typeof parsed.pages === 'object') {
      // Legacy v1 page-only migration
      for (let p = 1; p <= 604; p++) {
        if (parsed.pages[p]) {
          for (const uid of PAGE_UNITS[p]) merged.units[uid] = sanitizeUnit(parsed.pages[p]);
        }
      }
      if (parsed.history && typeof parsed.history === 'object') {
        for (const dt of Object.keys(parsed.history)) {
          if (!DATE_RE.test(dt) || !Array.isArray(parsed.history[dt])) continue;
          const set = new Set();
          for (const p of parsed.history[dt]) {
            if (PAGE_UNITS[p]) for (const uid of PAGE_UNITS[p]) set.add(uid);
          }
          if (set.size > 0) merged.history[dt] = Array.from(set);
        }
      }
    }

    if (parsed.trHistory && typeof parsed.trHistory === 'object') {
      for (const dt of Object.keys(parsed.trHistory)) {
        if (!DATE_RE.test(dt) || !Array.isArray(parsed.trHistory[dt])) continue;
        const cleanList = Array.from(new Set(parsed.trHistory[dt].filter((id) => !!UNIT_META[id])));
        if (cleanList.length > 0) merged.trHistory[dt] = cleanList;
      }
    }

    return merged;
  }

  function isUnitDueToday(u, today) {
    if (!u || u.level === 0) return false;
    if (!u.nextDue) return true;
    return u.nextDue <= today;
  }

  function getDaysUntilNextDue(u, today) {
    if (!u || u.level === 0) return null;
    if (!u.nextDue) return 0;
    return Math.max(0, daysBetween(today, u.nextDue));
  }

  function getOverdueDays(u, today) {
    if (!u || u.level === 0 || !u.nextDue) return 0;
    return Math.max(0, daysBetween(u.nextDue, today));
  }

  function getRecentLapseCount(u, today) {
    if (!u || !Array.isArray(u.lapses) || u.lapses.length === 0) return 0;
    let cnt = 0;
    for (const dt of u.lapses) {
      const diff = daysBetween(dt, today);
      if (diff >= 0 && diff <= LEECH_WINDOW_DAYS) cnt++;
    }
    return cnt;
  }

  function isLeechUnit(u, today) {
    return getRecentLapseCount(u, today) >= LEECH_THRESHOLD;
  }

  function recordLapseDate(u, today) {
    const recent = (Array.isArray(u.lapses) ? u.lapses : []).filter((dt) => {
      const diff = daysBetween(dt, today);
      return diff >= 0 && diff <= LEECH_WINDOW_DAYS;
    });
    if (!recent.includes(today)) recent.push(today);
    u.lapses = recent.slice(-6);
  }

  // Deterministic load-balanced fuzz to prevent future review wave clumping
  function computeBalancedFuzz(baseDays, today, state, excludeUid) {
    if (!state || baseDays < 10) return baseDays;
    const offsets = baseDays >= 28 ? [0, -1, 1, -2, 2] : [0, -1, 1];
    const counts = Object.create(null);
    for (const off of offsets) {
      const cand = shiftDateStr(today, baseDays + off);
      counts[cand] = 0;
    }
    for (const uid of UNITS) {
      if (uid === excludeUid) continue;
      const u = state.units[uid];
      if (u.level > 0 && u.nextDue && counts[u.nextDue] !== undefined) {
        counts[u.nextDue]++;
      }
    }
    let bestOffset = 0;
    let bestCount = Infinity;
    for (const off of offsets) {
      const cand = shiftDateStr(today, baseDays + off);
      const c = counts[cand];
      if (c < bestCount) {
        bestCount = c;
        bestOffset = off;
      }
    }
    return Math.max(1, baseDays + bestOffset);
  }

  // Core pure calculation for next state & interval (shared by both preview hints & actual review)
  function computeReviewOutcome(u, rating, today, state, uid) {
    const daysSince = u.lastReview ? Math.max(0, daysBetween(u.lastReview, today)) : getUnitTargetGap(u);
    let nextLevel = u.level;
    let nextPhase = u.phase || inferPhase(u.level, u.interval, u.count);
    let nextStep = u.step;
    let nextInterval = u.interval;
    let nextEase = u.ease || DEFAULT_EASE;
    let hint = '';
    let isLapse = false;
    let promotedTo = null;

    if (u.level === 1) {
      if (rating === 'good') {
        if (u.step >= 4) {
          nextLevel = 2;
          nextPhase = 'active';
          nextStep = 0;
          nextInterval = computeBalancedFuzz(ACTIVE_CYCLE, today, state, uid);
          promotedTo = 2;
          hint = '← مرور فعال';
        } else {
          nextStep = u.step + 1;
          nextInterval = LADDER_GAPS[nextStep];
          nextPhase = 'ladder';
          hint = `← پله ${toFa(nextStep + 1)} (${toFa(nextInterval)} روز)`;
        }
      } else if (rating === 'mid') {
        nextInterval = Math.max(1, LADDER_GAPS[u.step] || 1);
        nextPhase = 'ladder';
        hint = `تکرار (${toFa(nextInterval)} روز)`;
      } else {
        nextStep = Math.max(0, u.step - 1);
        nextInterval = 1;
        nextPhase = 'ladder';
        isLapse = true;
        hint = 'مرور فردا';
      }
    } else if (u.level === 2) {
      const phase = (nextPhase === 'trial' || nextPhase === 'relearn' || nextPhase === 'active')
        ? nextPhase
        : inferPhase(2, u.interval, u.count);

      if (phase === 'trial' || phase === 'relearn') {
        if (rating === 'good') {
          nextPhase = 'active';
          nextInterval = computeBalancedFuzz(ACTIVE_CYCLE, today, state, uid);
          hint = `← ${toFa(nextInterval)} روز بعد`;
        } else if (rating === 'mid') {
          nextPhase = phase;
          nextInterval = phase === 'trial'
            ? (u.interval <= ACTIVE_TRIAL_DAYS ? ACTIVE_TRIAL_DAYS : Math.min(u.interval, 3))
            : Math.max(2, Math.min(u.interval || 3, 3));
          hint = `${toFa(nextInterval)} روز بعد`;
        } else {
          nextPhase = 'relearn';
          nextInterval = 1;
          nextEase = Math.max(MIN_EASE, Math.round((nextEase - 0.1) * 100) / 100);
          isLapse = true;
          hint = 'مرور فردا';
        }
      } else {
        // Standard active phase with Overdue Bonus & Ease
        if (rating === 'good') {
          if (u.interval >= MASTER_CYCLE) {
            nextLevel = 3;
            nextPhase = 'master';
            nextInterval = computeBalancedFuzz(MASTER_STEP1, today, state, uid);
            nextEase = Math.min(MAX_EASE, Math.round((nextEase + 0.05) * 100) / 100);
            promotedTo = 3;
            hint = '← ملکه';
          } else {
            const effectiveBase = Math.max(u.interval, Math.min(daysSince, u.interval * 2));
            nextEase = Math.min(MAX_EASE, Math.round((nextEase + 0.05) * 100) / 100);
            let rawNext = Math.round(effectiveBase * nextEase);
            if (rawNext <= u.interval + 2) rawNext = u.interval + 4;
            rawNext = Math.min(MASTER_CYCLE, rawNext);
            nextInterval = computeBalancedFuzz(rawNext, today, state, uid);
            nextPhase = 'active';
            hint = `${toFa(nextInterval)} روز بعد`;
          }
        } else if (rating === 'mid') {
          nextEase = Math.max(MIN_EASE, Math.round((nextEase - 0.05) * 100) / 100);
          nextInterval = computeBalancedFuzz(ACTIVE_CYCLE, today, state, uid);
          nextPhase = 'active';
          hint = `${toFa(nextInterval)} روز بعد`;
        } else {
          nextEase = Math.max(MIN_EASE, Math.round((nextEase - 0.15) * 100) / 100);
          nextPhase = 'relearn';
          nextInterval = 3;
          isLapse = true;
          hint = '۳ روز بعد';
        }
      }
    } else if (u.level === 3) {
      if (rating === 'good') {
        const target = u.interval >= MASTER_STEP1 ? MASTER_MAX : MASTER_STEP1;
        nextInterval = computeBalancedFuzz(target, today, state, uid);
        nextPhase = 'master';
        hint = `${toFa(nextInterval)} روز بعد`;
      } else if (rating === 'mid') {
        nextInterval = computeBalancedFuzz(MASTER_MID_DAYS, today, state, uid);
        nextPhase = 'master';
        hint = `${toFa(nextInterval)} روز بعد`;
      } else {
        nextLevel = 2;
        nextPhase = 'relearn';
        nextInterval = 5;
        nextEase = Math.max(MIN_EASE, Math.round((nextEase - 0.15) * 100) / 100);
        isLapse = true;
        hint = '← فعال (۵ روز)';
      }
    }

    return { nextLevel, nextPhase, nextStep, nextInterval, nextEase, hint, isLapse, promotedTo };
  }

  function previewReviewHints(u, today, state, uid) {
    return {
      good: computeReviewOutcome(u, 'good', today, state, uid).hint,
      mid: computeReviewOutcome(u, 'mid', today, state, uid).hint,
      weak: computeReviewOutcome(u, 'weak', today, state, uid).hint
    };
  }

  function applyReview(state, uid, rating, today) {
    const u = state.units[uid];
    const meta = UNIT_META[uid];
    const label = `ص ${toFa(meta.page)} (${meta.surahName})`;
    const res = computeReviewOutcome(u, rating, today, state, uid);

    u.level = res.nextLevel;
    u.phase = res.nextPhase;
    u.step = res.nextStep;
    u.interval = res.nextInterval;
    u.ease = res.nextEase;
    u.lastReview = today;
    u.nextDue = shiftDateStr(today, Math.max(1, res.nextInterval));
    u.count = (u.count || 0) + 1;
    u.trFresh = false;
    u.updatedAt = today;

    if (res.isLapse) recordLapseDate(u, today);

    if (!state.history[today]) state.history[today] = [];
    if (!state.history[today].includes(uid)) state.history[today].push(uid);

    if (res.promotedTo === 2) {
      return `${label} به «مرور فعال» ارتقا یافت (دوره ${toFa(u.interval)} روزه)`;
    }
    if (res.promotedTo === 3) {
      return `${label} به سطح «ملکه» رسید (نوبت بعدی: ${toFa(u.interval)} روز بعد)`;
    }
    if (rating === 'weak' && u.level === 2 && res.nextInterval === 5) {
      return `${label} برای تقویت به «مرور فعال» (۵ روز بعد) منتقل شد`;
    }
    if (rating === 'weak') {
      return `${label} برای ترمیم در ${res.nextInterval === 1 ? 'فردا' : toFa(res.nextInterval) + ' روز بعد'} تنظیم شد`;
    }
    return `${label} ثبت شد • نوبت بعدی: ${res.nextInterval === 1 ? 'فردا' : toFa(res.nextInterval) + ' روز بعد'}`;
  }

  // Always uses the locked smart post-today scheduling (no confusing radio options!)
  function assignUnitsBulk(state, unitIds, targetLevel, today) {
    if (!Array.isArray(unitIds) || unitIds.length === 0) return { count: 0, note: '' };
    const count = unitIds.length;
    const maxActiveSpread = Math.min(5, Math.max(ACTIVE_TRIAL_DAYS, 1 + count));

    for (let idx = 0; idx < count; idx++) {
      const uid = unitIds[idx];
      const u = state.units[uid];
      if (!u) continue;
      u.level = targetLevel;
      u.updatedAt = today;

      if (targetLevel === 0) {
        u.phase = 'none';
        u.step = 0;
        u.interval = ACTIVE_CYCLE;
        u.nextDue = null;
      } else if (targetLevel === 1) {
        u.phase = 'ladder';
        u.step = 1;
        u.interval = 1;
        u.nextDue = shiftDateStr(today, 1);
      } else if (targetLevel === 2) {
        u.phase = 'trial';
        u.step = 0;
        const targetDays = count === 1
          ? ACTIVE_TRIAL_DAYS
          : ACTIVE_TRIAL_DAYS + Math.floor((idx * (maxActiveSpread - ACTIVE_TRIAL_DAYS + 1)) / count);
        u.interval = targetDays;
        u.nextDue = shiftDateStr(today, targetDays);
      } else if (targetLevel === 3) {
        u.phase = 'master';
        u.step = 0;
        u.interval = MASTER_CYCLE;
        const targetDays = count === 1
          ? MASTER_CYCLE
          : Math.max(1, Math.round(((idx + 1) * MASTER_CYCLE) / count));
        // Honest lastReview: NEVER fabricate past dates! Only set nextDue!
        u.nextDue = shiftDateStr(today, targetDays);
      }
    }

    let dueNote = '';
    if (targetLevel === 1) dueNote = 'نوبت بعدی: فردا';
    else if (targetLevel === 2) {
      dueNote = count === 1
        ? `تثبیت اولیه: ${toFa(ACTIVE_TRIAL_DAYS)} روز دیگر`
        : `پخش هوشمند: ${toFa(ACTIVE_TRIAL_DAYS)} تا ${toFa(maxActiveSpread)} روز دیگر`;
    } else if (targetLevel === 3) {
      dueNote = count === 1
        ? `نوبت بعدی: ${toFa(MASTER_CYCLE)} روز دیگر`
        : `پخش هوشمند تا ${toFa(MASTER_CYCLE)} روز دیگر`;
    }
    return { count, dueNote };
  }

  // Optional gentle Backlog Smoothing: spreads overdue Level 2 & 3 across 4-7 days, keeping Level 1 untouched
  function applyBacklogSmoothing(state, today) {
    const overdue = [];
    for (const uid of UNITS) {
      const u = state.units[uid];
      if ((u.level === 2 || u.level === 3) && u.nextDue && u.nextDue < today) {
        overdue.push(uid);
      }
    }
    if (overdue.length < 4) return 0;
    const spanDays = Math.min(7, Math.max(4, Math.ceil(overdue.length / 6)));
    for (let i = 0; i < overdue.length; i++) {
      const uid = overdue[i];
      const dayOffset = Math.floor((i * spanDays) / overdue.length);
      state.units[uid].nextDue = shiftDateStr(today, dayOffset);
      state.units[uid].updatedAt = today;
    }
    return overdue.length;
  }

  // ==================== OPT-IN TRANSLATION CYCLE ENGINE ====================
  function setTranslationEnrollment(state, uid, enroll, today) {
    const u = state.units[uid];
    if (!u) return;
    if (enroll) {
      if (u.trState === 0) {
        u.trState = 1;
        u.trDue = today;
        u.trAddedAt = today;
        u.trFresh = false;
      }
    } else {
      u.trState = 0;
      u.trDue = null;
      u.trFresh = false;
    }
    u.updatedAt = today;
  }

  function getTranslationQueue(state, today) {
    const dailyCap = state.settings.trDailyNew === undefined ? 1 : state.settings.trDailyNew;
    const reviewItems = [];
    const waitingNew = [];
    let totalEnrolled = 0;

    for (const uid of UNITS) {
      const u = state.units[uid];
      if (!u || u.trState === 0) continue;
      totalEnrolled++;
      if ((u.trState === 2 || u.trState === 3) && (!u.trDue || u.trDue <= today)) {
        reviewItems.push(uid);
      } else if (u.trState === 1 && (!u.trDue || u.trDue <= today)) {
        waitingNew.push(uid);
      }
    }

    // Prioritize waiting new translation pages: Level 1 -> Level 2 -> Level 3 -> Level 0, then Mushaf order
    const levelPrio = { 1: 0, 2: 1, 3: 2, 0: 3 };
    waitingNew.sort((a, b) => {
      const pa = levelPrio[state.units[a].level];
      const pb = levelPrio[state.units[b].level];
      if (pa !== pb) return pa - pb;
      return UNIT_META[a].order - UNIT_META[b].order;
    });

    const studiedTodayCount = (state.trHistory[today] || []).length;
    const remainingNewSlots = dailyCap === 0 ? 0 : Math.max(0, dailyCap - studiedTodayCount);
    const newItems = waitingNew.slice(0, remainingNewSlots);

    return {
      dailyCap,
      studiedTodayCount,
      totalEnrolled,
      waitingCount: waitingNew.length,
      reviewItems,
      newItems,
      dueTotal: dailyCap === 0 ? 0 : (reviewItems.length + newItems.length)
    };
  }

  function applyTranslationReview(state, uid, outcome, today) {
    const u = state.units[uid];
    const meta = UNIT_META[uid];
    const label = `ص ${toFa(meta.page)} (${meta.surahName})`;
    u.updatedAt = today;

    if (outcome === 'dismiss') {
      u.trState = 0;
      u.trDue = null;
      u.trFresh = false;
      return `${label} از چرخه ترجمه خارج شد`;
    }

    if (outcome === 'unclear') {
      if (u.trState === 0) u.trState = 1;
      u.trDue = shiftDateStr(today, TR_RETRY_DAYS);
      return `${label} برای مطالعه دوباره در ۲ روز بعد تنظیم شد`;
    }

    // outcome === 'clear'
    if (u.trState === 1) {
      u.trState = 2;
      u.trDue = shiftDateStr(today, TR_STEP1_DAYS);
      if (!state.trHistory[today]) state.trHistory[today] = [];
      if (!state.trHistory[today].includes(uid)) state.trHistory[today].push(uid);
      return `${label} ثبت شد • یادآوری کوتاه تثبیت: ۳ روز بعد`;
    }

    if (u.trState === 2) {
      if (u.level === 3) {
        u.trState = 3;
        u.trDue = shiftDateStr(today, TR_STEP2_DAYS);
        return `${label} عالی بود • تثبیت نهایی معنا: ۱۰ روز بعد`;
      }
      u.trState = 0;
      u.trDue = null;
      u.trFresh = true;
      return `${label} تثبیت معنا شد و از چرخه ترجمه خارج گردید`;
    }

    // trState === 3
    u.trState = 0;
    u.trDue = null;
    u.trFresh = true;
    return `${label} تثبیت نهایی معنا شد`;
  }

  // ==================== REAL PAGE, SURAH & JUZ STATISTICS ====================
  function computeStats(state, today) {
    let due1 = 0, due2 = 0, due3 = 0;
    let totalActiveUnits = 0;
    let expectedDailyLoad = 0;
    let overdueSmoothable = 0;

    for (const uid of UNITS) {
      const u = state.units[uid];
      if (u.level === 0) continue;
      totalActiveUnits++;
      const gap = Math.max(1, getUnitTargetGap(u));
      expectedDailyLoad += 1 / gap;

      if (isUnitDueToday(u, today)) {
        if (u.level === 1) due1++;
        else if (u.level === 2) due2++;
        else if (u.level === 3) due3++;
      }
      if ((u.level === 2 || u.level === 3) && u.nextDue && u.nextDue < today) {
        overdueSmoothable++;
      }
    }

    // Real page counts (out of 604)
    let activePages = 0;
    let lvl1Pages = 0, lvl2Pages = 0, lvl3Pages = 0;
    for (let p = 1; p <= 604; p++) {
      const activeLvls = [];
      for (const uid of PAGE_UNITS[p]) {
        const lv = state.units[uid].level;
        if (lv > 0) activeLvls.push(lv);
      }
      if (activeLvls.length > 0) {
        activePages++;
        const minLvl = Math.min(...activeLvls);
        if (minLvl === 1) lvl1Pages++;
        else if (minLvl === 2) lvl2Pages++;
        else lvl3Pages++;
      }
    }

    // Complete surahs (out of 114)
    let completeSurahs = 0;
    for (const s of SURAHS) {
      const uids = SURAH_UNITS[s.id];
      if (uids.every((uid) => state.units[uid].level > 0)) completeSurahs++;
    }

    // Per-Juz real page stats (exact 20/21/23 pages)
    const juzStats = [];
    for (let j = 1; j <= 30; j++) {
      const [sp, ep] = getJuzRange(j);
      const totalPages = ep - sp + 1;
      let completedPages = 0;
      let c1Pages = 0, c2Pages = 0, c3Pages = 0;

      for (let p = sp; p <= ep; p++) {
        const uids = PAGE_UNITS[p];
        const lvls = uids.map((uid) => state.units[uid].level);
        const activeLvls = lvls.filter((l) => l > 0);
        if (activeLvls.length === lvls.length) {
          completedPages++;
          const minL = Math.min(...activeLvls);
          if (minL === 1) c1Pages++;
          else if (minL === 2) c2Pages++;
          else c3Pages++;
        } else if (activeLvls.length > 0) {
          // Partially started shared page still counts in level visual bar fractionally if needed
          const minL = Math.min(...activeLvls);
          if (minL === 1) c1Pages += 0.5;
          else if (minL === 2) c2Pages += 0.5;
          else c3Pages += 0.5;
        }
      }
      const remainingPages = Math.max(0, totalPages - completedPages);
      juzStats.push({
        juz: j,
        sp,
        ep,
        totalPages,
        completedPages,
        remainingPages,
        c1Pages,
        c2Pages,
        c3Pages
      });
    }

    const nearCompleteJuzs = juzStats
      .filter((js) => js.completedPages > 0 && js.remainingPages > 0)
      .sort((a, b) => (a.remainingPages - b.remainingPages) || (b.completedPages - a.completedPages))
      .slice(0, 3);

    const steadyDailyAvg = totalActiveUnits === 0 ? 0 : Math.max(1, Math.round(expectedDailyLoad));
    const totalDue = due1 + due2 + due3;
    const trQueue = getTranslationQueue(state, today);

    return {
      totalActiveUnits,
      activePages,
      lvl1Pages,
      lvl2Pages,
      lvl3Pages,
      completeSurahs,
      due1,
      due2,
      due3,
      totalDue,
      steadyDailyAvg,
      overdueSmoothable,
      juzStats,
      nearCompleteJuzs,
      trQueue
    };
  }

  function findNearestNextDueDays(filterLvl, state, today) {
    let minDays = null;
    let hasAnyInLevel = false;
    for (const uid of UNITS) {
      const u = state.units[uid];
      if (u.level === 0) continue;
      if (filterLvl !== 'all' && String(u.level) !== filterLvl) continue;
      hasAnyInLevel = true;
      const d = getDaysUntilNextDue(u, today);
      if (d !== null && d > 0 && (minDays === null || d < minDays)) minDays = d;
    }
    return { hasAnyInLevel, minDays };
  }

  global.HafezYar.SRS = {
    LADDER_GAPS,
    LADDER_STEP_NAMES,
    ACTIVE_TRIAL_DAYS,
    ACTIVE_CYCLE,
    MASTER_CYCLE,
    MASTER_MID_DAYS,
    MASTER_STEP1,
    MASTER_MAX,
    LEECH_THRESHOLD,
    defaultUnitData,
    inferPhase,
    getUnitTargetGap,
    sanitizeUnit,
    createDefaultState,
    hydrateState,
    isUnitDueToday,
    getDaysUntilNextDue,
    getOverdueDays,
    getRecentLapseCount,
    isLeechUnit,
    computeBalancedFuzz,
    computeReviewOutcome,
    previewReviewHints,
    applyReview,
    assignUnitsBulk,
    applyBacklogSmoothing,
    setTranslationEnrollment,
    getTranslationQueue,
    applyTranslationReview,
    computeStats,
    findNearestNextDueDays
  };
})(window);
