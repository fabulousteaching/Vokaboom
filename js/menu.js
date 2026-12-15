/* Vokaboom – Menü für Lehrpersonen (und alle ohne Kinder-Login)
 * Links die Bereiche, rechts die Einstellungen des gewählten Bereichs:
 * Konto · Klassenübersicht · Login-Kärtchen · Avatar & Münzen · Stimme & Aussprache · Mikrofon
 */
'use strict';

const MENU = { sec: 'konto', avCfg: null, avLoading: false, bonus: { cls: '', kid: '', n: 10 } };
const MENU_SECTIONS = [
  ['konto', 'user', 'Konto'],
  ['uebersicht', 'users', 'Klassenübersicht'],
  ['klassen', 'image', 'Login-Kärtchen'],
  ['avatar', 'sparkle', 'Avatar & Münzen'],
  ['spiele', 'grid', 'Spieleinstellungen'],
  ['stimme', 'speaker', 'Stimme & Aussprache'],
  ['mikro', 'mic', 'Mikrofon'],
];
const CARD_DEFAULTS = { secret: 'pics', names: 'full', qr: true, cls: true };
const cardCfg = () => {
  const c = { ...CARD_DEFAULTS, ...(db.settings.cards || {}) };
  if (!['pics', 'password', 'class'].includes(c.secret)) c.secret = 'pics'; // alte Werte („words“, „both“)
  return c;
};
/* Die Kärtchen-Einstellungen gelten in Vokaboom und Teilmal gleich: Sie liegen bei der Lehrperson in
 * fab_teacher_settings.cards (supabase/avatar.sql) und zusätzlich in diesem Browser (db.settings.cards). */
const CARD_SYNC = { uid: '', at: 0, missing: false };
async function loadCardCfg(force = false) {
  if (!cloud.uid || isKid()) return false;
  if (!force && CARD_SYNC.uid === cloud.uid && Date.now() - CARD_SYNC.at < 20000) return false;
  try {
    const c = await cloudClient();
    const { data, error } = await c.from('fab_teacher_settings').select('cards').eq('teacher_id', cloud.uid).maybeSingle();
    if (error) throw error;
    CARD_SYNC.uid = cloud.uid; CARD_SYNC.at = Date.now(); CARD_SYNC.missing = false;
    const remote = data?.cards && typeof data.cards === 'object' ? data.cards : {};
    if (Object.keys(remote).length) {
      const before = JSON.stringify(cardCfg());
      db.settings.cards = { ...CARD_DEFAULTS, ...remote };
      if (JSON.stringify(cardCfg()) !== before) { saveDB(); return true; }
    } else if (db.settings.cards && Object.keys(db.settings.cards).length) saveCardCfg(); // zum ersten Mal: Einstellung dieses Browsers übernehmen
  } catch (e) { CARD_SYNC.missing = /cards|column|schema cache|fab_teacher_settings/i.test(e?.message || ''); }
  return false;
}
let cardSaveTimer = null;
function saveCardCfg() {
  clearTimeout(cardSaveTimer);
  cardSaveTimer = setTimeout(async () => {
    if (!cloud.uid) return;
    try {
      const c = await cloudClient();
      const { error } = await c.from('fab_teacher_settings').upsert({ teacher_id: cloud.uid, cards: cardCfg(), updated_at: new Date().toISOString() }, { onConflict: 'teacher_id' });
      if (error) throw error;
      CARD_SYNC.missing = false; CARD_SYNC.uid = cloud.uid; CARD_SYNC.at = Date.now();
    } catch (e) {
      CARD_SYNC.missing = /cards|column|schema cache|fab_teacher_settings/i.test(e?.message || '');
      if (!CARD_SYNC.missing) toast('Die Kärtchen-Einstellung konnte nicht gespeichert werden. Bist du online?', 'bad');
    }
  }, 300);
}

