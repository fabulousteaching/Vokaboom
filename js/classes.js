/* Vokaboom – Klassen (für Lehrpersonen) und Kinder-Login
 *
 * Lehrperson (mit Konto): Klassen anlegen, Kinder eintragen (Vorname + erster Buchstabe des Nachnamens),
 * Portionen freigeben, Login-Kärtchen als PDF, Auswertung pro Kind und pro Wort.
 * Kind: meldet sich mit Benutzername (z. B. Maus67) und drei Bildern an – oder scannt den QR-Code auf dem
 * Kärtchen. Es sieht nur die freigegebenen Portionen; der Übungsstand wird ins Konto der Lehrperson gemeldet.
 * Datenbank: supabase/vokabelwelt.sql (Abschnitt „Klassen und Kinder-Logins“).
 */
'use strict';

/* =========================================================
   Kinder-Login
   ========================================================= */
const KID_KEY = 'vokaboom.kid';        // Anmeldung des Kindes auf diesem Gerät
const KID_DB_KEY = 'vokaboom.kiddb';   // Portionen + Übungsstand des Kindes, getrennt von eigenen Portionen
const kid = { token: '', first: '', initial: '', username: '', cls: '', sent: {}, busy: false, again: false, status: 'ok', sso: false, e1: false };
const isKid = () => !!kid.token;
const kidName = (k = kid) => `${k.first || k.first_name || ''}${(k.initial ?? k.last_initial) ? ` ${k.initial ?? k.last_initial}.` : ''}`;
const displayUser = (u) => String(u || '').charAt(0).toUpperCase() + String(u || '').slice(1);
const kidSvgURL = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const kidWordOf = (username) => (String(username || '').match(/^[a-z]+/) || [''])[0];
const kidWordImg = (username, cls = '') => {
  const s = typeof KID_WORDS === 'object' && KID_WORDS[kidWordOf(username)];
  return s ? `<img class="${cls}" src="${kidSvgURL(s)}" alt="" draggable="false">` : '';
};
// Kurzform fürs Kärtchen: die ersten zwei Buchstaben des Vornamens und der Anfangsbuchstabe („Le. M.“) –
// so sind Kinder mit gleichen Initialen trotzdem auseinanderzuhalten
const kidInitials = (k) => {
  const f = Array.from(String(k.first || k.first_name || '?').trim());
  const li = String((k.initial ?? k.last_initial) || '');
  return `${(f[0] || '?').toUpperCase()}${(f[1] || '').toLowerCase()}.${li ? ` ${li.charAt(0).toUpperCase()}.` : ''}`;
};
/** Was auf dem Kärtchen steht: 'pics' (3 Bilder), 'password' (eigenes Passwort pro Kind, Spalte pw) oder
 *  'class' (Klassenpasswort der Lehrperson, Spalte class_pw). Fehlt das Passwort, gelten die Bilder. */
function kidSecretOf(st) {
  const m = typeof cardCfg === 'function' ? cardCfg().secret : 'pics';
  if (m === 'password' && st?.pw) return 'password';
  if (m === 'class' && klass.list.find((c) => c.id === st?.class_id)?.class_pw) return 'class';
  return 'pics';
}
// Passwort: ein Wort und eine Zahl („Teich23“) – gleiche Wörter wie in supabase/vokabelwelt.sql (vokaboom_new_pw)
const KID_PW_WORDS = ['teich', 'wiese', 'wald', 'bach', 'see', 'hafen', 'garten', 'turm', 'strand', 'stein', 'regen', 'schnee', 'nebel', 'wind', 'blatt', 'nest', 'feder', 'kerze', 'lampe', 'tisch', 'stuhl', 'fenster', 'dach', 'zelt', 'kiste', 'korb', 'glocke', 'ring', 'perle', 'mantel', 'schal', 'socke', 'kappe', 'brille', 'pinsel', 'farbe', 'papier', 'karte', 'nudel', 'suppe', 'honig', 'butter', 'zucker', 'kakao', 'tomate', 'gurke', 'karotte', 'mais', 'nuss', 'beere', 'traube', 'zitrone', 'orange', 'flocke', 'welle', 'sonnenhut', 'kugel', 'besen', 'leiter', 'koffer'];
const rndInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const newKidPw = () => `${KID_PW_WORDS[rndInt(KID_PW_WORDS.length)]}${10 + rndInt(90)}`;
/** Anzeige wie beim Benutzernamen: gross geschrieben („Teich23“); beim Eintippen spielt gross/klein keine Rolle */
const showPw = (pw) => (pw ? pw.charAt(0).toUpperCase() + pw.slice(1) : '');
const KID_MODE_KEY = 'vokaboom.kidLoginMode';
const kidPwImg = (i, cls = '') => `<img class="${cls}" src="${kidSvgURL(KID_PW[i].svg)}" alt="${esc(KID_PW[i].de)}" draggable="false">`;
const picsList = (pics) => String(pics || '').split(',').map(Number).filter((n) => n >= 0 && n < 12);
const kidLoginUrl = (st) => `${siteUrl()}#k=${st.username}.${picsList(st.pics).join('-')}`;

/** Beim Start: Ist auf diesem Gerät ein Kind angemeldet? Dann dessen Speicher benutzen. */
function kidLoadSession() {
  try {
    const d = JSON.parse(localStorage.getItem(KID_KEY) || 'null');
    if (d && typeof d.token === 'string' && d.token) Object.assign(kid, d, { sent: d.sent && typeof d.sent === 'object' ? d.sent : {} });
  } catch { /* */ }
  if (isKid()) STORE_KEY = KID_DB_KEY;
}
/* Schüler-Gerät: Hat sich hier einmal ein Kind angemeldet, gibt es nach dem Abmelden keinen Gast-Modus mehr
   (sonst könnten Kinder abgemeldet gratis spielen und eigene Portionen anlegen). Dann geht es nur mit Anmeldung weiter. */
const KID_DEVICE_KEY = 'vokaboom.kidDevice';
const kidDeviceMarked = () => { try { return localStorage.getItem(KID_DEVICE_KEY) === '1'; } catch { return false; } };
const teacherSessionStored = () => { try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token/.test(k)); } catch { return false; } };
const kidGate = () => kidDeviceMarked() && !isKid() && !(typeof cloud === 'object' && cloud.uid) && !teacherSessionStored();
function kidGateHTML() {
  return `<section class="kid-gate">
    <div class="test-card">
      <h1>Bitte melde dich an</h1>
      <p class="lead">Auf diesem Gerät übst du mit deinem Kärtchen.</p>
      <div class="row center">
        <button type="button" class="btn primary" data-action="kid-login">Ich bin ein Kind</button>
        <button type="button" class="btn ghost" data-action="login" data-mode="login">Ich bin Lehrperson</button>
      </div>
    </div>
  </section>`;
}
function kidSaveSession() {
  const { token, first, initial, username, cls, clsSettings, sent, sso, e1 } = kid;
  try { localStorage.setItem(KID_DEVICE_KEY, '1'); } catch { /* */ }
  try { localStorage.setItem(KID_KEY, JSON.stringify({ token, first, initial, username, cls, clsSettings, sent, sso, e1 })); } catch { /* */ }
}

function kidErrorText(e) {
  const msg = String(e?.message || e || '');
  if (/too_many_attempts/.test(msg)) return 'Zu viele falsche Versuche. Warte 5 Minuten und probier es dann nochmal.';
  if (/session_invalid/.test(msg)) return 'Du wurdest abgemeldet. Melde dich mit deinem Kärtchen neu an.';
  if (/vokaboom_student|could not find the function|PGRST202/i.test(msg)) return 'Die Klassen sind in Supabase noch nicht eingerichtet: supabase/vokabelwelt.sql nochmals ganz ausführen.';
  return cloudErrorText(e);
}

/** Meldet ein Kind an. Liefert true (angemeldet) oder false (Name oder Bilder falsch). */
async function kidLogin(username, pics) { // pics: [3, 7, 11] oder Passwort-Text („teich23“ oder Klassenpasswort)
  const c = await cloudClient();
  const user = String(username || '').trim().toLowerCase();
  const { data, error } = await c.rpc('vokaboom_student_login', { p_username: user, p_pics: Array.isArray(pics) ? pics.join(',') : String(pics || '').trim().slice(0, 80) });
  if (error) throw error;
  if (!data || !data.token) return false;
  await kidStart(data.token, user);
  return isKid();
}
/** Mit einem Anmelde-Schlüssel als Kind anmelden. fromCookie: kam über das gemeinsame Anmelden aus Einmaleins. */
async function kidStart(token, user, { fromCookie = false } = {}) {
  if (isKid()) { try { if (typeof avatarFlushNow === 'function') await avatarFlushNow(2000); } catch { /* */ } kidForget(false); } // anderes Kind war noch angemeldet (geteiltes iPad)
  else saveNow(); // eigene Portionen bleiben unter dem normalen Speicherplatz
  Object.assign(kid, { token, username: user, first: '', initial: '', cls: '', sent: {}, status: 'ok', sso: fromCookie, e1: false });
  STORE_KEY = KID_DB_KEY;
  db = { sets: [], settings: { ...structuredClone(DEFAULT_SETTINGS), ...db.settings } };
  kidSaveSession();
  await kidRefresh();
  if (isKid() && !fromCookie) { kid.sso = SSO.kid.set({ u: kid.username, tool: 'v', t: kid.token }); kidSaveSession(); }
}
/** Gibt es das Kind auch in Einmaleins? (für den Knopf „1×1 Rechnen“) */
async function kidCheckEinmaleins() {
  if (!isKid() || !CLOUD_CFG.einmaleinsUrl) return;
  try {
    const c = await cloudClient();
    const { data, error } = await c.rpc('einmaleins_kid_linked', { p_from: 'vokaboom', p_token: kid.token });
    if (error) return;
    if (!!data !== kid.e1) { kid.e1 = !!data; kidSaveSession(); renderAccountSlot(); if (ui.view === 'home') render(); }
  } catch { /* Einmaleins nicht eingerichtet oder offline */ }
}

/** Freigegebene Portionen und eigenen Übungsstand holen */
async function kidRefresh() {
  if (!isKid()) return;
  const c = await cloudClient();
  const { data, error } = await c.rpc('vokaboom_student_data', { p_token: kid.token });
  if (error) {
    if (/session_invalid/.test(error.message || '')) { kidForget(); toast(kidErrorText(error), 'bad'); return; }
    throw error;
  }
  kid.first = data.student?.first || ''; kid.initial = data.student?.initial || ''; kid.cls = data.class?.name || '';
  kid.clsSettings = data.class?.settings && typeof data.class.settings === 'object' ? data.class.settings : {};
  kid.username = data.student?.username || kid.username;
  kidCheckEinmaleins();
  const prog = new Map((data.progress || []).map((p) => [p.set_id, p.data]));
  const old = new Map(db.sets.map((s) => [s.id, s]));
  db.sets = (data.sets || []).map((r) => {
    const s = cleanRemoteSet(r.data, r.set_id);
    if (!s) return null;
    const o = old.get(r.set_id);
    const localDirty = o && kid.sent[r.set_id] !== setHash(o.progress || {});
    s.progress = localDirty ? o.progress : (prog.get(r.set_id) || {});
    if (!localDirty) kid.sent[r.set_id] = setHash(s.progress);
    s.assigned = true;
    const gOff = data.games_off && Array.isArray(data.games_off[r.set_id]) ? data.games_off[r.set_id].filter((x) => typeof x === 'string') : [];
    if (gOff.length) s.gamesOff = [...new Set([...(s.gamesOff || []), ...gOff])];
    if (o) s.words.forEach((w) => { const ow = o.words.find((x) => x.id === w.id); if (ow && w.picStatus !== 'done' && ow.picStatus === 'done' && ow.foreign === w.foreign) { w.pic = ow.pic; w.picStatus = 'done'; } });
    return s;
  }).filter(Boolean);
  kid.status = 'ok';
  kidSaveSession();
  saveNow();
  renderShell(); bindTopSearch();
  if (typeof avatarLoad === 'function') avatarLoad(true).then(() => { if (ui.view === 'home' && isKid()) render(); });
  if (!['home', 'avatar', 'live'].includes(ui.view) && !currentSet()) ui.view = 'home'; // Live-Spiel: Kind bleibt im Warteraum (kam per QR-Code)
  if (['home', 'set', 'live'].includes(ui.view)) render(); else renderCrumbs();
}

async function kidPushNow() {
  if (!isKid()) return;
  if (kid.busy) { kid.again = true; return; }
  const dirty = db.sets.filter((s) => kid.sent[s.id] !== setHash(s.progress || {}));
  if (!dirty.length) return;
  kid.busy = true;
  try {
    const c = await cloudClient();
    for (const s of dirty) {
      const h = setHash(s.progress || {});
      const { error } = await c.rpc('vokaboom_student_save', { p_token: kid.token, p_set_id: s.id, p_data: s.progress || {} });
      if (error) throw error;
      kid.sent[s.id] = h;
    }
    kid.status = 'ok';
    kidSaveSession();
  } catch (e) {
    kid.status = 'error';
    if (/session_invalid/.test(e?.message || '')) { kid.busy = false; kidForget(); toast(kidErrorText(e), 'bad'); return; }
  } finally {
    kid.busy = false;
    renderAccountSlot();
  }
  if (kid.again) { kid.again = false; kidPushNow(); }
}
const kidPushSoon = debounce(kidPushNow, 1500);

async function kidLogout() {
  if (typeof previewGet === 'function' && previewGet()) { kidPreviewEnd(); return; }
  try { await kidPushNow(); } catch { /* */ }
  try { if (typeof avatarFlushNow === 'function') await avatarFlushNow(); } catch { /* */ } // Punkte, die noch auf dem Gerät liegen, ins Münzkonto
  try { const c = await cloudClient(); await c.rpc('vokaboom_student_logout', { p_token: kid.token }); } catch { /* */ }
  if (SSO.kid.get()?.u === kid.username) SSO.kid.clear(); // gemeinsames Anmelden: auch in Einmaleins abmelden
  kidForget();
  toast('Abgemeldet. Tschüss!');
}
/** Kind abmelden: dessen Daten vom Gerät entfernen, eigene Portionen wieder laden */
function kidForget(rerender = true) {
  if (typeof LV === 'object' && LV.role === 'player') { liveForget(); liveStop(); } // abgemeldet: auch aus dem Live-Spiel raus
  if (rerender && typeof previewGet === 'function' && previewGet()) setTimeout(kidPreviewEnd, 0); // Kinder-Ansicht der Lehrperson: zurück in ihr Konto
  try { localStorage.removeItem(KID_KEY); localStorage.removeItem(KID_DB_KEY); } catch { /* */ }
  Object.assign(kid, { token: '', first: '', initial: '', username: '', cls: '', sent: {}, status: 'ok', sso: false, e1: false });
  if (typeof AV === 'object') { AV.state = null; AV.draft = null; AV.capped = false; AV.capWarned = false; }
  STORE_KEY = MAIN_STORE_KEY;
  db = { sets: [], settings: structuredClone(DEFAULT_SETTINGS) };
  loadDB();
  if (!rerender) return;
  closeModal(true);
  ui.setId = null; ui.view = 'home';
  renderShell(); bindTopSearch(); render();
}

/** Gemeinsames Anmelden mit Einmaleins (Cookie auf fabulousteaching.ch): Kind übernehmen oder abmelden */
const ssoTried = new Set();
async function kidSsoCheck() {
  if (!SSO.DOMAIN || !cloudConfigured() || cloud.uid || SSO.teacherSignedIn(AUTH_KEY)) return;
  const c = SSO.kid.get();
  if (!c) { if (isKid() && kid.sso) { kidForget(); toast('Abgemeldet.'); } return; }
  if (isKid() && kid.username === c.u) { SSO.kid.set(c); if (!kid.sso) { kid.sso = true; kidSaveSession(); } return; } // Cookie erneuern
  const key = c.tool + c.t;
  if (ssoTried.has(key)) return;
  ssoTried.add(key);
  try {
    let tok = c.tool === 'v' ? c.t : '', user = c.u;
    if (c.tool === 'e') {
      const cl = await cloudClient();
      const { data } = await cl.rpc('einmaleins_kid_bridge', { p_from: 'einmaleins', p_token: c.t });
      if (data?.token) { tok = data.token; user = data.username || c.u; }
    }
    if (!tok) { if (isKid() && kid.sso) { kidForget(); toast('Abgemeldet.'); } return; } // anderes Kind ohne Vokaboom
    await kidStart(tok, user, { fromCookie: true });
    if (isKid()) toast(`Hallo ${kid.first}! Du bist angemeldet.`);
  } catch { ssoTried.delete(key); /* offline: später nochmals */ }
}
/** Knopf „1×1 Rechnen“: mit derselben Anmeldung nach Einmaleins */
function goEinmaleins() {
  const base = String(CLOUD_CFG.einmaleinsUrl || '').trim();
  if (!base) return;
  saveNow();
  kidPushNow().finally(() => { location.href = isKid() ? `${base}#sso=v.${kid.token}` : base; });
}

/** Login über den QR-Code auf dem Kärtchen (…#k=maus67.11-0-2) oder über den Knopf in Einmaleins (…#sso=e.<Schlüssel>) */
async function kidLoginFromHash() {
  const sso = location.hash.match(/^#sso=([ve])\.([0-9a-f-]{36})$/i);
  if (sso) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* */ }
    render();
    if (cloud.uid || SSO.teacherSignedIn(AUTH_KEY)) return true;
    try {
      let tok = sso[2], user = '';
      if (sso[1] === 'e') {
        const cl = await cloudClient();
        const { data } = await cl.rpc('einmaleins_kid_bridge', { p_from: 'einmaleins', p_token: sso[2] });
        tok = data?.token || ''; user = data?.username || '';
      }
      if (!tok) { toast('Für dich gibt es in Vokaboom noch keine Klasse. Frag deine Lehrperson.', 'bad'); return true; }
      if (isKid() && kid.token === tok) return true;
      await kidStart(tok, user);
      if (isKid()) toast(`Hallo ${kid.first}! Du bist angemeldet.`);
    } catch (e) { toast(kidErrorText(e), 'bad'); }
    return true;
  }
  // QR-Code eines Kärtchens: #k= meldet direkt an, #w= (Kind in beiden Tools) fragt zuerst, wo
  const m = location.hash.match(/^#([kw])=([a-z]+[0-9]{2,4})\.(\d{1,2})-(\d{1,2})-(\d{1,2})$/i);
  if (!m) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* */ }
  const user = m[2].toLowerCase(), pics = [m[3], m[4], m[5]].map(Number);
  render();
  if (m[1].toLowerCase() === 'w' && !(cloud.uid || SSO.teacherSignedIn(AUTH_KEY))) { openToolChooser(user, pics.join('-')); return true; }
  await kidLoginFromCard(user, pics);
  return true;
}

