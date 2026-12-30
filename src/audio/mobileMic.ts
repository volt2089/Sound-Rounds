/**
 * Cross-platform mobile & desktop microphone helper utilities.
 * Handles HTTPS secure-context validation, iOS Safari vs Android Chrome
 * MediaRecorder MIME negotiation, and user-friendly Spanish error messages.
 */

export interface MicEnvironmentInfo {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
  hostname?: string;
}

export interface MicEnvironmentCheck {
  ok: boolean;
  errorMessage?: string;
}

export const PREFERRED_RECORDER_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/aac',
] as const;

export function checkMicrophoneEnvironment(env: MicEnvironmentInfo): MicEnvironmentCheck {
  if (!env.isSecureContext) {
    const hostHint = env.hostname ? ` (${env.hostname})` : '';
    return {
      ok: false,
      errorMessage:
        `El micrófono requiere HTTPS en móviles${hostHint}. Abre la app desde un enlace HTTPS (por ejemplo, Cloudflare Tunnel o ngrok) o desde localhost.`,
    };
  }

  if (!env.hasMediaDevices || !env.hasGetUserMedia) {
    return {
      ok: false,
      errorMessage:
        'Este navegador no expone acceso al micrófono (getUserMedia). Usa Chrome/Edge en Android o Safari 15+ en iOS.',
    };
  }

  if (!env.hasMediaRecorder) {
    return {
      ok: false,
      errorMessage:
        'Tu navegador no soporta grabación de audio (MediaRecorder). Actualiza Safari/iOS o usa Chrome/Edge actualizado.',
    };
  }

  return { ok: true };
}

/**
 * Selects the best audio recording MIME type supported by the current browser.
 * On Android/Desktop Chrome this picks `audio/webm;codecs=opus`;
 * on iOS Safari this picks `audio/mp4;codecs=mp4a.40.2` or `audio/mp4`.
 */
export function selectPreferredRecordingMimeType(
  isTypeSupported?: (mimeType: string) => boolean,
): string | undefined {
  if (typeof isTypeSupported !== 'function') {
    return undefined;
  }

  for (const candidate of PREFERRED_RECORDER_MIME_TYPES) {
    try {
      if (isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore malformed probe errors in older WebKit builds
    }
  }
  return undefined;
}

/**
 * Returns optimal audio constraints for studio voice capture, with an optional
 * relaxed fallback for mobile devices that reject strict DSP flags.
 */
export function buildMicConstraints(relaxed = false): MediaStreamConstraints {
  if (relaxed) {
    return { audio: true };
  }
  return {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  };
}

export function isOverconstrainedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
  return name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError';
}

/**
 * Maps browser/OS getUserMedia & MediaRecorder exceptions into clear,
 * actionable Spanish instructions for desktop, Android, and iOS users.
 */
export function formatMicrophoneError(err: unknown, isSecureContext = true): string {
  if (!isSecureContext) {
    return 'El micrófono está bloqueado porque la conexión no es segura (HTTP). Usa HTTPS o localhost para grabar desde tu móvil.';
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message)
      : '';

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Permiso de micrófono denegado. Actívalo en los ajustes del navegador (icono de candado en la barra de direcciones o Ajustes → Safari/Chrome → Micrófono) y vuelve a intentarlo.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No se detectó ningún micrófono conectado o disponible en este dispositivo.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'El micrófono está siendo usado por otra aplicación (llamada, grabadora o reunión). Ciérrala e inténtalo de nuevo.';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'El micrófono de este dispositivo no admite la configuración de audio solicitada.';
    case 'SecurityError':
      return 'Acceso al micrófono bloqueado por política de seguridad. Abre la app mediante HTTPS o fuera de un iframe restringido.';
    case 'AbortError':
      return 'La solicitud de micrófono fue cancelada antes de completarse. Inténtalo nuevamente.';
    default:
      if (message && /https|secure|ssl/i.test(message)) {
        return 'El micrófono requiere una conexión segura (HTTPS) en teléfonos móviles.';
      }
      if (message && message.trim().length > 0) {
        return message;
      }
      return 'No se pudo acceder al micrófono. Verifica los permisos del navegador y que estés en HTTPS.';
  }
}
