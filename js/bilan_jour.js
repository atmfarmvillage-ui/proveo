// ══════════════════════════════════════════════════
// PROVENDA — BILAN JOURNALIER & CLÔTURE DE CAISSE (par PDV)
// CA + encaissé + dépenses + réconciliation cash physique
// Attendu = SOLDE CUMULÉ de la caisse du PDV (tout le tiroir). Écart enregistré.
// ══════════════════════════════════════════════════

// Solde cumulé d'une caisse jusqu'à une date incluse (solde_initial + entrées − sorties ± transferts ± ajustements)
function soldeCaisseCumul(caisse, mvts, dateMax){
  let s=Number(caisse.solde_initial||0);
  (mvts||[]).forEach(m=>{
    if(m.date_mouvement && dateMax && m.date_mouvement>dateMax) return;
    if(m.type==='entree' && m.caisse_id===caisse.id) s+=Number(m.montant||0);
    else if(m.type==='sortie' && m.caisse_id===caisse.id) s-=Number(m.montant||0);
    else if(m.type==='ajustement' && m.caisse_id===caisse.id) s+=Number(m.montant||0);
    else if(m.type==='transfert' && m.statut_transfert!=='refuse'){
      if(m.caisse_id===caisse.id) s-=Number(m.montant||0);
      if(m.caisse_dest_id===caisse.id) s+=Number(m.montant||0);
    }
  });
  return s;
}

// Par quelle caisse une dépense est-elle sortie ? Le mouvement de sortie le dit.
// On le retrouve par `depense_id` ; les dépenses antérieures à ce lien se
// rattrapent par montant + libellé, qui suffisent dans une même journée.
// Retourne 'especes' (tiroir), 'compte' (MIX BY YAS, banque) ou 'inconnu'.
function modeDepense(dep, mvtsDepJour, typeParCaisse){
  if(!dep) return 'inconnu';
  const mvts=mvtsDepJour||[], types=typeParCaisse||{};
  let mv=mvts.find(x=>x.depense_id && x.depense_id===dep.id);
  if(!mv) mv=mvts.find(x=>Number(x.montant)===Number(dep.montant)
                       && (x.description||'')===('Dépense : '+(dep.description||'')));
  const t=mv?types[mv.caisse_id]:null;
  return t==='physique' ? 'especes' : (t ? 'compte' : 'inconnu');
}

