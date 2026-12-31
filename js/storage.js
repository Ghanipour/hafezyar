(function (global) {
  'use strict';

  const Data = global.HafezYar.Data;
  const SRS = global.HafezYar.SRS;
  const { STORAGE_KEY_V2, STORAGE_KEY_V1, STORAGE_KEY_CORRUPT, DB_NAME, DB_VERSION, UNITS } = Data;

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB hard safety bound against DoS
  const MAX_UNDO_STACK = 8;
  const STORE_NAME = 'app_state';
  const STATE_RECORD_KEY = 'current';

  let dbInstance = null;
  let storageEngineName = 'localStorage';
  let corruptBackupDetected = false;
  let undoStack = [];
  let diagLogs = [];
  let bc = null;

  function logDiag(msg) {
    diagLogs.push({ ts: new Date().toISOString().slice(11, 19), msg: String(msg) });
    if (diagLogs.length > 10) diagLogs.shift();
  }

  function openIDB() {
    return new Promise((resolve) => {
      if (dbInstance) { resolve(dbInstance); return; }
      if (!('indexedDB' in global)) { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = (e) => {
          dbInstance = e.target.result;
          storageEngineName = 'IndexedDB + حافظه پشتیبان محلی';
          resolve(dbInstance);
        };
        req.onerror = () => {
          logDiag('IndexedDB unavailable; falling back to localStorage');
          resolve(null);
        };
      } catch (err) {
        logDiag('IndexedDB init error: ' + err.message);
        resolve(null);
      }
    });
  }

  function readFromIDB(db) {
    return new Promise((resolve) => {
      if (!db) { resolve(null); return; }
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(STATE_RECORD_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (err) {
        logDiag('IDB read error: ' + err.message);
        resolve(null);
      }
    });
  }

  function writeToIDB(db, compactObj) {
    return new Promise((resolve) => {
      if (!db) { resolve(false); return; }
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(compactObj, STATE_RECORD_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => {
          logDiag('IDB write error');
          resolve(false);
        };
      } catch (err) {
        logDiag('IDB tx error: ' + err.message);
        resolve(false);
      }
    });
  }

  function buildCompactStateObj(state) {
    const activeUnits = {};
    for (const uid of UNITS) {
      const u = state.units[uid];
      const hasData = u.level !== 0 || u.count > 0 || u.note || u.trState > 0 || u.trFresh || (u.lapses && u.lapses.length > 0);
      if (hasData) {
        const entry = {
          level: u.level,
          phase: u.phase,
          step: u.step,
          interval: u.interval,
          ease: u.ease,
          lastReview: u.lastReview,
          nextDue: u.nextDue,
          count: u.count,
          note: u.note
        };
        if (u.lapses && u.lapses.length > 0) entry.lapses = u.lapses;
        if (u.trState > 0) {
          entry.trState = u.trState;
          entry.trDue = u.trDue;
          entry.trAddedAt = u.trAddedAt;
        }
        if (u.trFresh) entry.trFresh = true;
        if (u.updatedAt) entry.updatedAt = u.updatedAt;
        activeUnits[uid] = entry;
      }
    }

    const obj = {
      version: 3,
      settings: state.settings,
      meta: state.meta,
      units: activeUnits,
      history: state.history
    };
    if (state.trHistory && Object.keys(state.trHistory).length > 0) {
      obj.trHistory = state.trHistory;
    }
    return obj;
  }

  function safeParseLocalStorage(key) {
    let raw = null;
    try {
      raw = localStorage.getItem(key);
    } catch (e) {
      logDiag('localStorage read blocked');
      return null;
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      // Quarantine corrupted data instead of silently wiping!
      try {
        localStorage.setItem(STORAGE_KEY_CORRUPT, raw);
        corruptBackupDetected = true;
        logDiag('Corrupt state quarantined from ' + key);
      } catch (qErr) {}
      return null;
    }
  }

  async function loadInitialState() {
    const db = await openIDB();
    const idbData = await readFromIDB(db);
    if (idbData && typeof idbData === 'object') {
      return SRS.hydrateState(idbData);
    }

    // Zero-loss migration from v2.x (hafezyar_v2_state) or v1
    const v2Data = safeParseLocalStorage(STORAGE_KEY_V2);
    if (v2Data) {
      const migrated = SRS.hydrateState(v2Data);
      await saveState(migrated, false);
      return migrated;
    }

    const v1Data = safeParseLocalStorage(STORAGE_KEY_V1);
    if (v1Data) {
      const migrated = SRS.hydrateState(v1Data);
      await saveState(migrated, false);
      return migrated;
    }

    return SRS.createDefaultState();
  }

  async function saveState(state, broadcast = true) {
    const compact = buildCompactStateObj(state);
    const jsonStr = JSON.stringify(compact);

    // Mirror to hafezyar_v2_state for 100% backward compatibility & instant sync read
    try {
      localStorage.setItem(STORAGE_KEY_V2, jsonStr);
    } catch (e) {
      logDiag('localStorage mirror failed: ' + e.message);
    }

    const db = await openIDB();
    await writeToIDB(db, compact);

    if (broadcast) {
      try {
        if (bc) bc.postMessage({ type: 'STATE_UPDATED', ts: Date.now() });
      } catch (e) {}
    }
    return true;
  }

  function pushUndoSnapshot(state) {
    undoStack.push(JSON.stringify(buildCompactStateObj(state)));
    if (undoStack.length > MAX_UNDO_STACK) undoStack.shift();
  }

  function popUndoSnapshot() {
    if (undoStack.length === 0) return null;
    try {
      return SRS.hydrateState(JSON.parse(undoStack.pop()));
    } catch (e) {
      return null;
    }
  }

  function hasUndo() {
    return undoStack.length > 0;
  }

  function parseBackupPayload(rawText) {
    const cleaned = Data.stripCodeFences(rawText);
    if (!cleaned) throw new Error('متنی وارد نشده است.');
    if (new Blob([cleaned]).size > MAX_IMPORT_BYTES) {
      throw new Error('حجم فایل پشتیبان بیش از حد مجاز است.');
    }
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      throw new Error('قالب متن پشتیبان معتبر نیست.');
    }
    if (!parsed || typeof parsed !== 'object' || (!parsed.units && !parsed.pages)) {
      throw new Error('ساختار پشتیبان حافظ‌یار در این متن یافت نشد.');
    }
    return SRS.hydrateState(parsed);
  }

  async function getStorageHealth(state) {
    const jsonStr = JSON.stringify(buildCompactStateObj(state));
    const exactBytes = new Blob([jsonStr]).size;
    const kb = Math.max(1, Math.round((exactBytes / 1024) * 10) / 10);
    let quotaText = 'نامشخص';
    let persisted = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est.quota) {
          const freeMb = Math.round(((est.quota - (est.usage || 0)) / (1024 * 1024)));
          quotaText = freeMb > 1024 ? `${(freeMb / 1024).toFixed(1)} گیگابایت آزاد` : `${freeMb} مگابایت آزاد`;
        }
      }
      if (navigator.storage && navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
    } catch (e) {}
    return {
      engine: storageEngineName,
      sizeKb: kb,
      quotaText,
      persisted,
      corruptBackupDetected,
      logs: diagLogs.slice()
    };
  }

  function subscribeMultiTab(onExternalUpdate) {
    if ('BroadcastChannel' in global) {
      try {
        bc = new BroadcastChannel('hafezyar_quran_sync');
        bc.onmessage = (e) => {
          if (e.data && e.data.type === 'STATE_UPDATED') onExternalUpdate();
        };
      } catch (e) {}
    }
    global.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY_V2) onExternalUpdate();
    });
  }

  function getQuarantinedRaw() {
    try {
      return localStorage.getItem(STORAGE_KEY_CORRUPT) || '';
    } catch (e) {
      return '';
    }
  }

  function clearQuarantine() {
    corruptBackupDetected = false;
    try { localStorage.removeItem(STORAGE_KEY_CORRUPT); } catch (e) {}
  }

  global.HafezYar.Storage = {
    loadInitialState,
    saveState,
    buildCompactStateObj,
    pushUndoSnapshot,
    popUndoSnapshot,
    hasUndo,
    parseBackupPayload,
    getStorageHealth,
    subscribeMultiTab,
    getQuarantinedRaw,
    clearQuarantine,
    logDiag
  };
})(window);
