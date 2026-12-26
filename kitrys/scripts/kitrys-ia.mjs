#!/usr/bin/env node
// Kitrys, lot 8 : l'équipe d'IA. Répartit les lots de travail entre Claude et les autres IA installées sur l'ordinateur (Codex d'abord),
// selon la méthode et les pourcentages choisis dans Kitrys. Node 18+, aucune dépendance, macOS / Linux / Windows.
// Rien n'est confié à une autre IA que Claude tant que la personne ne l'a pas activé. Aucun secret n'est lu ni affiché :
// `auth.json` de Codex n'est JAMAIS ouvert (on teste seulement qu'il existe).
// Lot 9 : un dossier par compte ChatGPT. Le compte est celui choisi pour le projet, sinon le compte par défaut ; forfait épuisé : jamais un autre compte.
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { accessSync, closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterSecrets } from './secret-filter.mjs';
import { api, cutForLevel, enqueue, ensureSession, file, flush, hasFeature, home, levelOf, log, nowMs, readForfait, readJson, readToken, readWeek, refreshRepo, depots, repoIdentity, safeSid, withLock, writeJson } from './kitrys-hook.mjs';
import { accountId, claudeCompte, codexDefaut, comptes, connected, originOf } from './kitrys-comptes.mjs';

// ── Réglages ─────────────────────────────────────────────────────────────

export const DEFAULT_TEAM = { on: false, method: 'balanced', shares: { claude: 50, codex: 50 }, review: 'always' };
export const METHODS = ['fast', 'balanced', 'saver'];
export const LEVELS = ['simple', 'normal', 'difficile'];
export const GENRES = ['code', 'tests', 'recherche', 'revue'];
export const POINTS = { simple: 1, normal: 2, difficile: 4 };
export const THRESHOLD = { fast: 95, balanced: 90, saver: 80 }; // % de la tranche de 5 h ou de la semaine au-delà duquel une IA est écartée
export const FAST_MAX_CODEX = 3; // méthode rapide : 3 lots Codex à la fois au plus
const REGISTRY_MAX_LINES = 2000;
const REGISTRY_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const WEEK_MS = 7 * 24 * 3600 * 1000;
const SENSITIVE = /droits?\b|permission|argent|paiement|payment|factur|cr[ée]dit|prix|tarif|donn[ée]es? personnelles?|rgpd|personnel|s[ée]curit|mot de passe|password|secret|token|jeton|chiffr|auth|suppress|supprim|delete|effac/i;
const MAX_REPORT = 4000;

/** Le dossier d'un compte Codex ; sans compte précisé, celui par défaut (`CODEX_HOME`, sinon `~/.codex`). */
const codexHome = (compte) => (compte || codexDefaut()).dir;
/** Le compte Codex du projet : celui choisi dans Kitrys, sinon le compte par défaut. `null` : choisi, mais absent de cet ordinateur. */
export function codexCompte(repoHash) {
  const want = depots()[repoHash]?.codexAccountIds;
  if (!Array.isArray(want)) return codexDefaut();
  return comptes('codex').find((c) => want.includes(accountId(c))) || null;
}
const ABSENT = 'Le compte ChatGPT choisi pour ce projet n’est pas sur cet ordinateur';
const iaDir = () => join(home(), 'ia');
const isInt = (n) => Number.isInteger(n);

/** Une équipe lue (réponse du serveur, copie locale) : l'objet complet et sain, ou `null`. Jamais de demi-réglage. */
export function sanitizeTeam(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  const s = t.shares;
  if (typeof t.on !== 'boolean' || !METHODS.includes(t.method) || !['always', 'sensitive'].includes(t.review)) return null;
  if (!s || !isInt(s.claude) || !isInt(s.codex) || s.claude < 0 || s.codex < 0 || s.claude + s.codex !== 100) return null;
  return { on: t.on, method: t.method, shares: { claude: s.claude, codex: s.codex }, review: t.review };
}

// ── 1. Détection ─────────────────────────────────────────────────────────

