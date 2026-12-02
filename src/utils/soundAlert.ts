import { Order } from '../types';
import { formatBRL } from './pricing';

let sharedAudioContext: AudioContext | null = null;

function getAudioContextClass(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  );
}

function getOrCreateAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

/**
 * Desbloqueia o AudioContext (deve ser chamado de forma síncrona dentro de um gesto do usuário)
 * e aquece o sintetizador de voz (SpeechSynthesis) para alertas no Android/iOS/Desktop.
 */
export async function unlockAudioEngine(): Promise<boolean> {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      // Pulso curto para destravar saída de áudio no iOS Safari / Chrome Mobile
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.02);
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Toque discreto de confirmação ("Radar ativado") executado imediatamente
 * ao clicar em "Ficar Online / Disponível", garantindo o desbloqueio do áudio.
 */
export async function playRadarActivatedChime(): Promise<void> {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const playSoftNote = (freq: number, offset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    };

    // Toque discreto ascendente: E5 -> B5
    playSoftNote(659.25, 0, 0.1);
    playSoftNote(987.77, 0.11, 0.16);
  } catch {
    // Silencioso caso o navegador bloqueie áudio
  }
}

/**
 * Aciona vibração no celular ([300, 150, 300]) ao detectar nova oferta.
 */
export function triggerOfferVibration(): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate([300, 150, 300]);
  } catch {
    // Ignora caso o dispositivo/navegador não suporte vibração
  }
}

/**
 * Alerta sonoro claro e repetitivo de nova corrida:
 * 3 bipes agudos nítidos via Web Audio API (100% local, sem arquivo MP3 externo).
 */
export async function playTripleBeepOfferAlert(): Promise<void> {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;

    const scheduleSharpBeep = (
      freq: number,
      startOffset: number,
      duration: number
    ) => {
      const primaryOsc = ctx.createOscillator();
      const overtoneOsc = ctx.createOscillator();
      const masterGain = ctx.createGain();
      const overtoneGain = ctx.createGain();

      primaryOsc.type = 'triangle';
      primaryOsc.frequency.setValueAtTime(freq, now + startOffset);

      overtoneOsc.type = 'sine';
      overtoneOsc.frequency.setValueAtTime(freq * 1.5, now + startOffset);

      overtoneGain.gain.setValueAtTime(0.24, now + startOffset);

      masterGain.gain.setValueAtTime(0.0001, now + startOffset);
      masterGain.gain.exponentialRampToValueAtTime(0.38, now + startOffset + 0.015);
      masterGain.gain.setValueAtTime(0.34, now + startOffset + duration - 0.03);
      masterGain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + startOffset + duration
      );

      primaryOsc.connect(masterGain);
      overtoneOsc.connect(overtoneGain);
      overtoneGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      primaryOsc.start(now + startOffset);
      primaryOsc.stop(now + startOffset + duration + 0.02);
      overtoneOsc.start(now + startOffset);
      overtoneOsc.stop(now + startOffset + duration + 0.02);
    };

    // 3 bipes agudos e repetitivos (C6 -> E6 -> G6)
    scheduleSharpBeep(1046.5, 0, 0.16);
    scheduleSharpBeep(1318.51, 0.24, 0.16);
    scheduleSharpBeep(1567.98, 0.48, 0.24);
  } catch {
    // Silencioso caso o navegador bloqueie antes da interação
  }
}

/**
 * Aviso sonoro discreto e suave (sineta curta via Web Audio API)
 * para notificar o lojista e o destinatário quando o entregador
 * clica em "Estou chegando" ou "Cheguei".
 */
export async function playDiscreteQuickNoticeChime(): Promise<void> {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const playSoftBell = (freq: number, offset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.1, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    };

    playSoftBell(659.25, 0, 0.14); // E5
    playSoftBell(987.77, 0.14, 0.22); // B5
  } catch {
    // Ignorar se o navegador bloquear áudio automático antes de interação
  }
}

export function speakRotaJustaOffer(
  spokenText = 'RotaJusta! Nova oferta de entrega disponível.'
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = 'pt-BR';
    utterance.pitch = 1.1;
    utterance.rate = 1.05;
    utterance.volume = 1;

    const voices = window.speechSynthesis.getVoices();
    const ptBrVoice =
      voices.find((v) => v.lang.toLowerCase() === 'pt-br') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
    if (ptBrVoice) {
      utterance.voice = ptBrVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // Fallback silencioso
  }
}

/**
 * Dispara alerta completo 100% via Web Audio API (3 bipes agudos sem depender
 * de arquivo MP3 externo), opcionalmente seguido de anúncio por voz em pt-BR.
 */
export async function playRotaJustaAlert(
  customSpokenText?: string,
  options?: { skipSpeech?: boolean }
): Promise<void> {
  await unlockAudioEngine();
  await playTripleBeepOfferAlert();

  if (!options?.skipSpeech && customSpokenText) {
    window.setTimeout(() => {
      speakRotaJustaOffer(customSpokenText);
    }, 780);
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showBrowserDeliveryNotification(order: Order): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const typeLabel =
    order.type === 'frete'
      ? 'Pequeno Frete'
      : order.type === 'rota'
      ? `Rota Consolidada (${order.packageCount} pcts)`
      : 'Entrega Rápida';

  const distanceText =
    order.distanceKm !== undefined ? ` • ${order.distanceKm} km` : '';

  try {
    const notification = new Notification(
      `NOVA OFERTA DE CORRIDA DISPONÍVEL! (${order.code})`,
      {
        body: `${typeLabel}${distanceText} • ${order.pickupNeighborhood} → ${order.destinationNeighborhood} • ${formatBRL(order.basePayout)}`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `rotajusta-offer-${order.id}`,
      }
    );
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Ignorar caso o ambiente iframe não permita Notification direta
  }
}