/** Knopf oben rechts: ein einziger „Menü“-Knopf mit Konto-Status */
function menuButtonHTML() {
  const st = cloud.user ? (cloud.status === 'syncing' ? 'syncing' : cloud.status === 'error' ? 'error' : 'ok') : '';
  const who = cloud.user ? `<span class="menu-who" aria-hidden="true">${esc(cloud.user.charAt(0).toUpperCase())}</span>` : '';
  return `<button class="menu-btn ${cloud.user ? 'in' : ''}" data-action="menu" aria-label="Menü${cloud.user ? `, angemeldet als ${esc(cloud.user)}` : ''}" title="Menü – Konto und Einstellungen">
    ${who}${icon('sliders')}<span>Menü</span>${st ? `<i class="sync-dot ${st}" aria-hidden="true"></i>` : ''}</button>`;
}

function openMenu(sec) {
  if (isKid()) { openSettings(); return; }
  if (sec) MENU.sec = sec;
  const html = `<div class="menu">
    <nav class="menu-nav" aria-label="Bereiche">
      <p class="menu-title">Menü</p>
      ${MENU_SECTIONS.map(([id, ic, name]) => `<button type="button" class="menu-tab ${MENU.sec === id ? 'on' : ''}" data-action="menu-sec" data-sec="${id}" aria-current="${MENU.sec === id}">
        ${icon(ic)}<span>${name}</span>${id === 'konto' && cloud.user ? '<i class="menu-dot" aria-hidden="true"></i>' : ''}</button>`).join('')}
    </nav>
    <div class="menu-main">
      <header class="modal-head"><h2 id="menu-h">${esc(MENU_SECTIONS.find((x) => x[0] === MENU.sec)?.[2] || '')}</h2><span class="menu-saved" id="menu-saved" role="status" aria-live="polite"></span><button type="button" class="icon-btn" data-action="close-modal" aria-label="Schließen">${icon('x')}</button></header>
      <div class="menu-body" id="menu-body">${menuSectionHTML(MENU.sec)}</div>
    </div>
  </div>`;
  if (ui.modal?.el?.querySelector('.menu')) {
    ui.modal.el.querySelector('.modal').innerHTML = html;
  } else {
    MENU.cardsChanged = false;
    openModal(html, { label: 'Menü', cls: 'menu-modal', onClose: () => { if (MENU.cardsChanged && ui.view === 'class') render(); } });
    menuBindOnce(ui.modal.el);
  }
  menuAfterRender();
}
function menuAfterRender() {
  if (MENU.sec === 'konto' && cloud.user) bindAccountForms();
  if (MENU.sec === 'mikro') fillMicSelect();
  if (MENU.sec === 'klassen' && cloud.uid) loadCardCfg().then((changed) => { if ((changed || CARD_SYNC.missing) && MENU.sec === 'klassen' && $('#menu-body')) $('#menu-body').innerHTML = menuSectionHTML('klassen'); });
  if (MENU.sec === 'stimme') updatePhSettings();
  if (MENU.sec === 'avatar' && cloud.uid && !MENU.avCfg && !MENU.avLoading) menuLoadAvatarCfg();
  const sec = MENU.sec;
  if (['avatar', 'klassen', 'uebersicht'].includes(sec) && cloud.uid && typeof loadClasses === 'function' && !klass.loaded) loadClasses().then(() => { if (MENU.sec === sec && $('#menu-body')) $('#menu-body').innerHTML = menuSectionHTML(sec); });
}
function menuBindOnce(m) {
  const s = db.settings;
  m.addEventListener('input', (e) => {
    if (e.target.id === 'ph-min') { const v = $('#ph-min-val'); if (v) v.textContent = e.target.value; }
    if (e.target.id === 'av-percoin') { $('#av-percoin-val').textContent = e.target.value; $('#av-percoin-hint').textContent = menuCoinHint(+e.target.value); }
    if (e.target.id === 'av-daymax') $('#av-daymax-val').textContent = e.target.value;
    if (e.target.id === 'bonus-num') {
      MENU.bonus.n = Math.round(+e.target.value) || 0;
      $$('[data-action="bonus-n"]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.n === MENU.bonus.n)));
    }
  });
  m.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'mic-device') s.micId = t.value;
    if (t.id === 'set-rate') s.rate = parseFloat(t.value);
    if (t.id === 'ph-min') { s.phonetic = { ...(s.phonetic || {}), passMin: parseInt(t.value, 10) || 60 }; applyTeacherPrefs(); }
    if (t.dataset.card) {
      s.cards = { ...cardCfg(), [t.dataset.card]: t.type === 'checkbox' ? t.checked : t.value }; MENU.cardsChanged = true; menuSaved(); saveCardCfg();
      if (t.dataset.card === 'secret') { saveDB(); $('#menu-body').innerHTML = menuSectionHTML('klassen'); return; }
    }
    if (t.dataset.classPw) { saveClassPw(t.dataset.classPw, t.value).then((ok) => { if (ok) { MENU.cardsChanged = true; menuSaved(); } }); return; }
    if (t.dataset.avmode) {
      MENU.avCfg = { ...(MENU.avCfg || {}), modes: { ...(MENU.avCfg?.modes || {}), [t.dataset.avmode]: parseFloat(t.value) } };
      menuSaveAvatarCfg();
    }
    if (t.dataset.av) {
      const v = t.type === 'checkbox' ? t.checked : +t.value;
      MENU.avCfg = { ...(MENU.avCfg || {}), [t.dataset.av]: v };
      menuSaveAvatarCfg();
    }
    if (t.id === 'bonus-cls') { MENU.bonus.cls = t.value; MENU.bonus.kid = ''; $('#menu-body').innerHTML = menuSectionHTML('avatar'); }
    if (t.id === 'bonus-kid') MENU.bonus.kid = t.value;
    saveDB();
  });
}