/* ---------- Ein QR-Code für beide Tools (gleich in Vokaboom und Teilmal) ----------
 * Kinder mit demselben Login in Vokaboom und Teilmal haben auf dem Kärtchen nur einen QR-Code (…#w=baum34.1-2-3).
 * Er fragt „Wo willst du dich anmelden?“: „bei Vokaboom“ oder „bei Teilmal“. Kinder, die nur ein Tool haben,
 * kommen mit ihrem QR-Code (…#k=…) direkt dorthin. */
const TOOL_HERE = 'vokaboom';
const TOOL_LOGOS = {
  vokaboom: '<svg viewBox="0 -6 80 78" aria-hidden="true"><defs><linearGradient id="tool-vk-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4F46E5"/><stop offset="1" stop-color="#7C3AED"/></linearGradient></defs><rect x="6" y="22" width="36" height="42" rx="10" fill="#FFB703" transform="rotate(-12 24 43)"/><rect x="14" y="20" width="38" height="46" rx="11" fill="url(#tool-vk-g)"/><path d="M23 34l10 18 10-18" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><g stroke-linecap="round"><path d="M54 13.1L52 2.3" stroke="#EC4899" stroke-width="4"/><path d="M57.8 13.2L63.3 1.9" stroke="#FFB703" stroke-width="4.4"/><path d="M60.3 16.2L70 11" stroke="#EC4899" stroke-width="4"/><path d="M61.5 19.7L68.9 20.5" stroke="#FFB703" stroke-width="3.6"/><path d="M50.2 14.7L45.7 10.6" stroke="#FFB703" stroke-width="3.6"/></g><circle cx="57.9" cy="-1.8" r="2" fill="#EC4899"/><circle cx="75.1" cy="14.7" r="1.9" fill="#FFB703"/><circle cx="71" cy="2.5" r="1.5" fill="#EC4899"/><circle cx="46.5" cy="3.1" r="1.5" fill="#EC4899"/></svg>',
  teilmal: '<svg viewBox="3 11 69 69" aria-hidden="true"><defs><linearGradient id="tool-tm-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0F766E"/><stop offset="1" stop-color="#0E7490"/></linearGradient></defs><path d="M27 12H56a15 15 0 0 1 15 15V42a15 15 0 0 1-15 15H39L22 70l3-13H27a15 15 0 0 1-15-15V27a15 15 0 0 1 15-15z" fill="#FF6B4A" transform="translate(-5 5) rotate(-7 41 40)"/><path d="M27 12H56a15 15 0 0 1 15 15V42a15 15 0 0 1-15 15H39L22 70l3-13H27a15 15 0 0 1-15-15V27a15 15 0 0 1 15-15z" fill="url(#tool-tm-g)"/><path d="M23 27l15 15M38 27 23 42" stroke="#fff" stroke-width="6.8" stroke-linecap="round"/><g fill="#FF6B4A"><circle cx="54" cy="27.5" r="4.3"/><circle cx="54" cy="41.5" r="4.3"/></g></svg>',
};
/** Adresse fürs Kärtchen: ein QR-Code; bei Kindern in beiden Tools zuerst die Frage, wo sie sich anmelden */
const cardQrUrl = (st, both) => `${siteUrl()}#${both ? 'w' : 'k'}=${st.username}.${picsList(st.pics).join('-')}`;
function openToolChooser(user, pics) {
  const other = String(CLOUD_CFG.einmaleinsUrl || '').trim();
  const tile = (tool, name, sub) => {
    const inner = `<span class="tool-logo" aria-hidden="true">${TOOL_LOGOS[tool]}</span><strong>bei ${name}</strong><small>${sub}</small>`;
    return tool === TOOL_HERE || !other
      ? `<button type="button" class="role-tile tool-tile ${tool}" data-action="tool-here" data-u="${esc(user)}" data-p="${esc(pics)}">${inner}</button>`
      : `<a class="role-tile tool-tile ${tool}" href="${esc(other)}#k=${esc(user)}.${esc(pics)}">${inner}</a>`;
  };
  openModal(`
    <header class="modal-head"><h2>Wo willst du dich anmelden?</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schliessen">${icon('x')}</button></header>
    <div class="role-pick tool-pick">
      ${tile('vokaboom', 'Vokaboom', 'ABC Vokabeln üben')}
      ${tile('teilmal', 'Teilmal', '1×1 Rechnen üben')}
    </div>
    <p class="small center muted">Wechseln kannst du später jederzeit mit dem Knopf auf deiner Startseite.</p>`, { label: 'Wo willst du dich anmelden?', cls: 'auth-modal role-modal tool-modal' });
}
/** Login mit dem QR-Code des Kärtchens (Benutzername und Bilder) */
async function kidLoginFromCard(user, pics) {
  if (isKid() && kid.username === user) { render(); return; }
  if (cloud.uid || SSO.teacherSignedIn(AUTH_KEY)) { openTeacherBlocks(); return; }
  toast('Anmelden …');
  try {
    if (await kidLogin(user, pics)) toast(`Hallo ${kid.first}! Du bist angemeldet.`);
    else toast('Dieses Kärtchen gilt nicht mehr. Frag deine Lehrperson nach einem neuen.', 'bad');
  } catch (e) { toast(kidErrorText(e), 'bad'); }
}
function openTeacherBlocks() {
  openModal(`
    <header class="modal-head"><h2>Kinder-Login</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <p>Auf diesem Gerät ist gerade eine Lehrperson angemeldet${cloud.user ? ` (<strong>${esc(cloud.user)}</strong>)` : ''}.</p>
    <p class="muted">Damit sich ein Kind anmelden kann, zuerst abmelden. Die Portionen der Lehrperson bleiben in ihrem Konto.</p>
    <footer class="modal-foot"><button type="button" class="btn ghost" data-action="close-modal">Abbrechen</button><button type="button" class="btn primary" data-action="logout">Lehrperson abmelden</button></footer>`, { label: 'Kinder-Login' });
}

/* ---------- Anmelde-Fenster für Kinder ---------- */
const kidForm = { picks: [] };
function openKidLogin() {
  if (!cloudConfigured()) { openLogin(); return; }
  if (cloud.uid) { openTeacherBlocks(); return; }
  kidForm.picks = [];
  openModal(`
    <header class="modal-head"><h2>Kinder-Login</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <form id="kid-form" class="auth-form kid-form" autocomplete="off" novalidate>
      <label class="field" for="kid-user"><span class="label">Dein Benutzername</span>
        <input id="kid-user" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="20" placeholder="z. B. Baum34" enterkeyhint="next"></label>
      <div class="seg kid-mode" role="group" aria-label="Wie meldest du dich an?">
        <button type="button" class="seg-btn" data-action="kid-pw-mode" data-mode="pics" aria-pressed="true">${icon('image')} Mit Bildern</button>
        <button type="button" class="seg-btn" data-action="kid-pw-mode" data-mode="password" aria-pressed="false">${icon('edit')} Mit Passwort</button>
      </div>
      <div class="kid-pw-pics" id="kid-pw-pics">
        <p class="label">Tippe deine 3 Bilder der Reihe nach an</p>
        <div class="kid-slots" id="kid-slots" aria-live="polite"></div>
        <div class="kid-grid">${KID_PW.map((p, i) => `<button type="button" class="kid-pic" data-action="kid-pick" data-i="${i}" aria-label="${esc(p.de)}">${kidPwImg(i)}</button>`).join('')}</div>
      </div>
      <label class="field kid-pw-words" for="kid-pw" hidden><span class="label">Dein Passwort</span>
        <input id="kid-pw" type="text" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="60" placeholder="steht auf deinem Kärtchen" enterkeyhint="go"></label>
      <p class="form-error" id="kid-error" role="alert"></p>
      <button class="btn primary big" type="submit" id="kid-submit">Los geht's ${icon('right')}</button>
    </form>
    <p class="muted small">${icon('image')} Oder scanne den QR-Code auf deinem Kärtchen mit der Kamera.</p>
    <p class="small"><button type="button" class="link-btn" data-action="login-choose">Zurück</button></p>`, { label: 'Kinder-Login', cls: 'auth-modal kid-modal' });
  renderKidSlots();
  let mode = 'pics'; try { mode = localStorage.getItem(KID_MODE_KEY) || 'pics'; } catch { /* */ }
  setKidLoginMode(mode === 'password' ? 'password' : 'pics', false);
  setTimeout(() => $('#kid-user')?.focus(), 60);
  $('#kid-form').addEventListener('submit', (e) => { e.preventDefault(); submitKidLogin(); });
}
function setKidLoginMode(mode, focus = true) {
  const w = $('.kid-pw-words'), p = $('#kid-pw-pics');
  if (!w) return;
  w.hidden = mode !== 'password'; p.hidden = mode === 'password';
  $$('.kid-mode .seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  try { localStorage.setItem(KID_MODE_KEY, mode); } catch { /* */ }
  kidForm.picks = []; renderKidSlots();
  const e = $('#kid-error'); if (e) e.textContent = '';
  if (focus) (!$('#kid-user')?.value.trim() ? $('#kid-user') : mode === 'password' ? $('#kid-pw') : null)?.focus();
}
function renderKidSlots() {
  const box = $('#kid-slots');
  if (!box) return;
  box.innerHTML = [0, 1, 2].map((k) => `<span class="kid-slot ${kidForm.picks[k] != null ? 'full' : ''}"><b>${k + 1}</b>${kidForm.picks[k] != null ? kidPwImg(kidForm.picks[k]) : ''}</span>`).join('')
    + `<button type="button" class="icon-btn subtle" data-action="kid-unpick" aria-label="Letztes Bild wegnehmen" title="Zurück" ${kidForm.picks.length ? '' : 'disabled'}>${icon('left')}</button>`;
}
function kidPick(i) {
  if (kidForm.picks.length >= 3) return;
  kidForm.picks.push(i);
  sfx.flip();
  renderKidSlots();
  if (kidForm.picks.length === 3 && $('#kid-user')?.value.trim()) submitKidLogin();
}
function kidUnpick() { kidForm.picks.pop(); renderKidSlots(); }
async function submitKidLogin() {
  const err = $('#kid-error'), btn = $('#kid-submit'), input = $('#kid-user');
  if (!err) return;
  const user = input.value.trim().replace(/\s+/g, '');
  if (!user) { err.textContent = 'Schreib zuerst deinen Benutzernamen (er steht auf deinem Kärtchen).'; input.focus(); return; }
  const typed = !$('.kid-pw-words')?.hidden;
  const pwText = ($('#kid-pw')?.value || '').trim();
  if (typed && pwText.replace(/[^a-z0-9äöü]/gi, '').length < 4) { err.textContent = 'Schreib dein Passwort vom Kärtchen.'; $('#kid-pw')?.focus(); return; }
  if (!typed && kidForm.picks.length < 3) { err.textContent = 'Tippe deine 3 Bilder an.'; return; }
  err.textContent = '';
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Anmelden …';
  try {
    const ok = await kidLogin(user, typed ? pwText : kidForm.picks);
    if (!ok) {
      if (!$('#kid-error')) return;
      err.textContent = typed ? 'Benutzername oder Passwort stimmt leider nicht. Schau genau auf dein Kärtchen und probier es nochmal.' : 'Das stimmt leider nicht. Schau genau auf dein Kärtchen und probier es nochmal.';
      sfx.bad();
      kidForm.picks = []; renderKidSlots();
      if (typed) $('#kid-pw')?.select();
      btn.disabled = false; btn.innerHTML = `Los geht's ${icon('right')}`;
      return;
    }
    closeModal(true);
    toast(`Hallo ${kid.first}! Du bist angemeldet.`);
  } catch (e) {
    if (!$('#kid-error')) return;
    err.textContent = kidErrorText(e);
    btn.disabled = false; btn.innerHTML = `Los geht's ${icon('right')}`;
  }
}

function kidAccountButtonHTML() {
  const st = kid.status === 'error' ? 'error' : kid.busy ? 'syncing' : 'ok';
  return `<button class="account-btn in kid" data-action="kid-account" title="${esc(kidName())} (${esc(displayUser(kid.username))})" aria-label="Angemeldet als ${esc(kidName())}">
    ${kidWordImg(kid.username, 'kid-av') || icon('user')}<span class="account-name">${esc(kid.first || displayUser(kid.username))}</span><i class="sync-dot ${st}" aria-hidden="true"></i></button>`;
}
function openKidAccount() {
  openModal(`
    <header class="modal-head"><h2>Hallo ${esc(kid.first)}!</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <div class="account-card">
      <span class="account-avatar kid-avatar" aria-hidden="true">${kidWordImg(kid.username)}</span>
      <div><strong>${esc(kidName())}</strong><p class="small muted">${esc(kid.cls)} · Benutzername ${esc(displayUser(kid.username))}</p></div>
    </div>
    <p class="muted small">${kid.status === 'error' ? 'Dein Übungsstand konnte gerade nicht gemeldet werden. Er wird gespeichert, sobald es wieder Internet hat.' : 'Was du übst, sieht deine Lehrperson automatisch.'}</p>
    <div class="row">
      <button type="button" class="btn secondary" data-action="kid-refresh">${icon('flip')} Neue Portionen holen</button>
      <button type="button" class="btn ghost" data-action="kid-logout">Abmelden</button>
    </div>`, { label: 'Mein Login' });
}

function kidHomeHTML() {
  const steps = ['cards', 'match', 'speak', 'dictation', 'test'];
  return `<section class="home kid-home">
    <div class="kid-hello">
      <span class="kid-hello-pic" aria-hidden="true">${kidWordImg(kid.username)}</span>
      <div><p class="eyebrow">${esc(kid.cls)}</p><h1>Hallo ${esc(kid.first)}!</h1><p class="lead">Wähle eine Portion und leg los.</p>
        <span class="row kid-hello-btns"><button class="btn secondary live-join-btn" data-action="live-join">🎯 Live-Spiel beitreten</button>
        ${kid.e1 && CLOUD_CFG.einmaleinsUrl ? '<button class="btn secondary other-tool" data-action="go-einmaleins"><span class="ot-tag">1×1</span> Rechnen üben</button>' : ''}</span></div>
    </div>
    ${typeof avatarLockNoteHTML === 'function' ? avatarLockNoteHTML() : ''}
    ${typeof reviewCardHTML === 'function' ? reviewCardHTML() : ''}
    ${typeof w3HomeCardsHTML === 'function' && avatarOn() && w3WebGL() ? (setTimeout(w3HomeSnaps), w3HomeCardsHTML()) : typeof avatarSVG === 'function' && avatarOn() ? `<button class="av-home-card" data-action="avatar-open">
      <span class="av-home-fig">${AV.state ? avatarSVG(AV.state.avatar, { idle: true, label: 'Mein Avatar' }) : ''}</span>
      <span><strong>Mein Avatar${AV.state?.fresh ? '<span class="av-new">Neu</span>' : ''}</strong>
        <span class="muted">${AV.state?.fresh ? 'Gestalte deine eigene Figur!' : 'Frisur, Kleider, Haustier …'}</span><br>
        ${AV_COIN_SVG} <b class="av-coin-n">${AV.state?.coins ?? '…'}</b> Münzen – verdiene mehr beim Üben</span>
    </button>` : ''}
    ${db.sets.length ? `<ul class="kid-sets">${db.sets.map((s) => {
      const p = s.progress || {};
      const done = steps.filter((k) => p[k]).length;
      return `<li><button class="kid-set" data-action="open-set" data-id="${s.id}">
        <strong>${flag(s.lang)} ${esc(s.name)}</strong>
        <small>${LANGS[langOf(s)].name} · ${s.words.length} Vokabeln${p.test?.best != null ? ` · Test ${p.test.best} %` : ''}</small>
        <span class="kid-steps" aria-label="${done} von 5 Übungen gemacht">${steps.map((k) => `<i class="${p[k] || (k === 'match' && p.games) ? 'on' : ''}"></i>`).join('')}</span>
      </button></li>`;
    }).join('')}</ul>` : `<div class="panel empty-kid"><p>Deine Lehrperson hat noch keine Portion freigegeben.</p><button class="btn secondary" data-action="kid-refresh">${icon('flip')} Nochmal schauen</button></div>`}
  </section>`;
}

/* =========================================================
   Klassen der Lehrperson
   ========================================================= */
const klass = { list: [], students: {}, progress: {}, loaded: false, loading: null, error: '', tab: 'kids', statSet: '', foreign: {}, team: {}, kidDetail: '', statMode: 'last', statDays: 2, cellDetail: null, confirm: '', busy: false };
const classById = (id) => klass.list.find((c) => c.id === id);
const currentClass = () => classById(ui.classId);
const studentsOf = (cid) => klass.students[cid] || [];

async function loadClasses() {
  if (klass.loading) return klass.loading;
  klass.loading = (async () => {
    try {
      const c = await cloudClient();
      const [cl0, st] = await Promise.all([
        c.from('vokaboom_classes').select('*').order('created_at'),
        c.from('vokaboom_students').select('*').order('first_name'),
        typeof loadCardCfg === 'function' ? loadCardCfg() : null, // Kärtchen-Einstellungen (gleich wie in Teilmal)
      ]);
      const cl = cl0;
      // Datenbank noch ohne neue Spalten (SQL-Skript nicht neu ausgeführt)?
      klass.noRules = !!cl.data?.length && !('rules' in cl.data[0]);
      klass.noPw = !!cl.data?.length && !('class_pw' in cl.data[0]);
      klass.noSettings = !!cl.data?.length && !('settings' in cl.data[0]);
      klass.oldPw = (st.data || []).some((x) => /-/.test(x.pw || '')); // Datenbank erzeugt noch lange Passwörter (altes SQL)
      if (cl.error) throw cl.error;
      if (st.error) throw st.error;
      klass.list = (cl.data || []).map((x) => ({ ...x, rules: x.rules && typeof x.rules === 'object' && !Array.isArray(x.rules) ? x.rules : {} }));
      klass.students = {};
      (st.data || []).forEach((s) => { (klass.students[s.class_id] = klass.students[s.class_id] || []).push(s); });
      await loadEinmaleinsLinks();
      // Rechte in Klassen, die andere mit mir teilen (fehlt die SQL-Funktion noch: Standard-Rechte)
      klass.perms = {};
      if (klass.list.some((x) => !classMine(x))) {
        try { const { data } = await c.rpc('vokaboom_my_perms'); if (data && typeof data === 'object' && !Array.isArray(data)) klass.perms = data; } catch { /* altes SQL */ }
      }
      // geteilte Klassen: freigegebene Portionen der anderen Lehrpersonen (nur zum Ansehen)
      klass.foreign = {}; klass.team = {};
      if (klass.list.some((x) => x.teacher_id !== cloud.uid || (x.set_ids || []).some((id) => !db.sets.some((s) => s.id === id)))) {
        try {
          const { data } = await c.rpc('vokaboom_class_sets');
          (Array.isArray(data) ? data : []).forEach((r) => { const s = typeof cleanRemoteSet === 'function' ? cleanRemoteSet(r.data, r.set_id) : null; if (s && !db.sets.some((x) => x.id === s.id)) klass.foreign[s.id] = { ...s, assigned: true, foreign: true }; });
        } catch { /* altes SQL: ohne geteilte Klassen */ }
      }
      klass.loaded = true; klass.error = '';
    } catch (e) {
      klass.error = classErrorText(e);
    } finally { klass.loading = null; }
  })();
  return klass.loading;
}
/** Einmaleins (gleiches Supabase-Projekt): Welche Kinder haben dort dasselbe Login? */
async function loadEinmaleinsLinks() {
  klass.e1 = null;
  try {
    const c = await cloudClient();
    const [a, b] = await Promise.all([
      c.from('einmaleins_classes').select('vokaboom_class,settings'),
      c.from('einmaleins_students').select('username,vokaboom_id'),
    ]);
    if (a.error || b.error) return;
    const linked = new Map();
    (a.data || []).forEach((x) => { if (x.vokaboom_class) linked.set(x.vokaboom_class, new Set(Array.isArray(x.settings?.vbSkip) ? x.settings.vbSkip : [])); });
    klass.e1 = { byVid: new Map((b.data || []).filter((x) => x.vokaboom_id).map((x) => [x.vokaboom_id, x.username])), usernames: new Set((b.data || []).map((x) => x.username)), linked };
  } catch { /* Einmaleins nicht eingerichtet */ }
}
/** Hat dieses Kind in Einmaleins dasselbe Login (oder bekommt es beim ersten Anmelden dort)? */
function einmaleinsLoginOf(st) {
  const e = klass.e1, base = String(CLOUD_CFG.einmaleinsUrl || '').trim();
  if (!e || !base) return '';
  const u = e.byVid.get(st.id);
  const ok = u ? u === st.username : (e.linked.has(st.class_id) && !e.linked.get(st.class_id).has(st.id) && !e.usernames.has(st.username));
  return ok ? `${base}#k=${st.username}.${picsList(st.pics).join('-')}` : '';
}
async function loadClassProgress(cid) {
  const ids = studentsOf(cid).map((s) => s.id);
  const map = {};
  if (ids.length) {
    const c = await cloudClient();
    const { data, error } = await c.from('vokaboom_progress').select('student_id,set_id,data,updated_at').in('student_id', ids);
    if (error) throw error;
    (data || []).forEach((r) => { (map[r.student_id] = map[r.student_id] || {})[r.set_id] = { ...(r.data || {}), _at: r.updated_at }; });
  }
  klass.progress[cid] = map;
}
function classErrorText(e) {
  const msg = String(e?.message || e || ''), code = String(e?.code || '');
  if (/not_allowed/.test(msg)) return PERM_ONLY;
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || /vokaboom_|does not exist|could not find/i.test(msg)) return 'Die Klassen sind in Supabase noch nicht eingerichtet: Bitte supabase/vokabelwelt.sql im SQL Editor nochmals ganz ausführen.';
  if (/class_full/.test(msg)) return 'In einer Klasse haben höchstens 60 Kinder Platz.';
  return cloudErrorText(e);
}

