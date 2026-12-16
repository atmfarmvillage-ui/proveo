// ══════════════════════════════════════════════════════════════════
// PROVENDA — RENTABILITÉ (admin seulement, LECTURE SEULE)
// « Combien je gagne sur un sac ? » et ce qui va avec : résultat du mois,
// qui doit de l'argent à l'usine, le prêt, où passe l'aliment.
//
// Règles posées par le DG (16/12/2026) :
//  · le gain par sac se calcule au prix de GROS, car l'essentiel part en gros ;
//  · on part de ce qui est MESURÉ (lots, ventes, dépenses), jamais d'une marge
//    théorique. Quand on n'a pas de lot, on le dit (« coût estimé ») ;
//  · trois gains : après matières, net (avec sa part de frais), et le gain réel
//    GÉNÉRAL de l'usine, où il n'y a plus rien à répartir entre les aliments ;
//  · un chiffre qui manque s'annonce : il n'est jamais remplacé par un zéro.
//
// _rentaPeriode, _rentaRaison, _rentaCoutLots et _rentaCalcul sont PURES
// (aucun accès base ni page) : elles se testent en Node.
// ══════════════════════════════════════════════════════════════════
let RENTA = null;          // données lues, pour recalculer sans relire la base
let RENTA_MOIS = 5;        // nombre de mois COMPLETS analysés
let RENTA_TARIF = 'gros';  // 'gros' | 'detail'
let RENTA_SEQ = 0;         // une lecture lente ne doit pas écraser la plus récente

const RENTA_VARIABLES = ['emballage', 'transport', 'energie'];
const RENTA_ETALE_EQUIP = 36;   // mois de vie d'un équipement
// Le classement d'une dépense. Seule « normale » entre dans les frais du mois.
const RENTA_CLASSES = {
  normale: 'Frais normal', equipement: 'Équipement', frais_pret: 'Frais du prêt',
  pret: 'Remboursement ou dépôt du prêt', matieres: 'Déjà dans le prix des matières', veto: 'Produits véto, vendus à part'
};

function _rentaNorm(s){
  return String(s == null ? '' : s).normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
function _rentaN(x){ const n = Number(x); return isFinite(n) ? n : 0; }
function _rentaJour(d){ return String(d || '').slice(0, 10); }

// Les mois COMPLETS qui précèdent celui d'aujourd'hui : un mois entamé aurait
// ses ventes mais pas encore ses salaires, et paraîtrait trop beau.
function _rentaPeriode(jour, nb){
  const a = +jour.slice(0, 4), m = +jour.slice(5, 7), mois = [];
  for(let i = nb; i >= 1; i--) mois.push(new Date(Date.UTC(a, m - 1 - i, 1)).toISOString().slice(0, 7));
  return { debut: mois[0] + '-01', fin: new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10), mois };
}

// Où ranger une dépense ? L'admin garde le dernier mot (`choix`).
function _rentaClasse(d, idsFrais, choix){
  const c = choix && choix[d.id];
  if(c && RENTA_CLASSES[c]) return c;
  if(idsFrais && idsFrais.has(d.id)) return 'matieres';
  const t = _rentaNorm(d.description), cat = _rentaNorm(d.categorie);
  if(/frais\s*(de\s*)?dos|mobilisation de ressource|prime (de )?risque|^taf\b/.test(t)) return 'frais_pret';
  if(cat === 'frais_financiers' || /cofina|\bprets?\b|emprunt|microfinance/.test(t)) return 'pret';
  if(cat === 'veto') return 'veto';
  if(_rentaN(d.montant) >= 50000
     && /coupe.?herbe|cloture|telephone|ordinateur|imprimante|melangeur|mixeur|broyeur|granuleuse|presse|tricycle|\bmoto\b/.test(t)
     && !/reparation|entretien|carburant|vidange|recharge|location|pneu/.test(t)) return 'equipement';
  return 'normale';
}

// Coût des matières d'un kilo, par aliment, d'après les lots.
function _rentaCoutLots(lots){
  const R = {};
  (lots || []).forEach(l => {
    const kg = _rentaN(l.qte_produite), mp = _rentaN(l.cout_mp), k = _rentaNorm(l.formule_nom);
    if(kg <= 0 || mp <= 0) return;
    const r = R[k] = R[k] || { kg: 0, mp: 0, n: 0 };
    r.kg += kg; r.mp += mp; r.n++;
  });
  Object.keys(R).forEach(k => { R[k].parKg = R[k].mp / R[k].kg; });
  return R;
}

