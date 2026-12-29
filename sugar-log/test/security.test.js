// Attacks on the server, as someone would make them who skips the page and
// calls api() with whatever they like.
const test = require('node:test'), assert = require('node:assert');
const { makeWorld } = require('../dev/fake-google');

const day = new Date().toISOString().slice(0, 10), HOUR = 3600000, DAY = 24 * HOUR;
let n = 0;
const entry = (x) => ({ id: 'entry-' + String(++n).padStart(6, '0'), date: day, time: '08:00', slot: 'fasting', sugar: 100, food: '', insulin: null, meds: [], notes: '', ...x });
function family(...names) {
  const w = makeWorld(); w.doGet();
  const join = (name, x) => w.api({ action: 'signup', name, pin: '4826', code: w.code(), ...x });
  const tokens = names.map((name) => { const r = join(name); assert.equal(r.ok, true, JSON.stringify(r)); return r.data.token; });
  const login = (name, pin, code = w.code()) => w.api({ action: 'login', name, pin, code });
  return { w, join, login, tokens, act: (action, x, token = tokens[0]) => w.api({ action, token, ...x }) };
}

test('without the family code, nobody can sign in, test a PIN, see who exists or lock a name', () => {
  const { w, login } = family('Asha');
  for (const code of [undefined, null, '', 'WRONG123', {}, ['x']]) {
    for (let i = 0; i < 8; i++) for (const name of ['Asha', 'Nobody']) assert.equal(w.api({ action: 'login', name, pin: '4826', code }).error, 'bad_code');
  }
  assert.equal(login('Asha', '4826').ok, true);
});

test('easy PINs are refused, for joining, changing and resetting', () => {
  const { w, join, act } = family('Asha');
  for (const pin of ['1111', '000000', '1234', '4321', '0123', '7890', '123456', '1212', '252525', '1958', '2026']) {
    assert.equal(join('Ravi', { pin }).error, 'weak_pin', pin); assert.equal(act('changePin', { oldPin: '4826', newPin: pin }).error, 'weak_pin', pin);
  }
  assert.equal(w.api({ action: 'askReset', name: 'Asha', pin: '1234', code: w.code() }).error, 'weak_pin');
});

test('guessing PINs without a break gets few tries, and a new family code ends it', () => {
  const { w, login } = family('Asha'), code = w.code(); let guesses = 0;
  for (let quarter = 0; quarter < 960; quarter++) { // ten days, trying again every 15 minutes
    while (login('Asha', String(6100 + guesses % 800), code).error === 'bad_login') guesses++;
    w.shiftClock(15 * 60000);
  }
  assert.ok(guesses >= 5 && guesses < 100, guesses + ' tries in ten days, of about 9,800 PINs');
  w.edit('Setup', 3, 2, ''); assert.equal(login('Asha', '6900', code).error, 'bad_code');
  assert.equal(w.api({ action: 'askReset', name: 'Asha', pin: '7391', code }).error, 'bad_code');
  w.typeNumber(w.api({ action: 'askReset', name: 'Asha', pin: '7391', code: w.code() }).data.number); assert.equal(login('Asha', '7391').ok, true);
});

test('guessing between the sign-ins of the real person gains little', () => {
  for (let burst = 1; burst <= 6; burst++) {
    const { w, login } = family('Asha'); let guesses = 0;
    for (let i = 0; i < 40; i++) { // four sign-ins a day for ten days
      login('Asha', '4826');
      for (let k = 0; k < burst; k++) if (login('Asha', String(6100 + guesses % 800)).error === 'bad_login') guesses++;
      w.shiftClock(6 * HOUR);
    }
    assert.ok(guesses < 150, guesses + ' tries in ten days with ' + burst + ' at a time');
  }
});

test('own typing mistakes do not lock a person out for long', () => {
  const { w, login } = family('Asha');
  for (let i = 0; i < 20; i++) { login('Asha', '4827'); login('Asha', '4828'); assert.equal(login('Asha', '4826').ok, true, 'day ' + i); w.shiftClock(DAY); }
});

test('a session ends when it is not used for 60 days, and lasts while it is', () => {
  const { w, act } = family('Asha');
  for (let i = 0; i < 4; i++) { w.shiftClock(50 * DAY); assert.equal(act('session').ok, true); }
  w.shiftClock(61 * DAY); assert.equal(act('session').error, 'signed_out');
});

