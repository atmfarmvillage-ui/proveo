// ══════════════════════════════════════════════════
// PROVENDA — BOUTIQUE VÉTO & MATÉRIEL D'ÉLEVAGE
//
// Porté depuis la boutique de ZONEO (public/js/boutique.js), à fonctionnalités
// égales, MAIS sur le modèle de Provéo : le stock reste en LOTS
// (`gp_stock_veto`, une ligne par réception, avec sa propre péremption) parce
// qu'un vaccin acheté en mars et un acheté en octobre ne périment pas le même
// jour, et que la vente sort en FIFO par péremption. ZONEO garde son stock dans
// une colonne : il n'a pas besoin du lot.
//
// Ce que la leçon de ZONEO apporte ici :
//   · six statuts, péremption d'abord, dont « Manque N » — un négatif n'est PAS
//     une rupture : « rupture » dit de réapprovisionner, un négatif dit que le
//     stock noté est FAUX et qu'il faut compter ;
//   · un négatif compte pour ZÉRO dans la valeur du stock, sinon la valeur mentirait ;
//   · sorties manuelles tracées (perte, casse, péremption, don) — un flacon cassé
//     ne pouvait jusqu'ici sortir que par une vente, donc restait éternellement en stock ;
//   · photo réduite au navigateur, fiche remplie par KEPELA, repère de prix,
//     « un client cherche… », palmarès des demandes, publication sur le marché MIGNA.
//
// La vente reste dans ventes.js (type_produit='veto') : on n'ouvre pas un
// deuxième chemin vers le stock.
// ══════════════════════════════════════════════════

let GP_VETO_CATALOGUE = [];
let GP_VETO_LOTS = [];          // lots visibles du dernier rendu (sert aux modales)
let GP_VETO_LOTS_VUE = [];      // lots du point de vente AFFICHÉ (tableau, alertes, recherche)
let GP_VETO_PDVS = [];          // points de vente secondaires (hors Production)
const VETO_PDV_TOUS = '__tous__';

// ── 📍 Le point de vente affiché (DG 02/12) ──
// Pure et testée : admin = son choix mémorisé s'il existe encore, sinon
// Production ; secrétaire = son point de vente, quoi qu'il y ait en mémoire.
function vetoPdvVue(role, monPDV, PDVS, memo){
  if(role!=='admin') return monPDV||'Production';
  const m = memo!==undefined ? memo : _vPdvMemo();
  if(m===VETO_PDV_TOUS || m==='Production' || (PDVS||[]).includes(m)) return m;
  return 'Production';
}
function vetoLotsVue(lots, vue){
  if(vue===VETO_PDV_TOUS) return (lots||[]).slice();
  return (lots||[]).filter(l=>l.pdv_nom===vue);
}
function vetoPdvLibelle(vue){
  return vue===VETO_PDV_TOUS ? 'tous les points de vente' : (vue==='Production' ? 'Production' : vue);
}
// Mémoire du choix, par téléphone. Navigation privée / stockage bloqué : on
// retombe sur Production, la page marche quand même.
function _vPdvMemo(){ try{ return localStorage.getItem('veto_pdv_vue')||''; }catch(_){ return ''; } }
function vetoChoisirPdvVue(v){
  try{ localStorage.setItem('veto_pdv_vue', v); }catch(_){}
  renderVeto();
}
function renderVetoPdvVue(vue, PDVS){
  const el=document.getElementById('veto-pdv-vue'); if(!el) return;
  if(GP_ROLE!=='admin'){
    el.innerHTML=`<div style="font-size:12px;font-weight:700">📍 Stock de : <span style="color:var(--g6)">${_vEsc(vue)}</span></div>`;
    return;
  }
  const opts=[['Production','🏭 Production (siège)']].concat((PDVS||[]).filter(n=>n!=='Production').map(n=>[n,'📍 '+n])).concat([[VETO_PDV_TOUS,'Σ Tous les points de vente (total)']]);
  el.innerHTML=`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <label for="veto-pdv-sel" style="font-size:12px;font-weight:700">📍 Stock de :</label>
    <select id="veto-pdv-sel" onchange="vetoChoisirPdvVue(this.value)" style="flex:1;min-width:180px;max-width:320px">
      ${opts.map(([v,l])=>`<option value="${_vEsc(v)}"${v===vue?' selected':''}>${_vEsc(l)}</option>`).join('')}
    </select></div>`;
}

// ⚠️ Valeurs ACCENTUÉES conservées telles quelles : elles sont déjà en base.
// « matériel » est ajouté pour les outils d'élevage (mangeoire, abreuvoir, pince).
const VETO_CATEGORIES = [
  'vaccin','antibiotique','trypanocide','anticoccidien','déparasitant',
  'antiparasitaire-externe','antifongique','anti-inflammatoire','vitamine',
  'anti-stress','reproduction','désinfectant','antiseptique',
  'matériel','materiel-veto','autre',
];
const VETO_CAT_INFO = {
  'vaccin':                  { icon:'💉', l:'Vaccin' },
  'antibiotique':            { icon:'💊', l:'Antibiotique' },
  'trypanocide':             { icon:'🩸', l:'Trypanocide' },
  'anticoccidien':           { icon:'🐣', l:'Anticoccidien' },
  'déparasitant':            { icon:'🐛', l:'Déparasitant (interne)' },
  'antiparasitaire-externe': { icon:'🪰', l:'Antiparasitaire externe' },
  'antifongique':            { icon:'🍄', l:'Antifongique' },
  'anti-inflammatoire':      { icon:'🔥', l:'Anti-inflammatoire / douleur' },
  'vitamine':                { icon:'🧪', l:'Vitamine & minéraux' },
  'anti-stress':             { icon:'⚡', l:'Anti-stress & électrolytes' },
  'reproduction':            { icon:'🐄', l:'Reproduction & hormones' },
  'désinfectant':            { icon:'🧼', l:'Désinfectant & hygiène' },
  'antiseptique':            { icon:'🩹', l:'Antiseptique & soin de plaie' },
  'matériel':                { icon:'🪣', l:'Matériel d\'élevage' },
  'materiel-veto':           { icon:'🔧', l:'Matériel vétérinaire' },
  'autre':                   { icon:'📦', l:'Autre' },
};
// Ce qui n'est PAS un médicament se commande à distance sur MIGNA ; tout le
// reste part en retrait en boutique. Le Worker applique la même règle.
const VETO_CAT_MATERIEL = ['matériel','materiel-veto'];
const VETO_UNITES = ['unité','pièce','flacon','boîte','sachet','dose','comprimé','paquet','lot','100g','1Kg','kg','100ml','ml','L'];

// Motifs d'une sortie qui n'est PAS une vente. Sans eux, un produit cassé ou
// périmé reste en stock pour toujours et l'inventaire ne tombe jamais juste.
const VETO_MOTIFS = [
  { v:'perte',      l:'Perte / vol' },
  { v:'casse',      l:'Casse' },
  { v:'peremption', l:'Périmé — détruit' },
  { v:'don',        l:'Don / échantillon' },
  { v:'usage',      l:'Utilisé à la ferme' },
  { v:'ajustement', l:'Ajustement d\'inventaire' },
];

function vetoCatInfo(v){ return VETO_CAT_INFO[v] || VETO_CAT_INFO['autre']; }
function _vEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _vQ(n){ n=Number(n)||0; return (Math.round(n*100)/100).toLocaleString('fr-FR'); }
function _vToday(){ return (typeof today==='function') ? today() : new Date().toISOString().slice(0,10); }
function _vIaBase(){ return (typeof IA_WORKER!=='undefined' && IA_WORKER) ? IA_WORKER : 'https://proveo-ia.atm-farmvillage.workers.dev'; }
async function _vToken(){ try{ const{data:{session}}=await SB.auth.getSession(); return session?.access_token||null; }catch(e){ return null; } }

async function loadVetoCatalogue(){
  const{data,error}=await SB.from('gp_produits_veto').select('*')
    .eq('admin_id',GP_ADMIN_ID).order('nom');
  if(error){ console.error('[veto] catalogue', error); }
  // Le catalogue garde les produits archivés hors de la vue, mais leur stock
  // existe encore : il reste visible dans « Stock par point de vente ».
  GP_VETO_CATALOGUE = (data||[]).filter(p=>p.actif!==false);
  return GP_VETO_CATALOGUE;
}

// LECTURE PAGINÉE. C'est la raison pour laquelle ZONEO a mis le stock en
// colonne : au-delà de 1000 lignes, PostgREST tronque EN SILENCE et le stock
// affiché devient faux. On a déjà payé ce piège sur les matières premières.
async function _vetoFetchLots(){
  const PAS=1000; let from=0, out=[];
  for(;;){
    const{data,error}=await SB.from('gp_stock_veto').select('*')
      .eq('admin_id',GP_ADMIN_ID)
      .order('date_peremption',{ascending:true,nullsFirst:false})
      .range(from, from+PAS-1);
    if(error){ console.error('[veto] lots', error); break; }
    const n=(data||[]).length;
    out=out.concat(data||[]);
    if(n<PAS) break;
    from+=PAS;
  }
  return out;
}

// Stock courant agrégé par produit pour un PDV donné (somme des lots).
// Utilisé par la vente — signature inchangée.
function vetoStockCourant(lots, pdvNom){
  const map={};
  (lots||[]).filter(l=>l.pdv_nom===pdvNom).forEach(l=>{
    const k=l.produit_id||l.produit_nom;
    if(!map[k]) map[k]={produit_id:l.produit_id,nom:l.produit_nom,unite:l.unite,qte:0};
    map[k].qte += Number(l.qte||0);
  });
  return map;
}

// Agrège TOUS les PDV visibles par produit, et retient la péremption la plus
// proche parmi les lots qui ont encore de la quantité : une date sur un lot vide
// n'alerte personne.
function vetoAgregerLots(lots){
  const map={};
  (lots||[]).forEach(l=>{
    const k=l.produit_id||l.produit_nom;
    if(!map[k]) map[k]={produit_id:l.produit_id,nom:l.produit_nom,unite:l.unite,qte:0,perem:null,nbLots:0};
    const a=map[k];
    a.qte += Number(l.qte||0);
    if(Number(l.qte||0)>0){
      a.nbLots++;
      if(l.date_peremption && (!a.perem || l.date_peremption < a.perem)) a.perem = l.date_peremption;
    }
  });
  return map;
}

function vetoJoursPeremption(d){
  if(!d) return null;
  const minuit=new Date(); minuit.setHours(0,0,0,0);
  return Math.round((new Date(d+'T00:00:00') - minuit)/86400000);
}

// Statut prioritaire : la péremption passe devant le stock (un produit périmé
// ne se vend pas, même s'il en reste cent).
function vetoStatut(agg, seuil){
  const jp = vetoJoursPeremption(agg && agg.perem);
  if(jp!=null && jp<0)   return { k:'perime',  l:'Périmé',               c:'var(--red)',   r:0 };
  const stock = Number((agg&&agg.qte)||0), s = Number(seuil||0);
  // ⚠️ Négatif ≠ rupture. « Rupture » = va réapprovisionner.
  //    Négatif = le stock noté est faux, il faut COMPTER.
  if(stock<0)            return { k:'negatif', l:'Manque '+_vQ(-stock), c:'var(--red)',   r:0 };
  if(stock===0)          return { k:'rupture', l:'Rupture',              c:'var(--red)',   r:0 };
  if(jp!=null && jp<=30){
    const l = jp===0 ? 'Périme ce jour' : jp===1 ? 'Périme demain' : 'Périme dans '+jp+' j';
    return { k:'bientot', l, c:'var(--gold)', r:1 };
  }
  if(s>0 && stock<=s)    return { k:'bas',     l:'Stock bas',            c:'var(--gold)',  r:1 };
  return { k:'ok', l:'OK', c:'var(--green)', r:2 };
}

// Valeur du stock + compteurs d'alerte, en UNE fonction pure et testée.
// Un négatif compte pour ZÉRO dans la valeur : un produit à −2 n'est pas de
// l'argent en moins sur l'étagère, c'est un comptage à refaire. Chez ZONEO,
// avoir oublié ce Math.max a retiré 3 000 F du patrimoine pour un seul article.
function vetoValeurEtCompteurs(catalogue, AGG){
  const out={valeur:0,nbPerime:0,nbBientot:0,nbRupture:0,nbBas:0};
  (catalogue||[]).forEach(p=>{
    const a=(AGG||{})[p.id] || {qte:0,perem:null};
    out.valeur += Math.max(0, Number(a.qte||0)) * Number(p.prix_vente||0);
    const k=vetoStatut(a, p.seuil_alerte).k;
    if(k==='perime') out.nbPerime++;
    else if(k==='bientot') out.nbBientot++;
    else if(k==='rupture'||k==='negatif') out.nbRupture++;
    else if(k==='bas') out.nbBas++;
  });
  return out;
}

// ══════════════════════════════════════════════════
// L'ÉCRAN
// ══════════════════════════════════════════════════
async function renderVeto(){
  if(!GP_ADMIN_ID) return;
  await loadVetoCatalogue();
  const{data:pdvsData}=await SB.from('gp_points_vente').select('nom')
    .eq('admin_id',GP_ADMIN_ID).order('nom');
  const PDVS=(pdvsData||[]).map(p=>p.nom);
  const L=await _vetoFetchLots();

  remplirSelectsVeto(PDVS);

  // Cloisonnement : un non-admin ne voit que son PDV + Production
  const monPDV = GP_POINT_VENTE||'Production';
  const lotsVisibles = (GP_ROLE==='admin') ? L : L.filter(l=>l.pdv_nom===monPDV||l.pdv_nom==='Production');
  GP_VETO_LOTS = lotsVisibles;
  GP_VETO_PDVS = PDVS;

  // 📍 UN POINT DE VENTE À LA FOIS (DG 02/12 : « les stocks sont mélangés »).
  // Le tableau additionnait tous les dépôts : 10 L affichés sans savoir où ils
  // étaient. Admin : il choisit (Production par défaut, ou « Tous ») ;
  // secrétaire : SON point de vente, sans choix. Les lots de tous les dépôts
  // accessibles restent dans GP_VETO_LOTS (bloc « Stock par point de vente »,
  // disponibilité MIGNA, sorties).
  const vue = vetoPdvVue(GP_ROLE, monPDV, PDVS);
  const lotsVue = vetoLotsVue(lotsVisibles, vue);
  GP_VETO_LOTS_VUE = lotsVue;
  renderVetoPdvVue(vue, PDVS);
  // La Réception propose d'abord le point de vente qu'on regarde.
  const rp=document.getElementById('vtk_pdv');
  if(rp && GP_ROLE==='admin' && vue!==VETO_PDV_TOUS) rp.value=vue;

  const todayStr=_vToday();
  const in30=new Date(Date.now()+30*86400000).toISOString().slice(0,10);

  const AGG = vetoAgregerLots(lotsVue);
  const parProduitId = {}; GP_VETO_CATALOGUE.forEach(p=>{ parProduitId[p.id]=p; });

  // ── KPIs ──
  // La valeur du stock ignore les négatifs : un produit à −2 n'est pas de
  // l'argent en moins sur l'étagère, c'est un comptage à refaire.
  const {valeur, nbPerime, nbBientot, nbRupture, nbBas} = vetoValeurEtCompteurs(GP_VETO_CATALOGUE, AGG);
  const kpisEl=document.getElementById('veto-kpis');
  if(kpisEl) kpisEl.innerHTML=`
    <div class="econo-box"><div class="econo-val">${GP_VETO_CATALOGUE.length}</div><div class="econo-lbl">Produits au catalogue</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--green)">${fmt(valeur)} F</div><div class="econo-lbl">Valeur du stock · ${_vEsc(vetoPdvLibelle(vue))}</div></div>
    <div class="econo-box"><div class="econo-val" style="color:${(nbPerime+nbBientot)?'var(--gold)':'var(--green)'}">${nbPerime+nbBientot}</div><div class="econo-lbl">Péremption</div></div>
    <div class="econo-box"><div class="econo-val" style="color:${(nbRupture+nbBas)?'var(--red)':'var(--green)'}">${nbRupture+nbBas}</div><div class="econo-lbl">Rupture / manque / bas</div></div>`;

  renderVetoAlertes(lotsVue, todayStr, in30);
  renderVetoCompleter();
  renderVetoCatalogue(AGG);
  renderVetoStockParPDV(lotsVisibles, todayStr, in30);

  // Le micro n'est proposé que si le téléphone sait dicter : on ne promet pas
  // un bouton qui ne marchera pas.
  const mic=document.getElementById('vbz-mic');
  if(mic) mic.style.display = (window.SpeechRecognition||window.webkitSpeechRecognition) ? '' : 'none';
  renderVetoDemandes();
  // MIGNA SUIT TOUT SEUL (DG 01/12, Lot 2) : ce qui n'est pas à jour sur le
  // marché l'est, en arrière-plan. Admin seulement : la vitrine MIGNA est
  // rattachée à l'e-mail du PROPRIÉTAIRE, jamais à celui d'une secrétaire.
  // La disponibilité MIGNA = les lots VENDABLES (non périmés), pas l'agrégat.
  if(GP_ROLE==='admin') vetoMignaRattraper(vetoDispoMigna(lotsVisibles), AGG);
}

