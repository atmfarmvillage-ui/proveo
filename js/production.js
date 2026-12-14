// ── PRODUCTION ─────────────────────────────────────
async function onFormuleChange(){
  const sel=document.getElementById('lot_formule');
  const nom=sel.value;
  // Raccourci : l'utilisateur a choisi « ➕ Créer une formule… »
  if(nom==='__creer__'){
    sel.value='';
    showGP('formules');
    notify('Créez votre formule ici, puis revenez à la production.','gold');
    return;
  }
  if(nom){
    await loadStockMPLot();
    await chargerCoutsFormule(nom);
  }
  previewLot();
}
// Formule précédente pour pré-cocher une seule fois
let _lastFormule='';

// Coûts chargés depuis gp_formules
let _formuleCoûts={};

// Vrai pour deux noms qui désignent la même recette.
function _memeFormule(a, b){
  return (typeof _nomFormuleCle==='function')
    ? _nomFormuleCle(a)===_nomFormuleCle(b)
    : String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase();
}

async function chargerCoutsFormule(nom){
  // LES COÛTS NE SONT PAS DANS gp_prix_formules — cette table ne porte que
  // `prix` et `prix_gros`, et admin.js n’y écrit jamais rien d’autre. La lire
  // avec cout_mo_tonne faisait échouer la requête ENTIÈRE (42703 : colonne
  // inexistante), donc elle n’a jamais rien rendu. On lit la vraie source.
  // Et on rapproche sur le nom NORMALISÉ : une égalité stricte faisait
  // retomber emballage et transport à 0 dès qu’une majuscule différait.
  const{data:gf,error:eGf}=await SB.from('gp_formules')
    .select('nom,cout_mo_tonne,cout_emballage_kg,cout_transport_lot')
    .eq('admin_id',GP_ADMIN_ID);
  if(eGf) console.warn('coûts formule non lus : '+eGf.message);
  const d = (gf||[]).find(x=>_memeFormule(x.nom, nom));
  if(d&&(d.cout_mo_tonne||d.cout_emballage_kg||d.cout_transport_lot)){
    _formuleCoûts={mo:d.cout_mo_tonne||0,emb:d.cout_emballage_kg||0,trans:d.cout_transport_lot||0};
  } else {
    const fs=(typeof getFormule==='function') ? getFormule(nom) : null;
    _formuleCoûts={mo:fs?.cout_mo_tonne||0,emb:fs?.cout_emballage_kg||0,trans:fs?.cout_transport_lot||0};
  }
}

// ══════════════════════════════════════════════════
// COMPOSITION DU LOT — ajustable en kg + contrôle de stock MP
// ══════════════════════════════════════════════════
let LOT_COMPO = [];     // [{id, nom, kg, prix}]
let LOT_STOCK_MP = {};  // {ingredient_id: kg disponible}

// Charge le stock MP courant (entrées - sorties) par ingredient_id.
async function loadStockMPLot(){
  LOT_STOCK_MP = {};
  try{
    const data=await _fetchAllStockMp();
    // MEME calcul que la page Stock, la page Matières et l'ajustement :
    // `calcNiveaux` rattache chaque mouvement à sa fiche par id PUIS par nom
    // normalisé. L'ancienne version ignorait purement et simplement les
    // mouvements sans `ingredient_id` — il y en a des milliers, hérités des
    // saisies par nom — et la production annonçait « Sel (NaCl) : -0,5 kg »
    // là où le stock affichait 25 kg. Deux vérités pour le même sac.
    const niveaux = (typeof calcNiveaux==='function') ? calcNiveaux(data||[]) : null;
    if(niveaux){
      (GP_INGREDIENTS||[]).forEach(i=>{
        if(niveaux[i.nom] !== undefined) LOT_STOCK_MP[i.id] = Number(niveaux[i.nom])||0;
      });
    } else {
      (data||[]).forEach(r=>{
        if(!r.ingredient_id)return;
        LOT_STOCK_MP[r.ingredient_id]=(LOT_STOCK_MP[r.ingredient_id]||0)+(r.type==='entree'?1:-1)*Number(r.quantite||0);
      });
    }
  }catch(e){}
}

// Retrouve la fiche MP d'un ingrédient de formule ({id, nom}) : par id d'abord —
// fiable même si la fiche a été renommée — puis par nom normalisé.
// AUCUNE correspondance approximative : l'ancienne version cherchait sur les
// 6 premiers caractères et imputait « Son de blé/cubé » à la première fiche
// commençant par « son de » dans l'ordre alphabétique. Des sorties de production
// sont ainsi parties sur la mauvaise MP pendant des mois. Mieux vaut ne rien
// trouver et le dire que deviner faux.
function trouverIngr(ing){
  const L=GP_INGREDIENTS||[];
  if(ing&&ing.id){
    const byId=L.find(i=>i.id===ing.id);
    if(byId)return byId;
  }
  const n=_normMp(ing&&ing.nom);
  if(!n)return null;
  return L.find(i=>_normMp(i.nom)===n)||null;
}
function _normMp(s){
  return (typeof normalizeMpNom==='function')
    ? normalizeMpNom(s)
    : (s||'').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/\s+/g,' ').trim().toLowerCase();
}
// Conservé pour les appelants qui n'ont que le nom (marketing.js).
function trouverIngrParNom(nom){
  return trouverIngr({nom});
}

// Ce que la composition affichée suppose : une formule et une quantité.
// Tant que ces deux-là ne bougent pas, on NE RECONSTRUIT PAS — sinon chaque case
// de coût cochée, chaque clic sur l’arôme et même le chargement différé du taux de
// main-d’œuvre (auth.js) effacerait les kg ajustés à la main.
let _compoSignature = '';

// (Re)construit la composition du lot depuis la formule × quantité à produire.
function rebuildLotCompo(){
  const nom=document.getElementById('lot_formule')?.value;
  const qte=+document.getElementById('lot_qte')?.value||0;
  const f=getFormule(nom)||FORMULES_SADARI.find(x=>x.nom===nom)||null;
  LOT_COMPO=[];
  _compoSignature='';
  if(f&&qte>0&&Array.isArray(f.ingredients)){
    f.ingredients.forEach(ing=>{
      const ingData=trouverIngr(ing);   // id d'abord, puis nom normalisé
      LOT_COMPO.push({
        id: ingData?.id||null,
        // Nom de la FICHE quand elle est trouvée : c'est elle qui sera débitée.
        // Garder le libellé de la formule ferait diverger stock et composition.
        nom: ingData?.nom || ing.nom,
        nomFormule: ing.nom,
        kg: Math.round((Number(ing.pct||0)/100)*qte*100)/100,
        prix: ingData?.prix_actuel||0
      });
    });
    _ajouterAromeAuLot(qte);
    _compoSignature = nom + '|' + qte;
  }
}

// ══════════════════════════════════════════════════════════════════
// ARÔME DE LA FOURNÉE
// Un blend se décide seau en main, pas dans la recette : la même formule peut
// sortir sans arôme, avec le A ou avec le B. Dupliquer la formule pour ça
// donnerait deux recettes à maintenir et deux occasions de diverger.
// ══════════════════════════════════════════════════════════════════
const AROME_PCT = 0.2;          // 2 kg par tonne — la dose du blend
const AROME_MIN_PESABLE = 500;  // en grammes : en dessous, on ne prépare pas le blend à ce format

// Les arômes disponibles = les fiches MP dont le nom contient « blend »,
// ET qui concernent l'espèce de la formule lancée.
// Règle volontairement explicite : l'éleveur contrôle la liste en nommant ses
// fiches, sans qu'on ait à inventer une catégorie qu'il faudrait maintenir.
//
// L'ESPÈCE SE LIT DANS LE NOM, comme le mot « blend » lui-même :
//   « SADARI BLEND lapin B »      → uniquement sur une formule lapin ;
//   « SADARI BLEND pondeuse chair » → sur les deux, avec UN SEUL stock ;
//   « SADARI BLEND maison »         → aucune espèce nommée, proposé partout.
// On collecte TOUTES les espèces du nom, pas la première : un même seau peut
// servir la pondeuse, la chair et le goliath. Créer une fiche par espèce
// donnerait au même produit physique plusieurs stocks, dont aucun ne serait
// vrai.
// Sans ça, une fournée de pondeuse se voyait proposer un arôme lapin — et
// cocher la case y aurait mis 2 kg de blend à la tonne sans que rien ne le
// signale avant le sac.
function _aromeEspecesDuNom(nom){
  const n = String(nom || '').toLowerCase();
  return Object.keys(typeof ESPECE_ICON !== 'undefined' ? ESPECE_ICON : {})
    .filter(e => n.includes(e));
}

function aromesDisponibles(){
  const f = (typeof getFormule === 'function')
    ? getFormule(document.getElementById('lot_formule')?.value) : null;
  const esp = f && f.espece ? String(f.espece).toLowerCase() : null;
  return (GP_INGREDIENTS || [])
    .filter(i => /blend/i.test(i.nom || ''))
    .filter(i => {
      const es = _aromeEspecesDuNom(i.nom);
      return !es.length || !esp || es.includes(esp);   // aucune nommée : partout
    })
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
}

function aromeChoisi(){
  const el = document.querySelector('input[name="lot_arome"]:checked');
  const id = el ? el.value : '';
  return id ? (GP_INGREDIENTS || []).find(i => i.id === id) || null : null;
}

// Ajoute la ligne d'arôme au lot et RETIRE la même quantité à la matière la
// plus abondante : sans cette contrepartie, le lot pèserait plus que la
// quantité lancée et toutes les autres matières seraient diluées d'autant.
function _ajouterAromeAuLot(qte){
  const ar = aromeChoisi();
  if(!ar || !(qte > 0)) return;
  if(LOT_COMPO.some(c => c.id === ar.id)) return;   // déjà dans la formule : on n'ajoute pas deux fois
  const kg = Math.round((AROME_PCT / 100) * qte * 100) / 100;
  if(!(kg > 0)) return;
  // La plus abondante encaisse : c'est celle dont le retrait change le moins.
  let iMax = -1, max = 0;
  LOT_COMPO.forEach((c, i) => { if(Number(c.kg || 0) > max){ max = Number(c.kg); iMax = i; } });
  if(iMax >= 0 && max > kg){
    LOT_COMPO[iMax].kg = Math.round((max - kg) * 100) / 100;
    LOT_COMPO[iMax].cedeAuArome = kg;
  }
  LOT_COMPO.push({ id: ar.id, nom: ar.nom, nomFormule: ar.nom,
                   kg, prix: ar.prix_actuel || 0, estArome: true });
}

// Remet la composition d’accord avec l’arôme coché, SANS rien toucher d’autre.
// Changer d’arôme ne doit pas coûter les ajustements faits juste avant : on retire
// l’ancienne ligne, on rend ses kg à la matière qui avait cédé, puis on pose la
// nouvelle. Le total de la fournée ne bouge jamais.
function _syncAromeLot(qte){
  const ar = aromeChoisi();
  const ligne = LOT_COMPO.find(c => c.estArome);
  if((ligne && ligne.id || '') === (ar && ar.id || '')) return;   // rien n’a changé
  if(ligne){
    const cede = LOT_COMPO.find(c => c.cedeAuArome);
    if(cede){
      cede.kg = Math.round((Number(cede.kg || 0) + Number(cede.cedeAuArome || 0)) * 100) / 100;
      delete cede.cedeAuArome;
    }
    LOT_COMPO.splice(LOT_COMPO.indexOf(ligne), 1);
  }
  _ajouterAromeAuLot(qte);
}

// Les boutons de choix. Reconstruits à chaque rendu : le catalogue peut bouger.
function renderAromeChoix(){
  const row = document.getElementById('lot-arome-row');
  const zone = document.getElementById('lot-arome-choix');
  if(!row || !zone) return;
  const l = aromesDisponibles();
  if(!l.length){ row.style.display = 'none'; return; }
  const dejaId = (document.querySelector('input[name="lot_arome"]:checked') || {}).value || '';
  row.style.display = 'block';
  const bouton = (id, lib) => `<label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:11px">
    <input type="radio" name="lot_arome" value="${id}" ${dejaId === id ? 'checked' : ''} onchange="previewLot()"> ${lib}</label>`;
  zone.innerHTML = bouton('', 'Aucun') + l.map(i => bouton(i.id, i.nom)).join('');
  if(!dejaId){ const a = zone.querySelector('input[value=""]'); if(a) a.checked = true; }
}

// Ce que l'arôme demande POUR CETTE FOURNÉE. La consigne 📋 de la fiche, elle,
// est écrite pour une quantité fixe : à 100 kg d'aliment il faudrait diviser
// ses grammages de tête, et 3,6 g d'origan ne se pèsent pas. On le dit.
function renderAromeInfo(){
  const z = document.getElementById('lot-arome-info');
  if(!z) return;
  const ar = aromeChoisi();
  const ligne = LOT_COMPO.find(c => c.estArome);
  if(!ar || !ligne){ z.innerHTML = ''; return; }
  const g = Math.round(Number(ligne.kg || 0) * 1000);
  const cede = LOT_COMPO.find(c => c.cedeAuArome);
  const trop = g > 0 && g < AROME_MIN_PESABLE;
  z.innerHTML = `<div style="margin-top:6px;font-size:11px;line-height:1.55;background:rgba(232,197,71,.10);
    border:1px solid rgba(232,197,71,.35);border-radius:8px;padding:8px 10px">
    <div><b>${esc_(ar.nom)}</b> — il en faut <b>${g.toLocaleString('fr-FR')} g</b> pour cette fournée.</div>
    ${cede ? `<div style="color:var(--textm);font-size:10px;margin-top:3px">${esc_(cede.nom)} cède ${Math.round(cede.cedeAuArome * 1000).toLocaleString('fr-FR')} g — le total de la fournée ne bouge pas.</div>` : ''}
    ${trop ? `<div style="color:var(--gold);margin-top:4px">⚠️ Trop peu pour préparer le blend à ce format : prépare-en au moins 1 kg d'un coup et prélève les ${g} g dessus. Les grammages de la consigne 📋 ne se pèsent pas à cette échelle.</div>` : ''}
  </div>`;
}

function esc_(s){ return String(s == null ? '' : s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// True si une MP de la composition dépasse le stock disponible.
function lotARupture(){
  return LOT_COMPO.some(c=>c.id && Number(c.kg||0)>(LOT_STOCK_MP[c.id]||0)+0.001);
}

// Affiche la composition éditable + le contrôle de rupture.
function renderLotMP(){
  const wrap=document.getElementById('lot-mp-preview');
  const list=document.getElementById('lot-mp-list');
  const rupt=document.getElementById('lot-mp-rupture');
  if(!wrap||!list)return;
  if(!LOT_COMPO.length){wrap.style.display='none';return;}
  wrap.style.display='block';
  let nbRupture=0,totalKg=0,nbOrphelines=0;
  list.innerHTML=LOT_COMPO.map((c,i)=>{
    const dispo=c.id?(LOT_STOCK_MP[c.id]||0):null;
    const manque=dispo!=null && Number(c.kg||0)>dispo+0.001;
    if(manque)nbRupture++;
    totalKg+=Number(c.kg||0);
    // MP non résolue = aucune fiche : elle ne sera PAS débitée du stock.
    // Silencieux avant, ça laissait produire sans consommer.
    const orpheline=!c.id;
    if(orpheline)nbOrphelines++;
    const dispoTxt=orpheline
      ? `<span style="color:var(--red);font-weight:700">⚠ aucune fiche MP${c.nomFormule&&c.nomFormule!==c.nom?' pour « '+c.nomFormule+' »':''} — non déduite du stock</span>`
      : `<span style="color:${manque?'var(--red)':'var(--green)'};font-weight:${manque?'700':'500'}">${fmtKg(dispo)} kg en stock</span>`;
    return `<div style="display:grid;grid-template-columns:1fr 84px 28px;gap:6px;align-items:center;padding:5px 7px;background:${manque?'rgba(239,68,68,.08)':'var(--card2)'};border:1px solid ${manque?'rgba(239,68,68,.4)':'var(--border)'};border-radius:6px;margin-bottom:4px">
      <div style="min-width:0">
        <div style="font-size:11px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${c.nom}">${c.nom}</div>
        <div style="font-size:9px">${dispoTxt}</div>
      </div>
      <input type="number" step="0.1" min="0" value="${c.kg}" onchange="modifierKgLotMP(${i},this.value)"
        style="font-size:11px;padding:3px 5px;text-align:right;${manque?'color:var(--red);font-weight:700':''}">
      <button onclick="supprimerMPLot(${i})" title="Retirer" style="background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);color:var(--red);width:26px;height:26px;border-radius:6px;cursor:pointer">✕</button>
    </div>`;
  }).join('')+`<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--textm);padding:3px 7px 0">
    <span>Total composition</span><span style="font-weight:700">${fmtKg(totalKg)} kg</span></div>`
    // Consignes des MP du lot (blend à diluer, prémix à peser) : elles servent
    // ici, seau en main, pas seulement sur la fiche.
    + ((typeof notesLotHtml==='function') ? notesLotHtml(LOT_COMPO) : '');
  renderAromeChoix();
  renderAromeInfo();
  if(rupt){
    if(nbOrphelines>0){
      rupt.style.display='block';
      rupt.textContent=`⛔ ${nbOrphelines} matière(s) première(s) sans fiche — corrigez la composition de la formule (Formules & Prix) ou créez la fiche MP. Le lot ne peut pas être enregistré : ces MP ne seraient pas déduites du stock.`;
    }else if(nbRupture>0){
      rupt.style.display='block';
      rupt.textContent=`⛔ ${nbRupture} matière(s) première(s) en rupture — ajustez la composition avant d'enregistrer le lot.`;
    }else rupt.style.display='none';
  }
}

