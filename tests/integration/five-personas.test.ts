import { describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import { run } from '../../src/index.js';
import { RuntimeManager } from '../../src/ui/v3/runtime/manager.js';
import { WorkspaceController } from '../../src/ui/v3/workspace/controller.js';
import { getThemeV2 } from '../../src/ui/v2/theme/index.js';
import { createBaseAnalysis } from '../helpers.js';

const SIMPLE_REPO = path.resolve('tests/fixtures/simple-repo');
const MULTI_REPO = path.resolve('tests/fixtures/multi-lang-repo');

describe('Five-Persona End-to-End Product Walkthrough (Rule 27)', () => {
  it('Persona 1 (Maya, new contributor): gets fast stats summary on simple-repo', async () => {
    const out = await run(['node', 'repo-map', SIMPLE_REPO, '--stats', '--no-color']);
    expect(out).toContain('Files: 4');
    expect(out).toContain('TypeScript');
  });

  it('Persona 2 (Devon, CI engineer): gets valid parseable JSON with --json', async () => {
    const out = await run(['node', 'repo-map', MULTI_REPO, '--json', '--no-color']);
    const parsed = JSON.parse(out);
    expect(parsed.projectName).toBe('multi-lang-repo');
    expect(parsed.stats.totalFiles).toBeGreaterThan(0);
    expect(parsed.technologies.length).toBeGreaterThan(0);
  });

  it('Persona 3 (Kai, keyboard-only TUI user): boots workspace, navigates, opens overlays, and exits cleanly', async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    const theme = getThemeV2();
    const runtime = new RuntimeManager(theme, { width: 100, height: 30, frameIntervalMs: 16 });
    runtime.setTerminalWriter((d) => writes.push(d));
    runtime.initialize();
    const controller = new WorkspaceController(runtime, theme);
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'kai-workspace' }));

    for (let i = 0; i < 280; i++) {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
    }

    expect(runtime.workspaceManager.getContext().activeScreenId).toBe('dashboard');
    runtime.workspaceManager.setActiveScreen('architecture');
    runtime.overlayManager.show('palette', { modal: true });
    runtime.syncFrame();
    expect(runtime.overlayManager.isVisible('palette')).toBe(true);
    runtime.overlayManager.hide('palette');

    controller.close();
    expect(controller.isClosed).toBe(true);
    expect(writes.join('')).not.toContain('[INSTRUMENT]');
    vi.useRealTimers();
  });

  it('Persona 4 (Priya, split-pane developer): resizes from 120x36 to 40x15 and back without errors', () => {
    const theme = getThemeV2();
    const runtime = new RuntimeManager(theme, { width: 120, height: 36 });
    runtime.setTerminalWriter(() => {});
    runtime.initialize();
    const controller = new WorkspaceController(runtime, theme);
    controller.setAnalysisData(createBaseAnalysis({ projectName: 'priya-resize' }));

    expect(() => {
      runtime.syncFrame();
      runtime.resize(40, 15);
      controller.resize(40, 15);
      runtime.syncFrame();
      runtime.resize(100, 30);
      controller.resize(100, 30);
      runtime.syncFrame();
    }).not.toThrow();

    controller.close();
  });

  it('Persona 5 (Sam, architect): runs --suggest, --tree, and handles invalid path cleanly', async () => {
    const suggestOut = await run(['node', 'repo-map', SIMPLE_REPO, '--suggest', '--no-color']);
    expect(suggestOut).toContain('Improvement Suggestions');

    const treeOut = await run(['node', 'repo-map', SIMPLE_REPO, '--tree', '--no-color']);
    expect(treeOut).toContain('src/');
    expect(treeOut).toContain('app.ts');
    expect(treeOut).toContain('package.json');

    await expect(run(['node', 'repo-map', path.resolve('nonexistent-path-abc')])).rejects.toThrow(
      /Path does not exist/,
    );
  });
});
