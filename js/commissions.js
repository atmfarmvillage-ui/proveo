// ══════════════════════════════════════════════════
// PROVENDA — COMMISSIONS PDV (hors caisse)
// Une commission (ex. 500 F / sac d'aliment lapin vendu par le PDV principal)
// s'accumule dans un REGISTRE SÉPARÉ `gp_commissions` à chaque vente au DÉTAIL.
// → AUCUN mouvement de caisse : la caisse reste = argent réellement encaissé.
// Le règlement au bénéficiaire se fait séparément (un seul vrai versement).
// Règles configurables par l'admin : PDV × espèce → montant/sac (gp_commissions_regles).
// ══════════════════════════════════════════════════

var GP_COMM_REGLES = null;   // cache des règles actives
var _COMM_DETAIL = {};        // détail par PDV pour le rendu

async function chargerReglesCommission(force){
  if(GP_COMM_REGLES && !force) return GP_COMM_REGLES;
  try{
    const{data}=await SB.from('gp_commissions_regles').select('*')
      .eq('admin_id',GP_ADMIN_ID).eq('actif',true);
    GP_COMM_REGLES = data||[];
  }catch(e){ GP_COMM_REGLES = []; }
  return GP_COMM_REGLES;
}

// Espèce d'une formule
function _commEspece(formuleNom){
  const f=(typeof getFormule==='function' && getFormule(formuleNom))
    || (typeof FORMULES_SADARI!=='undefined' ? (FORMULES_SADARI||[]).find(x=>x.nom===formuleNom) : null);
  return f?.espece || null;
}

// Nb de sacs d'une ligne (même logique que les points fidélité ; vrac = équivalent sacs)
function _commSacs(l){
  const cond=String(l.conditionnement||'kg');
  const qte=Number(l.quantite)||0;
  if(cond==='25'||cond==='50'){
    const poids=Number(cond);
    return Number(l.nb_sacs)>0 ? Number(l.nb_sacs) : Math.round(qte/poids);
  }
  // vrac (kg) → équivalent sacs au prorata du poids de sac de la formule
  const ps=(typeof GP_POIDS_SAC_VENTE!=='undefined' && GP_POIDS_SAC_VENTE[l.formule_nom]) || 25;
  return ps>0 ? (qte/ps) : 0;
}

// Rôle de commission déduit du BADGE du client (gp_clients.attribution).
// Un client badgé « groupe » (réservé) ou non badgé n'ouvre aucune commission de personne :
// seule la règle PDV s'applique. C'est ce qui remplace la liste de clients réservés en annexe.
function _commRoleClient(client){
  if(!client) return null;
  if(client.attribution==='commerciale') return client.residuel ? 'commerciale_residuelle' : 'commerciale';
  if(client.attribution==='secretaire')  return 'secretaire';
  return null;
}

// Trouve la règle applicable pour (rôle, PDV, espèce, formule).
// Règle sans PDV = tous PDV ; sans formule = toutes formules ; sans espèce = toutes espèces.
// Priorité à la plus spécifique : formule > espèce > PDV.
// Les règles existantes n'ont pas de rôle → 'pdv' par défaut : l'ancien comportement est intact.
function _commRegle(pointVente, espece, formuleNom, typeVente, role){
  const regles=GP_COMM_REGLES||[];
  const cands=regles.filter(r=>
    ((r.role_beneficiaire||'pdv')===(role||'pdv')) &&
    (!r.point_vente || r.point_vente===(pointVente||null)) &&
    (!r.formule_nom || r.formule_nom===formuleNom) &&
    (!r.espece || r.espece===espece) &&
    (!r.type_vente || r.type_vente===typeVente));
  const sc=r=>(r.formule_nom?4:0)+(r.espece?2:0)+(r.point_vente?1:0)+(r.type_vente?1:0);
  cands.sort((a,b)=> sc(b)-sc(a));
  return cands[0]||null;
}

