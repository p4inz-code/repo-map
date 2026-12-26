/**
 * StartupBoot — the complete startup boot sequence for the V3 Experience Engine.
 *
 * Drives the full startup pipeline:
 * 1. Terminal clear
 * 2. Cyan logo appears
 * 3. Logo glow animation
 * 4. Version fades in
 * 5. Runtime/Workspace/Theme/FrameGraph/Plugins initialize
 * 6. Repository loading animation
 * 7. Workspace expands
 * 8. Dashboard fades in
 *
 * Everything flows through the AnimationScheduler. No blocking sleeps.
 * The StartupTimeline drives stage progression — animations are registered
 * with the scheduler and run in parallel with timeline advancement.
 *
 * # Architecture
 * ```
 * StartupTimeline (drives stage transitions)
 *   └── AnimationScheduler (drives per-stage animations)
 *         └── RuntimeManager (receives frame updates)
 * ```
 *
 * # No random durations
 * All animation durations are deterministic and based on the estimated
 * duration of each timeline stage.
 */

import type { AnimationScheduler } from '../../animation/scheduler.js';
import type { RuntimeManager } from '../../runtime/manager.js';
import type { EventBus } from '../../event-bus/bus.js';
import type { StartupOptions } from './types.js';
import { StartupTimeline } from './timeline.js';
import { easeOutCubic } from '../../animation/easing.js';

// ─── StartupBoot ──────────────────────────────────────────────────

export class StartupBoot {
  /** Reference to the runtime manager (for frame updates). */
  private readonly _runtime: RuntimeManager;

  /** Reference to the animation scheduler. */
  private readonly _scheduler: AnimationScheduler;

  /** Reference to the event bus. */
  private readonly _eventBus: EventBus;

  /** The startup timeline driving stage transitions. */
  private readonly _timeline: StartupTimeline;

  /** Options. */
  private readonly _options: StartupOptions;

  /** Whether the boot sequence is running. */
  private _running: boolean = false;

  /** Whether the boot sequence has completed. */
  private _completed: boolean = false;

  /** Animation IDs for cleanup. */
  private _activeAnimationIds: string[] = [];

  /** Frame subscription for updating the timeline. */
  private _frameUnsub: (() => void) | null = null;

  /** Current glow intensity (0..1) read by renderer for logo pulse. */
  private _glowIntensity: number = 0;

  /** Current reveal progress of the startup frame (0..1). */
  private _revealProgress: number = 0;

  /** Version fade progress (0..1) for version string animation. */
  private _versionFadeProgress: number = 0;

