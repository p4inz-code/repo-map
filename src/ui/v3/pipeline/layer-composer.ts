/**
 * LayerComposer — the second stage of the V3 Render Pipeline.
 *
 * Takes LayerContent from the FrameBuilder and composes them into a single
 * ComposedFrame by:
 * 1. Sorting layers by z-index (lowest first).
 * 2. Overlaying higher-z layers on top of lower-z layers.
 * 3. Truncating or padding lines to the terminal width.
 * 4. Producing both Line[] (rich) and string[] (flat) representations.
 */

import type { LayerContent, ComposedFrame } from './types.js';
import type { Line } from '../../v2/renderer/types.js';
import type { ThemeV2 } from '../../v2/theme/theme.js';

export class LayerComposer {
  compose(
    layers: LayerContent[],
    width: number,
    height: number,
    theme: ThemeV2,
  ): ComposedFrame {
    const sorted = [...layers]
      .filter((l) => !l.isEmpty)
      .sort((a, b) => a.zIndex - b.zIndex);

    const finalLines: Line[] = this._createEmptyLines(width, height);

    for (const layer of sorted) {
      for (let y = 0; y < layer.lines.length && y < height; y++) {
        const sourceLine = layer.lines[y];
        if (!sourceLine) continue;
        finalLines[y] = this._overlayLine(finalLines[y], sourceLine, width);
      }
    }

    const textLines: string[] = new Array(height);
    const textLinesPlain: string[] = new Array(height);
    for (let y = 0; y < height; y++) {
      textLines[y] = this._lineToString(finalLines[y], theme);
      textLinesPlain[y] = this._lineToPlainText(finalLines[y], width);
    }

    return { lines: finalLines, textLines, textLinesPlain, width, height };
  }

  private _createEmptyLines(width: number, height: number): Line[] {
    const lines: Line[] = new Array(height);
    for (let y = 0; y < height; y++) {
      lines[y] = { segments: [{ text: ' '.repeat(width) }] };
    }
    return lines;
  }

  private _overlayLine(dest: Line, source: Line, width: number): Line {
    const destChars = this._expandToChars(dest, width);
    const srcChars = this._expandToChars(source, width);
    for (let x = 0; x < width; x++) {
      const src = srcChars[x];
      if (src && src.text !== '') destChars[x] = src;
    }
    return this._compactToLine(destChars);
  }

  private _expandToChars(line: Line, width: number): Array<{ text: string; style?: Record<string, unknown> }> {
    const chars: Array<{ text: string; style?: Record<string, unknown> }> = new Array(width);
    let cursorX = 0;
    for (const seg of line.segments) {
      for (let i = 0; i < seg.text.length && cursorX < width; i++) {
        chars[cursorX] = { text: seg.text[i], style: seg.style ? { ...seg.style } : undefined };
        cursorX++;
      }
    }
    for (let x = cursorX; x < width; x++) chars[x] = { text: ' ' };
    return chars;
  }

  private _compactToLine(chars: Array<{ text: string; style?: Record<string, unknown> }>): Line {
    const segments: Line['segments'] = [];
    let currentStyle: Record<string, unknown> | undefined;
    let currentText = '';
    for (const ch of chars) {
      const styleChanged = !this._styleEqual(currentStyle, ch.style);
      if (styleChanged && currentText.length > 0) {
        segments.push({ text: currentText, style: currentStyle as Line['segments'][0]['style'] });
        currentText = '';
      }
      currentStyle = ch.style;
      currentText += ch.text;
    }
    if (currentText.length > 0) segments.push({ text: currentText, style: currentStyle as Line['segments'][0]['style'] });
    return { segments };
  }

  private _styleEqual(a?: Record<string, unknown>, b?: Record<string, unknown>): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  private _lineToString(line: Line, theme: ThemeV2): string {
    return line.segments.map((seg) => theme.style(seg.text, seg.style)).join('');
  }

  private _lineToPlainText(line: Line, width: number): string {
    let text = line.segments.map((seg) => seg.text).join('');
    if (text.length < width) text = text + ' '.repeat(width - text.length);
    else if (text.length > width) text = text.slice(0, width);
    return text;
  }
}
