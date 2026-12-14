// ══════════════════════════════════════════════════
// PROVENDA — DASHBOARD KPI DRILL-DOWN
// Clic sur un KPI → modal détaillé avec table + PDF/Excel/WhatsApp
// ══════════════════════════════════════════════════

// Données du drill courant (utilisées par les exports + filtre)
window._kpiDrillData = { type:'', titre:'', rows:[], columns:[], total:0 };

function fermerKpiDrill(){
  document.getElementById('modal-kpi-drill').style.display = 'none';
  document.getElementById('kpi-drill-search').value = '';
}

// Dispatcher : route vers la fonction qui charge les détails selon le type
async function dashKpiDrill(type){
  document.getElementById('modal-kpi-drill').style.display = 'flex';
  document.getElementById('kpi-drill-content').innerHTML =
    '<div style="text-align:center;padding:30px;color:var(--textm)">⏳ Chargement…</div>';
  document.getElementById('kpi-drill-actions').innerHTML = '';
  document.getElementById('kpi-drill-footer').innerHTML = '';
  document.getElementById('kpi-drill-summary').innerHTML = '';
  switch(type){
    case 'ca':         await drillCA(); break;
    case 'encaisse':   await drillEncaisse(); break;
    case 'impayes':    await drillImpayes(); break;
    case 'impayes_total': await drillImpayes(true); break;
    case 'depenses':   await drillDepenses(); break;
    case 'lots':       await drillLots(); break;
    case 'ca_ferme':   await drillCAFerme(); break;
    case 'caisse':     await drillSoldeCaisse(); break;
    case 'dette_fourn':await drillDetteFournisseurs(); break;
    case 'alertes_mp': await drillAlertesMP(); break;
    case 'stock_mp':   await drillValeurStockMP(); break;
    case 'marge_mois': await drillMargeMois(); break;
    case 'marge_mp':   await drillMargeMP(); break;
    default: document.getElementById('kpi-drill-content').innerHTML = '<div>Type inconnu : '+type+'</div>';
  }
}