// D : données lues. Rend tout ce que la page affiche.
//  D.theorique(nom) → { parKg, incomplet } ou null
//  D.prix(nom)      → { gros, detail } au kilo
//  D.obtenu(lot)    → kg réellement sortis du lot
function _rentaCalcul(D){
  const P = D.periode, nb = P.mois.length;
  const dans = d => { const j = _rentaJour(d); return j >= P.debut && j <= P.fin; };
  const dateV = {}, pdvV = {};
  (D.ventes || []).forEach(v => { dateV[v.id] = v.date; pdvV[v.id] = v.point_vente || 'Production'; });
  const coutP = _rentaCoutLots((D.lots || []).filter(l => dans(l.date)));
  const coutR = _rentaCoutLots((D.lots || []).filter(l => _rentaJour(l.date) >= D.recent));
  const cout = (nom, recent) => {
    const k = _rentaNorm(nom), c = recent ? (coutR[k] || coutP[k]) : (coutP[k] || coutR[k]);
    if(c) return { parKg: c.parKg, lots: c.n, estime: false, vieux: !!recent && !coutR[k] };
    const t = D.theorique ? D.theorique(nom) : null;
    return t && t.parKg > 0 ? { parKg: t.parKg, lots: 0, estime: true, incomplet: t.incomplet } : null;
  };

  // ── Ventes ──
  const al = {}, ventePdv = {};
  const fiche = nom => {
    const k = _rentaNorm(nom);
    return al[k] = al[k] || { k, nom: String(nom || '?').trim(), kg: 0, ca: 0, obtenu: 0, vendu: 0, stock: 0, livre: 0 };
  };
  let caPrest = 0, caMp = 0, coutMp = 0, mpSansCout = 0;
  (D.lignes || []).forEach(l => {
    const type = l.type_produit || 'formule', q = _rentaN(l.quantite), m = _rentaN(l.montant_ligne);
    const periode = dans(dateV[l.vente_id]);
    if(type === 'formule'){
      const f = fiche(l.formule_nom), pdv = pdvV[l.vente_id];
      f.vendu += q;                                   // du début à aujourd'hui
      ventePdv[pdv] = (ventePdv[pdv] || 0) + q;
      if(periode){ f.kg += q; f.ca += m; }
    } else if(periode && type === 'prestation'){
      caPrest += m;
    } else if(periode && type === 'mp'){
      const c = _rentaN(l.cout_unitaire);
      caMp += m;
      if(c > 0) coutMp += q * c; else mpSansCout += m;
    }
  });

  // ── Livraisons : un point qui reçoit sans (presque) rien vendre dans l'appli
  // est un CLIENT (couvoir, élevage). Son aliment n'est dans aucune vente.
  const recu = {}, dette = {};
  const paye = l => l.statut_paiement === 'paye' ? _rentaN(l.montant_total)
    : Math.min(_rentaN(l.montant_total), _rentaN(l.montant_paye));
  const kgLiv = l => (_rentaN(l.qte_confirmee) || _rentaN(l.qte_envoyee)) * (_rentaN(l.poids_sac) || 25);
  (D.livraisons || []).filter(l => !l._interne).forEach(l => {
    const nom = l.pdv_dest_nom || '?';
    if(l.type_relation !== 'depot_vente'){
      const d = dette[nom] = dette[nom] || { nom, livre: 0, paye: 0, reste: 0, attente: 0, attenteF: 0 };
      const t = _rentaN(l.montant_total), p = paye(l);
      d.livre += t; d.paye += p; d.reste += t - p;
      if(l.statut === 'envoye'){ d.attente++; d.attenteF += t; }
    }
    if((!l.type_produit || l.type_produit === 'formule') && _rentaJour(l.date_livraison) >= P.debut){
      const r = recu[nom] = recu[nom] || { kg: 0, L: [] };
      r.kg += kgLiv(l); r.L.push(l);
    }
  });
  const clients = Object.keys(recu).filter(n => (D.auto || []).includes(n) || (ventePdv[n] || 0) < 0.2 * recu[n].kg);
  const liv = { f: 0, paye: 0, mat: 0, kg: 0 };
  clients.forEach(n => recu[n].L.forEach(l => {
    const kg = kgLiv(l);
    fiche(l.formule_nom).livre += kg;
    if(!dans(l.date_livraison)) return;
    const c = cout(l.formule_nom);
    liv.kg += kg; liv.f += _rentaN(l.montant_total); liv.paye += paye(l);
    if(c) liv.mat += kg * c.parKg;
  }));

  // ── Fabriqué et stock ──
  let lotsSansSacs = 0;
  (D.lots || []).filter(l => _rentaJour(l.date) >= P.debut).forEach(l => {
    const o = D.obtenu(l);
    if(!(o > 0)) lotsSansSacs++;
    fiche(l.formule_nom).obtenu += _rentaN(o);
  });
  (D.stock || []).forEach(s => {
    // Le stock d'un point « client » est déjà compté dans ce qu'on lui a livré.
    if(_rentaN(s.qte_disponible) && !clients.includes(s.pdv_nom)) fiche(s.formule_nom).stock += _rentaN(s.qte_disponible);
  });

  // ── Charges ──
  let variable = 0, fixe = 0, equip = 0, fraisPret = 0;
  const ecartees = [], gardees = [];
  const nbEch = (D.echeances || []).length || 12;
  (D.depenses || []).forEach(d => {
    const classe = _rentaClasse(d, D.idsFrais, D.choix), m = _rentaN(d.montant), ici = dans(d.date);
    // Équipement et frais de prêt servent plusieurs mois : on en compte une part par mois.
    if(classe === 'equipement') equip += m / RENTA_ETALE_EQUIP;
    if(classe === 'frais_pret' && _rentaJour(d.date) >= D.depuisPret) fraisPret += m / nbEch;
    if(classe !== 'normale'){ if(ici || classe === 'equipement') ecartees.push({ ...d, classe }); return; }
    if(!ici) return;
    gardees.push({ ...d, classe });
    if(RENTA_VARIABLES.includes(_rentaNorm(d.categorie))) variable += m; else fixe += m;
  });
  const moisS = s => String(s.mois || '').slice(0, 7);
  const salaires = (D.salaires || []).filter(s => P.mois.includes(moisS(s))).reduce((t, s) => t + _rentaN(s.montant), 0);
  const moisSansSalaire = P.mois.filter(m => !(D.salaires || []).some(s => moisS(s) === m));
  const direction = Math.max(0, _rentaN(D.direction));
  fixe += salaires + direction * nb;

  let kg = 0, ca = 0, mat = 0;
  const sansCout = [];
  Object.values(al).filter(f => f.kg > 0).forEach(f => {
    const c = cout(f.nom);
    kg += f.kg; ca += f.ca;
    if(c) mat += f.kg * c.parKg; else sansCout.push(f.nom);
  });
  const varKg = kg > 0 ? variable / kg : null, fixeKg = kg > 0 ? fixe / kg : null;

  // ── Gain par sac ──
  const sacs = [];
  (D.formules || []).forEach(f => {
    const k = _rentaNorm(f.nom), v = al[k] || {};
    if(!(v.kg > 0) && !coutP[k] && !coutR[k]) return;
    const ps = _rentaN(f.poids_sac) || 25, c = cout(f.nom, true), px = D.prix(f.nom) || {};
    const gain = p => (p > 0 && c) ? {
      prix: p * ps, matieres: c.parKg * ps, apresMat: (p - c.parKg) * ps,
      parSacEnPlus: varKg == null ? null : (p - c.parKg - varKg) * ps,
      net: varKg == null ? null : (p - c.parKg - varKg - fixeKg) * ps } : null;
    const moyenKg = v.kg > 0 ? v.ca / v.kg : 0;
    // Sans prix de gros saisi, on prend le prix moyen RÉEL des ventes, et on le dit.
    const cp = v.kg > 0 ? cout(f.nom) : null;
    sacs.push({ nom: f.nom, kg: v.kg || 0, ps, cout: c, laisse: cp ? v.ca - v.kg * cp.parKg : null, detail: gain(_rentaN(px.detail)),
                gros: gain(_rentaN(px.gros) || moyenKg), grosAbsent: !(_rentaN(px.gros) > 0),
                moyen: moyenKg ? moyenKg * ps : null });
  });
  sacs.sort((a, b) => b.kg - a.kg || a.nom.localeCompare(b.nom));

  // ── Résultat ──
  const margeAl = ca - mat, margeMp = caMp - mpSansCout - coutMp;
  const ventesSeules = margeAl + caPrest + margeMp - variable - fixe;
  const siNon = ventesSeules - liv.mat + liv.paye, siOui = ventesSeules - liv.mat + liv.f;
  // Seuil : ce qu'un kilo laisse une fois payés matières, sac, transport, énergie.
  const parKg = kg > 0 ? (margeAl - variable) / kg : 0;
  // L'aliment livré et pas payé est aussi à couvrir : sinon le seuil serait trop bas.
  const aCouvrir = Math.max(0, (fixe - caPrest - margeMp + liv.mat - liv.paye) / nb);
  const dues = (D.echeances || []).filter(e => e.statut !== 'paye')
    .sort((a, b) => _rentaJour(a.date_prevue).localeCompare(_rentaJour(b.date_prevue)));
  const retard = dues.filter(e => _rentaJour(e.date_prevue) < D.jour);
  const somme = L => L.reduce((s, e) => s + _rentaN(e.total), 0);
  const prochaine = dues.find(e => _rentaJour(e.date_prevue) >= D.jour);
  // Deux prêts en même temps : on additionne les échéances du même mois.
  const duMois = prochaine ? dues.filter(e => _rentaJour(e.date_prevue).slice(0, 7) === _rentaJour(prochaine.date_prevue).slice(0, 7)) : [];
  const mensualite = somme(duMois), interets = duMois.reduce((s, e) => s + _rentaN(e.interets), 0);
  if(!dues.length) fraisPret = 0;                       // prêt soldé : plus rien à étaler
  const etale = interets + fraisPret + equip;

  const impayes = { n: 0, f: 0 };
  (D.impayes || []).forEach(v => {
    const r = _rentaN(v.montant_total) - _rentaN(v.montant_paye);
    if(r > 0){ impayes.n++; impayes.f += r; }
  });
  return {
    nb, kg, ca, mat, margeAl, caPrest, caMp, margeMp, mpSansCout, variable, fixe, salaires, varKg, fixeKg,
    siOui, siNon, liv, clients, mensualite, interets, fraisPret, equip, direction,
    reelNon: siNon / nb - etale, reelOui: siOui / nb - etale, sansCout, moisSansSalaire, lotsSansSacs, sacs, ecartees, gardees, impayes,
    seuil: parKg > 0 ? aCouvrir / parKg : null,
    seuilPret: parKg > 0 ? (aCouvrir + mensualite) / parKg : null,
    dettes: Object.values(dette).filter(d => d.reste > 0 || d.attente).sort((a, b) => b.reste - a.reste),
    pret: { n: dues.length, reste: somme(dues), retard: retard.length, retardF: somme(retard),
            fin: dues.length ? dues[dues.length - 1].date_prevue : null },
    flux: Object.values(al).filter(f => f.obtenu || f.vendu || f.livre || f.stock)
      .map(f => ({ ...f, ecart: f.obtenu - f.vendu - f.livre - f.stock })).sort((a, b) => b.obtenu - a.obtenu)
  };
}

