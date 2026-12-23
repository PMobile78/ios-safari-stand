// node drive.mjs <simulator udid> <out dir> [scenario ...]
// Serves the page to Safari in a booted simulator, touches the screen and takes screenshots. The page
// reports where its buttons are, so nothing here depends on the simulator's accessibility.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const [udid, out, ...only] = process.argv.slice(2);
const PORT = 8080;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

let page = null; // the latest report of the page that is being tested
let query = ''; // reports of the tabs left behind are dropped
let scenario = 'start';
let step = 0;
let webTop = 47; // where the page starts on the screen, measured by the first touch

const note = (text) => {
    console.log(`${scenario} ${text}`);
    appendFileSync(join(out, 'steps.log'), `${Date.now() / 1000} ${scenario} ${text}\n`);
};

const types = { '.html': 'text/html', '.js': 'text/javascript' };
createServer((req, res) => {
    if (req.method === 'POST') {
        let body = '';
        req.on('data', (part) => { body += part; });
        req.on('end', () => {
            res.end();
            const report = JSON.parse(body);
            if (!query || !report.query.includes(query)) return;
            appendFileSync(join(out, 'page.log'), `${JSON.stringify(report)}\n`);
            if (!page || report.at >= page.at) page = report;
        });
        return;
    }
    const path = req.url.split('?')[0];
    const file = join('site', path === '/' ? 'index.html' : path);
    if (path.includes('..') || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'text/plain', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
}).listen(PORT);

const until = async (test, what, ms = 10000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (test()) return true;
        await sleep(100);
    }
    note(`GAVE UP WAITING for ${what}`);
    return false;
};

// On a slow machine axe often gives up before it has sent anything, and says so: then it is safe to repeat.
// A touch counts once the page has seen it.
const touchScreen = async (...args) => {
    const seen = page?.touch.count ?? 0;
    for (let i = 1; i <= 12; i += 1) {
        let refused = '';
        await run('axe', [...args.map(String), '--udid', udid], { timeout: 40000 })
            .catch((error) => { refused = `${error.stderr || error.message}`.trim().split('\n')[0]; });
        for (let wait = 0; wait < 15 && (page?.touch.count ?? 0) === seen; wait += 1) await sleep(100);
        if ((page?.touch.count ?? 0) > seen) { if (i > 1) note(`touched on attempt ${i}`); return; }
        // After a gesture it could not finish, axe sends nothing more until its record of that is deleted.
        const record = refused.match(/then delete (\/\S+?)[.,;]?(?:\s|$)/)?.[1];
        if (record) { rmSync(record, { force: true }); note('axe was locked after an unfinished gesture: unlocked'); }
        else if (refused && !refused.includes('No input was sent')) note(`axe ${args[0]}: ${refused.slice(0, 200)}`);
        await sleep(500);
    }
    note(`NO TOUCH reached the page: ${args.join(' ')}`);
};

// The keyboard and the bar above it belong to iOS, the page does not see those touches: wait for their effect.
const tapKey = async (x, y, effect) => {
    for (let i = 0; i < 12; i += 1) {
        await run('axe', ['tap', '-x', `${x}`, '-y', `${y}`, '--udid', udid], { timeout: 40000 }).catch(() => {});
        for (let wait = 0; wait < 12 && !effect(); wait += 1) await sleep(100);
        if (effect()) return true;
        await sleep(400);
    }
    note(`no effect from the key at ${x},${y}`);
    return false;
};

const shot = async (name) => {
    step += 1;
    const file = `${scenario}-${String(step).padStart(2, '0')}-${name}`;
    note(`shot ${file}`);
    await run('xcrun', ['simctl', 'io', udid, 'screenshot', join(out, `${file}.png`)]).catch((error) => note(`screenshot failed: ${error.message}`));
};

const drag = async (from, to, x = 195) => {
    await touchScreen('swipe', '--start-x', x, '--start-y', from, '--end-x', x, '--end-y', to, '--duration', 0.6, '--delta', 8);
    await sleep(1100);
    note(`drag ${from} -> ${to}: moves ${page.touch.moves}, cancelled ${page.touch.cancelled}, page moved ${page.vv.top}, scrollY ${page.scrollY}`);
};