function modifierKgLotMP(i,val){
  if(LOT_COMPO[i])LOT_COMPO[i].kg=Math.max(0,+val||0);
  renderLotMP();
}
function supprimerMPLot(i){
  LOT_COMPO.splice(i,1);
  renderLotMP();
}

// Recherche d'une MP à ajouter à la composition du lot.
function filtrerMPLot(){
  const q=normalizeSearch(document.getElementById('lot_mp_search')?.value||'');
  const results=document.getElementById('lot_mp_results');
  if(!results)return;
  const deja=new Set(LOT_COMPO.map(c=>(c.nom||'').toLowerCase()));
  let liste=(GP_INGREDIENTS||[]).filter(i=>!deja.has(i.nom.toLowerCase()));
  if(q)liste=liste.filter(i=>normalizeSearch(i.nom).includes(q));
  liste=liste.slice(0,10);
  if(!liste.length){
    results.innerHTML='<div style="padding:8px;font-size:11px;color:var(--textm);text-align:center">Aucune MP</div>';
    results.style.display='block';return;
  }
  results.innerHTML=liste.map(i=>{
    const dispo=LOT_STOCK_MP[i.id]||0;
    return `<div onclick="selectionnerMPLot('${i.id}','${i.nom.replace(/'/g,"\\'").replace(/"/g,'&quot;')}')"
      style="padding:7px 10px;cursor:pointer;border-bottom:1px solid var(--card2)"
      onmouseover="this.style.background='rgba(22,163,74,.1)'" onmouseout="this.style.background=''">
      <div style="font-size:11px;font-weight:600">${i.nom}</div>
      <div style="font-size:9px;color:${dispo>0?'var(--green)':'var(--red)'}">${fmtKg(dispo)} kg en stock</div>
    </div>`;
  }).join('');
  results.style.display='block';
}

function selectionnerMPLot(id,nom){
  const ingData=(GP_INGREDIENTS||[]).find(x=>x.id===id);
  LOT_COMPO.push({id, nom:ingData?.nom||nom, kg:0, prix:ingData?.prix_actuel||0});
  const s=document.getElementById('lot_mp_search'); if(s)s.value='';
  const r=document.getElementById('lot_mp_results'); if(r)r.style.display='none';
  renderLotMP();
}

// Fermer la liste de recherche MP si clic ailleurs
document.addEventListener('click',e=>{
  const s=document.getElementById('lot_mp_search');
  const r=document.getElementById('lot_mp_results');
  if(s&&r&&!s.contains(e.target)&&!r.contains(e.target))r.style.display='none';
});