// Calcule les commissions d'une vente. estGros → type de vente ('gros' sinon 'detail').
// La règle applicable dépend du type de vente (détail et gros = 2 barèmes distincts).
// `client` = la fiche gp_clients (badge d'attribution). Une même vente peut produire
// PLUSIEURS commissions : celle du PDV (comme avant) ET celle de la personne qui suit
// le client. La part de la secrétaire SE DÉDUIT de celle de la commerciale (décision DG
// du 29/08/2026) : ex. barème résiduel 50 F = 25 F secrétaire + 25 F commerciale.
function calcCommissionVente(lignes, pointVente, estGros, client){
  const typeVente = estGros ? 'gros' : 'detail';
  // Client badgé « Groupe » : AUCUNE commission, pas même celle du point de vente.
  // C'est ce que « réservé » veut dire — sinon le badge ne tient pas sa promesse.
  if(client && client.attribution==='groupe') return [];
  const roles=['pdv'];
  const rc=_commRoleClient(client);
  if(rc) roles.push(rc);
  const out=[];
  (lignes||[]).forEach(l=>{
    if(l.type_produit!=='formule') return;
    const esp=_commEspece(l.formule_nom);
    if(!esp) return;
    const sacs=_commSacs(l);
    if(sacs<=0) return;
    const nbSacs=Math.round(sacs*100)/100;
    // Le bénéficiaire est FIGÉ ici, à la vente : réattribuer le client demain
    // ne doit jamais réécrire les commissions déjà acquises.
    const push=(role, parSac)=>{
      const montant=Math.round(sacs*Number(parSac));
      if(montant<=0) return;
      const perso=(role!=='pdv' && role!=='secretaire_pdv');
      out.push({
        espece:esp, formule_nom:l.formule_nom, type_vente:typeVente, nb_sacs:nbSacs,
        montant_unitaire:Number(parSac), montant,
        role_beneficiaire: role==='secretaire_pdv' ? 'secretaire' : role,
        beneficiaire_id: perso ? ((client&&client.responsable_id)||null) : null,
        beneficiaire_nom: perso ? ((client&&client.responsable_nom)||null) : null
      });
    };
    roles.forEach(role=>{
      const r=_commRegle(pointVente, esp, l.formule_nom, typeVente, role);
      if(!r || !Number(r.montant_par_sac)) return;
      const parSac=Number(r.montant_par_sac);
      // Quand la commerciale suit le client mais que la vente est traitée au point de vente,
      // la part de la secrétaire SE DÉDUIT de la sienne — elle ne s'y ajoute pas.
      // Le coût total pour le Groupe reste donc celui du barème commercial.
      if(role==='commerciale' || role==='commerciale_residuelle'){
        const rs=_commRegle(pointVente, esp, l.formule_nom, typeVente, 'secretaire');
        const partSec=Math.min(Number(rs&&rs.montant_par_sac)||0, parSac);
        if(partSec>0) push('secretaire_pdv', partSec);      // créditée au point de vente
        push(role, parSac-partSec);
        return;
      }
      push(role, parSac);
    });
  });
  return out;
}

// Enregistre les commissions d'une vente (appelé à la vente). ZÉRO mouvement de caisse.
// Ne doit JAMAIS bloquer la vente (try/catch silencieux).
async function enregistrerCommissionsVente(venteId, lignes, pointVente, estGros, client){
  try{
    await chargerReglesCommission();
    if(!(GP_COMM_REGLES||[]).length) return;
    const comms=calcCommissionVente(lignes, pointVente, estGros, client);
    if(!comms.length) return;
    const rows=comms.map(c=>({
      admin_id:GP_ADMIN_ID, vente_id:venteId, point_vente:pointVente||null,
      espece:c.espece, formule_nom:c.formule_nom, type_vente:c.type_vente, nb_sacs:c.nb_sacs,
      montant_unitaire:c.montant_unitaire, montant:c.montant,
      client_id:(client&&client.id)||null,
      role_beneficiaire:c.role_beneficiaire, beneficiaire_id:c.beneficiaire_id, beneficiaire_nom:c.beneficiaire_nom,
      date:today(), statut:'due',
      enregistre_par:GP_USER?.id, enregistre_par_nom:GP_USER?.email?.split('@')[0]
    }));
    await SB.from('gp_commissions').insert(rows);
  }catch(e){ /* silencieux : la commission ne bloque jamais la vente */ }
}

// Libellé lisible du titre auquel la commission est due.
function _commLibelleRole(r){
  return ({ pdv:'🏪 Point de vente', commerciale:'👤 Commercial(e)',
            commerciale_residuelle:'👤 Résiduel', secretaire:'📋 Secrétaire' })[r||'pdv'] || (r||'—');
}

// ── AFFICHAGE ─────────────────────────────────────
// Admin / gérant / siège : voient TOUTES les commissions (par PDV) + peuvent régler.
// Un membre de PDV : voit uniquement SES commissions (créance due), sans réglage.
function _commPeutRegler(){
  // AVANT : « pas de point de vente » suffisait à pouvoir régler. Depuis que des personnes
  // (commerciales) sont bénéficiaires SANS être rattachées à un PDV, cette condition leur
  // aurait permis de solder leurs PROPRES commissions et de créer la sortie de caisse.
  // Le règlement est donc réservé à l'admin et au gérant.
  return GP_ROLE==='admin' || GP_EST_GERANT;
}

