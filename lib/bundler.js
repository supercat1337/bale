// @ts-check
import fs from 'fs/promises';
import path from 'path';
import { createHash } from 'crypto';
import { MARKERS, TOOL_VERSION } from './constants.js';

/**
 * @typedef {import('./cli.js').BuildOptions} BuildOptions
 */

/**
 * @typedef {Object} PendingBundle
 * @property {string} content
 * @property {number} bytes
 * @property {string[]} entries
 */

/**
 * @typedef {Object} BundleFileMeta
 * @property {string} file
 * @property {number} sizeBytes
 * @property {string[]} entries
 */

/**
 * @typedef {Object} EntryMeta
 * @property {string} path
 * @property {number} bundleIndex - 0-based index into bundleFilesMeta.
 * @property {number|null} part
 * @property {boolean} [isLastPart]
 * @property {number} totalParts
 * @property {number} contentBytes
 */

/**
 * Reads a list of relative paths, splits files into bundles, writes
 * bundles + manifests + meta to disk.
 * @param {BuildOptions} options
 * @returns {Promise<void>}
 */
export async function buildBundles(options) {
    const bundler = new Bundler(options);
    await bundler.run();
}

/**
 * Stateful bundler. Buffers bundles in memory so that final file names
 * can be zero-padded based on the total bundle count.
 */
class Bundler {
    #listFile;
    #absRoot;
    #limitBytes;
    #limitHuman;
    #absOutputDir;
    #absRunDir;
    #runDirName;
    #prefix;
    #manifestFormat;
    #strict;
    #listPrefix;
    #clean;
    #verbose;
    #dryRun;
    #tokenRatio;
    #flat;
    #timestamp;
    #keep;

    #listBase;
    #bundleFileBase;
    #readmeName;
    #manifestJsonName;
    #metaJsonName;

    /** @type {PendingBundle[]} */
    #pendingBundles = [];
    /** @type {EntryMeta[]} */
    #entriesMeta = [];
    /** @type {BundleFileMeta[]} */
    #bundleFilesMeta = [];
    /** @type {string[]} */
    #warnings = [];
    /** @type {Set<string>} */
    #uniqueFiles = new Set();

    #currentBundleContent = '';
    #currentBundleBytes = 0;
    /** @type {string[]} */
    #currentEntries = [];

    #startTime = 0;

