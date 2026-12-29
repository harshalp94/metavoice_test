/**
 * Sugar log: a phone app for blood sugar readings, kept in this Google Sheet.
 *
 * - People sign in with a name and a PIN that belong to this app only. PINs are
 *   never written to the Google Sheet: the script keeps a scrambled form of them.
 * - Each person gets a tab of their own. Every reading is one row, so any
 *   number of readings fits in a day. Sugar is in mg/dL.
 * - Readings go out as Excel, CSV, a separate Google Sheet or an email.
 *
 * The page calls api() only. Functions that end in _ cannot be called from it.
 * onEdit() can, but does nothing without a real edit in the Google Sheet.
 */

const SLOTS = ['fasting', 'beforeBreakfast', 'afterBreakfast', 'beforeLunch', 'afterLunch',
  'beforeDinner', 'afterDinner', 'bedtime', 'other'];
const BEFORE_MEAL = ['fasting', 'beforeBreakfast', 'beforeLunch', 'beforeDinner'];
const DEFAULT_TARGETS = { low: 70, before: 130, after: 180 };

const LABELS = {
  en: {
    slots: {
      fasting: 'Fasting', beforeBreakfast: 'Before breakfast', afterBreakfast: 'After breakfast',
      beforeLunch: 'Before lunch', afterLunch: 'After lunch', beforeDinner: 'Before dinner',
      afterDinner: 'After dinner', bedtime: 'Bedtime', other: 'Other time'
    },
    status: { low: 'Low', normal: 'Normal', high: 'High' },
    columns: ['Date', 'Time', 'When', 'Sugar (mg/dL)', 'Status', 'Food eaten', 'Insulin (units)', 'Medicines', 'Notes'],
    readings: 'Readings', daily: 'Daily view', summary: 'Summary', title: 'Sugar log',
    person: 'Name', period: 'Period', count: 'Number of readings', average: 'Average', lowest: 'Lowest', highest: 'Highest',
    targets: 'Target range (mg/dL)', lowBelow: 'Low: below', highBefore: 'Before meals, high: above', highAfter: 'After meals, high: from',
    attached: 'The same readings are attached as Excel and CSV files.',
    newestOnly: 'This email shows the newest readings. The attached files hold the rest too.'
  },
  mr: {
    slots: {
      fasting: 'उपाशीपोटी', beforeBreakfast: 'नाश्त्यापूर्वी', afterBreakfast: 'नाश्त्यानंतर',
      beforeLunch: 'दुपारच्या जेवणापूर्वी', afterLunch: 'दुपारच्या जेवणानंतर', beforeDinner: 'रात्रीच्या जेवणापूर्वी',
      afterDinner: 'रात्रीच्या जेवणानंतर', bedtime: 'झोपण्यापूर्वी', other: 'इतर वेळी'
    },
    status: { low: 'कमी', normal: 'सामान्य', high: 'जास्त' },
    columns: ['तारीख', 'वेळ', 'कधी', 'साखर (mg/dL)', 'स्थिती', 'काय खाल्ले', 'इन्सुलिन (युनिट)', 'औषधे', 'टीप'],
    readings: 'नोंदी', daily: 'रोजचा तक्ता', summary: 'सारांश', title: 'साखर नोंद',
    person: 'नाव', period: 'कालावधी', count: 'एकूण नोंदी', average: 'सरासरी', lowest: 'सर्वात कमी', highest: 'सर्वात जास्त',
    targets: 'योग्य मर्यादा (mg/dL)', lowBelow: 'कमी: याखाली', highBefore: 'जेवणापूर्वी जास्त: याच्या वर', highAfter: 'जेवणानंतर जास्त: यापासून',
    attached: 'याच नोंदी Excel आणि CSV फाइलमध्ये सोबत जोडल्या आहेत.',
    newestOnly: 'या ईमेलमध्ये फक्त नवीन नोंदी दिसतात. बाकीच्या नोंदीही सोबतच्या फाइलमध्ये आहेत.'
  }
};

// In the Setup tab, in English and Marathi.
const HELP = [
  ['Anyone with the family code can create a log, and signing in needs it. Delete the code above to get a new one: the old link then stops working for signing in.',
    'कुटुंब कोड असलेली कोणीही व्यक्ती नोंदवही तयार करू शकते, आणि साइन इन करण्यासाठी तो लागतो. नवीन कोड हवा असेल तर वरचा कोड पुसा. मग जुन्या लिंकने साइन इन करता येणार नाही.'],
  ['Forgotten PIN: the person presses “Forgot your PIN?” in the app, chooses a new PIN and reads you a check number. Type that number next to their name in the People tab, but only if you hear it from the person themselves. If it does not work, have them ask again and read you the new number. Typing 0 drops all requests for that name. To remove someone, delete their row there and get a new family code.',
    'पिन विसरल्यास: ती व्यक्ती ॲपमध्ये “पिन विसरलात?” दाबते, नवीन पिन निवडते आणि तुम्हाला एक तपासणी क्रमांक सांगते. तो क्रमांक People टॅबमध्ये त्यांच्या नावापुढे लिहा, पण त्या व्यक्तीने स्वतः सांगितला तरच. तो चालला नाही, तर त्यांना पुन्हा मागायला सांगा आणि नवीन क्रमांक लिहा. 0 लिहिल्यास त्या नावाच्या सर्व विनंत्या रद्द होतात. कोणाला काढायचे असेल तर तिथली त्यांची ओळ काढून टाका आणि नवीन कुटुंब कोड घ्या.'],
  ['You can read and correct readings in each person’s tab. Everyone who can open this Google Sheet can see them.',
    'प्रत्येकाच्या टॅबमध्ये तुम्ही नोंदी पाहू आणि दुरुस्त करू शकता. ही Google Sheet उघडू शकणाऱ्या प्रत्येकाला त्या दिसतात.']
];

const FILL = { low: '#D6E6FF', normal: '#D9F2DC', high: '#FFDAD6', head: '#EADDF0' };
const COLS = 10; // the nine columns above and a hidden id
const SESSION_DAYS = 60; // counted from the last use
const CODE_LENGTH = 8;
const FREE_TRIES = 5; // wrong PINs before a name is locked
const TRY_BACK_MS = 4 * 3600000; // one wrong PIN is forgotten after this long
const RESETS_WAITING = 3; // requests for a new PIN, for one name
const RESET_LASTS_MS = 24 * 3600000;
const PEOPLE_LAYOUT = '5'; // raise it when layPeople_ changes
const READINGS_PER_DAY = 50;
const READINGS = 20000; // for one person
const SENDS_PER_DAY = 10; // emails and Google Sheet copies, for one person
const FAMILY_SENDS_PER_DAY = 30;
const ADDRESSES = 3; // different ones that a person can send to within 30 days
const NEW_PEOPLE_PER_DAY = 10;
const EMAIL_ROWS = 100;
const EMAIL_BYTES = 120000; // Google refuses an email over 200 KB

