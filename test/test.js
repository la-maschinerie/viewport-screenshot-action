'use strict';
// Offline tests: a fake Apify API on localhost. Run: node test/test.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const assert = require('assert');

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
let mode = 'ok';
let last = null;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.startsWith('/img/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    last = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') };
    if (mode === 'unauthorized') { res.writeHead(401); return res.end('{"error":{"message":"bad token"}}'); }
    const base = `http://127.0.0.1:${server.address().port}`;
    const f = (format, breite, hoehe, scroll) => ({ format, breite, hoehe, httpStatus: 200, seitlichesScrollen: scroll, inhaltsbreite: scroll ? breite + 200 : breite, bildAdresse: `${base}/img/${format}` });
    const formate = [f('handy', 390, 844, mode === 'overflow'), f('tablet', 768, 1024, false), f('desktop', 1440, 900, false), f('desktop-gross', 1728, 1117, false)];
    if (mode === 'incomplete') { formate[1] = { format: 'tablet', breite: 768, hoehe: 1024, fehler: 'Timeout' }; }
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([{ url: last.body.url, erfolgreich: mode !== 'incomplete', formate }]));
  });
});

function run(inputs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vsc-'));
  const env = { PATH: process.env.PATH, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: path.join(dir, 'out'), GITHUB_STEP_SUMMARY: path.join(dir, 'sum'), VIEWPORT_CHECK_API_BASE: `http://127.0.0.1:${server.address().port}` };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env });
    let log = '';
    p.stdout.on('data', (d) => { log += d; });
    p.stderr.on('data', (d) => { log += d; });
    p.on('close', (code) => {
      const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
      const out = Object.fromEntries(read(env.GITHUB_OUTPUT).trim().split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
      resolve({ code, log, out, summary: read(env.GITHUB_STEP_SUMMARY), dir: path.join(dir, inputs['output-dir'] || 'viewport-screenshots') });
    });
  });
}

const cases = [
  ['no token: skipped with warning, exit 0', async () => {
    const r = await run({ url: 'https://example.com' });
    assert.strictEqual(r.code, 0); assert.strictEqual(r.out.status, 'skipped'); assert.match(r.log, /::warning/);
  }],
  ['clean page: passed, four PNG files, token sent as header, inputs mapped', async () => {
    mode = 'ok';
    const r = await run({ url: 'https://example.com', 'apify-token': 'tok123', 'full-page': 'true', 'wait-seconds': '3' });
    assert.strictEqual(r.code, 0, r.log); assert.strictEqual(r.out.status, 'passed'); assert.strictEqual(r.out.overflow, 'false');
    assert.strictEqual(last.auth, 'Bearer tok123');
    assert.deepStrictEqual(last.body, { url: 'https://example.com', ganzeSeite: true, wartezeitSekunden: 3 });
    assert.match(last.url, /^\/acts\/lamaschinerie~vier-formate-screenshot\/run-sync-get-dataset-items/);
    const files = fs.readdirSync(r.dir).sort();
    assert.deepStrictEqual(files, ['desktop-1440x900.png', 'desktop-gross-1728x1117.png', 'handy-390x844.png', 'report.json', 'tablet-768x1024.png']);
    assert.match(r.summary, /Wide desktop/); assert.match(r.summary, /not been reviewed by a person/);
  }],
  ['sideways scrolling: step fails, status overflow', async () => {
    mode = 'overflow';
    const r = await run({ url: 'https://example.com', 'apify-token': 't' });
    assert.strictEqual(r.code, 1); assert.strictEqual(r.out.status, 'overflow'); assert.strictEqual(r.out.overflow, 'true');
    assert.match(r.summary, /scrolls sideways/);
  }],
  ['sideways scrolling with fail-on-overflow false: exit 0', async () => {
    mode = 'overflow';
    const r = await run({ url: 'https://example.com', 'apify-token': 't', 'fail-on-overflow': 'false' });
    assert.strictEqual(r.code, 0); assert.strictEqual(r.out.status, 'overflow');
  }],
  ['incomplete check: failed, exit 1', async () => {
    mode = 'incomplete';
    const r = await run({ url: 'https://example.com', 'apify-token': 't' });
    assert.strictEqual(r.code, 1); assert.strictEqual(r.out.status, 'failed'); assert.match(r.summary, /not captured: Timeout/);
  }],
  ['refused token: failed, token never printed', async () => {
    mode = 'unauthorized';
    const r = await run({ url: 'https://example.com', 'apify-token': 'secret-xyz' });
    assert.strictEqual(r.code, 1); assert.match(r.log, /refused the token/);
    assert.strictEqual(r.log.split('secret-xyz').length - 1, 1, 'token only in the add-mask line');
  }],
  ['invalid wait-seconds: failed before any call', async () => {
    last = null;
    const r = await run({ url: 'https://example.com', 'apify-token': 't', 'wait-seconds': '11' });
    assert.strictEqual(r.code, 1); assert.strictEqual(last, null);
  }],
];

server.listen(0, '127.0.0.1', async () => {
  let failed = 0;
  for (const [name, fn] of cases) {
    try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
  }
  server.close();
  console.log(`${cases.length - failed}/${cases.length} passed`);
  process.exitCode = failed ? 1 : 0;
});
