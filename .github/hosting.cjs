const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');
const { setTimeout: delay } = require('node:timers/promises');

const assets = [
    'index.html', 'team.html', 'control.html', 'firebase-config.js',
    'js/scoring.js', 'js/control.js', 'js/crop.js'
];

function stage() {
    const target = path.join(process.env.RUNNER_TEMP, 'release');
    fs.mkdirSync(path.join(target, 'public', 'js'), { recursive: true });
    const config = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
    const hosting = { ...config.hosting, public: 'public' };
    fs.writeFileSync(path.join(target, 'firebase.json'), JSON.stringify({ ...config, hosting }));
    fs.copyFileSync('database.rules.json', path.join(target, 'database.rules.json'));
    for (const file of assets) {
        const source = fs.readFileSync(file, 'utf8');
        if (file.endsWith('.js')) new Script(source, { filename: file });
        for (const [, code] of source.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
            new Script(code, { filename: file });
        }
        fs.copyFileSync(file, path.join(target, 'public', file));
    }
    console.log('Prepared', assets.length, 'public files');
}

async function verify(file) {
    const expected = fs.readFileSync(file);
    const url = 'https://teamscore-e3094.web.app/' + file;
    for (let attempt = 1; attempt <= 6; attempt++) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: 'error' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            if (!expected.equals(Buffer.from(await response.arrayBuffer()))) throw new Error('content differs');
            console.log('Verified', file);
            return;
        } catch (error) {
            console.warn(file, error.message);
            if (attempt === 6) throw error;
            await delay(5000);
        }
    }
}

if (process.argv[2] === 'stage') stage();
else if (process.argv[2] === 'verify-hosting') {
    Promise.all(assets.map(verify)).catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
} else throw new Error('Expected stage or verify-hosting');