async function renderBilanJour(){
  const dateEl=document.getElementById('bj_date');
  if(dateEl && !dateEl.value) dateEl.value=today();
  const date=dateEl?.value||today();

  // ── TOUTES les caisses du point de vente, pas seulement le tiroir ──
  // Le filtre `type=physique` excluait la banque et le mobile money : FECECAV et
  // MIX BY YAS n'apparaissaient JAMAIS dans le bilan journalier de Production.
  let{data:CA}=await SB.from('gp_caisses').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('actif',true).order('type').order('nom');
  let caisses=CA||[];
  // Cloisonnement STANDARD de l'app (admin/gérant → tout ; siège → sans PDV + « Production » ;
  // PDV → le sien). ⚠️ L'ancien filtre ne s'appliquait QUE si GP_POINT_VENTE était renseigné :
  // un compte SIÈGE (point_vente NULL) échappait au filtre et voyait les caisses de TOUS les PDV.
  if(typeof appartientAuPDV==='function'){
    caisses=caisses.filter(c=>appartientAuPDV(c.point_vente));
  } else if(GP_ROLE!=='admin' && !GP_EST_GERANT && GP_POINT_VENTE){
    caisses=caisses.filter(c=>c.point_vente===GP_POINT_VENTE);
  }

  // Sélecteur de caisse
  const selEl=document.getElementById('bj_caisse');
  if(selEl){
    const cur=selEl.value;
    selEl.innerHTML=caisses.map(c=>`<option value="${c.id}">${c.nom}${c.point_vente?' ('+c.point_vente+')':' (Siège)'}</option>`).join('');
    if(cur && caisses.some(c=>c.id===cur)) selEl.value=cur;
    else{
      // Par défaut : la caisse de MON point de vente, pas la première de la liste.
      // Sans ça la page s'ouvrait sur une caisse vide et laissait croire à une journée sans vente.
      // ⚠️ Et dans MON périmètre, on ouvre sur le TIROIR (type 'physique'), jamais sur un compte
      // bancaire / mobile money : la liste est triée par `type`, donc « banque » sortait en premier
      // (FECECAV) et le bilan affichait +0 F alors que le cash de la journée était dans le tiroir.
      const mien=(typeof GP_POINT_VENTE!=='undefined' && GP_POINT_VENTE) ? GP_POINT_VENTE : null;
      const perim=caisses.filter(c=> mien ? c.point_vente===mien : (!c.point_vente||c.point_vente==='Production'));
      const def = perim.find(c=>c.type==='physique')   // le tiroir d'abord
               || perim.find(c=>c.type!=='banque')     // sinon mobile money
               || perim[0] || caisses[0];
      if(def) selEl.value=def.id;
    }
  }
  const selectedId=selEl?.value||caisses[0]?.id||null;
  const caisse=caisses.find(c=>c.id===selectedId)||caisses[0]||null;
  const pdvSel = caisse ? (caisse.point_vente||'Production') : (GP_POINT_VENTE||'Production');

  // ── Données du jour + mouvements cumulés (≤ date) ──
  const [{data:ventes},{data:depenses},{data:mvtsAll}]=await Promise.all([
    SB.from('gp_ventes').select('*').eq('admin_id',GP_ADMIN_ID).is('deleted_at',null).eq('date',date).order('created_at'),
    SB.from('gp_depenses').select('*').eq('admin_id',GP_ADMIN_ID).eq('date',date).order('created_at'),
    _fetchAllMvtsCaisse(q=>q.lte('date_mouvement',date)).then(d=>({data:d}),()=>({data:[]}))
  ]);

  // Scope ventes/dépenses au PDV de la caisse sélectionnée
  const V=(ventes||[]).filter(v=>(v.point_vente||'Production')===pdvSel);
  const D=(depenses||[]).filter(d=>(d.point_vente||'Production')===pdvSel);
  const MALL=mvtsAll||[];
  // Mouvements du JOUR pour la caisse sélectionnée (flux du jour)
  const Mday=MALL.filter(m=>m.date_mouvement===date && (m.caisse_id===selectedId||m.caisse_dest_id===selectedId));

  // Par quelle caisse chaque dépense est-elle sortie ? C'est le mouvement de sortie
  // qui le dit. On le retrouve par `depense_id` ; les dépenses antérieures à ce lien
  // se rattrapent par montant + libellé. Sans ça, espèces et MIX BY YAS tombaient
  // dans le même bloc et on ne savait plus quelle trésorerie avait payé.
  const _typeCaisse={}; (CA||[]).forEach(c=>{ _typeCaisse[c.id]=c.type; });
  const _mvtsDep=MALL.filter(m=>m.categorie==='depense' && m.date_mouvement===date);
  const _modeParDep={};
  D.forEach(d=>{ _modeParDep[d.id]=modeDepense(d,_mvtsDep,_typeCaisse); });

  // ── KPIs ──
  const caTotal=V.reduce((s,v)=>s+Number(v.montant_total||0),0);
  const cashEncaisse=V.reduce((s,v)=>s+Number(v.montant_paye||0),0);
  const creditAccorde=Math.max(0,caTotal-cashEncaisse);
  const totDepenses=D.reduce((s,d)=>s+Number(d.montant||0),0);
  const entreesCaisse=Mday.filter(m=>(m.type==='entree')||(m.type==='transfert'&&m.statut_transfert!=='refuse'&&m.caisse_dest_id===selectedId)).reduce((s,m)=>s+Number(m.montant||0),0);
  const sortiesCaisse=Mday.filter(m=>(m.type==='sortie')||(m.type==='transfert'&&m.statut_transfert!=='refuse'&&m.caisse_id===selectedId)).reduce((s,m)=>s+Number(m.montant||0),0);
  const balanceJour=entreesCaisse-sortiesCaisse;
  const margeBrute=caTotal-totDepenses;

  document.getElementById('bj-kpis').innerHTML=`
    <div class="econo-box"><div class="econo-val" style="color:var(--green)">${fmt(caTotal)}</div><div class="econo-lbl">CA du jour (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--g6)">${fmt(cashEncaisse)}</div><div class="econo-lbl">Encaissé (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${fmt(creditAccorde)}</div><div class="econo-lbl">Crédit accordé (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--red)">${fmt(totDepenses)}</div><div class="econo-lbl">Dépenses (F)</div></div>`;

  // ── Ventes du jour ──
  document.getElementById('bj-ventes').innerHTML=V.length
    ? `<table class="tbl" style="font-size:11px"><thead><tr><th>Client</th><th>Produits</th><th class="num">Total</th><th class="num">Payé</th><th>Statut</th></tr></thead><tbody>
      ${V.map(v=>`<tr>
        <td><div style="font-weight:600">${v.client_nom||'—'}</div><div style="font-size:9px;color:var(--textm)">${(v.created_at||'').slice(11,16)}</div></td>
        <td style="font-size:10px">${v.formule_nom||''}</td>
        <td class="num" style="color:var(--gold)">${fmt(v.montant_total||0)} F</td>
        <td class="num" style="color:var(--green)">${fmt(v.montant_paye||0)} F</td>
        <td><span class="badge ${v.statut_paiement==='paye'?'bdg-g':v.statut_paiement==='partiel'?'bdg-gold':'bdg-r'}" style="font-size:9px">${v.statut_paiement==='paye'?'✅ Payée':v.statut_paiement==='partiel'?'⚠ Partiel':'❌ Impayée'}</span></td>
      </tr>`).join('')}
      <tr style="font-weight:700;background:rgba(22,163,74,.1)"><td colspan="2">TOTAL — ${V.length} ventes</td><td class="num" style="color:var(--gold)">${fmt(caTotal)} F</td><td class="num" style="color:var(--green)">${fmt(cashEncaisse)} F</td><td></td></tr>
    </tbody></table>`
    : '<div style="color:var(--textm);font-size:12px">Aucune vente ce jour.</div>';

  // ── Dépenses du jour ──
  const _GRP_DEP=[
    {k:'especes', lbl:'💵 Espèces — tiroir'},
    {k:'compte',  lbl:'📱 MIX BY YAS / compte'},
    {k:'inconnu', lbl:'❔ Caisse non identifiée'}
  ];
  const _blocDep=(lignes,lbl)=>{
    const tot=lignes.reduce((s,d)=>s+Number(d.montant||0),0);
    return `<div style="font-size:11px;font-weight:700;color:var(--text);margin:10px 0 4px">${lbl} · ${fmt(tot)} F</div>
    <table class="tbl" style="font-size:11px"><thead><tr><th>Catégorie</th><th>Description</th><th class="num">Montant</th></tr></thead><tbody>
      ${lignes.map(d=>`<tr><td style="font-weight:600;font-size:11px">${d.categorie||'—'}</td><td style="font-size:10px">${d.description||''}</td><td class="num" style="color:var(--red)">${fmt(d.montant||0)} F</td></tr>`).join('')}
      <tr style="font-weight:700;background:rgba(239,68,68,.08)"><td colspan="2">Sous-total — ${lignes.length} dépense(s)</td><td class="num" style="color:var(--red)">${fmt(tot)} F</td></tr>
    </tbody></table>`;
  };
  document.getElementById('bj-depenses').innerHTML=D.length
    ? _GRP_DEP.map(g=>{ const l=D.filter(d=>_modeParDep[d.id]===g.k); return l.length?_blocDep(l,g.lbl):''; }).join('')
      + `<div style="display:flex;justify-content:space-between;font-weight:800;margin-top:10px;padding:7px 9px;background:rgba(239,68,68,.12);border-radius:8px">
          <span>TOTAL DÉPENSES — ${D.length}</span><span style="color:var(--red)">${fmt(totDepenses)} F</span></div>`
    : '<div style="color:var(--textm);font-size:12px">Aucune dépense ce jour.</div>';

  // ── Réconciliation : attendu = SOLDE CUMULÉ de la caisse ──
  // La clôture porte sur TOUTES les caisses du point de vente (tiroir + MIX BY YAS
  // + banque) : le 08/12/2026, l'écart le plus gros était sur YAS, que l'ancienne
  // clôture refusait de vérifier (« on ne compte pas des billets sur un compte »).
  const cloLignes = bjClotureLignes(caisses, MALL, date, pdvSel);
  window._bj_clo = { date, pdv:pdvSel, lignes:cloLignes.map(l=>({id:l.caisse.id, nom:l.caisse.nom, type:l.caisse.type, attendu:l.attendu, obligatoire:l.obligatoire})) };

  const sansCaisse = !cloLignes.length;
  document.getElementById('bj-bilan').innerHTML=`
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:14px">
      <div style="background:rgba(22,163,74,.08);border:1px solid rgba(22,163,74,.3);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Entrées caisse (jour)</div>
        <div style="font-size:18px;font-weight:800;color:var(--green)">+${fmt(entreesCaisse)} F</div>
      </div>
      <div style="background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.3);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Sorties caisse (jour)</div>
        <div style="font-size:18px;font-weight:800;color:var(--red)">−${fmt(sortiesCaisse)} F</div>
      </div>
      <div style="background:rgba(232,197,71,.12);border:2px solid var(--gold);border-radius:10px;padding:12px">
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Solde du jour</div>
        <div style="font-size:18px;font-weight:800;color:${balanceJour>=0?'var(--gold)':'var(--red)'}">${balanceJour>=0?'+':''}${fmt(balanceJour)} F</div>
      </div>
    </div>

    <div style="background:rgba(34,197,94,.05);border-left:4px solid var(--green);border-radius:8px;padding:12px;margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div><div style="font-size:11px;color:var(--textm);text-transform:uppercase;letter-spacing:1px">Marge brute du jour</div>
        <div style="font-size:9px;color:var(--textm);margin-top:2px">CA ${fmt(caTotal)} − Dépenses ${fmt(totDepenses)}</div></div>
        <div style="font-size:22px;font-weight:800;color:${margeBrute>=0?'var(--green)':'var(--red)'}">${margeBrute>=0?'+':''}${fmt(margeBrute)} F</div>
      </div>
      <!-- La marge brute se calcule sur le CA GLOBAL, crédit compris : elle dit ce que
           la journée a rapporté, pas ce qu'elle a laissé dans le tiroir. Retrancher les
           dépenses d'un argent pas encore encaissé faisait croire à une trésorerie
           qui n'existait pas. La ligne ci-dessous dit le vrai. -->
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px dashed rgba(0,0,0,.15)">
        <div><div style="font-size:11px;color:var(--textm);text-transform:uppercase;letter-spacing:1px">Trésorerie du jour</div>
        <div style="font-size:9px;color:var(--textm);margin-top:2px">Encaissé ${fmt(cashEncaisse)} − Dépenses ${fmt(totDepenses)}${creditAccorde>0?` · ${fmt(creditAccorde)} F restent à recouvrer`:''}</div></div>
        <div style="font-size:22px;font-weight:800;color:${(cashEncaisse-totDepenses)>=0?'var(--g6)':'var(--red)'}">${(cashEncaisse-totDepenses)>=0?'+':''}${fmt(cashEncaisse-totDepenses)} F</div>
      </div>
    </div>

    <!-- CLÔTURE DE CAISSE -->
    <div style="background:var(--card2);border:2px solid var(--gold);border-radius:12px;padding:16px">
      <div style="font-size:13px;font-weight:700;color:var(--gold);margin-bottom:4px">🧮 Clôture du soir — toutes les caisses · ${pdvSel}</div>
      <div style="font-size:10px;color:var(--textm);margin-bottom:10px">Pour chaque caisse, écris ce qu'il y a VRAIMENT : les billets du tiroir, le solde lu sur le téléphone pour MIX BY YAS. S'il y a un écart, les opérations du jour s'affichent : cherche ce soir, pendant que tu te souviens.</div>
      ${sansCaisse?'<div style="color:var(--red);font-size:12px">Aucune caisse pour ce point de vente.</div>':`
      ${cloLignes.map(l=>bjClotureLigneHtml(l)).join('')}
      <button class="btn btn-g" id="bj-clo-btn" style="width:100%;justify-content:center;margin-top:12px" onclick="saveCloture()">✅ Valider la clôture du jour</button>
      `}
    </div>

    ${Mday.length?`<div class="card-title" style="font-size:12px;color:var(--textm);margin-top:14px">📋 Mouvements de caisse du jour</div>
    <table class="tbl" style="font-size:10px"><thead><tr><th>Heure</th><th>Type</th><th>Catégorie</th><th>Description</th><th class="num">Montant</th></tr></thead><tbody>
      ${Mday.map(m=>`<tr><td style="font-family:'DM Mono',monospace">${(m.created_at||'').slice(11,16)}</td>
        <td><span class="badge ${m.type==='entree'?'bdg-g':m.type==='sortie'?'bdg-r':'bdg-b'}" style="font-size:8px">${m.type}</span></td>
        <td>${m.categorie||'—'}</td><td style="font-size:10px">${m.description||''}</td>
        <td class="num" style="color:${m.type==='entree'?'var(--green)':'var(--red)'}">${fmt(m.montant||0)} F</td></tr>`).join('')}
    </tbody></table>`:''}
  `;

  // Si déjà clôturée ce jour, pré-remplir
  if(cloLignes.length){
    const{data:dejaC}=await SB.from('gp_clotures').select('*').eq('admin_id',GP_ADMIN_ID).eq('date',date)
      .in('caisse_id',cloLignes.map(l=>l.caisse.id));
    (dejaC||[]).forEach(c=>{
      const inp=document.getElementById('bj-clo-reel-'+c.caisse_id); if(inp) inp.value=c.cash_compte;
      const n=document.getElementById('bj-clo-note-'+c.caisse_id); if(n && c.note) n.value=c.note;
      bjCalcEcart(c.caisse_id);
    });
  }

  renderClotures();
}