// ══════════════════════════════════════════════════
// 🛍️ MIGNA AUTOMATIQUE — comme le « Plan A » de ZONEO
// Chaque produit du catalogue part sur le marché MIGNA sans qu'on appuie sur
// 🛍️ : à chaque affichage de la page, on publie ce qui ne l'a jamais été et on
// remet à jour ce dont la disponibilité a changé (migna_en_stock ≠ stock réel,
// p. ex. une synchro ratée après une vente). Rien ne change sur la règle :
// les médicaments restent « retrait en boutique seulement » (décidé par le
// pont), le stock exact n'est jamais publié, seulement disponible / épuisé.
// Pas publié : un produit SANS PRIX (le pont le refuse, on le dit dans le
// bandeau) et un produit marqué « Ne pas mettre sur MIGNA ».
// ══════════════════════════════════════════════════
let _vMignaEnCours=new Set(), _vMignaEchecs=new Set(), _vMignaRattrapage=false;

// CE QUI EST VENDABLE, pas ce qui est sur l'étagère (DG 02/12) : MIGNA
// annonçait « disponible » un Delprotect périmé depuis février 2025, parce
// que la disponibilité ne regardait que la quantité. Un lot périmé ne compte
// plus : même règle que le statut « Périmé » de la page (vetoJoursPeremption
// < 0, minuit contre minuit — bon jusqu'au soir de sa date). Un lot sans date
// (une pince) reste vendable. Pure et testée. Forme { id: { qte } } pour
// remplacer l'agrégat partout où l'on décide de la disponibilité MIGNA.
function vetoDispoMigna(lots){
  const map={};
  (lots||[]).forEach(l=>{
    const q=Number(l.qte||0);
    if(q<=0 || !l.produit_id) return;
    const jp=vetoJoursPeremption(l.date_peremption);
    if(jp!=null && jp<0) return;
    (map[l.produit_id]=map[l.produit_id]||{qte:0}).qte+=q;
  });
  return map;
}
function _vPrixMigna(p){ return Number(p.migna_prix)>0 ? Number(p.migna_prix) : (Number(p.prix_vente)||0); }

// Pure et testée : quels produits mettre à jour sur MIGNA, au plus `max`.
function vetoMignaAFaire(catalogue, agg, echecs, enCours, max){
  return (catalogue||[]).filter(p=>{
    if(p.actif===false || p.migna_exclu || !_vPrixMigna(p)) return false;
    if(echecs && echecs.has(p.id)) return false;
    if(enCours && enCours.has(p.id)) return false;
    if(!p.migna_publie_le) return true;                                  // jamais publié
    const dispo=Number(((agg||{})[p.id]||{}).qte||0)>0;
    // migna_en_stock vide = publié avant le 01/12 : on ne sait pas ce que
    // MIGNA affiche → on le remet d'aplomb une fois (c'est ce qui retire les
    // périmés déjà en vitrine).
    return p.migna_en_stock!==dispo;                                     // disponibilité changée ou inconnue
  }).slice(0, max||40);
}

