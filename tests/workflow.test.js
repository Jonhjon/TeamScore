const fs = require('node:fs');
const {safeLoad} = require('js-yaml');
const workflow = safeLoad(fs.readFileSync('.github/workflows/firebase-deploy.yml', 'utf8'));

test('branch pushes and PRs run checks without deployment secrets', () => {
    expect(workflow.on.push.branches).toContain('**');
    expect(workflow.on.pull_request.branches).toContain('main');
    expect(workflow.permissions).toEqual({contents: 'read'});
    expect(JSON.stringify(workflow.jobs.verify)).not.toContain('secrets.');
    expect(JSON.stringify(workflow.jobs.verify)).toContain('npm run test:ci');
    expect(JSON.stringify(workflow.jobs.verify)).toContain('npm run test:e2e');
});

test('production requires a successful main push and cannot hide deploy errors', () => {
    const deploy = workflow.jobs.deploy;
    expect(deploy.needs).toBe('verify');
    expect(deploy.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect(deploy.concurrency['cancel-in-progress']).toBe(false);
    const release = deploy.steps.find(s => s.run?.includes('firebase deploy'));
    expect(release.env.FIREBASE_TOKEN).toContain('secrets.FIREBASE_TOKEN');
    expect(release.run).not.toMatch(/\|\|\s*true|--token/);
    expect(deploy.steps.some(s => s['continue-on-error'])).toBe(false);
    expect(deploy.steps.at(-1).run).toContain('verify-hosting');
});
