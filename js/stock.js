
// ── SÉLECTION MP DYNAMIQUE ────────────────────────
function filtrerMPStock(){
  const q=normalizeSearch(document.getElementById('mp_ingr_search')?.value||'');
  const results=document.getElementById('mp_ingr_results');
  if(!results)return;

  // Calculer les niveaux de stock actuels
  const niveaux=calcNiveaux(window._stockNiveaux||[]);

  // Trier : rupture d'abord, puis les plus utilisés (par nb occurrences en formule)
  let liste=[...GP_INGREDIENTS].filter(i=>i.actif!==false);

  // Score de chaque ingrédient
  liste=liste.map(ingr=>{
    const nv=niveaux[ingr.nom]||0;
    const seuil=ingr.seuil_alerte||200;
    const enRupture=nv<=0;
    const faible=nv<seuil;
    // Compter usage dans les formules SADARI
    const nbFormules=FORMULES_SADARI.filter(f=>f.ingredients?.some(i=>i.nom===ingr.nom)).length;
    return{...ingr,nv,enRupture,faible,nbFormules};
  }).sort((a,b)=>{
    // 1. Rupture d'abord
    if(a.enRupture!==b.enRupture)return a.enRupture?-1:1;
    // 2. Stock faible ensuite
    if(a.faible!==b.faible)return a.faible?-1:1;
    // 3. Plus utilisés
    return b.nbFormules-a.nbFormules;
  });

  // Filtrer par recherche
  if(q)liste=liste.filter(i=>normalizeSearch(i.nom).includes(q));

  if(!liste.length){
    results.innerHTML='<div style="padding:12px;color:var(--textm);font-size:12px;text-align:center">Aucune MP trouvée</div>';
    results.style.display='block';
    return;
  }

  results.innerHTML=liste.slice(0,12).map(ingr=>{
    const nv=ingr.nv;
    const seuil=ingr.seuil_alerte||200;
    let badge='';
    let bgColor='';
    if(nv<=0){badge='<span style="background:rgba(239,68,68,.15);color:var(--red);border:1px solid rgba(239,68,68,.3);padding:1px 6px;border-radius:10px;font-size:9px;font-weight:700">⚠ RUPTURE</span>';bgColor='rgba(239,68,68,.04)';}
    else if(nv<seuil){badge='<span style="background:rgba(245,158,11,.12);color:var(--gold);border:1px solid rgba(245,158,11,.3);padding:1px 6px;border-radius:10px;font-size:9px;font-weight:700">⬇ FAIBLE</span>';bgColor='rgba(245,158,11,.04)';}
    else{badge='<span style="background:rgba(22,163,74,.12);color:var(--green);padding:1px 6px;border-radius:10px;font-size:9px">✓ OK</span>';}
    
    return`<div onclick="selectionnerMPStock('${ingr.id}','${ingr.nom.replace(/'/g,"\\'").replace(/"/g,'&quot;')}',${ingr.prix_actuel||0})"
      style="padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--card2);background:${bgColor};transition:background .15s"
      onmouseover="this.style.background='rgba(22,163,74,.08)'" onmouseout="this.style.background='${bgColor}'">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div>
          <div style="font-size:12px;font-weight:600">${ingr.nom}</div>
          <div style="font-size:10px;color:var(--textm)">${fmtKg(nv)} kg en stock · ${fmt(ingr.prix_actuel||0)} F/kg</div>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">${badge}</div>
      </div>
    </div>`;
  }).join('');
  results.style.display='block';
}

function selectionnerMPStock(id,nom,prix){
  document.getElementById('mp_ingr').value=id;
  document.getElementById('mp_ingr_search').value=nom;
  document.getElementById('mp_prix').value=prix;
  const selDiv=document.getElementById('mp_ingr_selected');
  const nomEl=document.getElementById('mp_ingr_nom');
  if(selDiv){selDiv.style.display='flex';}
  if(nomEl)nomEl.textContent=nom;
  document.getElementById('mp_ingr_results').style.display='none';
  document.getElementById('mp_qte')?.focus();
}

function effacerSelectionMP(){
  document.getElementById('mp_ingr').value='';
  document.getElementById('mp_ingr_search').value='';
  document.getElementById('mp_prix').value='';
  const selDiv=document.getElementById('mp_ingr_selected');
  if(selDiv)selDiv.style.display='none';
  document.getElementById('mp_ingr_search')?.focus();
}