/* =========================================================
   Klasse mit weiteren Lehrpersonen teilen
   Wem die Klasse gehört, lädt per E-Mail-Adresse ein (Einladungslink, 30 Tage gültig, nur für genau dieses Konto).
   Eingeladene dürfen alles ausser: Klasse löschen, einladen, entfernen. (SQL: supabase/vokabelwelt.sql)
   ========================================================= */
const classMine = (c) => !c.teacher_id || c.teacher_id === cloud.uid;
// dieses Tool, das andere Tool, und: Gibt es zu dieser Klasse eine verbundene Klasse im anderen Tool?
const TEAM = { rpc: 'vokaboom', me: 'Vokaboom', other: 'Teilmal', linked: (c) => !!klass.e1?.linked?.has(c.id) };
/* ---------- Rechte der weiteren Lehrpersonen (SQL: perms in vokaboom_class_teachers, Vokaboom und Teilmal gleich) ----------
   Die Hauptlehrperson (ihr gehört die Klasse) darf immer alles. Ohne Eintrag: alles ausser Kinder löschen. */
const PERMS = [ // [Schlüssel, Titel, Erklärung, kurz]
  ['kids', 'Kinder hinzufügen', 'Neue Kinder in die Klasse aufnehmen.', 'Kinder hinzufügen'],
  ['del', 'Kinder löschen', 'Ein Kind samt Login und Übungsstand löschen.', 'Kinder löschen'],
  ['logins', 'Login-Kärtchen', 'Neue Bilder und Passwörter für Kinder, Klassenpasswort.', 'Login-Kärtchen ändern'],
  ['settings', 'Portionen, Spielsperren und Einstellungen', 'Portionen freigeben, Spiele sperren, Wiederholen, Klasse umbenennen.', 'Einstellungen ändern'],
];
const PERM_ONLY = 'Das darf in dieser Klasse nur die Hauptlehrperson.';
const permOn = (p, k) => (typeof p?.[k] === 'boolean' ? p[k] : k !== 'del');
const permsMissing = (p) => PERMS.filter(([k]) => !permOn(p, k)).map((x) => x[3]);
/** Darf ich das in dieser Klasse? */
function classMay(c, perm) { return !c || classMine(c) || permOn(klass.perms?.[c.id], perm); }
const permLockNote = (txt = 'Ändern darf hier nur die Hauptlehrperson.') => `<p class="perm-note">🔒 ${txt}</p>`;
/** Fenster: Rechte einer weiteren Lehrperson (nur die Hauptlehrperson) */
function openTeamPerms(cid, tid) {
  const c = klass.list.find((x) => x.id === cid), x = (klass.team[cid]?.teachers || []).find((y) => y.id === tid);
  if (!c || !x) return;
  openModal(`<header class="modal-head"><h2>Rechte</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <form id="perm-form" class="modal-body" autocomplete="off">
      <p>Was darf <strong>${esc(x.email || '–')}</strong> in der Klasse <strong>${esc(c.name)}</strong>?</p>
      <div class="perm-list">${PERMS.map(([k, t, h]) => `<label class="switch big"><input type="checkbox" data-perm="${k}" ${permOn(x.perms, k) ? 'checked' : ''}><span>${t}<small>${h}</small></span></label>`).join('')}</div>
      <p class="small muted">Die Übersicht sehen alle Lehrpersonen der Klasse. Die Klasse löschen und Lehrpersonen einladen oder entfernen kannst nur du.${TEAM.linked(c) ? ` Die Rechte gelten auch in ${TEAM.other}.` : ''}</p>
      <p class="form-error" id="perm-error" role="alert"></p>
      <div class="row end"><button type="button" class="btn ghost" data-action="close-modal">Abbrechen</button><button class="btn primary" type="submit">Speichern</button></div>
    </form>`, { label: 'Rechte', cls: 'team-modal' });
  const f = $('#perm-form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type="submit"]'), err = $('#perm-error');
    const perms = Object.fromEntries($$('#perm-form [data-perm]').map((cb) => [cb.dataset.perm, cb.checked]));
    btn.disabled = true; err.textContent = '';
    try {
      const cl = await cloudClient();
      const { data, error } = await cl.rpc(`${TEAM.rpc}_team_perms`, { p_class: cid, p_teacher: tid, p_perms: perms });
      if (error) throw error;
      x.perms = data && typeof data === 'object' ? data : perms;
      closeModal(true); render();
      toast('Rechte gespeichert.');
    } catch (ex) { err.textContent = teamErrorText(ex); btn.disabled = false; }
  });
}
const INVITE_KEY = 'vokaboom.invite';
const inviteUrl = (tok) => `${siteUrl()}#invite=${tok}`;
function teamErrorText(e) {
  const m = String(e?.message || e || '');
  if (/bad_email/.test(m)) return 'Das ist keine gültige E-Mail-Adresse.';
  if (/own_email/.test(m)) return 'Das ist deine eigene Adresse.';
  if (/already_member/.test(m)) return 'Diese Lehrperson ist schon in der Klasse.';
  if (/too_many/.test(m)) return 'Es sind schon 10 Einladungen offen. Zieh zuerst eine zurück.';
  if (/wrong_email/.test(m)) return 'Diese Einladung gilt für eine andere E-Mail-Adresse.';
  if (/invite_used/.test(m)) return 'Diese Einladung wurde schon benutzt.';
  if (/invite_expired/.test(m)) return 'Diese Einladung ist abgelaufen. Bitte lass dich neu einladen.';
  if (/invite_unknown/.test(m)) return 'Diese Einladung gibt es nicht mehr.';
  if (/not_allowed/.test(m)) return 'Das darf nur die Hauptlehrperson dieser Klasse.';
  if (/_(invite_|class_team|team_remove|team_perms)|could not find|PGRST202/i.test(`${m} ${e?.code || ''}`)) return 'Dafür zuerst das SQL-Skript dieses Tools in Supabase nochmals ausführen.';
  return classErrorText(e);
}
async function loadTeam(cid, force = false) {
  if (!force && klass.team[cid] && klass.team[cid] !== 'error') return;
  klass.team[cid] = 'loading';
  try {
    const c = await cloudClient();
    const { data, error } = await c.rpc(`${TEAM.rpc}_class_team`, { p_class: cid });
    if (error) throw error;
    klass.team[cid] = data || { teachers: [], invites: [] };
  } catch (e) { klass.team[cid] = { error: teamErrorText(e) }; }
  if (ui.view === 'class' && klass.tab === 'kids' && currentClass()?.id === cid) render();
}
function classTeamHTML(c) {
  const t = klass.team[c.id];
  if (!t) { loadTeam(c.id); }
  const mine = classMine(c);
  let body;
  if (!t || t === 'loading') body = '<p class="muted small"><span class="spinner"></span> Wird geladen …</p>';
  else if (t.error) body = `<p class="muted small">${esc(t.error)}</p>`;
  else {
    const row = (email, tag, btn = '', sub = '') => `<li class="team-row"><span class="team-who">${icon('user')}<span>${esc(email || '–')}</span>${tag ? `<span class="pill">${tag}</span>` : ''}${sub ? `<small class="team-perms">${esc(sub)}</small>` : ''}</span>${btn}</li>`;
    const permTxt = (x) => (!mine || !('perms' in x) ? '' : permsMissing(x.perms).length ? `Darf alles ausser: ${permsMissing(x.perms).join(', ')}` : 'Darf alles');
    body = `<ul class="team-list">
      ${row(t.owner?.email, t.owner?.me ? 'du · Hauptlehrperson' : 'Hauptlehrperson')}
      ${(t.teachers || []).map((x) => row(x.email, x.me ? 'du' : '', mine ? `<span class="row">${'perms' in x ? `<button class="btn small secondary" data-action="team-perms" data-id="${x.id}" data-cls="${c.id}">${icon('sliders')} Rechte</button>` : ''}<button class="btn small ghost" data-action="team-remove" data-id="${x.id}" data-cls="${c.id}">Entfernen</button></span>` : x.me ? `<button class="btn small ghost" data-action="team-leave" data-id="${x.id}" data-cls="${c.id}">Klasse verlassen</button>` : '', permTxt(x))).join('')}
      ${(t.invites || []).map((x) => `<li class="team-row pending"><span class="team-who">${icon('mail')}<span>${esc(x.email)}</span><span class="pill">eingeladen – noch nicht angenommen</span></span>
        <span class="row"><button class="btn small secondary" data-action="team-invite-resend" data-email="${esc(x.email)}" data-token="${esc(x.token)}" data-cls="${c.id}">Nochmals senden</button><button class="btn small ghost" data-action="team-invite-del" data-token="${esc(x.token)}" data-cls="${c.id}">Zurückziehen</button></span></li>`).join('')}
    </ul>`;
  }
  return `<div class="panel team-panel">
    <div class="stats-head"><h2>Lehrpersonen dieser Klasse</h2>${mine ? `<button class="btn small primary" data-action="team-invite" data-cls="${c.id}">${icon('plus')} Lehrperson einladen</button>` : ''}</div>
    <p class="hint">${mine ? 'Eingeladene Lehrpersonen sehen die Übersicht. Was sie ändern dürfen, legst du bei «Rechte» fest – Kinder löschen kannst zuerst nur du. Die Klasse löschen und einladen kannst immer nur du.'
      : `Diese Klasse wurde mit dir geteilt. Nur die Hauptlehrperson kann: ${['die Klasse löschen', 'Lehrpersonen einladen', ...permsMissing(klass.perms?.[c.id])].join(', ')}.`}</p>
    ${body}
  </div>`;
}
/** Fenster: E-Mail-Adresse eingeben */
function openTeamInvite(cid) {
  const c = klass.list.find((x) => x.id === cid); if (!c) return;
  openModal(`<header class="modal-head"><h2>Lehrperson einladen</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <form id="team-form" class="modal-body" autocomplete="off">
      <p>Wen möchtest du zur Klasse <strong>${esc(c.name)}</strong> einladen?</p>
      <label class="field" for="team-email"><span class="label">E-Mail-Adresse der Lehrperson</span>
        <input id="team-email" type="email" inputmode="email" required placeholder="vorname.name@schule.ch"></label>
      ${typeof toolBoth === 'function' && toolBoth() && TEAM.linked(c) ? `<label class="switch big"><input type="checkbox" id="team-both"><span>Auch in ${TEAM.other} einladen<small>Die Klasse ist mit ${TEAM.other} verbunden. Angehakt betreut die Lehrperson sie in beiden Tools mit, sonst nur in ${TEAM.me}.</small></span></label>` : ''}
      <p class="small muted">${TEAM.me} schickt ihr eine E-Mail mit einem Einladungslink. Hat sie noch kein Konto, kann sie mit genau dieser Adresse eines erstellen. Sie darf danach alles ausser Kinder löschen – das änderst du später bei «Rechte».</p>
      <p class="form-error" id="team-error" role="alert"></p>
      <div class="row end"><button type="button" class="btn ghost" data-action="close-modal">Abbrechen</button><button class="btn primary" type="submit">${icon('mail')} Einladung senden</button></div>
    </form>`, { label: 'Lehrperson einladen', cls: 'team-modal' });
  const f = $('#team-form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#team-email').value.trim(), err = $('#team-error'), btn = f.querySelector('[type="submit"]');
    btn.disabled = true; err.textContent = '';
    try {
      const cl = await cloudClient();
      const both = !!$('#team-both')?.checked;
      const { data, error } = await cl.rpc(`${TEAM.rpc}_invite_create`, { p_class: cid, p_email: email, p_both: both });
      if (error) throw error;
      loadTeam(cid, true);
      btn.textContent = 'Wird gesendet …';
      const r = await sendInviteMail(data);
      if (r.ok && !f.isConnected) toast(`✉️ Einladung an ${email} verschickt.`);
      else if (r.ok) openTeamInviteSent(cid, email, data, both);
      else openTeamInviteLink(cid, email, data, both, r.why);
    } catch (ex) { err.textContent = teamErrorText(ex); btn.disabled = false; }
  });
  setTimeout(() => $('#team-email')?.focus(), 60);
}
/* ---------- Einladung direkt per E-Mail (Supabase-Funktion „invite-mail“, siehe supabase/ANLEITUNG.md) ----------
   Ist die Funktion noch nicht eingerichtet oder klappt der Versand nicht, geht es wie bisher mit dem eigenen Mailprogramm. */
let inviteMailOff = false; // Funktion fehlt oder ist noch nicht fertig eingerichtet: nicht bei jedem Klick nochmals probieren
const INVITE_MAIL_QUIET = ['missing', 'no_key', 'setup', 'no_service_key'];
async function sendInviteMail(token) {
  if (inviteMailOff) return { ok: false, why: 'missing' };
  let why = 'net';
  try {
    const c = await cloudClient();
    const { error } = await c.functions.invoke('invite-mail', { body: { app: TEAM.rpc, token } });
    if (!error) return { ok: true };
    try { why = (await error.context?.json?.())?.error || ''; } catch { why = ''; }
    if (!why) why = error.context?.status === 404 || /FunctionsFetchError|FunctionsRelayError/.test(error.name || '') ? 'missing' : 'server';
  } catch { /* offline o. Ä. */ }
  if (INVITE_MAIL_QUIET.includes(why)) inviteMailOff = true;
  return { ok: false, why };
}
function inviteWhyText(why) {
  if (!why || INVITE_MAIL_QUIET.includes(why)) return '';
  if (why === 'too_soon') return 'Diese Einladung wurde eben erst per E-Mail verschickt. Nochmals geht es in einer Minute.';
  if (why === 'too_often') return 'Diese Einladung wurde schon 5-mal per E-Mail verschickt – öfter geht es nicht.';
  if (why === 'limit') return `${TEAM.me} hat heute schon sehr viele Einladungen verschickt. Morgen geht es wieder.`;
  return `${TEAM.me} konnte die E-Mail gerade nicht verschicken.`;
}
/** Fenster: Einladung ist per E-Mail unterwegs */
function openTeamInviteSent(cid, email, token, both = false) {
  const url = inviteUrl(token);
  openModal(`<header class="modal-head"><h2>Einladung verschickt</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <div class="modal-body">
      <p>✉️ Die Einladung ist per E-Mail an <strong>${esc(email)}</strong> unterwegs${both ? ` – für ${TEAM.me} und ${TEAM.other}` : ''}.</p>
      <p class="small muted">Der Link darin gilt 30 Tage und nur für das Konto mit dieser Adresse. Kommt nichts an, hilft ein Blick in den Spam-Ordner – oder du schickst den Link selbst.</p>
      <div class="row end"><button type="button" class="btn ghost" data-action="team-copy" data-url="${esc(url)}">${icon('copy')} Link kopieren</button><button type="button" class="btn primary" data-action="close-modal">Fertig</button></div>
    </div>`, { label: 'Einladung verschickt', cls: 'team-modal' });
}
/** Liste: «Nochmals senden» */
async function teamInviteResend(el) {
  const { cls, email, token } = el.dataset;
  if (el.disabled) return;
  const old = el.textContent;
  el.disabled = true; el.textContent = 'Wird gesendet …';
  const r = await sendInviteMail(token);
  el.disabled = false; el.textContent = old;
  if (r.ok) toast(`✉️ Einladung nochmals an ${email} geschickt.`);
  else openTeamInviteLink(cls, email, token, false, r.why);
}
/** Fenster: Einladung verschicken (eigenes Mailprogramm) oder Link kopieren – wenn der direkte Versand nicht geht */
function openTeamInviteLink(cid, email, token, both = false, why = '') {
  const c = klass.list.find((x) => x.id === cid); if (!c || !token) return;
  const url = inviteUrl(token);
  const where = both ? `${TEAM.me} und ${TEAM.other}` : TEAM.me;
  const subject = `Einladung zur Klasse ${c.name} in ${where}`;
  const text = `Hallo\n\nIch lade dich ein, in ${where} mit mir die Klasse «${c.name}» zu betreuen.\n\nKlick auf diesen Link und melde dich mit der Adresse ${email} an (oder erstelle damit ein Konto):\n${url}\n\nDer Link gilt 30 Tage.\n\nLiebe Grüsse`;
  const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  openModal(`<header class="modal-head"><h2>Einladung verschicken</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <div class="modal-body">
      ${inviteWhyText(why) ? `<p class="invite-why" role="status">${esc(inviteWhyText(why))}</p>` : ''}
      <p>Die Einladung für <strong>${esc(email)}</strong> ist bereit${both ? ` (für ${TEAM.me} und ${TEAM.other})` : ''}. Schick sie jetzt${inviteWhyText(why) ? ' selbst' : ''} ab:</p>
      <div class="row"><a class="btn primary" href="${esc(mailto)}">${icon('mail')} E-Mail schreiben</a><button type="button" class="btn secondary" data-action="team-copy" data-url="${esc(url)}">${icon('copy')} Link kopieren</button></div>
      <p class="small muted">„E-Mail schreiben“ öffnet dein Mailprogramm mit fertigem Text – du musst nur noch senden. Der Link gilt 30 Tage und nur für das Konto mit dieser Adresse.</p>
      <input class="invite-link" type="text" readonly value="${esc(url)}" aria-label="Einladungslink" onclick="this.select()">
      <div class="row end"><button type="button" class="btn ghost" data-action="close-modal">Fertig</button></div>
    </div>`, { label: 'Einladung verschicken', cls: 'team-modal' });
}
async function teamRemove(cid, tid, leave = false) {
  try {
    const cl = await cloudClient();
    const { error } = await cl.rpc(`${TEAM.rpc}_team_remove`, { p_class: cid, p_teacher: tid });
    if (error) throw error;
    if (leave) { klass.loaded = false; ui.view = 'classes'; toast('Du hast die Klasse verlassen.'); await loadClasses(); render(); return; }
    toast('Lehrperson entfernt.'); loadTeam(cid, true);
  } catch (e) { toast(teamErrorText(e), 'bad'); }
}
async function teamInviteDelete(cid, token) {
  try {
    const cl = await cloudClient();
    const { error } = await cl.rpc(`${TEAM.rpc}_invite_delete`, { p_token: token });
    if (error) throw error;
    toast('Einladung zurückgezogen.'); loadTeam(cid, true);
  } catch (e) { toast(teamErrorText(e), 'bad'); }
}
function teamCopy(text) {
  const done = () => toast('Link kopiert.');
  const fallback = () => {
    const tmp = document.querySelector('.invite-link') ? null : Object.assign(document.createElement('textarea'), { value: text });
    if (tmp) { tmp.setAttribute('readonly', ''); tmp.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(tmp); }
    const el = tmp || document.querySelector('.invite-link');
    el.select(); try { if (document.execCommand('copy')) done(); } catch { /* von Hand kopieren */ } tmp?.remove();
  };
  try { navigator.clipboard.writeText(text).then(done, fallback); } catch { fallback(); }
}
/* =========================================================
   Kinder-Ansicht für die Lehrperson
   Die Lehrperson sieht Vokaboom genau so wie eines ihrer Kinder – ohne sich ab- und wieder anzumelden.
   Dazu wird ihre Anmeldung auf diesem Gerät kurz zur Seite gelegt und das Kind angemeldet (mit dem Passwort,
   das die Lehrperson ohnehin sieht). „Zurück zur Lehrperson“ stellt alles wieder her. Nur für eigene Klassen.
   ========================================================= */
