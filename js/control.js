const byId = id => document.getElementById(id);
const date = timestamp => new Date(timestamp).toLocaleString('zh-TW');
let current = null;
let legacy = [];
let historyVersion = 0;

function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

function report(error) {
    console.error('TeamScore', error);
    byId('notice').textContent = '操作未完成，請檢查連線、輸入內容或活動狀態後重試。';
}

async function run(button, action) {
    if (button.disabled) return;
    button.disabled = true;
    byId('notice').textContent = '';
    try {
        await action();
    } catch (error) {
        report(error);
    } finally {
        button.disabled = false;
    }
}

function totals(teams) {
    const sum = key => teams.reduce((n, t) => n + t[key], 0);
    return teams.length + ' 隊　累計加分 ' + sum('added') + '　實扣 ' + sum('deducted') +
        '　總分 ' + sum('score');
}

function result(event) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.append(element('strong', event.name), element('small', date(event.endedAt)),
        element('span', totals(event.teams)));
    const scroll = document.createElement('div');
    const table = document.createElement('table');
    const header = table.insertRow();
    for (const text of ['隊伍', '起始', '加分', '實扣', '最終分數']) header.append(element('th', text));
    for (const team of event.teams) {
        const row = table.insertRow();
        for (const key of ['name', 'opening', 'added', 'deducted', 'score']) {
            row.insertCell().textContent = team[key];
        }
    }
    scroll.append(table);
    details.append(summary, scroll);
    return details;
}

async function historyList(before) {
    const version = ++historyVersion;
    const pageSize = 10;
    const base = db.ref('events').orderByChild('endedAt').startAt(1);
    const query = before ? base.endBefore(before.time, before.id) : base;
    const snap = await query.limitToLast(pageSize + 1).once('value');
    if (version !== historyVersion) return;
    const events = [];
    snap.forEach(child => { events.unshift({ ...child.val(), id: child.key }); });
    const panel = byId('history');
    if (!before) panel.replaceChildren();
    panel.querySelector('button')?.remove();
    const page = events.slice(0, pageSize);
    panel.append(...page.map(result));
    if (!events.length && !before) panel.textContent = '尚無已結束的活動';
    if (events.length > pageSize) {
        const last = page.at(-1);
        const more = element('button', '載入更早的活動');
        more.className = 'btn-action';
        more.onclick = () => run(more, () => historyList({ time: last.endedAt, id: last.id }));
        panel.append(more);
    }
}

function renderLogs(logs) {
    const labels = { score_change: '分數', name_edit: '改名', image_change: '換圖',
        reset_scores: '本場歸零', finish: '結束活動' };
    const entries = Object.values(logs || {}).sort((a, b) => b.timestamp - a.timestamp).slice(0, 80);
    byId('log-entries').replaceChildren(...entries.map(entry => {
        const row = document.createElement('div');
        row.className = 'log-entry';
        const actor = entry.actor === 'admin' ? '總控' : '隊輔';
        const delta = entry.delta == null ? '' : (entry.delta > 0 ? '+' : '') + entry.delta;
        row.append(element('small', date(entry.timestamp)), element('span',
            [actor, entry.teamName, labels[entry.actionType] + delta].filter(Boolean).join('｜')));
        return row;
    }));
    if (!entries.length) byId('log-entries').textContent = '尚無記錄';
}

let editingPhoto = false;

async function adjustPhoto(id, index, selected) {
    if (editingPhoto) return;
    editingPhoto = true;
    let bitmap;
    try {
        const source = current.teams[index].imageUrl;
        const file = selected || await (await fetch(source)).blob();
        Crop.validate(file);
        bitmap = await createImageBitmap(file);
        if (current?.id !== id || current.endedAt) return;
        byId('crop-hint').hidden = Boolean(selected);
        const imageUrl = await Crop.edit(bitmap, current.teams[index].name);
        if (!imageUrl || current?.id !== id || current.endedAt) return;
        await Score.edit(db, id, index, { imageUrl }, source);
    } catch (error) {
        report(error);
        if (!bitmap) byId('notice').textContent = '無法讀取圖片，請選擇 10 MB 以內的 JPG、PNG 或 WebP。';
        if (error.message.startsWith('圖片已變更')) byId('notice').textContent = error.message;
    } finally {
        bitmap?.close();
        editingPhoto = false;
    }
}