function isExecutable(p) {
  try { if (!statSync(p).isFile()) return false; if (process.platform !== 'win32') accessSync(p, constants.X_OK); return true; } catch { return false; }
}
function onPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of String(process.env.PATH || '').split(delimiter).filter(Boolean)) for (const e of exts) { const p = join(d, name + e); if (isExecutable(p)) return p; }
  return '';
}
/** Le programme Codex : `KITRYS_CODEX_BIN`, puis le PATH, puis les applications ChatGPT et Codex (macOS). Chaîne vide si absent. */
export function findCodex() {
  const forced = process.env.KITRYS_CODEX_BIN;
  if (forced) return isExecutable(forced) ? forced : '';
  const p = onPath('codex'); if (p) return p;
  const apps = process.env.KITRYS_APPS_DIR || '/Applications';
  for (const a of ['ChatGPT', 'Codex']) { const c = join(apps, `${a}.app`, 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'); if (isExecutable(c)) return c; }
  return '';
}
/**
 * Comment lancer Codex sans shell. Sous Windows, npm pose un `codex.cmd` que Node refuse de lancer sans shell : on lance alors le script
 * JavaScript que ce fichier appelle. `null` : présent mais impossible à lancer.
 */
export function launcher(bin, platform = process.platform) {
  if (!bin) return null;
  if (platform !== 'win32' || /\.exe$/i.test(bin)) return { cmd: bin, pre: [] };
  const js = join(dirname(bin), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  return existsSync(js) ? { cmd: process.execPath, pre: [js] } : null;
}
/** Les IA présentes. Rien n'est lancé. `ready` de Codex : programme exécutable ET `auth.json` présent (existence testée, fichier jamais lu). */
export function detect(compte = codexDefaut()) {
  const bin = findCodex();
  const out = [{ id: 'codex', ready: !!launcher(bin) && !!compte && connected(compte) }];
  for (const id of ['gemini', 'copilot', 'ollama']) out.push({ id, ready: !!onPath(id) });
  return out;
}

// ── 2. Forfait Codex ─────────────────────────────────────────────────────

function tailOf(f, bytes = 400_000) {
  const fd = openSync(f, 'r');
  try { const size = statSync(f).size; const len = Math.min(size, bytes); const buf = Buffer.alloc(len); readSync(fd, buf, 0, len, size - len); return buf.toString('utf8'); } finally { closeSync(fd); }
}
function recentCodexLogs(compte, max = 8) {
  const root = join(codexHome(compte), 'sessions');
  const subs = (d) => { try { return readdirSync(d).sort().reverse(); } catch { return []; } };
  const found = [];
  for (const y of subs(root)) for (const m of subs(join(root, y))) for (const d of subs(join(root, y, m))) {
    const dd = join(root, y, m, d);
    for (const n of subs(dd)) if (n.endsWith('.jsonl')) { try { found.push([statSync(join(dd, n)).mtimeMs, join(dd, n)]); } catch { /* disparu */ } }
    if (found.length >= max) return found.sort((a, b) => b[0] - a[0]).slice(0, max).map((x) => x[1]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, max).map((x) => x[1]);
}
/** Dernier relevé du forfait Codex dans ses journaux : `{ used5h, usedWeek, resetsAt (ISO, tranche de 5 h), exhaustedUntil (ms) }`. Les champs inconnus manquent. */
export function codexQuota(compte = codexDefaut()) {
  const now = nowMs();
  const out = {};
  for (const f of recentCodexLogs(compte)) {
    let lines; try { lines = tailOf(f).split('\n'); } catch { continue; }
    let rl = null;
    for (let i = lines.length - 1; i >= 0 && !rl; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      try { const r = JSON.parse(lines[i])?.payload?.rate_limits; if (r && (r.limit_id || 'codex') === 'codex' && r.primary) rl = r; } catch { /* ligne coupée */ }
    }
    if (!rl) continue;
    for (const k of ['primary', 'secondary']) {
      const w = rl[k]; if (!w || !Number.isFinite(w.used_percent) || !Number.isFinite(w.window_minutes)) continue;
      const resetMs = Number(w.resets_at) * 1000;
      const used = Number.isFinite(resetMs) && resetMs <= now ? 0 : Math.max(0, Math.min(100, Math.round(w.used_percent)));
      if (w.window_minutes >= 10000) out.usedWeek = used;
      else { out.used5h = used; if (Number.isFinite(resetMs) && resetMs > now) out.resetsAt = new Date(resetMs).toISOString(); }
    }
    break;
  }
  // L'ancienne note unique (avant le lot 9) valait pour le compte par défaut.
  const mark = Math.max(Number(readJson(epuiseFile(compte), null)?.until) || 0, compte.isDefault ? Number(readJson(file('ia-epuise.json'), null)?.until) || 0 : 0);
  if (Number.isFinite(mark) && mark > now) out.exhaustedUntil = mark;
  return out;
}
/** Codex vient de refuser pour forfait épuisé : on note la fin probable (remise à zéro connue, sinon dans une heure). */
const epuiseFile = (compte) => file(join('ia-epuise', `${accountId(compte)}.json`));
function markExhausted(compte) {
  const q = codexQuota(compte);
  const until = q.resetsAt ? Date.parse(q.resetsAt) : nowMs() + 3600 * 1000;
  try { mkdirSync(file('ia-epuise'), { recursive: true, mode: 0o700 }); writeJson(epuiseFile(compte), { until }); } catch { /* sans importance */ }
  return until;
}
/** Ce que l'on sait des forfaits, dans la forme attendue par `choose`. */
export function quotasNow(detected = detect(), compte = codexDefaut()) {
  const cq = compte ? codexQuota(compte) : {};
  return { claude: { used5h: readForfait() ?? undefined, usedWeek: readWeek() ?? undefined }, codex: { ready: !!detected.find((d) => d.id === 'codex')?.ready, ...cq } };
}

// ── 3. Registre local ────────────────────────────────────────────────────

const registryFile = () => file('ia.jsonl');
export function readRegistry() {
  try { return readFileSync(registryFile(), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; }
}
/** Ajoute une ligne `{at, id, ai, niveau, points, lot, etat}` ; garde 30 jours et 2000 lignes, droits 600. */
export async function addRegistry(entry) {
  const row = { at: nowMs(), id: randomBytes(4).toString('hex'), points: POINTS[entry.niveau] || 0, ...entry };
  await withLock('verrou-ia', () => {
    const keep = readRegistry().filter((r) => nowMs() - (r.at || 0) <= REGISTRY_MAX_AGE_MS).slice(-(REGISTRY_MAX_LINES - 1));
    keep.push({ ...row, lot: String(row.lot || '').slice(0, 120) });
    const tmp = `${registryFile()}.${process.pid}.tmp`;
    writeFileSync(tmp, keep.map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 }); renameSync(tmp, registryFile());
  });
  return row;
}
/** Points de travail confiés sur 7 jours (les échecs ne comptent pas). */
export function doneOf(rows = readRegistry()) {
  const d = { claude: 0, codex: 0 };
  for (const r of rows) if ((r.ai === 'claude' || r.ai === 'codex') && r.etat !== 'echec' && nowMs() - (r.at || 0) <= WEEK_MS) d[r.ai] += Number(r.points) || 0;
  return d;
}

// Verrous à PID : un dossier de travail n'a jamais deux Codex à la fois ; on les compte aussi pour la méthode rapide.
const lockDir = () => join(home(), 'ia-verrous');
const lockPath = (dossier) => join(lockDir(), `${createHash('sha1').update(dossier).digest('hex').slice(0, 16)}.json`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
export function runningCodex() {
  let n = 0; try { for (const f of readdirSync(lockDir())) { const r = readJson(join(lockDir(), f), null); if (r && alive(r.pid)) n++; else rmSync(join(lockDir(), f), { force: true }); } } catch { /* aucun */ }
  return n;
}
/** Prend le verrou du dossier ; `false` si un autre Codex y travaille. */
function takeLock(dossier) {
  mkdirSync(lockDir(), { recursive: true, mode: 0o700 });
  const f = lockPath(dossier);
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(f, JSON.stringify({ pid: process.pid, dossier: '', at: nowMs() }), { flag: 'wx', mode: 0o600 }); return true; } catch {
      const r = readJson(f, null);
      if (r && alive(r.pid)) return false;
      rmSync(f, { force: true });
    }
  }
  return false;
}
const dropLock = (dossier) => { try { const f = lockPath(dossier); if (readJson(f, null)?.pid === process.pid) rmSync(f, { force: true }); } catch { /* déjà parti */ } };

// ── 4. Le choix (pur) ────────────────────────────────────────────────────

const EFFORT_UP = { low: 'medium', medium: 'high', high: 'high' };
/** Modèles Codex connus de cette installation (`models_cache.json`) ; on ne passe `-m` que pour un modèle présent. */
export function codexModels(compte) {
  try { const t = readFileSync(join(codexHome(compte), 'models_cache.json'), 'utf8'); return ['gpt-6-luna', 'gpt-6.2-sol'].filter((m) => t.includes(m)); } catch { return []; }
}
const usage = (q) => Math.max(q?.used5h ?? 0, q?.usedWeek ?? 0);
const gone = (q, now) => (q?.exhaustedUntil && q.exhaustedUntil > now) || (q?.used5h ?? 0) >= 99 || (q?.usedWeek ?? 0) >= 99;

/**
 * Qui fait ce lot ? Fonction PURE (ne lit rien). `quotas.codex.ready` dit si Codex est utilisable ; `running` : `{ claude, codex }` lots en cours ;
 * `models` : modèles Codex présents. Rend `{ ai, raison, modele?, effort? }`.
 */
export function choose({ team, done = { claude: 0, codex: 0 }, quotas = {}, running = { claude: 0, codex: 0 }, niveau = 'normal', genre = 'code', models = [], now = nowMs() } = {}) {
  const t = sanitizeTeam(team) || DEFAULT_TEAM;
  const lvl = LEVELS.includes(niveau) ? niveau : 'normal';
  const claudeOut = (raison) => ({ ai: 'claude', raison, modele: claudeModel(lvl, genre, t.method) });
  if (!t.on) return claudeOut('L’équipe d’IA est éteinte : Claude fait le lot.');
  if (!quotas.codex?.ready) return claudeOut('Codex n’est pas prêt sur cet ordinateur : Claude fait le lot.');
  const cap = t.method === 'fast' ? FAST_MAX_CODEX : 1;
  const T = THRESHOLD[t.method];
  const exhausted = { claude: gone(quotas.claude, now), codex: gone(quotas.codex, now) };
  // 1. Part 0 : jamais cette IA, sauf si l'autre est épuisée.
  let cand = ['claude', 'codex'].filter((a) => t.shares[a] > 0);
  const other = { claude: 'codex', codex: 'claude' };
  for (const a of ['claude', 'codex']) if (t.shares[a] === 0 && cand.length && cand.every((c) => exhausted[c])) cand.push(a);
  if (!cand.length) cand = ['claude'];
  // 2. Épuisée = écartée (s'il reste une autre IA).
  const free = cand.filter((a) => !exhausted[a]);
  if (!free.length) return claudeOut(exhausted.codex ? 'Le forfait de Codex est épuisé : Claude fait le lot.' : 'Les forfaits sont épuisés : Claude fait le lot.');
  cand = free;
  // 3. Un lot Codex de trop en même temps : Codex n'est pas disponible maintenant.
  if (cand.includes('codex') && cand.length > 1 && (running.codex ?? 0) >= cap) { cand = cand.filter((a) => a !== 'codex'); }
  else if (cand.length === 1 && cand[0] === 'codex' && (running.codex ?? 0) >= cap) return claudeOut('Codex travaille déjà au maximum : Claude fait ce lot.');
  // 4. Seuil de la méthode.
  let warn = '';
  const under = cand.filter((a) => usage(quotas[a]) <= T);
  if (!under.length) { cand = [cand.slice().sort((a, b) => usage(quotas[a]) - usage(quotas[b]))[0]]; warn = ` Attention : le forfait de cette IA dépasse déjà ${T} %.`; } else cand = under;
  let ai = cand[0];
  let why = '';
  if (cand.length > 1) {
    const busy = (a) => (running[a] ?? 0) > 0;
    if (t.method === 'fast' && busy('claude') !== busy('codex')) { ai = busy('claude') ? 'codex' : 'claude'; why = `${ai === 'codex' ? 'Codex' : 'Claude'} est libre, l’autre est occupé.`; }
    else {
      const p = POINTS[lvl]; const total = done.claude + done.codex + p;
      const gap = (x) => Math.abs(((done.claude + (x === 'claude' ? p : 0)) / total) * 100 - t.shares.claude) + Math.abs(((done.codex + (x === 'codex' ? p : 0)) / total) * 100 - t.shares.codex);
      const gc = gap('claude'); const gx = gap('codex');
      ai = gx < gc ? 'codex' : gc < gx ? 'claude' : (t.shares.claude > t.shares.codex ? 'claude' : 'codex'); // à égalité : la plus grosse part, puis Codex (son forfait est payé)
      why = `${ai === 'codex' ? 'Codex' : 'Claude'} est le plus en retard sur sa part (${t.shares[ai]} %).`;
    }
  } else why = ai === 'codex' ? 'Seul Codex peut prendre ce lot.' : exhausted.codex ? 'Le forfait de Codex est épuisé : Claude fait le lot.' : t.shares.codex === 0 ? 'La part de Codex est à 0 % : Claude fait le lot.' : 'Seul Claude peut prendre ce lot.';
  const raison = `${why}${warn}`.trim();
  if (ai === 'claude') return { ai, raison, modele: claudeModel(lvl, genre, t.method) };
  return { ai, raison, ...codexSetting(lvl, genre, t.method, models) };
}
function claudeModel(niveau, genre, method) {
  let m = niveau === 'difficile' ? 'opus' : niveau === 'simple' && genre === 'recherche' ? 'haiku' : 'sonnet';
  if (method === 'saver' && niveau !== 'difficile' && m === 'opus') m = 'sonnet';
  return m;
}
/** Modèle et effort Codex. Le modèle seulement s'il est présent ; `luna` ne sert qu'aux recherches simples, jamais à écrire du code. */
export function codexSetting(niveau, genre, method, models = [], verifier = false) {
  let effort = niveau === 'difficile' ? (method === 'saver' ? 'medium' : 'high') : 'low';
  if (verifier) effort = EFFORT_UP[effort];
  const want = !verifier && genre === 'recherche' && niveau === 'simple' ? 'gpt-6-luna' : 'gpt-6.2-sol';
  return { effort, ...(models.includes(want) ? { modele: want } : {}) };
}

// ── 5. Les consignes données à Codex (le projet d'un client quelconque) ───

const CONSIGNES = `Tu es le développeur. Un architecte a écrit le plan ci-dessous ; un vérificateur contrôlera ton travail.

- Travaille avec des commandes : ouvre les fichiers et cherche dans le dépôt avant d'affirmer quoi que ce soit. Ne réponds jamais de mémoire.
- Suis le plan. Réutilise ce qui existe dans le dépôt et imite le style des fichiers voisins. Rien hors périmètre ; n'invente rien.
- Si le plan contredit le code réel, ne devine pas : fais ce qui est sûr, arrête-toi là et dis-le dans le rapport.
- Ne fais ni commit, ni push, ni déploiement, ni installation de paquets, et ne lance pas de serveur.
- N'essaie jamais de lire un fichier de secrets (.env, clé, jeton). N'utilise aucun service distant.
- Écris un test pour chaque nouveau comportement et chaque bug corrigé, et lance seulement les tests ciblés.
- Termine par un rapport de 20 lignes au plus : ce qui est fait, fichiers modifiés, tests lancés et leur résultat exact, ce qui reste douteux.
  Finis par « À relire » : 5 endroits sensibles au plus, \`fichier:ligne\` et une raison courte. Sinon : « À relire : rien de sensible ».`;
const VERIFICATION = `Tu es le vérificateur. Un autre développeur vient de coder le plan ci-dessous dans ce dossier. Ne modifie aucun fichier.

- Son rapport n'est pas une preuve : contrôle chaque affirmation avec des commandes. Commence par \`git status --short\` et \`git diff\`, et lis les fichiers nouveaux.
- Cherche : une demande du plan oubliée ; une fonction, un champ ou un fichier inventés ; un bug avec l'entrée qui le déclenche ; un ajout hors périmètre ;
  une atteinte aux droits, à l'argent, aux données personnelles ou à la sécurité.
- Chaque nouveau comportement a un test qui échouerait sans le code. Relance les tests ciblés si possible.
- Ne signale que des défauts réels et démontrés.

Première ligne de ta réponse, exactement : \`VERDICT : CONFORME\` ou \`VERDICT : À CORRIGER\`.
Ensuite, 10 défauts au plus : \`fichier:ligne\`, ce qui ne va pas, comment le constater. Finis par « À relire » : 5 endroits sensibles au plus, ou « rien de sensible ».`;

// ── Équipe : lecture sur Kitrys, copie locale ────────────────────────────

const teamFile = () => file('equipe.json');
function savedTeam() { return sanitizeTeam(readJson(teamFile(), null)?.team); }
/** Envoie ce qu'on détecte et ce qu'on a confié (`POST team`), reçoit l'équipe choisie et la garde. `null` si injoignable ou fonction absente. */
export async function syncTeam(token, repoHash, { timeoutMs = 2000, compte = codexCompte(repoHash), detected = detect(compte), done = doneOf() } = {}) {
  if (!token || !hasFeature(repoHash, 'team')) return null;
  const q = compte ? codexQuota(compte) : {};
  const body = { detected: detected.map((d) => ({ id: d.id, ready: !!d.ready, ...(d.id === 'codex' && Number.isFinite(q.used5h) ? { used5h: q.used5h } : {}), ...(d.id === 'codex' && Number.isFinite(q.usedWeek) ? { usedWeek: q.usedWeek } : {}), ...(d.id === 'codex' && q.resetsAt ? { resetsAt: q.resetsAt } : {}) })), done };
  if (hasFeature(repoHash, 'accounts')) Object.assign(body, accountsBody());
  const res = await api('POST', 'team', token, body, timeoutMs);
  const team = res.status === 200 ? sanitizeTeam(res.json?.team) : null;
  if (team) { try { writeJson(teamFile(), { team, at: nowMs() }); } catch { /* sans importance */ } }
  return team;
}
/** Lot 9 : l'ordinateur, le compte de la séance et les comptes Codex avec leur forfait. Ni nom de compte ni adresse. Jamais bloquant. */
function accountsBody() {
  try {
    const accounts = comptes('codex').slice(0, 10).map((c) => {
      const q = codexQuota(c);
      return { id: accountId(c), ready: connected(c), ...(Number.isFinite(q.used5h) ? { used5h: q.used5h } : {}), ...(Number.isFinite(q.usedWeek) ? { usedWeek: q.usedWeek } : {}), ...(q.resetsAt ? { resetsAt: q.resetsAt } : {}) };
    });
    return { origin: originOf(claudeCompte()), accounts };
  } catch (e) { log(`comptes : ${e?.message}`); return {}; }
}
const METHOD_LABEL = { fast: 'rapide (le plus vite possible)', balanced: 'équilibrée', saver: 'économe (le moins de forfait possible)' };
/** Contexte de début de séance : 8 lignes au plus, et RIEN si l'équipe est éteinte ou Codex pas prêt (zéro jeton). Une panne n'empêche jamais la séance. */
export async function sessionTeamContext(token, sid, repoHash) {
  const compte = codexCompte(repoHash);
  const detected = detect(compte);
  const team = (await syncTeam(token, repoHash, { compte, detected }).catch(() => null)) || savedTeam();
  if (!team?.on || !detected.find((d) => d.id === 'codex')?.ready) return '';
  const root = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
  return [
    `[Kitrys · équipe d’IA] Méthode ${METHOD_LABEL[team.method]} ; répartition choisie : Claude ${team.shares.claude} %, Codex ${team.shares.codex} %.`,
    'Avant un lot de code, de tests, une recherche large ou une revue, suis la compétence `kitrys:repartir-entre-ias`.',
    `Identifiant de séance : ${safeSid(sid)}. Commande : node "${root}/scripts/kitrys-ia.mjs" confier <dossier> <plan.md> --niveau … --genre … --sid ${safeSid(sid)}`,
    'Si la personne a choisi un modèle pour la tâche (« [Kitrys] Fais cette tâche avec… »), ce choix l’emporte sur la répartition.',
  ].join('\n');
}

// ── Lancer Codex ─────────────────────────────────────────────────────────

const tilde = (p) => (process.platform !== 'win32' && p.startsWith(homedir() + '/') ? `~/${p.slice(homedir().length + 1)}` : p);
const toml = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Le nom d'une variable qui pourrait porter un secret, ou qui est à nous. */
export const isSecretEnv = (k, v = '') => /^KITRYS_/i.test(k) || /TOKEN|SECRET|PASS|KEY|CREDENTIAL|AUTH|COOKIE|DSN/i.test(k) || /:\/\/[^/\s@]*:[^/\s@]+@/.test(String(v));
export function cleanEnv(env = process.env) { const o = {}; for (const [k, v] of Object.entries(env)) if (!isSecretEnv(k, v) && v !== undefined) o[k] = v; return o; }

const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryGit = (cwd, args) => { try { return git(cwd, args); } catch { return ''; } };

/** Fichiers et dossiers que Codex ne peut pas lire. */
export function denyList(dossier, compte = codexDefaut()) {
  const h = homedir();
  const roots = new Set([dossier]);
  const common = tryGit(dossier, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (common && /[\\/]\.git$/.test(common)) roots.add(resolve(common, '..'));
  const list = [];
  for (const r of roots) list.push(`${r}/**/.env`, `${r}/**/.env.*`);
  for (const p of ['.ssh', '.claude', '.kitrys', '.aws', '.config', '.npmrc', '.netrc']) list.push(join(h, p));
  // Lot 9 : les dossiers de tous les comptes. Celui qui travaille reste ouvert à Codex (ses outils y sont), sauf sa connexion.
  const own = codexHome(compte);
  for (const c of comptes()) {
    if (c.ai === 'claude') list.push(c.dir, c.json);
    else if (c.dir !== own) list.push(c.dir);
  }
  list.push(join(own, 'auth.json'), join(h, '.codex', 'auth.json'));
  if (process.env.CLAUDE_CONFIG_DIR) list.push(claudeCompte().dir);
  return [...new Set(list)];
}
export function codexArgs({ dossier, rapport, acces, modele, effort, deny }) {
  const fs = `{glob_scan_max_depth=5, ${deny.map((p) => `${toml(tilde(p))}="deny"`).join(', ')}}`;
  return ['--ignore-user-config', '--json', '-o', rapport, '-c', 'approval_policy=never', '-c', 'default_permissions=kitrys',
    '-c', `permissions.kitrys.filesystem=${fs}`, '-c', `permissions.kitrys.extends=${toml(acces)}`,
    ...(modele ? ['-m', modele] : []), ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : [])];
}
function codexTimeout() { return Number(process.env.KITRYS_IA_TIMEOUT_MS) || 45 * 60 * 1000; }
/** Lance `codex <args>` (sans shell), le texte sur son entrée ; sortie et erreurs dans des fichiers. Rend `{ code, out, err }`. */
function runCodex(bin, args, stdin, cwd, base, compte) {
  mkdirSync(iaDir(), { recursive: true, mode: 0o700 });
  const outFd = openSync(`${base}.jsonl`, 'w', 0o600); const errFd = openSync(`${base}.err`, 'w', 0o600);
  return new Promise((done) => {
    let code = null; let timer;
    const fin = (c) => { clearTimeout(timer); try { closeSync(outFd); closeSync(errFd); } catch { /* déjà fermés */ } done({ code: c, out: safeRead(`${base}.jsonl`), err: safeRead(`${base}.err`) }); };
    let child;
    const run = launcher(bin);
    if (!run) { fin(127); return; }
    try { child = spawn(run.cmd, [...run.pre, ...args], { cwd, env: { ...cleanEnv(), CODEX_HOME: codexHome(compte) }, stdio: ['pipe', outFd, errFd], windowsHide: true }); } catch { fin(127); return; }
    timer = setTimeout(() => { try { child.kill(); } catch { /* fini */ } }, codexTimeout());
    child.on('error', () => fin(127));
    child.on('close', (c) => { code = c; fin(code ?? 1); });
    child.stdin.on('error', () => { /* Codex a fermé son entrée */ });
    child.stdin.end(stdin);
  });
}
const safeRead = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const hasWork = (jsonl) => /"type":\s*"(command_execution|file_change|mcp_tool_call)"/.test(jsonl);
const isExhausted = (jsonl, err) => /usage.?limit|rate.?limit.?reached|limit_reached/i.test(jsonl.split('\n').filter((l) => /"type":\s*"(error|turn\.failed)"/.test(l)).join('\n') + '\n' + err);
const threadOf = (jsonl) => /"thread_id":\s*"([^"]+)"/.exec(jsonl)?.[1] || '';
function tokensFrom(jsonl) {
  let n = 0;
  for (const l of jsonl.split('\n')) if (/"type":\s*"turn\.completed"/.test(l)) { try { const u = JSON.parse(l).usage || {}; n += (u.input_tokens | 0) + (u.output_tokens | 0); } catch { /* ligne coupée */ } }
  return n;
}
function pruneLogs() {
  try { for (const f of readdirSync(iaDir())) { const p = join(iaDir(), f); if (nowMs() - statSync(p).mtimeMs > REGISTRY_MAX_AGE_MS) rmSync(p, { force: true }); } } catch { /* rien à nettoyer */ }
}
const seancesFile = () => join(iaDir(), 'seances.json');
const seanceKey = (dossier, lecture) => `${createHash('sha1').update(dossier).digest('hex').slice(0, 16)}${lecture ? '.l' : ''}`;
const quotaText = (q) => (q.exhaustedUntil ? `ÉPUISÉ jusqu’à ${new Date(q.exhaustedUntil).toLocaleString('fr-FR')}` : q.used5h === undefined && q.usedWeek === undefined ? 'inconnu (pas encore utilisé)' : `5 h ${q.used5h ?? '?'} %, semaine ${q.usedWeek ?? '?'} %`);

// ── 6. Les commandes ─────────────────────────────────────────────────────

function parseArgs(argv) {
  const pos = []; const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opt[k] = argv[++i]; else opt[k] = true; } else pos.push(a);
  }
  return { pos, opt };
}

