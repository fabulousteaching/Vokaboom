/* Vokaboom – Vokabelspiele (Schritt 2 einer Portion)
 * Memory, Ballon-Platzen, Blitzrunde, Buchstabensalat, Wortsuchsel, Weck nicht den Drachen, Duell zu zweit.
 * Die Lehrperson kann einzelne Spiele pro Portion ausschalten (set.gamesOff). Spiele zählen NICHT für die
 * Auswertung (kein trackWord) – nur der eigene Rekord wird auf dem Gerät gemerkt (set.progress.games).
 */
'use strict';

const GAMES = [
  { id: 'memory', name: 'Memory', art: '🧠', text: 'Finde die Paare – offen oder verdeckt.', min: 2 },
  { id: 'balloon', name: 'Ballon-Platzen', art: '🎈', text: 'Tippe den richtigen Ballon, bevor er wegfliegt.', min: 3 },
  { id: 'blitz', name: 'Blitzrunde', art: '⚡', text: 'Richtig oder falsch geschrieben? Wisch nach rechts oder links!', min: 2 },
  { id: 'scramble', name: 'Buchstabensalat', art: '🔤', text: 'Hör dir das Wort an und leg die Buchstaben in die Felder.', min: 1 },
  { id: 'search', name: 'Wortsuchsel', art: '🔍', text: 'Finde die Wörter im Buchstabengitter.', min: 3 },
  { id: 'rocket', name: 'Weck nicht den Drachen', art: '🐉', text: 'Errate das Wort Buchstabe für Buchstabe. Jeder Fehler weckt den Drachen ein bisschen mehr …', min: 1 },
  { id: 'duel', name: 'Duell zu zweit', art: '⚔️', text: 'Zwei Kinder, ein Gerät: Wer tippt schneller?', min: 4 },
  { id: 'rain', name: 'Wörterregen', art: '🌧️', text: 'Antippen oder eintippen, bevor der Regentropfen ins Wasser fällt. Vom Nieseln bis zum Gewitter.', min: 3 },
  { id: 'fish', name: 'Angeln', art: '🎣', text: 'Dein Avatar angelt: Fang den Fisch mit dem richtigen Wort – sonst landest du im Wasser!', min: 3 },
  { id: 'bridge', name: 'Brückenbau', art: '🌉', text: 'Jedes richtige Wort ist ein Brett – bau die Brücke, damit dein Avatar hinüberkommt.', min: 4 },
  { id: 'potion', name: 'Zaubertrank', art: '🧪', text: 'Mix mit deinem Avatar Zaubertränke aus den richtigen Wörtern – jedes Mal passiert etwas anderes!', min: 4 },
  { id: 'detective', name: 'Hör-Detektiv', art: '🕵️', text: 'Hör genau hin und finde die passende Karte – 10 Fälle in deiner Akte.', min: 4 },
  { id: 'snake', name: 'Wortschlange', art: '🐍', text: 'Friss die richtigen Wörter und werde immer länger.', min: 3 },
  { id: 'runner', name: 'Welten-Lauf', art: '🏃', text: 'Renn mit deinem Avatar durch fünf Welten und lauf durch das richtige Wort.', min: 3 },
];
const GAME_BY_ID = Object.fromEntries(GAMES.map((g) => [g.id, g]));
/* Spielsperre der Lehrperson (Klasse → Portionen → Spiele sperren; in den Klassen-Einstellungen):
   settings.lock = { m: 'all' | 'some', g: [Spiel-IDs] } für die ganze Klasse,
   settings.kidLock = { "<Benutzername>": { m, g } } für einzelne Kinder (zusätzlich zur Klasse). */
function gameLockOf(settings, username) {
  const st = settings || {}, out = new Set();
  const add = (l) => { if (!l || typeof l !== 'object') return false; if (l.m === 'all') return true; if (l.m === 'some' && Array.isArray(l.g)) l.g.forEach((x) => out.add(x)); return false; };
  if (add(st.lock)) return 'all';
  if (username && add(st.kidLock?.[username])) return 'all';
  return out;
}
const kidGameLock = () => (typeof isKid === 'function' && isKid() ? gameLockOf(kid.clsSettings, kid.username) : new Set());
const gamesAllLocked = () => kidGameLock() === 'all';
const gamesOn = (set) => { const lk = kidGameLock(); if (lk === 'all') return []; return GAMES.filter((g) => !(set?.gamesOff || []).includes(g.id) && !lk.has(g.id)); };

/* ---------- Hilfen ---------- */
const G = { id: '', timers: [], raf: 0, keys: null, s: {} };
/** Kamera-Moment: das Spielfeld zoomt kurz auf (x, y) und wieder zurück. Alle Ebenen (3D, Avatar, Texte) zoomen gemeinsam,
 *  das Spielfeld selbst bleibt gleich gross (nichts überdeckt die Anzeige darüber). */
function stageZoom(stage, x, y, k = 1.12, ms = 2000) {
  if (!stage || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (const ch of stage.children) {
    if (!ch.animate) continue;
    ch.style.transformOrigin = `${x - ch.offsetLeft}px ${y - ch.offsetTop}px`;
    ch.animate([{ scale: '1' }, { scale: String(k), offset: 0.3 }, { scale: String(k), offset: 0.7 }, { scale: '1' }], { duration: ms, easing: 'cubic-bezier(.4,0,.2,1)' });
  }
}
function stopGame() {
  if (typeof ambStop === 'function') ambStop();
  if (G.runner) { try { G.runner.dispose(); } catch (e) { console.warn(e); } G.runner = null; }
  ['rainCleanup', 'wsCleanup', 'fishCleanup', 'bridgeCleanup', 'detCleanup', 'gavCleanup', 's3Cleanup'].forEach((k) => { if (G[k]) { try { G[k](); } catch (e) { console.warn(e); } G[k] = null; } });
  G.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
  G.timers = [];
  cancelAnimationFrame(G.raf);
  if (G.keys) { document.removeEventListener('keydown', G.keys); G.keys = null; }
}
const gLater = (fn, ms) => { const t = setTimeout(fn, ms); G.timers.push(t); return t; };
const gEvery = (fn, ms) => { const t = setInterval(fn, ms); G.timers.push(t); return t; };
const gameWords = (set) => set.words.filter((w) => w.foreign && w.foreign.trim());
/** Die Form, die im Spiel vorkommt: erste Variante, ohne Klammern */
const gameForm = (w) => stripParens(answerAlts(w.foreign)[0] || w.foreign).replace(/\s+/g, ' ').trim();
/** Hinweis: Bild, sonst das deutsche Wort */
function gamePrompt(set, w, cls = '') {
  if (hasPicture(w, set.lang)) return `<div class="g-prompt ${cls}">${picHTML(w, set.lang, 'card-pic')}${w.german ? `<span class="g-de" lang="de">${esc(w.german)}</span>` : ''}</div>`;
  return `<div class="g-prompt ${cls}"><span class="g-de big" lang="de">${esc(w.german || '?')}</span></div>`;
}
/**
 * Welches Wort kommt als Nächstes? Für alle Spiele gleich:
 * - zuerst alle Wörter, die noch nicht richtig waren (gemischt)
 * - falsche kommen nach 2–4 anderen Wörtern zufällig nochmal dran
 * - richtige erst wieder, wenn alle anderen durch sind (falls noch Zeit ist)
 */
function makePicker(items) {
  return { fresh: shuffle(items.slice()), wrong: [], right: [], turn: 0, last: null };
}
function pickNext(pk) {
  pk.turn++;
  const avoid = (list) => (list.length > 1 ? list.filter((x) => x !== pk.last) : list);
  const due = avoid(pk.wrong.filter((x) => x.due <= pk.turn).map((x) => x.item));
  let item;
  if (due.length && (!pk.fresh.length || Math.random() < 0.6)) item = due[Math.floor(Math.random() * due.length)];
  else if (pk.fresh.length) {
    let i = pk.fresh.length - 1;
    if (pk.fresh[i] === pk.last && i > 0) i--;
    item = pk.fresh.splice(i, 1)[0];
  } else if (pk.wrong.length) {
    const soon = avoid(pk.wrong.slice().sort((a, b) => a.due - b.due).map((x) => x.item));
    item = soon[0];
  } else if (pk.right.length) {
    pk.fresh = shuffle(pk.right); pk.right = []; // alle richtig: jetzt dürfen sie nochmal kommen
    return pickNext(pk);
  } else item = pk.last;
  pk.wrong = pk.wrong.filter((x) => x.item !== item);
  pk.right = pk.right.filter((x) => x !== item);
  pk.last = item;
  return item;
}
/**
 * Spiele zählen für die Vergessenskurve (Wiederholen, js/review.js) – nicht für die Auswertung der Lehrperson.
 * result: 'correct' | 'almost' | 'wrong'
 */
function gameSrs(w, result) {
  const set = typeof currentSet === 'function' ? currentSet() : null;
  if (!set || !w?.id || typeof srsUpdate !== 'function' || !set.words.some((x) => x.id === w.id)) return;
  set.progress = set.progress || {};
  const words = set.progress.words = set.progress.words || {};
  const s = words[w.id] = words[w.id] || { n: 0, bad: 0, almost: 0 };
  srsUpdate(s, 'game', result);
  if (typeof plogAnswer === 'function' && ui.game) plogAnswer(set, `g:${ui.game}`, result === 'correct'); // Übersicht der Lehrperson
  set.updated = Date.now();
  saveDB();
}
function markResult(pk, item, ok, srs) {
  if (!pk || item == null) return;
  pk.wrong = pk.wrong.filter((x) => x.item !== item);
  pk.right = pk.right.filter((x) => x !== item);
  if (ok) pk.right.push(item);
  else pk.wrong.push({ item, due: pk.turn + 2 + Math.floor(Math.random() * 3) });
  if (srs !== false) gameSrs(item, srs || (ok ? 'correct' : 'wrong')); // Spiele zählen für die Vergessenskurve
}
function gameRecord(set, id, score) {
  gameTicketUsed(); // Runde fertig: „Nochmal“ kostet wieder
  const p = set.progress = set.progress || {};
  const g = p.games = p.games || {};
  const prev = g[id]?.best || 0;
  g[id] = { best: Math.max(prev, score), last: score, date: Date.now() };
  saveDB(); // nicht set.updated: zählt nicht als Übung
  if (score > 0 && typeof avatarEarnPoints === 'function') avatarEarnPoints(1, null, 'game'); // fertig gespielt: 1 Punkt für Münzen
  return score > prev;
}
/* Spielfeld so gross wie möglich (wie in Teilmal): Höhe = Fenster − alles darüber − alles darunter, nichts scrollt.
   Während des Spiels verschwinden Titel und breite Ränder (CSS: html.playing). */
const VB_FIT = '.rn, .balloon-sky';
let vbFitRaf = 0, vbFitSeen = null;
const vbFitRO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => vbFit()) : null;
function vbFit() {
  cancelAnimationFrame(vbFitRaf);
  vbFitRaf = requestAnimationFrame(() => {
    const v = document.getElementById('view');
    if (v && vbFitRO && vbFitSeen !== v) { vbFitRO.observe(v); vbFitRO.observe(document.body); vbFitSeen = v; }
    const sec = document.querySelector('#view > .mode.game-mode');
    const st = sec?.querySelector(VB_FIT);
    const playing = !!st && !sec.querySelector('.game-end');
    document.documentElement.classList.toggle('playing', playing);
    if (!playing) return;
    const r = st.getBoundingClientRect(), sr = sec.getBoundingClientRect();
    const below = (sr.bottom - r.bottom) + parseFloat(getComputedStyle(v).paddingBottom || 0) + 4;
    const h = Math.max(320, Math.floor(innerHeight - (r.top + scrollY) - below));
    if (Math.abs(r.height - h) > 1) st.style.height = `${h}px`;
  });
}
window.addEventListener('resize', vbFit);
function gameShell(title, inner) {
  vbFit(); setTimeout(vbFit, 350); setTimeout(vbFit, 1200);
  return `<section class="mode game-mode game-${G.id}">
    <div class="mode-bar"><h1 class="mode-title">${esc(title)}</h1></div>
    <div class="game-area" id="game-area">${inner}</div>
  </section>`;
}
function gameEndHTML(title, line, again = 'game-again') {
  return `<div class="test-card game-end">
    <div class="game-end-art" aria-hidden="true">🏆</div>
    <h2>${title}</h2><p class="lead">${line}</p>
    <div class="row center"><button class="btn primary" data-action="${again}">${icon('shuffle')} Nochmal</button>
      <button class="btn ghost" data-action="games">Anderes Spiel</button></div>
  </div>`;
}

