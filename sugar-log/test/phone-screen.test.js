// Uses the app as a person would, in a phone-sized browser. The page is the
// real Index.html, and it talks to the real Code.gs with stand-ins for Google.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs');
const { serve } = require('../dev/preview');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { /* reported below */ }
const skip = chromium ? false : 'needs Playwright: npm install && npx playwright install chromium';

const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // today in India
let browser, seeded = 0;
test.before(async () => { if (chromium) browser = await chromium.launch(); });
test.after(async () => { if (browser) await browser.close(); });

/** A phone at 3:05 PM today, India time. With a name it is signed in already. */
async function phone(t, { name, lang = 'en', width = 390, height = 780, dark = false, link = true } = {}) {
  const { world, server, port } = await serve(0);
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: 'en-IN', timezoneId: 'Asia/Kolkata', colorScheme: dark ? 'dark' : 'light' });
  t.after(async () => { await context.close(); server.close(); });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await context.newPage(), broken = [];
  page.on('pageerror', (e) => broken.push(e.message));
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(day + 'T15:05:00+05:30'));
  const home = 'http://localhost:' + port + '/';
  let token;
  if (name) {
    token = world.api({ action: 'signup', name, pin: '4826', code: world.code(), lang }).data.token;
    await context.addInitScript(([k, l]) => { if (!localStorage.getItem('test.ready')) { localStorage.setItem('sugarlog.token', k); localStorage.setItem('sugarlog.lang', l); localStorage.setItem('test.ready', '1'); } }, [token, lang]);
  }
  const self = {
    world, page, home, token, broken,
    open: async () => { await page.goto(home + (link ? '?code=' + world.code() : '')); await page.waitForSelector(name ? '#number' : '#code'); },
    type: async (n) => { for (const k of String(n)) await page.click(`.keys button:text-is("${k}")`); },
    save: async () => { await page.click('#save'); await page.waitForSelector('.toast'); },
    // The phone's clock moves on while the app is in the background, then the app comes back.
    at: async (time, date = day) => { await page.clock.setFixedTime(new Date(date + 'T' + time + ':00+05:30')); if (page.url().startsWith('http')) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); },
    has: (text) => page.waitForFunction((x) => document.body.innerText.includes(x), text),
    seed: (date, time, slot, sugar, more) => { const r = world.api({ action: 'save', token, entry: { id: 'seeded-' + String(++seeded).padStart(4, '0'), date, time, slot, sugar, food: '', insulin: null, meds: [], notes: '', ...more } }); assert.equal(r.ok, true, JSON.stringify(r)); },
    rows: () => world.main.sheets.find((s) => s.name === name).rows().slice(1),
    overflow: () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  };
  return self;
}
const daysBefore = (n) => new Date(Date.parse(day) - n * 86400000).toISOString().slice(0, 10);

test('the family link opens sign-up with the code filled in, and a new person can join', { skip }, async (t) => {
  const p = await phone(t); await p.open();
  assert.equal(await p.page.inputValue('#code'), p.world.code());
  await p.page.fill('#name', 'Asha'); await p.page.fill('#pin', '12'); await p.page.click('form .primary');
  await p.has('The PIN needs 4 to 6 digits.');
  await p.page.fill('#pin', '4826'); await p.page.click('form .primary'); await p.page.waitForSelector('#number');
  assert.ok(p.world.main.getSheetByName('Asha'));
  await p.page.reload(); await p.page.waitForSelector('#number'); // still signed in
  assert.deepEqual(p.broken, []);
});

test('a reading takes a number and Save: day, time and meal fill in by themselves', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(142); await p.save(); await p.has('Saved: 142 · Normal');
  assert.deepEqual(p.rows()[0].slice(0, 5), [day, '15:05', 'After lunch', '142', 'Normal']);
  assert.equal(await p.page.textContent('#number'), '0');
});

test('two readings before evening, both at the same meal', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  for (const n of [165, 128]) { await p.type(n); await p.page.selectOption('#slot', 'beforeLunch'); await p.save(); }
  assert.deepEqual(p.rows().map((r) => [r[2], r[3]]), [['Before lunch', '165'], ['Before lunch', '128']]);
  assert.match(await p.page.innerText('.today'), /165[\s\S]*128/);
});

