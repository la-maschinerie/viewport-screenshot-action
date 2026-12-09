'use strict';
// 4-Viewport Screenshot Check. No dependencies: Node 24 built-ins only.
const fs = require('fs');
const path = require('path');

const ACTOR = 'lamaschinerie~vier-formate-screenshot';
const API = 'https://api.apify.com/v2';
const VIEWPORTS = { handy: 'Phone', tablet: 'Tablet', desktop: 'Desktop', 'desktop-gross': 'Wide desktop' };

function input(name, fallback = '') {
  const v = process.env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}
function bool(name, fallback) {
  const v = input(name, String(fallback)).toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new Error(`Input "${name}" must be true or false, got "${v}".`);
}
function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}
function summary(md) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
}
function esc(s) {
  return String(s ?? '').replace(/[|\r\n<>]/g, ' ').slice(0, 120);
}

async function main() {
  const outDir = path.resolve(process.env.GITHUB_WORKSPACE || process.cwd(), input('output-dir', 'viewport-screenshots'));
  setOutput('screenshots-dir', outDir);
  const token = input('apify-token');
  if (!token) {
    // Pull requests from forks get no secrets. Skip visibly instead of failing or guessing.
    console.log('::warning title=4-Viewport Screenshot Check::No Apify token, check skipped. Set the apify-token input from a repository secret. Pull requests from forks do not receive secrets.');
    setOutput('status', 'skipped');
    setOutput('overflow', 'false');
    summary('### 4-Viewport Screenshot Check\nSkipped: no Apify token was available to this run.');
    return 0;
  }
  console.log(`::add-mask::${token}`);

  const url = input('url');
  if (!url) throw new Error('Input "url" is required.');
  const fullPage = bool('full-page', false);
  const failOnOverflow = bool('fail-on-overflow', true);
  const wait = Number(input('wait-seconds', '1'));
  if (!Number.isInteger(wait) || wait < 0 || wait > 10) throw new Error('Input "wait-seconds" must be a whole number from 0 to 10.');
  const timeout = Number(input('timeout-seconds', '240'));
  if (!Number.isInteger(timeout) || timeout < 30 || timeout > 300) throw new Error('Input "timeout-seconds" must be a whole number from 30 to 300.');

  const api = process.env.VIEWPORT_CHECK_API_BASE || API; // only for the offline tests
  const headers = { Authorization: `Bearer ${token}` };
  console.log(`Checking ${url} in four viewports on Apify …`);
  const res = await fetch(`${api}/acts/${ACTOR}/run-sync-get-dataset-items?timeout=${timeout}&format=json`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, ganzeSeite: fullPage, wartezeitSekunden: wait }),
    signal: AbortSignal.timeout((timeout + 30) * 1000),
  });
  const text = await res.text();
  let items = null;
  try { items = JSON.parse(text); } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) throw new Error(`Apify refused the token (HTTP ${res.status}). Check the apify-token secret.`);
  const row = Array.isArray(items) ? items[0] : null;
  if (!row) {
    const msg = items && items.error ? items.error.message : text.slice(0, 200);
    throw new Error(`The check did not return a report (HTTP ${res.status}). ${msg}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(row, null, 2));
  const formate = Array.isArray(row.formate) ? row.formate : [];
  const lines = [];
  for (const f of formate) {
    let file = '';
    if (f.bildAdresse) {
      const img = await fetch(f.bildAdresse, { headers, signal: AbortSignal.timeout(60000) });
      if (img.ok) {
        file = `${f.format}-${f.breite}x${f.hoehe}.png`;
        fs.writeFileSync(path.join(outDir, file), Buffer.from(await img.arrayBuffer()));
      }
    }
    const name = VIEWPORTS[f.format] || esc(f.format);
    const state = f.fehler ? `not captured: ${esc(f.fehler)}` : f.seitlichesScrollen ? `**scrolls sideways** (content ${f.inhaltsbreite}px wide)` : 'no sideways scrolling';
    lines.push(`| ${name} | ${f.breite}×${f.hoehe} | ${f.httpStatus ?? ''} | ${state} | ${file || '–'} |`);
    console.log(`${name.padEnd(13)} ${f.breite}x${f.hoehe}  ${f.fehler ? 'NOT CAPTURED' : f.seitlichesScrollen ? 'SCROLLS SIDEWAYS' : 'ok'}`);
  }
  const overflow = formate.some((f) => f.seitlichesScrollen === true);
  const complete = row.erfolgreich === true && formate.length === 4;
  const status = !complete ? 'failed' : overflow ? 'overflow' : 'passed';
  setOutput('status', status);
  setOutput('overflow', String(overflow));
  summary([
    '### 4-Viewport Screenshot Check',
    `Page: ${esc(row.url || url)}`,
    '',
    '| Viewport | Size | HTTP | Sideways scrolling | File |',
    '|---|---|---|---|---|',
    ...lines,
    '',
    'Automatic check of sideways scrolling only. The screenshots have not been reviewed by a person: look at them before you rely on the layout.',
    `Files: \`${path.relative(process.env.GITHUB_WORKSPACE || process.cwd(), outDir) || '.'}\` (upload them with actions/upload-artifact to keep them).`,
  ].join('\n'));

  if (!complete) {
    console.log(`::error title=4-Viewport Screenshot Check::Not all four screenshots could be taken.${row.fehler ? ' ' + esc(row.fehler) : ''} Apify does not charge for incomplete checks.`);
    return 1;
  }
  if (overflow && failOnOverflow) {
    console.log('::error title=4-Viewport Screenshot Check::The page scrolls sideways in at least one viewport. See the job summary.');
    return 1;
  }
  return 0;
}

main().then((code) => { process.exitCode = code; }, (e) => {
  console.log(`::error title=4-Viewport Screenshot Check::${String(e && e.message || e).replace(/\r?\n/g, ' ')}`);
  setOutput('status', 'failed');
  process.exitCode = 1;
});