const ACTIONS = {
  signup: signup_, login: login_, askReset: askReset_, finishReset: finishReset_, logout: logout_, session: session_,
  save: save_, remove: remove_, settings: settings_, changePin: changePin_,
  exportFile: exportFile_, exportGoogleSheet: exportGoogleSheet_, emailReport: emailReport_
};
// These can take seconds, so they take the lock only while they read or count.
const WITHOUT_LOCK = ['exportFile', 'exportGoogleSheet', 'emailReport'];

/* ---------- entry points ---------- */

function doGet() {
  if (!props_().getProperty('ready')) {
    locked_(function () {
      if (rememberLink_(ensureSetup_())) props_().setProperty('ready', 'yes');
    });
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Sugar log · साखर नोंद')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .addMetaTag('apple-mobile-web-app-capable', 'yes');
}

/** Google runs this when someone edits the Google Sheet by hand. */
function onEdit(e) {
  const r = e && e.range;
  if (!r || typeof r.getSheet !== 'function') return;
  const sheet = r.getSheet();
  if (sheet.getName() === 'Setup' && r.getRow() <= 3 && r.getLastRow() >= 3 && r.getLastColumn() >= 2) familyCode_(sheet);
}

function api(request) {
  try {
    const action = String((request || {}).action);
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) fail_('bad_request');
    const run = function () { return ACTIONS[action](request); };
    return { ok: true, data: WITHOUT_LOCK.indexOf(action) < 0 ? locked_(run) : run() };
  } catch (e) {
    if (e && e.appCode) return { ok: false, error: e.appCode, info: e.info };
    console.error(e && e.stack || e);
    return { ok: false, error: 'server' };
  }
}

/** One at a time. What was written is saved before the next one starts. */
function locked_(work) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('busy');
  try {
    return work();
  } finally {
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

function fail_(code, info) {
  const e = new Error(code);
  e.appCode = code;
  e.info = info === undefined ? null : info;
  throw e;
}

/* ---------- the workbook ---------- */

function props_() { return PropertiesService.getScriptProperties(); }

function ensureSetup_() {
  const p = props_();
  const id = p.getProperty('spreadsheet');
  if (id) {
    const old = SpreadsheetApp.openById(id);
    if (p.getProperty('layout') !== PEOPLE_LAYOUT) layPeople_(old); // set up with an earlier version
    return old;
  }

  const book = SpreadsheetApp.getActiveSpreadsheet();
  const first = book.getSheets()[0];
  const setup = book.getSheets().length === 1 && first.getLastRow() === 0
    ? first.setName('Setup') : book.getSheetByName('Setup') || book.insertSheet('Setup', 0);
  setup.getRange(3, 2).setNumberFormat('@'); // a code such as 23E45678 is not a number
  setup.getRange(1, 1, 9, 2).setValues([
    ['Sugar log · साखर नोंद', ''],
    ['', ''],
    ['Family code · कुटुंब कोड', newCode_()],
    ['App link · ॲपची लिंक', ''],
    ['Send this link to your family · ही लिंक कुटुंबाला पाठवा', ''],
    ['', '']
  ].concat(HELP));
  setup.getRange(5, 2).setFormula('=IF(B4="","",B4&"?code="&B3)');
  setup.getRange(1, 1).setFontSize(16).setFontWeight('bold');
  setup.getRange(3, 1, 3, 1).setFontWeight('bold');
  setup.setColumnWidth(1, 420);
  setup.setColumnWidth(2, 620);

  if (!book.getSheetByName('People')) book.insertSheet('People', 1).getRange(1, 5).setValue('id');
  layPeople_(book);

  p.setProperty('secret', Utilities.getUuid() + Utilities.getUuid());
  p.setProperty('spreadsheet', book.getId());
  return book;
}

/** Headings of the People tab and the help in Setup. The people stay as they are. */
function layPeople_(book) {
  try {
    const people = book.getSheetByName('People'), setup = book.getSheetByName('Setup');
    if (!people || people.getRange(1, 5).getValue() !== 'id') return;
    people.getRange(1, 1, 1, 5).setValues([['Name · नाव', 'Tab · टॅब', 'Joined · सुरुवात', 'PIN reset: check number · पिन रीसेट: तपासणी क्रमांक', 'id']])
      .setFontWeight('bold').setBackground(FILL.head).setWrap(true);
    const rows = people.getMaxRows() - 1;
    if (rows > 0) {
      people.getRange(2, 4, rows, 1).clearDataValidations().clearContent(); // earlier versions had other things here
      [1, 2, 4, 5].forEach(function (c) { people.getRange(2, c, rows, 1).setNumberFormat('@'); });
    }
    if (people.getMaxColumns() > 5 && /^Check number/.test(people.getRange(1, 6).getValue())) people.getRange(1, 6, rows + 1, 1).clearContent();
    people.setFrozenRows(1);
    people.setColumnWidth(1, 200);
    people.setColumnWidth(4, 240);
    people.hideColumns(5);
    if (setup) setup.getRange(7, 1, HELP.length, 2).setValues(HELP).setWrap(true).setVerticalAlignment('top');
    props_().setProperty('layout', PEOPLE_LAYOUT);
  } catch (e) {
    console.error(e && e.stack || e); // looks alone never keep anyone from signing in
  }
}

function rememberLink_(book) {
  const cell = book.getSheetByName('Setup') && book.getSheetByName('Setup').getRange(4, 2);
  if (!cell || cell.getValue()) return true;
  const url = ScriptApp.getService().getUrl();
  if (!/\/exec$/.test(url || '')) return false; // a test link, which the family cannot open
  cell.setValue(url);
  return true;
}

/** Counts up to a limit for today, for everyone together. */
function countToday_(what, limit, code) {
  const day = new Date().toISOString().slice(0, 10), old = (props_().getProperty(what) || '').split('|');
  const n = old[0] === day ? Number(old[1]) : 0;
  if (n >= limit) fail_(code);
  props_().setProperty(what, day + '|' + (n + 1));
}

function newCode_() {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid())
    .slice(0, CODE_LENGTH).map(function (b) { return letters[(b & 255) % letters.length]; }).join('');
}