test('a token cannot be made up from two people, and every action needs one', () => {
  const { w, tokens: [a, b] } = family('Asha', 'Ravi');
  const forged = a.split('.')[0] + '.' + b.split('.')[1];
  for (const action of ['session', 'save', 'remove', 'settings', 'changePin', 'logout', 'exportFile', 'exportGoogleSheet', 'emailReport']) {
    for (const token of [forged, undefined, '', '.', a.split('.')[0], {}, [a, b]]) assert.equal(w.api({ action, token, entry: entry({}), format: 'csv', email: 'a@example.com' }).error, 'signed_out', action);
  }
  for (const action of ['__proto__', 'constructor', 'toString', 'signup_', null, {}, 7]) assert.equal(w.api({ action, token: a }).error, 'bad_request');
  for (const r of [null, 7, 'x', []]) assert.equal(w.api(r).error, 'bad_request');
});

test('someone with the family link cannot get their own PIN accepted for another person', () => {
  for (const first of ['real', 'other']) {
    const { w, login, act } = family('Asha'), ask = (pin, x) => w.api({ action: 'askReset', name: 'Asha', pin, code: w.code(), ...x });
    const others = [], other = () => { const r = ask('6183'); if (r.ok) others.push(r.data); };
    if (first === 'other') { other(); other(); }
    const real = ask('7391').data;
    for (let i = 0; i < 30; i++) { other(); w.shiftClock(4 * 60000); for (const o of others) assert.equal(ask('6184', o).data.number, o.number, 'asking again rolls no new number'); }
    assert.ok(others.length === 2 && others.every((o) => o.number !== real.number));
    assert.equal(w.api({ action: 'finishReset', name: 'Asha', pin: '6184', code: w.code(), ticket: others[0].ticket }).error, 'not_yet');
    w.typeNumber(real.number); other(); // in the very moment after
    for (const pin of ['6183', '6184']) assert.equal(login('Asha', pin).error, 'bad_login');
    for (const o of others) assert.equal(w.api({ action: 'finishReset', name: 'Asha', pin: '6184', code: w.code(), ticket: o.ticket }).error, 'reset_lapsed');
    assert.equal(w.api({ action: 'finishReset', name: 'Asha', pin: '7391', code: w.code(), ticket: real.ticket }).ok, true, 'also while someone else asks');
    assert.equal(act('session').error, 'signed_out');
  }
});

test('finishing a reset takes both its ticket and its PIN, so it is no way to guess PINs without a lock', () => {
  const { w } = family('Asha', 'Ravi'), call = (action, x) => w.api({ action, name: 'Asha', pin: '7391', code: w.code(), ...x });
  const asked = call('askReset').data; w.typeNumber(asked.number); assert.equal(call('finishReset', { ticket: asked.ticket }).ok, true);
  for (const ticket of [undefined, null, '', 'guess', {}]) assert.equal(call('finishReset', { ticket }).error, 'reset_lapsed', 'the right PIN alone is not enough');
  for (const pin of ['4826', '6183', '', undefined]) assert.equal(call('finishReset', { ticket: asked.ticket, pin }).error, 'reset_lapsed', 'the ticket alone is not enough');
  assert.equal(call('finishReset', { ticket: asked.ticket, name: 'Ravi' }).error, 'reset_lapsed');
  assert.equal(call('finishReset', { ticket: undefined, name: 'Ravi', pin: '4826' }).error, 'reset_lapsed', 'someone who never asked for a reset');
});

test('when someone fills all requests for a name, typing 0 or a new family code clears them', () => {
  const { w, login, act } = family('Asha'), ask = (pin) => w.api({ action: 'askReset', name: 'Asha', pin, code: w.code() });
  for (let i = 0; i < 3; i++) assert.equal(ask('6183').ok, true); assert.equal(ask('7391').error, 'reset_waiting');
  w.typeNumber('0'); assert.equal(act('session').ok, true, 'nobody is signed out by it'); assert.equal(ask('7391').ok, true); w.typeNumber('0');
  const old = [1, 2, 3].map(() => ask('6183').data.number); assert.equal(ask('7391').error, 'reset_waiting');
  w.edit('Setup', 3, 2, ''); w.typeNumber(old[0]); assert.equal(login('Asha', '6183').error, 'bad_login');
  w.typeNumber(ask('7391').data.number); assert.equal(login('Asha', '7391').ok, true);
});

