# Code Bundle Builder

**CLI tool to split a list of text files (source code, configs, logs) into LLM‑friendly bundles with size limits, preserving order and generating manifest.**

[![npm version](https://img.shields.io/npm/v/code-bundle-builder.svg)](https://www.npmjs.com/package/code-bundle-builder)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0-brightgreen)

When you want to send a large codebase (or any text‑based files) to a Large Language Model like ChatGPT, Claude or Gemini, you face two problems:

1. **Context window limits** – sending thousands of files at once may exceed token limits.
2. **Lost order** – the LLM needs to know the intended sequence (e.g., execution order, dependency order).

This tool solves both by:

- Reading a simple list of relative file paths.
- Grouping files into **bundles** each not exceeding a size limit.
- Splitting **oversized files** into parts with clear markers.
- Generating a **Markdown or JSON manifest** that tells the LLM exactly how parts are distributed.

---

## Features

- ✅ **Preserves order** – files are concatenated exactly in the order given.
- ✅ **Size‑aware** – each bundle stays under a user‑defined limit (`b`, `kb`, `mb`).
- ✅ **Handles huge files** – a single file larger than the limit is split across bundles with numbered parts `(part N/M)`.
- ✅ **Markers for LLM** – `===== BEGIN FILE: path =====` / `===== END FILE =====` and `===== END PART =====` for splits.
- ✅ **Zero‑padded names** – `file_list_bundle_01.txt`, `file_list_bundle_02.txt`, … sort correctly in any file manager.
- ✅ **Multiple lists coexist** – each `--list` writes files prefixed with the list basename, so several runs share one `--output-dir` without overwriting each other.
- ✅ **Manifest for the LLM** – `README_<list>.md` by default, or `manifest_<list>.json` with `--manifest-format json|both`.
- ✅ **Diagnostics for the developer** – `meta_<list>.json` records sizes, estimated tokens, per‑bundle fill %, warnings, and tool version. Not meant to be attached to the chat.
- ✅ **Token estimates** – approximate per‑file and per‑bundle token counts (configurable `--token-ratio`).
- ✅ **Safe re‑runs** – `--clean` removes only tool‑generated files for the current list; `--dry-run` shows the plan without touching disk.
- ✅ **Strict mode** – fail on missing, unreadable, or binary files; otherwise skip them with a warning.
- ✅ **Lightweight** – only `minimist` as dependency.

---

## Installation

### Global

```bash
npm install -g https://github.com/supercat1337/code-bundle-builder.git
```

Then:

```bash
code-bundle-builder --list ./file_list.txt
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
code-bundle-builder --list file_list.txt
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
├── file_list_bundle_01.txt
├── file_list_bundle_02.txt   (if needed)
├── README_file_list.md       ← attach to LLM first
└── meta_file_list.json       ← developer diagnostics, do NOT attach
```

Run again with another list — files don't collide:

```
bundles/
├── file_list_bundle_01.txt
├── README_file_list.md
├── meta_file_list.json
├── another_list_bundle_01.txt
├── README_another_list.md
└── meta_another_list.json
```

### Real‑world workflow (with any call chain generator)

1. Generate an ordered list of files (e.g., using `get_included_files()` in PHP, or a custom script that traces dependencies).
2. Build bundles:
    ```bash
    code-bundle-builder --list ./file_list.txt --root /project --limit 200kb --strict
    ```
3. Send to LLM — attach `README_file_list.md` first, then `file_list_bundle_01.txt`, `file_list_bundle_02.txt`, … in order. **Do not attach `meta_file_list.json`** — it's for you, not for the model.

---

## Command Line Options

| Option              | Alias | Type                           | Default         | Description                                                                                                                                                                                                            |
| ------------------- | ----- | ------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--list`            | `-l`  | string                         | **required**    | Path to file with list of relative paths (one per line)                                                                                                                                                                |
| `--root`            | `-r`  | string                         | `process.cwd()` | Project root directory                                                                                                                                                                                                 |
| `--limit`           | `-s`  | string                         | `5mb`           | Max bundle size (e.g. `200kb`, `1.5mb`, `500000b`)                                                                                                                                                                     |
| `--output-dir`      | `-o`  | string                         | `./bundles`     | Output directory                                                                                                                                                                                                       |
| `--prefix`          | `-p`  | string                         | `bundle`        | Bundle file name prefix. Result: `<list>_<prefix>_<NN>.txt` → `file_list_bundle_01.txt`. With `--no-list-prefix`: `<prefix>_<NN>.txt` → `bundle_01.txt`. Used as-is; avoid spaces. Does **not** affect manifest names. |
| `--manifest-format` | `-m`  | `markdown` \| `json` \| `both` | `markdown`      | Manifest format                                                                                                                                                                                                        |
| `--token-ratio`     |       | number                         | `4`             | Bytes per token used for estimates (set lower for Cyrillic/dense code)                                                                                                                                                 |
| `--strict`          | `-S`  | boolean                        | `false`         | Fail on missing, unreadable or binary files (otherwise skip with warning)                                                                                                                                              |
| `--clean`           | `-c`  | boolean                        | `false`         | Remove previously generated files for this list before writing                                                                                                                                                         |
| `--verbose`         | `-v`  | boolean                        | `false`         | Per-file progress log                                                                                                                                                                                                  |
| `--dry-run`         | `-n`  | boolean                        | `false`         | Show the plan and sizes; do not write anything                                                                                                                                                                         |
| `--no-list-prefix`  |       | boolean                        | off             | Legacy mode: `bundle_01.txt`, `README_bundle.md`, `manifest.json`                                                                                                                                                      |
| `--help`            | `-h`  | -                              | -               | Show help                                                                                                                                                                                                              |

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

### Markdown manifest (`README_<list>.md`)

Written by default (`--manifest-format markdown` or `both`).

```markdown
# Source Code Bundle Manifest

**Generated:** 2026-11-05T12:00:00.000Z
**Size limit per bundle:** 204800 bytes (200kb)
**Bundle prefix:** file_list_bundle

## Bundle Files

- `file_list_bundle_01.txt` (199876 bytes) – contains 2 file(s)/part(s)
- `file_list_bundle_02.txt` (54321 bytes) – contains 1 file(s)/part(s)

## File Mapping

| File path         | Part     | Bundle file               |
| ----------------- | -------- | ------------------------- |
| `src/index.js`    | whole    | `file_list_bundle_01.txt` |
| `data/large.json` | part 1/2 | `file_list_bundle_01.txt` |
| `data/large.json` | part 2/2 | `file_list_bundle_02.txt` |

## How to Read

1. Read this manifest first.
2. Then open bundle files in the order listed above.
3. Inside each bundle, markers delimit each file/part.
4. If a file is split, read all parts sequentially (they may span bundles). The final part uses `===== END FILE =====`.
```

### JSON manifest (`manifest_<list>.json`, with `--manifest-format json|both`)

Not written when `--manifest-format` is `markdown` (the default).

```json
{
    "created_at": "2026-11-05T12:00:00.000Z",
    "limit_bytes": 204800,
    "limit_human": "200kb",
    "prefix": "file_list_bundle",
    "total_bundles": 2,
    "bundles": [
        {
            "file": "file_list_bundle_01.txt",
            "size_bytes": 199876,
            "entries": ["src/index.js", "data/large.json"]
        },
        {
            "file": "file_list_bundle_02.txt",
            "size_bytes": 54321,
            "entries": ["data/large.json"]
        }
    ],
    "file_mapping": [
        {
            "path": "src/index.js",
            "bundle_file": "file_list_bundle_01.txt",
            "part": null,
            "total_parts": 1,
            "bytes": 198684
        },
        {
            "path": "data/large.json",
            "bundle_file": "file_list_bundle_01.txt",
            "part": 1,
            "total_parts": 2,
            "is_last_part": false,
            "bytes": 1060
        },
        {
            "path": "data/large.json",
            "bundle_file": "file_list_bundle_02.txt",
            "part": 2,
            "total_parts": 2,
            "is_last_part": true,
            "bytes": 54248
        }
    ]
}
```

### Diagnostics file (`meta_<list>.json`)

Written on every run, regardless of `--manifest-format`. **Do not attach this to the LLM** — it's for you (CI logs, comparing runs, picking `--limit`).

```json
{
    "generated_at": "2026-11-05T12:00:00.000Z",
    "duration_ms": 42,
    "list_file": "lists/file_list.txt",
    "root_dir": "/project",
    "node_version": "v20.10.0",
    "tool_version": "1.1.0",
    "config": {
        "limit_bytes": 204800,
        "limit_human": "200kb",
        "prefix": "bundle",
        "list_prefix": true,
        "manifest_format": "markdown",
        "strict": false,
        "token_ratio": 4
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
            "file": "file_list_bundle_01.txt",
            "bytes": 199876,
            "estimated_tokens": 49969,
            "entries_count": 2,
            "fill_percent": 97.6
        },
        {
            "file": "file_list_bundle_02.txt",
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
            "bundles": ["file_list_bundle_01.txt"]
        },
        {
            "path": "data/large.json",
            "bytes": 55308,
            "estimated_tokens": 13827,
            "parts": 2,
            "bundles": ["file_list_bundle_01.txt", "file_list_bundle_02.txt"]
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
code-bundle-builder --list files.txt

# Custom limit and strict mode
code-bundle-builder --list files.txt --root /project --limit 200kb --strict

# JSON manifest alongside markdown
code-bundle-builder --list list.txt --manifest-format both

# Estimate tokens for Cyrillic / non‑Latin code (lower ratio → more tokens)
code-bundle-builder --list list.txt --token-ratio 3

# Inspect plan without writing
code-bundle-builder --list list.txt --dry-run --verbose

# Re-run cleanly, removing only tool-generated files
code-bundle-builder --list list.txt --clean

# Legacy naming (bundle_01.txt / README_bundle.md)
code-bundle-builder --list list.txt --no-list-prefix

# Short aliases
code-bundle-builder -l list.txt -r . -s 1mb -o ./out -p chunk -S -c -v
```

---

## How It Works

1. Reads the list file (each line = relative path; BOM stripped; blank lines ignored; duplicate entries produce a warning).
2. For each file:
    - Missing, unreadable, or looks binary (NUL byte in the first 8 KB): skip with a warning, or fail with `--strict`.
    - If adding it (with markers) fits in current bundle → append.
    - If not → finalise current bundle, start a new one.
    - If the file itself exceeds the limit → split into UTF‑8‑safe byte chunks with `(part N/M)` markers.
3. Bundles are buffered in memory so numbering can be **zero‑padded** based on the total bundle count (`_01`, `_02`, …).
4. Writes bundle files, manifest(s) and diagnostics to disk.

### Path handling

Both `/` and `\` are accepted as separators in the list file. They are normalized to `/` internally; repeated separators are collapsed and trailing slashes stripped. Paths in markers, manifests and meta files therefore always use `/`, matching git's convention, so a list generated on Windows works unchanged on Linux/macOS, and vice versa. Absolute paths — including Windows-style `C:\…` — are rejected on all platforms. Entries that normalize to an empty string (e.g. `/`, `./`, `//`) are skipped with a warning.

---

## Collisions

Default file naming:

- Bundles: `<list>_<prefix>_<NN>.txt`
- Manifest / diagnostics: `README_<list>.md`, `manifest_<list>.json`, `meta_<list>.json`

Two different lists (`a/x.txt` and `b/x.txt`) share the same `<list>` basename `x`. Their **bundle files** can be renamed with `--prefix`, but the **manifest and meta files** do not include the prefix — they will collide and the second run will overwrite the first. Only `--output-dir` (or renaming one of the lists) fully keeps both runs intact:

```bash
code-bundle-builder -l a/x.txt -o ./bundles/a
code-bundle-builder -l b/x.txt -o ./bundles/b
```

The tool detects overwrites when a previous `meta_x.json` recorded a different `list_file`, and prints a warning before proceeding:

```
⚠️  Output "x" was previously generated from "a/x.txt", now overwriting with "b/x.txt". Use --prefix or --output-dir to avoid collision.
```

Note that `--prefix` only helps when you also use `--output-dir`; on its own it renames bundles but leaves manifests and meta colliding.

---

## Integration with Call Chain Generators

This tool expects a file list in **execution order**. You can generate such a list using:

- PHP: `get_included_files()` via [PHP Call Chain Builder](https://github.com/supercat1337/php-call-chain-builder)
- Node.js: custom tracing of `require`/`import`
- Any script that outputs file paths in dependency order.

---

## Troubleshooting

| Issue                                         | Solution                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `Missing required argument: --list`           | Provide `--list` (or `-l`).                                                                                       |
| `Invalid limit format`                        | Use numbers with `b`, `kb`, `mb` (e.g. `200kb`, `1.5mb`).                                                         |
| `--limit too small to fit even a single part` | The limit is smaller than the marker overhead for this path. Increase `--limit` (roughly `path length + ~80 B`).  |
| Missing file in strict mode                   | File does not exist relative to `--root`. Check path, or drop `--strict`.                                         |
| `Binary content detected` warning             | File contains NUL bytes — likely not text. Skipped with a warning, or fails with `--strict`.                      |
| `File contains bundle markers`                | The file already contains `===== BEGIN FILE: …`. LLM may misparse it.                                             |
| Many tiny bundles                             | Increase `--limit` (e.g., `10mb`), or check `meta_<list>.json` → `max_bundle_fill_percent`.                       |
| Files from two runs override                  | Use `--output-dir` to fully separate runs; `--prefix` alone renames bundles but not manifests (see "Collisions"). |
| Previous run left stale files                 | Re-run with `--clean`.                                                                                            |

---

## License

MIT © [Albert Bazaleev](https://github.com/supercat1337)
