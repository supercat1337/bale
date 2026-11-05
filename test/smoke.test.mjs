// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, '..', 'index.js');

/**
 * Creates a fresh temporary directory for a test.
 * @returns {Promise<string>}
 */
async function makeTmp() {
    return await fs.mkdtemp(path.join(os.tmpdir(), 'cbb-test-'));
}

/**
 * Writes a file inside `dir`, creating intermediate directories.
 * @param {string} dir
 * @param {string} relPath
 * @param {string|Buffer} content
 * @returns {Promise<string>}
 */
async function writeIn(dir, relPath, content) {
    const abs = path.join(dir, relPath);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content);
    return abs;
}

/**
 * Invokes the CLI with the given arguments.
 * @param {string[]} args
 * @returns {Promise<{stdout: string, stderr: string}>}
 */
async function runCli(args) {
    return await execFileAsync('node', [CLI, ...args], { encoding: 'utf8' });
}

/**
 * Lists and sorts directory entries.
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function listDir(dir) {
    return (await fs.readdir(dir)).sort();
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('basic: two small files → one list-prefixed, zero-padded bundle', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'a.js', 'console.log("a");\n');
    await writeIn(tmp, 'b.js', 'console.log("b");\n');
    await writeIn(tmp, 'file_list.txt', 'a.js\nb.js\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out]);

    const files = await listDir(out);
    assert.deepEqual(files, [
        'README_file_list.md',
        'file_list_bundle_01.txt',
        'meta_file_list.json',
    ]);

    const bundle = await fs.readFile(path.join(out, 'file_list_bundle_01.txt'), 'utf8');
    assert.match(bundle, /^===== BEGIN FILE: a\.js =====/);
    assert.match(bundle, /===== BEGIN FILE: b\.js =====/);
    assert.match(bundle, /===== END FILE =====/);

    const meta = JSON.parse(await fs.readFile(path.join(out, 'meta_file_list.json'), 'utf8'));
    assert.equal(meta.totals.files, 2);
    assert.equal(meta.totals.entries, 2);
    assert.equal(meta.totals.bundles, 1);
    assert.equal(meta.config.list_prefix, true);
});

test('split: oversized file → multiple padded bundles, part N/M markers, sizes <= limit', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'big.js', 'x'.repeat(5000));
    await writeIn(tmp, 'file_list.txt', 'big.js\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '-s', '1kb']);

    const files = (await listDir(out)).filter(f => f.startsWith('file_list_bundle_'));
    assert.ok(files.length >= 2, `expected >=2 bundles, got ${files.length}`);

    // Consistent zero-padding width
    const widths = files.map(
        f => /** @type {RegExpMatchArray} */ (f.match(/_(\d+)\.txt$/))[1].length
    );
    assert.ok(
        widths.every(w => w === widths[0]),
        'padding width consistent'
    );

    // Markers well-formed
    let combined = '';
    for (const f of files) combined += await fs.readFile(path.join(out, f), 'utf8');

    const parts = combined.match(/===== BEGIN FILE: big\.js \(part \d+\/\d+\) =====/g) ?? [];
    assert.ok(parts.length >= 2, 'has multiple (part N/M) markers');
    assert.equal((combined.match(/===== END FILE =====/g) ?? []).length, 1);
    assert.ok((combined.match(/===== END PART =====/g) ?? []).length >= 1);

    // Each bundle respects the limit (real byte size, not estimate)
    for (const f of files) {
        const buf = await fs.readFile(path.join(out, f));
        assert.ok(buf.length <= 1024, `${f} exceeds limit: ${buf.length} bytes`);
    }
});

test('utf8: split never breaks a multi-byte character', async () => {
    const tmp = await makeTmp();
    const big = '😀'.repeat(600); // 2400 bytes
    await writeIn(tmp, 'emoji.txt', big);
    await writeIn(tmp, 'file_list.txt', 'emoji.txt\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '-s', '1kb']);

    const files = (await listDir(out)).filter(f => f.startsWith('file_list_bundle_')).sort();
    let reconstructed = '';
    for (const f of files) {
        const content = await fs.readFile(path.join(out, f), 'utf8');
        const m = content.match(
            /===== BEGIN FILE: emoji\.txt \(part \d+\/\d+\) =====\n([\s\S]*?)===== (?:END PART|END FILE) =====/
        );
        if (m) reconstructed += m[1];
    }
    assert.equal(reconstructed, big);
});

test('padding: three bundles named 01, 02, 03', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'one.txt', 'a'.repeat(900));
    await writeIn(tmp, 'two.txt', 'b'.repeat(900));
    await writeIn(tmp, 'three.txt', 'c'.repeat(900));
    await writeIn(tmp, 'file_list.txt', 'one.txt\ntwo.txt\nthree.txt\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '-s', '1kb']);

    const files = (await listDir(out)).filter(f => f.startsWith('file_list_bundle_'));
    assert.deepEqual(files, [
        'file_list_bundle_01.txt',
        'file_list_bundle_02.txt',
        'file_list_bundle_03.txt',
    ]);
});