test('a number typed early, wrongly or a day late lets nobody in, and locks nobody out', () => {
  const { w, login, act } = family('Asha'), ask = (pin) => w.api({ action: 'askReset', name: 'Asha', pin, code: w.code() }), cell = () => w.main.getSheetByName('People').getRange(2, 4).getValue();
  for (let n = 100; n < 1000; n += 90) { w.typeNumber(String(n)); assert.equal(act('session').ok, true); assert.equal(cell(), ''); }
  const a = ask('7391').data; w.typeNumber(a.number === '500' ? '501' : '500'); assert.equal(login('Asha', '7391').error, 'bad_login');
  assert.equal(w.api({ action: 'finishReset', name: 'Asha', pin: '7391', code: w.code(), ticket: a.ticket }).error, 'reset_lapsed', 'the person is told, and does not wait for nothing');
  const late = ask('7391').data; w.shiftClock(25 * HOUR); w.typeNumber(late.number);
  for (let i = 0; i < 9; i++) assert.equal(w.api({ action: 'finishReset', name: 'Asha', pin: '7391', code: w.code(), ticket: late.ticket }).error, 'reset_lapsed');
  assert.equal(login('Asha', '4826').ok, true); assert.equal(act('session').ok, true);
});

test('removing someone and making a new code shuts them out', () => {
  const { w, join, login, act, tokens: [asha, ravi] } = family('Asha', 'Ravi'), old = w.code();
  w.main.getSheetByName('People').deleteRow(3); w.edit('Setup', 3, 2, '');
  assert.match(w.code(), /^[A-Z2-9]{8}$/); assert.notEqual(w.code(), old);
  assert.equal(act('session', {}, ravi).error, 'signed_out'); assert.equal(join('Ravi', { code: old }).error, 'bad_code'); assert.equal(login('Ravi', '4826', old).error, 'bad_code');
  assert.equal(act('session', {}, asha).ok, true, 'the others go on');
});

test('changing the People or Setup tab by mistake stops the app, and undoing it brings everyone back', () => {
  const { w, act, join, login, tokens } = family('Asha', 'Ravi'); act('save', { entry: entry({}) });
  const people = w.main.getSheetByName('People'), setup = w.main.getSheetByName('Setup'), before = Object.keys(w.props()).sort().join(), code = w.code();
  const everyone = (error) => {
    for (const token of tokens) assert.equal(act('session', {}, token).error, error);
    assert.equal(login('Asha', '4826', code).error, error); assert.equal(join('Asha', { code }).error, error); assert.equal(join('Meena', { code }).error, error);
  };
  people.setName('Family'); everyone('sheet_changed'); people.setName('People');
  people.maxColumns = 4; everyone('sheet_changed'); people.maxColumns = 26;
  for (const [row, count] of [[1, 1], [2, 2]]) { const cells = people.getRange(row, 5, count, 1), ids = cells.getValues(); cells.setValues(ids.map(() => [''])); everyone('sheet_changed'); cells.setValues(ids); }
  people.getRange(4, 1).setValue('Someone'); assert.equal(login('Asha', '4826').ok, true, 'a name typed there stops nobody'); people.getRange(4, 1).setValue('');
  setup.setName('Start'); assert.equal(login('Asha', '4826', code).error, 'sheet_changed'); setup.setName('Setup');
  assert.equal(Object.keys(w.props()).sort().join(), before, 'nobody was dropped or added'); assert.equal(w.main.sheets.length, 4);
  for (const token of tokens) assert.equal(act('session', {}, token).ok, true);
  assert.equal(login('Asha', '4826').data.entries.length, 1);
});

test('mistyped addresses that Google refuses do not use up the three', () => {
  const { w, act } = family('Asha'); act('save', { entry: entry({}) });
  w.failShare = true; for (const x of ['a', 'b', 'c', 'd']) assert.equal(act('exportGoogleSheet', { email: x + '@example.con' }).error, 'bad_google_email');
  w.failShare = false; assert.equal(act('exportGoogleSheet', { email: 'a@example.com' }).ok, true); assert.doesNotMatch(w.books.at(-1).name, /Asha/);
});

test('joining again under a removed name does not open the old readings', () => {
  const { w, join, act } = family('Asha'); act('save', { entry: entry({}) });
  w.main.getSheetByName('People').deleteRow(2); const r = join('Asha');
  assert.equal(r.ok, true); assert.equal(r.data.entries.length, 0);
});

