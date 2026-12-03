import { AFFILIATE_AGREEMENT_BODY, AFFILIATE_AGREEMENT_PATH } from './affiliate-terms.js';

// Use the same versioned text that the public agreement page serves. This is a
// public-information reply only; it never looks up an affiliate account.
export function publicAffiliateReply(message) {
  if (!/\b(afiliasi|affiliate|affiliation|komisi|commission|referral|rujukan)\b/i.test(message)) return '';
  const english = /\b(affiliate|affiliation|commission|referral)\b/i.test(message) && !/\b(afiliasi|komisi|rujukan|bagaimana|berapa|apakah|kapan)\b/i.test(message);
  if (/\b(wmp|dagangos\s+web|website\s+master)\b/i.test(message)) {
    return english
      ? 'WMP does not currently have an affiliate program. The Geraina POS and DapurOS program is described at https://dagangos.com/affiliate-program'
      : 'WMP saat ini belum memiliki program afiliasi. Informasi program Geraina POS dan DapurOS tersedia di https://dagangos.com/affiliate-program';
  }
  if (/(saldo|balance|status|rekening|my account|akun saya|komisi saya|pembayaran saya)/i.test(message)) {
    return english
      ? 'I cannot access your affiliate balance or account status here. Please use the affiliate dashboard or contact contact@dagangos.com. Program information: https://dagangos.com/affiliate-program'
      : 'Saya tidak dapat melihat saldo atau status akun afiliasi Anda di chat ini. Gunakan dasbor afiliasi atau hubungi contact@dagangos.com. Informasi program: https://dagangos.com/affiliate-program';
  }
  if (english) return `The official affiliate agreement covers Geraina POS and DapurOS. Read the current commission, referral and payout terms at https://dagangos.com${AFFILIATE_AGREEMENT_PATH}`;
  let heading='Diskon dan komisi';
  if (/(bayar|pembayaran|payout|transfer|cair|pencairan|withdraw)/i.test(message)) heading='Pembayaran komisi';
  else if (/(refund|pengembalian|sengketa|dispute)/i.test(message)) heading='Pengembalian dan sengketa';
  else if (/(daftar|register|join|bergabung|syarat|identitas|verification)/i.test(message)) heading='Identitas dan bantuan';
  else if (/(tautan|link|masa|jangka|durasi|berlaku|referral window)/i.test(message)) heading='Produk dan rujukan';
  const escaped=heading.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const section=AFFILIATE_AGREEMENT_BODY.match(new RegExp(`<h2>${escaped}</h2>\\s*<p>([\\s\\S]*?)</p>`, 'i'));
  if (!section) return 'Informasi program dan ketentuan terbaru tersedia di https://dagangos.com/affiliate-program';
  const text=section[1].replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
  return `${text}\n\nKetentuan resmi: https://dagangos.com${AFFILIATE_AGREEMENT_PATH}`;
}

// Provider diagnostics are operational data, never customer-facing answers.
const diagnosticPatterns = [
  /^\s*(?:⚠\uFE0F?|❌)\s*/,
  /\bprovider\s+(?:authentication|authorization|request|connection)\s+(?:failed|error)/i,
  /\bnous\s+(?:portal|research)\b|\bhermes\s+(?:model|auth|login|gateway)\b/i,
  /\b(?:no|missing|invalid|expired|revoked)\b.{0,45}\b(?:access[ _-]?token|refresh[ _-]?token|api[ _-]?key|credentials?)\b/i,
  /\b(?:access[ _-]?token|refresh[ _-]?token|api[ _-]?key|credentials?)\b.{0,45}\b(?:not found|missing|invalid|expired|revoked|required)\b/i,
  /\b(?:authentication|authorization)\s+(?:failed|error)|\bre-authenticat(?:e|ion)\b/i,
  /\b(?:traceback \(most recent call last\)|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|HTTPError|AuthenticationError|RateLimitError)\b/i,
  /\b(?:sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]{20,})\b/,
];

export function hasSupportDiagnostic(text) {
  return typeof text === 'string' && diagnosticPatterns.some(pattern => pattern.test(text));
}

export function readPublicSupportReply(payload) {
  if (!payload || typeof payload !== 'object' || payload.error || payload.success === false || payload.available === false) return null;
  const reply = typeof payload.reply === 'string' ? payload.reply : typeof payload.result === 'string' ? payload.result : '';
  return reply.trim() && !hasSupportDiagnostic(reply) ? reply.trim() : null;
}

export function supportUnavailableMessage(scopeId) {
  const contact = scopeId === 'geraina' || scopeId === 'dapuros'
    ? `https://dagangos.com/${scopeId}#kontak`
    : 'https://dagangos.com/kontak';
  return `Asisten otomatis sedang tidak tersedia. Silakan coba lagi atau hubungi tim melalui ${contact}`;
}