async function renderCommissions(){
  const root=document.getElementById('commissions-content');
  if(!root) return;
  root.innerHTML='<div style="padding:20px;color:var(--textm)">⏳ Chargement…</div>';
  const gestion=_commPeutRegler();
  await chargerReglesCommission(true);
  // Liste des PDV (pour la config) si pas déjà chargée par un autre module.
  // NB : GP_PDV_LIST est un `let` (distribution.js) → on assigne la variable, pas window.
  if(typeof GP_PDV_LIST==='undefined' || !GP_PDV_LIST || !GP_PDV_LIST.length){
    try{
      const{data:_p}=await SB.from('gp_points_vente').select('nom,type_pdv').eq('admin_id',GP_ADMIN_ID).order('nom');
      GP_PDV_LIST=_p||[];
    }catch(_){}
  }

  // Commissions (scopées : un PDV ne voit que les siennes)
  // Toutes les lignes, page par page : le serveur coupe sans prévenir à 1000.
  const construire=()=>{
  let q=SB.from('gp_commissions').select('*').eq('admin_id',GP_ADMIN_ID);
  if(!gestion){
    // Une commerciale n'est rattachée à aucun PDV : sans ce filtre elle ne verrait rien.
    const mien=(typeof GP_MEMBRE_ID!=='undefined' && GP_MEMBRE_ID) ? GP_MEMBRE_ID : null;
    const pv=(typeof GP_POINT_VENTE!=='undefined' && GP_POINT_VENTE) ? GP_POINT_VENTE : null;
    if(pv && mien)      q=q.or(`point_vente.eq.${pv},beneficiaire_id.eq.${mien}`);
    else if(pv)         q=q.eq('point_vente',pv);
    else if(mien)       q=q.eq('beneficiaire_id',mien);
    else                q=q.eq('point_vente','__aucun__');   // ni PDV ni identité : on ne montre rien
  }
  return q;
  };
  let C;
  try{
    C=await _impToutesPages(construire);
  }catch(error){
    const msg=String(error&&error.message||error);
    root.innerHTML=/gp_commissions/.test(msg)&&/exist|schema cache/i.test(msg)
      ? `<div class="card"><div style="padding:16px;color:var(--textm)">Le suivi des commissions n'est pas encore activé. Passe le SQL <b>gp_commissions</b> (fourni dans le chat).</div></div>`
      : `<div class="card"><div style="padding:16px;color:var(--red)">Commissions illisibles, lecture incomplète : ${msg}</div></div>`;
    return;
  }
  C.sort((x,y)=>String(y.date||'').localeCompare(String(x.date||'')));

  // Agrégats par PDV
  const parPdv={};
  const moisCourant=(typeof thisMonth==='function'?thisMonth():new Date().toISOString().slice(0,7));
  C.forEach(c=>{
    // Regroupement par BÉNÉFICIAIRE : une personne quand la vente était rattachée à un
    // client qu'elle suit, le point de vente sinon. On règle ensuite groupe par groupe.
    const pv=c.beneficiaire_nom || c.point_vente || '—';
    const p=parPdv[pv]=parPdv[pv]||{due:0,dueMois:0,regle:0,lignes:[],personne:!!c.beneficiaire_nom};
    if(c.beneficiaire_nom) p.personne=true;
    const m=Number(c.montant||0);
    if(c.statut==='regle'){ p.regle+=m; }
    else { p.due+=m; if((c.date||'').startsWith(moisCourant)) p.dueMois+=m; }
    p.lignes.push(c);
  });
  _COMM_DETAIL=parPdv;

  const totalDue=Object.values(parPdv).reduce((s,p)=>s+p.due,0);

  // Bloc config (admin uniquement)
  const configBloc = (GP_ROLE==='admin'||GP_EST_GERANT) ? _commConfigCard() : '';
  // « Apporté par » : vue d'AUDIT, réservée à qui peut régler. Un membre n'a pas
  // à voir ce que les autres apportent.
  const apporteBloc = gestion ? await _commApporteBloc(C, moisCourant) : '';

  const pdvKeys=Object.keys(parPdv).sort((a,b)=>parPdv[b].due-parPdv[a].due);
  const cards = pdvKeys.length ? pdvKeys.map(pv=>{
    const p=parPdv[pv];
    const detId='comm-det-'+pv.replace(/[^a-zA-Z0-9]/g,'');
    return `<div class="card">
      <div class="card-title"><div class="ct-left"><span>${p.personne?'👤':'🧾'} ${pv==='—'?'Production':pv}</span></div>
        ${gestion&&p.due>0?`<button class="btn btn-g btn-sm" onclick="reglerCommissions('${pv.replace(/'/g,"\\'")}')">✅ Régler ${fmt(p.due)} F</button>`:''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(p.due)} F</div><div class="econo-lbl">Commission due</div></div>
        <div class="econo-box"><div class="econo-val">${fmt(p.dueMois)} F</div><div class="econo-lbl">Due ce mois</div></div>
        <div class="econo-box"><div class="econo-val" style="color:var(--green)">${fmt(p.regle)} F</div><div class="econo-lbl">Déjà réglée</div></div>
      </div>
      <div style="font-size:11px;color:var(--textm);cursor:pointer" onclick="var e=document.getElementById('${detId}');if(e)e.style.display=e.style.display==='none'?'block':'none'">▸ Détail des ventes (${p.lignes.length})</div>
      <div id="${detId}" style="display:none;overflow-x:auto;margin-top:6px"><table class="tbl" style="font-size:11px"><thead><tr>
        <th>Date</th><th>Espèce</th><th>Formule</th><th>Type</th><th>Titre</th><th class="num">Sacs</th><th class="num">/sac</th><th class="num">Commission</th><th>Statut</th>
      </tr></thead><tbody>
        ${p.lignes.slice(0,300).map(c=>`<tr>
          <td style="font-size:10px">${c.date||''}</td>
          <td style="text-transform:capitalize">${c.espece||'—'}</td>
          <td style="font-size:10px">${c.formule_nom||'—'}</td>
          <td style="font-size:10px">${c.type_vente==='gros'?'💼 Gros':'🛒 Détail'}</td>
          <td style="font-size:10px">${_commLibelleRole(c.role_beneficiaire)}</td>
          <td class="num">${c.nb_sacs||0}</td>
          <td class="num">${fmt(c.montant_unitaire||0)}</td>
          <td class="num" style="font-weight:700">${fmt(c.montant||0)}</td>
          <td>${c.statut==='regle'?'<span class="badge bdg-g" style="font-size:9px">réglée</span>':'<span class="badge bdg-gold" style="font-size:9px">due</span>'}</td>
        </tr>`).join('')}
      </tbody></table></div>
    </div>`;
  }).join('') : `<div class="card"><div style="padding:16px;color:var(--textm)">Aucune commission enregistrée pour l'instant. Elles s'accumuleront automatiquement aux ventes au détail correspondant à une règle.</div></div>`;

  const entete=`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(totalDue)} F</div><div class="econo-lbl">Total commissions dues</div></div>
    <div class="econo-box"><div class="econo-val">${pdvKeys.length}</div><div class="econo-lbl">PDV concernés</div></div>
  </div>
  <div style="font-size:11px;color:var(--textm);margin-bottom:10px">💡 Les commissions n'entrent PAS dans la caisse. Le règlement (bouton « Régler ») crée un seul mouvement de caisse au moment du versement réel.</div>`;

  root.innerHTML = entete + apporteBloc + configBloc + cards;
}

