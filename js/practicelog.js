/* Vokaboom – Übungszeit mitschreiben (für die Übersicht der Lehrperson)
 *
 * Pro Portion und Tag: set.progress.log = { "2026-11-23": { cards: [Sekunden, Antworten, richtig], "g:rain": [...], w: { Wort-ID: [Antworten, falsch, fast] } } }
 * (w = jedes Wort aus den Übungen, seit 15.12.2026 – für «richtig» und «schwierige Wörter» in einem Zeitraum)
 * Zeit: alle 10 Sekunden, solange eine Übung oder ein Spiel offen ist, das Fenster sichtbar ist und das Kind in der
 * letzten Minute etwas getippt oder geklickt hat (wer weggeht, zählt nicht). Einträge älter als 62 Tage fallen weg.
 * Der Log wandert mit dem Übungsstand in die Cloud (vokaboom_progress) – nichts Zusätzliches in der Datenbank.
 */
'use strict';

const PLOG_TICK = 10, PLOG_IDLE = 60000, PLOG_KEEP_DAYS = 62;
const PLOG_MODES = ['cards', 'match', 'write', 'speak', 'dictation', 'test'];
let plogInput = 0, plogTicks = 0;
['pointerdown', 'keydown', 'touchstart', 'input'].forEach((ev) => addEventListener(ev, () => { plogInput = Date.now(); }, { passive: true, capture: true }));

