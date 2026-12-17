const Score = require('./scoring');

test.each([0, -1, 1.5, 33, NaN, '2'])('拒絕隊伍數量 %p', async count => {
    const db = { ref: jest.fn() };
    await expect(Score.create(db, '活動', count)).rejects.toThrow();
    expect(db.ref).not.toHaveBeenCalled();
});

// All references share the same store, like separate clients of one database.
function fakeDb() {
    let rows = {};
    let key = 0;
    const listeners = new Map();
    const read = path => rows[path] ?? null;
    const snapshot = path => ({ val: () => read(path) });
    const ref = (path = '') => ({
        push: () => ({ key: 'key' + ++key }),
        once: async () => snapshot(path),
        on: (type, fn, error) => listeners.set(path, { fn, error }),
        off: (type, fn) => {
            if (!fn || listeners.get(path)?.fn === fn) listeners.delete(path);
        },
        update: async changes => {
            if (path) throw new Error('Expected atomic root update');
            rows = { ...rows, ...changes };
        },
        transaction: async run => {
            const result = run(read(path));
            if (result === undefined) return { committed: false, snapshot: snapshot(path) };
            rows = { ...rows, [path]: result };
            return { committed: true, snapshot: snapshot(path) };
        }
    });
    return { ref, read, listeners, event: id => read('events/' + id) };
}

test.each(['', '   ', '超'.repeat(61)])('拒絕活動名稱 %p', async name => {
    const db = fakeDb();
    await expect(Score.create(db, name, 5)).rejects.toThrow();
    expect(db.read('activeId')).toBeNull();
});

test.each([1, 5, 7, 32])('為 %i 隊建立獨立活動', async count => {
    const db = fakeDb();
    const id = await Score.create(db, '  夏令營  ', count);
    const event = db.event(id);
    expect(db.read('activeId')).toBe(id);
    expect(event.name).toBe('夏令營');
    expect(event.createdAt).toBeTruthy();
    expect(event.teams).toHaveLength(count);
    expect(new Set(event.teams.map(t => t.name)).size).toBe(count);
    for (const team of event.teams) {
        expect(team).toMatchObject({ score: 0, added: 0, deducted: 0 });
    }
});

test('舊版資料匯入後保留起始分數', async () => {
    const db = fakeDb();
    const legacy = [{ name: '百合', score: 30, imageUrl: 'https://example.org/image.png' }];
    const id = await Score.create(db, '舊活動', 1, legacy);
    expect(db.event(id).teams[0]).toMatchObject(legacy[0]);
    await Score.change(db, id, 0, 10, 'team');
    expect(db.event(id).teams[0].score).toBe(40);
    expect(legacy[0].score).toBe(30);
});

test('扣分以實際扣除數量入帳，歸零仍保留累計；不更動之前的快照', async () => {
    const db = fakeDb();
    const id = await Score.create(db, '闖關', 2);
    const start = db.event(id);
    await Score.change(db, id, 0, 17, 'team');
    await Score.change(db, id, 0, -24, 'admin');
    const after = db.event(id);
    expect(after.teams[0]).toMatchObject({ score: 0, added: 17, deducted: 17 });
    expect(Object.values(after.logs)).toEqual(expect.arrayContaining([
        expect.objectContaining({ teamIndex: 0, delta: 17, actor: 'team' }),
        expect.objectContaining({ teamIndex: 0, delta: -17, actor: 'admin' })
    ]));
    await Score.change(db, id, 0, 9, 'admin');
    await Score.change(db, id, 1, 5, 'team');
    await Score.reset(db, id);
    expect(db.event(id).teams[0]).toMatchObject({ score: 0, added: 26, deducted: 26 });
    expect(db.event(id).teams[1]).toMatchObject({ score: 0, added: 5, deducted: 5 });
    expect(start.teams[0]).toMatchObject({ score: 0, added: 0, deducted: 0 });
    expect(Object.values(after.logs)).toHaveLength(2);
});

test('同名活動互不影響，結束後舊視窗無法寫入', async () => {
    const db = fakeDb();
    const id = await Score.create(db, '大地遊戲', 6);
    const imageUrl = 'data:image/jpeg;base64,YWJj';
    await Score.edit(db, id, 5, { name: '月光' });
    await Score.edit(db, id, 5, { imageUrl });
    await Score.change(db, id, 5, 999999, 'team');
    await Score.finish(db, id);
    const archived = structuredClone(db.event(id));
    expect(archived.endedAt).toBeTruthy();
    expect(archived.teams[5]).toMatchObject({ name: '月光', score: 999999, imageUrl });
    const next = await Score.create(db, '大地遊戲', 1);
    expect(next).not.toBe(id);
    await expect(Score.change(db, id, 0, 5, 'team')).rejects.toThrow();
    await expect(Score.edit(db, id, 0, { name: '改名' })).rejects.toThrow();
    await expect(Score.reset(db, id)).rejects.toThrow();
    await expect(Score.finish(db, id)).rejects.toThrow();
    expect(db.event(id)).toEqual(archived);
    expect(db.event(next).teams[0].score).toBe(0);
});

test('不存在的活動不得新增分數', async () => {
    const db = fakeDb();
    await expect(Score.change(db, 'missing', 0, 1, 'team')).rejects.toThrow();
    expect(db.event('missing')).toBeNull();
});