// Le moteur : publie UN produit et retient le lien. Sans notification — c'est
// l'appelant qui parle (une fois pour tout le lot, ou pour le bouton 🛍️).
async function _vMignaPublier(id, dispo){
  if(_vMignaEnCours.has(id)) return {enCours:true};
  _vMignaEnCours.add(id);   // deux POST simultanés créaient deux fiches chez ZONEO
  try{
    const token=await _vToken();
    if(!token) return {error:'session expirée'};
    const{data:{session}}=await SB.auth.getSession();
    const r=await fetch(_vIaBase()+'/migna/publier',{
      method:'POST',
      headers:{'content-type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({produit_id:id, owner_email:(session&&session.user&&session.user.email)||null, en_stock:!!dispo})
    });
    const out=await r.json().catch(()=>({}));
    if(!r.ok||!out.ok) return {error:out.error||('erreur '+r.status)};
    const maj={ migna_produit_id:out.produit_id, migna_boutique_slug:out.boutique_slug||null,
      migna_publie_le:new Date().toISOString(), migna_en_stock:!!dispo };
    let{error}=await SB.from('gp_produits_veto').update(maj).eq('id',id).eq('admin_id',GP_ADMIN_ID);
    // Colonne pas encore en base : le lien est quand même retenu.
    if(error && /migna_en_stock/.test(error.message||'')){
      delete maj.migna_en_stock;
      ({error}=await SB.from('gp_produits_veto').update(maj).eq('id',id).eq('admin_id',GP_ADMIN_ID));
    }
    if(error) return {error:'publié, mais lien non retenu ('+error.message+')', out};
    const p=GP_VETO_CATALOGUE.find(x=>x.id===id); if(p) Object.assign(p, maj);
    return {ok:true, out};
  }catch(e){ return {error:(e&&e.message)||String(e)}; }
  finally{ _vMignaEnCours.delete(id); }
}

// dispo = vetoDispoMigna(lots) ; affichage = l'agrégat habituel (pour le ré-affichage).
async function vetoMignaRattraper(agg, affichage){
  if(_vMignaRattrapage) return;
  const aFaire=vetoMignaAFaire(GP_VETO_CATALOGUE, agg, _vMignaEchecs, _vMignaEnCours, 40);
  if(!aFaire.length) return;
  _vMignaRattrapage=true;
  let ok=0, ko=0, dernier='';
  try{
    for(const p of aFaire){
      const res=await _vMignaPublier(p.id, Number(((agg||{})[p.id]||{}).qte||0)>0);
      if(res.ok) ok++;
      else if(!res.enCours){ ko++; _vMignaEchecs.add(p.id); dernier=res.error||''; }   // pas de boucle sur un échec
      await new Promise(r=>setTimeout(r,350));
    }
  }finally{ _vMignaRattrapage=false; }
  // On dit les deux chiffres : un rattrapage muet laisse croire que tout est passé.
  if(ok) notify('🛍️ '+ok+' produit(s) mis à jour sur MIGNA'+(ko?' · '+ko+' en échec ('+dernier+')':''), ko?'r':'gold');
  else if(ko) notify('⚠️ MIGNA : '+ko+' produit(s) non publiés ('+dernier+')','r');
  if(ok){ try{ renderVetoCatalogue(affichage||vetoAgregerLots(GP_VETO_LOTS_VUE)); }catch(_){} }
}

// « Ne pas mettre sur MIGNA » coché sur un produit déjà publié : on le RETIRE
// du marché, et on oublie le lien pour que rien ne le republie en douce
// (vetoSyncMignaDispo republie tout produit qui a un migna_produit_id).
async function _vMignaRetirer(id){
  try{
    const token=await _vToken(); if(!token) return 'session expirée';
    const r=await fetch(_vIaBase()+'/migna/depublier',{
      method:'POST', headers:{'content-type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({produit_id:id})
    });
    const out=await r.json().catch(()=>({}));
    if(!r.ok||out.ok===false) return out.error||('erreur '+r.status);
    const{error}=await SB.from('gp_produits_veto').update({migna_produit_id:null, migna_publie_le:null, migna_boutique_slug:null}).eq('id',id).eq('admin_id',GP_ADMIN_ID);
    return error ? ('retiré, mais lien non effacé ('+error.message+')') : '';
  }catch(e){ return (e&&e.message)||String(e); }
}

// ══════════════════════════════════════════════════
// 🔀 DOUBLONS (DG 02/12 : « des produits enregistrés 2 fois — s'il y a déjà
// un produit, une notification, et ça va être juste un ajout de stock »)
// ══════════════════════════════════════════════════
let _vDoublonAccepte='';

// La clé de comparaison : minuscules, sans accents, sans espaces ni ponctuation.
// « Delprotect Pour On 1L » = « delprotect pour-on 1 l ». Pure et testée.
function vetoNomCle(nom){
  return String(nom||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]/g,'');
}
function _vLevenshtein(a,b){
  if(Math.abs(a.length-b.length)>2) return 3;
  const d=Array.from({length:a.length+1},(_,i)=>[i]);
  for(let j=1;j<=b.length;j++) d[0][j]=j;
  for(let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++)
    d[i][j]=Math.min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
  return d[a.length][b.length];
}
// Même produit probable : même clé ; ou l'un COMMENCE par l'autre (« Dexaveto
// 100ml » / « Dexaveto 100ml - Phosphate de… ») ; ou une faute de frappe
// (≤ 2 lettres) sur un nom assez long. Les chiffres doivent rester les mêmes :
// « Vitol 100 ml » et « Vitol 500 ml » sont deux produits.
function vetoRessemble(a,b){
  const ka=vetoNomCle(a), kb=vetoNomCle(b);
  if(!ka || !kb) return false;
  if(ka===kb) return true;
  const chiffres=k=>(k.match(/\d+/g)||[]).join('|');
  const [court,long]=ka.length<=kb.length?[ka,kb]:[kb,ka];
  // Le début de l'autre, à condition de ne pas couper un nombre : « vitol100 »
  // n'est pas le début de « vitol1000 ».
  if(court.length>=8 && long.startsWith(court) && !/\d/.test(long.charAt(court.length) + '') ) return true;
  if(court.length>=8 && chiffres(ka)===chiffres(kb) && _vLevenshtein(ka,kb)<=2) return true;
  return false;
}
function vetoDoublonsDe(nom, catalogue, saufId){
  return (catalogue||[]).filter(p=>p.actif!==false && p.id!==saufId && vetoRessemble(nom, p.nom));
}
// Toutes les paires du catalogue (pour la fusion), sauf celles écartées.
function vetoPairesDoublons(catalogue, ecartees){
  const L=(catalogue||[]).filter(p=>p.actif!==false), out=[];
  for(let i=0;i<L.length;i++) for(let j=i+1;j<L.length;j++){
    const cle=[L[i].id,L[j].id].sort().join('|');
    if(ecartees && ecartees.includes(cle)) continue;
    if(vetoRessemble(L[i].nom, L[j].nom)) out.push({a:L[i], b:L[j], cle});
  }
  return out;
}
function _vPairesEcartees(){ try{ return JSON.parse(localStorage.getItem('veto_doublons_ecartes')||'[]'); }catch(_){ return []; } }

// Le stock d'un produit, point de vente par point de vente : « 10 L à Production · 2 à Kati ».
function _vStockTexte(p){
  const par={};
  (GP_VETO_LOTS||[]).filter(l=>l.produit_id===p.id).forEach(l=>{ par[l.pdv_nom]=(par[l.pdv_nom]||0)+Number(l.qte||0); });
  const e=Object.entries(par).filter(([,q])=>q!==0);
  return e.length ? e.map(([n,q])=>`${_vQ(q)} ${_vEsc(p.unite||'')} à ${_vEsc(n)}`).join(' · ') : 'pas de stock';
}

// Le cadre jaune sous le nom. Appelé en quittant le champ, après la lecture
// de la photo par KEPELA, et à l'enregistrement.
function vetoVerifierDoublon(){
  const box=document.getElementById('vcat_doublon'); if(!box) return [];
  const id=((document.getElementById('vcat_id')||{}).value||'');
  const nom=((document.getElementById('vcat_nom')||{}).value||'').trim();
  const L=nom ? vetoDoublonsDe(nom, GP_VETO_CATALOGUE, id||null).slice(0,3) : [];
  if(!L.length || (!id && _vDoublonAccepte===vetoNomCle(nom))){ box.style.display='none'; box.innerHTML=''; return L; }
  box.innerHTML=`<div style="background:rgba(232,197,71,.14);border:1.5px solid var(--gold);border-radius:10px;padding:9px 11px;font-size:11.5px;line-height:1.45">
    <div style="font-weight:700;margin-bottom:6px">⚠️ ${id?'Un autre produit porte un nom proche :':'Ce produit existe peut-être déjà :'}</div>
    ${L.map(p=>`<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:4px 0;border-top:1px dashed var(--border)">
      <div><b>${_vEsc(p.nom)}</b><div style="font-size:10.5px;color:var(--textm)">${_stockOuPrix(p)}</div></div>
      ${id?'':`<button type="button" class="btn btn-g btn-sm" onclick="vetoDoublonAjouterStock('${p.id}')">➕ Ajouter du stock</button>`}
    </div>`).join('')}
    ${id
      ? `<div style="font-size:10.5px;color:var(--textm);margin-top:5px">Si c'est le même produit, utilise <b>🔀 Doublons</b> au-dessus de la liste pour les fusionner.</div>`
      : `<button type="button" class="btn btn-out btn-sm" style="margin-top:7px" onclick="vetoDoublonAutre()">Non, c'est un autre produit</button>`}
  </div>`;
  box.style.display='block';
  return L;
  function _stockOuPrix(p){ return _vStockTexte(p)+(p.prix_vente?` · ${fmt(p.prix_vente)} F`:''); }
}
function vetoDoublonAjouterStock(id){
  vetoFermerProduit();
  const vue=(document.getElementById('veto-pdv-sel')||{}).value;
  if(!vetoAllerReception(id, vue)) notify('Ouvre 📥 Réception et choisis le produit existant.','gold');
  else notify('Produit existant choisi dans la Réception — saisis la quantité reçue ✓','gold');
}
function vetoDoublonAutre(){
  _vDoublonAccepte=vetoNomCle(((document.getElementById('vcat_nom')||{}).value||''));
  const box=document.getElementById('vcat_doublon'); if(box){ box.style.display='none'; box.innerHTML=''; }
  const err=document.getElementById('vcat_err'); if(err) err.textContent='';
}

// ── La fusion des doublons déjà en base (admin) ──
function vetoOuvrirDoublons(){
  const P=vetoPairesDoublons(GP_VETO_CATALOGUE, _vPairesEcartees());
  let m=document.getElementById('modal-veto-dbl');
  if(!m){
    m=document.createElement('div'); m.id='modal-veto-dbl';
    m.style.cssText='display:none;position:fixed;inset:0;z-index:1002;background:rgba(0,0,0,.78);align-items:center;justify-content:center;padding:16px';
    m.onclick=e=>{ if(e.target===m) m.style.display='none'; };
    document.body.appendChild(m);
  }
  const total=p=>(GP_VETO_LOTS||[]).filter(l=>l.produit_id===p.id).reduce((s,l)=>s+Number(l.qte||0),0);
  const carte=(x,cle,coche)=>`<label style="flex:1;min-width:200px;display:flex;gap:8px;align-items:flex-start;border:1px solid var(--border);border-radius:10px;padding:8px;cursor:pointer">
      <input type="radio" name="dbl-${cle}" value="${x.id}" ${coche?'checked':''} style="width:auto;margin-top:3px">
      ${x.photo_url?`<img src="${_vEsc(x.photo_url)}" alt="" style="width:44px;height:44px;object-fit:contain;background:#fff;border-radius:7px;flex:0 0 44px">`:''}
      <div style="font-size:11.5px;line-height:1.4"><b>${_vEsc(x.nom)}</b><br>
        <span style="color:var(--textm)">${_vEsc(x.unite||'')} · ${fmt(x.prix_vente||0)} F · ${_vStockTexte(x)}</span></div></label>`;
  m.innerHTML=`<div style="background:var(--card2);border:1px solid var(--border);border-radius:14px;padding:20px;max-width:760px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b>🔀 Produits en double</b>
      <button onclick="document.getElementById('modal-veto-dbl').style.display='none'" style="background:none;border:none;color:var(--textm);font-size:20px;cursor:pointer">✕</button></div>
    <div style="font-size:11.5px;color:var(--textm);margin-bottom:12px;line-height:1.45">Coche celui que tu <b>GARDES</b>. Le stock, les sorties et l'historique des ventes de l'autre passent dessus, puis l'autre est <b>archivé</b> (jamais effacé) et retiré de MIGNA. Une paire à la fois.</div>
    ${P.length ? P.map(({a,b,cle})=>{
      const garderA = total(a)>=total(b);
      return `<div id="dbl-${cle.replace('|','-')}" style="border:1px solid var(--border);border-radius:12px;padding:10px;margin-bottom:10px">
        ${a.unite!==b.unite?`<div style="font-size:11px;color:var(--red);font-weight:700;margin-bottom:6px">⚠️ Unités différentes (${_vEsc(a.unite)} / ${_vEsc(b.unite)}) — vérifie que c'est bien le même produit, sinon « Ce ne sont pas les mêmes ».</div>`:''}
        <div style="display:flex;gap:8px;flex-wrap:wrap">${carte(a,cle,garderA)}${carte(b,cle,!garderA)}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
          <button class="btn btn-g btn-sm" onclick="vetoFusionnerPaire('${cle}',this)">🔀 Fusionner</button>
          <button class="btn btn-out btn-sm" onclick="vetoEcarterPaire('${cle}')">Ce ne sont pas les mêmes</button>
        </div></div>`;
    }).join('') : '<div style="color:var(--green);font-size:12px">✅ Aucun doublon repéré.</div>'}
  </div>`;
  m.style.display='flex';
}
function vetoEcarterPaire(cle){
  try{ const L=_vPairesEcartees(); if(!L.includes(cle)) L.push(cle); localStorage.setItem('veto_doublons_ecartes', JSON.stringify(L)); }catch(_){}
  const el=document.getElementById('dbl-'+cle.replace('|','-')); if(el) el.remove();
  renderVetoCompleter();
}
async function vetoFusionnerPaire(cle, btn){
  const choix=document.querySelector(`input[name="dbl-${cle}"]:checked`);
  const [x,y]=cle.split('|');
  const keepId=choix?choix.value:x, dropId=keepId===x?y:x;
  const res=await vetoFusionner(keepId, dropId, btn);
  if(res && res.ok){
    const el=document.getElementById('dbl-'+cle.replace('|','-')); if(el) el.remove();
  }
}

// Le moteur de la fusion. Chaque étape vérifie son erreur ; à la première qui
// échoue on S'ARRÊTE et on dit ce qui est déjà fait — jamais de demi-fusion muette.
async function vetoFusionner(keepId, dropId, btn){
  if(GP_ROLE!=='admin'){ notify('La fusion est réservée à l\'administrateur.','r'); return {ok:false}; }
  const K=GP_VETO_CATALOGUE.find(p=>p.id===keepId), D=GP_VETO_CATALOGUE.find(p=>p.id===dropId);
  if(!K||!D||K.id===D.id) return {ok:false};
  const nbLots=(GP_VETO_LOTS||[]).filter(l=>l.produit_id===D.id).length;
  if(!confirm(`Fusionner « ${D.nom} » DANS « ${K.nom} » ?\n\n• ${nbLots} lot(s) de stock de « ${D.nom} » passent sur « ${K.nom} »\n• ses sorties et lignes de vente aussi\n• « ${D.nom} » est archivé et retiré de MIGNA`
    +(K.unite!==D.unite?`\n\n⚠️ Unités différentes : ${D.unite} → ${K.unite}. Les quantités ne sont PAS converties.`:''))) return {ok:false};
  const label=btn?btn.textContent:''; if(btn){ btn.disabled=true; btn.textContent='⏳ Fusion…'; }
  const fait=[];
  const stop=(etape,e)=>{ notify(`⚠️ Fusion arrêtée à « ${etape} » (${(e&&e.message)||e}). Déjà fait : ${fait.join(', ')||'rien'}. Rien n'est perdu : relance la fusion.`,'r',15000); return {ok:false, fait}; };
  try{
    if(D.migna_produit_id){
      const raison=await _vMignaRetirer(D.id);
      if(raison) return stop('retrait de MIGNA', raison);
      fait.push('retiré de MIGNA');
    }
    let r=await SB.from('gp_stock_veto').update({produit_id:K.id, produit_nom:K.nom, unite:K.unite||'unité'}).eq('produit_id',D.id).eq('admin_id',GP_ADMIN_ID);
    if(r.error) return stop('stock', r.error); fait.push('stock');
    r=await SB.from('gp_mouvements_veto').update({produit_id:K.id, produit_nom:K.nom}).eq('produit_id',D.id).eq('admin_id',GP_ADMIN_ID);
    if(r.error) return stop('sorties', r.error); fait.push('sorties');
    // Les lignes de vente : une annulation future recréditera le BON produit.
    r=await SB.from('gp_ventes_lignes').update({veto_id:K.id}).eq('veto_id',D.id);
    if(r.error) return stop('lignes de vente', r.error); fait.push('ventes');
    // Ce qui manque au produit gardé est repris du doublon (jamais écrasé).
    const comp={};
    ['photo_url','photo_originale_url','description','soigne','migna_prix'].forEach(k=>{ if(!K[k] && D[k]) comp[k]=D[k]; });
    if(!Number(K.prix_vente) && Number(D.prix_vente)) comp.prix_vente=D.prix_vente;
    if(!Number(K.prix_achat) && Number(D.prix_achat)) comp.prix_achat=D.prix_achat;
    if(!K.categorie && D.categorie) comp.categorie=D.categorie;
    if(Object.keys(comp).length){
      r=await SB.from('gp_produits_veto').update(comp).eq('id',K.id).eq('admin_id',GP_ADMIN_ID);
      if(r.error) return stop('compléter la fiche gardée', r.error); fait.push('fiche complétée');
    }
    r=await SB.from('gp_produits_veto').update({actif:false}).eq('id',D.id).eq('admin_id',GP_ADMIN_ID);
    if(r.error) return stop('archivage du doublon', r.error); fait.push('doublon archivé');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent=label; }
  }
  notify(`🔀 « ${D.nom} » fusionné dans « ${K.nom} » ✓`,'gold');
  await renderVeto();
  if(K.migna_produit_id) vetoSyncMignaDispo(K.id);
  return {ok:true, fait};
}

// ══════════════════════════════════════════════════
// 📦 LE STOCK DANS « MODIFIER » (DG 02/12 : « il n'y a pas la quantité »)
// Le stock vit en LOTS (une péremption par arrivage) : on montre ceux du
// point de vente choisi, et on RÉAJUSTE sur une quantité COMPTÉE, avec un
// motif obligatoire. Moins → sortie par les lots les plus anciens (FIFO,
// tracée dans gp_mouvements_veto) ; plus → un lot « Réajustement », SANS
// dépense (rien n'a été acheté). Un nouvel achat passe par 📥 Réception.
// ══════════════════════════════════════════════════
let _vStockPdv=null;
function renderVcatStock(p){
  const el=document.getElementById('vcat_stock'); if(!el) return;
  if(!p){ el.style.display='none'; el.innerHTML=''; return; }
  const monPDV=GP_POINT_VENTE||'Production';
  const vue=(document.getElementById('veto-pdv-sel')||{}).value;
  const pdv=_vStockPdv || (GP_ROLE!=='admin' ? monPDV : (vue && vue!==VETO_PDV_TOUS ? vue : 'Production'));
  _vStockPdv=pdv;
  const lots=(GP_VETO_LOTS||[]).filter(l=>l.produit_id===p.id && l.pdv_nom===pdv);
  const qte=lots.reduce((s,l)=>s+Number(l.qte||0),0);
  const lotsTxt=lots.filter(l=>Number(l.qte||0)!==0).map(l=>{
    const jp=vetoJoursPeremption(l.date_peremption);
    const col=jp!=null&&jp<0?'var(--red)':(jp!=null&&jp<=30?'var(--gold)':'var(--textm)');
    return `<span style="color:${col};margin-right:8px">${jp!=null&&jp<0?'⛔':''}${_vQ(l.qte)} → ${l.date_peremption||'sans date'}${l.numero_lot?' · lot '+_vEsc(l.numero_lot):''}</span>`;
  }).join('') || '<span style="color:var(--textm)">aucun lot</span>';
  const pdvs=['Production'].concat((GP_VETO_PDVS||[]).filter(n=>n!=='Production'));
  el.innerHTML=`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
      <b style="font-size:12.5px">📦 Stock à</b>
      ${GP_ROLE==='admin'
        ? `<select id="vcs_pdv" onchange="_vStockPdv=this.value;renderVcatStock(GP_VETO_CATALOGUE.find(x=>x.id==='${p.id}'))" style="width:auto;flex:0 1 200px">${pdvs.map(n=>`<option value="${_vEsc(n)}"${n===pdv?' selected':''}>${_vEsc(n)}</option>`).join('')}</select>`
        : `<b style="font-size:12.5px">${_vEsc(pdv)}</b>`}
      <span style="margin-left:auto;font-size:15px;font-weight:800">${_vQ(qte)} <span style="font-size:10px;color:var(--textm)">${_vEsc(p.unite||'')}</span></span>
    </div>
    <div style="font-size:10.5px;margin-bottom:8px">${lotsTxt}</div>
    <div class="fg2">
      <div class="fr"><label>Quantité comptée</label><input type="number" id="vcs_compte" min="0" step="any" placeholder="${_vQ(qte)}"></div>
      <div class="fr"><label>Motif *</label><select id="vcs_motif"><option value="">— motif —</option>${VETO_MOTIFS.map(m=>`<option value="${m.v}">${m.l}</option>`).join('')}</select></div>
    </div>
    <div class="fg2">
      <div class="fr"><label>Péremption (si on en ajoute)</label><input type="date" id="vcs_perem"></div>
      <div class="fr"><label>Note</label><input type="text" id="vcs_note" placeholder="Ex : comptage du 02/12"></div>
    </div>
    <div class="a-err" id="vcs_err"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn btn-g btn-sm" onclick="vetoReajuster('${p.id}',this)">⚖️ Réajuster</button>
      <button type="button" class="btn btn-out btn-sm" onclick="vetoFermerProduit();vetoAllerReception('${p.id}',_vStockPdv)">➕ Nouvel arrivage (achat)</button>
    </div>`;
  el.style.display='block';
}

// Pure et testée : ce qu'un comptage implique.
function vetoPlanReajustement(stockNote, compte){
  const d=Math.round((Number(compte)-Number(stockNote))*1000)/1000;
  return d<0 ? {sens:'sortie', qte:-d} : d>0 ? {sens:'entree', qte:d} : {sens:'rien', qte:0};
}

async function vetoReajuster(produitId, btn){
  const err=document.getElementById('vcs_err'); if(err) err.textContent='';
  const p=GP_VETO_CATALOGUE.find(x=>x.id===produitId); if(!p) return;
  const pdv=_vStockPdv;
  const brut=((document.getElementById('vcs_compte')||{}).value||'').trim();
  const motif=((document.getElementById('vcs_motif')||{}).value||'');
  const note=((document.getElementById('vcs_note')||{}).value||'').trim();
  const perem=((document.getElementById('vcs_perem')||{}).value||'')||null;
  const champ=(id,on)=>{ const e=document.getElementById(id); if(e) e.style.borderColor=on?'var(--red)':''; };
  champ('vcs_compte', brut===''); champ('vcs_motif', !motif);
  if(brut===''||Number(brut)<0){ if(err) err.textContent='Indique la quantité COMPTÉE sur l\'étagère (0 si plus rien).'; return; }
  if(!motif){ if(err) err.textContent='Choisis le motif : pourquoi le stock noté était faux.'; return; }
  if(GP_ROLE!=='admin' && pdv!==(GP_POINT_VENTE||'Production')){ if(err) err.textContent='Tu ne peux réajuster que ton point de vente.'; return; }
  // Le stock noté est RELU en base : une vente faite entre-temps dans un autre
  // onglet ne doit pas fausser l'écart.
  const{data:lots,error:eL}=await SB.from('gp_stock_veto').select('qte').eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdv).eq('produit_id',produitId);
  if(eL){ if(err) err.textContent='Stock illisible ('+eL.message+') — réessaie.'; return; }
  const note0=(lots||[]).reduce((s,l)=>s+Number(l.qte||0),0);
  const plan=vetoPlanReajustement(note0, Number(brut));
  const lbl=(VETO_MOTIFS.find(m=>m.v===motif)||{}).l||motif;
  if(plan.sens==='rien'){ if(err){ err.style.color='var(--green)'; err.textContent='✓ Le stock noté ('+_vQ(note0)+') est déjà juste.'; setTimeout(()=>{err.style.color='';},4000);} return; }
  if(!confirm(`${p.nom} à ${pdv}\n\nStock noté : ${_vQ(note0)} ${p.unite||''}\nCompté : ${_vQ(Number(brut))} ${p.unite||''}\n\n→ ${plan.sens==='sortie'?_vQ(plan.qte)+' sortent':_vQ(plan.qte)+' sont ajoutés (sans dépense)'} — motif : ${lbl}`)) return;
  const label=btn?btn.textContent:''; if(btn){ btn.disabled=true; btn.textContent='⏳'; }
  const trace=`Comptage : ${_vQ(note0)} → ${_vQ(Number(brut))}`+(note?' — '+note:'');
  try{
    if(plan.sens==='sortie'){
      await deduireStockVeto(pdv, produitId, plan.qte);
      const{error:eMv}=await SB.from('gp_mouvements_veto').insert({
        admin_id:GP_ADMIN_ID, pdv_nom:pdv, produit_id:produitId, produit_nom:p.nom,
        type:'sortie', motif, quantite:plan.qte, unite:p.unite||'unité',
        prix_unitaire:p.prix_vente||0, note:trace, date:_vToday(), saisi_par:GP_USER&&GP_USER.id
      });
      if(eMv) notify('⚠️ Stock réajusté, mais le motif n\'a pas été enregistré : '+eMv.message,'r');
    } else {
      // Un lot de réajustement : PAS de dépense, rien n'a été acheté.
      const{error:eIn}=await SB.from('gp_stock_veto').insert({
        admin_id:GP_ADMIN_ID, pdv_nom:pdv, produit_id:produitId, produit_nom:p.nom,
        qte:plan.qte, unite:p.unite||'unité', prix_achat:p.prix_achat||0,
        date_peremption:perem, fournisseur:('Réajustement — '+lbl+' · '+trace).slice(0,200),
        saisi_par:GP_USER&&GP_USER.id
      });
      if(eIn){ if(err) err.textContent='Erreur : '+eIn.message; return; }
      vetoSyncMignaDispo(produitId);
    }
  }catch(e){ if(err) err.textContent='Erreur : '+((e&&e.message)||e); return; }
  finally{ if(btn){ btn.disabled=false; btn.textContent=label; } }
  notify(`⚖️ ${p.nom} à ${pdv} : ${_vQ(note0)} → ${_vQ(Number(brut))} ${p.unite||''} (${lbl}) ✓`,'gold');
  await renderVeto();
  renderVcatStock(GP_VETO_CATALOGUE.find(x=>x.id===produitId));
}

function remplirSelectsVeto(PDVS){
  // Select PDV de réception : non-admin verrouillé sur son PDV
  const selPdv=document.getElementById('vtk_pdv');
  if(selPdv){
    if(GP_ROLE==='admin'){
      selPdv.innerHTML='<option value="Production">🏭 Production (siège)</option>'+
        (PDVS||[]).map(n=>`<option value="${_vEsc(n)}">${_vEsc(n)}</option>`).join('');
      selPdv.disabled=false;
    } else {
      const monPDV=GP_POINT_VENTE||'Production';
      selPdv.innerHTML=`<option value="${_vEsc(monPDV)}">${_vEsc(monPDV)}</option>`;
      selPdv.value=monPDV; selPdv.disabled=true;
    }
  }
  // Select produit (catalogue)
  const selProd=document.getElementById('vtk_produit');
  if(selProd){
    const garde=selProd.value;
    selProd.innerHTML='<option value="">— Produit —</option>'+
      GP_VETO_CATALOGUE.map(p=>`<option value="${p.id}" data-unite="${_vEsc(p.unite||'unité')}" data-prix="${p.prix_achat||0}">${vetoCatInfo(p.categorie).icon} ${_vEsc(p.nom)}</option>`).join('');
    if(garde) selProd.value=garde;
  }
  // Selects de la modale produit
  const selUnite=document.getElementById('vcat_unite');
  if(selUnite&&!selUnite.dataset.filled){
    selUnite.innerHTML=VETO_UNITES.map(u=>`<option value="${u}">${u}</option>`).join('');
    selUnite.dataset.filled='1';
  }
  const selCat=document.getElementById('vcat_cat');
  if(selCat&&!selCat.dataset.filled){
    selCat.innerHTML='<option value="">— à choisir —</option>'+
      VETO_CATEGORIES.map(c=>`<option value="${c}">${vetoCatInfo(c).icon} ${vetoCatInfo(c).l}</option>`).join('');
    selCat.dataset.filled='1';
  }
  const selMotif=document.getElementById('vmv_motif');
  if(selMotif&&!selMotif.dataset.filled){
    selMotif.innerHTML=VETO_MOTIFS.map(m=>`<option value="${m.v}">${m.l}</option>`).join('');
    selMotif.dataset.filled='1';
  }
}

// Préremplit unité + prix d'achat quand on choisit un produit dans la réception
function onVetoProduitChange(){
  const sel=document.getElementById('vtk_produit');
  const opt=sel&&sel.selectedOptions&&sel.selectedOptions[0];
  if(!opt||!opt.value) return;
  const uEl=document.getElementById('vtk_unite_label');
  if(uEl) uEl.textContent=opt.dataset.unite||'unité';
  const prixEl=document.getElementById('vtk_prix');
  if(prixEl&&!prixEl.value) prixEl.value=opt.dataset.prix||0;
  vetoMajTotalEntree();
}

// D'OÙ VIENT LA MARCHANDISE. Rien n'est présélectionné : un défaut qui sort de
// l'argent de la caisse n'est pas un défaut acceptable. Le choix SURVIT à
// l'enregistrement — on saisit souvent dix lignes de la même origine — mais il
// reste affiché en clair, et le total rappelle la conséquence à chaque frappe.
function vetoChoisirOrigine(v){
  const val = (v==='achat'||v==='stock') ? v : '';
  const h=document.getElementById('vtk_origine'); if(h) h.value=val;
  [['vtk_or_achat','achat'],['vtk_or_stock','stock']].forEach(function(paire){
    const b=document.getElementById(paire[0]); if(!b) return;
    b.className = 'btn btn-sm ' + (val===paire[1] ? 'btn-g' : 'btn-out');
  });
  const bloc=document.getElementById('vtk_origine_bloc');
  if(bloc) bloc.style.borderColor='var(--border)';
  const aide=document.getElementById('vtk_origine_aide');
  if(aide) aide.textContent = val==='achat'
    ? 'Une dépense sera créée et l\'argent sortira de la caisse.'
    : val==='stock'
      ? 'Le stock monte, la caisse ne bouge pas. Le prix sert à valoriser l\'inventaire.'
      : 'Rien n\'est coché d\'avance : c\'est toi qui dis si de l\'argent doit sortir.';
  vetoMajTotalEntree();
}

// Le montant est calculé sous les yeux de la secrétaire : ce chiffre-là sortira
// de la caisse (ou non), il ne doit jamais être une surprise.
function vetoMajTotalEntree(){
  const q=+((document.getElementById('vtk_qte')||{}).value)||0;
  const p=+((document.getElementById('vtk_prix')||{}).value)||0;
  const el=document.getElementById('vtk_total');
  if(!el) return;
  if(!(q>0&&p>0)){ el.textContent=''; return; }
  const o=((document.getElementById('vtk_origine')||{}).value)||'';
  el.textContent = o==='stock'
    ? 'Valeur du stock entrant : '+fmt(q*p)+' F — rien ne sort de la caisse'
    : o==='achat'
      ? 'Coût de l\'entrée : '+fmt(q*p)+' F — sortira de la caisse'
      : 'Coût de l\'entrée : '+fmt(q*p)+' F';
}

// ══════════════════════════════════════════════════
// MODALE PRODUIT (catalogue)
// ══════════════════════════════════════════════════
function vetoOuvrirProduit(id){
  const err=document.getElementById('vcat_err'); if(err) err.textContent='';
  remplirSelectsVeto(null);
  const p = id ? GP_VETO_CATALOGUE.find(x=>x.id===id) : null;
  const set=(k,v)=>{ const el=document.getElementById(k); if(el) el.value = (v==null?'':v); };
  document.getElementById('vcat_titre').textContent = p ? '✏️ Modifier le produit' : '➕ Nouveau produit';
  set('vcat_id', p?p.id:'');
  set('vcat_nom', p?p.nom:'');
  set('vcat_cat', p?(p.categorie||''):'');
  set('vcat_unite', p?(p.unite||'unité'):'unité');
  set('vcat_prix_achat', p?(p.prix_achat||''):'');
  set('vcat_prix_vente', p?(p.prix_vente||''):'');
  set('vcat_seuil', p?(p.seuil_alerte||5):5);
  set('vcat_delai_viande', p&&p.delai_viande_j!=null?p.delai_viande_j:'');
  set('vcat_delai_oeufs', p&&p.delai_oeufs_j!=null?p.delai_oeufs_j:'');
  set('vcat_desc', p?(p.description||''):'');
  set('vcat_soigne', p?(p.soigne||''):'');
  set('vcat_migna_prix', p?(p.migna_prix||''):'');
  const exc=document.getElementById('vcat_migna_exclu'); if(exc) exc.checked=!!(p&&p.migna_exclu);
  set('vcat_photo_orig', p?(p.photo_originale_url||''):'');
  _vPhotoCmpFermer();
  vetoPhotoSet(p?(p.photo_url||''):'');
  const info=document.getElementById('vcat_photo_info');
  if(info) info.textContent='Prise de vue ou galerie — l\'image est réduite avant l\'envoi.';
  vetoPrixHint();
  // Doublons : rien d'accepté d'avance pour cette fiche.
  _vDoublonAccepte=''; const db=document.getElementById('vcat_doublon'); if(db){ db.style.display='none'; db.innerHTML=''; }
  const neufInfo=document.getElementById('vcat_info_neuf'); if(neufInfo) neufInfo.style.display = p ? 'none' : '';
  // 📦 Le stock, en modification seulement (un produit neuf n'en a pas encore).
  _vStockPdv = null;
  renderVcatStock(p);
  const m=document.getElementById('modal-veto-produit'); if(m) m.style.display='flex';
}
function vetoFermerProduit(){ const m=document.getElementById('modal-veto-produit'); if(m) m.style.display='none'; }

// Repère de prix : la MÉDIANE des prix DÉJÀ pratiqués dans la même catégorie.
// Jamais un prix inventé — c'est son propre chiffre qu'on lui rend.
function vetoPrixHint(){
  const hint=document.getElementById('vcat_pv_hint'); if(!hint) return;
  const sel=document.getElementById('vcat_cat'); if(!sel){ hint.textContent=''; return; }
  const cat=sel.value;
  const prix=GP_VETO_CATALOGUE.filter(p=>p.categorie===cat && Number(p.prix_vente)>0)
    .map(p=>Number(p.prix_vente)).sort((a,b)=>a-b);
  if(prix.length<2){ hint.textContent=''; return; }
  const med=prix[Math.floor(prix.length/2)];
  hint.textContent='💡 Médiane '+vetoCatInfo(cat).l.toLowerCase()+' : '+fmt(med)+' F (de '+fmt(prix[0])+' à '+fmt(prix[prix.length-1])+' F)';
}

async function saveProduitVeto(){
  const err=document.getElementById('vcat_err');
  if(err) err.textContent='';
  const g=k=>((document.getElementById(k)||{}).value||'');
  const nom=g('vcat_nom').trim();
  if(!nom){ if(err)err.textContent='Le nom du produit est requis.'; return; }
  // On ne laisse plus passer un produit non classé : c'est la case qui range le
  // trypanocide avec les vaccins si personne ne la regarde.
  if(!g('vcat_cat')){ if(err)err.textContent='Choisis la famille du produit (Catégorie) — un véto mal rangé se vend pour un autre.'; return; }
  // DOUBLON (DG 02/12) : un NOUVEAU produit qui ressemble à un produit existant
  // ne s'enregistre pas tant qu'on n'a pas répondu — « ➕ Ajouter du stock »
  // (le cas normal) ou « Non, c'est un autre produit ». On prévient, on ne
  // bloque jamais pour de bon : un autre format est un autre produit.
  if(!g('vcat_id') && vetoDoublonsDe(nom, GP_VETO_CATALOGUE).length && _vDoublonAccepte!==vetoNomCle(nom)){
    vetoVerifierDoublon();
    if(err) err.textContent='Ce produit existe peut-être déjà — réponds dans le cadre jaune sous le nom.';
    return;
  }
  const rec={
    admin_id:GP_ADMIN_ID,
    nom,
    categorie:g('vcat_cat'),
    unite:g('vcat_unite')||'unité',
    prix_achat:+g('vcat_prix_achat')||0,
    prix_vente:+g('vcat_prix_vente')||0,
    seuil_alerte:+g('vcat_seuil')||5,
    // 24/12 (DG) : le délai d'attente part avec le produit dans AGRI-X. Vide = pas connu (jamais 0 par défaut : 0 veut dire « aucun délai »).
    delai_viande_j:vetoDelaiLu(g('vcat_delai_viande')),
    delai_oeufs_j:vetoDelaiLu(g('vcat_delai_oeufs')),
    description:g('vcat_desc').trim()||null,
    soigne:g('vcat_soigne').trim()||null,
    photo_url:g('vcat_photo').trim()||null,
    // L'originale n'a de sens que si la photo affichée est autre chose.
    photo_originale_url:(g('vcat_photo_orig').trim() && g('vcat_photo_orig').trim()!==g('vcat_photo').trim()) ? g('vcat_photo_orig').trim() : null,
    migna_prix:+g('vcat_migna_prix')||null,
    migna_exclu:!!((document.getElementById('vcat_migna_exclu')||{}).checked),
    actif:true,
  };
  const id=g('vcat_id');
  const avantExclu=id ? GP_VETO_CATALOGUE.find(x=>x.id===id) : null;
  const aRetirer=!!(rec.migna_exclu && avantExclu && avantExclu.migna_produit_id);
  let nouvelId=null;
  const ecrire=async r=>{
    const res = await (id
      ? SB.from('gp_produits_veto').update(r).eq('id',id).eq('admin_id',GP_ADMIN_ID)
      : SB.from('gp_produits_veto').insert(r).select('id'));
    if(!id && res && Array.isArray(res.data) && res.data[0]) nouvelId=res.data[0].id;
    return res;
  };
  let{error}=await ecrire(rec);
  // Colonne pas encore créée en base : on enregistre quand même le produit
  // (seul le retour à l'originale est perdu) et on le DIT.
  let avertOrig='';
  if(error && /photo_originale_url/.test(error.message||'')){
    delete rec.photo_originale_url;
    ({error}=await ecrire(rec));
    if(!error) avertOrig=' (photo d\'origine non gardée : colonne photo_originale_url absente en base)';
  }
  // Même chose pour la case MIGNA : sans la colonne, la case n'est pas retenue
  // et on le DIT — sinon le produit partirait sur MIGNA malgré la case cochée.
  if(error && /migna_exclu/.test(error.message||'')){
    const voulait=rec.migna_exclu;
    delete rec.migna_exclu;
    ({error}=await ecrire(rec));
    if(!error && voulait) avertOrig+=' ⚠️ « Ne pas mettre sur MIGNA » NON retenu (colonne migna_exclu absente en base)';
  }
  if(error && /delai_(viande|oeufs)_j/.test(error.message||'')){
    if(err) err.textContent='Les délais d\'attente ne sont pas encore connus de la base (SQL à passer). Rien n\'est enregistré : '+error.message; return;
  }
  if(error){ if(err)err.textContent='Erreur : '+error.message; return; }
  // Retirer AVANT de ré-afficher : sinon le rattrapage le republierait.
  if(aRetirer && 'migna_exclu' in rec){
    const raison=await _vMignaRetirer(id);
    avertOrig += raison ? ' ⚠️ La fiche est TOUJOURS sur MIGNA ('+raison+')' : ' — retiré de MIGNA';
  }
  vetoFermerProduit();
  await renderVeto();
  if(id){
    notify(`Produit "${nom}" modifié ✓`+avertOrig, /⚠️|absente/.test(avertOrig)?'r':'gold');
    // Déjà sur MIGNA : la fiche suit (photo, nom, prix…).
    const p=GP_VETO_CATALOGUE.find(x=>x.id===id);
    if(p && p.migna_produit_id && !p.migna_exclu) vetoSyncMignaDispo(id);
    return;
  }
  // Un produit qui vient d'être créé n'a pas de stock, et c'est la question que
  // tout le monde se pose en fermant la fiche. On y conduit au lieu de
  // l'expliquer : produit pré-sélectionné dans la Réception, curseur sur la
  // quantité. Le point de vente est déjà le bon (verrouillé pour un non-admin).
  // L'id RENDU par l'insert d'abord : chercher par le nom tombait sur l'ANCIEN
  // produit quand un doublon venait d'être créé exprès.
  const neuf=(nouvelId && GP_VETO_CATALOGUE.find(p=>p.id===nouvelId)) || GP_VETO_CATALOGUE.find(p=>p.nom===nom);
  if(neuf && vetoAllerReception(neuf.id)){
    notify(`Produit "${nom}" ajouté ✓ — saisis maintenant la quantité reçue.`+avertOrig, avertOrig?'r':'gold');
  } else {
    notify(`Produit "${nom}" ajouté ✓`+avertOrig, avertOrig?'r':'gold');
  }
}

// Conduit à la Réception avec ce produit déjà choisi, curseur sur la quantité.
function vetoAllerReception(id, pdv){
  const sel=document.getElementById('vtk_produit');
  if(!sel) return false;
  sel.value=id;
  if(sel.value!==id) return false;
  onVetoProduitChange();
  const rp=document.getElementById('vtk_pdv');
  if(pdv && rp && !rp.disabled && pdv!==VETO_PDV_TOUS) rp.value=pdv;
  const q=document.getElementById('vtk_qte');
  if(q){ q.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>q.focus(),350); }
  return true;
}