// ── CLÔTURE DU SOIR : toutes les caisses du point de vente ──────────────
// Une ligne par caisse : ce que dit Provéo, ce qu'il y a vraiment, l'écart, et
// — dès qu'il y a un écart — les opérations du jour de CETTE caisse, pour
// chercher le soir même. Fonction PURE (testable sans écran).
function bjClotureLignes(caisses, mvts, date, pdv){
  const ordre={physique:0, mobile_money:1, banque:2};
  return (caisses||[])
    .filter(c=>(c.point_vente||'Production')===pdv)
    .sort((a,b)=>(ordre[a.type]??3)-(ordre[b.type]??3) || String(a.nom).localeCompare(String(b.nom)))
    .map(c=>({
      caisse:c,
      attendu:Math.round(soldeCaisseCumul(c, mvts, date)),
      // La banque se rapproche au relevé, souvent pas le soir même : facultative.
      obligatoire:c.type!=='banque',
      mvtsJour:(mvts||[]).filter(m=>m.date_mouvement===date && (m.caisse_id===c.id || m.caisse_dest_id===c.id))
        .sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')))
    }));
}

// Effet d'un mouvement sur UNE caisse (même règle que soldeCaisseCumul).
function bjEffetMvt(m, caisseId){
  const v=Number(m.montant||0);
  if(m.type==='transfert'){ if(m.statut_transfert==='refuse') return 0; return m.caisse_dest_id===caisseId ? v : -v; }
  if(m.type==='sortie') return -v;
  return v; // entrée, ajustement (déjà signé)
}

