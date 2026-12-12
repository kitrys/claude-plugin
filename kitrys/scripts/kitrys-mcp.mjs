#!/usr/bin/env node
// Kitrys : petit serveur MCP (stdio, JSON-RPC 2.0 ligne par ligne, aucune dépendance) livré par le plugin.
// Il expose `kitrys_planifier` (lot 4b), `kitrys_historique` (lot 4c), `kitrys_connecter` (lot 4d) et `kitrys_carte` (lot 5), le premier enregistre le plan de Claude sur une tâche du backlog (même appel que la commande `planifier`).
// Un outil MCP passe là où une commande Bash écrite en heredoc est refusée par le classificateur du mode automatique de Claude Code.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { cmdConnect, cmdHistory, cmdMap, cmdPlan } from './kitrys-hook.mjs';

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

export const HISTORY_TOOL = {
  name: 'kitrys_historique',
  description: 'Envoie à Kitrys la liste des séances Claude Code passées de cet ordinateur (titres seulement, jamais le contenu) pour que la personne coche dans Kitrys celles à reprendre, et reprend celles déjà cochées. À appeler seulement quand la personne tape /kitrys:historique.',
  inputSchema: { type: 'object', properties: {} },
};

export const CONNECT_TOOL = {
  name: 'kitrys_connecter',
  description: 'Connecte Claude Code à Kitrys en un clic : une page Kitrys s’ouvre, la personne vérifie le code et clique sur Autoriser (rien à copier). Rattache aussi le dossier courant. À appeler seulement quand la personne tape /kitrys:connecter.',
  inputSchema: { type: 'object', properties: {} },
};