function card(id, index) {
    const node = byId('card').content.firstElementChild.cloneNode(true);
    const find = selector => node.querySelector(selector);
    const name = find('.team-name-input');
    name.onchange = () => {
        const restore = () => { if (current?.id === id) name.value = current.teams[index].name; };
        if (!name.value.trim()) return restore();
        Score.edit(db, id, index, { name: name.value }).catch(error => { restore(); report(error); });
    };
    const upload = find('button');
    const file = find('.file-input');
    upload.onclick = () => file.click();
    file.onchange = () => {
        const selected = file.files[0];
        file.value = '';
        if (selected) run(upload, () => adjustPhoto(id, index, selected));
    };
    const reframe = find('.reframe');
    reframe.onclick = () => run(reframe, () => adjustPhoto(id, index));
    const amount = find('.score-delta-input');
    for (const button of node.querySelectorAll('.btn')) {
        const direction = button.classList.contains('btn-plus') ? 1 : -1;
        button.onclick = () => {
            if (amount.reportValidity()) run(button,
                () => Score.change(db, id, index, amount.valueAsNumber * direction, 'admin'));
        };
    }
    return node;
}

function render(event) {
    const changed = event?.id !== current?.id || event?.endedAt !== current?.endedAt;
    if (changed && byId('crop-dialog').open) byId('crop-cancel').click();
    current = event;
    const live = event && !event.endedAt;
    byId('setup').hidden = Boolean(live);
    byId('live').hidden = !live;
    byId('legacy').hidden = Boolean(event) || !legacy.length;
    if (changed) historyList().catch(report);
    renderLogs(event?.logs);
    const cards = byId('cards');
    if (!live) return cards.replaceChildren();
    byId('title').textContent = event.name;
    byId('status').textContent = '進行中 · ' + date(event.createdAt);
    byId('totals').textContent = totals(event.teams);
    if (changed || cards.children.length !== event.teams.length) {
        cards.replaceChildren(...event.teams.map((_, i) => card(event.id, i)));
    }
    event.teams.forEach((team, i) => {
        const node = cards.children[i];
        const name = node.querySelector('.team-name-input');
        if (document.activeElement !== name) name.value = team.name;
        const img = node.querySelector('img');
        node.querySelector('.reframe').hidden = !/^data:image\/(jpeg|png|webp);base64,/.test(team.imageUrl);
        if (img.src !== team.imageUrl) img.src = team.imageUrl;
        node.querySelector('.score-display').textContent = team.score;
        node.querySelector('small').textContent = '累計加分 ' + team.added + '　實扣 ' + team.deducted;
    });
}

async function loadLegacy() {
    const snap = await db.ref('teams').once('value');
    const rows = snap.val() || {};
    legacy = Object.keys(rows).filter(k => /^\d+$/.test(k)).sort((a,b) => Number(a)-Number(b)).map(k => rows[k]);
    byId('legacy').hidden = Boolean(current) || !legacy.length;
}

function initApp() {
    db.ref('.info/connected').on('value', snap => {
        byId('conn-dot').style.background = snap.val() ? '#27ae60' : '#e74c3c';
    });
    Score.watch(db, event => {
        render(event);
        if (!event) {
            loadLegacy().catch(report);
            historyList().catch(report);
        }
    }, report);
    byId('import').onchange = () => {
        byId('team-count').disabled = byId('import').checked;
        if (byId('import').checked) byId('team-count').value = legacy.length;
    };
    byId('create-form').onsubmit = e => {
        e.preventDefault();
        if (current && !current.endedAt) return;
        run(byId('create-event'), async () => {
            const old = !current && byId('import').checked ? legacy : undefined;
            await Score.create(db, byId('event-name').value, byId('team-count').valueAsNumber, old);
            byId('create-form').reset();
            byId('team-count').disabled = false;
        });
    };
    byId('finish-event').onclick = () => {
        const id = current.id;
        if (confirm('結束「' + current.name + '」？成績保存後無法修改。')) {
            run(byId('finish-event'), () => Score.finish(db, id));
        }
    };
    byId('reset').onclick = () => {
        const id = current.id;
        if (confirm('本場所有分數歸零？現有分數會列入實扣，保留累計加分與紀錄。')) {
            run(byId('reset'), () => Score.reset(db, id));
        }
    };
}

checkAuth();
