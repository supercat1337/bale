// @ts-check

/**
 * Prints the CLI help text.
 * @returns {void}
 */
export function showHelp() {
    console.log(`
📦 bale — split text files into LLM-friendly bundles with size limits

Usage:
  bale --list <file> [options]
  cbb  --list <file> [options]

Required:
  --list, -l       Path to file with relative file paths (one per line)

Options:
  --root, -r       Project root directory (default: current working directory)
  --limit, -s      Max bundle size (default: 5mb) — 200kb, 1.5mb, 500000b
  --output-dir, -o Root output directory (default: ./bundles)
  --dir-name       Explicit name for this run's folder inside --output-dir
  --timestamp      Append -YYYYMMDD-HHmmss to the run folder name
  --flat           Legacy mode: write directly into --output-dir (no subfolder)
  --prefix, -p     Bundle file prefix inside the run folder (default: "bundle")
  --manifest-format, -m  Manifest format: markdown (default), json, both
  --token-ratio    Bytes per token used for estimates (default: 4)
  --strict, -S     Fail on missing/unreadable/binary files or paths outside --root
  --clean, -c      Remove the existing run folder before writing
  --keep           With --clean: move the old run folder to <output>/.old/
  --verbose, -v    Per-file progress log
  --dry-run, -n    Show plan, do not write anything
  --no-list-prefix Deprecated; only affects --flat mode
  --version, -V    Print version
  --help, -h       Show this help

Output layout (defaults):
  bundles/
  └── <list>-<hash>/
      ├── _README.md        ← attach first (instructions for the LLM)
      ├── bundle_01.txt     ← attach in order
      ├── bundle_02.txt
      ├── manifest.json     ← optional, machine-readable mapping
      └── meta.json         ← developer diagnostics (do NOT attach)

Each list gets its own folder, so several lists never overwrite each other.
The folder name is the list basename plus a short hash of its path.

Markers inside each bundle:
  ===== BEGIN FILE: <path> =====
  ... content ...
  ===== END FILE =====

Split files:
  ===== BEGIN FILE: <path> (part 1/2) =====
  ... first chunk ...
  ===== END PART =====
  ===== BEGIN FILE: <path> (part 2/2) =====
  ... second chunk ...
  ===== END FILE =====

Examples:
  bale --list file_list.txt
  bale --list files.txt --root /app --limit 200kb --strict
  bale --list list.txt --dry-run --verbose
  bale --list list.txt --clean
  bale --list list.txt --dir-name my-run --timestamp
  bale --list list.txt --flat --output-dir ./out
`);
}
