export function playTimerChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
    };

    playTone(587.33, 0, 0.45);
    playTone(880, 0.18, 0.65);
    playTone(1174.66, 0.36, 0.85);

    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 1500);
  } catch {
    // Ignore audio context restrictions
  }
}

export class SpeechPlayer {
  private audioCtx: AudioContext | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private onStateChange?: (playingId: string | null) => void;
  private currentId: string | null = null;

  constructor(onStateChange?: (playingId: string | null) => void) {
    this.onStateChange = onStateChange;
  }

  // Must be called synchronously during a user click/keypress gesture so async TTS playback is never blocked
  unlock(): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
    } catch {
      // Ignore AudioContext unlock errors
    }
  }

  async playBase64Wav(base64Audio: string, messageId: string): Promise<void> {
    this.stop();
    this.currentId = messageId;
    this.onStateChange?.(messageId);

    try {
      this.unlock();
      if (this.audioCtx) {
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume();
        }
        const binary = atob(base64Audio);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const decoded = await this.audioCtx.decodeAudioData(bytes.buffer.slice(0));
        if (this.currentId !== messageId) return;

        const source = this.audioCtx.createBufferSource();
        source.buffer = decoded;
        source.connect(this.audioCtx.destination);
        this.activeSource = source;

        source.onended = () => {
          if (this.currentId === messageId) {
            this.currentId = null;
            this.activeSource = null;
            this.onStateChange?.(null);
          }
        };
        source.start(0);
        return;
      }
    } catch {
      // Fall through to HTMLAudioElement fallback
    }

    const audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
    this.fallbackAudio = audio;
    audio.onended = () => {
      if (this.currentId === messageId) {
        this.currentId = null;
        this.fallbackAudio = null;
        this.onStateChange?.(null);
      }
    };
    audio.onerror = () => {
      if (this.currentId === messageId) {
        this.currentId = null;
        this.fallbackAudio = null;
        this.onStateChange?.(null);
      }
    };
    await audio.play().catch(() => {
      this.currentId = null;
      this.fallbackAudio = null;
      this.onStateChange?.(null);
    });
  }

  speakWithBrowserFallback(text: string, messageId: string): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.stop();
    const cleaned = text.replace(/[*_`#>~]/g, '').trim();
    if (!cleaned) return;
    const utterance = new SpeechSynthesisUtterance(cleaned);
    this.currentId = messageId;
    this.onStateChange?.(messageId);
    utterance.onend = () => {
      if (this.currentId === messageId) {
        this.currentId = null;
        this.onStateChange?.(null);
      }
    };
    utterance.onerror = () => {
      if (this.currentId === messageId) {
        this.currentId = null;
        this.onStateChange?.(null);
      }
    };
    window.speechSynthesis.speak(utterance);
  }

  stop(): void {
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // Ignore already stopped source
      }
      this.activeSource.disconnect();
      this.activeSource = null;
    }
    if (this.fallbackAudio) {
      this.fallbackAudio.pause();
      this.fallbackAudio.src = '';
      this.fallbackAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (this.currentId !== null) {
      this.currentId = null;
      this.onStateChange?.(null);
    }
  }
}
