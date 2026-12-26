/**
 * Premium Status Bar — professional IDE-style bottom bar.
 *
 * Layout: [MODE] message • background task [████░░ 42%] ... FPS:60 MEM:42MB 12:34:56 ?=Help q=Quit
 *
 * Color-coded mode pill:
 *   NORMAL → dim | SCAN → primary | ANALYZE → warning | PALETTE → info | MODAL → error
 *
 * Auto-collapses hints on narrow terminals.
 */

import type { RenderContext } from '../renderer/renderer.js';
import type { Line } from '../renderer/types.js';
import type { V2Store } from '../state.js';

export class StatusBarComponent {
  private _store: V2Store;
  private _cachedLines: Line[] | null = null;

  constructor(config: { store: V2Store }) {
    this._store = config.store;
  }

  render(ctx: RenderContext): Line[] {
    const state = this._store.getState();
    const sb = state.statusBar;
    const h = state.header;
    const w = ctx.width;
    const theme = ctx.theme;
    const g = theme.glyph.bind(theme);

    const isNarrow = w < 60;

    // ── Mode pill with color ─────────────────────────────────
    const mode = sb.paletteOpen
      ? 'PALETTE'
      : state.modal.visible
        ? 'MODAL'
        : state.appMode === 'analyzing'
          ? 'ANALYZE'
          : state.appMode === 'scanning'
            ? 'SCAN'
            : state.appMode === 'error'
              ? 'ERROR'
              : 'NORMAL';

    const modePill = `${mode}`;

    // ── Left: Mode + status message + background task + progress ─
    const sbMessage = sb.message || state.appMode;
    let leftStr = `${modePill} ${sbMessage}`;

    // Background task
    if (sb.backgroundTask && !isNarrow) {
      leftStr += ` ${g('bullet')} ${sb.backgroundTask}`;
    }

    // Inline progress bar
    if (sb.progress >= 0) {
      const barW = Math.min(6, Math.floor(w * 0.05));
      const filled = Math.max(0, Math.round((sb.progress / 100) * barW));
      const empty = Math.max(0, barW - filled);
      const bar = theme.glyph('filled').repeat(filled) + theme.glyph('empty').repeat(empty);
      leftStr += ` ${bar} ${Math.round(sb.progress)}%`;
    }

    // ── Right: FPS, memory, clock, hints ─────────────────────
    const rightParts: string[] = [];
    if (h.fps > 0 && !isNarrow) rightParts.push(`FPS:${Math.round(h.fps)}`);
    if (sb.memory > 0 && !isNarrow) rightParts.push(`MEM:${Math.round(sb.memory)}MB`);
    if (!isNarrow && h.clock) rightParts.push(h.clock);

    // Hints are provided by V3 KeyboardDiscoverability (appended in controller)
    const rightStr = rightParts.length > 0 ? ` ${rightParts.join(' ')}` : '';

    // ── Assemble with clean spacing ──────────────────────────
    // Build status bar as 2 segments: left content right-aligned, right content
    const rightContent = rightStr.length > 0 ? rightStr : '';

    const modeColor = mode === 'ERROR'
      ? 'error' as const
      : mode === 'ANALYZE'
        ? 'warning' as const
        : mode === 'PALETTE'
          ? 'info' as const
          : 'primary' as const;

    this._cachedLines = [
      {
        segments: [
          { text: ` ${mode} `, style: { color: modeColor, bold: true } },
          { text: leftStr.slice(modePill.length) },
          { text: rightContent, style: { dim: true } },
        ],
      },
    ];

    return this._cachedLines;
  }

  get height(): number { return 1; }
  getCachedLines(): Line[] | null { return this._cachedLines; }
}
