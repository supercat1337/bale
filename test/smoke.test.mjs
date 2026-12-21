// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js');

/**
 * @param {string} cwd
 * @param {string[]} args
 */
async function run(cwd, args) {
    return exec(process.execPath, [CLI, ...args], { cwd });
}

async function makeProject() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bale-test-'));
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.mkdir(path.join(dir, 'lists'), { recursive: true });
    await fs.writeFile(path.join(dir, 'src/index.js'), 'console.log("hi");\n');
    await fs.writeFile(path.join(dir, 'src/util.js'), 'export const x = 1;\n');
    await fs.writeFile(path.join(dir, 'lists/a.txt'), 'src/index.js\nsrc/util.js\n');
    await fs.writeFile(path.join(dir, 'lists/b.txt'), 'src/util.js\n');
    return dir;
}

/** @param {string} dir */
async function subdirs(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter(e => e.isDirectory()).map(e => e.name);
}

test('each list gets its own folder with its own README', async () => {
    const dir = await makeProject();
    await run(dir, ['-l', 'lists/a.txt', '-o', 'out', '-r', '.']);
    await run(dir, ['-l', 'lists/b.txt', '-o', 'out', '-r', '.']);

    const dirs = await subdirs(path.join(dir, 'out'));
    assert.equal(dirs.length, 2);

    for (const d of dirs) {
        const files = await fs.readdir(path.join(dir, 'out', d));
        assert.ok(files.includes('_README.md'), `${d}: missing _README.md`);
        assert.ok(files.includes('bundle_01.txt'), `${d}: missing bundle_01.txt`);
        assert.ok(files.includes('meta.json'), `${d}: missing meta.json`);
    }

    const aDir = dirs.find(d => d.startsWith('a-'));
    const bDir = dirs.find(d => d.startsWith('b-'));
    assert.ok(aDir && bDir, `unexpected folders: ${dirs.join(', ')}`);

    const aReadme = await fs.readFile(path.join(dir, 'out', aDir, '_README.md'), 'utf8');
    const bReadme = await fs.readFile(path.join(dir, 'out', bDir, '_README.md'), 'utf8');
    assert.match(aReadme, /src\/index\.js/);
    assert.match(aReadme, /src\/util\.js/);
    assert.match(bReadme, /src\/util\.js/);
    assert.doesNotMatch(bReadme, /src\/index\.js/);
});

test('lists with the same basename in different folders do not collide', async () => {
    const dir = await makeProject();
    await fs.mkdir(path.join(dir, 'lists/x'), { recursive: true });
    await fs.mkdir(path.join(dir, 'lists/y'), { recursive: true });
    await fs.writeFile(path.join(dir, 'lists/x/list.txt'), 'src/index.js\n');
    await fs.writeFile(path.join(dir, 'lists/y/list.txt'), 'src/util.js\n');

    await run(dir, ['-l', 'lists/x/list.txt', '-o', 'out', '-r', '.']);
    await run(dir, ['-l', 'lists/y/list.txt', '-o', 'out', '-r', '.']);

    const dirs = await subdirs(path.join(dir, 'out'));
    assert.equal(dirs.length, 2);
    assert.ok(dirs.every(d => d.startsWith('list-')));
});

test('bundle size limit is respected for non-ASCII paths', async () => {
    const dir = await makeProject();
    const name = 'файл.js';
    await fs.writeFile(path.join(dir, 'src', name), 'a'.repeat(1000));
    await fs.writeFile(path.join(dir, 'lists/c.txt'), `src/${name}\n`);

    await run(dir, ['-l', 'lists/c.txt', '-o', 'out', '-r', '.', '--limit', '300b']);

    const [runDir] = await subdirs(path.join(dir, 'out'));
    const files = (await fs.readdir(path.join(dir, 'out', runDir))).filter(f =>
        /^bundle_\d+\.txt$/.test(f)
    );
    assert.ok(files.length >= 4, `expected several bundles, got ${files.length}`);
    for (const f of files) {
        const buf = await fs.readFile(path.join(dir, 'out', runDir, f));
        assert.ok(buf.length <= 300, `${f} is ${buf.length} bytes, limit is 300`);
    }
});