// Fermer les résultats si clic ailleurs
document.addEventListener('click',e=>{
  const results=document.getElementById('mp_ingr_results');
  const search=document.getElementById('mp_ingr_search');
  if(results&&!results.contains(e.target)&&e.target!==search){
    results.style.display='none';
  }
});

// ── STOCK MP ───────────────────────────────────────
// Niveaux de stock par MP. Les mouvements sont d'abord rattachés à leur FICHE
// (ingredient_id, puis nom normalisé) et le total est empilé sous le nom de
// cette fiche. Empiler sur ingredient_nom brut, comme avant, scindait le stock
// dès qu'un libellé variait : les entrées partaient sous « Son Cubé » et les
// sorties sous « Son de blé/cubé », d'où des nets négatifs sur du stock réel.
// La clé de sortie reste le NOM de la fiche : tous les appelants lisent
// niveaux[ingredient.nom].
// Les mouvements sans fiche (produits finis de la distribution, libellés
// orphelins) gardent leur libellé brut — c'est l'écran MP orphelines qui les
// traite, pas cette fonction.
function calcNiveaux(mouvements){
  const L=GP_INGREDIENTS||[];
  const parId={}, parNom={};
  L.forEach(i=>{ parId[i.id]=i.nom; parNom[_normStockMp(i.nom)]=i.nom; });
  const niveaux={};
  (mouvements||[]).forEach(m=>{
    const cle = (m.ingredient_id && parId[m.ingredient_id])
             || parNom[_normStockMp(m.ingredient_nom)]
             || m.ingredient_nom || '';
    const q=Number(m.quantite||0);
    niveaux[cle]=(niveaux[cle]||0)+(m.type==='entree'?q:-q);
  });
  return niveaux;
}
// Les matieres en alerte : UNE seule regle pour tous les ecrans (14/12).
// Une matiere desactivee n'est plus a racheter, et un libelle sans fiche n'a
// pas de seuil : ni l'un ni l'autre ne doit gonfler la liste de reappro.
function mpEnAlerte(niveaux){
  const fiches={};
  (GP_INGREDIENTS||[]).forEach(i=>{ fiches[i.nom]=i; });
  return Object.entries(niveaux||{}).filter(([nom,n])=>{
    const i=fiches[nom];
    return !!i && i.actif!==false && Number(n)<Number(i.seuil_alerte||200);
  });
}
function _normStockMp(s){
  return (typeof normalizeMpNom==='function')
    ? normalizeMpNom(s)
    : (s||'').toString().normalize('NFD').replace(/\p{Diacritic}/gu,'')
        .replace(/\s+/g,' ').trim().toLowerCase();
}
// Charge TOUS les mouvements de stock MP (Supabase plafonne à 1000 lignes par requête).
// Sans pagination, les nets sont faux (entrées manquantes → stocks à 0 ou négatifs).
async function _fetchAllStockMp(){
  let all=[], from=0; const page=1000;
  while(true){
    const{data,error}=await SB.from('gp_stock_mp').select('*')
      .eq('admin_id',GP_ADMIN_ID).order('id',{ascending:true}).range(from, from+page-1);
    if(error||!data||!data.length) break;
    all=all.concat(data);
    if(data.length<page) break;
    from+=page;
  }
  return all;
}
async function renderStockNiveaux(){
  const S = await _fetchAllStockMp();
  window._stockNiveaux=S;
  const niveaux=calcNiveaux(S);
  // Stock value
  const valeur=Object.entries(niveaux).reduce((s,[nom,qte])=>{
    const ingr=GP_INGREDIENTS.find(i=>i.nom===nom);
    return s+Math.max(0,qte)*(ingr?.prix_actuel||0);
  },0);
  const alertes=mpEnAlerte(niveaux).length;
  document.getElementById('stock-kpis').innerHTML=`
    <div class="econo-box"><div class="econo-val">${Object.keys(niveaux).length}</div><div class="econo-lbl">Références</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${GP_ROLE==='admin'?fmt(valeur)+' F':'—'}</div><div class="econo-lbl">Valeur stock</div></div>
    <div class="econo-box"><div class="econo-val" style="color:${alertes>0?'var(--red)':'var(--green)'}">${alertes}</div><div class="econo-lbl">Alertes</div></div>
    <div class="econo-box"><div class="econo-val">${(S||[]).length}</div><div class="econo-lbl">Mouvements</div></div>`;
  const sorted=Object.entries(niveaux).sort((a,b)=>{
    const [nomA,nvA]=a; const [nomB,nvB]=b;
    const ingrA=GP_INGREDIENTS.find(i=>i.nom===nomA);
    const ingrB=GP_INGREDIENTS.find(i=>i.nom===nomB);
    // 0. Les désactivées tout en bas : elles ne sont plus à racheter
    const offA=ingrA?.actif===false; const offB=ingrB?.actif===false;
    if(offA!==offB)return offA?1:-1;
    const seuilA=ingrA?.seuil_alerte||200;
    const seuilB=ingrB?.seuil_alerte||200;
    // 1. Épuisés (stock=0) en premier
    const epuiseA=nvA<=0; const epuiseB=nvB<=0;
    if(epuiseA!==epuiseB)return epuiseA?-1:1;
    // 2. Stock faible (< seuil) ensuite
    const faibleA=nvA<seuilA; const faibleB=nvB<seuilB;
    if(faibleA!==faibleB)return faibleA?-1:1;
    // 3. Tri alphabétique pour le reste
    return nomA.localeCompare(nomB);
  });
  document.getElementById('stock-niveaux').innerHTML=sorted.length?`<table class="tbl"><thead><tr>
      <th>Ingrédient</th>
      <th class="num">Stock (kg)</th>
      ${GP_ROLE==='admin'?'<th class="num">Prix/kg</th>':''}
      <th>Statut</th>
    </tr></thead><tbody>
    ${sorted.map(([nom,n])=>{
      const ingr=GP_INGREDIENTS.find(i=>i.nom===nom);
      const ingrId=ingr?.id||'';
      const prixActuel=ingr?.prix_actuel||0;
      const seuil=ingr?.seuil_alerte||200;
      const off=ingr?.actif===false;
      const statut=off?'Désactivée':n<=0?'❌ Épuisé':n<seuil*0.5?'🔴 Critique':n<seuil?'🟡 Bas':'🟢 OK';
      const cls=off?'':n<=0?'bad':n<seuil*0.5?'bad':n<seuil?'warn':'good';
      return `<tr class="stock-row"${off?' style="opacity:.5"':''} data-nom="${String(nom||'').toLowerCase().replace(/"/g,'&quot;')}">
        <td style="font-weight:600">${nom}</td>
        <td class="num ${cls}">${fmtKg(n)}</td>
        <td class="num">${fmt(prixActuel)} F</td>
        <td><span class="badge ${off?'':n<seuil?n<=0?'bdg-r':'bdg-gold':'bdg-g'}">${statut}</span></td>
      </tr>`;}).join('')}
    </tbody></table>`:'<div style="color:var(--textm);font-size:12px">Aucun stock enregistré. Réceptionnez des MP.</div>';

  // File "Entrées MP à confirmer" (achats non encore crédités au stock)
  if(typeof renderEntreesMPAConfirmer==='function') renderEntreesMPAConfirmer();
  // Ajustements déjà appliqués qui attendent le regard d'un second administrateur
  if(typeof renderAjustementsRecents==='function') renderAjustementsRecents();
  // Le ➕ « nouvelle matière » ne s'affiche que pour l'admin : la base refuse
  // la création aux autres, un bouton qui ne peut pas aboutir ne doit pas être là.
  const _btnNmp=document.getElementById('btn-nouvelle-mp');
  if(_btnNmp) _btnNmp.style.display = (GP_ROLE==='admin') ? '' : 'none';
}

