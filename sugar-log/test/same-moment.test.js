// Several phones save at the same moment. Each runs the real Code.gs in a
// thread of its own, and all of them share one Google Sheet and one lock.
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { Worker } = require('worker_threads');
const { makeWorld, newMemory } = require('../dev/fake-google');

const day = new Date().toISOString().slice(0, 10);
const reading = (phone, i) => ({ id: phone + '-reading-' + String(i).padStart(3, '0'), date: day, time: '08:' + String(i).padStart(2, '0'), slot: 'fasting', sugar: 100 + i, food: phone, insulin: null, meds: [], notes: '' });

function family() {
  const memory = newMemory(), world = makeWorld({ memory });
  world.doGet();
  const join = (name) => { const r = world.api({ action: 'signup', name, pin: '1234', code: world.code() }); assert.equal(r.ok, true, JSON.stringify(r)); return r.data.token; };
  const entries = (token) => world.api({ action: 'session', token }).data.entries;
  return { memory, world, join, entries };
}

/** Starts every phone at once and gives back what each was answered. */
async function together(memory, lists) {
  const start = new SharedArrayBuffer(4);
  const phones = lists.map((requests) => new Worker(path.join(__dirname, '..', 'dev', 'phone.js'), { workerData: { memory, start, requests } }));
  const next = (w) => new Promise((ok, bad) => { w.once('message', ok); w.once('error', bad); });
  await Promise.all(phones.map(next));
  const answers = Promise.all(phones.map(next));
  Atomics.store(new Int32Array(start), 0, 1); Atomics.notify(new Int32Array(start), 0);
  const out = await answers;
  await Promise.all(phones.map((w) => w.terminate()));
  return out;
}
const allSaved = (answers) => answers.flat().forEach((r) => assert.equal(r.ok, true, JSON.stringify(r)));

test('two people saving at the same moment each keep all their own readings', async () => {
  const f = family(), a = f.join('Asha'), b = f.join('Ravi'), n = 12;
  const list = (token, phone) => Array.from({ length: n }, (_, i) => ({ action: 'save', token, entry: reading(phone, i) }));
  allSaved(await together(f.memory, [list(a, 'asha'), list(b, 'ravi')]));
  for (const [token, phone] of [[a, 'asha'], [b, 'ravi']]) {
    const e = f.entries(token);
    assert.equal(e.length, n); assert.ok(e.every((x) => x.food === phone), 'no reading of someone else');
  }
});

test('one person saving from three phones at the same moment loses nothing', async () => {
  const f = family(), token = f.join('Asha'), n = 8, names = ['one', 'two', 'three'];
  allSaved(await together(f.memory, names.map((phone) => Array.from({ length: n }, (_, i) => ({ action: 'save', token, entry: reading(phone, i) })))));
  const e = f.entries(token);
  assert.equal(e.length, 3 * n); assert.equal(new Set(e.map((x) => x.id)).size, 3 * n);
  assert.deepEqual(e.map((x) => x.time), e.map((x) => x.time).sort());
});

test('one reading sent from three phones at the same moment is saved once, beside their own', async () => {
  const f = family(), token = f.join('Asha'), save = (entry) => ({ action: 'save', token, entry });
  allSaved(await together(f.memory, ['one', 'two', 'three'].map((phone) => [save(reading(phone, 1)), save(reading('same', 2)), save(reading(phone, 3))])));
  const ids = f.entries(token).map((e) => e.id);
  assert.equal(ids.length, 7); assert.equal(ids.filter((id) => id.startsWith('same')).length, 1);
});

test('four people joining at the same moment each get a tab, and one name goes to one person', async () => {
  const f = family(), code = f.world.code();
  const join = (name) => [{ action: 'signup', name, pin: '1234', code }];
  const answers = (await together(f.memory, ['आशा', 'उषा', 'Ravi', 'ravi'].map(join))).flat();
  assert.equal(answers.filter((r) => r.ok).length, 3); assert.deepEqual(answers.filter((r) => !r.ok).map((r) => r.error), ['name_taken']);
  const book = f.world.open();
  assert.equal(book.sheets.length, 5); assert.equal(book.getSheetByName('People').getLastRow(), 4);
  assert.equal(new Set(book.sheets.map((s) => s.id)).size, 5);
});

test('a phone that cannot get its turn is told so, and nothing is written', () => {
  const f = family(), token = f.join('Asha');
  f.world.holdLock = true;
  assert.equal(f.world.api({ action: 'save', token, entry: reading('asha', 1) }).error, 'busy');
  f.world.holdLock = false;
  assert.equal(f.entries(token).length, 0);
  assert.equal(f.world.api({ action: 'save', token, entry: reading('asha', 1) }).ok, true);
});
