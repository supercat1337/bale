#!/usr/bin/env node

// @ts-check

import { parseArgs } from './lib/cli.js';
import { buildBundles } from './lib/bundler.js';
import { showHelp } from './lib/help.js';
import { getError } from './lib/errors.js';
import { TOOL_VERSION } from './lib/constants.js';

/**
 * CLI entry point.
 * @returns {Promise<void>}
 */
async function main() {
    try {
        const args = parseArgs(process.argv.slice(2));
        if (args.kind === 'help') {
            showHelp();
            return;
        }
        if (args.kind === 'version') {
            console.log(TOOL_VERSION);
            return;
        }
        await buildBundles(args);
    } catch (err) {
        const error = getError(err);
        console.error(`\n❌ Error: ${error.message}`);
        process.exit(1);
    }
}

main();