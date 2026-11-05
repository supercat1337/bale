#!/usr/bin/env node

// @ts-check

import { parseArgs } from './lib/cli.js';
import { buildBundles } from './lib/bundler.js';
import { showHelp } from './lib/help.js';
import { getError } from './lib/errors.js';

/**
 * CLI entry point.
 * @returns {Promise<void>}
 */
async function main() {
    try {
        const args = parseArgs(process.argv.slice(2));
        if ('help' in args && args.help) {
            showHelp();
            return;
        }
        await buildBundles(/** @type {import('./lib/cli.js').BuildOptions} */ (args));
    } catch (err) {
        const error = getError(err);
        console.error(`\n❌ Error: ${error.message}`);
        process.exit(1);
    }
}

main();