const tap = async (name) => {
    if (!await until(() => page?.targets?.[name], `"${name}" on the page`)) { await shot('not-found'); return; }
    await sleep(400); // let the window finish opening
    const { targets, vv } = page;
    // Safari counts an element's place from the visible area, not from the page under the keyboard.
    const x = Math.round(targets[name][0] * vv.scale);
    const y = Math.round(targets[name][1] * vv.scale + webTop);
    note(`tap ${name} at ${x},${y}`);
    await touchScreen('tap', '-x', x, '-y', y);
};

const keyboard = async () => {
    await until(() => page.vv.height < page.clientHeight - 100, 'the keyboard', 8000);
    await sleep(900);
    note(`keyboard: visible ${page.vv.height} of ${page.clientHeight}, innerHeight ${page.innerHeight}, page moved ${page.vv.top}, scale ${page.vv.scale}`);
};

const open = async (name, params) => {
    scenario = name;
    step = 0;
    page = null;
    query = `t=${Date.now()}`;
    // A simulator that has just booted answers slowly, and its first Safari can swallow the address.
    for (let i = 0; i < 5 && !page?.targets?.['Rename label']; i += 1) {
        await run('xcrun', ['simctl', 'openurl', udid, `http://localhost:${PORT}/?${params}&${query}`])
            .catch((error) => note(`openurl: ${`${error.stderr || error.message}`.trim().split('\n').at(-1)}`));
        await until(() => page?.targets?.['Rename label'], 'the page', 45000);
    }
    if (!page) throw new Error('the page did not open');
    await sleep(700);
};

const measureTop = async () => {
    await open('start', 'fix=0');
    await shot('page');
    await touchScreen('tap', '-x', 195, '-y', 560);
    if (await until(() => page.touch.start, 'the first touch', 15000)) webTop = Math.round(560 - page.touch.start[1]);
    note(`the page starts at ${webTop}; page ${page?.clientHeight}, 100vh gives ${page?.scrollHeight}`);
    await shot('touched');
};

// The window from the ticket: the keyboard comes up by itself, then the page is dragged both ways.
const labelWindow = (params, openWindow) => async () => {
    await openWindow();
    await keyboard();
    await shot('keyboard');
    await drag(330, 80);
    await shot('dragged-up');
    await drag(360, 100);
    await shot('dragged-up-again');
    await drag(150, 380);
    await shot('dragged-down');
    await typeText();
    await shot('typed');
    await tap('title');
    await sleep(1500);
    await shot('keyboard-hidden');
    await tap(scenario.endsWith('create') ? 'label_name' : 'rename_label_name');
    await keyboard();
    await shot('field-tapped');
    await drag(360, 100);
    await shot('field-tapped-dragged-up');
    await tap('Cancel');
    await sleep(1500);
    await shot('closed');
};

// Q, W, E on the keyboard: Safari moves the page to the caret as one types.
const typeText = async () => {
    for (const x of [24, 64, 103]) {
        const before = page.value;
        await tapKey(x, 583, () => page.value !== before);
    }
    await sleep(600);
    note(`typed "${page.value}": page moved ${page.vv.top}, scrollY ${page.scrollY}`);
};

// The arrow to the next field in the bar above the keyboard.
const nextField = async () => {
    const before = page.focus;
    await tapKey(...(process.env.RUNTIME?.includes('iOS-18') ? [67, 488] : [94, 476]), () => page.focus !== before);
    await sleep(900);
    note(`next field ${before} -> ${page.focus} at ${JSON.stringify(page.field)}: page moved ${page.vv.top}, scrollY ${page.scrollY}`);
};

const rename = () => tap('Rename label');
const create = async () => { await tap('menu'); await sleep(600); await tap('Create label'); };

// The finger is quicker than the keyboard: it swipes from the moment the field has focus.
const quick = async () => {
    await rename();
    await until(() => page.focus === 'rename_label_name', 'the field in focus', 60000);
    for (let i = 0; i < 3; i += 1) await drag(360, 100);
    await shot('dragged-at-once');
    await keyboard();
    await shot('keyboard');
    await tap('Cancel');
    await sleep(1500);
    note(`closed: page moved ${page.vv.top}, scrollY ${page.scrollY}`);
    await shot('closed');
};

const form = async () => {
    await tap('Open form');
    await sleep(900);
    await shot('open');
    await tap('field_8');
    await keyboard();
    await shot('low-field');
    await tap('field_7');
    await sleep(1300);
    await shot('field-above');
    for (let i = 0; i < 3; i += 1) await nextField();
    await shot('next-fields');
    for (let i = 0; i < 3; i += 1) await drag(330, 180);
    await shot('scrolled-to-the-end');
    await drag(330, 180);
    await shot('dragged-at-the-end');
};

