const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function page(name) {
    const html = fs.readFileSync(path.resolve(__dirname, '..', name + '.html'), 'utf8');
    const elements = new Map();
    function element() {
        return {
            style: { setProperty: jest.fn() }, children: [], classList: { toggle: jest.fn() },
            replaceChildren(...children) { this.children = children; },
            append(...items) { this.children.push(...items); }
        };
    }
    const get = id => {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
    };
    const change = jest.fn();
    const watch = jest.fn();
    const db = { ref: () => ({ on: jest.fn() }) };
    const context = {
        document: { getElementById: get, createElement: element },
        firebase: { initializeApp() {}, database: () => db },
        Score: { change, watch }, FIREBASE_CONFIG: {}, TEAM_COLORS: [], TEAM_TEXT_COLORS: []
    };
    vm.runInNewContext(html.split('<script>')[1].split('</script>')[0], context);
    return { get, change, render: watch.mock.calls[0][1], submit: context.teamChangeScore };
}

function event(id, count) {
    return { id, name: id, teams: Array.from({ length: count }, (_, score) => ({ name: 'T' + score, score })) };
}

test('projection replaces teams on switch and retains final scores', () => {
    const { get, render } = page('index');
    render(null);
    expect(get('board').children).toHaveLength(0);
    for (const count of [1, 5, 32, 2]) {
        render(event('A' + count, count));
        expect(get('board').children).toHaveLength(count);
    }
    render({ ...event('B', 2), endedAt: 42 });
    expect(get('board').children[1].children[2].textContent).toBe(1);
    expect(get('event-title').textContent).toContain('最終');
});

test('team page scopes changes and clears selection on switch or finish', async () => {
    const { get, render, change, submit } = page('team');
    render(null);
    render(event('A', 9));
    const grid = get('team-grid');
    expect(grid.children).toHaveLength(9);
    grid.children[8].onclick();
    get('team-score-input').value = '15';
    await submit(-1);
    expect(change).toHaveBeenCalledWith(expect.anything(), 'A', 8, -15, 'team');
    render(event('B', 9));
    await submit(1);
    expect(change).toHaveBeenCalledTimes(1);
    grid.children[1].onclick();
    render({ ...event('B', 9), endedAt: 42 });
    await submit(1);
    expect(change).toHaveBeenCalledTimes(1);
    expect(grid.children[1].disabled).toBe(true);
});

test('team page rejects invalid amounts, prevents double submit, and reports errors', async () => {
    const { get, render, change, submit } = page('team');
    render(event('A', 1));
    get('team-grid').children[0].onclick();
    get('team-score-input').value = '1.5';
    await submit(1);
    expect(change).not.toHaveBeenCalled();
    get('team-score-input').value = '10';
    change.mockRejectedValueOnce(new Error('expired event'));
    const first = submit(1);
    expect(get('add').disabled).toBe(true);
    await Promise.all([first, submit(1)]);
    expect(change).toHaveBeenCalledTimes(1);
    expect(get('feedback-msg').textContent).toContain('失敗');
    expect(get('add').disabled).toBe(false);
});
