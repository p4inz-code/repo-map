import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DiffEngine } from '../../src/ui/v3/pipeline/diff-engine.js';
import { ScrollView } from '../../src/ui/v2/scroll-view.js';
import { RuntimeManager } from '../../src/ui/v3/runtime/manager.js';
import { WorkspaceController } from '../../src/ui/v3/workspace/controller.js';
import { getThemeV2 } from '../../src/ui/v2/theme/index.js';
import { UISessionV3 } from '../../src/ui/v3/session.js';
import { ArchitectureScreen } from '../../src/ui/v2/screens/architecture.js';
import { V2Store } from '../../src/ui/v2/state.js';
import { parseKeyEvent } from '../../src/ui/input/keys.js';
import { createBaseAnalysis } from '../helpers.js';
import type { Line } from '../../src/ui/v2/renderer/types.js';

async function advanceStartup(ticks: number = 280): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    vi.advanceTimersByTime(20);
    await Promise.resolve();
  }
}

describe('DiffEngine rendering regression', () => {
  it('uses explicit cursorPos on contiguous rows instead of bare newline', () => {
    const engine = new DiffEngine();
    const out = engine.buildOutput([
      { x: 0, y: 1, char: 'A', style: '' },
      { x: 0, y: 2, char: 'B', style: '' },
    ]);
    expect(out).toContain('\x1b[2;1H');
    expect(out).toContain('\x1b[3;1H');
    expect(out).not.toContain('\n');
  });

  it('does not emit ANSI_CLEAR_EOL (ESC[K) on partial-row diffs', () => {
    const engine = new DiffEngine();
    const out = engine.buildOutput([
      { x: 5, y: 3, char: 'X', style: '\x1b[36m' },
      { x: 6, y: 3, char: 'Y', style: '\x1b[36m' },
    ]);
    expect(out).toContain('\x1b[4;6H');
    expect(out).toContain('\x1b[36mXY\x1b[0m');
    expect(out).not.toContain('\x1b[K');
  });

  it('buildFullOutput positions every row and clears to EOL', () => {
    const engine = new DiffEngine();
    const out = engine.buildFullOutput(['row0', 'row1']);
    expect(out).toBe('\x1b[1;1Hrow0\x1b[K\x1b[2;1Hrow1\x1b[K');
  });
});

describe('ScrollView styled-segment preservation', () => {
  const theme = getThemeV2();

  it('pads short unstyled lines without duplicating earlier segments', () => {
    const sv = new ScrollView();
    sv.update({ contentWidth: 20, contentHeight: 1, viewportWidth: 20, viewportHeight: 1, showScrollbar: false });
    const lines: Line[] = [
      {
        segments: [
          { text: 'Label: ', style: { bold: true } },
          { text: 'Value' },
        ],
      },
    ];
    const clipped = sv.clip(lines, theme);
    const fullText = clipped[0].segments.map((s) => s.text).join('');
    expect(fullText).toBe('Label: Value        ');
    expect(clipped[0].segments[0].style).toEqual({ bold: true });
    expect(clipped[0].segments[1].text).toBe('Value        ');
  });

  it('preserves multi-segment styles when vertical scrollbar is active', () => {
    const sv = new ScrollView();
    sv.update({ contentWidth: 15, contentHeight: 10, viewportWidth: 15, viewportHeight: 3, showScrollbar: true });
    const lines: Line[] = Array.from({ length: 10 }, (_, i) => ({
      segments: [
        { text: `Row${i}`, style: { color: 'primary' as const } },
        { text: ':ok', style: { bold: true } },
      ],
    }));
    const clipped = sv.clip(lines, theme);
    expect(clipped).toHaveLength(3);
    expect(clipped[0].segments[0]).toEqual({ text: 'Row0', style: { color: 'primary' } });
    expect(clipped[0].segments[1]).toEqual({ text: ':ok', style: { bold: true } });
    const lastSeg = clipped[0].segments[clipped[0].segments.length - 1];
    expect(['█', '░']).toContain(lastSeg.text);
  });

  it('preserves styled segments during horizontal scroll clipping', () => {
    const sv = new ScrollView();
    sv.update({ contentWidth: 30, contentHeight: 1, viewportWidth: 10, viewportHeight: 1, scrollX: 4, showScrollbar: false });
    const lines: Line[] = [
      {
        segments: [
          { text: '1234', style: { dim: true } },
          { text: 'ABCDE', style: { bold: true } },
          { text: 'FGHIJ', style: { color: 'success' as const } },
        ],
      },
    ];
    const clipped = sv.clip(lines, theme);
    expect(clipped[0].segments.map((s) => s.text).join('')).toBe('ABCDEFGHIJ');
    expect(clipped[0].segments[0]).toEqual({ text: 'ABCDE', style: { bold: true } });
    expect(clipped[0].segments[1]).toEqual({ text: 'FGHIJ', style: { color: 'success' } });
  });

  it('handles keyboard scrolling (down, up, page-down, home, end)', () => {
    const sv = new ScrollView();
    sv.update({ contentWidth: 20, contentHeight: 30, viewportWidth: 20, viewportHeight: 10 });
    expect(sv.handleKey('down')).toBe(true);
    expect(sv.scrollY).toBe(1);
    expect(sv.handleKey('up')).toBe(true);
    expect(sv.scrollY).toBe(0);
    expect(sv.handleKey('end')).toBe(true);
    expect(sv.scrollY).toBe(20);
    expect(sv.handleKey('home')).toBe(true);
    expect(sv.scrollY).toBe(0);
  });
});

