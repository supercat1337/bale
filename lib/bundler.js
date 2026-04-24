// @ts-check
import fs from 'fs/promises';
import path from 'path';
import { MARKERS } from './constants.js';
import { getError } from './errors.js';

/**
 * @typedef {Object} BuildOptions
 * @property {string} listFile
 * @property {string} rootDir
 * @property {number} limitBytes
 * @property {string} outputDir
 * @property {string} prefix
 * @property {'markdown'|'json'|'both'} manifestFormat
 * @property {boolean} strict - If true, exit on missing file.
 */

/**
 * @typedef {Object} BundleFileMeta
 * @property {string} file - Bundle file name (e.g., "bundle_1.txt").
 * @property {number} sizeBytes - Size in bytes.
 * @property {string[]} entries - Relative paths (or identifiers) of entries in this bundle.
 */

/**
 * @typedef {Object} EntryMeta
 * @property {string} path - Relative file path.
 * @property {number} bundleNum - 1-based bundle number.
 * @property {number|null} part - Part number if split, null for whole file.
 * @property {boolean} [isLastPart] - True if this is the last part of a split file.
 */

/**
 * Main function: read file list, process each file, split if needed,
 * write bundles and manifest.
 * @param {BuildOptions} options
 * @returns {Promise<void>}
 */
export async function buildBundles(options) {
    const { listFile, rootDir, limitBytes, outputDir, prefix, manifestFormat, strict } = options;

    const absRoot = path.resolve(rootDir);
    const absOutputDir = path.resolve(outputDir);
    await fs.mkdir(absOutputDir, { recursive: true });

    const listContent = await fs.readFile(listFile, 'utf8');
    const relativePaths = listContent.split(/\r?\n/).filter(line => line.trim() !== '');

    /** @type {BundleFileMeta[]} */
    const bundleFilesMeta = [];
    /** @type {EntryMeta[]} */
    const entriesMeta = [];

    let currentBundleNum = 1;
    let currentBundleBytes = 0;
    let currentBundleContent = '';
    /** @type {string[]} */
    let currentEntries = [];

    /**
     * Finalize current bundle and start a new one.
     * @param {string[]} entriesList - Paths of entries in this bundle.
     * @returns {Promise<void>}
     */
    async function finalizeBundle(entriesList) {
        if (currentBundleContent === '') return;
        const bundleFileName = `${prefix}_${currentBundleNum}.txt`;
        const bundlePath = path.join(absOutputDir, bundleFileName);
        await fs.writeFile(bundlePath, currentBundleContent, 'utf8');
        bundleFilesMeta.push({
            file: bundleFileName,
            sizeBytes: currentBundleBytes,
            entries: entriesList,
        });
        currentBundleNum++;
        currentBundleBytes = 0;
        currentBundleContent = '';
        currentEntries = [];
    }

    /**
     * Add an entry (whole file or part) to current bundle, possibly creating a new bundle.
     * @param {string} content - The file content (or part content) to add.
     * @param {number} contentBytes - Byte length of content.
     * @param {string} overheadMarker - Full marker string (including BEGIN/END and path).
     * @param {string} relPath - Relative file path for meta.
     * @param {number|null} partNum - Part number if split, null for whole.
     * @param {boolean} isLastPart - Only relevant if partNum != null.
     * @returns {Promise<void>}
     */
    async function addToBundle(
        content,
        contentBytes,
        overheadMarker,
        relPath,
        partNum,
        isLastPart
    ) {
        const totalEntryBytes = overheadMarker.length + contentBytes;
        if (currentBundleBytes + totalEntryBytes > limitBytes) {
            await finalizeBundle(currentEntries);
        }
        currentBundleContent += overheadMarker;
        currentBundleContent += content;
        currentBundleContent +=
            partNum === null
                ? MARKERS.END_WHOLE
                : isLastPart
                  ? MARKERS.END_LAST_PART
                  : MARKERS.END_PART;
        currentBundleContent += '\n';
        currentBundleBytes += totalEntryBytes;
        currentEntries.push(relPath);
        entriesMeta.push({
            path: relPath,
            bundleNum: currentBundleNum,
            part: partNum,
            isLastPart: partNum !== null ? isLastPart : undefined,
        });
    }

    for (const relPath of relativePaths) {
        const absPath = path.join(absRoot, relPath);
        let fileContent;
        try {
            fileContent = await fs.readFile(absPath, 'utf8');
        } catch (err) {
            if (strict) {
                throw new Error(`Missing file: ${relPath} (from list)`);
            } else {
                console.warn(`⚠️  Skipping missing/unreadable file: ${relPath}`);
                continue;
            }
        }

        const contentBytes = Buffer.byteLength(fileContent, 'utf8');
        const wholeOverhead = MARKERS.BEGIN_WHOLE(relPath);
        const totalWholeBytes = wholeOverhead.length + contentBytes + MARKERS.END_WHOLE.length;

        if (totalWholeBytes <= limitBytes) {
            await addToBundle(fileContent, contentBytes, wholeOverhead, relPath, null, false);
            continue;
        }

        // ---- File must be split ----
        // We need to compute max content per part using the larger overhead of part markers.
        // Use a temporary part number to compute length.
        const samplePartOverhead = MARKERS.BEGIN_PART(relPath, 1);
        const partOverheadLength = samplePartOverhead.length + MARKERS.END_PART.length;
        const maxContentPerPart = limitBytes - partOverheadLength;
        if (maxContentPerPart <= 0) {
            throw new Error(
                `File ${relPath} is too large even for a single part (limit too small).`
            );
        }

        const chunks = splitUTF8Chunks(fileContent, maxContentPerPart);
        const totalParts = chunks.length;

        for (let i = 0; i < totalParts; i++) {
            const partNum = i + 1;
            const isLast = i === totalParts - 1;
            const beginMarker = MARKERS.BEGIN_PART(relPath, partNum);
            const partBytes = Buffer.byteLength(chunks[i], 'utf8');
            await addToBundle(chunks[i], partBytes, beginMarker, relPath, partNum, isLast);
        }
    }

    await finalizeBundle(currentEntries);

    await generateManifest(
        absOutputDir,
        manifestFormat,
        prefix,
        limitBytes,
        bundleFilesMeta,
        entriesMeta
    );
}