/** The family code from the Setup tab. A missing or short one is replaced with a new one. */
function familyCode_(setup) {
  const cell = setup.getRange(3, 2);
  const code = cell.getDisplayValue().trim().toUpperCase();
  if (code.length >= CODE_LENGTH) return code;
  const fresh = newCode_();
  cell.setNumberFormat('@').setValue(fresh);
  return fresh;
}

function checkCode_(book, typed) {
  const setup = book.getSheetByName('Setup');
  if (!setup) fail_('sheet_changed');
  if (String(typed || '').trim().toUpperCase() !== familyCode_(setup)) fail_('bad_code');
}

/* ---------- people ---------- */

function hmac_(text) {
  // Without the charset, every Marathi letter would count as the same "?".
  return Utilities.computeHmacSha256Signature(text, props_().getProperty('secret'), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function cleanName_(name) {
  return String(name || '').slice(0, 200).normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(?![\u200c\u200d])[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '') // letters that nobody can see
    .replace(/(^|[^\u0900-\u097f])[\u200c\u200d]+/g, '$1') // these two shape Marathi letters, and mean nothing elsewhere
    .replace(/\s+/g, ' ').trim();
}

/** Two names that look the same are the same person. */
function userId_(name) { return hmac_('name:' + cleanName_(name).replace(/[\u200c\u200d]/g, '').toLowerCase()).slice(0, 24); }
function pinHash_(user, pin) { return hmac_('pin:' + user.salt + ':' + pin); }
/** Marathi digits count as digits, and spaces do not count. */
function digits_(text) { return String(text).replace(/\s/g, '').replace(/[०-९]/g, function (d) { return d.charCodeAt(0) - 0x966; }); }
/** Gives '' if it is no PIN. */
function pin_(text) {
  const p = digits_(text);
  return /^[0-9]{4,6}$/.test(p) ? p : '';
}
/** Repeats (1111, 1212), runs (1234, 4321) and years are the first that anyone tries. */
function weakPin_(p) {
  return /^(\d\d?)\1+$/.test(p) || /^(19|20)\d\d$/.test(p) || '01234567890'.indexOf(p) >= 0 || '09876543210'.indexOf(p) >= 0;
}
function checkPin_(text) {
  const p = pin_(text) || fail_('bad_pin_format');
  if (weakPin_(p)) fail_('weak_pin');
  return p;
}
function loadUser_(id) { const raw = props_().getProperty('user:' + id); return raw ? JSON.parse(raw) : null; }
function saveUser_(user) { props_().setProperty('user:' + user.id, JSON.stringify(user)); }

/**
 * The People tab says who may use the app: no row there, no access. But a tab
 * that was renamed or had columns moved says nothing about anyone, so then
 * everything stops until the owner undoes it.
 */
function peopleRow_(book, id) {
  const sheet = book.getSheetByName('People');
  const rows = sheet && sheet.getMaxColumns() >= 5 ? sheet.getRange(1, 1, Math.max(1, sheet.getLastRow()), 5).getValues() : [[]];
  const people = rows.slice(1).filter(function (row) { return row[0] !== ''; });
  if (rows[0][4] !== 'id' || (people.length && !people.some(function (row) { return row[4] !== ''; }))) fail_('sheet_changed');
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][4] === id) return { cell: sheet.getRange(i + 1, 4), typed: String(rows[i][3]).trim() };
  }
  return null;
}

function signup_(r) {
  const book = ensureSetup_();
  checkCode_(book, r.code);
  const name = cleanName_(r.name);
  // Cyrillic, Greek and Cherokee have letters that look just like English ones.
  if (!name || name.length > 40 || /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Cherokee}]/u.test(name)) fail_('bad_name');
  const pin = checkPin_(r.pin);
  const id = userId_(name);
  if (peopleRow_(book, id)) fail_('name_taken');
  countToday_('joined', NEW_PEOPLE_PER_DAY, 'too_many_people');

  const user = {
    id: id, name: name, lang: r.lang === 'mr' ? 'mr' : 'en', salt: Utilities.getUuid(),
    targets: DEFAULT_TARGETS, meds: [], fails: 0, failsAt: 0, wrong: 0, lockedUntil: 0, sessions: [], sends: null, email: ''
  };
  user.pin = pinHash_(user, pin);
  const sheet = createTab_(book, user);
  user.sheetId = sheet.getSheetId();
  const people = book.getSheetByName('People');
  if (people.getLastRow() >= people.getMaxRows()) people.insertRowsAfter(people.getMaxRows(), 20);
  people.getRange(people.getLastRow() + 1, 1, 1, 5).setValues([[sheetText_(name), sheetText_(sheet.getName()), new Date(), '', id]]);
  const token = openSession_(user);
  saveUser_(user);
  return view_(user, [], token);
}

function login_(r) {
  const book = ensureSetup_();
  checkCode_(book, r.code);
  const id = userId_(r.name);
  const user = loadUser_(id);
  const row = user && peopleRow_(book, id);
  if (!row) fail_('bad_login');

  applyReset_(book, user, row);
  const wait = user.lockedUntil - Date.now();
  if (wait > 0) fail_('locked', Math.ceil(wait / 60000));
  if (pinHash_(user, pin_(r.pin)) !== user.pin) {
    countWrongPin_(user);
    fail_('bad_login');
  }
  forgiveSome_(user);
  const token = openSession_(user);
  return view_(user, readLog_(book, user, true), token, tellWrongPins_(user));
}

/**
 * Someone who forgot their PIN chooses a new one first and gets a check number,
 * which they read to the owner. The owner types it next to their name in the
 * People tab, and only the request with that very number is let through. So
 * nobody else can slip in a PIN of their own. The number is no PIN, and works
 * once at most.
 */