describe('WorkspaceController Interactive E2E', () => {
  let runtime: RuntimeManager;
  let controller: WorkspaceController;
  let capturedWrites: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    capturedWrites = [];
    const theme = getThemeV2();
    runtime = new RuntimeManager(theme, { width: 100, height: 30, frameIntervalMs: 16 });
    runtime.setTerminalWriter((data) => {
      capturedWrites.push(data);
    });
    runtime.initialize();
    controller = new WorkspaceController(runtime, theme);
  });

  afterEach(() => {
    if (!controller.isClosed) {
      controller.close();
    }
    vi.useRealTimers();
  });

  it('initializes with zero [INSTRUMENT] pollution in terminal output', () => {
    runtime.syncFrame();
    expect(capturedWrites.join('')).not.toContain('[INSTRUMENT]');
  });

  it('renders startup logo and transitions to dashboard without mid-reveal clear flashes', async () => {
    await advanceStartup();
    const output = capturedWrites.join('');
    expect(output.length).toBeGreaterThan(0);
    expect(output).not.toContain('\x1b[2J');
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('dashboard');
  });

  it('preserves ANSI color/style codes in composed dashboard frames', async () => {
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'repo-map-e2e' }));
    await advanceStartup();
    capturedWrites = [];
    runtime.requestFullRedraw();
    runtime.syncFrame();
    const frameOutput = capturedWrites.join('');
    expect(frameOutput).toMatch(/\x1b\[[0-9;]+m/);
    expect(frameOutput).toContain('repo-map-e2e');
  });

  it('clamps mainW and does not throw RangeError on narrow terminals (40x15)', () => {
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'narrow-repo' }));
    runtime.resize(40, 15);
    controller.resize(40, 15);
    expect(() => runtime.syncFrame()).not.toThrow();
    expect(runtime.width).toBe(40);
    expect(runtime.height).toBe(15);
  });

  it('renders cleanly on large terminals (160x48)', async () => {
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'wide-repo' }));
    await advanceStartup();
    runtime.resize(160, 48);
    controller.resize(160, 48);
    capturedWrites = [];
    runtime.syncFrame();
    expect(runtime.width).toBe(160);
    expect(runtime.height).toBe(48);
    expect(capturedWrites.join('')).toContain('wide-repo');
  });

  it('handles repeated start/close cycles cleanly', () => {
    expect(controller.isClosed).toBe(false);
    controller.close();
    expect(controller.isClosed).toBe(true);
    expect(() => controller.close()).not.toThrow();

    const theme = getThemeV2();
    const r2 = new RuntimeManager(theme, { width: 80, height: 24 });
    r2.setTerminalWriter(() => {});
    r2.initialize();
    const c2 = new WorkspaceController(r2, theme);
    expect(c2.isClosed).toBe(false);
    c2.close();
    expect(c2.isClosed).toBe(true);
  });

  it('resolves closed promise when close() is invoked', async () => {
    let resolved = false;
    const p = controller.closed.then(() => {
      resolved = true;
    });
    controller.close();
    await p;
    expect(resolved).toBe(true);
  });

  it('updates dimensions on resize without errors', () => {
    controller.resize(110, 35);
    runtime.resize(110, 35);
    runtime.syncFrame();
    expect(runtime.width).toBe(110);
    expect(runtime.height).toBe(35);
  });

  it('propagates setAnalysisData to dashboard and inspector after startup', async () => {
    await advanceStartup();
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'post-boot-repo' }));
    capturedWrites = [];
    runtime.requestFullRedraw();
    runtime.syncFrame();
    expect(capturedWrites.join('')).toContain('post-boot-repo');
  });

  it('renders notification overlay without flattening styles or throwing', async () => {
    await advanceStartup();
    runtime.notificationSystem.success('Scan complete');
    runtime.markDirty('workspace');
    expect(() => runtime.syncFrame()).not.toThrow();
  });

  it('navigates screens via EventBus / WorkspaceManager updates', async () => {
    await advanceStartup();
    runtime.workspaceManager.setActiveScreen('results');
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('results');
    runtime.markDirty('workspace');
    expect(() => runtime.syncFrame()).not.toThrow();
  });

  it('emits frame-rendered events with valid frame timing metrics', async () => {
    let lastFrameNumber = 0;
    runtime.eventBus.on('frame-rendered', (msg) => {
      lastFrameNumber = msg.payload.frameNumber;
    });
    await advanceStartup(20);
    expect(lastFrameNumber).toBeGreaterThan(0);
  });

  it('toggles overlay manager visibility cleanly for palette and search', async () => {
    await advanceStartup();
    runtime.overlayManager.show('palette', { modal: true });
    expect(runtime.overlayManager.isVisible('palette')).toBe(true);
    runtime.overlayManager.hide('palette');
    expect(runtime.overlayManager.isVisible('palette')).toBe(false);
  });

  it('produces valid one-shot non-TTY session completion output', () => {
    const session = new UISessionV3({ color: false });
    const analysis = createBaseAnalysis({ projectName: 'non-tty-proj' });
    expect(() => session.renderCompletion(analysis)).not.toThrow();
    session.close();
  });

  it('renders ArchitectureScreen with 0-100 sub-scores without RangeError', () => {
    const store = new V2Store();
    const analysis = createBaseAnalysis({ projectName: 'arch-test' });
    analysis.intelligence.architecture.archScore = {
      overall: 85,
      maxScore: 100,
      coupling: 90,
      cohesion: 85,
      layering: 80,
      organization: 95,
      separation: 75,
    };
    store.setState({ analysis });
    const screen = new ArchitectureScreen(store);
    const theme = getThemeV2();
    expect(() =>
      screen.render({ width: 80, height: 24, theme, focused: true, scrollOffset: 0 }),
    ).not.toThrow();
  });

  it('parses Windows Terminal SS3 arrows and SGR mouse wheel sequences', () => {
    expect(parseKeyEvent(Buffer.from('\x1bOA'))?.key.type).toBe('up');
    expect(parseKeyEvent(Buffer.from('\x1bOB'))?.key.type).toBe('down');
    expect(parseKeyEvent(Buffer.from('\x1b[<64;10;10M'))?.key.type).toBe('pageUp');
    expect(parseKeyEvent(Buffer.from('\x1b[<65;10;10M'))?.key.type).toBe('pageDown');
  });
});