    /**
     * @param {BuildOptions} options
     */
    constructor(options) {
        this.#listFile = options.listFile;
        this.#absRoot = path.resolve(options.rootDir);
        this.#limitBytes = options.limitBytes;
        this.#limitHuman = options.limitHuman;
        this.#absOutputDir = path.resolve(options.outputDir);
        this.#prefix = options.prefix;
        this.#manifestFormat = options.manifestFormat;
        this.#strict = options.strict;
        this.#listPrefix = options.listPrefix;
        this.#clean = options.clean;
        this.#verbose = options.verbose;
        this.#dryRun = options.dryRun;
        this.#tokenRatio = options.tokenRatio;
        this.#flat = options.flat;
        this.#timestamp = options.timestamp;
        this.#keep = options.keep;

        const rawBase = path.basename(this.#listFile, path.extname(this.#listFile));
        this.#listBase = rawBase.replace(/[^a-z0-9_-]+/gi, '_') || 'list';

        if (this.#flat) {
            // Legacy layout: everything directly in --output-dir.
            this.#runDirName = '';
            this.#absRunDir = this.#absOutputDir;
            this.#bundleFileBase = this.#listPrefix
                ? `${this.#listBase}_${this.#prefix}`
                : this.#prefix;
            this.#readmeName = this.#listPrefix
                ? `README_${this.#listBase}.md`
                : 'README_bundle.md';
            this.#manifestJsonName = this.#listPrefix
                ? `manifest_${this.#listBase}.json`
                : 'manifest.json';
            this.#metaJsonName = `meta_${this.#listBase}.json`;
        } else {
            // Default layout: one folder per list, so runs never overwrite each other.
            this.#runDirName = options.dirName ?? makeRunSlug(this.#listFile);
            if (this.#timestamp) {
                this.#runDirName += `-${stamp(new Date())}`;
            }
            this.#absRunDir = path.join(this.#absOutputDir, this.#runDirName);
            this.#bundleFileBase = this.#prefix;
            this.#readmeName = '_README.md';
            this.#manifestJsonName = 'manifest.json';
            this.#metaJsonName = 'meta.json';
        }
    }

    /**
     * Entry point: read list, process files, write outputs.
     * @returns {Promise<void>}
     */
    async run() {
        this.#startTime = Date.now();

        if (!this.#flat && !this.#listPrefix) {
            this.#warn('--no-list-prefix is deprecated and ignored in folder mode.');
        }

        const relPaths = await this.#readList();
        if (relPaths.length === 0) {
            console.warn('⚠️  List is empty — nothing to bundle.');
            return;
        }

        if (!this.#dryRun) {
            await fs.mkdir(this.#absOutputDir, { recursive: true });
            await this.#prepareOutput();
        }

        for (const relPath of relPaths) {
            await this.#processFile(relPath);
        }
        this.#finalizeBundle();

        const durationMs = Date.now() - this.#startTime;

        if (this.#dryRun) {
            this.#printDryRun(durationMs);
            return;
        }

        await this.#writeBundles();
        await this.#writeManifests();
        await this.#writeMeta(durationMs);

        if (this.#verbose) {
            for (const b of this.#bundleFilesMeta) {
                console.log(`  ✓ ${b.file} (${b.sizeBytes} B, ${b.entries.length} entries)`);
            }
        }

        const totalBytes = this.#bundleFilesMeta.reduce((s, b) => s + b.sizeBytes, 0);
        const totalTokens = Math.ceil(totalBytes / this.#tokenRatio);
        console.log(
            `✅ Done in ${durationMs} ms: ${this.#uniqueFiles.size} file(s) → ` +
                `${this.#bundleFilesMeta.length} bundle(s) ` +
                `(${formatBytes(totalBytes)}, ~${formatNumber(totalTokens)} tokens) ` +
                `in ${this.#absRunDir}`
        );
    }

    /**
     * Prepares the destination: creates the run folder, cleans it if asked.
     * @returns {Promise<void>}
     */
    async #prepareOutput() {
        if (this.#flat) {
            await this.#checkCollision();
            if (this.#clean) await this.#cleanFlatDir();
            return;
        }

        const exists = await pathExists(this.#absRunDir);
        if (exists && this.#clean) {
            if (this.#keep) {
                const archiveRoot = path.join(this.#absOutputDir, '.old');
                await fs.mkdir(archiveRoot, { recursive: true });
                const archived = path.join(archiveRoot, `${this.#runDirName}-${stamp(new Date())}`);
                await fs.rename(this.#absRunDir, archived);
            } else {
                await fs.rm(this.#absRunDir, { recursive: true, force: true });
            }
        }
        await fs.mkdir(this.#absRunDir, { recursive: true });
    }

    /**
     * Legacy flat mode: warns if an existing meta_*.json was generated
     * from a different list.
     * @returns {Promise<void>}
     */
    async #checkCollision() {
        const metaPath = path.join(this.#absOutputDir, this.#metaJsonName);
        try {
            const old = JSON.parse(await fs.readFile(metaPath, 'utf8'));
            if (old && typeof old.list_file === 'string' && old.list_file !== this.#listFile) {
                this.#warn(
                    `Output "${this.#listBase}" was previously generated from ` +
                        `"${old.list_file}", now overwriting with "${this.#listFile}". ` +
                        `Use --output-dir to avoid collision.`
                );
            }
        } catch (err) {
            if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'ENOENT') {
                throw err;
            }
        }
    }

    /**
     * Legacy flat mode: removes only files this tool would have produced
     * for the current list/prefix.
     * @returns {Promise<void>}
     */
    async #cleanFlatDir() {
        let names;
        try {
            names = await fs.readdir(this.#absOutputDir);
        } catch (err) {
            if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return;
            throw err;
        }

        const exactNames = new Set([
            this.#readmeName,
            this.#manifestJsonName,
            this.#metaJsonName,
            // legacy names for --no-list-prefix mode
            'README_bundle.md',
            'manifest.json',
        ]);

        for (const name of names) {
            const isBundleFile =
                name.startsWith(`${this.#bundleFileBase}_`) && name.endsWith('.txt');
            if (!isBundleFile && !exactNames.has(name)) continue;
            await fs.unlink(path.join(this.#absOutputDir, name)).catch(() => {});
        }
    }

    /**
     * Reads the list file: strips BOM, trims lines, filters blanks,
     * normalizes path separators (both `/` and `\` accepted, repeats
     * collapsed, trailing slashes stripped), rejects absolute paths,
     * warns on duplicates.
     * @returns {Promise<string[]>}
     */
    async #readList() {
        let raw;
        try {
            raw = await fs.readFile(this.#listFile, 'utf8');
        } catch (err) {
            const code = /** @type {NodeJS.ErrnoException} */ (err).code;
            throw new Error(`Cannot read list file: ${this.#listFile}${code ? ` (${code})` : ''}`);
        }
        if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);

        const lines = raw
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(line => line !== '');

        const seen = new Set();
        const unique = [];
        for (const line of lines) {
            // Accept both separators, collapse repeats, drop trailing slashes.
            const normalized = line
                .replace(/\\/g, '/')
                .replace(/\/{2,}/g, '/')
                .replace(/\/+$/, '');

            if (normalized === '') {
                this.#warn(`Skipping empty/root-only entry in list: "${line}"`);
                continue;
            }

            // Reject absolute paths uniformly on all platforms, including
            // Windows-style `C:/...` when running on POSIX (where
            // `path.isAbsolute` would return false).
            if (path.isAbsolute(normalized) || /^[a-zA-Z]:\//.test(normalized)) {
                throw new Error(`List entry must be relative: ${line}`);
            }

            if (seen.has(normalized)) {
                this.#warn(`Duplicate entry in list: ${line}`);
                continue;
            }
            seen.add(normalized);
            unique.push(normalized);
        }
        return unique;
    }

    /**
     * Processes a single listed path: reads, checks, adds whole or split.
     * @param {string} relPath - Normalized relative path.
     * @returns {Promise<void>}
     */
    async #processFile(relPath) {
        const absPath = path.resolve(this.#absRoot, relPath);
        if (absPath !== this.#absRoot && !absPath.startsWith(this.#absRoot + path.sep)) {
            const msg = `Path escapes root directory: ${relPath}`;
            if (this.#strict) throw new Error(msg);
            this.#warn(`Skipping: ${msg}`);
            return;
        }

        let buf;
        try {
            buf = await fs.readFile(absPath);
        } catch {
            const msg = `Missing file: ${relPath} (from list)`;
            if (this.#strict) throw new Error(msg);
            this.#warn(`Skipping missing/unreadable file: ${relPath}`);
            return;
        }

        if (isBinaryBuffer(buf)) {
            const msg = `Binary content detected, skipping: ${relPath}`;
            if (this.#strict) throw new Error(msg);
            this.#warn(msg);
            return;
        }

        this.#uniqueFiles.add(relPath);
        const content = buf.toString('utf8');
        const contentBytes = buf.length;

        if (this.#verbose) {
            console.log(`  → ${relPath} (${formatBytes(contentBytes)})`);
        }

        if (containsMarkers(content)) {
            this.#warn(`File contains bundle markers, may confuse the LLM: ${relPath}`);
        }

        const wholeBegin = MARKERS.BEGIN_WHOLE(relPath);
        const wholeEnd = MARKERS.END_WHOLE;
        const wholeTotal = entryByteSize(wholeBegin, content, wholeEnd);

        if (wholeTotal <= this.#limitBytes) {
            this.#addToBundle(content, wholeBegin, contentBytes, relPath, null, false, 1);
            return;
        }

        // Conservative upper bound: assume up to 6-digit part and total numbers,
        // plus a possible newline separator before the END marker.
        const maxBeginLen = byteLen(MARKERS.BEGIN_PART(relPath, 999999, 999999));
        const endLen = byteLen(MARKERS.END_PART);
        const maxContentPerPart = this.#limitBytes - maxBeginLen - endLen - 2;
        if (maxContentPerPart < 4) {
            throw new Error(
                `--limit too small to fit even a single part of "${relPath}" ` +
                    `(need at least ${maxBeginLen + endLen + 6} B for markers + 1 char).`
            );
        }

        const chunks = splitUtf8Chunks(content, maxContentPerPart);
        const totalParts = chunks.length;
        this.#warn(`Splitting "${relPath}" (${contentBytes} B) into ${totalParts} part(s)`);

        for (let i = 0; i < totalParts; i++) {
            const partNum = i + 1;
            const isLast = i === totalParts - 1;
            const beginMarker = MARKERS.BEGIN_PART(relPath, partNum, totalParts);
            const partBytes = Buffer.byteLength(chunks[i], 'utf8');
            this.#addToBundle(
                chunks[i],
                beginMarker,
                partBytes,
                relPath,
                partNum,
                isLast,
                totalParts
            );
        }
    }

    /**
     * Adds one entry (whole file or part) to the current bundle, finalizing
     * it first if the entry would not fit.
     * @param {string} content
     * @param {string} beginMarker
     * @param {number} contentBytes
     * @param {string} relPath
     * @param {number|null} partNum
     * @param {boolean} isLastPart
     * @param {number} totalParts
     * @returns {void}
     */
    #addToBundle(content, beginMarker, contentBytes, relPath, partNum, isLastPart, totalParts) {
        const endMarker =
            partNum === null
                ? MARKERS.END_WHOLE
                : isLastPart
                  ? MARKERS.END_LAST_PART
                  : MARKERS.END_PART;

        // Ensure the END marker starts on its own line when the content does
        // not end with a newline. Empty content needs no separator: the BEGIN
        // marker already ends with '\n'.
        const separator = content.length > 0 && !content.endsWith('\n') ? '\n' : '';

        // +1 for the blank line separator between entries.
        const entryBytes =
            byteLen(beginMarker) + contentBytes + byteLen(separator) + byteLen(endMarker) + 1;

        if (this.#currentBundleBytes + entryBytes > this.#limitBytes) {
            if (this.#currentBundleContent === '') {
                throw new Error(
                    `Entry "${relPath}" (${entryBytes} B) exceeds --limit ` +
                        `(${this.#limitBytes} B) even on an empty bundle.`
                );
            }
            this.#finalizeBundle();
        }

        // Index at which this bundle will appear once finalized.
        const bundleIndex = this.#pendingBundles.length;

        this.#currentBundleContent += beginMarker + content + separator + endMarker + '\n';
        this.#currentBundleBytes += entryBytes;
        this.#currentEntries.push(relPath);

        this.#entriesMeta.push({
            path: relPath,
            bundleIndex,
            part: partNum,
            isLastPart: partNum !== null ? isLastPart : undefined,
            totalParts,
            contentBytes,
        });
    }

    /**
     * Flushes the in-progress bundle into the pending queue.
     * @returns {void}
     */
    #finalizeBundle() {
        if (this.#currentBundleContent === '') return;

        this.#pendingBundles.push({
            content: this.#currentBundleContent,
            bytes: Buffer.byteLength(this.#currentBundleContent, 'utf8'),
            entries: this.#currentEntries,
        });

        this.#currentBundleContent = '';
        this.#currentBundleBytes = 0;
        this.#currentEntries = [];
    }

    /**
     * Writes buffered bundles to disk with zero-padded numbering.
     * @returns {Promise<void>}
     */
    async #writeBundles() {
        const total = this.#pendingBundles.length;
        if (total === 0) {
            await this.#warnStaleBundles([]);
            return;
        }

        const padWidth = Math.max(2, String(total).length);
        const written = [];
        for (let i = 0; i < total; i++) {
            const n = String(i + 1).padStart(padWidth, '0');
            const fileName = `${this.#bundleFileBase}_${n}.txt`;
            const content = this.#pendingBundles[i].content;
            await fs.writeFile(path.join(this.#absRunDir, fileName), content, 'utf8');
            written.push(fileName);

            this.#bundleFilesMeta.push({
                file: fileName,
                sizeBytes: Buffer.byteLength(content, 'utf8'),
                entries: this.#pendingBundles[i].entries,
            });
        }

        await this.#warnStaleBundles(written);
    }

    /**
     * Warns about bundle files left over from a previous run in the same folder.
     * @param {string[]} written - Bundle file names written by this run.
     * @returns {Promise<void>}
     */
    async #warnStaleBundles(written) {
        let names;
        try {
            names = await fs.readdir(this.#absRunDir);
        } catch {
            return;
        }
        const expected = new Set(written);
        const stale = names.filter(
            n => n.endsWith('.txt') && n.startsWith(`${this.#bundleFileBase}_`) && !expected.has(n)
        );
        if (stale.length > 0) {
            this.#warn(
                `Stale bundle file(s) from a previous run in "${this.#absRunDir}": ` +
                    `${stale.join(', ')}. Re-run with --clean to remove them.`
            );
        }
    }

    /**
     * Writes manifest file(s) according to --manifest-format.
     * @returns {Promise<void>}
     */
    async #writeManifests() {
        if (this.#manifestFormat === 'markdown' || this.#manifestFormat === 'both') {
            await this.#writeMarkdownManifest();
        }
        if (this.#manifestFormat === 'json' || this.#manifestFormat === 'both') {
            await this.#writeJsonManifest();
        }
    }

    /**
     * Writes the Markdown manifest for the LLM.
     * @returns {Promise<void>}
     */
    async #writeMarkdownManifest() {
        const date = new Date().toISOString();
        const lines = [];

        lines.push('# Source Code Bundle Manifest');
        lines.push('');
        lines.push(`**Generated:** ${date}`);
        lines.push(`**Size limit per bundle:** ${this.#limitBytes} bytes (${this.#limitHuman})`);
        lines.push(`**Bundle prefix:** ${this.#bundleFileBase}`);
        lines.push('');
        lines.push('## Bundle Files');
        lines.push('');
        for (const b of this.#bundleFilesMeta) {
            lines.push(
                `- \`${b.file}\` (${b.sizeBytes} bytes) – contains ${b.entries.length} file(s)/part(s)`
            );
        }
        lines.push('');
        lines.push('## File Mapping');
        lines.push('');
        lines.push('| File path | Part | Bundle file |');
        lines.push('|-----------|------|-------------|');
        for (const entry of this.#entriesMeta) {
            const bundleFile = this.#bundleFilesMeta[entry.bundleIndex].file;
            const partInfo =
                entry.part === null ? 'whole' : `part ${entry.part}/${entry.totalParts}`;
            lines.push(`| \`${entry.path}\` | ${partInfo} | \`${bundleFile}\` |`);
        }
        lines.push('');
        lines.push('## How to Read');
        lines.push('');
        lines.push('1. Read this manifest first.');
        lines.push('2. Then open bundle files in the order listed above.');
        lines.push('3. Inside each bundle, markers delimit each file/part.');
        lines.push(
            '4. If a file is split, read all parts sequentially (they may span bundles). ' +
                'The final part uses `===== END FILE =====`.'
        );
        lines.push('');
        lines.push('Do not attach `meta.json` — it is developer diagnostics, not source code.');

        await fs.writeFile(
            path.join(this.#absRunDir, this.#readmeName),
            lines.join('\n') + '\n',
            'utf8'
        );
    }

    /**
     * Writes the JSON manifest for tooling.
     * @returns {Promise<void>}
     */
    async #writeJsonManifest() {
        const manifest = {
            created_at: new Date().toISOString(),
            list_file: this.#listFile,
            limit_bytes: this.#limitBytes,
            limit_human: this.#limitHuman,
            prefix: this.#bundleFileBase,
            total_bundles: this.#bundleFilesMeta.length,
            bundles: this.#bundleFilesMeta.map(b => ({
                file: b.file,
                size_bytes: b.sizeBytes,
                entries: b.entries,
            })),
            file_mapping: this.#entriesMeta.map(e => ({
                path: e.path,
                bundle_file: this.#bundleFilesMeta[e.bundleIndex].file,
                part: e.part,
                total_parts: e.totalParts,
                is_last_part: e.part !== null ? Boolean(e.isLastPart) : undefined,
                bytes: e.contentBytes,
            })),
        };
        await fs.writeFile(
            path.join(this.#absRunDir, this.#manifestJsonName),
            JSON.stringify(manifest, null, 2),
            'utf8'
        );
    }

    /**
     * Writes meta.json — diagnostics for the developer.
     * Not meant to be attached to the LLM chat.
     * @param {number} durationMs
     * @returns {Promise<void>}
     */
    async #writeMeta(durationMs) {
        const totalBytes = this.#bundleFilesMeta.reduce((s, b) => s + b.sizeBytes, 0);
        const totalTokens = Math.ceil(totalBytes / this.#tokenRatio);
        const maxBundleBytes = this.#bundleFilesMeta.reduce((m, b) => Math.max(m, b.sizeBytes), 0);

        /** @type {Map<string, {path: string, bytes: number, parts: number, bundles: string[]}>} */
        const filesMap = new Map();
        for (const entry of this.#entriesMeta) {
            if (!filesMap.has(entry.path)) {
                filesMap.set(entry.path, {
                    path: entry.path,
                    bytes: 0,
                    parts: 0,
                    bundles: [],
                });
            }
            const f = filesMap.get(entry.path);
            if (f) {
                f.bytes += entry.contentBytes;
                f.parts++;
                const bundleFile = this.#bundleFilesMeta[entry.bundleIndex].file;
                if (!f.bundles.includes(bundleFile)) f.bundles.push(bundleFile);
            }
        }

        const meta = {
            generated_at: new Date().toISOString(),
            duration_ms: durationMs,
            list_file: this.#listFile,
            root_dir: this.#absRoot,
            output_dir: this.#absRunDir,
            run_dir: this.#flat ? null : this.#runDirName,
            node_version: process.version,
            tool_version: TOOL_VERSION,
            config: {
                limit_bytes: this.#limitBytes,
                limit_human: this.#limitHuman,
                prefix: this.#prefix,
                list_prefix: this.#listPrefix,
                manifest_format: this.#manifestFormat,
                strict: this.#strict,
                token_ratio: this.#tokenRatio,
                flat: this.#flat,
                dir_name: this.#flat ? null : this.#runDirName,
                timestamp: this.#timestamp,
                keep: this.#keep,
            },
            totals: {
                files: filesMap.size,
                entries: this.#entriesMeta.length,
                bundles: this.#bundleFilesMeta.length,
                total_bytes: totalBytes,
                total_tokens_estimated: totalTokens,
                max_bundle_bytes: maxBundleBytes,
                max_bundle_fill_percent: pct(maxBundleBytes, this.#limitBytes),
            },
            bundles: this.#bundleFilesMeta.map(b => ({
                file: b.file,
                bytes: b.sizeBytes,
                estimated_tokens: Math.ceil(b.sizeBytes / this.#tokenRatio),
                entries_count: b.entries.length,
                fill_percent: pct(b.sizeBytes, this.#limitBytes),
            })),
            files: Array.from(filesMap.values()).map(f => ({
                path: f.path,
                bytes: f.bytes,
                estimated_tokens: Math.ceil(f.bytes / this.#tokenRatio),
                parts: f.parts,
                bundles: f.bundles,
            })),
            warnings: this.#warnings,
        };

        await fs.writeFile(
            path.join(this.#absRunDir, this.#metaJsonName),
            JSON.stringify(meta, null, 2),
            'utf8'
        );
    }

    /**
     * Prints a dry-run report: what would be written, without touching disk.
     * @param {number} durationMs
     * @returns {void}
     */
    #printDryRun(durationMs) {
        const total = this.#pendingBundles.length;
        const padWidth = Math.max(2, String(total).length);
        const totalBytes = this.#pendingBundles.reduce((s, b) => s + b.bytes, 0);
        const totalTokens = Math.ceil(totalBytes / this.#tokenRatio);

        console.log(`\n🧪 DRY RUN — nothing written (${durationMs} ms)\n`);
        console.log(`  List:      ${this.#listFile}`);
        console.log(`  Root:      ${this.#absRoot}`);
        console.log(`  Output:    ${this.#absRunDir}`);
        console.log(`  Limit:     ${this.#limitHuman} (${this.#limitBytes} B)`);
        console.log(`  Prefix:    ${this.#bundleFileBase}`);
        console.log(`  Format:    ${this.#manifestFormat}`);
        console.log('');
        console.log(`  Would write ${total} bundle(s):`);
        for (let i = 0; i < total; i++) {
            const n = String(i + 1).padStart(padWidth, '0');
            const b = this.#pendingBundles[i];
            const fill = pct(b.bytes, this.#limitBytes).toFixed(1);
            console.log(
                `    ${this.#bundleFileBase}_${n}.txt ` +
                    `(${formatBytes(b.bytes)}, ${fill}% of limit, ${b.entries.length} entries)`
            );
        }
        console.log('');
        console.log(
            `  Files: ${this.#uniqueFiles.size}, Entries: ${this.#entriesMeta.length}, ` +
                `Total: ${formatBytes(totalBytes)} (~${formatNumber(totalTokens)} tokens)`
        );
    }

    /**
     * Records and prints a warning.
     * @param {string} message
     * @returns {void}
     */
    #warn(message) {
        this.#warnings.push(message);
        console.warn(`⚠️  ${message}`);
    }
}

/**
 * UTF-8 byte length of a string.
 * @param {string} str
 * @returns {number}
 */
function byteLen(str) {
    return Buffer.byteLength(str, 'utf8');
}

/**
 * Byte size of one entry as written to a bundle: begin marker + content +
 * optional newline separator + end marker + blank line.
 * @param {string} beginMarker
 * @param {string} content
 * @param {string} endMarker
 * @returns {number}
 */
function entryByteSize(beginMarker, content, endMarker) {
    const sep = content.length > 0 && !content.endsWith('\n') ? 1 : 0;
    return byteLen(beginMarker) + byteLen(content) + sep + byteLen(endMarker) + 1;
}

/**
 * Builds the default run folder name: `<list-basename>-<hash>`.
 * The hash is derived from the list path relative to the current directory,
 * so lists with the same basename in different folders never collide,
 * and the name stays stable when the project moves between machines.
 * @param {string} listFile
 * @returns {string}
 */
function makeRunSlug(listFile) {
    const cwd = process.cwd();
    const abs = path.resolve(cwd, listFile);
    const base = path.basename(abs, path.extname(abs)).replace(/[^a-z0-9_-]+/gi, '_') || 'list';
    const rel = path.relative(cwd, abs).split(path.sep).join('/');
    const key = rel.startsWith('..') ? abs.split(path.sep).join('/') : rel;
    const hash = createHash('sha1').update(key).digest('hex').slice(0, 6);
    return `${base}-${hash}`;
}

/**
 * @param {number} n
 * @returns {string}
 */
function pad2(n) {
    return String(n).padStart(2, '0');
}

/**
 * Compact local timestamp: YYYYMMDD-HHmmss.
 * @param {Date} d
 * @returns {string}
 */
function stamp(d) {
    return (
        `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
        `-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
    );
}

/**
 * @param {string} p
 * @returns {Promise<boolean>}
 */
async function pathExists(p) {
    try {
        await fs.stat(p);
        return true;
    } catch {
        return false;
    }
}

/**
 * Splits a UTF-8 string into chunks whose byte length does not exceed maxBytes.
 * Never cuts inside a multi-byte character.
 * @param {string} str
 * @param {number} maxBytes
 * @returns {string[]}
 */
function splitUtf8Chunks(str, maxBytes) {
    if (maxBytes < 4) {
        throw new Error(`maxBytes must be >= 4 (got ${maxBytes})`);
    }
    const chunks = [];
    const buf = Buffer.from(str, 'utf8');
    let start = 0;
    while (start < buf.length) {
        let end = Math.min(start + maxBytes, buf.length);
        // Back off the boundary until we're not splitting inside a
        // UTF-8 continuation byte (0b10xxxxxx).
        while (end > start && end < buf.length && (buf[end] & 0xc0) === 0x80) {
            end--;
        }
        if (end === start) {
            // Defensive: should not happen with maxBytes >= 4.
            throw new Error('Failed to split UTF-8 string at a character boundary');
        }
        chunks.push(buf.subarray(start, end).toString('utf8'));
        start = end;
    }
    return chunks;
}

/**
 * Detects binary content by looking for NUL bytes anywhere in the buffer.
 * @param {Buffer} buf
 * @returns {boolean}
 */
function isBinaryBuffer(buf) {
    for (let i = 0; i < buf.length; i++) {
        if (buf[i] === 0) return true;
    }
    return false;
}

/**
 * Checks whether the file content already contains bundle markers, which
 * would confuse an LLM when embedded.
 * @param {string} content
 * @returns {boolean}
 */
function containsMarkers(content) {
    return (
        content.includes('===== BEGIN FILE:') ||
        content.includes('===== END FILE =====') ||
        content.includes('===== END PART =====')
    );
}

/**
 * Formats bytes as a human-readable string.
 * @param {number} bytes
 * @returns {string}
 */
function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Formats a number compactly (1.2K, 3.4M).
 * @param {number} n
 * @returns {string}
 */
function formatNumber(n) {
    if (n < 1000) return String(n);
    if (n < 1_000_000) return `${(n / 1000).toFixed(1)}K`;
    return `${(n / 1_000_000).toFixed(2)}M`;
}

/**
 * Computes a percentage, guarding against zero denominators.
 * @param {number} value
 * @param {number} total
 * @returns {number} Percentage with two decimals.
 */
function pct(value, total) {
    if (!total) return 0;
    return +((value / total) * 100).toFixed(2);
}