test.each([
    [0, 0, 'team'], [0, 1000000, 'admin'], [0, -1000000, 'team'],
    [0, 1.5, 'admin'], [0, NaN, 'team'], [0, 5, 'guest'],
    [-1, 1, 'admin'], [1, 1, 'team'], [0.5, 2, 'team']
])('拒絕計分參數 %p %p %p', async (index, amount, actor) => {
    const db = fakeDb();
    const id = await Score.create(db, '測試', 1);
    const before = structuredClone(db.event(id));
    await expect(Score.change(db, id, index, amount, actor)).rejects.toThrow();
    expect(db.event(id)).toEqual(before);
});

test.each([{ name: ' ' }, { name: '長'.repeat(31) }, { score: 5 }])('拒絕編輯 %p', async patch => {
    const db = fakeDb();
    const id = await Score.create(db, '測試', 1);
    await expect(Score.edit(db, id, 0, patch)).rejects.toThrow();
});

test('監聽目前活動，切換時移除監聽並忽略晚到的快照', () => {
    const db = fakeDb();
    const render = jest.fn();
    const error = jest.fn();
    const stop = Score.watch(db, render, error);
    const active = db.listeners.get('activeId').fn;
    active({ val: () => null });
    expect(render).toHaveBeenLastCalledWith(null);
    active({ val: () => 'a' });
    const late = db.listeners.get('events/a').fn;
    late({ val: () => ({ name: '營隊 A', teams: [{ name: '甲' }] }) });
    expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a', name: '營隊 A' }));
    active({ val: () => 'b' });
    expect(db.listeners.has('events/a')).toBe(false);
    db.listeners.get('events/b').fn({ val: () => ({ name: '營隊 B', teams: [{ name: '乙' }] }) });
    late({ val: () => ({ name: '營隊 A', teams: [{ name: '甲' }] }) });
    expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b', name: '營隊 B' }));
    stop();
    expect(db.listeners.size).toBe(0);
});

test('資料庫交易失敗時不新增紀錄，傳回錯誤供畫面提示', async () => {
    const db = fakeDb();
    const id = await Score.create(db, '競賽', 1);
    const initial = structuredClone(db.event(id));
    const failed = {
        ref: path => ({
            ...db.ref(path),
            transaction: async run => {
                run(db.read(path));
                throw new Error('連線失敗');
            }
        })
    };
    await expect(Score.change(failed, id, 0, 9, 'team')).rejects.toThrow();
    expect(db.event(id)).toEqual(initial);
});

test('多人同時加分，重試交易時保留另一筆加分，每筆只記一次', async () => {
    const db = fakeDb();
    const id = await Score.create(db, '競賽', 1);
    const delayed = {
        ref: path => ({
            ...db.ref(path),
            transaction: async run => {
                run(db.read(path));
                await Score.change(db, id, 0, 12, 'admin');
                return db.ref(path).transaction(run);
            }
        })
    };
    await Score.change(delayed, id, 0, 7, 'team');
    expect(db.event(id).teams[0]).toMatchObject({ score: 19, added: 19 });
    expect(Object.values(db.event(id).logs)).toHaveLength(2);
});

test.each(['javascript:alert(1)', 'data:image/svg+xml;base64,AA==', 'https://' + 'a'.repeat(300000)])
('拒絕不支援或過大的圖片 %#', async imageUrl => {
    const db = fakeDb();
    const id = await Score.create(db, '競賽', 1);
    await expect(Score.edit(db, id, 0, { imageUrl })).rejects.toThrow('圖片');
});

test('不可匯入隊數不符、分數異常的舊資料，超過安全整數也不寫入', async () => {
    const db = fakeDb();
    const team = { name: '紅隊', score: -1, imageUrl: 'https://example.org/test.png' };
    await expect(Score.create(db, '競賽', 2, [team])).rejects.toThrow('隊伍');
    await expect(Score.create(db, '競賽', 1, [team])).rejects.toThrow('起始分數');
    const id = await Score.create(db, '競賽', 1, [{ ...team, score: Number.MAX_SAFE_INTEGER }]);
    await expect(Score.change(db, id, 0, 1, 'team')).rejects.toThrow('分數超出範圍');
    expect(db.event(id).teams[0].score).toBe(Number.MAX_SAFE_INTEGER);
});

test('不可使用巢狀路徑取代活動代碼', async () => {
    await expect(Score.finish(fakeDb(), 'a/teams')).rejects.toThrow('活動代碼');
});

test('不存在的快照清空畫面，損壞的資料則顯示錯誤', () => {
    const db = fakeDb();
    const render = jest.fn();
    const error = jest.fn();
    const stop = Score.watch(db, render, error);
    db.listeners.get('activeId').fn({ val: () => 'a' });
    const receive = db.listeners.get('events/a').fn;
    receive({ val: () => null });
    expect(render).toHaveBeenCalledWith(null);
    receive({ val: () => ({ name: '資料不完整' }) });
    expect(error).toHaveBeenCalledWith(expect.any(Error));
    stop();
});

test('兩位總控編輯同一張圖片時，過期的裁切不得覆蓋新圖', async () => {
    const db = fakeDb();
    const id = await Score.create(db, '換圖', 1);
    const old = db.event(id).teams[0].imageUrl;
    const first = { imageUrl: 'data:image/jpeg;base64,YWJj' };
    await Score.edit(db, id, 0, first, old);
    await expect(Score.edit(db, id, 0, { imageUrl: 'data:image/jpeg;base64,YWJk' }, old))
        .rejects.toThrow('圖片已變更');
    expect(db.event(id).teams[0].imageUrl).toBe(first.imageUrl);
});