// ── FILE « ENTRÉES MP À CONFIRMER » ───────────────────────────────
// Liste les achats MP enregistrés mais pas encore crédités au stock.
// La Production (ou l'admin) confirme la quantité telle quelle, ou l'ajuste.
async function renderEntreesMPAConfirmer(){
  const container=document.getElementById('stock-mp-pending');
  if(!container) return;
  const{data:achats}=await SB.from('gp_achats').select('*')
    .eq('admin_id',GP_ADMIN_ID).order('created_at',{ascending:false}).limit(100);
  const A=(achats||[]).filter(a=>!['valide_daf','annule'].includes(a.statut));
  if(!A.length){ container.innerHTML=''; return; }
  const{data:lignes}=await SB.from('gp_achats_lignes').select('*').in('achat_id',A.map(a=>a.id));
  const byAchat={};
  (lignes||[]).forEach(l=>{(byAchat[l.achat_id]=byAchat[l.achat_id]||[]).push(l);});
  // Styles d'animation (injectés une seule fois)
  if(!document.getElementById('conf-marquee-style')){
    const st=document.createElement('style'); st.id='conf-marquee-style';
    st.textContent='@keyframes confMarquee{0%{transform:translateX(0)}100%{transform:translateX(-100%)}}'+
      '@keyframes confPulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.45)}50%{box-shadow:0 0 0 6px rgba(239,68,68,0)}}';
    document.head.appendChild(st);
  }
  // Peut confirmer : admin + Production (membre sans point de vente)
  const peutValider = GP_ROLE==='admin' || !GP_POINT_VENTE;
  // Bandeau défilant (résumé de toutes les entrées en attente)
  const marquee = A.map(a=>{
    const ls=byAchat[a.id]||[];
    const r=ls.map(l=>`${l.ingredient_nom} ${fmtKg(l.qte_recue||l.qte_commandee)}kg`).join(', ')||'(?)';
    return `${a.point_vente||'Production'} : ${r}`;
  }).join('   •   ');
  container.innerHTML=`<div style="border:2px solid var(--red);background:rgba(239,68,68,.07);border-radius:12px;margin-bottom:14px;overflow:hidden;animation:confPulse 1.8s ease-in-out infinite">
    <div style="background:var(--red);color:#fff;overflow:hidden;white-space:nowrap;padding:9px 0">
      <span style="display:inline-block;padding-left:100%;animation:confMarquee 16s linear infinite;font-weight:800;font-size:15px">
        🔴 ${A.length} ENTRÉE(S) MP À CONFIRMER  —  ${marquee}  •  À CONFIRMER DANS 📦 STOCK MP
      </span>
    </div>
    <div style="padding:12px 14px">
    ${A.map(a=>{
      const ls=byAchat[a.id]||[];
      const resume=ls.map(l=>`${l.ingredient_nom} · ${fmtKg(l.qte_recue||l.qte_commandee)} kg`).join(' · ')||'(aucune ligne)';
      // Séparation des tâches : celui qui a créé l'entrée ne la confirme pas lui-même
      const estCreateur = a.cree_par && GP_USER && a.cree_par===GP_USER.id;
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--card2)">
        <div style="min-width:0">
          <div style="font-size:12px;font-weight:600">${resume}</div>
          <div style="font-size:10px;color:var(--textm)">${a.fournisseur_nom||'—'} · ${a.date_commande||''} · ${typeof statutAchatBadge==='function'?statutAchatBadge(a.statut):a.statut} · par ${a.cree_par_nom||'—'}</div>
          <div style="margin-top:3px">${typeof pvBadgeHtml==='function'?pvBadgeHtml(a.point_vente||'Production'):''}</div>
        </div>
        ${(peutValider && !estCreateur)?`<div style="display:flex;gap:4px;flex-shrink:0">
          <button class="btn btn-g btn-sm" onclick="confirmerEntreeMP('${a.id}')">✓ Confirmer</button>
          <button class="btn btn-out btn-sm" onclick="ajusterEntreeMP('${a.id}')">✏ Ajuster</button>
        </div>`:`<span style="font-size:9px;color:var(--textm);flex-shrink:0">${estCreateur?'⏳ à confirmer par un autre':'⏳ attente Production'}</span>`}
      </div>`;
    }).join('')}
    </div>
  </div>`;
}

// Confirmer l'entrée telle quelle → crédite le stock avec les quantités enregistrées
async function confirmerEntreeMP(achatId){
  if(!confirm('Confirmer cette entrée en stock avec les quantités telles quelles ?')) return;
  if(typeof crediterStockDepuisAchat==='function'){
    await crediterStockDepuisAchat(achatId);
    notify('Entrée confirmée — stock crédité ✓','gold');
    await renderStockNiveaux();
  }
}

// Ajuster les quantités reçues avant de créditer → réutilise le modal de réception
async function ajusterEntreeMP(achatId){
  window._mpAjustCredit=true; // dit à confirmerReception de créditer le stock après l'ajustement
  try{
    if(typeof ouvrirReception!=='function'){ alert('Module réception indisponible.'); return; }
    await ouvrirReception(achatId);
  }catch(e){
    try{ alert('⚠️ Impossible d\'ouvrir l\'ajustement : '+(e?.message||e)); }catch(_){}
  }
}

function editerPrixStock(id){
  document.getElementById('sp-val-'+id).style.display='none';
  document.getElementById('sp-inp-'+id).style.display='inline-block';
  document.getElementById('sp-edit-'+id).style.display='none';
  document.getElementById('sp-save-'+id).style.display='inline-flex';
  document.getElementById('sp-inp-'+id).focus();
  document.getElementById('sp-inp-'+id).select();
}
function annulerPrixStock(id){
  document.getElementById('sp-val-'+id).style.display='inline';
  document.getElementById('sp-inp-'+id).style.display='none';
  document.getElementById('sp-edit-'+id).style.display='inline-flex';
  document.getElementById('sp-save-'+id).style.display='none';
}
async function sauverPrixStock(id){
  const val=+document.getElementById('sp-inp-'+id).value||0;
  const{error}=await SB.from('gp_ingredients').update({prix_actuel:val}).eq('id',id);
  if(error){notify('Erreur: '+error.message,'r');return;}
  const ingr=GP_INGREDIENTS.find(i=>i.id===id);
  if(ingr)ingr.prix_actuel=val;
  document.getElementById('sp-val-'+id).textContent=fmt(val)+' F';
  annulerPrixStock(id);
  notify('Prix mis à jour ✓','gold');
}
async function renderMouvements(){
  const filtType=document.getElementById('mp-filtre-type')?.value||'';
  const filtMois=document.getElementById('mp-filtre-mois')?.value||'';
  // Sans mois : les 100 derniers mouvements. Avec un mois : TOUT le mois, page par page.
  // (Avant, `filtMoisfinMois(mois)` n'existait pas : le filtre par mois plantait la page.)
  const construire=()=>{
    let q=SB.from('gp_stock_mp').select('*').eq('admin_id',GP_ADMIN_ID).order('date',{ascending:false});
    if(filtType)q=q.eq('type',filtType);
    if(filtMois)q=q.gte('date',filtMois+'-01').lte('date',_finMois(filtMois));
    return q;
  };
  const{data}=filtMois ? await _lirePages(construire,'Mouvements de stock MP') : await construire().limit(100);
  const M=data||[];
  document.getElementById('mouvements-liste').innerHTML=M.length?`<table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Ingrédient</th><th class="num">Qté (kg)</th>${GP_ROLE==='admin'?'<th class="num">Prix/kg</th>':''}<th>Réf/Lot</th><th></th></tr></thead><tbody>
    ${M.map(m=>`<tr>
      <td style="font-family:'DM Mono',monospace;font-size:10px">${m.date}</td>
      <td><span class="badge ${m.type==='entree'?'bdg-g':m.type==='sortie_production'?'bdg-b':'bdg-r'}">${m.type==='entree'?'📥 Entrée':m.type==='sortie_production'?'🏭 Production':'📤 Sortie'}</span></td>
      <td style="font-weight:600">${m.ingredient_nom}</td>
      <td class="num" style="color:${m.type==='entree'?'var(--green)':'var(--red)'}">${m.type==='entree'?'+':'−'}${fmtKg(m.quantite)}</td>
      ${GP_ROLE==='admin'?`<td class="num" style="color:var(--textm)">${fmt(m.prix_unit)} F</td>`:''}
      <td style="font-size:10px;color:var(--textm)">${m.ref||m.note||'—'}</td>
      <td class="num">${(m.type==='entree' && !String(m.note||'').startsWith('Annulation') && (typeof canModify==='function' ? canModify(m) : GP_ROLE==='admin'))
        ? `<button class="btn btn-out btn-sm" onclick="annulerEntreeStock('${m.id}')" title="${GP_ROLE==='admin'?'Annuler cette entrée':'Annuler — pendant 24 h après ta saisie'}" style="padding:3px 7px;color:var(--red);border-color:rgba(239,68,68,.35)">↩</button>`
        : ''}</td>
    </tr>`).join('')}
    </tbody></table>`:'<div style="color:var(--textm);font-size:12px;padding:10px">Aucun mouvement.</div>';
}
// ── ANNULER UNE ENTREE DE STOCK ────────────────────────────
// ON N'EFFACE PAS, ON CONTRE-PASSE. Le mouvement d'origine reste visible et
// une SORTIE de même quantité vient l'annuler. Trois mois plus tard, on
// comprend encore ce qui s'est passé — ce qui n'est pas le cas d'une ligne
// qui a disparu.
async function annulerEntreeStock(id){
  const{data:m,error}=await SB.from('gp_stock_mp').select('*')
    .eq('id',id).eq('admin_id',GP_ADMIN_ID).maybeSingle();
  if(error || !m){ notify('Mouvement introuvable','r'); return; }
  if(m.type!=='entree'){ notify('Seule une entrée s’annule ici.','r'); return; }
  // Même règle que le bouton, revérifiée : un bouton caché n'est pas une permission.
  if(!(typeof canModify==='function' ? canModify(m) : (GP_ROLE==='admin'||GP_EST_GERANT))){
    notify('Trop tard — une entrée ne s’annule que dans les 24 h qui suivent ta saisie. Demande à l’admin.','r');
    return;
  }
  const qui=(typeof GP_USER!=='undefined' && GP_USER && GP_USER.email) ? String(GP_USER.email).split('@')[0] : 'inconnu';
  if(!confirm(`Annuler cette entrée de ${fmtKg(m.quantite)} kg de ${m.ingredient_nom} ?\n\n`
    + `La ligne d’origine RESTE visible et une sortie de même quantité viendra l’annuler.`)) return;
  const{error:e2}=await SB.from('gp_stock_mp').insert({
    admin_id:GP_ADMIN_ID, saisi_par:(typeof GP_USER!=='undefined'&&GP_USER)?GP_USER.id:null,
    type:'sortie', date:new Date().toISOString().slice(0,10),
    ingredient_id:m.ingredient_id, ingredient_nom:m.ingredient_nom,
    quantite:m.quantite, prix_unit:m.prix_unit,
    ref:m.ref||null,
    note:`Annulation de l’entrée du ${m.date} par ${qui}`,
  });
  if(e2){ notify('Annulation impossible : '+e2.message,'r'); return; }
  notify(`Entrée annulée — −${fmtKg(m.quantite)} kg ✓ (la ligne d’origine reste visible)`,'gold');
  try{ await renderMouvements(); }catch(_){}
  try{ await renderStockNiveaux(); }catch(_){}
}

function onMPChange(){
  // Géré par selectionnerMPStock() désormais
}
async function saveMPEntree(){
  const ingrId=document.getElementById('mp_ingr').value;
  const qte=+document.getElementById('mp_qte').value||0;
  const prix=+document.getElementById('mp_prix').value||0;
  const date=document.getElementById('mp_date').value;
  const err=document.getElementById('mp_err');
  if(!ingrId||!qte||!date){err.textContent='Ingrédient, quantité et date requis.';return;}
  const ingr=GP_INGREDIENTS.find(i=>i.id===ingrId);
  if(!ingr){err.textContent='Ingrédient introuvable.';return;}
  err.textContent='Enregistrement...';
  const{error}=await SB.from('gp_stock_mp').insert({
    admin_id:GP_ADMIN_ID,saisi_par:GP_USER.id,type:'entree',date,
    ingredient_id:ingrId,ingredient_nom:ingr.nom,quantite:qte,prix_unit:prix,
    ref:document.getElementById('mp_fourn').value+' — '+document.getElementById('mp_ref').value
  });
  if(error){err.textContent='Erreur: '+error.message;return;}
  // Update ingredient price
  if(prix>0)await majPrixMP(ingrId, prix);
  err.textContent='';
  ['mp_qte','mp_prix','mp_fourn','mp_ref'].forEach(id=>document.getElementById(id).value='');
  effacerSelectionMP();
  notify('Réception enregistrée ✓ — Stock mis à jour','gold');
  renderStockNiveaux();renderMouvements();
}
// ── STOCK INITIAL : saisie de tout l'inventaire d'un coup ──
function ouvrirStockInitial(){
  const list = (GP_INGREDIENTS||[]).slice().sort((a,b)=>(a.nom||'').localeCompare(b.nom||''));
  if(!list.length){ notify('Aucune MP enregistrée — crée-en d\'abord','r'); return; }
  document.getElementById('si-date').value = today();
  const tbody = document.getElementById('si-tbody');
  tbody.innerHTML = list.map(i=>{
    const prix = Number(i.prix_actuel||0);
    return `<tr data-id="${i.id}" data-nom="${(i.nom||'').replace(/"/g,'&quot;')}">
      <td style="font-weight:600">${i.nom||'—'}</td>
      <td class="num"><input type="number" class="si-qte" placeholder="0" step="0.1" min="0" style="width:100%;text-align:right;font-weight:600" oninput="recalcStockInitial()"></td>
      <td class="num"><input type="number" class="si-prix" value="${prix||''}" placeholder="${prix}" step="1" min="0" style="width:100%;text-align:right" oninput="recalcStockInitial()"></td>
    </tr>`;
  }).join('');
  document.getElementById('si-err').textContent='';
  recalcStockInitial();
  document.getElementById('modal-stock-init').style.display='flex';
}

function fermerStockInitial(){
  document.getElementById('modal-stock-init').style.display='none';
}

function recalcStockInitial(){
  let n=0, total=0;
  document.querySelectorAll('#si-tbody tr').forEach(tr=>{
    const q = +tr.querySelector('.si-qte').value || 0;
    const p = +tr.querySelector('.si-prix').value || 0;
    if(q>0){ n++; total += q*p; }
  });
  document.getElementById('si-recap').textContent = n+' ligne(s) à enregistrer';
  document.getElementById('si-valeur').textContent = fmt(total)+' F';
}

async function saveStockInitial(){
  const date = document.getElementById('si-date').value || today();
  const err = document.getElementById('si-err');
  err.textContent='';
  const rows = [];
  document.querySelectorAll('#si-tbody tr').forEach(tr=>{
    const q = +tr.querySelector('.si-qte').value || 0;
    const p = +tr.querySelector('.si-prix').value || 0;
    if(q>0){
      rows.push({
        admin_id: GP_ADMIN_ID,
        saisi_par: GP_USER?.id,
        type: 'entree',
        date,
        ingredient_id: tr.dataset.id,
        ingredient_nom: tr.dataset.nom,
        quantite: q,
        prix_unit: p,
        ref: 'INV-INIT-'+date
      });
    }
  });
  if(!rows.length){ err.textContent='Saisis au moins une quantité > 0.'; return; }
  err.textContent='Enregistrement de '+rows.length+' lignes…';
  const {error} = await SB.from('gp_stock_mp').insert(rows);
  if(error){ err.textContent='Erreur : '+error.message; return; }
  // Mettre à jour le prix actuel des ingrédients si modifié
  for(const r of rows){
    if(r.prix_unit > 0){
      await majPrixMP(r.ingredient_id, r.prix_unit);
      const idx = GP_INGREDIENTS.findIndex(i=>i.id===r.ingredient_id);
      if(idx>=0) GP_INGREDIENTS[idx].prix_actuel = r.prix_unit;
    }
  }
  fermerStockInitial();
  notify(`✓ Stock initial enregistré : ${rows.length} MP`,'gold');
  if(typeof renderStockNiveaux === 'function') renderStockNiveaux();
  if(typeof renderMouvements === 'function') renderMouvements();
}

// ── NOUVELLE MP DEPUIS PAGE STOCK ─────────────────
function toggleNouvelleMP(){
  // Créer une fiche est réservé à l'admin, comme la modifier. La base le refuse
  // désormais aussi (policy `ingr_creation`) : sans ce message, la secrétaire
  // remplirait le formulaire pour rien.
  if(GP_ROLE!=='admin'){
    notify('Créer une matière première est réservé à l\'admin — demande-lui de l\'ajouter','r',7000);
    return;
  }
  const form = document.getElementById('nouvelle-mp-form');
  form.style.display = form.style.display === 'none' ? 'block' : 'none';
  if(form.style.display === 'block'){
    document.getElementById('nmp_nom').focus();
  }
}

async function saveNouvelleMP(){
  const nom = document.getElementById('nmp_nom').value.trim();
  const prix = +document.getElementById('nmp_prix').value || 0;
  const seuil = +document.getElementById('nmp_seuil').value || 200;
  const prot = +document.getElementById('nmp_prot').value || null;
  const em = +document.getElementById('nmp_em').value || null;
  const fourn = document.getElementById('nmp_fourn').value.trim() || null;
  const err = document.getElementById('nmp_err');

  if(!nom){ err.textContent = 'Nom requis.'; return; }
  err.textContent = '';

  const{data, error} = await SB.from('gp_ingredients').insert({
    admin_id: GP_ADMIN_ID, nom, prix_actuel: prix,
    unite: 'kg', proteines: prot, energie: em,
    seuil_alerte: seuil, fournisseur: fourn
  }).select().maybeSingle();

  if(error){ err.textContent = 'Erreur: ' + error.message; return; }

  // Recharger et sélectionner la nouvelle MP
  await loadIngredients();
  populateSelects();

  // Fermer le formulaire
  document.getElementById('nouvelle-mp-form').style.display = 'none';
  ['nmp_nom','nmp_prix','nmp_prot','nmp_em','nmp_fourn'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.value = '';
  });
  document.getElementById('nmp_seuil').value = '200';

  // Sélectionner la nouvelle MP dans le select
  const sel = document.getElementById('mp_ingr');
  if(sel && data){
    for(let i = 0; i < sel.options.length; i++){
      if(sel.options[i].value === data.id){
        sel.selectedIndex = i;
        onMPChange();
        break;
      }
    }
  }

  notify('Matière première "' + nom + '" ajoutée ✓', 'gold');
}

// ── FILTRE STOCK ─────────────────────────────────
let stockNiveauxCache = {};

function filtrerStock(){
  const search = document.getElementById('stock-search')?.value.toLowerCase() || '';
  const rows = document.querySelectorAll('#stock-niveaux .stock-row');
  rows.forEach(row => {
    const nom = row.dataset.nom?.toLowerCase() || '';
    row.style.display = nom.includes(search) ? '' : 'none';
  });
}

// ── NOTIFICATION WHATSAPP STOCK BAS ───────────────
// Envoie l'alerte au numéro principal + DAF + Logistique (un onglet wa.me par destinataire)
async function verifierAlerteStock(){
  const S=await _fetchAllStockMp();
  if(!S)return;
  window._stockNiveaux=S;
  const niveaux=calcNiveaux(S);
  const alertes=[];
  mpEnAlerte(niveaux).forEach(([nom,qte])=>{
    const ingr=GP_INGREDIENTS.find(i=>i.nom===nom);
    const seuil=ingr?.seuil_alerte||200;
    if(qte<=0) alertes.push({nom,qte:0,statut:'ÉPUISÉ 🔴'});
    else if(qte<seuil) alertes.push({nom,qte:qte.toFixed(1),statut:'BAS 🟡'});
  });
  if(alertes.length===0){
    notify('✓ Tous les stocks sont OK','gold');
    return;
  }
  const cfg=GP_CONFIG||{};
  const normTel=t=>(t||'').replace(/[\s\-\+]/g,'').replace(/^00/,'').replace(/^228/,'');

  // Destinataires : numéro d'alerte (ou principal) + DAF + logistique
  const destinataires=[];
  const telPrincipal=normTel(cfg.tel_alerte_stock||cfg.telephone);
  if(telPrincipal) destinataires.push({tel:telPrincipal,libelle:cfg.tel_alerte_stock?'Alerte stock':'Principal'});

  const{data:M}=await SB.from('gp_membres').select('nom,role,telephone').eq('admin_id',GP_ADMIN_ID).in('role',['daf','logistique']).eq('actif',true);
  (M||[]).forEach(m=>{
    const t=normTel(m.telephone);
    if(t && !destinataires.find(d=>d.tel===t)) destinataires.push({tel:t,libelle:`${m.role.toUpperCase()} (${m.nom})`});
  });

  if(destinataires.length===0){
    notify('⚠ Aucun destinataire configuré (numéro principal ou DAF/logistique)','r');
    return;
  }

  const lignes=alertes.map(a=>`• ${a.nom} : ${a.qte} kg — ${a.statut}`).join('\n');
  const msg=encodeURIComponent(
    `⚠️ *Alerte Stock — ${cfg.nom_provenderie||'Provenderie'}*\n`+
    `📅 ${new Date().toLocaleDateString('fr-FR')} à ${new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}\n\n`+
    `${alertes.length} matière(s) en alerte :\n\n${lignes}\n\n`+
    `_Connectez-vous sur PROVENDA pour réapprovisionner._`
  );

  notify(`📲 Envoi alerte à ${destinataires.length} destinataire(s)...`,'gold');
  destinataires.forEach((d,i)=>{
    setTimeout(()=>window.open(`https://wa.me/228${d.tel}?text=${msg}`,'_blank'),i*400);
  });
}
