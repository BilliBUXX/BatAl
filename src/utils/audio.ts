import { SoundPreset } from '../types';

let audioCtx: AudioContext | null = null;
let activeOscillators: { osc: OscillatorNode; gain: GainNode; interval?: number }[] = [];

// Initialize or retrieve standard AudioContext after user gesture
export function getAudioContext(): AudioContext {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

// Play a synthesized sound preset
export function playPresetAlert(preset: SoundPreset, volume: number, stopAfterMs?: number): () => void {
  const ctx = getAudioContext();
  const mainGain = ctx.createGain();
  mainGain.gain.setValueAtTime(volume, ctx.currentTime);
  mainGain.connect(ctx.destination);

  let intervalId: any;
  const nodes: { osc: OscillatorNode; gain: GainNode }[] = [];

  const cleanup = () => {
    clearInterval(intervalId);
    nodes.forEach(node => {
      try {
        node.osc.stop();
        node.osc.disconnect();
      } catch (e) {}
      try {
        node.gain.disconnect();
      } catch (e) {}
    });
    try {
      mainGain.disconnect();
    } catch (e) {}
  };

  const settings = preset.settings;

  if (preset.id === 'siren') {
    // Elegant sweeping siren mapping (LFO -> Frequency)
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();

    osc.type = settings.waveType;
    osc.frequency.setValueAtTime(settings.frequency, ctx.currentTime);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(settings.modRate, ctx.currentTime);
    lfoGain.gain.setValueAtTime(settings.modDepth, ctx.currentTime);

    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    osc.connect(mainGain);

    osc.start();
    lfo.start();

    nodes.push({ osc, gain: lfoGain as any });
    nodes.push({ osc: lfo, gain: mainGain });

  } else if (preset.id === 'beep-pulse') {
    // Repeating critical high-pitched beeps
    const beepLength = 0.15;
    const intervalTime = 1000 / settings.pulseRate;

    const playBeep = () => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = settings.waveType;
      osc.frequency.setValueAtTime(settings.frequency, ctx.currentTime);

      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.02);
      gain.gain.setValueAtTime(volume, ctx.currentTime + beepLength - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + beepLength);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + beepLength);

      setTimeout(() => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch (e) {}
      }, beepLength * 1500);
    };

    // Initial alert and set interval
    playBeep();
    intervalId = setInterval(playBeep, intervalTime);

  } else if (preset.id === 'sonar') {
    // Sonar ping sound
    const pingInterval = 2000;

    const playPing = () => {
      const time = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(settings.frequency, time);
      // Sweeps slightly upward or downward
      osc.frequency.exponentialRampToValueAtTime(settings.frequency * 0.7, time + 1.2);

      gainNode.gain.setValueAtTime(volume, time);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, time + 1.5);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(time);
      osc.stop(time + 1.8);

      setTimeout(() => {
        try {
          osc.disconnect();
          gainNode.disconnect();
        } catch (e) {}
      }, 2000);
    };

    playPing();
    intervalId = setInterval(playPing, pingInterval);

  } else if (preset.id === 'space-alert') {
    // Retro alien laser warble style alerting
    const intervalTime = 1200;

    const playWarble = () => {
      const time = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = settings.waveType;
      osc.frequency.setValueAtTime(settings.frequency, time);
      // Fast sweeping pitch down
      osc.frequency.exponentialRampToValueAtTime(settings.frequency / 3, time + 0.8);

      // Fast amplitude vibrato/pulsing
      const vibrato = ctx.createOscillator();
      const vibratoGain = ctx.createGain();
      vibrato.frequency.setValueAtTime(settings.modRate * 2, time);
      vibratoGain.gain.setValueAtTime(settings.modDepth / 100, time);
      
      vibrato.connect(vibratoGain);
      vibratoGain.connect(gainNode.gain); // Modulate volume

      gainNode.gain.setValueAtTime(volume, time);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, time + 0.9);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      vibrato.start(time);
      osc.start(time);
      
      vibrato.stop(time + 1.0);
      osc.stop(time + 1.0);

      setTimeout(() => {
        try {
          osc.disconnect();
          vibrato.disconnect();
          vibratoGain.disconnect();
          gainNode.disconnect();
        } catch (e) {}
      }, 1500);
    };

    playWarble();
    intervalId = setInterval(playWarble, intervalTime);
  }

  if (stopAfterMs) {
    setTimeout(cleanup, stopAfterMs);
  }

  return cleanup;
}

// Synthesize a custom single frequency alert for file-upload fallback or fast custom beeps
export function playDirectFreq(frequency: number, duration: number, type: 'sine'|'square'|'triangle'|'sawtooth' = 'sine', volume: number = 0.5) {
  try {
    const ctx = getAudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(frequency, ctx.currentTime);
    
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.05);
    gain.gain.setValueAtTime(volume, ctx.currentTime + duration - 0.05);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (error) {
    console.warn('Direct sound play failed:', error);
  }
}