/* ---------- Übersicht ---------- */
function openGames() {
  const set = currentSet();
  if (!set) return;
  go('games');
}
/* ---------- Spielen kostet Münzen (wie in Teilmal): Kinder verdienen sie beim Üben ---------- */
const GAME_COST = 1;
const gamesFree = () => !isKid() && !(typeof kidGate === 'function' && kidGate()); // Lehrpersonen und Gäste: gratis zum Ausprobieren (nicht auf Schüler-Geräten)
const gameCoins = () => (typeof AV === 'object' && AV.state ? AV.state.coins || 0 : 0);
const canPlayGame = () => gamesFree() || gameCoins() >= GAME_COST;
/** Münze bezahlen, bevor ein Spiel beginnt. Liefert true, wenn gespielt werden darf. */
async function gamePay(id) {
  const set0 = currentSet();
  if (set0 && !gamesOn(set0).some((g) => g.id === id)) { toast('🔒 Dieses Spiel ist gerade gesperrt.', 'bad'); return false; }
  if (gamesFree()) return true;
  if (gameCoins() < GAME_COST) { toast(`Dir fehlt eine Münze. Üben bringt Münzen! (${GAME_BY_ID[id]?.name || 'Spiel'} kostet ${GAME_COST})`, 'bad'); return false; }
  let r = 'local';
  if (typeof w3PayGame === 'function') { try { r = await w3PayGame(GAME_COST, `spiel ${id}`); } catch { r = 'local'; } }
  if (r === 'poor') { toast('Dir fehlt eine Münze. Üben bringt Münzen!', 'bad'); return false; }
  if (r === 'local' && AV.state) { AV.state.coins = Math.max(0, (AV.state.coins || 0) - GAME_COST); try { avSave?.(); } catch { /* egal */ } }
  if (typeof avCoinUI === 'function') avCoinUI();
  return true;
}
/* Jede Runde kostet: Beim Öffnen eines Spiels wird bezahlt (G.ticket). Ist die Runde fertig (gameRecord), ist das
   Ticket verbraucht – „Nochmal“, eine andere Stufe usw. kosten dann wieder eine Münze. Lehrpersonen spielen gratis. */
const GAME_PLAY_ACTIONS = new Set(['game-again', 'br-next', 'rain-start', 'fish-level', 'bl-level', 'blitz-level', 'rn-go', 'ws-mode', 'match-variant']);
function gameTicketUsed() { G.ticket = false; }
/** Vor einem Start-Knopf: gibt es noch ein Ticket? Sonst bezahlen. Liefert true, wenn gespielt werden darf. */
async function gameTicketCheck(action) {
  if (!GAME_PLAY_ACTIONS.has(action) || gamesFree()) return true;
  if (!(ui.view === 'game' || ui.view === 'match')) return true;
  if (G.ticket) return true;
  const id = ui.view === 'match' ? 'memory' : ui.game;
  if (!(await gamePay(id))) return false;
  G.ticket = true;
  return true;
}
/** Spiel-Kacheln (Portion-Seite und Spiele-Übersicht) mit Preis */
function gameTilesHTML(set) {
  const n = gameWords(set).length, list = gamesOn(set), best = set.progress?.games || {}, free = gamesFree(), can = canPlayGame();
  if (!list.length) return `<p class="empty">${gamesAllLocked() ? '🔒 Deine Lehrperson hat die Spiele gerade gesperrt. Üben geht weiter!' : 'Für diese Portion sind keine Spiele eingeschaltet.'}</p>`;
  return `<div class="game-grid">${list.map((g) => {
    const ok = n >= g.min;
    return `<button class="game-tile ${!can ? 'locked' : ''}" data-action="game-open" data-game="${g.id}" ${ok ? '' : 'disabled'}>
      <span class="game-art" aria-hidden="true">${g.art}</span>
      <strong>${esc(g.name)}</strong>
      <small>${ok ? esc(g.text) : `Dafür braucht es mindestens ${g.min} Vokabeln.`}</small>
      <span class="game-foot">${best[g.id]?.best ? `<span class="game-best">Rekord ${best[g.id].best}</span>` : '<span></span>'}${free ? '' : `<span class="game-cost" title="Kostet ${GAME_COST} Münze">${typeof AV_COIN_SVG === 'string' ? AV_COIN_SVG : '🪙'}${GAME_COST}</span>`}</span>
    </button>`;
  }).join('')}</div>`;
}
function renderGames() {
  const set = currentSet();
  $('#view').innerHTML = `<section class="mode games-hub">
    <div class="mode-bar"><h1 class="mode-title">Vokabelspiele</h1></div>
    <p class="hint">${gamesFree() ? 'Für Lehrpersonen gratis zum Ausprobieren.' : `Jedes Spiel kostet ${GAME_COST} Münze. Münzen verdienst du beim Üben.`}</p>
    ${gameTilesHTML(set)}
  </section>`;
}
function openGame(id) {
  const set = currentSet();
  if (!set || !GAME_BY_ID[id]) return;
  if (!gamesOn(set).some((g) => g.id === id)) { toast('🔒 Dieses Spiel ist gerade gesperrt.', 'bad'); return; }
  if (id === 'memory') { startMode('match'); return; }
  stopGame();
  go('game', { game: id });
}
function renderGame() {
  const set = currentSet();
  stopGame();
  G.id = ui.game;
  G.s = {};
  const fn = { balloon: startBalloon, blitz: startBlitz, scramble: startScramble, search: startSearch, rocket: startRocket, duel: startDuel, runner: startRunnerGame, rain: startRain, snake: startSnakeGame, fish: startFishing, bridge: startBridge, potion: startPotion, detective: startDetective }[ui.game];
  if (!fn) { go('games'); return; }
  fn(set);
}

/* =========================================================
   Blitzrunde: Wort richtig oder falsch geschrieben? 60 Sekunden
   Stufe 1: wischen (rechts = richtig, links = falsch). Stufe 2: Fehlerstelle antippen oder „richtig“ anhaken.
   ========================================================= */
/* Typische Fehler (zuerst die häufigen, wie sie Deutschschweizer Kinder machen), dann seltenere.
   Jede Regel: [Muster, Ersatz] – ersetzt eine Stelle im Wort. */
const TYPO_RULES = {
  en: {
    common: [
      [/([bcdfglmnprstz])\1/g, '$1'],          // Doppelbuchstabe vergessen: dinner → diner
      [/([aeiou])([bdglmnprt])(?=[aeiouy])/g, '$1$2$2'], // Doppelbuchstabe zu viel: later → latter
      [/ie/g, 'ei'], [/ei/g, 'ie'],
      [/^kn/g, 'n'], [/^wr/g, 'r'], [/mb$/g, 'm'], [/^wh/g, 'w'], [/ght/g, 'gt'], [/gh$/g, ''],
      [/sh/g, 'sch'], [/ck/g, 'k'], [/ph/g, 'f'], [/th/g, 't'],
      [/^v/g, 'w'], [/([aeiou])v/g, '$1w'], [/^w(?=[aeiou])/g, 'v'],
      [/ea/g, 'ee'], [/ee/g, 'ea'], [/ou/g, 'ow'], [/ow/g, 'ou'], [/oo/g, 'u'],
      [/y$/g, 'i'], [/ey$/g, 'y'], [/c(?=[aou])/g, 'k'], [/([aeiou])s(?=[aeiou])/g, '$1z'], [/qu/g, 'kw'],
      [/er$/g, 'a'], [/ture$/g, 'tscher'], [/tion$/g, 'shion'], [/e$/g, ''],
    ],
    rare: [[/a/g, 'e'], [/e/g, 'a'], [/i/g, 'e'], [/o/g, 'u'], [/u/g, 'o']],
  },
  fr: {
    common: [
      [/é/g, 'e'], [/é/g, 'è'], [/è/g, 'é'], [/ê/g, 'e'], [/ê/g, 'è'], [/à/g, 'a'], [/â/g, 'a'], [/ç/g, 'c'], [/î/g, 'i'], [/ô/g, 'o'], [/û/g, 'u'],
      [/e(?=[^aeiouéèê\s]*$)/g, 'é'],          // Akzent zu viel
      [/([^aeiouéèê\s])$/g, ''],                 // stumme Endung vergessen: chat → cha
      [/e$/g, ''], [/s$/g, ''], [/([ai])$/g, '$1e'],
      [/eau/g, 'au'], [/eau/g, 'o'], [/au/g, 'o'], [/ou/g, 'u'], [/oi/g, 'oa'], [/ai/g, 'è'], [/ai/g, 'ä'],
      [/an/g, 'en'], [/en/g, 'an'], [/qu/g, 'k'], [/ch/g, 'sch'], [/gn/g, 'nj'], [/ph/g, 'f'], [/ill/g, 'ij'],
      [/([lmnprst])\1/g, '$1'], [/([aeiouéè])([lmnprst])(?=[aeiouée])/g, '$1$2$2'],
      [/c(?=[aou])/g, 'k'], [/g(?=[ei])/g, 'j'], [/x$/g, 's'],
    ],
    rare: [[/a/g, 'e'], [/i/g, 'e'], [/o/g, 'u'], [/u/g, 'ou']],
  },
};
const ARTICLE_START = /^(the |a |an |to |le |la |les |un |une |des |du |se |l['’]|d['’])/i;
/** Welche Stelle ist anders? [Anfang, Ende] im neuen Wort (Anfang = Ende: Buchstabe fehlt dort) */
function diffRange(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return [i, b.length - j];
}
/** Fehler einbauen: { shown, hs, he } (falsche Stelle im gezeigten Wort) oder null */
function misspellPro(word, lang, rareShare = 0.25) {
  const art = (word.match(ARTICLE_START) || [''])[0].length;
  const body = word.slice(art);
  const rules = TYPO_RULES[lang === 'fr' ? 'fr' : 'en'];
  const cands = (list) => {
    const out = [];
    for (const [re, rep] of list) {
      for (const m of body.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) {
        const r = m[0].replace(new RegExp(re.source, re.flags.replace('g', '')), rep);
        if (r === m[0]) continue;
        const i = m.index;
        const nb = body.slice(0, i) + r + body.slice(i + m[0].length);
        if (!/\p{L}/u.test(nb) || nb.length < 2 || nb === body) continue;
        const [a, b] = diffRange(body, nb); // genau die geänderte Stelle
        out.push({ shown: word.slice(0, art) + nb, hs: art + a, he: art + b });
      }
    }
    return out;
  };
  // seltenere Fehler: zwei Buchstaben vertauschen oder Selbstlaut tauschen
  const rareSwap = () => {
    const out = [];
    for (let i = 0; i < body.length - 1; i++) {
      if (/\p{L}/u.test(body[i]) && /\p{L}/u.test(body[i + 1]) && body[i] !== body[i + 1]) {
        out.push({ shown: word.slice(0, art) + body.slice(0, i) + body[i + 1] + body[i] + body.slice(i + 2), hs: art + i, he: art + i + 2 });
      }
    }
    return out;
  };
  const ok = (c) => c.shown.toLowerCase() !== word.toLowerCase();
  const common = cands(rules.common).filter(ok);
  const rare = [...cands(rules.rare), ...rareSwap()].filter(ok);
  const pickFrom = Math.random() < rareShare && rare.length ? rare : (common.length ? common : rare);
  return pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : null;
}
/** Kurzform für andere Spiele: nur der falsche Text */
const misspell = (word, lang) => misspellPro(word, lang)?.shown || null;

