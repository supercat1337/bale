# Bale

**CLI to split a list of text files (source code, configs, logs) into LLM-friendly bundles with size limits, preserving order and generating a manifest.**

[![npm version](https://img.shields.io/npm/v/@supercat1337/bale.svg)](https://www.npmjs.com/package/@supercat1337/bale)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0-brightgreen)

When you want to send a large codebase (or any text-based files) to a Large Language Model like ChatGPT, Claude or Gemini, you face two problems:

1. **Context window limits** – sending thousands of files at once may exceed token limits.
2. **Lost order** – the LLM needs to know the intended sequence (e.g., execution order, dependency order).

This tool solves both by:

- Reading a simple list of relative file paths.
- Grouping files into **bundles** each not exceeding a size limit.
- Splitting **oversized files** into parts with clear markers.
- Generating a **Markdown or JSON manifest** that tells the LLM exactly how parts are distributed.
- Writing every run into **its own folder**, so lists never overwrite each other.

---

## Features

- ✅ **One folder per list** – `bundles/<list>-<hash>/`; several lists coexist without collisions.
- ✅ **Preserves order** – files are concatenated exactly in the order given.
- ✅ **Size-aware** – each bundle stays under a user-defined limit (`b`, `kb`, `mb`), counted in real UTF-8 bytes.
- ✅ **Handles huge files** – a single file larger than the limit is split across bundles with numbered parts `(part N/M)`.
- ✅ **Markers for LLM** – `===== BEGIN FILE: path =====` / `===== END FILE =====` and `===== END PART =====` for splits.
- ✅ **Zero-padded names** – `bundle_01.txt`, `bundle_02.txt`, … sort correctly in any file manager.
- ✅ **Manifest for the LLM** – `_README.md` by default, or `manifest.json` with `--manifest-format json|both`.
- ✅ **Diagnostics for the developer** – `meta.json` records sizes, estimated tokens, per-bundle fill %, warnings, and tool version. Not meant to be attached to the chat.
- ✅ **Token estimates** – approximate per-file and per-bundle token counts (configurable `--token-ratio`).
- ✅ **Safe re-runs** – `--clean` removes only the current run's folder; `--dry-run` shows the plan without touching disk.
- ✅ **Strict mode** – fail on missing, unreadable, binary files or paths outside `--root`; otherwise skip them with a warning.
- ✅ **Lightweight** – only `minimist` as dependency.

---

## Installation

### Global

```bash
npm install -g @supercat1337/bale
```

Then:

```bash
bale --list ./file_list.txt
```

`cbb` is an alias for the same binary — use whichever you type faster.

### Without installing

```bash
npx @supercat1337/bale --list ./file_list.txt
```

---

## Usage

### Basic

Assume `file_list.txt`:

```
src/index.js
src/utils.py
config.json
```

Run:

```bash
bale --list file_list.txt
```

Defaults:

- `--root` = current directory
- `--limit` = `5mb`
- `--output-dir` = `./bundles`
- `--prefix` = `bundle`
- `--manifest-format` = `markdown`

Output:

```
bundles/
└── file_list-a3f9c1/
    ├── _README.md         ← attach to LLM first
    ├── bundle_01.txt      ← attach in order
    ├── bundle_02.txt      (if needed)
    ├── manifest.json      ← optional, machine-readable mapping
    └── meta.json          ← developer diagnostics, do NOT attach
```

Run again with another list — a separate folder is created, nothing is overwritten:

```
bundles/
├── file_list-a3f9c1/
│   ├── _README.md
│   ├── bundle_01.txt
│   └── meta.json
└── another_list-7b2e04/
    ├── _README.md
    ├── bundle_01.txt
    └── meta.json
```

### Real-world workflow (with any call chain generator)

1. Generate an ordered list of files (e.g., using `get_included_files()` in PHP, or a custom script that traces dependencies).
2. Build bundles:
    ```bash
    bale --list ./file_list.txt --root /project --limit 200kb --strict
    ```
3. Send to LLM — attach `_README.md` first, then `bundle_01.txt`, `bundle_02.txt`, … in order. **Do not attach `meta.json`** — it's for you, not for the model.

---

## Command Line Options

| Option              | Alias | Type                           | Default         | Description                                                                                              |
| ------------------- | ----- | ------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------- |
| `--list`            | `-l`  | string                         | **required**    | Path to file with list of relative paths (one per line)                                                  |
| `--root`            | `-r`  | string                         | `process.cwd()` | Project root directory                                                                                   |
| `--limit`           | `-s`  | string                         | `5mb`           | Max bundle size (e.g. `200kb`, `1.5mb`, `500000b`)                                                       |
| `--output-dir`      | `-o`  | string                         | `./bundles`     | Root output directory; each run gets its own subfolder                                                   |
| `--dir-name`        |       | string                         | `<list>-<hash>` | Explicit name for this run's folder (letters, digits, `.`, `_`, `-`)                                     |
| `--timestamp`       |       | boolean                        | `false`         | Append `-YYYYMMDD-HHmmss` to the run folder name                                                         |
| `--flat`            |       | boolean                        | `false`         | Legacy mode: write directly into `--output-dir`, no subfolder                                            |
| `--prefix`          | `-p`  | string                         | `bundle`        | Bundle file prefix inside the run folder → `bundle_01.txt`                                               |
| `--manifest-format` | `-m`  | `markdown` \| `json` \| `both` | `markdown`      | Manifest format                                                                                          |
| `--token-ratio`     |       | number                         | `4`             | Bytes per token used for estimates (set lower for Cyrillic/dense code)                                   |
| `--strict`          | `-S`  | boolean                        | `false`         | Fail on missing, unreadable or binary files, and on paths outside `--root` (otherwise skip with warning) |
| `--clean`           | `-c`  | boolean                        | `false`         | Remove the existing run folder before writing                                                            |
| `--keep`            |       | boolean                        | `false`         | With `--clean`: move the old run folder to `<output>/.old/` instead of deleting it                       |
| `--verbose`         | `-v`  | boolean                        | `false`         | Per-file progress log                                                                                    |
| `--dry-run`         | `-n`  | boolean                        | `false`         | Show the plan and sizes; do not write anything                                                           |
| `--no-list-prefix`  |       | boolean                        | off             | Deprecated; only affects `--flat` mode                                                                   |
| `--version`         | `-V`  | -                              | -               | Print version                                                                                            |
| `--help`            | `-h`  | -                              | -               | Show help                                                                                                |

---

## Output Format

### Bundle file example

```
===== BEGIN FILE: src/index.js =====
console.log("Hello");
===== END FILE =====

===== BEGIN FILE: data/large.json (part 1/2) =====
{"key": "value", "arr": [1,2,3, ...
===== END PART =====

===== BEGIN FILE: data/large.json (part 2/2) =====
 ... 4,5,6]}
===== END FILE =====
```

### Markdown manifest (`_README.md`)

Written by default (`--manifest-format markdown` or `both`).

```markdown
# Source Code Bundle Manifest

**Generated:** 2026-12-21T12:00:00.000Z
**Size limit per bundle:** 204800 bytes (200kb)
**Bundle prefix:** bundle

## Bundle Files

- `bundle_01.txt` (199876 bytes) – contains 2 file(s)/part(s)
- `bundle_02.txt` (54321 bytes) – contains 1 file(s)/part(s)

## File Mapping

| File path         | Part     | Bundle file     |
| ----------------- | -------- | --------------- |
| `src/index.js`    | whole    | `bundle_01.txt` |
| `data/large.json` | part 1/2 | `bundle_01.txt` |
| `data/large.json` | part 2/2 | `bundle_02.txt` |

## How to Read

1. Read this manifest first.
2. Then open bundle files in the order listed above.
3. Inside each bundle, markers delimit each file/part.
4. If a file is split, read all parts sequentially (they may span bundles). The final part uses `===== END FILE =====`.

Do not attach `meta.json` — it is developer diagnostics, not source code.
```

### JSON manifest (`manifest.json`, with `--manifest-format json|both`)

Not written when `--manifest-format` is `markdown` (the default).

```json
{
    "created_at": "2026-12-21T12:00:00.000Z",
    "list_file": "lists/file_list.txt",
    "limit_bytes": 204800,
    "limit_human": "200kb",
    "prefix": "bundle",
    "total_bundles": 2,
    "bundles": [
        {
            "file": "bundle_01.txt",
            "size_bytes": 199876,
            "entries": ["src/index.js", "data/large.json"]
        },
        {
            "file": "bundle_02.txt",
            "size_bytes": 54321,
            "entries": ["data/large.json"]
        }
    ],
    "file_mapping": [
        {
            "path": "src/index.js",
            "bundle_file": "bundle_01.txt",
            "part": null,
            "total_parts": 1,
            "bytes": 198684
        },
        {
            "path": "data/large.json",
            "bundle_file": "bundle_01.txt",
            "part": 1,
            "total_parts": 2,
            "is_last_part": false,
            "bytes": 1060
        },
        {
            "path": "data/large.json",
            "bundle_file": "bundle_02.txt",
            "part": 2,
            "total_parts": 2,
            "is_last_part": true,
            "bytes": 54248
        }
    ]
}
```

### Diagnostics file (`meta.json`)

Written on every run, regardless of `--manifest-format`. **Do not attach this to the LLM** — it's for you (CI logs, comparing runs, picking `--limit`).

```json
{
    "generated_at": "2026-12-21T12:00:00.000Z",
    "duration_ms": 42,
    "list_file": "lists/file_list.txt",
    "root_dir": "/project",
    "output_dir": "/project/bundles/file_list-a3f9c1",
    "run_dir": "file_list-a3f9c1",
    "node_version": "v20.10.0",
    "tool_version": "2.0.0",
    "config": {
        "limit_bytes": 204800,
        "limit_human": "200kb",
        "prefix": "bundle",
        "list_prefix": true,
        "manifest_format": "markdown",
        "strict": false,
        "token_ratio": 4,
        "flat": false,
        "dir_name": "file_list-a3f9c1",
        "timestamp": false,
        "keep": false
    },
    "totals": {
        "files": 2,
        "entries": 3,
        "bundles": 2,
        "total_bytes": 254197,
        "total_tokens_estimated": 63550,
        "max_bundle_bytes": 199876,
        "max_bundle_fill_percent": 97.6
    },
    "bundles": [
        {
            "file": "bundle_01.txt",
            "bytes": 199876,
            "estimated_tokens": 49969,
            "entries_count": 2,
            "fill_percent": 97.6
        },
        {
            "file": "bundle_02.txt",
            "bytes": 54321,
            "estimated_tokens": 13581,
            "entries_count": 1,
            "fill_percent": 26.52
        }
    ],
    "files": [
        {
            "path": "src/index.js",
            "bytes": 198684,
            "estimated_tokens": 49671,
            "parts": 1,
            "bundles": ["bundle_01.txt"]
        },
        {
            "path": "data/large.json",
            "bytes": 55308,
            "estimated_tokens": 13827,
            "parts": 2,
            "bundles": ["bundle_01.txt", "bundle_02.txt"]
        }
    ],
    "warnings": ["Splitting \"data/large.json\" (55308 B) into 2 part(s)"]
}
```

A high `max_bundle_fill_percent` (e.g. > 90%) usually means `--limit` should be increased; a very low one means bundles are being fragmented unnecessarily.

---

## Examples

```bash
# Minimal
bale --list files.txt

# Custom limit and strict mode
bale --list files.txt --root /project --limit 200kb --strict

# JSON manifest alongside markdown
bale --list list.txt --manifest-format both

# Estimate tokens for Cyrillic / non-Latin code (lower ratio → more tokens)
bale --list list.txt --token-ratio 3

# Inspect plan without writing
bale --list list.txt --dry-run --verbose

# Re-run cleanly, removing only this run's folder
bale --list list.txt --clean

# Keep history of runs
bale --list list.txt --timestamp

# Archive the previous run instead of deleting it
bale --list list.txt --clean --keep

# Explicit folder name
bale --list list.txt --dir-name release-1.2

# Legacy flat layout
bale --list list.txt --flat

# Short aliases
bale -l list.txt -r . -s 1mb -o ./out -p chunk -S -c -v
```

---

## How It Works

1. Reads the list file (each line = relative path; BOM stripped; blank lines ignored; duplicate entries produce a warning).
2. For each file:
    - Missing, unreadable, outside `--root`, or looks binary (NUL byte anywhere): skip with a warning, or fail with `--strict`.
    - If adding it (with markers) fits in the current bundle → append.
    - If not → finalise the current bundle, start a new one.
    - If the file itself exceeds the limit → split into UTF-8-safe byte chunks with `(part N/M)` markers.
3. Bundles are buffered in memory so numbering can be **zero-padded** based on the total bundle count (`_01`, `_02`, …).
4. Writes bundle files, manifest(s) and diagnostics into the run folder.

### Path handling

Both `/` and `\` are accepted as separators in the list file. They are normalized to `/` internally; repeated separators are collapsed and trailing slashes stripped. Paths in markers, manifests and meta files therefore always use `/`, matching git's convention, so a list generated on Windows works unchanged on Linux/macOS, and vice versa. Absolute paths — including Windows-style `C:\…` — are rejected on all platforms. Entries that normalize to an empty string (e.g. `/`, `./`, `//`) are skipped with a warning. Entries that resolve outside `--root` (e.g. `../secret.txt`) are skipped with a warning, or fail with `--strict`.

---

## Run isolation

Every run writes into its own folder:

```
bundles/<list>-<hash>/
```

- `<list>` — basename of the list file, sanitized (`file_list.txt` → `file_list`).
- `<hash>` — first 6 hex chars of SHA-1 of the list file's path relative to the current directory. Lists with the same basename in different folders (`a/x.txt`, `b/x.txt`) get different hashes and never overwrite each other.
- The hash is computed from the relative path, so the folder name stays the same after moving the project to another machine (as long as you run the tool from the same directory).

Overrides:

- `--dir-name my-run` — explicit folder name.
- `--timestamp` — append `-YYYYMMDD-HHmmss` to keep history: `file_list-a3f9c1-20261221-140305/`.
- `--clean` — delete the existing run folder before writing.
- `--keep` — with `--clean`, move the old folder to `bundles/.old/<name>-<timestamp>/` instead of deleting.

If a previous run left bundle files that are not part of the current run (e.g. the list shrank from 8 bundles to 5), the tool warns and suggests `--clean`. It never deletes them silently.

---

## Legacy flat mode

`--flat` restores the old single-folder layout for scripts that already parse it:

```
bundles/
├── file_list_bundle_01.txt
├── README_file_list.md
└── meta_file_list.json
```

In this mode `--no-list-prefix` still works (`bundle_01.txt`, `README_bundle.md`, `manifest.json`), but it is deprecated. Two lists with the same basename in `--flat` mode still collide — use separate `--output-dir` values if you need that.

---

## Migration from `code-bundle-builder`

```bash
npm uninstall -g code-bundle-builder
npm install -g @supercat1337/bale
```

- Command renamed: `code-bundle-builder …` → `bale …` (or `cbb …`).
- Output moved into a per-run folder: `bundles/<list>-<hash>/`.
- Manifest names inside the folder: `README_<list>.md` → `_README.md`, `meta_<list>.json` → `meta.json`, `manifest_<list>.json` → `manifest.json`.
- Bundle names inside the folder: `<list>_bundle_01.txt` → `bundle_01.txt`.
- Add `--flat` to keep the old paths and names.

---

## Integration with Call Chain Generators

This tool expects a file list in **execution order**. You can generate such a list using:

- PHP: `get_included_files()` via [PHP Call Chain Builder](https://github.com/supercat1337/php-call-chain-builder)
- Node.js: custom tracing of `require`/`import`
- Any script that outputs file paths in dependency order.

---

## Troubleshooting

| Issue                                         | Solution                                                                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `Missing required argument: --list`           | Provide `--list` (or `-l`).                                                                                      |
| `Invalid limit format`                        | Use numbers with `b`, `kb`, `mb` (e.g. `200kb`, `1.5mb`).                                                        |
| `--limit too small to fit even a single part` | The limit is smaller than the marker overhead for this path. Increase `--limit` (roughly `path length + ~80 B`). |
| Missing file in strict mode                   | File does not exist relative to `--root`. Check path, or drop `--strict`.                                        |
| `Binary content detected` warning             | File contains NUL bytes — likely not text. Skipped with a warning, or fails with `--strict`.                     |
| `File contains bundle markers`                | The file already contains `===== BEGIN FILE: …`. LLM may misparse it.                                            |
| `Path escapes root directory`                 | The list entry resolves outside `--root` (e.g. `../x`). Fix the list, or drop `--strict` to skip it.             |
| Many tiny bundles                             | Increase `--limit` (e.g., `10mb`), or check `meta.json` → `max_bundle_fill_percent`.                             |
| `Stale bundle file(s) ...` warning            | The list shrank since the last run. Re-run with `--clean` (or `--clean --keep` to archive the old folder).       |
| `Cannot read list file`                       | Check the `--list` path and permissions.                                                                         |

---

## License

MIT © [Albert Bazaleev](https://github.com/supercat1337)