test('food, insulin, medicines and notes are optional and reach the sheet', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(150); await p.page.click('#more');
  await p.page.fill('#food', 'Poha'); await p.page.fill('#insulin', '4.5'); await p.page.fill('#notes', 'Walked');
  await p.page.fill('#newMed', 'Metformin 500'); await p.page.click('.inline .second'); await p.page.waitForSelector('.chip[aria-pressed=true]');
  assert.equal(await p.page.inputValue('#food'), 'Poha', 'adding a medicine keeps what was typed');
  await p.save();
  assert.deepEqual(p.rows()[0].slice(5, 9), ['Poha', '4.5', 'Metformin 500', 'Walked']);
  await p.page.click('#more'); assert.equal(await p.page.getAttribute('.chip', 'aria-pressed'), 'false', 'the medicine is offered next time');
});

test('an earlier day and time can be chosen, a future one is refused', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(118); await p.page.click('#timeButton'); await p.page.fill('#time', '23:30'); await p.page.click('#save');
  await p.has('They cannot be in the future.'); assert.equal(p.rows().length, 0);
  await p.page.fill('#date', daysBefore(1)); await p.save();
  assert.deepEqual(p.rows()[0].slice(0, 2), [daysBefore(1), '23:30']);
});

test('numbers that cannot be mg/dL are refused', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  for (const n of ['', '7']) { await p.type(n); await p.page.click('#save'); await p.has('Enter a whole number from 20 to 999 mg/dL.'); }
  assert.equal(p.rows().length, 0);
});

test('if the answer is lost, the number stays and saving again does not double it', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(133); await p.page.route('**/api', (r) => r.fetch().then(() => r.abort())); await p.page.click('#save');
  await p.has('Could not connect.'); assert.equal(await p.page.textContent('#number'), '133');
  await p.page.unroute('**/api'); await p.save(); await p.has('Saved: 133');
  assert.equal(p.rows().length, 1);
});

test('after a lost answer, the next reading does not replace the one that was saved', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.at('07:30'); await p.open();
  const drop = () => p.page.route('**/api', (r) => r.fetch().then(() => r.abort()));
  await p.type(133); await drop(); await p.page.click('#save'); await p.has('Could not connect.'); await p.page.unroute('**/api');
  await p.at('13:40'); await p.page.click('.keys .word'); await p.type(180); await p.save();
  assert.deepEqual(p.rows().map((r) => [r[1], r[2], r[3]]), [['07:30', 'Fasting', '133'], ['13:40', 'After lunch', '180']]);
  await p.page.waitForFunction(() => /133[\s\S]*180/.test(document.querySelector('.today').innerText));
});

test('a key that changes nothing does not turn a second try into a new reading', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.at('07:42'); await p.open();
  await p.type(133); await p.page.route('**/api', (r) => r.fetch().then(() => r.abort())); await p.page.click('#save'); await p.has('Could not connect.'); await p.page.unroute('**/api');
  await p.at('08:43'); await p.type(5); assert.equal(await p.page.textContent('#number'), '133'); await p.save();
  assert.deepEqual(p.rows().map((r) => [r[1], r[3]]), [['07:42', '133']]);
});

test('a number corrected after a lost answer says that the first one was saved too', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(133); await p.page.route('**/api', (r) => r.fetch().then(() => r.abort())); await p.page.click('#save'); await p.has('Could not connect.'); await p.page.unroute('**/api');
  await p.page.click('.keys .word'); await p.type(138); await p.save(); await p.has('133 at 3:05 PM was saved too');
  assert.equal(p.rows().length, 2);
});

test('coming back to the app keeps what was being typed', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open(); await p.page.click('#nav-settings');
  await p.page.fill('#limit-before', '110'); await p.page.fill('#med', 'Metf'); await p.page.evaluate(() => document.activeElement.blur());
  await p.at('15:30'); await p.page.waitForTimeout(400);
  assert.equal(await p.page.inputValue('#limit-before'), '110'); assert.equal(await p.page.inputValue('#med'), 'Metf');
  await p.page.click('#nav-add'); await p.page.click('#more'); await p.page.fill('#newMed', 'Glim'); await p.page.evaluate(() => document.activeElement.blur());
  await p.at('15:50'); await p.page.waitForTimeout(400); assert.equal(await p.page.inputValue('#newMed'), 'Glim');
});