async function currentTeam(dossier) {
  const repo = repoIdentity(dossier);
  await refreshRepo(readToken(), repo, dossier).catch(() => null);
  const compte = codexCompte(repo.hash);
  const live = await syncTeam(readToken(), repo.hash, { timeoutMs: 3000, compte }).catch(() => null);
  return { team: live || savedTeam() || DEFAULT_TEAM, repo, compte, live: !!live };
}

export async function cmdEtat(cwd = process.cwd()) {
  const { team, compte } = await currentTeam(cwd); const detected = detect(compte); const q = quotasNow(detected, compte); const done = doneOf();
  return { text: [
    `Équipe d’IA : ${team.on ? 'allumée' : 'éteinte'} · méthode ${team.method} · Claude ${team.shares.claude} % / Codex ${team.shares.codex} % · relecture ${team.review === 'always' ? 'toujours' : 'si sensible'}.`,
    `IA détectées : ${detected.map((d) => `${d.id} ${d.ready ? 'prêt' : 'absent'}`).join(', ')}.`,
    `Compte ChatGPT : ${!compte ? `${ABSENT}, rien ne lui est confié` : compte.label || (compte.isDefault ? 'par défaut' : 'sans nom')}.`,
    `Forfait Codex : ${quotaText(q.codex)}. Forfait Claude : 5 h ${q.claude.used5h ?? '?'} %, semaine ${q.claude.usedWeek ?? '?'} %.`,
    `Points confiés sur 7 jours : Claude ${done.claude}, Codex ${done.codex}.`,
  ].join('\n'), code: 0 };
}