const PREVIEW_KEY = 'vokaboom.preview';
function previewGet() { try { return JSON.parse(localStorage.getItem(PREVIEW_KEY) || 'null'); } catch { return null; } }
function openKidPreview(sid) {
  const st = Object.values(klass.students).flat().find((x) => x.id === sid);
  if (!st) return;
  openModal(`<header class="modal-head"><h2>👀 Kinder-Ansicht</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
    <div class="modal-body">
      <p>Du siehst Vokaboom gleich so wie <strong>${esc(kidName(st))}</strong>: Portionen, Übungen, Spiele, Avatar und Münzen.</p>
      <p class="small muted"><strong>Achtung:</strong> Was du in dieser Ansicht übst, spielst oder kaufst, zählt für dieses Kind (Übungsstand, Zeit, Münzen). Am besten legst du dafür ein eigenes Test-Kind an, z. B. „Test K.“.</p>
      <p class="small muted">Unten erscheint ein Balken „Zurück zur Lehrperson“ – damit bist du sofort wieder in deinem Konto.</p>
      <p class="form-error" id="preview-error" role="alert"></p>
      <div class="row end"><button type="button" class="btn ghost" data-action="close-modal">Abbrechen</button><button type="button" class="btn primary" data-action="kid-preview-go" data-id="${st.id}">Als ${esc(st.first_name || 'Kind')} ansehen</button></div>
    </div>`, { label: 'Kinder-Ansicht', cls: 'team-modal' });
}
async function kidPreviewGo(sid) {
  const st = Object.values(klass.students).flat().find((x) => x.id === sid), err = $('#preview-error');
  if (!st || !cloud.uid) return;
  try {
    const store = SSO.authStorage(AUTH_KEY), auth = store.getItem(AUTH_KEY);
    if (!auth) throw new Error('no_session');
    const had = typeof kidDeviceMarked === 'function' && kidDeviceMarked();
    saveNow();
    // Kind anmelden (Bilder-Passwort oder Wort-Passwort – beides sieht die Lehrperson in der Klasse)
    const c = await cloudClient();
    let tok = null;
    for (const secret of [st.pics, st.pw].filter(Boolean)) {
      const { data, error } = await c.rpc('vokaboom_student_login', { p_username: st.username, p_pics: String(secret) });
      if (error) throw error;
      if (data?.token) { tok = data.token; break; }
    }
    if (!tok) throw new Error('login_failed');
    localStorage.setItem(PREVIEW_KEY, JSON.stringify({ auth, cls: st.class_id, had, name: kidName(st), at: Date.now() }));
    store.removeItem(AUTH_KEY);                                  // Lehrperson auf diesem Gerät zur Seite legen (nicht abmelden)
    localStorage.removeItem(KID_DB_KEY);
    localStorage.setItem(KID_KEY, JSON.stringify({ token: tok, first: st.first_name || '', initial: st.last_initial || '', username: st.username, cls: '', sent: {}, sso: false, e1: false }));
    location.reload();
  } catch (e) {
    if (err) err.textContent = /login_failed/.test(e?.message || '') ? 'Das Kind konnte nicht angemeldet werden. Gib ihm ein neues Passwort (🔀) und versuch es nochmals.' : (typeof kidErrorText === 'function' ? kidErrorText(e) : 'Das hat nicht geklappt.');
  }
}
/** Zurück zur Lehrperson: Kind abmelden, Anmeldung der Lehrperson wiederherstellen */
async function kidPreviewEnd() {
  const p = previewGet();
  if (!p) return;
  try { if (isKid()) { await kidPushNow().catch(() => {}); if (typeof avatarFlushNow === 'function') await avatarFlushNow().catch(() => {}); const c = await cloudClient(); await c.rpc('vokaboom_student_logout', { p_token: kid.token }); } } catch { /* */ }
  try { if (typeof SSO === 'object' && SSO.kid.get()?.u === kid.username) SSO.kid.clear(); } catch { /* */ }
  try {
    localStorage.removeItem(KID_KEY); localStorage.removeItem(KID_DB_KEY);
    if (!p.had) localStorage.removeItem(KID_DEVICE_KEY);
    if (p.auth) SSO.authStorage(AUTH_KEY).setItem(AUTH_KEY, p.auth);
    localStorage.removeItem(PREVIEW_KEY);
  } catch { /* */ }
  location.reload();
}
/** Balken oben, solange die Kinder-Ansicht läuft; ohne angemeldetes Kind gleich zurück zur Lehrperson */
function kidPreviewInit() {
  const p = previewGet();
  if (!p) return;
  if (!isKid() || Date.now() - (p.at || 0) > 12 * 3600e3) { kidPreviewEnd(); return; }
  if (document.getElementById('preview-bar')) return;
  const el = document.createElement('div');
  el.id = 'preview-bar'; el.className = 'preview-bar';
  el.innerHTML = `<span>👀 <strong>Kinder-Ansicht</strong> als ${esc(p.name || 'Kind')}</span><button type="button" class="btn small" data-action="kid-preview-end">Zurück zur Lehrperson</button>`;
  document.body.appendChild(el);
  document.body.classList.add('has-preview-bar');
  el.querySelector('button').addEventListener('click', () => kidPreviewEnd());
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', kidPreviewInit); else setTimeout(kidPreviewInit, 0); }

/* ---------- Einladung annehmen: …#invite=<Schlüssel> ---------- */
function inviteFromHash() {
  const m = location.hash.match(/^#invite=([0-9a-f-]{36})$/i);
  if (!m) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* */ }
  try { localStorage.setItem(INVITE_KEY, m[1]); } catch { /* */ }
  render();
  inviteTry();
  return true;
}
let inviteBusy = false;
async function inviteTry() {
  let tok = '';
  try { tok = localStorage.getItem(INVITE_KEY) || ''; } catch { /* */ }
  if (!tok || inviteBusy || !cloudConfigured()) return;
  const drop = () => { try { localStorage.removeItem(INVITE_KEY); } catch { /* */ } };
  if (isKid()) { drop(); toast('Dieser Link ist für Lehrpersonen. Du bist als Kind angemeldet.'); return; }
  inviteBusy = true;
  try {
    const cl = await cloudClient();
    if (!cloud.uid) {
      if (SSO.teacherSignedIn(AUTH_KEY)) return; // Anmeldung wird gerade wiederhergestellt: kommt gleich nochmal
      const { data: info } = await cl.rpc(`${TEAM.rpc}_invite_info`, { p_token: tok });
      if (!info) { drop(); toast('Diese Einladung gibt es nicht mehr.', 'bad'); return; }
      if (info.state !== 'open') { drop(); toast(info.state === 'used' ? 'Diese Einladung wurde schon benutzt.' : 'Diese Einladung ist abgelaufen.', 'bad'); return; }
      openModal(`<header class="modal-head"><h2>Einladung zur Klasse ${esc(info.class)}</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
        <div class="modal-body">
          <p>Du wurdest eingeladen, in ${info.both ? `${TEAM.me} und ${TEAM.other}` : TEAM.me} die Klasse <strong>${esc(info.class)}</strong> mitzubetreuen.</p>
          <p>Die Einladung gilt für <strong>${esc(info.email)}</strong>. Melde dich mit dieser Adresse an – oder erstelle damit ein Konto.</p>
          <div class="row"><button type="button" class="btn primary" data-action="login" data-mode="login">Anmelden</button><button type="button" class="btn secondary" data-action="login" data-mode="create">Konto erstellen</button></div>
          <p class="small muted">Nach dem Anmelden wirst du automatisch zur Klasse hinzugefügt.</p>
        </div>`, { label: 'Einladung', cls: 'team-modal' });
      return;
    }
    const { data, error } = await cl.rpc(`${TEAM.rpc}_invite_accept`, { p_token: tok });
    if (error) {
      if (/wrong_email/.test(error.message || '')) {
        const { data: info } = await cl.rpc(`${TEAM.rpc}_invite_info`, { p_token: tok });
        openModal(`<header class="modal-head"><h2>Andere E-Mail-Adresse</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
          <div class="modal-body"><p>Die Einladung${info?.class ? ` zur Klasse <strong>${esc(info.class)}</strong>` : ''} gilt für <strong>${esc(info?.email || 'eine andere Adresse')}</strong>. Du bist als <strong>${esc(cloud.user)}</strong> angemeldet.</p>
          <p>Melde dich ab und mit der richtigen Adresse wieder an – die Einladung bleibt solange gespeichert.</p>
          <div class="row end"><button type="button" class="btn ghost" data-action="invite-forget">Einladung verwerfen</button><button type="button" class="btn primary" data-action="close-modal">Verstanden</button></div></div>`, { label: 'Einladung', cls: 'team-modal' });
        return;
      }
      drop(); toast(teamErrorText(error), 'bad'); return;
    }
    drop();
    closeModal(true);
    klass.loaded = false; await loadClasses();
    toast(data?.already ? `Du bist schon in der Klasse „${data.name}“.` : `Willkommen! Du betreust jetzt die Klasse „${data?.name || ''}“ mit${data?.other ? ` – auch in ${TEAM.other}` : ''}.`);
    if (data?.class_id && klass.list.some((x) => x.id === data.class_id)) { ui.classId = data.class_id; klass.tab = 'kids'; go('class'); } else render();
  } catch (e) { /* offline: beim nächsten Laden nochmals */ }
  finally { inviteBusy = false; }
}

function openClasses() {
  if (!cloud.uid) { toast('Für Klassen brauchst du ein Konto. Melde dich zuerst an.'); openLogin(); return; }
  closeModal(true);
  ui.confirmDelete = null; klass.confirm = '';
  go('classes', { setId: null });
  loadClasses().then(() => { if (ui.view === 'classes') render(); });
}
function openClass(id, tab) {
  klass.tab = tab || klass.tab || 'kids'; klass.confirm = ''; klass.kidDetail = ''; klass.cellDetail = null;
  go('class', { classId: id, setId: null });
  if (klass.tab === 'stats') refreshStats();
}

function classesCrumbs() {
  const c = currentClass();
  return `<span class="crumb-sep" aria-hidden="true">/</span>${ui.view === 'class' ? '<button class="crumb" data-action="classes"><span>Klassen</span></button>' : '<span class="crumb current">Klassen</span>'}`
    + (ui.view === 'class' && c ? `<span class="crumb-sep sep-current" aria-hidden="true">/</span><span class="crumb current">${esc(c.name)}</span>` : '');
}

function renderClasses() {
  const v = $('#view');
  if (!cloud.uid) { ui.view = 'home'; render(); return; }
  const body = klass.error ? `<p class="banner bad">${icon('x')} ${esc(klass.error)}</p>`
    : !klass.loaded ? '<p class="muted"><span class="spinner"></span> Klassen werden geladen …</p>'
      : klass.list.length ? `<ul class="class-list">${klass.list.map((c) => {
        if (klass.confirm === c.id) {
          return `<li class="lib-item confirm"><span class="lib-text"><strong>Klasse „${esc(c.name)}“ löschen?</strong><small>Alle Logins und der Übungsstand dieser Klasse werden gelöscht.</small></span>
            <span class="lib-confirm"><button class="btn small danger" data-action="class-delete-yes" data-id="${c.id}">Löschen</button><button class="btn small ghost" data-action="class-delete-no">Behalten</button></span></li>`;
        }
        const n = studentsOf(c.id).length, m = (c.set_ids || []).length;
        return `<li class="lib-item"><button class="lib-open" data-action="class-open" data-id="${c.id}">
            <span class="class-badge" aria-hidden="true">${esc(c.name.slice(0, 3))}</span>
            <span class="lib-text"><strong>${esc(c.name)}</strong><small>${n} ${n === 1 ? 'Kind' : 'Kinder'} · ${m} ${m === 1 ? 'Portion' : 'Portionen'}${classMine(c) ? '' : ' · <span class="pill shared-pill">mit dir geteilt</span>'}</small></span></button>
          ${classMine(c) ? `<button class="icon-btn subtle" data-action="class-delete" data-id="${c.id}" aria-label="Klasse „${esc(c.name)}“ löschen" title="Löschen">${icon('trash')}</button>` : ''}</li>`;
      }).join('')}</ul>` : '<p class="empty">Noch keine Klasse. Lege oben deine erste Klasse an.</p>';
  v.innerHTML = `<section class="classes-view">
    <div class="mode-bar"><h1 class="mode-title">Meine Klassen</h1></div>
    <div class="classes-grid">
      <form class="panel" id="new-class-form" autocomplete="off">
        <h2>Neue Klasse</h2>
        <label class="field" for="new-class"><span class="label">Name der Klasse</span><input id="new-class" type="text" maxlength="60" placeholder="z. B. 5a Englisch"></label>
        <button class="btn primary" type="submit">${icon('plus')} Klasse anlegen</button>
        <p class="hint">Danach trägst du die Kinder ein, wählst die Portionen aus und druckst die Login-Kärtchen.</p>
      </form>
      <div class="panel"><h2>Klassen</h2>${body}</div>
    </div>
    <p class="muted small privacy-note">${icon('check')} Gespeichert werden nur der Vorname und der erste Buchstabe des Nachnamens – keine E-Mail-Adressen der Kinder.</p>
  </section>`;
  $('#new-class-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#new-class').value.trim();
    if (!name) { $('#new-class').focus(); return; }
    try {
      const c = await cloudClient();
      const { data, error } = await c.from('vokaboom_classes').insert({ name, set_ids: [] }).select('id,name,set_ids,created_at').single();
      if (error) throw error;
      klass.list.push(data);
      openClass(data.id, 'kids');
      toast(`Klasse „${name}“ angelegt. Trag jetzt die Kinder ein.`);
    } catch (ex) { toast(classErrorText(ex), 'bad'); }
  });
}

async function deleteClass(id) {
  try {
    const c = await cloudClient();
    const { error } = await c.from('vokaboom_classes').delete().eq('id', id);
    if (error) throw error;
    klass.list = klass.list.filter((x) => x.id !== id);
    delete klass.students[id];
    klass.confirm = '';
    render();
    toast('Klasse gelöscht.');
  } catch (e) { toast(classErrorText(e), 'bad'); }
}

/* ---------- Eine Klasse ---------- */
const CLASS_TABS = [['kids', 'user', 'Kinder'], ['sets', 'stack', 'Portionen'], ['cards', 'image', 'Kärtchen'], ['stats', 'check', 'Übersicht']];

function renderClass() {
  const v = $('#view');
  const c = currentClass();
  if (!klass.loaded) { v.innerHTML = '<p class="muted"><span class="spinner"></span> Wird geladen …</p>'; loadClasses().then(() => { if (ui.view === 'class') render(); }); return; }
  if (!c) { ui.view = 'classes'; render(); return; }
  const kids = studentsOf(c.id);
  let body = '';
  if (klass.tab === 'kids') body = classKidsHTML(c, kids) + classTeamHTML(c);
  else if (klass.tab === 'sets') body = classSetsHTML(c);
  else if (klass.tab === 'cards') body = classCardsHTML(c, kids);
  else body = classStatsHTML(c, kids);
  v.innerHTML = `<section class="class-view">
    <div class="mode-bar class-bar">
      <h1 class="mode-title">${esc(c.name)}</h1>
      ${classMay(c, 'settings') ? `<button class="btn ghost small" data-action="class-rename">${icon('edit')} Umbenennen</button>` : ''}
    </div>
    <div class="seg class-tabs" role="tablist" aria-label="Bereiche der Klasse">
      ${CLASS_TABS.map(([k, ic, t]) => `<button class="seg-btn" role="tab" data-action="class-tab" data-tab="${k}" aria-selected="${klass.tab === k}" aria-pressed="${klass.tab === k}">${icon(ic)}<span>${t}</span></button>`).join('')}
    </div>
    <div class="class-body">${body}</div>
  </section>`;
  if (klass.tab === 'kids') bindClassKids(c);
  if (klass.tab === 'sets') bindClassSets(c);
  if (klass.tab === 'cards') renderCardPreviews(c, kids);
}