  constructor(
    runtime: RuntimeManager,
    scheduler: AnimationScheduler,
    eventBus: EventBus,
    options?: StartupOptions,
  ) {
    this._runtime = runtime;
    this._scheduler = scheduler;
    this._eventBus = eventBus;
    this._options = options ?? {};
    this._timeline = new StartupTimeline(options);
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  /**
   * Start the boot sequence.
   *
   * @returns A promise that resolves when boot completes.
   */
  start(): Promise<void> {
    if (this._running) return Promise.resolve();

    this._running = true;
    this._completed = false;

    return new Promise((resolve) => {
      // Request full redraw for boot frame
      this._runtime.requestFullRedraw();

      // Listen for timeline completion
      this._timeline.onComplete(() => {
        this._completed = true;
        this._running = false;

        // Cleanup frame subscription
        if (this._frameUnsub) {
          this._frameUnsub();
          this._frameUnsub = null;
        }

        // Emit animation-completed to signal boot is done
        // Frame renders will now show the dashboard
        this._runtime.requestFullRedraw();
        this._runtime.markDirty('workspace');
        this._runtime.markDirty('sidebar');
        this._runtime.markDirty('header');
        this._runtime.markDirty('status-bar');
        resolve();
      });

      // Advance the timeline each frame
      // Use the runtime's frame pipeline by subscribing to render events
      const sub = this._eventBus.on('frame-rendered', (msg) => {
        if (this._running && !this._completed) {
          const dt = msg.payload.deltaTimeMs ?? 16;
          this._timeline.update(dt);

          // Mark layers dirty to ensure continuous rendering during startup.
          // The render loop always renders all layers, but marking dirty
          // here is an additional safety net for any system that checks
          // dirty flags in FrameContext.dirtyLayers.
          this._runtime.markDirty('workspace');
          this._runtime.markDirty('header');
          this._runtime.markDirty('background');

          // Register per-stage animations based on current stage
          this._updateStageAnimations();
        }
      });
      this._frameUnsub = sub.unsubscribe.bind(sub);

      // Start the timeline
      this._timeline.start();

      // Start initial-stage animations
      this._updateStageAnimations();
    });
  }

  /**
   * Interrupt the boot sequence.
   * Interruptible stages are skipped immediately.
   */
  interrupt(): void {
    if (!this._running || this._completed) return;

    // Cancel all active animations
    for (const id of this._activeAnimationIds) {
      this._scheduler.cancel(id);
    }
    this._activeAnimationIds = [];

    this._timeline.interrupt();
  }

  // ── Accessors ─────────────────────────────────────────────────

  /** Whether the boot sequence is running. */
  get isRunning(): boolean {
    return this._running;
  }

  /** Whether the boot sequence has completed. */
  get completed(): boolean {
    return this._completed;
  }

  /** Get the current glow intensity for logo rendering (0..1). */
  get glowIntensity(): number {
    return this._glowIntensity;
  }

  /** Get the current startup reveal progress (0..1). */
  get revealProgress(): number {
    return this._revealProgress;
  }

  /** Get the version fade progress (0..1) for version string dimming. */
  get versionFadeProgress(): number {
    return this._versionFadeProgress;
  }

  /** Get the underlying timeline. */
  get timeline(): StartupTimeline {
    return this._timeline;
  }

  // ── Internal ──────────────────────────────────────────────────

  /**
   * Update per-stage animations when the stage changes.
   * Called each frame by the frame-rendered callback.
   */
  private _updateStageAnimations(): void {
    const stage = this._timeline.currentStage;
    if (!stage) return;

    // Start the logo glow animation when the logo-glow stage begins.
    // The method is idempotent — it checks if the animation is already running.
    if (stage.id === 'logo-glow') {
      this._startGlowAnimation();
    }
    if (stage.id === 'version-fade') {
      this._startVersionFadeAnimation();
    }
    if (stage.id === 'dashboard-fade') {
      this._startDashboardRevealAnimation();
    }

    // Cancel animations from previous stages
    // (Keep them if they're still running — the scheduler handles this)
  }

  /**
   * Register a reusable glow-pulse animation.
   * Creates an opacity pulse that loops.
   */
  private _startGlowAnimation(): void {
    if (this._activeAnimationIds.includes('boot-logo-glow')) return;
    const anim = this._scheduler.animate({
      id: 'boot-logo-glow',
      duration: this._findStageDuration('logo-glow', 600),
      from: 0.3,
      to: 1.0,
      easing: easeOutCubic,
      onTick: (value) => {
        // Store the current glow value for the renderer to read
        this._glowIntensity = value;
        this._runtime.markDirty('workspace');
        this._runtime.markDirty('header');
      },
    });
    this._activeAnimationIds.push(anim.id);
  }

  /**
   * Register a version fade-in animation.
   * Stores the fade value for the renderer to read.
   */
  private _startVersionFadeAnimation(): void {
    if (this._activeAnimationIds.includes('boot-version-fade')) return;
    const anim = this._scheduler.animate({
      id: 'boot-version-fade',
      duration: this._findStageDuration('version-fade', 300),
      from: 0,
      to: 1,
      easing: easeOutCubic,
      onTick: (value) => {
        this._versionFadeProgress = value;
        this._runtime.markDirty('workspace');
      },
    });
    this._activeAnimationIds.push(anim.id);
  }

  /**
   * Register a dashboard reveal animation for the final stage transition.
   * During this stage, revealProgress goes from 0→1, causing the startup
   * frame content to dim/fade out just before the dashboard appears.
   */
  private _startDashboardRevealAnimation(): void {
    if (this._activeAnimationIds.includes('boot-dashboard-reveal')) return;
    const anim = this._scheduler.animate({
      id: 'boot-dashboard-reveal',
      duration: this._findStageDuration('dashboard-fade', 300),
      from: 0,
      to: 1,
      easing: easeOutCubic,
      onTick: (value) => {
        this._revealProgress = value;
        this._runtime.markDirty('workspace');
      },
    });
    this._activeAnimationIds.push(anim.id);
  }



  /**
   * Find a stage's estimated duration by ID.
   */
  private _findStageDuration(stageId: string, fallback: number): number {
    const stage = this._timeline.stages.find((s) => s.id === stageId);
    return stage ? stage.estimatedDurationMs : fallback;
  }
}
