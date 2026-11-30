/**
 * FUNCTION ANALYSIS
 * Location: src/lib/security/fingerprint.ts
 * Responsibility: Module sinh và quản lý Device Fingerprint cho trình duyệt / nonuser dựa trên Canvas, WebGL, Audio.
 * Reusability: Có, dùng cho các tính năng bảo mật client (chat session, rate limit).
 * Performance: Deterministic hashing, có RAM cache cachedFingerprint.
 */

function hashString64(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function getCanvasFingerprint(): string {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "nocanvas";

    ctx.textBaseline = "top";
    ctx.font = "14px 'Arial', sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f60";
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("SDY_SECURITY_FP_v2", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
    ctx.fillText("SDY_SECURITY_FP_v2", 4, 17);

    ctx.beginPath();
    ctx.arc(50, 35, 15, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fillStyle = "#ff007f";
    ctx.fill();

    return hashString64(canvas.toDataURL());
  } catch {
    return "canvas_err";
  }
}

function getWebGLFingerprint(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl") ||
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (!gl) return "nowebgl";

    const debugInfo = (gl as WebGLRenderingContext).getExtension("WEBGL_debug_renderer_info");
    if (debugInfo) {
      const vendor =
        (gl as WebGLRenderingContext).getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || "";
      const renderer =
        (gl as WebGLRenderingContext).getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || "";
      return hashString64(`${vendor}~~~${renderer}`);
    }
    return "webgl_nodebug";
  } catch {
    return "webgl_err";
  }
}

function getAudioFingerprint(): string {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return "noaudio";

    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!OfflineCtx) return "noofflineaudio";

    const context = new OfflineCtx(1, 44100, 44100);
    const oscillator = context.createOscillator();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(10000, context.currentTime);

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-50, context.currentTime);
    compressor.knee.setValueAtTime(40, context.currentTime);
    compressor.ratio.setValueAtTime(12, context.currentTime);
    compressor.attack.setValueAtTime(0, context.currentTime);
    compressor.release.setValueAtTime(0.25, context.currentTime);

    return hashString64(
      `${compressor.threshold.value}|${compressor.knee.value}|${compressor.ratio.value}`,
    );
  } catch {
    return "audio_err";
  }
}

let cachedFingerprint: string | null = null;

export function getDeviceFingerprint(): string {
  if (typeof window === "undefined") {
    return "server_env";
  }

  if (cachedFingerprint) {
    return cachedFingerprint;
  }

  try {
    const screenInfo = `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}x${window.screen.pixelDepth || 24}`;
    const ratio = (window.devicePixelRatio || 1).toString();
    const cores = (navigator.hardwareConcurrency || 2).toString();
    const ram = ((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4).toString();
    const navInfo = `${navigator.userAgent}-${navigator.language}-${navigator.platform || ""}`;
    const tz = new Date().getTimezoneOffset().toString();
    const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    const canvasHash = getCanvasFingerprint();
    const webglHash = getWebGLFingerprint();
    const audioHash = getAudioFingerprint();

    const raw = [
      screenInfo,
      ratio,
      cores,
      ram,
      navInfo,
      tz,
      tzName,
      canvasHash,
      webglHash,
      audioHash,
    ].join("|||");

    const generated = `fp_${hashString64(raw)}`;
    cachedFingerprint = generated;

    try {
      localStorage.setItem("sdy_device_fingerprint_v2", generated);
    } catch {
      // ignore
    }

    return generated;
  } catch {
    return "fp_standard_fallback";
  }
}
