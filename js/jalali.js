(function (global) {
  'use strict';

  const { toFa } = global.HafezYar.Data;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const J_MONTHS = ['', 'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const FA_WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];
  const FA_WEEKDAYS_SHORT = ['۱ش', '۲ش', '۳ش', '۴ش', '۵ش', 'جمعه', 'شنبه'];

  function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function daysBetween(dateStrA, dateStrB) {
    if (!dateStrA || !dateStrB || !DATE_RE.test(dateStrA) || !DATE_RE.test(dateStrB)) return 0;
    const [ya, ma, da] = dateStrA.split('-').map(Number);
    const [yb, mb, db] = dateStrB.split('-').map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
  }

  function shiftDateStr(dateStr, deltaDays) {
    if (!DATE_RE.test(dateStr)) return getTodayStr();
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  function gregorianToJalali(gy, gm, gd) {
    const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    const gy2 = gm > 2 ? gy + 1 : gy;
    let days = 355666 + (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + g_d_m[gm - 1];
    let jy = -1595 + (33 * Math.floor(days / 12053));
    days %= 12053;
    jy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) {
      jy += Math.floor((days - 1) / 365);
      days = (days - 1) % 365;
    }
    const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
    const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return [jy, jm, jd];
  }

  function formatJalali(dateStr, withMonthName = true) {
    if (!dateStr || !DATE_RE.test(dateStr)) return '—';
    const [y, m, d] = dateStr.split('-').map(Number);
    const [jy, jm, jd] = gregorianToJalali(y, m, d);
    if (withMonthName) return `${toFa(jd)} ${J_MONTHS[jm]} ${toFa(jy)}`;
    return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  }

  function getWeekdayIndex(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
  }

  function formatHeaderJalali(dateStr) {
    const wd = FA_WEEKDAYS[getWeekdayIndex(dateStr)];
    return `${wd} ${formatJalali(dateStr, true)}`;
  }

  function formatShortWeekday(dateStr) {
    return FA_WEEKDAYS_SHORT[getWeekdayIndex(dateStr)];
  }

  function formatDueCountdown(days) {
    if (days === null || days === undefined) return 'خارج از چرخه';
    if (days <= 0) return 'امروز';
    if (days === 1) return 'فردا';
    return `${toFa(days)} روز دیگر`;
  }

  global.HafezYar.DateUtil = {
    DATE_RE,
    J_MONTHS,
    FA_WEEKDAYS,
    FA_WEEKDAYS_SHORT,
    getTodayStr,
    daysBetween,
    shiftDateStr,
    gregorianToJalali,
    formatJalali,
    formatHeaderJalali,
    formatShortWeekday,
    formatDueCountdown
  };
})(window);