// Ce qu'on demande d'écrire, selon la nature de la caisse.
function bjLibelleReel(type){
  return type==='mobile_money' ? '📱 Solde lu sur le téléphone'
       : type==='banque'       ? '🏦 Solde du relevé (facultatif)'
       :                         '💵 Billets comptés';
}

// Une clôture est-elle complète ? Rend la liste des problèmes (vide = OK).
// saisies : { caisseId: {reel:'', note:''} }
function bjVerifierCloture(lignes, saisies){
  const pb=[];
  (lignes||[]).forEach(l=>{
    const s=(saisies||{})[l.id]||{};
    const vide = s.reel===undefined || s.reel===null || String(s.reel).trim()==='';
    if(vide){ if(l.obligatoire) pb.push({id:l.id, champ:'reel', msg:`${l.nom} : écris le montant réel`}); return; }
    const reel=Number(s.reel);
    if(!isFinite(reel)){ pb.push({id:l.id, champ:'reel', msg:`${l.nom} : montant illisible`}); return; }
    const ecart=Math.round(reel-Number(l.attendu||0));
    if(Math.abs(ecart)>=1 && !String(s.note||'').trim())
      pb.push({id:l.id, champ:'note', msg:`${l.nom} : écart de ${ecart>0?'+':''}${fmt(ecart)} F — écris ce que tu as trouvé (ou « pas trouvé »)`});
  });
  return pb;
}