// ── QUI A APPORTÉ QUOI (admin) ────────────────────
// Le rattachement vit sur le CLIENT ; la commission, elle, fige son
// bénéficiaire à la vente. Les deux lectures sont donc différentes et on ne
// les additionne jamais :
//   · ACQUIS = les lignes de `gp_commissions`, figées. C'est ce qui se paie,
//     et c'est opposable : réattribuer un client demain ne réécrit pas le passé.
//   · RATTACHÉ AUJOURD'HUI = le badge actuel du client. C'est ce que la vente
//     RAPPORTERAIT si un barème existait. Utile pour décider, jamais pour payer.
function _commEtiqApporteur(cl, pointVente){
  const a=String((cl&&cl.attribution)||'pdv').toLowerCase();
  const nom=((cl&&cl.responsable_nom)||'').trim();
  if(a==='groupe')                 return {cle:'groupe', lbl:'🏢 Clients du Groupe', aide:'aucune commission, pour personne'};
  if(a==='commerciale' && nom)     return {cle:'c:'+nom, lbl:'👤 '+nom, aide:'commercial(e)'};
  if(a==='secretaire'  && nom)     return {cle:'s:'+nom, lbl:'📋 '+nom, aide:'secrétaire'};
  return {cle:'pdv:'+(pointVente||'—'), lbl:'🏪 '+(pointVente||'Production'), aide:'point de vente'};
}

// La même étiquette, vue depuis une ligne de commission déjà figée.
function _commEtiqLigne(c){
  const nom=(c.beneficiaire_nom||'').trim();
  if(nom) return (c.role_beneficiaire==='secretaire'?'s:':'c:')+nom;
  return 'pdv:'+(c.point_vente||'—');
}

