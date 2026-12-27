#!/usr/bin/env node
// Kitrys : petit serveur MCP (stdio, JSON-RPC 2.0 ligne par ligne, aucune dépendance) livré par le plugin.
// Il expose `kitrys_planifier` (lot 4b), `kitrys_historique` (lot 4c), `kitrys_connecter` (lot 4d), `kitrys_carte` (lot 5), `kitrys_tache` et `kitrys_mettre_a_jour` (lot 7), le premier enregistre le plan de Claude sur une tâche du backlog (même appel que la commande `planifier`).
// Un outil MCP passe là où une commande Bash écrite en heredoc est refusée par le classificateur du mode automatique de Claude Code.
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { cmdConnect, cmdHistory, cmdMap, cmdPlan, cmdTask, cmdUpdate, pluginVersion } from './kitrys-hook.mjs';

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
  description: 'Connecte Claude Code à Kitrys : le premier appel ouvre une page et rend un code, à montrer aussitôt à la personne pour qu’elle le recopie dans la page ; un second appel attend sa réponse. Rattache aussi le dossier courant. À appeler seulement quand la personne tape /kitrys:connecter.',
  inputSchema: { type: 'object', properties: {} },
};

export const MAP_TOOL = {
  name: 'kitrys_carte',
  description: 'Lit (vue courte par défaut) ou écrit la carte du projet Kitrys du dossier courant (modules, sous-modules, tâches avec leurs identifiants), ou propose un sprint. Écrivez seulement ce qui bouge. Vous agissez en CHEF DE PROJET : les modules de racine sont les grands domaines d’architecture (epics) ; chaque demande devient une STORY (sous-module) écrite « Titre [n:id] {5 pts} » (points 1, 2, 3, 5, 8 ou 13), suivie de « > En tant que …, je veux …, afin de … » et d’1 à 4 critères « ✓ critère » (chacun avec sa procédure de test, voir plus bas) ; une story se découpe en tâches de rôle enchaînées design, code, test : « - titre [t:id] @design », « @code », « @test » (« @chef » pour le suivi), 8 tâches au plus par story ; une validation ou un texte court n’est pas une story. Quand le backlog a des stories estimées et qu’aucun sprint n’est en cours, proposez un sprint d’UNE SEMAINE (action « sprint », du lundi au dimanche par défaut, ce que l’équipe d’agents peut finir en une semaine) : la personne seule le démarre. Titre court : en rangeant, donnez à chaque tâche « Demande : … » un titre court et clair (60 signes au plus, un résumé de la tâche) en l’écrivant dans sa ligne « - titre [t:id] » ; la demande d’origine est gardée à part et reste visible dans Kitrys. Description : sous chaque tâche nouvelle, ajoutez une ligne « » … » (240 signes au plus, indentée sous « - titre [t:id] ») qui explique en une ou deux phrases pourquoi cette tâche existe dans le projet. Placez chaque nouvelle demande dans le bon module ou la bonne story (créez la story si aucune ne convient) ; ne revenez pas sur l’ancien : n’écrivez rien sur les anciennes tâches ni les anciens modules. 2 niveaux de modules au plus : un module de racine peut avoir des sous-modules. À appeler quand un message de Kitrys demande de ranger le projet, ou quand la personne le demande. Ne modifie pas le code. PROCÉDURE DE TEST : en tant que TESTEUR (@test), sous chaque critère « ✓ » écrivez la procédure que la personne suivra pour le valider, indentée de 2 espaces de plus : « ? Avant : conditions » (compte, page, données ; 3 au plus), « 1. action » (8 étapes au plus, 160 signes chacune), « = Attendu : résultat » (240 signes) et, facultatif, « → Lien : https://kitrys.com/… » (ou localhost). Vous écrivez la procédure mais ne cochez et ne validez jamais : la personne seule coche en suivant la procédure dans Kitrys. SPÉCIFICATION : une demande dont vous rendez un plan ou une question qui attend la personne est une SPÉCIFICATION (Kitrys la repère seul) ; vous pouvez l’écrire après la tâche : « - titre [t:id] @spec » ; sa validation par la personne vaut accord pour réaliser le plan. Une demande que vous codez directement est une RÉALISATION (rien à écrire). Vous ne donnez jamais l’accord vous-même. FONCTIONNALITÉS : une fonctionnalité est ce qu’une personne peut faire (bon : « Payer en ligne » ; mauvais : « PaymentService » ou « Corriger le bouton »). « ~ phrase simple » sous le domaine ou la fonctionnalité, « [existante] » après le titre si elle est déjà dans le produit, « ✓ (sécurité) … » pour une exigence non fonctionnelle, « + sous-exigence » à 2 espaces de plus. Action « tests » : notez seulement les tests réellement lancés.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['lire', 'ecrire', 'sprint', 'jalons', 'tests'], description: '« tests » note des résultats de tests sur les exigences (champ « tests ») ; « lire » rend la carte en texte ; « ecrire » la réécrit ; « jalons » PROPOSE des jalons de livraison (roadmap rapide) que la personne valide dans Kitrys (onglet Roadmap) ; « sprint » PROPOSE un sprint d’une semaine (titre, objectif, debut, fin, stories) que la personne valide dans Kitrys.' },
      complet: { type: 'boolean', description: 'Avec « lire » : true pour la carte entière. Par défaut une vue courte (modules avec leur nombre de tâches, et seulement les tâches « À ranger » arrivées depuis le dernier rangement).' },
      texte: { type: 'string', description: 'La carte, ou seulement les modules et tâches qui bougent (écriture partielle acceptée : ce qui manque n’est ni supprimé ni déplacé), 2 espaces par niveau, première ligne = nom du projet. « [n:id] » : module existant ; « - … [t:id] » : tâche existante ; une ligne sans [n:…] crée un module. Un module absent du texte n’est jamais supprimé.' },
      nom: { type: 'string', description: 'Un nom clair pour le projet (ignoré si la personne l’a déjà nommé).' },
      instructionId: { type: 'string', description: 'Identifiant de l’instruction de la personne à laquelle vous répondez (donné par « lire » ou par le message de Kitrys).' },
      groupes: { type: 'array', maxItems: 10, description: 'Regrouper les étapes en vrac d’une tâche (listées « · étape [s:id] » dans la carte quand elles dépassent 8) : chaque groupe devient une tâche nommée, rangée au même module, qui reçoit ces étapes. Rien n’est supprimé.', items: { type: 'object', properties: { tache: { type: 'string', description: '« t:identifiant » de la tâche qui porte les étapes.' }, titre: { type: 'string' }, etapes: { type: 'array', maxItems: 40, items: { type: 'string', description: '« s:identifiant » d’une étape.' } } }, required: ['tache', 'titre', 'etapes'] } },
      tests: { type: 'array', maxItems: 100, description: 'Avec « tests » : résultats de tests réellement lancés. « preuve » obligatoire si ok.', items: { type: 'object', properties: { exigence: { type: 'string', description: 'Identifiant « [e:…] » de la carte complète.' }, sous: { type: 'string', description: 'Identifiant « [se:…] » d’une sous-exigence.' }, ok: { type: 'boolean' }, preuve: { type: 'string', maxLength: 200 } }, required: ['exigence', 'ok'] } },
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

export const TASK_TOOL = {
  name: 'kitrys_tache',
  description: 'Crée, liste ou fait avancer des tâches dans le projet Kitrys du dossier courant. À utiliser quand la personne demande une tâche, ou en fin de tour pour enregistrer un travail à suivre que la personne a accepté ou une chose que seule la personne peut faire (pour: « personne »). Ne jamais s’en servir pour recopier votre propre liste d’étapes. Une tâche déjà ouverte de même titre n’est jamais doublée. Vous ne validez jamais : « faite » veut dire « à valider par la personne », et une tâche confiée à la personne ne vous appartient pas.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['creer', 'lister', 'avancer'], description: '« creer » enregistre des tâches ; « lister » rend les tâches ouvertes (avec leur identifiant) ; « avancer » passe une tâche à « en_cours » ou « faite ».' },
      titre: { type: 'string', maxLength: 200, description: 'Avec « creer » : le titre d’une seule tâche (sinon utilisez « taches »).' },
      description: { type: 'string', description: 'Avec « creer » et « titre » : pourquoi et quoi faire, en une ou deux phrases.' },
      pour: { type: 'string', enum: ['claude', 'personne'], description: 'Avec « creer » : « claude » (par défaut) ou « personne » quand seule la personne peut le faire.' },
      module: { type: 'string', description: 'Avec « creer » : le module de la carte (« n:id » ou nom), sinon la tâche va dans « À ranger ».' },
      taches: { type: 'array', minItems: 1, maxItems: 20, description: 'Avec « creer » : 1 à 20 tâches.', items: { type: 'object', properties: { titre: { type: 'string', maxLength: 200 }, description: { type: 'string' }, pour: { type: 'string', enum: ['claude', 'personne'] }, module: { type: 'string' } }, required: ['titre'] } },
      id: { type: 'string', description: 'Avec « avancer » : l’identifiant de la tâche, donné par « lister ».' },
      etat: { type: 'string', enum: ['en_cours', 'faite'], description: 'Avec « avancer ».' },
      sid: { type: 'string', description: 'Facultatif : l’identifiant de la séance, s’il est connu.' },
      par: { type: 'object', description: 'Avec « avancer » : quelle IA a fait la tâche (envoyé seulement si Kitrys gère l’équipe d’IA).', properties: { ia: { type: 'string', enum: ['claude', 'codex'] }, modele: { type: 'string', maxLength: 60 } }, required: ['ia'] },
    },
    required: ['action'],
  },
};

