(function (global) {
  'use strict';

  const APP_VERSION = '3.0';
  const STORAGE_KEY_V2 = 'hafezyar_v2_state';
  const STORAGE_KEY_V1 = 'hafezyar_v1_state';
  const STORAGE_KEY_CORRUPT = 'hafezyar_corrupt_backup';
  const DB_NAME = 'hafezyar_quran_db';
  const DB_VERSION = 1;

  // Madinah 15-line Othman Taha Mushaf (604 pages, 114 surahs, 662 page-surah units)
  const SURAHS = [
    {id:1,name:"الفاتحة",start:1,end:1},{id:2,name:"البقرة",start:2,end:49},{id:3,name:"آل عمران",start:50,end:76},
    {id:4,name:"النساء",start:77,end:106},{id:5,name:"المائدة",start:106,end:127},{id:6,name:"الأنعام",start:128,end:150},
    {id:7,name:"الأعراف",start:151,end:176},{id:8,name:"الأنفال",start:177,end:186},{id:9,name:"التوبة",start:187,end:207},
    {id:10,name:"يونس",start:208,end:221},{id:11,name:"هود",start:221,end:235},{id:12,name:"يوسف",start:235,end:248},
    {id:13,name:"الرعد",start:249,end:255},{id:14,name:"إبراهيم",start:255,end:261},{id:15,name:"الحجر",start:262,end:267},
    {id:16,name:"النحل",start:267,end:281},{id:17,name:"الإسراء",start:282,end:293},{id:18,name:"الكهف",start:293,end:304},
    {id:19,name:"مريم",start:305,end:312},{id:20,name:"طه",start:312,end:321},{id:21,name:"الأنبياء",start:322,end:331},
    {id:22,name:"الحج",start:332,end:341},{id:23,name:"المؤمنون",start:342,end:349},{id:24,name:"النور",start:350,end:359},
    {id:25,name:"الفرقان",start:359,end:366},{id:26,name:"الشعراء",start:367,end:376},{id:27,name:"النمل",start:377,end:385},
    {id:28,name:"القصص",start:385,end:396},{id:29,name:"العنكبوت",start:396,end:404},{id:30,name:"الروم",start:404,end:410},
    {id:31,name:"لقمان",start:411,end:414},{id:32,name:"السجدة",start:415,end:417},{id:33,name:"الأحزاب",start:418,end:427},
    {id:34,name:"سبأ",start:428,end:434},{id:35,name:"فاطر",start:434,end:440},{id:36,name:"يس",start:440,end:445},
    {id:37,name:"الصافات",start:446,end:452},{id:38,name:"ص",start:453,end:458},{id:39,name:"الزمر",start:458,end:467},
    {id:40,name:"غافر",start:467,end:476},{id:41,name:"فصلت",start:477,end:482},{id:42,name:"الشورى",start:483,end:489},
    {id:43,name:"الزخرف",start:489,end:495},{id:44,name:"الدخان",start:496,end:498},{id:45,name:"الجاثية",start:499,end:502},
    {id:46,name:"الأحقاف",start:502,end:506},{id:47,name:"محمد",start:507,end:510},{id:48,name:"الفتح",start:511,end:515},
    {id:49,name:"الحجرات",start:515,end:517},{id:50,name:"ق",start:518,end:520},{id:51,name:"الذاريات",start:520,end:523},
    {id:52,name:"الطور",start:523,end:525},{id:53,name:"النجم",start:526,end:528},{id:54,name:"القمر",start:528,end:531},
    {id:55,name:"الرحمن",start:531,end:534},{id:56,name:"الواقعة",start:534,end:537},{id:57,name:"الحديد",start:537,end:541},
    {id:58,name:"المجادلة",start:542,end:545},{id:59,name:"الحشر",start:545,end:548},{id:60,name:"الممتحنة",start:549,end:551},
    {id:61,name:"الصف",start:551,end:552},{id:62,name:"الجمعة",start:553,end:554},{id:63,name:"المنافقون",start:554,end:555},
    {id:64,name:"التغابن",start:556,end:557},{id:65,name:"الطلاق",start:558,end:559},{id:66,name:"التحريم",start:560,end:561},
    {id:67,name:"الملك",start:562,end:564},{id:68,name:"القلم",start:564,end:566},{id:69,name:"الحاقة",start:566,end:568},
    {id:70,name:"المعارج",start:568,end:570},{id:71,name:"نوح",start:570,end:571},{id:72,name:"الجن",start:572,end:573},
    {id:73,name:"المزمل",start:574,end:575},{id:74,name:"المدثر",start:575,end:577},{id:75,name:"القيامة",start:577,end:578},
    {id:76,name:"الإنسان",start:578,end:580},{id:77,name:"المرسلات",start:580,end:581},{id:78,name:"النبأ",start:582,end:583},
    {id:79,name:"النازعات",start:583,end:584},{id:80,name:"عبس",start:585,end:585},{id:81,name:"التكوير",start:586,end:586},
    {id:82,name:"الانفطار",start:587,end:587},{id:83,name:"المطففين",start:587,end:589},{id:84,name:"الانشقاق",start:589,end:589},
    {id:85,name:"البروج",start:590,end:590},{id:86,name:"الطارق",start:591,end:591},{id:87,name:"الأعلى",start:591,end:592},
    {id:88,name:"الغاشية",start:592,end:592},{id:89,name:"الفجر",start:593,end:594},{id:90,name:"البلد",start:594,end:594},
    {id:91,name:"الشمس",start:595,end:595},{id:92,name:"الليل",start:595,end:596},{id:93,name:"الضحى",start:596,end:596},
    {id:94,name:"الشرح",start:596,end:596},{id:95,name:"التين",start:597,end:597},{id:96,name:"العلق",start:597,end:597},
    {id:97,name:"القدر",start:598,end:598},{id:98,name:"البينة",start:598,end:599},{id:99,name:"الزلزلة",start:599,end:599},
    {id:100,name:"العاديات",start:599,end:600},{id:101,name:"القارعة",start:600,end:600},{id:102,name:"التكاثر",start:600,end:600},
    {id:103,name:"العصر",start:601,end:601},{id:104,name:"الهمزة",start:601,end:601},{id:105,name:"الفيل",start:601,end:601},
    {id:106,name:"قريش",start:602,end:602},{id:107,name:"الماعون",start:602,end:602},{id:108,name:"الكوثر",start:602,end:602},
    {id:109,name:"الكافرون",start:603,end:603},{id:110,name:"النصر",start:603,end:603},{id:111,name:"المسد",start:603,end:603},
    {id:112,name:"الإخلاص",start:604,end:604},{id:113,name:"الفلق",start:604,end:604},{id:114,name:"الناس",start:604,end:604}
  ];

  const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

  function toFa(val) {
    return String(val === null || val === undefined ? '' : val).replace(/\d/g, (d) => FA_DIGITS[d]);
  }

  function toEnDigits(str) {
    return String(str || '')
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
  }

  function normalizeArFa(str) {
    return toEnDigits(str)
      .replace(/[يئ]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
      .trim()
      .toLowerCase();
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function stripCodeFences(raw) {
    let s = String(raw || '').trim();
    if (s.startsWith('```')) {
      s = s.replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim();
    }
    return s;
  }

  // Pre-build 662 independent page_surah units + normalized search tokens
  const UNITS = [];
  const UNIT_META = Object.create(null);
  const PAGE_UNITS = Object.create(null);
  const SURAH_UNITS = Object.create(null);
  const SURAH_BY_ID = Object.create(null);

  for (let p = 1; p <= 604; p++) PAGE_UNITS[p] = [];
  for (const s of SURAHS) {
    s.normName = normalizeArFa(s.name);
    SURAH_UNITS[s.id] = [];
    SURAH_BY_ID[s.id] = s;
  }

  for (const s of SURAHS) {
    for (let p = s.start; p <= s.end; p++) {
      const uid = `${p}_${s.id}`;
      const juz = p <= 21 ? 1 : (p >= 582 ? 30 : Math.floor((p - 22) / 20) + 2);
      const meta = {
        uid,
        page: p,
        juz,
        surahId: s.id,
        surahName: s.name,
        isShared: false,
        order: p * 1000 + s.id
      };
      UNITS.push(uid);
      UNIT_META[uid] = meta;
      PAGE_UNITS[p].push(uid);
      SURAH_UNITS[s.id].push(uid);
    }
  }
  UNITS.sort((a, b) => UNIT_META[a].order - UNIT_META[b].order);

  for (let p = 1; p <= 604; p++) {
    if (PAGE_UNITS[p].length > 1) {
      for (const uid of PAGE_UNITS[p]) UNIT_META[uid].isShared = true;
    }
  }

  function getJuzRange(j) {
    if (j === 1) return [1, 21];
    if (j === 30) return [582, 604];
    return [20 * (j - 1) + 2, 20 * j + 1];
  }

  function getJuzUnits(j) {
    const [sp, ep] = getJuzRange(j);
    const res = [];
    for (let p = sp; p <= ep; p++) {
      for (const uid of PAGE_UNITS[p]) res.push(uid);
    }
    return res;
  }

  function getJuzPageCount(j) {
    const [sp, ep] = getJuzRange(j);
    return ep - sp + 1;
  }

  global.HafezYar = global.HafezYar || {};
  global.HafezYar.Data = {
    APP_VERSION,
    STORAGE_KEY_V2,
    STORAGE_KEY_V1,
    STORAGE_KEY_CORRUPT,
    DB_NAME,
    DB_VERSION,
    SURAHS,
    SURAH_BY_ID,
    UNITS,
    UNIT_META,
    PAGE_UNITS,
    SURAH_UNITS,
    getJuzRange,
    getJuzUnits,
    getJuzPageCount,
    toFa,
    toEnDigits,
    normalizeArFa,
    escapeHtml,
    stripCodeFences
  };
})(window);