async function _commApporteBloc(lignesComm, mois){
  const d0=mois+'-01';
  let V=[], CL=[];
  try{
    // Page par page : un mois dépasse vite 1000 ventes, et le serveur coupe sans prévenir.
    [V,CL]=await Promise.all([
      _impToutesPages(()=>SB.from('gp_ventes').select('id,date,client_id,client_nom,point_vente,montant_total')
        .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).gte('date',d0)),
      _impToutesPages(()=>SB.from('gp_clients').select('id,nom,attribution,responsable_nom')
        .eq('admin_id',GP_ADMIN_ID)),
    ]);
    V.sort((x,y)=>String(y.date||'').localeCompare(String(x.date||'')));
  }catch(e){
    // Un bloc muet ferait chercher un chiffre qui n'existe pas : on dit pourquoi.
    return `<div class="card"><div class="card-title"><div class="ct-left"><span>🤝 Apporté par</span></div></div>
      <div style="padding:10px;font-size:12px;color:var(--textm)">Lecture impossible : ${String(e&&e.message||e)}</div></div>`;
  }

  const parId={}; CL.forEach(c=>{ parId[c.id]=c; });

  // 1. Le cumul par apporteur : ventes + chiffre d'affaires (badge ACTUEL).
  const A={};
  V.forEach(v=>{
    const e=_commEtiqApporteur(parId[v.client_id], v.point_vente);
    const a=A[e.cle]=A[e.cle]||{lbl:e.lbl, aide:e.aide, n:0, ca:0, acquis:0};
    a.n++; a.ca+=Number(v.montant_total)||0;
  });
  // 2. La commission ACQUISE du mois, figée, rangée sous la même étiquette.
  (lignesComm||[]).forEach(c=>{
    if(!String(c.date||'').startsWith(mois)) return;
    const cle=_commEtiqLigne(c);
    const a=A[cle]=A[cle]||{lbl:cle.startsWith('pdv:')?('🏪 '+cle.slice(4)):('👤 '+cle.slice(2)), aide:'', n:0, ca:0, acquis:0};
    a.acquis+=Number(c.montant)||0;
  });

  const cles=Object.keys(A).sort((x,y)=>A[y].ca-A[x].ca);
  const totCA=cles.reduce((t,k)=>t+A[k].ca,0);
  const totAcq=cles.reduce((t,k)=>t+A[k].acquis,0);

  const tabApporteurs = !cles.length ? '<div style="font-size:12px;color:var(--textm);padding:8px 0">Aucune vente ce mois-ci.</div>'
   : `<div style="overflow-x:auto"><table class="tbl" style="font-size:12px"><thead><tr>
        <th>Apporteur</th><th class="num">Ventes</th><th class="num">Chiffre d'affaires</th><th class="num">Commission acquise</th>
      </tr></thead><tbody>
      ${cles.map(k=>`<tr>
        <td><b>${A[k].lbl}</b>${A[k].aide?` <span style="font-size:10px;color:var(--textm)">· ${A[k].aide}</span>`:''}</td>
        <td class="num">${A[k].n||'—'}</td>
        <td class="num">${A[k].ca?fmt(Math.round(A[k].ca))+' F':'—'}</td>
        <td class="num" style="font-weight:700;color:${A[k].acquis?'var(--gold)':'var(--textm)'}">${A[k].acquis?fmt(Math.round(A[k].acquis))+' F':'0 F'}</td>
      </tr>`).join('')}
      </tbody></table></div>`;

  // 3. Les clients qui ACHÈTENT sans apporteur : c'est là que dort l'argent.
  const sans={};
  V.forEach(v=>{
    const cl=parId[v.client_id];
    const a=String((cl&&cl.attribution)||'pdv').toLowerCase();
    if(a==='commerciale'||a==='secretaire') return;
    const id=v.client_id||('pv:'+(v.point_vente||'—'));
    const o=sans[id]=sans[id]||{id:v.client_id||null, nom:(cl&&cl.nom)||v.client_nom||'(comptoir)',
                                groupe:(a==='groupe'), pv:v.point_vente||'—', n:0, ca:0};
    o.n++; o.ca+=Number(v.montant_total)||0;
  });
  const sKeys=Object.keys(sans).sort((x,y)=>sans[y].ca-sans[x].ca);
  const caSans=sKeys.reduce((t,k)=>t+sans[k].ca,0);
  const tabSans = !sKeys.length ? '<div style="font-size:12px;color:var(--textm);padding:8px 0">Toutes les ventes du mois sont rattachées à quelqu\'un.</div>'
   : `<div style="overflow-x:auto"><table class="tbl" style="font-size:11.5px"><thead><tr>
        <th>Client</th><th>Point de vente</th><th class="num">Ventes</th><th class="num">CA</th><th></th>
      </tr></thead><tbody>
      ${sKeys.slice(0,200).map(k=>{const o=sans[k];return `<tr>
        <td>${String(o.nom).replace(/</g,'&lt;')}${o.groupe?' <span class="badge bdg-g" style="font-size:9px">Groupe</span>':''}</td>
        <td style="font-size:10px">${String(o.pv).replace(/</g,'&lt;')}</td>
        <td class="num">${o.n}</td>
        <td class="num">${fmt(Math.round(o.ca))} F</td>
        <td class="num">${(o.id && !o.groupe)?`<button class="btn btn-out btn-sm" onclick="_commRattacher('${o.id}')">🤝 Rattacher</button>`:''}</td>
      </tr>`;}).join('')}
      </tbody></table></div>`;

  // 4. Le détail, vente par vente.
  const lignes=V.slice(0,400).map(v=>{
    const cl=parId[v.client_id];
    const e=_commEtiqApporteur(cl, v.point_vente);
    const acq=(lignesComm||[]).filter(c=>c.vente_id===v.id).reduce((t,c)=>t+(Number(c.montant)||0),0);
    return `<tr>
      <td style="font-size:10px">${v.date||''}</td>
      <td style="font-size:11px">${String((cl&&cl.nom)||v.client_nom||'—').replace(/</g,'&lt;')}</td>
      <td style="font-size:11px">${e.lbl}</td>
      <td style="font-size:10px">${String(v.point_vente||'—').replace(/</g,'&lt;')}</td>
      <td class="num">${fmt(Math.round(Number(v.montant_total)||0))} F</td>
      <td class="num" style="font-weight:700;color:${acq?'var(--gold)':'var(--textm)'}">${acq?fmt(Math.round(acq))+' F':'—'}</td>
    </tr>`;
  }).join('');

  return `<div class="card">
    <div class="card-title"><div class="ct-left"><span>🤝 Apporté par — ${mois}</span></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <div class="econo-box"><div class="econo-val">${fmt(Math.round(totCA))} F</div><div class="econo-lbl">CA du mois</div></div>
      <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(Math.round(totAcq))} F</div><div class="econo-lbl">Commission acquise</div></div>
      <div class="econo-box"><div class="econo-val" style="color:${caSans?'var(--red)':'var(--green)'}">${fmt(Math.round(caSans))} F</div><div class="econo-lbl">CA sans apporteur</div></div>
    </div>
    ${tabApporteurs}
    <div style="font-size:11px;color:var(--textm);margin-top:8px;line-height:1.5">
      💡 Le <b>chiffre d'affaires</b> est rangé selon le rattachement <b>d'aujourd'hui</b> : c'est ce que la vente
      rapporterait si un barème existait. La <b>commission acquise</b>, elle, est <b>figée à la vente</b> — réattribuer
      un client demain ne réécrit jamais le passé. Les deux ne s'additionnent pas.
    </div>

    <div style="font-size:11.5px;color:var(--textm);cursor:pointer;margin-top:12px" onclick="var e=document.getElementById('comm-sans');if(e)e.style.display=e.style.display==='none'?'block':'none'">▸ Clients qui achètent sans apporteur (${sKeys.length})</div>
    <div id="comm-sans" style="display:none;margin-top:6px">
      <div style="font-size:11px;color:var(--textm);margin-bottom:6px">Les clients <b>du Groupe</b> n'ont pas de bouton : leurs achats, même à venir, n'ouvrent droit à aucune commission — décision du 29/08.</div>
      ${tabSans}
    </div>

    <div style="font-size:11.5px;color:var(--textm);cursor:pointer;margin-top:10px" onclick="var e=document.getElementById('comm-ventes');if(e)e.style.display=e.style.display==='none'?'block':'none'">▸ Le détail, vente par vente (${V.length})</div>
    <div id="comm-ventes" style="display:none;overflow-x:auto;margin-top:6px"><table class="tbl" style="font-size:11px"><thead><tr>
      <th>Date</th><th>Client</th><th>Apporté par</th><th>PDV</th><th class="num">Montant</th><th class="num">Commission</th>
    </tr></thead><tbody>${lignes}</tbody></table></div>
  </div>`;
}

