#!/usr/bin/env node
// Kitrys, lot 9 : plusieurs comptes et plusieurs ordinateurs. Node 18+, aucune dépendance, macOS / Linux / Windows.
// AUCUN identifiant de connexion n'est lu, copié ni envoyé : de `.claude.json` on ne garde que l'empreinte de `oauthAccount.accountUuid`,
// d'`auth.json` de Codex on teste seulement qu'il existe. Rien ne change de compte tout seul : la personne choisit.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const kitrys = () => process.env.KITRYS_HOME || join(homedir(), '.kitrys');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return fallback; } };
function writeJson(f, v) { mkdirSync(join(f, '..'), { recursive: true, mode: 0o700 }); const tmp = `${f}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(v), { mode: 0o600 }); renameSync(tmp, f); }
const nowMs = () => Number(process.env.KITRYS_NOW_MS) || Date.now();

// ── L'ordinateur ─────────────────────────────────────────────────────────

export const deviceName = () => { try { return hostname().replace(/[^\p{L}\p{N} ._()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'ordinateur'; } catch { return 'ordinateur'; } };

/** `{ id, name }`. L'identifiant est aléatoire, créé une seule fois dans `~/.kitrys/ordinateur.json` (droits 600). */
export function machine() {
  const f = join(kitrys(), 'ordinateur.json');
  const valid = () => { const id = readJson(f, null)?.id; return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(id)) ? id : ''; };
  let id = valid();
  if (!id) {
    id = randomUUID();
    mkdirSync(kitrys(), { recursive: true, mode: 0o700 });
    try { writeFileSync(f, JSON.stringify({ id }), { flag: 'wx', mode: 0o600 }); } catch { const other = valid(); if (other) id = other; else writeJson(f, { id }); } // deux hooks en même temps : le premier gagne
  }
  return { id, name: deviceName() };
}

// ── Les comptes : un dossier chacun ──────────────────────────────────────

export const AIS = ['claude', 'codex'];
const defaultDir = (ai) => (ai === 'codex' ? resolve(process.env.CODEX_HOME || join(homedir(), '.codex')) : resolve(homedir(), '.claude'));
const listFile = () => join(kitrys(), 'comptes.json');
const readList = () => (Array.isArray(readJson(listFile(), null)?.comptes) ? readJson(listFile(), null).comptes : []).filter((c) => AIS.includes(c?.ai) && typeof c.dir === 'string' && c.dir);
export const cleanLabel = (s) => String(s ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

/** Le compte d'un dossier. `json` (Claude) : le `.claude.json` de ce dossier ; par défaut il est à côté, dans le dossier personnel. */
function compteOf(ai, dir, label = '', isDefault = false) {
  const d = resolve(dir);
  return { ai, dir: d, label, isDefault, ...(ai === 'claude' ? { json: isDefault ? join(homedir(), '.claude.json') : join(d, '.claude.json') } : {}) };
}
/** Tous les comptes connus sur cet ordinateur : celui par défaut de chaque IA, puis ceux de `comptes.json`. */
export function comptes(ai) {
  const out = [];
  for (const a of ai ? [ai] : AIS) {
    const def = compteOf(a, defaultDir(a), '', true);
    out.push(def);
    for (const c of readList()) if (c.ai === a) {
      const x = compteOf(a, c.dir, cleanLabel(c.label));
      if (x.dir === def.dir) def.label ||= x.label; else if (!out.some((o) => o.ai === a && o.dir === x.dir)) out.push(x);
    }
  }
  return out;
}
/** Le compte Claude de CETTE séance : `CLAUDE_CONFIG_DIR` s'il est posé (son `.claude.json` est alors dans ce dossier). */
export function claudeCompte() {
  const env = process.env.CLAUDE_CONFIG_DIR;
  if (!env) return compteOf('claude', defaultDir('claude'), '', true);
  const c = compteOf('claude', env);
  return { ...c, label: comptes('claude').find((x) => !x.isDefault && x.dir === c.dir)?.label || '' };
}
export const codexDefaut = () => comptes('codex')[0];

/** Empreinte du compte : Claude, celle de son identifiant de compte (la même sur tous les ordinateurs) ; sinon celle de l'ordinateur et du dossier. */
export function accountId(c) {
  if (c.ai === 'claude') {
    const uuid = readJson(c.json, null)?.oauthAccount?.accountUuid; // rien d'autre n'est gardé de ce fichier
    if (typeof uuid === 'string' && uuid) return sha256(uuid);
  }
  return sha256(machine().id + c.dir);
}
/** `origin` des envois : l'ordinateur et le compte, sans nom de compte ni adresse. */
export const originOf = (c) => ({ machine: machine(), account: { id: accountId(c), ai: c.ai } });
/** Connecté ? (on ne teste que l'existence : aucun identifiant n'est ouvert). */
export const connected = (c) => (c.ai === 'codex' ? existsSync(join(c.dir, 'auth.json')) : !!readJson(c.json, null)?.oauthAccount?.accountUuid);

/** Note un dossier de compte dans `comptes.json` (aucun secret : l'IA, le dossier, le nom choisi). */
export function noteCompte(ai, dir, label = '') {
  const d = resolve(dir);
  const list = readList();
  if (list.some((c) => c.ai === ai && resolve(c.dir) === d)) return;
  writeJson(listFile(), { comptes: [...list, { ai, dir: d, label: cleanLabel(label) }].slice(0, 20) });
}

// ── Forfait Claude, un fichier par compte ────────────────────────────────

const forfaitFile = (id) => join(kitrys(), 'forfait', `${id}.json`);
/** L'ancien `~/.kitrys/forfait.json` (un seul pour tout) revient au compte par défaut ; il n'est retiré qu'une fois recopié. */
export function migrateForfait() {
  const old = join(kitrys(), 'forfait.json');
  const o = readJson(old, null);
  if (!o) return;
  const f = forfaitFile(accountId(comptes('claude')[0]));
  if (!((readJson(f, null)?.at || 0) > (o.at || 0))) writeJson(f, o);
  rmSync(old, { force: true });
}
export function loadForfait(id) {
  try { migrateForfait(); } catch { /* l'ancien fichier reste, on réessaiera */ }
  return readJson(forfaitFile(id || accountId(claudeCompte())), null);
}
export function saveForfait(v) {
  try { migrateForfait(); } catch { /* sans effet */ }
  writeJson(forfaitFile(accountId(claudeCompte())), v);
}
const fresh = (f, k) => (f && Number.isFinite(f[k]) && nowMs() - (f.at || 0) < 15 * 60 * 1000 ? f[k] : null);

// ── La commande /kitrys:comptes ──────────────────────────────────────────

const tilde = (p) => (process.platform !== 'win32' && p.startsWith(`${homedir()}/`) ? `~/${p.slice(homedir().length + 1)}` : p);
/** La commande OFFICIELLE de connexion à lancer par la personne, dans un terminal, pour le dossier de ce compte. */
export function loginCommand(c, platform = process.platform) {
  const [name, cmd] = c.ai === 'codex' ? ['CODEX_HOME', 'codex login'] : ['CLAUDE_CONFIG_DIR', 'claude'];
  return platform === 'win32' ? `$env:${name}='${c.dir.replace(/'/g, "''")}'; ${cmd}` : `${name}='${c.dir.replace(/'/g, "'\\''")}' ${cmd}`;
}

export function cmdComptes() {
  const lines = [`Ordinateur : ${machine().name}`];
  for (const c of comptes()) {
    const who = `${c.ai === 'codex' ? 'ChatGPT (Codex)' : 'Claude'} « ${c.label || (c.isDefault ? 'par défaut' : 'sans nom')} »`;
    const f = c.ai === 'claude' ? loadForfait(accountId(c)) : null;
    const [h, w] = [fresh(f, 'pct'), fresh(f, 'weekPct')];
    const quota = h === null && w === null ? '' : ` · forfait : 5 h ${h ?? '?'} %, semaine ${w ?? '?'} %`;
    lines.push(`- ${who} · ${tilde(c.dir)} · ${connected(c) ? 'connecté' : `pas connecté (à lancer : ${loginCommand(c)})`}${quota}`);
  }
  lines.push('Ajouter un compte : ajouter-compte claude|codex <nom>. Kitrys ne change jamais de compte tout seul.');
  return { text: lines.join('\n'), code: 0 };
}

export function cmdAjouter(ai, nom) {
  const label = cleanLabel(nom);
  const slug = label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!AIS.includes(ai) || !slug) return { text: 'Usage : ajouter-compte claude|codex <nom> (exemple : ajouter-compte codex Perso).', code: 2 };
  // Hors de `~/.kitrys` : Codex doit pouvoir travailler dans son propre dossier, et `~/.kitrys` lui est interdit.
  const dir = join(process.env.KITRYS_ACCOUNTS_DIR || join(homedir(), '.kitrys-comptes'), `${ai}-${slug}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  noteCompte(ai, dir, label);
  const c = comptes(ai).find((x) => x.dir === resolve(dir));
  const steps = ai === 'codex'
    ? ['1. Ouvrez un terminal.', `2. Lancez : ${loginCommand(c)}`, '3. Connectez-vous avec le bon compte ChatGPT dans la page qui s’ouvre.']
    : ['1. Ouvrez un terminal.', `2. Lancez : ${loginCommand(c)}`, '3. Tapez /login avec le bon compte Claude, puis installez le plugin Kitrys dans ce compte (/plugin) et tapez /kitrys:connecter si besoin.',
      'Ce compte s’utilise au terminal : il n’est pas sûr que l’application de bureau Claude suive ce dossier.'];
  return { text: [`Compte « ${label} » préparé dans ${tilde(c.dir)}. Kitrys ne se connecte jamais à votre place :`, ...steps].join('\n'), code: 0 };
}

export function main(argv) {
  let r;
  try {
    if (argv[0] === 'ajouter-compte') r = cmdAjouter(argv[1], argv.slice(2).join(' '));
    else r = cmdComptes();
  } catch { r = { text: 'Impossible de lire ou d’écrire les comptes sur cet ordinateur.', code: 0 }; }
  console.log(r.text);
  return r.code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
