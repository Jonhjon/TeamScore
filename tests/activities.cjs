// Run against a local Realtime Database emulator. Use a fresh namespace for each run.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');


const endpoint = 'http://127.0.0.1:9000';
const ns = 'demo-teamscore-' + Date.now();
const url = key => endpoint + '/' + key + '.json?ns=' + ns;

async function run(browser) {
    const rules = await fetch(url('.settings/rules'), {
        method: 'PUT', headers: { Authorization: 'Bearer owner' },
        body: fs.readFileSync('database.rules.json')
    });
    assert.equal(rules.status, 200, await rules.text());
    const legacy = {name: '舊隊', score: 15, imageUrl: 'https://placehold.co/150'};
    const events = Object.fromEntries(Array.from({length: 11}, (_, i) =>
        ['old' + i, {name: 'old-' + i, endedAt: i + 1, teams: [
            {...legacy, opening: 0, added: 15, deducted: 0}
        ]}]));
    const seed = await fetch(url(''), {
        method: 'PUT', headers: { Authorization: 'Bearer owner' },
        body: JSON.stringify({events, teams: {0: legacy, _logs: {}}})
    });
    assert.equal(seed.status, 200);
    const context = await browser.newContext();
    const errors = [];
    const server = require('node:http').createServer((req,res) => {
        const name = req.url.slice(1);
        if (!/^(index|control|team)\.html$|^js\/(scoring|control)\.js$/.test(name)) return res.writeHead(404).end();
        res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8');
        res.end(fs.readFileSync(name));
    });
    await new Promise(resolve => server.listen(8765, '127.0.0.1', resolve));
    server.unref();
    await context.route('**/firebase-config.js', async route => {
        const source = fs.readFileSync(path.resolve('firebase-config.js'), 'utf8');
        assert.match(source, /databaseURL: "[^"]+"/);
        await route.fulfill({ contentType: 'application/javascript', body: source.replace(
            /databaseURL: "[^"]+"/, 'databaseURL: "' + endpoint + '?ns=' + ns + '"'
        ) });
    });
    await context.route('https://placehold.co/**', route => route.abort());
    if (process.env.SDK_DIR) {
        await context.route('https://www.gstatic.com/firebasejs/**', route => {
            const part = route.request().url().includes('firebase-app') ? 'app' : 'database';
            return route.fulfill({ path: path.resolve(process.env.SDK_DIR, part + '.js') });
        });
    }
    async function open(name) {
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        page.on('pageerror', error => { console.error(error.message); errors.push(error.message); });
        page.on('dialog', dialog => dialog.accept());
        await page.goto('http://127.0.0.1:8765/' + name + '.html');
        return page;
    }
    const admin = await open('control');
    await admin.fill('#admin-pw-input', await admin.evaluate(() => PASSWORDS.admin));
    await admin.click('#login-overlay button');
    await admin.check('#import');
    assert.equal(await admin.inputValue('#team-count'), '1');
    await admin.fill('#event-name', '舊版匯入');
    await admin.click('#create-event');
    await admin.locator('.score-display').filter({hasText: /^15$/}).waitFor();
    await admin.click('#finish-event');
    await admin.locator('#history').getByText('舊版匯入', {exact:true}).waitFor();
    async function start(name, count) {
        await admin.fill('#event-name', name);
        await admin.fill('#team-count', String(count));
        await admin.click('#create-event');
        await admin.locator('.team-card').nth(count - 1).waitFor();
        assert.equal(await admin.locator('.team-card').count(), count);
    }
    await start('上午場', 7);
    const first = await (await fetch(url('activeId'))).json();
    const pathForTeam = 'events/' + first + '/teams/6';
    assert.equal((await fetch(url(pathForTeam), {method:'DELETE'})).status, 401);
    assert.equal((await fetch(url('activeId'), {method:'PUT', body: JSON.stringify('a'.repeat(20))})).status, 401);
    const board = await open('index');
    const team = await open('team');
    await team.locator('#team-grid button').nth(6).click();
    await team.click('.btn-add');
    await admin.locator('.score-display').nth(6).filter({ hasText: /^10$/ }).waitFor();
    await admin.locator('.btn-plus').nth(6).click();
    await board.getByText('20', { exact: true }).first().waitFor();
    await admin.click('#finish-event');
    await admin.locator('#history').getByText('上午場', {exact:true}).waitFor();
    assert.equal((await fetch(url(pathForTeam + '/name'), {method:'PUT', body:'"edit"'})).status, 401);
    await start('下午場', 2);
    await team.locator('#team-grid button').first().waitFor();
    await team.waitForFunction(() => document.querySelectorAll('#team-grid button').length === 2);
    assert.deepEqual(await admin.locator('.score-display').allTextContents(), ['0','0']);
    await admin.locator('#history summary').first().click();
    await admin.locator('#history td').filter({ hasText: /^20$/ }).first().waitFor();
    await admin.locator('.team-name-input').first().fill('晚風');
    await admin.locator('.team-name-input').first().blur();
    await board.getByText('晚風', {exact:true}).waitFor();
    await admin.locator('.btn-plus').first().click();
    await board.getByText('10', {exact:true}).waitFor();
    await admin.click('#reset');
    await admin.locator('#totals').filter({hasText: '實扣 10'}).waitFor();
    await admin.reload();
    await admin.locator('#history').getByText('上午場', {exact:true}).waitFor();
    await admin.click('#history button');
    await admin.locator('#history').getByText('old-0', {exact:true}).waitFor();
    assert.equal(await admin.locator('#history details').count(), 13);
    assert.deepEqual(errors, []);
    console.log('PASS — 7 teams → team and admin score → projector → archive → 2 teams');
}

chromium.launch({executablePath: process.env.CHROME_PATH}).then(async browser => {
    try { await run(browser); } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