function bjClotureLigneHtml(l){
  const c=l.caisse, id=c.id;
  const icone=(typeof iconeCaisse==='function')?iconeCaisse(c.type):'💵';
  const esc=s=>String(s??'').replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  let solde=0;
  const mv=l.mvtsJour.length
    ? `<table class="tbl" style="font-size:10px;margin-top:6px"><thead><tr><th>Heure</th><th>Opération</th><th class="num">Effet</th><th class="num">Solde après</th></tr></thead><tbody>
       ${(()=>{ solde=l.attendu-l.mvtsJour.reduce((s,m)=>s+bjEffetMvt(m,id),0);
         return l.mvtsJour.map(m=>{ const e=bjEffetMvt(m,id); solde+=e;
           return `<tr><td style="font-family:'DM Mono',monospace">${esc((m.created_at||'').slice(11,16))}</td>
             <td>${esc(m.description||m.categorie||m.type)}</td>
             <td class="num" style="color:${e>=0?'var(--green)':'var(--red)'}">${e>=0?'+':''}${fmt(e)}</td>
             <td class="num">${fmt(solde)}</td></tr>`; }).join(''); })()}
       </tbody></table>`
    : '<div style="font-size:11px;color:var(--textm);margin-top:6px">Aucune opération saisie aujourd\'hui sur cette caisse — un oubli de saisie ?</div>';
  return `<div class="bj-clo-ligne" style="border:1px solid rgba(0,0,0,.12);border-radius:10px;padding:10px;margin-bottom:8px">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;align-items:end">
      <div style="font-weight:700;font-size:13px">${icone} ${esc(c.nom)}</div>
      <div><label style="font-size:10px;color:var(--textm);display:block">Provéo dit</label>
        <div style="font-size:16px;font-weight:700;color:var(--g6)">${fmt(l.attendu)} F</div></div>
      <div><label style="font-size:10px;color:var(--textm);display:block">${bjLibelleReel(c.type)}</label>
        <input type="number" id="bj-clo-reel-${id}" placeholder="0" oninput="bjCalcEcart('${id}')" style="font-size:16px;font-weight:700;padding:6px 8px;width:100%;border:2px solid var(--gold);border-radius:8px"></div>
      <div><label style="font-size:10px;color:var(--textm);display:block">Écart</label>
        <div id="bj-clo-ecart-${id}" style="font-size:16px;font-weight:700;padding:6px 8px;border-radius:8px;text-align:center;color:var(--textm)">—</div></div>
    </div>
    <div id="bj-clo-detail-${id}" style="display:none;margin-top:8px">
      <input type="text" id="bj-clo-note-${id}" placeholder="Qu'as-tu trouvé ? (ex : paiement YAS de M. X non saisi) — obligatoire" style="width:100%;font-size:12px">
      <div style="font-size:11px;font-weight:700;margin-top:8px">📋 Opérations du jour sur ${esc(c.nom)}</div>
      ${mv}
    </div>
  </div>`;
}

// Écart d'une ligne, recalculé à chaque frappe ; ouvre l'enquête s'il y en a un.
function bjCalcEcart(caisseId){
  const l=(window._bj_clo?.lignes||[]).find(x=>x.id===caisseId);
  const inp=document.getElementById('bj-clo-reel-'+caisseId);
  const el=document.getElementById('bj-clo-ecart-'+caisseId);
  const det=document.getElementById('bj-clo-detail-'+caisseId);
  if(!l||!inp||!el) return;
  if(inp.value===''){ el.textContent='—'; el.style.color='var(--textm)'; el.style.background=''; if(det) det.style.display='none'; return; }
  const ecart=Math.round(Number(inp.value)-l.attendu);
  if(Math.abs(ecart)<1){ el.innerHTML='✅ Juste'; el.style.color='var(--green)'; el.style.background='rgba(22,163,74,.15)'; if(det) det.style.display='none'; }
  else {
    el.innerHTML=`${ecart>0?'+':''}${fmt(ecart)} F`;
    el.style.color=ecart>0?'var(--gold)':'var(--red)';
    el.style.background=ecart>0?'rgba(232,197,71,.15)':'rgba(239,68,68,.15)';
    if(det) det.style.display='block';
  }
}

