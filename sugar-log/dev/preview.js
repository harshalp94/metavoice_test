// Shows the app at http://localhost:8123 with the real Code.gs running against
// the stand-in Google services. Nothing is kept once it stops.
//   node dev/preview.js
const http = require('http'), fs = require('fs'), path = require('path');
const { makeWorld } = require('./fake-google');
const shim = `<script>
window.google = { script: {
  url: { getLocation: (f) => setTimeout(() => f({ parameter: Object.fromEntries(new URLSearchParams(location.search)) }), 0) },
  get run() { let ok, bad; const o = {
    withSuccessHandler(f) { ok = f; return o; }, withFailureHandler(f) { bad = f; return o; },
    api(r) { fetch('/api', { method: 'POST', body: JSON.stringify(r) }).then((x) => x.json()).then(ok, bad); }
  }; return o; }
} };
</script>`;
function serve(port) {
  const world = makeWorld(); world.doGet();
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      let body = ''; req.on('data', (d) => { body += d; });
      req.on('end', () => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(world.api(JSON.parse(body)))); });
      return;
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(__dirname, '..', 'Index.html'), 'utf8').replace('<head>', () => '<head>' + shim));
  });
  return new Promise((done) => server.listen(port, () => done({ world, server, port: server.address().port })));
}
module.exports = { serve };
if (require.main === module) serve(8123).then(({ world }) => console.log('http://localhost:8123/?code=' + world.code()));