function askReset_(r) {
  const book = ensureSetup_();
  checkCode_(book, r.code);
  const id = userId_(r.name), user = loadUser_(id), row = user && peopleRow_(book, id);
  if (!row) fail_('no_such_name');
  if (applyReset_(book, user, row)) {
    if (user.resetDone !== hmac_('ticket:' + r.ticket)) fail_('reset_done_first');
    user.pin = pinHash_(user, checkPin_(r.pin)); // the very page that was let through chose another PIN
    saveUser_(user);
    fail_('reset_done');
  }
  const pin = pinHash_(user, checkPin_(r.pin)), asks = user.asks || [];
  const mine = asks.filter(function (x) { return x.ticket === hmac_('ticket:' + r.ticket); })[0];
  if (mine) { // the same page chose another PIN: the number stays
    mine.pin = pin;
    saveUser_(user);
    return { number: mine.number, ticket: r.ticket };
  }
  if (asks.length >= RESETS_WAITING) fail_('reset_waiting');
  let ticket, number;
  do {
    ticket = Utilities.getUuid();
    number = String(100 + parseInt(hmac_('number:' + ticket).slice(0, 8), 16) % 900);
  } while (asks.some(function (x) { return x.number === number; }));
  user.asks = asks.concat({ ticket: hmac_('ticket:' + ticket), number: number, pin: pin, at: Date.now(), code: codeMark_(book) });
  saveUser_(user);
  return { number: number, ticket: ticket };
}

/** The person presses Continue. Nothing here counts as a wrong PIN. */
function finishReset_(r) {
  const book = ensureSetup_();
  checkCode_(book, r.code);
  const id = userId_(r.name), user = loadUser_(id), row = user && peopleRow_(book, id);
  if (!row) fail_('no_such_name');
  applyReset_(book, user, row);
  const ticket = hmac_('ticket:' + r.ticket);
  if ((user.asks || []).some(function (x) { return x.ticket === ticket; })) fail_('not_yet');
  if (user.resetDone !== ticket || pinHash_(user, pin_(r.pin)) !== user.pin) fail_('reset_lapsed');
  const token = openSession_(user);
  saveUser_(user);
  return view_(user, readLog_(book, user, true), token);
}

/**
 * Lets through the request whose number the owner typed. Anything else that is
 * typed, such as 0, drops all requests for the name. The cell is emptied either
 * way, so a number never waits for a later request.
 * Requests lapse after a day, or when the family gets a new code.
 */
function applyReset_(book, user, row) {
  const asks = user.asks || [];
  if (!asks.length && !row.typed) return false;
  const code = asks.length ? codeMark_(book) : '';
  const live = asks.filter(function (x) { return x.at > Date.now() - RESET_LASTS_MS && x.code === code; });
  const chosen = live.filter(function (x) { return x.number === digits_(row.typed); })[0];
  if (chosen) {
    user.pin = chosen.pin;
    user.sessions = []; user.fails = 0; user.lockedUntil = 0; user.wrong = 0; user.sentTo = [];
    user.resetDone = chosen.ticket;
  }
  user.asks = row.typed ? [] : live;
  if (user.asks.length !== asks.length) saveUser_(user);
  if (row.typed) row.cell.setValue('');
  return !!chosen;
}

function codeMark_(book) {
  const setup = book.getSheetByName('Setup');
  if (!setup) fail_('sheet_changed');
  return hmac_('code:' + familyCode_(setup));
}

/**
 * The fifth wrong PIN locks the name for 15 minutes, and each one after that
 * for twice as long, up to a day. Signing in does not wipe the count, or
 * someone guessing could start over each time the real person signs in.
 */
function countWrongPin_(user) {
  user.fails = failsNow_(user) + 1;
  user.failsAt = Date.now();
  user.wrong += 1;
  if (user.fails >= FREE_TRIES) {
    user.lockedUntil = Date.now() + Math.min(15 * Math.pow(2, user.fails - FREE_TRIES), 1440) * 60000;
  }
  saveUser_(user);
}
function failsNow_(user) { return Math.max(0, user.fails - Math.floor((Date.now() - user.failsAt) / TRY_BACK_MS)); }
function forgiveSome_(user) { user.fails = Math.min(failsNow_(user), FREE_TRIES - 2); user.failsAt = Date.now(); }

/** How many wrong PINs to tell the person about: one or two are mostly their own. */
function tellWrongPins_(user) {
  const n = user.wrong;
  user.wrong = 0;
  saveUser_(user);
  return n >= 3 ? n : 0;
}

function openSession_(user) {
  const secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  user.sessions = user.sessions.filter(function (s) { return s.until > Date.now(); }).slice(-4);
  user.sessions.push({ h: hmac_('session:' + secret), until: Date.now() + SESSION_DAYS * 86400000 });
  return user.id + '.' + secret;
}

function auth_(r) {
  const book = ensureSetup_();
  const parts = String(r.token || '').split('.');
  const user = parts.length === 2 ? loadUser_(parts[0]) : null;
  if (!user) fail_('signed_out');
  const row = peopleRow_(book, user.id);
  if (!row) fail_('signed_out');
  applyReset_(book, user, row); // which ends every session
  const h = hmac_('session:' + parts[1]);
  if (!user.sessions.some(function (s) { return s.h === h && s.until > Date.now(); })) fail_('signed_out');
  return { book: book, user: user, session: h };
}

function view_(user, entries, token, wrongPins) {
  const out = {
    name: user.name, lang: user.lang, targets: user.targets, meds: user.meds, email: user.email,
    entries: entries.map(publicEntry_), labels: LABELS, slots: SLOTS
  };
  if (token) out.token = token;
  if (wrongPins) out.wrongPins = wrongPins;
  return out;
}

function session_(r) {
  const a = auth_(r);
  a.user.sessions.forEach(function (s) { if (s.h === a.session) s.until = Date.now() + SESSION_DAYS * 86400000; });
  return view_(a.user, readLog_(a.book, a.user, true), null, tellWrongPins_(a.user));
}

function logout_(r) {
  const a = auth_(r);
  a.user.sessions = a.user.sessions.filter(function (s) { return s.h !== a.session; });
  saveUser_(a.user);
  return true;
}

function changePin_(r) {
  const a = auth_(r);
  if (a.user.lockedUntil > Date.now()) fail_('locked', Math.ceil((a.user.lockedUntil - Date.now()) / 60000));
  if (pinHash_(a.user, pin_(r.oldPin)) !== a.user.pin) { countWrongPin_(a.user); fail_('bad_old_pin'); }
  a.user.pin = pinHash_(a.user, checkPin_(r.newPin));
  forgiveSome_(a.user);
  a.user.sessions = a.user.sessions.filter(function (s) { return s.h === a.session; });
  saveUser_(a.user);
  return true;
}

