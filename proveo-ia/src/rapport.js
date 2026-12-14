// ══════════════════════════════════════════════════
// PROVENDA — RAPPORT POUR KEPELA
// Expose le rapport de l'entreprise dans un format normalisé, que KEPELA
// (plateforme MIGNA) relaie sur WhatsApp. KEPELA n'accède JAMAIS à cette base :
// il appelle ce point d'accès et se contente de transmettre. C'est ce qui
// permet à d'autres entreprises de rejoindre la plateforme sans confier leurs
// clés à qui que ce soit.
//
//   GET /rapport?type=quotidien&key=<RAPPORT_KEY>
//
// Secrets à définir :  wrangler secret put SUPABASE_SERVICE_KEY
//                      wrangler secret put RAPPORT_KEY
// ══════════════════════════════════════════════════

const ROLES_DESTINATAIRES = ['admin', 'logistique', 'daf'];
const INDICATIF_PAYS = '228';           // Togo
const SEUIL_MP_DEFAUT = 200;            // kg, si la fiche n'a pas de seuil

// VPS KEGUE et le Couvoir pro sont des activités INDÉPENDANTES : leur argent
// n'est pas celui de la provenderie, il n'a rien à faire dans ce rapport.
// Tout le reste y entre — une caisse créée demain apparaîtra d'elle-même.
const CAISSES_HORS_RAPPORT = ['vps', 'couvoir'];

// Au-delà, on alerte : un tiroir qu'on ne compte pas dérive en silence, et la
// surprise se découvre six semaines plus tard, à 800 000 F.
const JOURS_SANS_COMPTAGE = 7;

// ── Accès Supabase avec la clé de service ─────────
// Le cron n'a pas de session utilisateur : la clé anon serait bloquée par la
// RLS. La clé de service reste dans ce worker, qui ne sert que cette base.
async function sb(env, chemin) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${chemin}`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      'content-type': 'application/json',
    },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} sur ${chemin.split('?')[0]}`);
  return r.json();
}

// Charge une table entière : PostgREST plafonne à 1000 lignes par requête, et
// sans pagination les stocks sortent faux (entrées manquantes → nets négatifs).
async function sbTout(env, chemin, page = 1000) {
  const sep = chemin.includes('?') ? '&' : '?';
  let tout = [], de = 0;
  for (let garde = 0; garde < 30; garde++) {
    const lot = await sb(env, `${chemin}${sep}offset=${de}&limit=${page}`);
    if (!lot.length) break;
    tout = tout.concat(lot);
    if (lot.length < page) break;
    de += page;
  }
  return tout;
}

// ── Dates (le Togo est à UTC+0, pas de décalage à gérer) ──
function aujourdhui() { return new Date().toISOString().slice(0, 10); }
// Le rapport part le MATIN et raconte la VEILLE. À 21 h il photographiait un
// travail en cours : la secrétaire n'avait pas fini de saisir, et une journée
// à 400 000 F était annoncée à 300 000 F. Au matin, la journée est close.
function hier() { return new Date(Date.now() - 86400000).toISOString().slice(0, 10); }
// Un jour explicite (?jour=2026-11-12) sert à rejouer un rapport manqué.
function jourDuRapport(demande) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(demande || '')) ? String(demande) : hier();
}
function debutMois() { return aujourdhui().slice(0, 7) + '-01'; }

function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('fr-FR'); }

