// ══════════════════════════════════════════════════
// PROVENDA — MODULE RH (Ouvriers · Pointage · Règles · Bulletins auto · Ordre de virement)
// S'intègre à la page Salaires existante (onglets). N'écrase rien.
// Multi-tenant : tout scopé par GP_ADMIN_ID + point_vente.
// ══════════════════════════════════════════════════

// Défauts de l'en-tête de l'ordre de virement (valeurs SADARI ; éditables dans Paramètres → gp_config)
const ETAT_DEFAUTS = {
  siege: 'Amoussoukopé',
  rccm: 'TG-LFW-01-2023-A10-06807',
  numero_compte: '6363/5162',
  etabli_par_nom: 'GALLEY Kossi Biaglo',
  etabli_par_fonction: 'Directeur Administratif et Financier',
  responsable_nom: 'ATCHOU A. Messan',
  comptable_libelle: 'Comptable / Directeur de la CECAV SOLIDARITÉ',
  // Identité légale imprimée sur les ÉTIQUETTES DE SAC (reprise de l'étiquette papier).
  // Éditable dans Paramètres → gp_config comme le reste : une seule source pour tous
  // les documents, plutôt qu'un numéro recopié à la main sur chaque support.
  nif: '1001874536',
  cnss: '175659',
  email_pro: 'Sadari_togo@gmail.com',
  tel_pro: '+228 99 31 31 10 / 70 99 20 19',
  activite1: 'Vente-expertise en production et nutrition animale, vente de produits vétérinaires',
  activite2: 'Vente de matières premières et provende',
  activite3: 'Vente de poules, lapin, canard, porc'
};
function _cfgEtat(k){ const v=(GP_CONFIG||{})[k]; return (v!=null && v!=='') ? v : ETAT_DEFAUTS[k]; }

// Mapping champ Paramètres → colonne gp_config
const _ETAT_MAP=[
  ['cfg_etat_siege','siege'],['cfg_etat_rccm','rccm'],['cfg_etat_compte','numero_compte'],
  ['cfg_etat_etabli_nom','etabli_par_nom'],['cfg_etat_etabli_fonction','etabli_par_fonction'],
  ['cfg_etat_responsable','responsable_nom'],['cfg_etat_comptable','comptable_libelle']
];
function loadEtatEntete(){
  _ETAT_MAP.forEach(([id,col])=>{
    const e=document.getElementById(id); if(!e) return;
    const v=(GP_CONFIG||{})[col];
    e.value=(v!=null&&v!=='')?v:'';
    if(!e.placeholder) e.placeholder=ETAT_DEFAUTS[col]||'';
  });
}
async function saveEtatEntete(){
  if(!GP_ADMIN_ID){ notify('Session non prête','r'); return; }
  const obj={user_id:GP_ADMIN_ID};
  _ETAT_MAP.forEach(([id,col])=>{ const e=document.getElementById(id); obj[col]=(e?.value.trim())||null; });
  const {error}=await SB.from('gp_config').upsert(obj,{onConflict:'user_id'});
  if(error){ notify('Erreur: '+error.message,'r'); return; }
  _ETAT_MAP.forEach(([,col])=>{ GP_CONFIG[col]=obj[col]; });
  const ok=document.getElementById('cfg_etat_ok'); if(ok){ ok.textContent='✓ En-tête enregistré'; setTimeout(()=>ok.textContent='',3000); }
  notify('En-tête de l\'ordre de virement enregistré ✓','gold');
}

// Cache local des ouvriers actifs (pour pré-remplir la saisie de salaire)
let GP_OUVRIERS = [];

// ── Onglets de la page Salaires ───────────────────────
// Le bloc de pointage vit dans la page Salaires (admin). La page « Pointage » (secrétaire,
// gérant) l'emprunte en le DÉPLAÇANT, pour garder un seul exemplaire des id (point-date,
// pointage-liste, cam-pointage) dont dépendent rh.js et cameras-pointage.js.
let _ptMaison=null;   // { parent, suivant } : sa place d'origine dans la page Salaires
function _deplacerPointage(versHote){
  const pane=document.getElementById('saltab-pointage');
  if(!pane) return null;
  if(!_ptMaison) _ptMaison={ parent:pane.parentNode, suivant:pane.nextSibling };
  if(versHote){
    const hote=document.getElementById('pointage-hote');
    if(hote && pane.parentNode!==hote) hote.appendChild(pane);
  } else if(pane.parentNode!==_ptMaison.parent){
    _ptMaison.parent.insertBefore(pane, _ptMaison.suivant);
  }
  return pane;
}
async function ouvrirPagePointage(){
  const pane=_deplacerPointage(true);
  if(!pane) return;
  pane.style.display='block';
  const pd=document.getElementById('point-date');
  if(pd&&!pd.value) pd.value=today();
  await renderPointage();
  if(typeof renderCamPointage==='function') renderCamPointage();
}

function showSalTab(name){
  _deplacerPointage(false);
  ['bulletins','fiche','ouvriers','pointage','virement'].forEach(t=>{
    const pane=document.getElementById('saltab-'+t);
    if(pane) pane.style.display = (t===name)?'block':'none';
    const btn=document.getElementById('saltabbtn-'+t);
    if(btn) btn.classList.toggle('active', t===name);
  });
  if(name==='ouvriers') renderOuvriers();
  else if(name==='pointage'){ renderPointage(); if(typeof renderCamPointage==='function') renderCamPointage(); }   // 📹 propositions des caméras MIGNA (D5)
  else if(name==='virement') renderApercuVirement();
  else if(name==='fiche' && typeof renderFicheMois==='function') renderFicheMois();
  else if(name==='bulletins' && typeof renderSalaires==='function') renderSalaires();
}

