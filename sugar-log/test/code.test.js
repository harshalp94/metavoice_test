const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { makeWorld } = require('../dev/fake-google');

const day = new Date().toISOString().slice(0, 10);
let n = 0;
const entry = (x) => ({ id: 'entry-' + String(++n).padStart(6, '0'), date: day, time: '08:00', slot: 'fasting', sugar: 100, food: '', insulin: null, meds: [], notes: '', ...x });
function start(lang = 'en', name = 'Asha') {
  const w = makeWorld(); w.doGet();
  const r = w.api({ action: 'signup', name, pin: '4826', code: w.code(), lang });
  assert.equal(r.ok, true, JSON.stringify(r) + (w.lastError || ''));
  return { w, token: r.data.token, act: (action, x) => w.api({ action, token: r.data.token, ...x }), tab: () => w.main.sheets.find((s) => s.name === name) };
}

test('first opening prepares the Google Sheet once and stores the link', () => {
  const w = makeWorld(); w.doGet(); const code = w.code(); w.doGet();
  assert.match(code, /^[A-Z2-9]{8}$/); assert.equal(w.code(), code);
  assert.deepEqual(w.main.sheets.map((s) => s.name), ['Setup', 'People']);
  assert.equal(w.main.sheets[0].getRange(4, 2).getValue(), w.url);
});

test('sign-up needs the family code, a name nobody has, and a PIN', () => {
  const { w } = start();
  const up = (x) => w.api({ action: 'signup', name: 'Ravi', pin: '4826', code: w.code(), ...x }).error;
  assert.equal(up({ code: 'WRONG' }), 'bad_code'); assert.equal(up({ code: '' }), 'bad_code');
  assert.equal(up({ pin: '12' }), 'bad_pin_format'); assert.equal(up({ name: ' ' }), 'bad_name');
  assert.equal(up({ name: '  asha ' }), 'name_taken'); assert.equal(up({}), undefined);
});

test('every person has a tab of their own and sees only their own readings', () => {
  const { w, act } = start();
  const b = w.api({ action: 'signup', name: 'Ravi', pin: '7391', code: w.code() }).data;
  act('save', { entry: entry({ sugar: 111 }) });
  w.api({ action: 'save', token: b.token, entry: entry({ sugar: 222 }) });
  assert.deepEqual(act('session').data.entries.map((e) => e.sugar), [111]);
  assert.deepEqual(w.api({ action: 'session', token: b.token }).data.entries.map((e) => e.sugar), [222]);
  assert.deepEqual(w.main.sheets.map((s) => s.name), ['Setup', 'People', 'Asha', 'Ravi']);
  assert.equal(w.api({ action: 'remove', token: b.token, id: act('session').data.entries[0].id }).ok, true);
  assert.equal(act('session').data.entries.length, 1, 'nobody can delete the reading of someone else');
});

test('Marathi names of the same length are different people', () => {
  const { w } = start('mr', 'आशा');
  assert.equal(w.api({ action: 'signup', name: 'उषा', pin: '7391', code: w.code() }).ok, true);
  assert.equal(w.api({ action: 'login', name: 'उषा', pin: '4826', code: w.code() }).error, 'bad_login');
  assert.equal(w.api({ action: 'login', name: 'उषा', pin: '7391', code: w.code() }).data.name, 'उषा');
});

test('a day takes any number of readings, also two in the same slot, in time order', () => {
  const { act, tab } = start();
  for (const [time, sugar] of [['15:00', 128], ['11:30', 165], ['12:10', 150]]) act('save', { entry: entry({ time, sugar, slot: 'beforeLunch' }) });
  assert.deepEqual(act('session').data.entries.map((e) => e.time), ['11:30', '12:10', '15:00']);
  assert.deepEqual(tab().rows().slice(1).map((r) => r[1]), ['11:30', '12:10', '15:00']);
});

test('sending the same reading twice saves it once, and editing changes it', () => {
  const { act } = start(); const e = entry({});
  act('save', { entry: e }); act('save', { entry: e }); act('save', { entry: { ...e, sugar: 64, food: 'Poha', insulin: 6.5, meds: ['Metformin 500', 'Glimepiride 1'] } });
  const all = act('session').data.entries;
  assert.equal(all.length, 1); assert.equal(all[0].status, 'low'); assert.equal(all[0].insulin, 6.5);
  assert.deepEqual(all[0].meds, ['Metformin 500', 'Glimepiride 1']);
  act('remove', { id: e.id }); assert.equal(act('session').data.entries.length, 0);
});