function classKidsHTML(c, kids) {
  const mayAdd = classMay(c, 'kids'), mayPics = classMay(c, 'logins'), mayDel = classMay(c, 'del');
  const rows = kids.map((s) => {
    if (klass.confirm === s.id) {
      return `<li class="kid-row confirm"><span><strong>${esc(kidName(s))} löschen?</strong> <small class="muted">Das Login und der Übungsstand werden gelöscht.</small></span>
        <span class="lib-confirm"><button class="btn small danger" data-action="kid-delete-yes" data-id="${s.id}">Löschen</button><button class="btn small ghost" data-action="kid-delete-no">Behalten</button></span></li>`;
    }
    return `<li class="kid-row">
      <span class="kid-av-big" aria-hidden="true">${kidWordImg(s.username)}</span>
      <span class="kid-who"><strong>${esc(kidName(s))}</strong><small>${esc(displayUser(s.username))}${einmaleinsLoginOf(s) ? ' <span class="e1-tag" title="Gleiches Kärtchen wie in Teilmal">auch in Teilmal</span>' : ''}</small></span>
      ${kidSecretOf(s) === 'password' ? `<span class="kid-pw-text" aria-label="Passwort">${esc(showPw(s.pw))}</span>`
        : kidSecretOf(s) === 'class' ? '<span class="kid-pw-text muted" title="Klassenpasswort">Klassenpasswort</span>'
          : `<span class="kid-pw" aria-label="Bilder-Passwort">${picsList(s.pics).map((i) => `<span>${kidPwImg(i)}</span>`).join('')}</span>`}
      <span class="kid-actions">
        <button class="icon-btn subtle" data-action="kid-preview" data-id="${s.id}" title="Vokaboom so sehen wie dieses Kind" aria-label="Kinder-Ansicht als ${esc(kidName(s))}">👀</button>
        ${mayPics ? `<button class="icon-btn subtle" data-action="kid-newpics" data-id="${s.id}" title="Neues Passwort (neue Bilder)" aria-label="Neues Passwort für ${esc(kidName(s))}">${icon('shuffle')}</button>` : ''}
        ${mayDel ? `<button class="icon-btn subtle" data-action="kid-delete" data-id="${s.id}" title="Löschen" aria-label="${esc(kidName(s))} löschen">${icon('trash')}</button>` : ''}
      </span>
    </li>`;
  }).join('');
  return `<div class="class-grid${mayAdd ? '' : ' single'}">
    ${mayAdd ? `<div class="panel">
      <h2>Kind hinzufügen</h2>
      <form id="add-kid-form" class="add-kid" autocomplete="off">
        <label class="field" for="kid-first"><span class="label">Vorname</span><input id="kid-first" type="text" maxlength="40" autocomplete="off" placeholder="Lena"></label>
        <label class="field initial-field" for="kid-initial"><span class="label">Nachname</span><input id="kid-initial" class="initial-box" type="text" maxlength="1" autocomplete="off" placeholder="M" aria-describedby="initial-hint"></label>
        <button class="btn primary" type="submit" id="add-kid-btn">${icon('plus')} Hinzufügen</button>
      </form>
      <p class="hint" id="initial-hint">Vom Nachnamen nur den ersten Buchstaben.</p>
      <details class="kid-import">
        <summary>Mehrere Kinder auf einmal (Liste einfügen)</summary>
        <textarea id="kid-import" rows="7" spellcheck="false" placeholder="Lena Meier&#10;Tim Keller&#10;Noah"></textarea>
        <p class="hint">Eine Zeile pro Kind: Vorname und Nachname. Gespeichert wird nur der erste Buchstabe des Nachnamens. Eine Liste aus Excel kannst du direkt einfügen.</p>
        <div id="kid-import-preview" class="muted small"></div>
        <button class="btn secondary" type="button" data-action="kid-import">${icon('plus')} Alle hinzufügen</button>
      </details>
    </div>` : ''}
    <div class="panel">
      <h2>${kids.length} ${kids.length === 1 ? 'Kind' : 'Kinder'}</h2>
      ${kids.length ? `<ul class="kid-list">${rows}</ul>
        <div class="row"><button class="btn primary" data-action="class-tab" data-tab="cards">${icon('image')} Login-Kärtchen ansehen</button></div>`
        : `<p class="empty">Noch keine Kinder.${mayAdd ? ' Trag links die Namen ein.' : ''}</p>`}
    </div>
  </div>`;
}

/** „Lena Meier“, „Tim K.“, „Keller, Tim“ (mit Komma: Nachname zuerst) → { first, initial } */
function parseKidLine(line) {
  let l = line.replace(/\s+/g, ' ').trim();
  if (!l) return null;
  let first = '', last = '';
  const parts = l.split(/\t|;/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) { first = parts[0]; last = parts[1]; }
  else if (l.includes(',')) { const [a, b] = l.split(',').map((x) => x.trim()); first = b || a; last = b ? a : ''; }
  else { const t = l.split(' '); first = t.slice(0, Math.max(1, t.length - 1)).join(' '); last = t.length > 1 ? t[t.length - 1] : ''; }
  first = first.slice(0, 40);
  const initial = (last.match(/\p{L}/u) || [''])[0].toUpperCase();
  return first ? { first, initial } : null;
}

function bindClassKids(c) {
  const form = $('#add-kid-form');
  const ini = $('#kid-initial');
  ini?.addEventListener('input', () => { ini.value = (ini.value.match(/\p{L}/u) || [''])[0].toUpperCase(); });
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const first = $('#kid-first').value.trim();
    if (!first) { $('#kid-first').focus(); return; }
    await addKids(c, [{ first, initial: ini.value.trim() }]);
    setTimeout(() => $('#kid-first')?.focus(), 30);
  });
  const ta = $('#kid-import');
  ta?.addEventListener('input', () => {
    const list = ta.value.split(/\r?\n/).map(parseKidLine).filter(Boolean);
    $('#kid-import-preview').textContent = list.length ? `${list.length} erkannt: ${list.slice(0, 8).map((k) => `${k.first}${k.initial ? ` ${k.initial}.` : ''}`).join(', ')}${list.length > 8 ? ' …' : ''}` : '';
  });
}

async function addKids(c, list) {
  if (!list.length || klass.busy) return;
  klass.busy = true;
  try {
    const cl = await cloudClient();
    const { data, error } = await cl.rpc('vokaboom_add_students', { p_class: c.id, p_students: list });
    if (error) throw error;
    const arr = klass.students[c.id] = klass.students[c.id] || [];
    (data || []).forEach((s) => arr.push(s));
    arr.sort((a, b) => a.first_name.localeCompare(b.first_name, 'de'));
    render();
    toast(list.length === 1 ? `${list[0].first} ist dabei.` : `${(data || []).length} Kinder hinzugefügt.`);
  } catch (e) { toast(classErrorText(e), 'bad'); } finally { klass.busy = false; }
}

/** Klassenpasswort (eines für alle Kinder der Klasse); leer = keines */
async function saveClassPw(cid, raw) {
  const c = klass.list.find((x) => x.id === cid);
  if (!c) return false;
  const v = String(raw || '').trim().slice(0, 40);
  if (v && v.replace(/[^a-z0-9äöü]/gi, '').length < 4) { toast('Das Klassenpasswort braucht mindestens 4 Buchstaben oder Zahlen.', 'bad'); return false; }
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_classes').update({ class_pw: v || null }).eq('id', cid);
    if (error) throw error;
    c.class_pw = v || null;
    return true;
  } catch (e) {
    toast(/class_pw/.test(e?.message || '') ? 'Dafür zuerst supabase/vokabelwelt.sql in Supabase nochmals ausführen.' : classErrorText(e), 'bad');
    return false;
  }
}
function randomPics() {
  const all = [...Array(12).keys()];
  for (let i = all.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, 3).join(',');
}
async function kidNewPics(id) {
  const c = currentClass();
  const s = studentsOf(c?.id).find((x) => x.id === id);
  if (!s) return;
  let pics = randomPics();
  while (pics === s.pics) pics = randomPics();
  const pw = newKidPw();
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_students').update(s.pw ? { pics, pw, ...('pw_prev' in s ? { pw_prev: null } : {}) } : { pics }).eq('id', id); // altes Kärtchen gilt nicht mehr
    if (error) throw error;
    s.pics = pics; if (s.pw) s.pw = pw; if ('pw_prev' in s) s.pw_prev = null;
    render();
    toast(`${kidName(s)} hat ein neues Passwort und neue Bilder. Das alte Kärtchen gilt nicht mehr – druck ein neues aus.`);
  } catch (e) { toast(classErrorText(e), 'bad'); }
}
async function kidDelete(id) {
  const c = currentClass();
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_students').delete().eq('id', id);
    if (error) throw error;
    klass.students[c.id] = studentsOf(c.id).filter((x) => x.id !== id);
    klass.confirm = '';
    render();
  } catch (e) { toast(classErrorText(e), 'bad'); }
}

function classSetsHTML(c) {
  if (!classMay(c, 'settings')) return `${permLockNote()}<fieldset class="perm-lock" disabled>${classSetsInnerHTML(c)}</fieldset>`;
  return classSetsInnerHTML(c);
}
function classSetsInnerHTML(c) {
  const sets = [...db.sets.filter((s) => !s.shareId || (c.set_ids || []).includes(s.id)), ...(c.set_ids || []).map((id) => klass.foreign[id]).filter(Boolean)];
  const missing = (c.set_ids || []).filter((id) => !getSet(id));
  return `<div class="panel">
    <h2>Welche Portionen sieht die Klasse?</h2>
    <p class="hint">Die Kinder sehen nur die angehakten Portionen – mit allen Übungen, aber ohne Bearbeiten. Änderst du eine Portion, haben die Kinder die neue Version beim nächsten Öffnen.</p>
    ${sets.length ? `<ul class="set-pick">${sets.map((s) => `<li><label class="set-pick-item">
        <input type="checkbox" data-set="${s.id}" ${(c.set_ids || []).includes(s.id) ? 'checked' : ''}>
        <span><strong>${flag(s.lang)} ${esc(s.name)}</strong><small>${LANGS[langOf(s)].name} · ${s.words.length} Vokabeln${s.foreign ? ' · von einer anderen Lehrperson der Klasse' : !cloud.synced[s.id] ? ' · wird noch ins Konto gespeichert' : ''}</small></span>
      </label>${(c.set_ids || []).includes(s.id) ? kidRulesHTML(c, s) : ''}</li>`).join('')}</ul>` : '<p class="empty">Du hast noch keine Portion. Erstelle zuerst auf der Startseite eine.</p>'}
    ${missing.length ? `<p class="muted small">${missing.length} freigegebene ${missing.length === 1 ? 'Portion gibt' : 'Portionen gibt'} es nicht mehr. <button class="link-btn" data-action="class-clean-sets">Entfernen</button></p>` : ''}
  </div>
  ${classLockNoteHTML(c)}
  ${classReviewHTML(c)}`;
}
/* ---------- Spiele sperren: ganze Klasse oder einzelne Kinder, alle Spiele oder einzelne (gilt für alle Portionen) ---------- */
function lockMode(l) { return l && (l.m === 'all' || l.m === 'some') ? l.m : 'none'; }
function lockGamesHTML(l, attrs) {
  const off = new Set(l?.g || []);
  return `<div class="gl-games">${GAMES.map((g) => `<button type="button" class="gl-game ${off.has(g.id) ? 'on' : ''}" ${attrs} data-game="${g.id}" aria-pressed="${off.has(g.id)}" title="${off.has(g.id) ? 'Gesperrt – antippen zum Freigeben' : 'Frei – antippen zum Sperren'}"><span aria-hidden="true">${g.art}</span>${esc(g.name)}${off.has(g.id) ? ' 🔒' : ''}</button>`).join('')}</div>`;
}
function classLockHTML(c, { inMenu = false } = {}) {
  const st = c.settings || {}, cl = st.lock, cm = lockMode(cl), kids = studentsOf(c.id), kl = st.kidLock || {};
  const seg = (attrs, mode) => `<div class="seg small" role="group">${[['none', 'Frei'], ['all', '🔒 Alle Spiele'], ['some', 'Einzelne Spiele']].map(([v, t]) => `<button type="button" class="seg-btn" ${attrs} data-v="${v}" aria-pressed="${mode === v}">${t}</button>`).join('')}</div>`;
  const nKids = kids.filter((k) => lockMode(kl[k.username]) !== 'none').length;
  const classTxt = cm === 'all' ? 'Alle Spiele sind für die ganze Klasse gesperrt. Üben geht weiter.' : cm === 'some' ? `${(cl.g || []).length} ${(cl.g || []).length === 1 ? 'Spiel ist' : 'Spiele sind'} für die ganze Klasse gesperrt.` : 'Alle Spiele sind frei (ausser was du pro Portion ausgeschaltet hast).';
  const may = classMay(c, 'settings');
  return `<div class="${inMenu ? 'menu-group' : 'panel'} gl-panel">
    <h${inMenu ? 3 : 2}>🎮 Spiele sperren</h${inMenu ? 3 : 2}>
    <p class="hint">Gilt für alle Portionen dieser Klasse, sofort beim nächsten Laden der Kinder. Üben geht immer weiter.</p>
    ${may ? '' : permLockNote()}<fieldset class="perm-lock" ${may ? '' : 'disabled'}>
    <div class="field"><span class="label">Ganze Klasse</span>${seg(`data-action="glock-class" data-cls="${c.id}"`, cm)}
      <small class="muted">${classTxt}</small>
      ${cm === 'some' ? lockGamesHTML(cl, `data-action="glock-class-game" data-cls="${c.id}"`) : ''}</div>
    ${kids.length ? `<details class="gl-kids" ${klass.glOpen || nKids ? 'open' : ''}><summary>Einzelne Kinder <small class="muted">(${nKids ? `${nKids} mit eigener Sperre` : 'keine eigene Sperre'})</small></summary>
      ${cm === 'all' ? '<p class="small muted">Gerade sind für die ganze Klasse alle Spiele gesperrt – das gilt für alle Kinder.</p>' : ''}
      <ul class="gl-kid-list">${kids.map((k) => {
        const l = kl[k.username], m = lockMode(l);
        return `<li class="gl-kid ${m !== 'none' ? 'locked' : ''}"><span class="gl-kid-name">${kidWordImg(k.username, 'kid-mini')}${esc(kidName(k))}</span>
          ${seg(`data-action="glock-kid" data-cls="${c.id}" data-kid="${esc(k.username)}"`, m)}
          ${m === 'some' ? lockGamesHTML(l, `data-action="glock-kid-game" data-cls="${c.id}" data-kid="${esc(k.username)}"`) : ''}</li>`;
      }).join('')}</ul>
      <p class="small muted">Die Sperre eines Kindes kommt zur Klassen-Sperre dazu.</p></details>` : ''}</fieldset>
    ${klass.noSettings ? '<p class="banner bad small">Damit die Sperre bei den Kindern ankommt, zuerst <code>supabase/vokabelwelt.sql</code> in Supabase nochmals ausführen.</p>' : ''}
  </div>`;
}
async function saveClassSettings(c, settings, msg) {
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_classes').update({ settings }).eq('id', c.id);
    if (error) throw error;
    c.settings = settings;
    if (msg) toast(msg);
  } catch (e) { toast(/settings/.test(e?.message || '') ? 'Dafür zuerst supabase/vokabelwelt.sql in Supabase nochmals ausführen.' : classErrorText(e), 'bad'); }
  glockRefresh();
}
/** In der Klasse: kurzer Stand und Knopf zu Menü → Spieleinstellungen */
function classLockNoteHTML(c) {
  const st = c.settings || {}, cm = lockMode(st.lock), n = Object.keys(st.kidLock || {}).length;
  const txt = cm === 'all' ? '🔒 Alle Spiele sind gesperrt' : cm === 'some' ? `🔒 ${(st.lock.g || []).length} ${(st.lock.g || []).length === 1 ? 'Spiel' : 'Spiele'} gesperrt` : 'Alle Spiele frei';
  return `<div class="panel gl-note"><div><h2>🎮 Spiele</h2><p class="small muted">${txt}${n ? ` · ${n} ${n === 1 ? 'Kind' : 'Kinder'} mit eigener Sperre` : ''}</p></div>
    <button type="button" class="btn secondary" data-action="glock-menu" data-cls="${c.id}">${icon('sliders')} Spieleinstellungen</button></div>`;
}
function lockSet(l, mode) { return mode === 'none' ? undefined : mode === 'all' ? { m: 'all' } : { m: 'some', g: l?.g || [] }; }
function lockToggle(l, game) { const g = new Set(l?.g || []); if (g.has(game)) g.delete(game); else g.add(game); return { m: 'some', g: [...g] }; }
/** Nach dem Ändern: Menü (Spieleinstellungen) oder Klassen-Ansicht neu zeichnen */
function glockRefresh() {
  const mb = document.getElementById('menu-body');
  if (mb && typeof MENU === 'object' && MENU.sec === 'spiele') mb.innerHTML = menuSectionHTML('spiele'); else render();
}
const glockClassOf = (cid) => (cid && (klass.list || []).find((x) => x.id === cid)) || currentClass();
function glockClass(mode, game, cid) {
  const c = glockClassOf(cid); if (!c) return;
  const st = structuredClone(c.settings || {});
  st.lock = game ? lockToggle(st.lock, game) : lockSet(st.lock, mode);
  if (!st.lock) delete st.lock;
  saveClassSettings(c, st, game ? '' : mode === 'all' ? 'Alle Spiele für die Klasse gesperrt.' : mode === 'none' ? 'Spiele für die Klasse wieder frei.' : 'Wähle die Spiele aus, die gesperrt sein sollen.');
}
function glockKid(user, mode, game, cid) {
  const c = glockClassOf(cid); if (!c || !user) return;
  const st = structuredClone(c.settings || {});
  const kl = st.kidLock = st.kidLock || {};
  const v = game ? lockToggle(kl[user], game) : lockSet(kl[user], mode);
  if (v) kl[user] = v; else delete kl[user];
  if (!Object.keys(kl).length) delete st.kidLock;
  klass.glOpen = true;
  saveClassSettings(c, st, '');
}