// ARCHIVER, jamais effacer : le stock et les ventes déjà saisis pointent sur ce
// produit. Un delete sec laisserait des lignes orphelines.
async function supprimerProduitVeto(id, nom){
  const p=GP_VETO_CATALOGUE.find(x=>x.id===id);
  const publie=!!(p&&p.migna_publie_le);
  if(!confirm(`Retirer "${nom}" du catalogue ?\n\nLe produit est ARCHIVÉ : il ne sera plus proposé à la vente ni à la réception, mais son stock et son historique restent lisibles.`
    +(publie?'\n\nSa fiche sera aussi retirée du marché MIGNA.':''))) return;
  // L'ORDRE COMPTE : on dépublie AVANT d'archiver. Le pont refuse un produit
  // archivé — l'inverse laisserait la fiche en vente sur MIGNA pour toujours.
  let avert='';
  if(publie){
    try{
      const token=await _vToken();
      const r=await fetch(_vIaBase()+'/migna/depublier',{
        method:'POST',
        headers:{'content-type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({produit_id:id})
      });
      const out=await r.json().catch(()=>({}));
      if(!r.ok||out.ok===false) avert=' ⚠️ La fiche est TOUJOURS sur MIGNA ('+((out&&out.error)||('erreur '+r.status))+').';
    }catch(e){ avert=' ⚠️ La fiche est TOUJOURS sur MIGNA ('+((e&&e.message)||e)+').'; }
  }
  const{error}=await SB.from('gp_produits_veto').update({actif:false}).eq('id',id).eq('admin_id',GP_ADMIN_ID);
  if(error){ notify('Erreur : '+error.message,'r'); return; }
  notify('Produit archivé ✓'+avert, avert?'r':'gold');
  await renderVeto();
}

// ══════════════════════════════════════════════════
// PHOTO — réduite au navigateur avant l'envoi
// ══════════════════════════════════════════════════
function vetoPhotoSet(url){
  const inp=document.getElementById('vcat_photo');
  const prev=document.getElementById('vcat_photo_prev');
  const del=document.getElementById('vcat_photo_del');
  if(inp) inp.value=url||'';
  if(prev){
    prev.style.backgroundImage = url ? `url("${url}")` : '';
    prev.textContent = url ? '' : '📷';
  }
  if(del) del.style.display = url ? '' : 'none';
  // ✨ proposé tant que la photo n'est pas déjà détourée ; ↩️ dès qu'une
  // originale est gardée et qu'on ne l'affiche pas.
  const jolie=document.getElementById('vcat_photo_jolie');
  const rev=document.getElementById('vcat_photo_revert');
  const orig=((document.getElementById('vcat_photo_orig')||{}).value||'');
  if(jolie) jolie.style.display = (url && !_vPhotoEstJolie(url)) ? '' : 'none';
  if(rev) rev.style.display = (orig && url && url!==orig) ? '' : 'none';
}
function _vPhotoEstJolie(url){ return /_jolie\.jpg(\?|$)/.test(String(url||'')); }
function vetoPhotoRetirer(){
  const o=document.getElementById('vcat_photo_orig'); if(o) o.value='';
  _vPhotoCmpFermer();
  vetoPhotoSet('');
  ['vcat_photo_file','vcat_photo_cam'].forEach(id=>{const e=document.getElementById(id); if(e)e.value='';});
  const info=document.getElementById('vcat_photo_info'); if(info) info.textContent='Photo retirée.';
}

async function vetoPhotoUpload(input){
  const file=input.files&&input.files[0]; if(!file) return;
  const info=document.getElementById('vcat_photo_info');
  if(!/^image\//.test(file.type||'')){ if(info)info.textContent='⚠️ Choisis une image.'; input.value=''; return; }
  if(info) info.textContent='⏳ Préparation…';
  let blob=file;
  // On réutilise le compresseur de la maison (chat.js) : une photo de téléphone
  // fait 3 à 5 Mo, inutile pour une vignette et cher en données sur le terrain.
  try{ if(typeof chatCompresserImage==='function') blob=await chatCompresserImage(file); }
  catch(e){ if(info) info.textContent='⚠️ Image illisible ('+(e.message||e)+').'; input.value=''; return; }
  if(blob.size>3*1024*1024){ if(info)info.textContent='⚠️ Image trop lourde (max 3 Mo).'; input.value=''; return; }
  if(info) info.textContent='⏳ Envoi…';
  try{
    // Même préfixe que les logos : c'est ce dossier qui est couvert par les
    // politiques du bucket. Un autre premier dossier serait refusé.
    const path=`logos/${GP_ADMIN_ID}/veto_${Date.now()}.jpg`;
    let{error}=await SB.storage.from('gp-logos').upload(path, blob, {upsert:true, contentType:'image/jpeg'});
    if(error && /jwt|expired|exp claim/i.test(error.message||'')){
      if(info) info.textContent='⏳ Session rafraîchie, nouvel essai…';
      try{ await SB.auth.refreshSession(); }catch(_){}
      ({error}=await SB.storage.from('gp-logos').upload(path, blob, {upsert:true, contentType:'image/jpeg'}));
    }
    if(error) throw error;
    const{data}=SB.storage.from('gp-logos').getPublicUrl(path);
    const u=data&&data.publicUrl;
    if(!u) throw new Error('URL introuvable');
    vetoPhotoSet(u);
    if(info) info.textContent='✅ Photo ajoutée — ✨ KEPELA lit l\'étiquette et détoure la photo…';
    _vPhotoCmpFermer();
    vetoFicheDepuisPhoto(blob);      // remplit nom / famille / unité / description / soigne (champs VIDES)
    _vPhotoJolieAuto(blob, u);       // ✨ détourée d'office (comme ZONEO) — l'originale reste, ↩️ la remet
  }catch(e){
    // Jamais de repli muet : on dit la raison.
    if(info) info.textContent = /jwt|expired|exp claim/i.test((e&&e.message)||'')
      ? '⚠️ Session expirée — reconnecte-toi puis réessaie.'
      : '⚠️ Envoi impossible ('+((e&&e.message)||e)+').';
  }
  input.value='';
}

// ══════════════════════════════════════════════════
// ✨ PHOTO JOLIE — comme ZONEO (DG 01/12/2026 : « on prend photo et KEPELA
// fait le reste »). Le serveur PROVENDA (proveo-ia /photo/detourer) découpe
// le produit et le pose sur un carré blanc. L'ORIGINALE est toujours gardée
// (photo_originale_url) : un sachet transparent ou un flacon tenu à la main
// se découpe mal, et « ↩️ Remettre l'originale » la rend à tout moment.
// Un moteur, trois usages : la photo qu'on vient de prendre, le bouton ✨
// de la fiche, et le lot « Toutes les photos jolies ».
// ══════════════════════════════════════════════════
let _vJolieBlob=null, _vJolieObj=null;
function _vJInfo(t){ const e=document.getElementById('vcat_photo_jinfo'); if(e) e.textContent=t||''; }
function _vPhotoCmpFermer(){
  const c=document.getElementById('vcat_photo_cmp'); if(c){ c.style.display='none'; c.innerHTML=''; }
  if(_vJolieObj){ try{ URL.revokeObjectURL(_vJolieObj); }catch(_){} }
  _vJolieBlob=null; _vJolieObj=null;
  _vJInfo('');
}
async function _vDetourerBlob(blob, token){
  const r=await fetch(_vIaBase()+'/photo/detourer',{ method:'POST',
    headers:{'content-type':blob.type||'image/jpeg', Authorization:'Bearer '+token}, body:blob });
  if(!r.ok){ const j=await r.json().catch(()=>({})); throw new Error(j.error||('erreur '+r.status)); }
  const out=await r.blob();
  if(!out || !out.size) throw new Error('image vide');
  return out;
}
// Même bucket et même premier dossier que la photo d'origine (les policies du
// bucket ne couvrent que logos/<admin_id>/…).
async function _vEnvoyerJolie(blob){
  const path=`logos/${GP_ADMIN_ID}/veto_${Date.now()}_${Math.random().toString(36).slice(2,7)}_jolie.jpg`;
  let{error}=await SB.storage.from('gp-logos').upload(path, blob, {upsert:true, contentType:'image/jpeg'});
  if(error && /jwt|expired|exp claim/i.test(error.message||'')){
    try{ await SB.auth.refreshSession(); }catch(_){}
    ({error}=await SB.storage.from('gp-logos').upload(path, blob, {upsert:true, contentType:'image/jpeg'}));
  }
  if(error) throw error;
  const{data}=SB.storage.from('gp-logos').getPublicUrl(path);
  if(!(data && data.publicUrl)) throw new Error('URL introuvable');
  return data.publicUrl;
}

// La photo qu'on vient de prendre : détourée d'office. On ne remplace QUE si
// la photo affichée est toujours celle-là (on a pu en reprendre une entre-temps).
async function _vPhotoJolieAuto(blob, urlOrigine){
  _vJInfo('✨ Détourage de la photo…');
  try{
    const token=await _vToken(); if(!token){ _vJInfo('⚠️ Session expirée — détourage non fait (essaie ✨).'); return; }
    const jolie=await _vDetourerBlob(blob, token);
    const u=await _vEnvoyerJolie(jolie);
    const cur=((document.getElementById('vcat_photo')||{}).value||'').trim();
    if(cur!==urlOrigine) return;
    const o=document.getElementById('vcat_photo_orig'); if(o) o.value=urlOrigine;
    vetoPhotoSet(u);
    _vJInfo('✨ Photo détourée sur fond blanc — « ↩️ Remettre l\'originale » si le découpage est raté.');
  }catch(e){
    // Jamais de silence : on dit pourquoi, la photo d'origine reste.
    _vJInfo('Photo gardée telle quelle (détourage impossible : '+((e&&e.message)||e)+' — essaie ✨).');
  }
}

// Le bouton ✨ de la fiche : AVANT / APRÈS, et on CHOISIT.
async function vetoRendreJolie(){
  const url=((document.getElementById('vcat_photo')||{}).value||'').trim();
  const btn=document.getElementById('vcat_photo_jolie');
  if(!url){ _vJInfo('Ajoute d\'abord une photo.'); return; }
  const token=await _vToken();
  if(!token){ _vJInfo('⚠️ Session expirée — reconnecte-toi puis réessaie.'); return; }
  if(btn){ btn.disabled=true; btn.textContent='⏳ Détourage…'; }
  _vJInfo('✨ Détourage en cours (quelques secondes)…');
  try{
    const src=await fetch(url,{cache:'no-store'});
    if(!src.ok) throw new Error('photo illisible ('+src.status+')');
    _vJolieBlob=await _vDetourerBlob(await src.blob(), token);
    _vJolieObj=URL.createObjectURL(_vJolieBlob);
    const cmp=document.getElementById('vcat_photo_cmp');
    if(cmp){
      const vig=(u,t)=>`<div style="flex:1;min-width:110px;text-align:center"><div style="font-size:11px;font-weight:700;margin-bottom:4px">${t}</div><img src="${_vEsc(u)}" alt="" style="width:100%;max-width:200px;aspect-ratio:1/1;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:10px"></div>`;
      cmp.innerHTML=`<div style="display:flex;gap:10px;flex-wrap:wrap">${vig(url,'Avant')}${vig(_vJolieObj,'Après ✨')}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button type="button" class="btn btn-g btn-sm" onclick="vetoGarderJolie()">✅ Garder la jolie</button>
          <button type="button" class="btn btn-out btn-sm" onclick="vetoGarderOriginale()">Garder l'originale</button>
        </div>
        <div style="font-size:10.5px;color:var(--textm);margin-top:6px">Produit mal découpé (sachet transparent, flacon tenu à la main, photo sombre) ? Garde l'originale.</div>`;
      cmp.style.display='block';
    }
    _vJInfo('✨ Compare et choisis.');
  }catch(e){
    _vJInfo('⚠️ '+((e&&e.message)||e)+' — la photo d\'origine est gardée.');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='✨ Rendre la photo jolie'; }
  }
}
async function vetoGarderJolie(){
  if(!_vJolieBlob){ _vPhotoCmpFermer(); return; }
  const blob=_vJolieBlob;
  _vJInfo('⏳ Enregistrement de la jolie photo…');
  try{
    const u=await _vEnvoyerJolie(blob);
    // L'originale : la première photo NON détourée, gardée une seule fois.
    const o=document.getElementById('vcat_photo_orig');
    const avant=((document.getElementById('vcat_photo')||{}).value||'').trim();
    if(o && !o.value && avant && !_vPhotoEstJolie(avant)) o.value=avant;
    _vPhotoCmpFermer();
    vetoPhotoSet(u);
    _vJInfo('✅ Jolie photo prête — n\'oublie pas « Enregistrer ».');
  }catch(e){
    _vJInfo('⚠️ Envoi impossible ('+((e&&e.message)||e)+').');
  }
}
function vetoGarderOriginale(){ _vPhotoCmpFermer(); _vJInfo('Photo d\'origine gardée.'); }
function vetoRemettreOriginale(){
  const o=((document.getElementById('vcat_photo_orig')||{}).value||'').trim(); if(!o) return;
  _vPhotoCmpFermer();
  vetoPhotoSet(o);
  _vJInfo('↩️ Photo d\'origine remise — « Enregistrer » pour valider.');
}

// Le lot : toutes les photos du catalogue pas encore détourées, une par une.
function vetoPhotosADetourer(catalogue){
  return (catalogue||[]).filter(p=>p.actif!==false && p.photo_url && !_vPhotoEstJolie(p.photo_url));
}
async function vetoToutesPhotosJolies(btn){
  const L=vetoPhotosADetourer(GP_VETO_CATALOGUE);
  if(!L.length){ notify('Toutes les photos sont déjà jolies ✓','gold'); return; }
  if(!confirm(`Détourer ${L.length} photo(s) ?\n\nLe fond est retiré, le produit posé sur un carré blanc. L'originale est gardée : tu pourras la remettre à la fin, photo par photo. Les fiches déjà sur MIGNA suivent toutes seules.`)) return;
  const token=await _vToken();
  if(!token){ notify('Session expirée — reconnecte-toi.','r'); return; }
  const label=btn?btn.textContent:'';
  if(btn) btn.disabled=true;
  const faits=[], rates=[];
  try{
    for(let i=0;i<L.length;i++){
      const p=L[i];
      if(btn) btn.textContent=`✨ ${i+1} / ${L.length}…`;
      try{
        const src=await fetch(p.photo_url,{cache:'no-store'});
        if(!src.ok) throw new Error('photo illisible ('+src.status+')');
        const u=await _vEnvoyerJolie(await _vDetourerBlob(await src.blob(), token));
        const orig=p.photo_originale_url||p.photo_url;
        const{error}=await SB.from('gp_produits_veto').update({photo_url:u, photo_originale_url:orig}).eq('id',p.id).eq('admin_id',GP_ADMIN_ID);
        if(error) throw new Error(error.message);
        faits.push({id:p.id, nom:p.nom, avant:orig, apres:u});
        p.photo_url=u; p.photo_originale_url=orig;
        if(p.migna_produit_id) await vetoSyncMignaDispo(p.id);   // la nouvelle photo part sur MIGNA
      }catch(e){
        rates.push({nom:p.nom, raison:(e&&e.message)||String(e)});
        if(/quota/i.test(String(e&&e.message))) break;   // inutile d'insister ce mois-ci
      }
    }
  }finally{
    if(btn){ btn.disabled=false; btn.textContent=label; }
  }
  notify(`✨ ${faits.length} photo(s) rendues jolies`+(rates.length?` · ${rates.length} en échec`:'')+' — vérifie-les', rates.length?'r':'gold');
  _vControlePhotos(faits, rates);
  await renderVeto();
}

// L'écran de contrôle : avant / après, et ↩️ pour chaque découpage raté.
function _vControlePhotos(faits, rates){
  let m=document.getElementById('modal-veto-pj');
  if(!m){
    m=document.createElement('div'); m.id='modal-veto-pj';
    m.style.cssText='display:none;position:fixed;inset:0;z-index:1002;background:rgba(0,0,0,.78);align-items:center;justify-content:center;padding:16px';
    m.onclick=e=>{ if(e.target===m) m.style.display='none'; };
    m.innerHTML=`<div style="background:var(--card2);border:1px solid var(--border);border-radius:14px;padding:20px;max-width:900px;width:100%;max-height:90vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b>✨ Vérifie les photos</b>
      <button onclick="document.getElementById('modal-veto-pj').style.display='none'" style="background:none;border:none;color:var(--textm);font-size:20px;cursor:pointer">✕</button></div>
      <div id="veto-pj-corps"></div></div>`;
    document.body.appendChild(m);
  }
  const img=u=>`<img src="${_vEsc(u)}" alt="" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:9px">`;
  document.getElementById('veto-pj-corps').innerHTML=
    `<div style="font-size:12px;color:var(--textm);margin-bottom:10px">Un découpage raté (sachet transparent, main, photo sombre) ? Clique <b>↩️ Remettre l'originale</b> sous la photo.</div>`
    +(faits.length?`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px">${faits.map(f=>`
      <div id="veto-pj-${_vEsc(f.id)}" style="border:1px solid var(--border);border-radius:12px;padding:8px">
        <div style="font-size:12px;font-weight:700;margin-bottom:6px;min-height:30px">${_vEsc(f.nom)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:10.5px;color:var(--textm);text-align:center">
          <div>${img(f.avant)}Avant</div><div>${img(f.apres)}Après ✨</div></div>
        <button class="btn btn-out btn-sm" style="width:100%;margin-top:7px;justify-content:center" onclick="vetoRemettreOriginaleProduit('${_vEsc(f.id)}',this)">↩️ Remettre l'originale</button>
      </div>`).join('')}</div>`:'')
    +(rates.length?`<div style="margin-top:12px;font-size:12px;color:var(--red)">⚠️ Non détourées : ${rates.map(r=>_vEsc(r.nom)+' ('+_vEsc(r.raison)+')').join(' · ')}</div>`:'');
  m.style.display='flex';
}
async function vetoRemettreOriginaleProduit(id, btn){
  const p=GP_VETO_CATALOGUE.find(x=>x.id===id);
  const orig=p && p.photo_originale_url; if(!orig) return;
  if(btn){ btn.disabled=true; btn.textContent='⏳'; }
  const{error}=await SB.from('gp_produits_veto').update({photo_url:orig}).eq('id',id).eq('admin_id',GP_ADMIN_ID);
  if(error){ notify('Erreur : '+error.message,'r'); if(btn){ btn.disabled=false; btn.textContent='↩️ Remettre l\'originale'; } return; }
  p.photo_url=orig;
  if(p.migna_produit_id) vetoSyncMignaDispo(id);
  if(btn) btn.textContent='✓ Originale remise';
  const c=document.getElementById('veto-pj-'+id); if(c) c.style.opacity='.55';
}

function _vBlobToDataUrl(blob){
  return new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>res(null); r.readAsDataURL(blob); });
}