test('binary: NUL bytes skipped with warning', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'good.txt', 'hello\n');
    await writeIn(tmp, 'bad.bin', Buffer.from([0x00, 0x01, 0x02, 0x03]));
    await writeIn(tmp, 'file_list.txt', 'good.txt\nbad.bin\n');

    const out = path.join(tmp, 'out');
    const { stderr } = await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out]);

    assert.match(stderr, /Binary content/);
    const bundle = await fs.readFile(path.join(out, 'file_list_bundle_01.txt'), 'utf8');
    assert.match(bundle, /good\.txt/);
    assert.doesNotMatch(bundle, /bad\.bin/);
});

test('strict: missing file → non-zero exit', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'file_list.txt', 'missing.txt\n');

    const out = path.join(tmp, 'out');
    await assert.rejects(
        () => runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '--strict']),
        err => {
            assert.notEqual(err.code, 0);
            return true;
        }
    );
});

test('non-strict: missing file is skipped with a warning', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'good.txt', 'hi\n');
    await writeIn(tmp, 'file_list.txt', 'good.txt\nmissing.txt\n');

    const out = path.join(tmp, 'out');
    const { stderr } = await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out]);

    assert.match(stderr, /Skipping missing/);
});

test('dry-run: nothing is written', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'a.txt', 'hello\n');
    await writeIn(tmp, 'file_list.txt', 'a.txt\n');

    const out = path.join(tmp, 'out');
    const { stdout } = await runCli([
        '-l',
        path.join(tmp, 'file_list.txt'),
        '-r',
        tmp,
        '-o',
        out,
        '--dry-run',
    ]);

    assert.match(stdout, /DRY RUN/);
    await assert.rejects(
        () => fs.access(out),
        err => err.code === 'ENOENT'
    );
});

test('no-list-prefix: legacy names are produced', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'a.txt', 'hello\n');
    await writeIn(tmp, 'file_list.txt', 'a.txt\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '--no-list-prefix']);

    const files = await listDir(out);
    assert.ok(files.includes('bundle_01.txt'));
    assert.ok(files.includes('README_bundle.md'));
    assert.ok(files.includes('meta_file_list.json'));
});

test('clean: removes only generated files, preserves user files', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'a.txt', 'hi\n');
    await writeIn(tmp, 'file_list.txt', 'a.txt\n');

    const out = path.join(tmp, 'out');
    await fs.mkdir(out, { recursive: true });
    await fs.writeFile(path.join(out, 'keep.me'), 'user data');
    await fs.writeFile(path.join(out, 'file_list_bundle_99.txt'), 'stale');

    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out, '--clean']);

    const files = await listDir(out);
    assert.ok(files.includes('keep.me'), 'user file preserved');
    assert.ok(!files.includes('file_list_bundle_99.txt'), 'stale bundle removed');
    assert.ok(files.includes('file_list_bundle_01.txt'), 'fresh bundle written');
});

test('collision: warns when overwriting output produced from a different list', async () => {
    const tmp = await makeTmp();
    // Two lists with the same basename in different directories
    await writeIn(tmp, 'src_a/list.txt', 'a.txt\n');
    await writeIn(tmp, 'src_b/list.txt', 'b.txt\n');
    await writeIn(tmp, 'src_a/a.txt', 'A\n');
    await writeIn(tmp, 'src_b/b.txt', 'B\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'src_a', 'list.txt'), '-r', tmp, '-o', out]);
    const { stderr } = await runCli([
        '-l',
        path.join(tmp, 'src_b', 'list.txt'),
        '-r',
        tmp,
        '-o',
        out,
    ]);

    assert.match(stderr, /previously generated from/);
});

test('paths: mixed separators, repeated slashes and trailing slash are normalized', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'src/a.js', 'A\n');
    await writeIn(tmp, 'src/b.js', 'B\n');
    // deliberately messy: backslashes, doubled separators, trailing slash
    await writeIn(tmp, 'file_list.txt', 'src\\a.js\nsrc//b.js/\n');

    const out = path.join(tmp, 'out');
    await runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out]);

    const bundle = await fs.readFile(path.join(out, 'file_list_bundle_01.txt'), 'utf8');
    assert.match(bundle, /===== BEGIN FILE: src\/a\.js =====/);
    assert.match(bundle, /===== BEGIN FILE: src\/b\.js =====/);
    // no stray backslashes or doubled slashes in markers
    assert.doesNotMatch(bundle, /\\\\/);
    assert.doesNotMatch(bundle, /\/\//);
});

test('paths: Windows-absolute entry rejected on any platform', async () => {
    const tmp = await makeTmp();
    await writeIn(tmp, 'file_list.txt', 'C:\\Users\\foo\\a.js\n');

    const out = path.join(tmp, 'out');
    await assert.rejects(
        () => runCli(['-l', path.join(tmp, 'file_list.txt'), '-r', tmp, '-o', out]),
        err => {
            assert.notEqual(err.code, 0);
            assert.match(err.stderr, /List entry must be relative/);
            return true;
        }
    );
});
