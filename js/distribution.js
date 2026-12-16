// ══════════════════════════════════════════════════
// PROVENDA — MODULE DISTRIBUTION PDV
// ══════════════════════════════════════════════════

let GP_PDV_LIST = [];

async function renderDistribution(){
  // Charger les PDV
  const{data:pdvs}=await SB.from('gp_points_vente').select('*')
    .eq('admin_id',GP_ADMIN_ID).order('nom');
  GP_PDV_LIST=pdvs||[];

  // Remplir selects PDV
  const pdvOptions='<option value="">— Sélectionner —</option>'+
    GP_PDV_LIST.map(p=>`<option value="${p.id}">${p.nom} (${p.type_pdv||'secondaire'})</option>`).join('');
  // Source = PDV du membre connecté (automatique)
  const srcLabel=document.getElementById('dist_source_label');
  const srcInput=document.getElementById('dist_source');
  const srcPDV=GP_POINT_VENTE||'Production';
  if(srcLabel)srcLabel.textContent=srcPDV;
  if(srcInput)srcInput.value=srcPDV;

  // Destination : tous les PDV sauf la source
  const destEl=document.getElementById('dist_dest');
  if(destEl)destEl.innerHTML=pdvOptions;

  // Remplir select formule (depuis FORMULES_SADARI + GP_INGREDIENTS)
  const distFormule=document.getElementById('dist_formule');
  if(distFormule){
    if(!GP_INGREDIENTS.length)await loadIngredients();
    const allF=getAllFormules();
    const groups={};
    allF.forEach(f=>{if(!groups[f.espece])groups[f.espece]=[];groups[f.espece].push(f);});
    let html='<option value="">— Sélectionner un produit —</option>';
    Object.entries(groups).forEach(([esp,fs])=>{
      html+=`<optgroup label="${ESPECE_ICON[esp]||''} ${esp.charAt(0).toUpperCase()+esp.slice(1)}">`;
      fs.forEach(f=>{html+=`<option value="${f.nom}">${f.nom}</option>`;});
      html+='</optgroup>';
    });
    distFormule.innerHTML=html;
  }

  // Charger livraisons
  const{data:livs}=await SB.from('gp_livraisons_pdv').select('*')
    .eq('admin_id',GP_ADMIN_ID)
    .order('created_at',{ascending:false}).limit(50);
  let L=livs||[];

  // CLOISONNEMENT PDV : un membre non-admin ne voit que les livraisons qui
  // concernent SON point de vente (entrantes ou sortantes). L'admin voit tout.
  // GP_POINT_VENTE null = secrétaire central → rattaché à "Production".
  const monPDV = GP_POINT_VENTE || 'Production';
  if(GP_ROLE!=='admin'){
    L = L.filter(l => l.pdv_dest_nom===monPDV || l.pdv_source_nom===monPDV);
  }

  // KPIs
  const totalEnvoye=L.reduce((s,l)=>s+Number(l.montant_total||0),0);
  // Un PDV PRINCIPAL est un prolongement de la Production : la livraison est un
  // transfert interne (pas de dette). Seuls les PDV secondaires (revendeurs) doivent.
  // Dette RÉELLE : toutes les livraisons, pas seulement les 50 affichées.
  const dettes=await _distDettesParClient(monPDV);
  const totalDu=dettes?dettes.reduce((s,d)=>s+d.reste,0)
    :L.reduce((s,l)=> s + (_livInterne(l)?0:(Number(l.montant_total||0)-Number(l.montant_paye||0))),0);
  const enAttente=L.filter(l=>l.statut==='envoye').length;

  document.getElementById('dist-kpis').innerHTML=`
    <div class="econo-box"><div class="econo-val">${L.length}</div><div class="econo-lbl">Livraisons</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(totalEnvoye)}</div><div class="econo-lbl">Total livré (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--red)">${fmt(totalDu)}</div><div class="econo-lbl">Total dû (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:${enAttente>0?'var(--gold)':'var(--green)'}">${enAttente}</div><div class="econo-lbl">En attente confirmation</div></div>
    ${_distDettesHtml(dettes)}`;

  // Liste
  document.getElementById('dist-liste').innerHTML=L.length?`
    <div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
      <thead><tr>
        <th>Date</th><th>De → Vers</th><th>Produit</th>
        <th class="num">Qté envoyée</th><th class="num">Qté confirmée</th>
        <th class="num">Montant</th><th class="num">Payé</th>
        <th>Statut</th><th>Actions</th>
      </tr></thead>
      <tbody>
      ${L.map(l=>{
        const interne=_livInterne(l);
        const reste=Number(l.montant_total||0)-Number(l.montant_paye||0);
        return `<tr>
          <td style="font-size:10px">${l.date_livraison}</td>
          <td style="font-size:11px"><strong>${l.pdv_source_nom||'—'}</strong><br>→ ${l.pdv_dest_nom||'—'}</td>
          <td style="font-weight:600">${l.formule_nom}</td>
          <td class="num">${l.qte_envoyee}</td>
          <td class="num" style="color:${l.qte_confirmee<l.qte_envoyee?'var(--red)':'var(--green)'}">${l.qte_confirmee||'—'}</td>
          <td class="num">${fmt(l.montant_total)} F</td>
          <td class="num" style="color:${interne?'var(--textm)':(reste>0?'var(--red)':'var(--green)')}">${interne?'📦 interne':(reste>0?fmt(l.montant_paye)+' F':'✓')}</td>
          <td>${statutLivBadge(l.statut, interne?'na':l.statut_paiement)}</td>
          <td><div style="display:flex;gap:3px">${actionsLivraison(l)}</div></td>
        </tr>`;
      }).join('')}
      </tbody>
    </table>`:'<div style="color:var(--textm);font-size:12px">Aucune livraison enregistrée.</div>';

  // Selects de la saisie manuelle (départ / inventaire)
  if(typeof remplirSelectsStockManuel==='function') remplirSelectsStockManuel();

  // Stock produits finis par PDV
  await renderStockPDV();
}

