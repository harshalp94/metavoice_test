// Stand-ins for the Google services that Code.gs uses, so that the real
// Code.gs runs in Node. They copy the traits that can break the app: text that
// starts with "=" turns into a formula, a leading apostrophe is dropped, dates
// and times are parsed, and bytes must lie from -128 to 127.
//
// makeWorld({ memory }) lets several threads use one Google Sheet at once, as
// phones do. Like Google, each request sees the Sheet as it was when it opened
// it, and others see its changes only after flush() or once it ends.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), v8 = require('v8');

const HALF = 8 * 1024 * 1024;
const newMemory = () => new SharedArrayBuffer(16 + 2 * HALF);
/** Words: 0 the script lock, 1 a guard for one read or write, 2 and 3 the sizes of the book and the properties. */
function sharedStore(memory) {
  const words = new Int32Array(memory, 0, 4), bytes = Buffer.from(memory, 16);
  const take = (word, ms) => {
    const end = Date.now() + ms;
    while (Atomics.compareExchange(words, word, 0, 1) !== 0) {
      const left = end - Date.now();
      if (left <= 0 || Atomics.wait(words, word, 1, left) === 'timed-out') return false;
    }
    return true;
  };
  const give = (word) => { Atomics.store(words, word, 0); Atomics.notify(words, word); };
  const guarded = (f) => { if (!take(1, 10000)) throw new Error('store stuck'); try { return f(); } finally { give(1); } };
  return {
    lock: (ms) => take(0, ms), unlock: () => give(0),
    read: (half) => guarded(() => { const n = words[2 + half]; return n ? v8.deserialize(Buffer.from(bytes.subarray(half * HALF, half * HALF + n))) : null; }),
    write: (half, b) => guarded(() => { if (b.length > HALF) throw new Error('store full'); b.copy(bytes, half * HALF); words[2 + half] = b.length; })
  };
}

const signed = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (x) => {
  if (typeof x === 'string') return Buffer.from(x, 'utf8');
  if (!x.every((b) => Number.isInteger(b) && b >= -128 && b <= 127)) throw new Error('not signed bytes');
  return Buffer.from(x.map((b) => b & 255));
};
const col = (n) => String.fromCharCode(64 + n);