test('Low, Normal and High follow the meal and the person’s own limits', () => {
  const { act } = start();
  const s = (sugar, slot) => act('save', { entry: entry({ sugar, slot }) }).data.status;
  assert.equal(s(69, 'fasting'), 'low'); assert.equal(s(70, 'fasting'), 'normal'); assert.equal(s(130, 'beforeDinner'), 'normal');
  assert.equal(s(131, 'beforeDinner'), 'high'); assert.equal(s(179, 'afterLunch'), 'normal'); assert.equal(s(180, 'afterLunch'), 'high');
  const v = act('settings', { targets: { low: 80, before: 120, after: 160 } }).data;
  assert.deepEqual(v.entries.map((e) => e.status), ['low', 'low', 'high', 'high', 'high', 'high']);
  assert.equal(act('settings', { targets: { low: 200, before: 120, after: 160 } }).error, 'bad_targets');
});

test('wrong values are refused and nothing is written', () => {
  const { act, tab } = start();
  const err = (x) => act('save', { entry: entry(x) }).error;
  assert.equal(err({ sugar: 5.6 }), 'bad_sugar'); assert.equal(err({ sugar: 1000 }), 'bad_sugar'); assert.equal(err({ sugar: 'x' }), 'bad_sugar');
  assert.equal(err({ date: '2026-02-30' }), 'bad_date'); assert.equal(err({ date: '2999-01-01' }), 'bad_date'); assert.equal(err({ time: '25:00' }), 'bad_date');
  assert.equal(err({ insulin: -1 }), 'bad_insulin'); assert.equal(err({ slot: 'x' }), 'bad_request');
  assert.equal(tab().rows().length, 1);
});

test('Marathi: headings, times and status, and switching language relabels the tab', () => {
  const { act, tab } = start('mr', 'आशा');
  act('save', { entry: entry({ sugar: 200, food: 'पोहे' }) });
  assert.equal(tab().rows()[0][0], 'तारीख'); assert.equal(tab().rows()[1][2], 'उपाशीपोटी'); assert.equal(tab().rows()[1][4], 'जास्त');
  const e = act('settings', { lang: 'en' }).data.entries[0];
  assert.equal(e.slot, 'fasting'); assert.equal(e.food, 'पोहे');
  assert.equal(tab().rows()[0][0], 'Date'); assert.equal(tab().rows()[1][2], 'Fasting'); assert.equal(tab().rows()[1][4], 'High');
});

test('rows typed by hand in the Google Sheet show up, and own words stay', () => {
  const { act, tab } = start();
  tab().getRange(2, 1, 1, 4).setValues([['2026-01-05', '07:05', 'evening walk', 190]]);
  tab().getRange(4, 4, 1, 1).setValue('note');
  const all = act('session').data.entries;
  assert.equal(all.length, 1); assert.equal(all[0].slot, 'other'); assert.equal(all[0].status, 'high');
  assert.equal(tab().rows()[1][2], 'evening walk'); assert.equal(tab().rows()[1][4], 'High'); assert.ok(tab().rows()[1][9]);
  assert.equal(act('session').data.entries[0].id, all[0].id);
});