/** Beispiel zum Tempo: wie viele Münzen eine Lektion mit 50 richtigen Antworten bringt */
const menuCoinHint = (pc) => `1 richtige Antwort = 1 Punkt (je Übung unten einstellbar). Eine Lektion mit 50 richtigen Antworten gibt ${Math.floor(50 / pc)} ${Math.floor(50 / pc) === 1 ? 'Münze' : 'Münzen'}.`;

/* ---------- Inhalte der Bereiche ---------- */
function menuSectionHTML(sec) {
  const s = db.settings;
  const needLogin = (what) => `<div class="menu-empty">${icon('user')}<p>${what} gibt es mit einem Konto für Lehrpersonen.</p>
    <button type="button" class="btn primary" data-action="login" data-mode="login">Als Lehrperson anmelden</button></div>`;
  const seg = (action, attr, val, items) => `<div class="seg" role="group">${items.map(([v, t]) => `<button type="button" class="seg-btn" data-action="${action}" data-${attr}="${v}" aria-pressed="${String(val) === String(v)}">${t}</button>`).join('')}</div>`;
  switch (sec) {
    case 'konto':
      if (!cloud.user) {
        return `<p class="muted">Du bist nicht angemeldet. Alle Vokabeln und Ergebnisse werden nur in diesem Browser gespeichert.</p>
          <div class="menu-cards">
            <button type="button" class="menu-card" data-action="login" data-mode="login">${icon('user')}<strong>Als Lehrperson anmelden</strong><small>Portionen im Konto speichern, Klassen und Kinder-Logins, Live-Spiele mit Namen. Noch kein Konto? Im nächsten Fenster registrieren.</small></button>
            <button type="button" class="menu-card" data-action="kid-login">${icon('image')}<strong>Kinder-Login</strong><small>Mit Benutzername und Bilder-Passwort vom Kärtchen.</small></button>
          </div>`;
      }
      return accountSectionHTML();
    case 'uebersicht': {
      if (!cloud.user) return needLogin('Klassen, Kinder-Logins und Auswertungen');
      if (!klass.loaded) return '<p class="muted"><span class="spinner"></span> Klassen werden geladen …</p>';
      const list = klass.list || [];
      return `${list.length ? `<div class="cls-list">${list.map((c) => {
          const nKids = studentsOf(c.id).length, nSets = (c.set_ids || []).filter((id) => getSet(id)).length, mode = reviewMode(c);
          const lock = classMay(c, 'settings') ? '' : `disabled title="${PERM_ONLY}"`;
          return `<article class="cls-card">
            <header><h3><button type="button" class="cls-name" data-action="menu-class" data-id="${c.id}" title="Klasse öffnen">${esc(c.name)}<span aria-hidden="true">›</span></button></h3><small>${nKids} ${nKids === 1 ? 'Kind' : 'Kinder'} · ${nSets} ${nSets === 1 ? 'Portion' : 'Portionen'} freigegeben</small></header>
            <div class="cls-links">${CLASS_TABS.map(([tab, ic, name]) => `<button type="button" class="cls-link" data-action="menu-class" data-id="${c.id}" data-tab="${tab}">${icon(ic)}<span>${name}</span></button>`).join('')}</div>
            <div class="cls-review"><span class="small">🧠 Wiederholen:</span>
              <div class="seg small" role="group" aria-label="Wiederholen in ${esc(c.name)}">
                <button type="button" class="seg-btn" data-action="menu-class-review" data-id="${c.id}" data-mode="type" aria-pressed="${mode === 'type'}" ${lock}>⌨️ Eintippen</button>
                <button type="button" class="seg-btn" data-action="menu-class-review" data-id="${c.id}" data-mode="choice" aria-pressed="${mode === 'choice'}" ${lock}>👆 Auswählen</button>
              </div></div>
          </article>`;
        }).join('')}</div>` : '<p class="empty">Du hast noch keine Klasse.</p>'}
        <div class="row"><button type="button" class="btn secondary" data-action="classes">${icon('plus')} ${list.length ? 'Klasse hinzufügen oder löschen' : 'Erste Klasse anlegen'}</button></div>
        <p class="small muted">🧠 Wiederholen: Eintippen = Deutsch sehen, Wort in der Fremdsprache schreiben. Auswählen = das richtige Wort aus 4 (für die 3. und 4. Klasse).</p>`;
    }
    case 'klassen': {
      if (!cloud.user) return needLogin('Login-Kärtchen für Kinder');
      const c = cardCfg();
      return `<section class="menu-group">
          <h3>Login-Kärtchen</h3>
          <p class="small muted">Gilt für die Kärtchen, die du ab jetzt druckst (Klasse → Kärtchen) – in Vokaboom und in Teilmal gleich. Das Passwort bleibt gleich – nur die Darstellung ändert sich.</p>
          ${CARD_SYNC.missing ? '<p class="banner bad small">Damit diese Einstellung auch in Teilmal gilt, <code>supabase/avatar.sql</code> in Supabase nochmals ganz ausführen. Bis dahin gilt sie nur in diesem Browser.</p>' : ''}
          <div class="field"><span class="label">Passwort auf dem Kärtchen</span>
            <label class="radio"><input type="radio" name="card-secret" data-card="secret" value="pics" ${c.secret === 'pics' ? 'checked' : ''}><span><b>Bilder</b> – die Kinder tippen 3 Bilder an (ideal für Unterstufe)</span></label>
            <label class="radio"><input type="radio" name="card-secret" data-card="secret" value="password" ${c.secret === 'password' ? 'checked' : ''}><span><b>Passwort pro Kind</b> – Vokaboom erzeugt für jedes Kind ein eigenes einfaches Passwort aus einem Wort und einer Zahl, z. B. „Teich23“</span></label>
            <label class="radio"><input type="radio" name="card-secret" data-card="secret" value="class" ${c.secret === 'class' ? 'checked' : ''}><span><b>Klassenpasswort</b> – du legst ein Passwort für die ganze Klasse fest (einfach zu merken; dafür könnten sich Kinder gegenseitig anmelden)</span></label>
          </div>
          <div class="field"><span class="label">Name auf dem Kärtchen</span>
            <label class="radio"><input type="radio" name="card-names" data-card="names" value="full" ${c.names === 'full' ? 'checked' : ''}><span>Vorname und Anfangsbuchstabe („Lena M.“)</span></label>
            <label class="radio"><input type="radio" name="card-names" data-card="names" value="initials" ${c.names === 'initials' ? 'checked' : ''}><span>Nur Initialen mit den ersten zwei Buchstaben („Le. M.“) – datensparsam, z. B. für Kärtchen, die herumliegen</span></label>
          </div>
          ${c.secret === 'class' ? `<div class="field class-pw-list"><span class="label">Klassenpasswörter</span>
            ${(klass.list || []).length ? klass.list.map((k) => `<label class="class-pw-row"><span>${esc(k.name)}</span>
              <input type="text" data-class-pw="${k.id}" value="${esc(k.class_pw || '')}" ${classMay(k, 'logins') ? '' : `disabled title="${PERM_ONLY}"`} maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="z. B. Sommer2026"></label>`).join('')
              : '<p class="small muted">Noch keine Klassen.</p>'}
            <small class="muted">Klassen ohne Klassenpasswort bekommen Kärtchen mit Bildern. Die Bilder und das eigene Passwort jedes Kindes funktionieren weiterhin.</small></div>` : ''}
          ${c.secret === 'password' && klass.oldPw ? OLD_PW_NOTE : ''}
          ${c.secret !== 'pics' && klass.noPw ? '<p class="banner bad small">Für Passwörter zuerst <code>supabase/vokabelwelt.sql</code> in Supabase nochmals ausführen.</p>' : ''}
          <label class="switch"><input type="checkbox" data-card="qr" ${c.qr ? 'checked' : ''}><span>QR-Code aufs Kärtchen (Anmelden ohne Tippen)</span></label>
          <label class="switch"><input type="checkbox" data-card="cls" ${c.cls ? 'checked' : ''}><span>Klassenname oben aufs Kärtchen</span></label>
        </section>`;
    }
    case 'avatar': {
      if (!cloud.user) return needLogin('Einstellungen für Avatar und Münzen');
      const a = { on: true, coins: true, shop: true, games: true, perCoin: 10, dayMax: 40, ...(MENU.avCfg || {}) };
      if (!MENU.avCfg) return '<p class="muted"><span class="spinner"></span> Wird geladen …</p>';
      const kids = MENU.bonus.cls ? (studentsOf(MENU.bonus.cls) || []) : [];
      return `<p class="small muted">Gilt für alle deine Klassen – in Vokaboom und in Teilmal. Die Datenbank hält sich daran (Kinder können es nicht umgehen).</p>
        <section class="menu-group">
          <label class="switch big"><input type="checkbox" data-av="on" ${a.on ? 'checked' : ''}><span><b>„Mein Avatar“ für die Kinder</b><small>Ausgeschaltet sehen die Kinder weder Avatar noch Münzen.</small></span></label>
        </section>
        <fieldset class="menu-group" ${a.on ? '' : 'disabled'}>
          <h3>Münzen</h3>
          <label class="switch"><input type="checkbox" data-av="coins" ${a.coins ? 'checked' : ''}><span>Kinder sammeln Münzen beim Üben</span></label>
          <label class="field" for="av-percoin"><span class="label">Tempo: <b id="av-percoin-val">${a.perCoin}</b> Punkte pro Münze</span>
            <input type="range" id="av-percoin" data-av="perCoin" min="3" max="30" step="1" value="${a.perCoin}">
            <span class="range-ends"><span>schnell, viele Münzen</span><span>sparsam</span></span>
            <small class="muted" id="av-percoin-hint">${menuCoinHint(a.perCoin)}</small></label>
          <label class="field" for="av-daymax"><span class="label">Höchstens <b id="av-daymax-val">${a.dayMaxV ?? a.dayMax}</b> Münzen pro Tag in Vokaboom</span>
            <input type="range" id="av-daymax" data-av="dayMaxV" min="5" max="100" step="5" value="${a.dayMaxV ?? a.dayMax}">
            <span class="range-ends"><span>5</span><span>100</span></span>
            <small class="muted">Teilmal zählt für sich und hat ein eigenes Tageslimit – einstellbar dort im Menü.</small></label>
          <label class="switch"><input type="checkbox" data-av="games" ${a.games ? 'checked' : ''}><span>Auch Spiele geben Punkte (1 Punkt pro fertigem Spiel)</span></label>
          <h3>Münzen je Übung</h3>
          <p class="small muted">Wie viele Punkte eine richtige Antwort gibt. „Normal“ = 1 Punkt.</p>
          <div class="coin-modes">${COIN_MODES.map(([m, name]) => `<label class="coin-mode"><span>${name}</span>
            <select data-avmode="${m}" aria-label="Münzen für ${name}">${[[0, 'keine'], [0.5, 'halb'], [1, 'normal'], [2, 'doppelt']].map(([v, t]) => `<option value="${v}" ${coinMult(m, a) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
          <h3>Shop</h3>
          <label class="switch"><input type="checkbox" data-av="shop" ${a.shop ? 'checked' : ''}><span>Kinder dürfen mit Münzen besondere Teile kaufen<small>Ausgeschaltet: nur das Basic-Set (gekaufte Teile bleiben).</small></span></label>
        </fieldset>
        <section class="menu-group">
          <h3>Bonus-Münzen verteilen</h3>
          <p class="small muted">Für eine besondere Leistung, als Belohnung oder zum Start. +5, +10 oder +20 antippen – oder eine eigene Zahl eingeben (1 bis ${BONUS_MAX} pro Kind).</p>
          <div class="bonus-row">
            <select id="bonus-cls" aria-label="Klasse"><option value="">Klasse wählen …</option>${(klass.list || []).map((c) => `<option value="${c.id}" ${MENU.bonus.cls === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
            <select id="bonus-kid" aria-label="Kind" ${kids.length ? '' : 'disabled'}><option value="">Kind wählen …</option><option value="*" ${MENU.bonus.kid === '*' ? 'selected' : ''}>Ganze Klasse</option>${kids.map((k) => `<option value="${k.id}" ${MENU.bonus.kid === k.id ? 'selected' : ''}>${esc(kidName(k))}</option>`).join('')}</select>
            ${seg('bonus-n', 'n', MENU.bonus.n, [[5, '+5'], [10, '+10'], [20, '+20']])}
            <label class="bonus-num"><span>oder</span><input id="bonus-num" type="number" inputmode="numeric" min="1" max="${BONUS_MAX}" step="1" value="${MENU.bonus.n}" aria-label="Anzahl Münzen (1 bis ${BONUS_MAX})"><span>Münzen</span></label>
            <button type="button" class="btn primary" data-action="bonus-give">Verteilen</button>
          </div>
        </section>`;
    }
    case 'spiele': return menuGamesHTML(needLogin);
    case 'stimme':
      return `${isTeacher() ? `<div class="field"><span class="label">Englische Aussprache</span>
          ${seg('set-accent', 'accent', s.accent === 'us' ? 'us' : 'gb', [['gb', 'Britisch'], ['us', 'Amerikanisch']])}
          <p class="small muted">Gilt auch für deine Klassen und für Portionen, die du per QR-Code teilst.</p></div>` : ''}
        ${canSpeak() ? `${isTeacher() ? `<div class="field" id="voice-field">${voiceFieldHTML()}</div>` : ''}
          <label class="field" for="set-rate"><span class="label">Sprechtempo</span><input type="range" id="set-rate" min="0.6" max="1.2" step="0.05" value="${s.rate}"></label>
          <div class="row"><button type="button" class="btn small secondary" data-action="voice-test" data-lang="en">${icon('speaker')} Stimme testen</button></div>`
        : '<p class="warn">Dieser Browser kann nicht vorlesen.</p>'}
        ${mayEditPoints() ? phoneticSettingsHTML(s) : ''}`;
    case 'mikro':
      return canListen()
        ? `<label class="field" for="mic-device"><span class="label">Mikrofon</span>
             <select id="mic-device"><option value="">Standard-Mikrofon</option></select></label>
           <div class="row"><button type="button" class="btn small secondary" data-action="mic-test">${icon('mic')} Mikrofon testen</button></div>
           <div class="mic-level big" id="mic-test-level" aria-hidden="true"><span></span></div>
           <p class="small" id="mic-test-out" aria-live="polite">Tippe auf „Mikrofon testen“ und sag ein Wort. Der Balken sollte sich beim Sprechen bewegen.</p>`
        : `<p class="muted small">${speechBrowserMissing ? 'Dieser Browser (Brave oder Opera) hat keine Spracherkennung. Am besten Chrome, Edge oder Safari benutzen.' : esc(micErrorText('not-supported', 'en'))}</p>`;
    default: return '';
  }
}

/** kleines „✓ Gespeichert“ neben dem Titel statt vieler Meldungen */
let menuSavedTimer = null;
function menuSaved(msg = 'Gespeichert') {
  const el = $('#menu-saved');
  if (!el) return;
  el.innerHTML = `${icon('check')} ${esc(msg)}`; el.classList.add('on');
  clearTimeout(menuSavedTimer); menuSavedTimer = setTimeout(() => el.classList.remove('on'), 1800);
}

/* ---------- Avatar & Münzen: Einstellungen der Lehrperson ---------- */
async function menuLoadAvatarCfg() {
  MENU.avLoading = true;
  try {
    const c = await cloudClient();
    const { data, error } = await c.from('fab_teacher_settings').select('avatar').eq('teacher_id', cloud.uid).maybeSingle();
    if (error) throw error;
    MENU.avCfg = { ...(data?.avatar || {}) };
  } catch (e) {
    MENU.avCfg = null;
    const b = $('#menu-body');
    if (b && MENU.sec === 'avatar') b.innerHTML = `<p class="banner bad">${icon('x')} Die Avatar-Einstellungen konnten nicht geladen werden. Wurde <code>supabase/avatar.sql</code> in Supabase ausgeführt?</p>`;
    MENU.avLoading = false;
    return;
  }
  MENU.avLoading = false;
  const b = $('#menu-body');
  if (b && MENU.sec === 'avatar') b.innerHTML = menuSectionHTML('avatar');
}
let menuAvTimer = null;
function menuSaveAvatarCfg() {
  clearTimeout(menuAvTimer);
  const b = $('#menu-body'); if (b && MENU.sec === 'avatar') b.innerHTML = menuSectionHTML('avatar');
  menuAvTimer = setTimeout(async () => {
    try {
      const c = await cloudClient();
      const { error } = await c.from('fab_teacher_settings').upsert({ teacher_id: cloud.uid, avatar: MENU.avCfg, updated_at: new Date().toISOString() }, { onConflict: 'teacher_id' });
      if (error) throw error;
      menuSaved();
    } catch (e) { toast('Speichern hat nicht geklappt. Bist du online?', 'bad'); }
  }, 400);
}
/** Bonus-Münzen: höchstens so viele pro Kind und Mal (die Datenbank nimmt pro Aufruf höchstens 500, ältere Stände 50 –
    gibt sie weniger als verlangt, schickt die App den Rest in weiteren Aufrufen) */
const BONUS_MAX = 500;
async function menuGiveBonus() {
  const { cls, kid: k } = MENU.bonus;
  const inp = $('#bonus-num');
  const raw = inp ? inp.value.trim() : String(MENU.bonus.n);
  const n = Number(raw);
  if (!cls || !k) { toast('Wähle zuerst Klasse und Kind.'); return; }
  if (!raw || !Number.isInteger(n) || n < 1 || n > BONUS_MAX) { toast(`Gib eine ganze Zahl von 1 bis ${BONUS_MAX} ein.`); inp?.focus(); return; }
  MENU.bonus.n = n;
  const ids = k === '*' ? studentsOf(cls).map((x) => x.id) : [k];
  if (n > 50 && !confirm(ids.length > 1 ? `Wirklich allen ${ids.length} Kindern je ${n} Münzen geben?` : `Wirklich ${n} Münzen geben?`)) return;
  if (MENU.bonus.busy) return;
  MENU.bonus.busy = true;
  let given = 0, kids = 0;
  try {
    const c = await cloudClient();
    for (const id of ids) {
      let left = n;
      while (left > 0) {
        const { data, error } = await c.rpc('fab_teacher_bonus', { p_student: id, p_n: left });
        if (error) throw error;
        const got = Math.min(left, Math.max(0, Math.round(+data || 0)));
        if (!got) throw new Error('bonus_none');
        left -= got; given += got;
      }
      kids++;
    }
    if (typeof confetti === 'function') confetti();
    toast(ids.length > 1 ? `${ids.length} Kinder bekommen je ${n} Münzen. 🪙` : `${n} ${n === 1 ? 'Münze' : 'Münzen'} verschenkt. 🪙`);
  } catch (e) {
    toast(given ? (ids.length === 1 ? `Unterbrochen: ${given} von ${n} Münzen verteilt. Bist du online?`
        : `Unterbrochen: ${kids} von ${ids.length} Kindern ${kids === 1 ? 'hat' : 'haben'} alles bekommen (insgesamt ${given} Münzen verteilt). Bist du online?`)
      : 'Das hat nicht geklappt. Wurde supabase/avatar.sql in Supabase ausgeführt?', 'bad');
  } finally { MENU.bonus.busy = false; }
}

const menuActions = {
  menu: () => openMenu(),
  'menu-sec': (el) => {
    if (ui.modal?.el?.querySelector('#mic-test-out')) { stopListening(true); stopMeter(); }
    openMenu(el.dataset.sec);
    $(`.menu-tab[data-sec="${el.dataset.sec}"]`)?.focus({ preventScroll: true });
  },
  'bonus-n': (el) => { MENU.bonus.n = +el.dataset.n; avAllSet('[data-action="bonus-n"]', el); const i = $('#bonus-num'); if (i) i.value = el.dataset.n; },
  'bonus-give': () => menuGiveBonus(),
  'menu-class': (el) => { closeModal(true); openClass(el.dataset.id, el.dataset.tab); },
  'menu-class-review': async (el) => {
    const c = classById(el.dataset.id);
    if (!c) return;
    await saveClassReview(c, el.dataset.mode);
    if (MENU.sec === 'uebersicht' && $('#menu-body')) $('#menu-body').innerHTML = menuSectionHTML('uebersicht');
  },
};
function avAllSet(sel, el) { $$(sel).forEach((b) => b.setAttribute('aria-pressed', String(b === el))); }

/* ---------- Spieleinstellungen: Spiele sperren (ganze Klasse oder einzelne Kinder, alle oder einzelne Spiele) ---------- */
function menuGamesHTML(needLogin) {
  if (!cloud.user) return needLogin('Spieleinstellungen für deine Klassen');
  if (!klass.loaded) { loadClasses().then(() => { const mb = document.getElementById('menu-body'); if (mb && MENU.sec === 'spiele') mb.innerHTML = menuSectionHTML('spiele'); }); return '<p class="muted"><span class="spinner"></span> Klassen werden geladen …</p>'; }
  const list = klass.list || [];
  if (!list.length) return '<p class="empty">Du hast noch keine Klasse.</p>';
  if (!list.some((c) => c.id === MENU.glCls)) MENU.glCls = list[0].id;
  const c = list.find((x) => x.id === MENU.glCls);
  const lockTxt = (k) => { const st = k.settings || {}; const m = typeof lockMode === 'function' ? lockMode(st.lock) : 'none'; return m === 'all' ? ' 🔒' : m === 'some' || Object.keys(st.kidLock || {}).length ? ' ◐' : ''; };
  return `<p class="small muted">Jede Spielrunde kostet die Kinder 1 Münze (auch „Nochmal“). Üben geht immer weiter, auch wenn Spiele gesperrt sind. Die Sperre kommt an, sobald ein Kind die Seite neu lädt.</p>
    <div class="field"><span class="label">Klasse</span><div class="seg wrap" role="group" aria-label="Klasse">${list.map((k) => `<button type="button" class="seg-btn" data-action="menu-gl-cls" data-cls="${k.id}" aria-pressed="${k.id === c.id}">${esc(k.name)}${lockTxt(k)}</button>`).join('')}</div></div>
    ${classLockHTML(c, { inMenu: true })}
    <p class="small muted">Pro Portion kannst du zusätzlich einzelne Spiele ausschalten: Portion öffnen → „Für die Kinder“ → „Welche Spiele?“.</p>`;
}
const menuGamesActions = { 'menu-gl-cls': (el) => { MENU.glCls = el.dataset.cls; const mb = document.getElementById('menu-body'); if (mb) mb.innerHTML = menuSectionHTML('spiele'); } };
