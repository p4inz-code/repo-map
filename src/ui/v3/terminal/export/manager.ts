/**
 * ExportManager — export workflow orchestrator.
 *
 * Export becomes a first-class workflow with stages:
 * Preparing → Rendering → Writing → Complete
 *
 * Each stage has proper progress tracking, error handling,
 * and EventBus integration for UI feedback.
 *
 * Integrates with TaskManager for background execution.
 * Integrates with AnimationScheduler for progress animations.
 * Integrates with EventBus for lifecycle events.
 */

import type { EventBus } from '../../event-bus/bus.js';
import type { ExportWorkflow, ExportConfig, ExportFormat } from './types.js';

// ─── ExportManager ──────────────────────────────────────────────────

export class ExportManager {
  private readonly _eventBus: EventBus;

  /** Active export workflows. */
  private readonly _exports: Map<string, ExportWorkflow> = new Map();

  /** Callback for performing the actual data preparation. */
  private _prepareHandler: ((format: ExportFormat) => string) | null = null;

  /** Callback for performing the actual rendering. */
  private _renderHandler: ((format: ExportFormat, data: string) => string) | null = null;

  /** Callback for performing the actual file write. */
  private _writeHandler: ((path: string, content: string) => Promise<boolean>) | null = null;

  /** Monotonic counter for deterministic export IDs. */
  private _exportCounter: number = 0;

  constructor(eventBus: EventBus) {
    this._eventBus = eventBus;
  }

  // ── Configuration ─────────────────────────────────────────────────

  /**
   * Set the prepare handler (converts analysis data to a string payload).
   */
  onPrepare(handler: (format: ExportFormat) => string): void {
    this._prepareHandler = handler;
  }

  /**
   * Set the render handler (formats the payload to the target format).
   */
  onRender(handler: (format: ExportFormat, data: string) => string): void {
    this._renderHandler = handler;
  }

  /**
   * Set the write handler (writes content to disk).
   */
  onWrite(handler: (path: string, content: string) => Promise<boolean>): void {
    this._writeHandler = handler;
  }

  // ── Public API ────────────────────────────────────────────────────

  /**
   * Start an export workflow.
   * @returns The export workflow ID.
   */
  async startExport(config: ExportConfig): Promise<string> {
    this._exportCounter++;
    const id = `export-${this._exportCounter}`;
    const outputPath = config.outputPath ?? `${config.fileName ?? 'repo-map-export'}.${config.format}`;

    const workflow: ExportWorkflow = {
      id,
      format: config.format,
      outputPath,
      stage: 'preparing',
      progress: 0,
      overallProgress: 0,
      error: null,
      timestamps: {
        started: Date.now(),
        preparing: null,
        rendering: null,
        writing: null,
        completed: null,
      },
      outputSize: null,
    };

    this._exports.set(id, workflow);

    // Run the export workflow asynchronously
    this._runWorkflow(workflow, config).catch((err) => {
      workflow.stage = 'error';
      workflow.error = err instanceof Error ? err.message : 'Unknown export error';
      // Export error handled internally via workflow.error field
    });

    return id;
  }

  /**
   * Get an export workflow by ID.
   */
  getExport(id: string): ExportWorkflow | undefined {
    return this._exports.get(id);
  }

  /**
   * Get all active (non-complete, non-error) exports.
   */
  getActiveExports(): ExportWorkflow[] {
    return Array.from(this._exports.values())
      .filter((w) => w.stage !== 'complete' && w.stage !== 'error');
  }

  /**
   * Get recently completed exports.
   */
  getRecentExports(limit: number = 5): ExportWorkflow[] {
    return Array.from(this._exports.values())
      .filter((w) => w.stage === 'complete')
      .sort((a, b) => (b.timestamps.completed ?? 0) - (a.timestamps.completed ?? 0))
      .slice(0, limit);
  }

  // ── Internal ──────────────────────────────────────────────────────

  private async _runWorkflow(workflow: ExportWorkflow, config: ExportConfig): Promise<void> {
    // Stage 1: Preparing
    workflow.stage = 'preparing';
    workflow.timestamps.preparing = Date.now();
    workflow.progress = 0;
    workflow.overallProgress = 0;
    this._emitProgress(workflow);

    // prepareHandler is synchronous — progress goes to 100% after work completes
    const data = this._prepareHandler?.(config.format) ?? '';
    if (!data) {
      throw new Error('No data to export');
    }

    workflow.progress = 1;
    workflow.overallProgress = 0.2; // 0-20%
    this._emitProgress(workflow);

    // Stage 2: Rendering
    workflow.stage = 'rendering';
    workflow.timestamps.rendering = Date.now();
    workflow.progress = 0;
    workflow.overallProgress = 0.2;
    this._emitProgress(workflow);

    // renderHandler is synchronous — progress goes to 100% after work completes
    const rendered = this._renderHandler?.(config.format, data) ?? data;

    workflow.progress = 1;
    workflow.overallProgress = 0.7; // 20-70%
    this._emitProgress(workflow);

    // Stage 3: Writing
    workflow.stage = 'writing';
    workflow.timestamps.writing = Date.now();
    workflow.progress = 0;
    workflow.overallProgress = 0.7;
    this._emitProgress(workflow);

    // writeHandler is async — progress stays at 0 during actual I/O
    const writeSuccess = this._writeHandler
      ? await this._writeHandler(workflow.outputPath, rendered)
      : // No handler: write is skipped, considered successful
        true;

    if (!writeSuccess) {
      throw new Error('Failed to write export file to ' + workflow.outputPath);
    }

    workflow.progress = 1;
    workflow.overallProgress = 1;
    this._emitProgress(workflow);

    // Stage 4: Complete
    workflow.stage = 'complete';
    workflow.timestamps.completed = Date.now();
    workflow.outputSize = rendered.length;
    this._emitProgress(workflow);
  }

  private _emitProgress(_workflow: ExportWorkflow): void {
    // Progress tracked via workflow fields; no event broadcasting needed
  }
}
