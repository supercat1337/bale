// @ts-check

/**
 * Prints the CLI help text.
 * @returns {void}
 */
export function showHelp() {
    console.log(`
📦 Code Bundle Builder — split text files into LLM-friendly bundles with size limits

Usage:
  code-bundle-builder --list <file> [options]

Required:
  --list, -l       Path to file with relative file paths (one per line)

Options:
  --root, -r       Project root directory (default: current working directory)
  --limit, -s      Max bundle size (default: 5mb) — 200kb, 1.5mb, 500000b
  --output-dir, -o Output directory for bundles (default: ./bundles)
  --prefix, -p     Bundle file prefix (default: "bundle")
                   final name: <list>_<prefix>_NN.txt  →  file_list_bundle_01.txt
  --manifest-format, -m  Manifest format: markdown (default), json, both
  --token-ratio    Bytes per token used for estimates (default: 4)
  --strict, -S     Fail if any listed file is missing (default: skip)
  --clean, -c      Remove previously generated files for this list before writing
  --verbose, -v    Per-file progress log
  --dry-run, -n    Show plan, do not write anything
  --no-list-prefix Use legacy names: bundle_NN.txt / README_bundle.md
  --help, -h       Show this help

Output layout (defaults):
  bundles/
  ├── <list>_<prefix>_01.txt   ← attach to LLM, in order
  ├── <list>_<prefix>_02.txt
  ├── README_<list>.md         ← attach first (instructions for the LLM)
  ├── manifest_<list>.json     ← optional, machine-readable mapping
  └── meta_<list>.json         ← developer diagnostics (do NOT attach)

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
  code-bundle-builder --list file_list.txt
  code-bundle-builder --list files.txt --root /app --limit 200kb --strict
  code-bundle-builder --list list.txt --dry-run --verbose
  code-bundle-builder --list list.txt --clean
`);
}