function plogDay(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Eintrag von heute im Log einer Portion (neuer Tag: alte Tage aufräumen) */
function plogToday(set) {
  const p = set.progress = set.progress || {};
  const log = p.log = p.log && typeof p.log === 'object' ? p.log : {};
  const day = plogDay();
  if (!log[day]) {
    const cut = plogDay(Date.now() - PLOG_KEEP_DAYS * 864e5);
    Object.keys(log).forEach((d) => { if (d < cut) delete log[d]; });
    log[day] = {};
  }
  return log[day];
}
function plogBucket(set, key) {
  const t = plogToday(set), b = t[key];
  return Array.isArray(b) && b.length === 3 ? b : (t[key] = [0, 0, 0]);
}
/** Welche Portion und welche Übung ist gerade offen? */
function plogContext() {
  if (typeof ui !== 'object') return null;
  if (PLOG_MODES.includes(ui.view)) return { set: currentSet(), key: ui.view };
  if (ui.view === 'review') return { set: typeof rvItem === 'function' ? rvItem()?.set : null, key: 'review' };
  if (ui.view === 'game' && ui.game) return { set: currentSet(), key: `g:${ui.game}` };
  return null;
}
/** Eine Antwort zählen (aus trackWord und den Spielen) */
function plogAnswer(set, key, ok) {
  if (!set || !key) return;
  try { const b = plogBucket(set, key); b[1]++; if (ok) b[2]++; } catch { /* egal */ }
}
/** Ein Wort zählen (aus trackWord): heute [Antworten, falsch, fast richtig] */
function plogWord(set, wid, result) {
  if (!set || !wid || !result) return;
  try {
    const t = plogToday(set);
    const w = t.w && typeof t.w === 'object' && !Array.isArray(t.w) ? t.w : (t.w = {});
    const b = Array.isArray(w[wid]) && w[wid].length === 3 ? w[wid] : (w[wid] = [0, 0, 0]);
    b[0]++; if (result === 'wrong') b[1]++; if (result === 'almost') b[2]++;
  } catch { /* egal */ }
}
setInterval(() => {
  if (document.hidden || Date.now() - plogInput > PLOG_IDLE) return;
  const c = plogContext();
  if (!c?.set) return;
  plogBucket(c.set, c.key)[0] += PLOG_TICK;
  c.set.updated = Date.now();
  if (++plogTicks % 6 === 0 && typeof saveDB === 'function') saveDB(); // höchstens jede Minute speichern
}, PLOG_TICK * 1000);
addEventListener('pagehide', () => { if (plogTicks && typeof saveNow === 'function') try { saveNow(); } catch { /* egal */ } });

/* ---------- Auswertung (Lehrperson) ---------- */
const PLOG_RANGES = [['today', 'Heute', 1], ['3d', '3 Tage', 3], ['week', 'Woche', 7], ['month', 'Monat', 30]];
const PLOG_LABELS = { cards: 'Lernkarten', match: 'Zuordnen', write: 'Schreiben', speak: 'Aussprechen', dictation: 'Hören & Schreiben', test: 'Test', review: 'Wiederholen' };
function plogLabel(key) {
  if (key.startsWith('g:')) { const g = typeof GAME_BY_ID === 'object' ? GAME_BY_ID[key.slice(2)] : null; return `Spiel: ${g ? g.name : key.slice(2)}`; }
  return PLOG_LABELS[key] || key;
}
/** Tage (YYYY-MM-DD) einer Zeitspanne, heute eingeschlossen */
function plogDays(range) {
  const n = (PLOG_RANGES.find((r) => r[0] === range) || PLOG_RANGES[0])[2];
  return plogDaysN(n);
}
/** die letzten n Tage (1 = nur heute, 2 = gestern und heute …) */
function plogDaysN(n) {
  return new Set(Array.from({ length: Math.max(1, Math.min(PLOG_KEEP_DAYS, n | 0)) }, (_, i) => plogDay(Date.now() - i * 864e5)));
}
/** Wann wurde zuletzt geübt – und wie lange an diesem Tag? Über mehrere Übungsstände (Portionen) eines Kindes: { day, sec } oder null */
function plogLast(list) {
  const per = {};
  for (const p of list) {
    const log = p && p.log && typeof p.log === 'object' ? p.log : {};
    for (const [d, day] of Object.entries(log)) {
      if (!day || typeof day !== 'object') continue;
      let sec = 0, any = false;
      for (const b of Object.values(day)) { if (!Array.isArray(b)) continue; sec += +b[0] || 0; if (b[0] || b[1]) any = true; }
      if (any) per[d] = (per[d] || 0) + sec;
    }
  }
  const day = Object.keys(per).sort().pop();
  return day ? { day, sec: per[day] } : null;
}
/** „heute“, „gestern“, „vor 3 Tagen“, „am 12. Nov.“ */
function plogAgo(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  const n = Math.round((new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - new Date(y, m - 1, d)) / 864e5);
  if (n <= 0) return 'heute';
  if (n === 1) return 'gestern';
  if (n < 7) return `vor ${n} Tagen`;
  return `am ${d}. ${['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'][m - 1]}`;
}
const plogAgoDays = (day) => { const [y, m, d] = String(day).split('-').map(Number); return Math.round((new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - new Date(y, m - 1, d)) / 864e5); };
/** Name einer Zeitspanne: 1 → „heute“, 2 → „seit gestern“, 7 → „in den letzten 7 Tagen“ */
const plogSpanName = (n) => (n <= 1 ? 'heute' : n === 2 ? 'seit gestern' : `in den letzten ${n} Tagen`);
/** „30. Nov. – 1. Dez.“ */
function plogSpanDates(n) {
  const f = (t) => { const d = new Date(t); return `${d.getDate()}. ${['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'][d.getMonth()]}`; };
  return n <= 1 ? f(Date.now()) : `${f(Date.now() - (n - 1) * 864e5)} – ${f(Date.now())}`;
}
/** Summe für einen Übungsstand (eine Portion eines Kindes) in einer Zeitspanne: { sec, n, ok, by: { key: [sec, n, ok] }, days } */
function plogSum(p, days) {
  const out = { sec: 0, n: 0, ok: 0, by: {}, days: 0 };
  const log = p && p.log && typeof p.log === 'object' ? p.log : {};
  for (const [d, day] of Object.entries(log)) {
    if (!days.has(d) || !day || typeof day !== 'object') continue;
    let any = false;
    for (const [k, b] of Object.entries(day)) {
      if (!Array.isArray(b)) continue;
      const t = out.by[k] = out.by[k] || [0, 0, 0];
      t[0] += +b[0] || 0; t[1] += +b[1] || 0; t[2] += +b[2] || 0;
      out.sec += +b[0] || 0; out.n += +b[1] || 0; out.ok += +b[2] || 0;
      if (b[0] || b[1]) any = true;
    }
    if (any) out.days++;
  }
  return out;
}
function plogMin(sec) {
  if (!sec) return '0 Min.';
  const m = Math.round(sec / 60);
  if (m < 1) return '< 1 Min.';
  return m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60 ? `${m % 60} Min.` : ''}`.trim() : `${m} Min.`;
}

/* ---------- Zeitraum (von–bis) ---------- */
const plogDayAdd = (key, n) => { const [y, m, d] = key.split('-').map(Number); return plogDay(new Date(y, m - 1, d + n).getTime()); };
/** alle Tage von … bis … (beide inklusive) */
function plogDaysRange(from, to) {
  const out = new Set();
  for (let d = from; d <= to && out.size < 400; d = plogDayAdd(d, 1)) out.add(d);
  return out;
}
/** Wörter eines Übungsstands in einer Zeitspanne: { by: { wid: [n, falsch, fast] }, n, bad, almost, old } (old: Tage mit Antworten, aber ohne Wortzählung) */
function plogWords(p, days) {
  const out = { by: {}, n: 0, bad: 0, almost: 0, old: 0 };
  const log = p && p.log && typeof p.log === 'object' ? p.log : {};
  for (const [d, day] of Object.entries(log)) {
    if (!days.has(d) || !day || typeof day !== 'object') continue;
    const w = day.w && typeof day.w === 'object' ? day.w : null;
    if (!w) { if (Object.entries(day).some(([k, b]) => Array.isArray(b) && b[1] && !k.startsWith('g:'))) out.old++; continue; }
    for (const [wid, b] of Object.entries(w)) {
      if (!Array.isArray(b)) continue;
      const t = out.by[wid] = out.by[wid] || [0, 0, 0];
      t[0] += +b[0] || 0; t[1] += +b[1] || 0; t[2] += +b[2] || 0;
      out.n += +b[0] || 0; out.bad += +b[1] || 0; out.almost += +b[2] || 0;
    }
  }
  out.acc = out.n ? (out.n - out.bad - out.almost * 0.5) / out.n : null;
  return out;
}