test('--flat keeps the legacy layout', async () => {
    const dir = await makeProject();
    await run(dir, ['-l', 'lists/a.txt', '-o', 'out', '-r', '.', '--flat']);
    const files = await fs.readdir(path.join(dir, 'out'));
    assert.ok(files.includes('a_bundle_01.txt'));
    assert.ok(files.includes('README_a.md'));
    assert.ok(files.includes('meta_a.json'));
});

test('--clean removes stale bundles in the run folder', async () => {
    const dir = await makeProject();
    await fs.writeFile(path.join(dir, 'src/index.js'), 'a'.repeat(100));
    await fs.writeFile(path.join(dir, 'src/util.js'), 'b'.repeat(100));
    await fs.writeFile(path.join(dir, 'lists/two.txt'), 'src/index.js\nsrc/util.js\n');
    await fs.writeFile(path.join(dir, 'lists/one.txt'), 'src/index.js\n');

    await run(dir, ['-l', 'lists/two.txt', '-o', 'out', '-r', '.', '--limit', '250b']);
    const [runDir] = await subdirs(path.join(dir, 'out'));
    let files = await fs.readdir(path.join(dir, 'out', runDir));
    assert.ok(files.includes('bundle_01.txt'));
    assert.ok(files.includes('bundle_02.txt'));

    await run(dir, [
        '-l',
        'lists/one.txt',
        '-o',
        'out',
        '-r',
        '.',
        '--limit',
        '250b',
        '--dir-name',
        runDir,
        '--clean',
    ]);
    files = await fs.readdir(path.join(dir, 'out', runDir));
    assert.ok(files.includes('bundle_01.txt'));
    assert.ok(!files.includes('bundle_02.txt'));
});

test('--strict fails on a missing file', async () => {
    const dir = await makeProject();
    await fs.writeFile(path.join(dir, 'lists/bad.txt'), 'src/nope.js\n');
    await assert.rejects(
        run(dir, ['-l', 'lists/bad.txt', '-o', 'out', '-r', '.', '--strict']),
        /Missing file/
    );
});

test('paths outside --root are skipped', async () => {
    const dir = await makeProject();
    const outside = `outside-${Date.now()}.txt`;
    await fs.writeFile(path.join(dir, '..', outside), 'secret');
    await fs.writeFile(path.join(dir, 'lists/esc.txt'), `../${outside}\n`);

    const { stderr } = await run(dir, ['-l', 'lists/esc.txt', '-o', 'out', '-r', '.']);
    assert.match(stderr, /escapes root/);

    await fs.rm(path.join(dir, '..', outside), { force: true });
});

test('--dry-run does not write anything', async () => {
    const dir = await makeProject();
    await run(dir, ['-l', 'lists/a.txt', '-o', 'out', '-r', '.', '--dry-run']);
    await assert.rejects(fs.stat(path.join(dir, 'out')));
});

test('--version prints the package version', async () => {
    const dir = await makeProject();
    const pkg = JSON.parse(
        await fs.readFile(path.join(path.dirname(CLI), 'package.json'), 'utf8')
    );
    const { stdout } = await run(dir, ['--version']);
    assert.equal(stdout.trim(), pkg.version);
});

test('END marker starts on its own line even when content has no trailing newline', async () => {
    const dir = await makeProject();
    await fs.writeFile(path.join(dir, 'src/noeol.js'), 'console.log(1);');
    await fs.writeFile(path.join(dir, 'lists/noeol.txt'), 'src/noeol.js\n');

    await run(dir, ['-l', 'lists/noeol.txt', '-o', 'out', '-r', '.']);

    const [runDir] = await subdirs(path.join(dir, 'out'));
    const bundle = await fs.readFile(
        path.join(dir, 'out', runDir, 'bundle_01.txt'),
        'utf8'
    );
    assert.match(bundle, /console\.log\(1\);\n===== END FILE =====/);
});