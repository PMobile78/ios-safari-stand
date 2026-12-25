// node fonts.mjs <simulator udid> <out dir>
// Opens site/fonts.html in Safari three times, saves what the page measured and a screenshot of each view.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const [udid, out] = process.argv.slice(2);
const PORT = 8080;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
let report = null;
let token = '';

createServer((req, res) => {
    if (req.method === 'POST') {
        let body = '';
        req.on('data', (part) => { body += part; });
        req.on('end', () => {
            res.end();
            const got = JSON.parse(body);
            if (token && got.query.includes(token)) report = got;
        });
        return;
    }
    const path = req.url.split('?')[0];
    const file = join('site', path);
    if (path.includes('..') || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'text/plain', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
}).listen(PORT);

const all = {};
for (const view of ['latin', 'cyr', 'latinext', 'ui']) {
    report = null;
    token = `t=${Date.now()}`;
    // A simulator that has just booted answers slowly, and its first Safari can swallow the address.
    for (let i = 0; i < 5 && !report; i += 1) {
        await run('xcrun', ['simctl', 'openurl', udid, `http://localhost:${PORT}/fonts.html?view=${view}&${token}`])
            .catch((error) => console.log(`openurl: ${`${error.stderr || error.message}`.trim().split('\n').at(-1)}`));
        for (let wait = 0; wait < 450 && !report; wait += 1) await sleep(100);
    }
    if (!report) { console.log(`${view}: the page did not report`); continue; }
    await sleep(1500);
    await run('xcrun', ['simctl', 'io', udid, 'screenshot', join(out, `fonts-${view}.png`)]).catch((error) => console.log(`screenshot failed: ${error.message}`));
    all[view] = report;
    console.log(`${view}: reported`);
}
const last = all.ui ?? Object.values(all)[0];
if (last) {
    writeFileSync(join(out, 'fonts.json'), JSON.stringify(last, null, 1));
    console.log(last.ua);
    for (const [name, kinds] of Object.entries(last.m)) console.log(name, JSON.stringify(kinds));
    console.log(last.faces.join('\n'));
}
process.exit(last ? 0 : 1);