test('typed text never becomes a formula, in the sheet or in a CSV', () => {
  const { act, tab } = start();
  act('save', { entry: entry({ food: '=IMPORTXML("http://x")', notes: '+1 roti', meds: ['=A1'] }) });
  const e = act('session').data.entries[0];
  assert.equal(e.food, '=IMPORTXML("http://x")'); assert.equal(e.notes, '+1 roti'); assert.deepEqual(e.meds, ['=A1']); assert.ok(!Object.values(tab().cells).some((c) => c.formula));
  act('session'); assert.ok(!Object.values(tab().cells).some((c) => c.formula));
  const csv = Buffer.from(act('exportFile', { format: 'csv' }).data.base64, 'base64').toString('utf8');
  assert.match(csv, /"'=IMPORTXML\(""http/);
});

test('five wrong PINs lock the name, and Reset PIN unlocks it', () => {
  const { w } = start(); const login = (pin) => w.api({ action: 'login', name: 'asha', pin, code: w.code() });
  assert.equal(login('4826').ok, true); assert.equal(w.api({ action: 'login', name: 'nobody', pin: '4826', code: w.code() }).error, 'bad_login');
  for (let i = 0; i < 5; i++) assert.equal(login('0000').error, 'bad_login');
  assert.equal(login('4826').error, 'locked'); w.shiftClock(16 * 60000); assert.equal(login('4826').ok, true);
  for (let i = 0; i < 9; i++) login('0000');
  assert.equal(login('4826').error, 'locked');
  w.typeNumber(w.api({ action: 'askReset', name: 'Asha', pin: '0456', code: w.code() }).data.number); assert.equal(login('0456').ok, true);
});

test('signing out, changing the PIN and being removed all end access', () => {
  const { w, act, token } = start();
  const other = w.api({ action: 'login', name: 'Asha', pin: '4826', code: w.code() }).data.token;
  assert.equal(act('changePin', { oldPin: '1111', newPin: '5683' }).error, 'bad_old_pin');
  assert.equal(act('changePin', { oldPin: '4826', newPin: '5683' }).ok, true);
  assert.equal(w.api({ action: 'session', token: other }).error, 'signed_out'); assert.equal(act('session').ok, true);
  assert.equal(w.api({ action: 'session', token: token.replace(/.$/, 'x') }).error, 'signed_out');
  w.main.getSheetByName('People').deleteRow(2); assert.equal(act('session').error, 'signed_out');
  assert.equal(w.api({ action: 'constructor' }).error, 'bad_request'); assert.equal(w.api({ action: 'session' }).error, 'signed_out');
});

for (const lang of ['en', 'mr']) {
  test('Excel file opens and holds the readings: ' + lang, () => {
    const { act } = start(lang, lang === 'mr' ? 'आशा' : 'Asha');
    act('save', { entry: entry({ time: '11:30', sugar: 165, slot: 'beforeLunch', food: 'पोहे & <चहा> 🍵', insulin: 4.5, meds: ['Metformin 500'] }) });
    act('save', { entry: entry({ time: '15:00', sugar: 128, slot: 'beforeLunch' }) });
    act('save', { entry: entry({ date: '2026-01-02', time: '07:10', sugar: 62 }) });
    const f = act('exportFile', { format: 'xlsx', from: '2026-01-01', to: day }).data;
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sugar-')), 'a.xlsx');
    fs.writeFileSync(file, Buffer.from(f.base64, 'base64'));
    const out = JSON.parse(execFileSync('python3', ['-c', `
import sys,json,zipfile,openpyxl
assert zipfile.ZipFile(sys.argv[1]).testzip() is None
b=openpyxl.load_workbook(sys.argv[1])
print(json.dumps({s.title:[[str(c) if c is not None else None for c in r] for r in s.iter_rows(values_only=True)] for s in b}))`, file], { encoding: 'utf8' }));
    const [r, d, s] = Object.values(out);
    assert.equal(r.length, 4); assert.equal(r[1][0], '2026-01-02 00:00:00'); assert.equal(r[1][1], '07:10:00'); assert.equal(r[1][3], '62');
    assert.equal(r[2][5], 'पोहे & <चहा> 🍵'); assert.equal(r[2][6], '4.5');
    assert.equal(d.length, 3); assert.equal(d[2][4], '165 · 128'); assert.equal(s[3][1], '3');
    assert.equal(r[0][0], lang === 'mr' ? 'तारीख' : 'Date');
  });
}

test('CSV, email and Google Sheet copies', () => {
  const { w, act } = start('mr', 'आशा');
  assert.equal(act('exportFile', { format: 'csv' }).error, 'nothing_to_export');
  act('save', { entry: entry({ food: 'भात, वरण' }) }); act('save', { entry: entry({ date: '2026-01-02' }) });
  const csv = Buffer.from(act('exportFile', { format: 'csv', from: '2026-01-03' }).data.base64, 'base64').toString('utf8');
  assert.ok(csv.startsWith('\ufeffतारीख')); assert.match(csv, /"भात, वरण"/); assert.equal(csv.trim().split('\r\n').length, 2);
  assert.equal(act('emailReport', { email: 'not an address' }).error, 'bad_email');
  assert.equal(act('emailReport', { email: 'a@example.com,b@example.com' }).error, 'bad_email');
  assert.equal(act('emailReport', { email: 'a@example.com' }).ok, true);
  assert.deepEqual(w.mails[0].attachments.map((a) => a.name.split('.').pop()), ['xlsx', 'csv']);
  const g = act('exportGoogleSheet', { email: 'a@example.com' });
  assert.equal(g.ok, true, w.lastError); const copy = w.books[1];
  assert.deepEqual(copy.viewers, ['a@example.com']); assert.deepEqual(copy.sheets.map((s) => s.name), ['नोंदी', 'रोजचा तक्ता', 'सारांश']);
  assert.equal(copy.sheets[0].getRange(3, 6).getValue(), 'भात, वरण');
  w.failShare = true; assert.equal(act('exportGoogleSheet', { email: 'b@example.com' }).error, 'bad_google_email');
  for (let i = 0; i < 7; i++) act('emailReport', { email: 'a@example.com' });
  assert.equal(act('emailReport', { email: 'a@example.com' }).error, 'too_many_sends');
});

test('a long log still fits in an email, newest readings first to be kept', () => {
  const { w, act } = start('mr', 'आशा');
  for (let i = 0; i < 400; i++) assert.equal(act('save', { entry: entry({ date: new Date(Date.parse(day) - (400 - i) * 86400000).toISOString().slice(0, 10), sugar: 100 + i, food: 'पोळी भाजी वरण भात '.repeat(i % 3 * 8) }) }).ok, true);
  const r = act('emailReport', { email: 'a@example.com' });
  assert.equal(r.ok, true, w.lastError);
  assert.match(w.mails[0].htmlBody, />499</); assert.doesNotMatch(w.mails[0].htmlBody, />100</); assert.match(w.mails[0].htmlBody, /बाकीच्या/);
  assert.match(w.mails[0].attachments[1].data.toString('utf8'), /,100,/, 'the files hold every reading');
});

test('forgotten PIN: the person chooses a new one, the owner types the check number, and it works once', () => {
  const { w, act } = start(), call = (action, pin, x) => w.api({ action, name: 'Asha', pin, code: w.code(), ...x }), cell = () => w.main.getSheetByName('People').getRange(2, 4).getValue();
  act('save', { entry: entry({}) });
  assert.equal(call('askReset', '1234').error, 'weak_pin'); assert.equal(call('askReset', '7391', { name: 'Nobody' }).error, 'no_such_name');
  const asked = call('askReset', '७३९१').data; assert.match(asked.number, /^[1-9]\d\d$/); assert.equal(cell(), '', 'the Sheet does not give the number away');
  for (let i = 0; i < 9; i++) assert.equal(call('finishReset', '7391', asked).error, 'not_yet');
  assert.equal(call('login', '7391').error, 'bad_login', 'the new PIN does not work yet'); assert.equal(call('login', '4826').ok, true, 'and the old one still does');
  w.typeNumber(asked.number.replace(/./g, (d) => '०१२३४५६७८९'[d])); assert.equal(act('session').error, 'signed_out', 'a lost phone is out at once'); assert.equal(cell(), '');
  const r = call('finishReset', '7391', asked); assert.equal(r.ok, true); assert.equal(r.data.entries.length, 1);
  assert.equal(call('login', '4826').error, 'bad_login'); assert.equal(call('login', '7391').ok, true);
  w.typeNumber(asked.number); assert.equal(call('login', '7391').ok, true); assert.equal(cell(), '');
});

test('asking again after the number was typed says that the PIN is ready', () => {
  const { w } = start(), call = (action, pin, x) => w.api({ action, name: 'Asha', pin, code: w.code(), ...x });
  w.typeNumber(call('askReset', '7391').data.number); assert.equal(call('askReset', '6183').error, 'reset_done_first'); assert.equal(call('login', '7391').ok, true);
  const again = call('askReset', '5683').data; w.typeNumber(again.number); // now from the same page, with another PIN
  assert.equal(call('askReset', '6183', again).error, 'reset_done'); assert.equal(call('login', '6183').ok, true); assert.equal(call('login', '5683').error, 'bad_login');
});

test('a Sheet from an earlier version is updated, and loses any PIN typed there', () => {
  for (const [head, value, trim] of [['New PIN', '5683'], ['Reset PIN', false], ['New PIN', '5683', true]]) {
    const { w, act } = start(), people = w.main.getSheetByName('People'), setup = w.main.getSheetByName('Setup');
    w.api({ action: 'signup', name: 'Meena', pin: '4826', code: w.code() }); people.getRange(3, 4).setValue(value);
    people.getRange(1, 4).setValue(head); people.getRange(2, 4).setValue(value); if (!trim) people.getRange(1, 6).setValue('Check number'); setup.getRange(8, 1, 1, 2).setValues([['old', '']]);
    if (trim) { people.maxRows = 3; people.maxColumns = 5; }
    w.forget('layout'); assert.equal(act('session').ok, true, w.lastError);
    assert.match(people.getRange(1, 4).getValue(), /^PIN reset: check number/); assert.equal(people.getRange(2, 4).getValue(), ''); assert.equal(people.getRange(3, 4).getValue(), '', 'also for someone who has not opened the app since'); assert.match(setup.getRange(8, 2).getValue(), /तपासणी क्रमांक/);
    if (!trim) assert.equal(people.getRange(1, 6).getValue(), '');
    const ask = () => w.api({ action: 'askReset', name: 'Asha', pin: '7391', code: w.code() }).data;
    w.typeNumber(ask().number); assert.equal(w.api({ action: 'login', name: 'Asha', pin: '7391', code: w.code() }).ok, true);
    assert.equal(w.api({ action: 'signup', name: 'Ravi', pin: '4826', code: w.code() }).ok, true, w.lastError);
  }
});

test('no PIN is ever written to the Google Sheet', () => {
  const { w, act } = start('en', 'Asha'); const pins = ['4826', '5683', '739152', '907316', '614207'];
  act('changePin', { oldPin: '4826', newPin: '5683' });
  w.typeNumber(w.api({ action: 'askReset', name: 'Asha', pin: '739152', code: w.code() }).data.number); assert.equal(act('session').error, 'signed_out');
  w.api({ action: 'askReset', name: 'Asha', pin: '907316', code: w.code() }); w.api({ action: 'signup', name: 'Ravi', pin: '614207', code: w.code() });
  const cells = w.main.sheets.filter((s) => s.name !== 'Setup').flatMap((s) => Object.entries(s.cells).filter(([k]) => !(s.name === 'People' && k.endsWith(',5'))).map(([, c]) => c.shown + '|' + (c.formula || '')));
  for (const pin of pins) { assert.ok(!cells.some((c) => c.includes(pin)), pin); assert.ok(!Object.values(w.props()).some((v) => new RegExp('"' + pin + '"').test(v))); }
  assert.deepEqual(w.main.getSheetByName('People').getRange(1, 1, 1, 5).getValues()[0].map((x) => /new pin/i.test(x)), Array(5).fill(false));
});

test('strangers cannot use the app to flood the owner’s account', () => {
  const { w } = start(); let joined = 0, sent = 0;
  for (let i = 0; i < 40; i++) {
    const r = w.api({ action: 'signup', name: 'Person ' + i, pin: '4826', code: w.code() }); if (!r.ok) { assert.equal(r.error, 'too_many_people'); continue; }
    joined++; w.api({ action: 'save', token: r.data.token, entry: entry({}) });
    for (let k = 0; k < 11; k++) if (w.api({ action: 'emailReport', token: r.data.token, email: 'a@example.com' }).ok) sent++;
  }
  assert.ok(joined <= 20, joined + ' joined'); assert.ok(sent <= 50, sent + ' emails');
});

test('a Google Sheet that could not be shared stays blank and is never used again', () => {
  const { w, act } = start(); act('save', { entry: entry({}) });
  w.failShare = true; assert.equal(act('exportGoogleSheet', { email: 'wrong@example.com' }).error, 'bad_google_email');
  assert.doesNotMatch(w.books[1].name, /Asha/); assert.equal(w.books[1].sheets[0].getLastRow(), 0);
  w.failShare = false; assert.equal(act('exportGoogleSheet', { email: 'a@example.com' }).ok, true);
  assert.equal(w.books.length, 3); assert.equal(w.books[1].sheets[0].getLastRow(), 0);
  assert.equal(w.books[2].sheets[0].getLastRow(), 2); assert.deepEqual(w.books[2].viewers, ['a@example.com']);
});

test('ids stay text, exports wait for their turn, and opening the app does not', () => {
  const { w, act } = start(); act('save', { entry: entry({}) });
  assert.equal(w.main.getSheetByName('People').formats['2,5'], '@');
  w.holdLock = true; assert.equal(act('exportFile', { format: 'csv' }).error, 'busy'); w.doGet(); w.holdLock = false;
  assert.equal(act('exportFile', { format: 'csv' }).ok, true);
});

test('a log longer than the sheet grows it', () => {
  const { act, tab } = start(); tab().maxRows = 4;
  for (let i = 0; i < 6; i++) assert.equal(act('save', { entry: entry({ time: '0' + i + ':00' }) }).ok, true);
  assert.equal(act('session').data.entries.length, 6);
});