export async function cmdChoisir({ niveau = 'normal', genre = 'code' }, cwd = process.cwd()) {
  if (!LEVELS.includes(niveau) || !GENRES.includes(genre)) return { text: 'Niveau : simple, normal ou difficile. Genre : code, tests, recherche ou revue.', code: 2 };
  const { team, compte } = await currentTeam(cwd);
  const c = choose({ team, done: doneOf(), quotas: quotasNow(detect(compte), compte), running: { claude: 0, codex: runningCodex() }, niveau, genre, models: compte ? codexModels(compte) : [] });
  if (!compte && team.on) c.raison = `${ABSENT} : Claude fait le lot.`;
  return { text: `${c.ai === 'codex' ? 'Codex' : 'Claude'} · ${c.raison}${c.modele ? ` · modèle ${c.modele}` : ''}${c.effort ? ` · effort ${c.effort}` : ''}`, code: 0, choice: c };
}

export async function cmdFait({ ia, niveau = 'normal', lot }) {
  if (ia !== 'claude' || !LEVELS.includes(niveau)) return { text: 'Usage : fait --ia claude --niveau simple|normal|difficile', code: 2 };
  await addRegistry({ ai: 'claude', niveau, lot: lot || '', etat: 'fait' });
  return { text: `Noté : un lot ${niveau} fait par Claude (${POINTS[niveau]} point${POINTS[niveau] > 1 ? 's' : ''}).`, code: 0 };
}