// ── DRILL : MARGE ESTIMÉE DU MOIS ──────────────────
// Détail par formule : ce qui rapporte, ce qui coûte, et surtout ce qui est
// vendu à perte. Coût théorique aux prix MP du jour — une vente n'étant pas
// rattachée à un lot, le coût réel de fabrication n'est pas récupérable.
async function drillMargeMois(){
  if(_drillReserveSiege()) return;
  document.getElementById('kpi-drill-titre').textContent = '📈 Marge estimée du mois par formule';
  const mois = new Date().toISOString().slice(0,7);
  const debut = mois + '-01';
  const fin = (function(){ const [y,m]=mois.split('-').map(Number); return mois+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0'); })();

  const { data: V } = await _lirePages(()=>SB.from('gp_ventes').select('id')
    .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',debut).lte('date',fin),'Ventes');
  const ids = (V||[]).map(v=>v.id);
  const lignes = [];
  for(let i=0;i<ids.length;i+=200){
    const { data } = await SB.from('gp_ventes_lignes')
      .select('formule_nom,quantite,montant_ligne,type_produit,ingredient_id,cout_unitaire')
      .in('vente_id', ids.slice(i,i+200));
    if(data) lignes.push(...data);
  }

  const par = {};
  let exclues = 0, caExclu = 0;
  const sansPrix = new Set();
  lignes.forEach(l => {
    const c = (typeof coutLigneVente==='function') ? coutLigneVente(l) : null;
    const montant = Number(l.montant_ligne||0);
    if(!c){ exclues++; caExclu += montant; return; }
    const k = l.formule_nom || '—';
    if(!par[k]) par[k] = { nom:k, kg:0, ca:0, cout:0 };
    par[k].kg += Number(l.quantite||0);
    par[k].ca += montant;
    par[k].cout += c.cout;
    (c.sansPrix||[]).forEach(x => sansPrix.add(x));
  });
  const rows = Object.values(par).map(r => ({
    ...r, marge: r.ca - r.cout,
    margeKg: r.kg > 0 ? (r.ca - r.cout) / r.kg : 0,
    taux: r.ca > 0 ? ((r.ca - r.cout) / r.ca) * 100 : 0
  })).sort((a,b) => a.marge - b.marge);

  const totCA = rows.reduce((s,r)=>s+r.ca,0);
  const totMarge = rows.reduce((s,r)=>s+r.marge,0);
  const perte = rows.filter(r => r.marge < 0);

  document.getElementById('kpi-drill-summary').innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:'
    + (totMarge>=0?'rgba(34,197,94,.08)':'rgba(239,68,68,.08)') + ';border-radius:8px">'
    + '<span>CA ' + fmt(Math.round(totCA)) + ' F sur ' + rows.length + ' formule(s)</span>'
    + '<b style="font-size:14px;color:' + (totMarge>=0?'var(--green)':'var(--red)') + '">'
    + fmt(Math.round(totMarge)) + ' F · ' + (totCA>0?((totMarge/totCA)*100).toFixed(1):0) + ' %</b></div>'
    + (perte.length ? '<div style="font-size:11px;color:var(--red);margin-top:6px">🚨 Vendues à perte ce mois : '
        + perte.map(r=>r.nom).join(', ') + '</div>' : '')
    + (sansPrix.size ? '<div style="font-size:11px;color:var(--gold);margin-top:4px">⚠ MP sans prix comptées à 0 F : '
        + [...sansPrix].join(', ') + ' — marge surévaluée</div>' : '')
    + (exclues ? '<div style="font-size:11px;color:var(--textm);margin-top:4px">' + exclues
        + ' ligne(s) sans coût de revient exclue(s) du calcul (ferme, prestation, véto) — '
        + fmt(Math.round(caExclu)) + ' F de CA</div>' : '');

  _renderKpiTable([
    {label:'Formule',key:'nom'},
    {label:'Kg vendus',align:'num',render:r=>fmt(Math.round(r.kg))},
    {label:'CA (F)',align:'num',render:r=>fmt(Math.round(r.ca))},
    {label:'Coût estimé (F)',align:'num',render:r=>fmt(Math.round(r.cout))},
    {label:'Marge (F)',align:'num',render:r=>'<span style="color:'+(r.marge>=0?'var(--green)':'var(--red)')+';font-weight:700">'+fmt(Math.round(r.marge))+'</span>'},
    {label:'Marge/kg',align:'num',render:r=>fmt(Math.round(r.margeKg))},
    {label:'Taux',align:'num',render:r=>r.taux.toFixed(1)+' %'}
  ], rows, 'MARGE TOTALE ESTIMÉE', fmt(Math.round(totMarge))+' F');
}

// ── DRILL : MARGE SUR MATIÈRES PREMIÈRES ───────────
// Deux lectures dans un seul écran : la marge PAR MATIÈRE (qu'est-ce qui
// rapporte), puis VENTE PAR VENTE (qui a vendu quoi, à quel prix, avec quelle
// marge). C'est la seconde qui permet de remonter à une vente précise.
//
// ⚠️ Le coût vient de `cout_unitaire`, figé sur la ligne au moment de vendre.
// Les ventes antérieures à cet enregistrement n'en ont pas : leur coût est
// repris au prix du jour et la ligne est marquée « ≈ ». Un total qui contient
// beaucoup de « ≈ » se lit avec précaution — on le dit plutôt que de lisser.
async function drillMargeMP(){
  if(_drillReserveSiege()) return;
  document.getElementById('kpi-drill-titre').textContent = '🌾 Marge sur matières premières — ce mois';

  const mois  = new Date().toISOString().slice(0,7);
  const debut = mois + '-01';
  const fin   = (function(){ const [y,m]=mois.split('-').map(Number); return mois+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0'); })();

  const { data: V } = await _lirePages(()=>{
    let q = SB.from('gp_ventes').select('id,date,client_nom,point_vente')
      .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',debut).lte('date',fin);
    return (typeof _drillScopePV === 'function') ? _drillScopePV(q) : q;
  },'Ventes');
  const ventes = {};
  (V||[]).forEach(v => { ventes[v.id] = v; });
  const ids = Object.keys(ventes);

  const lignes = [];
  for(let i=0;i<ids.length;i+=200){
    const { data } = await SB.from('gp_ventes_lignes')
      .select('vente_id,formule_nom,quantite,montant_ligne,type_produit,ingredient_id,cout_unitaire')
      .in('vente_id', ids.slice(i,i+200)).eq('type_produit','mp');
    if(data) lignes.push(...data);
  }

  if(!lignes.length){
    document.getElementById('kpi-drill-content').innerHTML =
      '<div style="color:var(--textm);font-size:12px">Aucune vente de matière première ce mois.</div>';
    return;
  }

  // Une ligne par VENTE, enrichie de son coût et de sa marge.
  const detail = lignes.map(l => {
    const v = ventes[l.vente_id] || {};
    const c = (typeof coutLigneVente === 'function') ? coutLigneVente(l) : null;
    const qte = Number(l.quantite||0);
    const ca  = Number(l.montant_ligne||0);
    const cout = c ? c.cout : 0;
    return {
      date: v.date || '—',
      client: v.client_nom || '—',
      nom: l.formule_nom || '—',
      qte, ca, cout,
      marge: ca - cout,
      pvKg: qte > 0 ? ca / qte : 0,
      coutKg: qte > 0 ? cout / qte : 0,
      estime: !!(c && c.estime),
      sansCout: !c || !(c.cout > 0)
    };
  }).sort((a,b) => a.marge - b.marge);   // les pires d'abord : c'est ce qu'on veut voir

  const totCA    = detail.reduce((s,r)=>s+r.ca,0);
  const totCout  = detail.reduce((s,r)=>s+r.cout,0);
  const totMarge = totCA - totCout;
  const nbEstim  = detail.filter(r=>r.estime).length;
  const perte    = detail.filter(r=>r.marge < 0);

  // Résumé par matière — le « qu'est-ce qui rapporte ».
  const par = {};
  detail.forEach(r => {
    if(!par[r.nom]) par[r.nom] = { nom:r.nom, kg:0, ca:0, cout:0, n:0 };
    par[r.nom].kg += r.qte; par[r.nom].ca += r.ca; par[r.nom].cout += r.cout; par[r.nom].n++;
  });
  const parMat = Object.values(par)
    .map(r => ({ nom:r.nom, kg:r.kg, ca:r.ca, cout:r.cout, n:r.n,
                 marge: r.ca - r.cout, taux: r.ca>0 ? ((r.ca-r.cout)/r.ca)*100 : 0 }))
    .sort((a,b) => a.marge - b.marge);

  const avert = [];
  if(perte.length) avert.push('<div style="font-size:11px;color:var(--red);margin-top:6px">🚨 '
    + perte.length + ' vente(s) à perte : '
    + [...new Set(perte.map(r=>r.nom))].join(', ') + '</div>');
  if(nbEstim) avert.push('<div style="font-size:11px;color:var(--gold);margin-top:4px">≈ '
    + nbEstim + ' ligne(s) antérieure(s) à l&rsquo;enregistrement du coût : coût repris au prix '
    + 'd&rsquo;achat du JOUR, pas à celui de la vente.</div>');

  document.getElementById('kpi-drill-summary').innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:'
    + (totMarge>=0?'rgba(34,197,94,.08)':'rgba(239,68,68,.08)') + ';border-radius:8px">'
    + '<span>' + detail.length + ' vente(s) · ' + parMat.length + ' matière(s) · CA '
    + fmt(Math.round(totCA)) + ' F</span>'
    + '<b style="font-size:14px;color:' + (totMarge>=0?'var(--green)':'var(--red)') + '">'
    + fmt(Math.round(totMarge)) + ' F · ' + (totCA>0?((totMarge/totCA)*100).toFixed(1):0) + ' %</b></div>'
    + avert.join('')
    + '<div style="font-size:11px;color:var(--textm);margin-top:8px;font-weight:700">Par matière</div>'
    + '<div style="overflow-x:auto"><table class="tbl" style="font-size:10.5px;margin-top:4px">'
    + '<thead><tr><th>Matière</th><th class="num">Ventes</th><th class="num">Kg</th>'
    + '<th class="num">CA</th><th class="num">Marge</th><th class="num">Taux</th></tr></thead><tbody>'
    + parMat.map(r => '<tr><td>' + r.nom + '</td><td class="num">' + r.n + '</td><td class="num">'
        + fmt(Math.round(r.kg)) + '</td><td class="num">' + fmt(Math.round(r.ca)) + '</td>'
        + '<td class="num" style="color:' + (r.marge>=0?'var(--green)':'var(--red)') + ';font-weight:700">'
        + fmt(Math.round(r.marge)) + '</td><td class="num">' + r.taux.toFixed(1) + ' %</td></tr>').join('')
    + '</tbody></table></div>';

  _renderKpiTable([
    {label:'Date',key:'date'},
    {label:'Client',key:'client'},
    {label:'Matière',render:r=>r.nom + (r.estime?' <span title="coût repris au prix du jour" style="color:var(--gold)">≈</span>':'')},
    {label:'Kg',align:'num',render:r=>fmt(Math.round(r.qte))},
    {label:'Vendu F/kg',align:'num',render:r=>fmt(Math.round(r.pvKg))},
    {label:'Coût F/kg',align:'num',render:r=>r.sansCout?'<span style="color:var(--red)">?</span>':fmt(Math.round(r.coutKg))},
    {label:'CA (F)',align:'num',render:r=>fmt(Math.round(r.ca))},
    {label:'Marge (F)',align:'num',render:r=>'<span style="color:'+(r.marge>=0?'var(--green)':'var(--red)')+';font-weight:700">'+fmt(Math.round(r.marge))+'</span>'}
  ], detail, 'MARGE TOTALE SUR MATIÈRES', fmt(Math.round(totMarge))+' F');
}

// ── DRILL : VALEUR DU STOCK MP ─────────────────────
async function drillValeurStockMP(){
  if(_drillReserveSiege()) return;
  document.getElementById('kpi-drill-titre').textContent = '🌾 Valeur du stock matières premières';
  const S = await _fetchAllStockMp();
  const niveaux = (typeof calcNiveaux==='function')?calcNiveaux(S||[]):{};
  const ingrs = (typeof GP_INGREDIENTS!=='undefined')?GP_INGREDIENTS:[];
  // Seuls les libellés ayant une fiche MP : gp_stock_mp porte aussi les produits
  // finis envoyés en distribution.
  const lignes = Object.entries(niveaux).map(([nom,n])=>{
    const ingr = ingrs.find(i=>i.nom===nom);
    if(!ingr) return null;
    const prix = Number(ingr.prix_actuel||0);
    return { nom, kg:n, prix, valeur: n>0 ? n*prix : 0 };
  }).filter(Boolean).filter(r=>r.kg!==0).sort((a,b)=>b.valeur-a.valeur);

  const total     = lignes.reduce((s,r)=>s+r.valeur,0);
  const sansPrix  = lignes.filter(r=>r.kg>0 && r.prix<=0);
  const negatifs  = lignes.filter(r=>r.kg<0);
  const totalKg   = lignes.filter(r=>r.kg>0).reduce((s,r)=>s+r.kg,0);

  document.getElementById('kpi-drill-summary').innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(34,197,94,.08);border-radius:8px">
       <span>${lignes.filter(r=>r.kg>0).length} MP en stock · ${fmt(Math.round(totalKg))} kg</span>
       <b style="font-size:14px;color:var(--gold)">${fmt(Math.round(total))} F</b></div>`
    + (sansPrix.length?`<div style="font-size:11px;color:var(--gold);margin-top:6px">⚠ ${sansPrix.length} MP sans prix comptée${sansPrix.length>1?'s':''} pour 0 F : ${sansPrix.map(r=>r.nom).join(', ')} — la valeur réelle est plus élevée.</div>`:'')
    + (negatifs.length?`<div style="font-size:11px;color:var(--red);margin-top:4px">⚠ ${negatifs.length} stock${negatifs.length>1?'s':''} négatif${negatifs.length>1?'s':''} (non valorisé${negatifs.length>1?'s':''}) : ${negatifs.map(r=>r.nom).join(', ')}.</div>`:'');

  _renderKpiTable([
    {label:'Matière première',key:'nom'},
    {label:'Stock (kg)',align:'num',render:r=>`<span style="color:${r.kg<0?'var(--red)':'inherit'};font-weight:${r.kg<0?'700':'400'}">${fmt(Math.round(r.kg))}</span>`},
    {label:'Prix/kg',align:'num',render:r=>r.prix>0?fmt(r.prix)+' F':'<span style="color:var(--gold)">⚠ 0</span>'},
    {label:'Valeur (F)',align:'num',render:r=>r.valeur>0?fmt(Math.round(r.valeur)):'—'}
  ], lignes, 'VALEUR TOTALE DU STOCK MP', fmt(Math.round(total))+' F');
}

// ── DRILL : SOLDE CAISSE TOTAL ─────────────────────
async function drillSoldeCaisse(){
  document.getElementById('kpi-drill-titre').textContent = '💵 Détail des caisses';
  const {data:C} = await SB.from('gp_caisses').select('*').eq('admin_id',GP_ADMIN_ID).eq('actif',true).order('type').order('nom');
  let caisses = C||[];
  // Cloisonnement PDV : un membre scopé ne voit que les caisses de son périmètre (+ sans PDV)
  if(typeof appartientAuPDV==='function'){
    caisses = caisses.filter(c=> appartientAuPDV(c.point_vente));
  }
  const M = await _fetchAllMvtsCaisse();
  const soldes = {};
  caisses.forEach(c=>{ soldes[c.id]=Number(c.solde_initial||0); });
  (M||[]).forEach(m=>{
    if(m.type==='entree' && soldes[m.caisse_id]!==undefined) soldes[m.caisse_id]+=Number(m.montant||0);
    if(m.type==='sortie' && soldes[m.caisse_id]!==undefined) soldes[m.caisse_id]-=Number(m.montant||0);
    if(m.type==='ajustement' && soldes[m.caisse_id]!==undefined) soldes[m.caisse_id]+=Number(m.montant||0);
    if(m.type==='transfert' && m.statut_transfert!=='refuse'){
      if(soldes[m.caisse_id]!==undefined) soldes[m.caisse_id]-=Number(m.montant||0);
      if(m.caisse_dest_id && soldes[m.caisse_dest_id]!==undefined) soldes[m.caisse_dest_id]+=Number(m.montant||0);
    }
  });
  const total = Object.values(soldes).reduce((s,v)=>s+v,0);
  const rows = caisses.map(c=>({
    nom: (c.type==='banque'?'🏦 ':c.type==='mobile_money'?'📱 ':'💵 ')+c.nom,
    pdv: c.point_vente||'Siège',
    solde_initial: fmt(c.solde_initial||0)+' F',
    solde_actuel: fmt(soldes[c.id]||0)+' F'
  }));
  document.getElementById('kpi-drill-summary').innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(232,197,71,.08);border-radius:8px"><span>Total trésorerie</span><b style="font-size:18px;color:var(--gold)">${fmt(total)} F</b></div>`;
  _renderKpiTable([
    {label:'Caisse',key:'nom'},
    {label:'PDV',key:'pdv'},
    {label:'Solde initial',key:'solde_initial',align:'num'},
    {label:'Solde actuel',key:'solde_actuel',align:'num',style:'color:var(--gold);font-weight:700'},
  ], rows, '', '');
  document.getElementById('kpi-drill-actions').innerHTML =
    `<button class="btn btn-out btn-sm" onclick="document.getElementById('modal-kpi-drill').style.display='none';showGP('caisse')">🔗 Page Caisse</button>`;
}

// ── DRILL : DETTE FOURNISSEURS ─────────────────────
async function drillDetteFournisseurs(){
  if(_drillReserveSiege()) return;
  document.getElementById('kpi-drill-titre').textContent = '🏢 Dette fournisseurs';
  const {data:A} = await _lirePages(()=>SB.from('gp_achats').select('id,fournisseur_nom,date_commande,ref,montant_total,montant_paye,condition_paiement').eq('admin_id',GP_ADMIN_ID).gt('montant_total',0).order('date_commande',{ascending:false}),'Dette fournisseurs');
  const dettes = (A||[]).filter(a=>Number(a.montant_total||0) > Number(a.montant_paye||0));
  const totalDette = dettes.reduce((s,a)=>s+(Number(a.montant_total||0)-Number(a.montant_paye||0)),0);
  document.getElementById('kpi-drill-summary').innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(239,68,68,.08);border-radius:8px"><span>${dettes.length} achat(s) non soldé(s)</span><b style="font-size:18px;color:var(--red)">${fmt(totalDette)} F à payer</b></div>`;
  _renderKpiTable([
    {label:'Date',key:'date_commande'},
    {label:'Fournisseur',key:'fournisseur_nom'},
    {label:'Réf',key:'ref'},
    {label:'Total',align:'num',render:r=>fmt(r.montant_total||0)+' F'},
    {label:'Payé',align:'num',render:r=>`<span style="color:var(--green)">${fmt(r.montant_paye||0)} F</span>`},
    {label:'Reste',align:'num',render:r=>`<span style="color:var(--red);font-weight:700">${fmt((r.montant_total||0)-(r.montant_paye||0))} F</span>`}
  ], dettes, 'TOTAL DÛ', `<span style="color:var(--red)">${fmt(totalDette)} F</span>`);
  document.getElementById('kpi-drill-actions').innerHTML =
    `<button class="btn btn-out btn-sm" onclick="document.getElementById('modal-kpi-drill').style.display='none';showGP('paiements_mp')">🔗 Paiements MP</button>`;
}

// ── DRILL : ALERTES STOCK MP ───────────────────────
async function drillAlertesMP(){
  if(_drillReserveSiege()) return;
  document.getElementById('kpi-drill-titre').textContent = '⚠ Alertes stock MP';
  const S = await _fetchAllStockMp();
  const stock = S||[];
  const niveaux = (typeof calcNiveaux==='function')?calcNiveaux(stock):{};
  const ingrs = (typeof GP_INGREDIENTS!=='undefined')?GP_INGREDIENTS:[];
  const alertes = mpEnAlerte(niveaux).map(([nom,n])=>{
    const ingr = ingrs.find(i=>i.nom===nom);
    const seuil = ingr?.seuil_alerte || 200;
    return { nom, stock_actuel: n, seuil, manque: Math.max(0, seuil-n), prix: Number(ingr?.prix_actuel||0) };
  }).sort((a,b)=>a.stock_actuel-b.stock_actuel);
  const valeurManque = alertes.reduce((s,a)=>s+a.manque*a.prix,0);
  document.getElementById('kpi-drill-summary').innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(239,68,68,.08);border-radius:8px"><span>${alertes.length} MP sous seuil critique</span><b style="font-size:14px;color:var(--gold)">≈ ${fmt(valeurManque)} F à réapprovisionner</b></div>`;
  _renderKpiTable([
    {label:'Matière première',key:'nom'},
    {label:'Stock actuel (kg)',align:'num',render:r=>`<span style="color:var(--red);font-weight:700">${fmt(r.stock_actuel)}</span>`},
    {label:'Seuil',align:'num',render:r=>fmt(r.seuil)},
    {label:'Manque',align:'num',render:r=>fmt(r.manque)+' kg'},
    {label:'Valeur (F)',align:'num',render:r=>fmt(r.manque*r.prix)}
  ], alertes, 'VALEUR TOTALE À RÉAPPRO.', fmt(valeurManque)+' F');
  document.getElementById('kpi-drill-actions').innerHTML =
    `<button class="btn btn-out btn-sm" onclick="document.getElementById('modal-kpi-drill').style.display='none';showGP('stock')">🔗 Stock MP</button>
     <button class="btn btn-out btn-sm" onclick="document.getElementById('modal-kpi-drill').style.display='none';showGP('achats')">🔗 Achats MP</button>`;
}

// Cloisonnement PDV : un membre scopé ne voit le détail que de SON périmètre
function _drillScopePV(q){
  return (typeof scopeQueryPDV==='function') ? scopeQueryPDV(q) : q;
}
// Défense en profondeur : les drills « production / réseau » (lots, dette fournisseurs,
// stock MP) sont réservés au siège / principal / admin. Un PDV réel scopé est refusé,
// même en appel direct (console) — les KPI correspondants lui sont déjà masqués.
function _drillReserveSiege(){
  const scoped = (typeof estCloisonnePDV==='function' && estCloisonnePDV()
    && typeof GP_POINT_VENTE!=='undefined' && !!GP_POINT_VENTE);
  if(!scoped) return false;
  const t=document.getElementById('kpi-drill-titre'); if(t) t.textContent='🔒 Accès restreint';
  const s=document.getElementById('kpi-drill-summary'); if(s) s.innerHTML='<div style="color:var(--textm);padding:10px">Donnée réservée au siège.</div>';
  const tb=document.getElementById('kpi-drill-tbody'); if(tb) tb.innerHTML='';
  const a=document.getElementById('kpi-drill-actions'); if(a) a.innerHTML='';
  return true;
}

// Helper : filtrer les périodes (mois courant)
function _moisRangeCe(){
  const m = thisMonth(); // "2026-06"
  return {debut: m+'-01', fin: _finMoisDrill(m), label:'mois courant ('+m+')'};
}
function _finMoisDrill(m){
  const [y, mo] = m.split('-').map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  return `${y}-${String(mo).padStart(2,'0')}-${String(lastDay).padStart(2,'0')}`;
}

// Helper : rendre le tableau (générique)
function _renderKpiTable(columns, rows, totalLabel, totalValue){
  let html = `<table class="tbl" style="font-size:11px;width:100%">
    <thead><tr>${columns.map(c=>`<th class="${c.align==='num'?'num':''}">${c.label}</th>`).join('')}</tr></thead>
    <tbody id="kpi-drill-tbody">
    ${rows.map(r=>`<tr>${columns.map(c=>`<td class="${c.align==='num'?'num':''}" style="${c.style||''}">${c.render?c.render(r):r[c.key]||'—'}</td>`).join('')}</tr>`).join('')}
    </tbody>
    ${totalLabel?`<tfoot><tr style="font-weight:700;background:rgba(232,197,71,.08)"><td colspan="${columns.length-1}">${totalLabel}</td><td class="num" style="color:var(--gold)">${totalValue}</td></tr></tfoot>`:''}
  </table>`;
  document.getElementById('kpi-drill-content').innerHTML = html;
}

// Filtre la table (recherche)
function filtrerKpiDrillTable(){
  const q = document.getElementById('kpi-drill-search').value.toLowerCase().trim();
  const tbody = document.getElementById('kpi-drill-tbody');
  if(!tbody) return;
  Array.from(tbody.querySelectorAll('tr')).forEach(tr=>{
    const txt = tr.textContent.toLowerCase();
    tr.style.display = (!q || txt.includes(q)) ? '' : 'none';
  });
}

// ── 1. CA (Ventes du mois) ─────────────────────────
async function drillCA(){
  const {debut, fin} = _moisRangeCe();
  const{data:V}=await _lirePages(()=>_drillScopePV(SB.from('gp_ventes').select('*')
    .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',debut).lte('date',fin)
    .order('date',{ascending:false})),'Ventes');
  const ventes = V||[];
  const total = ventes.reduce((s,v)=>s+Number(v.montant_total||0),0);

  document.getElementById('kpi-drill-titre').textContent = `💰 CA Provenderie — ${ventes.length} ventes`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:var(--gold);font-size:18px">${fmt(total)} F</b> de chiffre d'affaires sur le mois courant`;

  const cols = [
    {key:'date', label:'Date'},
    {key:'client_nom', label:'Client'},
    {key:'formule_nom', label:'Produits', render:r=>r.formule_nom||'—'},
    {key:'montant_total', label:'Total', align:'num', style:'color:var(--gold);font-weight:700', render:r=>fmt(r.montant_total||0)+' F'},
    {key:'statut_paiement', label:'Statut', render:r=>`<span class="badge ${r.statut_paiement==='paye'?'bdg-g':r.statut_paiement==='partiel'?'bdg-gold':'bdg-r'}" style="font-size:9px">${r.statut_paiement||'—'}</span>`}
  ];
  _renderKpiTable(cols, ventes, `TOTAL — ${ventes.length} ventes`, fmt(total)+' F');
  _renderKpiFooter('Voir la page Ventes complète', "showGP('ventes');fermerKpiDrill();");

  window._kpiDrillData = { type:'ca', titre:'CA Provenderie', rows:ventes, columns:cols, total };
}

// ── 2. ENCAISSÉ (paiements reçus) ──────────────────
async function drillEncaisse(){
  const {debut, fin} = _moisRangeCe();
  const{data:V}=await _lirePages(()=>_drillScopePV(SB.from('gp_ventes').select('*')
    .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',debut).lte('date',fin)
    .gt('montant_paye',0).order('date',{ascending:false})),'Ventes');
  const ventes = V||[];
  const total = ventes.reduce((s,v)=>s+Number(v.montant_paye||0),0);

  document.getElementById('kpi-drill-titre').textContent = `✓ Encaissé — ${ventes.length} paiements`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:var(--green);font-size:18px">${fmt(total)} F</b> réellement encaissé sur le mois`;

  const cols = [
    {key:'date', label:'Date'},
    {key:'client_nom', label:'Client'},
    {key:'montant_total', label:'Total vente', align:'num', render:r=>fmt(r.montant_total||0)+' F'},
    {key:'montant_paye', label:'Payé', align:'num', style:'color:var(--green);font-weight:700', render:r=>fmt(r.montant_paye||0)+' F'},
    {key:'statut_paiement', label:'Statut', render:r=>`<span class="badge ${r.statut_paiement==='paye'?'bdg-g':'bdg-gold'}" style="font-size:9px">${r.statut_paiement||'—'}</span>`}
  ];
  _renderKpiTable(cols, ventes, `TOTAL ENCAISSÉ`, fmt(total)+' F');
  _renderKpiFooter('Voir la page Caisse', "showGP('caisse');fermerKpiDrill();");

  window._kpiDrillData = { type:'encaisse', titre:'Encaissé Provenderie', rows:ventes, columns:cols, total };
}

// ── IMPAYÉS : LA COLLECTE, PARTAGÉE ────────────────────────────
// Le tableau de bord ET la page Impayés lisent CECI. Deux collectes séparées
// donneraient deux totaux différents de la MÊME dette, et on ne saurait plus
// lequel croire. Une seule vérité, deux affichages.
async function collecterImpayes(toutePeriode){
  const {debut, fin} = _moisRangeCe();
  // Toutes les ventes non soldées, page par page.
  const{data:V}=await _lirePages(()=>{
    let q = SB.from('gp_ventes').select('*')
      .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null)
      .in('statut_paiement',['partiel','impaye']).order('date',{ascending:false});
    if(!toutePeriode) q = q.gte('date',debut).lte('date',fin);
    return _drillScopePV(q);
  },'Liste des impayés');
  const ventes = (V||[]).map(v=>{
    v._reste = Math.max(0, Number(v.montant_total||0) - Number(v.montant_paye||0));
    return v;
  }).filter(v=>v._reste > 0);
  const total = ventes.reduce((s,v)=>s+v._reste,0);

  // Numéros clients : par client_id OU par nom normalisé ; repli sur la vente
  const _norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]/g,'');
  const idMap={}, nameMap={};
  try{
    const{data:cli}=await SB.from('gp_clients').select('id,nom,telephone').eq('admin_id',GP_ADMIN_ID);
    (cli||[]).forEach(c=>{ idMap[c.id]=c; const k=_norm(c.nom); if(k && c.telephone) nameMap[k]=c; });
  }catch(e){}
  const _resolveCli=(r)=> idMap[r.client_id] || nameMap[_norm(r.client_nom)] || null;

  // Agrégation par CLIENT : un débiteur = total dû + détail de ses factures
  const byCli = {};
  ventes.forEach(v=>{
    const c=_resolveCli(v);
    v._tel=(c?c.telephone:'') || v.telephone || v.client_tel || v.tel || '';
    v._cnom=c?.nom||v.client_nom||'';
    const key = v.client_id || ('nom:'+_norm(v.client_nom));
    v._cliKey = key;
    if(!byCli[key]) byCli[key]={ nom:v._cnom, tel:v._tel, total:0, lignes:[] };
    if(!byCli[key].tel && v._tel) byCli[key].tel=v._tel;
    if(!byCli[key].nom && v._cnom) byCli[key].nom=v._cnom;
    byCli[key].total += v._reste;
    byCli[key].lignes.push({ date:v.date, formule:v.formule_nom, reste:v._reste });
  });
  window._kpiDrillDebiteurs = byCli;
  const nbAvecTel = Object.values(byCli).filter(d=>d.tel).length;

  // ── DETTES PDV (livraisons à crédit non payées) — créances unifiées ──
  // Une livraison "vente_gros" non réglée à un PDV (ex. VPS) = dette du PDV.
  // Les transferts internes (vers le principal) sont exclus (_livInterne).
  let totalLiv = 0, nbLiv = 0;
  try{
    if(typeof GP_PDV_LIST==='undefined' || !GP_PDV_LIST || !GP_PDV_LIST.length){
      const{data:_pv}=await SB.from('gp_points_vente').select('id,nom,type_pdv').eq('admin_id',GP_ADMIN_ID);
      GP_PDV_LIST=_pv||[];
    }
    const{data:LV}=await _lirePages(()=>{
    let ql=SB.from('gp_livraisons_pdv').select('*').eq('admin_id',GP_ADMIN_ID)
      .in('statut_paiement',['impaye','partiel']);
    // Scope : un PDV réel ne voit que ce QU'IL a livré (sa créance) ; admin/siège = tout.
    if(typeof estCloisonnePDV==='function' && estCloisonnePDV() && typeof GP_POINT_VENTE!=='undefined' && GP_POINT_VENTE){
      ql = ql.eq('pdv_source_nom', GP_POINT_VENTE);
    }
    return ql;
    },'Livraisons impayées');
    (LV||[]).forEach(l=>{
      if(l.type_relation!=='vente_gros') return;
      if(typeof _livInterne==='function' && _livInterne(l)) return;
      const reste=Math.max(0, Number(l.montant_total||0)-Number(l.montant_paye||0));
      if(reste<=0) return;
      const d=l.date_livraison||l.date||'';
      if(!toutePeriode && d && (d<debut || d>fin)) return;
      totalLiv += reste; nbLiv++;
      ventes.push({ id:l.id, _isLiv:true, date:d,
        client_nom:l.pdv_dest_nom||'PDV', point_vente:l.pdv_source_nom||null,
        montant_total:Number(l.montant_total||0), montant_paye:Number(l.montant_paye||0),
        _reste:reste, _tel:'' });
    });
  }catch(e){}
  const totalGlobal = total + totalLiv;
  return { ventes, byCli, total, totalLiv, nbLiv, nbAvecTel, totalGlobal };
}

// ── 3. IMPAYÉS (dettes clients) — l'affichage du tableau de bord ────────
async function drillImpayes(toutePeriode){
  const _D = await collecterImpayes(toutePeriode);
  const { ventes, byCli, totalLiv, nbLiv, nbAvecTel, totalGlobal } = _D;

  document.getElementById('kpi-drill-titre').textContent = `⚠ Impayés${toutePeriode?' (tous mois)':''} — ${ventes.length-nbLiv} factures${nbLiv?` + ${nbLiv} livraison(s) PDV`:''} · ${Object.keys(byCli).length} client(s)`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:var(--red);font-size:18px">${fmt(totalGlobal)} F</b> à recouvrer${toutePeriode?' au total (toutes périodes)':' sur le mois'}${nbLiv?` <span style="font-size:11px;color:var(--textm)">(dont ${fmt(totalLiv)} F de livraisons PDV)</span>`:''}`;
  document.getElementById('kpi-drill-actions').innerHTML = nbAvecTel
    ? `<button class="btn btn-g" onclick="relancerTousImpayes()" style="background:#25D366;color:#FFF;border:none">📞 Relancer ${nbAvecTel} client(s) par WhatsApp</button>`
    : '';

  const cols = [
    {key:'date', label:'Date'},
    {key:'client_nom', label:'Client', render:r=> r._isLiv
      ? `<div style="font-weight:600">🚚 ${r.client_nom||'PDV'}</div><div style="font-size:9px;color:var(--textm)">Livraison à crédit</div>${typeof pvBadgeHtml==='function'?'<div style="margin-top:3px">'+pvBadgeHtml(r.point_vente||'Production')+'</div>':''}`
      : `<div style="font-weight:600">${r.client_nom||'—'}</div><div style="font-size:9px;color:var(--textm)">${r._tel||'(sans tél)'}</div>${typeof pvBadgeHtml==='function'?'<div style="margin-top:3px">'+pvBadgeHtml(r.point_vente||'Production')+'</div>':''}`},
    {key:'montant_total', label:'Total', align:'num', render:r=>fmt(r.montant_total||0)+' F'},
    {key:'montant_paye', label:'Payé', align:'num', style:'color:var(--green)', render:r=>fmt(r.montant_paye||0)+' F'},
    {key:'_reste', label:'Reste dû', align:'num', style:'color:var(--red);font-weight:700', render:r=>fmt(r._reste||0)+' F'},
    {key:'_action', label:'', render:r=> r._isLiv
      ? `<button class="btn btn-out btn-sm" style="padding:4px 8px" onclick="(typeof fermerKpiDrill==='function'&&fermerKpiDrill());showGP('distribution')" title="Encaisser dans Distribution">📦</button>`
      : (r._tel ? `<button class="btn btn-g btn-sm" style="background:#25D366;color:#fff;border:none;padding:4px 8px" onclick="relancerImpayeWA('${r.id}')" title="Relancer ce client (total + détail)">📞</button>` : '')}
  ];
  _renderKpiTable(cols, ventes, `TOTAL DÛ`, fmt(totalGlobal)+' F');
  _renderKpiFooter('Voir Suivi & Appels', "showGP('suivi');fermerKpiDrill();");
  window._kpiDrillData = { type:'impayes', titre:'Impayés du mois', rows:ventes, columns:cols, total:totalGlobal };
}

// Message de relance agrégé : total dû + détail des factures du client
function _msgRelanceDeb(d){
  const prov = GP_CONFIG?.nom_provenderie || 'SADARI';
  let detail = (d.lignes||[]).slice(0,8).map(l=>`• ${l.date||''}${l.formule?' '+l.formule:''} : ${fmt(l.reste)} F`).join('\n');
  if((d.lignes||[]).length>8) detail += `\n• … (+${d.lignes.length-8} autres)`;
  return `🌾 Bonjour ${d.nom||''},\n\n` +
         `Petit rappel amical : votre solde à régler chez ${prov} est de *${fmt(d.total)} F*.\n\n` +
         `Détail :\n${detail}\n\n` +
         `Quand pouvez-vous passer pour le règlement ? Merci 🙏`;
}
function _ouvrirWADeb(d){
  const tel=(d.tel||'').replace(/[^0-9]/g,''); if(!tel) return false;
  const p=(typeof detecterPays==='function')?detecterPays(tel):{numero_whatsapp:tel};
  window.open('https://wa.me/'+p.numero_whatsapp+'?text='+encodeURIComponent(_msgRelanceDeb(d)),'_blank');
  return true;
}
// Relancer UN client (depuis sa ligne) — message agrégé total + détail
function relancerImpayeWA(venteId){
  const r=(window._kpiDrillData?.rows||[]).find(x=>String(x.id)===String(venteId));
  const d = r && window._kpiDrillDebiteurs?.[r._cliKey];
  if(!d){ notify('Client introuvable','r'); return; }
  if(!_ouvrirWADeb(d)) notify('Pas de téléphone pour '+(d.nom||'ce client'),'r');
}
// Relancer TOUS : 1 onglet par client (synchrone → autoriser les pop-ups)
function relancerTousImpayes(){
  const debs = Object.values(window._kpiDrillDebiteurs||{}).filter(d=>d.tel);
  if(!debs.length){ notify('Aucun client avec téléphone','r'); return; }
  if(!confirm(`Ouvrir ${debs.length} fenêtre(s) WhatsApp (1 par client) ?\n\n⚠ Autorise les pop-ups pour ce site, sinon le navigateur n'en ouvrira qu'une. Sinon, utilise le bouton 📞 ligne par ligne.`)) return;
  let n=0; debs.forEach(d=>{ if(_ouvrirWADeb(d)) n++; });
  if(n>1) notify(n+' fenêtres WhatsApp ouvertes ✓','gold');
}

// ── 4. DÉPENSES ────────────────────────────────────
async function drillDepenses(){
  const {debut, fin} = _moisRangeCe();
  const{data:D}=await _lirePages(()=>_drillScopePV(SB.from('gp_depenses').select('*')
    .eq('admin_id',GP_ADMIN_ID).gte('date',debut).lte('date',fin)),'Dépenses')
    .order('date',{ascending:false});
  const dep = D||[];
  const total = dep.reduce((s,d)=>s+Number(d.montant||0),0);

  document.getElementById('kpi-drill-titre').textContent = `💸 Dépenses — ${dep.length} entrées`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:var(--red);font-size:18px">${fmt(total)} F</b> de dépenses sur le mois`;

  const cols = [
    {key:'date', label:'Date'},
    {key:'categorie', label:'Catégorie', render:r=>`<span class="badge bdg-gold" style="font-size:9px">${r.categorie||'—'}</span>`},
    {key:'description', label:'Description'},
    {key:'beneficiaire', label:'Bénéficiaire'},
    {key:'point_vente', label:'PDV', render:r=>typeof pvBadgeHtml==='function'?pvBadgeHtml(r.point_vente||'Production'):(r.point_vente||'Production')},
    {key:'montant', label:'Montant', align:'num', style:'color:var(--red);font-weight:700', render:r=>fmt(r.montant||0)+' F'}
  ];
  _renderKpiTable(cols, dep, `TOTAL DÉPENSES`, fmt(total)+' F');
  _renderKpiFooter('Voir la page Dépenses', "showGP('depenses');fermerKpiDrill();");

  window._kpiDrillData = { type:'depenses', titre:'Dépenses du mois', rows:dep, columns:cols, total };
}

// ── 5. LOTS PRODUITS ───────────────────────────────
async function drillLots(){
  if(_drillReserveSiege()) return;
  const {debut, fin} = _moisRangeCe();
  const{data:L}=await _lirePages(()=>SB.from('gp_lots').select('*')
    .eq('admin_id',GP_ADMIN_ID).gte('date',debut).lte('date',fin)
    .order('date',{ascending:false}),'Lots');
  const lots = L||[];
  const totalKg = lots.reduce((s,l)=>s+Number(l.qte_produite||0),0);
  const totalSacs = lots.reduce((s,l)=>s+Number(l.nb_sacs||0),0);

  document.getElementById('kpi-drill-titre').textContent = `📦 Production — ${lots.length} lots`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:var(--g6);font-size:18px">${fmt(totalKg)} kg</b> produits · ${totalSacs} sacs · sur le mois`;

  const cols = [
    {key:'date', label:'Date'},
    {key:'ref', label:'Réf'},
    {key:'formule_nom', label:'Formule'},
    {key:'qte_produite', label:'Qté (kg)', align:'num', style:'color:var(--g6);font-weight:700', render:r=>fmt(r.qte_produite||0)},
    {key:'nb_sacs', label:'Sacs', align:'num', render:r=>`${r.nb_sacs||0}${r.poids_sac?` × ${r.poids_sac}kg`:''}`},
    {key:'cout_total', label:'Coût', align:'num', render:r=>fmt(r.cout_total||0)+' F'}
  ];
  _renderKpiTable(cols, lots, `TOTAL — ${lots.length} lots`, fmt(totalKg)+' kg');
  _renderKpiFooter('Voir la page Production', "showGP('production');fermerKpiDrill();");

  window._kpiDrillData = { type:'lots', titre:'Production du mois', rows:lots, columns:cols, total:totalKg };
}

// ── 6. CA FERME (bonus) ────────────────────────────
async function drillCAFerme(){
  const {debut, fin} = _moisRangeCe();
  const{data:V}=await _lirePages(()=>_drillScopePV(SB.from('gp_ventes').select('*')
    .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',debut).lte('date',fin)),'Ventes');
  // Filtrer ventes ferme uniquement (espèce non-provenderie)
  const ESPECES_FERME = ['lapin','oeuf','poulet','autre'];
  const ventes = (V||[]).filter(v => {
    const s = String(v.formule_nom||'').toLowerCase();
    return ESPECES_FERME.some(e=>s.includes(e));
  });
  const total = ventes.reduce((s,v)=>s+Number(v.montant_total||0),0);
  document.getElementById('kpi-drill-titre').textContent = `🚜 CA Ferme — ${ventes.length} ventes`;
  document.getElementById('kpi-drill-summary').innerHTML =
    `<b style="color:#3b82f6;font-size:18px">${fmt(total)} F</b> de ventes ferme sur le mois`;
  const cols = [
    {key:'date', label:'Date'},
    {key:'client_nom', label:'Client'},
    {key:'formule_nom', label:'Produit'},
    {key:'montant_total', label:'Montant', align:'num', render:r=>fmt(r.montant_total||0)+' F'}
  ];
  _renderKpiTable(cols, ventes, `TOTAL CA FERME`, fmt(total)+' F');
  _renderKpiFooter('Voir la page Ventes', "showGP('ventes');fermerKpiDrill();");
  window._kpiDrillData = { type:'ca_ferme', titre:'CA Ferme', rows:ventes, columns:cols, total };
}

// ── FOOTER avec lien vers la page complète ──────────
function _renderKpiFooter(linkText, onClick){
  document.getElementById('kpi-drill-footer').innerHTML = `
    <span style="font-size:11px;color:var(--textm)">📅 Mois courant — pour autres mois, va sur la page complète.</span>
    <button class="btn btn-out btn-sm" onclick="${onClick}">🔗 ${linkText} →</button>
  `;
}

// ── EXPORT PDF ──────────────────────────────────────
async function exportKpiDrillPDF(){
  if(typeof window.jspdf === 'undefined'){ notify('Lib PDF pas chargée — réessaie dans 2s','r'); return; }
  const { jsPDF } = window.jspdf;
  const D = window._kpiDrillData;
  if(!D?.rows?.length){ notify('Rien à exporter','r'); return; }
  const doc = new jsPDF({orientation:'landscape', unit:'mm', format:'a4'});
  const nomProv = GP_CONFIG?.nom_provenderie || 'SADARI';
  doc.setFontSize(14); doc.setFont('helvetica','bold'); doc.text(nomProv, 14, 16);
  doc.setFontSize(11); doc.setTextColor(22,163,74); doc.text(D.titre, 14, 25);
  doc.setTextColor(0); doc.setFontSize(9);
  doc.text(`${D.rows.length} entrées — Total : ${fmt(D.total)}`, 14, 32);

  // Extraire texte propre pour les cellules
  const stripHtml = (s)=>String(s||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
  doc.autoTable({
    startY: 38,
    head: [D.columns.filter(c=>c.key!=='_action').map(c=>c.label)],
    body: D.rows.map(r=>D.columns.filter(c=>c.key!=='_action').map(c=>{
      const v = c.render ? c.render(r) : r[c.key];
      return stripHtml(v);
    })),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [22,163,74], textColor: 255 }
  });
  doc.save(`${D.type}_${thisMonth()}.pdf`);
  notify('PDF téléchargé ✓','gold');
}

// ── EXPORT EXCEL ────────────────────────────────────
async function exportKpiDrillExcel(){
  if(typeof XLSX === 'undefined'){ notify('Lib Excel pas chargée — réessaie dans 2s','r'); return; }
  const D = window._kpiDrillData;
  if(!D?.rows?.length){ notify('Rien à exporter','r'); return; }
  const stripHtml = (s)=>String(s||'').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
  const rows = D.rows.map(r => {
    const o = {};
    D.columns.filter(c=>c.key!=='_action').forEach(c=>{
      const v = c.render ? c.render(r) : r[c.key];
      o[c.label] = stripHtml(v);
    });
    return o;
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const cols = Object.keys(rows[0]||{}).map(k=>({wch: Math.max(k.length+2, 14)}));
  ws['!cols'] = cols;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, D.titre.slice(0,30));
  XLSX.writeFile(wb, `${D.type}_${thisMonth()}.xlsx`);
  notify('Excel téléchargé ✓','gold');
}