function settings_(r) {
  const a = auth_(r), user = a.user;
  if (r.lang !== undefined) user.lang = r.lang === 'mr' ? 'mr' : 'en';
  if (r.meds !== undefined) user.meds = cleanMeds_(r.meds);
  if (r.targets !== undefined) {
    const t = r.targets || {};
    const n = { low: Number(t.low), before: Number(t.before), after: Number(t.after) };
    if (!(n.low >= 40 && n.low < n.before && n.before <= 400 && n.low < n.after && n.after <= 400)) fail_('bad_targets');
    user.targets = n;
  }
  saveUser_(user);
  const entries = readLog_(a.book, user, true);
  return view_(user, entries);
}

/* ---------- one person's tab ---------- */

function createTab_(book, user) {
  const base = user.name.replace(/[\[\]*?:\/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 60) || 'Log';
  const taken = book.getSheets().map(function (s) { return s.getName().toLowerCase(); });
  let name = base;
  for (let i = 2; taken.indexOf(name.toLowerCase()) >= 0; i++) name = base + ' ' + i;

  const sheet = book.insertSheet(name, book.getSheets().length);
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(1, 1, 1, COLS).setValues([LABELS[user.lang].columns.concat('id')])
    .setFontWeight('bold').setBackground(FILL.head).setWrap(true);
  sheet.getRange(2, 1, rows, 1).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(2, 2, rows, 1).setNumberFormat('HH:mm');
  [3, 5, 6, 8, 9, 10].forEach(function (c) { sheet.getRange(2, c, rows, 1).setNumberFormat('@'); });
  [6, 8, 9].forEach(function (c) { sheet.getRange(2, c, rows, 1).setWrap(true); });
  [100, 70, 180, 110, 90, 240, 110, 200, 240].forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  sheet.setFrozenRows(1);
  sheet.hideColumns(COLS);
  const statusCells = sheet.getRange(2, 5, rows, 1);
  const rules = [];
  ['en', 'mr'].forEach(function (lang) {
    ['low', 'normal', 'high'].forEach(function (s) {
      rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(LABELS[lang].status[s])
        .setBackground(FILL[s]).setRanges([statusCells]).build());
    });
  });
  sheet.setConditionalFormatRules(rules);
  return sheet;
}

/** Found by its id, so the owner can rename or move the tab. */
function tabOf_(book, user, canCreate) {
  const found = book.getSheets().filter(function (s) { return s.getSheetId() === user.sheetId; })[0];
  if (found || !canCreate) return found || null;
  const sheet = createTab_(book, user);
  user.sheetId = sheet.getSheetId();
  saveUser_(user);
  return sheet;
}

function statusOf_(sugar, slot, t) {
  if (sugar < t.low) return 'low';
  if (BEFORE_MEAL.indexOf(slot) >= 0) return sugar > t.before ? 'high' : 'normal';
  return sugar >= t.after ? 'high' : 'normal';
}

function slotFrom_(label) {
  const text = String(label).trim().toLowerCase();
  for (const lang in LABELS) {
    for (const key of SLOTS) if (LABELS[lang].slots[key].toLowerCase() === text) return key;
  }
  return null;
}

function isoDate_(value, shown, zone) {
  if (/^\d{4}-\d\d-\d\d$/.test(shown)) return shown;
  return value instanceof Date ? Utilities.formatDate(value, zone, 'yyyy-MM-dd') : '';
}

function isoTime_(shown) {
  const m = /^(\d{1,2}):(\d\d)(?::\d\d)?\s*([ap])?/i.exec(shown);
  if (!m) return '00:00';
  let h = Number(m[1]);
  if (m[3]) h = h % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return ('0' + h).slice(-2) + ':' + m[2];
}

/**
 * The person's readings, oldest first. Rows typed or corrected by hand in the
 * Google Sheet count too: with canFix, they get their id, status and labels.
 */
function readLog_(book, user, canFix) {
  const sheet = tabOf_(book, user, canFix);
  if (!sheet) return [];
  if (canFix) {
    const head = LABELS[user.lang].columns;
    const headCells = sheet.getRange(1, 1, 1, head.length);
    if (headCells.getDisplayValues()[0].join('|') !== head.join('|')) headCells.setValues([head]);
  }
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const range = sheet.getRange(2, 1, last - 1, COLS);
  const values = range.getValues(), shown = range.getDisplayValues();
  const zone = book.getSpreadsheetTimeZone();
  const labels = LABELS[user.lang];
  const entries = [], seen = {}, changed = {};
  const set = function (i, column, value) { // column counts from 1
    if (values[i][column - 1] === value) return;
    values[i][column - 1] = value;
    changed[column] = true;
  };
  values.forEach(function (v, i) {
    const s = shown[i];
    const sugar = Number(v[3]), date = isoDate_(v[0], s[0].trim(), zone);
    if (!date || v[3] === '' || !(sugar > 0)) return;
    const known = slotFrom_(s[2]), slot = known || 'other';
    const e = {
      row: i + 2, id: s[9], date: date, time: isoTime_(s[1].trim()), slot: slot, sugar: sugar,
      status: statusOf_(sugar, slot, user.targets), food: s[5].trim(),
      insulin: v[6] === '' || isNaN(Number(v[6])) ? null : Number(v[6]),
      meds: s[7].split(',').map(function (m) { return m.trim(); }).filter(String), notes: s[8].trim()
    };
    if (!e.id || seen[e.id]) e.id = Utilities.getUuid();
    seen[e.id] = true;
    set(i, 10, e.id);
    set(i, 5, labels.status[e.status]);
    if (known || !s[2].trim()) set(i, 3, labels.slots[slot]); // someone's own words stay
    entries.push(e);
  });
  if (canFix) {
    Object.keys(changed).forEach(function (column) {
      sheet.getRange(2, Number(column), values.length, 1).setValues(values.map(function (v) {
        const x = v[column - 1];
        return [typeof x === 'string' ? sheetText_(x) : x];
      }));
    });
  }
  return entries.sort(byTime_);
}

function byTime_(a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : (a.date + a.time) > (b.date + b.time) ? 1 : 0; }

function publicEntry_(e) {
  return {
    id: e.id, date: e.date, time: e.time, slot: e.slot, sugar: e.sugar, status: e.status,
    food: e.food, insulin: e.insulin, meds: e.meds, notes: e.notes
  };
}