// Livraison "interne" = destination est un PDV PRINCIPAL (prolongement de Production) → pas de dette.
// Ce que doit chaque client revendeur (VPS, Couvoir pro…) : livraisons
// non internes, non annulées, sur TOUTE la période. null = lecture impossible.
async function _distDettesParClient(monPDV){
  const tout=[]; 
  for(let de=0;;de+=1000){
    const{data,error}=await SB.from('gp_livraisons_pdv')
      .select('pdv_dest_id,pdv_dest_nom,pdv_source_nom,montant_total,montant_paye,statut,date_livraison,created_at')
      .eq('admin_id',GP_ADMIN_ID).order('created_at',{ascending:true}).range(de,de+999);
    if(error){ console.warn('Dettes PDV :',error.message); return null; }
    tout.push(...(data||[])); if(!data||data.length<1000) break;
  }
  const par={};
  tout.forEach(l=>{
    if(_livInterne(l) || l.statut==='annule') return;
    if(GP_ROLE!=='admin' && l.pdv_dest_nom!==monPDV && l.pdv_source_nom!==monPDV) return;
    const reste=Number(l.montant_total||0)-Number(l.montant_paye||0);
    if(reste<=0) return;
    const k=l.pdv_dest_nom||'?'; const d=par[k]||(par[k]={nom:k,reste:0,n:0,depuis:null});
    d.reste+=reste; d.n++; const dt=(l.date_livraison||l.created_at||'').slice(0,10);
    if(dt && (!d.depuis||dt<d.depuis)) d.depuis=dt;
  });
  return Object.values(par).sort((a,b)=>b.reste-a.reste);
}
function _distDettesHtml(dettes){
  if(dettes===null) return `<div style="grid-column:1/-1;font-size:12px;color:var(--red)">⚠ Impossible de lire toutes les livraisons : le total dû ci-dessus ne compte que les 50 dernières.</div>`;
  if(!dettes.length) return '';
  const j=d=>d?d.split('-').reverse().slice(0,2).join('/'):'';
  return `<div class="card" style="grid-column:1/-1;padding:10px 14px">
    <div style="font-weight:700;margin-bottom:6px">💰 Ce que doit chaque client</div>
    ${dettes.map(d=>`<div style="display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-top:1px solid var(--border,#e5e7eb)">
      <span>${String(d.nom).replace(/[<>&"]/g,"")} <span style="color:var(--textm);font-size:11px">· ${d.n} livraison${d.n>1?'s':''} non payée${d.n>1?'s':''} depuis le ${j(d.depuis)}</span></span>
      <strong style="color:var(--red)">${fmt(Math.round(d.reste))} F</strong></div>`).join('')}
  </div>`;
}

// Encart « points de vente qui doivent » pour les pages Clients et Impayés :
// leurs dettes sont des LIVRAISONS, qu'on paie dans Distribution PDV — sans cet
// encart la secrétaire de Lomé les cherchait chez les clients (Couvoir pro, 16/12).
async function afficherDettesPdvDans(idBoite){
  const box=document.getElementById(idBoite); if(!box) return;
  try{
    if(!GP_PDV_LIST.length){
      const{data,error}=await SB.from('gp_points_vente').select('*').eq('admin_id',GP_ADMIN_ID);
      if(error) throw error; GP_PDV_LIST=data||[];
    }
    const dettes=await _distDettesParClient(GP_POINT_VENTE||'Production');
    if(dettes===null) throw new Error('lecture des livraisons impossible');
    if(!dettes.length){ box.innerHTML=''; return; }
    const j=d=>d?d.split('-').reverse().slice(0,2).join('/'):'';
    box.innerHTML=`<div class="card" style="margin-bottom:14px;border-left:4px solid var(--red)">
      <div style="font-weight:700;margin-bottom:4px">🚚 Points de vente qui doivent (livraisons)</div>
      <div style="font-size:11px;color:var(--textm);margin-bottom:6px">Ces dettes ne sont pas des ventes clients : leur paiement se note dans <b>Distribution PDV</b>, bouton 💳 Payer sur chaque livraison.</div>
      ${dettes.map(d=>`<div style="display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-top:1px solid var(--border,#e5e7eb)">
        <span>${String(d.nom).replace(/[<>&"]/g,'')} <span style="color:var(--textm);font-size:11px">· ${d.n} livraison${d.n>1?'s':''} depuis le ${j(d.depuis)}</span></span>
        <strong style="color:var(--red)">${fmt(Math.round(d.reste))} F</strong></div>`).join('')}
      <button class="btn btn-g btn-sm" style="margin-top:8px" onclick="showGP('distribution')">💳 Aller payer dans Distribution PDV</button>
    </div>`;
  }catch(e){
    box.innerHTML=`<div style="font-size:12px;color:var(--red);margin-bottom:10px">⚠ Dettes des points de vente illisibles : ${String(e?.message||e).replace(/[<>&"]/g,'')}</div>`;
  }
}

function _livInterne(l){
  if(!l) return false;
  const list = (typeof GP_PDV_LIST!=='undefined') ? GP_PDV_LIST : [];
  const p = list.find(x=> (l.pdv_dest_id && x.id===l.pdv_dest_id) || x.nom===l.pdv_dest_nom);
  return p?.type_pdv==='principal';
}

// « N'utilise pas l'appli » : ce point (couvoir, élevage) ne confirmera jamais.
// Livré = reçu : la somme est due tout de suite, et l'aliment n'entre dans aucun
// stock, puisque personne là-bas ne l'en ferait sortir.
function _pdvAuto(nom){
  const list = (typeof GP_PDV_LIST!=='undefined') ? GP_PDV_LIST : [];
  return !!list.find(p=>p.nom===nom && p.reception_auto);
}

// ══════════════════════════════════════════════════════════════════
// TRAÇABILITÉ STOCK (déterministe) — reconstruit la chaîne d'un stock PF
// depuis les vraies tables : reçu (livraisons confirmées) + produit (lots) −
// vendu (ventes) − redistribué (livraisons sortantes) ± écart (inventaire).
// Utilisé par le modal 🔎 (A) ET injecté dans le contexte IA (B).
// ══════════════════════════════════════════════════════════════════
// UN NOM D’ALIMENT SE COMPARE TOUJOURS DE LA MÊME FAÇON.
// « Lapin repro A » et « LAPIN Repro A » sont le même sac. La vente le savait
// déjà ; la production, les livraisons et la traçabilité ne le savaient pas, et
// tenaient deux comptes pour un seul produit.
function _normFormule(s){
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

// L’OBTENU réel d’un lot : les sacs de chaque format, plus le vrac.
// Ce n’est PAS la quantité lancée : ce qui s’est perdu au mélange n’est jamais
// entré en magasin. Un lot dont les sacs ne sont pas encore saisis compte 0 —
// c’est la vérité : il n’a rien mis en stock.
function _lotObtenuKg(l){
  let det = l && l.sacs_detail;
  if(typeof det === 'string'){ try{ det = JSON.parse(det); }catch(_){ det = null; } }
  let kg = 0;
  if(det && typeof det === 'object' && Object.keys(det).length){
    Object.keys(det).forEach(p => { kg += Number(det[p] || 0) * Number(p || 0); });
  } else {
    kg = Number(l && l.nb_sacs || 0) * Number(l && l.poids_sac || 25);
  }
  return kg + Number(l && l.kg_vrac || 0);
}

// Dans une liste de lignes de stock, celle qui porte LE MÊME produit — la plus
// garnie d’abord. Tous les chemins qui touchent au stock passent par ici : la
// vente, la production, les livraisons, l’annulation, la corbeille, le cadeau.
function _ligneStock(rows, formuleNom){
  const memes=(rows||[]).filter(r=>_normFormule(r.formule_nom)===_normFormule(formuleNom))
    .sort((a,b)=>Number(b.qte_disponible||0)-Number(a.qte_disponible||0));
  return memes.length?memes[0]:null;
}

async function calcTracabiliteStockAll(){
  const A=q=>q.eq('admin_id',GP_ADMIN_ID);
  // Tout l'historique, page par page : au-delà de 1000 lignes la base tronque
  // sans le dire, et chaque vente manquante devenait un faux écart de stock.
  const [liv, vts, vlg, stk, lots] = await Promise.all([
    _impToutesPages(()=>A(SB.from('gp_livraisons_pdv').select('pdv_source_nom,pdv_dest_nom,formule_nom,qte_envoyee,qte_confirmee,poids_sac,statut'))),
    _impToutesPages(()=>A(SB.from('gp_ventes').select('id,point_vente,formule_nom,qte_vendue')).is('deleted_at',null)),
    _impToutesPages(()=>A(SB.from('gp_ventes_lignes').select('vente_id,formule_nom,quantite,type_produit'))),
    _impToutesPages(()=>A(SB.from('gp_stock_produits_pdv').select('pdv_nom,formule_nom,qte_disponible'))),
    _impToutesPages(()=>A(SB.from('gp_lots').select('formule_nom,qte_produite,nb_sacs,poids_sac,sacs_detail,kg_vrac,kg_pertes,pdv_production')))
  ]);
  const map={};
  // La clé ignore la casse : deux orthographes du même aliment ne doivent pas
  // donner deux lignes de traçabilité dont aucune ne tombe juste.
  const get=(p,f)=>{ const k=(p||'Production')+'||'+_normFormule(f); if(!map[k]) map[k]={pdv:p||'Production',produit:f,recu:0,produit_kg:0,vendu:0,redistribue:0,stock:0,perte_kg:0}; return map[k]; };
  // Reçu (dest) / redistribué (source) — livraisons confirmées, converties en kg
  liv.forEach(l=>{
    if(!l.formule_nom) return;
    const kg=Number(l.qte_confirmee||l.qte_envoyee||0)*Number(l.poids_sac||1);
    if(l.pdv_dest_nom)   get(l.pdv_dest_nom,l.formule_nom).recu += kg;
    if(l.pdv_source_nom) get(l.pdv_source_nom,l.formule_nom).redistribue += kg;
  });
  // Vendu (ventes) — déjà en kg
  // Ligne par ligne : une vente de plusieurs aliments porte « A, B » comme nom,
  // ses kilos allaient à un produit qui n'existe pas. Le nom de la vente ne sert
  // plus que pour les anciennes ventes sans lignes.
  const parVente={};
  vlg.forEach(l=>{ (parVente[l.vente_id]=parVente[l.vente_id]||[]).push(l); });
  vts.forEach(v=>{
    const pv=v.point_vente||'Production';
    const lg=parVente[v.id];
    // MP, véto, ferme et prestations ne sortent pas du stock d'aliments.
    if(lg) lg.forEach(l=>{ if(l.formule_nom && (!l.type_produit||l.type_produit==='formule')) get(pv,l.formule_nom).vendu += Number(l.quantite||0); });
    else if(v.formule_nom) get(pv,v.formule_nom).vendu += Number(v.qte_vendue||0);
  });
  // Produit (lots) → entrées du PDV QUI A PRODUIT (pas de la « Production »
  // littérale : le stock, lui, est crédité à lot.pdv_production).
  // Et on compte l’OBTENU, pas le lancé : sinon l’écran annonce un écart égal au
  // cumul des pertes de fabrication, et on cherche un voleur qui n’existe pas.
  lots.forEach(l=>{
    if(!l.formule_nom) return;
    const g = get(l.pdv_production||'Production', l.formule_nom);
    g.produit_kg += _lotObtenuKg(l);
    g.perte_kg   += Number(l.kg_pertes||0);
  });
  // Stock actuel
  stk.forEach(s=>{ if(s.formule_nom) get(s.pdv_nom,s.formule_nom).stock = Number(s.qte_disponible||0); });
  return Object.values(map).filter(o=>!_pdvAuto(o.pdv)).map(o=>{
    const entrees=o.recu+o.produit_kg;
    const theorique=entrees - o.vendu - o.redistribue;
    return {...o, entrees, theorique, ecart: Math.round((o.stock - theorique)*10)/10};
  });
}

// Modal 🔎 : traçabilité d'un (PDV, produit)
async function ouvrirTracabilite(pdvNom, formuleNom){
  // Traçabilité = vue réseau (croise tous les PDV) → réservée au siège / principal / admin.
  if(typeof estCloisonnePDV==='function' && estCloisonnePDV()){ if(typeof notify==='function') notify('Traçabilité réseau réservée au siège','r'); return; }
  let host=document.getElementById('modal-tracabilite');
  if(!host){ host=document.createElement('div'); host.id='modal-tracabilite'; document.body.appendChild(host); }
  host.style.cssText='position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:16px';
  host.innerHTML=`<div style="background:var(--card2);border:1px solid var(--border);border-radius:14px;padding:20px;max-width:460px;width:100%"><div style="color:var(--textm)">⏳ Calcul de la traçabilité…</div></div>`;
  let row;
  try{
    const all=await calcTracabiliteStockAll();
    row=all.find(r=>r.pdv===pdvNom && _normFormule(r.produit)===_normFormule(formuleNom)) || {pdv:pdvNom,produit:formuleNom,recu:0,produit_kg:0,vendu:0,redistribue:0,stock:0,entrees:0,theorique:0,ecart:0};
  }catch(e){ row={pdv:pdvNom,produit:formuleNom,_err:e.message}; }
  const L=(lbl,val,color)=>`<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border);font-size:13px"><span>${lbl}</span><span style="font-weight:700;${color?'color:'+color:''}">${val}</span></div>`;
  host.innerHTML=`<div style="background:var(--card2);border:1px solid var(--border);border-radius:14px;padding:20px;max-width:460px;width:100%;max-height:88vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
      <div style="font-weight:700;font-size:15px">🔎 Traçabilité stock</div>
      <button onclick="document.getElementById('modal-tracabilite').remove()" style="background:none;border:none;color:var(--textm);font-size:20px;cursor:pointer">✕</button>
    </div>
    <div style="font-size:12px;color:var(--textm);margin-bottom:12px">${formuleNom} · ${pdvNom}</div>
    ${row._err?`<div style="color:var(--red);font-size:12px">Erreur : ${row._err}</div>`:`
      ${row.produit_kg>0?L('🏭 Produit (lots, obtenu réel)','+'+fmtKg(row.produit_kg)+' kg','var(--green)'):''}
      ${row.perte_kg>0?L('🔥 Perte fabrication (jamais entrée en stock)',fmtKg(row.perte_kg)+' kg','var(--textm)'):''}
      ${L('📥 Reçu (livraisons)','+'+fmtKg(row.recu)+' kg','var(--green)')}
      ${L('🛒 Vendu (ventes)','−'+fmtKg(row.vendu)+' kg','var(--red)')}
      ${row.redistribue>0?L('🚚 Redistribué (vers d\'autres PDV)','−'+fmtKg(row.redistribue)+' kg','var(--red)'):''}
      <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:2px solid var(--border);font-size:13px"><span>= Théorique</span><span style="font-weight:700">${fmtKg(row.theorique)} kg</span></div>
      ${L('📦 Stock réel affiché',fmtKg(row.stock)+' kg','var(--gold)')}
      ${Math.abs(row.ecart)>0.1?`<div style="margin-top:10px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.35);border-radius:8px;padding:8px 10px;font-size:11px">⚠ Écart de <b>${fmtKg(row.ecart)} kg</b> entre le théorique et le stock affiché — probablement un <b>ajustement d'inventaire / saisie manuelle</b>.</div>`:`<div style="margin-top:10px;color:var(--g6);font-size:11px">✅ Le stock affiché correspond exactement au calcul (reçu/produit − vendu − redistribué).</div>`}
    `}
  </div>`;
}

function statutLivBadge(statut,statutPaiement){
  const labels={envoye:'📤 Envoyé',confirme:'✅ Confirmé',litige:'⚠ Litige',solde:'✅ Soldé',annule:'❌ Annulé'};
  const colors={envoye:'bdg-gold',confirme:'bdg-g',litige:'bdg-r',solde:'bdg-g',annule:'bdg-r'};
  const pmt = statutPaiement==='na'
    ? `<span class="badge bdg-b" style="font-size:9px;display:block;margin-top:2px">📦 transfert interne</span>`
    : (statutPaiement!=='paye'
        ? `<span class="badge ${statutPaiement==='partiel'?'bdg-gold':'bdg-r'}" style="font-size:9px;display:block;margin-top:2px">${statutPaiement}</span>`
        : '');
  return `<div>
    <span class="badge ${colors[statut]}" style="font-size:9px">${labels[statut]||statut}</span>
    ${pmt}
  </div>`;
}

function actionsLivraison(l){
  let btns='';
  // Seul le PDV DESTINATAIRE confirme sa propre réception (l'admin peut confirmer partout).
  const monPDV = GP_POINT_VENTE || 'Production';
  const peutConfirmer = GP_ROLE==='admin' || l.pdv_dest_nom===monPDV;
  if(l.statut==='envoye' && peutConfirmer){
    btns+=`<button class="btn btn-g btn-sm" onclick="ouvrirConfirmationReception('${l.id}')">📦 Confirmer</button>`;
  }
  if(l.statut==='confirme'&&l.statut_paiement!=='paye'&&l.type_relation==='vente_gros'&&!_livInterne(l)){
    btns+=`<button class="btn btn-out btn-sm" onclick="ouvrirPaiementLivraison('${l.id}','${l.pdv_dest_nom}',${Number(l.montant_total)-Number(l.montant_paye)})">💳 Payer</button>`;
  }
  if(GP_ROLE==='admin'){
    btns+=`<button class="btn btn-red btn-sm" onclick="supprimerLivraison('${l.id}')" title="Supprimer — rend le stock source, retire le stock reçu, annule les paiements" style="padding:2px 6px">🗑</button>`;
  }
  btns+=`<button class="btn btn-out btn-sm" onclick="voirDetailLivraison('${l.id}')">👁</button>`;
  return btns;
}

// Supprime une livraison (admin) en ANNULANT tous ses effets :
//  1) recrédite le stock de la SOURCE (formule) ou supprime la sortie MP
//  2) retire du stock de la DEST ce qui avait été confirmé
//  3) supprime les paiements liés + leurs entrées de caisse
async function supprimerLivraison(id){
  if(GP_ROLE!=='admin'){ notify('Suppression réservée à l\'administrateur','r'); return; }
  const{data:l}=await SB.from('gp_livraisons_pdv').select('*').eq('id',id).maybeSingle();
  if(!l){ notify('Livraison introuvable','r'); return; }
  const{data:pmts}=await SB.from('gp_paiements_livraison_pdv').select('*').eq('livraison_id',id);
  const P=pmts||[];
  const poids=Number(l.poids_sac||25);
  let msg=`Supprimer la livraison ${l.ref||''} (${l.formule_nom} → ${l.pdv_dest_nom}) ?\n\n`;
  msg+=`• Stock rendu à ${l.pdv_source_nom}.\n`;
  if(Number(l.qte_confirmee||0)>0 && !_pdvAuto(l.pdv_dest_nom)) msg+=`• Stock reçu chez ${l.pdv_dest_nom} retiré.\n`;
  if(P.length) msg+=`• ${P.length} paiement(s) = ${fmt(P.reduce((s,p)=>s+Number(p.montant||0),0))} F supprimés + retirés de la caisse.\n`;
  msg+=`\nAction irréversible.`;
  if(!confirm(msg)) return;

  // 1) Stock SOURCE
  if(l.type_produit==='formule'){
    await ajusterStockPDV(l.pdv_source_nom, l.formule_nom, +Number(l.qte_envoyee||0)*poids);
    // 2) Stock DEST (ce qui avait été confirmé)
    if(Number(l.qte_confirmee||0)>0 && !_pdvAuto(l.pdv_dest_nom)){
      await ajusterStockPDV(l.pdv_dest_nom, l.formule_nom, -Number(l.qte_confirmee||0)*poids);
    }
  } else if(l.type_produit==='mp'){
    try{ await SB.from('gp_stock_mp').delete()
      .eq('admin_id',GP_ADMIN_ID).eq('ref','Livraison '+String(l.id).slice(0,8)+' → '+l.pdv_dest_nom); }catch(e){}
  }

  // 3) Paiements + entrées caisse
  for(const p of P){
    try{
      const base=()=>SB.from('gp_mouvements_caisse').select('id').eq('admin_id',GP_ADMIN_ID).eq('type','entree').eq('categorie','vente_gros');
      const desc=`Règlement livraison → ${l.pdv_dest_nom||''} · ${p.mode}`;
      let{data:mv}=await base().eq('description',desc+_plMarque(p.id)).limit(1);
      // Anciens paiements, sans marque : même montant ET même jour. Un paiement
      // « déjà dans la caisse » n'a pas de mouvement : on n'en efface pas un autre.
      if(!mv||!mv.length) ({data:mv}=await base().eq('description',desc).eq('montant',p.montant).eq('date_mouvement',p.date_paiement).limit(1));
      if(mv&&mv.length) await SB.from('gp_mouvements_caisse').delete().eq('id',mv[0].id);
    }catch(e){ notify('Entrée de caisse non retirée : '+(e?.message||e),'r'); }
  }
  if(P.length){ try{ await SB.from('gp_paiements_livraison_pdv').delete().eq('livraison_id',id); }catch(e){} }

  // 4) La livraison elle-même
  await SB.from('gp_livraisons_pdv').delete().eq('id',id).eq('admin_id',GP_ADMIN_ID);
  notify('Livraison supprimée — stock et caisse ajustés ✓','r');
  await renderDistribution();
}

// ── BASCULE TYPE PRODUIT POUR DISTRIBUTION ───────
function basculerTypeProduitDist(type){
  document.getElementById('dist_type_produit').value = type;
  const btnF = document.getElementById('dist_type_formule_btn');
  const btnM = document.getElementById('dist_type_mp_btn');
  const wrapF = document.getElementById('dist-formule-wrap');
  const wrapM = document.getElementById('dist-mp-wrap');
  const actif = 'background:rgba(22,163,74,.15);border:1px solid rgba(22,163,74,.4);color:var(--g6)';
  const inactif = 'background:var(--card2);border:1px solid var(--border);color:var(--textm)';
  const qteLabel = document.getElementById('dist-qte-label');
  const prixLabel = document.getElementById('dist-prix-label');
  if(type === 'mp'){
    btnF.style.cssText = btnF.style.cssText.replace(actif,'') + ';' + inactif;
    btnM.style.cssText = btnM.style.cssText.replace(inactif,'') + ';' + actif;
    wrapF.style.display = 'none';
    wrapM.style.display = 'block';
    if(qteLabel) qteLabel.textContent = 'Quantité (kg)';
    if(prixLabel) prixLabel.textContent = 'Prix gros/kg (F)';
    populateSelectMPDist();
  } else {
    btnF.style.cssText = btnF.style.cssText.replace(inactif,'') + ';' + actif;
    btnM.style.cssText = btnM.style.cssText.replace(actif,'') + ';' + inactif;
    wrapF.style.display = 'block';
    wrapM.style.display = 'none';
    if(qteLabel) qteLabel.textContent = 'Quantité (sacs)';
    if(prixLabel) prixLabel.textContent = 'Prix gros/sac (F)';
  }
  ['dist_qte','dist_prix'].forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
}

async function populateSelectMPDist(){
  const sel = document.getElementById('dist_mp');
  if(!sel) return;
  // Fetch direct pour garantir la fraîcheur
  const{data:ingrFresh, error:errI} = await SB.from('gp_ingredients').select('*')
    .eq('admin_id', GP_ADMIN_ID).order('nom');
  if(errI){
    sel.innerHTML = `<option value="">⚠ Erreur : ${errI.message}</option>`;
    return;
  }
  if(ingrFresh && ingrFresh.length) GP_INGREDIENTS = ingrFresh;

  const S = await _fetchAllStockMp();
  window._stockNiveaux = S || [];
  const niveaux = (typeof calcNiveaux === 'function')
    ? calcNiveaux(window._stockNiveaux) : {};

  const list = ingrFresh || [];
  if(!list.length){
    sel.innerHTML = '<option value="">— Aucune MP enregistrée —</option>';
    return;
  }

  sel.innerHTML = '<option value="">— Sélectionner une MP —</option>' +
    list.map(i => {
      const stock = niveaux[i.nom] || 0;
      // ⚠️ Échapper le guillemet : un nom de MP peut en contenir (Tourteau de soja 44 ("46 Profat"…)).
      // Sans ça l'attribut est coupé, dataset.nom renvoie un nom tronqué et il part tel quel
      // dans gp_stock_mp.ingredient_nom → mouvement orphelin, stock scindé en deux.
      return `<option value="${i.id}" data-nom="${(i.nom||'').replace(/"/g,'&quot;')}" data-prix="${i.prix_actuel||0}">${i.nom} · ${fmtKg(stock)} kg dispo</option>`;
    }).join('');
  sel.onchange = () => {
    const opt = sel.selectedOptions[0];
    if(!opt || !opt.value){ document.getElementById('dist_mp_id').value=''; return; }
    document.getElementById('dist_mp_id').value = opt.value;
    const prixEl = document.getElementById('dist_prix');
    if(prixEl && !prixEl.value) prixEl.value = opt.dataset.prix || 0;
  };
}

// ── CRÉER UNE LIVRAISON ───────────────────────────
async function saveLivraison(){
  // dist_source contient un NOM (PDV du membre ou "Production"/siège), pas un UUID
  const sourceNom=document.getElementById('dist_source')?.value||GP_POINT_VENTE||'Production';
  const destId=document.getElementById('dist_dest')?.value;
  const typeProduit = document.getElementById('dist_type_produit')?.value || 'formule';
  const qte=+document.getElementById('dist_qte')?.value||0;
  const poidsSac=+document.getElementById('dist_poids')?.value||25;
  const prixGros=+document.getElementById('dist_prix')?.value||0;
  const typeRel=document.getElementById('dist_type')?.value||'vente_gros';
  const err=document.getElementById('dist_err');

  // Récupérer le produit selon le type
  let produitNom, ingredientId = null;
  if(typeProduit === 'mp'){
    ingredientId = document.getElementById('dist_mp_id')?.value;
    if(!ingredientId){ err.textContent='Sélectionnez une matière première.'; return; }
    const opt = document.querySelector(`#dist_mp option[value="${ingredientId}"]`);
    produitNom = opt?.dataset.nom || 'Matière première';
  } else {
    produitNom = document.getElementById('dist_formule')?.value;
    if(!produitNom){ err.textContent='Sélectionnez une formule.'; return; }
  }

  if(!sourceNom||!destId||!qte||!prixGros){
    err.textContent='Tous les champs sont requis.';return;
  }

  // Résoudre la source par son NOM : si c'est un vrai PDV → son UUID ; sinon (Production/siège) → null
  const source=GP_PDV_LIST.find(p=>p.nom===sourceNom);
  const dest=GP_PDV_LIST.find(p=>p.id===destId);
  const sourceUuid=source?.id||null;          // null = Production/siège (pas un PDV)
  const sourceNomFinal=source?.nom||sourceNom; // ex: "Production"

  if(dest && dest.nom===sourceNomFinal){err.textContent='Source et destination doivent être différents.';return;}
  if(sourceUuid && sourceUuid===destId){err.textContent='Source et destination doivent être différents.';return;}

  // ── BLOCAGE : la source doit avoir assez de stock (formules ; MP gérée par gp_stock_mp) ──
  // Stock en KG ; quantité distribuée = qte sacs × poids du sac
  const kgDistribue = qte * poidsSac;
  if(typeProduit==='formule'){
    const{data:srcStock}=await SB.from('gp_stock_produits_pdv').select('qte_disponible')
      .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',sourceNomFinal).eq('formule_nom',produitNom).maybeSingle();
    const dispoKg=Number(srcStock?.qte_disponible||0);
    if(dispoKg < kgDistribue){
      err.textContent=`🚫 Stock insuffisant à ${sourceNomFinal} : ${fmt(dispoKg)} kg dispo pour ${produitNom}, ${fmt(kgDistribue)} kg demandés (${qte} sac(s) × ${poidsSac} kg).`;
      return;
    }
  }

  const refLiv='LIV-'+new Date().getFullYear()+'-'+String(Math.floor(Math.random()*9000)+1000);
  const{data:liv,error}=await SB.from('gp_livraisons_pdv').insert({
    admin_id:GP_ADMIN_ID,
    ref:refLiv,
    pdv_source_id:sourceUuid,pdv_dest_id:destId,
    pdv_source_nom:sourceNomFinal,pdv_dest_nom:dest?.nom,
    type_relation:typeRel,
    formule_nom:produitNom,
    type_produit:typeProduit,
    ingredient_id:ingredientId,
    qte_envoyee:qte,qte_confirmee:dest?.reception_auto?qte:0,
    poids_sac:poidsSac,
    prix_gros_unitaire:prixGros,
    montant_total:qte*prixGros,
    montant_paye:0,
    statut:dest?.reception_auto?'confirme':'envoye',
    statut_paiement:'impaye',
    envoye_par:GP_USER.id,
    date_livraison:today()
  }).select().maybeSingle();

  if(error){err.textContent='Erreur: '+error.message;return;}

  // Déduire le stock de la SOURCE à l'envoi. Si échec → drapeau false → RATTRAPÉ au refresh.
  let _stockOk=true;
  if(typeProduit==='formule'){
    _stockOk = await ajusterStockPDV(sourceNomFinal, produitNom, -kgDistribue);
  } else if(typeProduit === 'mp' && ingredientId){
    const{error:eMp}=await SB.from('gp_stock_mp').insert({
      admin_id:GP_ADMIN_ID, saisi_par:GP_USER?.id, type:'sortie_distribution', date:today(),
      ingredient_id:ingredientId, ingredient_nom:produitNom, quantite:qte, prix_unit:prixGros,
      ref:'Livraison '+(liv?.id||'').slice(0,8)+' → '+dest?.nom
    });
    _stockOk = !eMp;
  }
  if(liv?.id){ try{ await SB.from('gp_livraisons_pdv').update({stock_applique:_stockOk}).eq('id',liv.id); }catch(_){} }

  err.textContent='';
  ['dist_qte','dist_prix'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  notify(`Livraison ${produitNom} → ${dest?.nom} enregistrée ✓`,'gold');

  // 📲 Prévenir le PDV destinataire par WhatsApp (bon de livraison pré-rempli)
  try{
    const telDest = dest?.whatsapp || dest?.telephone || '';
    const interne = dest?.type_pdv==='principal';
    const prov = (typeof GP_CONFIG!=='undefined' && GP_CONFIG?.nom_provenderie) || 'PROVENDA';
    const kg = qte*poidsSac;
    const demande = dest?.reception_auto ? 'Merci de répondre OK à la réception, et de régler. S\'il manque un sac, dites-le aujourd\'hui.' : 'Merci de confirmer la réception et de régler.';
    const msg = interne
      ? `📦 *Transfert interne* — ${refLiv}\nDe : ${sourceNomFinal}\n${produitNom} : ${qte} sac(s) (~${fmtKg(kg)} kg)\n\nMerci de confirmer la réception dans l'app.\n\n_${prov}_`
      : `📦 *Bon de livraison* — ${refLiv}\nDe : ${sourceNomFinal}\n${produitNom} : ${qte} sac(s) (~${fmtKg(kg)} kg)\n💰 Montant à régler : *${fmt(qte*prixGros)} F*\n\n${demande}\n\n_${prov}_`;
    if(telDest && typeof detecterPays==='function'){
      const p = detecterPays(telDest);
      if(p.numero_whatsapp){ window.open('https://wa.me/'+p.numero_whatsapp+'?text='+encodeURIComponent(msg),'_blank'); }
      else notify(`Livraison OK ✓ — n° WhatsApp de ${dest?.nom} invalide`,'gold');
    } else {
      notify(`Livraison OK ✓ — ajoute un n° WhatsApp à ${dest?.nom} (Équipe & PDV) pour l'alerte auto`,'gold');
    }
  }catch(e){}

  await renderDistribution();
}

// ── CONFIRMATION RÉCEPTION ────────────────────────
async function ouvrirConfirmationReception(livId){
  const{data:l}=await SB.from('gp_livraisons_pdv').select('*').eq('id',livId).maybeSingle();
  if(!l)return;
  const modal=document.getElementById('modal-confirm-reception');
  document.getElementById('cr-livraison-id').value=livId;
  document.getElementById('cr-info').innerHTML=`
    <div style="font-size:12px;margin-bottom:10px">
      <strong>${l.formule_nom}</strong> — ${l.qte_envoyee} sacs envoyés<br>
      <span style="color:var(--textm)">De ${l.pdv_source_nom} → ${l.pdv_dest_nom}</span>
    </div>`;
  document.getElementById('cr-qte').value=l.qte_envoyee;
  document.getElementById('cr-note').value='';
  modal.style.display='flex';
}

async function confirmerReceptionLivraison(){
  const livId=document.getElementById('cr-livraison-id')?.value;
  const qteConfirmee=+document.getElementById('cr-qte')?.value||0;
  const note=document.getElementById('cr-note')?.value.trim()||null;

  const{data:l}=await SB.from('gp_livraisons_pdv').select('*').eq('id',livId).maybeSingle();
  if(!l)return;

  // Sécurité : un non-admin ne confirme que les livraisons destinées à SON PDV.
  const monPDV = GP_POINT_VENTE || 'Production';
  if(GP_ROLE!=='admin' && l.pdv_dest_nom!==monPDV){
    notify('Vous ne pouvez confirmer que les livraisons destinées à votre point de vente.','r');
    document.getElementById('modal-confirm-reception').style.display='none';
    return;
  }

  const statut=qteConfirmee<l.qte_envoyee?'litige':'confirme';

  await SB.from('gp_livraisons_pdv').update({
    qte_confirmee:qteConfirmee,
    statut,note,
    confirme_par:GP_USER.id
  }).eq('id',livId);

  // Si MP : pas de stock produits finis à mettre à jour (le stock MP central a déjà été décrémenté à l'envoi)
  if(l.type_produit==='mp'){
    document.getElementById('modal-confirm-reception').style.display='none';
    notify('Réception confirmée ✓','gold');
    await renderDistribution();
    return;
  }

  // Crédite le stock du PDV destination — en KG (qté confirmée en sacs × poids du sac)
  const kgRecu = qteConfirmee * Number(l.poids_sac||25);
  if(!_pdvAuto(l.pdv_dest_nom)) await ajusterStockPDV(l.pdv_dest_nom, l.formule_nom, kgRecu);

  // Si écart → créer dette secrétaire
  if(qteConfirmee<l.qte_envoyee){
    const ecart=l.qte_envoyee-qteConfirmee;
    const montantEcart=ecart*Number(l.prix_gros_unitaire);
    notify(`⚠ Écart de ${ecart} sacs détecté — ${fmt(montantEcart)} F de différence`,'gold');
  } else {
    notify('Réception confirmée ✓','gold');
  }

  document.getElementById('modal-confirm-reception').style.display='none';
  await renderDistribution();
}

// ── PAIEMENT LIVRAISON ────────────────────────────
// L'argent entre dans la caisse où il est VRAIMENT arrivé, au jour où il est
// vraiment arrivé. Avant, il tombait toujours dans le tiroir espèces, à la date
// du jour : un paiement Mobile Money creusait deux écarts à la clôture.
const _PL_TYPE={especes:'physique',mobile_money:'mobile_money',virement:'banque',cheque:'banque'};
let _PL={reste:0,source:'',caisses:[]};
function _plMarque(id){ return ' · PL-'+String(id||'').slice(0,8); }   // relie le mouvement à SON paiement

async function ouvrirPaiementLivraison(livId,destNom,resteAPayer){
  const $=i=>document.getElementById(i);
  $('pl-livraison-id').value=livId;
  $('pl-dest-nom').textContent=destNom;
  $('pl-reste').textContent=fmt(resteAPayer)+' F';
  $('pl-montant').value=''; $('pl-err').textContent='';
  $('pl-mode').value='especes'; $('pl-date').value=today(); $('pl-date').max=today();
  $('pl-deja').checked=false;
  // Réservé à l'admin : marquer payé sans rien mettre en caisse peut cacher un manque.
  $('pl-deja-wrap').style.display=GP_ROLE==='admin'?'flex':'none';
  ['pl-montant','pl-date','pl-caisse'].forEach(i=>$(i).style.borderColor='');
  _PL={reste:Number(resteAPayer)||0,source:'',caisses:[]};
  $('pl-caisse').innerHTML='<option value="">Chargement…</option>';
  $('modal-paiement-livraison').style.display='flex';
  try{
    const[{data:l,error},C]=await Promise.all([
      SB.from('gp_livraisons_pdv').select('pdv_source_nom').eq('id',livId).maybeSingle(), caissesAccessibles()]);
    if(error) throw error;
    if($('pl-livraison-id').value!==livId) return;
    _PL.source=l?.pdv_source_nom||'Production'; _PL.caisses=C;
  }catch(e){ $('pl-err').textContent='Caisses illisibles : '+(e?.message||e); }
  majCaissesPaiementLiv();
}

function majCaissesPaiementLiv(){
  const $=i=>document.getElementById(i), type=_PL_TYPE[$('pl-mode').value]||'physique';
  const C=_PL.caisses.filter(c=>c.type===type);
  const src=['Siège',''].includes(_PL.source)?'Production':_PL.source;
  const propre=C.filter(c=>(c.point_vente||'Production')===src);
  const choix=propre.length===1?propre[0].id:(C.length===1?C[0].id:'');
  $('pl-caisse').innerHTML=(C.length?'<option value="">— Choisir la caisse —</option>':'<option value="">Aucune caisse de ce type pour toi</option>')
    +C.map(c=>`<option value="${c.id}"${c.id===choix?' selected':''}>${iconeCaisse(c.type)} ${_impEsc(c.nom)}</option>`).join('');
  $('pl-caisse').style.borderColor='';
  $('pl-caisse-wrap').style.display=$('pl-deja').checked?'none':'';
}

async function savePaiementLivraison(){
  const $=i=>document.getElementById(i), err=$('pl-err'), btn=$('pl-ok');
  if(btn.disabled) return;
  const livId=$('pl-livraison-id').value, montant=Math.round(Number($('pl-montant').value)||0), mode=$('pl-mode').value||'especes';
  const date=$('pl-date').value, deja=GP_ROLE==='admin'&&$('pl-deja').checked, caisseId=$('pl-caisse').value;
  const manque=[];
  const verif=(id,ok,txt)=>{ $(id).style.borderColor=ok?'':'var(--red)'; if(!ok) manque.push(txt); };
  verif('pl-montant',montant>0,'le montant');
  verif('pl-date',!!date&&date<=today(),date>today()?'une date qui n\'est pas dans le futur':'la date');
  verif('pl-caisse',deja||!!caisseId,'la caisse où l\'argent est entré');
  if(manque.length){ err.textContent='Il manque : '+manque.join(', ')+'.'; return; }
  btn.disabled=true; err.textContent='';
  let pay=null, mvt=null;
  try{
    // On relit la livraison : un autre a pu encaisser entre-temps.
    const{data:l,error:e0}=await SB.from('gp_livraisons_pdv').select('montant_total,montant_paye,pdv_dest_nom').eq('id',livId).maybeSingle();
    if(e0||!l) throw new Error('livraison illisible : '+(e0?.message||'introuvable'));
    const total=Number(l.montant_total||0), paye=Number(l.montant_paye||0);
    if(montant>total-paye+0.5){ $('pl-montant').style.borderColor='var(--red)'; throw new Error(`il ne reste que ${fmt(total-paye)} F à payer sur cette livraison.`); }
    const r1=await SB.from('gp_paiements_livraison_pdv').insert({livraison_id:livId,admin_id:GP_ADMIN_ID,montant,mode,date_paiement:date}).select().maybeSingle();
    if(r1.error||!r1.data) throw new Error('paiement refusé : '+(r1.error?.message||'aucune réponse'));
    pay=r1.data;
    if(!deja){
      const r2=await SB.from('gp_mouvements_caisse').insert({
        admin_id:GP_ADMIN_ID, caisse_id:caisseId, type:'entree', categorie:'vente_gros', montant, date_mouvement:date,
        description:`Règlement livraison → ${l.pdv_dest_nom||''} · ${mode}`+_plMarque(pay.id),
        enregistre_par:GP_USER?.id, enregistre_par_nom:GP_USER?.email?.split('@')[0]
      }).select('id').maybeSingle();
      if(r2.error||!r2.data) throw new Error('entrée en caisse refusée : '+(r2.error?.message||'aucune réponse'));
      mvt=r2.data;
    }
    const neuf=paye+montant, solde=neuf>=total-0.5;
    const r3=await SB.from('gp_livraisons_pdv').update({montant_paye:neuf,statut_paiement:solde?'paye':'partiel',statut:solde?'solde':'confirme'})
      .eq('id',livId).select('id');
    if(r3.error||!r3.data?.length) throw new Error('livraison non mise à jour : '+(r3.error?.message||'droit refusé'));
  }catch(e){
    // Tout ou rien : jamais d'argent en caisse sans la dette qui baisse, ni l'inverse.
    let reste='';
    if(mvt){ const{data,error}=await SB.from('gp_mouvements_caisse').delete().eq('id',mvt.id).select('id'); if(error||!data?.length) reste=' ⚠ Une entrée de caisse est restée : préviens l\'admin.'; }
    if(pay){ const{data,error}=await SB.from('gp_paiements_livraison_pdv').delete().eq('id',pay.id).select('id'); if(error||!data?.length) reste+=' ⚠ Une ligne de paiement est restée : préviens l\'admin.'; }
    err.textContent='Non enregistré, '+(e?.message||e)+reste;
    btn.disabled=false; return;
  }
  btn.disabled=false;
  const nomC=_PL.caisses.find(c=>c.id===caisseId)?.nom||'la caisse';
  notify(deja?`Paiement de ${fmt(montant)} F noté, sans toucher à la caisse ✓`:`Paiement de ${fmt(montant)} F entré dans ${nomC} ✓`,'gold');
  $('modal-paiement-livraison').style.display='none';
  await renderDistribution();
}

// ── STOCK PRODUITS FINIS PAR PDV ─────────────────
// Ajuste le stock d'un PDV (ou de "Production") pour une formule. delta en KG (+ entrée / - sortie).
// Table unique gp_stock_produits_pdv = vérité opérationnelle (Production = pseudo-PDV). Tout en KG.
// Renvoie true si l'ajustement a réussi, false en cas d'erreur DB (pour le rattrapage).
// Les appelants existants ignorent la valeur — non-cassant.
async function ajusterStockPDV(pdvNom, formuleNom, deltaKg){
  if(!pdvNom || !formuleNom) return false;
  // On lit TOUT le stock du PDV puis on compare les noms comme la vente les
  // compare. Une égalité stricte créait une SECONDE ligne dès qu’une majuscule
  // changeait : la vente vidait l’une, la production remplissait l’autre.
  const{data:rows,error:eSel}=await SB.from('gp_stock_produits_pdv').select('id,qte_disponible,formule_nom')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom);
  if(eSel) return false;
  const st=_ligneStock(rows, formuleNom);
  if(st){
    const{error}=await SB.from('gp_stock_produits_pdv').update({
      qte_disponible:Math.max(0,Number(st.qte_disponible||0)+deltaKg),
      updated_at:new Date().toISOString()
    }).eq('id',st.id);
    return !error;
  } else if(deltaKg>0){
    const{error}=await SB.from('gp_stock_produits_pdv').insert({
      admin_id:GP_ADMIN_ID, pdv_nom:pdvNom, formule_nom:formuleNom,
      qte_disponible:Math.max(0,deltaKg), seuil_critique:100
    });
    return !error;
  }
  return true; // deltaKg<=0 sans ligne : rien à faire, considéré OK
}

// Définit la valeur ABSOLUE du stock d'un PDV/formule (init départ ou inventaire). kg.
async function setStockPDV(pdvNom, formuleNom, kgAbsolu){
  if(!pdvNom||!formuleNom) return;
  // TOUTES les lignes (gère les doublons) : on garde la 1re et on n'en crée pas de nouvelle s'il en existe
  const{data:rows}=await SB.from('gp_stock_produits_pdv').select('id,qte_disponible,formule_nom')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom);
  const st=_ligneStock(rows, formuleNom);
  if(st){
    await SB.from('gp_stock_produits_pdv').update({qte_disponible:Math.max(0,kgAbsolu),updated_at:new Date().toISOString()}).eq('id',st.id);
  } else {
    await SB.from('gp_stock_produits_pdv').insert({
      admin_id:GP_ADMIN_ID, pdv_nom:pdvNom, formule_nom:formuleNom,
      qte_disponible:Math.max(0,kgAbsolu), seuil_critique:100
    });
  }
}

// Auto-calcul kg = sacs × poids. Si poids=1 (vrac), le champ "sacs" devient les kg directs.
function recalcStockSacs(){
  const sacs = +document.getElementById('sm_sacs')?.value || 0;
  const poids = +document.getElementById('sm_poids_sac')?.value || 25;
  const label = document.getElementById('sm_sacs_label');
  if(label){
    label.textContent = poids === 1 ? 'Quantité (kg)' : 'Nombre de sacs';
  }
  if(sacs > 0){
    document.getElementById('sm_kg').value = sacs * poids;
  }
}

// MODIFIER une valeur de stock depuis le tableau (input éditable)
async function mettreAJourStockPDV(stockId, pdvNom, formuleNom, nouvelleValeur){
  const kg = +nouvelleValeur || 0;
  if(kg < 0){ notify('Quantité invalide','r'); return; }
  await SB.from('gp_stock_produits_pdv').update({
    qte_disponible: kg,
    updated_at: new Date().toISOString()
  }).eq('id', stockId);
  notify(`Stock ${formuleNom} à ${pdvNom} → ${fmt(kg)} kg ✓`,'gold');
  await renderStockPDV();
}

// SUPPRIMER une ligne de stock (admin uniquement, avec confirmation)
async function supprimerStockPDV(stockId, formuleNom, pdvNom){
  if(!confirm(`Supprimer le stock de ${formuleNom} à ${pdvNom} ?\n\nLa ligne disparaîtra du tableau. Tu pourras la re-saisir via "Saisir un stock".`)) return;
  const {error} = await SB.from('gp_stock_produits_pdv').delete().eq('id', stockId);
  if(error){ notify('Erreur : '+error.message,'r'); return; }
  notify(`Ligne ${formuleNom} à ${pdvNom} supprimée ✓`,'gold');
  await renderStockPDV();
}

// Saisie manuelle du stock (formulaire départ/inventaire) — accepte sacs OU kg
async function saisirStockManuel(){
  const pdv=document.getElementById('sm_pdv')?.value;
  const formule=document.getElementById('sm_formule')?.value;
  const sacs=+document.getElementById('sm_sacs')?.value||0;
  const poids=+document.getElementById('sm_poids_sac')?.value||25;
  let kg=+document.getElementById('sm_kg')?.value;
  const err=document.getElementById('sm_err');
  if(err) err.textContent='';
  if(!pdv||!formule){ if(err)err.textContent='Choisis le point de vente et la formule.'; return; }
  // Si sacs renseigné et kg vide → calculer
  if(sacs>0 && (!kg||isNaN(kg))) kg = sacs*poids;
  if(isNaN(kg)||kg<0){ if(err)err.textContent='Entre une quantité valide (sacs ou kg).'; return; }
  await setStockPDV(pdv, formule, kg);
  document.getElementById('sm_kg').value='';
  document.getElementById('sm_sacs').value='';
  const detail = sacs>0 ? `${sacs} sacs × ${poids} kg = ${fmt(kg)} kg` : `${fmt(kg)} kg`;
  notify(`Stock ${formule} à ${pdv} défini à ${detail} ✓`,'gold');
  await renderStockPDV();
}

// Remplit les selects de la saisie manuelle (PDV incluant Production + formules)
function remplirSelectsStockManuel(){
  const selPdv=document.getElementById('sm_pdv');
  if(selPdv){
    selPdv.innerHTML='<option value="Production">🏭 Production (siège)</option>'+
      GP_PDV_LIST.map(p=>`<option value="${p.nom}">${p.nom}</option>`).join('');
  }
  const selF=document.getElementById('sm_formule');
  if(selF && typeof getAllFormules==='function'){
    // Même règle que la production : SEULES les formules actives (celles qui
    // portent un id). Les libellés orphelins de l’ancienne grille de tarifs
    // n’ont pas de composition — et c’est par ce menu qu’ils entraient en stock
    // à côté du vrai produit, sous une autre orthographe.
    selF.innerHTML='<option value="">— Formule —</option>'+
      getAllFormules().filter(f=>f && f.id).map(f=>`<option value="${f.nom}">${f.nom}</option>`).join('');
  }
}

async function renderStockPDV(){
  const{data}=await SB.from('gp_stock_produits_pdv').select('*')
    .eq('admin_id',GP_ADMIN_ID).order('pdv_nom').order('formule_nom');
  let S=data||[];

  // CLOISONNEMENT PDV :
  // - admin et PDV PRINCIPAL → voient TOUT le réseau (anticiper les commandes des PDV)
  // - autres PDV → SON stock + celui de la Production (visibilité appro)
  const monPDVStock = GP_POINT_VENTE || 'Production';
  if(GP_ROLE!=='admin' && !GP_EST_PRINCIPAL){
    S = S.filter(s => s.pdv_nom===monPDVStock || s.pdv_nom==='Production');
  }

  // Récupérer le poids/sac par formule depuis le DERNIER lot produit
  // → utilisé pour afficher le bon nombre de sacs (25 ou 50 kg) selon la prod
  const{data:lotsRecents}=await SB.from('gp_lots')
    .select('formule_nom,poids_sac,date')
    .eq('admin_id',GP_ADMIN_ID)
    .order('date',{ascending:false});
  const poidsSacParFormule={};
  (lotsRecents||[]).forEach(l=>{
    if(!poidsSacParFormule[l.formule_nom] && l.poids_sac){
      poidsSacParFormule[l.formule_nom] = Number(l.poids_sac);
    }
  });

  // Grouper par PDV
  const byPDV={};
  S.forEach(s=>{
    if(!byPDV[s.pdv_nom])byPDV[s.pdv_nom]=[];
    byPDV[s.pdv_nom].push(s);
  });

  const container=document.getElementById('stock-pdv-liste');
  if(!container)return;

  if(!S.length){
    container.innerHTML='<div style="color:var(--textm);font-size:12px">Aucun stock PDV enregistré.</div>';
    return;
  }

  container.innerHTML=Object.entries(byPDV).map(([pdvNom,stocks])=>{
    const pal=pvPalette(pdvNom);
    return `<div style="border:1px solid ${pal.border};border-radius:10px;overflow:hidden;margin-bottom:10px">
      <div style="background:${pal.bg};padding:10px 14px;font-weight:700;color:${pal.text};display:flex;justify-content:space-between;align-items:center">
        <span>${pal.emoji} ${pdvNom}</span>
        ${GP_ROLE==='admin'?`<button class="btn btn-out btn-sm" onclick="ouvrirSeuilPDV('${pdvNom}')" style="font-size:10px">⚙️ Seuils</button>`:''}
      </div>
      <table class="tbl" style="font-size:11px">
        <thead><tr><th>Produit</th><th class="num">Stock (kg)</th><th class="num">Seuil</th><th class="num">Prix local</th><th>Statut</th><th></th></tr></thead>
        <tbody>${stocks.map(s=>`<tr>
          <td style="font-weight:600">${s.formule_nom}</td>
          <td class="num ${s.qte_disponible<=s.seuil_critique?'bad':''}">
            ${GP_ROLE==='admin'?
              `<input type="number" value="${s.qte_disponible}" min="0" step="0.1" style="width:80px;text-align:right;font-size:11px;padding:2px 4px;font-weight:700"
                onchange="mettreAJourStockPDV('${s.id}','${(s.pdv_nom||'').replace(/'/g,'')}','${(s.formule_nom||'').replace(/'/g,'')}',this.value)"
                title="Modifier la valeur — écrase l'ancienne">`
              :`<span style="font-weight:700">${fmt(s.qte_disponible)} kg</span>`}
            ${(()=>{
              const ps = poidsSacParFormule[s.formule_nom];
              if(ps && ps>0){
                const nb = Math.round(s.qte_disponible/ps*10)/10; // 1 décimale
                return `<div style="color:var(--textm);font-size:9px;margin-top:2px">≈ ${nb} sacs (${ps}kg)</div>`;
              }
              // Pas encore de prod pour cette formule → afficher les 2 (fallback)
              return `<div style="color:var(--textm);font-size:9px;margin-top:2px">≈${Math.round(s.qte_disponible/25)} sacs (25kg) · ${Math.round(s.qte_disponible/50)} sacs (50kg)</div>`;
            })()}
          </td>
          <td class="num" style="color:var(--textm)">${fmt(s.seuil_critique)} kg</td>
          <td class="num">
            ${GP_ROLE==='admin'?
              `<input type="number" value="${s.prix_vente_local||0}" style="width:80px;text-align:right;font-size:10px;padding:2px 4px"
                onchange="mettreAJourPrixLocal('${s.id}',this.value)">`
              :`${fmt(s.prix_vente_local||0)} F`}
          </td>
          <td><span class="badge ${s.qte_disponible<=0?'bdg-r':s.qte_disponible<=s.seuil_critique?'bdg-gold':'bdg-g'}" style="font-size:9px">
            ${s.qte_disponible<=0?'❌ Épuisé':s.qte_disponible<=s.seuil_critique?'⚠ Critique':'✅ OK'}
          </span></td>
          <td>
            ${(typeof estCloisonnePDV!=='function' || !estCloisonnePDV())?
              `<button onclick="ouvrirTracabilite('${(s.pdv_nom||'').replace(/'/g,'')}','${(s.formule_nom||'').replace(/'/g,'')}')"
              title="Traçabilité : d'où vient ce stock ?"
              style="background:none;border:none;cursor:pointer;font-size:14px;opacity:.7">🔎</button>`:''}
            ${GP_ROLE==='admin'?
              `<button onclick="supprimerStockPDV('${s.id}','${(s.formule_nom||'').replace(/'/g,'')}','${(s.pdv_nom||'').replace(/'/g,'')}')"
                title="Supprimer cette ligne"
                style="background:none;border:none;cursor:pointer;font-size:14px;opacity:.6">🗑</button>`
              :''}
          </td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  }).join('');
}

async function mettreAJourPrixLocal(stockId,prix){
  await SB.from('gp_stock_produits_pdv').update({prix_vente_local:+prix||0}).eq('id',stockId);
  notify('Prix local mis à jour ✓','gold');
}

async function ouvrirSeuilPDV(pdvNom){
  const{data}=await SB.from('gp_stock_produits_pdv').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('pdv_nom',pdvNom);
  const S=data||[];
  const modal=document.getElementById('modal-seuil-pdv');
  document.getElementById('seuil-pdv-nom').textContent=pdvNom;
  document.getElementById('seuil-pdv-content').innerHTML=S.map(s=>`
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
      <span style="font-size:12px;font-weight:600">${s.formule_nom}</span>
      <div style="display:flex;align-items:center;gap:6px">
        <span style="font-size:11px;color:var(--textm)">Seuil :</span>
        <input type="number" value="${s.seuil_critique}" style="width:70px;text-align:right;font-size:11px;padding:3px 5px"
          onchange="mettreAJourSeuilPDV('${s.id}',this.value)">
        <span style="font-size:10px;color:var(--textm)">sacs</span>
      </div>
    </div>`).join('');
  modal.style.display='flex';
}

async function mettreAJourSeuilPDV(stockId,seuil){
  await SB.from('gp_stock_produits_pdv').update({seuil_critique:+seuil||5}).eq('id',stockId);
  notify('Seuil mis à jour ✓','gold');
}

async function voirDetailLivraison(id){
  const{data:l}=await SB.from('gp_livraisons_pdv').select('*').eq('id',id).maybeSingle();
  const{data:paiements}=await SB.from('gp_paiements_livraison_pdv').select('*')
    .eq('livraison_id',id).order('date_paiement');
  if(!l)return;
  const P=paiements||[];
  const modal=document.getElementById('modal-detail-livraison');
  document.getElementById('detail-livraison-content').innerHTML=`
    <div style="margin-bottom:12px">
      <div style="font-weight:700;font-size:14px">${l.formule_nom}</div>
      <div style="font-size:11px;color:var(--textm)">${l.pdv_source_nom} → ${l.pdv_dest_nom} · ${l.date_livraison}</div>
      <div style="font-size:11px;color:var(--textm)">${l.type_relation==='depot_vente'?'🤝 Dépôt-vente':'💰 Vente au prix gros'}</div>
    </div>
    <div class="g4" style="margin-bottom:12px">
      <div class="econo-box"><div class="econo-val">${l.qte_envoyee}</div><div class="econo-lbl">Sacs envoyés</div></div>
      <div class="econo-box"><div class="econo-val" style="color:${l.qte_confirmee<l.qte_envoyee?'var(--red)':'var(--green)'}">${l.qte_confirmee||'—'}</div><div class="econo-lbl">Sacs confirmés</div></div>
      <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(l.montant_total)}</div><div class="econo-lbl">Montant (F)</div></div>
      <div class="econo-box"><div class="econo-val" style="color:${Number(l.montant_total)-Number(l.montant_paye)>0?'var(--red)':'var(--green)'}">${fmt(Number(l.montant_total)-Number(l.montant_paye))}</div><div class="econo-lbl">Reste (F)</div></div>
    </div>
    ${P.length?`<div style="font-size:11px;font-weight:700;color:var(--g6);margin-bottom:6px">Paiements</div>
    <table class="tbl" style="font-size:11px">
      <thead><tr><th>Date</th><th>Mode</th><th class="num">Montant</th></tr></thead>
      <tbody>${P.map(p=>`<tr><td>${p.date_paiement}</td><td>${p.mode}</td><td class="num" style="color:var(--green)">${fmt(p.montant)} F</td></tr>`).join('')}</tbody>
    </table>`:'<div style="color:var(--textm);font-size:12px">Aucun paiement.</div>'}`;
  modal.style.display='flex';
}

function actualiserStockPDV(){renderDistribution();notify('Stock actualisé ✓','gold');}

// ── RATTRAPAGE STOCK des livraisons (déduction source non appliquée) ──
async function _appliquerStockLivraison(l){
  if(l.type_produit==='formule' || !l.type_produit){
    const kg=Number(l.qte_envoyee||0)*Number(l.poids_sac||1);
    const ok=await ajusterStockPDV(l.pdv_source_nom, l.formule_nom, -kg);
    if(!ok) throw new Error('Ajustement stock source échoué');
  } else if(l.type_produit==='mp' && l.ingredient_id){
    const ref='Livraison '+String(l.id).slice(0,8)+' → '+(l.pdv_dest_nom||'');
    const{data:deja}=await SB.from('gp_stock_mp').select('id').eq('admin_id',l.admin_id).eq('ref',ref).limit(1);
    if(deja && deja.length) return; // déjà décrémenté (idempotent)
    const{error}=await SB.from('gp_stock_mp').insert({
      admin_id:l.admin_id, saisi_par:l.envoye_par, type:'sortie_distribution', date:l.date_livraison,
      ingredient_id:l.ingredient_id, ingredient_nom:l.formule_nom, quantite:l.qte_envoyee, prix_unit:l.prix_gros_unitaire, ref
    });
    if(error) throw error;
  }
}
let _syncStockLivEnCours=false;
async function synchroniserStockLivraisons(){
  if(_syncStockLivEnCours) return;
  if(typeof navigator!=='undefined' && navigator.onLine===false) return;
  if(typeof GP_ADMIN_ID==='undefined' || !GP_ADMIN_ID) return;
  _syncStockLivEnCours=true;
  try{
    const{data:ls}=await SB.from('gp_livraisons_pdv').select('*')
      .eq('admin_id',GP_ADMIN_ID).eq('stock_applique',false).order('date_livraison',{ascending:true}).limit(100);
    if(!ls || !ls.length) return;
    let n=0;
    for(const l of ls){
      const{data:claim}=await SB.from('gp_livraisons_pdv').update({stock_applique:true}).eq('id',l.id).eq('stock_applique',false).select('id');
      if(!claim || !claim.length) continue;
      try{ await _appliquerStockLivraison(l); n++; }
      catch(e){ try{ await SB.from('gp_livraisons_pdv').update({stock_applique:false}).eq('id',l.id); }catch(_){} }
    }
    if(n>0 && typeof notify==='function') notify(`🔄 ${n} livraison(s) synchronisée(s) — stock à jour`,'gold');
    if(n>0 && typeof renderDistribution==='function'){ try{ renderDistribution(); }catch(_){} }
  }catch(e){}
  finally{ _syncStockLivEnCours=false; }
}
