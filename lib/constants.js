// @ts-check
import { readFileSync } from 'fs';

/**
 * Markers used to delimit files and parts inside bundle files.
 * Their exact shape is part of the LLM-facing contract — do not change
 * without updating the README and llm_prompt.txt.
 */
export const MARKERS = {
    /**
     * @param {string} filePath
     * @returns {string}
     */
    BEGIN_WHOLE: filePath => `===== BEGIN FILE: ${filePath} =====\n`,
    END_WHOLE: '===== END FILE =====\n',

    /**
     * @param {string} filePath
     * @param {string|number} partNum
     * @param {string|number} totalParts
     * @returns {string}
     */
    BEGIN_PART: (filePath, partNum, totalParts) =>
        `===== BEGIN FILE: ${filePath} (part ${partNum}/${totalParts}) =====\n`,
    END_PART: '===== END PART =====\n',
    END_LAST_PART: '===== END FILE =====\n',
};

/**
 * Tool version, read from package.json at startup.
 * Kept in sync with package.json automatically.
 */
const pkgUrl = new URL('../package.json', import.meta.url);
export const TOOL_VERSION = JSON.parse(readFileSync(pkgUrl, 'utf8')).version;
