// ══════════════════════════════════════════════════
// PROVENDA — PAIEMENTS MP & DETTES FOURNISSEURS
// ══════════════════════════════════════════════════

// URL WhatsApp stockée globalement après paiement
var PROVENDA_WA_URL = '';

// ── LISTE DES ACHATS À PAYER ──────────────────────
async function renderPaiementsMP(){
  if(!GP_ADMIN_ID)return;
  const canPay = (typeof peutPayerMP==='function') ? await peutPayerMP() : true;
  const noteEl = document.getElementById('pmt-restrict-note');
  if(noteEl) noteEl.style.display = canPay ? 'none' : 'block';
  // Tout l'historique, page par page : la dette fournisseurs se calcule sur TOUS les achats.
  const[{data:achats},{data:paiements},{data:lignes}]=await Promise.all([
    _lirePages(()=>SB.from('gp_achats').select('*')
      .eq('admin_id',GP_ADMIN_ID)
      .gt('montant_total', 0)  // Tous les achats avec un montant
      .order('date_commande',{ascending:false}),'Achats'),
    _lirePages(()=>SB.from('gp_achats_paiements').select('*')
      .eq('admin_id',GP_ADMIN_ID).order('date_paiement',{ascending:false}),'Paiements fournisseurs'),
    // Lignes (détail des MP achetées) — groupées par achat pour l'affichage
    _lirePages(()=>SB.from('gp_achats_lignes')
      .select('achat_id,ingredient_nom,qte_commandee,prix_unitaire,montant_ligne')
      .eq('admin_id',GP_ADMIN_ID),'Lignes d\'achat'),
  ]);
  const lignesParAchat={};
  (lignes||[]).forEach(l=>{(lignesParAchat[l.achat_id]=lignesParAchat[l.achat_id]||[]).push(l);});
  const A=achats||[];const P=paiements||[];

  const totalDu=A.reduce((s,a)=>s+Math.max(0,Number(a.montant_total||0)-Number(a.montant_paye||0)),0);
  const payeMois=P.filter(p=>p.date_paiement>=(thisMonth()+'-01')).reduce((s,p)=>s+Number(p.montant||0),0);
  const enAttente=A.filter(a=>Number(a.montant_total||0)>Number(a.montant_paye||0)).length;

  document.getElementById('pmt-kpis').innerHTML=`
    <div class="econo-box"><div class="econo-val" style="color:var(--red)">${fmt(totalDu)}</div><div class="econo-lbl">Total dû (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--green)">${fmt(payeMois)}</div><div class="econo-lbl">Payé ce mois (F)</div></div>
    <div class="econo-box"><div class="econo-val" style="color:var(--gold)">${enAttente}</div><div class="econo-lbl">En attente</div></div>
    <div class="econo-box"><div class="econo-val">${A.length-enAttente}</div><div class="econo-lbl">Soldés</div></div>`;

  document.getElementById('pmt-achats-liste').innerHTML=A.length?A.map(a=>{
    const total=Number(a.montant_total||0);
    const paye=Number(a.montant_paye||0);
    const reste=total-paye;
    const pct=total>0?Math.round(paye/total*100):0;
    const solde=reste<=0;
    const ligA=lignesParAchat[a.id]||[];
    const detailMP=ligA.length?`<div style="background:var(--card);border:1px solid var(--border);border-radius:8px;padding:6px 8px;margin-bottom:8px">
            ${ligA.map(l=>`<div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;padding:2px 0">
              <span style="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l.ingredient_nom||'—'}</span>
              <span style="color:var(--textm);white-space:nowrap">${fmtKg(l.qte_commandee)} kg × ${fmt(l.prix_unitaire)} F = <strong style="color:var(--gold)">${fmt(l.montant_ligne)} F</strong></span>
            </div>`).join('')}
          </div>`:'';
    return `<div style="background:var(--card2);border:1px solid ${solde?'rgba(22,163,74,.3)':'var(--card2)'};border-radius:10px;padding:14px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:14px;margin-bottom:4px">${a.fournisseur_nom||'—'}
            <span class="badge ${solde?'bdg-g':'bdg-gold'}" style="font-size:9px;margin-left:4px">${solde?'✅ Soldé':'⏳ En cours'}</span>
            ${typeof pvBadgeHtml==='function'?' '+pvBadgeHtml(a.point_vente||'Production'):''}
          </div>
          <div style="font-size:11px;color:var(--textm);margin-bottom:8px">${a.date_commande} · ${a.ref||''} · ${a.condition_paiement}</div>
          ${detailMP}
          <div style="background:var(--card2);border-radius:20px;height:6px;margin-bottom:6px">
            <div style="width:${pct}%;height:100%;background:${pct>=100?'var(--green)':pct>50?'var(--gold)':'var(--red)'};border-radius:20px"></div>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px">
            <span style="color:var(--green)">Payé : <strong>${fmt(paye)} F</strong></span>
            <span>${pct}%</span>
            <span style="color:${reste>0?'var(--red)':'var(--green)'}">Reste : <strong>${fmt(Math.max(0,reste))} F</strong></span>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
          <div style="font-size:16px;font-weight:700;color:var(--gold)">${fmt(total)} F</div>
          ${!solde&&canPay?`<button class="btn btn-g btn-sm pmt-payer" data-id="${a.id}" data-fourn="${(a.fournisseur_nom||'').replace(/"/g,'')}" data-total="${total}" data-paye="${paye}">💳 Payer</button>`:''}
          <button class="btn btn-out btn-sm pmt-modif" data-id="${a.id}">✏ Modifier</button>
          <button class="btn btn-out btn-sm pmt-histo" data-id="${a.id}" data-fourn="${(a.fournisseur_nom||'').replace(/"/g,'')}">📋 Historique</button>
        </div>
      </div>
    </div>`;
  }).join(''):'<div style="color:var(--textm);text-align:center;padding:20px">Aucun achat enregistré.</div>';

  // Historique global
  document.getElementById('pmt-histo').innerHTML=P.length?`
    <table class="tbl"><thead><tr><th>Date</th><th>Fournisseur</th><th>Mode</th><th>Réf</th><th class="num">Montant</th><th>Par</th></tr></thead>
    <tbody>${P.slice(0,30).map(p=>`<tr>
      <td>${p.date_paiement}</td>
      <td>${A.find(a=>a.id===p.achat_id)?.fournisseur_nom||'—'}</td>
      <td>${p.mode_paiement||'—'}</td>
      <td style="font-size:10px">${p.reference||'—'}</td>
      <td class="num" style="color:var(--green);font-weight:700">${fmt(p.montant)} F</td>
      <td style="font-size:10px">${p.enregistre_par_nom||'—'}</td>
    </tr>`).join('')}</tbody></table>`
    :'<div style="color:var(--textm);font-size:12px">Aucun paiement.</div>';

  // Boutons via addEventListener
  document.querySelectorAll('.pmt-payer').forEach(btn=>{
    btn.onclick=()=>ouvrirModalPaiement(btn.dataset.id,btn.dataset.fourn,+btn.dataset.total,+btn.dataset.paye);
  });
  document.querySelectorAll('.pmt-histo').forEach(btn=>{
    btn.onclick=()=>voirHistoPaiements(btn.dataset.id,btn.dataset.fourn);
  });
  document.querySelectorAll('.pmt-modif').forEach(btn=>{
    btn.onclick=()=>ouvrirModalModifPmt(btn.dataset.id);
  });
}

// ── MODIFIER MÉTADONNÉES ACHAT (safe : ne touche pas paiements/montants) ──
async function ouvrirModalModifPmt(achatId){
  const {data:a, error} = await SB.from('gp_achats').select('*').eq('id',achatId).maybeSingle();
  if(error||!a){ notify('Achat introuvable','r'); return; }
  document.getElementById('mpm-achat-id').value = a.id;
  document.getElementById('mpm-fourn').value = a.fournisseur_nom||'—';
  document.getElementById('mpm-date').value = a.date_commande||'';
  document.getElementById('mpm-ref').value = a.ref||'';
  document.getElementById('mpm-cond').value = a.condition_paiement||'livraison';
  document.getElementById('mpm-note').value = a.note_logistique||'';
  document.getElementById('mpm-info-total').textContent = fmt(Number(a.montant_total||0))+' F';
  document.getElementById('mpm-info-paye').textContent = fmt(Number(a.montant_paye||0))+' F';
  document.getElementById('mpm-err').textContent='';
  document.getElementById('modal-modif-pmt').style.display='flex';
}

function fermerModalModifPmt(){
  document.getElementById('modal-modif-pmt').style.display='none';
}

async function saveModifPmt(){
  const id = document.getElementById('mpm-achat-id').value;
  const err = document.getElementById('mpm-err');
  if(!id){ err.textContent='ID achat manquant.'; return; }
  const date = document.getElementById('mpm-date').value||null;
  const ref  = document.getElementById('mpm-ref').value.trim()||null;
  const cond = document.getElementById('mpm-cond').value||'livraison';
  const note = document.getElementById('mpm-note').value.trim()||null;
  if(!date){ err.textContent='Date requise.'; return; }
  if(!ref){ err.textContent='Référence requise.'; return; }

  const {error} = await SB.from('gp_achats').update({
    date_commande: date,
    ref: ref,
    condition_paiement: cond,
    note_logistique: note
  }).eq('id', id).eq('admin_id', GP_ADMIN_ID);

  if(error){ err.textContent='Erreur : '+error.message; return; }
  fermerModalModifPmt();
  await renderPaiementsMP();
  notify('Achat modifié ✓ (paiements préservés)','gold');
}

// ── MODAL PAIEMENT ────────────────────────────────
function ouvrirModalPaiement(achatId,fournisseurNom,montantTotal,montantPaye){
  const reste=montantTotal-montantPaye;
  document.getElementById('pmt-modal-titre').textContent='Paiement — '+fournisseurNom;
  document.getElementById('pmt-modal-reste').textContent='Reste dû : '+fmt(reste)+' F';
  document.getElementById('pmt-modal-achat-id').value=achatId;
  document.getElementById('pmt-modal-total').value=montantTotal;
  document.getElementById('pmt-modal-paye').value=montantPaye;
  document.getElementById('pmt-modal-montant').value=reste;
  document.getElementById('pmt-modal-date').value=today();
  document.getElementById('pmt-modal-ref').value='';
  document.getElementById('pmt-modal-err').textContent='';
  // Restaurer le formulaire si on avait affiché le succès
  document.getElementById('pmt-modal-form').style.display='block';
  document.getElementById('pmt-modal-succes').style.display='none';
  document.getElementById('modal-paiement-mp').style.display='flex';
  // Remplir le select des caisses accessibles (filtre PDV)
  if(typeof remplirSelectCaisses === 'function') remplirSelectCaisses('pmt-caisse');
}

function fermerModalPaiement(){
  document.getElementById('modal-paiement-mp').style.display='none';
  PROVENDA_WA_URL='';
}

// ⚠️ UN SEUL ENREGISTREMENT À LA FOIS.
// Un double clic (ou Entrée + clic) lançait deux sauvegardes en parallèle :
// deux paiements, deux sorties de caisse. Six achats payés en double ont été
// trouvés ainsi le 16/09 (~1,9 M), tous invisibles sur leur carte. Le verrou
// couvre tous les chemins de sortie de la sauvegarde, erreurs comprises.
let _pmtEnCours = false;
async function saveModalPaiement(){
  if(_pmtEnCours) return;
  _pmtEnCours = true;
  // Le bouton n'a pas d'identifiant : on le retrouve par son action.
  const btn = document.querySelector('[onclick="saveModalPaiement()"]');
  if(btn) btn.disabled = true;
  try { await _saveModalPaiement(); }
  finally { _pmtEnCours = false; if(btn) btn.disabled = false; }
}

async function _saveModalPaiement(){
  if(typeof peutPayerMP==='function' && !(await peutPayerMP())){
    notify('Paiement réservé à la Production et au PDV principal.','r');
    return;
  }
  const achatId=document.getElementById('pmt-modal-achat-id').value;
  const montantTotal=+document.getElementById('pmt-modal-total').value;
  const montant=+document.getElementById('pmt-modal-montant').value||0;
  const mode=document.getElementById('pmt-modal-mode').value||'especes';
  const date=document.getElementById('pmt-modal-date').value||today();
  const ref=document.getElementById('pmt-modal-ref').value.trim()||null;
  const err=document.getElementById('pmt-modal-err');

  if(!montant||montant<=0){err.textContent='Entrez un montant valide.';return;}
  // ⚠️ Total et déjà-payé relus en BASE. Les valeurs de la fenêtre datent de
  // son ouverture : un paiement enregistré entre-temps (autre poste, double
  // clic) n'y figure pas, et le contrôle laissait passer un dépassement.
  const{data:_ach,error:_eA}=await SB.from('gp_achats').select('montant_total').eq('id',achatId).maybeSingle();
  const{data:_avant,error:_eP}=await SB.from('gp_achats_paiements').select('montant').eq('achat_id',achatId);
  if(_eA||_eP){err.textContent='Erreur : '+(_eA||_eP).message;return;}
  const totalBase = Number(_ach?.montant_total) || montantTotal;
  const payeBase  = (_avant||[]).reduce((s,p)=>s+Number(p.montant||0),0);
  // Tolérance d'un demi-franc : les montants portent des centimes.
  if(montant > totalBase - payeBase + 0.5){
    err.textContent=`Montant supérieur au reste dû (${fmt(Math.max(0,Math.round(totalBase-payeBase)))} F).`;
    return;
  }

  // Garde-fou : on ne peut payer que depuis SA propre caisse. On VOIT les autres caisses,
  // mais si on en sélectionne une qui n'est pas la sienne → refus + notification.
  const _cSel = document.getElementById('pmt-caisse')?.value || null;
  if(_cSel && GP_ROLE!=='admin' && !GP_EST_GERANT){
    const{data:_cc}=await SB.from('gp_caisses').select('point_vente,type').eq('id',_cSel).eq('admin_id',GP_ADMIN_ID).maybeSingle();
    const _mienne = (typeof estMaCaisse==='function')
      ? estMaCaisse(_cc)
      : (GP_POINT_VENTE ? (_cc?.point_vente===GP_POINT_VENTE) : (!_cc?.point_vente));
    if(!_mienne){
      err.textContent='🚫 Cette caisse n\'est pas la vôtre — choisissez votre propre caisse.';
      if(typeof notify==='function') notify('Paiement refusé : vous ne pouvez payer que depuis votre propre caisse','r');
      return;
    }
  }

  // Enregistrer paiement (on capture son id pour le rattrapage caisse)
  const{data:paie,error}=await SB.from('gp_achats_paiements').insert({
    achat_id:achatId,admin_id:GP_ADMIN_ID,
    montant,mode_paiement:mode,date_paiement:date,reference:ref,
    enregistre_par:GP_USER?.id,enregistre_par_nom:GP_USER?.email?.split('@')[0]
  }).select().maybeSingle();
  if(error){err.textContent='Erreur: '+error.message;return;}

  // ⚠️ Le payé est la SOMME DES PAIEMENTS EN BASE, jamais « ancien + montant ».
  // Avec l'ancien calcul, deux enregistrements écrivaient la même valeur : la
  // carte affichait « Soldé 100 % » pendant que la base contenait le double.
  const{data:_apres}=await SB.from('gp_achats_paiements').select('montant').eq('achat_id',achatId);
  const nouveauPaye=Math.round((_apres||[]).reduce((s,p)=>s+Number(p.montant||0),0)*100)/100;
  const reste=Math.round((totalBase-nouveauPaye)*100)/100;

  await SB.from('gp_achats').update({
    montant_paye:nouveauPaye,statut_paiement:reste<=0?'solde':'partiel'
  }).eq('id',achatId);

  // Sortie caisse — caisse choisie (filtrée PDV) sinon repli. Débit OBLIGATOIRE :
  // si ça échoue, le paiement reste et sera RATTRAPÉ au refresh (synchroniserCaissePaiementsMP).
  const caisseSel = document.getElementById('pmt-caisse')?.value || null;
  let caisseId = caisseSel;
  if(!caisseId){
    // Rien de choisi : on prend la caisse de CE point de vente, et rien d'autre.
    let _c=null; try{ _c = await caisseDuPdv(GP_POINT_VENTE, 'physique'); }catch(_){}
    caisseId = _c?.id || null;
    if(!caisseId && typeof notify==='function') notify(
      `Paiement enregistr\u00e9, mais aucune caisse physique sur ${GP_POINT_VENTE||'Production'} : `
      + `l'argent n'est pas encore sorti de caisse.`, 'r');
  }
  let _caisseOk=false;
  if(caisseId && paie?.id){
    const{error:eSortie}=await SB.from('gp_mouvements_caisse').insert({
      admin_id:GP_ADMIN_ID,caisse_id:caisseId,
      type:'sortie',categorie:'paiement_fournisseur',
      montant,date_mouvement:date,
      description:`Paiement fournisseur · ${ref||mode}`,
      enregistre_par:GP_USER?.id,enregistre_par_nom:GP_USER?.email?.split('@')[0]
    });
    _caisseOk = !eSortie;
  }
  // Mémoriser la caisse visée + l'état du débit (pour le rattrapage). Inoffensif si colonnes absentes.
  if(paie?.id){ try{ await SB.from('gp_achats_paiements').update({caisse_id:caisseId, caisse_debitee:_caisseOk}).eq('id',paie.id); }catch(_){} }

  // Construire message WhatsApp
  const{data:achat}=await SB.from('gp_achats').select('fournisseur_id,fournisseur_nom,ref').eq('id',achatId).maybeSingle();
  const{data:fourn}=achat?.fournisseur_id
    ? await SB.from('gp_fournisseurs').select('telephone,whatsapp,nom').eq('id',achat.fournisseur_id).maybeSingle()
    : {data:null};

  const tel=fourn?.whatsapp||fourn?.telephone||'';
  const paysInfo=tel?detecterPays(tel):{numero_whatsapp:''};
  const nomFourn=fourn?.nom||achat?.fournisseur_nom||'';
  const provNom=GP_CONFIG?.nom_provenderie||'PROVENDA';
  const modeLabel={especes:'Espèces',mobile_money:'Mobile Money',virement:'Virement',cheque:'Chèque'}[mode]||mode;

  const intros=['Nous avons le plaisir de vous confirmer le règlement suivant','Nous vous adressons ce message pour confirmer notre paiement','C\'est avec plaisir que nous vous informons du règlement effectué'];
  const motivs=['Votre sérieux et la qualité de vos produits font de vous un partenaire précieux.','Nous apprécions énormément votre fiabilité et la qualité constante de vos livraisons.','Votre professionnalisme est un atout précieux pour notre activité.'];
  const closings=['Nous espérons poursuivre cette belle collaboration encore longtemps.','Nous comptons sur vous pour de futures commandes.','Votre partenariat est très important pour nous.'];

  let msgText;
  if(reste<=0){
    const{data:allPmts}=await SB.from('gp_achats_paiements').select('*').eq('achat_id',achatId).order('date_paiement');
    const histo=(allPmts||[]).map((p,i)=>`   ${i+1}. ${p.date_paiement} — ${fmt(p.montant)} F (${({especes:'Espèces',mobile_money:'Mobile Money',virement:'Virement',cheque:'Chèque'}[p.mode_paiement]||p.mode_paiement)})`).join('\n');
    msgText=`Monsieur/Madame ${nomFourn},\n\n${intros[Math.floor(Math.random()*intros.length)]} concernant notre commande *${achat?.ref||achatId.slice(0,8)}*.\n\n✅ *SOLDE COMPLET*\n\n💳 *Dernier paiement :*\n   • Montant : *${fmt(montant)} F*\n   • Mode : ${modeLabel}${ref?'\n   • Réf : '+ref:''}\n   • Date : ${date}\n\n📋 *Récapitulatif :*\n${histo}\n   ─────────────────\n   Total réglé : *${fmt(nouveauPaye)} F*\n\n${motivs[Math.floor(Math.random()*motivs.length)]}\n${closings[Math.floor(Math.random()*closings.length)]}\n\nCordialement,\n*${provNom}*`;
  } else {
    const pct=Math.round(nouveauPaye/montantTotal*100);
    msgText=`Monsieur/Madame ${nomFourn},\n\n${intros[Math.floor(Math.random()*intros.length)]} concernant notre commande *${achat?.ref||achatId.slice(0,8)}*.\n\n💵 *Paiement effectué :*\n   • Montant : *${fmt(montant)} F*\n   • Mode : ${modeLabel}${ref?'\n   • Réf : '+ref:''}\n   • Date : ${date}\n\n📊 *Règlement :*\n   • Total : ${fmt(montantTotal)} F\n   • Payé : *${fmt(nouveauPaye)} F* (${pct}%)\n   • ⏳ Reste : *${fmt(reste)} F*\n\n${motivs[Math.floor(Math.random()*motivs.length)]}\n\nNous procéderons au règlement du solde dans les meilleurs délais.\n\nCordialement,\n*${provNom}*`;
  }

  // Stocker l'URL WhatsApp
  PROVENDA_WA_URL=paysInfo.numero_whatsapp
    ? 'https://wa.me/'+paysInfo.numero_whatsapp+'?text='+encodeURIComponent(msgText)
    : '';

  // 🔔 Notifier l'admin (DAF absent) : push auto + bouton WhatsApp dédié
  const _adminMsg=`💳 *Paiement fournisseur*\n${nomFourn||'Fournisseur'} · ${fmt(montant)} F (${modeLabel})\n`+
    `Commande : ${achat?.ref||achatId.slice(0,8)}\nReste dû : ${fmt(reste)} F\n`+
    `Par : ${GP_USER?.email?.split('@')[0]||'secrétaire'}\n\n_${provNom}_`;
  const adminWaUrl=(GP_USER?.id!==GP_ADMIN_ID && typeof _adminWaUrl==='function')?_adminWaUrl(_adminMsg):'';
  if(GP_USER?.id!==GP_ADMIN_ID && typeof pushSendToUsers==='function' && GP_ADMIN_ID){
    try{ pushSendToUsers([GP_ADMIN_ID],'💳 Paiement fournisseur',
      `${fmt(montant)} F → ${nomFourn||'fournisseur'} (reste ${fmt(reste)} F)`,{tag:'paie-mp'}); }catch(e){}
  }

  // Afficher écran succès dans le modal
  document.getElementById('pmt-modal-form').style.display='none';
  const succes=document.getElementById('pmt-modal-succes');
  succes.innerHTML=`
    <div style="text-align:center;padding:8px 0 16px">
      <div style="font-size:40px;margin-bottom:8px">✅</div>
      <div style="font-size:18px;font-weight:700;color:var(--green)">${fmt(montant)} F enregistrés</div>
      <div style="font-size:12px;color:var(--textm);margin-top:4px">Pour : ${nomFourn||'Fournisseur'}</div>
    </div>
    ${!paysInfo.numero_whatsapp?`<div class="fr" style="margin-bottom:12px">
      <label>📱 Numéro WhatsApp du fournisseur</label>
      <input type="tel" id="wa-num-input" placeholder="+228 90 00 00 00" oninput="majLienWA(this.value,'${encodeURIComponent(msgText)}')">
    </div>`:''}
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
      <a id="wa-lien-final" href="${PROVENDA_WA_URL||'#'}" target="_blank" rel="noopener noreferrer"
        style="width:100%;background:linear-gradient(135deg,#25D366,#128C7E);color:white;padding:13px;border-radius:10px;font-size:14px;font-weight:700;text-align:center;text-decoration:none;display:block">
        📲 Envoyer confirmation WhatsApp
      </a>
      ${adminWaUrl?`<a href="${adminWaUrl}" target="_blank" rel="noopener noreferrer"
        style="width:100%;background:#1d4ed8;color:white;padding:12px;border-radius:10px;font-size:13px;font-weight:700;text-align:center;text-decoration:none;display:block">
        📣 Prévenir l'admin (WhatsApp)
      </a>`:''}
      <button onclick="fermerModalPaiement()"
        style="width:100%;background:var(--card2);border:1px solid var(--border2);color:var(--textm);padding:11px;border-radius:10px;font-size:13px;cursor:pointer">
        Fermer sans envoyer
      </button>
    </div>`;
  succes.style.display='block';

  await renderPaiementsMP();
  notify(`Paiement de ${fmt(montant)} F enregistré ✓`,'gold');
}

function majLienWA(tel, msgEncoded){
  if(!tel.trim())return;
  const paysInfo=detecterPays(tel.trim());
  const lien=document.getElementById('wa-lien-final');
  if(lien&&paysInfo.numero_whatsapp){
    lien.href='https://wa.me/'+paysInfo.numero_whatsapp+'?text='+msgEncoded;
  }
}

// ── HISTORIQUE PAR ACHAT ──────────────────────────
async function voirHistoPaiements(achatId, fournisseurNom){
  const{data:P}=await SB.from('gp_achats_paiements').select('*').eq('achat_id',achatId).order('date_paiement');
  const{data:a}=await SB.from('gp_achats').select('montant_total,montant_paye').eq('id',achatId).maybeSingle();
  document.getElementById('pmt-modal-titre').textContent='Historique — '+fournisseurNom;
  document.getElementById('pmt-modal-reste').textContent='';
  document.getElementById('pmt-modal-form').style.display='none';
  const succes=document.getElementById('pmt-modal-succes');
  succes.innerHTML=`
    ${(P||[]).map(p=>`<div style="display:flex;justify-content:space-between;padding:10px;background:var(--card2);border-radius:8px;margin-bottom:6px">
      <div><div style="font-size:12px;font-weight:600">${p.date_paiement}</div>
      <div style="font-size:10px;color:var(--textm)">${p.mode_paiement} ${p.reference?'· '+p.reference:''}</div></div>
      <div style="font-size:15px;font-weight:700;color:var(--green)">${fmt(p.montant)} F</div>
    </div>`).join('')||'<div style="color:var(--textm);font-size:12px">Aucun paiement.</div>'}
    <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:8px;display:flex;justify-content:space-between;font-weight:700">
      <span>Total payé</span><span style="color:var(--green)">${fmt(a?.montant_paye||0)} / ${fmt(a?.montant_total||0)} F</span>
    </div>
    <button onclick="fermerModalPaiement()" class="btn btn-out" style="width:100%;justify-content:center;margin-top:10px">Fermer</button>`;
  succes.style.display='block';
  document.getElementById('modal-paiement-mp').style.display='flex';
}

// ── RATTRAPAGE CAISSE des paiements MP (comme les ventes/dépenses) ──
// Débite la caisse des paiements restés caisse_debitee=false. Idempotent (claim).
async function _debiterCaissePaiementMP(p){
  let caisseId = p.caisse_id || null;
  if(!caisseId){
    // La caisse du PDV de l'ACHAT (c'est de là que l'argent est sorti), sans
    // jamais retomber sur une autre : un rattrapage qui se trompe de tiroir
    // installe l'erreur durablement, puisque plus rien ne repassera dessus.
    let pv=null;
    try{ const{data:a}=await SB.from('gp_achats').select('point_vente').eq('id',p.achat_id).maybeSingle(); pv=a?.point_vente||null; }catch(_){}
    const _c = await caisseDuPdv(pv, 'physique');
    caisseId=_c?.id||null;
  }
  // On ÉCHOUE plutôt que de deviner : le paiement reste \u00e0 rattraper, visible,
  // au lieu d'être sorti du mauvais tiroir et oublié.
  if(!caisseId) throw new Error(`Aucune caisse physique pour ce point de vente — paiement non débité`);
  const{error}=await SB.from('gp_mouvements_caisse').insert({
    admin_id:p.admin_id, caisse_id:caisseId,
    type:'sortie', categorie:'paiement_fournisseur',
    montant:p.montant, date_mouvement:p.date_paiement,
    description:`Paiement fournisseur · ${p.reference||p.mode_paiement||''}`,
    enregistre_par:p.enregistre_par, enregistre_par_nom:p.enregistre_par_nom
  });
  if(error) throw error;
}

let _syncPaieMPEnCours=false;
async function synchroniserCaissePaiementsMP(){
  if(_syncPaieMPEnCours) return;
  if(typeof navigator!=='undefined' && navigator.onLine===false) return;
  if(typeof GP_ADMIN_ID==='undefined' || !GP_ADMIN_ID) return;
  _syncPaieMPEnCours=true;
  try{
    // ⚠️ On laisse deux minutes au paiement direct. Il crée la ligne « caisse
    // non débitée » PUIS débite la caisse : sans ce délai, le rattrapage pouvait
    // réserver la ligne entre les deux et débiter une seconde fois. Un débit
    // réellement échoué reste rattrapé, simplement deux minutes plus tard.
    const _seuil = new Date(Date.now() - 2*60*1000).toISOString();
    let _r = await SB.from('gp_achats_paiements').select('*')
      .eq('admin_id',GP_ADMIN_ID).eq('caisse_debitee',false).lt('created_at',_seuil)
      .order('date_paiement',{ascending:true}).limit(100);
    // Si la colonne created_at n'existe pas sur cette base, la requête échoue :
    // on retombe sur l'ancien filtre plutôt que de ne plus rien rattraper du tout.
    if(_r.error){
      _r = await SB.from('gp_achats_paiements').select('*')
        .eq('admin_id',GP_ADMIN_ID).eq('caisse_debitee',false)
        .order('date_paiement',{ascending:true}).limit(100);
    }
    const ps = _r.data;
    if(!ps || !ps.length) return;
    let n=0;
    for(const p of ps){
      const{data:claim}=await SB.from('gp_achats_paiements').update({caisse_debitee:true})
        .eq('id',p.id).eq('caisse_debitee',false).select('id');
      if(!claim || !claim.length) continue;
      try{ await _debiterCaissePaiementMP(p); n++; }
      catch(e){ try{ await SB.from('gp_achats_paiements').update({caisse_debitee:false}).eq('id',p.id); }catch(_){} }
    }
    if(n>0 && typeof notify==='function') notify(`🔄 ${n} paiement(s) MP synchronisé(s) — caisse à jour`,'gold');
    if(n>0 && typeof renderCaisse==='function'){ try{ renderCaisse(); }catch(_){} }
  }catch(e){ /* silencieux */ }
  finally{ _syncPaieMPEnCours=false; }
}