/**
 * Split a UTF-8 string into chunks each not exceeding maxBytes bytes.
 * Preserves multi-byte characters.
 * @param {string} str - Input string.
 * @param {number} maxBytes - Maximum bytes per chunk.
 * @returns {string[]} Array of chunks.
 */
function splitUTF8Chunks(str, maxBytes) {
    const chunks = [];
    let buf = Buffer.from(str, 'utf8');
    let start = 0;
    while (start < buf.length) {
        let end = start + maxBytes;
        if (end >= buf.length) {
            chunks.push(buf.subarray(start).toString('utf8'));
            break;
        }
        // Adjust end to not cut a multi-byte character.
        // Bytes in UTF-8 continuation have the top two bits 10xxxxxx (0x80–0xBF).
        while (end > start && (buf[end] & 0xc0) === 0x80) {
            end--;
        }
        chunks.push(buf.subarray(start, end).toString('utf8'));
        start = end;
    }
    return chunks;
}

/**
 * Write manifest in requested format(s).
 * @param {string} outputDir
 * @param {'markdown'|'json'|'both'} format
 * @param {string} prefix
 * @param {number} limitBytes
 * @param {BundleFileMeta[]} bundleFilesMeta
 * @param {EntryMeta[]} entriesMeta
 * @returns {Promise<void>}
 */
async function generateManifest(
    outputDir,
    format,
    prefix,
    limitBytes,
    bundleFilesMeta,
    entriesMeta
) {
    if (format === 'markdown' || format === 'both') {
        const md = generateMarkdownManifest(prefix, limitBytes, bundleFilesMeta, entriesMeta);
        await fs.writeFile(path.join(outputDir, 'README_bundle.md'), md, 'utf8');
    }
    if (format === 'json' || format === 'both') {
        const json = generateJsonManifest(prefix, limitBytes, bundleFilesMeta, entriesMeta);
        await fs.writeFile(path.join(outputDir, 'manifest.json'), json, 'utf8');
    }
}

/**
 * Generate Markdown manifest.
 * @param {string} prefix
 * @param {number} limitBytes
 * @param {BundleFileMeta[]} bundleFilesMeta
 * @param {EntryMeta[]} entriesMeta
 * @returns {string}
 */
function generateMarkdownManifest(prefix, limitBytes, bundleFilesMeta, entriesMeta) {
    const date = new Date().toISOString();
    let md = `# Source Code Bundle Manifest\n\n`;
    md += `**Generated:** ${date}\n`;
    md += `**Size limit per bundle:** ${limitBytes} bytes\n`;
    md += `**Bundle prefix:** ${prefix}\n\n`;
    md += `## Bundle Files\n\n`;
    for (const b of bundleFilesMeta) {
        md += `- \`${b.file}\` (${b.sizeBytes} bytes) – contains ${b.entries.length} file(s)/part(s)\n`;
    }
    md += `\n## File Mapping\n\n`;
    md += `| File path | Part | Bundle file |\n`;
    md += `|-----------|------|-------------|\n`;
    for (const entry of entriesMeta) {
        const bundleFile = `${prefix}_${entry.bundleNum}.txt`;
        const partInfo = entry.part ? `part ${entry.part}` : 'whole';
        md += `| \`${entry.path}\` | ${partInfo} | \`${bundleFile}\` |\n`;
    }
    md += `\n## How to Read\n\n`;
    md += `- Each bundle file contains text files wrapped with markers.\n`;
    md += `- If a file is split into parts, read them in order across bundles (the table above shows the correct order).\n`;
    md += `- After reading this manifest, proceed to \`${prefix}_1.txt\`, then \`${prefix}_2.txt\`, etc.\n`;
    return md;
}

/**
 * Generate JSON manifest.
 * @param {string} prefix
 * @param {number} limitBytes
 * @param {BundleFileMeta[]} bundleFilesMeta
 * @param {EntryMeta[]} entriesMeta
 * @returns {string}
 */
function generateJsonManifest(prefix, limitBytes, bundleFilesMeta, entriesMeta) {
    const manifest = {
        created_at: new Date().toISOString(),
        limit_bytes: limitBytes,
        prefix: prefix,
        total_bundles: bundleFilesMeta.length,
        bundles: bundleFilesMeta.map(b => ({
            file: b.file,
            size_bytes: b.sizeBytes,
            entries: b.entries,
        })),
        file_mapping: entriesMeta,
    };
    return JSON.stringify(manifest, null, 2);
}
