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

test('production requires a verified main commit and cannot hide deploy errors', () => {
    const deploy = workflow.jobs.deploy;
    expect(deploy.needs).toBe('verify');
    expect(deploy.if).toBe("github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')");
    expect(deploy.concurrency['cancel-in-progress']).toBe(false);
    const release = deploy.steps.find(s => s.run?.includes('firebase deploy'));
    expect(release.env.FIREBASE_TOKEN).toContain('secrets.FIREBASE_TOKEN');
    expect(release.run).not.toMatch(/\|\|\s*true|--token/);
    expect(deploy.steps.some(s => s['continue-on-error'])).toBe(false);
    expect(deploy.steps.at(-1).run).toContain('verify-hosting');
});

test('only a successful PR workflow can initiate a guarded merge', () => {
    expect(workflow.on).toHaveProperty('workflow_dispatch');
    expect(workflow.on.pull_request.types).toContain('ready_for_review');
    const config = safeLoad(fs.readFileSync('.github/workflows/auto-merge.yml', 'utf8'));
    expect(config.on.workflow_run).toEqual({workflows: [workflow.name], types: ['completed']});
    const job = config.jobs.merge;
    expect(job.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(job.if).toContain("github.event.workflow_run.event == 'pull_request'");
    expect(job.if).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
    expect(JSON.stringify(job)).not.toMatch(/actions\/checkout|download-artifact|FIREBASE_TOKEN/);
    expect(job.permissions).toEqual({contents:'write', 'pull-requests':'read', actions:'write'});
    const code = job.steps.map(step => step.run).join('\n');
    expect(code).toContain('.draft == false');
    expect(code).toContain('.base.ref == "main"');
    expect(code).toContain('.head.sha == $sha');
    expect(code).toContain('sha="$SHA"');
    expect(code).toContain('.merged == true');
    expect(code).toContain('firebase-deploy.yml/dispatches');
});

test('resolve a unique open PR even if workflow_run.pull_requests is empty', () => {
    const config = safeLoad(fs.readFileSync('.github/workflows/auto-merge.yml', 'utf8'));
    const code = config.jobs.merge.steps[0].run;
    expect(code).toContain('/commits/$SHA/pulls');
    expect(code).toContain('.head.ref == $branch');
    expect(workflow.jobs.verify.name).toContain('Test and validate');
    expect(workflow.jobs.verify.name).toContain('Branch tests');
});