// ✨ KEPELA lit l'étiquette et remplit les champs VIDES seulement : on n'écrase
// jamais ce que la secrétaire a déjà tapé.
async function vetoFicheDepuisPhoto(blob){
  const info=document.getElementById('vcat_photo_info');
  try{
    const dataUrl=await _vBlobToDataUrl(blob); if(!dataUrl) return;
    const token=await _vToken(); if(!token) return;
    const cats=VETO_CATEGORIES.map(c=>({v:c,l:vetoCatInfo(c).l}));
    const r=await fetch(_vIaBase()+'/ia/fiche',{
      method:'POST',
      headers:{'content-type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({images:[dataUrl],cats,unites:VETO_UNITES,soigne:true,lang:'fr'})
    });
    const out=await r.json().catch(()=>({}));
    if(!r.ok||!out.ok||!out.fiche){
      if(info) info.textContent='✅ Photo ajoutée. '+(out.error?('✨ '+out.error):'✨ KEPELA n\'a pas pu lire la photo.');
      return;
    }
    const f=out.fiche;
    const siVide=(id,val)=>{ const el=document.getElementById(id); if(el&&!String(el.value||'').trim()&&val) el.value=val; };
    siVide('vcat_nom', f.titre);
    siVide('vcat_desc', f.description);
    siVide('vcat_soigne', f.soigne);
    vetoVerifierDoublon();   // le nom lu sur la photo existe peut-être déjà
    // On ne remplit que ce qui est VIDE, jamais un choix déjà fait.
    if(f.categorie){ const s=document.getElementById('vcat_cat'); if(s&&!s.value) s.value=f.categorie; }
    if(f.unite){ const u=document.getElementById('vcat_unite'); if(u&&u.value==='unité') u.value=f.unite; }
    vetoPrixHint();
    // DIRE CE QU'IL N'A PAS TROUVÉ. « A rempli la fiche » au-dessus d'une case
    // posée par défaut, c'est ce qui a fait passer un trypanocide pour un vaccin.
    if(info){
      const manque=[];
      if(!f.categorie) manque.push('la famille');
      if(!String(f.soigne||'').trim()) manque.push('ce qu\'il soigne');
      info.textContent = manque.length
        ? '✨ KEPELA a lu l\'étiquette — il n\'a pas reconnu '+manque.join(' ni ')+'. À toi de compléter.'
        : '✨ KEPELA a rempli la fiche — vérifie et corrige si besoin.';
    }
  }catch(e){ if(info) info.textContent='✅ Photo ajoutée. ✨ KEPELA injoignable.'; }
}

// ══════════════════════════════════════════════════
// RÉCEPTION (une entrée = un lot) + LA DÉPENSE
// ══════════════════════════════════════════════════
async function saveEntreeVeto(){
  const produitId=(document.getElementById('vtk_produit')||{}).value;
  const pdv=(document.getElementById('vtk_pdv')||{}).value;
  const qte=+((document.getElementById('vtk_qte')||{}).value)||0;
  const perem=(document.getElementById('vtk_perem')||{}).value||null;
  const numLot=((document.getElementById('vtk_lot')||{}).value||'').trim()||null;
  const prix=+((document.getElementById('vtk_prix')||{}).value)||0;
  const fourn=((document.getElementById('vtk_fourn')||{}).value||'').trim()||null;
  // Plus de case pré-cochée : tant que l'origine n'est pas dite, on n'écrit rien.
  const origine=(((document.getElementById('vtk_origine')||{}).value)||'').trim();
  const payer=(origine==='achat');
  const err=document.getElementById('vtk_err');
  if(err) err.textContent='';
  // Chaque champ manquant est nommé, avec ce qu'il faut y mettre.
  if(!produitId){ if(err)err.textContent='Choisis le produit reçu.'; return; }
  if(!pdv){ if(err)err.textContent='Choisis le point de vente qui reçoit.'; return; }
  if(!qte||qte<=0){ if(err)err.textContent='Indique la quantité reçue (un nombre supérieur à 0).'; return; }
  if(!origine){
    // Le champ manquant se voit, et on dit quoi y mettre.
    const bloc=document.getElementById('vtk_origine_bloc');
    if(bloc) bloc.style.borderColor='var(--red)';
    if(err) err.textContent='Dis d\'où vient cette marchandise : « Je viens de l\'acheter » (l\'argent sort de la caisse) ou « Déjà payée » (rien ne sort).';
    return;
  }
  if(payer && prix<=0){ if(err)err.textContent='Pour enregistrer la dépense, indique le prix d\'achat par unité.'; return; }
  const prod=GP_VETO_CATALOGUE.find(p=>p.id===produitId);
  const{error}=await SB.from('gp_stock_veto').insert({
    admin_id:GP_ADMIN_ID, pdv_nom:pdv,
    produit_id:produitId, produit_nom:(prod&&prod.nom)||'Produit véto',
    qte, unite:(prod&&prod.unite)||'unité',
    prix_achat:prix, date_peremption:perem, fournisseur:fourn, numero_lot:numLot,
    saisi_par:GP_USER&&GP_USER.id
  });
  if(error){ if(err)err.textContent='Erreur : '+error.message; return; }

  // LA DÉPENSE. Sans elle, le stock monte et l'argent ne sort nulle part : la
  // vente de véto gonfle le résultat d'un coût qui n'a jamais été compté.
  // On passe par le moteur de la maison (caisse_debitee:false puis
  // synchroniserCaisseDepenses) et jamais par une écriture de caisse à la main.
  let avertDep='';
  if(payer){
    const montant=Math.round(qte*prix);
    const{error:eDep}=await SB.from('gp_depenses').insert({
      admin_id:GP_ADMIN_ID, saisi_par:GP_USER&&GP_USER.id, date:_vToday(),
      categorie:'veto',
      description:`Achat ${(prod&&prod.nom)||'produit véto'} — ${_vQ(qte)} ${(prod&&prod.unite)||''}`.trim(),
      montant,
      beneficiaire:fourn,
      point_vente:pdv,
      caisse_debitee:false
    });
    if(eDep){
      // Le stock est entré, la dépense non : on le DIT, on ne le tait pas.
      avertDep=' ⚠️ La dépense de '+fmt(montant)+' F n\'a PAS été enregistrée ('+eDep.message+') — saisis-la dans 💸 Dépenses.';
    } else if(typeof synchroniserCaisseDepenses==='function'){
      try{ await synchroniserCaisseDepenses(); }catch(_){}
    }
  }

  // Le produit vient de revenir en stock : MIGNA doit cesser de le dire épuisé.
  // Sans attendre — la saisie ne doit pas dépendre du réseau.
  vetoSyncMignaDispo(produitId);

  ['vtk_qte','vtk_prix','vtk_fourn','vtk_perem','vtk_lot'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  vetoMajTotalEntree();
  if(avertDep && err) err.textContent=avertDep.trim();
  notify(`Entrée enregistrée : ${_vQ(qte)} ${(prod&&prod.unite)||''} de ${(prod&&prod.nom)||''} → ${pdv} ✓`
    + (payer ? (avertDep ? '' : ' · dépense créée, argent sorti de la caisse')
             : ' · aucune dépense — la caisse n\'a pas bougé'),'gold');
  await renderVeto();
}

// ══════════════════════════════════════════════════
// INVENTAIRE DE DÉPART — saisie en masse, SANS DÉPENSE
//
// Pour une ligne, décocher la case de la Réception suffit. Pour TOUT le stock
// déjà sur l'étagère, il faut cet écran. Même règle que « Stock initial MP » :
// on enregistre ce qui est là, on ne crée AUCUNE dépense et on ne touche pas la
// caisse — cet argent est sorti il y a des mois, parfois sur un autre exercice.
// ══════════════════════════════════════════════════
function vetoOuvrirStockInitial(){
  if(!GP_VETO_CATALOGUE.length){ notify('Aucun produit au catalogue — crée-en d\'abord.','r'); return; }
  const err=document.getElementById('vsi_err'); if(err) err.textContent='';
  // Le PDV commande toute la saisie : on compte un dépôt à la fois.
  const sel=document.getElementById('vsi_pdv');
  const src=document.getElementById('vtk_pdv');
  if(sel && src){
    sel.innerHTML=src.innerHTML;
    sel.value=src.value;
    sel.disabled=(GP_ROLE!=='admin');
  }
  const tb=document.getElementById('vsi_tbody');
  if(tb){
    tb.innerHTML=GP_VETO_CATALOGUE.slice()
      .sort((a,b)=>String(a.nom||'').localeCompare(String(b.nom||'')))
      .map(p=>{
        const ci=vetoCatInfo(p.categorie);
        const pa=Number(p.prix_achat||0);
        return `<tr data-id="${p.id}" data-nom="${_vEsc(p.nom)}" data-unite="${_vEsc(p.unite||'unité')}">
          <td><div style="font-weight:600">${_vEsc(p.nom)}</div><div style="font-size:9px;color:var(--textm)">${ci.icon} ${_vEsc(p.unite||'unité')}</div></td>
          <td class="num"><input type="number" class="vsi-qte" placeholder="0" step="0.01" min="0" style="width:100%;text-align:right;font-weight:700" oninput="vetoRecalcStockInitial()"></td>
          <td class="num"><input type="number" class="vsi-prix" value="${pa||''}" placeholder="${pa}" step="1" min="0" style="width:100%;text-align:right" oninput="vetoRecalcStockInitial()"></td>
          <td><input type="date" class="vsi-perem" style="width:100%"></td>
        </tr>`;
      }).join('');
  }
  vetoRecalcStockInitial();
  const m=document.getElementById('modal-veto-init'); if(m) m.style.display='flex';
}
function vetoFermerStockInitial(){ const m=document.getElementById('modal-veto-init'); if(m) m.style.display='none'; }

function vetoRecalcStockInitial(){
  let n=0, total=0;
  document.querySelectorAll('#vsi_tbody tr').forEach(tr=>{
    const q=+tr.querySelector('.vsi-qte').value||0;
    const p=+tr.querySelector('.vsi-prix').value||0;
    if(q>0){ n++; total+=q*p; }
  });
  const r=document.getElementById('vsi_recap'); if(r) r.textContent=n+' ligne(s) à enregistrer';
  const v=document.getElementById('vsi_valeur'); if(v) v.textContent=fmt(total)+' F';
}

async function vetoSaveStockInitial(){
  const err=document.getElementById('vsi_err');
  if(err) err.textContent='';
  const pdv=(document.getElementById('vsi_pdv')||{}).value;
  if(!pdv){ if(err)err.textContent='Choisis le point de vente compté.'; return; }
  const rows=[];
  document.querySelectorAll('#vsi_tbody tr').forEach(tr=>{
    const q=+tr.querySelector('.vsi-qte').value||0;
    if(q<=0) return;   // une ligne vide n'est pas un stock à zéro, c'est une ligne non comptée
    const p=+tr.querySelector('.vsi-prix').value||0;
    const perem=tr.querySelector('.vsi-perem').value||null;
    rows.push({
      admin_id:GP_ADMIN_ID, pdv_nom:pdv,
      produit_id:tr.dataset.id, produit_nom:tr.dataset.nom,
      qte:q, unite:tr.dataset.unite,
      prix_achat:p, date_peremption:perem,
      fournisseur:null, saisi_par:GP_USER&&GP_USER.id
    });
  });
  if(!rows.length){ if(err)err.textContent='Saisis au moins une quantité supérieure à 0.'; return; }
  if(err) err.textContent='Enregistrement de '+rows.length+' ligne(s)…';
  const{error}=await SB.from('gp_stock_veto').insert(rows);
  if(error){ if(err)err.textContent='Erreur : '+error.message; return; }
  vetoFermerStockInitial();
  notify(`${rows.length} ligne(s) d'inventaire enregistrée(s) à ${pdv} ✓ — aucune dépense créée.`,'gold');
  // Ce qui était publié sur MIGNA et revient en stock doit cesser d'y être « épuisé ».
  for(const r of rows){ await vetoSyncMignaDispo(r.produit_id); }
  await renderVeto();
}

// ══════════════════════════════════════════════════
// SORTIE MANUELLE (perte, casse, périmé, don…)
// Les ENTRÉES sont les lots eux-mêmes : on ne les retrace pas une 2e fois,
// deux histoires du même fait finiraient par se contredire.
// ══════════════════════════════════════════════════
function vetoOuvrirMouvement(produitId){
  const p=GP_VETO_CATALOGUE.find(x=>x.id===produitId); if(!p) return;
  const err=document.getElementById('vmv_err'); if(err) err.textContent='';
  remplirSelectsVeto(null);
  document.getElementById('vmv_produit').value=produitId;
  document.getElementById('vmv_qte').value='';
  document.getElementById('vmv_titre').textContent='➖ Sortie — '+p.nom;
  // Les PDV où ce produit a réellement du stock : on ne propose pas de sortir
  // d'un endroit où il n'y a rien.
  const parPdv={};
  GP_VETO_LOTS.filter(l=>l.produit_id===produitId).forEach(l=>{ parPdv[l.pdv_nom]=(parPdv[l.pdv_nom]||0)+Number(l.qte||0); });
  const sel=document.getElementById('vmv_pdv');
  const entries=Object.entries(parPdv);
  if(sel){
    sel.innerHTML = entries.length
      ? entries.map(([n,q])=>`<option value="${_vEsc(n)}">${_vEsc(n)} — ${_vQ(q)} ${_vEsc(p.unite||'')}</option>`).join('')
      : `<option value="">— aucun stock pour ce produit —</option>`;
    // Le point de vente affiché d'abord, s'il a du stock.
    const vue=(document.getElementById('veto-pdv-sel')||{}).value || (GP_ROLE!=='admin' ? (GP_POINT_VENTE||'Production') : '');
    if(vue && parPdv[vue]!=null) sel.value=vue;
  }
  const u=document.getElementById('vmv_unite_label'); if(u) u.textContent=p.unite||'unité';
  const m=document.getElementById('modal-veto-mvt'); if(m) m.style.display='flex';
}
function vetoFermerMouvement(){ const m=document.getElementById('modal-veto-mvt'); if(m) m.style.display='none'; }

async function vetoEnregistrerMouvement(){
  const err=document.getElementById('vmv_err'); if(err) err.textContent='';
  const produitId=(document.getElementById('vmv_produit')||{}).value;
  const pdv=(document.getElementById('vmv_pdv')||{}).value;
  const qte=+((document.getElementById('vmv_qte')||{}).value)||0;
  const motif=(document.getElementById('vmv_motif')||{}).value||'ajustement';
  const note=((document.getElementById('vmv_note')||{}).value||'').trim()||null;
  if(!pdv){ if(err)err.textContent='Aucun stock à sortir pour ce produit.'; return; }
  if(!qte||qte<=0){ if(err)err.textContent='Indique la quantité qui sort (un nombre supérieur à 0).'; return; }
  const p=GP_VETO_CATALOGUE.find(x=>x.id===produitId);
  const dispo=GP_VETO_LOTS.filter(l=>l.produit_id===produitId&&l.pdv_nom===pdv)
    .reduce((s,l)=>s+Number(l.qte||0),0);
  if(qte>dispo+0.001){
    if(err)err.textContent=`Il n'y a que ${_vQ(dispo)} ${(p&&p.unite)||''} à ${pdv}. Si le comptage dit autre chose, fais d'abord l'entrée qui manque.`;
    return;
  }
  try{
    await deduireStockVeto(pdv, produitId, qte);
  }catch(e){ if(err)err.textContent='Erreur : '+((e&&e.message)||e); return; }
  // Trace du POURQUOI. Si elle échoue, on le dit : un stock qui bouge sans
  // raison écrite est exactement ce qu'on cherche à éviter.
  const{error:eMv}=await SB.from('gp_mouvements_veto').insert({
    admin_id:GP_ADMIN_ID, pdv_nom:pdv,
    produit_id:produitId, produit_nom:(p&&p.nom)||'Produit véto',
    type:'sortie', motif, quantite:qte, unite:(p&&p.unite)||'unité',
    prix_unitaire:(p&&p.prix_vente)||0, note,
    date:_vToday(), saisi_par:GP_USER&&GP_USER.id
  });
  vetoFermerMouvement();
  const lbl=(VETO_MOTIFS.find(m=>m.v===motif)||{}).l||motif;
  notify(`−${_vQ(qte)} ${(p&&p.unite)||''} sorti de ${pdv} (${lbl}) ✓`+(eMv?' — ⚠️ motif non enregistré : '+eMv.message:''), eMv?'r':'gold');
  await renderVeto();
}

// ══════════════════════════════════════════════════
// LE CATALOGUE (tableau, alertes en haut)
// ══════════════════════════════════════════════════
function renderVetoCatalogue(AGG){
  const el=document.getElementById('veto-catalogue-liste');
  if(!el) return;
  const A = AGG || vetoAgregerLots(GP_VETO_LOTS_VUE);
  if(!GP_VETO_CATALOGUE.length){
    el.innerHTML='<div style="color:var(--textm);font-size:12px;padding:10px">Aucun produit au catalogue. Clique « ➕ Nouveau produit » pour commencer.</div>';
    return;
  }
  const lignes=GP_VETO_CATALOGUE.slice().map(p=>{
    const a=A[p.id]||{qte:0,perem:null};
    return {p, a, st:vetoStatut(a, p.seuil_alerte)};
  }).sort((x,y)=> x.st.r-y.st.r || String(x.p.nom).localeCompare(String(y.p.nom)));

  el.innerHTML=`<div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
    <thead><tr>
      <th>Produit</th><th class="num">Stock</th>
      ${GP_ROLE==='admin'?'<th class="num">Prix achat</th>':''}
      <th class="num">Prix vente</th><th>Péremption</th><th>Statut</th><th></th>
    </tr></thead>
    <tbody>${lignes.map(({p,a,st})=>{
      const ci=vetoCatInfo(p.categorie);
      const vign = p.photo_url
        ? `<img src="${_vEsc(p.photo_url)}" alt="" loading="lazy" onerror="this.style.display='none'" style="width:36px;height:36px;flex:0 0 36px;border-radius:8px;object-fit:cover;background:var(--card2)">`
        : `<div style="width:36px;height:36px;flex:0 0 36px;border-radius:8px;background:var(--card2);display:flex;align-items:center;justify-content:center;font-size:15px">${ci.icon}</div>`;
      const migna = p.migna_publie_le
        ? `<span onclick="event.stopPropagation();vetoOuvrirSurMigna('${p.id}')" title="Voir la fiche sur le marché MIGNA" style="cursor:pointer;font-size:9px;color:var(--green);border:1px solid var(--green);border-radius:5px;padding:1px 4px;margin-left:4px">🛍️ MIGNA</span>`
        : '';
      return `<tr>
        <td><div style="display:flex;gap:8px;align-items:center">${vign}<div style="min-width:0">
          <div style="font-weight:600">${_vEsc(p.nom)}</div>
          <div style="font-size:9px;color:var(--textm)">${ci.icon} ${ci.l}${migna}</div>
          ${p.soigne?`<div style="font-size:9px;color:var(--g6);margin-top:1px">🩺 ${_vEsc(p.soigne)}</div>`:''}
        </div></div></td>
        <td class="num" style="font-weight:700">${_vQ(a.qte)} <span style="font-size:9px;color:var(--textm)">${_vEsc(p.unite||'')}</span></td>
        ${GP_ROLE==='admin'?`<td class="num">${fmt(p.prix_achat||0)} F</td>`:''}
        <td class="num">${fmt(p.prix_vente||0)} F</td>
        <td style="font-size:10px;color:var(--textm)">${a.perem||'—'}</td>
        <td><span style="font-size:9px;font-weight:700;color:${st.c}">${st.l}</span></td>
        <td><div style="display:flex;gap:3px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn btn-sm" title="Sortie (perte, casse, périmé…)" onclick="vetoOuvrirMouvement('${p.id}')">➖</button>
          <button class="btn btn-sm" title="Modifier la fiche" onclick="vetoOuvrirProduit('${p.id}')">✏️</button>
          ${GP_ROLE==='admin'?`<button class="btn btn-sm" title="${p.migna_publie_le?'Republier sur le marché MIGNA':'Publier sur le marché MIGNA'}" onclick="vetoPublierSurMigna('${p.id}',this)">${p.migna_publie_le?'🔄':'🛍️'}</button>`:''}
          ${GP_ROLE==='admin'?`<button class="btn btn-sm btn-red" title="Archiver" onclick="supprimerProduitVeto('${p.id}','${_vEsc((p.nom||'').replace(/'/g,''))}')">🗑</button>`:''}
        </div></td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

// Combien de produits n'ont pas encore d'indication, et le bouton pour les
// demander d'un coup. Le nombre est annoncé AVANT de dépenser de l'IA.
function renderVetoCompleter(){
  const el=document.getElementById('veto-completer');
  if(!el) return;
  const vides=GP_VETO_CATALOGUE.filter(p=>!String(p.soigne||'').trim());
  const aDetourer=vetoPhotosADetourer(GP_VETO_CATALOGUE);
  if(GP_ROLE!=='admin'){ el.innerHTML=''; return; }
  // 🔀 Les doublons déjà en base (DG 02/12), à fusionner une paire à la fois.
  const nbDbl=vetoPairesDoublons(GP_VETO_CATALOGUE, _vPairesEcartees()).length;
  const dbl = nbDbl ? `<div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap;background:rgba(232,197,71,.12);border:1px solid var(--gold);border-radius:8px;padding:8px 11px;margin-bottom:10px;font-size:11px">
    <span style="flex:1;min-width:150px">🔀 <b>${nbDbl} doublon${nbDbl>1?'s':''} possible${nbDbl>1?'s':''}</b> — des produits enregistrés deux fois.</span>
    <button class="btn btn-g btn-sm" onclick="vetoOuvrirDoublons()">🔀 Voir et fusionner</button>
  </div>` : '';
  // ✨ Les photos déjà prises avant le 01/12 : détourées d'un coup, comme ZONEO.
  const photos = dbl + (aDetourer.length ? `<div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap;background:rgba(46,158,91,.08);border:1px solid rgba(46,158,91,.35);border-radius:8px;padding:8px 11px;margin-bottom:10px;font-size:11px">
    <span style="flex:1;min-width:150px">📷 <b>${aDetourer.length} photo${aDetourer.length>1?'s':''}</b> pas encore sur fond blanc.</span>
    <button class="btn btn-g btn-sm" onclick="vetoToutesPhotosJolies(this)">✨ Toutes les photos jolies</button>
  </div>` : '');
  // Un produit sans prix ne part pas sur MIGNA (le pont le refuse) : on le DIT
  // au lieu de laisser croire que « tout part tout seul ».
  const sansPrix=GP_VETO_CATALOGUE.filter(p=>p.actif!==false && !p.migna_exclu && !_vPrixMigna(p));
  const prixMsg = sansPrix.length ? `<div style="background:rgba(214,69,69,.07);border:1px solid rgba(214,69,69,.3);border-radius:8px;padding:8px 11px;margin-bottom:10px;font-size:11px">
    🛍️ <b>${sansPrix.length} produit${sansPrix.length>1?'s':''} sans prix de vente</b> — pas sur MIGNA tant qu'il n'y a pas de prix : ${sansPrix.slice(0,6).map(p=>_vEsc(p.nom)).join(', ')}${sansPrix.length>6?'…':''}
  </div>` : '';
  if(!vides.length){ el.innerHTML=photos+prixMsg; return; }
  el.innerHTML=photos+prixMsg+`<div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap;background:rgba(232,197,71,.10);border:1px solid rgba(232,197,71,.4);border-radius:8px;padding:8px 11px;margin-bottom:10px;font-size:11px">
    <span style="flex:1;min-width:150px">🩺 <b>${vides.length} produit${vides.length>1?'s':''}</b> sans indication — on ne sait pas ce qu'${vides.length>1?'ils soignent':'il soigne'}.</span>
    <button class="btn btn-g btn-sm" id="veto-completer-btn" onclick="vetoCompleterCatalogue(this)">✨ Compléter le catalogue</button>
  </div>`;
}

// Demande à KEPELA, produit par produit, ce que soigne chacun — à partir du NOM,
// sans photo. Séquentiel : on ne matraque pas le moteur, et on voit la
// progression. Ce qu'il ne reconnaît pas reste VIDE : on ne devine pas ce que
// soigne un médicament vétérinaire.
async function vetoCompleterCatalogue(btn){
  const vides=GP_VETO_CATALOGUE.filter(p=>!String(p.soigne||'').trim());
  if(!vides.length){ notify('Tous les produits portent déjà une indication ✓','gold'); return; }
  if(!confirm(`Demander à KEPELA ce que soignent ${vides.length} produit(s) ?\n\nIl laisse VIDE ce qu'il ne reconnaît pas — une indication inventée sur un médicament est pire qu'une case vide.`)) return;
  const token=await _vToken();
  if(!token){ notify('Session expirée — reconnecte-toi.','r'); return; }
  const cats=VETO_CATEGORIES.map(c=>({v:c,l:vetoCatInfo(c).l}));
  let remplis=0, inconnus=0, echecs=0;
  if(btn){ btn.disabled=true; }
  for(let i=0;i<vides.length;i++){
    const p=vides[i];
    if(btn) btn.textContent=`⏳ ${i+1}/${vides.length}…`;
    try{
      const r=await fetch(_vIaBase()+'/ia/soigne',{
        method:'POST',
        headers:{'content-type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({nom:p.nom,cats,lang:'fr'})
      });
      const out=await r.json().catch(()=>({}));
      if(!r.ok||!out.ok||!out.fiche){ echecs++; continue; }
      const soigne=String(out.fiche.soigne||'').trim();
      if(!soigne){ inconnus++; continue; }
      const maj={soigne};
      // La famille n'est corrigée que si elle était VIDE : on ne réécrit pas un
      // classement que quelqu'un a posé à la main.
      if(out.fiche.categorie && !p.categorie) maj.categorie=out.fiche.categorie;
      const{error}=await SB.from('gp_produits_veto').update(maj).eq('id',p.id).eq('admin_id',GP_ADMIN_ID);
      if(error){ echecs++; continue; }
      remplis++;
    }catch(e){ echecs++; }
  }
  if(btn){ btn.disabled=false; btn.textContent='✨ Compléter le catalogue'; }
  // On dit les trois chiffres, y compris les échecs : un rattrapage muet laisse
  // croire que tout est passé.
  notify(`${remplis} complété(s) · ${inconnus} non reconnu(s) par KEPELA`+(echecs?` · ${echecs} en échec`:'')+' ✓', echecs?'r':'gold');
  await renderVeto();
}

// ══════════════════════════════════════════════════
// STOCK PAR PDV (le détail des lots — c'est la vérité du véto)
// ══════════════════════════════════════════════════
function renderVetoStockParPDV(lots, todayStr, in30){
  const el=document.getElementById('veto-stock-liste');
  if(!el) return;
  if(!lots.length){
    el.innerHTML='<div style="color:var(--textm);font-size:12px">Aucun stock enregistré.</div>';
    return;
  }
  const byPDV={};
  lots.forEach(l=>{(byPDV[l.pdv_nom]=byPDV[l.pdv_nom]||[]).push(l);});
  el.innerHTML=Object.entries(byPDV).map(([pdv,ls])=>{
    const parProduit={};
    ls.forEach(l=>{const k=l.produit_id||l.produit_nom; (parProduit[k]=parProduit[k]||{nom:l.produit_nom,unite:l.unite,qte:0,lots:[]}); parProduit[k].qte+=Number(l.qte||0); parProduit[k].lots.push(l);});
    return `<div style="border:1px solid var(--border);border-radius:10px;overflow:hidden;margin-bottom:10px">
      <div style="background:var(--card2);padding:8px 12px;font-weight:700;font-size:12px">📍 ${_vEsc(pdv)}</div>
      <table class="tbl" style="font-size:11px">
        <thead><tr><th>Produit</th><th class="num">Stock</th><th>Lots / péremption</th></tr></thead>
        <tbody>${Object.values(parProduit).map(p=>{
          const cat=GP_VETO_CATALOGUE.find(c=>c.nom===p.nom);
          const seuil=(cat&&cat.seuil_alerte)||5;
          const bas=p.qte<=seuil;
          const lotsHtml=p.lots.filter(l=>Number(l.qte||0)>0).map(l=>{
            if(!l.date_peremption) return `<span style="font-size:9px;color:var(--textm);margin-right:6px">${_vQ(l.qte)} (sans date)</span>`;
            const exp=l.date_peremption<todayStr;
            const proche=!exp && l.date_peremption<=in30;
            const col=exp?'var(--red)':proche?'var(--gold)':'var(--textm)';
            const ic=exp?'⛔':proche?'⚠':'';
            return `<span style="font-size:9px;color:${col};display:inline-block;margin-right:6px">${ic}${_vQ(l.qte)} → ${l.date_peremption}</span>`;
          }).join('')||'<span style="font-size:9px;color:var(--textm)">—</span>';
          return `<tr>
            <td style="font-weight:600">${_vEsc(p.nom)}</td>
            <td class="num ${bas?'bad':''}" style="font-weight:700">${_vQ(p.qte)} <span style="font-size:9px;color:var(--textm)">${_vEsc(p.unite||'')}</span></td>
            <td>${lotsHtml}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════
// ALERTES
// ══════════════════════════════════════════════════
function renderVetoAlertes(lots, todayStr, in30){
  const el=document.getElementById('veto-alertes');
  if(!el) return;
  const expires=lots.filter(l=>l.date_peremption&&Number(l.qte||0)>0&&l.date_peremption<todayStr);
  const proches=lots.filter(l=>l.date_peremption&&Number(l.qte||0)>0&&l.date_peremption>=todayStr&&l.date_peremption<=in30);
  const A=vetoAgregerLots(lots);
  const manques=[], ruptures=[], bas=[];
  GP_VETO_CATALOGUE.forEach(p=>{
    const st=vetoStatut(A[p.id]||{qte:0,perem:null}, p.seuil_alerte);
    if(st.k==='negatif') manques.push({p,st});
    else if(st.k==='rupture') ruptures.push({p,st});
    else if(st.k==='bas') bas.push({p,st});
  });
  if(!expires.length&&!proches.length&&!manques.length&&!ruptures.length&&!bas.length){
    el.innerHTML='<div style="color:var(--green);font-size:12px">✅ Aucune alerte — rien de périmé, rien en rupture.</div>';
    return;
  }
  const ligne=(ic,g,d,col)=>`<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;font-size:11px;border-bottom:1px solid var(--border)">
    <span style="color:${col}">${ic} ${g}</span><span style="color:${col};white-space:nowrap">${d}</span></div>`;
  el.innerHTML=
    expires.map(l=>ligne('⛔',`${_vEsc(l.produit_nom)} · ${_vEsc(l.pdv_nom)}`,`${_vQ(l.qte)} ${_vEsc(l.unite||'')} · périmé le ${l.date_peremption}`,'var(--red)')).join('')
    // Un « manque » n'est pas une rupture : il dit « va compter », pas « va acheter ».
    + manques.map(({p,st})=>ligne('🧮',`${_vEsc(p.nom)} — le stock noté est faux, à compter`,st.l,'var(--red)')).join('')
    + ruptures.map(({p})=>ligne('📦',`${_vEsc(p.nom)}`,'Rupture','var(--red)')).join('')
    + proches.map(l=>ligne('⏳',`${_vEsc(l.produit_nom)} · ${_vEsc(l.pdv_nom)}`,`${_vQ(l.qte)} ${_vEsc(l.unite||'')} · expire le ${l.date_peremption}`,'var(--gold)')).join('')
    + bas.map(({p})=>ligne('📉',`${_vEsc(p.nom)}`,'Stock bas','var(--gold)')).join('');
}

// ══════════════════════════════════════════════════
// 🔎 UN CLIENT CHERCHE… (KEPELA comprend, on cherche dans TON stock)
// ══════════════════════════════════════════════════
function _vNorm(s){
  if(typeof normalizeSearch==='function') return normalizeSearch(s);
  return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
}

async function vetoChercherBesoin(){
  const q=((document.getElementById('vbz-q')||{}).value||'').trim();
  const res=document.getElementById('vbz-res');
  if(!res) return;
  if(!q){ res.innerHTML=''; return; }
  res.innerHTML='<div style="color:var(--textm);font-size:12px;padding:8px">⏳ KEPELA réfléchit…</div>';
  const token=await _vToken();
  if(!token){ res.innerHTML='<div class="a-err">Session expirée — reconnecte-toi.</div>'; return; }
  let out={};
  try{
    const r=await fetch(_vIaBase()+'/ia/besoin',{
      method:'POST',
      headers:{'content-type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({texte:q,cats:VETO_CATEGORIES.map(c=>({v:c,l:vetoCatInfo(c).l})),lang:'fr'})
    });
    out=await r.json().catch(()=>({}));
    if(!r.ok||!out.ok){ res.innerHTML='<div class="a-err">'+_vEsc(out.error||'KEPELA indisponible, réessaie.')+'</div>'; return; }
  }catch(e){ res.innerHTML='<div class="a-err">KEPELA injoignable ('+_vEsc((e&&e.message)||e)+').</div>'; return; }
  const b=out.besoin||{};
  const n=_vBesoinRendre(q,b);
  _vBesoinLog(q,b,n);
}

function _vBesoinRendre(q,b){
  const res=document.getElementById('vbz-res');
  const A=vetoAgregerLots(GP_VETO_LOTS_VUE);   // le stock du point de vente affiché
  const mots=(b.mots_cles||[]).map(_vNorm).filter(Boolean);
  const type=b.type||'';
  const scored=GP_VETO_CATALOGUE.map(p=>{
    const nom=_vNorm(p.nom), des=_vNorm(p.description||''), soi=_vNorm(p.soigne||'');
    // Le mal traité pèse autant que le nom : « mes bœufs tremblent » doit
    // trouver le trypanocide, dont le nom ne dit rien à l'éleveur.
    let s=mots.reduce((a,m)=>a+(nom.includes(m)?1:(soi.includes(m)?1:(des.includes(m)?0.5:0))),0);
    if(b.categorie && p.categorie===b.categorie) s+=0.5;
    return {p, s, qte:Number((A[p.id]||{}).qte||0)};
  }).filter(x=>x.s>0).sort((a,b2)=>{
    const sa=a.qte>0?0:1, sb=b2.qte>0?0:1;
    if(sa!==sb) return sa-sb;        // en stock d'abord
    return b2.s-a.s;                 // puis le plus pertinent
  }).slice(0,6);

  // Le conseil de KEPELA ne donne JAMAIS de posologie : pour une dose, on
  // renvoie au vétérinaire. C'est une règle du moteur, pas une politesse.
  const conseil=b.conseil
    ? `<div style="background:rgba(22,163,74,.08);border-left:3px solid var(--green);padding:8px 10px;border-radius:8px;font-size:12px;margin-bottom:10px">💡 <b>${_vEsc(type||'Conseil')}</b><br>${_vEsc(b.conseil)}</div>`
    : '';
  let liste;
  if(scored.length){
    liste=scored.map(({p,qte})=>{
      const dispo=qte>0;
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border)">
        <div><b style="font-size:12px">${_vEsc(p.nom)}</b><div style="font-size:10px;color:var(--textm)">${vetoCatInfo(p.categorie).icon} ${fmt(p.prix_vente||0)} F / ${_vEsc(p.unite||'')}</div>${p.soigne?`<div style="font-size:9px;color:var(--g6)">🩺 ${_vEsc(p.soigne)}</div>`:''}</div>
        <span style="font-size:9px;font-weight:700;color:${dispo?'var(--green)':'var(--red)'};white-space:nowrap">${dispo?('Stock '+_vQ(qte)):'Rupture'}</span>
      </div>`;
    }).join('');
  } else {
    const sugg=(type||q).replace(/"/g,'');
    liste=`<div style="font-size:12px;color:var(--textm);padding:8px">Rien en stock pour « ${_vEsc(type||q)} ».
      <div style="margin-top:8px"><button class="btn btn-sm" onclick="vetoOuvrirProduitAvecNom(this.dataset.n)" data-n="${_vEsc(sugg)}">➕ À commander / référencer</button></div></div>`;
  }
  res.innerHTML=conseil+liste;
  return scored.length;
}

function vetoOuvrirProduitAvecNom(nom){
  vetoOuvrirProduit('');
  const el=document.getElementById('vcat_nom'); if(el) el.value=nom||'';
}

// Chaque demande est tracée : le palmarès des demandes SANS réponse dit quoi
// acheter. Best effort — une trace qui échoue ne doit pas casser la recherche.
async function _vBesoinLog(q,b,n){
  try{
    await SB.from('gp_besoins_veto').insert({
      admin_id:GP_ADMIN_ID,
      point_vente:(GP_ROLE==='admin'?null:(GP_POINT_VENTE||null)),
      texte:String(q).slice(0,300),
      type:String((b&&b.type)||'').slice(0,80),
      categorie:(b&&b.categorie)||null,
      nb_resultats:n|0,
      saisi_par:GP_USER&&GP_USER.id
    });
  }catch(e){ console.error('[veto] besoin log', e); }
}

// ── Dictée vocale (navigateur) : rapide au comptoir, 0 serveur ──
let _vRec=null, _vRecOn=false;
function vetoBesoinMic(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  const btn=document.getElementById('vbz-mic');
  if(!SR){ notify('La dictée n\'est pas disponible sur cet appareil.','gold'); return; }
  if(_vRecOn&&_vRec){ try{_vRec.stop();}catch(_){} return; }
  _vRec=new SR(); _vRec.lang='fr-FR'; _vRec.interimResults=false; _vRec.maxAlternatives=1;
  _vRec.onresult=e=>{ const t=(e.results[0][0].transcript)||''; const q=document.getElementById('vbz-q'); if(q)q.value=t; vetoChercherBesoin(); };
  _vRec.onend=()=>{ _vRecOn=false; if(btn)btn.textContent='🎤'; };
  _vRec.onerror=()=>{ _vRecOn=false; if(btn)btn.textContent='🎤'; };
  try{ _vRec.start(); _vRecOn=true; if(btn)btn.textContent='⏺️'; }catch(_){}
}

// ══════════════════════════════════════════════════
// 📊 CE QUE LES CLIENTS DEMANDENT
// ══════════════════════════════════════════════════
let _vDzJours=30;
function vetoDemandesPeriode(j){ _vDzJours=j; renderVetoDemandes(); }

async function renderVetoDemandes(){
  const res=document.getElementById('vdz-res'); if(!res) return;
  const filtre=document.getElementById('vdz-filtre');
  if(filtre){
    filtre.innerHTML='<div style="display:flex;gap:6px;margin-bottom:9px">'+
      [7,30,90].map(j=>`<button class="btn btn-sm" style="${j===_vDzJours?'background:var(--green);color:#fff;border-color:var(--green)':''}" onclick="vetoDemandesPeriode(${j})">${j} j</button>`).join('')+
      '</div>';
  }
  try{
    const depuis=new Date(Date.now()-_vDzJours*86400000).toISOString();
    const{data,error}=await SB.from('gp_besoins_veto').select('texte,type,nb_resultats,created_at')
      .eq('admin_id',GP_ADMIN_ID).gte('created_at',depuis)
      .order('created_at',{ascending:false}).limit(500);
    if(error){ res.innerHTML='<div style="font-size:11px;color:var(--textm)">Palmarès indisponible : '+_vEsc(error.message)+'</div>'; return; }
    if(!data||!data.length){
      res.innerHTML='<div style="font-size:11px;color:var(--textm)">Aucune demande encore. Utilise « 🔎 Un client cherche… » ci-dessus : chaque recherche nourrit ce palmarès.</div>';
      return;
    }
    const g={};
    data.forEach(r=>{
      const label=String(r.type||r.texte||'—').trim();
      const k=_vNorm(label); if(!k) return;
      if(!g[k]) g[k]={label,n:0,manque:0};
      g[k].n++;
      if(Number(r.nb_resultats||0)===0) g[k].manque++;
    });
    const groupes=Object.values(g);
    const aRef=groupes.filter(x=>x.manque>0).sort((a,b)=>b.manque-a.manque||b.n-a.n).slice(0,8);
    const pop=groupes.slice().sort((a,b)=>b.n-a.n).slice(0,8);
    const lRef=x=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);font-size:11px">
      <span>🔴 <b>${_vEsc(x.label)}</b> <span style="color:var(--textm)">· ${x.manque}× sans réponse</span></span>
      <button class="btn btn-sm" onclick="vetoOuvrirProduitAvecNom(this.dataset.n)" data-n="${_vEsc(x.label)}">➕ Référencer</button></div>`;
    const lPop=x=>`<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid var(--border);font-size:11px">
      <span>${_vEsc(x.label)}</span><span style="font-weight:700;color:${x.manque?'var(--gold)':'var(--green)'}">${x.n}×</span></div>`;
    res.innerHTML=
      (aRef.length?`<div style="font-weight:700;font-size:12px;margin:2px 0 5px">🛒 À référencer <span style="color:var(--textm);font-weight:400">— demandé, pas en stock</span></div>${aRef.map(lRef).join('')}`:'')
      +`<div style="font-weight:700;font-size:12px;margin:${aRef.length?'14':'2'}px 0 5px">🔝 Les plus demandés</div>${pop.map(lPop).join('')}`;
  }catch(e){ res.innerHTML='<div style="font-size:11px;color:var(--textm)">Palmarès indisponible ('+_vEsc((e&&e.message)||e)+').</div>'; }
}

// ══════════════════════════════════════════════════
// 🛍️ PUBLIER SUR LE MARCHÉ MIGNA
// Provéo garde le stock, la caisse et la péremption — la VÉRITÉ.
// MIGNA est la vitrine : il reçoit titre, photo, prix, ville. Le stock exact
// n'est JAMAIS publié, seulement « disponible / épuisé ».
// ══════════════════════════════════════════════════
const VETO_MIGNA_ORIGIN='https://migna.live';
function vetoOuvrirSurMigna(id){
  const p=GP_VETO_CATALOGUE.find(x=>x.id===id);
  if(p&&p.migna_produit_id) window.open(VETO_MIGNA_ORIGIN+'/p?id='+encodeURIComponent(p.migna_produit_id),'_blank','noopener');
  else notify('Ce produit n\'est pas encore publié.','gold');
}

async function vetoPublierSurMigna(id, btn){
  const p=GP_VETO_CATALOGUE.find(x=>x.id===id); if(!p) return;
  const A=vetoAgregerLots(GP_VETO_LOTS);
  const dispo=Number((vetoDispoMigna(GP_VETO_LOTS)[p.id]||{}).qte||0)>0;   // lots NON périmés seulement
  const queDesPerimes=!dispo && Number((A[p.id]||{}).qte||0)>0;
  if(!_vPrixMigna(p)){ notify('Donne d\'abord un prix de vente à « '+p.nom+' » : on ne publie pas un produit sans prix.','r'); return; }
  if(p.migna_exclu){ notify('« '+p.nom+' » est marqué « Ne pas mettre sur MIGNA » — décoche la case dans sa fiche d\'abord.','r'); return; }
  const label=btn?btn.textContent:'';
  if(btn){ btn.disabled=true; btn.textContent='⏳'; }
  try{
    // Le même moteur que le rattrapage automatique (anti-doublon, migna_en_stock).
    const res=await _vMignaPublier(id, dispo);
    if(res.enCours){ notify('Publication déjà en cours pour ce produit…','gold'); return; }
    const out=res.out||{};
    if(!res.ok && !res.out){ notify('Publication impossible : '+_vEsc(res.error||'erreur'),'r'); return; }
    if(!res.ok){ notify('Publié sur MIGNA, mais '+_vEsc(res.error),'r'); }
    else if(!dispo){
      // DIRE QU'IL SERA INVISIBLE. MIGNA ne montre que les produits disponibles :
      // annoncer « publié ✓ » puis ouvrir une vitrine où il n'est pas, c'est
      // mentir deux fois.
      notify(queDesPerimes
        ? 'Publié sur MIGNA — mais INVISIBLE : tous ses lots sont PÉRIMÉS. Sors-les (motif « périmé-détruit ») ; il réapparaîtra à la réception d\'un lot valide.'
        : 'Publié sur MIGNA — mais INVISIBLE tant que le stock est à 0. Il apparaîtra tout seul à la première entrée.','r');
    }
    else notify(out.retrait_seul?'Publié sur MIGNA — retrait en boutique uniquement ✓':'Publié sur le marché MIGNA ✓','gold');
    // On n'ouvre la fiche que si elle est réellement visible.
    if(out.url && dispo) window.open(out.url,'_blank','noopener');
    await renderVeto();
  }catch(e){
    notify('Publication impossible : '+((e&&e.message)||e),'r');
  }finally{
    if(btn){ btn.disabled=false; btn.textContent=label; }
  }
}

// RAFRAÎCHIR LA DISPONIBILITÉ SUR MIGNA APRÈS CHAQUE MOUVEMENT DE STOCK.
// On ne publie jamais le stock exact — seulement « disponible / épuisé » — et
// toutes les surfaces de MIGNA filtrent sur dispo=true. Cette disponibilité
// était figée au moment de la publication : on réceptionnait 20 boîtes et la
// vitrine continuait d'afficher « épuisé ». Elle suit maintenant le stock.
//
// Ne fait rien pour un produit jamais publié. Lit la fiche en base plutôt que
// le catalogue en mémoire : cette fonction est appelée depuis l'écran Ventes,
// où GP_VETO_CATALOGUE peut très bien être vide.
async function vetoSyncMignaDispo(produitId){
  if(!produitId || !GP_ADMIN_ID) return;
  try{
    const{data:p}=await SB.from('gp_produits_veto')
      .select('*')   // '*' : marche avant comme après l'ajout de migna_exclu
      .eq('id',produitId).eq('admin_id',GP_ADMIN_ID).maybeSingle();
    if(!p || !p.migna_produit_id || p.migna_exclu) return;     // jamais publié, ou exclu : rien à rafraîchir
    const{data:lots}=await SB.from('gp_stock_veto').select('produit_id,qte,date_peremption')
      .eq('admin_id',GP_ADMIN_ID).eq('produit_id',produitId);
    // Seuls les lots NON périmés rendent le produit disponible sur MIGNA.
    const qte=Number((vetoDispoMigna(lots)[produitId]||{}).qte||0);
    const token=await _vToken(); if(!token) return;
    const{data:{session}}=await SB.auth.getSession();
    const r=await fetch(_vIaBase()+'/migna/publier',{
      method:'POST',
      headers:{'content-type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({
        produit_id:produitId,
        owner_email:(session&&session.user&&session.user.email)||null,
        en_stock:qte>0
      })
    });
    if(!r.ok){ const o=await r.json().catch(()=>({})); throw new Error(o.error||('erreur '+r.status)); }
    // Ce qu'on vient de dire à MIGNA : le rattrapage compare à ça. Sans colonne
    // (SQL pas joué), l'écriture échoue sans conséquence — la synchro est faite.
    await SB.from('gp_produits_veto').update({migna_en_stock:qte>0}).eq('id',produitId).eq('admin_id',GP_ADMIN_ID);
  }catch(e){
    // Pas de silence : une vitrine qui ment est exactement ce qu'on répare ici.
    if(typeof notify==='function'){
      notify('⚠️ MIGNA n\'a pas pu être mis à jour pour ce produit ('+((e&&e.message)||e)+') — reclique 🔄 sur sa ligne.','r');
    }
  }
}

// ══════════════════════════════════════════════════
// HELPERS POUR LA VENTE (utilisés par ventes.js et corbeille.js)
// ══════════════════════════════════════════════════
// Stock véto disponible pour un PDV (agrégé par produit)
async function vetoDispoPourVente(pdvNom){
  const{data}=await SB.from('gp_stock_veto').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom);
  return vetoStockCourant(data||[], pdvNom);
}

// Re-crédite une quantité (annulation de vente) : remet dans le lot le plus proche de péremption
// (cohérent avec le FIFO de sortie), sinon crée un lot de restitution.
async function recrediterStockVeto(pdvNom, produitId, qte, produitNom){
  const q=Number(qte||0);
  if(q<=0||!produitId||!pdvNom) return;
  const{data:lots}=await SB.from('gp_stock_veto').select('id,qte')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom).eq('produit_id',produitId)
    .order('date_peremption',{ascending:true,nullsFirst:false}).limit(1);
  if(lots&&lots.length){
    await SB.from('gp_stock_veto').update({qte:Number(lots[0].qte||0)+q}).eq('id',lots[0].id);
  } else {
    const prod=(typeof GP_VETO_CATALOGUE!=='undefined'?GP_VETO_CATALOGUE:[]).find(p=>p.id===produitId);
    await SB.from('gp_stock_veto').insert({
      admin_id:GP_ADMIN_ID, pdv_nom:pdvNom, produit_id:produitId,
      produit_nom:(prod&&prod.nom)||produitNom||'Produit véto', qte:q,
      unite:(prod&&prod.unite)||'unité', prix_achat:(prod&&prod.prix_achat)||0,
      saisi_par:GP_USER&&GP_USER.id
    });
  }
  // La marchandise revient en stock : la vitrine doit le refléter.
  vetoSyncMignaDispo(produitId);
}

// Déduit une quantité du stock véto d'un PDV en FIFO par date de péremption (les plus proches d'abord)
// 24/12 : vide → null (pas connu) ; un nombre entier ≥ 0 → ce nombre.
function vetoDelaiLu(t){ const s=String(t==null?'':t).trim().replace(',','.'); if(s==='') return null; const n=Math.round(Number(s)); return isFinite(n)&&n>=0?n:null; }
// Retourne les lots sortis [{numero_lot, date_peremption, qte}] : la vente les garde (traçabilité, envoi vers AGRI-X).
async function deduireStockVeto(pdvNom, produitId, qteAVendre){
  const pris_lots=[];
  let reste=Number(qteAVendre||0);
  if(reste<=0||!produitId||!pdvNom) return pris_lots;
  const{data:lots}=await SB.from('gp_stock_veto').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom).eq('produit_id',produitId)
    .gt('qte',0)
    .order('date_peremption',{ascending:true,nullsFirst:false});
  for(const l of (lots||[])){
    if(reste<=0) break;
    const dispo=Number(l.qte||0);
    const pris=Math.min(dispo,reste);
    await SB.from('gp_stock_veto').update({qte:dispo-pris}).eq('id',l.id);
    if(pris>0) pris_lots.push({ numero_lot:l.numero_lot||null, date_peremption:l.date_peremption||null, qte:Math.round(pris*1000)/1000 });
    reste-=pris;
  }
  // LE RESTE NON DÉDUIT NE DOIT PAS DISPARAÎTRE. Les lots sont épuisés avant la
  // fin : on a sorti moins que ce qui a été vendu. Se taire ici, c'est effacer
  // de la marchandise des comptes — le stock affichera zéro, la vente dira 5,
  // et personne ne saura où sont passées les 3 unités.
  if(reste > 0.001){
    const _p = (typeof GP_VETO_CATALOGUE !== 'undefined' ? GP_VETO_CATALOGUE : []).find(x => x.id === produitId);
    if(typeof notify === 'function'){
      notify('⚠️ ' + _vQ(reste) + ' de « ' + ((_p && _p.nom) || 'produit véto')
        + ' » n\'ont PAS pu être déduits à ' + pdvNom
        + ' : le stock était déjà à zéro. Fais compter le rayon.', 'r', 12000);
    }
  }
  // Point de passage de TOUTES les sorties — vente, corbeille, perte, casse.
  // Lancé sans attendre : la vente ne doit pas patienter sur le réseau.
  vetoSyncMignaDispo(produitId);
  return pris_lots;
}
