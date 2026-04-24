// @ts-check

export function showHelp() {
    console.log(`
📦 Code Bundle Builder — split text files into LLM-friendly bundles with size limits

Usage:
  code-bundle-builder --list <file> [options]

Required:
  --list, -l       Path to file with list of relative file paths (one per line)

Options:
  --root, -r       Project root directory (default: current working directory)
  --limit, -s      Max bundle size (default: 5mb) — examples: 200kb, 1.5mb, 500000b, 1000
  --output-dir, -o Output directory for bundles (default: ./bundles)
  --prefix, -p     Prefix for bundle files (default: "bundle") → bundle_1.txt, bundle_2.txt, ...
  --manifest-format, -m  Manifest format: markdown (default), json, both
  --strict, -S     Exit with error if any file from the list is missing (default: false, skip missing)
  --help, -h       Show this help

Description:
  Reads a list of files (relative to --root) and packages them into sequential
  bundles, each not exceeding --limit bytes. Files are wrapped with markers:
    ===== BEGIN FILE: <path> =====
    ... content ...
    ===== END FILE =====

  If a single file exceeds the limit, it is split into parts:
    ===== BEGIN FILE: <path> (part 1) =====
    ... first chunk ...
    ===== END PART =====
    ===== BEGIN FILE: <path> (part 2) =====
    ... second chunk ...
    ===== END FILE =====

  A manifest file (README_bundle.md or manifest.json) is generated in the
  output directory describing the bundle structure.

Examples:
  code-bundle-builder --list file_list.txt
  code-bundle-builder --list files.txt --root /app --limit 200kb --strict
`);
}