test('trying again later keeps the time of the first try', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.at('07:30'); await p.open();
  await p.type(133); await p.page.route('**/api', (r) => r.abort()); await p.page.click('#save'); await p.has('Could not connect.'); await p.page.unroute('**/api');
  assert.equal(p.rows().length, 0);
  await p.at('09:50'); await p.save();
  assert.deepEqual(p.rows()[0].slice(1, 4), ['07:30', 'Fasting', '133']);
});

test('an app left open follows the clock: the meal, and a new day', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.at('07:30', daysBefore(1)); await p.open();
  await p.type(110); await p.save();
  await p.at('21:30', daysBefore(1)); await p.type(150); assert.equal(await p.page.inputValue('#slot'), 'afterDinner'); await p.save();
  assert.deepEqual(p.rows()[1].slice(1, 5), ['21:30', 'After dinner', '150', 'Normal']);
  await p.at('07:00'); await p.has('No readings yet today'); assert.equal(await p.page.inputValue('#slot'), 'fasting');
  await p.page.selectOption('#slot', 'bedtime'); await p.at('12:00'); assert.equal(await p.page.inputValue('#slot'), 'bedtime', 'a choice stays');
});

test('coming back to the app shows what was changed elsewhere', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open(); await p.has('No readings yet today');
  p.seed(day, '15:00', 'afterLunch', 177); await p.at('15:30'); await p.has('177');
});

test('a low reading shows a note, and Undo takes the reading back', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open();
  await p.type(61); await p.save(); await p.has('This is below your low limit.');
  await p.page.click('.toast button'); await p.has('Reading removed'); assert.equal(p.rows().length, 0);
});

test('readings show averages and a chart, and can be changed and deleted', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' });
  p.seed(daysBefore(40), '08:00', 'fasting', 300); p.seed(daysBefore(1), '08:00', 'fasting', 100); p.seed(day, '08:00', 'fasting', 140, { food: 'Upma' });
  await p.open(); await p.page.click('#nav-readings');
  assert.deepEqual(await p.page.locator('.stats b').allTextContents(), ['120', '100', '140'], 'the last 30 days');
  await p.page.waitForFunction(() => document.querySelectorAll('.chart path').length === 2);
  await p.page.click('.seg button:text-is("All")'); assert.equal(await p.page.locator('.row').count(), 3);
  await p.page.click('.row >> nth=0'); assert.equal(await p.page.inputValue('#food'), 'Upma');
  await p.page.click('.keys .word'); await p.type(110); await p.save();
  assert.deepEqual(p.rows()[2].slice(1, 6), ['08:00', 'Fasting', '110', 'Normal', 'Upma']);
  await p.page.click('.row >> nth=0'); await p.page.click('text=Delete reading'); assert.equal(p.rows().length, 3, 'one tap only asks');
  await p.page.click('text=Tap again to delete'); await p.has('Reading removed'); assert.equal(p.rows().length, 2);
});

test('readings go out as Excel, CSV, Google Sheet, email and print', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' });
  p.seed(daysBefore(60), '08:00', 'fasting', 300); p.seed(day, '08:00', 'fasting', 101);
  await p.open(); await p.page.click('#nav-share'); await p.has('1 reading');
  for (const [kind, first] of [['xlsx', 'PK'], ['csv', '\ufeffDate,Time']]) {
    await p.page.click('#to-' + kind); await p.page.waitForSelector('#download');
    const [file] = await Promise.all([p.page.waitForEvent('download'), p.page.click('#download')]);
    assert.ok(file.suggestedFilename().endsWith('.' + kind));
    const text = fs.readFileSync(await file.path(), 'utf8');
    assert.ok(text.startsWith(first)); assert.ok(text.includes('101') && !text.includes('300'), 'only the chosen period');
    await p.page.click('dialog .second:not(#download)');
  }
  await p.page.click('#to-email'); await p.page.fill('#email', 'asha@example.com'); await p.page.click('dialog .primary'); await p.has('Email sent to asha@example.com');
  assert.equal(p.world.mails[0].to, 'asha@example.com');
  await p.page.click('#to-gsheet'); await p.page.click('dialog .primary'); await p.page.waitForSelector('dialog a.primary');
  assert.equal(await p.page.getAttribute('dialog a.primary', 'href'), p.world.books[1].getUrl()); await p.page.click('dialog .second');
  await p.page.evaluate(() => { window.print = () => { window.printed = document.getElementById('print').textContent; }; });
  await p.page.click('#to-print'); assert.match(await p.page.evaluate(() => window.printed), /Sugar log: Asha.*101/s);
});