// Enregistre la clôture de TOUTES les caisses du point de vente, en une fois.
let _bjCloEnCours=false;
async function saveCloture(){
  if(_bjCloEnCours) return;
  const info=window._bj_clo||{};
  const lignes=info.lignes||[];
  if(!lignes.length){ notify('Aucune caisse à clôturer','r'); return; }
  const saisies={};
  lignes.forEach(l=>{ saisies[l.id]={ reel:document.getElementById('bj-clo-reel-'+l.id)?.value, note:document.getElementById('bj-clo-note-'+l.id)?.value }; });
  // Champs manquants en rouge, tous à la fois (jamais un message par clic).
  lignes.forEach(l=>{ ['reel','note'].forEach(k=>{ const e=document.getElementById(`bj-clo-${k}-${l.id}`); if(e) e.style.outline=''; }); });
  const pb=bjVerifierCloture(lignes, saisies);
  if(pb.length){
    pb.forEach(p=>{ const e=document.getElementById(`bj-clo-${p.champ}-${p.id}`); if(e) e.style.outline='3px solid var(--red)'; });
    notify(pb.map(p=>p.msg).join(' · '),'r');
    return;
  }
  _bjCloEnCours=true;
  const btn=document.getElementById('bj-clo-btn'); if(btn) btn.disabled=true;
  try{
    const{data:exist,error:e0}=await SB.from('gp_clotures').select('id,caisse_id').eq('admin_id',GP_ADMIN_ID).eq('date',info.date)
      .in('caisse_id',lignes.map(l=>l.id));
    if(e0) throw e0;
    const dejaParCaisse={}; (exist||[]).forEach(x=>{ dejaParCaisse[x.caisse_id]=x.id; });
    const res=[];
    for(const l of lignes){
      const s=saisies[l.id];
      if(s.reel===undefined || String(s.reel).trim()==='') continue; // banque laissée vide
      const reel=Math.round(Number(s.reel));
      const ecart=Math.round(reel-l.attendu);
      const payload={
        admin_id:GP_ADMIN_ID, date:info.date, point_vente:info.pdv,
        caisse_id:l.id, caisse_nom:l.nom,
        cash_attendu:l.attendu, cash_compte:reel, ecart, note:String(s.note||'').trim()||null,
        valide_par:GP_USER?.id, valide_par_nom:GP_USER?.email?.split('@')[0]
      };
      const r = dejaParCaisse[l.id]
        ? await SB.from('gp_clotures').update(payload).eq('id',dejaParCaisse[l.id]).select('id')
        : await SB.from('gp_clotures').insert(payload).select('id');
      if(r.error) throw new Error(l.nom+' : '+r.error.message);
      if(!(r.data||[]).length) throw new Error(l.nom+' : enregistrement refusé (droits)');
      res.push({nom:l.nom, ecart});
    }
    const ec=res.filter(x=>Math.abs(x.ecart)>=1);
    notify(ec.length
      ? `Clôture enregistrée · écart : ${ec.map(x=>`${x.nom} ${x.ecart>0?'+':''}${fmt(x.ecart)} F`).join(', ')} — le DG est prévenu ce soir`
      : `Clôture enregistrée ✓ · ${res.length} caisse(s) justes`, ec.length?'r':'gold');
    renderClotures();
  }catch(e){
    notify('Clôture NON enregistrée : '+((e&&e.message)||e),'r');
  }finally{
    _bjCloEnCours=false; if(btn) btn.disabled=false;
  }
}

// ── ACCEPTER UN ÉCART (admin) ─────────────────────────────────────────
// Met la caisse au niveau du réel compté, par un ajustement daté du jour de la
// clôture. Seulement sur la DERNIÈRE clôture de la caisse et s'il n'y a eu aucun
// recalage depuis : accepter deux clôtures successives compterait l'écart deux
// fois (l'écart d'hier est encore dans le solde attendu d'aujourd'hui).
// Pure : quelle action proposer pour chaque clôture.
function bjEtatAcceptation(clotures, ajustements){
  const derniere={};
  (clotures||[]).forEach(c=>{ const d=derniere[c.caisse_id]; if(!d || c.date>d.date) derniere[c.caisse_id]=c; });
  const etat={};
  (clotures||[]).forEach(c=>{
    if(Math.abs(Number(c.ecart||0))<1){ etat[c.id]='juste'; return; }
    const aj=(ajustements||[]).filter(a=>a.caisse_id===c.caisse_id);
    if(aj.some(a=>String(a.description||'').includes(`[clôture ${c.id}]`))){ etat[c.id]='acceptee'; return; }
    // Recalée DEPUIS la clôture : on compare les heures de saisie, pas les dates
    // (un recalage fait le matin du même jour précède la clôture du soir).
    if(aj.some(a=> c.created_at && a.created_at ? a.created_at>c.created_at : a.date_mouvement>c.date)){ etat[c.id]='recalee'; return; }
    etat[c.id] = derniere[c.caisse_id]?.id===c.id ? 'a_accepter' : 'ancienne';
  });
  return etat;
}

