import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Battery, 
  BatteryCharging, 
  BatteryWarning, 
  Volume2, 
  VolumeX, 
  Play, 
  Square, 
  Settings, 
  Upload, 
  Info, 
  Sliders, 
  Zap, 
  AlertTriangle, 
  Move, 
  Minimize2, 
  Maximize2, 
  Activity, 
  Volume, 
  InfoIcon, 
  RefreshCw,
  BellOff
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { SoundPreset, SoundType, BatteryState, TelemetryPoint } from './types';
import { playPresetAlert, playDirectFreq, getAudioContext } from './utils/audio';

const PRESETS: SoundPreset[] = [
  {
    id: 'siren',
    name: 'Siren Emergency Sweep',
    description: 'High-low warble siren sweep',
    category: 'Emergency',
    settings: { frequency: 700, duration: 4, modRate: 2.2, modDepth: 280, pulseRate: 1, waveType: 'sawtooth' }
  },
  {
    id: 'beep-pulse',
    name: 'Critical Staccato Beep',
    description: 'Fast periodic high frequencies for maximum alert',
    category: 'Beep',
    settings: { frequency: 2600, duration: 2, modRate: 0, modDepth: 0, pulseRate: 4, waveType: 'square' }
  },
  {
    id: 'sonar',
    name: 'Submarine Sonar Radar',
    description: 'A deep metallic ping with exponential volume decay',
    category: 'Sonar',
    settings: { frequency: 1100, duration: 3, modRate: 1.1, modDepth: 60, pulseRate: 1, waveType: 'sine' }
  },
  {
    id: 'space-alert',
    name: 'Command Space Scan',
    description: 'Retro futuristic descending sweeping pulse alert',
    category: 'Sci-Fi',
    settings: { frequency: 1400, duration: 3, modRate: 7, modDepth: 400, pulseRate: 1.5, waveType: 'triangle' }
  }
];