function cleanText_(text, max) {
  return String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMeds_(list) {
  const out = [];
  (Array.isArray(list) ? list.slice(0, 40) : []).forEach(function (m) {
    const text = cleanText_(String(m).replace(/,/g, ' '), 60);
    if (text && out.indexOf(text) < 0) out.push(text);
  });
  return out.slice(0, 20);
}

/** Text that a spreadsheet would run as a formula stays text: a space in a sheet, an apostrophe in a CSV file. */
function sheetText_(text) { return /^[=+\-@']/.test(text) ? ' ' + text : text; }
function csvText_(text) { return /^[=+\-@]/.test(text) ? "'" + text : text; }

function isDate_(text) {
  if (!/^\d{4}-\d\d-\d\d$/.test(String(text))) return false;
  const d = new Date(text + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

function save_(r) {
  const a = auth_(r), user = a.user, x = r.entry || {};
  const latest = new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10); // today, in any time zone
  if (!isDate_(x.date) || x.date < '2000-01-01' || x.date > latest) fail_('bad_date');
  if (typeof x.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) fail_('bad_date');
  if (SLOTS.indexOf(x.slot) < 0) fail_('bad_request');
  const sugar = Number(x.sugar);
  if (!(sugar >= 20 && sugar <= 999) || sugar !== Math.round(sugar)) fail_('bad_sugar');
  const noInsulin = x.insulin === null || x.insulin === undefined || x.insulin === '';
  const insulin = noInsulin ? null : Number(x.insulin);
  if (!noInsulin && !(insulin >= 0 && insulin <= 300)) fail_('bad_insulin');
  if (!/^[\w-]{8,64}$/.test(String(x.id))) fail_('bad_request');

  const entry = {
    id: String(x.id), date: x.date, time: x.time, slot: x.slot, sugar: sugar,
    status: statusOf_(sugar, x.slot, user.targets), food: cleanText_(x.food, 300),
    insulin: insulin, meds: cleanMeds_(x.meds), notes: cleanText_(x.notes, 300)
  };
  const sheet = tabOf_(a.book, user, true);
  const log = readLog_(a.book, user, true);
  // The page sends the same id when it tries again, so a reading is never saved twice.
  const old = log.filter(function (e) { return e.id === entry.id; })[0];
  if (!old && (log.length >= READINGS || log.filter(function (e) { return e.date === entry.date; }).length >= READINGS_PER_DAY)) {
    fail_('too_many_readings');
  }
  const row = old ? old.row : sheet.getLastRow() + 1;
  if (row >= sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 500);
  const labels = LABELS[user.lang];
  sheet.getRange(row, 1, 1, COLS).setValues([[
    entry.date, entry.time, labels.slots[entry.slot], entry.sugar, labels.status[entry.status],
    sheetText_(entry.food), entry.insulin === null ? '' : entry.insulin,
    sheetText_(entry.meds.join(', ')), sheetText_(entry.notes), entry.id
  ]]);
  const newest = log.length ? log[log.length - 1] : null;
  if (old || (newest && byTime_(entry, newest) < 0)) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, COLS)
      .sort([{ column: 1, ascending: true }, { column: 2, ascending: true }]);
  }
  return entry;
}

function remove_(r) {
  const a = auth_(r);
  const e = readLog_(a.book, a.user, true).filter(function (x) { return x.id === r.id; })[0];
  if (e) tabOf_(a.book, a.user, true).deleteRow(e.row);
  return true;
}

/* ---------- reports ---------- */

function report_(r) {
  if ((r.from && !isDate_(r.from)) || (r.to && !isDate_(r.to))) fail_('bad_date');
  const a = locked_(function () {
    const x = auth_(r);
    x.entries = readLog_(x.book, x.user, true);
    return x;
  });
  const entries = a.entries.filter(function (e) {
    return (!r.from || e.date >= r.from) && (!r.to || e.date <= r.to);
  });
  if (!entries.length) fail_('nothing_to_export');
  const from = r.from || entries[0].date, to = r.to || entries[entries.length - 1].date;
  const plainName = a.user.name.replace(/[\\\/:*?"<>|.]/g, ' ').replace(/\s+/g, '-');
  return {
    user: a.user, entries: entries, from: from, to: to, labels: LABELS[a.user.lang],
    tables: tables_(a.user, entries, from, to),
    fileName: 'sugar-log-' + plainName + '-' + from + '-to-' + to
  };
}

/** Each cell is [kind, value, fill]. Kinds: head, text, num, date, time. */
function tables_(user, entries, from, to) {
  const L = LABELS[user.lang];
  const head = function (t) { return ['head', t]; };
  const readings = [L.columns.map(head)].concat(entries.map(function (e) {
    return [
      ['date', e.date], ['time', e.time], ['text', L.slots[e.slot]], ['num', e.sugar],
      ['text', L.status[e.status], e.status], ['text', e.food],
      e.insulin === null ? ['text', ''] : ['num', e.insulin], ['text', e.meds.join(', ')], ['text', e.notes]
    ];
  }));

  const days = {};
  entries.forEach(function (e) { (days[e.date] = days[e.date] || []).push(e); });
  const daily = [[L.columns[0]].concat(SLOTS.map(function (s) { return L.slots[s]; }), [L.average, L.lowest, L.highest]).map(head)];
  Object.keys(days).sort().forEach(function (d) {
    const n = stats_(days[d]);
    daily.push([['date', d]].concat(SLOTS.map(function (s) {
      const v = days[d].filter(function (e) { return e.slot === s; }).map(function (e) { return e.sugar; });
      return v.length === 1 ? ['num', v[0]] : ['text', v.join(' · ')];
    }), [['num', n.average], ['num', n.lowest], ['num', n.highest]]));
  });

  const n = stats_(entries);
  const summary = [
    [head(L.title), head('')],
    [['text', L.person], ['text', user.name]],
    [['text', L.period], ['text', from + ' – ' + to]],
    [['text', L.count], ['num', n.count]],
    [['text', L.average + ' (mg/dL)'], ['num', n.average]],
    [['text', L.lowest + ' (mg/dL)'], ['num', n.lowest]],
    [['text', L.highest + ' (mg/dL)'], ['num', n.highest]],
    [['text', L.status.low, 'low'], ['num', n.low]],
    [['text', L.status.normal, 'normal'], ['num', n.normal]],
    [['text', L.status.high, 'high'], ['num', n.high]],
    [head(L.targets), head('')],
    [['text', L.lowBelow], ['num', user.targets.low]],
    [['text', L.highBefore], ['num', user.targets.before]],
    [['text', L.highAfter], ['num', user.targets.after]]
  ];
  return [
    { name: L.readings, rows: readings, widths: [12, 8, 22, 14, 11, 34, 15, 28, 34] },
    { name: L.daily, rows: daily, widths: [12, 13, 13, 13, 13, 13, 13, 13, 13, 13, 11, 11, 11] },
    { name: L.summary, rows: summary, widths: [34, 28] }
  ];
}

function stats_(entries) {
  const v = entries.map(function (e) { return e.sugar; });
  const count = function (s) { return entries.filter(function (e) { return e.status === s; }).length; };
  return {
    count: v.length, average: Math.round(v.reduce(function (a, b) { return a + b; }, 0) / v.length),
    lowest: Math.min.apply(null, v), highest: Math.max.apply(null, v),
    low: count('low'), normal: count('normal'), high: count('high')
  };
}

function fileOf_(report, format) {
  if (format === 'csv') {
    return { name: report.fileName + '.csv', mime: 'text/csv', bytes: utf8_(csv_(report.tables[0].rows)) };
  }
  if (format !== 'xlsx') fail_('bad_request');
  return {
    name: report.fileName + '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: xlsx_(report.tables)
  };
}

function exportFile_(r) {
  const f = fileOf_(report_(r), r.format);
  return { name: f.name, mime: f.mime, base64: Utilities.base64Encode(f.bytes) };
}

/** Counts emails and new Google Sheets, so nobody can flood the owner's account. */
function countSend_(user, email) {
  if (!/^[^\s\u0000-\u001f@<>,;"]+@[^\s\u0000-\u001f@<>,;"]+\.[^\s\u0000-\u001f@<>,;".]+$/.test(String(email || '')) || email.length > 200) fail_('bad_email');
  locked_(function () {
    const fresh = loadUser_(user.id), day = new Date().toISOString().slice(0, 10);
    const n = fresh.sends && fresh.sends.day === day ? fresh.sends.n : 0;
    if (n >= SENDS_PER_DAY) fail_('too_many_sends');
    const known = (fresh.sentTo || []).filter(function (x) { return x.at > Date.now() - 30 * 86400000 && x.to !== email.toLowerCase(); });
    if (known.length >= ADDRESSES) fail_('too_many_addresses');
    countToday_('sent', FAMILY_SENDS_PER_DAY, 'too_many_sends');
    fresh.sends = { day: day, n: n + 1 };
    saveUser_(fresh);
  });
}

/** An address counts once something was really sent to it, so a mistyped one that Google refuses does not. */
function rememberAddress_(user, email) {
  locked_(function () {
    const fresh = loadUser_(user.id);
    fresh.sentTo = (fresh.sentTo || []).filter(function (x) { return x.at > Date.now() - 30 * 86400000 && x.to !== email.toLowerCase(); })
      .concat({ to: email.toLowerCase(), at: Date.now() }).slice(-ADDRESSES);
    fresh.email = email;
    saveUser_(fresh);
  });
}

function emailReport_(r) {
  const report = report_(r), L = report.labels;
  const email = String(r.email || '').trim();
  countSend_(report.user, email);
  if (MailApp.getRemainingDailyQuota() < 1) fail_('too_many_sends');
  const n = stats_(report.entries);
  const html = function (row, tag) {
    return '<tr>' + row.map(function (c) { return '<' + tag + ' align="left" valign="top">' + esc_(c[1]) + '</' + tag + '>'; }).join('') + '</tr>';
  };
  const all = report.tables[0].rows, shown = [];
  let size = 0;
  for (let i = all.length - 1; i > 0 && shown.length < EMAIL_ROWS; i--) { // from the newest back
    const row = html(all[i], 'td');
    size += utf8_(row).length;
    if (size > EMAIL_BYTES) break;
    shown.unshift(row);
  }
  const note = shown.length < all.length - 1 ? L.newestOnly : L.attached;
  const line = L.count + ': ' + n.count + ' · ' + L.average + ': ' + n.average + ' · ' + L.lowest + ': ' + n.lowest +
    ' · ' + L.highest + ': ' + n.highest + ' (mg/dL)';
  const title = L.title + ': ' + report.user.name + ', ' + report.from + ' – ' + report.to;
  MailApp.sendEmail({
    to: email, name: L.title,
    subject: L.title + ': ' + report.from + ' – ' + report.to, // no words of anyone's own
    body: title + '\n' + line + '\n\n' + L.attached,
    htmlBody: '<h2>' + esc_(title) + '</h2><p>' + esc_(line) + '</p><p>' + esc_(note) +
      '</p><table border="1" cellpadding="6" style="border-collapse:collapse;font-size:14px">' + html(all[0], 'th') + shown.join('') + '</table>',
    attachments: ['xlsx', 'csv'].map(function (format) {
      const f = fileOf_(report, format);
      return Utilities.newBlob(f.bytes, f.mime, f.name);
    })
  });
  rememberAddress_(report.user, email);
  return { email: email };
}

/** A copy in a Google Sheet of its own. This address can open and copy it, but not share it on. */
function exportGoogleSheet_(r) {
  const report = report_(r);
  const email = String(r.email || '').trim();
  countSend_(report.user, email);
  // Shared first and filled after, so a copy that Google will not share stays
  // blank. It is never used again: someone else might be able to open it.
  const book = SpreadsheetApp.create('Sugar log (blank copy)');
  try {
    book.addViewer(email);
  } catch (e) {
    fail_('bad_google_email');
  }
  rememberAddress_(report.user, email);
  book.rename(report.labels.title + ' - ' + report.from + ' - ' + report.to);
  const formats = { head: '@', text: '@', num: 'General', date: 'yyyy-mm-dd', time: 'HH:mm' };
  report.tables.forEach(function (t, i) {
    const sheet = i ? book.insertSheet(t.name, i) : book.getSheets()[0].setName(t.name);
    const grid = function (f) { return t.rows.map(function (row) { return row.map(f); }); };
    sheet.getRange(1, 1, t.rows.length, t.rows[0].length)
      .setNumberFormats(grid(function (c) { return formats[c[0]]; }))
      .setValues(grid(function (c) { return typeof c[1] === 'string' ? sheetText_(c[1]) : c[1]; }))
      .setBackgrounds(grid(function (c) { return c[0] === 'head' ? FILL.head : c[2] ? FILL[c[2]] : null; }))
      .setFontWeights(grid(function (c) { return c[0] === 'head' ? 'bold' : 'normal'; }))
      .setWrap(true).setVerticalAlignment('top');
    t.widths.forEach(function (w, c) { sheet.setColumnWidth(c + 1, w * 8); });
    sheet.setFrozenRows(1);
  });
  return { url: book.getUrl(), email: email };
}

/* ---------- file formats ---------- */

function esc_(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

/** Starts with a byte order mark, so that Excel shows Marathi correctly. */
function csv_(rows) {
  return '\ufeff' + rows.map(function (row) {
    return row.map(function (c) {
      const text = typeof c[1] === 'string' ? csvText_(c[1]) : String(c[1]);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(',');
  }).join('\r\n') + '\r\n';
}

function utf8_(text) {
  const out = [];
  for (const ch of text) {
    let c = ch.codePointAt(0);
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
    else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
  }
  return out.map(signed_);
}

/** Apps Script wants bytes from -128 to 127. */
function signed_(b) { b &= 255; return b > 127 ? b - 256 : b; }

function columnName_(i) { return i < 26 ? String.fromCharCode(65 + i) : columnName_(Math.floor(i / 26) - 1) + columnName_(i % 26); }

function xlsx_(tables) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG = 'http://schemas.openxmlformats.org/package/2006/';
  const style = { text: 0, head: 1, date: 2, time: 3, num: 4, low: 5, normal: 6, high: 7 };
  const files = [];

  files.push(['[Content_Types].xml', X + '<Types xmlns="' + PKG + 'content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    tables.map(function (t, i) {
      return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    }).join('') + '</Types>']);
  files.push(['_rels/.rels', X + '<Relationships xmlns="' + PKG + 'relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>']);
  files.push(['xl/workbook.xml', X + '<workbook xmlns="' + MAIN + '" xmlns:r="' + REL + '"><bookViews><workbookView/></bookViews><sheets>' +
    tables.map(function (t, i) { return '<sheet name="' + esc_(t.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') +
    '</sheets></workbook>']);
  files.push(['xl/_rels/workbook.xml.rels', X + '<Relationships xmlns="' + PKG + 'relationships">' +
    tables.map(function (t, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
    '<Relationship Id="rId' + (tables.length + 1) + '" Type="' + REL + '/styles" Target="styles.xml"/></Relationships>']);

  const fill = function (hex) { return '<fill><patternFill patternType="solid"><fgColor rgb="FF' + hex.slice(1) + '"/><bgColor indexed="64"/></patternFill></fill>'; };
  const xf = function (num, font, fillId) {
    return '<xf numFmtId="' + num + '" fontId="' + font + '" fillId="' + fillId + '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>';
  };
  files.push(['xl/styles.xml', X + '<styleSheet xmlns="' + MAIN + '">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/><numFmt numFmtId="165" formatCode="hh:mm"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    fill(FILL.head) + fill(FILL.low) + fill(FILL.normal) + fill(FILL.high) + '</fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="8">' + xf(0, 0, 0) + xf(0, 1, 2) + xf(164, 0, 0) + xf(165, 0, 0) + xf(0, 0, 0) + xf(0, 0, 3) + xf(0, 0, 4) + xf(0, 0, 5) + '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']);

  tables.forEach(function (t, i) {
    const rows = t.rows.map(function (row, r) {
      return '<row r="' + (r + 1) + '">' + row.map(function (c, k) {
        const kind = c[0], at = ' r="' + columnName_(k) + (r + 1) + '" s="' + style[c[2] || kind] + '"';
        if (c[1] === '') return kind === 'head' ? '<c' + at + '/>' : '';
        if (kind === 'num') return '<c' + at + '><v>' + c[1] + '</v></c>';
        if (kind === 'date') return '<c' + at + '><v>' + (Date.parse(c[1] + 'T00:00:00Z') / 86400000 + 25569) + '</v></c>';
        if (kind === 'time') return '<c' + at + '><v>' + ((Number(c[1].slice(0, 2)) * 60 + Number(c[1].slice(3))) / 1440) + '</v></c>';
        return '<c' + at + ' t="inlineStr"><is><t xml:space="preserve">' + esc_(c[1]) + '</t></is></c>';
      }).join('') + '</row>';
    }).join('');
    files.push(['xl/worksheets/sheet' + (i + 1) + '.xml', X + '<worksheet xmlns="' + MAIN + '">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<sheetViews><sheetView workbookViewId="0"' + (i ? '' : ' tabSelected="1"') + '><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + t.widths.map(function (w, k) { return '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>' +
      '<sheetData>' + rows + '</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>']);
  });
  return zip_(files);
}

/** A plain zip file with no compression: all that an .xlsx needs. */
function zip_(files) {
  const table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
    table.push(c >>> 0);
  }
  const out = [], central = [];
  const le = function (to, value, size) { for (let i = 0; i < size; i++) to.push(signed_(value >>> 8 * i)); };
  const add = function (to, bytes) { for (let i = 0; i < bytes.length; i++) to.push(bytes[i]); };
  files.forEach(function (f) {
    const name = utf8_(f[0]), data = utf8_(f[1]), at = out.length;
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 255] ^ crc >>> 8;
    crc = (crc ^ 0xffffffff) >>> 0;
    const shared = [];
    le(shared, 20, 2); le(shared, 0x0800, 2); le(shared, 0, 2); // version, UTF-8 names, stored
    le(shared, 0, 2); le(shared, 0x5a21, 2); // time and date: 1 January 2025
    le(shared, crc, 4); le(shared, data.length, 4); le(shared, data.length, 4); le(shared, name.length, 2); le(shared, 0, 2);
    le(out, 0x04034b50, 4); add(out, shared); add(out, name); add(out, data);
    le(central, 0x02014b50, 4); le(central, 20, 2); add(central, shared);
    le(central, 0, 2); le(central, 0, 2); le(central, 0, 2); le(central, 0, 4); le(central, at, 4); add(central, name);
  });
  const start = out.length;
  add(out, central);
  le(out, 0x06054b50, 4); le(out, 0, 2); le(out, 0, 2); le(out, files.length, 2); le(out, files.length, 2);
  le(out, central.length, 4); le(out, start, 4); le(out, 0, 2);
  return out;
}
