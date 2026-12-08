#!/usr/bin/env node
// Kitrys : petit serveur MCP (stdio, JSON-RPC 2.0 ligne par ligne, aucune dépendance) livré par le plugin.
// Il expose un seul outil, `kitrys_planifier`, qui enregistre le plan de Claude sur une tâche du backlog (même appel que la commande `planifier`).
// Un outil MCP passe là où une commande Bash écrite en heredoc est refusée par le classificateur du mode automatique de Claude Code.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { cmdPlan } from './kitrys-hook.mjs';

export const TOOL = {
  name: 'kitrys_planifier',
  description: 'Enregistre dans Kitrys le plan d’une tâche du backlog (2 à 12 sous-tâches estimées, dates, notes). La personne le valide ensuite dans Kitrys. À appeler quand un message de Kitrys demande un plan ; ne modifie pas le code.',
  inputSchema: {
    type: 'object',
    properties: {
      sid: { type: 'string', description: 'Identifiant de la séance, donné dans le message de Kitrys.' },
      taskId: { type: 'string', description: 'Identifiant de la tâche du backlog, donné dans le message de Kitrys.' },
      subtasks: { type: 'array', minItems: 2, maxItems: 12, items: { type: 'object', properties: { title: { type: 'string' }, minutes: { type: 'integer', minimum: 1, maximum: 2400 }, size: { type: 'string', enum: ['S', 'M', 'L'] } }, required: ['title', 'minutes'] } },
      startOn: { type: 'string', description: 'Date de début, AAAA-MM-JJ.' },
      due: { type: 'string', description: 'Date de fin, AAAA-MM-JJ.' },
      notes: { type: 'string', description: 'Remarques sur le plan.' },
    },
    required: ['taskId', 'subtasks'],
  },
};

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Traite un message JSON-RPC ; rend la réponse, ou `null` pour une notification. */
export async function handle(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return fail(null, -32600, 'Requête invalide');
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null; // notification (initialized, cancelled…) : pas de réponse
  switch (method) {
    case 'initialize':
      return ok(id, { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'kitrys-seances', version: '0.3.0' } });
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: [TOOL] });
    case 'tools/call': {
      if (params?.name !== TOOL.name) return fail(id, -32602, `Outil inconnu : ${String(params?.name).slice(0, 60)}`);
      const { sid, ...plan } = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      const text = await cmdPlan(typeof sid === 'string' ? sid : '', JSON.stringify(plan));
      return ok(id, { content: [{ type: 'text', text }], isError: !/^Plan enregistré/.test(text) });
    }
    default: return fail(id, -32601, `Méthode inconnue : ${String(method).slice(0, 60)}`);
  }
}

export function serve(input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input });
  let chain = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    chain = chain.then(async () => {
      let res;
      try { res = await handle(JSON.parse(line)); } catch (e) { res = e instanceof SyntaxError ? fail(null, -32700, 'JSON invalide') : fail(null, -32603, 'Erreur interne'); }
      if (res) output.write(`${JSON.stringify(res)}\n`);
    });
  });
  return new Promise((done) => rl.on('close', () => chain.then(done)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve().then(() => process.exit(0));