export default function App() {
  // Battery State & Tracking
  const [battery, setBattery] = useState<BatteryState>({
    level: 12.0, // Default start below standard (e.g. 12% to easily let them see it and slide down to < 5%)
    isCharging: false,
    chargingTime: 0,
    dischargingTime: 0,
    isSupported: false,
    usingSimulator: true, // Default to true so they can test immediately inside iframe contexts!
  });

  // Simulator controls
  const [simLevel, setSimLevel] = useState<number>(12.0);
  const [simIsCharging, setSimIsCharging] = useState<boolean>(false);
  const [simDischargeRate, setSimDischargeRate] = useState<number>(1); // percent per minute (under simulation, we can speed up)
  const [simSpeedMultiplier, setSimSpeedMultiplier] = useState<'normal' | 'fast' | 'hyper'>('fast'); // hyper = 1% drop every 1 second, fast = every 5 seconds, normal = real battery rate

  // Alarm settings
  const [alarmThreshold, setAlarmThreshold] = useState<number>(5.0); // Exact 5% charge alert by default
  const [isSnoozed, setIsSnoozed] = useState<boolean>(false);
  const [snoozeTimeRemaining, setSnoozeTimeRemaining] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [alarmTriggerCount, setAlarmTriggerCount] = useState<number>(0);

  // Sound Synth customization state
  const [selectedPresetId, setSelectedPresetId] = useState<SoundType>('beep-pulse');
  const [soundVolume, setSoundVolume] = useState<number>(0.65);
  const [customFile, setCustomFile] = useState<File | null>(null);
  const [customFileUrl, setCustomFileUrl] = useState<string | null>(null);
  const [customPitch, setCustomPitch] = useState<number>(2600);
  const [customPulseRate, setCustomPulseRate] = useState<number>(4);
  const [customWaveType, setCustomWaveType] = useState<'sine' | 'square' | 'triangle' | 'sawtooth'>('square');
  const [testSoundPlaying, setTestSoundPlaying] = useState<boolean>(false);

  // Floating Overlay State & Position
  const [showOverlay, setShowOverlay] = useState<boolean>(true);
  const [isOverlayMinimized, setIsOverlayMinimized] = useState<boolean>(false);
  const [overlayPos, setOverlayPos] = useState({ x: 0, y: 0 }); // Dynamically set on mount
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartOffset = useRef({ x: 0, y: 0 });
  const overlayRef = useRef<HTMLDivElement>(null);

  // Telemetry buffer
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [averagePowerDropRate, setAveragePowerDropRate] = useState<number>(0); // power drop % per minute

  // Current countdown timer state. Above/below 5%, timer plays alarm every minute (60 seconds countdown)
  const [countdown, setCountdown] = useState<number>(60);
  const [isAlarmActive, setIsAlarmActive] = useState<boolean>(false);

  // Refs for audio player
  const stopAlertRef = useRef<(() => void) | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);

  // Setup initial overlay position on mount to ensure responsiveness
  useEffect(() => {
    setOverlayPos({
      x: window.innerWidth - 360,
      y: 84
    });
  }, []);

  // Sync actual system battery if supported
  useEffect(() => {
    if ('getBattery' in navigator) {
      (navigator as any).getBattery().then((bat: any) => {
        setBattery(prev => ({
          ...prev,
          level: bat.level * 100,
          isCharging: bat.charging,
          chargingTime: bat.chargingTime,
          dischargingTime: bat.dischargingTime,
          isSupported: true,
          usingSimulator: false // Prefer real battery tracker initially
        }));
        
        // Sync simulator values to starting battery levels
        setSimLevel(bat.level * 100);
        setSimIsCharging(bat.charging);

        const handleLevelChange = () => {
          setBattery(prev => {
            if (prev.usingSimulator) return prev;
            return { ...prev, level: bat.level * 100 };
          });
        };

        const handleChargingChange = () => {
          setBattery(prev => {
            if (prev.usingSimulator) return prev;
            return {
              ...prev,
              isCharging: bat.charging,
              chargingTime: bat.chargingTime,
              dischargingTime: bat.dischargingTime
            };
          });
        };

        bat.addEventListener('levelchange', handleLevelChange);
        bat.addEventListener('chargingchange', handleChargingChange);

        return () => {
          bat.removeEventListener('levelchange', handleLevelChange);
          bat.removeEventListener('chargingchange', handleChargingChange);
        };
      }).catch((err: any) => {
        console.warn("Battery status API blocked/failed: ", err);
        setBattery(prev => ({ ...prev, isSupported: false, usingSimulator: true }));
      });
    } else {
      setBattery(prev => ({ ...prev, isSupported: false, usingSimulator: true }));
    }
  }, []);

  // Update battery object from simulation values when active
  useEffect(() => {
    if (battery.usingSimulator) {
      setBattery(prev => ({
        ...prev,
        level: Number(simLevel.toFixed(1)),
        isCharging: simIsCharging,
        chargingTime: simIsCharging ? 3600 : 0,
        dischargingTime: simIsCharging ? 0 : 7200,
      }));
    }
  }, [simLevel, simIsCharging, battery.usingSimulator]);

  // Handle simulation clock discharging ticks
  useEffect(() => {
    if (!battery.usingSimulator || battery.isCharging) return;

    // How often to tick (in milliseconds)
    let intervalMs = 15000; // Normal/real representation
    if (simSpeedMultiplier === 'fast') {
      intervalMs = 3000; // 1% drop every 3 seconds
    } else if (simSpeedMultiplier === 'hyper') {
      intervalMs = 1000; // 1% drop every 1 second
    }

    const timer = setInterval(() => {
      setSimLevel(prev => {
        const next = prev - (simDischargeRate * 0.1);
        return next <= 0 ? 0 : next;
      });
    }, intervalMs * 0.1); // Tick more smoothly at 1/10th of a step

    return () => clearInterval(timer);
  }, [battery.usingSimulator, battery.isCharging, simDischargeRate, simSpeedMultiplier]);

  // Capture periodic telemetry to analyze power drop rate and draw the sparkline
  useEffect(() => {
    const tracker = setInterval(() => {
      setHistory(prev => {
        const point: TelemetryPoint = {
          timestamp: Date.now(),
          level: battery.level,
          isCharging: battery.isCharging
        };
        // Keep last 30 readings
        const nextHist = [...prev, point];
        if (nextHist.length > 30) {
          nextHist.shift();
        }
        return nextHist;
      });
    }, 4000);

    return () => clearInterval(tracker);
  }, [battery.level, battery.isCharging]);

  // Calculate power drop rate based on historic capture points
  useEffect(() => {
    if (history.length < 2) {
      setAveragePowerDropRate(simIsCharging ? 0 : (simDischargeRate * (simSpeedMultiplier === 'hyper' ? 60 : simSpeedMultiplier === 'fast' ? 12 : 1)));
      return;
    }
    const firstPoint = history[0];
    const lastPoint = history[history.length - 1];
    
    // level delta
    const deltaLevel = firstPoint.level - lastPoint.level;
    const timeSecs = (lastPoint.timestamp - firstPoint.timestamp) / 1000;

    if (timeSecs <= 0) return;

    if (lastPoint.isCharging) {
      setAveragePowerDropRate(0);
    } else {
      // average level drops per minute
      const perMinuteRate = (deltaLevel / timeSecs) * 60;
      setAveragePowerDropRate(perMinuteRate > 0 ? Number(perMinuteRate.toFixed(2)) : 0);
    }
  }, [history, simIsCharging, simDischargeRate, simSpeedMultiplier]);

  // Alarm repeating loop: "In each minute below 5% charge make alarm go off to warn me"
  // When battery level drops below the threshhold, we manage a seconds countdown to sound the alarm on 0.
  useEffect(() => {
    const isBelowCritical = battery.level < alarmThreshold && !battery.isCharging;

    let countdownTimer: any;

    if (isBelowCritical) {
      countdownTimer = setInterval(() => {
        setCountdown(prev => {
          if (prev <= 1) {
            // Trigger critical repeating alarm
            triggerAlarm();
            return 60; // Reset countdown to 60 seconds (each minute)
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      // If above, reset timer state and shut down active alarms
      setCountdown(60);
      setIsAlarmActive(false);
      stopAudioAlarm();
    }

    return () => {
      clearInterval(countdownTimer);
    };
  }, [battery.level, battery.isCharging, alarmThreshold]);

  // Manage snooze minutes countdown
  useEffect(() => {
    if (!isSnoozed) return;
    const timer = setInterval(() => {
      setSnoozeTimeRemaining(prev => {
        if (prev <= 1) {
          setIsSnoozed(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isSnoozed]);

  // Get active customizable preset sound configuration
  const activePreset = useMemo(() => {
    const base = PRESETS.find(p => p.id === selectedPresetId) || PRESETS[1];
    // Return custom mapped settings if tuned
    return {
      ...base,
      settings: {
        ...base.settings,
        frequency: selectedPresetId === 'beep-pulse' ? customPitch : base.settings.frequency,
        pulseRate: selectedPresetId === 'beep-pulse' ? customPulseRate : base.settings.pulseRate,
        waveType: selectedPresetId === 'beep-pulse' ? customWaveType : base.settings.waveType
      }
    };
  }, [selectedPresetId, customPitch, customPulseRate, customWaveType]);

  // Play alarm action
  const triggerAlarm = () => {
    if (isSnoozed || isMuted) return;

    setIsAlarmActive(true);
    setAlarmTriggerCount(c => c + 1);

    // If there's a custom file loaded, play that. Otherwise, run synthesized audio
    if (selectedPresetId === 'custom-file' && customFileUrl) {
      if (customAudioRef.current) {
        customAudioRef.current.currentTime = 0;
        customAudioRef.current.volume = soundVolume;
        customAudioRef.current.loop = true;
        customAudioRef.current.play().catch(e => console.warn("Failed to autoplay custom file:", e));
      }
    } else {
      // Stop old alarm if active
      if (stopAlertRef.current) stopAlertRef.current();
      
      // Play synthesis
      try {
        const stopFn = playPresetAlert(activePreset, soundVolume);
        stopAlertRef.current = stopFn;
      } catch (err) {
        console.warn("Audio Context launch failed, playing fallback direct beep:", err);
        playDirectFreq(800, 1.5, 'sine', soundVolume);
      }
    }

    // Auto quieten alarm after 8 seconds so it doesn't ring forever, but user is cleanly warned
    setTimeout(() => {
      setIsAlarmActive(false);
      stopAudioAlarm();
    }, 8000);
  };

  const stopAudioAlarm = () => {
    if (stopAlertRef.current) {
      stopAlertRef.current();
      stopAlertRef.current = null;
    }
    if (customAudioRef.current) {
      customAudioRef.current.pause();
    }
  };

  const testTriggerAlarm = () => {
    if (testSoundPlaying) {
      setTestSoundPlaying(false);
      stopAudioAlarm();
      return;
    }

    setTestSoundPlaying(true);
    getAudioContext(); // Ensure Audio Context initialized

    if (selectedPresetId === 'custom-file' && customFileUrl) {
      if (customAudioRef.current) {
        customAudioRef.current.currentTime = 0;
        customAudioRef.current.volume = soundVolume;
        customAudioRef.current.play().catch(e => console.warn(e));
      }
    } else {
      if (stopAlertRef.current) stopAlertRef.current();
      const stopFn = playPresetAlert(activePreset, soundVolume, 3500); // Test for 3.5 seconds
      stopAlertRef.current = stopFn;
    }

    setTimeout(() => {
      setTestSoundPlaying(false);
    }, 3500);
  };

  // Snooze alarm triggers for 60 seconds
  const handleSnooze = () => {
    setIsSnoozed(true);
    setSnoozeTimeRemaining(60);
    setIsAlarmActive(false);
    stopAudioAlarm();
  };

  // Dragging mechanisms for overlay window
  const handleOverlayMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return; // ignore clicks on inner controls
    setIsDragging(true);
    dragStartOffset.current = {
      x: e.clientX - overlayPos.x,
      y: e.clientY - overlayPos.y
    };
  };

  const handleOverlayTouchStart = (e: React.TouchEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setIsDragging(true);
    dragStartOffset.current = {
      x: e.touches[0].clientX - overlayPos.x,
      y: e.touches[0].clientY - overlayPos.y
    };
  };

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      let nextX = e.clientX - dragStartOffset.current.x;
      let nextY = e.clientY - dragStartOffset.current.y;

      const limits = {
        w: overlayRef.current?.offsetWidth || 344,
        h: overlayRef.current?.offsetHeight || 190
      };

      nextX = Math.max(10, Math.min(window.innerWidth - limits.w - 10, nextX));
      nextY = Math.max(10, Math.min(window.innerHeight - limits.h - 10, nextY));

      setOverlayPos({ x: nextX, y: nextY });
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 0) return;
      let nextX = e.touches[0].clientX - dragStartOffset.current.x;
      let nextY = e.touches[0].clientY - dragStartOffset.current.y;

      const limits = {
        w: overlayRef.current?.offsetWidth || 344,
        h: overlayRef.current?.offsetHeight || 190
      };

      nextX = Math.max(10, Math.min(window.innerWidth - limits.w - 10, nextX));
      nextY = Math.max(10, Math.min(window.innerHeight - limits.h - 10, nextY));

      setOverlayPos({ x: nextX, y: nextY });
    };

    const handleMouseUp = () => setIsDragging(false);

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isDragging]);

  // Handle file uploads for custom alarm sound
  const handleCustomFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setCustomFile(file);
      const url = URL.createObjectURL(file);
      setCustomFileUrl(url);
      setSelectedPresetId('custom-file');
    }
  };

  // Helpers to color coordinate levels
  const getBatteryColor = (level: number) => {
    if (level <= alarmThreshold) return 'text-rose-500 bg-rose-500/15 border-rose-500/30';
    if (level <= 20) return 'text-amber-500 bg-amber-500/15 border-amber-500/30';
    return 'text-emerald-500 bg-emerald-500/15 border-emerald-500/30';
  };

  const getBatteryFill = (level: number) => {
    if (level <= alarmThreshold) return 'bg-rose-500';
    if (level <= 20) return 'bg-amber-500';
    return 'bg-emerald-500';
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans relative overflow-x-hidden selection:bg-indigo-600 selection:text-white">
      {/* Hidden browser native audio elements for uploaded MP3 files */}
      {customFileUrl && (
        <audio 
          ref={customAudioRef} 
          src={customFileUrl} 
          preload="auto"
        />
      )}

      {/* Primary Atmospheric Background */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-indigo-900/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-1/4 w-[400px] h-[400px] bg-sky-950/20 rounded-full blur-3xl pointer-events-none" />

      {/* Header Panel */}
      <header className="border-b border-slate-900 bg-slate-950/80 backdrop-blur-md sticky top-0 z-40 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-950 rounded-xl border border-indigo-500/25 shadow-lg shadow-indigo-550/10">
              <Zap className="h-6 w-6 text-indigo-400 animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                VoltGuard <span className="text-xs px-2 py-0.5 bg-slate-900 text-slate-400 font-mono rounded-full border border-slate-800">Alert Engine</span>
              </h1>
              <p className="text-xs text-slate-400 font-sans mt-0.5">Real-time device power diagnostics & critical alarms</p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 text-xs">
            {battery.isSupported ? (
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/60 text-emerald-400 border border-emerald-500/20">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                System API Active
              </span>
            ) : (
              <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/60 text-slate-400 border border-slate-800">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Browser API Blocked (using high-fi sim)
              </span>
            )}
            
            <button
              onClick={() => {
                setBattery(prev => ({ ...prev, usingSimulator: !prev.usingSimulator }));
              }}
              className={`px-3.5 py-1.5 rounded-lg border font-medium transition-all ${
                battery.usingSimulator
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-500' 
                  : 'bg-slate-900 hover:bg-slate-850 text-slate-300 border-slate-800'
              }`}
            >
              Mode: {battery.usingSimulator ? '🔋 Simulator Mode' : '💻 Live System API'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Interface */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 z-15">
        
        {/* Left Hand: Battery Diagnostics and Power Graph */}
        <section className="lg:col-span-7 flex flex-col gap-6" id="dashboard-left">
          
          {/* Diagnostic Stats Display */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-6 relative overflow-hidden transition-all duration-300">
            {/* Pulsing Alarm indicator inside dashboard */}
            {battery.level <= alarmThreshold && (
              <div className="absolute top-0 left-0 right-0 h-[2px] bg-red-500 animate-pulse" />
            )}

            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-indigo-400" />
                <h2 className="text-base font-semibold text-slate-200">Device Power Diagnostics</h2>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {battery.isCharging ? '⚡ CHARGING' : '🔌 DISCHARGING'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              {/* Radial or Massive Battery Graphic */}
              <div className="md:col-span-5 flex flex-col items-center justify-center relative p-4 bg-slate-950/60 rounded-xl border border-slate-900">
                <div className="relative w-36 h-36 flex items-center justify-center">
                  {/* SVG background circle */}
                  <svg className="w-full h-full transform -rotate-90">
                    <circle
                      cx="72"
                      cy="72"
                      r="64"
                      className="stroke-slate-900 fill-none"
                      strokeWidth="10"
                    />
                    <circle
                      cx="72"
                      cy="72"
                      r="64"
                      className={`stroke-current fill-none transition-all duration-300 ${
                        battery.level <= alarmThreshold ? 'text-rose-500' : battery.level <= 20 ? 'text-amber-500' : 'text-indigo-500'
                      }`}
                      strokeWidth="10"
                      strokeDasharray={2 * Math.PI * 64}
                      strokeDashoffset={(2 * Math.PI * 64) * (1 - battery.level / 100)}
                      strokeLinecap="round"
                    />
                  </svg>
                  
                  {/* Inside metrics */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-3xl font-extrabold tracking-tighter text-white font-mono">{battery.level}%</span>
                    <span className="text-[10px] text-slate-400 font-mono mt-0.5 uppercase tracking-wider flex items-center gap-1">
                      {battery.isCharging ? (
                        <>
                          <Zap className="h-3 w-3 text-emerald-400 fill-emerald-400" />
                          Charging
                        </>
                      ) : (
                        `Discharge Point`
                      )}
                    </span>
                  </div>
                </div>

                {/* Simulated battery cell shape status underneath */}
                <div className="mt-4 flex items-center gap-2.5 px-4 py-2 bg-slate-900/60 rounded-lg w-full">
                  <div className="relative w-8 h-4 border-2 border-slate-700 rounded p-[1px] flex items-center">
                    <div className={`h-full rounded-sm ${getBatteryFill(battery.level)} transition-all duration-300`} style={{ width: `${battery.level}%` }} />
                    <div className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-1 h-2 bg-slate-700 rounded-r-xs" />
                  </div>
                  <span className="text-xs text-slate-300 font-sans flex-1 text-center font-semibold">
                    State: {battery.level <= alarmThreshold ? 'Critical' : battery.level <= 20 ? 'Low' : 'Healthy'}
                  </span>
                </div>
              </div>

              {/* Statistical details Grid */}
              <div className="md:col-span-7 grid grid-cols-2 gap-4">
                <div className="p-3.5 bg-slate-950/40 rounded-xl border border-slate-900/60">
                  <p className="text-[10px] uppercase font-mono text-slate-550 leading-none">Drop Rate</p>
                  <p className="text-lg font-bold font-mono text-slate-100 mt-2">
                    {averagePowerDropRate > 0 ? `-${averagePowerDropRate}%` : '0.0%'}<span className="text-xs font-sans text-slate-500"> / min</span>
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">Live discharging speed</p>
                </div>

                <div className="p-3.5 bg-slate-950/40 rounded-xl border border-slate-900/60">
                  <p className="text-[10px] uppercase font-mono text-slate-550 leading-none">Estimated Empty</p>
                  <p className="text-lg font-bold font-mono text-slate-100 mt-2">
                    {battery.isCharging ? 'N/A' : (
                      battery.level > 0 && averagePowerDropRate > 0 ? (
                        `${Math.floor(battery.level / averagePowerDropRate)}m ${Math.floor(((battery.level / averagePowerDropRate) % 1) * 60)}s`
                      ) : 'Estimating...'
                    )}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">Calculated runtime</p>
                </div>

                <div className="p-3.5 bg-slate-950/40 rounded-xl border border-slate-900/60">
                  <p className="text-[10px] uppercase font-mono text-slate-550 leading-none">Alarm Threshold</p>
                  <p className="text-lg font-bold font-mono text-rose-400 mt-2">
                    &lt; {alarmThreshold}%
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">Triggers repeats every 60s</p>
                </div>

                <div className="p-3.5 bg-slate-950/40 rounded-xl border border-slate-900/60">
                  <p className="text-[10px] uppercase font-mono text-slate-550 leading-none">Snooze State</p>
                  <p className="text-lg font-bold font-mono text-slate-100 mt-2">
                    {isSnoozed ? `${snoozeTimeRemaining}s` : 'OFF'}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">Mutes alarm loops</p>
                </div>
              </div>
            </div>
          </div>

          {/* Telemetry Visual Graph of Battery Level Drop */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Activity className="h-4.5 w-4.5 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-200">Power Drop History (Recent Logs)</h3>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {history.length} capture points
              </span>
            </div>

            <div className="h-32 bg-slate-950 rounded-xl border border-slate-900/50 p-4 relative flex items-end">
              {history.length < 2 ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                  <span className="text-slate-500 text-xs font-mono">Telemetry gathering active...</span>
                  <span className="text-[10px] text-slate-500 mt-1">Let the battery level change or discharge to build the power slope graph!</span>
                </div>
              ) : (
                <svg className="w-full h-full overflow-visible" preserveAspectRatio="none">
                  {/* Grid Lines */}
                  {[0.25, 0.5, 0.75].map((ratio, i) => (
                    <line
                      key={i}
                      x1="0"
                      y1={`${ratio * 100}%`}
                      x2="100%"
                      y2={`${ratio * 100}%`}
                      className="stroke-slate-900"
                      strokeDasharray="4 4"
                    />
                  ))}

                  {/* SVG area & path representing power drop */}
                  {(() => {
                    const minL = Math.min(...history.map(p => p.level), 0);
                    const maxL = Math.max(...history.map(p => p.level), 100);
                    const diffL = maxL - minL || 1;

                    const coords = history.map((p, idx) => {
                      const x = (idx / (history.length - 1)) * 100; // percent of width
                      const y = 100 - ((p.level - minL) / diffL) * 100; // percent of height
                      return { x, y, level: p.level };
                    });

                    const pathString = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x}% ${c.y}%`).join(' ');
                    const fillString = `${pathString} L 100% 100% L 0% 100% Z`;

                    return (
                      <>
                        <defs>
                          <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.15" />
                            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <path d={fillString} fill="url(#chartGradient)" />
                        <path d={pathString} stroke="#6366f1" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                        
                        {/* Highlights exact key nodes */}
                        {coords.map((c, i) => (
                          i === coords.length - 1 || i === 0 || i % 5 === 0 ? (
                            <g key={i}>
                              <circle cx={`${c.x}%`} cy={`${c.y}%`} r="3.5" fill="#a5b4fc" className="shadow-lg" />
                              <text x={`${c.x}%`} y={`${c.y - 12}%`} textAnchor="middle" className="fill-slate-400 font-mono text-[9px]">
                                {c.level.toFixed(0)}%
                              </text>
                            </g>
                          ) : null
                        ))}
                      </>
                    );
                  })()}
                </svg>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2.5 px-1 font-mono">
              <span>🕟 Diagnostics start</span>
              <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-indigo-500" /> Charge % slope line</span>
              <span>Live diagnostics 🕑</span>
            </div>
          </div>

          {/* Interactive Simulator Management */}
          {battery.usingSimulator && (
            <div className="bg-indigo-950/25 border border-indigo-900/30 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4.5 w-4.5 text-indigo-400" />
                  <h3 className="text-sm font-semibold text-slate-100">Live Battery Simulation Deck</h3>
                </div>
                <span className="text-[10px] uppercase font-mono bg-indigo-500/10 text-indigo-400 px-2.5 py-1 rounded border border-indigo-500/20">
                  Manual testing mode active
                </span>
              </div>

              <div className="space-y-6">
                {/* Manual Charge slide */}
                <div>
                  <div className="flex justify-between text-xs text-slate-350 mb-1.5">
                    <span className="font-semibold text-slate-200">Charge Level Setter:</span>
                    <span className={`font-mono font-bold ${simLevel <= alarmThreshold ? 'text-rose-400' : 'text-slate-200'}`}>
                      {simLevel}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="0.5"
                    value={simLevel}
                    onChange={(e) => setSimLevel(parseFloat(e.target.value))}
                    className="w-full h-2 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
                    <span>0% (Empty)</span>
                    <span className="text-rose-500/80 font-semibold">⚡ Crit Warning &lt; 5%</span>
                    <span>100% (Full)</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Charging Toggle */}
                  <div className="bg-slate-950/50 p-3.5 rounded-xl border border-indigo-950 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-semibold text-slate-200 mb-0.5">Simulate Charging Block</p>
                      <p className="text-[10px] text-slate-400 leading-tight">Controls whether battery is plugged in or draining.</p>
                    </div>
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={() => setSimIsCharging(true)}
                        className={`flex-1 py-1 px-3 rounded text-xs font-bold transition-all ${
                          simIsCharging 
                            ? 'bg-emerald-600 border border-emerald-500 text-white' 
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-400'
                        }`}
                      >
                        ⚡ Plugged In
                      </button>
                      <button
                        onClick={() => setSimIsCharging(false)}
                        className={`flex-1 py-1 px-3 rounded text-xs font-bold transition-all ${
                          !simIsCharging 
                            ? 'bg-rose-950/80 border border-rose-900/40 text-rose-300' 
                            : 'bg-slate-900 hover:bg-slate-800 text-slate-400'
                        }`}
                      >
                        🔋 Unplugged
                      </button>
                    </div>
                  </div>

                  {/* Simulator discharge rate speed scaler */}
                  <div className="bg-slate-950/50 p-3.5 rounded-xl border border-indigo-950 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-semibold text-slate-200 mb-0.5">Drain Rate Acceleration</p>
                      <p className="text-[10px] text-slate-400 leading-tight">Fast-forward time so you can watch minute cycles drops instantly!</p>
                    </div>
                    
                    <div className="grid grid-cols-3 gap-1.5 mt-3">
                      {(['normal', 'fast', 'hyper'] as const).map((spd) => (
                        <button
                          key={spd}
                          onClick={() => setSimSpeedMultiplier(spd)}
                          className={`py-1.5 rounded text-[10px] font-bold font-mono uppercase transition-all ${
                            simSpeedMultiplier === spd
                              ? 'bg-indigo-600 text-white shadow-md'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-400'
                          }`}
                        >
                          {spd === 'normal' ? 'Normal' : spd === 'fast' ? 'Fast' : '⚡ Hyper'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Simulated quick testing triggers */}
                <div className="bg-indigo-950/20 p-3 rounded-lg border border-indigo-900/20 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-xs text-indigo-300 flex items-center gap-1">
                    <Info className="h-3.5 w-3.5" />
                    Simulated fast jumpers:
                  </span>
                  <div className="flex gap-1.5 flex-wrap">
                    <button
                      onClick={() => { setSimLevel(96.0); setSimIsCharging(false); }}
                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-850 border border-slate-800 rounded font-mono text-[10px] text-slate-300"
                    >
                      🔋 Set 96%
                    </button>
                    <button
                      onClick={() => { setSimLevel(15.5); setSimIsCharging(false); }}
                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-850 border border-slate-800 rounded font-mono text-[10px] text-slate-300"
                    >
                      🔋 Set 15%
                    </button>
                    <button
                      onClick={() => { setSimLevel(5.2); setSimIsCharging(false); }}
                      className="px-2.5 py-1 bg-amber-955/20 border border-amber-800/40 hover:bg-amber-950/50 rounded font-mono text-[10px] text-amber-300 animate-pulse"
                    >
                      ⚠️ Set 5.2%
                    </button>
                    <button
                      onClick={() => { setSimLevel(4.5); setSimIsCharging(false); }}
                      className="px-2.5 py-1 bg-rose-955/20 border border-rose-800/40 hover:bg-rose-950/50 rounded font-mono text-[10px] text-rose-300 animate-pulse"
                    >
                      🚨 Set 4.5%
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

        </section>

        {/* Right Hand: Audio Selection Engine & Pitch Synth Editor */}
        <section className="lg:col-span-5 flex flex-col gap-6" id="dashboard-right">
          
          {/* Active Repeating Alarm Clock Card */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-6 relative overflow-hidden">
            {/* Background warning pattern when level is < 5% */}
            {battery.level <= alarmThreshold && !battery.isCharging && (
              <div className="absolute inset-0 bg-rose-950/5 animate-pulse pointer-events-none" />
            )}

            <div className="flex items-center gap-2 mb-4">
              <BellOff className="h-5 w-5 text-rose-400" />
              <h3 className="text-base font-semibold text-slate-200">Repeating 1-Min Warning Engine</h3>
            </div>

            {battery.level <= alarmThreshold && !battery.isCharging ? (
              <div className="space-y-4">
                <div className="p-4 bg-rose-955/20 border border-rose-500/30 rounded-xl flex items-start gap-3">
                  <div className="p-2 bg-rose-500/20 rounded-lg text-rose-400 animate-bounce">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-rose-350">Device Critically Low!</h4>
                    <p className="text-xs text-rose-400/80 mt-1 leading-snug">
                      Your charge is at <strong className="font-mono text-white text-sm">{battery.level}%</strong>. To prevent deep shutdowns, VoltGuard emits an audible alert each minute.
                    </p>
                  </div>
                </div>

                {/* Alarm Countdown ticking timer */}
                <div className="p-5 bg-slate-950 rounded-xl border border-rose-950/60 flex flex-col items-center justify-center relative">
                  <p className="text-xs uppercase font-mono text-slate-400 tracking-wider">Next Beep Alert Countdown In:</p>
                  <div className="flex items-baseline gap-1 mt-2">
                    <span className="text-5xl font-black font-mono text-white tracking-widest leading-none">
                      {countdown}
                    </span>
                    <span className="text-xs font-semibold text-slate-500 font-mono">seconds</span>
                  </div>

                  {/* Slider visual bar countdown */}
                  <div className="w-full h-1 bg-slate-900 rounded-full mt-4 overflow-hidden">
                    <div 
                      className="h-full bg-rose-500 transition-all duration-1000" 
                      style={{ width: `${(countdown / 60) * 100}%` }}
                    />
                  </div>

                  <div className="flex gap-2 w-full mt-4">
                    <button
                      onClick={handleSnooze}
                      className="flex-1 py-1.5 px-3.1 bg-indigo-650/80 border border-indigo-500/30 hover:bg-indigo-600 rounded-lg text-xs font-semibold leading-normal transition-all text-indigo-100"
                    >
                      ⏳ Snooze Engine (1m)
                    </button>
                    <button
                      onClick={() => {
                        setCountdown(60);
                        setIsAlarmActive(false);
                        stopAudioAlarm();
                      }}
                      className="flex-1 py-1.5 px-3 bg-slate-900 border border-slate-800 hover:bg-slate-850 rounded-lg text-xs font-semibold text-slate-350 transition-all"
                    >
                      🔄 Reset Min Count
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center bg-slate-950/60 rounded-xl border border-slate-900/60 flex flex-col items-center justify-center">
                <div className="p-3 bg-indigo-950/40 text-indigo-400 rounded-full border border-indigo-900/60 mb-3 text-center">
                  <Battery className="h-7 w-7 text-indigo-400" />
                </div>
                <h4 className="text-xs font-semibold text-slate-300">Repeats Armed Above Alert Levels</h4>
                <p className="text-[11px] text-slate-500 mt-1 max-w-xs leading-normal">
                  Once simulated or real charge drops below <span className="font-mono font-bold text-indigo-400">{alarmThreshold}%</span>, the repeating 60-seconds alarm triggers automatically. Set live jump state to try!
                </p>
              </div>
            )}
          </div>

          {/* Alert Synth customization and Sound file manager */}
          <div className="bg-slate-900/40 border border-slate-900 rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Volume2 className="h-5 w-5 text-indigo-400" />
                <h3 className="text-base font-semibold text-slate-200">Alert Audio Command</h3>
              </div>
              <span className="text-[10px] font-mono text-slate-500">CUSTOM SYNTH</span>
            </div>

            <div className="space-y-4">
              {/* Presets Grid */}
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => {
                      setSelectedPresetId(preset.id);
                      // Reset to preset pitch for instant preview consistency
                      if (preset.id === 'beep-pulse') {
                        setCustomPitch(preset.settings.frequency);
                        setCustomPulseRate(preset.settings.pulseRate);
                        setCustomWaveType(preset.settings.waveType);
                      }
                    }}
                    className={`p-3 text-left rounded-xl border transition-all ${
                      selectedPresetId === preset.id
                        ? 'bg-indigo-950/60 border-indigo-500/50 text-white'
                        : 'bg-slate-950/50 border-slate-900 hover:border-slate-800 text-slate-400 hover:text-slate-250'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold block truncate">{preset.name}</span>
                      <span className="text-[9px] px-1.5 py-0.5 bg-slate-900 text-slate-400 rounded-full border border-slate-800 uppercase font-mono">{preset.category}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 block mt-1 leading-tight h-5 overflow-hidden">{preset.description}</span>
                  </button>
                ))}
              </div>

              {/* Custom sound file input fallback */}
              <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-900 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1">
                    <Upload className="h-3.5 w-3.5 text-indigo-400" />
                    Upload Custom Sound File (.mp3, .wav)
                  </label>
                  {customFile && (
                    <span className="text-[9px] px-2 py-0.5 bg-indigo-950 text-indigo-400 font-mono rounded">Loaded</span>
                  )}
                </div>
                
                <div className="flex items-center gap-2 mt-1">
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleCustomFileUpload}
                    className="hidden"
                    id="audio-file-upload-input"
                  />
                  <label
                    htmlFor="audio-file-upload-input"
                    className="flex-1 transition-all cursor-pointer py-2 px-3 bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-slate-700 text-center rounded text-xs text-slate-300 font-semibold"
                  >
                    {customFile ? `Change: ${customFile.name.substring(0, 16)}...` : 'Select audio file from computer'}
                  </label>
                  
                  {customFile && (
                    <button
                      onClick={() => {
                        setSelectedPresetId('custom-file');
                      }}
                      className={`py-2 px-3.5 rounded text-xs transition-all font-bold ${
                        selectedPresetId === 'custom-file' 
                          ? 'bg-indigo-600 text-white border border-indigo-500' 
                          : 'bg-slate-900 border border-slate-800 text-slate-400'
                      }`}
                    >
                      Use
                    </button>
                  )}
                </div>
              </div>

              {/* Real-time Synth controls - only visible when custom synth selected */}
              {selectedPresetId === 'beep-pulse' && (
                <div className="p-4 bg-slate-950/40 border border-slate-900 rounded-xl space-y-4">
                  <div className="flex items-center gap-1.5 border-b border-slate-900 pb-2 mb-2">
                    <Sliders className="h-3.5 w-3.5 text-indigo-400" />
                    <span className="text-[11px] uppercase tracking-wider font-bold text-indigo-300">Tweak Custom Synth Parameters</span>
                  </div>

                  {/* Frequency control */}
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Audio Pitch Frequency:</span>
                      <span className="font-mono text-indigo-400 font-semibold">{customPitch} Hz</span>
                    </div>
                    <input
                      type="range"
                      min="400"
                      max="3500"
                      step="50"
                      value={customPitch}
                      onChange={(e) => setCustomPitch(parseInt(e.target.value))}
                      className="w-full h-1 bg-slate-900 rounded appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  {/* Modulation Rate (Beep Pulse speed) */}
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Beep Pulse Tempo / Speed:</span>
                      <span className="font-mono text-indigo-400 font-semibold">{customPulseRate} Beeps / s</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={customPulseRate}
                      onChange={(e) => setCustomPulseRate(parseFloat(e.target.value))}
                      className="w-full h-1 bg-slate-900 rounded appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  {/* Waveform type selection */}
                  <div>
                    <span className="text-[11px] text-slate-400 block mb-1">Synthesizer Waveform Typology:</span>
                    <div className="grid grid-cols-4 gap-1">
                      {(['sine', 'square', 'triangle', 'sawtooth'] as const).map((wt) => (
                        <button
                          key={wt}
                          onClick={() => setCustomWaveType(wt)}
                          className={`py-1 rounded text-[10px] font-mono capitalize transition-all ${
                            customWaveType === wt
                              ? 'bg-indigo-950 text-indigo-400 border border-indigo-500/40'
                              : 'bg-slate-900 hover:bg-slate-850 text-slate-500 hover:text-slate-400'
                          }`}
                        >
                          {wt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Master Volume Controls */}
              <div className="pt-2">
                <div className="flex justify-between items-center text-xs mb-1.5">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-slate-400" />
                    Alarm Output Volume:
                  </span>
                  <span className="font-mono text-slate-200">{Math.round(soundVolume * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsMuted(!isMuted)}
                    className="p-1.5 bg-slate-950 hover:bg-slate-900 rounded border border-slate-900 text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
                  >
                    {isMuted ? <VolumeX className="h-4 w-4 text-rose-500" /> : <Volume2 className="h-4 w-4 text-emerald-500" />}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={soundVolume}
                    onChange={(e) => {
                      setSoundVolume(parseFloat(e.target.value));
                      if (isMuted) setIsMuted(false);
                    }}
                    className="flex-1 h-1.5 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                  />
                </div>
              </div>

              {/* Action Beep Preview trigger */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={testTriggerAlarm}
                  className={`w-full py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                    testSoundPlaying 
                      ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 animate-pulse' 
                      : 'bg-slate-950/80 border-slate-900 hover:border-slate-800 text-indigo-400 hover:text-indigo-300'
                  }`}
                >
                  {testSoundPlaying ? (
                    <>
                      <Square className="h-4 w-4 fill-white text-white" />
                      Stop Testing Alert (Active...)
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-indigo-400 text-indigo-400" />
                      Test Alert Output (Synthesizer Preview)
                    </>
                  )}
                </button>
              </div>

            </div>
          </div>

          {/* Configuration Threshold tuner */}
          <div className="bg-slate-940/25 border border-slate-900 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Settings className="h-4 w-4 text-indigo-400" />
              <span className="text-slate-305">Trigger Critical Alert Level:</span>
            </div>
            
            <div className="flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded border border-slate-900">
              <button 
                onClick={() => setAlarmThreshold(p => Math.max(1, p - 1))}
                className="w-5 h-5 flex items-center justify-center text-xs hover:bg-slate-900 text-slate-300 font-bold rounded"
              >
                -
              </button>
              <span className="font-mono font-bold text-rose-400">{alarmThreshold}%</span>
              <button 
                onClick={() => setAlarmThreshold(p => Math.min(20, p + 1))}
                className="w-5 h-5 flex items-center justify-center text-xs hover:bg-slate-900 text-slate-300 font-bold rounded"
              >
                +
              </button>
            </div>
          </div>

        </section>

      </main>

      {/* Floating Overlay Widget Frame (OS Simulation style) */}
      <AnimatePresence>
        {showOverlay && (
          <motion.div
            id="floating-overlay-widget"
            ref={overlayRef}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: 'spring', damping: 20 }}
            style={{ 
              position: 'fixed',
              left: `${overlayPos.x}px`,
              top: `${overlayPos.y}px`,
            }}
            className={`z-50 w-84 select-none backdrop-blur-xl rounded-2xl border flex flex-col shadow-2xl transition-all ${
              isAlarmActive && !isSnoozed && !isMuted
                ? 'bg-rose-950/90 border-rose-500/70 shadow-rose-550/20 shadow-2xl animate-pulse'
                : 'bg-slate-950/90 border-slate-800/80 shadow-indigo-950/15'
            }`}
          >
            {/* Title Bar drag handle */}
            <div
              onMouseDown={handleOverlayMouseDown}
              onTouchStart={handleOverlayTouchStart}
              className={`px-4 py-2.5 border-b flex items-center justify-between cursor-move rounded-t-2xl ${
                isAlarmActive ? 'bg-rose-900/10 border-rose-800/20' : 'bg-slate-900/30 border-slate-850/80'
              }`}
            >
              <div className="flex items-center gap-2">
                <Move className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 font-sans">
                  Power Mini-Monitor
                </span>
              </div>
              
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setIsOverlayMinimized(!isOverlayMinimized)}
                  className="p-1 hover:bg-slate-800 rounded bg-slate-900/40 text-slate-400 hover:text-slate-200 transition-all cursor-pointer"
                  title={isOverlayMinimized ? "Expand Widget" : "Minimize Widget"}
                >
                  {isOverlayMinimized ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
                </button>
                <button
                  onClick={() => setShowOverlay(false)}
                  className="px-1.5 py-0.5 hover:bg-rose-950 hover:text-rose-400 rounded bg-slate-900/40 text-[10px] text-slate-450 transition-all cursor-pointer font-bold"
                  title="Close Overlay"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Content view toggle based on minimization state */}
            {!isOverlayMinimized ? (
              <div className="p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  {/* Visual linear battery bar representation */}
                  <div className="flex items-center gap-2">
                    <div className="relative w-8 h-4.5 border-2 border-slate-700 rounded p-[1px] flex items-center">
                      <div className={`h-full rounded-xs transition-all duration-300 ${getBatteryFill(battery.level)}`} style={{ width: `${battery.level}%` }} />
                      <div className="absolute -right-1 top-1/2 -translate-y-1/2 w-0.5 h-1.5 bg-slate-700 rounded-r-xs" />
                    </div>
                    <span className="text-sm font-bold font-mono text-white leading-none">
                      {battery.level}%
                    </span>
                  </div>

                  {/* Charging state badge */}
                  {battery.isCharging ? (
                    <span className="text-[9px] px-2 py-0.5 bg-emerald-950/70 border border-emerald-900/60 text-emerald-400 font-mono rounded flex items-center gap-1">
                      <Zap className="h-2.5 w-2.5 text-emerald-400 fill-emerald-400" />
                      Charging
                    </span>
                  ) : (
                    <span className={`text-[9.5px] px-2 py-0.5 bg-slate-900 border text-slate-400 rounded-full font-mono font-bold ${
                      battery.level <= alarmThreshold ? 'text-rose-400 border-rose-900' : 'border-slate-800'
                    }`}>
                      {battery.level <= alarmThreshold ? '🛑 Danger Crit' : '🔋 Discharging'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 bg-slate-950/60 p-2.5 rounded-xl border border-slate-900/50">
                  {/* Countdown field */}
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase tracking-wider font-mono text-slate-500">60s Alarm Check</span>
                    <span className={`text-sm font-bold font-mono mt-0.5 ${battery.level <= alarmThreshold && !battery.isCharging ? 'text-rose-400 animate-pulse' : 'text-slate-200'}`}>
                      {battery.level <= alarmThreshold && !battery.isCharging ? `Beeps in: ${countdown}s` : 'Armed (Low)'}
                    </span>
                  </div>

                  {/* Discharge speed telemetry details */}
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase tracking-wider font-mono text-slate-500">Power Drop Rate</span>
                    <span className="text-sm font-bold font-mono text-slate-200 mt-0.5">
                      {averagePowerDropRate > 0 ? `-${averagePowerDropRate}%/m` : 'Stable'}
                    </span>
                  </div>
                </div>

                {/* Alarm active state indicator */}
                {battery.level <= alarmThreshold && !battery.isCharging && (
                  <div className="pt-1 flex items-center justify-between gap-1.5">
                    <span className="text-[10px] text-rose-400 animate-pulse font-bold flex items-center gap-1">
                      <AlertTriangle className="h-3 w-3" /> Warning triggers every minute!
                    </span>
                    <button
                      onClick={handleSnooze}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-505 rounded text-[10px] font-bold text-white shadow-lg transition-all"
                    >
                      Snooze Beep
                    </button>
                  </div>
                )}
              </div>
            ) : (
              // Minimized capsule state content
              <div className="p-2 flex items-center justify-between gap-3 px-3">
                <div className="flex items-center gap-2">
                  <div className="h-2.5 w-2.5 rounded-full bg-indigo-500 animate-pulse" />
                  <span className="text-[10.5px] font-mono text-slate-300 font-bold">{battery.level}%</span>
                </div>
                <div className="text-[10.5px] font-mono text-slate-400 text-right">
                  {battery.level <= alarmThreshold && !battery.isCharging ? `Alarm: ${countdown}s` : 'Armed'}
                </div>
              </div>
            )}
            
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating revive widget button if closed */}
      {!showOverlay && (
        <button
          onClick={() => setShowOverlay(true)}
          className="fixed bottom-6 right-6 z-40 p-3 bg-indigo-650 hover:bg-indigo-600 rounded-full text-white shadow-2xl border border-indigo-500/20 transition-all cursor-pointer focus:ring-2 focus:ring-indigo-500"
          title="Open Floating Window"
        >
          <Volume className="h-5 w-5 animate-pulse" />
        </button>
      )}

      {/* Visual Instruction Guide Footer */}
      <footer className="border-t border-slate-900 bg-slate-950/60 py-6 px-6 mt-8">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <InfoIcon className="h-4.5 w-4.5 text-indigo-400 shrink-0" />
            <p className="leading-relaxed">
              <strong>Interactive instructions</strong>: Toggle the <strong className="text-indigo-400">Simulator Mode</strong> in the top-right to manually simulate charge decline below 5% and verify the periodic minute alarms.
            </p>
          </div>
          <p className="font-mono text-[10px] text-slate-600 shrink-0 md:text-right">Built strictly under custom user constraints 🔒</p>
        </div>
      </footer>
    </div>
  );
}