/** Un lot à Codex (ou à Claude selon le choix). `suite` : reprend la dernière séance de ce dossier avec des corrections. */
export async function cmdConfier({ dossier, plan, lot = '', niveau = 'normal', genre = 'code', tache = '', sid = '', suite = '' }) {
  const out = [];
  const say = (s) => out.push(s);
  if (!LEVELS.includes(niveau) || !GENRES.includes(genre)) return { text: 'Niveau : simple, normal ou difficile. Genre : code, tests, recherche ou revue.', code: 2 };
  if (!dossier || !existsSync(dossier) || !statSync(dossier).isDirectory()) return { text: 'Dossier de travail introuvable.', code: 2 };
  const dir = resolve(dossier);
  if (!suite && (!plan || !isReadable(plan))) return { text: 'Plan illisible : indiquez le chemin du fichier plan.', code: 2 };
  const planText = suite ? '' : readFileSync(resolve(plan), 'utf8');
  const lecture = genre === 'recherche' || genre === 'revue';
  const { team, repo, compte } = await currentTeam(dir);
  if (suite && !team.on) return { text: 'Refus : la personne a éteint l’équipe d’IA dans Kitrys. Claude finit ce travail lui-même.', code: 2 };
  if (suite && !compte) return { text: `Refus : ${ABSENT}. Claude finit ce travail lui-même.`, code: 2 };
  const detected = detect(compte); const quotas = quotasNow(detected, compte);
  const models = compte ? codexModels(compte) : [];
  const pick = suite ? { ai: 'codex', raison: 'Reprise de la séance Codex du dossier.', ...codexSetting(niveau, genre, team.method, models) } : choose({ team, done: doneOf(), quotas, running: { claude: 0, codex: runningCodex() }, niveau, genre, models });
  if (!compte && team.on) pick.raison = `${ABSENT} : Claude fait le lot.`;
  if (pick.ai === 'claude') {
    await addRegistry({ ai: 'claude', niveau, lot, etat: 'a-faire' });
    return { text: `À faire par Claude : sous-agent \`model: ${pick.modele}\`.\nRaison : ${pick.raison}`, code: 0 };
  }
  // Codex : les refus d'abord, avant tout lancement.
  const bin = findCodex();
  if (!bin) return { text: 'Refus : Codex est introuvable sur cet ordinateur.', code: 2 };
  let top = dir;
  if (!lecture) {
    top = tryGit(dir, ['rev-parse', '--show-toplevel']);
    if (!top) return { text: 'Refus : ce dossier n’est pas un dépôt git.', code: 2 };
    if (!statSync(join(top, '.git')).isFile()) return { text: `Refus : ${top} est le dépôt principal. Créez un dossier de travail dédié (git worktree add).`, code: 2 };
    if (['main', 'master'].includes(tryGit(top, ['branch', '--show-current']))) return { text: 'Refus : le dossier est sur la branche main ou master.', code: 2 };
    if (!suite && tryGit(top, ['status', '--porcelain'])) return { text: 'Refus : le dossier contient des modifications non commitées.', code: 2 };
    if (!takeLock(top)) return { text: 'Refus : Codex travaille déjà dans ce dossier.', code: 2 };
  }
  const work = lecture ? dir : top;
  pruneLogs();
  const base = join(iaDir(), `${new Date(nowMs()).toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${process.pid}-${randomBytes(2).toString('hex')}`);
  const deny = denyList(work, compte);
  // Une séance Codex ne se reprend que dans le compte où elle a commencé.
  const seances = readJson(seancesFile(), {}); const key = `${seanceKey(work, lecture)}${compte.isDefault ? '' : `.${accountId(compte).slice(0, 12)}`}`;
  const eventId = `codex-${randomBytes(5).toString('hex')}`;
  let model = pick.modele || 'codex'; let tokens = 0;
  const sidOk = safeSid(sid);
  let st = null;
  // Seulement l'identité de la séance : un lot dure longtemps, une copie de l'état prise au départ écraserait ce que Claude a fait entre-temps.
  const emit = async (kind, data) => { if (!st) return; try { await enqueue({ sid: st.sid, repo: st.repo }, [[kind, data]]); await flush({ retryDelays: [] }); } catch (e) { log(`équipe d'IA, événement : ${e?.message}`); } };
  try {
    if (sidOk) { try { st = await ensureSession({ session_id: sidOk, cwd: work }); } catch { st = null; } }
    if (st) await emit('subagent_start', { id: eventId, type: 'ia-codex', description: cutForLevel(lot || (planText.split(/\r?\n/).find((l) => l.trim()) || 'Lot confié à Codex'), levelOf(st), 200) });
    const token = readToken();
    if (tache && token && hasFeature(repo.hash, 'team')) await api('POST', `tasks/${encodeURIComponent(String(tache).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100))}`, token, { repo: repo.hash, etat: 'en_cours', par: { ia: 'codex', ...(pick.modele ? { modele: pick.modele } : {}) } }, 8000).catch(() => null);

    let lvl = niveau; let setting = pick; let report = ''; let jsonl = ''; let code = 0; let rapportFile = `${base}.rapport.md`;
    for (let essai = 0; essai < 2; essai++) {
      setting = suite ? setting : { ...pick, ...codexSetting(lvl, genre, team.method, models) };
      model = setting.modele || 'codex';
      const args = ['exec', ...(suite ? ['resume'] : []), ...codexArgs({ dossier: work, rapport: rapportFile, acces: lecture ? ':read-only' : ':workspace', modele: setting.modele, effort: setting.effort, deny })];
      let stdin;
      if (suite) { const id = seances[key]; if (!id) return { text: 'Aucune séance Codex à reprendre dans ce dossier.', code: 2 }; args.push(id, '-'); stdin = String(suite); }
      else {
        args.push('-');
        stdin = [CONSIGNES, lecture ? '\nMODE LECTURE : ne modifie aucun fichier, réponds seulement par ton rapport.' : '', lot ? `\nFAIS UNIQUEMENT CE LOT : ${lot}. Le reste du plan sert de contexte.` : '', '\n# PLAN\n', planText].join('\n');
      }
      const r = await runCodex(bin, args, stdin, work, base, compte);
      jsonl = r.out; code = r.code; tokens += tokensFrom(jsonl);
      report = safeRead(rapportFile);
      if (code || !report.trim()) {
        say(`ÉCHEC de Codex (code ${code}). Journal : ${base}.jsonl`);
        const errs = jsonl.split('\n').filter((l) => /"type":\s*"(error|turn\.failed)"/.test(l)).slice(-3).map((l) => l.slice(0, 500)); if (errs.length) say(errs.join('\n'));
        const tail = r.err.trim().split('\n').slice(-5).join('\n').slice(0, 500); if (tail) say(filterSecrets(tail));
        if (isExhausted(jsonl, r.err)) {
          markExhausted(compte); say('FORFAIT CODEX ÉPUISÉ : relire ce qui est déjà dans le dossier et continuer avec un sous-agent Sonnet.');
          if (!lecture) say(tryGit(work, ['status', '--short']).split('\n').slice(0, 40).join('\n'));
          await addRegistry({ ai: 'codex', niveau, lot, etat: 'echec' });
          return { text: out.join('\n'), code: 4 };
        }
        await addRegistry({ ai: 'codex', niveau, lot, etat: 'echec' });
        return { text: `${out.join('\n')}\nForfait Codex : ${quotaText(codexQuota(compte))}`, code: 1 };
      }
      const id = threadOf(jsonl); if (id && !suite) { seances[key] = id; mkdirSync(iaDir(), { recursive: true, mode: 0o700 }); writeJson(seancesFile(), seances); }
      // Un rapport sans aucune commande lancée est inventé : on remonte d'un niveau, une seule fois.
      if (!suite && !hasWork(jsonl) && essai === 0 && lvl !== 'difficile') { say(`Réponse sans aucune vérification : écartée, relance au niveau supérieur.`); lvl = lvl === 'simple' ? 'normal' : 'difficile'; rapportFile = `${base}.2.rapport.md`; continue; }
      if (!suite && !hasWork(jsonl)) say('ATTENTION : Codex n’a lancé aucune commande. Ne pas croire ce rapport sans le vérifier.');
      break;
    }
    await addRegistry({ ai: 'codex', niveau, lot, etat: 'fait' });
    say(`== Rapport de Codex (${model}${setting.effort ? `, ${setting.effort}` : ''})\n${report.slice(0, MAX_REPORT)}`);
    // Vérification par une séance neuve, en lecture seule ; l'auteur corrige une fois.
    const changed = lecture ? '' : tryGit(work, ['status', '--porcelain']);
    const sensitive = SENSITIVE.test(`${planText}\n${suite}\n${changed}`);
    const must = !lecture && changed && (team.review === 'always' || niveau === 'difficile' || sensitive);
    if (lecture) { /* rien à vérifier */ } else if (!changed) say('\n== Aucun fichier modifié.');
    else if (!must) say('\n== NON VÉRIFIÉ : relecture non demandée pour ce lot (réglage « si sensible »). Relire ce code.');
    else await verifier();
    async function verifier() {
      const v = codexSetting(niveau, genre, team.method, models, true);
      const vf = `${base}.verif.rapport.md`;
      const args = ['exec', ...codexArgs({ dossier: work, rapport: vf, acces: ':read-only', modele: v.modele, effort: v.effort, deny })];
      const stdin = [VERIFICATION, lot ? `\nSEUL CE LOT ÉTAIT À FAIRE : ${lot}` : '', '\n# PLAN\n', planText, suite ? `\n# CORRECTION DEMANDÉE ENSUITE\n${suite}` : '', '\n# RAPPORT DU DÉVELOPPEUR, À CONTRÔLER\n', report].join('\n');
      const r = await runCodex(bin, [...args, '-'], stdin, work, `${base}.verif`, compte);
      const vr = safeRead(vf);
      if (r.code || !vr.trim()) { if (isExhausted(r.out, r.err)) markExhausted(compte); say('\n== NON VÉRIFIÉ : la vérification a échoué. Relire ce code.'); return; }
      tokens += tokensFrom(r.out);
      say(`\n== Vérification (${v.modele || 'codex'}, ${v.effort})\n${vr.slice(0, 2500)}`);
      if (!hasWork(r.out)) { say('\nATTENTION : vérification faite sans aucune commande, elle ne vaut rien. Relire ce code.'); return; }
      const head = vr.split('\n').slice(0, 3).join('\n');
      if (head.includes('VERDICT : CONFORME')) return;
      if (!head.includes('VERDICT : À CORRIGER')) { say('\nATTENTION : verdict illisible. Relire ce code.'); return; }
      const id = seances[key] || threadOf(jsonl);
      if (!id) { say('\n== CORRECTION NON FAITE : séance Codex introuvable. Les défauts ci-dessus restent à corriger.'); return; }
      const cf = `${base}.corr.rapport.md`;
      const cargs = ['exec', 'resume', ...codexArgs({ dossier: work, rapport: cf, acces: ':workspace', modele: setting.modele, effort: setting.effort, deny }), id, '-'];
      const cin = `Un vérificateur a relu ton travail. Corrige les défauts réels, avec un test pour chaque bug, puis relance les tests ciblés.\nSi un défaut n'en est pas un, montre-le par une commande au lieu de changer le code. Rapport de 10 lignes au plus.\n\n${vr}`;
      const c = await runCodex(bin, cargs, cin, work, `${base}.corr`, compte);
      const cr = safeRead(cf); tokens += tokensFrom(c.out);
      if (c.code || !cr.trim()) { if (isExhausted(c.out, c.err)) markExhausted(compte); say('\n== CORRECTION NON FAITE : les défauts ci-dessus restent à corriger.'); return; }
      say(`\n== Correction, pas revérifiée : contrôler les défauts ci-dessus\n${cr.slice(0, 2000)}`);
    }
    if (!lecture) { say(`\n== Fichiers touchés\n${tryGit(work, ['status', '--short']).split('\n').slice(0, 40).join('\n')}`); }
    say(`Forfait Codex : ${quotaText(codexQuota(compte))}`);
    return { text: out.join('\n'), code: 0 };
  } finally {
    // Le travail confié remonte toujours, même en cas d'échec.
    await emit('subagent_stop', { id: eventId, type: 'ia-codex', model: String(model).slice(0, 60), ...(tokens > 0 ? { tokens } : {}) });
    if (!lecture) dropLock(top);
  }
}
const isReadable = (f) => { try { accessSync(resolve(f), constants.R_OK); return statSync(resolve(f)).isFile(); } catch { return false; } };