// ── SAISIE DES SACS OBTENUS (après production) ──
let _sacsLot = null;
// ── TEST DU SEAU ─────────────────────────────────────────────
// 500 g de granulés froids, secoués 2 min dans un seau fermé, tamisés :
// on pèse la poudre. Moins de 25 g = bon, 25 à 50 g = moyen, plus = mauvais
// (affiche « Le test du seau » collée à l'atelier).
// Case vide = test non noté (null). Sinon un nombre de 0 à 500, virgule acceptée.
function seauLire(txt){
  const t = String(txt == null ? '' : txt).trim().replace(/\s/g, '').replace(',', '.');
  if(t === '') return null;
  if(!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const g = Number(t);
  return (g >= 0 && g <= 500) ? Math.round(g * 10) / 10 : NaN;
}
function seauVerdict(g){
  if(g == null || g === '' || !isFinite(Number(g))) return null;
  g = Number(g);
  if(g < 25)  return { code: 'bon',     court: 'Bon',     txt: '✅ Bon : on ensache',                         coul: 'var(--green)',  fond: '#2E7D32' };
  if(g <= 50) return { code: 'moyen',   court: 'Moyen',   txt: '⚠️ Moyen : vérifier l\'eau de la farine et le refroidissement, puis refaire le test', coul: 'var(--orange)', fond: '#E07B00' };
  return            { code: 'mauvais', court: 'Mauvais', txt: '❌ Mauvais : ne pas ensacher, régler la presse', coul: 'var(--red)',    fond: '#C62828' };
}
// Bilan du mois pour l'en-tête de la liste des lots.
function seauBilan(lots){
  const L = (lots || []).filter(l => l && 'poudre_seau_g' in l);
  const notes = L.filter(l => l.poudre_seau_g != null && isFinite(Number(l.poudre_seau_g)));
  if(!notes.length) return { colonne: L.length > 0, n: 0, total: L.length, moy: null, bons: 0 };
  const moy = Math.round(notes.reduce((t, l) => t + Number(l.poudre_seau_g), 0) / notes.length * 10) / 10;
  return { colonne: true, n: notes.length, total: L.length, moy, bons: notes.filter(l => Number(l.poudre_seau_g) < 25).length };
}
function _seauG(x){ const n=Math.round(Number(x)*10)/10; return String(n).replace('.',','); }
function majSeauSacsObtenus(){
  const z = document.getElementById('so-seau-verdict'); if(!z) return;
  const g = seauLire(document.getElementById('so-seau-g')?.value);
  if(g === null){ z.textContent = 'Pas encore noté'; z.style.color = 'var(--textm)'; return; }
  if(Number.isNaN(g)){ z.textContent = 'Écrire un nombre de grammes, de 0 à 500'; z.style.color = 'var(--red)'; return; }
  const v = seauVerdict(g); z.textContent = v.txt; z.style.color = v.coul;
}
async function ouvrirSacsObtenus(lotId){
  const{data:lot}=await SB.from('gp_lots').select('*').eq('id',lotId).maybeSingle();
  if(!lot){ notify('Lot introuvable','r'); return; }
  _sacsLot = lot;
  const info=document.getElementById('so-lot-info');
  // Jamais « undefined » a l'ecran : un lot sans formule ou sans quantite est un
  // lot cassé, et il faut le DIRE, pas afficher le mot que JavaScript utilise
  // quand il ne sait pas.
  if(info){
    const _f = (lot.formule_nom||'').trim();
    const _q = Number(lot.qte_produite)||0;
    info.textContent = [_f || '⚠ formule inconnue', lot.ref||null,
                        _q>0 ? fmt(_q)+' kg lancés' : '⚠ aucune quantité lancée']
                       .filter(Boolean).join(' · ');
    info.style.color = (_f && _q>0) ? 'var(--textm)' : 'var(--red)';
  }
  // Detail par format : on relit ce qui a ete saisi, sinon on retombe sur
  // l'ancien couple (nb_sacs, poids_sac) des lots d'avant.
  let _det = lot.sacs_detail;
  if(typeof _det === 'string'){ try{ _det = JSON.parse(_det); }catch(_){ _det = null; } }
  if(!_det || typeof _det !== 'object'){
    _det = {};
    if(Number(lot.nb_sacs)>0) _det[String(lot.poids_sac||25)] = Number(lot.nb_sacs);
  }
  [15,25,50].forEach(p=>{
    const el=document.getElementById('so-nb-'+p);
    if(el) el.value = Number(_det[String(p)])>0 ? Number(_det[String(p)]) : '';
  });
  const vracEl=document.getElementById('so-vrac-kg'); if(vracEl) vracEl.value=Number(lot.kg_vrac)>0?lot.kg_vrac:'';
  const seauEl=document.getElementById('so-seau-g');
  if(seauEl) seauEl.value = lot.poudre_seau_g!=null ? String(lot.poudre_seau_g).replace('.',',') : '';
  majSeauSacsObtenus();
  const errEl=document.getElementById('so-err'); if(errEl) errEl.textContent='';
  majPerteSacsObtenus();
  document.getElementById('modal-sacs-obtenus').style.display='flex';
}
function fermerSacsObtenus(){
  const m=document.getElementById('modal-sacs-obtenus'); if(m) m.style.display='none';
  _sacsLot=null;
}
// Ce que la fenetre a sous les yeux : {15:n, 25:n, 50:n}, le vrac et le total.
function _soSaisie(){
  const det={}; let sacs=0, kg=0;
  [15,25,50].forEach(p=>{
    const n=Math.max(0, +document.getElementById('so-nb-'+p)?.value||0);
    if(n>0){ det[String(p)]=n; sacs+=n; kg+=n*p; }
    const kgEl=document.getElementById('so-kg-'+p);
    if(kgEl) kgEl.textContent=fmt(n*p)+' kg';
  });
  const vrac=Math.max(0, +document.getElementById('so-vrac-kg')?.value||0);
  return {det, sacs, kgSacs:kg, vrac, reel:kg+vrac};
}
function majPerteSacsObtenus(){
  const el=document.getElementById('so-perte');
  const totEl=document.getElementById('so-total');
  if(!el||!_sacsLot) return;
  const S=_soSaisie();
  if(totEl) totEl.textContent=fmt(S.reel)+' kg';
  const qte=Number(_sacsLot.qte_produite)||0;
  if(!S.sacs && !S.vrac){ el.textContent='—'; return; }
  const perte=qte-S.reel;
  const parts=Object.keys(S.det).sort((a,b)=>a-b).map(p=>`${S.det[p]}×${p} kg`);
  if(S.vrac>0) parts.push(`${fmt(S.vrac)} kg vrac`);
  const detail=parts.join(' + ');
  el.textContent = perte>0 ? `${fmt(perte)} kg de perte (${fmt(S.reel)} kg réel = ${detail})`
    : perte<0 ? `⚠ ${fmt(-perte)} kg en trop (vérifier la quantité lancée)`
    : `Aucune perte (${fmt(S.reel)} kg = ${detail})`;
}
// Deux appuis = deux crédits du stock : le calcul partait des sacs gardés en
// MÉMOIRE (0 au premier passage), pas de ceux déjà écrits en base. On verrouille
// le bouton ET on relit le lot juste avant de calculer la différence.
let _SACS_EN_COURS = false;
async function saveSacsObtenus(){
  if(!_sacsLot || _SACS_EN_COURS) return;
  const btn=document.querySelector('button[onclick="saveSacsObtenus()"]');
  const lbl=btn?btn.innerHTML:null;
  _SACS_EN_COURS=true;
  if(btn){ btn.disabled=true; btn.style.opacity='.6'; btn.innerHTML='⏳ Enregistrement… ne pas réappuyer'; }
  try{ await _saveSacsObtenus(); }
  finally{
    _SACS_EN_COURS=false;
    if(btn){ btn.disabled=false; btn.style.opacity=''; if(lbl!=null) btn.innerHTML=lbl; }
  }
}
async function _saveSacsObtenus(){
  if(!_sacsLot) return;
  const S=_soSaisie();
  const err=document.getElementById('so-err');
  if(!S.sacs && S.vrac<=0){ if(err) err.textContent='Entre au moins un format de sac (ou le complément en vrac).'; return; }
  const _seau = seauLire(document.getElementById('so-seau-g')?.value);
  if(Number.isNaN(_seau)){ if(err) err.textContent='Test du seau : écris les grammes de poudre (de 0 à 500), ou laisse la case vide.'; return; }
  // Ce qui est DÉJÀ en base fait foi, pas ce que la fenêtre a gardé en mémoire.
  const{data:_frais,error:_eFrais}=await SB.from('gp_lots').select('*').eq('id',_sacsLot.id).maybeSingle();
  if(_eFrais || !_frais){
    if(err) err.textContent='Connexion trop faible : impossible de relire le lot. Rien n\'a été enregistré — réessaie.';
    return;
  }
  Object.assign(_sacsLot, _frais);
  // La colonne n'existe qu'après le SQL du test du seau : sans elle, on ne
  // l'écrit pas (sinon tout l'enregistrement des sacs échouerait).
  const _seauCol = ('poudre_seau_g' in _frais);
  if(!_seauCol && _seau!==null){
    if(err) err.textContent='Le test du seau ne peut pas encore être enregistré (la base n\'a pas la colonne). Vide la case pour enregistrer les sacs.';
    return;
  }
  const _seauAncien = _frais.poudre_seau_g==null ? null : Number(_frais.poudre_seau_g);
  const _seauChange = _seauCol && _seau!==_seauAncien;
  const qte=Number(_sacsLot.qte_produite)||0;
  const perte=Math.max(0, qte-S.reel);
  const pdvProd=_sacsLot.pdv_production||'Production';

  // Ce qui avait DEJA ete credite, par format : on ne recredite que la difference.
  let ancienDet=_sacsLot.sacs_detail;
  if(typeof ancienDet==='string'){ try{ ancienDet=JSON.parse(ancienDet); }catch(_){ ancienDet=null; } }
  if(!ancienDet || typeof ancienDet!=='object'){
    ancienDet={};
    if(Number(_sacsLot.nb_sacs)>0) ancienDet[String(_sacsLot.poids_sac||25)]=Number(_sacsLot.nb_sacs);
  }
  const ancienKgSacs=Object.keys(ancienDet).reduce((t,p)=>t+Number(ancienDet[p]||0)*Number(p),0);
  const ancienReel=ancienKgSacs+(Number(_sacsLot.kg_vrac)||0);

  // Le format dominant reste ecrit dans les anciennes colonnes : les ecrans qui
  // ne connaissent pas encore le detail continuent d'afficher quelque chose de sense.
  const dominant=Object.keys(S.det).sort((a,b)=>S.det[b]-S.det[a])[0];

  // Rien n'a changé depuis la dernière saisie : c'est un second envoi.
  const _formatsTous=new Set([...Object.keys(S.det), ...Object.keys(ancienDet)]);
  const _rienDeNeuf=_sacsLot.stock_mis_a_jour && S.reel===ancienReel
    && [..._formatsTous].every(p=>Number(S.det[p]||0)===Number(ancienDet[p]||0));
  if(_rienDeNeuf && _seauChange){
    // Seul le test du seau a changé : on l'écrit, sans toucher au stock.
    const{error:_eS}=await SB.from('gp_lots').update({poudre_seau_g:_seau}).eq('id',_sacsLot.id);
    if(_eS){ if(err) err.textContent='Le test du seau n\'a pas pu être enregistré ('+_eS.message+').'; return; }
    notify(_seau===null?'Test du seau effacé ✓':'Test du seau enregistré : '+_seauG(_seau)+' g — '+seauVerdict(_seau).court+' ✓', _seau!==null&&_seau<25?'gold':'');
    fermerSacsObtenus(); renderLots(); return;
  }
  if(_rienDeNeuf){
    notify('Ces sacs sont déjà enregistrés — le stock n\'a été crédité qu\'une fois ✓','gold');
    fermerSacsObtenus(); renderLots(); return;
  }

  // 1. Mettre a jour le lot. S'il échoue, on s'arrête AVANT de créditer :
  //    sinon le prochain essai repartirait des anciens chiffres et créditerait deux fois.
  const{error:_eLot}=await SB.from('gp_lots').update({
    nb_sacs:S.sacs,
    poids_sac: dominant ? Number(dominant) : (Number(_sacsLot.poids_sac)||25),
    sacs_detail: S.det,
    kg_vrac:S.vrac, kg_pertes:perte, stock_mis_a_jour:true,
    ...(_seauCol ? {poudre_seau_g:_seau} : {})
  }).eq('id',_sacsLot.id);
  if(_eLot){
    if(err) err.textContent='Le lot n\'a pas pu être mis à jour ('+_eLot.message+'). Rien n\'a été crédité — réessaie.';
    return;
  }

  // 2. Crediter le stock en kg de la DIFFERENCE
  const deltaKg=S.reel-ancienReel;
  if(typeof ajusterStockPDV==='function' && deltaKg!==0){
    await ajusterStockPDV(pdvProd, _sacsLot.formule_nom, deltaKg);
  }
  // 3. Stock PF, FORMAT PAR FORMAT : c'est la seule facon de savoir combien de
  //    sacs de 15 kg il reste en magasin. Le vrac n'y figure pas.
  const _deltaFormats={};
  {
    const formats=new Set([...Object.keys(S.det), ...Object.keys(ancienDet)]);
    for(const p of formats){
      const d=Number(S.det[p]||0)-Number(ancienDet[p]||0);
      if(d===0) continue;
      _deltaFormats[p]=d;
      if(typeof upsertStockPF==='function') await upsertStockPF(pdvProd, _sacsLot.formule_nom, Number(p), d);
    }
  }
  // 3 bis. Les emballages consommés, déduits de ces mêmes sacs. On travaille sur
  // la DIFFÉRENCE : corriger les sacs obtenus ne doit pas décompter deux fois.
  // C'est ce qui rend ce stock tenable — personne n'a rien à saisir de plus.
  if(typeof consommerEmballagesProduction==='function' && Object.keys(_deltaFormats).length){
    try{ await consommerEmballagesProduction(_deltaFormats, _sacsLot.id, _sacsLot.date,
           { formule_nom:_sacsLot.formule_nom, espece:_sacsLot.espece }); }
    catch(e){ console.warn('emballages : consommation non enregistrée', e); }
  }
  // 3 ter. Le coût RÉEL des emballages entre dans le prix de revient du lot : les
  // sacs effectivement sortis, au prix auquel ils ont été achetés. Sans ça, la
  // marge affichée ne compte que la matière première — donc elle est trop belle.
  // On recalcule depuis le TOTAL des sacs, pas depuis le delta : corriger une
  // saisie doit donner le bon coût, pas l'ajouter deux fois.
  if(typeof coutEmballagesLot==='function'){
    try{
      const embReel = coutEmballagesLot(S.det, _sacsLot.formule_nom, _sacsLot.espece);
      const ancien  = Number(_sacsLot.cout_emballage||0);
      if(embReel !== ancien){
        const total = Math.max(0, Number(_sacsLot.cout_total||0) - ancien + embReel);
        await SB.from('gp_lots').update({cout_emballage:embReel, cout_total:total}).eq('id',_sacsLot.id);
        _sacsLot.cout_emballage = embReel; _sacsLot.cout_total = total;
      }
    }catch(e){ console.warn('emballages : coût du lot non mis à jour', e); }
  }
  const resume=Object.keys(S.det).sort((a,b)=>a-b).map(p=>`${S.det[p]}×${p} kg`).join(' + ')||'0 sac';
  notify(`✓ ${resume}${S.vrac>0?` + ${fmt(S.vrac)} kg vrac`:''} · stock ${deltaKg>=0?'+':''}${fmt(deltaKg)} kg${perte>0?' · perte '+fmt(perte)+' kg':''}`,'gold');
  fermerSacsObtenus();
  renderLots();
}

// ── COUT REEL DE LA MAIN-D'OEUVRE ───────────────────────────────────────────
// Ce que l'equipe de production a reellement coute le mois dernier, rapporte a
// ce qui a reellement ete produit. Pas un parametre saisi une fois puis oublie :
// un chiffre qui se refait tout seul, et qu'on peut verifier a la main.
//
// Seuls les ouvriers marques « equipe production » comptent — la case existe
// deja sur leur fiche. Le salaire d'une secretaire n'a rien a faire dans le
// prix de revient d'une tonne d'aliment.
//
// On prend le mois CLOS, pas le mois en cours : un mois entame donne des
// salaires complets face a une production partielle, donc un cout delirant.
let _moTaux = null;   // { parKg, mois, masse, kg, source }

async function coutMoReelParKg(force){
  if(_moTaux && !force) return _moTaux;
  const d = new Date();
  d.setDate(1); d.setMonth(d.getMonth() - 1);
  const mois = d.toISOString().slice(0, 7);
  const debut = mois + '-01';
  const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
  const vide = { parKg: 0, mois, masse: 0, kg: 0, source: 'aucune' };
  try{
    const [rOuv, rSal, rLots] = await Promise.all([
      SB.from('gp_ouvriers').select('id,equipe_production').eq('admin_id', GP_ADMIN_ID),
      SB.from('gp_salaires').select('ouvrier_id,montant,net_a_payer,mois').eq('admin_id', GP_ADMIN_ID).eq('mois', mois),
      _lirePages(()=>SB.from('gp_lots').select('qte_produite,date').eq('admin_id', GP_ADMIN_ID).gte('date', debut).lte('date', fin),'Lots'),
    ]);
    const prod = new Set((rOuv.data || []).filter(o => o.equipe_production).map(o => o.id));
    if(!prod.size){ _moTaux = Object.assign({}, vide, { source: 'aucun ouvrier marque production' }); return _moTaux; }
    const masse = (rSal.data || [])
      .filter(x => x.ouvrier_id && prod.has(x.ouvrier_id))
      .reduce((t, x) => t + Number(x.net_a_payer || x.montant || 0), 0);
    const kg = (rLots.data || []).reduce((t, l) => t + Number(l.qte_produite || 0), 0);
    if(!(masse > 0) || !(kg > 0)){
      _moTaux = Object.assign({}, vide, { masse, kg, source: masse > 0 ? 'aucune production le mois dernier' : 'aucun salaire le mois dernier' });
      return _moTaux;
    }
    _moTaux = { parKg: masse / kg, mois, masse, kg, source: 'reel' };
  }catch(e){
    console.warn('cout MO reel indisponible', e);
    _moTaux = Object.assign({}, vide, { source: 'illisible' });
  }
  return _moTaux;
}

function previewLot(){
  const nom=document.getElementById('lot_formule')?.value;
  const qte=+document.getElementById('lot_qte')?.value||0;
  const f=getFormule(nom)||FORMULES_SADARI.find(x=>x.nom===nom)||null;
  const coutZone=document.getElementById('lot-couts-auto');

  if(!f||!nom){
    if(coutZone)coutZone.style.display='none';
    // DIRE CE QUI MANQUE VRAIMENT. Annoncer « sélectionnez une formule » à
    // quelqu'un qui vient d'en sélectionner une l'envoie chercher le problème
    // au mauvais endroit — et tout ce qui suit (composition, consignes, case
    // Arôme) reste invisible sans qu'il sache pourquoi.
    document.getElementById('lot-preview').textContent = (nom && nom!=='__creer__')
      ? `« ${nom} » n’a pas de composition : ce nom vient d’une ancienne grille de tarif, pas d’une formule active. Choisis-en une autre dans la liste.`
      : 'Sélectionnez une formule et une quantité.';
    document.getElementById('lot-mp-preview').style.display='none';
    LOT_COMPO=[];
    return;
  }
  // Une vraie formule, mais vide : ça aussi se dit.
  if(!(Array.isArray(f.ingredients) && f.ingredients.length)){
    if(coutZone)coutZone.style.display='none';
    document.getElementById('lot-preview').textContent =
      `« ${f.nom} » n’a aucune matière dans sa composition. Complète-la dans Formules & Prix avant de lancer un lot.`;
    document.getElementById('lot-mp-preview').style.display='none';
    LOT_COMPO=[];
    return;
  }

  if(coutZone)coutZone.style.display='block';

  // Pré-cocher cases SEULEMENT quand la formule change (pas à chaque frappe de quantité)
  if(nom!==_lastFormule){
    _lastFormule=nom;
    const avecEmbCheck=document.getElementById('lot_avec_emb');
    const avecTransCheck=document.getElementById('lot_avec_trans');
    if(avecEmbCheck)avecEmbCheck.checked=true; // coché par défaut
    if(avecTransCheck)avecTransCheck.checked=false; // décoché par défaut
  }

  if(!nom||!qte){
    document.getElementById('lot-preview').textContent = qte
      ? 'Sélectionnez une formule.'
      : 'Saisis la quantité à produire, en kg.';
    document.getElementById('lot-mp-preview').style.display='none';
    LOT_COMPO=[];
    return;
  }

  const avecEmb=document.getElementById('lot_avec_emb')?.checked||false;
  const avecTrans=document.getElementById('lot_avec_trans')?.checked||false;
  const avecMO=document.getElementById('lot_avec_mo')?.checked!==false;

  // Coûts : depuis la formule si disponible, sinon depuis les champs manuels
  // Le taux REEL du mois clos l'emporte sur le parametre saisi a la main : il
  // est mesure, pas estime. Le parametre reste le repli des premiers mois,
  // quand il n'y a encore ni salaire ni production a comparer.
  const coutMoParTonne = (_moTaux && _moTaux.parKg > 0)
    ? _moTaux.parKg * 1000
    : (_formuleCoûts.mo || f?.cout_mo_tonne || 0);
  const coutEmbParKg=_formuleCoûts.emb||f?.cout_emballage_kg||0;
  const coutTransPort=_formuleCoûts.trans||f?.cout_transport_lot||0;

  const moVal=avecMO?coutMoParTonne*(qte/1000):0;
  const embVal=avecEmb?coutEmbParKg*qte:0;
  const transVal=avecTrans?coutTransPort:0;

  // Mettre à jour labels et hidden inputs
  const moLabel=document.getElementById('lot_mo_label');
  const embLabel=document.getElementById('lot_emb_label');
  const transLabel=document.getElementById('lot_trans_label');
  if(moLabel){
    moLabel.textContent=fmt(moVal)+' F';
    // Un cout qui sort de nulle part est un cout auquel personne ne croit.
    const aide = document.getElementById('lot_mo_source');
    if(aide){
      aide.textContent = (_moTaux && _moTaux.parKg > 0)
        ? 'Taux reel de ' + _moTaux.mois + ' : ' + fmt(Math.round(_moTaux.masse)) + ' F de salaires pour '
          + fmt(Math.round(_moTaux.kg)) + ' kg produits, soit ' + (Math.round(_moTaux.parKg * 100) / 100) + ' F/kg'
        : (_moTaux ? 'Taux saisi a la main (' + _moTaux.source + ')' : '');
    }
  }
  if(embLabel)embLabel.textContent=fmt(embVal)+' F';
  if(transLabel)transLabel.textContent=fmt(transVal)+' F';
  if(document.getElementById('lot_mo'))document.getElementById('lot_mo').value=moVal;
  if(document.getElementById('lot_emb'))document.getElementById('lot_emb').value=embVal;


  // LA COMPOSITION D’ABORD : c’est elle qui donne le coût matière, et c’est elle
  // que l’écran laisse ajuster. Elle n’est reconstruite que si la formule ou la
  // quantité a changé ; sinon on garde les kg saisis à la main et on se contente
  // de remettre l’arôme d’accord avec le bouton coché.
  const sig = nom + '|' + qte;
  if(!LOT_COMPO.length || _compoSignature !== sig) rebuildLotCompo();
  else _syncAromeLot(qte);

  // MÊME calcul que saveLot, sur la MÊME source. Avant, ces deux variables
  // n’existaient que dans saveLot : previewLot plantait ici sur un
  // ReferenceError, et les deux lignes qui suivaient — composition ajustable et
  // choix de l’arôme — n’étaient jamais atteintes.
  let coutMP = 0;
  LOT_COMPO.forEach(c => {
    const ingData = trouverIngr(c);
    coutMP += Number(c.kg || 0) * ((ingData && ingData.prix_actuel) || c.prix || 0);
  });
  const coutTotal = coutMP + moVal + embVal + transVal;

  const prixVente=getPrix(nom);
  const margeKg=prixVente-coutTotal/Math.max(1,qte);
  // UNE FORMULE SANS PRIX N’A PAS UNE MARGE NÉGATIVE, ELLE N’A PAS DE PRIX.
  // Affichée telle quelle, la marge valait l’opposé du coût : un chiffre qui
  // ressemble à une perte alors que c’est un trou dans la fiche. En base, cinq
  // formules actives sont dans ce cas.
  const _sansPrix = !(prixVente>0);
  // Et le cas inverse : DEUX prix enregistrés pour le même produit.
  const _ambPrix = (typeof prixAmbigu==='function') ? prixAmbigu(nom) : null;
  document.getElementById('lot-preview').innerHTML=`
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px">
      ${GP_ROLE==='admin'?`<div>Coût MP : <strong style="color:var(--gold)">${fmt(coutMP)} F</strong></div>
      <div>Coût total : <strong style="color:var(--red)">${fmt(coutTotal)} F</strong></div>
      <div>Prix vente : <strong style="color:var(--g6)">${fmt(prixVente)} F/kg</strong></div>
      <div>Marge/kg : <strong style="color:${_sansPrix?'var(--textm)':margeKg>=0?'var(--green)':'var(--red)'}">${_sansPrix?'—':fmt(margeKg)+' F'}</strong></div>
      ${_sansPrix?`<div style="grid-column:1/-1;color:var(--gold);font-size:10.5px;line-height:1.45">⚠️ Aucun prix de vente enregistré pour « ${nom} » — la marge ne peut pas être calculée. Renseigne-le dans <b>Formules &amp; Prix</b>.</div>`:''}
      ${_ambPrix?`<div style="grid-column:1/-1;color:var(--gold);font-size:10.5px;line-height:1.45">⚠️ <b>${_ambPrix.prix.map(p=>fmt(p)+' F').join(' et ')}</b> sont enregistrés pour ce même produit, sous ${_ambPrix.orthographes.length} orthographes (${_ambPrix.orthographes.join(' / ')}). ${fmt(prixVente)} F retenu ici. Corrige la grille dans <b>Formules &amp; Prix</b>.</div>`:''}`
      :`<div>Formule : <strong style="color:var(--g6)">${nom}</strong></div>
      <div>Quantité : <strong style="color:var(--g6)">${fmt(qte)} kg</strong></div>`}
    </div>`;
  renderLotMP();
}
// Le bouton reste inerte jusqu'au bout. Le 10/10 et le 30/09, le même lot
// (même numéro LOT-2026-158, LOT-2026-920) est parti deux fois à 6-7 s d'écart :
// la sortie des matières premières prenait ces secondes, le formulaire restait
// rempli et le bouton actif, et la secrétaire réappuyait.
let _LOT_EN_COURS = false;
async function saveLot(){
  if(_LOT_EN_COURS) return;
  const btn=document.querySelector('button[onclick="saveLot()"]');
  const lbl=btn?btn.innerHTML:null;
  _LOT_EN_COURS=true;
  if(btn){ btn.disabled=true; btn.style.opacity='.6'; btn.innerHTML='⏳ Enregistrement… ne pas réappuyer'; }
  try{ await _saveLot(); }
  finally{
    _LOT_EN_COURS=false;
    if(btn){ btn.disabled=false; btn.style.opacity=''; if(lbl!=null) btn.innerHTML=lbl; }
  }
}
async function _saveLot(){
  const nom=document.getElementById('lot_formule').value;
  const date=document.getElementById('lot_date').value;
  const qte=+document.getElementById('lot_qte').value||0;
  const ref=document.getElementById('lot_ref').value.trim();
  // Lire les coûts depuis les champs hidden (mis à jour par previewLot)
  const mo=+document.getElementById('lot_mo')?.value||0;
  const emb=+document.getElementById('lot_emb')?.value||0;
  const fData=getFormule(nom);
  const avecTrans=document.getElementById('lot_avec_trans')?.checked;
  const transport=avecTrans?(_formuleCoûts.trans||fData?.cout_transport_lot||0):0;
  let obs=document.getElementById('lot_obs').value.trim();
  // La TRACE de l'arôme. Sans elle, dans trois mois plus personne ne saura
  // quelle fournée portait le A et laquelle portait le B — et l'essai de
  // préférence ne voudra plus rien dire.
  const _ar=(typeof aromeChoisi==='function')?aromeChoisi():null;
  if(_ar) obs=(obs?obs+' · ':'')+`Arôme : ${_ar.nom} (${AROME_PCT} %)`;
  const pv=GP_POINT_VENTE||'';
  const err=document.getElementById('lot_err');
  if(!nom||!date||!qte){err.textContent='Formule, date et quantité requis.';return;}
  // Contrôle de stock MP — composition ajustable du lot (LOT_COMPO)
  if(!LOT_COMPO.length)rebuildLotCompo();
  if(!LOT_COMPO.length){err.textContent='Composition du lot vide.';return;}
  await loadStockMPLot();
  if(lotARupture()){
    renderLotMP();
    err.textContent='⛔ Stock MP insuffisant pour cette composition. Ajustez les quantités (ou ajoutez/remplacez une MP) avant d\'enregistrer.';
    return;
  }
  err.textContent='Enregistrement...';
  let coutMP=0;const mpSorties=[];
  LOT_COMPO.forEach(c=>{
    const ingData=trouverIngr(c);
    coutMP+=Number(c.kg||0)*(ingData?.prix_actuel||c.prix||0);
    mpSorties.push({nom:c.nom,kg:Number(c.kg||0),ingrData:ingData});
  });
  // Refus explicite : une MP sans fiche ne serait pas débitée du stock et le lot
  // paraîtrait produit sans consommation. Mieux vaut bloquer que fausser le stock.
  const _sansFiche=mpSorties.filter(s=>!s.ingrData).map(s=>s.nom);
  if(_sansFiche.length){
    err.textContent='⛔ Aucune fiche MP pour : '+_sansFiche.join(', ')
      +'. Corrigez la composition de la formule ou créez ces matières premières avant d\'enregistrer.';
    return;
  }
  const coutTotal=coutMP+mo+emb+(transport||0);
  const prixVente=getPrix(nom);
  const espece=FORMULES_SADARI.find(x=>x.nom===nom)?.espece||'';
  // Insert lot
  // Sous clé de saisie : un lot enregistré deux fois sortirait DEUX FOIS les
  // matières premières du stock — le magasin se viderait sur le papier.
  // La clé suit le CONTENU (formule, date, quantité, n° de lot) et survit au
  // rechargement de la page.
  const _empLot=[nom,date,qte,ref].join('|');
  if(typeof idemConfirmerSiRessemble==='function'){
    const _okLot=await idemConfirmerSiRessemble('lot', _empLot, 'gp_lots',
      {formule_nom:nom, date, qte_produite:qte},
      h=>`⚠️ Un lot IDENTIQUE (${nom}, ${fmt(qte)} kg, ${date}) a déjà été enregistré à ${h}.`);
    if(!_okLot){ err.textContent=''; return; }
  }
  const _envoiLot = await idemInserer('gp_lots', {
    admin_id:GP_ADMIN_ID,saisi_par:GP_USER.id,date,formule_nom:nom,espece,ref,
    qte_produite:qte,cout_mp:coutMP,cout_main_oeuvre:mo,cout_emballage:emb,
    cout_total:coutTotal,prix_vente_kg:prixVente,observations:obs,stock_mis_a_jour:false,
    poids_sac:25,
    nb_sacs:0,        // saisi après production (bouton 📦 dans la liste)
    kg_pertes:0,      // calculé à la saisie des sacs obtenus
    pdv_production:document.getElementById('lot_pdv_prod')?.value||GP_POINT_VENTE||null
  }, 'lot', '*', _empLot);
  if(_envoiLot.doublon){
    err.textContent='';
    notify('Ce lot est déjà enregistré — les matières n\'ont été sorties qu\'une fois ✓','gold');
    idemTerminee('lot');
    if(typeof renderLots==='function') renderLots();
    return;
  }
  const lot=_envoiLot.data, error=_envoiLot.error;
  if(error){err.textContent='Erreur: '+error.message;return;}
  // ⚠ idemTerminee('lot') n'est plus appelé ICI : renouveler le numéro avant la fin
  // (sortie des MP, formulaire encore rempli) laissait passer un second appui.
  // Auto-create stock sorties (consommation MP). Si un insert échoue → drapeau false → rattrapé au refresh.
  let _mpOk=true; const _mpDetails=[];
  for(const s of mpSorties){
    if(s.ingrData){
      const{error:eS}=await SB.from('gp_stock_mp').insert({
        admin_id:GP_ADMIN_ID,saisi_par:GP_USER.id,type:'sortie_production',date,
        // ingredient_nom = nom de la FICHE, jamais le libellé de la formule :
        // écrire le libellé créait des mouvements « Son de blé/cubé » rattachés
        // à la fiche « Son de blé » → stock scindé en deux et net négatif.
        ingredient_id:s.ingrData.id,ingredient_nom:s.ingrData.nom,quantite:s.kg,
        prix_unit:s.ingrData.prix_actuel,lot_id:lot?.id,ref:'Production '+ref
      });
      if(eS) _mpOk=false;
      _mpDetails.push({ingredient_id:s.ingrData.id,ingredient_nom:s.ingrData.nom,quantite:s.kg,prix_unit:s.ingrData.prix_actuel});
      if(typeof verifierAlerteStockMP === 'function') verifierAlerteStockMP(s.ingrData.id);
    }
  }
  // Détail consommation + drapeau (séparé : inoffensif si colonnes absentes)
  if(lot?.id){ try{ await SB.from('gp_lots').update({mp_consommee:_mpOk, mp_details:_mpDetails}).eq('id',lot.id); }catch(_){} }
  err.textContent='';

  // Réf PDV de production (pour la feuille de fab) — le stock sera crédité à la saisie des sacs
  const pdvProdSaves=document.getElementById('lot_pdv_prod')?.value||GP_POINT_VENTE||'Production';

  // 💡 Capturer la composition RÉELLE (avec MP substituées) AVANT de vider LOT_COMPO
  const _compoReelle = LOT_COMPO.map(c=>({ nom: c.nom, kg: Number(c.kg)||0 }));

  ['lot_qte','lot_mo','lot_emb','lot_obs'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  document.getElementById('lot_mo').value='0';document.getElementById('lot_emb').value='0';
  document.getElementById('lot_ref').value='LOT-'+new Date().getFullYear()+'-'+String(Math.floor(Math.random()*900)+100);
  document.getElementById('lot-preview').textContent='Sélectionnez une formule et une quantité.';
  document.getElementById('lot-mp-preview').style.display='none';
  LOT_COMPO=[];
  const lmps=document.getElementById('lot_mp_search'); if(lmps)lmps.value='';

  // NB : le stock produits finis n'est PAS crédité ici — il le sera à la saisie des sacs obtenus
  // (bouton 📦 dans la liste des lots), car le nombre réel de sacs n'est connu qu'après production.

  // Afficher la feuille de fabrication AVEC la composition réelle (substitutions incluses)
  afficherFeuilleFabrication({nom,qte,poidsSac:25,nbSacs:0,ref,date,pdv:pdvProdSaves,lotId:lot?.id,composition:_compoReelle});

  // Le formulaire est vidé : la saisie suivante mérite son propre numéro.
  idemTerminee('lot');
  notify(`✓ Lot enregistré — ${mpSorties.length} MP déduites du stock automatiquement`,'gold');
  // Afficher bouton impression immédiatement
  afficherBoutonImpressionLot(nom, ref, qte, date);
  await renderLots();
}

function afficherBoutonImpressionLot(formuleNom, numLot, qteProduite, dateLot){
  const container=document.getElementById('lot-print-zone');
  if(!container)return;
  container.style.display='block';
  container.innerHTML=`
    <div style="background:rgba(22,163,74,.1);border:1px solid rgba(22,163,74,.4);border-radius:10px;padding:14px;margin-top:12px">
      <div style="font-size:11px;font-weight:700;color:var(--g6);margin-bottom:8px">✅ Lot enregistré — Prêt à imprimer</div>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--textm);margin-bottom:12px">
        <span>📦 <strong style="color:var(--text)">${formuleNom}</strong></span>
        <span>🔖 <strong style="color:var(--gold)">${numLot}</strong></span>
        <span>⚖️ <strong style="color:var(--text)">${fmt(qteProduite)} kg</strong></span>
      </div>
      <button class="btn btn-print" style="width:100%;justify-content:center;font-size:13px;padding:10px"
        onclick="imprimerEtiquettesLot('${formuleNom}','${numLot}','${qteProduite}','${dateLot}')">
        🖨️ Imprimer les étiquettes du lot ${numLot}
      </button>
      <div style="font-size:10px;color:var(--textm);text-align:center;margin-top:6px">8 étiquettes par page A4 · Numéro de lot inclus</div>
      <button class="btn btn-out" style="width:100%;justify-content:center;font-size:13px;padding:10px;margin-top:8px"
        onclick="imprimerFicheRouleau('${formuleNom}','${numLot}','${dateLot}')">
        🏷️ Imprimer sur rouleau — 80 × 50 mm
      </button>
      <div style="font-size:10px;color:var(--textm);text-align:center;margin-top:6px">Une étiquette par vignette · tu choisis la quantité</div>
    </div>`;
}
async function renderLots(){
  const filtMois=document.getElementById('lot-filtre-mois')?.value||thisMonth();
  // « Cumul total » = tous les lots depuis le début : page par page (plafond de 1000).
  const{data}=await _lirePages(()=>{
    let q=SB.from('gp_lots').select('*').eq('admin_id',GP_ADMIN_ID).order('date',{ascending:false});
    if(filtMois)q=q.gte('date',filtMois+'-01').lte('date',_finMois(filtMois));
    return q;
  },'Liste des lots');
  const L=data||[];
  renderBilanProduction(L);
  const total=L.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const periodeLabel = filtMois ? 'Ce mois' : '📊 Cumul total (tous les mois)';
  document.getElementById('lots-liste').innerHTML=`
    <div style="font-size:11px;color:var(--textm);margin-bottom:8px">${periodeLabel} : <strong style="color:var(--g6)">${fmt(total)} kg</strong> produits · ${L.length} lots${GP_ROLE==='admin'?_lotBandeauMarge(L):''}</div>
    ${_seauBandeau(L)}
    <div style="overflow-x:auto">${L.length?`<table class="tbl" style="font-size:11px"><thead><tr><th>Date</th><th>Formule</th><th>Réf</th><th class="num">Qté (kg)</th>${GP_ROLE==='admin'?'<th class="num">Coût/kg</th><th class="num">Prix/kg</th><th class="num">Marge/kg</th><th class="num">Marge du lot</th>':''}<th></th></tr></thead><tbody>
    ${L.map(l=>`<tr>
      <td style="font-family:'DM Mono',monospace;font-size:10px">${l.date}</td>
      <td><div style="font-weight:600">${ESPECE_ICON[l.espece]||''} ${l.formule_nom}</div></td>
      <td style="font-size:10px;color:var(--textm)">${l.ref||'—'}</td>
      <td class="num" style="color:var(--g6)">${fmt(l.qte_produite)}</td>
      ${GP_ROLE==='admin'?_lotCellulesMarge(l):''}
      <td style="white-space:nowrap;display:flex;gap:3px;align-items:center">
        ${(Number(l.nb_sacs)>0 || Number(l.kg_vrac)>0)
          ? `<span class="badge bdg-g" style="font-size:9px" title="Cliquer pour corriger">${_lotObtenuLabel(l)}</span>
             ${_seauBadge(l)}
             <button class="btn btn-out btn-sm" onclick="ouvrirSacsObtenus('${l.id}')" style="padding:3px 6px" title="Corriger">✏️</button>`
          : `<button class="btn btn-g btn-sm" onclick="ouvrirSacsObtenus('${l.id}')" style="padding:4px 8px">📦 Sacs obtenus</button>`}
        ${GP_ROLE==='admin'?`<button class="btn btn-red btn-sm" onclick="deleteLot('${l.id}')">✕</button>`:''}
      </td>
    </tr>`).join('')}</tbody></table>`:`<div style="color:var(--textm);font-size:12px">${filtMois?'Aucun lot ce mois.':'Aucun lot enregistré.'}</div>`}</div>`;
}
// ── VOIR CUMUL (désactive filtre mois) ─────────────────
// CE QUE LA FOURNÉE A DONNÉ, EN ENTIER.
// Le badge ne montrait que les sacs : un lot de 250 kg sorti en 4 sacs de 50 et
// 42 kg en vrac s’affichait « 4 sacs · perte 8 kg », et les 42 kg manquants
// passaient pour évaporés. Le vrac compte autant que le sac — il est en stock.
function _lotObtenuLabel(l){
  const bouts=[];
  const ns=Number(l.nb_sacs||0), vr=Number(l.kg_vrac||0);
  if(ns>0) bouts.push(ns+' sac'+(ns>1?'s':''));
  if(vr>0) bouts.push(fmt(vr)+' kg vrac');
  return '📦 '+(bouts.join(' + ')||'rien saisi')
    + (Number(l.kg_pertes)>0 ? ' · perte '+fmt(l.kg_pertes)+' kg' : '');
}

function _seauBadge(l){
  if(!l || !('poudre_seau_g' in l)) return '';
  const v = seauVerdict(l.poudre_seau_g);
  if(!v) return `<span class="badge" style="font-size:9px;color:var(--textm);border:1px dashed var(--border2)" title="Test du seau non noté : ✏️ pour l'ajouter">🪣 ?</span>`;
  return `<span class="badge" style="font-size:9px;color:#fff;background:${v.fond}" title="Test du seau : ${_seauG(l.poudre_seau_g)} g de poudre sur 500 g — ${v.court}">🪣 ${_seauG(l.poudre_seau_g)} g</span>`;
}
function _seauBandeau(L){
  const b = seauBilan(L);
  if(!b.colonne || !b.total) return '';
  if(!b.n) return `<div style="font-size:11px;color:var(--textm);margin:-4px 0 8px">🪣 Test du seau : aucun lot noté sur cette période.</div>`;
  const v = seauVerdict(b.moy);
  return `<div style="font-size:11px;color:var(--textm);margin:-4px 0 8px">🪣 Test du seau : ${b.n} lot(s) noté(s) sur ${b.total} · moyenne <strong style="color:${v.coul}">${_seauG(b.moy)} g</strong> · ${b.bons} bon(s) (moins de 25 g)</div>`;
}

function voirCumulLots(){
  const el = document.getElementById('lot-filtre-mois');
  if(el) el.value = '';
  renderLots();
}

// Récupère les lots selon le filtre actuel (mois ou cumul)
async function _fetchLotsExport(){
  const filtMois = document.getElementById('lot-filtre-mois')?.value || '';
  const {data} = await _lirePages(() => {
    let q = SB.from('gp_lots').select('*').eq('admin_id', GP_ADMIN_ID).order('date', {ascending: true});
    if(filtMois) q = q.gte('date', filtMois+'-01').lte('date', _finMois(filtMois));
    return q;
  }, 'Export des lots');
  return { lots: data||[], periode: filtMois || 'Cumul total' };
}

// ── EXPORT PDF ────────────────────────────────
async function exporterLotsPDF(){
  if(typeof window.jspdf === 'undefined'){ notify('Lib PDF pas encore chargée — réessaie dans 2 sec','r'); return; }
  const { jsPDF } = window.jspdf;
  const { lots, periode } = await _fetchLotsExport();
  if(!lots.length){ notify('Aucun lot à exporter pour cette période','r'); return; }

  const doc = new jsPDF({orientation:'portrait', unit:'mm', format:'a4'});
  const nomProv = GP_CONFIG?.nom_provenderie || 'SADARI';
  const tel = GP_CONFIG?.telephone || '';

  // En-tête
  doc.setFontSize(16); doc.setFont('helvetica','bold');
  doc.text(nomProv, 14, 18);
  doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(100);
  doc.text((tel?tel+' · ':'')+'Bilan production', 14, 24);
  doc.setFontSize(13); doc.setFont('helvetica','bold'); doc.setTextColor(22, 163, 74);
  doc.text('📋 Historique production — ' + periode, 14, 34);
  doc.setTextColor(0);

  const totalKg = lots.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const totalCout = lots.reduce((s,l)=>s+Number(l.cout_total||0),0);
  const totalSacs = lots.reduce((s,l)=>s+Number(l.nb_sacs||0),0);
  const totalPerte = lots.reduce((s,l)=>s+Number(l.kg_pertes||0),0);

  doc.setFontSize(9);
  doc.text(`Total : ${lots.length} lots · ${fmt(totalKg)} kg produits · ${totalSacs} sacs · perte ${fmt(totalPerte)} kg · coût total ${fmt(totalCout)} F`, 14, 41);

  // Table (jspdf-autotable)
  doc.autoTable({
    startY: 46,
    head: [['Date','Réf','Formule','Qté (kg)','Sacs','Perte (kg)','Coût total (F)','Coût/kg (F)','Prix vente/kg (F)']],
    body: lots.map(l => [
      l.date || '—',
      l.ref || '—',
      l.formule_nom || '—',
      fmt(l.qte_produite),
      l.nb_sacs || '0',
      fmt(l.kg_pertes||0),
      fmt(l.cout_total||0),
      l.qte_produite>0 ? fmt(Math.round(Number(l.cout_total||0)/l.qte_produite)) : '0',
      fmt(l.prix_vente_kg||0)
    ]),
    foot: [[
      'TOTAL', '', `${lots.length} lots`,
      fmt(totalKg), String(totalSacs), fmt(totalPerte),
      fmt(totalCout),
      lots.length>0 && totalKg>0 ? fmt(Math.round(totalCout/totalKg)) : '0',
      ''
    ]],
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [22,163,74], textColor:255, fontStyle:'bold' },
    footStyles: { fillColor: [232,197,71], textColor:0, fontStyle:'bold' },
    columnStyles: {
      3:{halign:'right'}, 4:{halign:'right'}, 5:{halign:'right'},
      6:{halign:'right'}, 7:{halign:'right'}, 8:{halign:'right'}
    }
  });

  // Pied de page : signature
  const finalY = doc.lastAutoTable.finalY || 60;
  doc.setFontSize(9); doc.setTextColor(80);
  doc.text(`Émis le ${new Date().toLocaleDateString('fr-FR')} par ${GP_USER?.email?.split('@')[0]||'admin'}`, 14, finalY + 12);
  doc.text('Signature responsable : ___________________', 14, finalY + 22);
  doc.text('Visa direction : ___________________', 130, finalY + 22);

  doc.save(`Production_${periode.replace(/\s/g,'_')}.pdf`);
  notify('PDF téléchargé ✓','gold');
}

// ── EXPORT EXCEL ──────────────────────────────
async function exporterLotsExcel(){
  if(typeof XLSX === 'undefined'){ notify('Lib Excel pas encore chargée — réessaie dans 2 sec','r'); return; }
  const { lots, periode } = await _fetchLotsExport();
  if(!lots.length){ notify('Aucun lot à exporter','r'); return; }

  const rows = lots.map(l => ({
    'Date': l.date || '',
    'Référence': l.ref || '',
    'Formule': l.formule_nom || '',
    'Espèce': l.espece || '',
    'Quantité produite (kg)': Number(l.qte_produite)||0,
    'Sacs obtenus': Number(l.nb_sacs)||0,
    'Poids/sac (kg)': Number(l.poids_sac)||0,
    'Perte (kg)': Number(l.kg_pertes)||0,
    'Coût MP (F)': Number(l.cout_mp)||0,
    'Coût main-d\'œuvre (F)': Number(l.cout_main_oeuvre)||0,
    'Coût emballage (F)': Number(l.cout_emballage)||0,
    'Coût total (F)': Number(l.cout_total)||0,
    'Coût/kg (F)': l.qte_produite>0 ? Math.round(Number(l.cout_total||0)/l.qte_produite) : 0,
    'Prix vente/kg (F)': Number(l.prix_vente_kg)||0,
    'Marge théorique/kg (F)': (Number(l.prix_vente_kg)||0) - (l.qte_produite>0 ? Math.round(Number(l.cout_total||0)/l.qte_produite) : 0),
    'PDV production': l.pdv_production || '',
    'Observations': l.observations || ''
  }));

  // Ligne totaux
  const tot = (k) => rows.reduce((s,r)=>s+Number(r[k]||0),0);
  rows.push({
    'Date':'','Référence':'TOTAL','Formule':`${lots.length} lots`,'Espèce':'',
    'Quantité produite (kg)': tot('Quantité produite (kg)'),
    'Sacs obtenus': tot('Sacs obtenus'),
    'Poids/sac (kg)': '',
    'Perte (kg)': tot('Perte (kg)'),
    'Coût MP (F)': tot('Coût MP (F)'),
    'Coût main-d\'œuvre (F)': tot('Coût main-d\'œuvre (F)'),
    'Coût emballage (F)': tot('Coût emballage (F)'),
    'Coût total (F)': tot('Coût total (F)'),
    'Coût/kg (F)': '', 'Prix vente/kg (F)': '', 'Marge théorique/kg (F)': '',
    'PDV production': '', 'Observations': ''
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  // Largeurs auto
  const cols = Object.keys(rows[0]||{}).map(k=>({wch: Math.max(k.length+2, 14)}));
  ws['!cols'] = cols;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Production '+periode.slice(0,15));
  XLSX.writeFile(wb, `Production_${periode.replace(/\s/g,'_')}.xlsx`);
  notify('Excel téléchargé ✓','gold');
}

async function deleteLot(id){
  if(GP_ROLE!=='admin'){ notify('Suppression réservée à l\'administrateur','r'); return; }
  const{data:lot}=await SB.from('gp_lots').select('*').eq('id',id).maybeSingle();
  if(!lot){ notify('Lot introuvable','r'); return; }
  if(!confirm(`Supprimer ce lot (${lot.formule_nom||''}) ?\n\n• Les MP consommées reviennent en stock.\n• Le stock produit fini créé par ce lot est retiré.\n\nAction irréversible.`))return;
  const pdvProd=lot.pdv_production||'Production';
  // 1) Retirer le stock produit fini crédité par ce lot (si les sacs avaient été saisis)
  if(lot.stock_mis_a_jour){
    const reelKg=(Number(lot.nb_sacs)>0?Number(lot.nb_sacs)*Number(lot.poids_sac||25):0)+(Number(lot.kg_vrac)||0);
    if(reelKg>0 && typeof ajusterStockPDV==='function') await ajusterStockPDV(pdvProd, lot.formule_nom, -reelKg);
    if(Number(lot.nb_sacs)>0 && typeof upsertStockPF==='function') await upsertStockPF(pdvProd, lot.formule_nom, Number(lot.poids_sac||25), -Number(lot.nb_sacs));
  }
  // 2) Remettre les MP consommées (supprime les sorties de stock MP liées au lot)
  await SB.from('gp_stock_mp').delete().eq('lot_id',id);
  // 3) Supprimer le lot
  await SB.from('gp_lots').delete().eq('id',id);
  renderLots();notify('Lot supprimé — MP rendues, stock produit fini retiré ✓','r');
}

// ── INVENTAIRE MENSUEL ─────────────────────────────
// ── PÉRIODE (23/11) : un mois OU une période libre du … au … (3, 4, 6 mois…).
// Les deux champs Du/Au font foi ; le champ Mois et les raccourcis ne font que
// les remplir. Dates en heure LOCALE (jamais toISOString, qui passe en UTC).
function _invJour(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function invCalculerRaccourci(code, auj){
  const a = auj ? new Date(auj+'T12:00:00') : new Date();
  const y = a.getFullYear(), m = a.getMonth();
  const debutMois = k => _invJour(new Date(y, m-k, 1));
  switch(code){
    case 'mois':         return { du:debutMois(0), au:_invJour(new Date(y, m+1, 0)) };
    case 'mois_dernier': return { du:debutMois(1), au:_invJour(new Date(y, m, 0)) };
    case '3m':           return { du:debutMois(2), au:_invJour(a) };   // le mois en cours + les 2 d'avant
    case '4m':           return { du:debutMois(3), au:_invJour(a) };
    case '6m':           return { du:debutMois(5), au:_invJour(a) };
    case 'annee':        return { du:y+'-01-01',   au:_invJour(a) };
  }
  return null;
}
// La période lue à l'écran ; Du > Au est remis dans l'ordre plutôt que de rendre une page vide.
function _invPeriode(){
  const elDu = document.getElementById('inv-du'), elAu = document.getElementById('inv-au');
  let du = elDu?.value || '', au = elAu?.value || '';
  if(!du || !au){
    const mois = document.getElementById('inv-mois')?.value || thisMonth();
    du = du || mois+'-01'; au = au || finMois(mois);
  }
  if(du > au){ const t = du; du = au; au = t; }
  if(elDu) elDu.value = du;
  if(elAu) elAu.value = au;
  return { du, au };
}
// Une période qui couvre exactement un mois civil se nomme par ce mois.
function _invMoisExact(du, au){
  return (du.slice(8)==='01' && du.slice(0,7)===au.slice(0,7) && au===finMois(du.slice(0,7))) ? du.slice(0,7) : '';
}
function _invDateFr(d){ return d ? d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4) : ''; }
function _invMarquerRaccourci(code){
  document.querySelectorAll('#inv-raccourcis [data-p]').forEach(b=>{
    const on = b.dataset.p === code;
    b.style.background = on ? 'var(--g6)' : ''; b.style.color = on ? '#fff' : ''; b.style.borderColor = on ? 'var(--g6)' : '';
  });
}
function _invRemplir(du, au){
  const elDu = document.getElementById('inv-du'), elAu = document.getElementById('inv-au'), elM = document.getElementById('inv-mois');
  if(elDu) elDu.value = du;
  if(elAu) elAu.value = au;
  if(elM) elM.value = _invMoisExact(du, au);
}
function invRaccourci(code){
  const p = invCalculerRaccourci(code); if(!p) return;
  _invRemplir(p.du, p.au); _invMarquerRaccourci(code); renderInventaire();
}
function invChoisirMois(){
  const mois = document.getElementById('inv-mois')?.value; if(!mois) return;
  _invRemplir(mois+'-01', finMois(mois)); _invMarquerRaccourci(''); renderInventaire();
}
function invPeriodeLibre(){
  const { du, au } = _invPeriode();
  const elM = document.getElementById('inv-mois'); if(elM) elM.value = _invMoisExact(du, au);
  _invMarquerRaccourci(''); renderInventaire();
}

async function renderInventaire(){
  const { du:debut, au:fin } = _invPeriode();
  const mois = _invMoisExact(debut, fin);
  // Sur 3-4 mois on dépasse vite 1000 mouvements, et le stock de début lit TOUT
  // l'historique : une seule page (plafond Supabase) donnait des totaux faux sans erreur.
  const [S, L, Sprev] = await Promise.all([
    _fetchAllPages(()=>SB.from('gp_stock_mp').select('*').eq('admin_id',GP_ADMIN_ID).gte('date',debut).lte('date',fin)),
    _fetchAllPages(()=>SB.from('gp_lots').select('*').eq('admin_id',GP_ADMIN_ID).gte('date',debut).lte('date',fin)),
    _fetchAllPages(()=>SB.from('gp_stock_mp').select('id,ingredient_id,ingredient_nom,type,quantite').eq('admin_id',GP_ADMIN_ID).lt('date',debut)),
  ]);
  S.sort((a,b)=> String(b.date).localeCompare(String(a.date)));   // écran : du plus récent au plus ancien
  L.sort((a,b)=> String(a.date).localeCompare(String(b.date)));
  const lots=L||[];
  // Filtre MP : ne garder que les mouvements de la matière choisie. Le filtre
  // porte sur les MP, donc la production par formule (plus bas) reste globale.
  const stockTout = S||[];
  const mpFiltre = _invPeuplerFiltreMp(stockTout);
  const stock = mpFiltre ? stockTout.filter(m => _invNomMp(m) === mpFiltre) : stockTout;
  // Filtre « type de consommation » : il ne porte que sur les SORTIES — une
  // réception n'est ni une vente ni une production. Les entrées restent donc
  // affichées telles quelles, et le bandeau le précise.
  // Table lot → formule : c'est elle qui permet de dire dans QUELLE formule
  // une matière est partie. Les lots d'un autre mois ne sont pas chargés, donc
  // une sortie rattachée à un vieux lot reste sans badge plutôt que mal étiquetée.
  _INV_LOT_FORMULE = {};
  lots.forEach(l => { if(l.id) _INV_LOT_FORMULE[l.id] = { nom:l.formule_nom, qte:Number(l.qte_produite||0) }; });
  _INV_COULEURS = _invAttribuerCouleurs(Object.values(_INV_LOT_FORMULE).map(v => v.nom));
  const typeFiltre = document.getElementById('inv-type')?.value || '';
  const sorties = typeFiltre ? stock.filter(m => m.type === typeFiltre)
                             : stock.filter(m => m.type !== 'entree');
  const niveauxDebut=calcNiveaux(Sprev||[]);
  const niveauxFin={...niveauxDebut};
  stock.forEach(m=>{
    if(!niveauxFin[m.ingredient_nom])niveauxFin[m.ingredient_nom]=0;
    if(m.type==='entree')niveauxFin[m.ingredient_nom]+=Number(m.quantite||0);
    else niveauxFin[m.ingredient_nom]-=Number(m.quantite||0);
  });
  // KPIs
  const totEntrees=stock.filter(m=>m.type==='entree').reduce((s,m)=>s+Number(m.quantite||0),0);
  const totSorties=sorties.reduce((s,m)=>s+Number(m.quantite||0),0);
  const totProd=lots.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const valEntrees=GP_ROLE==='admin'?stock.filter(m=>m.type==='entree').reduce((s,m)=>s+Number(m.quantite||0)*Number(m.prix_unit||0),0):0;
  // Reste en stock À LA FIN de la période (23/11, demande DG) : tout l'historique jusqu'à « Au »,
  // calculé comme la page Stock (calcNiveaux, clé = fiche MP). Toutes les sorties comptent,
  // même si un type de consommation est filtré : le stock, lui, ne se filtre pas.
  const niveauxFinTout = calcNiveaux((Sprev||[]).concat(stockTout));
  const reste = mpFiltre ? Number(niveauxFinTout[mpFiltre]||0)
                         : Object.values(niveauxFinTout).reduce((s,v)=>s+Number(v||0),0);
  const lblReste = 'Kg en stock au ' + _invDateFr(fin < _invJour(new Date()) ? fin : _invJour(new Date()));
  const kpiReste = `<div class="econo-box"><div class="econo-val" style="color:${reste<=0?'var(--red)':'var(--g6)'}">${fmt(reste)}</div><div class="econo-lbl">${lblReste}</div></div>`;
  const kpisEl = document.getElementById('inv-kpis');
  kpisEl.style.gridTemplateColumns = 'repeat(auto-fit,minmax(160px,1fr))';   // 5 cases, sans en rejeter une à la ligne
  kpisEl.innerHTML=`
    <div class="econo-box"><div class="econo-val" style="color:var(--green)">${fmt(totEntrees)}</div><div class="econo-lbl">Kg reçus</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--red)">${fmt(totSorties)}</div><div class="econo-lbl">Kg utilisés</div></div>
    ${kpiReste}
    <div class="econo-box"><div class="econo-val">${fmt(totProd)}</div><div class="econo-lbl">Kg produits</div></div>
    ${GP_ROLE==='admin'?`<div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(valEntrees)}</div><div class="econo-lbl">Valeur achats (F)</div></div>`:`<div class="econo-box"><div class="econo-val">${lots.length}</div><div class="econo-lbl">Lots produits</div></div>`}`;
  // Entrées
  const entrees=stock.filter(m=>m.type==='entree');
  document.getElementById('inv-entrees').innerHTML=entrees.length?`<table class="tbl" style="font-size:11px"><thead><tr><th>Date</th><th>Ingrédient</th><th class="num">Qté (kg)</th>${GP_ROLE==='admin'?'<th class="num">Valeur</th>':''}</tr></thead><tbody>
    ${entrees.map(m=>`<tr><td style="font-size:10px">${m.date}</td><td>${m.ingredient_nom}</td><td class="num good">${fmtKg(m.quantite)}</td>${GP_ROLE==='admin'?`<td class="num">${fmt(Number(m.quantite)*Number(m.prix_unit||0))} F</td>`:''}</tr>`).join('')}
    </tbody></table>`:'<div style="color:var(--textm);font-size:12px">Aucune entrée sur la période.</div>';
  // Sorties
  _INV_EXPORT = { mois, du:debut, au:fin, mpFiltre, typeFiltre, entrees, sorties };
  // Rappel visible du filtre : sans ça, des KPI à 500 kg au lieu de 18 000
  // se lisent comme un mois creux et non comme une vue filtrée.
  const infoEl = document.getElementById('inv-filtre-info');
  if(infoEl){
    const actif = mpFiltre || typeFiltre;
    infoEl.style.display = actif ? 'block' : 'none';
    if(actif) infoEl.innerHTML = '🔎 Vue filtrée sur <b>'
      + (mpFiltre || 'toutes les matières') + '</b>'
      + (typeFiltre ? ' · consommation : <b>' + _invLibelleSortie(typeFiltre) + '</b>' : '') + ' — '
      + entrees.length + ' entrée(s), ' + sorties.length + ' sortie(s). '
      + 'La production par formule ci-dessous reste globale. '
      + '<a href="#" onclick="invResetMp();return false" style="color:var(--g6)">Tout afficher</a>';
  }
  document.getElementById('inv-sorties').innerHTML=sorties.length?`<table class="tbl" style="font-size:11px"><thead><tr><th>Date</th><th>Ingrédient</th><th class="num">Qté (kg)</th><th>Type</th><th>Formule</th></tr></thead><tbody>
    ${sorties.map(m=>`<tr><td style="font-size:10px">${m.date}</td><td>${m.ingredient_nom}</td><td class="num bad">${fmtKg(m.quantite)}</td><td><span class="badge ${_invClasseSortie(m.type)}" style="font-size:9px">${_invLibelleSortie(m.type)}</span></td><td>${_invBadgeFormule(m)}</td></tr>`).join('')}
    </tbody></table>`:'<div style="color:var(--textm);font-size:12px">Aucune sortie sur la période.</div>';
  // Consommation par ingrédient
  const conso={};
  sorties.forEach(m=>{conso[m.ingredient_nom]=(conso[m.ingredient_nom]||0)+Number(m.quantite||0);});
  document.getElementById('inv-conso-table').innerHTML=Object.keys(conso).length?`<table class="tbl"><thead><tr><th>Ingrédient</th><th class="num">Consommé (kg)</th><th>% du total</th></tr></thead><tbody>
    ${Object.entries(conso).sort((a,b)=>b[1]-a[1]).map(([nom,qte])=>`<tr>
      <td style="font-weight:600">${nom}</td>
      <td class="num">${fmtKg(qte)}</td>
      <td><div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:6px;background:var(--card2);border-radius:3px"><div style="width:${totSorties>0?qte/totSorties*100:0}%;height:100%;background:var(--g4);border-radius:3px"></div></div><span style="font-size:10px;color:var(--textm)">${totSorties>0?(qte/totSorties*100).toFixed(1):0}%</span></div></td>
    </tr>`).join('')}</tbody></table>`:'<div style="color:var(--textm);font-size:12px">Aucune consommation sur la période.</div>';
  // Production par formule
  const prodFormule={};
  lots.forEach(l=>{
    if(!prodFormule[l.formule_nom])prodFormule[l.formule_nom]={qte:0,espece:l.espece,nb:0};
    prodFormule[l.formule_nom].qte+=Number(l.qte_produite||0);
    prodFormule[l.formule_nom].nb++;
  });
  document.getElementById('inv-prod-table').innerHTML=Object.keys(prodFormule).length?`<table class="tbl"><thead><tr><th>Formule</th><th>Espèce</th><th class="num">Lots</th><th class="num">Qté (kg)</th><th class="num">% total</th></tr></thead><tbody>
    ${Object.entries(prodFormule).sort((a,b)=>b[1].qte-a[1].qte).map(([nom,d])=>`<tr>
      <td style="font-weight:600">${nom}</td>
      <td>${ESPECE_ICON[d.espece]||''} ${d.espece||'—'}</td>
      <td class="num">${d.nb}</td>
      <td class="num" style="color:var(--g6)">${fmt(d.qte)}</td>
      <td class="num" style="color:var(--textm)">${totProd>0?(d.qte/totProd*100).toFixed(1):0}%</td>
    </tr>`).join('')}</tbody></table>`:'<div style="color:var(--textm);font-size:12px">Aucune production sur la période.</div>';
  // Stock restant
  document.getElementById('inv-stock-restant').innerHTML=`<table class="tbl"><thead><tr><th>Ingrédient</th><th class="num">Stock début période</th><th class="num">Reçu</th><th class="num">Utilisé</th><th class="num">Stock fin période</th><th>Statut</th></tr></thead><tbody>
    ${Object.keys({...niveauxDebut,...niveauxFin}).sort().map(nom=>{
      const debut2=niveauxDebut[nom]||0;
      const recu=entrees.filter(m=>m.ingredient_nom===nom).reduce((s,m)=>s+Number(m.quantite),0);
      const utilise=sorties.filter(m=>m.ingredient_nom===nom).reduce((s,m)=>s+Number(m.quantite),0);
      const fin2=niveauxFin[nom]||0;
      const ingr=GP_INGREDIENTS.find(i=>i.nom===nom);
      const seuil=ingr?.seuil_alerte||200;
      return `<tr>
        <td style="font-weight:600">${nom}</td>
        <td class="num" style="color:var(--textm)">${fmtKg(debut2)}</td>
        <td class="num" style="color:var(--green)">+${fmtKg(recu)}</td>
        <td class="num" style="color:var(--red)">−${fmtKg(utilise)}</td>
        <td class="num ${fin2<seuil?fin2<=0?'bad':'warn':'good'}">${fmtKg(fin2)}</td>
        <td><span class="badge ${fin2<=0?'bdg-r':fin2<seuil?'bdg-gold':'bdg-g'}" style="font-size:9px">${fin2<=0?'Épuisé':fin2<seuil?'Bas':'OK'}</span></td>
      </tr>`;}).join('')}</tbody></table>`;
}
// ── INVENTAIRE MENSUEL : filtre MP + exports ──────
let _INV_EXPORT = { mois:null, mpFiltre:'', entrees:[], sorties:[] };

// Nom de la FICHE d'un mouvement (id d'abord, puis nom normalisé) : deux
// libellés du même produit ne doivent pas donner deux entrées de filtre.
function _invNomMp(m){
  const L = GP_INGREDIENTS || [];
  if(m.ingredient_id){
    const f = L.find(i => i.id === m.ingredient_id);
    if(f) return f.nom;
  }
  const norm = s => (typeof normalizeMpNom==='function') ? normalizeMpNom(s)
    : String(s||'').trim().toLowerCase();
  const n = norm(m.ingredient_nom);
  const f2 = L.find(i => norm(i.nom) === n);
  return f2 ? f2.nom : (m.ingredient_nom || '');
}

// (Re)construit la liste déroulante avec les seules MP ayant bougé ce mois-ci,
// et renvoie la sélection courante. Proposer les 150 fiches du catalogue quand
// 12 ont bougé rendrait le filtre inutilisable.
function _invPeuplerFiltreMp(mouvements){
  const sel = document.getElementById('inv-mp');
  if(!sel) return '';
  const noms = [...new Set((mouvements||[]).map(_invNomMp).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const courant = sel.value;
  const garde = noms.includes(courant) ? courant : '';
  sel.innerHTML = '<option value="">Toutes les matières (' + noms.length + ')</option>'
    + noms.map(nm => '<option value="' + nm.replace(/"/g,'&quot;') + '"' + (nm===garde?' selected':'') + '>' + nm + '</option>').join('');
  return garde;
}

function invSetMp(){ renderInventaire(); }
function invResetMp(){
  const sel = document.getElementById('inv-mp');
  const selType = document.getElementById('inv-type');
  if(selType) selType.value = '';
  if(sel) sel.value = '';
  renderInventaire();
}

// Couleur stable d'une formule : dérivée de son nom, donc identique d'un mois
// et d'un écran à l'autre. Fond clair + texte foncé de la même teinte : lisible
// quelle que soit la teinte tirée, contrairement à du blanc sur couleur vive.
// Palette de teintes volontairement espacées : une teinte calculée en continu
// (hash % 360) donnait des couleurs à 2° d'écart, indiscernables à l'œil.
// 12 teintes x 2 intensités = 24 combinaisons nettement distinctes.
const _INV_TEINTES = [8, 30, 45, 88, 140, 168, 192, 212, 240, 272, 300, 330];
let _INV_COULEURS = {};

const _INV_INTENSITES = [
  { bg:93, txt:27, bord:78, sat:72 },
  { bg:86, txt:22, bord:68, sat:72 },
  { bg:90, txt:25, bord:73, sat:38 }   // teintes désaturées : 3e tour bien distinct
];
function _invTon(i){
  const t = _INV_TEINTES[i % _INV_TEINTES.length];
  const n = _INV_INTENSITES[Math.floor(i / _INV_TEINTES.length) % _INV_INTENSITES.length];
  return { bg:'hsl('+t+' '+n.sat+'% '+n.bg+'%)',
           txt:'hsl('+t+' 62% '+n.txt+'%)',
           bord:'hsl('+t+' 55% '+n.bord+'%)' };
}

// Les couleurs sont attribuées par RANG dans la liste des formules du mois, pas
// par hash du nom : un hash répartit au hasard dans 24 cases et donnait la même
// couleur à quatre formules sur vingt-cinq. Par rang, elles sont toutes
// distinctes tant qu'il y a moins de 24 formules dans le mois, et l'ordre
// alphabétique rend l'attribution stable et prévisible.
function _invAttribuerCouleurs(noms){
  const tri = [...new Set((noms||[]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const map = {};
  tri.forEach((nom,i)=>{ map[nom] = _invTon(i); });
  return map;
}

function _invCouleurFormule(nom){
  if(!nom) return null;
  if(_INV_COULEURS[nom]) return _INV_COULEURS[nom];
  // Repli (formule hors du mois affiché) : teinte dérivée du nom.
  let h = 0;
  for(let i=0; i<nom.length; i++) h = (h*131 + nom.charCodeAt(i)) >>> 0;
  return _invTon(h % (_INV_TEINTES.length * 2));
}

// Formule d'un mouvement de sortie, via le lot qui l'a consommée.
let _INV_LOT_FORMULE = {};
// _INV_LOT_FORMULE stocke { nom, qte } : le nom sert au badge, la quantité
// produite permet de lire « 540 kg de maïs ont servi à faire 3 000 kg de X ».
function _invLotDuMvt(m){
  return (m.lot_id && _INV_LOT_FORMULE[m.lot_id]) || null;
}
function _invFormuleDuMvt(m){
  const l = _invLotDuMvt(m);
  return l ? l.nom : null;
}
function _invBadgeFormule(m){
  const l = _invLotDuMvt(m);
  if(!l) return '<span style="color:var(--textm);font-size:10px">—</span>';
  const c = _invCouleurFormule(l.nom);
  // Ambre foncé pour la quantité : distinct des badges de formule (fonds pâles)
  // et des badges de type, sans le côté alarmant du rouge, déjà pris par les
  // pertes et les stocks négatifs sur cette page.
  return '<span style="display:inline-block;padding:2px 7px;border-radius:10px;font-size:9px;font-weight:700;'
    + 'background:' + c.bg + ';color:' + c.txt + ';border:1px solid ' + c.bord + '" title="' + l.nom + '">' + l.nom + '</span>'
    + (l.qte > 0 ? '<div style="font-size:9px;font-weight:700;color:#B45309;margin-top:2px">→ '
        + fmt(Math.round(l.qte)) + ' kg produits</div>' : '');
}

function _invClasseSortie(t){
  if(t==='sortie_production') return 'bdg-o';
  if(t==='sortie_vente')      return 'bdg-g';
  if(t==='sortie_distribution' || t==='transfert') return 'bdg-b';
  return 'bdg-r';
}

function _invLibelleSortie(t){
  if(t==='sortie_production') return 'Production';
  if(t==='sortie_vente')      return 'Vente';
  if(t==='sortie_distribution') return 'Distribution';
  if(t==='transfert')         return 'Transfert';
  return 'Perte / ajustement';
}

// portee : 'entrees' | 'sorties' | 'tout'  ·  type : 'pdf' | 'excel'
function exportInventaire(type, portee){
  const E = _INV_EXPORT;
  const entrees = E.entrees || [], sorties = E.sorties || [];
  const admin = GP_ROLE === 'admin';
  const val = m => Number(m.quantite||0) * Number(m.prix_unit||0);

  // L'écran affiche du plus récent au plus ancien ; un document exporté se lit
  // au contraire dans l'ordre chronologique.
  const chrono = a => a.slice().sort((x,y)=> String(x.date).localeCompare(String(y.date)));
  let cols, rows, titre;
  if(portee === 'entrees'){
    titre = 'Entrées MP';
    rows = chrono(entrees);
    cols = [
      {label:'Date', key:'date'},
      {label:'Ingrédient', render:r=>_invNomMp(r)},
      {label:'Qté (kg)', render:r=>Number(r.quantite||0)},
      ...(admin ? [{label:'Prix unit. (F)', render:r=>Number(r.prix_unit||0)},
                   {label:'Valeur (F)', render:r=>Math.round(val(r))}] : []),
      {label:'Référence', render:r=>r.ref||''}
    ];
  } else if(portee === 'sorties'){
    titre = 'Sorties MP';
    rows = chrono(sorties);
    cols = [
      {label:'Date', key:'date'},
      {label:'Ingrédient', render:r=>_invNomMp(r)},
      {label:'Qté (kg)', render:r=>Number(r.quantite||0)},
      {label:'Type', render:r=>_invLibelleSortie(r.type)},
      {label:'Formule', render:r=>_invFormuleDuMvt(r)||''},
      {label:'Aliment produit (kg)', render:r=>{const l=_invLotDuMvt(r);return l&&l.qte>0?Math.round(l.qte):'';}},
      {label:'Référence', render:r=>r.ref||''}
    ];
  } else {
    // Entrées ET sorties sur une seule fiche : une colonne Sens les distingue,
    // et la quantité des sorties est signée pour que le total du tableur
    // donne directement le mouvement net.
    titre = 'Mouvements MP (entrées + sorties)';
    rows = entrees.map(m=>({...m, _sens:'Entrée'}))
      .concat(sorties.map(m=>({...m, _sens:'Sortie'})))
      .sort((a,b)=> String(a.date).localeCompare(String(b.date)) || a._sens.localeCompare(b._sens));
    cols = [
      {label:'Date', key:'date'},
      {label:'Sens', key:'_sens'},
      {label:'Ingrédient', render:r=>_invNomMp(r)},
      {label:'Qté (kg)', render:r=> r._sens==='Entrée' ? Number(r.quantite||0) : -Number(r.quantite||0)},
      {label:'Type', render:r=> r._sens==='Entrée' ? 'Réception' : _invLibelleSortie(r.type)},
      {label:'Formule', render:r=> r._sens==='Entrée' ? '' : (_invFormuleDuMvt(r)||'')},
      {label:'Aliment produit (kg)', render:r=>{if(r._sens==='Entrée')return '';const l=_invLotDuMvt(r);return l&&l.qte>0?Math.round(l.qte):'';}},
      ...(admin ? [{label:'Valeur (F)', render:r=> r._sens==='Entrée' ? Math.round(val(r)) : ''}] : []),
      {label:'Référence', render:r=>r.ref||''}
    ];
  }

  if(!rows.length){
    if(typeof notify==='function') notify('Rien à exporter pour cette sélection','r');
    return;
  }

  // Un mois civil garde son nom ; sinon la période « du … au … » (titre du PDF et nom du fichier).
  const mois = E.mois || '';
  const periode = mois ? 'Mois : ' + mois
    : 'Période : du ' + _invDateFr(E.du) + ' au ' + _invDateFr(E.au);
  const st = periode
    + ' · ' + (E.mpFiltre ? 'Matière : ' + E.mpFiltre : 'Toutes les matières')
    + (E.typeFiltre ? ' · Consommation : ' + _invLibelleSortie(E.typeFiltre) : '')
    + ' · ' + rows.length + ' mouvement(s)';
  const fn = 'inventaire_' + portee + '_' + (E.mpFiltre ? E.mpFiltre.replace(/[^a-zA-Z0-9]+/g,'_') + '_' : '') + (mois || ((E.du||'') + '_au_' + (E.au||'')));

  if(type === 'pdf') gpExportPDF(titre, cols, rows, fn + '.pdf', st);
  else               gpExportExcel(titre, cols, rows, fn + '.xlsx');
}

// Ancien bouton « Exporter Excel » : conserve son comportement par défaut.
function exportInventaireExcel(){ exportInventaire('excel','tout'); }

// ── RAPPORT PRODUCTION ─────────────────────────────
async function renderRapport(){
  const mois=document.getElementById('rpt-mois')?.value||thisMonth();
  const{data:L}=await _lirePages(()=>SB.from('gp_lots').select('*').eq('admin_id',GP_ADMIN_ID).gte('date',mois+'-01').lte('date',finMois(mois)).order('date'),'Lots');
  const lots=L||[];
  if(!lots.length){document.getElementById('rapport-content').innerHTML='<div class="card"><div style="color:var(--textm);font-size:13px;text-align:center;padding:20px">Aucune production pour ce mois.</div></div>';return;}
  // Group by espece
  const groupEspece={};
  lots.forEach(l=>{
    const esp=l.espece||'autre';
    if(!groupEspece[esp])groupEspece[esp]={lots:[],totalKg:0,totalCout:0};
    groupEspece[esp].lots.push(l);
    groupEspece[esp].totalKg+=Number(l.qte_produite||0);
    groupEspece[esp].totalCout+=Number(l.cout_total||0);
  });
  const totKg=lots.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const totCout=lots.reduce((s,l)=>s+Number(l.cout_total||0),0);
  const nomMois=new Date(mois+'-15').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  let html=`
    <div class="card" style="text-align:center;margin-bottom:14px">
      <div style="font-family:'Crimson Pro',serif;font-size:22px;font-weight:700">RAPPORT DE PRODUCTION</div>
      <div style="font-size:14px;color:var(--textm);margin-top:4px">${GP_CONFIG.nom_provenderie||'Provenderie'} · ${nomMois.charAt(0).toUpperCase()+nomMois.slice(1)}</div>
    </div>
    <div class="g4" style="margin-bottom:14px">
      <div class="econo-box"><div class="econo-val">${lots.length}</div><div class="econo-lbl">Lots produits</div></div>
      <div class="econo-box"><div class="econo-val" style="color:var(--g6)">${fmt(totKg)}</div><div class="econo-lbl">Kg total produits</div></div>
      <div class="econo-box"><div class="econo-val">${Object.keys(groupEspece).length}</div><div class="econo-lbl">Espèces</div></div>
      ${GP_ROLE==='admin'?`<div class="econo-box"><div class="econo-val" style="color:var(--red)">${fmt(totCout)}</div><div class="econo-lbl">Coût total (F)</div></div>`:'<div></div>'}
    </div>`;
  // Par espèce
  Object.entries(groupEspece).sort((a,b)=>b[1].totalKg-a[1].totalKg).forEach(([esp,g])=>{
    // Group by formule within espece
    const formuleG={};
    g.lots.forEach(l=>{if(!formuleG[l.formule_nom])formuleG[l.formule_nom]=0;formuleG[l.formule_nom]+=Number(l.qte_produite||0);});
    html+=`<div class="card">
      <div class="card-title"><div class="ct-left"><span>${ESPECE_ICON[esp]||'📦'} ${esp.charAt(0).toUpperCase()+esp.slice(1)}</span></div>
        <div style="font-family:'DM Mono',monospace;color:var(--g6);font-size:12px">${fmt(g.totalKg)} kg total</div>
      </div>
      <table class="tbl"><thead><tr><th>Formule</th><th class="num">Quantité (kg)</th><th class="num">% du groupe</th>${GP_ROLE==='admin'?'<th class="num">Coût</th>':''}</tr></thead><tbody>
      ${Object.entries(formuleG).sort((a,b)=>b[1]-a[1]).map(([nom,qte])=>{
        const coutF=g.lots.filter(l=>l.formule_nom===nom).reduce((s,l)=>s+Number(l.cout_total||0),0);
        return `<tr><td style="font-weight:600">${nom}</td><td class="num" style="color:var(--g6)">${fmt(qte)}</td><td class="num" style="color:var(--textm)">${g.totalKg>0?(qte/g.totalKg*100).toFixed(1):0}%</td>${GP_ROLE==='admin'?`<td class="num" style="color:var(--red)">${fmt(coutF)} F</td>`:''}</tr>`;}).join('')}
      <tr style="background:rgba(22,163,74,.05);font-weight:700"><td>SOUS-TOTAL ${esp.toUpperCase()}</td><td class="num" style="color:var(--g6)">${fmt(g.totalKg)}</td><td class="num">100%</td>${GP_ROLE==='admin'?`<td class="num" style="color:var(--red)">${fmt(g.totalCout)} F</td>`:''}</tr>
      </tbody></table>
    </div>`;
  });
  html+=`<div class="card" style="border:2px solid rgba(22,163,74,.3)">
    <div class="card-title"><div class="ct-left"><span>📊 RÉCAPITULATIF MENSUEL</span></div></div>
    <table class="tbl"><thead><tr><th>Espèce</th><th class="num">Kg</th><th class="num">% total</th></tr></thead><tbody>
    ${Object.entries(groupEspece).sort((a,b)=>b[1].totalKg-a[1].totalKg).map(([esp,g])=>`
      <tr><td>${ESPECE_ICON[esp]||''} <strong>${esp}</strong></td><td class="num" style="color:var(--g6)">${fmt(g.totalKg)}</td><td class="num">${totKg>0?(g.totalKg/totKg*100).toFixed(1):0}%</td></tr>`).join('')}
    <tr style="font-size:14px;font-weight:700;background:rgba(22,163,74,.07)"><td>TOTAL GÉNÉRAL</td><td class="num" style="color:var(--g6)">${fmt(totKg)}</td><td class="num">100%</td></tr>
    </tbody></table>
  </div>`;
  document.getElementById('rapport-content').innerHTML=html;
}
function exportRapportExcel(){notify('Export Excel en développement','gold');}
// ── ALERTES FEUILLES INCOMPLÈTES ─────────────────
async function verifierFeuillesIncompletes(){
  if(!GP_ADMIN_ID)return;
  const{data}=await SB.from('gp_fabrication_checks').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('statut','incomplet')
    .order('created_at',{ascending:false});
  const F=data||[];

  // Alerte dans la page Production
  const alertZone=document.getElementById('prod-alertes-fab');
  if(alertZone){
    if(F.length>0){
      alertZone.innerHTML=`
        <div style="background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);border-radius:10px;padding:12px 16px;margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <div style="font-weight:700;color:var(--red);font-size:13px">
              ⚠ ${F.length} feuille${F.length>1?'s':''} de fabrication incomplète${F.length>1?'s':''}
            </div>
            <button onclick="marquerToutesVues()" 
              style="background:rgba(239,68,68,.15);border:1px solid rgba(239,68,68,.4);color:var(--red);padding:4px 10px;border-radius:6px;cursor:pointer;font-size:11px;font-weight:600">
              ✓ Tout marquer comme vu
            </button>
          </div>
          ${F.map(f=>{
            const ingrs=f.ingredients||[];
            const manquants=ingrs.filter(i=>!i.coche);
            return`<div style="padding:8px;background:rgba(239,68,68,.05);border-radius:8px;margin-bottom:6px;font-size:11px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <div style="flex:1;min-width:0">
                  <strong>${f.lot_ref||'—'}</strong> · ${f.formule_nom}
                  <span style="color:var(--textm)"> · ${f.date_fab||'—'} · par ${f.operateur||'—'}</span>
                  <div style="color:var(--red);margin-top:3px">Non cochés : ${manquants.map(i=>i.nom).join(', ')}</div>
                </div>
                <div style="display:flex;gap:4px;flex-shrink:0">
                  <span class="badge bdg-r">${manquants.length} manquant${manquants.length>1?'s':''}</span>
                  <button onclick="marquerVue('${f.id}')"
                    style="background:rgba(22,163,74,.1);border:1px solid rgba(22,163,74,.3);color:var(--green);padding:3px 8px;border-radius:5px;cursor:pointer;font-size:10px" title="Marquer comme vu">
                    ✓ Vu
                  </button>
                </div>
              </div>
            </div>`;
          }).join('')}
        </div>`;
      alertZone.style.display='block';
    } else {
      alertZone.innerHTML='';
      alertZone.style.display='none';
    }
  }

  // Alerte dans le dashboard
  const dashAlert=document.getElementById('dash-fab-alerte');
  if(dashAlert){
    dashAlert.style.display=F.length>0?'block':'none';
    if(F.length>0)dashAlert.innerHTML=`
      <div style="background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);border-radius:10px;padding:10px 14px;cursor:pointer" onclick="showGP('production')">
        ⚠ <strong>${F.length} feuille${F.length>1?'s':''} de fabrication incomplète${F.length>1?'s':''}</strong>
        <span style="font-size:10px;color:var(--textm)"> — Cliquer pour voir →</span>
      </div>`;
  }

  // Badge dans nav
  const navBadge=document.getElementById('nav-badge-prod');
  if(navBadge){
    navBadge.style.display=F.length>0?'inline':'none';
    navBadge.textContent=F.length;
  }
}

// ── BILAN PRODUCTION DU MOIS ─────────────────────
// Les quatre cellules chiffrées d'un lot (admin). Le marqueur ~ signale un
// prix de vente non figé sur le lot : la marge est alors une estimation faite
// au prix courant, pas le résultat historique.
function _lotCellulesMarge(l){
  const m = _lotMarge(l);
  const vide = '<span style="color:var(--textm)">—</span>';
  if(!m) return '<td class="num">' + vide + '</td><td class="num">' + vide + '</td><td class="num">' + vide + '</td><td class="num">' + vide + '</td>';
  const col = m.margeKg === null ? 'var(--textm)' : (m.margeKg >= 0 ? 'var(--green)' : 'var(--red)');
  const marq = m.estime ? ' <span style="color:var(--gold)" title="Prix de vente non figé sur ce lot : estimation au prix courant">~</span>' : '';
  return '<td class="num" style="color:var(--textm)">' + fmt(Math.round(m.coutKg)) + ' F</td>'
    + '<td class="num" style="color:var(--textm)">' + (m.prixKg > 0 ? fmt(Math.round(m.prixKg)) + ' F' + marq : vide) + '</td>'
    + '<td class="num" style="color:' + col + ';font-weight:700">' + (m.margeKg === null ? vide : fmt(Math.round(m.margeKg)) + ' F') + '</td>'
    + '<td class="num" style="color:' + col + ';font-weight:700">' + (m.margeLot === null ? vide : fmt(Math.round(m.margeLot)) + ' F') + '</td>';
}

// Marge cumulée de la période affichée, à côté des kilos produits.
function _lotBandeauMarge(L){
  let tot = 0, nb = 0, estimes = 0;
  (L||[]).forEach(l => {
    const m = _lotMarge(l);
    if(m && m.margeLot !== null){ tot += m.margeLot; nb++; if(m.estime) estimes++; }
  });
  if(!nb) return '';
  const col = tot >= 0 ? 'var(--green)' : 'var(--red)';
  return ' · marge <strong style="color:' + col + '">' + fmt(Math.round(tot)) + ' F</strong>'
    + (estimes ? ' <span style="color:var(--gold)" title="' + estimes + ' lot(s) sans prix de vente figé : estimation au prix courant">(~' + estimes + ')</span>' : '');
}

// ── MARGE D'UN LOT ────────────────────────────────
// coutKg vient du lot lui-même (cout_total / qte_produite) : ce sont les prix
// MP du jour de fabrication, pas ceux d'aujourd'hui. C'est la marge réellement
// réalisée, à ne pas confondre avec la marge théorique de Formules & Prix.
function _lotMarge(l){
  const qte = Number(l.qte_produite || 0);
  if(qte <= 0) return null;
  const coutKg = Number(l.cout_total || 0) / qte;
  const fige = Number(l.prix_vente_kg || 0);
  let prixKg = fige, estime = false;
  if(prixKg <= 0){
    // Repli : prix de gros courant, puis prix de détail courant.
    const gros = Number((typeof GP_PRIX_GROS !== 'undefined' && GP_PRIX_GROS[l.formule_nom]) || 0);
    const det  = Number((typeof getPrix === 'function' ? getPrix(l.formule_nom) : 0) || 0);
    prixKg = gros > 0 ? gros : det;
    estime = prixKg > 0;
  }
  if(!(prixKg > 0)) return { coutKg: coutKg, prixKg: 0, margeKg: null, margeLot: null, estime: false };
  const margeKg = prixKg - coutKg;
  return { coutKg: coutKg, prixKg: prixKg, margeKg: margeKg, margeLot: margeKg * qte, estime: estime };
}

async function renderBilanProduction(lotsData){
  const mois=document.getElementById('lot-filtre-mois')?.value||
    (typeof _thisMonth==='function'?_thisMonth():new Date().toISOString().slice(0,7));

  // Charger si pas fourni en paramètre
  let L=lotsData;
  if(!L){
    const mDebut=mois+'-01';
    const mFin=_finMois(mois);
    const{data}=await _lirePages(()=>SB.from('gp_lots').select('qte_produite,nb_sacs,poids_sac,kg_pertes,formule_nom,espece,date')
      .eq('admin_id',GP_ADMIN_ID).gte('date',mDebut).lte('date',mFin),'Lots');
    L=data||[];
  }

  const el=document.getElementById('prod-bilan-mois');
  if(!el)return;
  if(!L.length){el.innerHTML='<div style="color:var(--textm);font-size:12px">Aucune production ce mois.</div>';return;}

  // Totaux globaux
  const totalKgNets=L.reduce((s,l)=>{
    const nets=Number(l.nb_sacs||0)*Number(l.poids_sac||25);
    return s+(nets>0?nets:Number(l.qte_produite||0));
  },0);
  const totalKgBruts=L.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const totalSacs=L.reduce((s,l)=>s+Number(l.nb_sacs||0),0);
  const totalPertes=L.reduce((s,l)=>s+Number(l.kg_pertes||0),0);
  const pctPertes=totalKgBruts>0?((totalPertes/totalKgBruts)*100).toFixed(2):0;

  // Regrouper par espèce
  const parEspece={};
  L.forEach(l=>{
    const esp=l.espece||'autre';
    if(!parEspece[esp])parEspece[esp]={kg:0,sacs:0,lots:0};
    const kg=Number(l.nb_sacs||0)*Number(l.poids_sac||25)||Number(l.qte_produite||0);
    parEspece[esp].kg+=kg;
    parEspece[esp].sacs+=Number(l.nb_sacs||0);
    parEspece[esp].lots++;
  });

  // Regrouper par formule
  const parFormule={};
  L.forEach(l=>{
    const f=l.formule_nom||'—';
    if(!parFormule[f])parFormule[f]={kg:0,sacs:0,lots:0,espece:l.espece};
    const kg=Number(l.nb_sacs||0)*Number(l.poids_sac||25)||Number(l.qte_produite||0);
    parFormule[f].kg+=kg;
    parFormule[f].sacs+=Number(l.nb_sacs||0);
    parFormule[f].lots++;
  });

  const especeIcon={pondeuse:'🐔',chair:'🐔',lapin:'🐰',porc:'🐷',canard:'🦆',tilapia:'🐟',goliath:'🐔',autre:'🌾'};
  const especeLabel={pondeuse:'Volaille Ponte',chair:'Volaille Chair',lapin:'Lapin',porc:'Porc',canard:'Canard Musqué',tilapia:'Tilapia',goliath:'Goliath',autre:'Autre'};

  // Trier espèces par kg décroissant
  const especesSorted=Object.entries(parEspece).sort((a,b)=>b[1].kg-a[1].kg);
  // Trier formules par kg décroissant
  const formulesSorted=Object.entries(parFormule).sort((a,b)=>b[1].kg-a[1].kg);

  el.innerHTML=`
    <!-- KPIs globaux -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">
      <div style="background:rgba(22,163,74,.08);border:1px solid rgba(22,163,74,.2);border-radius:8px;padding:10px;text-align:center">
        <div style="font-family:'Crimson Pro',serif;font-size:24px;font-weight:700;color:var(--g6)">${fmt(Math.round(totalKgNets/1000*10)/10)} t</div>
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase">Production nette</div>
        <div style="font-size:10px;color:var(--textm)">${fmt(totalKgNets)} kg</div>
      </div>
      <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.2);border-radius:8px;padding:10px;text-align:center">
        <div style="font-family:'Crimson Pro',serif;font-size:24px;font-weight:700;color:var(--gold)">${fmt(totalSacs)}</div>
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase">Sacs emballés</div>
        <div style="font-size:10px;color:var(--textm)">${L.length} lots produits</div>
      </div>
      <div style="background:rgba(239,68,68,.06);border:1px solid rgba(239,68,68,.15);border-radius:8px;padding:8px;text-align:center">
        <div style="font-size:14px;font-weight:700;color:${pctPertes>5?'var(--red)':pctPertes>2?'var(--gold)':'var(--green)'}">${fmt(totalPertes)} kg</div>
        <div style="font-size:10px;color:var(--textm)">Pertes (${pctPertes}%)</div>
      </div>
      <div style="background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:8px;text-align:center">
        <div style="font-size:14px;font-weight:700">${fmt(totalKgBruts)} kg</div>
        <div style="font-size:10px;color:var(--textm)">Bruts produits</div>
      </div>
    </div>

    <!-- Par espèce -->
    <div style="font-size:10px;font-weight:700;color:var(--g6);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">Par espèce</div>
    ${especesSorted.map(([esp,val])=>{
      const pct=totalKgNets>0?Math.round(val.kg/totalKgNets*100):0;
      return`<div style="margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px">
          <span style="font-weight:600">${especeIcon[esp]||'🌾'} ${especeLabel[esp]||esp}</span>
          <span style="font-family:'DM Mono',monospace;color:var(--gold)">${fmt(Math.round(val.kg/1000*10)/10)} t <span style="color:var(--textm);font-size:10px">(${pct}%)</span></span>
        </div>
        <div style="background:var(--card2);border-radius:20px;height:5px;overflow:hidden">
          <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,var(--g4),var(--g6));border-radius:20px"></div>
        </div>
        <div style="font-size:10px;color:var(--textm);margin-top:1px">${val.sacs} sacs · ${val.lots} lot${val.lots>1?'s':''}</div>
      </div>`;
    }).join('')}

    <!-- Par formule -->
    <div style="font-size:10px;font-weight:700;color:var(--g6);text-transform:uppercase;letter-spacing:1px;margin:12px 0 8px">Par formule</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr>
        <th style="text-align:left;color:var(--textm);font-weight:600;padding:4px 0;border-bottom:1px solid var(--border)">Formule</th>
        <th style="text-align:right;color:var(--textm);font-weight:600;padding:4px 0;border-bottom:1px solid var(--border)">Sacs</th>
        <th style="text-align:right;color:var(--textm);font-weight:600;padding:4px 0;border-bottom:1px solid var(--border)">Kg nets</th>
      </tr></thead>
      <tbody>
        ${formulesSorted.map(([f,val])=>`<tr>
          <td style="padding:5px 0;border-bottom:1px solid var(--card2)">${especeIcon[val.espece]||'🌾'} <span style="font-weight:600">${f}</span></td>
          <td style="text-align:right;padding:5px 0;border-bottom:1px solid var(--card2);font-family:'DM Mono',monospace">${val.sacs}</td>
          <td style="text-align:right;padding:5px 0;border-bottom:1px solid var(--card2);color:var(--g6);font-family:'DM Mono',monospace">${fmt(val.kg)} kg</td>
        </tr>`).join('')}
        <tr style="font-weight:700">
          <td style="padding:6px 0;border-top:1px solid rgba(22,163,74,.3)">TOTAL</td>
          <td style="text-align:right;padding:6px 0;border-top:1px solid rgba(22,163,74,.3);color:var(--gold)">${fmt(totalSacs)}</td>
          <td style="text-align:right;padding:6px 0;border-top:1px solid rgba(22,163,74,.3);color:var(--g6)">${fmt(totalKgNets)} kg</td>
        </tr>
      </tbody>
    </table>`;
}

// ── GESTION ALERTES FEUILLES ─────────────────────
async function marquerVue(fabId){
  // Marquer la feuille comme "vue" en la passant à un statut neutre
  await SB.from('gp_fabrication_checks').update({statut:'incomplet_vu'}).eq('id',fabId);
  notify('Alerte masquée ✓','gold');
  verifierFeuillesIncompletes();
}

async function marquerToutesVues(){
  if(!GP_ADMIN_ID)return;
  await SB.from('gp_fabrication_checks')
    .update({statut:'incomplet_vu'})
    .eq('admin_id',GP_ADMIN_ID)
    .eq('statut','incomplet');
  notify('Toutes les alertes masquées ✓','gold');
  verifierFeuillesIncompletes();
}

// ── RATTRAPAGE STOCK production (consommation MP non appliquée) — idempotent (lot_id) ──
let _syncStockProdEnCours=false;
async function synchroniserStockProduction(){
  if(_syncStockProdEnCours) return;
  if(typeof navigator!=='undefined' && navigator.onLine===false) return;
  if(typeof GP_ADMIN_ID==='undefined' || !GP_ADMIN_ID) return;
  _syncStockProdEnCours=true;
  try{
    const{data:lots}=await SB.from('gp_lots').select('id,date,ref,mp_details')
      .eq('admin_id',GP_ADMIN_ID).eq('mp_consommee',false).limit(100);
    if(!lots || !lots.length) return;
    let n=0;
    for(const lot of lots){
      const{data:claim}=await SB.from('gp_lots').update({mp_consommee:true}).eq('id',lot.id).eq('mp_consommee',false).select('id');
      if(!claim || !claim.length) continue;
      try{
        const{data:deja}=await SB.from('gp_stock_mp').select('id').eq('lot_id',lot.id).limit(1);
        if(!(deja && deja.length) && Array.isArray(lot.mp_details) && lot.mp_details.length){
          const rows=lot.mp_details.filter(d=>d.ingredient_id).map(d=>({
            admin_id:GP_ADMIN_ID, saisi_par:GP_USER?.id, type:'sortie_production', date:lot.date,
            ingredient_id:d.ingredient_id, ingredient_nom:d.ingredient_nom, quantite:d.quantite,
            prix_unit:d.prix_unit, lot_id:lot.id, ref:'Production '+(lot.ref||'')
          }));
          if(rows.length){ const{error}=await SB.from('gp_stock_mp').insert(rows); if(error) throw error; }
        }
        n++;
      }catch(e){ try{ await SB.from('gp_lots').update({mp_consommee:false}).eq('id',lot.id); }catch(_){} }
    }
    if(n>0 && typeof notify==='function') notify(`🔄 ${n} production(s) synchronisée(s) — MP déduite`,'gold');
    if(n>0 && typeof renderStockNiveaux==='function'){ try{ renderStockNiveaux(); }catch(_){} }
  }catch(e){}
  finally{ _syncStockProdEnCours=false; }
}