/** Wiederholen nach der Vergessenskurve: wie die Kinder antworten */
function classReviewHTML(c) {
  const mode = reviewMode(c);
  const auto = !(c.settings?.review);
  return `<div class="panel rv-setting">
    <h2>🧠 Wiederholen</h2>
    <p class="hint">Vokaboom erinnert die Kinder auf ihrer Startseite an Wörter, die sie wieder anschauen sollten – nach 1 Tag, 3 Tagen, 1 Woche, 2 Wochen und 1 Monat (Vergessenskurve). Falsch beantwortete Wörter kommen am nächsten Tag nochmals.</p>
    <div class="field"><span class="label">So antworten die Kinder beim Wiederholen</span>
      <div class="seg" role="group" aria-label="Antwortart beim Wiederholen">
        <button type="button" class="seg-btn" data-action="class-review" data-mode="type" aria-pressed="${mode === 'type'}">⌨️ Eintippen</button>
        <button type="button" class="seg-btn" data-action="class-review" data-mode="choice" aria-pressed="${mode === 'choice'}">👆 Auswählen (aus 4)</button>
      </div>
      <small class="muted">${mode === 'type' ? 'Deutsch sehen, Wort in der Fremdsprache schreiben – automatisch geprüft (empfohlen ab der 5. Klasse).' : 'Deutsch sehen, das richtige Wort aus 4 auswählen – gut für die 3. und 4. Klasse.'}${auto ? ' Automatisch gewählt nach dem Klassennamen.' : ''}</small></div>
    ${klass.noSettings ? '<p class="banner bad small">Damit die Einstellung bei den Kindern ankommt, zuerst <code>supabase/vokabelwelt.sql</code> in Supabase nochmals ausführen.</p>' : ''}
  </div>`;
}
async function saveClassReview(c, mode) {
  const settings = { ...(c.settings || {}), review: mode };
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_classes').update({ settings }).eq('id', c.id);
    if (error) throw error;
    c.settings = settings;
    toast(mode === 'type' ? 'Die Kinder tippen die Wörter beim Wiederholen ein.' : 'Die Kinder wählen die Wörter beim Wiederholen aus.');
  } catch (e) { toast(/settings/.test(e?.message || '') ? 'Dafür zuerst supabase/vokabelwelt.sql in Supabase nochmals ausführen.' : classErrorText(e), 'bad'); }
  render();
}
/* ---------- Ausnahmen: Portion oder einzelne Spiele für einzelne Kinder ausschalten ---------- */
const kidRule = (c, kidId) => (c.rules || {})[kidId] || {};
const kidHidesSet = (c, kidId, setId) => (kidRule(c, kidId).h || []).includes(setId);
const kidGamesOff = (c, kidId, setId) => kidRule(c, kidId).g?.[setId] || [];
function kidRulesHTML(c, set) {
  const kids = studentsOf(c.id);
  if (!kids.length) return '';
  if (klass.noRules) return `<p class="muted small kid-rules-note">Einzelne Kinder ausnehmen: Bitte zuerst das SQL-Skript in Supabase nochmals ausführen (siehe Anleitung).</p>`;
  const games = typeof gamesOn === 'function' ? gamesOn(set) : [];
  const hidden = kids.filter((k) => kidHidesSet(c, k.id, set.id)).length;
  const fewer = kids.filter((k) => !kidHidesSet(c, k.id, set.id) && kidGamesOff(c, k.id, set.id).some((g) => games.some((x) => x.id === g))).length;
  const sum = [hidden ? `${hidden} ohne diese Portion` : '', fewer ? `${fewer} mit weniger Spielen` : ''].filter(Boolean).join(' · ') || 'alle Kinder haben alles';
  return `<details class="kid-rules" data-set="${set.id}" ${klass.openRules?.has(set.id) ? 'open' : ''}>
    <summary>${icon('sliders')} Für einzelne Kinder anpassen <small class="muted">(${sum})</small></summary>
    <div class="kr-scroll"><table class="kr-table">
      <thead><tr><th scope="col">Kind</th><th scope="col">Sieht die Portion</th>${games.map((g) => `<th scope="col" class="kr-game" title="${esc(g.name)}"><span aria-hidden="true">${g.art}</span><small>${esc(g.name)}</small></th>`).join('')}</tr></thead>
      <tbody>${kids.map((k) => {
        const hid = kidHidesSet(c, k.id, set.id), off = new Set(kidGamesOff(c, k.id, set.id));
        return `<tr class="${hid ? 'kr-hidden' : ''}"><th scope="row">${kidWordImg(k.username, 'kid-mini')}${esc(kidName(k))}</th>
          <td><input type="checkbox" class="kr-cb" data-kr="h" data-kid="${k.id}" data-set="${set.id}" ${hid ? '' : 'checked'} aria-label="${esc(kidName(k))} sieht ${esc(set.name)}"></td>
          ${games.map((g) => `<td><input type="checkbox" class="kr-cb" data-kr="g" data-game="${g.id}" data-kid="${k.id}" data-set="${set.id}" ${off.has(g.id) ? '' : 'checked'} ${hid ? 'disabled' : ''} aria-label="${esc(kidName(k))}: ${esc(g.name)}"></td>`).join('')}
        </tr>`;
      }).join('')}</tbody></table></div>
    <p class="hint">Häkchen weg = dieses Kind bekommt die Portion bzw. dieses Spiel nicht. ${games.length < (typeof GAMES === 'object' ? GAMES.length : 0) ? 'Spiele, die du für die ganze Portion ausgeschaltet hast, fehlen hier.' : ''}</p>
  </details>`;
}
function setKidRule(c, kidId, fn) {
  const rules = structuredClone(c.rules || {});
  const r = rules[kidId] || {};
  fn(r);
  if (!r.h?.length) delete r.h;
  if (r.g) { Object.keys(r.g).forEach((sid) => { if (!r.g[sid]?.length) delete r.g[sid]; }); if (!Object.keys(r.g).length) delete r.g; }
  if (Object.keys(r).length) rules[kidId] = r; else delete rules[kidId];
  c.rules = rules;
}
let rulesTimer = null;
function saveClassRulesSoon(c) {
  clearTimeout(rulesTimer);
  rulesTimer = setTimeout(async () => {
    try {
      const cl = await cloudClient();
      const { error } = await cl.from('vokaboom_classes').update({ rules: c.rules || {} }).eq('id', c.id);
      if (error) throw error;
      toast('Gespeichert.');
    } catch (e) { toast(classErrorText(e), 'bad'); }
  }, 500);
}
function bindKidRules(c) {
  $$('.kid-rules').forEach((d) => d.addEventListener('toggle', () => {
    klass.openRules = klass.openRules || new Set();
    if (d.open) klass.openRules.add(d.dataset.set); else klass.openRules.delete(d.dataset.set);
  }));
  $$('.kr-cb').forEach((cb) => cb.addEventListener('change', () => {
    const { kr, kid, set, game } = cb.dataset;
    setKidRule(c, kid, (r) => {
      if (kr === 'h') {
        const h = new Set(r.h || []);
        if (cb.checked) h.delete(set); else h.add(set);
        r.h = [...h];
      } else {
        r.g = r.g || {};
        const g = new Set(r.g[set] || []);
        if (cb.checked) g.delete(game); else g.add(game);
        r.g[set] = [...g];
      }
    });
    saveClassRulesSoon(c);
    if (kr === 'h') render();
    else { const sm = cb.closest('.kid-rules')?.querySelector('summary small'); const st = getSet(set); if (sm && st) sm.outerHTML = kidRulesHTML(c, st).match(/<small class="muted">[^<]*<\/small>/)[0]; }
  }));
}
function bindClassSets(c) {
  bindKidRules(c);
  $$('.set-pick-item > input').forEach((cb) => cb.addEventListener('change', async () => {
    const ids = new Set(c.set_ids || []);
    if (cb.checked) ids.add(cb.dataset.set); else ids.delete(cb.dataset.set);
    const order = [...db.sets.map((s) => s.id).filter((id) => ids.has(id)), ...[...ids].filter((id) => !getSet(id))];
    await saveClassSets(c, order);
    if (cb.checked && !cloud.synced[cb.dataset.set]) cloudSync();
    if (ui.view === 'class' && klass.tab === 'sets') render(); // Bereich für einzelne Kinder ein-/ausblenden
  }));
}
async function saveClassSets(c, ids) {
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_classes').update({ set_ids: ids }).eq('id', c.id);
    if (error) throw error;
    c.set_ids = ids;
    toast('Gespeichert.');
  } catch (e) { toast(classErrorText(e), 'bad'); render(); }
}
async function renameClass() {
  const c = currentClass();
  if (!c) return;
  const name = (prompt('Neuer Name der Klasse:', c.name) || '').trim().slice(0, 60);
  if (!name || name === c.name) return;
  try {
    const cl = await cloudClient();
    const { error } = await cl.from('vokaboom_classes').update({ name }).eq('id', c.id);
    if (error) throw error;
    c.name = name; render();
  } catch (e) { toast(classErrorText(e), 'bad'); }
}

/* ---------- Login-Kärtchen ---------- */
const OLD_PW_NOTE = '<p class="banner bad small">Die Passwörter haben noch das alte Format (z. B. „Rot-kuh-78“). Bitte <code>supabase/vokabelwelt.sql</code> in Supabase im SQL Editor nochmals ganz ausführen – dann bekommen alle Kinder einfache Passwörter wie „Teich23“. Danach Seite neu laden.</p>';
function classCardsHTML(c, kids) {
  if (!kids.length) return '<div class="panel"><p class="empty">Noch keine Kinder in dieser Klasse.</p></div>';
  return `<div class="panel">
    ${klass.oldPw && kidSecretOf(kids[0]) === 'password' ? OLD_PW_NOTE : ''}
    <div class="cards-head">
      <div><h2>Login-Kärtchen</h2>
        <p class="hint">Ausdrucken, ausschneiden und verteilen. Anmelden: QR-Code scannen – oder Benutzername eintippen und die 3 Bilder der Reihe nach antippen – oder mit Passwort, wenn du das im Menü so eingestellt hast.</p>
        <p class="hint">Die Kärtchen sind neutral, ohne Logo. ${kids.some((x) => einmaleinsLoginOf(x)) ? 'Kinder, die auch in Teilmal sind, haben einen QR-Code für beide Tools: Beim Scannen wählen sie <strong>bei Vokaboom</strong> oder <strong>bei Teilmal</strong>. Kinder, die nur in Vokaboom sind, kommen direkt dorthin.' : 'Der QR-Code <strong>ABC Vokabeln</strong> öffnet Vokaboom.'}</p></div>
      <span class="row"><button class="btn secondary" data-action="menu-sec" data-sec="klassen">${icon('sliders')} Kärtchen anpassen</button>
      <button class="btn primary" data-action="cards-pdf" id="cards-pdf">${icon('down')} PDF herunterladen</button></span>
    </div>
    <div class="card-previews">${kids.map((s) => `<figure class="card-prev" data-sid="${s.id}"><span class="spinner"></span></figure>`).join('')}</div>
  </div>`;
}