// Nom normalisé — même règle d'identité que l'app : deux libellés qui ne
// diffèrent que par la casse ou les espaces désignent la même matière.
const RE_DIACRITIQUES = new RegExp('[\u0300-\u036f]', 'g');
function norm(s) {
  return String(s || '').normalize('NFD').replace(RE_DIACRITIQUES, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

// Numéro au format international, sinon Meta refuse l'envoi.
function normaliserTel(tel) {
  const chiffres = String(tel || '').replace(/\D/g, '');
  if (!chiffres) return null;
  if (chiffres.startsWith(INDICATIF_PAYS)) return chiffres;
  if (chiffres.length === 8) return INDICATIF_PAYS + chiffres;   // numéro local
  return chiffres.length >= 10 ? chiffres : null;
}

// ── Destinataires : la règle vit dans les rôles, pas dans une liste ──
// Un membre ajouté avec le bon rôle et un téléphone reçoit le rapport le soir
// même. Personne à inscrire nulle part.
async function destinataires(env, adminId, type) {
  const [membres, config] = await Promise.all([
    sb(env, `gp_membres?admin_id=eq.${adminId}&select=*`).catch(() => []),
    sb(env, `gp_config?user_id=eq.${adminId}&select=telephone,tel_dirigeant,tel_alerte_stock,nom_provenderie`).catch(() => []),
  ]);

  const liste = [];

  // Le PROPRIÉTAIRE d'abord : il n'apparaît pas dans gp_membres (c'est le compte
  // qui a créé l'espace), son contact est dans gp_config. L'oublier revenait à
  // envoyer le rapport à tout le monde sauf au patron.
  const cfg = (config || [])[0] || {};
  // Le numéro du dirigeant prime sur celui de la provenderie : le second est le
  // contact PUBLIC de l'entreprise (souvent l'accueil), pas celui du patron.
  const telChef = cfg.tel_dirigeant || cfg.telephone;
  if (telChef) {
    liste.push({
      nom: cfg.tel_dirigeant ? 'Dirigeant' : (cfg.nom_provenderie || 'Provenderie'),
      role: cfg.tel_dirigeant ? 'dirigeant' : 'proprietaire',
      tel: normaliserTel(telChef),
    });
  }
  // Numéro dédié aux alertes de stock, s'il est renseigné et qu'on envoie ça.
  if (type === 'stock' && cfg.tel_alerte_stock) {
    liste.push({ nom: 'Alerte stock', role: 'alerte_stock', tel: normaliserTel(cfg.tel_alerte_stock) });
  }

  (membres || [])
    .filter(m => m.actif !== false && ROLES_DESTINATAIRES.includes(m.role))
    .forEach(m => liste.push({ nom: m.nom || m.email || 'Membre', role: m.role, tel: normaliserTel(m.telephone) }));

  const vus = new Set();
  return liste.filter(d => {
    if (!d.tel || vus.has(d.tel)) return false;   // un même numéro ne reçoit qu'une fois
    vus.add(d.tel);
    return true;
  });
}

// ── MP réellement utilisées ───────────────────────
// Le catalogue compte une centaine de fiches jamais employées, toutes à 0 kg :
// alerter dessus noie les vraies ruptures sous 80 lignes. On ne retient que les
// matières qui entrent dans une formule active ou qui ont déjà bougé.
async function mpUtilisees(env, adminId, mouvements) {
  let formules = [];
  try {
    formules = await sb(env, `gp_formules?admin_id=eq.${adminId}&actif=eq.true&select=ingredients`);
  } catch (e) { formules = []; }
  const cles = new Set();
  (formules || []).forEach(f => {
    let ings = f.ingredients;
    if (typeof ings === 'string') { try { ings = JSON.parse(ings); } catch (e) { ings = []; } }
    (Array.isArray(ings) ? ings : []).forEach(i => { if (i && i.nom) cles.add(norm(i.nom)); });
  });
  // Une MP qui a bougé compte aussi, même hors formule : vente de MP, ajustement.
  (mouvements || []).forEach(m => { if (m.ingredient_nom) cles.add(norm(m.ingredient_nom)); });
  return cles;
}

// ── Niveaux de stock MP, rattachés à leur fiche ───
// Empiler sur le libellé brut scinde le stock dès qu'une saisie varie : les
// entrées sous un nom, les sorties sous un autre, et un net négatif sur du
// stock bien réel.
function niveauxMp(mouvements, fiches) {
  const parId = {}, parNom = {};
  (fiches || []).forEach(f => { parId[f.id] = f.nom; parNom[norm(f.nom)] = f.nom; });
  const niveaux = {};
  (mouvements || []).forEach(m => {
    const cle = (m.ingredient_id && parId[m.ingredient_id])
      || parNom[norm(m.ingredient_nom)]
      || m.ingredient_nom || '';
    const q = Number(m.quantite || 0);
    niveaux[cle] = (niveaux[cle] || 0) + (m.type === 'entree' ? q : -q);
  });
  return niveaux;
}

// ══════════════════════════════════════════════════
// RAPPORT QUOTIDIEN
// ══════════════════════════════════════════════════
async function rapportQuotidien(env, adminId, jourDemande) {
  const jour = jourDuRapport(jourDemande);
  // Le mois suit le JOUR du rapport : le 1er au matin, on raconte encore le
  // mois precedent.
  const mois = jour.slice(0, 7) + '-01';

  const [ventesJour, ventesImpayees, lotsJour, fiches, caisses, mvtsCaisse, clotures] = await Promise.all([
    sb(env, `gp_ventes?admin_id=eq.${adminId}&date=eq.${jour}&deleted_at=is.null&select=montant_total,montant_paye,statut_paiement,qte_vendue`),
    sb(env, `gp_ventes?admin_id=eq.${adminId}&deleted_at=is.null&statut_paiement=neq.paye&select=montant_total,montant_paye,client_nom,date`),
    sb(env, `gp_lots?admin_id=eq.${adminId}&date=eq.${jour}&select=qte_produite,formule_nom`),
    sb(env, `gp_ingredients?admin_id=eq.${adminId}&select=id,nom,seuil_alerte,prix_actuel,actif`),
    sb(env, `gp_caisses?admin_id=eq.${adminId}&actif=eq.true&select=id,nom,type,solde_initial`),
    sbTout(env, `gp_mouvements_caisse?admin_id=eq.${adminId}&select=caisse_id,type,montant,statut_transfert,caisse_dest_id,date_mouvement,description`),
    sb(env, `gp_clotures?admin_id=eq.${adminId}&select=caisse_id,date,cash_compte&order=date.desc&limit=2000`).catch(() => []),
  ]);

  // Ventes du jour
  const ca = ventesJour.reduce((s, v) => s + Number(v.montant_total || 0), 0);
  const encaisse = ventesJour.reduce((s, v) => s + Number(v.montant_paye || 0), 0);
  const kgVendus = ventesJour.reduce((s, v) => s + Number(v.qte_vendue || 0), 0);

  // Impayés — le cumul, tous mois confondus
  const impayeTotal = ventesImpayees.reduce(
    (s, v) => s + Math.max(0, Number(v.montant_total || 0) - Number(v.montant_paye || 0)), 0);
  const parClient = {};
  ventesImpayees.forEach(v => {
    const du = Math.max(0, Number(v.montant_total || 0) - Number(v.montant_paye || 0));
    if (du > 0) parClient[v.client_nom || '—'] = (parClient[v.client_nom || '—'] || 0) + du;
  });
  const topImpayes = Object.entries(parClient).sort((a, b) => b[1] - a[1]).slice(0, 3);

  // Production du jour
  const kgProduits = lotsJour.reduce((s, l) => s + Number(l.qte_produite || 0), 0);

  // Stock MP sous seuil
  const mvtsStock = await sbTout(env, `gp_stock_mp?admin_id=eq.${adminId}&select=ingredient_id,ingredient_nom,type,quantite`);
  const niveaux = niveauxMp(mvtsStock, fiches);
  const utilisees = await mpUtilisees(env, adminId, mvtsStock);
  const alertes = (fiches || []).filter(f => f.actif !== false && utilisees.has(norm(f.nom))).map(f => {
    const stock = niveaux[f.nom] || 0;
    const seuil = Number(f.seuil_alerte || SEUIL_MP_DEFAUT);
    return { nom: f.nom, stock, seuil, manque: Math.max(0, seuil - stock) };
  }).filter(a => a.stock < a.seuil).sort((a, b) => a.stock - b.stock);

  // Solde de caisse
  const soldes = {};
  (caisses || []).forEach(c => { soldes[c.id] = Number(c.solde_initial || 0); });
  (mvtsCaisse || []).forEach(m => {
    const mt = Number(m.montant || 0);
    if (soldes[m.caisse_id] === undefined) return;
    if (m.type === 'entree' || m.type === 'ajustement') soldes[m.caisse_id] += mt;
    else if (m.type === 'sortie') soldes[m.caisse_id] -= mt;
    else if (m.type === 'transfert' && m.statut_transfert !== 'refuse') {
      soldes[m.caisse_id] -= mt;
      if (m.caisse_dest_id && soldes[m.caisse_dest_id] !== undefined) soldes[m.caisse_dest_id] += mt;
    }
  });
  // ── Les caisses, une par une, et depuis quand on ne les a pas comptées ──
  const horsRapport = (nom) => CAISSES_HORS_RAPPORT.some(
    (x) => String(nom || '').toLowerCase().includes(x));
  const caissesRap = (caisses || []).filter((c) => !horsRapport(c.nom));
  const soldeCaisse = caissesRap.reduce((s, c) => s + (soldes[c.id] || 0), 0);

  // Deux chemins comptent réellement le tiroir : la clôture, et la « mise à
  // jour par inventaire ». On retient le plus récent des deux — sinon on
  // annonce « jamais compté » à quelqu'un qui vient de compter.
  const compte = {};
  const retenir = (cid, date, montant) => {
    if (!cid || !date) return;
    const d = String(date).slice(0, 10);
    if (!compte[cid] || d > compte[cid].date) compte[cid] = { date: d, montant };
  };
  (clotures || []).forEach((c) => retenir(c.caisse_id, c.date, Number(c.cash_compte || 0)));
  (mvtsCaisse || []).forEach((m) => {
    // Le montant compté vit dans le texte du libellé : on ne va pas le pêcher
    // là, on se contente de la date — elle suffit à dire « il y a 6 jours ».
    if (m.type === 'ajustement' && /inventaire/i.test(String(m.description || '')))
      retenir(m.caisse_id, m.date_mouvement, null);
  });
  const joursDepuis = (d) => Math.max(0,
    Math.round((Date.parse(jour) - Date.parse(d)) / 86400000));
  const jjmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

  const lignesCaisses = caissesRap
    .slice().sort((a, b) => (soldes[b.id] || 0) - (soldes[a.id] || 0))
    .map((c) => {
      let suite = '';
      // Un compte YAS ou une banque ne se compte pas à la main : l'alerte de
      // comptage ne vaut que pour un tiroir.
      if (c.type === 'physique') {
        const k = compte[c.id];
        if (!k) suite = ' · ⚠️ jamais compté';
        else {
          const j = joursDepuis(k.date);
          const mt = (k.montant === null || k.montant === undefined) ? '' : ` (${fmt(k.montant)} F)`;
          suite = ` · compté le ${jjmm(k.date)}${mt}, il y a ${j} j` + (j > JOURS_SANS_COMPTAGE ? ' ⚠️' : '');
        }
      }
      return `   • ${c.nom} — ${fmt(Math.round(soldes[c.id] || 0))} F${suite}`;
    });

  // ── Le texte complet, pour la page web et le repli hors template ──
  const lignes = [
    `📊 *SADARI — rapport du ${jour}*`,
    ``,
    `💰 CA du jour : ${fmt(ca)} F  (${ventesJour.length} vente${ventesJour.length > 1 ? 's' : ''})`,
    `✅ Encaissé : ${fmt(encaisse)} F`,
    `📦 Vendu : ${fmt(kgVendus)} kg`,
    `🏭 Produit : ${fmt(kgProduits)} kg  (${lotsJour.length} lot${lotsJour.length > 1 ? 's' : ''})`,
    `💵 Caisses : ${fmt(soldeCaisse)} F`,
    ...lignesCaisses,
    ``,
    `🔴 Impayés : ${fmt(impayeTotal)} F`,
  ];
  topImpayes.forEach(([nom, du]) => lignes.push(`   • ${nom} — ${fmt(du)} F`));
  lignes.push('');
  if (alertes.length) {
    lignes.push(`⚠️ ${alertes.length} MP sous seuil :`);
    alertes.slice(0, 5).forEach(a => lignes.push(`   • ${a.nom} — ${fmt(a.stock)} kg (seuil ${fmt(a.seuil)})`));
    if (alertes.length > 5) lignes.push(`   … et ${alertes.length - 5} autre(s)`);
  } else {
    lignes.push(`✅ Aucune alerte de stock`);
  }

  return {
    type: 'quotidien',
    date: jour,
    titre: `Rapport du ${jour}`,
    // Les 5 valeurs qui alimentent les paramètres du template Meta.
    // Un template est court : le détail se lit dans le texte ou sur la page.
    parametres: [jour, fmt(ca), fmt(encaisse), fmt(impayeTotal), String(alertes.length)],
    chiffres: [
      { label: 'CA du jour', valeur: Math.round(ca), unite: 'F' },
      { label: 'Encaissé', valeur: Math.round(encaisse), unite: 'F' },
      { label: 'Vendu', valeur: Math.round(kgVendus), unite: 'kg' },
      { label: 'Produit', valeur: Math.round(kgProduits), unite: 'kg' },
      { label: 'Solde caisse', valeur: Math.round(soldeCaisse), unite: 'F' },
      { label: 'Impayés', valeur: Math.round(impayeTotal), unite: 'F' },
      { label: 'Alertes stock', valeur: alertes.length, unite: '' },
    ],
    alertes: alertes.slice(0, 10).map(a => ({ nom: a.nom, stock: Math.round(a.stock), seuil: a.seuil })),
    impayes: topImpayes.map(([nom, du]) => ({ client: nom, montant: Math.round(du) })),
    texte: lignes.join('\n'),
    mois_en_cours: mois,
  };
}

// ══════════════════════════════════════════════════
// ALERTES STOCK — appelable indépendamment du rapport
// ══════════════════════════════════════════════════
async function rapportStock(env, adminId) {
  const [fiches, mvts] = await Promise.all([
    sb(env, `gp_ingredients?admin_id=eq.${adminId}&select=id,nom,seuil_alerte,prix_actuel,actif`),
    sbTout(env, `gp_stock_mp?admin_id=eq.${adminId}&select=ingredient_id,ingredient_nom,type,quantite`),
  ]);
  const niveaux = niveauxMp(mvts, fiches);
  const utilisees = await mpUtilisees(env, adminId, mvts);
  const alertes = (fiches || []).filter(f => f.actif !== false && utilisees.has(norm(f.nom))).map(f => {
    const stock = niveaux[f.nom] || 0;
    const seuil = Number(f.seuil_alerte || SEUIL_MP_DEFAUT);
    const prix = Number(f.prix_actuel || 0);
    return { nom: f.nom, stock, seuil, manque: Math.max(0, seuil - stock), valeur_manque: Math.max(0, seuil - stock) * prix };
  }).filter(a => a.stock < a.seuil).sort((a, b) => a.stock - b.stock);

  const budget = alertes.reduce((s, a) => s + a.valeur_manque, 0);
  const lignes = [`⚠️ *SADARI — alerte stock matières premières*`, ``];
  alertes.slice(0, 10).forEach(a => lignes.push(`• ${a.nom} — ${fmt(a.stock)} kg (seuil ${fmt(a.seuil)})`));
  if (alertes.length > 10) lignes.push(`… et ${alertes.length - 10} autre(s)`);
  lignes.push('', `💰 Réapprovisionnement estimé : ${fmt(budget)} F`);

  return {
    type: 'stock',
    date: aujourdhui(),
    titre: `${alertes.length} matière(s) sous seuil`,
    parametres: [aujourdhui(), String(alertes.length), fmt(budget)],
    alertes: alertes.slice(0, 20).map(a => ({ nom: a.nom, stock: Math.round(a.stock), seuil: a.seuil, manque: Math.round(a.manque) })),
    texte: alertes.length ? lignes.join('\n') : null,   // null = rien à signaler, KEPELA n'envoie pas
  };
}

// ══════════════════════════════════════════════════
// IMPAYÉS — le détail par client, pour la relance
// ══════════════════════════════════════════════════
async function rapportImpayes(env, adminId) {
  const ventes = await sbTout(env,
    `gp_ventes?admin_id=eq.${adminId}&deleted_at=is.null&statut_paiement=neq.paye&select=id,client_nom,client_id,montant_total,montant_paye,date`);

  const parClient = {};
  (ventes || []).forEach(v => {
    const du = Math.max(0, Number(v.montant_total || 0) - Number(v.montant_paye || 0));
    if (du <= 0) return;
    const k = v.client_nom || '—';
    if (!parClient[k]) parClient[k] = { client: k, client_id: v.client_id || null, montant: 0, ventes: 0, plus_ancienne: v.date };
    parClient[k].montant += du;
    parClient[k].ventes++;
    if (v.date < parClient[k].plus_ancienne) parClient[k].plus_ancienne = v.date;
  });

  const liste = Object.values(parClient).sort((a, b) => b.montant - a.montant);
  const total = liste.reduce((s, c) => s + c.montant, 0);

  const lignes = [`🔴 *SADARI — impayés au ${aujourdhui()}*`, ``, `Total dû : ${fmt(total)} F sur ${liste.length} client(s)`, ``];
  liste.slice(0, 10).forEach(c => lignes.push(`• ${c.client} — ${fmt(c.montant)} F (depuis le ${c.plus_ancienne})`));
  if (liste.length > 10) lignes.push(`… et ${liste.length - 10} autre(s)`);

  return {
    type: 'impayes',
    date: aujourdhui(),
    titre: `${fmt(total)} F dus par ${liste.length} client(s)`,
    parametres: [aujourdhui(), fmt(total), String(liste.length)],
    clients: liste.slice(0, 30).map(c => ({ ...c, montant: Math.round(c.montant) })),
    texte: liste.length ? lignes.join('\n') : null,
  };
}

// ══════════════════════════════════════════════════
// CLÔTURE DE CAISSE — rappel du soir et contrôle
//
// Une caisse non clôturée ne laisse AUCUNE trace : c'est précisément le cas
// qui devrait alerter le plus, et c'est le seul qui passe inaperçu. D'où deux
// messages distincts — le rappel à qui doit clôturer, le constat à la direction.
// ══════════════════════════════════════════════════

// Qui doit clôturer une caisse : ceux qui tiennent le tiroir, pas la direction.
const ROLES_CLOTURE = ['secretaire', 'gerant'];

async function etatClotures(env, adminId) {
  const jour = aujourdhui();
  const [caisses, clotures] = await Promise.all([
    sb(env, `gp_caisses?admin_id=eq.${adminId}&type=in.(physique,mobile_money)&select=id,nom,point_vente,actif,type`).catch(() => []),
    sb(env, `gp_clotures?admin_id=eq.${adminId}&date=eq.${jour}&select=caisse_id,ecart,cash_compte,valide_par_nom,note`).catch(() => []),
  ]);
  // Une caisse désactivée ne doit plus être réclamée : sinon le rappel du soir
  // finit par citer des caisses fermées, et on cesse de le lire.
  const actives = (caisses || []).filter((c) => c.actif !== false);
  const parCaisse = {};
  (clotures || []).forEach((c) => { parCaisse[c.caisse_id] = c; });
  return {
    jour,
    faites: actives.filter((c) => parCaisse[c.id]).map((c) => ({ ...c, cloture: parCaisse[c.id] })),
    manquantes: actives.filter((c) => !parCaisse[c.id]),
  };
}

// ── Rappel du soir, aux seuls concernés ───────────
// Celui qui a clôturé ne reçoit rien. Un rappel qui arrive alors que le travail
// est fait apprend à ignorer les rappels.
async function rapportClotureRappel(env, adminId) {
  const { jour, manquantes } = await etatClotures(env, adminId);
  const base = { type: 'cloture_rappel', date: jour, parametres: [jour] };
  if (!manquantes.length) {
    return { ...base, titre: 'Toutes les caisses sont clôturées', texte: null, destinataires: [] };
  }

  const pdvConcernes = new Set(manquantes.map((c) => c.point_vente || 'Production'));
  const membres = await sb(env, `gp_membres?admin_id=eq.${adminId}&select=nom,email,role,telephone,point_vente,actif`).catch(() => []);
  const vus = new Set();
  const cibles = (membres || [])
    .filter((m) => m.actif !== false && ROLES_CLOTURE.includes(m.role))
    .filter((m) => pdvConcernes.has(m.point_vente || 'Production'))
    .map((m) => ({ nom: m.nom || m.email || 'Secrétaire', role: m.role, tel: normaliserTel(m.telephone) }))
    .filter((d) => { if (!d.tel || vus.has(d.tel)) return false; vus.add(d.tel); return true; });

  const lignes = [
    `🌙 *Clôture de caisse — ${jour}*`,
    '',
    'Votre caisse n\'est pas encore clôturée pour aujourd\'hui.',
    '',
    'Ouvrez « Bilan journalier » : comptez le tiroir, lisez le solde MIX BY YAS sur le téléphone, et saisissez les deux. Deux minutes suffisent.',
  ];
  return {
    ...base,
    titre: `${manquantes.length} caisse(s) non clôturée(s)`,
    caisses: manquantes.map((c) => ({ nom: c.nom, point_vente: c.point_vente || 'Production' })),
    // Sans personne à joindre, le rappel n'a pas d'objet : c'est le bilan
    // envoyé à la direction qui signalera la caisse oubliée.
    texte: cibles.length ? lignes.join('\n') : null,
    destinataires: cibles,
  };
}

// ── Constat du soir, à la direction ───────────────
async function rapportClotureBilan(env, adminId) {
  const { jour, faites, manquantes } = await etatClotures(env, adminId);
  const ecarts = faites.filter((c) => Math.abs(Number(c.cloture.ecart || 0)) >= 1);
  const justes = faites.length - ecarts.length;

  const base = {
    type: 'cloture_bilan', date: jour,
    parametres: [jour, String(manquantes.length), String(ecarts.length)],
    alertes: [
      ...manquantes.map((c) => ({ nom: c.nom, stock: null, seuil: 'non cloturee' })),
      ...ecarts.map((c) => ({ nom: c.nom, stock: Math.round(Number(c.cloture.ecart || 0)), seuil: 'ecart' })),
    ],
  };

  // Tout est clôturé et juste : on se tait. Le rapport quotidien de 21 h dit
  // déjà que la journée s'est bien passée.
  if (!manquantes.length && !ecarts.length) {
    return { ...base, titre: 'Toutes les caisses clôturées et justes', texte: null };
  }

  const l = [`🌙 *Clôture du ${jour}*`, ''];
  if (manquantes.length) {
    l.push(`❌ Non clôturée(s) : ${manquantes.length}`);
    manquantes.slice(0, 8).forEach((c) => l.push(`   • ${c.nom} — ${c.point_vente || 'Production'}`));
    if (manquantes.length > 8) l.push(`   … et ${manquantes.length - 8} autre(s)`);
    l.push('');
  }
  if (ecarts.length) {
    l.push(`⚖️ Écart constaté : ${ecarts.length}`);
    ecarts.slice(0, 8).forEach((c) => {
      const e = Math.round(Number(c.cloture.ecart || 0));
      l.push(`   • ${c.nom} — ${e > 0 ? '+' : ''}${fmt(e)} F (${c.cloture.valide_par_nom || '?'})`);
      if (c.cloture.note) l.push(`     « ${String(c.cloture.note).slice(0, 120)} »`);
    });
    l.push('');
  }
  if (justes > 0) l.push(`✅ ${justes} caisse(s) justes.`);

  return {
    ...base,
    titre: `${manquantes.length} oubli(s), ${ecarts.length} écart(s)`,
    texte: l.join('\n'),
  };
}

// ── Règlements d'impayés encaissés (relayé chaque heure) ──
// Le DG veut savoir, à chaque paiement d'un impayé, qui a encaissé quoi et où.
// KEPELA passe `depuis` = l'heure du dernier envoi réussi ; on rend tout ce qui a été
// enregistré depuis, et `curseur` = l'instant de cette lecture, que KEPELA garde pour
// la fois suivante. Ainsi un règlement n'est annoncé qu'une fois, et un envoi raté est
// rejoué à l'heure suivante au lieu d'être perdu.
async function rapportReglements(env, adminId, depuis) {
  const curseur = new Date().toISOString();
  const borne = (depuis && !isNaN(Date.parse(depuis))) ? new Date(depuis).toISOString()
    : new Date(Date.now() - 3600e3).toISOString();
  const regs = await sb(env, `gp_reglements_clients?admin_id=eq.${adminId}&deleted_at=is.null`
    + `&created_at=gt.${encodeURIComponent(borne)}&created_at=lte.${encodeURIComponent(curseur)}`
    // L'argent donné à la vente même n'est pas un impayé réglé (ventes.js note « Paiement à la vente »).
    + `&or=${encodeURIComponent('(note.is.null,note.neq."Paiement à la vente")')}`
    + `&select=id,client_id,montant,mode,point_vente,created_by,created_at&order=created_at.asc`);
  const base = { type: 'reglements', date: aujourdhui(), curseur, reglements: [] };
  if (!regs.length) return { ...base, titre: 'Aucun règlement', texte: null };

  const ids = [...new Set(regs.map(r => r.client_id).filter(Boolean))];
  const [clients, membres, ventes] = await Promise.all([
    ids.length ? sb(env, `gp_clients?id=in.(${ids.join(',')})&select=id,nom`).catch(() => []) : [],
    sb(env, `gp_membres?admin_id=eq.${adminId}&select=user_id,nom,email`).catch(() => []),
    ids.length ? sbTout(env, `gp_ventes?admin_id=eq.${adminId}&deleted_at=is.null&statut_paiement=neq.paye`
      + `&client_id=in.(${ids.join(',')})&select=client_id,montant_total,montant_paye`).catch(() => []) : [],
  ]);
  const nomClient = Object.fromEntries((clients || []).map(c => [c.id, c.nom]));
  const nomMembre = Object.fromEntries((membres || []).filter(m => m.user_id)
    .map(m => [m.user_id, m.nom || String(m.email || '').split('@')[0]]));
  const resteDu = {};
  (ventes || []).forEach(v => {
    resteDu[v.client_id] = (resteDu[v.client_id] || 0)
      + Math.max(0, Number(v.montant_total || 0) - Number(v.montant_paye || 0));
  });

  const lignes = regs.map(r => ({
    client: nomClient[r.client_id] || 'Client',
    montant: Number(r.montant) || 0,
    mode: r.mode || '—',
    point_vente: r.point_vente || 'Production',
    par: nomMembre[r.created_by] || 'l\'administration',
    heure: String(r.created_at || '').slice(11, 16),
    reste: resteDu[r.client_id] || 0,
  }));
  const total = lignes.reduce((t, l) => t + l.montant, 0);

  const l = [`💰 *Règlement${lignes.length > 1 ? 's' : ''} d'impayé encaissé${lignes.length > 1 ? 's' : ''}*`, ''];
  lignes.forEach(x => {
    l.push(`• *${x.client}* : ${fmt(x.montant)} F (${x.mode})`);
    l.push(`   ${x.point_vente} · par ${x.par}${x.heure ? ' à ' + x.heure : ''}`);
    l.push(`   Reste dû : ${fmt(x.reste)} F`);
  });
  if (lignes.length > 1) { l.push(''); l.push(`Total encaissé : ${fmt(total)} F`); }

  const d = lignes[lignes.length - 1];
  return {
    ...base,
    reglements: lignes,
    titre: `${lignes.length} règlement(s), ${fmt(total)} F`,
    texte: l.join('\n'),
    // Modèle Meta « reglement_encaisse » : [nb, total, client, montant, encaissé par]
    parametres: [String(lignes.length), fmt(total), d.client, fmt(d.montant), `${d.par} (${d.point_vente})`],
  };
}

// ══════════════════════════════════════════════════
// POINT D'ACCÈS
// ══════════════════════════════════════════════════
export async function handleRapport(request, env, url) {
  const j = (o, s = 200) => new Response(JSON.stringify(o, null, 2), {
    status: s, headers: { 'content-type': 'application/json; charset=utf-8' },
  });

  // Le secret partagé est la seule protection : ce point d'accès expose du CA,
  // des impayés et des numéros. Sans clé configurée, il reste fermé.
  const cle = url.searchParams.get('key') || '';
  if (!env.RAPPORT_KEY || cle !== env.RAPPORT_KEY) return j({ error: 'forbidden' }, 403);
  if (!env.SUPABASE_SERVICE_KEY) return j({ error: 'SUPABASE_SERVICE_KEY non configurée' }, 500);

  const adminId = url.searchParams.get('admin_id') || env.ADMIN_ID || '';
  if (!/^[0-9a-f-]{36}$/i.test(adminId)) return j({ error: 'admin_id absent ou invalide' }, 400);

  const type = (url.searchParams.get('type') || 'quotidien').toLowerCase();

  try {
    let corps;
    if (type === 'stock') corps = await rapportStock(env, adminId);
    else if (type === 'impayes') corps = await rapportImpayes(env, adminId);
    else if (type === 'cloture_rappel') corps = await rapportClotureRappel(env, adminId);
    else if (type === 'cloture_bilan') corps = await rapportClotureBilan(env, adminId);
    else if (type === 'reglements') corps = await rapportReglements(env, adminId, url.searchParams.get('depuis'));
    else corps = await rapportQuotidien(env, adminId, url.searchParams.get('jour'));

    // L'entreprise fournit elle-même ses destinataires : KEPELA n'a pas à
    // connaître le modèle utilisateur de chaque tenant.
    const cfg = (await sb(env, `gp_config?user_id=eq.${adminId}&select=nom_provenderie`).catch(() => []))[0] || {};
    corps.entreprise = cfg.nom_provenderie || 'SADARI';
    // Le rappel de clôture vise des personnes précises — celles dont la caisse
    // manque. Un rapport qui a déjà désigné ses destinataires garde les siens.
    if (!Array.isArray(corps.destinataires)) {
      corps.destinataires = await destinataires(env, adminId, type);
    }
    return j(corps);
  } catch (e) {
    return j({ error: 'Rapport indisponible', detail: String(e && e.message || e).slice(0, 300) }, 502);
  }
}

// Même rapport, demandé par le Worker MIGNA par liaison interne (entrypoint
// RapportInterne, index.js) : injoignable depuis internet, donc sans clé à
// copier. Sert quand la base MIGNA, qui garde la clé, ne répond pas.
// Seuls les types listés et l'entreprise de CE worker (env.ADMIN_ID) sont servis.
const TYPES_INTERNES = ['quotidien', 'stock', 'impayes', 'reglements'];
export async function rapportInterne(env, type, depuis) {
  if (!TYPES_INTERNES.includes(type)) return { erreur: 'type refusé' };
  const u = new URL('https://interne/rapport');
  u.searchParams.set('type', type);
  u.searchParams.set('key', env.RAPPORT_KEY || '');
  if (depuis) u.searchParams.set('depuis', depuis);
  const r = await handleRapport(null, env, u);
  const corps = await r.json();
  return r.ok ? { data: corps } : { erreur: corps.error || ('rapport ' + r.status) };
}
