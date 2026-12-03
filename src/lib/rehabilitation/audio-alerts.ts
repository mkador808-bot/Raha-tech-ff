/**
 * Lightweight Web Audio API Feedback Synthesizer for Real-Time AI Physiotherapy.
 *
 * - Pleasant rising chime on valid repetition completion.
 * - Soft throttled warning tone on technique error (never repeats every frame).
 * - Respects mute/unmute state and browser autoplay policies.
 */

const WARNING_COOLDOWN_MS = 2800;

export class ExerciseAudioAlerts {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastWarningTs = 0;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Call inside a user click gesture to unlock Web Audio under autoplay rules. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Audio unavailable in this environment
    }
  }

  playValidRep(): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.setValueAtTime(880.0, now + 0.11); // A5
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  playTechniqueWarning(): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastWarningTs < WARNING_COOLDOWN_MS) {
      return;
    }
    this.lastWarningTs = nowMs;

    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.frequency.setValueAtTime(260, now);
      osc.frequency.setValueAtTime(210, now + 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // Ignore transient Web Audio errors
    }
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
