const Score = (() => {
    const time = () => ({ '.sv': 'timestamp' });

    function label(value, max) {
        if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
            throw new Error('名稱需為 1 到 ' + max + ' 個字');
        }
        return value.trim();
    }

    function image(value) {
        if (typeof value !== 'string' || value.length > 300000 ||
            !/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/.test(value)) {
            throw new Error('圖片格式或大小不符');
        }
        return value;
    }

    function initialTeam(index, legacy) {
        const defaults = typeof DEFAULT_TEAMS === 'undefined' ? [] : DEFAULT_TEAMS;
        const number = index + 1;
        const source = legacy ? legacy[index] : defaults[index] || {
            name: '第 ' + number + ' 隊', score: 0,
            imageUrl: 'https://placehold.co/150/365486/FFFFFF?text=' + number
        };
        if (!Number.isSafeInteger(source.score) || source.score < 0) throw new Error('起始分數錯誤');
        return {
            name: label(source.name, 30), imageUrl: image(source.imageUrl),
            opening: source.score, score: source.score, added: 0, deducted: 0
        };
    }

    async function create(db, input, count, legacy) {
        const name = label(input, 60);
        if (!Number.isInteger(count) || count < 1 || count > 32 ||
            (legacy && (!Array.isArray(legacy) || legacy.length !== count))) {
            throw new Error('隊伍數量需為 1 到 32 的整數');
        }
        const teams = Array.from({ length: count }, (_, i) => initialTeam(i, legacy));
        const id = db.ref('events').push().key;
        // Database rules check the previous event and pointer together, including concurrent starts.
        await db.ref().update({ activeId: id, ['events/' + id]: { name, createdAt: time(), count, teams } });
        return id;
    }

    // One transaction binds the actual score change, totals and log even on retry.
    async function commit(db, id, actionType, transform) {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new Error('活動代碼錯誤');
        const ref = db.ref('events/' + id);
        const key = ref.push().key;
        const result = await ref.transaction(current => {
            if (!current || current.endedAt) return;
            const { changes, log } = transform(current);
            const entry = { actionType, actor: 'admin', timestamp: time(), ...log };
            return { ...current, ...changes, logs: { ...current.logs, [key]: entry } };
        }, undefined, false);
        if (!result.committed) throw new Error('活動已結束或不存在');
    }

    function updateTeam(db, id, index, action, fn) {
        return commit(db, id, action, event => {
            if (!Number.isInteger(index) || !event.teams[index]) throw new Error('查無隊伍');
            const { team, log } = fn(event.teams[index]);
            const teams = event.teams.map((t, i) => i === index ? team : t);
            return { changes: { teams }, log: { teamIndex: index, teamName: team.name, ...log } };
        });
    }

    function adjust(team, delta) {
        const score = team.score + delta;
        const added = team.added + Math.max(delta, 0);
        const deducted = team.deducted + Math.max(-delta, 0);
        if (![score, added, deducted].every(Number.isSafeInteger)) throw new Error('分數超出範圍');
        return { ...team, score, added, deducted };
    }

    async function change(db, id, index, amount, actor) {
        if (!Number.isInteger(amount) || !amount || Math.abs(amount) > 999999 ||
            !['admin', 'team'].includes(actor)) throw new Error('請輸入有效分數');
        return updateTeam(db, id, index, 'score_change', team => {
            const delta = Math.max(-team.score, amount);
            return { team: adjust(team, delta), log: { actor, delta } };
        });
    }

    async function edit(db, id, index, patch, expectedImage) {
        const keys = Object.keys(patch);
        if (keys.length !== 1 || !['name', 'imageUrl'].includes(keys[0])) throw new Error('欄位錯誤');
        const rename = keys[0] === 'name';
        const data = rename ? { name: label(patch.name, 30) } : { imageUrl: image(patch.imageUrl) };
        return updateTeam(db, id, index, rename ? 'name_edit' : 'image_change', team => {
            if (!rename && expectedImage !== undefined && expectedImage !== team.imageUrl) {
                throw new Error('圖片已變更，請確認後重新調整。');
            }
            return { team: { ...team, ...data } };
        });
    }

    function reset(db, id) {
        return commit(db, id, 'reset_scores', event => ({
            changes: { teams: event.teams.map(t => adjust(t, -t.score)) }
        }));
    }

    function finish(db, id) {
        return commit(db, id, 'finish', () => ({ changes: { endedAt: time() } }));
    }

    function watch(db, render, error) {
        const pointer = db.ref('activeId');
        let detach = () => {};
        function select(snapshot) {
            detach();
            const id = snapshot.val();
            if (!id) return render(null);
            const ref = db.ref('events/' + id);
            let listening = true;
            function receive(snap) {
                if (!listening) return;
                const event = snap.val();
                if (!event) return render(null);
                if (!Array.isArray(event.teams) || !event.teams.length || [...event.teams].some(t => !t) ||
                    (event.count !== undefined && event.count !== event.teams.length)) {
                    return error(new Error('隊伍資料不完整'));
                }
                render({ ...event, id });
            }
            detach = () => { listening = false; ref.off('value', receive); };
            ref.on('value', receive, error);
        }
        pointer.on('value', select, error);
        return () => { pointer.off('value', select); detach(); };
    }

    return { create, change, edit, reset, finish, watch };
})();

if (typeof module !== 'undefined') module.exports = Score;
