import express from "express";
import crypto from "node:crypto";
import { authMiddleware } from "../middleware/auth.js";

// ICE serverlar ro'yxatini klientga beradi. TURN paroli endi klient kodida
// (web bundle, APK) turmaydi — faqat login qilgan foydalanuvchi oladi.
//
// Ikki rejim:
//  A) TURN_AUTH_SECRET yo'q  → coturn'dagi statik user (TURN_SERVER_USER /
//     TURN_SERVER_SECRET) qaytariladi. Eski ilova versiyalari buzilmaydi.
//  B) TURN_AUTH_SECRET bor   → coturn `use-auth-secret` rejimi: har bir
//     foydalanuvchiga TTL muddatli vaqtinchalik login/parol (HMAC-SHA1).
//     coturn'dagi `static-auth-secret` bilan bir xil bo'lishi shart.

const router = express.Router();

const STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302",
];

function turnUrls(host) {
  return [
    `turn:${host}:3478?transport=udp`,
    `turn:${host}:3478?transport=tcp`,
    `turns:${host}:5349`,
  ];
}

function turnCredentials(userKey, ttl) {
  const authSecret = process.env.TURN_AUTH_SECRET;
  if (authSecret) {
    // coturn REST API formati: username = "<tugash vaqti>:<ixtiyoriy id>"
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    const username = `${expiresAt}:${userKey}`;
    const credential = crypto
      .createHmac("sha1", authSecret)
      .update(username)
      .digest("base64");
    return { username, credential };
  }

  const username = process.env.TURN_SERVER_USER;
  const credential = process.env.TURN_SERVER_SECRET;
  if (username && credential) return { username, credential };
  return null;
}

router.get("/turn-credentials", authMiddleware, (req, res) => {
  const host = process.env.TURN_HOST || "gujum.jamshiddin.uz";
  const ttl = Number(process.env.TURN_TTL_SECONDS) || 86400;
  const userKey = String(req.user?.id ?? req.user?.username ?? "user");

  const iceServers = [{ urls: STUN_URLS }];
  const creds = turnCredentials(userKey, ttl);
  if (creds) {
    iceServers.push({ urls: turnUrls(host), ...creds });
  } else {
    console.warn("⚠️ TURN sozlanmagan: faqat STUN qaytarilmoqda");
  }

  // Parol javobi keshlanmasin (proxy/brauzer).
  res.set("Cache-Control", "no-store");
  res.json({ iceServers, ttl });
});

export default router;