const drawer = async () => {
    await tap('menu');
    await sleep(600);
    await tap('search_labels');
    await keyboard();
    await shot('keyboard');
    for (let i = 0; i < 4; i += 1) await drag(380, 160, 120);
    await shot('scrolled');
    await drag(380, 160, 350);
    await shot('dragged-beside');
};

const tall = async () => {
    await tap('Open tall');
    await sleep(500);
    await tap('tall_5');
    await keyboard();
    await shot('keyboard');
    await drag(300, 140);
    await shot('scrolled');
};

const full = async () => {
    await tap('Open full');
    await sleep(500);
    await tap('full_search');
    await keyboard();
    await shot('keyboard');
    await drag(380, 160);
    await shot('scrolled');
};

const sheet = async () => {
    await tap('Open sheet');
    await keyboard();
    await shot('keyboard');
    await drag(330, 80);
    await shot('dragged-up');
    await drag(150, 380);
    await shot('dragged-down');
};

// A long press on the text and a drag: this is how the caret is put inside a word on an iPhone.
const caret = async () => {
    await rename();
    await keyboard();
    await typeText();
    await tapKey(195, 640, () => page.value.endsWith(' ')); // the space ends the word, so nothing is corrected later
    note(`typed "${page.value}", caret ${page.caret}`);
    const y = Math.round((page.field.top + page.field.bottom) / 2 + webTop);
    const left = Math.round(page.fieldLeft);
    for (const [name, from, to] of [['to the start', left + 42, left + 4], ['to the end', left + 14, left + 90]]) {
        await touchScreen('drag', '--start-x', from, '--start-y', y, '--end-x', to, '--end-y', y, '--hold', 0.9, '--duration', 0.8);
        await sleep(900);
        note(`caret dragged ${name}: ${page.caret} in "${page.value}", moves ${page.touch.moves}, cancelled ${page.touch.cancelled}, page moved ${page.vv.top}`);
        await shot(`caret-${name.replaceAll(' ', '-')}`);
    }
};

// The keyboard is closed with the tick in its bar, then a field at the bottom of the form is touched.
const tick = async () => {
    await tap('Open form');
    await sleep(900);
    await tap('field_3');
    await keyboard();
    await tapKey(...(process.env.RUNTIME?.includes('iOS-18') ? [347, 486] : [343, 476]), () => page.vv.height > page.clientHeight - 50);
    await sleep(1500);
    note(`closed with the tick: focus ${page.focus}, page moved ${page.vv.top}, scrollY ${page.scrollY}`);
    await tap('field_8');
    await keyboard();
    note(`the low field after that: focus ${page.focus} at ${JSON.stringify(page.field)}, page moved ${page.vv.top}, scrollY ${page.scrollY}`);
    await shot('low-field-after-the-tick');
};

// The ones that matter most come first.
const scenarios = {
    'after-tick': ['fix=1', tick],
    'before-caret': ['fix=0', caret],
    'after-caret': ['fix=1', caret],
    'before-rename': ['fix=0', labelWindow('fix=0', rename)],
    'after-rename': ['fix=1', labelWindow('fix=1', rename)],
    'before-quick': ['fix=0', quick],
    'after-quick': ['fix=1', quick],
    'before-create': ['fix=0', labelWindow('fix=0', create)],
    'after-create': ['fix=1', labelWindow('fix=1', create)],
    'after-form': ['fix=1', form],
    'after-drawer': ['fix=1', drawer],
    'nofocus-form': ['fix=1&focus=0', form],
    'before-form': ['fix=0', form],
    'dim-rename': ['fix=1&dim=1', labelWindow('fix=1&dim=1', rename)],
    'after-tall': ['fix=1', tall],
    'after-full': ['fix=1', full],
    'before-sheet': ['fix=0', sheet],
    'after-sheet': ['fix=1', sheet],
};

// While it waits for a command, axe keeps its connection to the simulator open for the calls above.
spawn('axe', ['serve', '--udid', udid], { stdio: ['pipe', 'ignore', 'ignore'] }).on('error', () => {});
await measureTop();
for (const name of only.length ? only : Object.keys(scenarios)) {
    const [params, play] = scenarios[name];
    try {
        await open(name, params);
        await play();
    } catch (error) {
        note(`FAILED: ${error.stack}`);
        await shot('failed');
    }
}
process.exit(0);