function startBlitz(set) {
  G.s.level = G.s.level || 0;
  $('#view').innerHTML = gameShell('Blitzrunde', `<div class="test-card setup choose-card">
    <h2>Welche Stufe?</h2>
    <div class="choose-grid">
      <button class="choose-tile" data-action="blitz-level" data-level="1"><span class="choose-demo big-emoji" aria-hidden="true">👈 👉</span>
        <strong>Stufe 1: Richtig oder falsch?</strong><small>Richtig geschrieben → nach rechts wischen. Falsch geschrieben → nach links.</small></button>
      <button class="choose-tile" data-action="blitz-level" data-level="2"><span class="choose-demo big-emoji" aria-hidden="true">🔍</span>
        <strong>Stufe 2: Wo ist der Fehler?</strong><small>Tippe auf die falsche Stelle im Wort – oder hake „richtig geschrieben“ an.</small></button>
    </div></div>`);
}
function blitzBegin(set, level) {
  const words = gameWords(set).map(gameForm).filter((f) => f.length >= 2 && f.length <= 30);
  Object.assign(G.s, { level, words, pk: makePicker(words), score: 0, wrong: 0, end: Date.now() + 60000, card: null, busy: false, done: false, hist: [], fresh: 0, streak: 0, pauseAt: 0 });
  $('#view').innerHTML = gameShell('Blitzrunde', `
    <div class="blitz-top"><span class="blitz-score" id="blitz-score">0 Punkte</span><span class="blitz-time-wrap"><span class="blitz-time" id="blitz-time">60</span><span class="blitz-bonus" id="blitz-bonus" aria-live="polite"></span></span></div>
    <div class="progress"><div class="progress-fill" id="blitz-bar" style="width:100%"></div></div>
    <p class="hint center">${level === 1 ? 'Richtig geschrieben → nach <strong>rechts</strong> wischen. Falsch geschrieben → nach <strong>links</strong>.' : 'Tippe auf die <strong>falsche Stelle</strong> im Wort – oder auf <strong>„Richtig geschrieben“</strong>.'}</p>
    <div class="blitz-stage" id="blitz-stage"></div>
    <div class="blitz-buttons ${level === 2 ? 'one' : ''}">
      ${level === 1 ? `<button class="btn big blitz-no" data-action="blitz-answer" data-v="0">${icon('left')} Falsch</button>` : ''}
      <button class="btn big blitz-yes" data-action="blitz-answer" data-v="1">${level === 1 ? `Richtig ${icon('right')}` : `${icon('check')} Richtig geschrieben`}</button>
    </div>`);
  G.keys = (e) => { if (G.s.level === 1 && e.key === 'ArrowLeft') blitzAnswer(false); if (e.key === 'ArrowRight' || (G.s.level === 2 && e.key === 'Enter')) blitzAnswer(true); };
  document.addEventListener('keydown', G.keys);
  gEvery(() => {
    const left = Math.max(0, G.s.end - (G.s.pauseAt || Date.now()));
    const t = $('#blitz-time'), b = $('#blitz-bar');
    if (t) t.textContent = Math.ceil(left / 1000);
    if (b) b.style.width = `${Math.min(100, left / 600).toFixed(1)}%`;
    if (!left && !G.s.busy && !G.s.pauseAt) blitzFinish(set);
  }, 200);
  blitzNext(set);
}
/** Gute Mischung: etwa halb-halb, aber nie mehr als zwei Mal hintereinander gleich */
function blitzNextIsRight() {
  const h = G.s.hist;
  if (h.length >= 2 && h[h.length - 1] === h[h.length - 2]) return !h[h.length - 1];
  const rights = h.filter(Boolean).length;
  const bias = h.length ? 0.5 + (h.length / 2 - rights) * 0.08 : 0.5; // zieht Richtung 50 %
  return Math.random() < Math.min(0.8, Math.max(0.2, bias));
}
function blitzNext(set) {
  const s = G.s;
  if (s.done) return;
  if (s.pauseAt) { s.end += Date.now() - s.pauseAt; s.pauseAt = 0; } // Uhr stand still, solange die Auflösung zu sehen war
  document.activeElement?.blur?.(); // kein Knopf bleibt von der letzten Runde angewählt
  if (Date.now() >= s.end) { blitzFinish(set); return; }
  const right = pickNext(s.pk);
  let wantRight = blitzNextIsRight();
  // Zuerst häufige Fehler, später ab und zu auch seltenere
  const err = wantRight ? null : misspellPro(right, set.lang, s.fresh < 6 ? 0.1 : 0.3);
  if (!err) wantRight = true;
  s.hist.push(wantRight);
  s.fresh++;
  s.card = { right, shown: err ? err.shown : right, ok: wantRight, hs: err?.hs ?? -1, he: err?.he ?? -1 };
  s.busy = false;
  const st = $('#blitz-stage');
  if (!st) return;
  const letters = [...s.card.shown];
  st.innerHTML = `<div class="blitz-card ${s.level === 2 ? 'tap' : ''}" id="blitz-card" lang="${set.lang}">${s.level === 2
    ? letters.map((c, i) => (c === ' ' ? '<span class="bl-gap"> </span>' : `<button class="bl-ch" data-action="blitz-tap" data-i="${i}">${esc(c)}</button>`)).join('')
    : esc(s.card.shown)}</div><div class="blitz-fix" id="blitz-fix"></div>`;
  if (s.level === 1) bindBlitzSwipe();
}
function bindBlitzSwipe() {
  const el = $('#blitz-card');
  if (!el) return;
  let x0 = null, dx = 0;
  el.addEventListener('pointerdown', (e) => { if (G.s.busy) return; x0 = e.clientX; dx = 0; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); });
  el.addEventListener('pointermove', (e) => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    el.classList.toggle('tint-yes', dx > 40); el.classList.toggle('tint-no', dx < -40);
  });
  const up = () => {
    if (x0 == null) return;
    x0 = null; el.classList.remove('dragging', 'tint-yes', 'tint-no');
    el.style.transform = '';
    if (Math.abs(dx) > 80) blitzAnswer(dx > 0);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
/** Auflösung zeigen: richtiges Wort leuchtet grün; falsches Wort: Fehlerstelle rot, darunter das richtige Wort grün */
function blitzShow(good) {
  const s = G.s, c = s.card;
  const el = $('#blitz-card'), fix = $('#blitz-fix');
  if (!el) return;
  if (c.ok) {
    el.innerHTML = esc(c.shown);
    el.className = 'blitz-card shown right';
    if (fix) fix.innerHTML = good ? '' : '<span class="muted">Das war richtig geschrieben.</span>';
  } else {
    const t = c.shown;
    const a = Math.max(0, Math.min(c.hs, t.length)), b = Math.max(a, Math.min(c.he, t.length));
    // Buchstabe fehlt: rote Markierung genau an der Lücke; sonst die falschen Buchstaben rot
    el.innerHTML = b > a ? `${esc(t.slice(0, a))}<mark class="bl-err">${esc(t.slice(a, b))}</mark>${esc(t.slice(b))}`
      : `${esc(t.slice(0, a))}<mark class="bl-err bl-missing" title="Hier fehlt etwas">‸</mark>${esc(t.slice(a))}`;
    el.className = 'blitz-card shown wrongword';
    if (fix) fix.innerHTML = `<span class="bl-correct" lang="${currentSet().lang}">${esc(c.right)}</span>`;
  }
}
const BLITZ_BONUS = 2000; // je 3 richtige Antworten hintereinander: 2 Sekunden mehr
function blitzScore(good) {
  const s = G.s;
  markResult(s.pk, s.card?.right, good);
  document.activeElement?.blur?.();
  if (good) {
    s.score++; sfx.good();
    s.streak = (s.streak || 0) + 1;
    if (s.streak % 3 === 0) { // 3, 6, 9 … richtig in Folge
      s.end += BLITZ_BONUS;
      const bo = $('#blitz-bonus'); if (bo) { bo.textContent = '3 in Folge: +2 s'; bo.classList.remove('show'); void bo.offsetWidth; bo.classList.add('show'); }
    }
  } else { s.wrong++; s.streak = 0; sfx.bad(); }
  const sc = $('#blitz-score'); if (sc) sc.textContent = `${s.score} ${s.score === 1 ? 'Punkt' : 'Punkte'}`;
  blitzShow(good);
  s.pauseAt = Date.now(); // die Auflösung kostet keine Zeit
  // richtig geschriebenes Wort 2–3 Sekunden zeigen (bei Fehlern etwas länger)
  gLater(() => blitzNext(currentSet()), good ? 2000 : 2800);
}
function blitzAnswer(saysRight) {
  const s = G.s;
  if (!s.card || s.busy || s.done) return;
  s.busy = true;
  blitzScore(saysRight === s.card.ok);
}
/** Stufe 2: Buchstabe angetippt */
function blitzTap(i) {
  const s = G.s;
  if (!s.card || s.busy || s.done) return;
  s.busy = true;
  const c = s.card;
  // Getroffen, wenn die angetippte Stelle im Fehler liegt (bei weggelassenem Buchstaben auch direkt daneben)
  const hit = !c.ok && (c.he > c.hs ? i >= c.hs && i < c.he : i >= c.hs - 1 && i <= c.hs);
  $(`.bl-ch[data-i="${i}"]`)?.classList.add(hit ? 'hit' : 'miss');
  blitzScore(hit);
}
function blitzFinish(set) {
  const s = G.s;
  if (s.done) return;
  s.done = true;
  stopGame();
  const key = s.level === 2 ? 'blitz2' : 'blitz';
  const rec = gameRecord(set, key, s.score);
  sfx.win(); if (rec && s.score) confetti();
  const a = $('#game-area');
  if (a) a.innerHTML = gameEndHTML(rec && s.score ? 'Neuer Rekord!' : 'Zeit um!', `${s.score} richtig, ${s.wrong} daneben. Dein Rekord in Stufe ${s.level}: ${set.progress.games[key].best}.`);
}

/* =========================================================
   Buchstabensalat: Aufnahme anhören, Buchstaben in die Felder legen
   ========================================================= */
const isLetter = (c) => /[\p{L}\p{N}]/u.test(c);
function startScramble(set) {
  const words = gameWords(set).filter((w) => { const f = gameForm(w); return f.replace(/[^\p{L}]/gu, '').length >= 2 && f.length <= 24; });
  Object.assign(G.s, { words, pk: makePicker(words), total: Math.min(10, words.length), i: 0, solved: 0, hints: 0 });
  $('#view').innerHTML = gameShell('Buchstabensalat', '<div id="scr"></div>');
  scrambleWord(set);
}
function scrambleWord(set) {
  const s = G.s;
  const box = $('#scr');
  if (!box) return;
  if (s.i >= s.total) {
    const rec = gameRecord(set, 'scramble', s.solved);
    sfx.win(); confetti();
    box.innerHTML = gameEndHTML('Super gemacht!', `${s.solved} von ${s.total} Wörtern gelegt${s.hints ? `, ${s.hints} Tipp${s.hints === 1 ? '' : 's'} benutzt` : ''}.${rec ? ' Neuer Rekord!' : ''}`);
    return;
  }
  const w = pickNext(s.pk);
  const target = [...gameForm(w)];
  const slots = target.map((c) => (isLetter(c) ? { want: c, tile: null } : { fixed: c }));
  let tiles = target.filter(isLetter).map((c, k) => ({ id: k, c, used: false }));
  for (let t = 0; t < 10; t++) { tiles = shuffle(tiles); if (tiles.map((x) => x.c).join('') !== target.filter(isLetter).join('') || tiles.length < 3) break; }
  Object.assign(s, { w, slots, tiles, checked: false, missed: false });
  box.innerHTML = `<div class="test-card scramble-card">
    <p class="progress-label"><span>Wort ${s.i + 1} von ${s.total}</span></p>
    <div class="row center"><button class="btn primary round" data-action="scr-play" aria-label="Wort anhören">${icon('speaker', 'big')}</button>
      <button class="btn ghost small" data-action="scr-play" data-slow="1">${icon('snail')} Langsam</button></div>
    ${w.german ? `<p class="g-word-de center" lang="de">${esc(w.german)}</p>` : ''}
    <div class="scr-slots" id="scr-slots" lang="${set.lang}"></div>
    <div class="scr-tiles" id="scr-tiles" lang="${set.lang}"></div>
    <div class="row center"><button class="btn ghost small" data-action="scr-skip">Überspringen</button></div>
    <div id="scr-fb" class="feedback" aria-live="polite"></div>
  </div>`;
  scrambleDraw();
}
function scrambleDraw() {
  const s = G.s;
  const sl = $('#scr-slots'), tl = $('#scr-tiles');
  if (!sl || !tl) return;
  sl.innerHTML = s.slots.map((x, k) => (x.fixed != null
    ? `<span class="scr-fixed ${x.fixed === ' ' ? 'gap' : ''}">${x.fixed === ' ' ? '' : esc(x.fixed)}</span>`
    : `<button class="scr-slot ${x.tile ? 'full' : ''} ${x.state || ''}" data-action="scr-slot" data-k="${k}" aria-label="${x.tile ? `Buchstabe ${esc(x.tile.c)} zurücklegen` : 'leeres Feld'}">${x.tile ? esc(x.tile.c) : ''}</button>`)).join('');
  tl.innerHTML = s.tiles.map((t) => `<button class="scr-tile" data-action="scr-tile" data-id="${t.id}" ${t.used ? 'disabled' : ''}>${t.used ? '' : esc(t.c)}</button>`).join('');
  scrambleHyphens();
}
/** Geht ein Wort auf der nächsten Zeile weiter, steht am Zeilenende ein Bindestrich */
function scrambleHyphens() {
  const kids = [...($('#scr-slots')?.children || [])];
  kids.forEach((el) => el.classList.remove('hy'));
  for (let i = 1; i < kids.length; i++) {
    const a = kids[i - 1], b = kids[i];
    if (a.classList.contains('gap') || b.classList.contains('gap')) continue;
    if (b.offsetTop > a.offsetTop + 4) a.classList.add('hy');
  }
}
function scrambleTile(id) {
  const s = G.s;
  const t = s.tiles.find((x) => x.id === id);
  const slot = s.slots.find((x) => x.fixed == null && !x.tile);
  if (!t || t.used || !slot) return;
  t.used = true; slot.tile = t;
  s.slots.forEach((x) => { delete x.state; });
  sfx.flip();
  scrambleDraw();
  if (s.slots.every((x) => x.fixed != null || x.tile)) scrambleCheck();
}
function scrambleSlot(k) {
  const s = G.s;
  const x = s.slots[k];
  if (!x || !x.tile || x.locked) return;
  x.tile.used = false; x.tile = null;
  s.slots.forEach((y) => { delete y.state; });
  scrambleDraw();
}
function scrambleCheck() {
  const s = G.s;
  const ok = s.slots.every((x) => x.fixed != null || x.tile.c === x.want);
  if (ok) {
    s.solved++;
    markResult(s.pk, s.w, !s.missed);
    s.slots.forEach((x) => { if (x.fixed == null) x.state = 'good'; });
    scrambleDraw(); sfx.good();
    const fb = $('#scr-fb'); if (fb) fb.innerHTML = `<div class="banner good">${icon('check')}<div><strong>Richtig!</strong> ${esc(gameForm(s.w))}</div></div>`;
    gLater(() => { s.i++; scrambleWord(currentSet()); }, 1200);
  } else {
    s.missed = true;
    s.slots.forEach((x) => { if (x.fixed == null) x.state = x.tile.c === x.want ? 'good' : 'bad'; });
    scrambleDraw(); sfx.bad();
    const sl = $('#scr-slots'); sl?.classList.remove('shake'); void sl?.offsetWidth; sl?.classList.add('shake');
  }
}
function scrambleHint() {
  const s = G.s;
  const k = s.slots.findIndex((x) => x.fixed == null && (!x.tile || x.tile.c !== x.want));
  if (k < 0) return;
  const slot = s.slots[k];
  if (slot.tile) { slot.tile.used = false; slot.tile = null; }
  // passenden Buchstaben holen (aus dem Vorrat oder aus einem falsch belegten Feld)
  let t = s.tiles.find((x) => !x.used && x.c === slot.want);
  if (!t) {
    const other = s.slots.find((x) => x.tile && x.tile.c === slot.want && x.tile.c !== x.want);
    if (other) { t = other.tile; other.tile = null; t.used = false; }
  }
  if (!t) return;
  t.used = true; slot.tile = t; slot.locked = true; slot.state = 'good';
  s.hints++;
  scrambleDraw();
  if (s.slots.every((x) => x.fixed != null || x.tile)) scrambleCheck();
}

/* =========================================================
   Ballon-Platzen
   Stufe 1: das passende Wort finden. Stufe 2: die richtige Schreibweise finden (die anderen Ballone haben Fehler).
   Tempo: beginnt langsam, jeder Treffer macht schneller, jeder Fehler wieder etwas langsamer.
   ========================================================= */
const BALLOON_COLORS = ['#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316'];
const BALLOON_SLOW = 14, BALLOON_FAST = 4; // Sekunden, bis ein Ballon oben ist
function popSound() { tone([880, 330], 0.07, 'square', 0.06); }
function startBalloon(set) {
  const b = G.s.bcount || 4;
  $('#view').innerHTML = gameShell('Ballon-Platzen', `<div class="test-card setup choose-card">
    <h2>Welche Stufe?</h2>
    <div class="choose-grid">
      <button class="choose-tile" data-action="bl-level" data-level="1"><span class="choose-demo big-emoji" aria-hidden="true">🎈🖼️</span>
        <strong>Stufe 1: Wort finden</strong><small>Tippe den Ballon mit dem passenden Wort an.</small></button>
      <button class="choose-tile" data-action="bl-level" data-level="2"><span class="choose-demo big-emoji" aria-hidden="true">🎈✍️</span>
        <strong>Stufe 2: Richtig geschrieben</strong><small>Nur ein Ballon ist richtig geschrieben – finde ihn!</small></button>
    </div>
    <div class="field center-field"><span class="label">Wie viele Ballone?</span>
      <div class="seg" role="group" aria-label="Anzahl Ballone">${[3, 4, 5].map((n) => `<button class="seg-btn" data-action="bl-count" data-n="${n}" aria-pressed="${b === n}">${n}</button>`).join('')}</div></div>
  </div>`);
}
function balloonBegin(set, level) {
  const words = gameWords(set);
  Object.assign(G.s, { level, words, pk: makePicker(words), score: 0, streak: 0, lives: 3, round: 0, hits: 0, dur: BALLOON_SLOW, done: false, bcount: G.s.bcount || 4 });
  $('#view').innerHTML = gameShell('Ballon-Platzen', `
    <div class="balloon-top"><span id="bl-score" class="bl-score">0 Punkte</span><span class="bl-speed" id="bl-speed" title="Tempo">🐢</span><span id="bl-lives" aria-label="Leben">❤️❤️❤️</span></div>
    <div class="balloon-sky" id="bl-sky">
      <div class="bl-word-cloud" id="bl-prompt" aria-live="polite"></div>
      <span class="bl-sun" aria-hidden="true"></span><span class="bl-cloud c1" aria-hidden="true"></span><span class="bl-cloud c2" aria-hidden="true"></span><span class="bl-cloud c3" aria-hidden="true"></span>
      <div class="bl-layer" id="bl-layer"></div>
    </div>`);
  // Spielfeld ganz zeigen: Punkte-Zeile direkt unter die Kopfzeile scrollen
  const top = $('.balloon-top'), bar = $('.topbar');
  if (top) window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - (bar?.offsetHeight || 64) - 8), behavior: 'smooth' });
  balloonRound(set);
}
function balloonOptions(set, w) {
  const s = G.s, n = s.bcount;
  if (s.level === 2) {
    const right = gameForm(w);
    const seen = new Set([right.toLowerCase(), ...s.words.map((x) => gameForm(x).toLowerCase())]); // keine echten Wörter als Fehler
    const wrong = [];
    for (let t = 0; t < 60 && wrong.length < n - 1; t++) {
      const m = misspellPro(right, set.lang, t > 20 ? 0.5 : 0.2);
      if (m && !seen.has(m.shown.toLowerCase())) { seen.add(m.shown.toLowerCase()); wrong.push(m.shown); }
    }
    return shuffle([{ text: right, ok: true }, ...wrong.map((x) => ({ text: x, ok: false }))]);
  }
  const others = shuffle(s.words.filter((x) => x !== w && gameForm(x).toLowerCase() !== gameForm(w).toLowerCase())).slice(0, n - 1);
  return shuffle([{ text: gameForm(w), ok: true }, ...others.map((x) => ({ text: gameForm(x), ok: false }))]);
}
/** Schriftgrösse nach längstem Wortteil, damit Wörter nicht mitten drin umbrechen */
function balloonFont(t) {
  const L = Math.max(...String(t).split(/\s+/).map((x) => x.length), 1);
  return L <= 5 ? 1 : L <= 7 ? 0.86 : L <= 9 ? 0.72 : L <= 12 ? 0.6 : 0.5;
}
function balloonRound(set) {
  const s = G.s;
  if (s.done) return;
  const layer = $('#bl-layer'), pr = $('#bl-prompt');
  if (!layer || !pr) return;
  const w = pickNext(s.pk);
  const opts = balloonOptions(set, w);
  s.cur = { w, settled: false };
  pr.innerHTML = `<span class="bwc-word" lang="de">${esc(w.german || '?')}</span>${s.level === 2 ? '<span class="bwc-hint">Welcher ist richtig geschrieben?</span>' : ''}`;
  pr.classList.remove('in'); void pr.offsetWidth; pr.classList.add('in');
  const lanes = shuffle([...Array(opts.length).keys()]);
  const sp = $('#bl-speed'); if (sp) sp.textContent = s.dur > 8 ? '🐢' : s.dur > 5.5 ? '🐇' : '🚀';
  // Grössen in Pixeln ausrechnen (funktioniert in allen Browsern, auch älteren iPads)
  const W = layer.clientWidth || 340, H = layer.clientHeight || 480, n = opts.length;
  const laneW = W / n, bw = Math.max(54, Math.min(118, laneW - 8)), bh = Math.round(bw / 0.86);
  layer.innerHTML = opts.map((o, k) => {
    const c = BALLOON_COLORS[(s.round * 3 + k) % BALLOON_COLORS.length];
    const left = Math.round(laneW * lanes[k] + (laneW - bw) / 2);
    return `<button type="button" class="balloon" data-action="bl-pop" data-ok="${o.ok ? 1 : 0}" lang="${set.lang}"
      style="left:${left}px;width:${bw}px;bottom:${-(bh + 70)}px;--c:${c};--fs:${balloonFont(o.text)}">
      <span class="bl-body" style="height:${bh}px;background-color:${c}"><span class="bl-text">${esc(o.text)}</span></span>
      <svg class="bl-string" viewBox="0 0 20 60" aria-hidden="true"><path d="M10 0 C 2 15, 18 30, 10 45 S 6 58, 10 60" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    </button>`;
  }).join('');
  // Aufsteigen per JavaScript statt CSS-Animation: läuft überall gleich
  const items = $$('.balloon', layer).map((el) => ({ el, ok: el.dataset.ok === '1', delay: Math.random() * 0.25, drift: Math.random() * 8 - 4 }));
  const dist = H + bh + 140, dur = s.dur, cur = s.cur;
  const t0 = performance.now();
  cancelAnimationFrame(G.raf);
  const step = (now) => {
    if (G.s !== s || s.cur !== cur || s.done) return;
    const t = (now - t0) / 1000;
    for (const it of items) {
      if (it.el.classList.contains('popped') || it.el.classList.contains('zoom-off')) continue;
      const q = Math.max(0, Math.min(1, (t - it.delay) / dur));
      it.el.style.transform = `translate(${(it.drift * q).toFixed(1)}px, ${(-q * dist).toFixed(1)}px)`;
      if (it.ok && q >= 1 && !cur.settled) { cur.settled = true; balloonMiss(set, true); return; }
    }
    G.raf = requestAnimationFrame(step);
  };
  G.raf = requestAnimationFrame(step);
  s.round++;
}
/** Ballon zerplatzt: Fetzen fliegen, „POP!“ */
function burst(el, good) {
  const sky = $('#bl-sky');
  if (!sky || !el) return;
  const r = el.getBoundingClientRect(), sr = sky.getBoundingClientRect();
  const x = Math.min(sr.width - 75, Math.max(75, r.left - sr.left + r.width / 2)), y = r.top - sr.top + r.height * 0.4; // Schrift nicht abschneiden
  const color = getComputedStyle(el).getPropertyValue('--c') || '#f00';
  const fx = document.createElement('div');
  fx.className = 'bl-burst';
  fx.style.left = `${x}px`; fx.style.top = `${y}px`;
  fx.innerHTML = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2, d = 50 + Math.random() * 40;
    return `<i style="--x:${(Math.cos(a) * d).toFixed(0)}px;--y:${(Math.sin(a) * d).toFixed(0)}px;--r:${Math.floor(Math.random() * 360)}deg;background:${color}"></i>`;
  }).join('') + `<b class="${good ? '' : 'bad'}">${good ? 'Great!' : 'Oh!'}</b>`;
  sky.appendChild(fx);
  setTimeout(() => fx.remove(), 900);
  el.classList.add('popped');
}
/** Nach dem Treffer: die anderen Ballone düsen davon (von dort, wo sie gerade sind) */
function balloonsZoomOff() {
  $$('.balloon:not(.popped)').forEach((b, i) => {
    const tr = getComputedStyle(b).transform;
    b.style.transform = tr === 'none' ? '' : tr;
    b.style.animation = 'none';
    b.style.setProperty('--zx', `${(i % 2 ? 1 : -1) * (60 + Math.random() * 80)}px`);
    b.style.setProperty('--zr', `${(i % 2 ? 1 : -1) * (15 + Math.random() * 20)}deg`);
    void b.offsetWidth;
    b.classList.add('zoom-off');
  });
}
function balloonPop(el) {
  const s = G.s;
  const set = currentSet();
  if (!s.cur || s.cur.settled || el.classList.contains('popped')) return;
  popSound();
  if (el.dataset.ok === '1') {
    s.cur.settled = true;
    markResult(s.pk, s.cur.w, !s.cur.missed);
    burst(el, true);
    s.streak++;
    s.score += 10 + Math.round((BALLOON_SLOW - s.dur) * 3) + (s.streak >= 3 ? 5 : 0);
    s.hits = (s.hits || 0) + 1;
    if (s.hits % 5 === 0) s.dur = Math.max(BALLOON_FAST, s.dur * 0.85); // erst nach je 5 Treffern schneller
    sfx.good();
    const sc = $('#bl-score'); if (sc) { sc.textContent = `${s.score} Punkte`; sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
    balloonsZoomOff();
    gLater(() => balloonRound(set), 900);
  } else {
    burst(el, false);
    balloonMiss(set, false);
  }
}
function balloonMiss(set, escaped) {
  const s = G.s;
  if (s.cur) { s.cur.missed = true; if (escaped) markResult(s.pk, s.cur.w, false); }
  s.lives--;
  s.streak = 0;
  s.dur = Math.min(BALLOON_SLOW, s.dur * 1.12); // wieder etwas langsamer
  sfx.bad();
  const lv = $('#bl-lives'); if (lv) lv.textContent = '❤️'.repeat(Math.max(0, s.lives)) + '🤍'.repeat(3 - Math.max(0, s.lives));
  if (s.lives <= 0) {
    s.done = true; if (s.cur) s.cur.settled = true;
    stopGame();
    const key = s.level === 2 ? 'balloon2' : 'balloon';
    const rec = gameRecord(set, key, s.score);
    gLater(() => {
      const a = $('#game-area');
      if (a) a.innerHTML = gameEndHTML(rec && s.score ? 'Neuer Rekord!' : 'Alle Ballone weg!', `${s.score} Punkte. Gesucht war „${esc(gameForm(s.cur.w))}“. Rekord in Stufe ${s.level}: ${set.progress.games[key].best}.`);
      if (rec && s.score) confetti();
    }, 600);
    return;
  }
  if (escaped) gLater(() => balloonRound(set), 500);
}

/* =========================================================
   Weck nicht den Drachen: Buchstaben raten. Jeder falsche Buchstabe weckt den Drachen ein bisschen mehr
   (Auge auf, gähnen, Rauchwölkchen …). Leben werden nirgends angezeigt – nur der Drache zeigt es.
   ========================================================= */
const baseLetter = (c) => stripAccents(c).toLowerCase();
const DRAGON_MAX = 6; // beim 6. Fehler ist der Drache wach
/** Was unter dem Drachen steht – in der Sprache der Portion */
const DRAGON_SAYS = {
  en: { sleep: 'Shh … the dragon is sleeping.', won: 'Phew – he fell asleep again! 😴',
    steps: ['', 'Oh no … one eye opens!', 'He yawns …', 'Little clouds of smoke!', 'Now both eyes are open!', 'He lifts his head – shh!', 'The dragon is awake! 🔥'] },
  fr: { sleep: 'Chut … le dragon dort.', won: 'Ouf – il se rendort ! 😴',
    steps: ['', 'Oh non … un œil s’ouvre !', 'Il bâille …', 'Des petits nuages de fumée !', 'Maintenant, les deux yeux sont ouverts !', 'Il lève la tête – chut !', 'Le dragon est réveillé ! 🔥'] },
};
const dragonSays = (lang) => DRAGON_SAYS[lang] || DRAGON_SAYS.en;
function dragonSVG() {
  const O = '#2D5A2A'; // Umrisslinie
  return `<svg class="dg-svg" viewBox="-60 0 380 260" aria-hidden="true">
    <defs>
      <radialGradient id="dg-g" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#7DBE62"/><stop offset="1" stop-color="#4C8F3F"/></radialGradient>
      <radialGradient id="dg-gh" cx="45%" cy="35%" r="75%"><stop offset="0" stop-color="#86C76A"/><stop offset="1" stop-color="#559A45"/></radialGradient>
      <linearGradient id="dg-horn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#9DBF6C"/><stop offset="1" stop-color="#C9DD9A"/></linearGradient>
      <pattern id="dg-sc" width="16" height="13" patternUnits="userSpaceOnUse">
        <path d="M0 6.5 q4 -6 8 0 q4 -6 8 0 M-8 13 q4 -6 8 0 q4 -6 8 0 q4 -6 8 0" fill="none" stroke="rgba(30,70,30,.22)" stroke-width="1.2"/>
      </pattern>
      <clipPath id="dg-neckclip"><rect x="-60" y="-40" width="380" height="262"/></clipPath>
    </defs>
    <ellipse cx="160" cy="246" rx="140" ry="10" fill="rgba(30,40,70,.12)"/>
    <!-- Hals (hinter dem Körper, bewegt sich mit dem Kopf) -->
    <g clip-path="url(#dg-neckclip)"><g class="dg-neck"><path d="M78 120 C 70 160, 84 200, 120 210 L 160 200 C 140 170, 128 140, 122 118 z" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <path d="M86 140 C 88 170, 100 192, 122 202 L 132 196 C 116 180, 106 160, 104 138 z" fill="#E9E5B4"/></g></g>
    <!-- Schwanz -->
    <g class="dg-tail">
      <path d="M262 214 C 312 214, 318 160, 292 138 C 284 132, 274 138, 280 148 C 296 170, 284 196, 250 206 z" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <path d="M296 150 l 12 -10 l -2 15 z M304 172 l 14 -4 l -8 13 z M300 196 l 12 4 l -13 6 z" fill="#3F7D35"/>
    </g>
    <!-- Flügel -->
    <g class="dg-wing">
      <path d="M170 150 C 172 110, 196 82, 236 74 C 230 90, 240 98, 252 96 C 246 110, 256 120, 266 120 C 252 136, 230 146, 200 156 z" fill="#5E9F4C" stroke="${O}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M176 148 L 236 76 M186 150 L 252 98 M196 154 L 264 120" stroke="${O}" stroke-width="1.6" opacity=".55"/>
    </g>
    <!-- Rückenzacken -->
    <g fill="#3F7D35" stroke="${O}" stroke-width="1.5" stroke-linejoin="round">
      <path d="M150 146 l 8 -18 l 8 16 z"/><path d="M226 150 l 10 -16 l 8 18 z"/><path d="M248 162 l 12 -12 l 4 18 z"/>
    </g>
    <!-- Körper -->
    <g class="dg-body">
      <path d="M110 200 C 106 160, 150 136, 200 140 C 252 144, 280 178, 268 214 C 258 238, 140 244, 116 226 z" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <path d="M110 200 C 106 160, 150 136, 200 140 C 252 144, 280 178, 268 214 C 258 238, 140 244, 116 226 z" fill="url(#dg-sc)"/>
      <!-- Hinterbein -->
      <ellipse cx="236" cy="208" rx="34" ry="30" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <ellipse cx="236" cy="208" rx="34" ry="30" fill="url(#dg-sc)"/>
      <path d="M214 236 C 230 230, 258 230, 270 238 C 262 246, 222 248, 214 236 z" fill="#559A45" stroke="${O}" stroke-width="2"/>
      <g fill="#B9D68C" stroke="${O}" stroke-width="1.2"><ellipse cx="248" cy="242" rx="5" ry="4"/><ellipse cx="258" cy="241" rx="5" ry="4"/><ellipse cx="267" cy="238" rx="4.5" ry="3.6"/></g>
    </g>
    <!-- Kopf -->
    <g class="dg-head">
      <!-- Ohr-Flossen -->
      <path d="M44 92 C 20 78, 6 86, -2 76 C 8 96, 0 102, -6 110 C 10 110, 14 118, 10 128 C 26 120, 36 118, 46 112 z" fill="#4C8F3F" stroke="${O}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M146 92 C 170 78, 184 86, 192 76 C 182 96, 190 102, 196 110 C 180 110, 176 118, 180 128 C 164 120, 154 118, 144 112 z" fill="#4C8F3F" stroke="${O}" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Hörner -->
      <g stroke="${O}" stroke-width="2.2" stroke-linejoin="round">
        <path d="M62 62 C 50 40, 50 18, 64 2 C 62 24, 74 40, 84 54 z" fill="url(#dg-horn)"/>
        <path d="M128 62 C 140 40, 140 18, 126 2 C 128 24, 116 40, 106 54 z" fill="url(#dg-horn)"/>
      </g>
      <g stroke="#7E9F55" stroke-width="1.4" fill="none"><path d="M56 40 l 12 -2 M55 28 l 10 -1 M60 50 l 14 -2"/><path d="M134 40 l -12 -2 M135 28 l -10 -1 M130 50 l -14 -2"/></g>
      <!-- Zacken oben -->
      <g fill="#3F7D35" stroke="${O}" stroke-width="1.5" stroke-linejoin="round"><path d="M84 52 l 6 -18 l 6 16 z"/><path d="M96 50 l 8 -20 l 4 20 z"/></g>
      <!-- Kopf -->
      <ellipse cx="95" cy="92" rx="54" ry="46" fill="url(#dg-gh)" stroke="${O}" stroke-width="2.5"/>
      <ellipse cx="95" cy="92" rx="54" ry="46" fill="url(#dg-sc)" opacity=".7"/>
      <!-- Schnauze -->
      <ellipse cx="95" cy="126" rx="40" ry="25" fill="#6FB257" stroke="${O}" stroke-width="2.5"/>
      <ellipse cx="95" cy="142" rx="26" ry="8" fill="#E9E5B4"/>
      <g fill="${O}"><ellipse cx="82" cy="118" rx="4.5" ry="3"/><ellipse cx="108" cy="118" rx="4.5" ry="3"/></g>
      <ellipse cx="54" cy="112" rx="9" ry="5" fill="#F4A3A3" opacity=".45"/><ellipse cx="136" cy="112" rx="9" ry="5" fill="#F4A3A3" opacity=".45"/>
      <!-- Mund -->
      <path class="dg-mouth-closed" d="M70 134 C 84 146, 106 146, 120 134" fill="none" stroke="${O}" stroke-width="2.6" stroke-linecap="round"/>
      <g class="dg-mouth-open"><ellipse cx="95" cy="140" rx="17" ry="11" fill="#6B1D1D" stroke="${O}" stroke-width="2"/><ellipse cx="95" cy="145" rx="10" ry="4.5" fill="#F07A8A"/><path d="M84 131 l3 5 l3 -5 M100 131 l3 5 l3 -5" fill="#fff"/></g>
      <!-- Augen -->
      <g class="dg-eye e1">
        <path class="closed" d="M56 90 C 64 98, 76 98, 84 90" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round"/>
        <g class="open"><circle cx="70" cy="86" r="16" fill="#EDEAC0" stroke="${O}" stroke-width="2"/><circle class="pupil" cx="71" cy="87" r="12" fill="#1C2A16"/><circle cx="71" cy="87" r="8" fill="none" stroke="#3E5A2E" stroke-width="1.5"/><circle cx="75" cy="82" r="3.6" fill="#fff"/>
          <path class="lid" d="M53 86 C 56 70, 84 70, 87 86 z" fill="#5FA34B" stroke="${O}" stroke-width="2"/></g>
      </g>
      <g class="dg-eye e2">
        <path class="closed" d="M106 90 C 114 98, 126 98, 134 90" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round"/>
        <g class="open"><circle cx="120" cy="86" r="16" fill="#EDEAC0" stroke="${O}" stroke-width="2"/><circle class="pupil" cx="119" cy="87" r="12" fill="#1C2A16"/><circle cx="119" cy="87" r="8" fill="none" stroke="#3E5A2E" stroke-width="1.5"/><circle cx="123" cy="82" r="3.6" fill="#fff"/></g>
      </g>
      <!-- Rauch -->
      <g class="dg-smoke"><circle cx="82" cy="112" r="6"/><circle cx="108" cy="112" r="6"/><circle cx="84" cy="108" r="5"/><circle cx="106" cy="108" r="5"/></g>
      <!-- Feuer -->
      <g class="dg-fire">
        <path d="M84 146 C 60 150, 30 140, -10 154 C 10 160, -2 168, -24 180 C 4 182, 14 178, 4 196 C 30 186, 50 178, 70 160 z" fill="#F97316"/>
        <path d="M86 146 C 66 150, 44 148, 16 158 C 30 162, 22 168, 8 176 C 28 176, 44 170, 74 156 z" fill="#FACC15"/>
        <path d="M86 147 C 74 150, 60 152, 46 156 C 56 158, 66 158, 80 152 z" fill="#FEF9C3"/>
      </g>
    </g>
    <!-- Vorderpfoten (vor dem Kinn) -->
    <g class="dg-paws">
      <path d="M58 226 C 60 210, 104 208, 116 222 C 120 236, 64 242, 58 226 z" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <path d="M118 230 C 122 214, 162 214, 172 226 C 174 240, 122 244, 118 230 z" fill="url(#dg-g)" stroke="${O}" stroke-width="2.5"/>
      <g fill="#B9D68C" stroke="${O}" stroke-width="1.2"><ellipse cx="66" cy="232" rx="5" ry="4"/><ellipse cx="78" cy="235" rx="5" ry="4"/><ellipse cx="91" cy="235" rx="5" ry="4"/>
        <ellipse cx="128" cy="236" rx="5" ry="4"/><ellipse cx="141" cy="238" rx="5" ry="4"/><ellipse cx="154" cy="237" rx="5" ry="4"/></g>
    </g>
    <!-- Zzz -->
    <g class="dg-zzz" fill="#6366F1" font-family="Bricolage Grotesque, sans-serif" font-weight="800">
      <text x="160" y="70" font-size="20">z</text><text x="178" y="50" font-size="26">z</text><text x="198" y="28" font-size="32">Z</text>
    </g>
  </svg>`;
}
function startRocket(set) {
  const words = gameWords(set).filter((w) => /\p{L}/u.test(gameForm(w)) && gameForm(w).length <= 24);
  Object.assign(G.s, { words, pk: makePicker(words), total: Math.min(5, words.length), i: 0, solved: 0 });
  $('#view').innerHTML = gameShell('Weck nicht den Drachen', '<div id="rk"></div>');
  rocketWord(set);
}
function rocketWord(set) {
  const s = G.s;
  const box = $('#rk');
  if (!box) return;
  if (s.i >= s.total) {
    const rec = gameRecord(set, 'dragon', s.solved);
    if (s.solved) { sfx.win(); confetti(); }
    box.innerHTML = gameEndHTML(s.solved === s.total ? 'Der Drache hat nichts gemerkt! 😴' : 'Geschafft!',
      `${s.solved} von ${s.total} Wörtern gefunden, ohne den Drachen zu wecken.${rec && s.solved ? ' Neuer Rekord!' : ''}`);
    return;
  }
  const w = pickNext(s.pk);
  const target = gameForm(w);
  const need = new Set([...target].filter((c) => /\p{L}/u.test(c)).map(baseLetter));
  Object.assign(s, { w, target, need, got: new Set(), wrong: new Set(), launched: false, awake: false });
  const keys = 'abcdefghijklmnopqrstuvwxyz'.split('');
  const head = `<span>Wort ${s.i + 1} von ${s.total}</span><span>${'😴'.repeat(s.solved)}</span>`;
  const body = `<p class="muted center small">Welches Wort ist gesucht? Tippe Buchstaben an – aber leise!</p>
    <div class="rk-word" id="rk-word" lang="${set.lang}"></div>
    <div class="rk-keys">${keys.map((k) => `<button class="rk-key" data-action="rk-key" data-k="${k}">${k}</button>`).join('')}</div>`;
  const dg = $('#dg');
  if (dg) {
    // Drache bleibt stehen und kehrt mit Schwung in die Schlafposition zurück
    $('#rk-head').innerHTML = head;
    $('#rk-body').innerHTML = body;
    const say = $('#dg-say'); if (say) say.textContent = dragonSays(set.lang).sleep;
    dg.classList.add('settle');
    clearTimeout(s.settleT); s.settleT = setTimeout(() => dg.classList.remove('settle'), 2200);
  } else {
    box.innerHTML = `<div class="test-card rocket-card">
      <p class="progress-label" id="rk-head">${head}</p>
      <div class="dg-stage"><div class="dg s0" id="dg">${dragonSVG()}</div><p class="dg-say" id="dg-say" lang="${set.lang}" aria-live="polite">${esc(dragonSays(set.lang).sleep)}</p></div>
      <div id="rk-body" class="rk-body">${body}</div>
    </div>`;
  }
  if (G.keys) document.removeEventListener('keydown', G.keys);
  G.keys = (e) => { if (/^[a-zA-Z]$/.test(e.key)) rocketGuess(e.key.toLowerCase()); };
  document.addEventListener('keydown', G.keys);
  rocketDraw();
}
function rocketDraw() {
  const s = G.s;
  const wd = $('#rk-word');
  if (!wd) return;
  const end = s.launched || s.awake;
  // Jedes Wort bleibt zusammen (kein Umbruch mitten im Wort)
  const cell = (c) => {
    if (!/\p{L}/u.test(c)) return `<span class="rk-fix">${esc(c)}</span>`;
    const has = s.got.has(baseLetter(c));
    return `<span class="rk-l ${has || end ? 'shown' : ''} ${!has && s.awake ? 'missed' : ''}">${has || end ? esc(c) : ''}</span>`;
  };
  wd.innerHTML = s.target.split(' ').map((part) => `<span class="rk-group">${[...part].map(cell).join('')}</span>`).join('');
  const dg = $('#dg');
  if (dg) dg.className = `dg s${Math.min(DRAGON_MAX, s.wrong.size)}${s.launched ? ' won' : ''}${dg.classList.contains('settle') ? ' settle' : ''}`;
  const stage = dg?.closest('.dg-stage'); if (stage) stage.dataset.s = Math.min(DRAGON_MAX, s.wrong.size);
  $$('.rk-key').forEach((b) => {
    const k = b.dataset.k;
    b.disabled = s.got.has(k) || s.wrong.has(k) || end;
    b.classList.toggle('hit', s.got.has(k)); b.classList.toggle('miss', s.wrong.has(k));
  });
}
function rocketGuess(k) {
  const s = G.s;
  if (!s.need || s.launched || s.awake || s.got.has(k) || s.wrong.has(k)) return;
  const say = $('#dg-say');
  if (s.need.has(k)) { s.got.add(k); sfx.good(); } else {
    s.wrong.add(k);
    tone([140, 100], 0.22, 'sawtooth', 0.05); // Grummeln
    if (say) { say.textContent = dragonSays(currentSet()?.lang).steps[Math.min(DRAGON_MAX, s.wrong.size)]; say.classList.remove('pop'); void say.offsetWidth; say.classList.add('pop'); }
  }
  if (s.wrong.size >= DRAGON_MAX) {
    s.awake = true;
    markResult(s.pk, s.w, false);
    rocketDraw();
    tone([220, 110, 80], 0.5, 'sawtooth', 0.07); // Brüllen
    gLater(() => { s.i++; rocketWord(currentSet()); }, 3200);
    return;
  }
  rocketDraw();
  if ([...s.need].every((x) => s.got.has(x))) {
    s.launched = true;
    s.solved++;
    markResult(s.pk, s.w, true);
    rocketDraw();
    if (say) say.textContent = dragonSays(currentSet()?.lang).won;
    sfx.win();
    gLater(() => { s.i++; rocketWord(currentSet()); }, 3600); // Zeit zum Einschlafen
  }
}

/* =========================================================
   Wortsuchsel (auch als PDF)
   ========================================================= */
const searchKey = (w) => stripAccents(core(gameForm(w), currentSet()?.lang || 'en')).toUpperCase().replace(/[^A-Z]/g, '');
/** back: Wörter dürfen auch von rechts nach links und von unten nach oben stehen */
function buildWordSearch(words, size, back = false) {
  const grid = Array.from({ length: size }, () => Array(size).fill(''));
  const placed = [];
  const dirs = back ? [[0, 1], [1, 0], [0, -1], [-1, 0]] : [[0, 1], [1, 0]];
  for (const w of words) {
    const key = w.key;
    let ok = false;
    for (let t = 0; t < 200 && !ok; t++) {
      const [dr, dc] = dirs[Math.floor(Math.random() * dirs.length)];
      const L = key.length;
      const minR = dr < 0 ? L - 1 : 0, maxR = dr > 0 ? size - L : size - 1;
      const minC = dc < 0 ? L - 1 : 0, maxC = dc > 0 ? size - L : size - 1;
      if (maxR < minR || maxC < minC) break;
      const r0 = minR + Math.floor(Math.random() * (maxR - minR + 1)), c0 = minC + Math.floor(Math.random() * (maxC - minC + 1));
      let fits = true;
      for (let k = 0; k < key.length; k++) { const ch = grid[r0 + dr * k][c0 + dc * k]; if (ch && ch !== key[k]) { fits = false; break; } }
      if (!fits) continue;
      for (let k = 0; k < key.length; k++) grid[r0 + dr * k][c0 + dc * k] = key[k];
      placed.push({ ...w, r: r0, c: c0, dr, dc });
      ok = true;
    }
  }
  const abc = 'ABCDEFGHIJKLMNOPRSTUVWEAIOEN'; // häufige Buchstaben etwas öfter
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!grid[r][c]) grid[r][c] = abc[Math.floor(Math.random() * abc.length)];
  return { grid, placed, size };
}
function startSearch(set) {
  const cand = shuffle(gameWords(set).map((w) => ({ w, key: searchKey(w) })).filter((x) => x.key.length >= 3 && x.key.length <= 11));
  const seen = new Set();
  const words = cand.filter((x) => (seen.has(x.key) ? false : seen.add(x.key))).slice(0, 8).sort((a, b) => b.key.length - a.key.length);
  const size = Math.min(12, Math.max(9, (words[0]?.key.length || 8) + 1));
  const back = !!db.settings.wsBack;
  const puzzle = buildWordSearch(words, size, back);
  Object.assign(G.s, { puzzle, found: new Set(), sel: null });
  $('#view').innerHTML = gameShell('Wortsuchsel', `<div class="search-wrap">
    <div class="ws-grid" id="ws-grid" style="--n:${size}">${puzzle.grid.map((row, r) => row.map((ch, c) => `<span class="ws-cell" data-r="${r}" data-c="${c}">${ch}</span>`).join('')).join('')}</div>
    <div class="ws-side">
      <div class="seg small ws-dir" role="group" aria-label="Richtung der Wörter">
        <button class="seg-btn" data-action="ws-back" data-on="0" aria-pressed="${!back}">→ ↓ Vorwärts</button>
        <button class="seg-btn" data-action="ws-back" data-on="1" aria-pressed="${back}">← ↑ Auch rückwärts</button>
      </div>
      <p class="label">Finde diese Wörter auf ${LANGS[set.lang].name}:</p>
      <ul class="ws-list" id="ws-list">${puzzle.placed.map((p, i) => `<li data-i="${i}"><button class="ws-word" data-action="ws-tip" data-i="${i}" aria-label="Tipp: ${esc(p.w.german || '?')} auf ${LANGS[set.lang].name} zeigen"><span class="ws-de" lang="de">${esc(p.w.german || '?')}</span><span class="ws-fr" lang="${set.lang}">${esc(gameForm(p.w))}</span></button></li>`).join('')}</ul>
      <p class="hint small">Zu schwer? Tippe auf ein deutsches Wort – dann dreht es sich um und zeigt das Wort auf ${LANGS[set.lang].name}.</p>
      <p class="ws-done" id="ws-done"></p>
    </div>
  </div>`);
  bindSearch(set);
}
function wsCells(a, b) {
  if (!a || !b) return [];
  const dr = Math.sign(b.r - a.r), dc = Math.sign(b.c - a.c);
  if (dr && dc) return []; // nur waagrecht oder senkrecht
  const n = Math.max(Math.abs(b.r - a.r), Math.abs(b.c - a.c)) + 1;
  return Array.from({ length: n }, (_, k) => ({ r: a.r + dr * k, c: a.c + dc * k }));
}
function bindSearch(set) {
  const gridEl = $('#ws-grid');
  const cellAt = (x, y) => { const el = document.elementFromPoint(x, y)?.closest?.('.ws-cell'); return el ? { r: +el.dataset.r, c: +el.dataset.c } : null; };
  const mark = (cells) => { $$('.ws-cell.sel', gridEl).forEach((e) => e.classList.remove('sel')); cells.forEach(({ r, c }) => $(`.ws-cell[data-r="${r}"][data-c="${c}"]`, gridEl)?.classList.add('sel')); };
  let start = null, moved = false, last = null;
  gridEl.addEventListener('pointerdown', (e) => {
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    e.preventDefault();
    if (G.s.tapStart && !(G.s.tapStart.r === c.r && G.s.tapStart.c === c.c)) { const a = G.s.tapStart; G.s.tapStart = null; mark(wsCells(a, c)); wsCheck(set, wsCells(a, c)); return; }
    start = c; last = c; moved = false; mark([c]);
  });
  gridEl.addEventListener('pointermove', (e) => {
    if (!start) return;
    const c = cellAt(e.clientX, e.clientY);
    if (!c || (last && c.r === last.r && c.c === last.c)) return;
    last = c; moved = true; mark(wsCells(start, c));
  });
  const up = () => {
    if (!start) return;
    if (moved) { wsCheck(set, wsCells(start, last)); G.s.tapStart = null; } else { G.s.tapStart = start; }
    start = null;
  };
  gridEl.addEventListener('pointerup', up); gridEl.addEventListener('pointercancel', up);
  gridEl.style.touchAction = 'none';
}
function wsCheck(set, cells) {
  const s = G.s;
  const word = cells.map(({ r, c }) => s.puzzle.grid[r][c]).join('');
  const first = cells[0], lastC = cells[cells.length - 1];
  const rev = [...word].reverse().join('');
  // egal, von welchem Ende aus markiert wurde
  const i = s.puzzle.placed.findIndex((p, k) => !s.found.has(k) && ((p.key === word && p.r === first?.r && p.c === first?.c) || (p.key === rev && p.r === lastC?.r && p.c === lastC?.c)));
  $$('.ws-cell.sel').forEach((e) => e.classList.remove('sel'));
  if (i < 0) { if (cells.length > 1) sfx.flip(); return; }
  s.found.add(i);
  gameSrs(s.puzzle.placed[i], 'correct'); // Vergessenskurve
  cells.forEach(({ r, c }) => $(`.ws-cell[data-r="${r}"][data-c="${c}"]`)?.classList.add('found', `f${i % 6}`));
  const li = $(`#ws-list li[data-i="${i}"]`);
  if (li) li.classList.add('done', 'flip');
  sfx.good();
  if (s.found.size === s.puzzle.placed.length) {
    gameRecord(set, 'search', s.found.size);
    sfx.win(); confetti();
    gLater(() => { const a = $('#ws-done'); if (a) a.innerHTML = `<strong>Alle Wörter gefunden! 🎉</strong> <button class="btn small primary" data-action="game-again">Neues Gitter</button>`; }, 600);
  }
}
/** Wortsuchsel als PDF: Seite 1 Rätsel, Seite 2 Lösung */
async function searchPDF() {
  const set = currentSet();
  const { puzzle } = G.s;
  if (!set || !puzzle) return;
  const btn = $('#ws-pdf'); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> PDF …'; }
  try {
    try { await document.fonts.load("800 20px 'Bricolage Grotesque'"); await document.fonts.load('500 20px Lexend'); } catch { /* */ }
    const s = 6, W = 210, H = 297;
    const page = (solution) => {
      const cv = document.createElement('canvas'); cv.width = W * s; cv.height = H * s;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = '#4F46E5'; ctx.font = `800 ${9 * s}px 'Bricolage Grotesque', sans-serif`;
      ctx.fillText(solution ? 'Wortsuchsel – Lösung' : 'Wortsuchsel', 18 * s, 26 * s);
      ctx.fillStyle = '#4A5072'; ctx.font = `500 ${4.2 * s}px Lexend, sans-serif`;
      ctx.fillText(`${set.name} · ${LANGS[set.lang].name}`, 18 * s, 34 * s);
      const n = puzzle.size, cell = Math.min(14, 174 / n), x0 = (W - cell * n) / 2, y0 = 44;
      if (solution) {
        puzzle.placed.forEach((p, i) => {
          ctx.fillStyle = ['#FDE68A', '#BBF7D0', '#BFDBFE', '#FBCFE8', '#DDD6FE', '#FED7AA'][i % 6];
          const len = p.key.length;
          ctx.fillRect((x0 + p.c * cell) * s, (y0 + p.r * cell) * s, (p.dc ? cell * len : cell) * s, (p.dr ? cell * len : cell) * s);
        });
      }
      ctx.strokeStyle = '#CDD2E2'; ctx.lineWidth = 0.3 * s;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#161A33';
      ctx.font = `600 ${cell * 0.55 * s}px Lexend, sans-serif`;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        ctx.strokeRect((x0 + c * cell) * s, (y0 + r * cell) * s, cell * s, cell * s);
        ctx.fillText(puzzle.grid[r][c], (x0 + c * cell + cell / 2) * s, (y0 + r * cell + cell / 2) * s);
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      let y = y0 + cell * n + 14;
      ctx.fillStyle = '#161A33'; ctx.font = `700 ${5 * s}px Lexend, sans-serif`;
      ctx.fillText(`Finde diese Wörter auf ${LANGS[set.lang].name}:`, 18 * s, y * s);
      y += 9;
      ctx.font = `500 ${4.6 * s}px Lexend, sans-serif`;
      puzzle.placed.forEach((p, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const txt = `${p.w.german || '?'}${solution ? `  →  ${gameForm(p.w)}` : '  →  ____________'}`;
        ctx.fillText(txt, (18 + col * 90) * s, (y + row * 9) * s);
      });
      ctx.fillStyle = '#7A80A0'; ctx.font = `400 ${3.2 * s}px Lexend, sans-serif`;
      ctx.fillText('Erstellt mit Vokaboom', 18 * s, (H - 10) * s);
      const url = cv.toDataURL('image/jpeg', 0.92), bin = atob(url.split(',')[1]);
      const bytes = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
      return { jpeg: bytes, w: cv.width, h: cv.height };
    };
    const blob = buildPDF([page(false), page(true)]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Wortsuchsel-${set.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Vokaboom'}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch { toast('Das PDF konnte nicht erstellt werden.', 'bad'); } finally {
    const b = $('#ws-pdf'); if (b) { b.disabled = false; b.innerHTML = `${icon('down')} Als PDF zum Ausdrucken`; }
  }
}

/* =========================================================
   Duell zu zweit: ein Gerät, zwei Hälften (die obere ist gedreht)
   ========================================================= */
function startDuel(set) {
  const words = shuffle(gameWords(set));
  Object.assign(G.s, { words, pk: makePicker(words), round: 0, total: Math.min(10, words.length), score: [0, 0], lock: [false, false], busy: false });
  $('#view').innerHTML = `<section class="duel" id="duel">
    <div class="duel-half p1" id="duel-1"></div>
    <div class="duel-mid"><span id="duel-score">0 : 0</span><button class="btn ghost small" data-action="games">${icon('x')} Beenden</button></div>
    <div class="duel-half p0" id="duel-0"></div>
  </section>`;
  duelRound(set);
}
function duelRound(set) {
  const s = G.s;
  if (s.round >= s.total) {
    const [a, b] = s.score;
    sfx.win(); confetti();
    const msg = a === b ? 'Unentschieden!' : 'Gewonnen! 🏆';
    [0, 1].forEach((p) => {
      const el = $(`#duel-${p}`);
      if (el) el.innerHTML = `<div class="duel-end"><h2>${a === b ? msg : (s.score[p] > s.score[1 - p] ? msg : 'Knapp verloren – nochmal?')}</h2><p class="lead">${s.score[p]} : ${s.score[1 - p]}</p>
        <button class="btn primary" data-action="game-again">${icon('shuffle')} Revanche</button></div>`;
    });
    return;
  }
  const w = pickNext(s.pk);
  const others = shuffle(s.words.filter((x) => x !== w && gameForm(x).toLowerCase() !== gameForm(w).toLowerCase())).slice(0, 3);
  Object.assign(s, { w, lock: [false, false], busy: false });
  [0, 1].forEach((p) => {
    const opts = shuffle([w, ...others]);
    const el = $(`#duel-${p}`);
    if (!el) return;
    el.innerHTML = `${gamePrompt(set, w, 'duel-prompt')}
      <div class="duel-opts">${opts.map((o) => `<button class="duel-opt" data-action="duel-tap" data-p="${p}" data-ok="${o === w ? 1 : 0}" lang="${set.lang}">${esc(gameForm(o))}</button>`).join('')}</div>
      <p class="duel-info">Runde ${s.round + 1} von ${s.total}</p>`;
  });
}
function duelTap(el) {
  const s = G.s;
  const p = +el.dataset.p;
  if (s.busy || s.lock[p]) return;
  if (el.dataset.ok === '1') {
    s.busy = true;
    markResult(s.pk, s.w, !s.lock[1 - p], false); // falls das andere Kind falsch lag: später nochmal (Duell: zwei Kinder, zählt nicht fürs Wiederholen)
    s.score[p]++;
    el.classList.add('good');
    sfx.good();
    $(`#duel-${p}`)?.classList.add('won');
    const sc = $('#duel-score'); if (sc) sc.textContent = `${s.score[0]} : ${s.score[1]}`;
    gLater(() => { $$('.duel-half').forEach((h) => h.classList.remove('won')); s.round++; duelRound(currentSet()); }, 1200);
  } else {
    s.lock[p] = true;
    el.classList.add('bad');
    sfx.bad();
    $$(`.duel-opt[data-p="${p}"]`).forEach((b) => { b.disabled = true; });
    if (s.lock[0] && s.lock[1]) {
      s.busy = true;
      markResult(s.pk, s.w, false, false);
      $$('.duel-opt[data-ok="1"]').forEach((b) => b.classList.add('good'));
      gLater(() => { s.round++; duelRound(currentSet()); }, 1500);
    }
  }
}

/* ---------- Bereich „Für die Kinder“ (eigene Portion): Bilder ja/nein und welche Spiele ---------- */
function gamesSettingsHTML(set) {
  if (!set || !isOwnSet(set)) return '';
  const off = new Set(set.gamesOff || []);
  return `<section class="kids-settings" aria-labelledby="ks-title">
    <h2 id="ks-title">${icon('sliders')} Für die Kinder</h2>
    <div class="ks-row">
      <span class="ks-label">Vokabeln zeigen</span>
      <div class="seg small" role="group" aria-label="Mit Bildern oder nur Wörter">
        <button class="seg-btn" data-action="kids-pics" data-on="1" aria-pressed="${!set.noPics}">${icon('image')}<span>Mit Bildern</span></button>
        <button class="seg-btn" data-action="kids-pics" data-on="0" aria-pressed="${!!set.noPics}"><span>Aa</span><span>Nur Wörter</span></button>
      </div>
    </div>
    <p class="hint ks-pic-hint">${set.noPics ? 'Lernkarten, Übungen, Spiele und Test zeigen keine Bilder. Du siehst sie hier unten in deiner Kartenübersicht weiterhin.' : 'Die Bilder helfen beim Merken und kommen in Lernkarten, Übungen, Spielen und Test vor.'}</p>
    <details class="games-settings">
      <summary>Welche Spiele? <small class="muted">(${GAMES.length - off.size} von ${GAMES.length} an)</small></summary>
      <div class="games-toggles">${GAMES.map((g) => `<label class="switch"><input type="checkbox" data-game-toggle="${g.id}" ${off.has(g.id) ? '' : 'checked'}><span>${g.art} ${esc(g.name)}</span></label>`).join('')}</div>
    </details>
    <p class="hint">Gilt für deine Klassen und für Portionen, die du per Link oder QR-Code teilst. Einzelne Kinder kannst du unter „Klassen“ ausnehmen. Spiele zählen nicht für die Auswertung.</p>
  </section>`;
}
document.addEventListener('change', (e) => {
  const id = e.target?.dataset?.gameToggle;
  if (!id) return;
  const set = currentSet();
  if (!set || !isOwnSet(set)) return;
  const off = new Set(set.gamesOff || []);
  if (e.target.checked) off.delete(id); else off.add(id);
  set.gamesOff = [...off];
  set.updated = Date.now();
  saveDB();
  const sum = $('.games-settings summary small'); if (sum) sum.textContent = `(${GAMES.length - off.size} von ${GAMES.length} an)`;
});

/* =========================================================
   Welten-Lauf (3D, mit dem eigenen Avatar; Spiel in js/runner3d.js, Welten in js/runworlds.js – gleich wie in Teilmal)
   Oben steht das deutsche Wort (oder das Bild). Drei schwebende Wort-Blasen: durch die richtige laufen.
   3 Leben (oder eines): ein falsches Wort, ein Hindernis oder ein Absturz kostet eines. Jedes richtige Wort macht schneller.
   Die Start-Stufe (wie früh die schwierigeren Hindernisse kommen) richtet sich danach, wie gut das Kind die Wörter kann.
   ========================================================= */
const runnerLives = () => (db.settings.runLives === 1 ? 1 : 3);
const runnerWorld = () => ((typeof RUN_WORLD_INFO === 'object' && RUN_WORLD_INFO.some((w) => w.id === db.settings.runWorld)) ? db.settings.runWorld : 'jungle');
/**
 * Start-Stufe aus dem Übungsstand der Wörter: Quote aller bisherigen Antworten und Anteil sicherer Wörter
 * (im Wiederholen-Kasten ab Fach 3 oder zuletzt richtig und selten falsch). Nie leichter als Stufe 1.
 */
const RUN_SKILL_MIN = 20;
function runnerSkill(set) {
  const words = gameWords(set), P = set.progress?.words || {};
  let n = 0, bad = 0, sure = 0;
  for (const w of words) {
    const s = P[w.id];
    if (!s?.n) continue;
    n += s.n; bad += s.bad || 0;
    if ((s.box || 0) >= 3 || (s.n >= 2 && s.last === 'correct' && (s.bad || 0) / s.n < 0.34)) sure++;
  }
  const quote = n ? 1 - bad / n : 0, sureF = words.length ? sure / words.length : 0;
  let stage = 1;
  if (n >= RUN_SKILL_MIN) {
    if (quote >= 0.95 && sureF >= 0.85) stage = 5;
    else if (quote >= 0.9 && sureF >= 0.65) stage = 4;
    else if (quote >= 0.85 && sureF >= 0.45) stage = 3;
    else if (quote >= 0.75 && sureF >= 0.25) stage = 2;
  }
  return { stage, quote, sure: sureF, n, start: (typeof W3_RUN_START === 'object' ? W3_RUN_START : [0, 4, 8, 12, 16])[stage - 1] };
}
function startRunnerGame(set) {
  const gl = typeof w3WebGL === 'function' && w3WebGL();
  const sk = runnerSkill(set), pct = (x) => `${Math.round(x * 100)} %`;
  const why = sk.n < RUN_SKILL_MIN ? 'Je besser du die Wörter kannst, desto anspruchsvoller startet der Lauf.'
    : `Beim Üben sind ${pct(sk.quote)} deiner Antworten richtig, ${pct(sk.sure)} der Wörter sitzen sicher. ${sk.stage > 1 ? 'Darum kommen schon früh schwierigere Hindernisse.' : 'Der Lauf startet gemütlich – so kannst du dich auf die Wörter konzentrieren.'}`;
  $('#view').innerHTML = gameShell('Welten-Lauf', gl ? `<div class="test-card setup choose-card rn-setup">
    <h2>Wo willst du rennen?</h2>
    ${w3RunWorldsHTML(runnerWorld(), 'rn-world')}
    <h2>Wie viele Leben?</h2>
    <div class="seg rn-lives" role="group" aria-label="Leben">${[[3, '❤❤❤ 3 Leben'], [1, '❤ Ein Leben']].map(([n, t]) => `<button class="seg-btn" data-action="rn-lives" data-n="${n}" aria-pressed="${runnerLives() === n}">${t}</button>`).join('')}</div>
    <p class="muted">Oben steht ein deutsches Wort${set.noPics ? '' : ' oder ein Bild'}. Lauf durch die Blase mit dem richtigen Wort! Jedes richtige Wort macht dich ein bisschen schneller.
      ${runnerLives() === 1 ? 'Mit einem Leben ist beim ersten Fehler, Hindernis oder Absturz Schluss.' : 'Ein falsches Wort, ein Hindernis oder ein Absturz kostet ein Leben.'}</p>
    ${typeof w3RunStartHTML === 'function' ? w3RunStartHTML(sk.stage, why) + w3RunRulesHTML('Wort') : ''}
    <div class="row center"><button class="btn primary big" data-action="rn-go">🏃 Los!</button>
      ${isKid() && typeof renderWorld3D === 'function' ? '<button class="btn ghost" data-action="avatar-open">🧍 Avatar gestalten</button>' : ''}</div>
  </div>` : `<div class="test-card"><p class="lead">Dieses Spiel braucht 3D-Grafik. Auf diesem Gerät geht das leider nicht – probier ein anderes Spiel!</p>
    <div class="row center"><button class="btn ghost" data-action="games">Anderes Spiel</button></div></div>`);
}
async function runnerBegin(set) {
  const words = gameWords(set);
  const lives = runnerLives();
  Object.assign(G.s, { pk: makePicker(words), score: 0, lives, maxLives: lives, level: 1, words, done: false, wrong: [] });
  $('#view').innerHTML = gameShell('Welten-Lauf', '<div id="rnwrap"><div class="rn-load"><span class="spinner big"></span><p>Die Welt wird geladen …</p></div></div>');
  try { await w3LoadRunner(); } catch (e) { console.warn(e); toast('Das Spiel konnte nicht geladen werden. Bist du online?', 'bad'); renderGame(); return; }
  if (ui.view !== 'game' || ui.game !== 'runner') return;
  const hud = () => `<span class="rn-hud-box"><span class="hearts" id="rnlives">${Array.from({ length: G.s.maxLives }, (_, i) => `<i class="${i < G.s.lives ? '' : 'off'}">❤</i>`).join('')}</span><span>✓ <b id="rnscore">${G.s.score}</b></span><span>Level <b id="rnlevel">${G.s.level}</b></span></span>`;
  const upd = () => { const h = $('.rn-host'); if (h) h.innerHTML = hud(); };
  const lose = () => { G.s.lives = Math.max(0, G.s.lives - 1); upd(); return G.s.lives <= 0; };
  const pics = !set.noPics;
  G.runner = await runnerStart($('#rnwrap'), {
    world: runnerWorld(),
    look: typeof a3Mine === 'function' ? a3Mine() : null,
    hudHTML: hud(),
    hint: 'Lauf durch das richtige Wort',
    sound: db.settings.sound !== false,
    gateEvery: 52, // häufiger Fragen
    startLevel: runnerSkill(set).start, // wer die Wörter schon gut kann, bekommt früher schwierigere Hindernisse
    unlock: { holes: 1, tall: 3, narrow: 5, roller: 7, single: 9 }, // neue Hindernisse kommen früher dazu
    speed: (n) => Math.min(14.5, 8.6 + n * 0.3), // jedes richtige Wort spürbar schneller
    ask: () => {
      const w = pickNext(G.s.pk);
      const others = shuffle(G.s.words.filter((x) => x !== w && gameForm(x).toLowerCase() !== gameForm(w).toLowerCase())).slice(0, 2);
      const opts = shuffle([w, ...others]);
      const html = pics && hasPicture(w, set.lang) ? `${picHTML(w, set.lang, 'card-pic')}<span lang="de">${esc(w.german || '')}</span>` : `<span lang="de">${esc(w.german || '?')}</span>`;
      return { html, answers: opts.map(gameForm), correct: opts.indexOf(w), solved: `<span lang="de">${esc(w.german || '')}</span> = <span lang="${set.lang}">${esc(gameForm(w))}</span>`, w };
    },
    onAnswer: (ok, q) => {
      markResult(G.s.pk, q.w, ok);
      if (ok) {
        G.s.score++;
        if (G.s.score % 5 === 0) G.s.level++;
        upd();
        return {};
      }
      if (!G.s.wrong.includes(q.w)) G.s.wrong.push(q.w);
      return { over: lose() };
    },
    onHit: () => ({ over: lose() }),
    onEnd: () => { G.s.done = true; gLater(() => runnerFinish(set), 1600); },
  });
  if (ui.view !== 'game' || ui.game !== 'runner') stopGame();
}
function runnerFinish(set) {
  if (ui.view !== 'game' || ui.game !== 'runner') return;
  const score = G.s.score;
  const rec = gameRecord(set, G.s.maxLives === 1 ? 'runner1' : 'runner', score);
  stopGame();
  const wrong = G.s.wrong.slice(0, 6);
  $('#view').innerHTML = gameShell('Welten-Lauf', `${gameEndHTML(rec && score > 0 ? 'Neuer Rekord!' : 'Geschafft!', `<b>${score}</b> ${score === 1 ? 'Wort' : 'Wörter'} richtig · ${G.s.maxLives === 1 ? 'mit einem Leben' : 'mit 3 Leben'}`)}
    ${wrong.length ? `<div class="test-card"><p class="label">Merk dir</p><ul class="rn-wrong">${wrong.map((w) => `<li><span lang="de">${esc(w.german || '')}</span> = <b lang="${set.lang}">${esc(gameForm(w))}</b></li>`).join('')}</ul></div>` : ''}`);
}

const gameActions = {
  'rn-world': (el) => { db.settings.runWorld = el.dataset.v; saveDB(); renderGame(); },
  'rn-lives': (el) => { db.settings.runLives = +el.dataset.n; saveDB(); renderGame(); },
  'rn-go': () => runnerBegin(currentSet()),
  games: () => { stopGame(); openGames(); },
  'game-open': async (el) => { if (el.dataset.busy) return; el.dataset.busy = '1'; try { if (await gamePay(el.dataset.game)) { G.ticket = true; openGame(el.dataset.game); } } finally { delete el.dataset.busy; } },
  'ws-tip': (el) => { el.closest('li')?.classList.toggle('flip'); },
  'ws-back': (el) => { db.settings.wsBack = el.dataset.on === '1'; saveDB(); stopGame(); renderGame(); },
  'kids-pics': (el) => {
    const set = currentSet();
    if (!set || !isOwnSet(set)) return;
    const noPics = el.dataset.on === '0';
    if (!!set.noPics === noPics) return;
    if (noPics) set.noPics = true; else delete set.noPics;
    set.updated = Date.now();
    saveDB();
    render();
    toast(noPics ? 'Die Kinder sehen nur die Wörter.' : 'Die Kinder sehen die Bilder.');
  },
  'game-again': () => { stopGame(); renderGame(); },
  'blitz-answer': (el) => blitzAnswer(el.dataset.v === '1'),
  'blitz-level': (el) => blitzBegin(currentSet(), +el.dataset.level),
  'blitz-tap': (el) => blitzTap(+el.dataset.i),
  'scr-play': (el) => { const w = G.s.w; if (w) speak(w.foreign, currentSet().lang, { slow: !!el.dataset.slow }); },
  'scr-tile': (el) => scrambleTile(+el.dataset.id),
  'scr-slot': (el) => scrambleSlot(+el.dataset.k),
  'scr-hint': () => scrambleHint(),
  'scr-skip': () => { markResult(G.s.pk, G.s.w, false); G.s.i++; scrambleWord(currentSet()); },
  'bl-pop': (el) => balloonPop(el),
  'bl-level': (el) => balloonBegin(currentSet(), +el.dataset.level),
  'bl-count': (el) => { G.s.bcount = +el.dataset.n; $$('[data-action="bl-count"]').forEach((x) => x.setAttribute('aria-pressed', String(x === el))); },
  'rk-key': (el) => rocketGuess(el.dataset.k),
  'ws-pdf': () => searchPDF(),
  'duel-tap': (el) => duelTap(el),
};