test('a short family code typed by the owner is replaced', () => {
  const { w, join } = family('Asha');
  w.edit('Setup', 3, 2, '2024'); assert.notEqual(w.code(), '2024');
  w.main.getSheetByName('Setup').getRange(3, 2).setValue('2025'); // changed without the edit being noticed
  assert.equal(join('Ravi', { code: '2025' }).error, 'bad_code'); assert.match(w.code(), /^[A-Z2-9]{8}$/);
});

test('names that look the same are the same person, and Marathi names keep their shape', () => {
  const { join, login } = family('Asha', 'लक्ष्\u200dमी');
  for (const name of ['Asha\u200b', '\u202eAsha', 'Asha\u2060', 'As\u200dha', 'Ａｓｈａ', 'ASHA', 'लक्ष्मी']) assert.equal(join(name).error, 'name_taken', JSON.stringify(name));
  for (const name of ['\u0410sha', 'Αsha', '\u200b', '\u200d']) assert.equal(join(name).error, 'bad_name', JSON.stringify(name));
  assert.equal(login('लक्ष्मी', '4826').data.name, 'लक्ष्\u200dमी'); assert.equal(join('Dr. Ravi O\u2019Neil').ok, true); assert.equal(join('गुलाब').ok, true);
});

test('emails go to at most three addresses, and carry no words of the sender in the subject', () => {
  const { w, act } = family('Win money evil.example'); act('save', { entry: entry({}) });
  for (const x of ['a', 'b', 'A', 'c']) assert.equal(act('emailReport', { email: x + '@example.com' }).ok, true);
  assert.equal(act('emailReport', { email: 'd@example.com' }).error, 'too_many_addresses'); assert.equal(act('exportGoogleSheet', { email: 'd@example.com' }).error, 'too_many_addresses');
  assert.equal(act('emailReport', { email: 'b@example.com' }).ok, true);
  assert.ok(w.mails.every((m) => /^Sugar log: [\d– -]+$/.test(m.subject)));
  for (const email of ['a@example.com\u0000', 'a@example.com\nBcc: b@example.com', ['a@example.com', 'b@example.com'], { toString: 1 }]) assert.equal(act('emailReport', { email }).ok, false);
});

test('huge or odd input is refused quickly and stores nothing wrong', () => {
  const { w, act } = family('Asha'), began = Date.now();
  const many = Array.from({ length: 200000 }, (_, i) => 'm' + i);
  assert.ok(act('settings', { meds: many }).data.meds.length <= 20); act('save', { entry: entry({ meds: many, food: 'x'.repeat(1e6), notes: 'y'.repeat(1e6) }) });
  w.api({ action: 'signup', name: 'z'.repeat(1e6), pin: '4826', code: w.code() });
  assert.ok(Date.now() - began < 3000, 'took ' + (Date.now() - began) + ' ms');
  for (const x of [{ time: ['08:00'] }, { date: [day] }, { slot: ['fasting'] }, { slot: '__proto__' }, { sugar: [100, 1] }, { sugar: null }, { id: '../x' }, { id: null }]) assert.equal(act('save', { entry: entry(x) }).ok, false, JSON.stringify(x));
  assert.equal(act('save', {}).ok, false); assert.equal(act('session').data.entries.length, 1);
});

test('one day takes 50 readings, and those can still be corrected', () => {
  const { act } = family('Asha'), first = entry({}); act('save', { entry: first });
  for (let i = 1; i < 50; i++) assert.equal(act('save', { entry: entry({}) }).ok, true);
  assert.equal(act('save', { entry: entry({}) }).error, 'too_many_readings'); assert.equal(act('save', { entry: { ...first, sugar: 90 } }).ok, true);
});

test('calling onEdit from the page does nothing, and answers hold no secrets', () => {
  const { w, login } = family('Asha'), code = w.code(), vm = require('vm');
  for (const x of ['undefined', 'null', '{}', '{range:{}}', '{range:{getSheet:1}}']) vm.runInContext('onEdit(' + x + ')', w.sandbox);
  assert.equal(w.code(), code);
  assert.doesNotMatch(JSON.stringify([login('Asha', '4826'), login('Asha', '9')]), /salt|"pin"|sessions|secret|sheetId/);
});
