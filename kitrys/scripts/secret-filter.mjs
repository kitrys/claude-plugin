// Filtre des secrets du plugin : mêmes règles que `src/modules/v3/ai-sessions/secret-filter.ts` du serveur ; les deux lisent `secret-filter.cases.json`.
export const MASK = '[masqué]';

const RULES = [
  [/\b([A-Z][A-Z0-9_]*(?:SECRET|TOKEN|KEY|PASSWORD|PASS)[A-Z0-9_]*)\s*=\s*\S+/g, (_m, name) => `${name}=${MASK}`],
  [/\b(password|passwd|mot de passe|motdepasse)(\s*[:=]\s*)(?!\[masqué\])\S+/gi, (_m, k, sep) => `${k}${sep}${MASK}`],
  // Bloc de clé privée (PEM) : tout jusqu'à la fin du bloc, ou jusqu'à la fin du texte s'il est coupé.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  // « Authorization: Bearer … » (et Basic, Token) ; un « Bearer » long tout seul.
  [/\b(authorization)(\s*[:=]\s*)(bearer|basic|token)\s+(?!\[masqué\])\S+/gi, (_m, k, sep, scheme) => `${k}${sep}${scheme} ${MASK}`],
  [/\b(bearer)\s+(?!\[masqué\])[A-Za-z0-9._~+\/=-]{20,}/gi, (_m, k) => `${k} ${MASK}`],
  // api_key / apikey / secret / password / passwd / pwd en minuscules ou en casse mixte, avec = ou :, guillemets admis.
  [/\b(api[_-]?key|secret|client[_-]?secret|passwd|pwd|password)(["']?\s*[:=]\s*)(?!\[masqué\])(["']?)[^\s"',;]+\3/gi, (_m, k, sep) => `${k}${sep}${MASK}`],
  [/\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}/g, MASK],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK],
  [/\bkit_(?:pat|oat)_[A-Za-z0-9_.\-]{8,}/g, MASK],
  [/\bsk-[A-Za-z0-9_\-]{16,}/g, MASK],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, MASK],
  [/\bxox[abp]-[A-Za-z0-9-]{10,}/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, MASK],
  // JWT ou jeton à trois segments longs, même sans le préfixe eyJ.
  [/(?<![A-Za-z0-9._-])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g, MASK],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, MASK],
  [/(?<![A-Za-z0-9.])\d(?:[ .-]?\d){8,}(?![A-Za-z0-9])/g, MASK],
];

export function filterSecrets(text) {
  let out = String(text ?? '');
  for (const [re, by] of RULES) out = out.replace(re, by);
  return out;
}