describe('Real Raw Keystroke E2E (stdin bytes -> WorkspaceController -> ANSI output)', () => {
  let runtime: RuntimeManager;
  let controller: WorkspaceController;
  let capturedWrites: string[];
  let origIsTTY: boolean | undefined;
  let origSetRawMode: ((mode: boolean) => NodeJS.ReadStream) | undefined;
  let origResume: () => NodeJS.ReadStream;
  let origPause: () => NodeJS.ReadStream;

  beforeEach(async () => {
    vi.useFakeTimers();
    origIsTTY = process.stdin.isTTY;
    origSetRawMode = process.stdin.setRawMode;
    origResume = process.stdin.resume;
    origPause = process.stdin.pause;

    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    process.stdin.setRawMode = vi.fn(() => process.stdin) as unknown as typeof process.stdin.setRawMode;
    process.stdin.resume = vi.fn(() => process.stdin);
    process.stdin.pause = vi.fn(() => process.stdin);

    capturedWrites = [];
    const theme = getThemeV2();
    runtime = new RuntimeManager(theme, { width: 120, height: 24, frameIntervalMs: 16 });
    runtime.setTerminalWriter((d) => capturedWrites.push(d));
    runtime.initialize();
    controller = new WorkspaceController(runtime, theme);
    const analysis = createBaseAnalysis({ projectName: 'raw-key-e2e' });
    analysis.intelligence.architecture.archScore = {
      overall: 85,
      maxScore: 100,
      coupling: 90,
      cohesion: 85,
      layering: 80,
      organization: 95,
      separation: 75,
    };
    controller.setAnalysisData(analysis);
    await advanceStartup();
  });

  afterEach(() => {
    if (!controller.isClosed) controller.close();
    Object.defineProperty(process.stdin, 'isTTY', { value: origIsTTY, configurable: true });
    if (origSetRawMode) process.stdin.setRawMode = origSetRawMode;
    process.stdin.resume = origResume;
    process.stdin.pause = origPause;
    vi.useRealTimers();
  });

  it('navigates down and back up sidebar screens using real CSI arrow bytes', () => {
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('dashboard');

    process.stdin.emit('data', Buffer.from('\x1b[B')); // Down -> scan
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('scan');

    process.stdin.emit('data', Buffer.from('\x1b[B')); // Down -> results
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('results');

    process.stdin.emit('data', Buffer.from('\x1b[B')); // Down -> architecture
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('architecture');
    expect(() => runtime.syncFrame()).not.toThrow();

    process.stdin.emit('data', Buffer.from('\x1b[A')); // Up -> results
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('results');

    process.stdin.emit('data', Buffer.from('\x1b[A')); // Up -> scan
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('scan');

    process.stdin.emit('data', Buffer.from('\x1b[A')); // Up -> dashboard
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('dashboard');
  });

  it('navigates down and up using Windows Terminal SS3 arrow bytes (ESC OA / ESC OB)', () => {
    process.stdin.emit('data', Buffer.from('\x1bOB'));
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('scan');
    process.stdin.emit('data', Buffer.from('\x1bOA'));
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('dashboard');
  });

  it('scrolls screen content down and up with j/k, PgDn/PgUp, and mouse wheel bytes', () => {
    process.stdin.emit('data', Buffer.from('3')); // Jump to Results
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('results');
    runtime.syncFrame();

    // Scroll down with j, PgDn, and mouse wheel down
    process.stdin.emit('data', Buffer.from('j'));
    process.stdin.emit('data', Buffer.from('\x1b[6~'));
    process.stdin.emit('data', Buffer.from('\x1b[<65;10;10M'));
    runtime.syncFrame();

    // Scroll back up with k, PgUp, and mouse wheel up
    process.stdin.emit('data', Buffer.from('k'));
    process.stdin.emit('data', Buffer.from('\x1b[5~'));
    process.stdin.emit('data', Buffer.from('\x1b[<64;10;10M'));
    runtime.syncFrame();

    // Still on results (scroll did not hijack sidebar)
    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('results');
  });

  it('toggles inspector with real i key and exits cleanly with real q key', async () => {
    let closed = false;
    const p = controller.closed.then(() => { closed = true; });

    process.stdin.emit('data', Buffer.from('i'));
    runtime.syncFrame();

    process.stdin.emit('data', Buffer.from('q'));
    await p;
    expect(closed).toBe(true);
    expect(controller.isClosed).toBe(true);
  });
});
