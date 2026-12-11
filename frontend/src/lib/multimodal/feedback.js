const STORAGE_KEY = 'documenta-multimodal-preferences';

export const DEFAULT_PREFERENCES = {
  soundEnabled: true,
  hapticsEnabled: true,
  volume: 0.25,
};

export const SIGNATURES = {
  exito: { frequencies: [523, 659, 784], noteDuration: 140, gap: 30, vibration: [90] },
  error: { frequencies: [330, 196], noteDuration: 240, gap: 100, vibration: [180, 70, 180] },
  cancelacion: { frequencies: [392, 349], noteDuration: 180, gap: 60, vibration: [50, 200, 50] },
  progreso: { frequencies: [700, 700, 700, 700], noteDuration: 90, gap: 180, vibration: [30, 160, 30, 160, 30, 160, 30] },
};

let audioContext;
let activePlayback;
let feedbackActivated = false;
let lastStatusFeedbackAt = 0;

export function getMultimodalPreferences() {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES };
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return {
      soundEnabled: typeof stored?.soundEnabled === 'boolean' ? stored.soundEnabled : DEFAULT_PREFERENCES.soundEnabled,
      hapticsEnabled: typeof stored?.hapticsEnabled === 'boolean' ? stored.hapticsEnabled : DEFAULT_PREFERENCES.hapticsEnabled,
      volume: Number.isFinite(stored?.volume) ? Math.min(1, Math.max(0, stored.volume)) : DEFAULT_PREFERENCES.volume,
    };
  } catch (error) {
    console.warn('No se pudieron leer las preferencias multimodales.', error);
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveMultimodalPreferences(preferences) {
  const next = {
    soundEnabled: Boolean(preferences.soundEnabled),
    hapticsEnabled: Boolean(preferences.hapticsEnabled),
    volume: Math.min(1, Math.max(0, Number(preferences.volume) || 0)),
  };
  if (typeof window === 'undefined') throw new Error('Las preferencias solo se pueden guardar en el navegador.');
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function prepareAudio() {
  feedbackActivated = true;
  const preferences = getMultimodalPreferences();
  if (!preferences.soundEnabled || typeof window === 'undefined') return;
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return;
  try {
    audioContext ||= new AudioContextConstructor();
    if (audioContext.state === 'suspended') void audioContext.resume().catch((error) => {
      console.warn('El navegador no permitió activar el audio.', error);
    });
  } catch (error) {
    console.warn('No se pudo preparar el audio multimodal.', error);
  }
}

function stopPlayback(playback) {
  if (!playback) return;
  playback.oscillators.forEach((oscillator) => {
    try {
      oscillator.stop();
      oscillator.disconnect();
    } catch (error) {
      if (error.name !== 'InvalidStateError') console.warn('No se pudo detener una señal de audio.', error);
    }
  });
  if (activePlayback === playback) activePlayback = null;
}

function playAudio(status, volume, signature = SIGNATURES[status]) {
  if (typeof window === 'undefined' || volume <= 0) return 0;
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return 0;
  try {
    audioContext ||= new AudioContextConstructor();
    if (audioContext.state === 'suspended') void audioContext.resume().catch((error) => {
      console.warn('El navegador no permitió reproducir la firma sonora.', error);
    });
    stopPlayback(activePlayback);
    const playback = { oscillators: [], ended: 0 };
    activePlayback = playback;
    const signature = SIGNATURES[status];
    const start = audioContext.currentTime;

    signature.frequencies.forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const noteStart = start + index * (signature.noteDuration + signature.gap) / 1000;
      const noteEnd = noteStart + signature.noteDuration / 1000;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, noteStart);
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, volume * 0.12), noteStart + 0.012);
      gain.gain.setValueAtTime(Math.max(0.0001, volume * 0.12), noteEnd - 0.02);
      gain.gain.linearRampToValueAtTime(0.0001, noteEnd);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        playback.ended += 1;
        if (playback.ended === playback.oscillators.length && activePlayback === playback) activePlayback = null;
      };
      playback.oscillators.push(oscillator);
      oscillator.start(noteStart);
      oscillator.stop(noteEnd);
    });
    return signature.frequencies.length * signature.noteDuration + (signature.frequencies.length - 1) * signature.gap;
  } catch (error) {
    stopPlayback(activePlayback);
    console.warn('No se pudo reproducir la firma sonora.', error);
    return 0;
  }
}

function vibrate(pattern) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch (error) {
    console.warn('El dispositivo no permitió reproducir la señal háptica.', error);
  }
}

export function emitFeedback(status, { message, onVisual, visualType } = {}) {
  const signature = SIGNATURES[status];
  if (!signature) throw new Error(`Estado multimodal desconocido: ${status}`);
  if (feedbackActivated) lastStatusFeedbackAt = Date.now();
  const preferences = getMultimodalPreferences();
  let audioDuration = 0;
  if (feedbackActivated && preferences.soundEnabled && preferences.volume > 0) audioDuration = playAudio(status, preferences.volume);
  else stopPlayback(activePlayback);
  if (feedbackActivated) {
    if (preferences.hapticsEnabled) vibrate(signature.vibration);
    else vibrate(0);
  }
  if (message && onVisual) {
    const type = visualType || (status === 'exito' ? 'success' : status === 'error' ? 'error' : 'info');
    onVisual(message, type);
  }
  return audioDuration;
}

export function playButtonSound() {
  const preferences = getMultimodalPreferences();
  if (!preferences.soundEnabled || preferences.volume <= 0 || Date.now() - lastStatusFeedbackAt < 150) return 0;
  prepareAudio();
  return playAudio('exito', preferences.volume, { frequencies: [440], noteDuration: 50, gap: 0 });
}

export function startProgressFeedback() {
  emitFeedback('progreso');
  return () => {
    stopPlayback(activePlayback);
    vibrate(0);
  };
}
