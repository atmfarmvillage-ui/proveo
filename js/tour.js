// ══════════════════════════════════════════════════════════════════
// PROVENDA — SADARI TOUR (Lot 1 : calendrier, fiche de visite, raisons,
// tableau de bord)
//
// Demande du DG (13/12/2026) : prendre en 2027 tout le marché de l'aliment
// lapin et poisson. Chaque lundi on visite une ferme, chaque dimanche on publie
// la vidéo. Le cycle tourne sur 4 semaines :
//   A  éleveur de lapin qui n'utilise pas SADARI (on écoute, on propose un essai)
//   B  éleveur de lapin client (ses chiffres, sa carte de fidélité, son cadeau)
//   D  pisciculteur
//   C  retour chez l'éleveur de l'essai, 7 semaines après la visite A
// Le premier mois n'a pas encore d'essai à revoir : la semaine 4 est une B.
//
// Le guide papier est dans D:\EDEN\...\Marketing\SADARI Tour 2027 ; les
// questions ci-dessous sont les mêmes, dans le même ordre.
//
// Ce qui vaut de l'or ici, ce sont les RAISONS des refus (« Objections ») :
// au bout de deux mois, on sait si on perd sur le prix, la distance ou la
// qualité. Le tableau de bord les classe.
//
// Table : gp_tour_visites (SQL donné dans le chat, pas de fichier).
// Lot 2 (fait) : pesées de départ/retour, lot témoin, sacs offerts sortis du
// stock du point de vente, bilan des essais.
// Lot 3 (fait) : clients gagnés lus dans les VENTES (fiche reliée ou même
// téléphone), clients venus par une vidéo, sac offert au parrain.
// ══════════════════════════════════════════════════════════════════

const TOUR_DEBUT = '2027-01-04';      // premier lundi du SADARI Tour 2027
const TOUR_NB_SEMAINES = 52;
const TOUR_RETOUR_SEMAINES = 7;       // l'essai d'une visite A se repèse 7 semaines plus tard

const TOUR_TYPES = {
  A: { ic: '🐇', lbl: 'Lapin — non-client', guide: 'A' },
  B: { ic: '🎁', lbl: 'Lapin — client SADARI', guide: 'B' },
  C: { ic: '⚖️', lbl: "Retour d'essai", guide: 'C' },
  D: { ic: '🐟', lbl: 'Pisciculteur', guide: 'D' },
};

// Lundis fériés au Togo en 2027 : la visite passe au mardi.
const TOUR_FERIES = {
  '2027-03-29': 'Lundi de Pâques',
  '2027-05-17': 'Lundi de Pentecôte',
  '2027-06-21': 'Journée des martyrs',
  '2027-11-01': 'Toussaint',
};

const TOUR_RAISONS = ['Prix', 'Disponibilité / distance', 'Qualité du granulé', 'Croissance lente',
  'Santé (diarrhée, morts)', 'Habitude / fidélité', 'Ne connaît pas SADARI', 'Crédit / paiement', 'Autre'];

const TOUR_QUESTIONS = {
  A: [
    "Comment avez-vous commencé l'élevage de lapin ?",
    "Combien de lapines et de mâles avez-vous aujourd'hui ?",
    'Quel aliment donnez-vous, et depuis quand ?',
    "Qu'est-ce que vous aimez dans cet aliment ?",
    "Qu'est-ce qui vous manque, ou qui vous gêne ?",
    "Où l'achetez-vous, et à combien le sac ?",
    "Avez-vous déjà entendu parler de SADARI ? Qu'en avez-vous entendu ?",
    "Qu'est-ce qui vous ferait changer d'aliment ?",
  ],
  B: [
    'Depuis quand donnez-vous SADARI à vos lapins ?',
    "Qu'est-ce que vous utilisiez avant, et pourquoi avez-vous changé ?",
    "Qu'est-ce qui a changé depuis ? Donnez-moi un exemple.",
    'Combien de lapereaux sevrez-vous par portée ?',
    'Combien vendez-vous un lapin, et à quel âge ?',
    'Y a-t-il une chose que SADARI devrait améliorer ?',
    'Que diriez-vous à un éleveur qui hésite ?',
  ],
  C: [
    "Qu'avez-vous vu depuis notre visite ?",
    'Allez-vous continuer avec SADARI ?',
    'Pourquoi ?',
    'Combien de sacs vous faudrait-il par mois ?',
    'Où préférez-vous acheter ?',
  ],
  D: [
    'Comment avez-vous commencé la pisciculture ?',
    'Quels poissons élevez-vous (tilapia, silure…) et dans quoi (étang, bassin, bac) ?',
    'Combien de poissons, et en combien de temps arrivent-ils à la taille de vente ?',
    'Quel aliment donnez-vous, combien de fois par jour, et à quel prix ?',
    "Qu'est-ce qui vous gêne avec cet aliment ?",
    'À combien vendez-vous le kilo de poisson, et à qui ?',
    "Qu'est-ce qui vous ferait essayer un autre aliment ?",
  ],
};

// ── Fonctions pures (testées en Node) ─────────────────────────────

