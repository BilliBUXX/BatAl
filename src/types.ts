export type SoundType = 'siren' | 'beep-pulse' | 'sonar' | 'space-alert' | 'custom-file';

export interface SoundPreset {
  id: SoundType;
  name: string;
  description: string;
  category: string;
  settings: {
    frequency: number;
    duration: number; // in seconds
    modRate: number; // speed of LFO
    modDepth: number; // depth of modulation
    pulseRate: number; // frequency of beeps
    waveType: 'sine' | 'square' | 'sawtooth' | 'triangle';
  };
}

export interface TelemetryPoint {
  timestamp: number;
  level: number; // 0 to 100
  isCharging: boolean;
}

export interface BatteryState {
  level: number; // 0 to 100
  isCharging: boolean;
  chargingTime: number; // seconds
  dischargingTime: number; // seconds
  isSupported: boolean; // battery API supported of browser
  usingSimulator: boolean;
}
