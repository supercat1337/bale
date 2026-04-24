// @ts-check

import minimist from 'minimist';
import { getError } from './errors.js';

/**
 * Parse command line arguments.
 * @param {string[]} argv - Arguments array (without node and script path).
 * @returns {object} Parsed and validated options.
 */
export function parseArgs(argv) {
    const args = minimist(argv, {
        string: ['list', 'root', 'limit', 'output-dir', 'prefix', 'manifest-format'],
        boolean: ['help', 'strict'],
        alias: {
            l: 'list',
            r: 'root',
            s: 'limit',
            o: 'output-dir',
            p: 'prefix',
            m: 'manifest-format',
            h: 'help',
            S: 'strict', // short alias for --strict
        },
        default: {
            root: process.cwd(),
            limit: '5mb',
            'output-dir': './bundles',
            prefix: 'bundle',
            'manifest-format': 'markdown',
            strict: false,
        },
    });

    if (args.help) {
        return { help: true };
    }

    if (!args.list) {
        throw new Error('Missing required argument: --list');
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

    return {
        listFile: args.list,
        rootDir: args.root,
        limitBytes,
        outputDir: args['output-dir'],
        prefix: args.prefix,
        manifestFormat: args['manifest-format'],
        strict: args.strict,
        help: false,
    };
}

/**
 *
 * @param {string} limitStr
 * @returns
 */
function parseLimit(limitStr) {
    const match = limitStr.match(/^(\d+(?:\.\d+)?)(b|kb|mb)?$/i);
    if (!match) return null;
    let value = parseFloat(match[1]);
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