export async function main(argv) {
  const [cmd, ...rest] = argv; const { pos, opt } = parseArgs(rest);
  let r;
  try {
    if (cmd === 'etat') r = await cmdEtat();
    else if (cmd === 'choisir') r = await cmdChoisir({ niveau: opt.niveau, genre: opt.genre });
    else if (cmd === 'fait') r = await cmdFait({ ia: opt.ia, niveau: opt.niveau, lot: typeof opt.lot === 'string' ? opt.lot : '' });
    else if (cmd === 'confier') r = await cmdConfier({ dossier: pos[0], plan: pos[1], lot: typeof opt.lot === 'string' ? opt.lot : '', niveau: opt.niveau || 'normal', genre: opt.genre || 'code', tache: typeof opt.tache === 'string' ? opt.tache : '', sid: typeof opt.sid === 'string' ? opt.sid : '' });
    else if (cmd === 'suite') r = await cmdConfier({ dossier: pos[0], suite: pos[1] || '', niveau: opt.niveau || 'normal', genre: opt.genre || 'code', lot: typeof opt.lot === 'string' ? opt.lot : '', sid: typeof opt.sid === 'string' ? opt.sid : '' });
    else r = { text: 'Commandes : etat · choisir --niveau N --genre G · confier <dossier> <plan.md> [--lot T] [--niveau N] [--genre G] [--tache ID] [--sid SID] · suite <dossier> "corrections" · fait --ia claude --niveau N', code: 2 };
  } catch (e) { log(`kitrys-ia ${cmd} : ${e?.stack || e}`); r = { text: 'Une erreur est survenue dans l’équipe d’IA (voir ~/.kitrys/journal.log).', code: 1 }; }
  console.log(r.text);
  return r.code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c || 0), () => process.exit(1));
}