test('in Marathi, no English is left but names of things', { skip }, async (t) => {
  const p = await phone(t, { name: 'आशा', lang: 'mr' });
  p.seed(daysBefore(1), '08:00', 'fasting', 60); p.seed(day, '08:00', 'fasting', 200, { insulin: 4 });
  await p.open();
  const allowed = new Set(['mg', 'dL', 'Excel', 'xlsx', 'CSV', 'PDF', 'Google', 'Sheet', 'Drive', 'English', 'Metformin']);
  const check = async (where) => {
    const words = (await p.page.evaluate(() => document.body.innerText)).match(/[A-Za-z]+/g) || [];
    assert.deepEqual(words.filter((w) => !allowed.has(w)), [], where);
  };
  for (const view of ['add', 'readings', 'share', 'settings']) { await p.page.click('#nav-' + view); await check(view); }
  await p.page.click('#nav-add'); await p.page.click('#more'); await p.page.click('#save'); await p.has('20 ते 999'); await check('error');
  await p.type(65); await p.save(); await check('saved');
  await p.page.click('#nav-share'); await p.page.click('#to-email'); await check('email');
  assert.equal(p.rows()[0][4], 'कमी'); await p.page.click('dialog .second');
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await check('sign in'); await p.page.click('#forgot'); await check('forgot'); await p.page.fill('#pin', '7391'); await p.page.click('form .primary'); await p.page.waitForSelector('#checkNumber'); await check('number');
});

test('switching language changes the app and the headings of the person’s tab', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); p.seed(day, '08:00', 'fasting', 200); await p.open();
  await p.page.click('#nav-settings'); await p.page.click('.lang [lang=mr]'); await p.has('सेटिंग्ज');
  assert.equal(p.world.main.getSheetByName('Asha').rows()[0][0], 'तारीख'); assert.equal(p.rows()[0][2], 'उपाशीपोटी');
  await p.page.reload(); await p.has('आज');
});

test('own limits change what counts as high', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); p.seed(day, '08:00', 'fasting', 125); await p.open();
  await p.page.click('#nav-settings'); await p.page.fill('#limit-before', '120'); await p.page.click('text=Save target range'); await p.page.waitForSelector('.toast');
  assert.equal(p.rows()[0][4], 'High');
});

test('sign out, a wrong PIN, sign in again, and removal by the owner', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); p.seed(day, '08:00', 'fasting', 123); await p.open();
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await p.page.waitForSelector('#pin');
  assert.ok(!(await p.page.evaluate(() => document.body.innerText)).includes('123'));
  assert.equal(await p.page.inputValue('#name'), 'Asha');
  await p.page.fill('#pin', '9999'); await p.page.click('form .primary'); await p.has('The name or PIN is not right.');
  await p.page.fill('#pin', '4826'); await p.page.click('form .primary'); await p.has('123');
  p.world.main.getSheetByName('People').deleteRow(2);
  await p.type(150); await p.page.click('#save'); await p.has('Please sign in again.'); await p.page.waitForSelector('#pin');
});

test('without the family link, signing in asks for the family code, and remembers it', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha', link: false }); await p.open();
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await p.page.fill('#pin', '4826'); await p.page.click('form .primary');
  await p.has('That family code is not right.');
  await p.page.fill('#code', p.world.code().toLowerCase()); await p.page.click('form .primary'); await p.page.waitForSelector('#number');
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await p.page.waitForSelector('#pin'); assert.equal(await p.page.locator('#code').count(), 0);
});

test('after the owner makes a new family code, signing in asks for it', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open(); p.world.edit('Setup', 3, 2, '');
  await p.type(120); await p.save(); // a phone that is signed in goes on working
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await p.page.fill('#pin', '4826'); await p.page.click('form .primary');
  await p.has('That family code is not right.'); assert.equal(await p.page.inputValue('#pin'), '4826');
  await p.page.fill('#code', p.world.code()); await p.page.click('form .primary'); await p.page.waitForSelector('#number');
});

test('an icon with the old family link works once the new code is known', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }), old = p.home + '?code=' + p.world.code(); await p.open(); p.world.edit('Setup', 3, 2, '');
  const signIn = async (address) => { await p.page.goto(address); await p.page.waitForSelector('#number'); await p.page.click('#nav-settings'); await p.page.click('#signOut'); await p.page.fill('#pin', '4826'); await p.page.click('form .primary'); await p.page.waitForSelector('#number'); };
  await signIn(p.home + '?code=' + p.world.code()); await signIn(old); // no code is typed
});

