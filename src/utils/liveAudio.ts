function downsampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number
): Float32Array {
  if (inputSampleRate === targetSampleRate) return input;
  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = srcIdx - idx0;
    output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return output;
}

function float32ToPcm16Base64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(byteLength / 2);
  const floats = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    floats[i] = int16 / 32768;
  }
  return floats;
}

export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  public isMuted = false;

  private callbacks: {
    onReady?: () => void;
    onInputTranscript?: (text: string) => void;
    onOutputTranscript?: (text: string) => void;
    onTurnComplete?: () => void;
    onAction?: (action: Record<string, unknown>) => void;
    onSpeakingChange?: (speaking: boolean) => void;
    onMicLevel?: (level: number) => void;
    onError?: (message: string) => void;
    onClose?: () => void;
  };

  constructor(callbacks: LiveVoiceClient['callbacks']) {
    this.callbacks = callbacks;
  }

  async connect(voice: string, workspaceContext: Record<string, unknown>): Promise<void> {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    // Create & unlock output AudioContext immediately inside user click gesture BEFORE async getUserMedia
    const outputCtx = new AudioCtx({ sampleRate: 24000 });
    if (outputCtx.state === 'suspended') {
      void outputCtx.resume();
    }
    this.outputCtx = outputCtx;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.mediaStream = stream;

    const inputCtx = new AudioCtx({ sampleRate: 16000 });
    if (inputCtx.state === 'suspended') await inputCtx.resume();
    if (outputCtx.state === 'suspended') await outputCtx.resume();

    this.inputCtx = inputCtx;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/api/jarvis/live`);
    this.ws = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'init',
          voice,
          workspaceContext,
        })
      );
      this.startMicPipeline();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          data?: string;
          text?: string;
          action?: Record<string, unknown>;
          message?: string;
        };

        if (msg.type === 'ready') {
          this.callbacks.onReady?.();
        } else if (msg.type === 'audio' && msg.data) {
          this.enqueueOutputAudio(msg.data);
        } else if (msg.type === 'interrupted') {
          this.clearOutputAudio();
        } else if (msg.type === 'inputTranscript' && msg.text) {
          this.callbacks.onInputTranscript?.(msg.text);
        } else if (msg.type === 'outputTranscript' && msg.text) {
          this.callbacks.onOutputTranscript?.(msg.text);
        } else if (msg.type === 'turnComplete') {
          this.callbacks.onTurnComplete?.();
        } else if (msg.type === 'action' && msg.action) {
          this.callbacks.onAction?.(msg.action);
        } else if (msg.type === 'error' && msg.message) {
          this.callbacks.onError?.(msg.message);
        } else if (msg.type === 'closed') {
          this.disconnect();
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onerror = () => {
      this.callbacks.onError?.('Live voice connection encountered an error.');
    };

    ws.onclose = () => {
      this.cleanup();
      this.callbacks.onClose?.();
    };
  }

  private startMicPipeline(): void {
    if (!this.inputCtx || !this.mediaStream) return;

    const source = this.inputCtx.createMediaStreamSource(this.mediaStream);
    const analyser = this.inputCtx.createAnalyser();
    analyser.fftSize = 256;
    this.analyser = analyser;

    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    this.processor = processor;

    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(analyser);
    analyser.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);

    const actualRate = this.inputCtx.sampleRate;
    processor.onaudioprocess = (e) => {
      if (this.isMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const inputData = e.inputBuffer.getChannelData(0);
      const resampled = downsampleFloat32(inputData, actualRate, 16000);
      const base64 = float32ToPcm16Base64(resampled);
      this.ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
    };

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const pumpMeter = () => {
      if (!this.analyser) return;
      if (this.isMuted) {
        this.callbacks.onMicLevel?.(0);
      } else {
        this.analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) sum += freqData[i];
        const avg = sum / Math.max(1, freqData.length);
        this.callbacks.onMicLevel?.(Math.min(1, avg / 90));
      }
      this.rafId = requestAnimationFrame(pumpMeter);
    };
    this.rafId = requestAnimationFrame(pumpMeter);
  }

  private enqueueOutputAudio(base64Pcm: string): void {
    if (!this.outputCtx) return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    const floats = pcm16Base64ToFloat32(base64Pcm);
    if (floats.length === 0) return;

    const audioBuffer = this.outputCtx.createBuffer(1, floats.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(floats), 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.02;
    }

    const startTime = this.nextStartTime;
    this.nextStartTime = startTime + audioBuffer.duration;

    this.activeSources.add(source);
    this.callbacks.onSpeakingChange?.(true);

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.callbacks.onSpeakingChange?.(false);
      }
    };

    source.start(startTime);
  }

  private clearOutputAudio(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.callbacks.onSpeakingChange?.(false);
  }

  sendText(text: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'text', text }));
    return true;
  }

  disconnect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    } else {
      this.cleanup();
      this.callbacks.onClose?.();
    }
  }

  private cleanup(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearOutputAudio();
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => undefined);
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => undefined);
      this.outputCtx = null;
    }
    this.ws = null;
  }
}