// Ouvrir la fiche client depuis ici. `openEditClient` lit `GP_CLIENTS`, qui peut
// être vide sur cette page : sans ce chargement le bouton ne ferait RIEN, sans
// un mot. Même règle que partout — on agit, ou on dit pourquoi on ne peut pas.
async function _commRattacher(id){
  try{
    if(typeof GP_CLIENTS==='undefined' || !GP_CLIENTS || !GP_CLIENTS.length){
      if(typeof loadClients==='function') await loadClients();
    }
    if(typeof openEditClient!=='function'){
      notify("Ouvre la page Clients pour rattacher cette fiche.",'r'); return;
    }
    await openEditClient(id);
  }catch(e){ notify('Fiche introuvable : '+(e&&e.message||e),'r'); }
}

// ── CONFIG DES RÈGLES (admin) ─────────────────────
// Sélecteur d'aliment : "Toutes espèces", puis par espèce → "Toutes les formules X" + chaque formule.
function _commAlimentOptions(){
  const list=(typeof getAllFormules==='function'?getAllFormules():(typeof FORMULES_SADARI!=='undefined'?FORMULES_SADARI:[]))||[];
  const byEsp={};
  list.forEach(f=>{ if(!f||!f.nom) return; const e=f.espece||'autre'; (byEsp[e]=byEsp[e]||[]).push(f.nom); });
  let html='<option value="">Toutes espèces / tous aliments</option>';
  Object.keys(byEsp).sort().forEach(e=>{
    const ic=(typeof ESPECE_ICON!=='undefined'&&ESPECE_ICON[e])||'🌾';
    html+=`<optgroup label="${ic} ${e}">`;
    html+=`<option value="esp:${e}">— Toutes les formules ${e} —</option>`;
    byEsp[e].sort().forEach(n=>{ html+=`<option value="form:${String(n).replace(/"/g,'&quot;')}">${n}</option>`; });
    html+='</optgroup>';
  });
  return html;
}
function _commConfigCard(){
  const optEsp = _commAlimentOptions();
  const pdvs = (typeof GP_PDV_LIST!=='undefined' && GP_PDV_LIST.length) ? GP_PDV_LIST : [];
  const optPdv = '<option value="">Tous les PDV</option>'
    + pdvs.map(p=>`<option value="${(p.nom||'').replace(/"/g,'&quot;')}">${p.nom}${p.type_pdv==='principal'?' (principal)':''}</option>`).join('');
  const regles=GP_COMM_REGLES||[];
  const liste = regles.length ? `<div style="overflow-x:auto;margin-top:8px"><table class="tbl" style="font-size:11px"><thead><tr>
      <th>Pour qui</th><th>PDV</th><th>Aliment</th><th>Type</th><th class="num">Montant / sac</th><th></th></tr></thead><tbody>
      ${regles.map(r=>`<tr>
        <td style="font-size:10px">${_commLibelleRole(r.role_beneficiaire)}</td>
        <td>${r.point_vente||'<i>Tous</i>'}</td>
        <td style="text-transform:capitalize">${r.formule_nom?('🎯 '+r.formule_nom):(r.espece?r.espece:'<i>Toutes</i>')}</td>
        <td style="font-size:10px">${r.type_vente==='gros'?'💼 Gros':r.type_vente==='detail'?'🛒 Détail':'Les deux'}</td>
        <td class="num" style="font-weight:700">${fmt(r.montant_par_sac||0)} F</td>
        <td><button class="btn btn-red btn-sm" style="padding:2px 7px" onclick="supprimerRegleCommission('${r.id}')">🗑</button></td>
      </tr>`).join('')}
    </tbody></table></div>` : '<div style="font-size:11px;color:var(--textm);margin-top:6px">Aucune règle. Ajoute-en une ci-dessous (ex. Principal · lapin · 500 F/sac).</div>';
  return `<div class="card">
    <div class="card-title"><div class="ct-left"><span>⚙️ Règles de commission (admin)</span></div></div>
    <div style="font-size:11px;color:var(--textm);margin-bottom:8px">Montant versé au PDV vendeur, par sac d'aliment vendu. Barème distinct possible pour le <b>détail</b> et le <b>gros</b> (ex. détail 500 F, gros 200 F).</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 0.9fr 0.9fr auto;gap:8px;align-items:end">
      <div class="fr" style="margin:0"><label>Pour qui</label>
        <select id="comm-r-role">
          <option value="pdv">🏪 Point de vente</option>
          <option value="commerciale">👤 Commercial(e) — client qu'elle a gagné</option>
          <option value="commerciale_residuelle">👤 Commercial(e) — taux résiduel</option>
          <option value="secretaire">📋 Secrétaire — se déduit de la part commerciale</option>
        </select>
      </div>
      <div class="fr" style="margin:0"><label>PDV</label><select id="comm-r-pdv">${optPdv}</select></div>
      <div class="fr" style="margin:0"><label>Aliment (formule ou espèce)</label><select id="comm-r-esp">${optEsp}</select></div>
      <div class="fr" style="margin:0"><label>Type de vente</label>
        <select id="comm-r-type"><option value="detail">🛒 Détail</option><option value="gros">💼 Gros</option><option value="">Les deux</option></select>
      </div>
      <div class="fr" style="margin:0"><label>Montant / sac (F)</label><input type="number" id="comm-r-montant" placeholder="500"></div>
      <button class="btn btn-g" onclick="ajouterRegleCommission()">+ Ajouter</button>
    </div>
    ${liste}
  </div>`;
}