let _bjAccEnCours=false;
async function accepterEcartCloture(cloId){
  if(GP_ROLE!=='admin'){ notify('Seul l\'admin accepte un écart','r'); return; }
  if(_bjAccEnCours) return; _bjAccEnCours=true;
  try{
    const{data:c,error:e1}=await SB.from('gp_clotures').select('*').eq('id',cloId).eq('admin_id',GP_ADMIN_ID).maybeSingle();
    if(e1||!c) throw new Error(e1?.message||'clôture introuvable');
    const{data:cs,error:e2}=await SB.from('gp_caisses').select('*').eq('id',c.caisse_id).eq('admin_id',GP_ADMIN_ID).maybeSingle();
    if(e2||!cs) throw new Error(e2?.message||'caisse introuvable');
    const M=await _fetchAllMvtsCaisse(q=>q.or(`caisse_id.eq.${cs.id},caisse_dest_id.eq.${cs.id}`));
    const{data:autres}=await SB.from('gp_clotures').select('*').eq('admin_id',GP_ADMIN_ID).eq('caisse_id',cs.id);
    const aj=M.filter(m=>m.type==='ajustement' && m.caisse_id===cs.id);
    const etat=bjEtatAcceptation(autres||[c], aj)[c.id];
    if(etat!=='a_accepter'){
      notify({acceptee:'Écart déjà accepté.', recalee:'La caisse a déjà été recalée depuis cette clôture.', ancienne:'Une clôture plus récente existe : accepte la dernière.', juste:'Pas d\'écart sur cette clôture.'}[etat]||'Rien à accepter.','r');
      return;
    }
    // Recalculer MAINTENANT : une opération saisie après la clôture pour ce jour
    // change le solde attendu, donc l'écart.
    const attenduNow=Math.round(soldeCaisseCumul(cs, M, c.date));
    const ecart=Math.round(Number(c.cash_compte)-attenduNow);
    if(Math.abs(ecart)<1){ notify('La caisse est déjà juste pour ce jour (une saisie a comblé l\'écart).','gold'); renderClotures(); return; }
    const change = ecart!==Math.round(Number(c.ecart||0));
    if(!confirm(`Accepter l'écart de ${cs.nom} du ${c.date} ?\n\nProvéo : ${fmt(attenduNow)} F → réel : ${fmt(c.cash_compte)} F\nÉcart : ${ecart>0?'+':''}${fmt(ecart)} F${change?`\n(il était de ${fmt(c.ecart)} F à la clôture : des opérations ont été saisies depuis)`:''}\nExplication : ${c.note||'—'}\n\nLa caisse sera mise au niveau du réel.`)) return;
    const qui=GP_USER?.email?.split('@')[0]||'admin';
    const{data:ins,error:e3}=await SB.from('gp_mouvements_caisse').insert({
      admin_id:GP_ADMIN_ID, caisse_id:cs.id, type:'ajustement', categorie:'inventaire',
      montant:ecart, date_mouvement:c.date,
      description:`Mise à jour par inventaire : ${fmt(attenduNow)} → ${fmt(c.cash_compte)} F (écart ${ecart>0?'+':''}${fmt(ecart)}). Motif : écart de clôture accepté par ${qui} — ${c.note||'sans explication'} [clôture ${c.id}]`,
      enregistre_par:GP_USER?.id, enregistre_par_nom:qui
    }).select('id');
    if(e3) throw e3;
    if(!(ins||[]).length) throw new Error('ajustement refusé (droits)');
    notify(`Écart accepté : ${cs.nom} est au niveau du réel ✓`,'gold');
    renderClotures();
  }catch(e){
    notify('Écart NON accepté : '+((e&&e.message)||e),'r');
  }finally{ _bjAccEnCours=false; }
}