// ════════════════════════════════════════════════════
// 1. REGISTRE DES OUVRIERS
// ════════════════════════════════════════════════════
async function loadOuvriers(){
  if(!GP_ADMIN_ID) return [];
  // La secrétaire pointe sans voir la fiche RH (RIB, paie) : la fonction ne rend que
  // nom, fonction, point de vente et statut.
  if(GP_ROLE!=='admin' && !GP_EST_GERANT){
    // p_admin : la provenderie OUVERTE — un membre de plusieurs provenderies ne doit voir
    // que les ouvriers de celle-ci.
    const {data,error} = await SB.rpc('gp_ouvriers_pointage', { p_admin: GP_ADMIN_ID });
    if(error){ notify('Liste des ouvriers illisible : '+error.message,'r',8000); GP_OUVRIERS=[]; return []; }
    GP_OUVRIERS = (data||[]).filter(o=>o.statut!=='inactif');
    return data||[];
  }
  const {data} = await SB.from('gp_ouvriers').select('*')
    .eq('admin_id',GP_ADMIN_ID).order('nom_prenom');
  GP_OUVRIERS = (data||[]).filter(o=>o.statut!=='inactif');
  return data||[];
}

async function renderOuvriers(){
  const el=document.getElementById('ouvriers-liste');
  if(!el) return;
  const all=await loadOuvriers();
  const actifs=all.filter(o=>o.statut!=='inactif');
  const masse=actifs.reduce((s,o)=>s+Number(o.salaire_base||0),0);

  const kpi=document.getElementById('ouvriers-kpis');
  if(kpi) kpi.innerHTML=`
    <div class="econo-box"><div class="econo-val">${actifs.length}</div><div class="econo-lbl">Ouvriers actifs</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(masse)}</div><div class="econo-lbl">Masse salariale de base (F)</div></div>
    <div class="econo-box"><div class="econo-val">${actifs.filter(o=>o.equipe_production).length}</div><div class="econo-lbl">Équipe production</div></div>`;

  if(!all.length){ el.innerHTML='<div style="color:var(--textm);font-size:12px;padding:14px">Aucun ouvrier enregistré. Ajoutez-en ci-dessus.</div>'; return; }
  el.innerHTML=`<div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
    <thead><tr><th>Nom & Prénom</th><th>Matricule</th><th>Fonction</th><th>RIB</th><th class="num">Salaire base</th><th>Prod.</th><th>Statut</th><th></th></tr></thead>
    <tbody>${all.map(o=>{
      const actif=o.statut!=='inactif';
      return `<tr style="${actif?'':'opacity:.5'}">
        <td style="font-weight:700">${o.nom_prenom}</td>
        <td style="font-size:10px;color:var(--textm)">${o.matricule||'—'}</td>
        <td style="font-size:10px">${o.fonction||'—'}</td>
        <td style="font-size:10px;color:var(--textm)">${o.numero_compte||'—'}</td>
        <td class="num" style="color:var(--gold)">${fmt(o.salaire_base||0)} F${Number(o.prime_mensuelle)>0?`<div style="font-size:9.5px;color:var(--textm)">+ prime ${fmt(o.prime_mensuelle)} F</div>`:''}</td>
        <td style="font-size:14px;text-align:center">${o.equipe_production?'🏭':'—'}</td>
        <td><span class="badge ${actif?'bdg-g':'bdg-r'}" style="font-size:9px">${actif?'Actif':'Inactif'}</span></td>
        <td style="white-space:nowrap;display:flex;gap:3px">
          <button class="btn btn-out btn-sm" onclick="ficheAnnuelleOuvrier('${o.id}')" title="Fiche annuelle : ce qu'il a perçu chaque mois">📄</button>
          <button class="btn btn-out btn-sm" onclick="editOuvrier('${o.id}')" title="Modifier">✏️</button>
          <button class="btn btn-out btn-sm" onclick="toggleOuvrierStatut('${o.id}','${o.statut||'actif'}')" title="${actif?'Désactiver':'Réactiver'}">${actif?'⏸':'▶'}</button>
          ${GP_ROLE==='admin'?`<button class="btn btn-red btn-sm" onclick="deleteOuvrier('${o.id}')" title="Supprimer">✕</button>`:''}
        </td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

async function saveOuvrier(){
  const nom=document.getElementById('ouv_nom')?.value.trim();
  const err=document.getElementById('ouv_err');
  if(!nom){ if(err)err.textContent='Nom & Prénom requis.'; return; }
  const obj={
    admin_id:GP_ADMIN_ID,
    nom_prenom:nom,
    matricule:document.getElementById('ouv_matricule')?.value.trim()||null,
    fonction:document.getElementById('ouv_fonction')?.value.trim()||null,
    numero_compte:document.getElementById('ouv_rib')?.value.trim()||null,
    telephone:document.getElementById('ouv_tel')?.value.trim()||null,
    whatsapp:document.getElementById('ouv_tel')?.value.trim()||null,
    date_embauche:document.getElementById('ouv_embauche')?.value||null,
    salaire_base:+document.getElementById('ouv_salaire')?.value||0,
    prime_mensuelle:Math.max(0,Math.round(+document.getElementById('ouv_prime')?.value||0)),
    point_vente:null, // salaires = site de production uniquement
    equipe_production:document.getElementById('ouv_prod')?.checked||false,
    statut:'actif'
  };
  const editId=document.getElementById('ouv_edit_id')?.value||'';
  let error;
  if(editId){ ({error}=await SB.from('gp_ouvriers').update(obj).eq('id',editId)); }
  else { ({error}=await SB.from('gp_ouvriers').insert(obj)); }
  if(error){ if(err)err.textContent='Erreur: '+error.message; return; }
  if(err)err.textContent='';
  resetOuvrierForm();
  notify(editId?'Ouvrier modifié ✓':`Ouvrier ${nom} enregistré ✓`,'gold');
  await renderOuvriers();
  if(typeof remplirSelectOuvriers==='function') await remplirSelectOuvriers();
}

async function editOuvrier(id){
  const {data:o}=await SB.from('gp_ouvriers').select('*').eq('id',id).maybeSingle();
  if(!o){ notify('Ouvrier introuvable','r'); return; }
  const set=(k,v)=>{ const e=document.getElementById(k); if(e)e.value=v??''; };
  set('ouv_edit_id',o.id); set('ouv_nom',o.nom_prenom); set('ouv_matricule',o.matricule);
  set('ouv_fonction',o.fonction); set('ouv_rib',o.numero_compte); set('ouv_tel',o.telephone||o.whatsapp);
  set('ouv_embauche',o.date_embauche); set('ouv_salaire',o.salaire_base); set('ouv_pdv',o.point_vente);
  set('ouv_prime',Number(o.prime_mensuelle)||'');
  const prod=document.getElementById('ouv_prod'); if(prod)prod.checked=!!o.equipe_production;
  const btn=document.getElementById('ouv_save_btn'); if(btn)btn.textContent='💾 Enregistrer les modifications';
  const cancel=document.getElementById('ouv_cancel_btn'); if(cancel)cancel.style.display='inline-flex';
  document.getElementById('ouv_nom')?.scrollIntoView({behavior:'smooth',block:'center'});
}

function resetOuvrierForm(){
  ['ouv_edit_id','ouv_nom','ouv_matricule','ouv_fonction','ouv_rib','ouv_tel','ouv_embauche','ouv_salaire','ouv_prime','ouv_pdv'].forEach(id=>{
    const e=document.getElementById(id); if(e)e.value='';
  });
  const prod=document.getElementById('ouv_prod'); if(prod)prod.checked=false;
  const btn=document.getElementById('ouv_save_btn'); if(btn)btn.textContent='➕ Ajouter l\'ouvrier';
  const cancel=document.getElementById('ouv_cancel_btn'); if(cancel)cancel.style.display='none';
}

async function toggleOuvrierStatut(id,statut){
  const actif=statut!=='inactif';
  await SB.from('gp_ouvriers').update({statut:actif?'inactif':'actif'}).eq('id',id);
  notify(actif?'Ouvrier désactivé':'Ouvrier réactivé','gold');
  await renderOuvriers();
}

async function deleteOuvrier(id){
  if(GP_ROLE!=='admin'){ notify('Suppression réservée à l\'administrateur','r'); return; }
  if(!confirm('Supprimer cet ouvrier ?\n(S\'il a un historique de salaire/pointage, préférez « Désactiver ».)')) return;
  const {error}=await SB.from('gp_ouvriers').delete().eq('id',id);
  if(error){ // FK (pointage/salaires liés) → on désactive
    await SB.from('gp_ouvriers').update({statut:'inactif'}).eq('id',id);
    notify('Ouvrier archivé (historique existant) — désactivé au lieu d\'être supprimé.','gold');
  } else notify('Ouvrier supprimé','r');
  await renderOuvriers();
}

// ════════════════════════════════════════════════════
// 2. POINTAGE JOURNALIER (présent / retard / absent)
// ════════════════════════════════════════════════════
async function renderPointage(){
  const el=document.getElementById('pointage-liste');
  if(!el) return;
  const date=document.getElementById('point-date')?.value||today();
  const all=await loadOuvriers();
  const actifs=all.filter(o=>o.statut!=='inactif');
  // Cloisonnement PDV : un non-admin ne pointe que son PDV
  const visibles = (GP_ROLE!=='admin' && !GP_EST_GERANT && GP_POINT_VENTE)
    ? actifs.filter(o=>!o.point_vente || o.point_vente===GP_POINT_VENTE) : actifs;

  const {data:pts}=await SB.from('gp_pointage').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('date',date);
  const pMap={}, hMap={}; (pts||[]).forEach(p=>{ pMap[p.ouvrier_id]=p.statut; hMap[p.ouvrier_id]=p.heure_arrivee||''; });
  const RGp=await getReglesPaie();

  if(!visibles.length){ el.innerHTML='<div style="color:var(--textm);font-size:12px;padding:14px">Aucun ouvrier actif. Enregistrez-les dans l\'onglet Ouvriers.</div>'; return; }

  const BTN=(oid,val,label,color,cur)=>`<button onclick="setPointage('${oid}','${val}')"
    style="flex:1;padding:7px 4px;border-radius:7px;border:1px solid ${cur===val?color:'var(--border)'};cursor:pointer;font-size:11px;font-weight:${cur===val?'700':'500'};
    background:${cur===val?color:'transparent'};color:${cur===val?'#fff':'var(--textm)'}">${label}</button>`;

  // À l'arrivée : « Arrivé » enregistre L'HEURE ; le retard (en minutes) en découle tout seul.
  // L'heure reste corrigeable (pointé en retard par la secrétaire).
  el.innerHTML=visibles.map(o=>{
    const cur=pMap[o.id]||'', h=hMap[o.id]||'';
    const rm=h?minutesRetard(h,RGp):0;
    const etat=cur==='absent'?'<span style="color:var(--red);font-weight:700">Absent</span>'
      : h?(rm>0?`<span style="color:var(--gold);font-weight:700">Arrivé ${h} · retard ${rm} min</span>`:`<span style="color:var(--green);font-weight:700">Arrivé ${h} · à l'heure</span>`)
      : (cur==='retard'?'<span style="color:var(--gold)">Retard (sans heure)</span>':cur==='present'?'<span style="color:var(--green)">Présent (sans heure)</span>':'<span style="color:var(--textm)">Pas encore pointé</span>');
    return `<div style="background:var(--card2);border-radius:10px;padding:10px 12px;margin-bottom:7px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="flex:1;min-width:150px">
        <div style="font-size:12px;font-weight:700">${o.nom_prenom}</div>
        <div style="font-size:10px;color:var(--textm)">${o.fonction||'—'}${o.point_vente?' · '+o.point_vente:''}</div>
        <div style="font-size:10.5px;margin-top:2px">${etat}</div>
      </div>
      <div style="display:flex;gap:5px;align-items:center;min-width:230px;flex:1">
        <button onclick="pointerArrivee('${o.id}')" style="flex:1;padding:7px 4px;border-radius:7px;border:1px solid var(--green);cursor:pointer;font-size:11px;font-weight:700;background:${h?'var(--green)':'transparent'};color:${h?'#fff':'var(--green)'}">⏱ Arrivé</button>
        <input type="time" value="${h}" onchange="corrigerHeure('${o.id}',this.value)" title="Corriger l'heure d'arrivée" style="width:96px;padding:6px">
        ${BTN(o.id,'absent','✕ Absent','var(--red)',cur)}
      </div>
    </div>`;
  }).join('');
}

// Minutes de retard au-delà de l'heure de début (0 si dans la tolérance). heure = 'HH:MM'.
function minutesRetard(heure, RG){
  const hm=t=>{ const m=/^(\d{1,2}):(\d{2})/.exec(String(t||'')); return m?(+m[1])*60+(+m[2]):null; };
  const a=hm(heure), d=hm((RG&&RG.heure_debut)||'07:30');
  if(a==null||d==null) return 0;
  const tol=Number(RG&&RG.tolerance_min!=null?RG.tolerance_min:10)||0;
  const r=a-d;
  return r>tol?r:0;
}
async function _enregistrerArrivee(ouvrierId, heure){
  const date=document.getElementById('point-date')?.value||today();
  const o=GP_OUVRIERS.find(x=>x.id===ouvrierId);
  const RG=await getReglesPaie();
  const statut=minutesRetard(heure,RG)>0?'retard':'present';
  const {error}=await SB.from('gp_pointage').upsert({
    admin_id:GP_ADMIN_ID, ouvrier_id:ouvrierId, date, statut, heure_arrivee:heure,
    point_vente:o?.point_vente||GP_POINT_VENTE||null, saisi_par:GP_USER?.id
  },{onConflict:'ouvrier_id,date'});
  if(error){ notify('Erreur pointage : '+error.message,'r'); return; }
  await renderPointage();
}
function pointerArrivee(ouvrierId){
  const n=new Date();
  return _enregistrerArrivee(ouvrierId, String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0'));
}
function corrigerHeure(ouvrierId, heure){ if(heure) return _enregistrerArrivee(ouvrierId, heure); }

async function setPointage(ouvrierId,statut){
  const date=document.getElementById('point-date')?.value||today();
  const o=GP_OUVRIERS.find(x=>x.id===ouvrierId);
  const {error}=await SB.from('gp_pointage').upsert({
    admin_id:GP_ADMIN_ID, ouvrier_id:ouvrierId, date, statut, heure_arrivee:(statut==='absent'?null:undefined),
    point_vente:o?.point_vente||GP_POINT_VENTE||null, saisi_par:GP_USER?.id
  },{onConflict:'ouvrier_id,date'});
  if(error){ notify('Erreur pointage: '+error.message,'r'); return; }
  await renderPointage();
}

// Compte retards/absences d'un ouvrier sur un mois (YYYY-MM)
async function _pointageMois(ouvrierId,mois){
  const debut=mois+'-01', fin=finMois(mois);
  let {data,error}=await SB.from('gp_pointage').select('statut,heure_arrivee')
    .eq('admin_id',GP_ADMIN_ID).eq('ouvrier_id',ouvrierId).gte('date',debut).lte('date',fin);
  if(error){ ({data}=await SB.from('gp_pointage').select('statut')
    .eq('admin_id',GP_ADMIN_ID).eq('ouvrier_id',ouvrierId).gte('date',debut).lte('date',fin)); }
  const P=data||[];
  const RG=await getReglesPaie();
  const minutes=[]; let sansHeure=0;
  P.forEach(p=>{
    if(p.statut==='absent') return;
    if(p.heure_arrivee){ const m=minutesRetard(p.heure_arrivee,RG); if(m>0) minutes.push(m); }
    else if(p.statut==='retard') sansHeure++;
  });
  return {
    retards: P.filter(p=>p.statut==='retard').length,
    absences: P.filter(p=>p.statut==='absent').length,
    presents: P.filter(p=>p.statut==='present').length,
    minutesRetard: minutes,          // jours pointés à l'heure, en retard
    retardsSansHeure: sansHeure      // anciens pointages « Retard » sans heure → malus fixe d'avant
  };
}

// ════════════════════════════════════════════════════
// 3. RÈGLES DE PAIE (Paramètres)
// ════════════════════════════════════════════════════
const _RP_FIELDS=[
  'quota_kg','bonus_quota_montant','bonus_depassement_tonne','bonus_assiduite',
  'perte_seuil_pct','bonus_perte_montant','malus_perte_montant',
  'malus_retard','malus_absence','plancher_salaire','plafond_retranchement',
  'tolerance_min','malus_tranche_15','malus_retard_jour_max','jours_ouvres'
];
const _RP_TEXTES=['heure_debut','salaire_retenu_defaut'];
async function loadReglesPaie(){
  if(!GP_ADMIN_ID) return;
  const {data}=await SB.from('gp_regles_paie').select('*').eq('admin_id',GP_ADMIN_ID).maybeSingle();
  if(!data) return;
  _RP_FIELDS.forEach(k=>{ const e=document.getElementById('rp_'+k); if(e&&data[k]!=null)e.value=data[k]; });
  _RP_TEXTES.forEach(k=>{ const e=document.getElementById('rp_'+k); if(e&&data[k]!=null)e.value=data[k]; });
}
async function saveReglesPaie(){
  if(!GP_ADMIN_ID){ notify('Session non prête','r'); return; }
  const obj={admin_id:GP_ADMIN_ID, updated_at:new Date().toISOString()};
  _RP_FIELDS.forEach(k=>{ const e=document.getElementById('rp_'+k); obj[k]=+(e?.value||0); });
  _RP_TEXTES.forEach(k=>{ const e=document.getElementById('rp_'+k); if(e && e.value) obj[k]=e.value; });
  if(obj.plafond_retranchement>50){ notify('Plafond de retranchement > 50 % : gardé sous 30 % recommandé','r'); return; }
  const {error}=await SB.from('gp_regles_paie').upsert(obj,{onConflict:'admin_id'});
  if(error){ notify('Erreur: '+error.message,'r'); return; }
  _RP_CACHE=null;
  notify('Règles de paie enregistrées ✓','gold');
}
// Défauts validés par le DG le 07/11/2026 : début 7 h 30, 10 min de tolérance, 250 F par
// tranche de 15 min de retard, une absence = une journée (salaire ÷ 26), salaire retenu = calculé.
const RP_DEFAUTS={ heure_debut:'07:30', tolerance_min:10, malus_tranche_15:250, malus_retard_jour_max:1000, jours_ouvres:26, salaire_retenu_defaut:'calcule' };
let _RP_CACHE=null, _RP_CACHE_T=0;
async function getReglesPaie(){
  if(_RP_CACHE && Date.now()-_RP_CACHE_T<15000) return _RP_CACHE;
  const {data}=await SB.from('gp_regles_paie').select('*').eq('admin_id',GP_ADMIN_ID).maybeSingle();
  const r=Object.assign({}, data||{});
  Object.keys(RP_DEFAUTS).forEach(k=>{ if(r[k]==null || r[k]==='') r[k]=RP_DEFAUTS[k]; });
  _RP_CACHE=r; _RP_CACHE_T=Date.now();
  return r;
}

// ════════════════════════════════════════════════════
// 4. MOTEUR : génération auto du bulletin d'un ouvrier
//    Quota (gp_lots du site) → bonus ; Pointage → malus ; perte fab ; plancher/plafond ; prorata.
// ════════════════════════════════════════════════════
// ── Cœur de calcul PUR (testable en Node) ──────────────
// p = { baseMens, dateEmbauche, mois, jTot, jFin, isCurrentMonth,
//       equipe_production, produitKg, perteKg, pt:{retards,absences,presents}, RG }
function calculerPaie(p){
  const RG=p.RG||{};
  const baseMens=Number(p.baseMens||0);
  const num=v=>Number(v||0);

  // Prorata
  let base=baseMens, prorata=null;
  const emb=p.dateEmbauche;
  if(emb && emb.slice(0,7)===p.mois){
    const jEmb=Number(emb.slice(8,10));
    const jFin=p.isCurrentMonth?p.jFin:p.jTot;
    const jTrav=Math.max(0, jFin-jEmb+1);
    base=Math.round(baseMens/p.jTot*jTrav);
    prorata={jTot:p.jTot,jTrav,baseMens};
  } else if(p.isCurrentMonth){
    base=Math.round(baseMens/p.jTot*p.jFin);
    prorata={jTot:p.jTot,jTrav:p.jFin,baseMens};
  }

  const produitKg=num(p.produitKg), perteKg=num(p.perteKg);
  const quotaKg=num(RG.quota_kg);
  const pertePct=produitKg>0?(perteKg/produitKg*100):0;
  const pt=p.pt||{retards:0,absences:0,presents:0};
  const seuilPerte=num(RG.perte_seuil_pct);

  // BONUS
  let bonus_quota=0, bonus_perte=0, bonus_assiduite=0;
  const details_bonus=[];
  if(p.equipe_production && quotaKg>0 && produitKg>=quotaKg){
    bonus_quota=num(RG.bonus_quota_montant);
    if(bonus_quota>0) details_bonus.push(`Quota atteint (${fmt(produitKg)}/${fmt(quotaKg)} kg) : +${fmt(bonus_quota)}`);
    const tonnesSup=Math.floor((produitKg-quotaKg)/1000);
    const bonusSup=tonnesSup*num(RG.bonus_depassement_tonne);
    if(bonusSup>0){ bonus_quota+=bonusSup; details_bonus.push(`Dépassement ${tonnesSup} t × ${fmt(RG.bonus_depassement_tonne)} : +${fmt(bonusSup)}`); }
  }
  // Bonus faible perte : indépendant du quota (s'applique dès qu'il y a production)
  if(p.equipe_production && produitKg>0 && seuilPerte>0 && pertePct<seuilPerte){
    bonus_perte=num(RG.bonus_perte_montant);
    if(bonus_perte>0) details_bonus.push(`Perte fab ${pertePct.toFixed(1)}% < ${RG.perte_seuil_pct}% : +${fmt(bonus_perte)}`);
  }
  if(pt.absences===0 && (pt.presents>0||pt.retards>0) && num(RG.bonus_assiduite)>0){
    bonus_assiduite=num(RG.bonus_assiduite);
    details_bonus.push(`Assiduité (0 absence) : +${fmt(bonus_assiduite)}`);
  }

  // MALUS
  // Retard à l'HEURE (07/11) : par tranche de 15 min entamée, plafonné par jour.
  // Les anciens pointages « Retard » sans heure gardent le malus fixe d'avant.
  const details_malus=[];
  let malus_retard=0, minutes_retard=0;
  const tranche=num(RG.malus_tranche_15), maxJour=num(RG.malus_retard_jour_max);
  (pt.minutesRetard||[]).forEach(m=>{
    minutes_retard+=m;
    let v=Math.ceil(m/15)*tranche; if(maxJour>0) v=Math.min(v,maxJour);
    malus_retard+=v;
  });
  if(malus_retard>0) details_malus.push(`${(pt.minutesRetard||[]).length} retard(s), ${minutes_retard} min au total (${fmt(tranche)} F / 15 min) : −${fmt(malus_retard)}`);
  const sansHeure=(pt.minutesRetard||pt.retardsSansHeure!=null)?num(pt.retardsSansHeure):num(pt.retards);
  const malusFixe=sansHeure*num(RG.malus_retard);
  if(malusFixe>0){ malus_retard+=malusFixe; details_malus.push(`${sansHeure} retard(s) sans heure × ${fmt(RG.malus_retard)} : −${fmt(malusFixe)}`); }
  // Absence = une JOURNÉE de salaire (salaire ÷ jours ouvrés) ; sans jours ouvrés : montant fixe d'avant.
  const jOuv=num(RG.jours_ouvres);
  const parAbsence=jOuv>0?Math.round(baseMens/jOuv):num(RG.malus_absence);
  let malus_absence=pt.absences*parAbsence;
  if(malus_absence>0) details_malus.push(`${pt.absences} absence(s) × ${fmt(parAbsence)}${jOuv>0?` (1 journée = salaire ÷ ${jOuv})`:''} : −${fmt(malus_absence)}`);
  let malus_perte=0;
  if(p.equipe_production && produitKg>0 && seuilPerte>0 && pertePct>seuilPerte){
    malus_perte=num(RG.malus_perte_montant);
    if(malus_perte>0) details_malus.push(`Perte fab ${pertePct.toFixed(1)}% > ${RG.perte_seuil_pct}% : −${fmt(malus_perte)}`);
  }

  const total_bonus=bonus_quota+bonus_perte+bonus_assiduite;
  // Plafond de retranchement (% du salaire de base) : il borne les PÉNALITÉS (retard, perte).
  // Une absence n'est pas une pénalité mais une journée non travaillée : jamais plafonnée.
  const plafPct=num(RG.plafond_retranchement);
  let penalites=malus_retard+malus_perte, plafonne=false;
  if(plafPct>0){ const maxR=Math.round(baseMens*plafPct/100); if(penalites>maxR){ penalites=maxR; plafonne=true; } }
  let total_malus=penalites+malus_absence;

  let net=base+total_bonus-total_malus;
  const plancher=num(RG.plancher_salaire);
  let plancherApplique=false;
  if(plancher>0 && net<plancher){ net=plancher; plancherApplique=true; }
  net=Math.max(0, Math.round(net));

  return {
    base, produitKg, quotaKg, pertePct,
    bonus_quota, bonus_perte, bonus_assiduite,
    malus_retard, malus_absence, malus_perte,
    total_bonus, total_malus, net, minutes_retard,
    prorata, plancherApplique, plafonne, details_bonus, details_malus
  };
}

async function genererBulletinOuvrier(ouvrierId, mois, opts){
  opts=opts||{};
  const RG=await getReglesPaie();
  const {data:o}=await SB.from('gp_ouvriers').select('*').eq('id',ouvrierId).maybeSingle();
  if(!o){ notify('Ouvrier introuvable','r'); return null; }

  const debut=mois+'-01', fin=finMois(mois);
  const baseMens=Number(o.salaire_base||0);
  const pdv=o.point_vente||null;

  // Production du site (pour l'équipe production)
  let produitKg=0, perteKg=0;
  {
    const {data:lots}=await _lirePages(()=>SB.from('gp_lots').select('qte_produite,kg_pertes,pdv_production')
      .eq('admin_id',GP_ADMIN_ID).gte('date',debut).lte('date',fin),'Lots');
    (lots||[]).forEach(l=>{
      if(pdv && (l.pdv_production||null)!==pdv) return;
      produitKg+=Number(l.qte_produite||0);
      perteKg+=Number(l.kg_pertes||0);
    });
  }
  const pt=await _pointageMois(ouvrierId, mois);

  // Paramètres de date (déterministes, passés au calcul pur)
  const moisActuel=thisMonth();
  const jTot=new Date(+mois.split('-')[0], +mois.split('-')[1], 0).getDate();
  const isCurrentMonth=(mois===moisActuel);
  const jFin=isCurrentMonth?new Date().getDate():jTot;

  const c=calculerPaie({
    baseMens, dateEmbauche:o.date_embauche, mois, jTot, jFin, isCurrentMonth,
    equipe_production:!!o.equipe_production, produitKg, perteKg, pt, RG
  });

  // Ce que l'admin a déjà décidé pour ce mois (choix, ajustement) n'est JAMAIS écrasé par un recalcul,
  // et un salaire déjà payé n'est plus touché.
  const {data:exist}=await SB.from('gp_salaires').select('id,paye,choix_salaire,ajustement,ajustement_motif,prime_accordee').eq('ouvrier_id',ouvrierId).eq('mois',mois).maybeSingle();
  if(exist && exist.paye){ return {...exist, _deja_paye:true}; }
  const choix=(exist && exist.choix_salaire) || RG.salaire_retenu_defaut || 'calcule';
  const ajust=Math.round(Number(exist && exist.ajustement)||0);
  const salaireDefaut=Math.round(baseMens);
  // Prime mensuelle de la fiche salarié : proposée chaque mois, cochée par défaut ;
  // si l'admin l'a décochée pour ce mois, un recalcul ne la remet pas.
  const prime=Math.max(0,Math.round(Number(o.prime_mensuelle)||0));
  const primeAccordee=!(exist && exist.prime_accordee===false);
  const retenu=(choix==='defaut'?salaireDefaut:c.net)+(primeAccordee?prime:0)+ajust;
  const row={
    admin_id:GP_ADMIN_ID, ouvrier_id:ouvrierId,
    salaire_defaut:salaireDefaut, salaire_calcule:c.net, choix_salaire:choix,
    ajustement:ajust, ajustement_motif:(exist && exist.ajustement_motif)||null, minutes_retard:c.minutes_retard,
    prime_mensuelle:prime, prime_accordee:primeAccordee,
    nom_prenom:o.nom_prenom, matricule:o.matricule, poste:o.fonction,
    numero_compte:o.numero_compte, point_vente:pdv, date_embauche:o.date_embauche,
    whatsapp:o.whatsapp||o.telephone, mois,
    salaire_base:c.base, quota_kg:c.quotaKg, produit_kg:c.produitKg,
    bonus_quota:c.bonus_quota, bonus_assiduite:c.bonus_assiduite, bonus_perte:c.bonus_perte,
    malus_retard:c.malus_retard, malus_absence:c.malus_absence, malus_perte:c.malus_perte,
    jours_retard:pt.retards, jours_absence:pt.absences,
    primes:c.total_bonus, avances:c.total_malus,
    montant:Math.max(0,retenu), net_a_payer:Math.max(0,retenu), mode:opts.mode||'virement',
    date_paiement:today(), paye:false
  };
  const {data:saved,error}=await SB.from('gp_salaires')
    .upsert(row,{onConflict:'ouvrier_id,mois'}).select().maybeSingle();
  if(error){
    // Fallback si contrainte unique absente : delete+insert
    if(String(error.message||'').includes('conflict')||String(error.code||'')==='42P10'){
      await SB.from('gp_salaires').delete().eq('ouvrier_id',ouvrierId).eq('mois',mois);
      const r2=await SB.from('gp_salaires').insert(row).select().maybeSingle();
      if(r2.error){ notify('Erreur bulletin: '+r2.error.message,'r'); return null; }
      return {...r2.data, _details:{details_bonus:c.details_bonus,details_malus:c.details_malus,pertePct:c.pertePct,prorata:c.prorata,plancherApplique:c.plancherApplique,plafonne:c.plafonne}};
    }
    notify('Erreur bulletin: '+error.message,'r'); return null;
  }
  return {...saved, _details:{details_bonus:c.details_bonus,details_malus:c.details_malus,pertePct:c.pertePct,prorata:c.prorata,plancherApplique:c.plancherApplique,plafonne:c.plafonne}};
}

// Génère les bulletins de TOUS les ouvriers actifs pour un mois
async function genererTousBulletins(){
  const mois=document.getElementById('sal-mois')?.value||thisMonth();
  const all=await loadOuvriers();
  const actifs=all.filter(o=>o.statut!=='inactif');
  if(!actifs.length){ notify('Aucun ouvrier actif','r'); return; }
  if(!confirm(`Générer/mettre à jour les bulletins de ${actifs.length} ouvrier(s) pour ${mois} ?\n\nBonus/retranchements calculés automatiquement (production + pointage).`)) return;
  notify('Calcul des bulletins…','gold');
  let n=0;
  let payes=0;
  for(const o of actifs){ const r=await genererBulletinOuvrier(o.id, mois); if(r){ if(r._deja_paye) payes++; else n++; } }
  notify(`✓ ${n} salaire(s) calculés pour ${mois}`+(payes?` · ${payes} déjà payé(s), non modifié(s)`:''),'gold');
  if(typeof renderSalaires==='function') await renderSalaires();
  if(typeof renderFicheMois==='function') await renderFicheMois();
}

// ════════════════════════════════════════════════════
// 5. PAIEMENT → DÉPENSE (gp_depenses) + DÉBIT CAISSE
//    Une seule écriture : apparaît dans Dépenses ET déduit la caisse (idempotent + rattrapage hors-ligne).
// ════════════════════════════════════════════════════
async function payerSalaireVersDepense(sal, preferredCaisseId){
  if(!sal) return {error:'Salaire introuvable'};
  if(sal.depense_id){ return {already:true}; }
  const net=Number(sal.net_a_payer!=null?sal.net_a_payer:sal.montant)||0;
  const desc=`Salaire ${sal.nom_prenom} — ${sal.mois}`;
  // Salaires = site de production uniquement → dépense/débit sur la caisse Production (point_vente null).
  const pdv=null;
  const {data:dep,error}=await SB.from('gp_depenses').insert({
    admin_id:GP_ADMIN_ID, saisi_par:GP_USER?.id, date:today(),
    categorie:'salaire', description:desc, montant:net,
    beneficiaire:sal.nom_prenom, point_vente:pdv
  }).select().maybeSingle();
  if(error){ return {error:error.message}; }
  // Lier le bulletin (anti double-paiement) + marquer payé
  try{ await SB.from('gp_salaires').update({paye:true, paye_le:today(), depense_id:dep.id}).eq('id',sal.id); }catch(_){}
  // Débit caisse (réutilise le moteur robuste de caisse_extras.js)
  try{
    if(typeof _debiterCaisseDepense==='function'){
      await _debiterCaisseDepense({...dep, point_vente:pdv, admin_id:GP_ADMIN_ID, montant:net, date:today(), description:desc, saisi_par:GP_USER?.id}, preferredCaisseId||null);
      try{ await SB.from('gp_depenses').update({caisse_debitee:true}).eq('id',dep.id); }catch(_){}
    }
  }catch(e){ /* reste caisse_debitee=false → rattrapé par synchroniserCaisseDepenses() */ }
  return {dep};
}

// Bouton « Marquer payé » sur un bulletin
async function marquerSalairePaye(salId){
  const {data:sal}=await SB.from('gp_salaires').select('*').eq('id',salId).maybeSingle();
  if(!sal){ notify('Bulletin introuvable','r'); return; }
  if(sal.paye || sal.depense_id){ notify('Ce salaire est déjà payé.','gold'); return; }
  const net=Number(sal.net_a_payer!=null?sal.net_a_payer:sal.montant)||0;
  if(!confirm(`Payer ${sal.nom_prenom} : ${fmt(net)} F ?\n\n→ Enregistré dans les Dépenses et déduit de la caisse.`)) return;
  const r=await payerSalaireVersDepense(sal);
  if(r.error){ notify('Erreur: '+r.error,'r'); return; }
  notify(`✓ ${sal.nom_prenom} payé · ${fmt(net)} F sortis de la caisse (dépense enregistrée)`,'gold');
  if(typeof renderSalaires==='function') await renderSalaires();
}

// ════════════════════════════════════════════════════
// 6. ÉTAT D'ORDRE DE VIREMENT DE SALAIRE (impression banque)
// ════════════════════════════════════════════════════
async function renderApercuVirement(){
  const el=document.getElementById('virement-apercu');
  if(!el) return;
  const mois=document.getElementById('sal-mois')?.value||thisMonth();
  const {data}=await SB.from('gp_salaires').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('mois',mois).order('nom_prenom');
  const S=data||[];
  const total=S.reduce((s,x)=>s+Number(x.net_a_payer!=null?x.net_a_payer:x.montant||0),0);
  if(!S.length){ el.innerHTML='<div style="color:var(--textm);font-size:12px;padding:14px">Aucun bulletin pour ce mois. Générez les bulletins d\'abord (onglet Salaires & bulletins).</div>'; return; }
  el.innerHTML=`
    <div style="font-size:11px;color:var(--textm);margin-bottom:10px">Aperçu de l'état à présenter à la banque · <strong>${S.length}</strong> salarié(s) · Total <strong style="color:var(--gold)">${fmt(total)} F</strong></div>
    <div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
      <thead><tr><th>N°</th><th>Nom & Prénom</th><th>Fonction</th><th>N° compte / RIB</th><th class="num">Net à virer (F)</th></tr></thead>
      <tbody>${S.map((s,i)=>`<tr>
        <td>${String(i+1).padStart(2,'0')}</td>
        <td style="font-weight:700">${s.nom_prenom}</td>
        <td style="font-size:10px">${s.poste||'—'}</td>
        <td style="font-size:10px;color:var(--textm)">${s.numero_compte||'—'}</td>
        <td class="num" style="color:var(--gold)">${fmt(s.net_a_payer!=null?s.net_a_payer:s.montant)}</td>
      </tr>`).join('')}
      <tr style="font-weight:700;background:rgba(22,163,74,.06)"><td colspan="4">TOTAL</td><td class="num" style="color:var(--gold)">${fmt(total)} F CFA</td></tr>
      </tbody></table></div>
    <button class="btn btn-print" style="width:100%;justify-content:center;margin-top:12px;font-size:13px;padding:11px" onclick="imprimerOrdreVirement()">🖨️ Imprimer l'ordre de virement — ${mois}</button>`;
}

async function imprimerOrdreVirement(){
  const mois=document.getElementById('sal-mois')?.value||thisMonth();
  const {data}=await SB.from('gp_salaires').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('mois',mois).order('nom_prenom');
  const S=data||[];
  if(!S.length){ notify('Aucun bulletin pour ce mois','r'); return; }
  const total=S.reduce((s,x)=>s+Number(x.net_a_payer!=null?x.net_a_payer:x.montant||0),0);
  const cfg=GP_CONFIG||{};
  const prov=cfg.nom_provenderie||'SADARI';
  const moisLabel=new Date(mois+'-15').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  const moisCap=moisLabel.charAt(0).toUpperCase()+moisLabel.slice(1);
  const dateEtab=new Date().toLocaleDateString('fr-FR');

  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Ordre de virement ${prov} ${mois}</title>
<style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,sans-serif;font-size:12px;color:#000}
.entete{text-align:center;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:6px}
.entete h1{font-size:20px;font-weight:bold;letter-spacing:1px}
.entete .meta{font-size:11px;margin-top:3px;line-height:1.5}
.titre{text-align:center;font-size:15px;font-weight:bold;text-decoration:underline;margin:16px 0 4px}
.souslig{display:flex;justify-content:space-between;font-size:12px;margin:8px 2px}
table{width:100%;border-collapse:collapse;margin-top:8px}
th,td{border:1px solid #000;padding:6px 8px;font-size:12px}
th{background:#e8e8e8;text-align:left}
td.num,th.num{text-align:right}
.total td{font-weight:bold;background:#f4f4f4;font-size:13px}
.mode{margin:16px 2px;font-size:12px;line-height:2}
.signatures{display:flex;justify-content:space-between;margin-top:26px;gap:20px}
.sig{flex:1;font-size:11px;line-height:1.9}
.sig .l{border-bottom:1px solid #000;height:34px;margin-top:4px}
.chk{display:inline-block;width:13px;height:13px;border:1px solid #000;margin-right:6px;vertical-align:middle}
</style></head><body>
<div class="entete">
  <h1>${prov.toUpperCase()}</h1>
  <div class="meta">
    Siège : ${_cfgEtat('siege')}${cfg.telephone?` &nbsp;·&nbsp; Tél : ${cfg.telephone}`:''}<br>
    N° RCCM : ${_cfgEtat('rccm')}${cfg.email?` &nbsp;·&nbsp; Email : ${cfg.email}`:''}<br>
    Numéro de Compte : ${_cfgEtat('numero_compte')}
  </div>
</div>
<div class="titre">ÉTAT D'ORDRE DE VIREMENT DE SALAIRE</div>
<div class="souslig"><span><strong>Mois de :</strong> ${moisCap}</span><span><strong>Date d'établissement :</strong> ${dateEtab}</span></div>
<table>
  <thead><tr><th style="width:36px">N°</th><th>Nom et Prénom du salarié</th><th>Fonction / Poste</th><th>Numéro de compte / RIB</th><th class="num">Montant Net à Virer (FCFA)</th></tr></thead>
  <tbody>
    ${S.map((s,i)=>`<tr>
      <td>${String(i+1).padStart(2,'0')}</td>
      <td>${s.nom_prenom}</td>
      <td>${s.poste||''}</td>
      <td>${s.numero_compte||''}</td>
      <td class="num">${fmt(s.net_a_payer!=null?s.net_a_payer:s.montant)}</td>
    </tr>`).join('')}
    <tr class="total"><td colspan="4">TOTAL</td><td class="num">${fmt(total)} F CFA</td></tr>
  </tbody>
</table>
<div class="mode">
  <strong>Mode de règlement :</strong><br>
  <span class="chk"></span> Virement bancaire &nbsp;&nbsp;
  <span class="chk"></span> Chèque global &nbsp;&nbsp;
  <span class="chk"></span> Autre (à préciser) : ___________________________
</div>
<div class="signatures">
  <div class="sig">
    <strong>Établi par :</strong><br>
    Nom : ${_cfgEtat('etabli_par_nom')}<br>
    Fonction : ${_cfgEtat('etabli_par_fonction')}<br>
    Signature :<div class="l"></div>
    Date : ${dateEtab}
  </div>
  <div class="sig">
    <strong>Visa du Responsable hiérarchique :</strong><br>
    Nom : ${_cfgEtat('responsable_nom')}<br>
    Signature :<div class="l"></div>
  </div>
  <div class="sig">
    <strong>Visa du ${_cfgEtat('comptable_libelle')} :</strong><br>
    Nom : ___________________<br>
    Signature :<div class="l"></div>
  </div>
</div>
</body></html>`;

  const win=window.open('','_blank','width=800,height=1000');
  if(!win){ notify('Popup bloqué — autorisez les popups','r'); return; }
  win.document.write(html); win.document.close(); win.focus();
  setTimeout(()=>{ win.print(); },400);
}

// ── Pré-remplir le select ouvrier dans la saisie de salaire ──
async function remplirSelectOuvriers(){
  const sel=document.getElementById('sal_ouvrier');
  if(!sel) return;
  const all=await loadOuvriers();
  const actifs=all.filter(o=>o.statut!=='inactif');
  sel.innerHTML='<option value="">— Saisie libre —</option>'+
    actifs.map(o=>`<option value="${o.id}">${o.nom_prenom}${o.fonction?' ('+o.fonction+')':''}</option>`).join('');
}
function onSalOuvrierChange(){
  const id=document.getElementById('sal_ouvrier')?.value;
  const o=GP_OUVRIERS.find(x=>x.id===id);
  const set=(k,v)=>{ const e=document.getElementById(k); if(e)e.value=v??''; };
  if(o){
    set('sal_nom',o.nom_prenom); set('sal_matricule',o.matricule);
    set('sal_montant',o.salaire_base||'');
  }
}

// Export Node (tests) — sans effet dans le navigateur
if(typeof module!=='undefined' && module.exports){ module.exports={ calculerPaie, minutesRetard }; }
