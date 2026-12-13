import { getBaseUrl } from "@/utils/api";

// ICE serverlar (STUN + TURN) backend'dan olinadi: TURN paroli web bundle'da
// turmaydi. Backend login qilgan foydalanuvchiga beradi (GET /api/turn-credentials).

const BASE_CONFIG = {
  sdpSemantics: "unified-plan",
  iceTransportPolicy: "all",
  iceCandidatePoolSize: 10,
};

// Backend javob bermasa ham qo'ng'iroq to'xtamasin: STUN bilan to'g'ridan-
// to'g'ri ulanish ko'p tarmoqlarda baribir ishlaydi.
const STUN_FALLBACK = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

let cachedConfig = null;
let refreshAfter = 0;
let inflight = null;

async function fetchIceConfig(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // fetchJSON emas: u 401 da foydalanuvchini logout qiladi — ICE so'rovi
    // uchun bu ortiqcha.
    const res = await fetch(`${getBaseUrl()}/api/turn-credentials`, {
      credentials: "include",
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`turn-credentials: ${res.status}`);
    const { iceServers, ttl } = await res.json();
    if (!Array.isArray(iceServers) || iceServers.length === 0) {
      throw new Error("turn-credentials: bo'sh javob");
    }
    cachedConfig = { ...BASE_CONFIG, iceServers };
    // Parol muddati tugashidan ancha oldin (80%) yangilanadi.
    const ttlSeconds = Math.max(60, Number(ttl) || 3600);
    refreshAfter = Date.now() + ttlSeconds * 800;
    return cachedConfig;
  } finally {
    clearTimeout(timer);
  }
}

/** Qo'ng'iroqdan oldin chaqiriladi. Keshlangan bo'lsa darhol qaytadi. */
export async function loadIceConfig({ timeoutMs = 4000 } = {}) {
  if (cachedConfig && Date.now() < refreshAfter) return cachedConfig;
  if (!inflight) {
    inflight = fetchIceConfig(timeoutMs).finally(() => {
      inflight = null;
    });
  }
  try {
    return await inflight;
  } catch (error) {
    console.warn("[ICE] TURN ma'lumotlari olinmadi, zaxira ishlatiladi:", error);
    return getIceConfig();
  }
}

/** Sinxron: oxirgi olingan konfiguratsiya yoki STUN zaxirasi. */
export function getIceConfig() {
  return cachedConfig || { ...BASE_CONFIG, iceServers: STUN_FALLBACK };
}

/** Logout'da chaqiriladi: boshqa foydalanuvchi eski parolni olmasin. */
export function clearIceConfig() {
  cachedConfig = null;
  refreshAfter = 0;
}