// Historique des clôtures (RLS : secrétaire = les siennes ; admin = toutes → vue des écarts)
async function renderClotures(){
  if(typeof renderEcartsCaisse==='function') renderEcartsCaisse(); // synthèse des écarts par PDV
  const el=document.getElementById('bj-clotures');
  if(!el)return;
  const{data}=await SB.from('gp_clotures').select('*').eq('admin_id',GP_ADMIN_ID).order('date',{ascending:false}).limit(40);
  const C=data||[];
  if(!C.length){ el.innerHTML='<div style="color:var(--textm);font-size:12px">Aucune clôture enregistrée.</div>'; return; }
  const admin=GP_ROLE==='admin';
  const esc=s=>String(s??'').replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  // L'état d'acceptation se juge sur l'historique COMPLET de chaque caisse (la
  // dernière clôture peut être hors des 40 affichées pour une autre caisse).
  let etat={};
  if(admin){
    try{
      const ids=[...new Set(C.map(c=>c.caisse_id).filter(Boolean))];
      const [{data:toutes},aj]=await Promise.all([
        SB.from('gp_clotures').select('*').eq('admin_id',GP_ADMIN_ID).in('caisse_id',ids),
        _fetchAllMvtsCaisse(q=>q.eq('type','ajustement').in('caisse_id',ids))
      ]);
      etat=bjEtatAcceptation(toutes||C, aj||[]);
    }catch(_){ etat={}; }
  }
  const action=c=>{
    const s=etat[c.id];
    if(s==='a_accepter') return `<button class="btn btn-out btn-sm" style="border-color:var(--gold);color:var(--gold)" onclick="accepterEcartCloture('${c.id}')">Accepter l'écart</button>`;
    if(s==='acceptee') return '<span style="font-size:10px;color:var(--green)">✔ accepté</span>';
    if(s==='recalee') return '<span style="font-size:10px;color:var(--textm)">caisse recalée depuis</span>';
    return '';
  };
  el.innerHTML=`<div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
    <thead><tr><th>Date</th>${admin?'<th>Point de vente</th>':''}<th>Caisse</th><th class="num">Provéo</th><th class="num">Réel</th><th class="num">Écart</th><th>Explication</th><th>Par</th>${admin?'<th></th>':''}</tr></thead>
    <tbody>${C.map(c=>{
      const e=Number(c.ecart||0); const ok=Math.abs(e)<1;
      return `<tr>
        <td style="font-size:10px">${c.date}</td>
        ${admin?`<td>${typeof pvBadgeHtml==='function'?pvBadgeHtml(c.point_vente||'Production'):(c.point_vente||'—')}</td>`:''}
        <td style="font-size:10px">${esc(c.caisse_nom||'—')}</td>
        <td class="num" style="color:var(--g6)">${fmt(c.cash_attendu)} F</td>
        <td class="num">${fmt(c.cash_compte)} F</td>
        <td class="num" style="font-weight:700;color:${ok?'var(--green)':(e>0?'var(--gold)':'var(--red)')}">${ok?'✅ 0':(e>0?'+'+fmt(e):fmt(e))}</td>
        <td style="font-size:10px">${esc(c.note||'')}</td>
        <td style="font-size:10px;color:var(--textm)">${c.valide_par_nom||'—'}</td>
        ${admin?`<td>${action(c)}</td>`:''}
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

// Synthèse des écarts de clôture par PDV (cumul, manquants/excédents, dernier, statut)
async function renderEcartsCaisse(){
  const el=document.getElementById('bj-ecarts-synthese');
  if(!el) return;
  const{data}=await SB.from('gp_clotures').select('point_vente,date,ecart')
    .eq('admin_id',GP_ADMIN_ID).order('date',{ascending:false}).limit(1000);
  const C=data||[];
  if(!C.length){ el.innerHTML='<div style="color:var(--textm);font-size:12px">Aucune clôture pour le moment — les écarts apparaîtront ici dès que des caisses seront clôturées.</div>'; return; }
  const byPDV={};
  C.forEach(c=>{const k=c.point_vente||'Production'; if(!byPDV[k])byPDV[k]={nb:0,total:0,manq:0,exc:0,dernier:0,dDate:null}; const o=byPDV[k]; const e=Number(c.ecart||0); o.nb++; o.total+=e; if(e<-0.5)o.manq++; else if(e>0.5)o.exc++; if(!o.dDate||c.date>o.dDate){o.dDate=c.date;o.dernier=e;}});
  const rows=Object.entries(byPDV).sort((a,b)=>a[1].total-b[1].total); // pires (manquants) en premier
  const badge=(n)=>(typeof pvBadgeHtml==='function')?pvBadgeHtml(n):('📍 '+n);
  el.innerHTML=`<div style="overflow-x:auto"><table class="tbl" style="font-size:11px">
    <thead><tr><th>Point de vente</th><th class="num">Clôtures</th><th class="num">Écart cumulé</th><th class="num">Manquants</th><th class="num">Excédents</th><th class="num">Dernier écart</th><th>Statut</th></tr></thead>
    <tbody>${rows.map(([nom,o])=>{
      const st = (o.total<-1000 || o.manq>=3) ? '🔴 À surveiller' : ((Math.abs(o.total)<1 && o.manq===0) ? '🟢 Sain' : '🟡 Écarts');
      return `<tr>
        <td>${badge(nom)}</td>
        <td class="num">${o.nb}</td>
        <td class="num" style="font-weight:700;color:${o.total<-0.5?'var(--red)':o.total>0.5?'var(--gold)':'var(--green)'}">${o.total>0?'+'+fmt(o.total):fmt(o.total)} F</td>
        <td class="num" style="color:var(--red)">${o.manq}</td>
        <td class="num" style="color:var(--gold)">${o.exc}</td>
        <td class="num" style="color:${o.dernier<-0.5?'var(--red)':o.dernier>0.5?'var(--gold)':'var(--green)'}">${o.dernier>0?'+'+fmt(o.dernier):fmt(o.dernier)} <span style="font-size:9px;color:var(--textm)">(${o.dDate||''})</span></td>
        <td style="font-size:10px">${st}</td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <div style="font-size:10px;color:var(--textm);margin-top:6px">Écart cumulé négatif = manques récurrents (à investiguer). Liste triée des plus problématiques aux plus saines.</div>`;
}