function makeWorld({ memory } = {}) {
  const store = memory ? sharedStore(memory) : null;
  let opened = false;
  const world = { books: [], mails: [], failShare: false, now: null, url: 'https://script.google.com/macros/s/TEST/exec', holdLock: false };
  let nextId = 100;

  class Range {
    constructor(sheet, r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sheet.maxRows) throw new Error('range outside the sheet: ' + [r, c, nr, nc]);
      Object.assign(this, { sheet, r, c, nr, nc });
    }
    each(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) f(this.r + i, this.c + j, i, j); return this; }
    grid(f) { const g = Array.from({ length: this.nr }, () => []); this.each((r, c, i) => g[i].push(f(r, c))); return g; }
    size(g) { if (g.length !== this.nr || g.some((x) => x.length !== this.nc)) throw new Error('grid does not fit the range'); }
    setNumberFormat(f) { return this.each((r, c) => { this.sheet.formats[r + ',' + c] = f; }); }
    setNumberFormats(g) { this.size(g); return this.each((r, c, i, j) => { this.sheet.formats[r + ',' + c] = g[i][j]; }); }
    setValues(g) { this.size(g); return this.each((r, c, i, j) => this.sheet.put(r, c, g[i][j])); }
    setValue(v) { return this.each((r, c) => this.sheet.put(r, c, v)); }
    setFormula(f) { return this.each((r, c) => { this.sheet.cells[r + ',' + c] = { formula: f, value: f, shown: f }; }); }
    getValues() { return this.grid((r, c) => this.sheet.at(r, c).value); }
    getDisplayValues() { return this.grid((r, c) => this.sheet.at(r, c).shown); }
    getValue() { return this.getValues()[0][0]; }
    insertCheckboxes() { return this.each((r, c) => { this.sheet.boxes[r + ',' + c] = true; if (this.sheet.at(r, c).value === '') this.sheet.put(r, c, false); }); }
    clearContent() { return this.each((r, c) => { delete this.sheet.cells[r + ',' + c]; }); }
    getSheet() { return this.sheet; }
    getRow() { return this.r; }
    getColumn() { return this.c; }
    getNumRows() { return this.nr; }
    getLastRow() { return this.r + this.nr - 1; }
    getLastColumn() { return this.c + this.nc - 1; }
    getDisplayValue() { return this.getDisplayValues()[0][0]; }
    sort(keys) {
      const rows = [];
      for (let i = 0; i < this.nr; i++) rows.push(Array.from({ length: this.nc }, (_, j) => this.sheet.cells[(this.r + i) + ',' + (this.c + j)]));
      rows.sort((a, b) => {
        for (const k of keys) {
          const x = a[k.column - this.c], y = b[k.column - this.c];
          if (!x && !y) continue; if (!x) return 1; if (!y) return -1;
          if (x.shown !== y.shown) return x.shown < y.shown ? -1 : 1;
        }
        return 0;
      });
      return this.each((r, c, i, j) => { if (rows[i][j]) this.sheet.cells[r + ',' + c] = rows[i][j]; else delete this.sheet.cells[r + ',' + c]; });
    }
  }
  for (const m of ['setFontSize', 'setFontWeight', 'setFontWeights', 'setBackground', 'setBackgrounds', 'setWrap', 'setVerticalAlignment']) {
    Range.prototype[m] = function (g) { if (Array.isArray(g)) this.size(g); return this; };
  }

  class Sheet {
    constructor(name) { Object.assign(this, { name, id: nextId++, cells: {}, formats: {}, boxes: {}, maxRows: 1000, rules: [] }); }
    at(r, c) { return this.cells[r + ',' + c] || { value: '', shown: '' }; }
    put(r, c, v) {
      const k = r + ',' + c, f = this.formats[k] || 'General';
      if (v === '' || v === null) { delete this.cells[k]; return; }
      if (v instanceof world.context.Date || v instanceof Date) { this.cells[k] = { value: v, shown: v.toISOString().slice(0, 10) }; return; }
      if (typeof v !== 'string') { this.cells[k] = { value: v, shown: typeof v === 'boolean' ? String(v).toUpperCase() : String(v) }; return; }
      if (v[0] === "'") { this.cells[k] = { value: v.slice(1), shown: v.slice(1) }; return; }
      if (v[0] === '=') { this.cells[k] = { formula: v, value: '#FORMULA', shown: '#FORMULA' }; return; }
      if (f !== '@' && /^\d{4}-\d\d-\d\d$/.test(v)) { this.cells[k] = { value: new world.context.Date(v + 'T00:00:00Z'), shown: v }; return; }
      if (f !== '@' && /^\d\d:\d\d$/.test(v)) { this.cells[k] = { value: new world.context.Date('1899-12-30T' + v + ':21Z'), shown: v }; return; }
      if (f !== '@' && /^[\d.]+(e\d+)?$/i.test(v)) { this.cells[k] = { value: Number(v), shown: String(Number(v)) }; return; }
      this.cells[k] = { value: v, shown: v };
    }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getSheetId() { return this.id; }
    getMaxRows() { return this.maxRows; }
    getLastRow() { return Object.keys(this.cells).reduce((m, k) => Math.max(m, Number(k.split(',')[0])), 0); }
    getRange(...a) { return new Range(this, ...a); }
    insertRowsAfter(after, n) { this.maxRows += n; return this; }
    deleteRow(row) {
      for (const store of [this.cells, this.formats, this.boxes]) {
        const next = {};
        for (const k in store) { const [r, c] = k.split(',').map(Number); if (r !== row) next[(r > row ? r - 1 : r) + ',' + c] = store[k]; }
        for (const k in store) delete store[k];
        Object.assign(store, next);
      }
      this.maxRows--; return this;
    }
    setConditionalFormatRules(r) { this.rules = r; }
    rows() { const n = this.getLastRow(); return n ? this.getRange(1, 1, n, 10).getDisplayValues() : []; }
  }
  for (const m of ['setColumnWidth', 'setFrozenRows', 'hideColumns']) Sheet.prototype[m] = function () { return this; };

  class Book {
    constructor(name) { Object.assign(this, { name, id: 'book' + (world.books.length + 1), sheets: [new Sheet('Sheet1')], viewers: [] }); world.books.push(this); }
    getId() { return this.id; }
    rename(n) { this.name = n; return this; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
    getSheets() { return this.sheets.slice(); }
    getSheetByName(n) { return this.sheets.find((s) => s.name.toLowerCase() === n.toLowerCase()) || null; }
    insertSheet(n, at) { if (this.getSheetByName(n)) throw new Error('name in use'); const s = new Sheet(n); this.sheets.splice(at, 0, s); return s; }
    getSpreadsheetTimeZone() { return 'Asia/Kolkata'; }
    addViewer(e) { if (world.failShare) throw new Error('Invalid email'); this.viewers.push(e); return this; }
  }
  const main = new Book('Family');
  let props = {};
  const open = () => {
    if (store && !opened) {
      const saved = store.read(0);
      if (saved) { nextId = saved.nextId; main.sheets = saved.sheets.map((x) => Object.assign(new Sheet(x.name), x)); nextId = saved.nextId; }
      opened = true;
      known = state();
    }
    return main;
  };
  // Only changes that are still waiting are saved, so a request that has none
  // left cannot put its old copy back over what others saved since.
  let known = null;
  const state = () => v8.serialize({ nextId, sheets: main.sheets.map((x) => ({ ...x, rules: [] })) });
  const publish = () => {
    if (!store || !opened) return;
    const now = state();
    if (!now.equals(known)) { store.write(0, now); known = now; }
  };
  const allProps = () => { if (store) props = store.read(1) || {}; return props; };
  let locked = false;
  const lock = (ms) => {
    if (world.holdLock) return false;
    if (store) return (locked = store.lock(ms));
    return locked ? false : (locked = true);
  };
  const rule = () => { const o = {}; for (const m of ['whenTextEqualTo', 'setBackground', 'setRanges', 'build']) o[m] = () => o; return o; };

  const context = vm.createContext({
    console: { error: (m) => { world.lastError = m; } },
    SpreadsheetApp: {
      getActiveSpreadsheet: open, openById: (id) => (open().id === id ? main : world.books.find((b) => b.id === id)),
      create: (n) => new Book(n), flush: publish, newConditionalFormatRule: rule
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in allProps() ? props[k] : null),
      setProperty: (k, v) => { if (Buffer.byteLength(v) > 9216) throw new Error('property too large'); allProps()[k] = String(v); if (store) store.write(1, v8.serialize(props)); }
    }) },
    LockService: { getScriptLock: () => ({
      tryLock: lock, waitLock(ms) { if (!lock(ms)) throw new Error('lock'); },
      releaseLock() { if (locked && store) store.unlock(); locked = false; }
    }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (a, v) => signed(crypto.createHash(a).update(v).digest()),
      Charset: { UTF_8: 'utf8' }, // the default is US-ASCII, which turns other letters into "?"
      computeHmacSha256Signature: (v, k, set) => signed(crypto.createHmac('sha256', k).update(set ? v : v.replace(/[^\x00-\x7f]/g, '?'), 'utf8').digest()),
      base64Encode: (b) => toBuffer(b).toString('base64'),
      formatDate: (d) => d.toISOString().slice(0, 10),
      newBlob: (b, mime, name) => ({ data: toBuffer(b), mime, name })
    },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (m) => { if (Buffer.byteLength(m.htmlBody) > 200 * 1024) throw new Error('Limit Exceeded: Email Body Size.'); world.mails.push(m); } },
    ScriptApp: { getService: () => ({ getUrl: () => world.url }) },
    HtmlService: { createHtmlOutputFromFile: () => { const o = { setTitle: () => o, addMetaTag: () => o }; return o; } }
  });
  world.context = vm.runInContext('({Date})', context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), context);
  world.sandbox = context; world.main = main; world.open = () => { opened = false; return open(); };
  // Whatever a request leaves unflushed, Google saves when the request ends.
  const execute = (code) => { opened = !store; try { return vm.runInContext(code, context); } finally { publish(); } };
  world.doGet = () => execute('doGet()');
  world.api = (request) => { context.__r = JSON.stringify(request); return JSON.parse(JSON.stringify(execute('api(JSON.parse(__r))'))); };
  world.code = () => main.getSheetByName('Setup').getRange(3, 2).getDisplayValue();
  /** The owner ticks Reset PIN. */
  world.tick = (row = 2) => {
    if (!main.getSheetByName('People').boxes[row + ',4']) throw new Error('no tick box there');
    world.edit('People', row, 4, true);
  };
  world.forget = (key) => { delete allProps()[key]; };
  world.checkNumber = (row = 2) => main.getSheetByName('People').getRange(row, 6).getValue();
  /** A person types in the Google Sheet. */
  world.edit = (sheet, row, column, value) => {
    context.__e = { range: main.getSheetByName(sheet).getRange(row, column).setValue(value) };
    vm.runInContext('onEdit(__e)', context);
  };
  world.props = () => ({ ...allProps() });
  world.shiftClock = (ms) => vm.runInContext('Date.now = (function (f) { return function () { return f() + ' + ms + '; }; })(Date.now)', context);
  return world;
}
module.exports = { makeWorld, newMemory };
