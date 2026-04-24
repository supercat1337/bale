#!/usr/bin/env node

// @ts-check

import { parseArgs } from './lib/cli.js';
import { buildBundles } from './lib/bundler.js';
import { showHelp } from './lib/help.js';
import { getError } from './lib/errors.js';

async function main() {
    try {
        const args = parseArgs(process.argv.slice(2));
        // @ts-ignore
        if (args.help) {
            showHelp();
            return;
        }
        // @ts-ignore
        await buildBundles(args);
    } catch (err) {
        const error = getError(err);
        console.error(`\n❌ Error: ${error.message}`);
        process.exit(1);
    }
}

main();
