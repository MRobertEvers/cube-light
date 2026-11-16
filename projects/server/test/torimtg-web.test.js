const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const { createRoutesTorimtgWeb } = require('../build/src/routes/torimtg-web');

/** @param {string|undefined} directory @param {(base: string) => Promise<void>} body */
async function serving(directory, body) {
    const app = express();
    app.use(createRoutesTorimtgWeb(directory));
    const server = await new Promise((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
    try {
        await body(`http://127.0.0.1:${server.address().port}`);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

test('the torimtg build is served at /torimtg with the types the browser needs', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'torimtg-web-'));
    try {
        fs.writeFileSync(path.join(directory, 'index.html'), '<canvas id="canvas"></canvas>');
        fs.writeFileSync(path.join(directory, 'torimtg.wasm'), Buffer.from([0, 0x61, 0x73, 0x6d]));
        fs.writeFileSync(path.join(directory, 'torimtg.data'), Buffer.from([1, 2, 3]));
        await serving(directory, async (base) => {
            const page = await fetch(`${base}/torimtg/index.html`);
            assert.equal(page.status, 200);
            assert.match(page.headers.get('content-type'), /text\/html/);
            assert.equal(await page.text(), '<canvas id="canvas"></canvas>');
            const wasm = await fetch(`${base}/torimtg/torimtg.wasm`, { method: 'HEAD' });
            assert.equal(wasm.status, 200);
            assert.equal(wasm.headers.get('content-type'), 'application/wasm');
            const data = await fetch(`${base}/torimtg/torimtg.data`);
            assert.equal(data.headers.get('content-type'), 'application/octet-stream');
            assert.equal((await fetch(`${base}/torimtg/missing.js`)).status, 404);
            assert.equal((await fetch(`${base}/torimtg/../package.json`)).status, 404);
        });
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

test('without a build folder the game is not offered', async () => {
    await serving(undefined, async (base) => {
        assert.equal((await fetch(`${base}/torimtg/index.html`, { method: 'HEAD' })).status, 404);
    });
    await serving(path.join(os.tmpdir(), 'torimtg-web-does-not-exist'), async (base) => {
        assert.equal((await fetch(`${base}/torimtg/index.html`, { method: 'HEAD' })).status, 404);
    });
});