// ── Lecture ────────────────────────────────────────────────────────
// Réglages de la page (salaires de direction, classement des dépenses) : table
// lisible par l'admin SEUL — un salaire de direction ne doit pas se lire depuis
// gp_config, que toute l'équipe charge à la connexion.
async function _rentaReglages(){
  const { data, error } = await SB.from('gp_rentabilite_reglages').select('direction,choix').eq('admin_id', GP_ADMIN_ID).maybeSingle();
  if(error) return { direction: 0, choix: {}, erreur: error.message || String(error) };
  return { direction: _rentaN(data && data.direction), choix: (data && data.choix) || {}, erreur: '' };
}
async function _rentaGarder(){
  const { error } = await SB.from('gp_rentabilite_reglages').upsert({
    admin_id: GP_ADMIN_ID, direction: RENTA.direction, choix: RENTA.choix, updated_at: new Date().toISOString() }, { onConflict: 'admin_id' });
  if(error){ notify('Réglage non enregistré : ' + (error.message || error), 'r'); return false; }
  return true;
}

async function _rentaLire(nb){
  const jour = today(), periode = _rentaPeriode(jour, nb);
  const r = new Date(jour + 'T12:00:00Z'); r.setUTCDate(r.getUTCDate() - 60);
  const recent = r.toISOString().slice(0, 10), depuis = periode.debut < recent ? periode.debut : recent;
  const avant = n => { const d = new Date(periode.fin + 'T12:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n + 1); return d.toISOString().slice(0, 10); };
  const depuisEquip = avant(RENTA_ETALE_EQUIP), depuisDep = depuisEquip < periode.debut ? depuisEquip : periode.debut;
  const lire = (table, colonnes, filtre) => _impToutesPages(() => {
    const q = SB.from(table).select(colonnes).eq('admin_id', GP_ADMIN_ID);
    return filtre ? filtre(q) : q;
  }).catch(e => { throw new Error(table + ' : ' + (e && e.message || e)); });
  const [ventes, lots, stock, livraisons, depenses, salaires, frais, impayes, echeances, pdvs, reglages] = await Promise.all([
    lire('gp_ventes', 'id,date,point_vente', q => q.is('deleted_at', null).gte('date', periode.debut)),
    lire('gp_lots', 'id,date,formule_nom,qte_produite,cout_mp,sacs_detail,nb_sacs,poids_sac,kg_vrac', q => q.gte('date', depuis)),
    lire('gp_stock_produits_pdv', 'id,pdv_nom,formule_nom,qte_disponible'),
    lire('gp_livraisons_pdv', 'id,pdv_dest_id,pdv_dest_nom,formule_nom,type_produit,type_relation,qte_envoyee,qte_confirmee,poids_sac,montant_total,montant_paye,statut,statut_paiement,date_livraison'),
    lire('gp_depenses', 'id,date,categorie,description,montant', q => q.gte('date', depuisDep).lte('date', periode.fin)),
    lire('gp_salaires', 'id,mois,montant,depense_id'),
    lire('gp_achats_frais', 'id,depense_id'),
    lire('gp_ventes', 'id,montant_total,montant_paye', q => q.is('deleted_at', null).in('statut_paiement', ['partiel', 'impaye'])),
    lire('gp_emprunts_echeances', 'id,numero,date_prevue,interets,total,statut'),
    lire('gp_points_vente', '*'),
    _rentaReglages()
  ]);
  const lignes = await lignesDesVentes(ventes.map(v => v.id), 'id,vente_id,formule_nom,quantite,montant_ligne,type_produit,cout_unitaire');
  GP_PDV_LIST = pdvs.sort((a, b) => String(a.nom).localeCompare(String(b.nom)));   // _livInterne s'appuie dessus
  livraisons.forEach(l => { l._interne = _livInterne(l); });
  // Un salaire payé existe aussi en dépense : on garde la fiche de paie.
  const payes = new Set(salaires.map(s => s.depense_id).filter(Boolean));
  return {
    direction: reglages.direction, choix: reglages.choix, erreurReglages: reglages.erreur,
    auto: pdvs.filter(p => p.reception_auto).map(p => p.nom), depuisPret: avant(12),
    jour, periode, recent, ventes, lignes, lots, stock, livraisons, impayes, echeances, salaires,
    depenses: depenses.filter(d => !payes.has(d.id)),
    idsFrais: new Set(frais.map(f => f.depense_id).filter(Boolean)),
    formules: FORMULES_SADARI.slice(), obtenu: _lotObtenuKg,
    prix: nom => ({ gros: prixGrille(GP_PRIX_GROS, nom), detail: prixGrille(GP_PRIX, nom) }),
    theorique: nom => {
      const f = FORMULES_SADARI.find(x => _rentaNorm(x.nom) === _rentaNorm(nom));
      if(!f || typeof _maCoutTonne !== 'function') return null;
      const c = _maCoutTonne(f);
      return { parKg: c.mp / 1000, incomplet: c.sansPrix.length > 0 };
    }
  };
}

async function renderRentabilite(){
  const root = document.getElementById('rentabilite-content');
  if(!root) return;
  if(GP_ROLE !== 'admin'){ root.innerHTML = '<div class="card">Cette page est réservée à l\'administrateur.</div>'; return; }
  const seq = ++RENTA_SEQ;
  root.innerHTML = '<div style="padding:20px;color:var(--textm)">⏳ Calcul en cours…</div>';
  try{
    const D = await _rentaLire(RENTA_MOIS);
    if(seq !== RENTA_SEQ) return;
    RENTA = D;
    _rentaAfficher();
  }catch(e){
    if(seq !== RENTA_SEQ) return;
    // Un seul tableau manquant fausserait tout : on n'affiche rien de partiel.
    root.innerHTML = `<div class="card"><b style="color:var(--red)">Calcul impossible</b>
      <div style="margin:6px 0 12px;color:var(--text)">${_impEsc(e && e.message || e)}</div>
      <button class="btn btn-g" onclick="renderRentabilite()">Réessayer</button></div>`;
  }
}

function rentaMois(n){ RENTA_MOIS = n; renderRentabilite(); }
function rentaTarif(t){ RENTA_TARIF = t; if(RENTA) _rentaAfficher(); }
async function rentaDepense(id, classe){
  if(!RENTA) return;
  const avant = RENTA.choix;
  RENTA.choix = { ...avant, [id]: classe };
  _rentaAfficher();
  if(!await _rentaGarder()){ RENTA.choix = avant; _rentaAfficher(); }
}
async function rentaDirection(){
  const el = document.getElementById('rt-direction'), v = Number(String(el && el.value || '').replace(/\s/g, ''));
  if(!el || el.value.trim() === '' || !isFinite(v) || v < 0){ if(el) el.style.borderColor = 'var(--red)'; notify('Écris un montant par mois, ou 0.', 'r'); return; }
  const avant = RENTA.direction;
  RENTA.direction = Math.round(v);
  if(await _rentaGarder()) notify('Salaires de direction enregistrés ✓', 'gold'); else RENTA.direction = avant;
  _rentaAfficher();
}

// ── Affichage ──────────────────────────────────────────────────────
function _rentaF(n){ return n == null ? '—' : fmt(Math.round(n)) + ' F'; }
function _rentaKg(n){ return fmt(Math.round(n)) + ' kg'; }
function _rentaT(kg){ return kg == null ? '—' : (kg / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }).replace(/ /g, ' ') + ' t'; }
function _rentaCoul(n){ return n == null ? 'var(--textm)' : n < 0 ? 'var(--red)' : 'var(--green)'; }
function _rentaS(n){ return n > 1 ? 's' : ''; }
function _rentaLigne(lib, val, o){
  o = o || {};
  return `<div class="rt-l${o.fort ? ' rt-fort' : ''}"><span>${lib}${o.note ? `<small>${o.note}</small>` : ''}</span><b${o.coul ? ` style="color:${o.coul}"` : ''}>${val}</b></div>`;
}

const RENTA_CSS = `<style>
  #rentabilite-content{max-width:820px}
  .rt-l{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:9px 0;border-bottom:1px solid var(--border);font-size:14px;color:var(--text)}
  .rt-l>span:first-child{min-width:0;overflow-wrap:anywhere}
  .rt-l>b,.rt-act b{white-space:nowrap}
  .rt-l small,#rentabilite-content summary small{display:block;font-size:12px;color:var(--textm);font-weight:400;margin-top:2px}
  .rt-fort{font-weight:700}
  .rt-act{display:flex;align-items:center;gap:8px;flex-shrink:0}
  .rt-note{font-size:13px;line-height:1.5;color:var(--textm);padding:9px 0}
  .rt-haut{padding-top:0}
  #rentabilite-content details{border-bottom:1px solid var(--border)}
  #rentabilite-content summary{cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;color:var(--text);font-size:14px;list-style:none}
  #rentabilite-content summary::-webkit-details-marker{display:none}
  #rentabilite-content summary>span:first-child{position:relative;padding-left:18px;min-width:0}
  #rentabilite-content summary>span:first-child::before{content:'▸';position:absolute;left:0;color:var(--textm)}
  #rentabilite-content details[open]>summary>span:first-child::before{content:'▾'}
  #rentabilite-content details[open]{padding-bottom:8px}
  #rentabilite-content summary>b{white-space:nowrap}
  #rentabilite-content b.rt-gain{font-size:18px;white-space:nowrap}
  .rt-l select,.rt-l input{font-size:16px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--card2);color:var(--text)}
  .rt-dep{flex-direction:column;align-items:stretch;gap:8px}
  .rt-dep>div{display:flex;justify-content:space-between;gap:14px}.rt-dep>div>span{min-width:0;overflow-wrap:anywhere}.rt-dep b{white-space:nowrap}
  .rt-dep select{font-size:14px;width:100%}
  .rt-2{text-align:right;flex-shrink:0}.rt-2 small{display:block;font-size:12px;color:var(--textm);white-space:nowrap}
  .rt-btns{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}
  .rt-grille{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px}
  .rt-grille .econo-val{font-size:20px}
  .rt-grille .econo-lbl{font-size:12px}
  @media(min-width:700px){.rt-grille{grid-template-columns:repeat(4,1fr)}}
</style>`;

function _rentaSac(s, R){
  const gros = RENTA_TARIF === 'gros', g = s[gros ? 'gros' : 'detail'], c = s.cout, moyen = gros && s.grosAbsent && !!g;
  let d;
  if(!g){
    d = `<div class="rt-note">${!c ? 'Aucun lot et aucun prix de matières : coût inconnu.'
      : `Prix ${gros ? 'de gros' : 'de détail'} absent de ta grille de prix.`}</div>`;
  } else {
    const source = c.estime ? 'coût estimé avec la formule, aucun lot' + (c.incomplet ? ', et il manque des prix' : '')
      : `${c.lots} lot${_rentaS(c.lots)}${c.vieux ? ', aucun depuis 60 jours' : ' des 60 derniers jours'}`;
    d = _rentaLigne(moyen ? 'Prix moyen de tes ventes' : gros ? 'Prix de gros' : 'Prix de détail', _rentaF(g.prix), { note: moyen ? 'prix de gros pas encore saisi' : '' })
      + _rentaLigne('Matières premières', '− ' + _rentaF(g.matieres), { note: source })
      + _rentaLigne('1. Gain après matières', _rentaF(g.apresMat), { fort: 1 });
    if(g.net == null) d += '<div class="rt-note">Aucune vente sur la période : les charges ne peuvent pas être réparties.</div>';
    else d += _rentaLigne('Sac vide, transport, énergie', '− ' + _rentaF(R.varKg * s.ps))
      + _rentaLigne('Salaires et autres frais', '− ' + _rentaF(R.fixeKg * s.ps), { note: 'la même part par kilo pour tous les aliments' })
      + _rentaLigne('2. Gain net', _rentaF(g.net), { fort: 1, coul: _rentaCoul(g.net), note: s.ps === 50 ? `soit ${_rentaF(g.net / 2)} pour 25 kg` : '' })
      + `<div class="rt-note">Un sac vendu <b>en plus</b> rapporte ${_rentaF(g.parSacEnPlus)}, car les salaires ne bougent pas.${
          g.net < 0 && g.parSacEnPlus > 0 ? ' Il ne couvre pas toute sa part des salaires, mais il aide à les payer : l\'arrêter te ferait perdre de l\'argent.' : ''}${
          s.moyen && !moyen ? ` Prix moyen de tes ventes : ${_rentaF(s.moyen)} le sac.` : ''}</div>`;
  }
  if(s.laisse != null) d += _rentaLigne('Tout ce qu\'il a laissé sur la période', _rentaF(s.laisse), { note: 'après matières, à tes vrais prix de vente' });
  return `<details data-k="s:${_impEsc(s.nom)}"><summary><span><b>${_impEsc(s.nom)}</b><small>sac de ${fmt(s.ps)} kg · ${
      s.kg > 0 ? _rentaT(s.kg) + ' vendues' : 'rien vendu'}${c && c.estime ? ' · coût estimé' : ''}${moyen ? ' · au prix moyen' : ''}</small></span>
    <span class="rt-2"><b class="rt-gain" style="color:${_rentaCoul(g && g.net)}">${g && g.net != null ? _rentaF(g.net) : 'à compléter'}</b>${g ? `<small>après matières ${_rentaF(g.apresMat)}</small>` : ''}</span></summary>${d}</details>`;
}

function _rentaDep(d){
  return `<div class="rt-l rt-dep"><div><span>${_impEsc(d.description || d.categorie || 'Sans libellé')}<small>${_impEsc(fmtDate(_rentaJour(d.date)))}</small></span><b>${_rentaF(d.montant)}</b></div>
    <select aria-label="Classer cette dépense" onchange="rentaDepense('${_impEsc(d.id)}',this.value)">${
      Object.keys(RENTA_CLASSES).map(k => `<option value="${k}"${k === d.classe ? ' selected' : ''}>${RENTA_CLASSES[k]}</option>`).join('')}</select></div>`;
}

function _rentaAfficher(){
  const root = document.getElementById('rentabilite-content');
  if(!root || !RENTA) return;
  const ouverts = [...root.querySelectorAll('details[open][data-k]')].map(d => d.dataset.k);
  const R = _rentaCalcul(RENTA), n = R.nb, P = RENTA.periode, E = _impEsc, L = _rentaLigne, F = _rentaF, S = _rentaS;
  const nomMois = ym => _impMoisLisible(ym).toLowerCase();
  const gros = RENTA_TARIF === 'gros', attente = R.clients.length > 0 && R.siOui - R.siNon > 1;
  const noms = R.clients.map(E).join(' et ');
  const onglet = (actif, act, txt) => `<button class="btn btn-sm ${actif ? 'btn-g' : 'btn-out'}" aria-pressed="${actif}" onclick="${act}">${txt}</button>`;
  const total = (T, k) => T.reduce((s, x) => s + _rentaN(x[k]), 0);
  const parMontant = (a, b) => _rentaN(b.montant) - _rentaN(a.montant);

  const alertes = [];
  if(RENTA.erreurReglages) alertes.push(`Tes réglages (salaires de direction, dépenses classées) n'ont pas pu être lus : ${E(RENTA.erreurReglages)}`);
  if(R.moisSansSalaire.length) alertes.push(`Aucun salaire saisi pour ${R.moisSansSalaire.map(nomMois).join(', ')} : le gain affiché est trop beau.`);
  if(R.sansCout.length) alertes.push(`Coût inconnu pour ${R.sansCout.map(E).join(', ')} : le bénéfice affiché est trop beau.`);
  if(R.mpSansCout > 0) alertes.push(`${F(R.mpSansCout)} de matières revendues sans prix d'achat : leur gain n'est pas compté.`);

  const sansGros = R.sacs.filter(s => s.grosAbsent).map(s => E(s.nom));

  const ecart = R.ecartees.slice().sort(parMontant);
  const grosses = R.gardees.filter(d => _rentaN(d.montant) >= 50000).sort(parMontant);
  const payPret = total(ecart.filter(d => ['pret', 'frais_pret'].includes(d.classe) && _rentaJour(d.date) >= P.debut), 'montant');
  const apresPret = R.siNon / n - R.mensualite, benef = R.reelNon;
  const ecartKg = total(R.flux, 'ecart');

  root.innerHTML = RENTA_CSS + `
  <div class="rt-btns">${[3, 5, 12].map(m => onglet(RENTA_MOIS === m, `rentaMois(${m})`, m + ' mois')).join('')}</div>
  <div class="rt-note rt-haut">De ${nomMois(P.mois[0])} à ${nomMois(P.mois[n - 1])}. Le mois en cours n'est pas compté, il n'est pas fini.</div>
  ${alertes.map(a => `<div class="card" style="border-color:var(--red);color:var(--text);font-size:14px">⚠ ${a}</div>`).join('')}
  <div class="rt-grille">
    <div class="econo-box"><div class="econo-val" style="color:${_rentaCoul(benef)}!important;-webkit-text-fill-color:${_rentaCoul(benef)}!important">${F(benef)}</div><div class="econo-lbl">gain réel général, par mois</div></div>
    <div class="econo-box"><div class="econo-val" style="color:${_rentaCoul(apresPret)}!important;-webkit-text-fill-color:${_rentaCoul(apresPret)}!important">${F(apresPret)}</div><div class="econo-lbl">${R.mensualite ? 'reste en caisse par mois, échéance du prêt payée' : 'reste en caisse par mois'}</div></div>
    <div class="econo-box"><div class="econo-val">${_rentaT(R.kg / n)}</div><div class="econo-lbl">vendues par mois</div></div>
    <div class="econo-box"><div class="econo-val">${_rentaT(R.seuilPret)}</div><div class="econo-lbl">à vendre par mois pour tout payer${R.mensualite && R.seuil != null ? `, prêt compris (${_rentaT(R.seuil)} sans le prêt)` : ''}</div></div>
  </div>

  <div class="card"><div class="card-title">Gain par sac</div>
    <div class="rt-btns">${onglet(gros, "rentaTarif('gros')", 'Prix de gros')}${onglet(!gros, "rentaTarif('detail')", 'Prix de détail')}</div>
    <div class="rt-note rt-haut">Le grand chiffre est le gain net : ce qu'il reste une fois payées les matières et la part de frais. Dessous, en petit, le gain après matières. Touche un aliment pour voir le détail.</div>
    ${gros && sansGros.length ? `<div class="rt-note rt-haut" style="color:var(--text)">⚠ <b>Prix de gros pas saisi</b> pour ${sansGros.join(', ')}. Le gain est calculé avec le prix moyen de tes ventes.</div>` : ''}
    ${R.sacs.map(s => _rentaSac(s, R)).join('') || '<div class="rt-note">Aucun lot ni aucune vente sur la période.</div>'}
  </div>

  <div class="card"><div class="card-title">3. Gain réel général, par mois</div>
    <div class="rt-note rt-haut">Toute l'usine ensemble, à tes vrais prix de vente. Rien n'est réparti entre les aliments : c'est le chiffre le plus juste.</div>
    ${L('Aliment vendu', F(R.ca / n), { note: R.kg ? `${F(R.ca / R.kg)} le kilo en moyenne` : '' })}
    ${L('Matières de cet aliment', '− ' + F(R.mat / n), { note: R.kg ? `${F(R.mat / R.kg)} le kilo` : '' })}
    ${L('Prestations', F(R.caPrest / n))}
    ${L('Gain sur matières revendues', F(R.margeMp / n), { coul: R.margeMp < 0 ? 'var(--red)' : '' })}
    ${L('Salaires', '− ' + F(R.salaires / n))}
    <div class="rt-l"><span>Salaires de direction<small>ceux que tu ne saisis pas dans Salaires, par mois ; la caisse n'est pas touchée</small></span>
      <span class="rt-act"><input id="rt-direction" inputmode="numeric" style="width:100px;text-align:right" aria-label="Salaires de direction par mois" value="${R.direction || ''}" placeholder="0"><button class="btn btn-g btn-sm" onclick="rentaDirection()">OK</button></span></div>
    ${L('Sac vide, transport, énergie', '− ' + F(R.variable / n))}
    ${L('Autres frais', '− ' + F((R.fixe - R.salaires) / n - R.direction))}
    ${R.clients.length ? L(`Matières parties chez ${noms}`, '− ' + F(R.liv.mat / n), { note: 'aliment livré, jamais enregistré en vente' }) + L('Ce qu\'ils ont payé', F(R.liv.paye / n)) : ''}
    ${R.interets ? L('Intérêts du prêt', '− ' + F(R.interets)) : ''}
    ${R.fraisPret ? L('Frais du prêt', '− ' + F(R.fraisPret), { note: 'étalés sur la durée du prêt' }) : ''}
    ${R.equip ? L('Équipement', '− ' + F(R.equip), { note: 'étalé sur 3 ans' }) : ''}
    ${L('Gain réel général', F(R.reelNon), { fort: 1, coul: _rentaCoul(R.reelNon) })}
    ${attente ? L(`Si ${noms} payai${R.clients.length > 1 ? 'en' : ''}t tout`, F(R.reelOui), { fort: 1, coul: _rentaCoul(R.reelOui) }) : ''}
    ${R.mensualite ? `<div class="rt-note">L'échéance du prêt est de ${F(R.mensualite)}. Presque tout rembourse ta dette : ce n'est pas une perte, mais l'argent sort. Après l'avoir payée, il reste ${F(apresPret)} par mois en caisse${attente ? `, ou ${F(R.siOui / n - R.mensualite)} si ${noms} payai${R.clients.length > 1 ? 'en' : ''}t tout` : ''}.</div>` : ''}
    <details data-k="ecart"><summary><span><b>${ecart.length} dépense${S(ecart.length)} à part</b><small>prêt, équipement, frais déjà dans le prix des matières</small></span><b>${F(total(ecart, 'montant'))}</b></summary>
      <div class="rt-note">Mal rangée ? Choisis « Frais normal » ou une autre case.</div>
      ${ecart.map(_rentaDep).join('')}</details>
    <details data-k="grosses"><summary><span><b>${grosses.length} grosse${S(grosses.length)} dépense${S(grosses.length)} comptée${S(grosses.length)}</b><small>50 000 F et plus ; classe à part un achat exceptionnel</small></span><b>${F(total(grosses, 'montant'))}</b></summary>
      ${grosses.map(_rentaDep).join('')}</details>
  </div>

  <div class="card"><div class="card-title">Qui te doit de l'argent</div>
    ${R.dettes.map(d => L(E(d.nom), F(d.reste), { coul: d.reste > 0 ? 'var(--red)' : '',
      note: `livré ${F(d.livre)} · payé ${F(d.paye)}${d.attente ? ` · ${d.attente} livraison${S(d.attente)} jamais confirmée${S(d.attente)} (${F(d.attenteF)})` : ''}` })).join('')}
    ${L('Clients', F(R.impayes.f), { coul: R.impayes.f > 0 ? 'var(--red)' : '', note: `${R.impayes.n} vente${S(R.impayes.n)} non soldée${S(R.impayes.n)}` })}
    <div class="rt-note">Tout ce qui reste dû depuis le début, pas seulement sur la période.</div>
    <div class="rt-btns"><button class="btn btn-out btn-sm" onclick="showGP('impayes')">Voir les clients</button><button class="btn btn-out btn-sm" onclick="showGP('distribution')">Voir les livraisons</button></div>
  </div>

  ${R.pret.n ? `<div class="card"><div class="card-title">Le prêt</div>
    ${R.mensualite ? L('À payer chaque mois', F(R.mensualite)) : ''}
    ${L('Reste à payer', F(R.pret.reste), { note: `${R.pret.n} échéance${S(R.pret.n)}, jusqu'au ${fmtDate(_rentaJour(R.pret.fin))}` })}
    ${R.pret.retard ? L(`${R.pret.retard} échéance${S(R.pret.retard)} passée${S(R.pret.retard)}, non pointée${S(R.pret.retard)}`, F(R.pret.retardF), { coul: 'var(--red)' }) : ''}
    ${payPret ? `<div class="rt-note">${F(payPret)} de dépenses liées au prêt (paiements, dépôt, frais) sont déjà saisis sur la période. Vérifie avec le relevé avant de payer une échéance dans l'appli, sinon l'argent sortirait deux fois de la caisse.</div>` : ''}
    <div class="rt-btns"><button class="btn btn-out btn-sm" onclick="showGP('emprunts')">Voir l'emprunt</button></div></div>` : ''}

  <div class="card"><div class="card-title">Où passe l'aliment fabriqué</div>
    <div class="rt-note rt-haut">Du ${fmtDate(P.debut)} à aujourd'hui.</div>
    ${L('Sorti de la fabrication', _rentaKg(total(R.flux, 'obtenu')))}
    ${L('Vendu', '− ' + _rentaKg(total(R.flux, 'vendu')))}
    ${R.clients.length ? L(`Livré à ${noms}`, '− ' + _rentaKg(total(R.flux, 'livre'))) : ''}
    ${L('En stock aujourd\'hui', '− ' + _rentaKg(total(R.flux, 'stock')))}
    ${L(ecartKg < 0 ? 'Sorti en plus du fabriqué' : 'Sans explication', _rentaKg(Math.abs(ecartKg)), { fort: 1 })}
    <details data-k="flux"><summary><span><b>Par aliment</b><small>ce qui manque ou dépasse pour chacun</small></span></summary>
      ${R.flux.map(f => L(E(f.nom), (f.ecart < -0.5 ? '− ' : '') + _rentaKg(Math.abs(f.ecart)), { note: `fabriqué ${fmt(Math.round(f.obtenu))} · vendu ${fmt(Math.round(f.vendu))}${f.livre ? ' · livré ' + fmt(Math.round(f.livre)) : ''} · stock ${fmt(Math.round(f.stock))}` })).join('')}</details>
    <div class="rt-note">Le stock du ${fmtDate(P.debut)} n'est pas connu. Un chiffre négatif veut souvent dire que ce vieux stock a été vendu.${
      R.lotsSansSacs ? ` ${R.lotsSansSacs} lot${S(R.lotsSansSacs)} sans sacs saisis : compté${S(R.lotsSansSacs)} pour 0 kg.` : ''}</div>
  </div>`;
  root.querySelectorAll('details[data-k]').forEach(d => { if(ouverts.includes(d.dataset.k)) d.open = true; });
}

if(typeof PAGE_RENDERERS !== 'undefined'){
  PAGE_RENDERERS.rentabilite = function(){ renderRentabilite(); };
}
