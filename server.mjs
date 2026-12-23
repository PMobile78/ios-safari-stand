// Serves the built page and writes what it reports: node server.mjs <site dir> <log file> [port]
import { createServer } from 'node:http';
import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const [site, log, port = '8080'] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

createServer((req, res) => {
    if (req.method === 'POST') {
        let body = '';
        req.on('data', (part) => { body += part; });
        req.on('end', () => {
            appendFileSync(log, `${JSON.stringify({ at: Date.now() / 1000, ...JSON.parse(body) })}\n`);
            res.end();
        });
        return;
    }
    const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    const file = join(site, path === '/' ? 'index.html' : path);
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
}).listen(Number(port), () => console.log(`http://localhost:${port}`));