export const UPDATE_TOOL = {
  name: 'kitrys_mettre_a_jour',
  description: 'Met à jour le plugin Kitrys (actualise le catalogue « kitrys » puis met le plugin à jour avec la commande claude). À appeler seulement quand la personne le demande (/kitrys:mettre-a-jour) : jamais de mise à jour sans son geste. Rend une phrase simple ; la nouvelle version s’utilise après /reload-plugins ou un redémarrage.',
  inputSchema: { type: 'object', properties: {} },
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
      return ok(id, { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'kitrys-seances', version: pluginVersion() } });
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: [TOOL, HISTORY_TOOL, CONNECT_TOOL, MAP_TOOL, TASK_TOOL, UPDATE_TOOL] });
    case 'tools/call': {
      if (params?.name === HISTORY_TOOL.name) {
        const text = await cmdHistory();
        return ok(id, { content: [{ type: 'text', text }], isError: /^(Kitrys n’est pas|La liste n’a pas|Impossible|Trop de|La connexion|La demande|Une page)/.test(text) });
      }
      if (params?.name === CONNECT_TOOL.name) {
        const text = await cmdConnect();
        return ok(id, { content: [{ type: 'text', text }], isError: !/^(Connecté|Déjà connecté|Code de connexion)/.test(text) });
      }
      if (params?.name === MAP_TOOL.name) {
        const r = await cmdMap(params.arguments);
        return ok(id, { content: [{ type: 'text', text: r.text }], isError: r.error });
      }
      if (params?.name === TASK_TOOL.name) {
        const r = await cmdTask(params.arguments);
        return ok(id, { content: [{ type: 'text', text: r.text }], isError: r.error });
      }
      if (params?.name === UPDATE_TOOL.name) {
        const r = await cmdUpdate();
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
