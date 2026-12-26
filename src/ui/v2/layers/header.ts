/**
 * Premium Header — top bar with repo name, path, git branch, health score,
 * technology badges, project size, current mode, FPS, clock, version.
 *
 * Responsive: hides lower-priority info on narrow terminals.
 * Supports: badges, animated activity indicator, clean separators.
 */

import type { RenderContext } from '../renderer/renderer.js';
import type { Line } from '../renderer/types.js';
import type { V2Store } from '../state.js';
import type { ColorToken } from '../theme/theme.js';

export interface HeaderConfig {
  store: V2Store;
}

export class HeaderComponent {
  private _store: V2Store;
  private _cachedLines: Line[] | null = null;

  constructor(config: HeaderConfig) {
    this._store = config.store;
  }

  render(ctx: RenderContext): Line[] {
    const state = this._store.getState();
    const h = state.header;
    const analysis = state.analysis;
    const w = ctx.width;
    const theme = ctx.theme;
    const g = theme.glyph.bind(theme);

    // Responsive: hide lower-priority items on narrow terminals
    const isNarrow = w < 80;
    const isMedium = w >= 80 && w < 100;

    // ── Left: Repo icon + name + branch + mode badge ─────────
    // Git branch badge
    const branchStr = h.gitBranch && !isNarrow
      ? ` ${g('branch')} ${h.gitBranch}`
      : '';

    // Mode badge
    const modeTag = h.currentMode
      ? ` ${g('bullet')} ${h.currentMode}`
      : '';

    // ── Health score segment with actual color ────────────────
    let healthScoreSegment = '';
    let healthScoreColor: ColorToken | undefined;
    if (analysis) {
      const health = analysis.intelligence.health.overall;
      if (!isNarrow) {
        healthScoreSegment = `${g('heart')} ${health}`;
        healthScoreColor = health >= 80 ? 'success' : health >= 50 ? 'warning' : 'error';
      }
    }

    // ── Assemble with exact spacing ──────────────────────────
    const sep = g('separator');
    const repoIconGlyph = g('repo');

    // Build right-side parts (FPS, clock, terminal size)
    const rightParts: string[] = [];
    if (h.fps > 0 && !isNarrow) {
      rightParts.push(`FPS:${Math.round(h.fps)}`);
    }
    if (!isMedium && !isNarrow && h.clock) rightParts.push(h.clock);
    if (!isNarrow && h.terminalSize) rightParts.push(h.terminalSize);
    const rightStr = rightParts.length > 0 ? ` ${rightParts.join(' ')}` : '';

    // Build center parts — health score gets its own styled segment
    // so the color (success/warning/error) is actually rendered via ANSI.
    interface CenterPart { text: string; color?: ColorToken }
    const centerParts: CenterPart[] = [];
    if (h.currentPath && !isNarrow && !isMedium) {
      centerParts.push({ text: h.currentPath });
    }
    if (healthScoreSegment && healthScoreColor) {
      centerParts.push({ text: healthScoreSegment, color: healthScoreColor });
    } else if (healthScoreSegment) {
      centerParts.push({ text: healthScoreSegment });
    }
    if (analysis && !isNarrow) {
      const totalFiles = analysis.stats.totalFiles;
      centerParts.push({ text: `${totalFiles} files` });
    }

    // ── Split into styled segments ───────────────────────────
    const repoIconSegment = `${repoIconGlyph} `;
    const nameSegment = h.projectName;
    const branchModeStr = `${branchStr}${modeTag}`;
    // Build middleStr: bullet-separated text for all center parts.
    // This is used for width calculations in both narrow and wide branches.
    const middleStrs = centerParts.map(p => p.text);
    const middleStr = middleStrs.length > 0
      ? ` ${g('bullet')} ${middleStrs.join(` ${g('bullet')} `)}`
      : '';

    // ── Divider line ─────────────────────────────────────────
    // Check if we have room to split into segments (w > repoIcon + name + rightStr)
    const minLenForSplit = repoIconSegment.length + nameSegment.length + rightStr.length;
    if (minLenForSplit + 4 < w) {
      // We have room for a multi-segment header with health score color
      // Include branchModeStr in leftFull so right-alignment padding is correct
      const leftFull = `${repoIconSegment}${nameSegment}${branchModeStr}${middleStr}`;
      const padAfterName = Math.max(1, w - leftFull.length - rightStr.length);
      // Build middle segments with health score color if available
      const middleSegments: Array<{ text: string; style?: Record<string, unknown> }> = [];
      if (branchModeStr) {
        middleSegments.push({ text: branchModeStr });
      }
      if (middleStrs.length > 0) {
        const sepGlyph = g('bullet');
        for (let i = 0; i < centerParts.length; i++) {
          const p = centerParts[i];
          middleSegments.push({ text: ` ${sepGlyph} ${p.text}`, style: p.color ? { color: p.color } : undefined });
        }
      }
      this._cachedLines = [
        {
          segments: [
            { text: repoIconSegment, style: { color: 'primary', bold: true } },
            { text: nameSegment, style: { bold: true } },
            ...middleSegments,
            { text: ' '.repeat(padAfterName) + rightStr, style: { dim: true } },
          ],
        },
        {
          segments: [{ text: sep.repeat(w), style: { dim: true } }],
        },
      ];
    } else {
      // Narrow terminal: single segment with all content included
      const narrowContent = `${repoIconSegment}${nameSegment}${branchModeStr}${middleStr}`;
      const padLen = Math.max(1, w - narrowContent.length - rightStr.length);
      const fullLine = `${narrowContent}${' '.repeat(padLen)}${rightStr}`;
      this._cachedLines = [
        {
          segments: [{ text: fullLine.slice(0, w), style: {} }],
        },
        {
          segments: [{ text: sep.repeat(w), style: { dim: true } }],
        },
      ];
    }

    return this._cachedLines;
  }

  getCachedLines(): Line[] | null { return this._cachedLines; }
  get height(): number { return 2; }
}
