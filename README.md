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

✅ **Preserves order** – files are concatenated exactly in the order given.  
✅ **Size‑aware** – each bundle stays under a user‑defined limit (`b`, `kb`, `mb`).  
✅ **Handles huge files** – a single file larger than the limit is split across bundles with numbered parts.  
✅ **Markers for LLM** – uses `===== BEGIN FILE: path =====` / `===== END FILE =====` and `===== END PART =====` for splits.  
✅ **Manifest** – `README_bundle.md` (or `manifest.json`) explains the structure.  
✅ **Strict mode** – fail on missing files, or skip them with a warning.  
✅ **Lightweight** – only `minimist` as dependency.

---

## Installation

### Global

````bash
npm install -g https://github.com/supercat1337/code-bundle-builder.git

Then:

```bash
code-bundle-builder --list ./file_list.txt
````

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
- `--manifest-format` = `markdown`

Output:

```
bundles/
├── bundle_1.txt
├── bundle_2.txt (if needed)
└── README_bundle.md
```

### Real‑world workflow (with any call chain generator)

1. Generate an ordered list of files (e.g., using `get_included_files()` in PHP, or a custom script that traces dependencies).
2. Build bundles:
    ```bash
    code-bundle-builder --list ./file_list.txt --root /project --limit 200kb --strict
    ```
3. Send to LLM – attach `README_bundle.md` then `bundle_1.txt`, `bundle_2.txt`, ... in order.

---

## Command Line Options

| Option              | Alias | Type                           | Default         | Description                                                      |
| ------------------- | ----- | ------------------------------ | --------------- | ---------------------------------------------------------------- |
| `--list`            | `-l`  | string                         | **required**    | Path to file with list of relative paths (one per line)          |
| `--root`            | `-r`  | string                         | `process.cwd()` | Project root directory                                           |
| `--limit`           | `-s`  | string                         | `5mb`           | Max bundle size (e.g. `200kb`, `1.5mb`, `500000b`)               |
| `--output-dir`      | `-o`  | string                         | `./bundles`     | Output directory                                                 |
| `--prefix`          | `-p`  | string                         | `bundle`        | Prefix for output files (`bundle_1.txt`, …)                      |
| `--manifest-format` | `-m`  | `markdown` \| `json` \| `both` | `markdown`      | Manifest format                                                  |
| `--strict`          | `-S`  | boolean                        | `false`         | Fail if any listed file is missing (otherwise skip with warning) |
| `--help`            | `-h`  | -                              | -               | Show help                                                        |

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

### Markdown manifest (README_bundle.md)

```markdown
# Source Code Bundle Manifest

**Generated:** 2026-04-24T12:00:00.000Z  
**Size limit per bundle:** 204800 bytes  
**Bundle prefix:** bundle

## Bundle Files

- `bundle_1.txt` (199876 bytes) – contains 2 file(s)/part(s)
- `bundle_2.txt` (54321 bytes) – contains 1 file(s)/part(s)

## File Mapping

| File path         | Part     | Bundle file    |
| ----------------- | -------- | -------------- |
| `src/index.js`    | whole    | `bundle_1.txt` |
| `data/large.json` | part 1/2 | `bundle_1.txt` |
| `data/large.json` | part 2/2 | `bundle_2.txt` |

## How to Read

1. Read this manifest first.
2. Then open `bundle_1.txt`, `bundle_2.txt`, … in order.
3. Inside each bundle, markers delimit each file/part.
4. If a file is split, read all parts sequentially (they may span bundles). The final part uses `===== END FILE =====`.
```

---

## Examples

```bash
# Minimal
code-bundle-builder --list files.txt

# Custom limit and strict mode
code-bundle-builder --list files.txt --root /project --limit 200kb --strict

# JSON manifest only
code-bundle-builder --list list.txt --manifest-format json

# Short aliases
code-bundle-builder -l list.txt -r . -s 1mb -o ./out -p chunk -S
```

---

## How It Works

1. Reads the list file (each line = relative path).
2. For each file:
    - If adding it (with markers) fits in current bundle → append.
    - If not → finalise current bundle, start a new one.
    - If the file itself exceeds the limit → split into UTF‑8 safe byte chunks.
3. Writes bundles and manifest.

---

## Integration with Call Chain Generators

This tool expects a file list in **execution order**. You can generate such a list using:

- PHP: `get_included_files()` via [PHP Call Chain Builder](https://github.com/supercat1337/php-call-chain-builder)
- Node.js: custom tracing of `require`/`import`
- Any script that outputs file paths in dependency order.

---

## Troubleshooting

| Issue                               | Solution                                                  |
| ----------------------------------- | --------------------------------------------------------- |
| `Missing required argument: --list` | Provide `--list` (or `-l`).                               |
| `Invalid limit format`              | Use numbers with `b`, `kb`, `mb` (e.g. `200kb`, `1.5mb`). |
| Missing file in strict mode         | File does not exist relative to `--root`. Check path.     |
| Many tiny bundles                   | Increase `--limit` (e.g., `10mb`).                        |

---

## License

MIT © [Albert Bazaleev](https://github.com/supercat1337)
