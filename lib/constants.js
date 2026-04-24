// @ts-check

export const MARKERS = {
    BEGIN_WHOLE: (/** @type {string} */ path) => `===== BEGIN FILE: ${path} =====\n`,
    END_WHOLE: '===== END FILE =====\n',
    BEGIN_PART: (/** @type {string} */ path, /** @type {string|number} */ partNum) =>
        `===== BEGIN FILE: ${path} (part ${partNum}) =====\n`,
    END_PART: '===== END PART =====\n',
    END_LAST_PART: '===== END FILE =====\n',
};