const CARD_W = 85, CARD_H = 54; // mm, wie eine Kreditkarte
const CARD_COLORS = [['#4F46E5', '#EEF0FF'], ['#DB2777', '#FDE7F1'], ['#D97706', '#FFF2D9'], ['#0891B2', '#DDF6FB'], ['#059669', '#DCF7EC'], ['#7C3AED', '#F1EAFF'], ['#E8730C', '#FFEDD8'], ['#0E7490', '#DFF5F9'], ['#BE185D', '#FCE7F3'], ['#4D7C0F', '#ECFCCB']];
function cardColor(username) {
  let h = 0;
  for (const ch of String(username)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CARD_COLORS[h % CARD_COLORS.length];
}
const cardImgCache = new Map();
function svgImage(svg) {
  if (cardImgCache.has(svg)) return cardImgCache.get(svg);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = kidSvgURL(svg);
  });
  cardImgCache.set(svg, p);
  return p;
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fitText(ctx, text, maxW, font, size) {
  let s = size;
  ctx.font = font(s);
  while (s > size * 0.55 && ctx.measureText(text).width > maxW) { s *= 0.94; ctx.font = font(s); }
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function drawQR(ctx, url, qx, qy, qs, X, Y, L) {
  ctx.fillStyle = '#fff'; ctx.fillRect(X(qx), Y(qy), L(qs), L(qs));
  try {
    const q = qrcode(0, 'M'); q.addData(url, 'Byte'); q.make();
    const n = q.getModuleCount(), m = 1, cell = qs / (n + m * 2);
    ctx.fillStyle = '#1E293B';
    for (let r = 0; r < n; r++) for (let cc = 0; cc < n; cc++) {
      if (q.isDark(r, cc)) ctx.fillRect(Math.floor(X(qx + (cc + m) * cell)), Math.floor(Y(qy + (r + m) * cell)), Math.ceil(L(cell)), Math.ceil(L(cell)));
    }
  } catch { /* */ }
}
/**
 * Zeichnet ein Login-Kärtchen (x, y in mm; s = Pixel pro mm). Ohne Logo und ohne Namen eines Tools:
 * Es gilt für alle Tools, in denen das Kind dasselbe Login hat. Ein QR-Code: bei Kindern in beiden Tools mit der Frage
 * „bei Vokaboom“ oder „bei Teilmal“ (#w=…), sonst direkt ins Tool (#k=…). Gleiches Kärtchen in Vokaboom und Teilmal.
 * Aufbau: oben „Login-Kärtchen“ (und Klasse), rechts der Name bzw. die Initialen; links Benutzername und Passwort
 * untereinander, rechts unten der QR-Code.
 */
async function drawKidCard(ctx, x, y, s, st, className) {
  const [accent, wash] = cardColor(st.username);
  const X = (mm) => (x + mm) * s, Y = (mm) => (y + mm) * s, L = (mm) => mm * s;
  const disp = "'Bricolage Grotesque', Lexend, system-ui, sans-serif", body = 'Lexend, system-ui, sans-serif';
  const cc = { ...(typeof cardCfg === 'function' ? cardCfg() : { names: 'full', qr: true, cls: true }), secret: kidSecretOf(st) };
  const both = cc.qr && !!einmaleinsLoginOf(st);
  const colW = cc.qr ? 48 : CARD_W - 8; // Breite der linken Spalte (Benutzername, Passwort)
  ctx.save();
  // Karte: weiss, runde Ecken, feiner Rand, zwei weiche Farbflächen
  rrect(ctx, X(0), Y(0), L(CARD_W), L(CARD_H), L(4));
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = wash;
  ctx.beginPath(); ctx.arc(X(CARD_W + 4), Y(-6), L(27), 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.arc(X(-7), Y(CARD_H + 9), L(17), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  ctx.restore();
  rrect(ctx, X(0), Y(0), L(CARD_W), L(CARD_H), L(4));
  ctx.lineWidth = L(0.25); ctx.strokeStyle = '#E2E8F0'; ctx.stroke();
  // Kopf: „Login-Kärtchen“ als Pille (daneben die Klasse), rechts der Name bzw. die Initialen
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.font = `800 ${L(2.6)}px ${disp}`;
  const pillW = ctx.measureText('Login-Kärtchen').width + L(4.4);
  rrect(ctx, X(4), Y(4), pillW, L(5.4), L(2.7)); ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fillText('Login-Kärtchen', X(4) + L(2.2), Y(7.65));
  ctx.font = `800 ${L(4)}px ${disp}`;
  const who = fitText(ctx, cc.names === 'initials' ? kidInitials(st) : kidName(st), L(32), (z) => `800 ${z}px ${disp}`, L(4));
  const whoW = ctx.measureText(who).width;
  ctx.textAlign = 'right'; ctx.fillStyle = '#1E293B'; ctx.fillText(who, X(CARD_W - 4.5), Y(8.2));
  if (cc.cls) {
    ctx.textAlign = 'left'; ctx.fillStyle = '#64748B';
    const room = X(CARD_W - 4.5) - whoW - L(3) - (X(4) + pillW + L(2));
    if (room > L(6)) ctx.fillText(fitText(ctx, className, room, (z) => `600 ${z}px ${body}`, L(2.5)), X(4) + pillW + L(2), Y(7.6));
  }
  ctx.textAlign = 'left';
  // Links: Benutzername und Passwort untereinander
  const label = (t, yy) => { ctx.fillStyle = '#94A3B8'; ctx.font = `600 ${L(2.2)}px ${body}`; ctx.fillText(t, X(4), Y(yy)); };
  label('Benutzername', 17);
  ctx.fillStyle = accent;
  ctx.fillText(fitText(ctx, displayUser(st.username), L(colW), (z) => `800 ${z}px ${disp}`, L(6.6)), X(4), Y(24.6));
  const pics = picsList(st.pics);
  if (cc.secret === 'password' || cc.secret === 'class') {
    const pwTxt = cc.secret === 'class' ? klass.list.find((c) => c.id === st.class_id)?.class_pw || '' : showPw(st.pw);
    label(cc.secret === 'class' ? 'Passwort (für die ganze Klasse)' : 'Passwort', 32.2);
    const t = fitText(ctx, pwTxt, L(colW - 6), (z) => `700 ${z}px ui-monospace, Menlo, Consolas, monospace`, L(5));
    const tw = ctx.measureText(t).width;
    rrect(ctx, X(4), Y(34.4), tw + L(6), L(10.4), L(3.2));
    ctx.fillStyle = wash; ctx.fill(); ctx.lineWidth = L(0.35); ctx.strokeStyle = accent; ctx.stroke();
    ctx.fillStyle = '#1E293B'; ctx.fillText(t, X(7), Y(41.4));
  } else {
    label('Passwort: diese 3 Bilder antippen', 32.2);
    for (let k = 0; k < 3; k++) {
      const bx = 4 + k * 13, by = 34.4;
      rrect(ctx, X(bx), Y(by), L(11), L(11), L(3));
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = L(0.4); ctx.strokeStyle = accent; ctx.stroke();
      const im = pics[k] != null ? await svgImage(KID_PW[pics[k]].svg) : null;
      if (im) ctx.drawImage(im, X(bx + 1.7), Y(by + 1.7), L(7.6), L(7.6));
      ctx.beginPath(); ctx.arc(X(bx + 0.6), Y(by + 0.6), L(1.9), 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `700 ${L(2.4)}px ${body}`; ctx.textAlign = 'center';
      ctx.fillText(String(k + 1), X(bx + 0.6), Y(by + 1.45)); ctx.textAlign = 'left';
    }
  }
  ctx.restore();
  if (cc.qr) drawCardQR(ctx, st, both, X, Y, L);
}
/** Ein grosser QR-Code rechts unten in einem weissen Rahmen, ohne Text darunter */
function drawCardQR(ctx, st, both, X, Y, L) {
  ctx.save();
  rrect(ctx, X(55), Y(23.5), L(26.5), L(26.5), L(3.4));
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = L(0.3); ctx.strokeStyle = '#E2E8F0'; ctx.stroke();
  drawQR(ctx, cardQrUrl(st, both), 55.75, 24.25, 25, X, Y, L);
  ctx.restore();
}
async function cardFontsReady() {
  try { await Promise.all(["800 20px 'Bricolage Grotesque'", '600 20px Lexend', '500 20px Lexend'].map((f) => document.fonts.load(f))); } catch { /* */ }
}
async function renderCardPreviews(c, kids) {
  await cardFontsReady();
  for (const st of kids) {
    const fig = $(`.card-prev[data-sid="${st.id}"]`);
    if (!fig || ui.view !== 'class' || klass.tab !== 'cards') return;
    const s = 8;
    const cv = document.createElement('canvas');
    cv.width = Math.round(CARD_W * s); cv.height = Math.round(CARD_H * s);
    await drawKidCard(cv.getContext('2d'), 0, 0, s, st, c.name);
    fig.innerHTML = `<img src="${cv.toDataURL('image/png')}" alt="Login-Kärtchen für ${esc(kidName(st))}">`;
  }
}

/** PDF (A4, 10 Kärtchen pro Seite) aus Bildern der Seiten – ohne Zusatzbibliothek */
async function downloadCardsPDF() {
  const c = currentClass();
  const kids = studentsOf(c?.id);
  if (!kids.length) return;
  const btn = $('#cards-pdf');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> PDF wird erstellt …'; }
  try {
    await cardFontsReady();
    const s = 11.81; // 300 dpi
    const PW = 210, PH = 297, cols = 2, rows = 5, gx = 6, gy = 3;
    const x0 = (PW - cols * CARD_W - (cols - 1) * gx) / 2, y0 = (PH - rows * CARD_H - (rows - 1) * gy) / 2;
    const pages = [];
    for (let i = 0; i < kids.length; i += cols * rows) {
      const cv = document.createElement('canvas');
      cv.width = Math.round(PW * s); cv.height = Math.round(PH * s);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      const batch = kids.slice(i, i + cols * rows);
      for (let k = 0; k < batch.length; k++) {
        const cx = x0 + (k % cols) * (CARD_W + gx), cy = y0 + Math.floor(k / cols) * (CARD_H + gy);
        await drawKidCard(ctx, cx, cy, s, batch[k], c.name);
      }
      const url = cv.toDataURL('image/jpeg', 0.9);
      const bin = atob(url.split(',')[1]);
      const bytes = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
      pages.push({ jpeg: bytes, w: cv.width, h: cv.height });
    }
    const blob = buildPDF(pages);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Logins-${c.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Klasse'}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('PDF heruntergeladen.');
  } catch (e) {
    toast('Das PDF konnte nicht erstellt werden.', 'bad');
  } finally {
    const b = $('#cards-pdf');
    if (b) { b.disabled = false; b.innerHTML = `${icon('down')} PDF herunterladen`; }
  }
}
function buildPDF(pages) {
  const enc = new TextEncoder();
  const chunks = [], offs = [];
  let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const W = 595.28, H = 841.89;
  const obj = (id, fill) => { offs[id] = len; push(`${id} 0 obj\n`); fill(); push('\nendobj\n'); };
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const id = 3 + 3 * i;
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
    const cs = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(id + 1, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg); push('\nendstream');
    });
  });
  const xref = len, count = 3 + 3 * pages.length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offs[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

/* ---------- Auswertung ---------- */
async function refreshStats() {
  const c = currentClass();
  if (!c) return;
  klass.statsLoading = true; klass.statsError = '';
  if (ui.view === 'class' && klass.tab === 'stats') render();
  try { await loadClassProgress(c.id); } catch (e) { klass.statsError = classErrorText(e); }
  klass.statsLoading = false;
  if (ui.view === 'class' && klass.tab === 'stats') render();
}

/** Zahlen eines Kindes zu einer Portion */
function kidSetStats(p, set) {
  if (!p) return null;
  const ids = new Set((set?.words || []).map((w) => w.id));
  let n = 0, bad = 0, almost = 0, words = 0, last = 0;
  Object.entries(p.words || {}).forEach(([wid, s]) => {
    if (set && !ids.has(wid)) return;
    if (!s || !s.n) return;
    words++; n += s.n; bad += s.bad || 0; almost += s.almost || 0; last = Math.max(last, s.t || 0);
  });
  const steps = ['cards', 'speak', 'dictation', 'test'].filter((k) => p[k]).length; // Spiele (auch Memory) zählen nicht
  return { n, bad, words, total: set ? set.words.length : words, acc: n ? (n - bad - almost * 0.5) / n : null, test: p.test?.best ?? null, steps, last: last || Date.parse(p._at || '') || 0 };
}
const pctTxt = (x) => (x == null ? '–' : `${Math.round(x * 100)} %`);
const accClass = (x) => (x == null ? '' : x >= 0.85 ? 'good' : x >= 0.65 ? 'mid' : 'low');
function fmtDay(t) {
  if (!t) return '';
  const d = new Date(t), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  return days === 0 ? 'heute' : days === 1 ? 'gestern' : days < 7 ? `vor ${days} Tagen` : d.toLocaleDateString('de-CH', { day: 'numeric', month: 'numeric' });
}

/** Schwierigkeit pro Wort über alle Kinder (days: nur diese Tage, aus dem Log – sonst insgesamt) */
function wordDifficulty(c, setIds, days = null) {
  const prog = klass.progress[c.id] || {};
  const out = [];
  for (const sid of setIds) {
    const set = getSet(sid);
    if (!set) continue;
    for (const w of set.words) {
      let n = 0, bad = 0, kidsTried = 0, kidsBad = 0;
      for (const st of studentsOf(c.id)) {
        const b = days ? plogWords(prog[st.id]?.[sid], days).by[w.id] : null;
        const s = days ? (b ? { n: b[0], bad: b[1] } : null) : prog[st.id]?.[sid]?.words?.[w.id];
        if (!s || !s.n) continue;
        kidsTried++; n += s.n; bad += s.bad || 0; if (s.bad) kidsBad++;
      }
      out.push({ set, w, n, bad, kidsTried, kidsBad, rate: n ? bad / n : 0 });
    }
  }
  return out.filter((x) => x.n).sort((a, b) => b.rate - a.rate || b.kidsBad - a.kidsBad || b.n - a.n);
}

/* ---------- Zeitraum der Übersicht ----------
   In der Ansicht «Zeitraum» wählt die Lehrperson Heute, Seit gestern, 5, 10 oder 30 Tage – oder mit dem Regler (zwei Griffe)
   bzw. den Datumsfeldern von … bis …. Übungszeit, Antworten, Richtig, die Felder pro Portion, die schwierigen Wörter
   (Kind und Klasse) zählen dann nur diese Tage. Grundlage ist das Log im Übungsstand (js/practicelog.js); die Wörter pro Tag
   gibt es seit dem 15.12.2026. */
const V_RANGE_KEY = 'vokaboom.ovRange';
const V_PRESETS = [['1', 'Heute'], ['2', 'Seit gestern'], ['5', '5 Tage'], ['10', '10 Tage'], ['30', '30 Tage']];
function vRangeState() {
  if (!klass.vRange) { try { klass.vRange = JSON.parse(localStorage.getItem(V_RANGE_KEY) || 'null'); } catch { /* */ } }
  const r = klass.vRange;
  return r && (V_PRESETS.some(([v]) => v === r.preset) || (r.preset === 'custom' && /^\d{4}-\d\d-\d\d$/.test(r.from) && /^\d{4}-\d\d-\d\d$/.test(r.to))) ? r : (klass.vRange = { preset: '5' });
}
function vRangeSet(r) {
  klass.vRange = r; klass.statMode = 'range';
  try { localStorage.setItem(V_RANGE_KEY, JSON.stringify(r)); } catch { /* */ }
}
/** Gewählter Zeitraum { from, to, n } (Tage JJJJ-MM-TT, beide inklusive) */
function vRange() {
  const r = vRangeState(), end = plogDay();
  if (r.preset !== 'custom') return { from: plogDayAdd(end, -(+r.preset - 1)), to: end, n: +r.preset, preset: true };
  const [from, to] = r.from <= r.to ? [r.from, r.to] : [r.to, r.from];
  return { from, to: to > end ? end : to, n: vDayCount(from, to > end ? end : to) };
}
const vDayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const vDayShort = (key) => vDayDate(key).toLocaleDateString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric' });
const vDayCount = (from, to) => Math.round((vDayDate(to) - vDayDate(from)) / 864e5) + 1;
/** Überschrift: «Heute, Di., 15.12.» oder «Fr., 11.12. – heute · 5 Tage» */
function vRangeLabel(R) {
  const t = plogDay();
  if (R.n === 1) return R.to === t ? `Heute, ${vDayShort(t)}` : R.to === plogDayAdd(t, -1) ? `Gestern, ${vDayShort(R.to)}` : vDayShort(R.to);
  return `${vDayShort(R.from)} – ${R.to === t ? 'heute' : vDayShort(R.to)} · ${R.n} Tage`;
}
/** im Satz: «heute», «seit gestern», «in den letzten 5 Tagen», «am Mo., 7.12.», «vom Mo., 7.12. bis Fr., 11.12.» */
function vRangeName(R) {
  if (R.to === plogDay()) return plogSpanName(R.n);
  return R.n === 1 ? `am ${vDayShort(R.to)}` : `vom ${vDayShort(R.from)} bis ${vDayShort(R.to)}`;
}
const vCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Regler über der Übungszeit der Klasse pro Tag, dazu Knöpfe und Datumsfelder */
function vRangePanelHTML(c, kids, R) {
  const prog = klass.progress[c.id] || {}, end = plogDay(), st = vRangeState();
  const per = {};
  kids.forEach((k) => Object.values(prog[k.id] || {}).forEach((p) => Object.entries(p?.log || {}).forEach(([d, day]) => {
    if (!day || typeof day !== 'object') return;
    const o = per[d] || (per[d] = { sec: 0, n: 0 });
    Object.values(day).forEach((b) => { if (Array.isArray(b)) { o.sec += +b[0] || 0; o.n += +b[1] || 0; } });
  })));
  let first = plogDayAdd(end, -13); // mindestens zwei Wochen
  Object.keys(per).forEach((d) => { if (d < first && (per[d].sec || per[d].n)) first = d; });
  const min = plogDayAdd(end, -(PLOG_KEEP_DAYS - 1));
  const start = first < min ? min : first;
  const span = [];
  for (let d = start; d <= end; d = plogDayAdd(d, 1)) span.push(d);
  const val = span.map((d) => (per[d] ? per[d].sec || per[d].n * 5 : 0));
  const max = Math.max(1, ...val);
  const idx = (d) => Math.max(0, Math.min(span.length - 1, Math.round((vDayDate(d) - vDayDate(start)) / 864e5)));
  return `<div class="range-panel" id="range-panel" data-start="${start}">
    <div class="stat-span-top"><strong id="range-label">${esc(vRangeLabel(R))}</strong></div>
    <div class="seg small range-presets" role="group" aria-label="Zeitraum">${V_PRESETS.map(([v, t]) => `<button type="button" class="seg-btn" data-action="ov-range" data-r="${v}" aria-pressed="${st.preset === v}">${t}</button>`).join('')}</div>
    <div class="range-chart" style="--n:${span.length}">
      <div class="range-bars">${span.map((d, i) => `<i class="${d >= R.from && d <= R.to ? 'on' : ''}" data-i="${i}" data-action="ov-range-day" data-d="${d}" title="${esc(vDayShort(d))}: ${per[d] ? `${plogMin(per[d].sec)}, ${per[d].n} Antworten` : 'nicht geübt'}"><b style="height:${val[i] ? Math.max(4, (val[i] / max) * 100) : 0}%"></b></i>`).join('')}</div>
      <div class="range-slider" style="--a:${idx(R.from)};--b:${idx(R.to)}">
        <input type="range" id="rg-from" min="0" max="${span.length - 1}" step="1" value="${idx(R.from)}" aria-label="Von (Tag)">
        <input type="range" id="rg-to" min="0" max="${span.length - 1}" step="1" value="${idx(R.to)}" aria-label="Bis (Tag)">
      </div>
      <div class="range-axis"><span>${esc(vDayShort(start))}</span><span>heute</span></div>
    </div>
    <div class="range-dates">
      <label>von <input type="date" id="rg-d-from" value="${R.from}" min="${min}" max="${end}"></label>
      <label>bis <input type="date" id="rg-d-to" value="${R.to}" min="${min}" max="${end}"></label>
      <span class="muted small">Balken = Übungszeit der Klasse pro Tag · Regler ziehen, Daten wählen oder einen Balken antippen</span>
    </div>
  </div>`;
}
/** Zeitraum übernehmen (vom Regler, den Datumsfeldern oder einem Balken) */
function vRangeCommit(from, to) {
  const end = plogDay();
  if (to > end) to = end;
  if (from > to) [from, to] = [to, from];
  const n = vDayCount(from, to), pre = to === end && V_PRESETS.find(([v]) => +v === n);
  vRangeSet(pre ? { preset: pre[0] } : { preset: 'custom', from, to });
  const focus = document.activeElement?.id; // mit der Tastatur: der Regler bleibt in der Hand
  render();
  if (focus && /^rg-/.test(focus)) $(`#${focus}`)?.focus({ preventScroll: true });
}
/** Regler: beim Ziehen gleich anzeigen (Beschriftung, Balken, Datumsfelder) */
function vRangeSlide(moved) {
  const panel = $('#range-panel'), f = $('#rg-from'), t = $('#rg-to');
  if (!panel || !f || !t) return null;
  let a = +f.value, b = +t.value;
  if (a > b) { if (moved === f) b = a; else a = b; f.value = a; t.value = b; }
  const start = panel.dataset.start, from = plogDayAdd(start, a), to = plogDayAdd(start, b);
  $('#range-label').textContent = vRangeLabel({ from, to, n: vDayCount(from, to) });
  panel.querySelectorAll('.range-bars i').forEach((el) => el.classList.toggle('on', +el.dataset.i >= a && +el.dataset.i <= b));
  panel.querySelector('.range-slider').style.cssText = `--a:${a};--b:${b}`;
  $('#rg-d-from').value = from; $('#rg-d-to').value = to;
  return { from, to };
}
/** Wörter mit Fehlern im Zeitraum (aus plogWords) für eine Portion: [{ w, b: [n, falsch, fast] }] */
const vHardWords = (set, wl, max = 8) => set.words.map((w) => ({ w, b: wl.by[w.id] })).filter((x) => x.b && (x.b[1] || x.b[2]))
  .sort((x, y) => (y.b[1] + y.b[2] / 2) / y.b[0] - (x.b[1] + x.b[2] / 2) / x.b[0] || y.b[1] - x.b[1]).slice(0, max);
const vHardHTML = (list) => `<ul class="hw-list">${list.map(({ w, b }) => `<li class="hw ${b[1] ? '' : 'almost'}"><span class="hw-word"><strong lang="en">${esc(w.foreign)}</strong> <span class="muted">${esc(w.german)}</span></span><span class="hw-tag">${[b[1] ? `${b[1]}× falsch` : '', b[2] ? `${b[2]}× fast richtig` : ''].filter(Boolean).join(', ')} von ${b[0]}</span></li>`).join('')}</ul>`;
function classStatsHTML(c, kids) {
  const prog = klass.progress[c.id];
  const sets = (c.set_ids || []).map(getSet).filter(Boolean);
  // Zwei Ansichten: „Zuletzt geübt“ (wann zuletzt, wie lange an dem Tag) oder ein Zeitraum (von–bis: Knöpfe, Regler, Datumsfelder)
  const last = klass.statMode !== 'range', R = vRange();
  const days = plogDaysRange(R.from, R.to), rangeName = vRangeName(R);
  const head = `<div class="stats-head"><h2>Übersicht</h2><button class="btn small ghost" data-action="stats-refresh">${icon('flip')} Aktualisieren</button></div>
    <div class="stat-ctl">
      <div class="seg stat-mode" role="tablist" aria-label="Ansicht">
        <button class="seg-btn" role="tab" data-action="stats-mode" data-mode="last" aria-pressed="${last}" aria-selected="${last}">🕒 Zuletzt geübt</button>
        <button class="seg-btn" role="tab" data-action="stats-mode" data-mode="range" aria-pressed="${!last}" aria-selected="${!last}">📅 Zeitraum</button>
      </div>
      ${last ? '<p class="stat-ctl-note small muted">Wann hat jedes Kind zuletzt geübt – und wie lange an diesem Tag?</p>' : vRangePanelHTML(c, kids, R)}
    </div>`;
  if (klass.statsError) return `<div class="panel">${head}<p class="banner bad">${icon('x')} ${esc(klass.statsError)}</p></div>`;
  if (!prog) return `<div class="panel">${head}<p class="muted"><span class="spinner"></span> Wird geladen …</p></div>`;
  if (!kids.length || !sets.length) return `<div class="panel">${head}<p class="empty">${!kids.length ? 'Noch keine Kinder in dieser Klasse.' : 'Noch keine Portion freigegeben (Bereich „Portionen“).'}</p></div>`;

  const kidSets = (st) => sets.filter((set) => !kidHidesSet(c, st.id, set.id));
  const lastOf = (st) => plogLast(kidSets(st).map((set) => prog[st.id]?.[set.id]));           // { day, sec } oder null
  const lastOfSet = (st, set) => plogLast([prog[st.id]?.[set.id]]);
  // Tage, die für ein Kind / eine Portion zählen: in „Zuletzt geübt“ nur der letzte Übungstag
  const daysFor = (st, set) => { if (!last) return days; const l = set ? lastOfSet(st, set) : lastOf(st); return new Set(l ? [l.day] : []); };
  const timeOf = (st, set) => plogSum(prog[st.id]?.[set.id], daysFor(st, set));
  const kidTime = (st) => (last ? lastOf(st)?.sec || 0 : kidSets(st).reduce((a, set) => a + timeOf(st, set).sec, 0));
  // im Zeitraum: Antworten und richtige (Übungen und Spiele, alle Portionen) und die Wörter pro Portion
  const kidAns = (st) => kidSets(st).reduce((a, set) => { const t = timeOf(st, set); a.n += t.n; a.ok += t.ok; return a; }, { n: 0, ok: 0 });
  const wlCache = {}, wordsOf = (st, set) => wlCache[`${st.id}|${set.id}`] || (wlCache[`${st.id}|${set.id}`] = plogWords(prog[st.id]?.[set.id], days));
  const rgN = last ? 0 : kids.reduce((a, st) => a + kidAns(st).n, 0), rgOk = last ? 0 : kids.reduce((a, st) => a + kidAns(st).ok, 0);
  const rgOld = !last && kids.some((st) => kidSets(st).some((set) => wordsOf(st, set).old));
  const maxSec = Math.max(1, ...kids.map(kidTime));
  const totalSec = kids.reduce((a, st) => a + kidTime(st), 0), active = kids.filter((st) => kidTime(st) > 0).length;
  const recent = kids.filter((st) => { const l = lastOf(st); return l && plogAgoDays(l.day) <= 1; }).length, never = kids.filter((st) => !lastOf(st)).length;
  const tile = (big, small) => `<div class="stat-tile"><b>${big}</b><span>${small}</span></div>`;
  const summary = `<div class="stat-tiles">${last
    ? tile(`${recent} von ${kids.length}`, 'haben heute oder gestern geübt') + tile(String(kids.length - recent - never), 'haben länger nicht geübt') + (never ? tile(String(never), 'noch ohne Übungszeit') : '')
    : tile(plogMin(totalSec), `${rangeName} geübt`) + tile(`${active} von ${kids.length}`, kids.length === 1 ? 'Kind hat geübt' : 'Kindern haben geübt') + (active ? tile(plogMin(totalSec / active), 'im Schnitt pro Kind, das geübt hat') : '')
      + (rgN ? tile(String(rgN), 'Antworten') + tile(pctTxt(rgOk / rgN), 'richtig') : '')}</div>`;
  const timeCell = (st) => {
    const s = kidTime(st), bar = `<span class="t-bar" aria-hidden="true"><i style="width:${Math.round((s / maxSec) * 100)}%"></i></span>`;
    if (!last) { const a = kidAns(st); return `<td class="cell time-cell ${s || a.n ? '' : 'empty'}"><b>${s ? plogMin(s) : '–'}</b>${a.n ? `<small>${a.n} Antworten · ${pctTxt(a.ok / a.n)} richtig</small>` : ''}${s ? bar : ''}</td>`; }
    const l = lastOf(st);
    if (!l) return '<td class="cell time-cell empty"><small>noch nie</small></td>';
    const ago = plogAgoDays(l.day);
    return `<td class="cell time-cell when-${ago <= 1 ? 'new' : ago <= 7 ? 'mid' : 'old'}"><b><span class="when-dot" aria-hidden="true"></span>${plogAgo(l.day)}</b><small>${plogMin(l.sec)}</small>${bar}</td>`;
  };
  const matrix = `${summary}<div class="stat-scroll"><table class="stat-table">
    <thead><tr><th scope="col">Kind</th><th scope="col" title="${last ? 'Letzter Übungstag und Übungszeit an diesem Tag (alle Portionen)' : `Übungszeit ${rangeName} (alle Portionen)`}">${last ? '🕒 Zuletzt geübt' : '⏱ Zeit'}</th><th scope="col" title="Wiederholen nach der Vergessenskurve">🧠 Wiederholen</th>${sets.map((s) => `<th scope="col">${esc(s.name)}</th>`).join('')}</tr></thead>
    <tbody>${kids.map((st) => `<tr class="${klass.kidDetail === st.id ? 'sel' : ''}">
      <th scope="row"><button class="link-btn kid-link" data-action="stats-kid" data-id="${st.id}">${kidWordImg(st.username, 'kid-mini')}${esc(kidName(st))}</button></th>
      ${timeCell(st)}
      ${(() => {
        const r = kidSrsStats(prog[st.id], sets);
        if (!r.inBox) return '<td class="cell empty">–</td>';
        const stale = r.due && (!r.last || Date.now() - r.last > 4 * 864e5);
        return `<td class="cell rv-cell ${stale ? 'stale' : ''}" title="${r.inBox} Wörter im Kasten">
          <b>${r.due ? `${r.due} fällig` : 'nichts fällig'}</b><small>${r.safe} sicher</small><small class="muted">${r.last ? `wiederholt ${fmtDay(r.last)}` : 'noch nie wiederholt'}</small></td>`;
      })()}
      ${sets.map((set) => {
        const k = kidSetStats(prog[st.id]?.[set.id], set);
        if (kidHidesSet(c, st.id, set.id)) return '<td class="cell empty" title="Für dieses Kind ausgeschaltet"><small>ausgenommen</small></td>';
        const tm = timeOf(st, set), on = klass.cellDetail && klass.cellDetail.kid === st.id && klass.cellDetail.set === set.id;
        const ls = last ? lastOfSet(st, set) : null;
        const tLine = `<small class="t-line">⏱ ${last ? (ls ? `${plogAgo(ls.day)} · ${plogMin(ls.sec)}` : 'noch keine Übungszeit') : tm.sec ? plogMin(tm.sec) : `${rangeName} nicht geübt`}</small>`;
        const attrs = `data-action="stats-cell" data-kid="${st.id}" data-set="${esc(set.id)}" tabindex="0" role="button" aria-pressed="${on}" title="Antippen: Übungen im Detail"`;
        if (!last) { // Zeitraum: richtig und Wörter nur aus diesen Tagen, dazu klein der Stand insgesamt
          const wl = wordsOf(st, set), all = k && k.n ? `<small class="muted">insgesamt ${pctTxt(k.acc)}</small>` : '';
          if (!wl.n && !tm.sec) return `<td class="cell empty">–${all}</td>`;
          return `<td class="cell click ${wl.n ? accClass(wl.acc) : ''} ${on ? 'on' : ''}" ${attrs}><b>${wl.n ? pctTxt(wl.acc) : '–'}</b><small>${wl.n ? `${wl.n} Antworten · ${Object.keys(wl.by).length} Wörter` : 'keine Wörter geübt'}</small>${tLine}${all}</td>`;
        }
        if (!k || !k.n) return tm.sec ? `<td class="cell click ${on ? 'on' : ''}" ${attrs}><b>–</b>${tLine}</td>` : '<td class="cell empty">–</td>';
        return `<td class="cell click ${accClass(k.acc)} ${on ? 'on' : ''}" ${attrs}>
          <b>${pctTxt(k.acc)}</b><small>${k.words}/${k.total} Wörter · ${k.steps}/4 Übungen${k.test != null ? ` · Test ${k.test} %` : ''}</small>${tLine}<small class="muted">${fmtDay(k.last)}</small></td>`;
      }).join('')}
    </tr>`).join('')}</tbody></table></div>
    ${rgOld ? '<p class="hint">Richtig und Fehler pro Wort zählt Vokaboom pro Tag erst seit dem 15.12.2026 – für frühere Tage im Zeitraum sind nur Übungszeit und Antworten bekannt.</p>' : ''}
    <p class="muted small">${last ? '🕒 Zuletzt geübt = der letzte Tag, an dem das Kind geübt hat, und die aktive Übungszeit an diesem Tag. Grün = heute oder gestern, gelb = in der letzten Woche, grau = länger her.' : '⏱ = aktive Übungszeit im gewählten Zeitraum, dazu Antworten und Anteil richtig (Übungen und Spiele). In den Portionen: richtig und Wörter aus den Übungen im Zeitraum, klein der Stand insgesamt.'} Gezählt werden Übungen und Spiele; Pausen ohne Tippen zählen nicht. Tippe auf ein Feld für die einzelnen Übungen.
      Prozent = Anteil richtiger Antworten in allen Übungen (fast richtig zählt halb). Tippe auf ein Kind für seine schwierigsten Wörter.
      🧠 Wiederholen: „fällig“ = Wörter, die das Kind heute wiederholen sollte; „sicher“ = im 5. Fach (sitzt seit über 2 Wochen). Rot = fällige Wörter und seit mehr als 4 Tagen nicht wiederholt.</p>`;

  let cellDetail = '';
  const cd = klass.cellDetail, cdKid = cd && kids.find((x) => x.id === cd.kid), cdSet = cd && sets.find((x) => x.id === cd.set);
  if (cdKid && cdSet) {
    const p = prog[cdKid.id]?.[cdSet.id] || {}, cdLast = last ? lastOfSet(cdKid, cdSet) : null, sum = plogSum(p, daysFor(cdKid, cdSet));
    const cdName = last ? (cdLast ? plogAgo(cdLast.day) : '') : rangeName;
    const keys = Object.keys(sum.by).sort((a, b) => (sum.by[b][0] - sum.by[a][0]) || (sum.by[b][1] - sum.by[a][1]));
    const STEP = [['cards', 'Lernkarten'], ['write', 'Schreiben'], ['speak', 'Aussprechen'], ['dictation', 'Hören & Schreiben'], ['test', 'Test']];
    const stepInfo = (k) => {
      const v = p[k];
      if (!v) return '<span class="muted">noch nicht gemacht</span>';
      const res = k === 'test' && v.best != null ? `bester Test ${v.best} %` : v.correct != null && v.total ? `${v.correct} von ${v.total} gleich richtig` : 'gemacht';
      return `${res}${v.date ? ` <span class="muted">· ${fmtDay(v.date)}</span>` : ''}`;
    };
    cellDetail = `<div class="panel cell-detail" id="cell-detail"><div class="stats-head"><h3>${kidWordImg(cdKid.username, 'kid-mini')} ${esc(kidName(cdKid))} · ${esc(cdSet.name)}</h3><button class="icon-btn subtle" data-action="stats-cell" data-kid="" aria-label="Schliessen">${icon('x')}</button></div>
      <p class="small"><b>${plogMin(sum.sec)}</b> ${cdName} geübt${sum.days > 1 ? ` an ${sum.days} Tagen` : ''}${sum.n ? ` · ${sum.n} Antworten, ${Math.round((sum.ok / sum.n) * 100)} % richtig` : ''}</p>
      ${keys.length ? `<table class="ex-table"><thead><tr><th scope="col">Übung</th><th scope="col">Zeit</th><th scope="col">Antworten</th><th scope="col">richtig</th></tr></thead><tbody>
        ${keys.map((k) => { const [sec, n, ok] = sum.by[k]; return `<tr><th scope="row">${esc(plogLabel(k))}</th><td>${sec ? plogMin(sec) : '–'}</td><td>${n || '–'}</td><td>${n ? `<span class="pill ${accClass(ok / n)}">${Math.round((ok / n) * 100)} %</span>` : '–'}</td></tr>`; }).join('')}
      </tbody></table>` : `<p class="muted small">${p.log ? 'In diesem Zeitraum nichts geübt.' : 'Die Übungszeit wird erst seit dem 23. November gemessen – was das Kind vorher geübt hat, hat noch keine Minuten (Prozente und Lernweg zählen aber).'}</p>`}
      ${!last ? (() => { const wl = plogWords(p, daysFor(cdKid, cdSet)), hard = vHardWords(cdSet, wl, 12); return wl.n ? `<h4>Wörter ${esc(rangeName)}</h4><p class="small">${wl.n} Antworten zu ${Object.keys(wl.by).length} Wörtern · <span class="pill ${accClass(wl.acc)}">${pctTxt(wl.acc)}</span> richtig</p>${hard.length ? vHardHTML(hard) : '<p class="small">Keine Fehler. 🎉</p>'}` : ''; })() : ''}
      <h4>Lernweg (insgesamt)</h4>
      <ul class="ex-steps">${STEP.map(([k, l]) => `<li><span>${l}</span><span>${stepInfo(k)}</span></li>`).join('')}</ul>
    </div>`;
  }

  let detail = '';
  const st = kids.find((x) => x.id === klass.kidDetail);
  if (st) {
    detail = `<div class="panel kid-detail"><div class="stats-head"><h3>${kidWordImg(st.username, 'kid-mini')} ${esc(kidName(st))}</h3><button class="icon-btn subtle" data-action="stats-kid" data-id="" aria-label="Schließen">${icon('x')}</button></div>
      ${sets.map((set) => {
        const p = prog[st.id]?.[set.id];
        const k = kidSetStats(p, set);
        if (!last) { // Zeitraum: nur die Wörter aus diesen Tagen
          const wl = wordsOf(st, set);
          if (!wl.n) return `<div class="kd-set"><h4>${esc(set.name)}</h4><p class="muted small">${esc(vCap(rangeName))} keine Wörter geübt${k && k.n ? ` · insgesamt ${pctTxt(k.acc)}` : ''}.</p></div>`;
          const hard = vHardWords(set, wl);
          return `<div class="kd-set"><h4>${esc(set.name)} <span class="pill ${accClass(wl.acc)}">${pctTxt(wl.acc)}</span></h4>
            <p class="small muted">${esc(vCap(rangeName))}: ${wl.n} Antworten zu ${Object.keys(wl.by).length} von ${set.words.length} Wörtern${k && k.n ? ` · insgesamt ${pctTxt(k.acc)}` : ''}</p>
            ${hard.length ? vHardHTML(hard) : '<p class="small">Keine Fehler. 🎉</p>'}</div>`;
        }
        if (!k || !k.n) return `<div class="kd-set"><h4>${esc(set.name)}</h4><p class="muted small">Noch nicht geübt.</p></div>`;
        const hard = set.words.map((w) => ({ w, s: p.words?.[w.id] })).filter((x) => x.s && x.s.bad)
          .sort((a, b) => b.s.bad / b.s.n - a.s.bad / a.s.n || b.s.bad - a.s.bad).slice(0, 8);
        return `<div class="kd-set"><h4>${esc(set.name)} <span class="pill ${accClass(k.acc)}">${pctTxt(k.acc)}</span></h4>
          <p class="small muted">${k.words} von ${k.total} Wörtern geübt · ${k.steps} von 4 Übungen${k.test != null ? ` · bester Test ${k.test} %` : ''}</p>
          ${hard.length ? `<ul class="hw-list">${hard.map(({ w, s }) => `<li class="hw"><span class="hw-word"><strong lang="en">${esc(w.foreign)}</strong> <span class="muted">${esc(w.german)}</span></span><span class="hw-tag">${s.bad}× falsch von ${s.n}</span></li>`).join('')}</ul>` : '<p class="small">Keine Fehler. 🎉</p>'}
        </div>`;
      }).join('')}</div>`;
  }

  const sel = klass.statSet && (klass.statSet === 'all' || sets.some((s) => s.id === klass.statSet)) ? klass.statSet : sets[0].id;
  const diff = wordDifficulty(c, sel === 'all' ? sets.map((s) => s.id) : [sel], last ? null : days);
  const words = `<div class="panel">
    <div class="stats-head"><h3>Schwierigste Wörter der Klasse${last ? '' : ` <small class="muted">${esc(rangeName)}</small>`}</h3>
      <select id="stat-set" aria-label="Portion">${sets.length > 1 ? `<option value="all" ${sel === 'all' ? 'selected' : ''}>Alle Portionen</option>` : ''}${sets.map((s) => `<option value="${s.id}" ${sel === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
    ${diff.length ? `<ol class="diff-list">${diff.slice(0, 40).map((d) => `<li class="diff-row">
        <span class="diff-word"><strong lang="en">${esc(d.w.foreign)}</strong> <span class="muted">${esc(d.w.german)}</span>${sel === 'all' ? ` <small class="muted">· ${esc(d.set.name)}</small>` : ''}</span>
        <span class="diff-bar" aria-hidden="true"><i style="width:${(d.rate * 100).toFixed(1)}%"></i></span>
        <span class="diff-num"><b>${Math.round(d.rate * 100)} %</b> falsch · ${d.kidsBad} von ${d.kidsTried} ${d.kidsTried === 1 ? 'Kind' : 'Kindern'}</span>
      </li>`).join('')}</ol>` : `<p class="empty">${last ? 'Noch keine Übungsdaten für diese Portion.' : `${esc(vCap(rangeName))} keine Fehler gespeichert.`}</p>`}
  </div>`;
  return `<div class="panel">${head}${matrix}</div>${cellDetail}${detail}${words}`;
}

/* ---------- Aktionen (werden in main.js eingehängt) ---------- */
const classActions = {
  classes: () => openClasses(),
  'class-open': (el) => openClass(el.dataset.id),
  'class-tab': (el) => { klass.tab = el.dataset.tab; klass.confirm = ''; render(); if (klass.tab === 'stats') refreshStats(); },
  'kid-preview': (el) => openKidPreview(el.dataset.id),
  'kid-preview-go': (el) => kidPreviewGo(el.dataset.id),
  'team-invite': (el) => openTeamInvite(el.dataset.cls),
  'team-invite-resend': (el) => teamInviteResend(el),
  'team-invite-del': (el) => teamInviteDelete(el.dataset.cls, el.dataset.token),
  'team-remove': (el) => teamRemove(el.dataset.cls, el.dataset.id),
  'team-perms': (el) => openTeamPerms(el.dataset.cls, el.dataset.id),
  'team-leave': (el) => teamRemove(el.dataset.cls, el.dataset.id, true),
  'team-copy': (el) => teamCopy(el.dataset.url),
  'invite-forget': () => { try { localStorage.removeItem(INVITE_KEY); } catch { /* */ } closeModal(true); },
  'class-delete': (el) => { klass.confirm = el.dataset.id; render(); },
  'class-delete-no': () => { klass.confirm = ''; render(); },
  'class-delete-yes': (el) => deleteClass(el.dataset.id),
  'class-rename': () => renameClass(),
  'class-clean-sets': () => { const c = currentClass(); if (c) saveClassSets(c, (c.set_ids || []).filter((id) => getSet(id))).then(render); },
  'kid-import': () => {
    const c = currentClass(), ta = $('#kid-import');
    const list = (ta?.value || '').split(/\r?\n/).map(parseKidLine).filter(Boolean);
    if (!list.length) { toast('Füge zuerst die Namen ein – ein Kind pro Zeile.', 'bad'); ta?.focus(); return; }
    addKids(c, list);
  },
  'kid-newpics': (el) => kidNewPics(el.dataset.id),
  'kid-delete': (el) => { klass.confirm = el.dataset.id; render(); },
  'kid-delete-no': () => { klass.confirm = ''; render(); },
  'kid-delete-yes': (el) => kidDelete(el.dataset.id),
  'cards-pdf': () => downloadCardsPDF(),
  'stats-refresh': () => refreshStats(),
  'stats-mode': (el) => { klass.statMode = el.dataset.mode === 'range' ? 'range' : 'last'; render(); },
  'ov-range': (el) => { vRangeSet({ preset: el.dataset.r }); render(); },
  'ov-range-day': (el) => vRangeCommit(el.dataset.d, el.dataset.d),
  'stats-cell': (el) => {
    const k = el.dataset.kid, s = el.dataset.set;
    klass.cellDetail = !k || (klass.cellDetail && klass.cellDetail.kid === k && klass.cellDetail.set === s) ? null : { kid: k, set: s };
    render();
    if (klass.cellDetail) $('#cell-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },
  'class-review': (el) => { const c = currentClass(); if (c) saveClassReview(c, el.dataset.mode); },
  'glock-class': (el) => glockClass(el.dataset.v, null, el.dataset.cls),
  'glock-class-game': (el) => glockClass('some', el.dataset.game, el.dataset.cls),
  'glock-kid': (el) => glockKid(el.dataset.kid, el.dataset.v, null, el.dataset.cls),
  'glock-kid-game': (el) => glockKid(el.dataset.kid, 'some', el.dataset.game, el.dataset.cls),
  'glock-menu': (el) => { if (typeof openMenu === 'function') { MENU.glCls = el.dataset.cls || MENU.glCls; openMenu('spiele'); } },
  'stats-kid': (el) => { klass.kidDetail = klass.kidDetail === el.dataset.id ? '' : el.dataset.id; render(); if (klass.kidDetail) $('.kid-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  /* Kinder */
  'kid-login': () => openKidLogin(),
  'kid-pw-mode': (el) => setKidLoginMode(el.dataset.mode),
  'tool-here': (el) => { closeModal(true); kidLoginFromCard(el.dataset.u, el.dataset.p.split('-').map(Number)); },
  'kid-pick': (el) => kidPick(+el.dataset.i),
  'kid-unpick': () => kidUnpick(),
  'kid-account': () => openKidAccount(),
  'kid-logout': () => kidLogout(),
  'go-einmaleins': () => goEinmaleins(),
  'kid-refresh': async () => { closeModal(true); try { await kidRefresh(); toast('Auf dem neuesten Stand.'); } catch (e) { toast(kidErrorText(e), 'bad'); } },
};

document.addEventListener('input', (e) => { // Zeitraum-Regler: Beschriftung und Balken laufen mit, gerechnet wird beim Loslassen
  if (e.target.id === 'rg-from' || e.target.id === 'rg-to') vRangeSlide(e.target);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'rg-from' || e.target.id === 'rg-to') { const r = vRangeSlide(e.target); if (r) vRangeCommit(r.from, r.to); return; }
  if (e.target.id === 'rg-d-from' || e.target.id === 'rg-d-to') { const f = $('#rg-d-from')?.value, t = $('#rg-d-to')?.value; if (f && t) vRangeCommit(f, t); return; }
  if (e.target.id === 'stat-set') { klass.statSet = e.target.value; render(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && isKid()) { kidPushNow(); }
});
window.addEventListener('online', () => { if (isKid()) kidPushNow(); });
