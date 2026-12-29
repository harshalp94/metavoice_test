// Stand-ins for the Google services that Code.gs uses, so that the real
// Code.gs runs in Node. They copy the traits that can break the app: text that
// starts with "=" turns into a formula, a leading apostrophe is dropped, dates
// and times are parsed, and bytes must lie from -128 to 127.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

const signed = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (x) => {
  if (typeof x === 'string') return Buffer.from(x, 'utf8');
  if (!x.every((b) => Number.isInteger(b) && b >= -128 && b <= 127)) throw new Error('not signed bytes');
  return Buffer.from(x.map((b) => b & 255));
};
const col = (n) => String.fromCharCode(64 + n);

function makeWorld() {
  const world = { books: [], mails: [], failEditor: false, now: null, url: 'https://script.google.com/macros/s/TEST/exec', reads: 0 };
  let nextId = 100;

  class Range {
    constructor(sheet, r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sheet.maxRows) throw new Error('range outside the sheet: ' + [r, c, nr, nc]);
      Object.assign(this, { sheet, r, c, nr, nc });
    }
    each(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) f(this.r + i, this.c + j, i, j); return this; }
    grid(f) { const g = Array.from({ length: this.nr }, () => []); this.each((r, c, i) => g[i].push(f(r, c))); world.reads++; return g; }
    size(g) { if (g.length !== this.nr || g.some((x) => x.length !== this.nc)) throw new Error('grid does not fit the range'); }
    setNumberFormat(f) { return this.each((r, c) => { this.sheet.formats[r + ',' + c] = f; }); }
    setNumberFormats(g) { this.size(g); return this.each((r, c, i, j) => { this.sheet.formats[r + ',' + c] = g[i][j]; }); }
    setValues(g) { this.size(g); return this.each((r, c, i, j) => this.sheet.put(r, c, g[i][j])); }
    setValue(v) { return this.each((r, c) => this.sheet.put(r, c, v)); }
    setFormula(f) { return this.each((r, c) => { this.sheet.cells[r + ',' + c] = { formula: f, value: f, shown: f }; }); }
    getValues() { return this.grid((r, c) => this.sheet.at(r, c).value); }
    getDisplayValues() { return this.grid((r, c) => this.sheet.at(r, c).shown); }
    getValue() { return this.getValues()[0][0]; }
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
    constructor(name) { Object.assign(this, { name, id: nextId++, cells: {}, formats: {}, maxRows: 1000, rules: [] }); }
    at(r, c) { return this.cells[r + ',' + c] || { value: '', shown: '' }; }
    put(r, c, v) {
      const k = r + ',' + c, f = this.formats[k] || 'General';
      if (v === '' || v === null) { delete this.cells[k]; return; }
      if (v instanceof world.context.Date || v instanceof Date) { this.cells[k] = { value: v, shown: v.toISOString().slice(0, 10) }; return; }
      if (typeof v !== 'string') { this.cells[k] = { value: v, shown: String(v) }; return; }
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
      for (const store of [this.cells, this.formats]) {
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
    constructor(name) { Object.assign(this, { name, id: 'book' + nextId++, sheets: [new Sheet('Sheet1')], editors: [] }); world.books.push(this); }
    getId() { return this.id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
    getSheets() { return this.sheets.slice(); }
    getSheetByName(n) { return this.sheets.find((s) => s.name.toLowerCase() === n.toLowerCase()) || null; }
    insertSheet(n, at) { if (this.getSheetByName(n)) throw new Error('name in use'); const s = new Sheet(n); this.sheets.splice(at, 0, s); return s; }
    getSpreadsheetTimeZone() { return 'Asia/Kolkata'; }
    addEditor(e) { if (world.failEditor) throw new Error('Invalid email'); this.editors.push(e); return this; }
  }
  const main = new Book('Family');
  const props = {};
  let locked = false;
  const rule = () => { const o = {}; for (const m of ['whenTextEqualTo', 'setBackground', 'setRanges', 'build']) o[m] = () => o; return o; };

  const context = vm.createContext({
    console: { error: (m) => { world.lastError = m; } },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => main, openById: (id) => world.books.find((b) => b.id === id),
      create: (n) => new Book(n), flush() {}, newConditionalFormatRule: rule
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { if (Buffer.byteLength(v) > 9216) throw new Error('property too large'); props[k] = String(v); }
    }) },
    LockService: { getScriptLock: () => ({
      tryLock() { if (locked) return false; locked = true; return true; },
      waitLock() { if (locked) throw new Error('lock'); locked = true; }, releaseLock() { locked = false; }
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
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (m) => world.mails.push(m) },
    ScriptApp: { getService: () => ({ getUrl: () => world.url }) },
    HtmlService: { createHtmlOutputFromFile: () => { const o = { setTitle: () => o, addMetaTag: () => o }; return o; } }
  });
  world.context = vm.runInContext('({Date})', context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), context);
  world.main = main; world.props = props;
  world.doGet = () => vm.runInContext('doGet()', context);
  world.api = (request) => { context.__r = JSON.stringify(request); return JSON.parse(JSON.stringify(vm.runInContext('api(JSON.parse(__r))', context))); };
  world.code = () => main.getSheetByName('Setup').getRange(3, 2).getDisplayValue();
  world.shiftClock = (ms) => vm.runInContext('Date.now = (function (f) { return function () { return f() + ' + ms + '; }; })(Date.now)', context);
  return world;
}
module.exports = { makeWorld };