async function ajouterRegleCommission(){
  if(!(GP_ROLE==='admin'||GP_EST_GERANT)){ notify('Réservé à l\'admin','r'); return; }
  let pv=document.getElementById('comm-r-pdv')?.value||'';
  const sel=document.getElementById('comm-r-esp')?.value||''; // '', 'esp:lapin', 'form:LAPIN Repro A'
  const type_vente=document.getElementById('comm-r-type')?.value||null; // 'detail' | 'gros' | '' (les deux)
  const montant=+document.getElementById('comm-r-montant')?.value||0;
  if(!montant){ notify('Entre le montant par sac','r'); return; }
  const point_vente = pv||null; // vide = tous les PDV ; sinon nom du PDV
  let espece=null, formule_nom=null;
  if(sel.startsWith('form:')){ formule_nom=sel.slice(5); espece=_commEspece(formule_nom)||null; }
  else if(sel.startsWith('esp:')){ espece=sel.slice(4); }
  const role_beneficiaire=document.getElementById('comm-r-role')?.value||'pdv';
  const{error}=await SB.from('gp_commissions_regles').insert({
    admin_id:GP_ADMIN_ID, point_vente, espece, formule_nom, type_vente:type_vente||null, role_beneficiaire,
    montant_par_sac:montant, actif:true
  });
  if(error){ notify('Erreur : '+error.message,'r'); return; }
  notify('Règle de commission ajoutée ✓','gold');
  await chargerReglesCommission(true);
  renderCommissions();
}