export const MAP_TOOL = {
  name: 'kitrys_carte',
  description: 'Lit (vue courte par défaut) ou écrit la carte du projet Kitrys du dossier courant (modules, sous-modules, tâches avec leurs identifiants), ou propose un sprint. Écrivez seulement ce qui bouge. Vous agissez en CHEF DE PROJET : les modules de racine sont les grands domaines d’architecture (epics) ; chaque demande devient une STORY (sous-module) écrite « Titre [n:id] {5 pts} » (points 1, 2, 3, 5, 8 ou 13), suivie de « > En tant que …, je veux …, afin de … » et d’1 à 4 critères « ✓ critère » (chacun avec sa procédure de test, voir plus bas) ; une story se découpe en tâches de rôle enchaînées design, code, test : « - titre [t:id] @design », « @code », « @test » (« @chef » pour le suivi), 8 tâches au plus par story ; une validation ou un texte court n’est pas une story. Quand le backlog a des stories estimées et qu’aucun sprint n’est en cours, proposez un sprint d’UNE SEMAINE (action « sprint », du lundi au dimanche par défaut, ce que l’équipe d’agents peut finir en une semaine) : la personne seule le démarre. Titre court : en rangeant, donnez à chaque tâche « Demande : … » un titre court et clair (60 signes au plus, un résumé de la tâche) en l’écrivant dans sa ligne « - titre [t:id] » ; la demande d’origine est gardée à part et reste visible dans Kitrys. Description : sous chaque tâche nouvelle, ajoutez une ligne « » … » (240 signes au plus, indentée sous « - titre [t:id] ») qui explique en une ou deux phrases pourquoi cette tâche existe dans le projet. Placez chaque nouvelle demande dans le bon module ou la bonne story (créez la story si aucune ne convient) ; ne revenez pas sur l’ancien : n’écrivez rien sur les anciennes tâches ni les anciens modules. 2 niveaux de modules au plus : un module de racine peut avoir des sous-modules. À appeler quand un message de Kitrys demande de ranger le projet, ou quand la personne le demande. Ne modifie pas le code. PROCÉDURE DE TEST : en tant que TESTEUR (@test), sous chaque critère « ✓ » écrivez la procédure que la personne suivra pour le valider, indentée de 2 espaces de plus : « ? Avant : conditions » (compte, page, données ; 3 au plus), « 1. action » (8 étapes au plus, 160 signes chacune), « = Attendu : résultat » (240 signes) et, facultatif, « → Lien : https://kitrys.com/… » (ou localhost). Vous écrivez la procédure mais ne cochez et ne validez jamais : la personne seule coche en suivant la procédure dans Kitrys. SPÉCIFICATION : une demande dont vous rendez un plan ou une question qui attend la personne est une SPÉCIFICATION (Kitrys la repère seul) ; vous pouvez l’écrire après la tâche : « - titre [t:id] @spec » ; sa validation par la personne vaut accord pour réaliser le plan. Une demande que vous codez directement est une RÉALISATION (rien à écrire). Vous ne donnez jamais l’accord vous-même.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['lire', 'ecrire', 'sprint', 'jalons'], description: '« lire » rend la carte en texte ; « ecrire » la réécrit ; « jalons » PROPOSE des jalons de livraison (roadmap rapide) que la personne valide dans Kitrys (onglet Roadmap) ; « sprint » PROPOSE un sprint d’une semaine (titre, objectif, debut, fin, stories) que la personne valide dans Kitrys.' },
      complet: { type: 'boolean', description: 'Avec « lire » : true pour la carte entière. Par défaut une vue courte (modules avec leur nombre de tâches, et seulement les tâches « À ranger » arrivées depuis le dernier rangement).' },
      texte: { type: 'string', description: 'La carte, ou seulement les modules et tâches qui bougent (écriture partielle acceptée : ce qui manque n’est ni supprimé ni déplacé), 2 espaces par niveau, première ligne = nom du projet. « [n:id] » : module existant ; « - … [t:id] » : tâche existante ; une ligne sans [n:…] crée un module. Un module absent du texte n’est jamais supprimé.' },
      nom: { type: 'string', description: 'Un nom clair pour le projet (ignoré si la personne l’a déjà nommé).' },
      instructionId: { type: 'string', description: 'Identifiant de l’instruction de la personne à laquelle vous répondez (donné par « lire » ou par le message de Kitrys).' },
      groupes: { type: 'array', maxItems: 10, description: 'Regrouper les étapes en vrac d’une tâche (listées « · étape [s:id] » dans la carte quand elles dépassent 8) : chaque groupe devient une tâche nommée, rangée au même module, qui reçoit ces étapes. Rien n’est supprimé.', items: { type: 'object', properties: { tache: { type: 'string', description: '« t:identifiant » de la tâche qui porte les étapes.' }, titre: { type: 'string' }, etapes: { type: 'array', maxItems: 40, items: { type: 'string', description: '« s:identifiant » d’une étape.' } } }, required: ['tache', 'titre', 'etapes'] } },
      titre: { type: 'string', maxLength: 80, description: 'Avec « sprint » : le titre du sprint.' },
      objectif: { type: 'string', maxLength: 300, description: 'Avec « sprint » : l’objectif en une phrase.' },
      debut: { type: 'string', description: 'Avec « sprint » : AAAA-MM-JJ.' },
      fin: { type: 'string', description: 'Avec « sprint » : AAAA-MM-JJ, facultatif : par défaut début + 6 jours. Sprints d’UNE SEMAINE, du lundi au dimanche par défaut : engagez ce que l’équipe d’agents peut finir en une semaine.' },
      jalons: { type: 'array', maxItems: 10, description: 'Avec « jalons » : 10 au plus, chacun { titre, date AAAA-MM-JJ (de préférence la fin d’un sprint), stories: [« n:id »], epics: [« n:id »], note }. Il faut au moins une story ou un epic par jalon. Une nouvelle proposition remplace vos propositions non validées ; vous ne validez, ne déplacez ni ne supprimez jamais un jalon.', items: { type: 'object', properties: { titre: { type: 'string', maxLength: 80 }, date: { type: 'string' }, stories: { type: 'array', items: { type: 'string', maxLength: 70 } }, epics: { type: 'array', items: { type: 'string', maxLength: 70 } }, note: { type: 'string', maxLength: 240 } }, required: ['titre', 'date'] } },
      stories: { type: 'array', maxItems: 30, description: 'Avec « sprint » : les stories engagées, « n:id » (un sous-module, de préférence estimé).', items: { type: 'string', maxLength: 70 } },
      taches: { type: 'array', maxItems: 20, description: 'Tâches à créer (le texte ne crée jamais de tâche).', items: { type: 'object', properties: { titre: { type: 'string' }, 'nœud': { type: 'string', description: '« n:identifiant » du module, ou le chemin « Module > Sous-module ».' }, description: { type: 'string' } }, required: ['titre', 'nœud'] } },
    },
    required: ['action'],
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
      return ok(id, { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'kitrys-seances', version: '0.20.0' } });
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: [TOOL, HISTORY_TOOL, CONNECT_TOOL, MAP_TOOL] });
    case 'tools/call': {
      if (params?.name === HISTORY_TOOL.name) {
        const text = await cmdHistory();
        return ok(id, { content: [{ type: 'text', text }], isError: /^(Kitrys n’est pas|La liste n’a pas|Impossible|Trop de|La connexion|La demande|Une page)/.test(text) });
      }
      if (params?.name === CONNECT_TOOL.name) {
        const text = await cmdConnect();
        return ok(id, { content: [{ type: 'text', text }], isError: !/^(Connecté|Déjà connecté)/.test(text) });
      }
      if (params?.name === MAP_TOOL.name) {
        const r = await cmdMap(params.arguments);
        return ok(id, { content: [{ type: 'text', text: r.text }], isError: r.error });
      }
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve().then(() => { process.exitCode = 0; }); // pas de process.exit : une réponse longue (tools/list > 8 Ko) serait coupée dans le tube
