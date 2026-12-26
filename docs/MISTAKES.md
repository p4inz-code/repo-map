# Mistakes Log

This file records real bugs and regressions found in `repo-map`, their root causes, and the automated checks that prevent them from recurring.

## 1. Debug `_trace.ts` writing `[INSTRUMENT]` lines to `process.stderr` on every frame
- **What happened:** Interactive terminal frames shook, tore, and showed `[INSTRUMENT]` text.
- **Why:** `RuntimeManager`, `DiffEngine`, `LayerComposer`, `FrameGraph`, and `UISessionV3` imported `src/_trace.ts`, which wrote debug lines directly to `process.stderr` (the same stream used for ANSI frame output).
- **Guard:** Removed `src/_trace.ts` and all `TRACE` imports. `tests/ui/workspace-e2e.test.ts` asserts zero `[INSTRUMENT]` output in terminal writes.

## 2. `DiffEngine.buildOutput()` cursor drift and right-side line wipe
- **What happened:** Partial-row updates shifted text horizontally or erased the right half of rows (including the inspector panel).
- **Why:** `DiffEngine.buildOutput()` emitted bare `'\n'` on contiguous rows (assuming column 0) and emitted `ANSI_CLEAR_EOL` (`\x1b[K`) after partial-row runs.
- **Guard:** `DiffEngine.buildOutput()` now emits explicit `cursorPos(y, 0)` and omits `ANSI_CLEAR_EOL` on partial diffs. Covered in `tests/ui/workspace-e2e.test.ts`.

## 3. Mid-reveal `\x1b[2J` full-screen clears during startup
- **What happened:** The startup logo and loading screen flickered/flashed on every reveal update.
- **Why:** `WorkspaceController` called `requestFullRedraw()` inside `RevealManager.onElementReveal()`, and `RuntimeManager._tick()` wrote `\x1b[2J` across multiple separate `stderr` writes.
- **Guard:** `onElementReveal` marks the workspace dirty for incremental `DoubleBuffer` diffing, and `RuntimeManager` flushes full redraws atomically without `\x1b[2J`. Covered in `tests/ui/workspace-e2e.test.ts`.

## 4. `WorkspaceController._composeBody()` and `ScrollView.clip()` stripped ANSI styles
- **What happened:** Dashboard, sidebar, and scrolled content lost colors/bold/dim styling, and short unstyled lines in `ScrollView.clip()` duplicated earlier segments.
- **Why:** `_composeBody()` joined segments into plain strings; `ScrollView.clip()` overwrote the last unstyled segment with `totalText.padEnd(viewW)` and read only `segments[0]` when drawing the scrollbar.
- **Guard:** Added `_fitSegmentsToWidth()` in `WorkspaceController` and fixed segment slicing/padding in `ScrollView.clip()`. Covered in `tests/ui/workspace-e2e.test.ts`.

## 5. Narrow terminal `RangeError` and piped `--json` stderr pollution
- **What happened:** Narrow terminals where `w <= sidebarW + inspectorW + 2` could throw `RangeError` on `' '.repeat(mainW)`, and piped `--json` / `--tree` emitted ANSI cursor frames to `stderr`.
- **Why:** `mainW` was unclamped in `_buildFullFrame()` / `_composeBody()`, and `src/index.ts` always started `UISessionV3` even when piping machine-readable output.
- **Guard:** Clamped `mainW = Math.max(1, ...)` and suppressed TUI progress in `src/index.ts` when piping `--json` / `--tree` in non-TTY. Covered in `tests/ui/workspace-e2e.test.ts` and `tests/integration/five-personas.test.ts`.