async function supprimerRegleCommission(id){
  if(!(GP_ROLE==='admin'||GP_EST_GERANT)){ notify('Réservé à l\'admin','r'); return; }
  if(!confirm('Supprimer cette règle de commission ?')) return;
  await SB.from('gp_commissions_regles').delete().eq('id',id).eq('admin_id',GP_ADMIN_ID);
  await chargerReglesCommission(true);
  renderCommissions();
}

// ── RÈGLEMENT (le SEUL moment où la caisse bouge) ──
async function reglerCommissions(pv){
  if(!_commPeutRegler()){ notify('Réservé à l\'admin / au siège','r'); return; }
  const p=_COMM_DETAIL[pv];
  if(!p || p.due<=0){ notify('Rien à régler pour ce PDV','r'); return; }
  const label = pv==='—'?'Production':pv;
  // « Régler » ne touche AUCUNE caisse (règle confirmée par l'owner le 16/09/2026) : c'est le
  // point de vente qui encaisse les ventes et garde sa commission sur ce qu'il reverse, et une
  // personne (👤) est payée avec son salaire. Cet argent ne passe jamais par Caisse Production :
  // une sortie de caisse ici le compterait une seconde fois. Régler = marquer réglé.
  if(!confirm(`Régler ${fmt(p.due)} F de commission à « ${label} » ?\n\n`
    + (p.personne
        ? `Payée avec le salaire : aucun mouvement de caisse.`
        : `Le point de vente garde sa commission sur son reversement : aucun mouvement de caisse.`)
    + `\nLes commissions concernées passeront en « réglée ».`)) return;

  // 2) Marquer les commissions dues de ce PDV comme réglées
  const ids=(p.lignes||[]).filter(c=>c.statut!=='regle').map(c=>c.id);
  if(ids.length){
    const{error}=await SB.from('gp_commissions').update({statut:'regle', date_reglement:today()})
      .in('id',ids).eq('admin_id',GP_ADMIN_ID);
    if(error){ notify('Erreur règlement : '+error.message,'r'); return; }
  }
  notify(`✅ ${fmt(p.due)} F de commission réglés à ${label}`+(p.personne?' — avec le salaire':' — gardés sur son reversement'),'gold');
  renderCommissions();
}

// Enregistrer le rendu de page
if(typeof PAGE_RENDERERS!=='undefined'){
  PAGE_RENDERERS.commissions = function(){ if(typeof renderCommissions==='function') renderCommissions(); };
}