test('an easy PIN is refused, and wrong PINs are told to the person', { skip }, async (t) => {
  const p = await phone(t); await p.open();
  await p.page.fill('#name', 'Asha'); await p.page.fill('#pin', '1234'); await p.page.click('form .primary'); await p.has('That PIN is too easy to guess.');
  await p.page.fill('#pin', '4826'); await p.page.click('form .primary'); await p.page.waitForSelector('#number');
  for (let i = 0; i < 3; i++) p.world.api({ action: 'login', name: 'Asha', pin: '7777', code: p.world.code() });
  await p.page.reload(); await p.has('There were 3 tries with a wrong PIN');
  await p.page.reload(); await p.page.waitForSelector('#number'); await p.page.waitForTimeout(1100); assert.equal(await p.page.locator('.toast').count(), 0);
});

test('someone who forgot the PIN chooses a new one and reads out a number, and the owner types it', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); p.seed(day, '08:00', 'fasting', 123); await p.open();
  const forgot = async (pin) => { await p.page.click('#forgot'); await p.page.fill('#pin', pin); await p.page.click('form .primary'); };
  await p.page.click('#nav-settings'); await p.page.click('#signOut'); await forgot('6183'); await p.page.waitForSelector('#checkNumber');
  await p.page.click('text=Cancel'); await forgot('7391'); await p.page.waitForSelector('#checkNumber'); // changed their mind, on the same phone
  const number = await p.page.textContent('#checkNumber'); await p.page.click('form .primary'); await p.has('Not yet.');
  p.world.typeNumber(number); await p.page.click('form .primary'); await p.has('123');
  await p.page.reload(); await p.page.waitForSelector('#number'); // signed in like anyone else
});

test('a new PIN works after the app was closed in between', { skip }, async (t) => {
  const p = await phone(t, { name: 'Asha' }); await p.open(); await p.page.click('#nav-settings'); await p.page.click('#signOut');
  await p.page.click('#forgot'); await p.page.fill('#pin', '7391'); await p.page.click('form .primary'); await p.page.waitForSelector('#checkNumber');
  p.world.typeNumber(await p.page.textContent('#checkNumber')); await p.page.goto(p.home); await p.page.waitForSelector('#pin'); await p.page.fill('#pin', '7391'); await p.page.click('form .primary'); await p.page.waitForSelector('#number');
});

test('what people type is shown as text, never run', { skip }, async (t) => {
  const p = await phone(t, { name: '<b>x</b>' }), bad = '<img src=x onerror="window.hacked=1">';
  const r = p.world.api({ action: 'save', token: p.token, entry: { id: 'hostile-0001', date: day, time: '08:00', slot: 'fasting', sugar: 100, food: bad, insulin: null, meds: [bad], notes: bad } });
  assert.equal(r.ok, true);
  await p.open(); await p.page.evaluate(() => { window.print = () => {}; });
  await p.page.click('#nav-readings'); await p.has('<img src=x'); await p.page.click('#nav-share'); await p.page.click('#to-print'); await p.page.click('#nav-settings');
  assert.equal(await p.page.evaluate(() => window.hacked), undefined); assert.equal(await p.page.locator('img').count(), 0);
});

for (const [width, height, dark] of [[360, 600, false], [390, 780, true], [768, 1024, false]]) {
  test(`fits a ${width} by ${height} screen${dark ? ' in dark mode' : ''}`, { skip }, async (t) => {
    const p = await phone(t, { name: 'Asha', lang: 'mr', width, height, dark });
    for (let i = 0; i < 12; i++) p.seed(daysBefore(i), '08:00', 'fasting', 90 + i * 9, { food: 'पोळी, भाजी, वरण आणि भात', insulin: 10.5 });
    await p.open();
    const box = await p.page.locator('#save').boundingBox(); assert.ok(box.y + box.height <= height, 'Save is in view without scrolling');
    for (const view of ['add', 'readings', 'share', 'settings']) { await p.page.click('#nav-' + view); assert.ok(await p.overflow() <= 0, view + ' does not scroll sideways'); }
    assert.deepEqual(p.broken, []);
  });
}
