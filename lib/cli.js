// @ts-check
import minimist from 'minimist';

/**
 * @typedef {Object} HelpAction
 * @property {'help'} kind
 */

/**
 * @typedef {Object} VersionAction
 * @property {'version'} kind
 */

/**
 * @typedef {Object} BuildOptions
 * @property {string} listFile
 * @property {string} rootDir
 * @property {number} limitBytes
 * @property {string} limitHuman - Raw `--limit` string (e.g. "5mb").
 * @property {string} outputDir
 * @property {string} prefix
 * @property {'markdown'|'json'|'both'} manifestFormat
 * @property {boolean} strict
 * @property {boolean} listPrefix
 * @property {boolean} clean
 * @property {boolean} verbose
 * @property {boolean} dryRun
 * @property {number} tokenRatio
 * @property {string|null} dirName - Explicit run folder name, or null for auto.
 * @property {boolean} flat - Legacy: write directly into --output-dir.
 * @property {boolean} timestamp - Append a timestamp to the run folder name.
 * @property {boolean} keep - With --clean: archive the previous run folder.
 */

/**
 * @typedef {{ kind: 'build' } & BuildOptions} BuildAction
 */

/**
 * Parses command-line arguments into validated options.
 * @param {string[]} argv - process.argv.slice(2)
 * @returns {BuildAction | HelpAction | VersionAction}
 */
export function parseArgs(argv) {
    const args = minimist(argv, {
        string: [
            'list',
            'root',
            'limit',
            'output-dir',
            'prefix',
            'manifest-format',
            'token-ratio',
            'dir-name',
        ],
        boolean: [
            'help',
            'version',
            'strict',
            'list-prefix',
            'clean',
            'verbose',
            'dry-run',
            'flat',
            'timestamp',
            'keep',
        ],
        alias: {
            l: 'list',
            r: 'root',
            s: 'limit',
            o: 'output-dir',
            p: 'prefix',
            m: 'manifest-format',
            h: 'help',
            V: 'version',
            S: 'strict',
            c: 'clean',
            v: 'verbose',
            n: 'dry-run',
        },
        default: {
            root: process.cwd(),
            limit: '5mb',
            'output-dir': './bundles',
            prefix: 'bundle',
            'manifest-format': 'markdown',
            strict: false,
            'list-prefix': true,
            clean: false,
            verbose: false,
            'dry-run': false,
            'token-ratio': '4',
            flat: false,
            timestamp: false,
            keep: false,
        },
    });

    if (args.help) {
        return { kind: 'help' };
    }
    if (args.version) {
        return { kind: 'version' };
    }

    if (!args.list || typeof args.list !== 'string') {
        throw new Error('Missing required argument: --list');
    }
    if (!args.prefix || typeof args.prefix !== 'string') {
        throw new Error('--prefix must be a non-empty string');
    }

    const limitBytes = parseLimit(args.limit);
    if (limitBytes === null) {
        throw new Error(
            `Invalid limit format: ${args.limit}. Use numbers with optional suffix b, kb, mb.`
        );
    }

    const validFormats = ['markdown', 'json', 'both'];
    if (!validFormats.includes(args['manifest-format'])) {
        throw new Error(
            `Invalid manifest-format: ${args['manifest-format']}. Allowed: markdown, json, both`
        );
    }

    const tokenRatio = parseFloat(args['token-ratio']);
    if (!Number.isFinite(tokenRatio) || tokenRatio <= 0) {
        throw new Error(`Invalid token-ratio: ${args['token-ratio']}. Must be a positive number.`);
    }

    let dirName = null;
    if (args['dir-name'] !== undefined && args['dir-name'] !== '') {
        const raw = String(args['dir-name']);
        if (!/^[A-Za-z0-9._-]+$/.test(raw) || raw === '.' || raw === '..') {
            throw new Error(
                `Invalid --dir-name: ${raw}. Use letters, digits, ".", "_" and "-" only.`
            );
        }
        dirName = raw;
    }

    const flat = Boolean(args.flat);
    if (flat && dirName !== null) {
        throw new Error('--dir-name cannot be used with --flat');
    }
    if (flat && args.timestamp) {
        throw new Error('--timestamp cannot be used with --flat');
    }
    if (flat && args.keep) {
        throw new Error('--keep cannot be used with --flat');
    }

    return {
        kind: 'build',
        listFile: args.list,
        rootDir: args.root,
        limitBytes,
        limitHuman: String(args.limit),
        outputDir: args['output-dir'],
        prefix: args.prefix,
        manifestFormat: args['manifest-format'],
        strict: Boolean(args.strict),
        listPrefix: Boolean(args['list-prefix']),
        clean: Boolean(args.clean),
        verbose: Boolean(args.verbose),
        dryRun: Boolean(args['dry-run']),
        tokenRatio,
        dirName,
        flat,
        timestamp: Boolean(args.timestamp),
        keep: Boolean(args.keep),
    };
}

/**
 * Parses a human-readable size limit into bytes.
 * Accepts numbers with optional `b` / `kb` / `mb` suffix (case-insensitive).
 * @param {string} limitStr
 * @returns {number | null} Bytes, or null if the format is invalid.
 */
function parseLimit(limitStr) {
    const match = String(limitStr).match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb)?$/i);
    if (!match) return null;
    const value = parseFloat(match[1]);
    const unit = (match[2] || 'b').toLowerCase();
    switch (unit) {
        case 'b':
            return Math.floor(value);
        case 'kb':
            return Math.floor(value * 1024);
        case 'mb':
            return Math.floor(value * 1024 * 1024);
        default:
            return null;
    }
}