function tourAjouterJours(iso, n){
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Le type de la semaine i (0 = première) : A, B, D, puis C dès qu'une A a
// 7 semaines ; avant, la 4e semaine est une B.
function tourTypeSemaine(i){
  const k = i % 4;
  if(k === 0) return 'A';
  if(k === 1) return 'B';
  if(k === 2) return 'D';
  return i >= TOUR_RETOUR_SEMAINES ? 'C' : 'B';
}

function tourCalendrier(debut, n){
  const out = [];
  for(let i = 0; i < n; i++){
    const lundi = tourAjouterJours(debut, 7 * i);
    const type = tourTypeSemaine(i);
    out.push({
      semaine: i + 1,
      lundi,
      dimanche: tourAjouterJours(lundi, 6),
      type,
      // La semaine A dont on repèse l'essai (numéro de semaine), pour une C.
      retourDe: type === 'C' ? i + 1 - TOUR_RETOUR_SEMAINES : null,
      ferie: TOUR_FERIES[lundi] || null,
    });
  }
  return out;
}

// La semaine qui contient une date (du lundi au dimanche), ou null.
function tourSemaineDe(iso, cal){
  const d = String(iso || '').slice(0, 10);
  return (cal || []).find(s => d >= s.lundi && d <= s.dimanche) || null;
}

// La semaine à afficher en tête : celle en cours, sinon la prochaine,
// sinon la dernière.
function tourSemaineCourante(aujourdhui, cal){
  if(!cal || !cal.length) return null;
  return cal.find(s => s.dimanche >= aujourdhui) || cal[cal.length - 1];
}

function tourBilan(visites){
  const faites = (visites || []).filter(v => v.statut === 'faite');
  const parType = { A: 0, B: 0, C: 0, D: 0 };
  const raisons = {};
  TOUR_RAISONS.forEach(r => { raisons[r] = 0; });
  const paroles = [];
  let essaisProposes = 0, essaisAcceptes = 0, autorisations = 0;
  let videos = 0, vues = 0, messages = 0, sacs = 0;
  faites.forEach(v => {
    if(parType[v.type] != null) parType[v.type]++;
    if(v.essai_propose) essaisProposes++;
    if(v.essai_accepte) essaisAcceptes++;
    if(v.autorisation) autorisations++;
    (Array.isArray(v.objections) ? v.objections : []).forEach(o => {
      const c = TOUR_RAISONS.includes(o && o.cat) ? o.cat : 'Autre';
      raisons[c]++;
      if(o && o.texte) paroles.push({ cat: c, texte: o.texte, eleveur: v.eleveur_nom, date: v.date_prevue });
    });
    if(v.video_url){ videos++; vues += Number(v.vues) || 0; messages += Number(v.messages_wa) || 0; sacs += Number(v.sacs_video) || 0; }
  });
  const classement = Object.keys(raisons).map(k => ({ cat: k, n: raisons[k] }))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  paroles.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { faites: faites.length, parType, classement, paroles, essaisProposes, essaisAcceptes,
           autorisations, videos, vues, messages, sacs };
}

// ── Étape 2 : résultat d'un essai ────────────────────────────────
// Départ et retour = { nb, kg } (nombre d'animaux pesés, poids TOTAL en kg).
// Le poids moyen se compare, pas le total : des animaux morts entre les deux
// pesées feraient baisser le total sans rien dire de la croissance.
function _tourNombres(x){
  if(!x) return x;
  const n = v => (v === '' || v == null) ? null : parseFloat(String(v).replace(',', '.'));
  return { nb: n(x.nb), kg: n(x.kg) };
}
function tourResultatEssai(dep, ret){
  const moy = x => (x && Number(x.nb) > 0 && Number(x.kg) > 0) ? Number(x.kg) / Number(x.nb) : null;
  const md = moy(_tourNombres(dep)), mr = moy(_tourNombres(ret));
  const r2 = x => x == null ? null : Math.round(x * 1000) / 1000;
  return {
    moyDepart: r2(md), moyRetour: r2(mr),
    gain: (md != null && mr != null) ? r2(mr - md) : null,
    gainPct: (md != null && mr != null) ? Math.round(100 * (mr - md) / md) : null,
    morts: (dep && ret && Number(_tourNombres(dep).nb) > 0 && _tourNombres(ret).nb != null && !Number.isNaN(_tourNombres(ret).nb)) ? Math.max(0, _tourNombres(dep).nb - _tourNombres(ret).nb) : null,
  };
}

// Les essais terminés : une visite C reliée à sa visite de départ.
function tourBilanEssais(visites){
  const parId = {};
  (visites || []).forEach(v => { parId[v.id] = v; });
  const out = [];
  (visites || []).forEach(c => {
    if(c.type !== 'C' || c.statut !== 'faite' || !c.essai_de) return;
    const a = parId[c.essai_de];
    if(!a) return;
    const sadari = tourResultatEssai({ nb: a.essai_nb, kg: a.essai_kg }, { nb: c.retour_nb, kg: c.retour_kg });
    const temoin = tourResultatEssai({ nb: a.temoin_nb, kg: a.temoin_kg }, { nb: c.temoin_retour_nb, kg: c.temoin_retour_kg });
    if(sadari.gain == null) return;
    out.push({ eleveur: a.eleveur_nom, espece: a.espece, depart: a.date_prevue, retour: c.date_prevue, sadari, temoin,
               ecart: (temoin.gain != null) ? Math.round((sadari.gain - temoin.gain) * 1000) / 1000 : null,
               continue: /oui/i.test(((c.reponses || []).find(x => /continuer/i.test(x.q)) || {}).r || '') });
  });
  return out.sort((x, y) => String(y.retour).localeCompare(String(x.retour)));
}

// Les sacs offerts pendant les essais (ceux réellement sortis du stock).
function tourSacsOfferts(visites){
  let sacs = 0, kg = 0;
  (visites || []).forEach(v => (Array.isArray(v.sacs_offerts) ? v.sacs_offerts : []).forEach(e => {
    if(e && e.sorti){ sacs += Number(e.sacs) || 0; kg += (Number(e.sacs) || 0) * (Number(e.poids_sac) || 0); }
  }));
  return { sacs, kg };
}

// ── Étape 3 : ce que les visites ont rapporté, lu dans les VENTES ────────
// Rien n'est déclaré à la main : on regarde les ventes enregistrées en caisse.

function _tourTel8(t){ const d = String(t || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-8) : ''; }

// Le client d'une visite : celui qu'on a relié dans la fiche, sinon celui dont
// le téléphone finit par les mêmes 8 chiffres (la caissière le crée souvent
// au premier achat, sans savoir qu'il a été visité).
function tourClientDeVisite(v, clients){
  if(v && v.client_id){
    const c = (clients || []).find(x => String(x.id) === String(v.client_id));
    if(c) return c;
  }
  const t = _tourTel8(v && v.telephone);
  if(!t) return null;
  return (clients || []).find(x => _tourTel8(x.telephone || x.tel || x.whatsapp) === t) || null;
}

function _tourAchatsDepuis(clientId, depuis, ventes){
  const vs = (ventes || []).filter(x => String(x.client_id) === String(clientId) && !x.deleted_at && String(x.date || '') >= String(depuis || ''));
  vs.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { achats: vs.length, kg: vs.reduce((t, x) => t + (Number(x.qte_vendue) || 0), 0),
           montant: vs.reduce((t, x) => t + (Number(x.montant_total) || 0), 0), premier: vs.length ? vs[0].date : null };
}

// Pour chaque visite faite : son client et ses achats DEPUIS la visite.
// « Gagné » = un éleveur qui n'était pas client (A, D) et qui a acheté depuis.
function tourConversions(visites, ventes, clients){
  const out = {};
  (visites || []).forEach(v => {
    if(v.statut !== 'faite') return;
    const c = tourClientDeVisite(v, clients);
    const a = c ? _tourAchatsDepuis(c.id, v.date_prevue, ventes) : { achats: 0, kg: 0, montant: 0, premier: null };
    out[v.id] = Object.assign({ client: c || null, gagne: (v.type === 'A' || v.type === 'D') && v.aliment_actuel !== 'sadari' && a.achats > 0 }, a);
  });
  return out;
}

// Les clients gagnés, comptés une fois chacun (un éleveur revu au retour
// d'essai n'est pas gagné deux fois).
function tourGagnes(visites, conv){
  const vus = {};
  (visites || []).forEach(v => {
    const k = conv[v.id];
    if(!k || !k.gagne || !k.client) return;
    const id = String(k.client.id);
    if(!vus[id]) vus[id] = { client: k.client, kg: k.kg, montant: k.montant, achats: k.achats, visite: v };
  });
  return Object.values(vus);
}

// Ce qu'a rapporté une vidéo : les achats des clients qui ont dit « je viens
// de la vidéo », depuis sa date de publication.
function tourVentesVideo(v, ventes){
  const ids = Array.isArray(v && v.video_clients) ? v.video_clients : [];
  const depuis = (v && (v.video_date || v.date_prevue)) || '';
  return ids.reduce((t, id) => {
    const a = _tourAchatsDepuis(id, depuis, ventes);
    t.clients += 1; t.achats += a.achats; t.kg += a.kg; t.montant += a.montant; return t;
  }, { clients: 0, achats: 0, kg: 0, montant: 0 });
}

// Parrainage : un sac offert au client qui a amené l'éleveur, dès que
// l'éleveur a acheté. Rend les sacs à offrir et ceux déjà donnés.
function tourParrainages(visites, conv){
  const out = [];
  (visites || []).forEach(v => {
    if(!v.parrain_client_id || v.statut !== 'faite') return;
    const k = conv[v.id];
    out.push({ visite: v, parrainId: v.parrain_client_id, filleulAchete: !!(k && k.achats > 0),
               donne: !!(v.parrainage_sac && v.parrainage_sac.sorti) });
  });
  return out;
}

if(typeof module !== 'undefined' && module.exports){
  module.exports = { tourClientDeVisite, tourConversions, tourGagnes, tourVentesVideo, tourParrainages, tourResultatEssai, tourBilanEssais, tourSacsOfferts, tourAjouterJours, tourTypeSemaine, tourCalendrier, tourSemaineDe, tourSemaineCourante, tourBilan,
                     TOUR_QUESTIONS, TOUR_RAISONS };
}

// ── État de la page ───────────────────────────────────────────────

var TOUR_VISITES = [];
var TOUR_ONGLET = 'cal';
var TOUR_FICHE = null;        // la visite en cours d'édition (copie)
var TOUR_VENTES = [];         // ventes des clients concernés (étape 3)
var TOUR_VENTES_ERR = '';     // si elles n'ont pas pu être lues, on le DIT

function _tourEsc(x){
  return String(x == null ? '' : x)
    .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function _tourDate(iso){ return iso ? (typeof fmtDate === 'function' ? fmtDate(iso) : iso) : '—'; }
function _tourAujourdhui(){ return (typeof today === 'function') ? today() : new Date().toISOString().slice(0, 10); }
function _tourUuid(){
  return (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}

async function _tourCharger(){
  // Page par page : avec `.limit(1000)` du plus ancien au plus récent, les
  // NOUVELLES visites disparaissaient les premières.
  const data = await _impToutesPages(() => SB.from('gp_tour_visites').select('*')
    .eq('admin_id', GP_ADMIN_ID).is('deleted_at', null)
    .order('date_prevue', { ascending: true }));
  TOUR_VISITES = data || [];
  await _tourChargerVentes();
}

// Les ventes des seuls clients concernés (visités, venus d'une vidéo,
// parrains), depuis la première visite. Une erreur ici n'empêche pas la page
// de s'ouvrir, mais elle s'affiche : un « 0 client gagné » faux serait pire.
async function _tourChargerVentes(){
  TOUR_VENTES = []; TOUR_VENTES_ERR = '';
  const ids = new Set();
  let depuis = '';
  TOUR_VISITES.forEach(v => {
    if(v.statut !== 'faite') return;
    const c = tourClientDeVisite(v, GP_CLIENTS);
    if(c) ids.add(String(c.id));
    (Array.isArray(v.video_clients) ? v.video_clients : []).forEach(x => ids.add(String(x)));
    if(!depuis || v.date_prevue < depuis) depuis = v.date_prevue;
  });
  if(!ids.size) return;
  try{
    const liste = [...ids];
    for(let i = 0; i < liste.length; i += 100){
      for(let from = 0; ; from += 1000){
        const { data, error } = await SB.from('gp_ventes').select('id,client_id,date,montant_total,qte_vendue,deleted_at')
          .eq('admin_id', GP_ADMIN_ID).in('client_id', liste.slice(i, i + 100)).is('deleted_at', null)
          .gte('date', depuis).order('id', { ascending: true }).range(from, from + 999);
        if(error) throw error;
        TOUR_VENTES = TOUR_VENTES.concat(data || []);
        if(!data || data.length < 1000) break;
      }
    }
  }catch(e){
    TOUR_VENTES_ERR = (e && e.message) || String(e);
  }
}

function _tourTableManque(e){
  const m = String((e && (e.message || e.code)) || '');
  return /gp_tour_visites/.test(m) && /(does not exist|schema cache|not find)/i.test(m) || (e && (e.code === '42P01' || e.code === 'PGRST205'));
}

async function renderTour(){
  const box = document.getElementById('tour-content');
  if(!box) return;
  box.innerHTML = '<div class="page-sub">Chargement…</div>';
  try{
    if(!GP_CLIENTS.length && typeof loadClients === 'function') await loadClients();
    await _tourCharger();
  }catch(e){
    box.innerHTML = `<div class="card" style="border-left:4px solid var(--red)">
      <div class="card-title"><div class="ct-left"><span>⚠️ Le SADARI Tour ne peut pas s'ouvrir</span></div></div>
      <div style="font-size:13px">${_tourTableManque(e)
        ? "La table <b>gp_tour_visites</b> n'existe pas encore dans la base. Il faut passer le SQL de création une fois."
        : 'Raison : ' + _tourEsc((e && e.message) || e)}</div></div>`;
    return;
  }
  _tourAfficher();
}

function _tourAfficher(){
  const box = document.getElementById('tour-content');
  if(!box) return;
  const cal = tourCalendrier(TOUR_DEBUT, TOUR_NB_SEMAINES);
  const auj = _tourAujourdhui();
  const cour = tourSemaineCourante(auj, cal);
  const ong = (k, lbl) => `<button class="btn ${TOUR_ONGLET === k ? 'btn-g' : 'btn-out'} btn-sm" onclick="tourOnglet('${k}')">${lbl}</button>`;
  box.innerHTML = _tourCarteSemaine(cour, cal, auj)
    + '<div id="tour-rappel"></div>'
    + `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:14px 0 10px">
        ${ong('cal', '📅 Calendrier')}${ong('visites', '📝 Visites faites')}${ong('bord', '📊 Tableau de bord')}
        <button class="btn btn-out btn-sm" style="margin-left:auto" onclick="tourOuvrirFiche(null)">➕ Nouvelle visite</button>
      </div>`
    + (TOUR_ONGLET === 'visites' ? _tourVueVisites() : TOUR_ONGLET === 'bord' ? _tourVueBord() : _tourVueCalendrier(cal, cour));
  _tourAfficherRappel();
}

// ── Étape 4 : le rappel du vendredi ──────────────────────────────
// L'envoi part du serveur (pg_cron, vendredi 7 h, SQL donné dans le chat).
// Chaque téléphone doit l'accepter une fois : le bouton est ICI parce que
// celui de Configuration est invisible pour un commercial.
async function _tourAfficherRappel(){
  const z = document.getElementById('tour-rappel');
  if(!z || typeof pushIsSupported !== 'function') return;
  let html;
  if(!pushIsSupported()) html = "🔕 Ce téléphone ou ce navigateur ne reçoit pas les rappels. Sur iPhone, ajoutez d'abord PROVENDA à l'écran d'accueil.";
  else if(pushGetStatus() === 'denied') html = '🔕 Les notifications sont bloquées : autorisez-les dans les réglages du navigateur pour recevoir le rappel du vendredi.';
  else if(pushGetStatus() === 'granted' && await pushEnBase()) html = `🔔 Rappel activé sur cet appareil : chaque vendredi à 7 h, la visite du lundi.
      <button class="btn btn-out btn-sm" onclick="tourTesterRappel()">Envoyer un essai</button>
      <button class="btn btn-out btn-sm" onclick="tourActiverRappel(true)">Refaire l'abonnement</button> <span id="tour-essai"></span>`;
  else html = '🔔 Recevoir chaque vendredi à 7 h la visite du lundi ? <button class="btn btn-g btn-sm" onclick="tourActiverRappel()">Activer le rappel</button>';
  z.innerHTML = `<div style="font-size:12px;color:var(--textm);margin:8px 2px 0">${html}</div>`;
}

async function tourActiverRappel(refaire){
  await pushEnable({ refaire: !!refaire });          // dit lui-même ce qui ne va pas
  await _tourAfficherRappel();
}

async function tourTesterRappel(){
  const z = document.getElementById('tour-essai');
  if(z) z.textContent = 'Envoi…';
  const r = await pushTester();
  const txt = r.erreur ? `❌ L'essai n'est pas parti : ${r.erreur}`
    : r.sent > 0 ? `✅ Envoyé à ${r.sent} appareil(s)${r.failed ? `, échec sur ${r.failed} autre(s)` : ''}. La notification doit apparaître.`
    : r.total > 0 ? "❌ Échec : touchez « Refaire l'abonnement », puis réessayez."
    : "❌ Aucun appareil abonné à votre compte : touchez « Refaire l'abonnement ».";
  if(z) z.textContent = txt;
}

function tourOnglet(k){ TOUR_ONGLET = k; _tourAfficher(); }

function _tourVisitesSemaine(s){
  return TOUR_VISITES.filter(v => v.date_prevue >= s.lundi && v.date_prevue <= s.dimanche);
}

// La visite A (avec essai accepté) que la semaine C doit revoir.
function _tourVisiteARevoir(s, cal){
  if(!s || s.type !== 'C' || !s.retourDe) return null;
  const sa = cal[s.retourDe - 1];
  if(!sa) return null;
  return _tourVisitesSemaine(sa).find(v => v.essai_accepte) || _tourVisitesSemaine(sa).find(v => v.type === 'A') || null;
}

function _tourBadgeStatut(v){
  const m = { prevue: ['bdg-b', 'prévue'], faite: ['bdg-g', 'faite'], reportee: ['bdg-gold', 'reportée'], annulee: ['bdg-r', 'annulée'] };
  const x = m[v.statut] || ['bdg-b', v.statut || '?'];
  return `<span class="badge ${x[0]}" style="font-size:10px">${x[1]}</span>`;
}

function _tourCarteSemaine(s, cal, auj){
  if(!s) return '';
  const t = TOUR_TYPES[s.type];
  const vs = _tourVisitesSemaine(s);
  const avant = auj < TOUR_DEBUT;
  const revoir = _tourVisiteARevoir(s, cal);
  const lignes = vs.length
    ? vs.map(v => `<div style="display:flex;align-items:center;gap:8px;margin-top:6px">
          ${_tourBadgeStatut(v)} <b>${_tourEsc(v.eleveur_nom || '—')}</b>
          <span style="color:var(--textm);font-size:12px">${_tourEsc(v.localite || '')}</span>
          <button class="btn btn-g btn-sm" style="margin-left:auto" onclick="tourOuvrirFiche('${v.id}')">${v.statut === 'faite' ? 'Ouvrir' : 'Commencer la visite'}</button></div>`).join('')
    : `<div style="margin-top:8px;color:var(--textm);font-size:13px">Aucune ferme choisie pour cette semaine.</div>
       <button class="btn btn-g btn-sm" style="margin-top:8px" onclick="tourOuvrirFiche(null,${s.semaine})">➕ Choisir la ferme</button>`;
  return `<div class="card" style="border-left:4px solid var(--blue)">
    <div class="card-title"><div class="ct-left"><span>${avant ? '🚀 Premier lundi' : '📍 Cette semaine'} — semaine ${s.semaine}</span></div></div>
    <div style="font-size:15px"><b>${t.ic} ${t.lbl}</b> · guide ${t.guide}</div>
    <div style="font-size:13px;color:var(--textm);margin-top:2px">
      Visite le <b>${_tourDate(s.lundi)}</b>${s.ferie ? ` — <span style="color:var(--orange)">férié (${s.ferie}) : visite le mardi</span>` : ''}
      · vidéo le <b>${_tourDate(s.dimanche)}</b></div>
    ${s.type === 'C' ? `<div style="font-size:13px;margin-top:4px">⚖️ Retour chez : <b>${revoir ? _tourEsc(revoir.eleveur_nom) : "l'éleveur de l'essai de la semaine " + s.retourDe}</b></div>` : ''}
    ${lignes}</div>`;
}

function _tourVueCalendrier(cal, cour){
  // Des lignes souples plutôt qu'un tableau : sur un téléphone, 5 colonnes
  // débordaient et élargissaient toute la page.
  let mois = '';
  return '<div class="card" style="padding:6px 10px">' + cal.map(s => {
    const t = TOUR_TYPES[s.type];
    const vs = _tourVisitesSemaine(s);
    const revoir = _tourVisiteARevoir(s, cal);
    const actuelle = cour && cour.semaine === s.semaine;
    const m = new Date(s.lundi + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const entete = m !== mois ? `<div style="font-weight:700;color:var(--blue);margin:12px 0 4px;text-transform:capitalize">${m}</div>` : '';
    mois = m;
    const fermes = vs.length
      ? vs.map(v => `<a href="javascript:void(0)" onclick="tourOuvrirFiche('${v.id}')" style="display:inline-flex;gap:4px;align-items:center;margin:2px 6px 2px 0">${_tourEsc(v.eleveur_nom || '—')} ${_tourBadgeStatut(v)}</a>`).join('')
      : `<button class="btn btn-out btn-sm" onclick="tourOuvrirFiche(null,${s.semaine})">➕ Ferme</button>`;
    return entete + `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;padding:8px 6px;border-bottom:1px solid var(--border);${actuelle ? 'background:rgba(96,165,250,.14);border-radius:6px;' : ''}">
      <div style="min-width:150px;flex:1">
        <div style="font-size:13px"><b>S${s.semaine}</b> · lun. ${_tourDate(s.lundi)} · ${t.ic} ${t.lbl}</div>
        <div style="font-size:11px;color:var(--textm)">vidéo le ${_tourDate(s.dimanche)}${s.type === 'C' ? ' · essai de la sem. ' + s.retourDe + (revoir ? ' : ' + _tourEsc(revoir.eleveur_nom) : '') : ''}${s.ferie ? ` · <span style="color:var(--orange)">${s.ferie} : visite le mardi</span>` : ''}</div>
      </div>
      <div style="font-size:13px">${fermes}</div></div>`;
  }).join('') + '</div>';
}

function _tourVueVisites(){
  const faites = TOUR_VISITES.filter(v => v.statut === 'faite')
    .sort((a, b) => String(b.date_prevue).localeCompare(String(a.date_prevue)));
  if(!faites.length) return '<div class="card"><div class="page-sub">Aucune visite faite pour le moment.</div></div>';
  return faites.map(v => {
    const t = TOUR_TYPES[v.type] || { ic: '', lbl: v.type };
    const objs = (Array.isArray(v.objections) ? v.objections : [])
      .map(o => `<span class="badge bdg-gold" style="font-size:10px;margin:2px 4px 0 0">${_tourEsc(o.cat)}</span>`).join('');
    const vid = v.video_url
      ? `🎥 <a href="${_tourEsc(v.video_url)}" target="_blank" rel="noopener">vidéo</a> · ${Number(v.vues) || 0} vues · ${Number(v.messages_wa) || 0} messages · ${Number(v.sacs_video) || 0} sacs`
      : '<span style="color:var(--textm)">Pas encore de vidéo</span>';
    return `<div class="card" style="margin-bottom:8px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <b>${_tourDate(v.date_prevue)}</b> · ${t.ic} ${t.lbl} · <b>${_tourEsc(v.eleveur_nom || '—')}</b>
        <span style="color:var(--textm);font-size:12px">${_tourEsc(v.localite || '')}</span>
        ${v.autorisation ? '' : '<span class="badge bdg-r" style="font-size:10px">sans autorisation : ne pas publier</span>'}
      </div>
      <div style="margin-top:4px">${objs}</div>
      <div style="font-size:12px;margin-top:6px">${vid}</div>
      ${_tourHtmlAchatsVisite(v)}
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn btn-out btn-sm" onclick="tourOuvrirFiche('${v.id}')">📝 Fiche</button>
        <button class="btn btn-out btn-sm" onclick="tourOuvrirVideo('${v.id}')">🎥 Vidéo</button>
      </div></div>`;
  }).join('');
}

function _tourVueBord(){
  const b = tourBilan(TOUR_VISITES);
  const kpi = (lbl, val, sub) => `<div class="card" style="flex:1;min-width:140px;margin:0">
      <div style="font-size:12px;color:var(--textm)">${lbl}</div>
      <div style="font-size:24px;font-weight:700;color:var(--blue)">${val}</div>
      ${sub ? `<div style="font-size:11px;color:var(--textm)">${sub}</div>` : ''}</div>`;
  const max = b.classement.length ? b.classement[0].n : 1;
  const barres = b.classement.length
    ? b.classement.map(x => `<div style="margin:6px 0">
        <div style="display:flex;justify-content:space-between;font-size:13px"><span>${_tourEsc(x.cat)}</span><b>${x.n}</b></div>
        <div style="background:var(--border);border-radius:4px;height:10px"><div style="width:${Math.round(100 * x.n / max)}%;background:var(--blue);height:10px;border-radius:4px"></div></div></div>`).join('')
    : '<div class="page-sub">Aucune raison notée pour le moment.</div>';
  const paroles = b.paroles.slice(0, 8).map(p => `<div style="border-left:3px solid var(--gold);padding:4px 8px;margin:6px 0;font-size:13px">
      « ${_tourEsc(p.texte)} »<div style="font-size:11px;color:var(--textm)">${_tourEsc(p.eleveur || '')} · ${_tourEsc(p.cat)} · ${_tourDate(p.date)}</div></div>`).join('');
  const conv = _tourConv();
  const gagnes = tourGagnes(TOUR_VISITES, conv);
  const nonClients = TOUR_VISITES.filter(v => v.statut === 'faite' && (v.type === 'A' || v.type === 'D') && v.aliment_actuel !== 'sadari').length;
  const vid = TOUR_VISITES.filter(v => v.video_url).reduce((t, v) => { const x = tourVentesVideo(v, TOUR_VENTES); t.kg += x.kg; t.montant += x.montant; t.clients += x.clients; return t; }, { kg: 0, montant: 0, clients: 0 });
  const par = tourParrainages(TOUR_VISITES, conv);
  const aOffrir = par.filter(x => x.filleulAchete && !x.donne);
  const alerte = TOUR_VENTES_ERR ? `<div class="card" style="border-left:4px solid var(--red);font-size:13px">⚠️ Les ventes n'ont pas pu être lues : les chiffres « clients gagnés » sont incomplets. Raison : ${_tourEsc(TOUR_VENTES_ERR)}</div>` : '';
  const pdvNote = (typeof GP_ROLE !== 'undefined' && GP_ROLE !== 'admin') ? '<div style="font-size:11px;color:var(--textm);margin-bottom:6px">Vous voyez les ventes de votre point de vente seulement.</div>' : '';
  return alerte + pdvNote + `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      ${kpi('Clients gagnés', gagnes.length, `sur ${nonClients} non-clients visités · ${fmt(gagnes.reduce((t, g) => t + g.kg, 0))} kg, ${fmt(gagnes.reduce((t, g) => t + g.montant, 0))} F achetés depuis`)}
      ${kpi('Achats des clients venus par vidéo', fmt(vid.kg) + ' kg', `${vid.clients} client(s) · ${fmt(vid.montant)} F`)}
      ${kpi('Parrainage', aOffrir.length, `sac(s) à offrir · ${par.filter(x => x.donne).length} déjà offert(s)`)}
    </div>
    ${aOffrir.length ? `<div class="card"><div class="card-title"><div class="ct-left"><span>🤝 Sacs à offrir aux parrains</span></div></div>
      ${aOffrir.map(x => { const p = (GP_CLIENTS || []).find(c => String(c.id) === String(x.parrainId));
        return `<div style="display:flex;gap:8px;align-items:center;font-size:13px;padding:4px 0">${_tourEsc(p ? p.nom : '?')} a amené <b>${_tourEsc(x.visite.eleveur_nom)}</b>
          <button class="btn btn-g btn-sm" style="margin-left:auto" onclick="tourOffrirSacParrain('${x.visite.id}')">🎁 Sac offert</button></div>`; }).join('')}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      ${kpi('Visites faites', b.faites, `🐇 ${b.parType.A} non-clients · 🎁 ${b.parType.B} clients · 🐟 ${b.parType.D} pisciculteurs · ⚖️ ${b.parType.C} retours`)}
      ${kpi('Essais acceptés', b.essaisAcceptes, `sur ${b.essaisProposes} proposés`)}
      ${kpi('Vidéos publiées', b.videos, `${b.vues} vues · ${b.messages} messages WhatsApp`)}
      ${b.sacs ? kpi('Sacs déclarés à la main', b.sacs, 'vendus à des acheteurs sans fiche client') : ''}
    </div>
    <div class="card"><div class="card-title"><div class="ct-left"><span>Pourquoi les éleveurs ne prennent pas SADARI</span></div></div>${barres}</div>
    ${_tourHtmlEssaisBord()}
    ${paroles ? `<div class="card"><div class="card-title"><div class="ct-left"><span>Ce qu'ils ont dit, mot pour mot</span></div></div>${paroles}</div>` : ''}`;
}

// ── Fiche de visite ───────────────────────────────────────────────

function _tourModal(){
  let m = document.getElementById('tour-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'tour-modal';
    m.style.cssText = 'display:none;position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);align-items:flex-start;justify-content:center;padding:12px;overflow-y:auto';
    m.onclick = e => { if(e.target === m) tourFermerFiche(); };
    document.body.appendChild(m);
  }
  return m;
}

function tourFermerFiche(){
  const m = document.getElementById('tour-modal');
  if(m){ m.style.display = 'none'; m.innerHTML = ''; }
  TOUR_FICHE = null;
}

function tourOuvrirFiche(id, semaine){
  const cal = tourCalendrier(TOUR_DEBUT, TOUR_NB_SEMAINES);
  let v;
  if(id){
    const src = TOUR_VISITES.find(x => x.id === id);
    if(!src){ notify('Visite introuvable : rechargez la page.', 'r'); return; }
    v = JSON.parse(JSON.stringify(src));
    v._nouvelle = false;
  }else{
    const s = semaine ? cal[semaine - 1] : tourSemaineCourante(_tourAujourdhui(), cal);
    const type = s ? s.type : 'A';
    v = { id: _tourUuid(), _nouvelle: true, type, date_prevue: s ? (s.ferie ? tourAjouterJours(s.lundi, 1) : s.lundi) : _tourAujourdhui(),
          statut: 'prevue', espece: type === 'D' ? 'poisson' : 'lapin', objections: [], reponses: [] };
    // Une semaine C reprend l'éleveur de l'essai.
    const revoir = s && _tourVisiteARevoir(s, cal);
    if(revoir){
      Object.assign(v, { essai_de: revoir.id, client_id: revoir.client_id, eleveur_nom: revoir.eleveur_nom,
        telephone: revoir.telephone, localite: revoir.localite, espece: revoir.espece, effectif: revoir.effectif });
    }
  }
  if(!Array.isArray(v.objections)) v.objections = [];
  if(!Array.isArray(v.reponses)) v.reponses = [];
  if(!Array.isArray(v.sacs_offerts)) v.sacs_offerts = [];
  TOUR_FICHE = v;
  _tourDessinerFiche();
  const m = _tourModal(); m.style.display = 'flex'; m.scrollTop = 0;
}

function _tourDessinerFiche(){
  const v = TOUR_FICHE;
  if(!v) return;
  const m = _tourModal();
  const opt = (val, lbl, cur) => `<option value="${val}" ${cur === val ? 'selected' : ''}>${lbl}</option>`;
  const qs = TOUR_QUESTIONS[v.type] || [];
  const rep = q => { const r = v.reponses.find(x => x.q === q); return r ? r.r : ''; };
  const cli = v.client_id ? (GP_CLIENTS || []).find(c => String(c.id) === String(v.client_id)) : null;
  const essaisPossibles = TOUR_VISITES.filter(x => x.statut === 'faite' && x.essai_accepte && x.id !== v.id);
  const objs = v.objections.map((o, i) => `<div style="display:flex;gap:6px;align-items:flex-start;margin:4px 0;font-size:13px">
      <span class="badge bdg-gold" style="font-size:11px;white-space:nowrap">${_tourEsc(o.cat)}</span>
      <span style="flex:1">${o.texte ? '« ' + _tourEsc(o.texte) + ' »' : '<i style="color:var(--textm)">sans ses mots</i>'}</span>
      <button class="btn btn-out btn-sm" onclick="tourRetirerRaison(${i})">✕</button></div>`).join('');
  const etoile = '<span style="color:var(--red)">*</span>';
  m.innerHTML = `<div class="card" style="width:100%;max-width:680px;margin:0 auto">
    <div class="card-title"><div class="ct-left"><span>${v._nouvelle ? '➕ Nouvelle visite' : '📝 Fiche de visite'}</span></div>
      <button class="btn btn-out btn-sm" onclick="tourFermerFiche()">✕</button></div>

    <div class="fg2">
      <div class="fr" id="trw_type"><label>Type de visite ${etoile}</label>
        <select id="tr_type" onchange="tourChangerType(this.value)">
          ${Object.keys(TOUR_TYPES).map(k => opt(k, TOUR_TYPES[k].ic + ' ' + k + ' — ' + TOUR_TYPES[k].lbl, v.type)).join('')}
        </select></div>
      <div class="fr" id="trw_date"><label>Date de la visite ${etoile}</label>
        <input type="date" id="tr_date" value="${_tourEsc(v.date_prevue || '')}"></div>
    </div>

    <div style="font-weight:700;color:var(--blue);margin:12px 0 4px">👤 L'éleveur</div>
    <div class="fr"><label>Déjà client SADARI ? Cherchez-le (sinon laissez vide)</label>
      <input type="text" id="tr_cli" list="tr_cli_liste" placeholder="Nom ou téléphone du client" value="${cli ? _tourEsc(cli.nom) : ''}" onchange="tourChoisirClient(this.value)">
      <datalist id="tr_cli_liste">${(GP_CLIENTS || []).slice(0, 2000).map(c => `<option value="${_tourEsc(c.nom)}">${_tourEsc(c.telephone || c.tel || '')}</option>`).join('')}</datalist>
      ${cli ? `<div style="font-size:12px;margin-top:4px">✅ Client lié · 🎁 ${Number(cli.points_fidelite) || 0} points de fidélité
          ${typeof ouvrirCarteClient === 'function' ? `<button class="btn btn-out btn-sm" style="margin-left:6px" onclick="ouvrirCarteClient('${_tourEsc(cli.id)}')">🎁 Sa carte de fidélité</button>` : ''}
          <button class="btn btn-out btn-sm" onclick="tourChoisirClient('')">Délier</button></div>` : ''}
    </div>
    <div class="fg2">
      <div class="fr" id="trw_nom"><label>Nom de l'éleveur ou de la ferme ${etoile}</label><input type="text" id="tr_nom" value="${_tourEsc(v.eleveur_nom || '')}"></div>
      <div class="fr"><label>Téléphone</label><input type="tel" id="tr_tel" value="${_tourEsc(v.telephone || '')}"></div>
    </div>
    <div class="fg2">
      <div class="fr"><label>Localité</label><input type="text" id="tr_loc" value="${_tourEsc(v.localite || '')}"></div>
      <div class="fr"><label>Élevage</label><select id="tr_esp">${opt('lapin', '🐇 Lapin', v.espece)}${opt('poisson', '🐟 Poisson', v.espece)}</select></div>
    </div>
    <div class="fg2">
      <div class="fr"><label>Nombre de lapines / de poissons</label><input type="number" min="0" id="tr_eff" value="${v.effectif != null ? _tourEsc(v.effectif) : ''}"></div>
      <div class="fr"><label>Aliment donné aujourd'hui</label><select id="tr_ali">
        ${opt('', '—', v.aliment_actuel || '')}${opt('sadari', 'SADARI', v.aliment_actuel)}${opt('autre', 'Un autre aliment', v.aliment_actuel)}${opt('maison', 'Fait maison', v.aliment_actuel)}</select></div>
    </div>
    ${(v.type === 'A' || v.type === 'D') ? (() => { const par = v.parrain_client_id ? (GP_CLIENTS || []).find(c => String(c.id) === String(v.parrain_client_id)) : null;
      return `<div class="fr"><label>🤝 Amené par un client SADARI ? (parrainage : 1 sac offert quand il achète)</label>
        <input type="text" id="tr_parrain" list="tr_cli_liste" placeholder="Nom du client qui nous l'a présenté" value="${par ? _tourEsc(par.nom) : ''}" onchange="tourChoisirParrain(this.value)">
        ${par ? `<div style="font-size:12px;margin-top:3px">✅ Parrain : <b>${_tourEsc(par.nom)}</b> <button class="btn btn-out btn-sm" onclick="tourChoisirParrain('')">Retirer</button></div>` : ''}</div>`; })() : ''}
    ${v.type === 'C' ? `<div class="fr"><label>Essai revu (visite d'origine)</label><select id="tr_essai_de" onchange="tourBasculerEssai()">
        ${opt('', '—', v.essai_de || '')}${essaisPossibles.map(x => opt(x.id, _tourDate(x.date_prevue) + ' · ' + (x.eleveur_nom || ''), v.essai_de)).join('')}</select></div>` : ''}

    <label style="display:flex;gap:8px;align-items:center;margin:12px 0 2px;font-size:14px">
      <input type="checkbox" id="tr_aut" ${v.autorisation ? 'checked' : ''} onchange="document.getElementById('tr_aut_msg').style.display=this.checked?'none':'block'">
      <b>Autorisation de tournage signée</b></label>
    <div id="tr_aut_msg" style="display:${v.autorisation ? 'none' : 'block'};color:var(--red);font-size:12px">Sans autorisation signée, on ne filme pas et on ne publie rien.</div>

    <div style="font-weight:700;color:var(--blue);margin:14px 0 4px">🎤 Les questions (guide ${TOUR_TYPES[v.type] ? TOUR_TYPES[v.type].guide : ''})</div>
    ${qs.map((q, i) => `<div class="fr"><label>${i + 1}. ${_tourEsc(q)}</label>
      <textarea id="tr_q${i}" rows="2" style="width:100%">${_tourEsc(rep(q))}</textarea></div>`).join('')}

    <div style="font-weight:700;color:var(--blue);margin:14px 0 4px">🧭 Ses raisons ${v.type === 'B' ? '(ce que SADARI peut améliorer)' : '(pourquoi pas SADARI)'}</div>
    <div id="tr_objs">${objs || '<div style="font-size:12px;color:var(--textm)">Aucune raison notée.</div>'}</div>
    <div class="fg2" style="margin-top:6px">
      <div class="fr"><select id="tr_obj_cat">${TOUR_RAISONS.map(r => `<option>${r}</option>`).join('')}</select></div>
      <div class="fr"><input type="text" id="tr_obj_txt" placeholder="Ce qu'il a dit, mot pour mot"></div>
    </div>
    <button class="btn btn-out btn-sm" onclick="tourAjouterRaison()">➕ Ajouter cette raison</button>

    ${_tourHtmlEssai(v)}

    <div class="fr" style="margin-top:12px"><label>Notes</label><textarea id="tr_notes" rows="3" style="width:100%">${_tourEsc(v.notes || '')}</textarea></div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
      <button class="btn btn-g" id="tr_btn_faite" onclick="tourEnregistrer('faite')">✅ Visite faite</button>
      <button class="btn btn-out" id="tr_btn_prevue" onclick="tourEnregistrer('prevue')">📅 Planifier seulement</button>
      ${!v._nouvelle ? `<button class="btn btn-out btn-sm" onclick="tourEnregistrer('reportee')">↪ Reportée</button>
        <button class="btn btn-out btn-sm" style="color:var(--red)" onclick="tourSupprimer()">🗑 Supprimer</button>` : ''}
    </div></div>`;
  tourMajResultat();
}

// Garde ce qui est déjà tapé avant de redessiner la fiche (changement de
// type, ajout d'une raison…) : sinon tout ce qui est écrit disparaît.
function _tourLireFiche(){
  const v = TOUR_FICHE;
  if(!v) return null;
  const g = id => { const el = document.getElementById(id); return el ? el.value : undefined; };
  const c = id => { const el = document.getElementById(id); return el ? el.checked : undefined; };
  v.type = g('tr_type') || v.type;
  v.date_prevue = g('tr_date') || '';
  v.eleveur_nom = (g('tr_nom') || '').trim();
  v.telephone = (g('tr_tel') || '').trim() || null;
  v.localite = (g('tr_loc') || '').trim() || null;
  v.espece = g('tr_esp') || v.espece;
  const eff = g('tr_eff');
  v.effectif = eff === '' || eff == null ? null : Math.max(0, parseInt(eff, 10) || 0);
  v.aliment_actuel = g('tr_ali') || null;
  if(g('tr_essai_de') !== undefined) v.essai_de = g('tr_essai_de') || null;
  if(c('tr_aut') !== undefined) v.autorisation = !!c('tr_aut');
  if(c('tr_ess_p') !== undefined) v.essai_propose = !!c('tr_ess_p');
  if(c('tr_ess_a') !== undefined) v.essai_accepte = !!c('tr_ess_a');
  if(v.essai_accepte) v.essai_propose = true;
  v.notes = (g('tr_notes') || '').trim() || null;
  const num = id => { const t = g(id); if(t === undefined) return undefined; const x = parseFloat(String(t).replace(',', '.')); return Number.isFinite(x) && x >= 0 ? x : null; };
  [['tr_e_nb', 'essai_nb'], ['tr_e_kg', 'essai_kg'], ['tr_t_nb', 'temoin_nb'], ['tr_t_kg', 'temoin_kg'],
   ['tr_r_nb', 'retour_nb'], ['tr_r_kg', 'retour_kg'], ['tr_rt_nb', 'temoin_retour_nb'], ['tr_rt_kg', 'temoin_retour_kg'],
   ['tr_sacs_cons', 'sacs_consommes']].forEach(([id, col]) => { const x = num(id); if(x !== undefined) v[col] = x; });
  // Réponses : on garde aussi celles d'un autre type de visite déjà remplies.
  (TOUR_QUESTIONS[v.type] || []).forEach((q, i) => {
    const r = g('tr_q' + i);
    if(r === undefined) return;
    const t = String(r).trim();
    const k = v.reponses.findIndex(x => x.q === q);
    if(t){ if(k >= 0) v.reponses[k].r = t; else v.reponses.push({ q, r: t }); }
    else if(k >= 0) v.reponses.splice(k, 1);
  });
  return v;
}

function tourChangerType(t){
  _tourLireFiche();
  TOUR_FICHE.type = t;
  if(t === 'D') TOUR_FICHE.espece = 'poisson';
  _tourDessinerFiche();
}

function tourChoisirClient(saisie){
  _tourLireFiche();
  const s = String(saisie || '').trim().toLowerCase();
  if(!s){ TOUR_FICHE.client_id = null; _tourDessinerFiche(); return; }
  const chiffres = s.replace(/\D/g, '');
  const c = (GP_CLIENTS || []).find(x => String(x.nom || '').trim().toLowerCase() === s)
    || (chiffres.length >= 8 ? (GP_CLIENTS || []).find(x => String(x.telephone || x.tel || '').replace(/\D/g, '').endsWith(chiffres.slice(-8))) : null);
  if(!c){ notify("Ce client n'est pas dans la liste : remplissez simplement le nom ci-dessous.", 'gold'); return; }
  TOUR_FICHE.client_id = String(c.id);
  TOUR_FICHE.eleveur_nom = c.nom || TOUR_FICHE.eleveur_nom;
  TOUR_FICHE.telephone = c.telephone || c.tel || TOUR_FICHE.telephone;
  TOUR_FICHE.localite = c.localisation || c.loc || TOUR_FICHE.localite;
  TOUR_FICHE.aliment_actuel = 'sadari';
  _tourDessinerFiche();
}

function _tourTrouverClient(saisie){
  const s = String(saisie || '').trim().toLowerCase();
  if(!s) return null;
  const t = _tourTel8(s);
  return (GP_CLIENTS || []).find(x => String(x.nom || '').trim().toLowerCase() === s)
    || (t ? (GP_CLIENTS || []).find(x => _tourTel8(x.telephone || x.tel) === t) : null);
}

function tourChoisirParrain(saisie){
  _tourLireFiche();
  if(!String(saisie || '').trim()){ TOUR_FICHE.parrain_client_id = null; _tourDessinerFiche(); return; }
  const c = _tourTrouverClient(saisie);
  if(!c){ notify("Ce parrain n'est pas dans vos clients : choisissez-le dans la liste.", 'gold'); return; }
  TOUR_FICHE.parrain_client_id = String(c.id);
  _tourDessinerFiche();
}

function tourAjouterRaison(){
  _tourLireFiche();
  const cat = document.getElementById('tr_obj_cat')?.value || 'Autre';
  const texte = (document.getElementById('tr_obj_txt')?.value || '').trim();
  TOUR_FICHE.objections.push({ cat, texte });
  _tourDessinerFiche();
}

function tourRetirerRaison(i){
  _tourLireFiche();
  TOUR_FICHE.objections.splice(i, 1);
  _tourDessinerFiche();
}

// Chaque champ manquant passe en rouge, avec la phrase de ce qu'il faut y
// mettre, et l'écran descend au premier.
function _tourSignalerManquants(liste, titre){
  document.querySelectorAll('#tour-modal .tr-manque').forEach(x => x.remove());
  document.querySelectorAll('#tour-modal [data-tr-rouge]').forEach(x => { x.style.borderColor = ''; x.removeAttribute('data-tr-rouge'); });
  liste.forEach(({ id, msg }) => {
    const champ = document.getElementById(id);
    if(!champ) return;
    champ.style.borderColor = 'var(--red)'; champ.setAttribute('data-tr-rouge', '1');
    const p = document.createElement('div');
    p.className = 'tr-manque'; p.style.cssText = 'color:var(--red);font-size:12px;margin-top:3px'; p.textContent = msg;
    champ.insertAdjacentElement('afterend', p);
  });
  if(liste.length){
    const premier = document.getElementById(liste[0].id);
    if(premier){ premier.scrollIntoView({ behavior: 'smooth', block: 'center' }); try{ premier.focus(); }catch(_){} }
    notify(titre || ('Il manque ' + (liste.length > 1 ? liste.length + ' informations' : 'une information') + ' (en rouge).'), 'r');
  }
}

var TOUR_ENVOI = false;

async function tourEnregistrer(statut){
  if(TOUR_ENVOI) return;
  const v = _tourLireFiche();
  if(!v) return;
  const manque = [];
  if(!v.type) manque.push({ id: 'tr_type', msg: 'Choisissez le type de visite.' });
  if(!v.date_prevue) manque.push({ id: 'tr_date', msg: 'Indiquez la date de la visite.' });
  if(!v.eleveur_nom) manque.push({ id: 'tr_nom', msg: "Écrivez le nom de l'éleveur ou de la ferme." });
  if(manque.length){ _tourSignalerManquants(manque); return; }
  if(statut === 'faite' && v.date_prevue > _tourAujourdhui()){
    _tourSignalerManquants([{ id: 'tr_date', msg: "Une visite faite ne peut pas être dans le futur : mettez la date du jour où elle a eu lieu, ou cliquez « Planifier seulement »." }], 'Cette date est dans le futur (en rouge).');
    return;
  }
  const ligne = {
    id: v.id, admin_id: GP_ADMIN_ID, type: v.type, date_prevue: v.date_prevue, statut,
    date_visite: statut === 'faite' ? v.date_prevue : null,
    client_id: v.client_id || null, eleveur_nom: v.eleveur_nom, telephone: v.telephone, localite: v.localite,
    espece: v.espece || null, effectif: v.effectif, aliment_actuel: v.aliment_actuel,
    autorisation: !!v.autorisation, reponses: v.reponses, objections: v.objections,
    essai_propose: !!v.essai_propose, essai_accepte: !!v.essai_accepte, essai_de: v.essai_de || null,
    notes: v.notes, updated_at: new Date().toISOString(),
    essai_nb: v.essai_nb ?? null, essai_kg: v.essai_kg ?? null, temoin_nb: v.temoin_nb ?? null, temoin_kg: v.temoin_kg ?? null,
    retour_nb: v.retour_nb ?? null, retour_kg: v.retour_kg ?? null, temoin_retour_nb: v.temoin_retour_nb ?? null,
    temoin_retour_kg: v.temoin_retour_kg ?? null, sacs_consommes: v.sacs_consommes ?? null, sacs_offerts: v.sacs_offerts,
    parrain_client_id: v.parrain_client_id || null,
  };
  TOUR_ENVOI = true;
  try{
    let error;
    if(v._nouvelle){
      ligne.cree_par = GP_USER?.id || null;
      ({ error } = await SB.from('gp_tour_visites').insert(ligne));
      // L'identifiant est fixé à l'ouverture de la fiche : si le même envoi
      // part deux fois (réseau qui renvoie), la base refuse le second. Ce
      // refus veut dire « déjà enregistré », pas « échec ».
      if(error && error.code === '23505'){
        ({ error } = await SB.from('gp_tour_visites').update(ligne).eq('id', v.id).eq('admin_id', GP_ADMIN_ID));
      }
    }else{
      ({ error } = await SB.from('gp_tour_visites').update(ligne).eq('id', v.id).eq('admin_id', GP_ADMIN_ID));
    }
    if(error) throw error;
    v._nouvelle = false;
    if(statut === 'faite' && v.sacs_offerts.some(e => !e.sorti)){
      const r = await _tourSortirSacs(v);
      if(r.garder){ notify(r.msg, 'r'); _tourDessinerFiche(); return; }
      if(r.msg){ notify(r.msg, 'gold'); tourFermerFiche(); await renderTour(); return; }
    }
    notify(statut === 'faite' ? '✅ Visite enregistrée' : statut === 'reportee' ? 'Visite marquée reportée' : '📅 Visite planifiée');
    tourFermerFiche();
    await renderTour();
  }catch(e){
    notify("La visite n'est pas enregistrée : " + ((e && e.message) || e), 'r');
  }finally{
    TOUR_ENVOI = false;
  }
}

async function tourSupprimer(){
  const v = TOUR_FICHE;
  if(!v || v._nouvelle) return;
  const sortis = (v.sacs_offerts || []).filter(e => e.sorti).reduce((t, e) => t + (Number(e.sacs) || 0), 0);
  if(!confirm('Supprimer la visite chez « ' + (v.eleveur_nom || '') + ' » ?' + (sortis ? '\n\n' + sortis + ' sac(s) offert(s) sont déjà sortis du stock : ils n\'y reviendront PAS. Si les sacs sont revenus au magasin, corrigez le stock à part.' : ''))) return;
  const { error } = await SB.from('gp_tour_visites').update({ deleted_at: new Date().toISOString() })
    .eq('id', v.id).eq('admin_id', GP_ADMIN_ID);
  if(error){ notify("La visite n'est pas supprimée : " + error.message, 'r'); return; }
  notify('Visite supprimée');
  tourFermerFiche();
  await renderTour();
}

// ── Étape 2 : l'essai dans la fiche ──────────────────────────────

function _tourMonPdv(){
  return (typeof GP_POINT_VENTE !== 'undefined' && GP_POINT_VENTE) || 'Production';
}

function _tourPoidsSac(nom){
  const f = (typeof getFormule === 'function') ? getFormule(nom) : null;
  return (f && Number(f.poids_sac)) || 0;
}

function _tourChamp(id, lbl, val, pas){
  // Texte + clavier numérique : une case « number » efface « 6,5 » tapé avec
  // une virgule, et le poids partait vide sans un mot.
  return `<div class="fr"><label>${lbl}</label><input type="text" inputmode="${pas === 1 ? 'numeric' : 'decimal'}" id="${id}"
    value="${val != null ? _tourEsc(val) : ''}" oninput="tourMajResultat()"></div>`;
}

function _tourHtmlEssai(v){
  const titre = t => `<div style="font-weight:700;color:var(--blue);margin:14px 0 4px">${t}</div>`;
  if(v.type === 'C'){
    const a = v.essai_de ? TOUR_VISITES.find(x => x.id === v.essai_de) : null;
    const dep = a ? tourResultatEssai({ nb: a.essai_nb, kg: a.essai_kg }, null) : null;
    return titre('⚖️ La pesée du retour')
      + (a ? `<div style="font-size:13px;margin-bottom:6px">Au départ (${_tourDate(a.date_prevue)}) : <b>${a.essai_nb || '?'} animaux, ${a.essai_kg || '?'} kg</b>${dep && dep.moyDepart != null ? ' — ' + dep.moyDepart + ' kg en moyenne' : ''}
            ${a.temoin_nb ? `<br>Lot témoin : ${a.temoin_nb} animaux, ${a.temoin_kg || '?'} kg` : ''}</div>`
           : '<div style="font-size:12px;color:var(--orange);margin-bottom:6px">Choisissez plus haut l\'essai revu : sans lui, pas de comparaison.</div>')
      + `<div class="fg2">${_tourChamp('tr_r_nb', 'Animaux vivants pesés', v.retour_nb, 1)}${_tourChamp('tr_r_kg', 'Poids total aujourd\'hui (kg)', v.retour_kg)}</div>`
      + (a && a.temoin_nb ? `<div class="fg2">${_tourChamp('tr_rt_nb', 'Lot témoin : animaux pesés', v.temoin_retour_nb, 1)}${_tourChamp('tr_rt_kg', 'Lot témoin : poids total (kg)', v.temoin_retour_kg)}</div>` : '')
      + _tourChamp('tr_sacs_cons', 'Sacs SADARI consommés pendant l\'essai', v.sacs_consommes)
      + '<div id="tr_resultat" style="margin-top:6px"></div>';
  }
  if(v.type !== 'A' && v.type !== 'D') return '';
  const poisson = v.espece === 'poisson' || v.type === 'D';
  const conseil = poisson ? 'Pêchez 30 poissons au hasard dans le même bassin et pesez-les ensemble.'
                          : 'Pesez 10 lapereaux sevrés du même âge, un par un ou ensemble.';
  const lignes = v.sacs_offerts.map((e, i) => `<div style="display:flex;gap:6px;align-items:center;font-size:13px;margin:3px 0">
      <span style="flex:1">${_tourEsc(e.sacs)} sac(s) de <b>${_tourEsc(e.formule)}</b> (${_tourEsc(e.poids_sac)} kg)${!e.sorti && e.pdv ? ' · pris à ' + _tourEsc(e.pdv) : ''}</span>
      ${e.sorti ? `<span class="badge bdg-g" style="font-size:10px">sorti du stock ${_tourEsc(e.pdv || '')} le ${_tourDate(e.sorti_le)}</span>`
                : `<span class="badge bdg-gold" style="font-size:10px">sortira du stock à « Visite faite »</span>
                   <button class="btn btn-out btn-sm" onclick="tourRetirerSac(${i})">✕</button>`}</div>`).join('');
  return titre('⚖️ L\'essai')
    + `<label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="tr_ess_p" ${v.essai_propose ? 'checked' : ''}> Essai proposé</label>
       <label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="tr_ess_a" ${v.essai_accepte ? 'checked' : ''} onchange="tourBasculerEssai()"> Essai accepté (retour dans 7 semaines)</label>`
    + (v.essai_accepte ? `<div style="font-size:12px;color:var(--textm);margin:6px 0">${conseil}</div>
       <div class="fg2">${_tourChamp('tr_e_nb', 'Nombre d\'animaux pesés', v.essai_nb, 1)}${_tourChamp('tr_e_kg', 'Poids total (kg)', v.essai_kg)}</div>
       <div style="font-size:12px;color:var(--textm)">Lot témoin, facultatif : les mêmes animaux qui gardent l'aliment habituel.</div>
       <div class="fg2">${_tourChamp('tr_t_nb', 'Lot témoin : nombre', v.temoin_nb, 1)}${_tourChamp('tr_t_kg', 'Lot témoin : poids total (kg)', v.temoin_kg)}</div>
       <div id="tr_resultat"></div>
       ${titre('🎁 Sacs offerts pour l\'essai')}
       ${lignes || '<div style="font-size:12px;color:var(--textm)">Aucun sac pour le moment.</div>'}
       <div id="tr_sac_ajout" style="margin-top:6px"><button class="btn btn-out btn-sm" onclick="tourPreparerSac()">➕ Ajouter des sacs offerts</button></div>` : '');
}

function tourBasculerEssai(){ _tourLireFiche(); _tourDessinerFiche(); }

// Le poids moyen se calcule pendant la saisie : on voit tout de suite une
// faute de frappe (un lapereau de 40 kg).
function tourMajResultat(){
  const box = document.getElementById('tr_resultat');
  if(!box || !TOUR_FICHE) return;
  const val = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  const ligne = (lbl, r) => r.moyRetour != null && r.gain != null
    ? `<div>${lbl} : <b>${r.moyDepart} → ${r.moyRetour} kg</b> en moyenne, soit <b style="color:${r.gain >= 0 ? 'var(--green)' : 'var(--red)'}">${r.gain >= 0 ? '+' : ''}${r.gain} kg (${r.gainPct >= 0 ? '+' : ''}${r.gainPct} %)</b> par animal${r.morts ? ` · ${r.morts} mort(s)` : ''}</div>`
    : (r.moyDepart != null ? `<div>${lbl} : ${r.moyDepart} kg en moyenne par animal</div>` : '');
  let html = '';
  if(TOUR_FICHE.type === 'C'){
    const a = TOUR_FICHE.essai_de ? TOUR_VISITES.find(x => x.id === TOUR_FICHE.essai_de) : null;
    if(a){
      const s = tourResultatEssai({ nb: a.essai_nb, kg: a.essai_kg }, { nb: val('tr_r_nb'), kg: val('tr_r_kg') });
      const t = tourResultatEssai({ nb: a.temoin_nb, kg: a.temoin_kg }, { nb: val('tr_rt_nb'), kg: val('tr_rt_kg') });
      html = ligne('Avec SADARI', s) + ligne('Lot témoin', t);
      if(s.gain != null && t.gain != null){
        const e = Math.round((s.gain - t.gain) * 1000) / 1000;
        html += `<div style="margin-top:4px"><b>Écart : ${e >= 0 ? '+' : ''}${e} kg par animal en faveur ${e >= 0 ? 'de SADARI' : 'du lot témoin'}</b></div>`;
      }
    }
  }else{
    html = ligne('Lot SADARI', tourResultatEssai({ nb: val('tr_e_nb'), kg: val('tr_e_kg') }, null))
         + ligne('Lot témoin', tourResultatEssai({ nb: val('tr_t_nb'), kg: val('tr_t_kg') }, null));
  }
  box.innerHTML = html ? `<div style="font-size:13px;background:rgba(96,165,250,.10);border-radius:8px;padding:8px;margin-top:6px">${html}</div>` : '';
}

// Le DG et l'administrateur n'ont pas de point de vente : sans choix, leurs sacs
// sortiraient toujours de « Production », même pris à Sanguera. Les autres
// restent sur leur point (la base leur refuse d'ailleurs les autres).
function _tourChoisitPdv(){
  return typeof GP_ROLE !== 'undefined' && GP_ROLE === 'admin' && !(typeof GP_POINT_VENTE !== 'undefined' && GP_POINT_VENTE);
}

async function tourPreparerSac(pdvChoisi){
  if(TOUR_FICHE && TOUR_FICHE.type !== 'X') _tourLireFiche();
  const zone = document.getElementById('tr_sac_ajout');
  if(!zone) return;
  zone.innerHTML = '<div style="font-size:12px;color:var(--textm)">Lecture du stock…</div>';
  const choix = _tourChoisitPdv();
  let pdv = pdvChoisi || _tourMonPdv();
  let q = SB.from('gp_stock_produits_pdv').select('formule_nom,qte_disponible,pdv_nom').eq('admin_id', GP_ADMIN_ID);
  if(!choix) q = q.eq('pdv_nom', pdv);
  let { data, error } = await q;
  if(error){ zone.innerHTML = `<div style="color:var(--red);font-size:12px">Le stock ne se lit pas : ${_tourEsc(error.message)}</div>`; return; }
  let selPdv = '';
  if(choix){
    const pdvs = [...new Set((data || []).filter(r => Number(r.qte_disponible) > 0).map(r => r.pdv_nom).filter(Boolean))].sort();
    if(pdvs.length && !pdvs.includes(pdv)) pdv = pdvs[0];
    data = (data || []).filter(r => r.pdv_nom === pdv);
    selPdv = `<div class="fr"><label>D'où viennent les sacs ?</label><select id="tr_sac_pdv" onchange="tourPreparerSac(this.value)">
      ${pdvs.map(x => `<option value="${_tourEsc(x)}" ${x === pdv ? 'selected' : ''}>${_tourEsc(x)}</option>`).join('')}</select></div>`;
  }
  const agg = {}, nom = {};
  (data || []).forEach(r => {
    const k = (typeof _normFormule === 'function') ? _normFormule(r.formule_nom) : String(r.formule_nom).toLowerCase();
    if(!nom[k]) nom[k] = r.formule_nom;
    agg[k] = (agg[k] || 0) + (Number(r.qte_disponible) || 0);
  });
  const liste = Object.keys(agg).map(k => ({ nom: nom[k], kg: agg[k] }))
    .sort((a, b) => (/lapin|poisson|tilapia|silure|clarias/i.test(b.nom) - /lapin|poisson|tilapia|silure|clarias/i.test(a.nom)) || a.nom.localeCompare(b.nom));
  if(!liste.length){ zone.innerHTML = `<div style="color:var(--orange);font-size:12px">Aucun aliment en stock au point « ${_tourEsc(pdv)} ».</div>`; return; }
  zone.innerHTML = `${selPdv}<div class="fr"><label>Aliment (stock de « ${_tourEsc(pdv)} »)</label><select id="tr_sac_f" onchange="tourPoidsSacDefaut()">
      ${liste.map(x => `<option value="${_tourEsc(x.nom)}">${_tourEsc(x.nom)} — ${fmt(x.kg)} kg en stock</option>`).join('')}</select></div>
    <div class="fg2">${'<div class="fr"><label>Nombre de sacs</label><input type="number" min="1" step="1" id="tr_sac_n" value="1"></div>'}
      <div class="fr"><label>Poids d'un sac (kg)</label><input type="number" min="1" step="any" id="tr_sac_p"></div></div>
    <button class="btn btn-g btn-sm" onclick="tourAjouterSac()">Ajouter</button>`;
  tourPoidsSacDefaut();
  if(TOUR_FICHE && TOUR_FICHE.type === 'X') _tourBoutonParrain(TOUR_FICHE.visite);
}

// La même saisie sert au sac du parrain : un seul sac, un autre bouton. Remis à
// chaque fois, car changer de point de vente redessine la zone.
function _tourBoutonParrain(id){
  const n = document.getElementById('tr_sac_n'); if(n){ n.value = '1'; n.disabled = true; }
  const bouton = document.querySelector('#tr_sac_ajout button');
  if(bouton){ bouton.textContent = '🎁 Sortir le sac du stock et prévenir le parrain'; bouton.setAttribute('onclick', `tourConfirmerSacParrain('${id}')`); }
}

function tourPoidsSacDefaut(){
  const f = document.getElementById('tr_sac_f')?.value;
  const p = document.getElementById('tr_sac_p');
  if(p) p.value = _tourPoidsSac(f) || '';
}

function tourAjouterSac(){
  const formule = document.getElementById('tr_sac_f')?.value;
  const pdv = document.getElementById('tr_sac_pdv')?.value || _tourMonPdv();
  const sacs = parseInt(document.getElementById('tr_sac_n')?.value, 10);
  const poids = parseFloat(String(document.getElementById('tr_sac_p')?.value || '').replace(',', '.'));
  const manque = [];
  if(!(sacs > 0)) manque.push({ id: 'tr_sac_n', msg: 'Combien de sacs ? (au moins 1)' });
  if(!(poids > 0)) manque.push({ id: 'tr_sac_p', msg: 'Le poids d\'un sac, en kg (par exemple 25).' });
  if(manque.length){ _tourSignalerManquants(manque); return; }
  _tourLireFiche();
  TOUR_FICHE.sacs_offerts.push({ formule, sacs, poids_sac: poids, sorti: false, pdv });
  _tourDessinerFiche();
}

function tourRetirerSac(i){
  _tourLireFiche();
  const e = TOUR_FICHE.sacs_offerts[i];
  if(e && e.sorti){ notify('Ces sacs sont déjà sortis du stock : on ne peut plus les retirer ici.', 'r'); return; }
  TOUR_FICHE.sacs_offerts.splice(i, 1);
  _tourDessinerFiche();
}

// Sort du stock du point de vente les sacs pas encore sortis, puis le note
// sur la visite. Rend { msg } s'il faut prévenir, { msg, garder } si la fiche
// doit rester ouverte (sa mémoire des sacs déjà sortis fait foi), sinon {}.
// L'ordre compte : le stock d'abord, la marque « sorti » ensuite, et la marque
// reste dans la fiche ouverte même si son enregistrement échoue — un nouvel
// appui ne ressortira donc pas les mêmes sacs.
// Sort `kg` d'un aliment du stock du point de vente (toutes les lignes qui
// portent le même nom, la plus garnie d'abord). Rend { kgSortis, pdv } ou
// { erreur }.
async function _tourDeduireStock(formule, kg, source){
  const pdv = source || _tourMonPdv();
  const { data: rows, error } = await SB.from('gp_stock_produits_pdv').select('id,formule_nom,qte_disponible')
    .eq('admin_id', GP_ADMIN_ID).eq('pdv_nom', pdv);
  if(error) return { erreur: error.message, pdv };
  const norm = x => (typeof _normFormule === 'function') ? _normFormule(x) : String(x || '').toLowerCase();
  const memes = (rows || []).filter(r => norm(r.formule_nom) === norm(formule))
    .sort((a, b) => Number(b.qte_disponible || 0) - Number(a.qte_disponible || 0));
  let reste = kg;
  for(const r of memes){
    if(reste <= 0) break;
    const dispo = Number(r.qte_disponible) || 0;
    const pris = Math.min(dispo, reste);
    if(pris <= 0) continue;
    const { error: e2 } = await SB.from('gp_stock_produits_pdv')
      .update({ qte_disponible: Math.max(0, dispo - pris), updated_at: new Date().toISOString() }).eq('id', r.id);
    if(e2) return { erreur: e2.message, pdv, kgSortis: kg - reste };
    reste -= pris;
  }
  return { kgSortis: Math.round((kg - reste) * 100) / 100, pdv };
}

async function _tourSortirSacs(v){
  const avert = [];
  for(const e of v.sacs_offerts){
    if(e.sorti) continue;
    const pdv = e.pdv || _tourMonPdv();
    const kg = (Number(e.sacs) || 0) * (Number(e.poids_sac) || 0);
    const r = await _tourDeduireStock(e.formule, kg, pdv);
    if(r.erreur && !r.kgSortis) return { msg: 'Visite enregistrée, mais les sacs ne sont PAS sortis du stock : ' + r.erreur + '. Réessayez « Visite faite ».', garder: true };
    if(r.erreur){
      // Une partie est déjà sortie : on la note tout de suite, sinon un nouvel
      // appui la ressortirait.
      Object.assign(e, { sorti: true, sorti_le: _tourAujourdhui(), pdv, kg_sortis: r.kgSortis });
      await SB.from('gp_tour_visites').update({ sacs_offerts: v.sacs_offerts }).eq('id', v.id).eq('admin_id', GP_ADMIN_ID);
      return { msg: `Seuls ${fmt(r.kgSortis)} kg sur ${fmt(kg)} sont sortis du stock (${r.erreur}). Corrigez le reste par un ajustement de stock.`, garder: true };
    }
    const reste = kg - r.kgSortis;
    if(reste > 0.001) avert.push(`${e.formule} : le stock de « ${pdv} » n'affichait que ${fmt(r.kgSortis)} kg sur ${fmt(kg)} kg. Faites un comptage.`);
    Object.assign(e, { sorti: true, sorti_le: _tourAujourdhui(), pdv, kg_sortis: r.kgSortis });
  }
  const { error } = await SB.from('gp_tour_visites').update({ sacs_offerts: v.sacs_offerts, updated_at: new Date().toISOString() })
    .eq('id', v.id).eq('admin_id', GP_ADMIN_ID);
  if(error) return { msg: 'Les sacs sont sortis du stock, mais la fiche ne l\'a pas noté (' + error.message + '). Réappuyez sur « Visite faite » : les sacs ne ressortiront pas.', garder: true };
  if(avert.length) return { msg: '✅ Visite enregistrée et sacs sortis. ' + avert.join(' ') };
  return {};
}

function _tourHtmlEssaisBord(){
  const es = tourBilanEssais(TOUR_VISITES);
  const so = tourSacsOfferts(TOUR_VISITES);
  const enCours = TOUR_VISITES.filter(v => v.statut === 'faite' && v.essai_accepte
    && !TOUR_VISITES.some(c => c.type === 'C' && c.statut === 'faite' && c.essai_de === v.id));
  const lignes = es.map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--border);font-size:13px">
      <b>${_tourEsc(e.eleveur || '—')}</b> · ${e.espece === 'poisson' ? '🐟' : '🐇'} ${_tourDate(e.depart)} → ${_tourDate(e.retour)}
      <div>SADARI : <b>${e.sadari.gain >= 0 ? '+' : ''}${e.sadari.gain} kg</b> par animal (${e.sadari.gainPct >= 0 ? '+' : ''}${e.sadari.gainPct} %)${e.sadari.morts ? ` · ${e.sadari.morts} mort(s)` : ''}
        ${e.temoin.gain != null ? ` · témoin : ${e.temoin.gain >= 0 ? '+' : ''}${e.temoin.gain} kg · <b>écart ${e.ecart >= 0 ? '+' : ''}${e.ecart} kg</b>` : ''}
        ${e.continue ? ' · <span class="badge bdg-g" style="font-size:10px">continue avec SADARI</span>' : ''}</div></div>`).join('');
  return `<div class="card"><div class="card-title"><div class="ct-left"><span>⚖️ Les essais</span></div></div>
    <div style="font-size:13px;margin-bottom:6px">${enCours.length} essai(s) en cours · ${es.length} terminé(s) · ${so.sacs} sac(s) offert(s), ${fmt(so.kg)} kg sortis du stock</div>
    ${enCours.length ? `<div style="font-size:12px;color:var(--textm);margin-bottom:6px">À repeser : ${enCours.map(v => _tourEsc(v.eleveur_nom) + ' (' + _tourDate(tourAjouterJours(v.date_prevue, 7 * TOUR_RETOUR_SEMAINES)) + ')').join(' · ')}</div>` : ''}
    ${lignes || '<div class="page-sub">Aucun essai terminé pour le moment.</div>'}</div>`;
}

// ── Étape 3 : achats, vidéo, parrainage ──────────────────────────

function _tourConv(){ return tourConversions(TOUR_VISITES, TOUR_VENTES, GP_CLIENTS); }

function _tourHtmlAchatsVisite(v){
  if(v.statut !== 'faite') return '';
  const k = _tourConv()[v.id];
  let html;
  if(!k || !k.client){
    html = `<span style="color:var(--textm)">🛒 Pas encore de fiche client à ce nom ou à ce numéro : aucun achat connu.</span>`;
  }else if(!k.achats){
    html = `<span style="color:var(--textm)">🛒 ${_tourEsc(k.client.nom)} n'a rien acheté depuis la visite.</span>`;
  }else{
    html = `🛒 <b>${k.achats} achat(s)</b> depuis la visite : <b>${fmt(k.kg)} kg</b>, ${fmt(k.montant)} F (premier le ${_tourDate(k.premier)})
      ${k.gagne ? ' <span class="badge bdg-g" style="font-size:10px">client gagné</span>' : ''}`;
  }
  let par = '';
  if(v.parrain_client_id){
    const p = (GP_CLIENTS || []).find(c => String(c.id) === String(v.parrain_client_id));
    const nom = p ? _tourEsc(p.nom) : 'le parrain';
    if(v.parrainage_sac && v.parrainage_sac.sorti) par = `🤝 Sac offert à ${nom} le ${_tourDate(v.parrainage_sac.sorti_le)}`;
    else if(k && k.achats) par = `🤝 <b>1 sac à offrir à ${nom}</b> <button class="btn btn-g btn-sm" onclick="tourOffrirSacParrain('${v.id}')">🎁 Sac offert</button>`;
    else par = `🤝 Parrain : ${nom} (son sac sera offert au premier achat)`;
  }
  return `<div style="font-size:12px;margin-top:4px">${html}</div>${par ? `<div style="font-size:12px;margin-top:4px">${par}</div>` : ''}`;
}

function _tourHtmlClientsVideo(v){
  const ids = Array.isArray(v.video_clients) ? v.video_clients : [];
  if(!ids.length) return '<div style="font-size:12px;color:var(--textm)">Aucun client relié.</div>';
  const t = tourVentesVideo(v, TOUR_VENTES);
  return ids.map(id => { const c = (GP_CLIENTS || []).find(x => String(x.id) === String(id));
      return `<span class="badge bdg-b" style="font-size:11px;margin:2px 4px 2px 0">${_tourEsc(c ? c.nom : '?')}
        <a href="javascript:void(0)" onclick="tourRetirerClientVideo('${v.id}','${_tourEsc(id)}')" style="margin-left:4px">✕</a></span>`; }).join('')
    + `<div style="font-size:12px;margin-top:4px">Leurs achats depuis la vidéo : <b>${fmt(t.kg)} kg</b>, ${fmt(t.montant)} F</div>`;
}

function tourAjouterClientVideo(id, saisie){
  const v = TOUR_VISITES.find(x => x.id === id);
  const c = _tourTrouverClient(saisie);
  const champ = document.getElementById('tv_cli');
  if(!v) return;
  if(!c){ notify("Ce client n'est pas dans la liste : il faut d'abord sa fiche client (elle se crée à la vente).", 'gold'); return; }
  v.video_clients = Array.isArray(v.video_clients) ? v.video_clients : [];
  if(!v.video_clients.includes(String(c.id))) v.video_clients.push(String(c.id));
  if(champ) champ.value = '';
  const aff = document.getElementById('tv_cli_liste_aff'); if(aff) aff.innerHTML = _tourHtmlClientsVideo(v);
}

function tourRetirerClientVideo(id, cid){
  const v = TOUR_VISITES.find(x => x.id === id);
  if(!v) return;
  v.video_clients = (v.video_clients || []).filter(x => String(x) !== String(cid));
  const aff = document.getElementById('tv_cli_liste_aff'); if(aff) aff.innerHTML = _tourHtmlClientsVideo(v);
}

// Le sac du parrain : on choisit l'aliment, il sort du stock, on le note sur
// la visite, puis WhatsApp s'ouvre avec le message de remerciement.
async function tourOffrirSacParrain(id){
  const v = TOUR_VISITES.find(x => x.id === id);
  if(!v) return;
  if(v.parrainage_sac && v.parrainage_sac.sorti){ notify('Ce sac est déjà offert.', 'gold'); return; }
  const p = (GP_CLIENTS || []).find(c => String(c.id) === String(v.parrain_client_id));
  const m = _tourModal();
  m.innerHTML = `<div class="card" style="width:100%;max-width:480px;margin:40px auto 0">
    <div class="card-title"><div class="ct-left"><span>🎁 Sac offert à ${_tourEsc(p ? p.nom : 'le parrain')}</span></div>
      <button class="btn btn-out btn-sm" onclick="tourFermerFiche()">✕</button></div>
    <div style="font-size:13px;margin-bottom:6px">Pour avoir amené <b>${_tourEsc(v.eleveur_nom)}</b>, qui a acheté.</div>
    <div id="tr_sac_ajout"></div>
    <div id="tp_btn"></div></div>`;
  m.style.display = 'flex';
  TOUR_FICHE = { sacs_offerts: [], type: 'X', visite: v.id };
  await tourPreparerSac();
}

async function tourConfirmerSacParrain(id){
  const v = TOUR_VISITES.find(x => x.id === id);
  if(!v || TOUR_ENVOI) return;
  const formule = document.getElementById('tr_sac_f')?.value;
  const poids = parseFloat(String(document.getElementById('tr_sac_p')?.value || '').replace(',', '.'));
  if(!(poids > 0)){ _tourSignalerManquants([{ id: 'tr_sac_p', msg: 'Le poids du sac, en kg.' }]); return; }
  TOUR_ENVOI = true;
  try{
    const r = await _tourDeduireStock(formule, poids, document.getElementById('tr_sac_pdv')?.value);
    if(r.erreur && !r.kgSortis){ notify('Le sac n\'est PAS sorti du stock : ' + r.erreur, 'r'); return; }
    const sac = { formule, poids_sac: poids, sorti: true, sorti_le: _tourAujourdhui(), pdv: r.pdv, kg_sortis: r.kgSortis };
    v.parrainage_sac = sac;
    const { error } = await SB.from('gp_tour_visites').update({ parrainage_sac: sac, updated_at: new Date().toISOString() })
      .eq('id', v.id).eq('admin_id', GP_ADMIN_ID);
    if(error){ notify('Le sac est sorti du stock, mais la visite ne l\'a pas noté (' + error.message + '). Ne recommencez pas : prévenez l\'administrateur.', 'r'); return; }
    if(r.kgSortis < poids - 0.001) notify(`Sac noté. Le stock de « ${r.pdv} » n'affichait que ${fmt(r.kgSortis)} kg : faites un comptage.`, 'gold');
    else notify('🎁 Sac offert, sorti du stock');
    const p = (GP_CLIENTS || []).find(c => String(c.id) === String(v.parrain_client_id));
    const tel = p && (p.whatsapp || p.telephone);
    if(tel && typeof detecterPays === 'function'){
      const d = detecterPays(tel);
      if(d && d.numero_whatsapp){
        const k = _tourConv()[v.id];
        const filleul = (k && k.client && k.client.nom) || v.eleveur_nom;
        const txt = `Bonjour ${p.nom}, merci ! Grâce à vous, ${filleul} a rejoint SADARI. Comme promis, un sac de ${formule} vous est offert : il vous attend. — SADARI, WhatsApp +228 70 99 20 18`;
        try{ window.open('https://wa.me/' + d.numero_whatsapp + '?text=' + encodeURIComponent(txt), '_blank'); }catch(_){}
      }
    }
    tourFermerFiche();
    _tourAfficher();
  }finally{ TOUR_ENVOI = false; }
}

// ── Vidéo d'une visite ────────────────────────────────────────────

function tourOuvrirVideo(id){
  const v = TOUR_VISITES.find(x => x.id === id);
  if(!v){ notify('Visite introuvable : rechargez la page.', 'r'); return; }
  const cal = tourCalendrier(TOUR_DEBUT, TOUR_NB_SEMAINES);
  const s = tourSemaineDe(v.date_prevue, cal);
  const m = _tourModal();
  m.innerHTML = `<div class="card" style="width:100%;max-width:520px;margin:40px auto 0">
    <div class="card-title"><div class="ct-left"><span>🎥 Vidéo — ${_tourEsc(v.eleveur_nom || '')}</span></div>
      <button class="btn btn-out btn-sm" onclick="tourFermerFiche()">✕</button></div>
    ${v.autorisation ? '' : '<div style="color:var(--red);font-size:13px;margin-bottom:8px">⚠️ Pas d\'autorisation signée pour cette visite : ne publiez pas.</div>'}
    <div class="fr" id="trw_vurl"><label>Lien de la vidéo</label><input type="url" id="tv_url" placeholder="https://youtu.be/…" value="${_tourEsc(v.video_url || '')}"></div>
    <div class="fr"><label>Date de publication</label><input type="date" id="tv_date" value="${_tourEsc(v.video_date || (s ? s.dimanche : ''))}"></div>
    <div style="font-size:12px;color:var(--textm);margin:6px 0">À remplir 7 jours après la publication :</div>
    <div class="fg2">
      <div class="fr"><label>Vues</label><input type="number" min="0" id="tv_vues" value="${v.vues != null ? v.vues : ''}"></div>
      <div class="fr"><label>Messages WhatsApp reçus</label><input type="number" min="0" id="tv_msg" value="${v.messages_wa != null ? v.messages_wa : ''}"></div>
    </div>
    <div class="fr"><label>Clients venus par cette vidéo (quand un éleveur appelle, demandez-lui laquelle il a vue)</label>
      <input type="text" id="tv_cli" list="tv_cli_liste" placeholder="Nom ou téléphone du client" onchange="tourAjouterClientVideo('${v.id}', this.value)">
      <datalist id="tv_cli_liste">${(GP_CLIENTS || []).slice(0, 2000).map(c => `<option value="${_tourEsc(c.nom)}">${_tourEsc(c.telephone || '')}</option>`).join('')}</datalist>
      <div id="tv_cli_liste_aff" style="margin-top:4px">${_tourHtmlClientsVideo(v)}</div></div>
    <div class="fr"><label>Sacs vendus à des clients non enregistrés (facultatif)</label><input type="number" min="0" id="tv_sacs" value="${v.sacs_video != null ? v.sacs_video : ''}"></div>
    <button class="btn btn-g" style="margin-top:10px" onclick="tourEnregistrerVideo('${v.id}')">Enregistrer</button></div>`;
  m.style.display = 'flex';
}

async function tourEnregistrerVideo(id){
  const g = x => document.getElementById(x)?.value;
  const n = x => { const t = g(x); return t === '' || t == null ? null : Math.max(0, parseInt(t, 10) || 0); };
  const url = String(g('tv_url') || '').trim();
  if(url && !/^https?:\/\//i.test(url)){
    _tourSignalerManquants([{ id: 'tv_url', msg: 'Collez le lien complet, qui commence par https://' }], 'Le lien de la vidéo est incomplet (en rouge).');
    return;
  }
  const vv = TOUR_VISITES.find(x => x.id === id);
  const maj = { video_clients: (vv && Array.isArray(vv.video_clients)) ? vv.video_clients : [], video_url: url || null, video_date: g('tv_date') || null, vues: n('tv_vues'),
                messages_wa: n('tv_msg'), sacs_video: n('tv_sacs'), updated_at: new Date().toISOString() };
  const { error } = await SB.from('gp_tour_visites').update(maj).eq('id', id).eq('admin_id', GP_ADMIN_ID);
  if(error){ notify("La vidéo n'est pas enregistrée : " + error.message, 'r'); return; }
  notify('🎥 Vidéo enregistrée');
  tourFermerFiche();
  await renderTour();
}

if(typeof PAGE_RENDERERS !== 'undefined'){
  PAGE_RENDERERS.tour = renderTour;
}
