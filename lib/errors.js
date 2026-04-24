// @ts-check

/**
 * Converts any thrown value to an Error object.
 * @param {unknown} e - The thrown value.
 * @returns {Error}
 */
export function getError(e) {
    let err = e instanceof Error ? e : new Error(String(e));
    return err;
}
