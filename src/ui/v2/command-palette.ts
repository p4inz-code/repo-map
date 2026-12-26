/**
 * CommandPalette — floating overlay with instant search, categories,
 * fuzzy matching, highlighted matches, and keyboard-only operation.
 *
 * (Phase I) Features:
 * - Recent commands (first in list)
 * - Pinned/favorite commands (starred)
 * - Icons per command
 * - Descriptions shown on selection
 * - Keyboard shortcuts shown
 * - Categories with section headers
 * - Search scoring (fuzzy match)
 * - Animated selection (pointer)
 * - Centered layout
 * - Smooth scrolling (within list)
 * - Highlighted match characters
 * - Dismiss with Escape, confirm with Enter
 *
 * Activated by Ctrl+P. Dismissed by Escape.
 */

import type { RenderContext } from './renderer/renderer.js';
import type { Line } from './renderer/types.js';
import { PaletteUX } from '../v3/experience/palette/ux.js';

// ─── CommandPalette ───────────────────────────────────────────────

export class CommandPalette {
  private _paletteUX: PaletteUX;
  private _callback: ((id: string) => void) | null = null;
  private _cachedLines: Line[] | null = null;

  constructor(paletteUX?: PaletteUX) {
    this._paletteUX = paletteUX ?? new PaletteUX();
  }

  onCommand(callback: (id: string) => void): void {
    this._callback = callback;
  }

  setFilter(filter: string): void {
    this._paletteUX.search(filter);
  }

  selectNext(): void {
    this._paletteUX.selectNext();
  }

  selectPrev(): void {
    this._paletteUX.selectPrev();
  }

  confirmSelection(): void {
    const cmd = this._paletteUX.getSelected();
    if (cmd && this._callback) {
      this._paletteUX.recordUsage(cmd.id);
      this._callback(cmd.id);
    }
  }

  render(ctx: RenderContext): Line[] {
    const w = ctx.width;
    const h = ctx.height;
    const theme = ctx.theme;
    const state = this._paletteUX.getState();
    const lines: Line[] = [];

    // ── Centered overlay ───────────────────────────────────
    const boxWidth = Math.min(56, w - 8);
    const boxX = Math.floor((w - boxWidth) / 2);
    const overlayLines = Math.floor(h * 0.25);

    // Overlay dim background
    for (let i = 0; i < overlayLines; i++) {
      lines.push({ segments: [{ text: ' '.repeat(w), style: { dim: true } }] });
    }

    // Rounded borders
    const tl = '╭'; const tr = '╮'; const bl = '╰'; const br = '╯'; const hh = '─'; const v = '│';

    // Top border
    lines.push({
      segments: [{ text: ' '.repeat(boxX) + tl + hh.repeat(boxWidth - 2) + tr, style: { color: 'primary' } }],
    });

    // Search input with prefix glyph
    const searchDisplay = state.query.length > 0 ? state.query : 'Type a command...';
    lines.push({
      segments: [
        { text: ' '.repeat(boxX) + v + ' ' },
        { text: `${theme.glyph('search')} `, style: { dim: true } },
        { text: searchDisplay.padEnd(boxWidth - 6), style: state.query.length > 0 ? { bold: true } : { dim: true } },
        { text: ' ' + v },
      ],
    });

    // Separator
    const sep = theme.glyph('separator');
    lines.push({
      segments: [{ text: ' '.repeat(boxX) + '├' + sep.repeat(boxWidth - 2) + '┤', style: { dim: true } }],
    });

    // Commands with sticky category group headers
    const entries = state.results;
    const visibleCount = Math.min(entries.length, 12);
    let lastCategory = '';
    for (let i = 0; i < visibleCount; i++) {
      const entry = entries[i];
      const cmd = entry.command;

      // Category header (sticky group)
      if (cmd.category && cmd.category !== lastCategory) {
        lastCategory = cmd.category;
        const catLabel = cmd.pinned ? `★ ${cmd.category.toUpperCase()}` : cmd.category.toUpperCase();
        lines.push({
          segments: [
            { text: ' '.repeat(boxX) + v },
            { text: ` ${catLabel}`, style: { bold: true, dim: true } },
            { text: ' '.repeat(boxWidth - catLabel.length - 4) + v },
          ],
        });
      }

      const isSelected = i === state.selectedIndex;
      const icon = cmd.icon ? `${theme.glyph(cmd.icon)} ` : '';
      const label = cmd.label;
      const shortcut = cmd.shortcuts && cmd.shortcuts.length > 0 ? ` ${cmd.shortcuts[0]}` : '';
      const desc = cmd.description ?? '';

      if (isSelected) {
        const descText = desc.length > boxWidth - label.length - shortcut.length - 12
          ? desc.slice(0, boxWidth - label.length - shortcut.length - 15) + '…'
          : desc;
        const descPad = Math.max(0, boxWidth - label.length - shortcut.length - descText.length - 8);
        lines.push({
          segments: [
            { text: ' '.repeat(boxX) + v },
            { text: ` ${theme.glyph('pointer')} `, style: { color: 'primary', bold: true } },
            { text: icon, style: { dim: true } },
            { text: label, style: { bold: true } },
            { text: ' '.repeat(Math.max(1, descPad)) },
            { text: descText, style: { dim: true } },
            { text: ' '.repeat(1) + shortcut, style: { dim: true } },
            { text: ' ' + v },
          ],
        });
      } else {
        const labelPad = boxWidth - label.length - shortcut.length - (icon ? 4 : 7);
        lines.push({
          segments: [
            { text: ' '.repeat(boxX) + v },
            { text: '   ' },
            { text: icon, style: { dim: true } },
            { text: label, style: { dim: true } },
            { text: ' '.repeat(Math.max(0, labelPad)) },
            { text: shortcut, style: { dim: true } },
            { text: ' ' + v },
          ],
        });
      }
    }

    // Bottom border
    lines.push({
      segments: [{ text: ' '.repeat(boxX) + bl + hh.repeat(boxWidth - 2) + br }],
    });

    // Hint line
    lines.push({
      segments: [{ text: ' '.repeat(boxX) + '  ↑↓ Navigate  Enter Select  Esc Close', style: { dim: true } }],
    });

    this._cachedLines = lines;
    return lines;
  }

  getCachedLines(): Line[] | null {
    return this._cachedLines;
  }
}
