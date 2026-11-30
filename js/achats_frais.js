// ═══════════════════════════════════════════════════════════════════════════
// PROVENDA — FRAIS ANNEXES D'UN ACHAT (dédouanement, transport, manutention)
//
// LE PROBLÈME, dit par le DG : « imagine on avait donné avance ou même on avait
// commandé en Chine, 2 mois ça vient et on doit encore dédouaner donc faire
// d'autres dépenses ». Une commande d'import, c'est une avance, un solde, un
// dédouanement et un transport — quatre sorties d'argent étalées sur deux mois
// pour une seule arrivée.
//
// CE QUE ÇA CASSAIT : le stock était valorisé au SEUL prix de la ligne
// (`prix_unit: l.prix_unitaire`), c'est-à-dire le prix facturé par le
// fournisseur. Le dédouanement n'entrait nulle part. Un ingrédient à 300 F/kg
// qui coûte 60 F de douane était compté 300 : le prix de revient sous-estimé,
// et les marges plus belles qu'elles ne sont — sur la ligne la plus lourde de
// l'exploitation.
//
// LA RÈGLE DE RÉPARTITION : au prorata de la VALEUR de chaque ligne. C'est la
// règle comptable usuelle quand le transitaire facture le conteneur en bloc.
// Conséquence remarquable : répartir au prorata de la valeur revient à
// appliquer le MÊME coefficient à toutes les lignes — ce qui rend le calcul
// vérifiable à la main en une division.
//
// DEUX DÉCISIONS DU DG, à ne pas rouvrir :
//   1. LE PASSÉ NE BOUGE PAS. Un frais qui tombe après la production ne
//      réécrit pas le coût des lots déjà faits — `gp_lots.cout_total` est figé
//      à la production, et il le reste. Seuls les lots suivants en tiendront
//      compte. L'écran le DIT au moment où le frais est saisi, au lieu de le
//      laisser découvrir.
//   2. ON CLÔTURE. Tant que l'achat est ouvert le coût se recalcule à chaque
//      frais ; à la clôture il est figé et plus rien ne s'y rattache, sauf
//      réouverture explicite et tracée. Sans ça, le coût d'un achat de janvier
//      pourrait encore bouger en mars et plus personne ne saurait quel chiffre
//      fait foi.
// ═══════════════════════════════════════════════════════════════════════════

// ── LE CALCUL (pur, testable hors navigateur) ──────────────────────────────
// Rend, pour chaque ligne, son coût unitaire RÉEL = prix fournisseur + sa part
// de frais. `lignes` : [{id, prix_unitaire, qte_recue|qte_commandee}] (qté en kg).
//
// DEUX RÈGLES SELON LA NATURE DU FRAIS (DG, 30/11/2026) :
//   • la DOUANE et les frais liés au prix → au prorata de la VALEUR (même
//     coefficient partout : « + X % ») ;
//   • le TRANSPORT et la manutention → au KILO reçu : dans le camion, un sac de
//     prémix pèse autant qu'un sac de maïs, il ne doit pas payer plus de
//     transport parce qu'il est plus cher (« + Y F/kg »).
// Le libellé décide ; il est affiché, donc la règle appliquée se voit.
const _FRAIS_AU_POIDS = /transport|camion|fret|chargement|d[ée]chargement|manutention|livraison|porteur|tricycle/i;
function fraisAuPoids(libelle){ return _FRAIS_AU_POIDS.test(String(libelle || '')); }

function coutReelAchat(lignes, frais){
  const L = (lignes || []).filter(l => l);
  const F = frais || [];
  const qteDe = l => Number(l.qte_recue) > 0 ? Number(l.qte_recue) : (Number(l.qte_commandee) || 0);
  const valeurDe = l => qteDe(l) * (Number(l.prix_unitaire) || 0);
  const totalValeur = L.reduce((s, l) => s + valeurDe(l), 0);
  const totalKg = L.reduce((s, l) => s + qteDe(l), 0);
  const totalFrais = F.reduce((s, f) => s + (Number(f.montant) || 0), 0);
  let totalFraisPoids = F.filter(f => fraisAuPoids(f.libelle)).reduce((s, f) => s + (Number(f.montant) || 0), 0);
  let totalFraisValeur = totalFrais - totalFraisPoids;
  // Aucun kilo connu : on ne peut pas répartir au poids → à la valeur, plutôt
  // que de perdre le frais.
  if(!(totalKg > 0) && totalFraisPoids > 0){ totalFraisValeur += totalFraisPoids; totalFraisPoids = 0; }
  // Jamais de division par zéro ; sans frais, le coût reste le prix fournisseur.
  const coef = (totalValeur > 0 && totalFraisValeur > 0) ? (totalFraisValeur / totalValeur) : 0;
  const parKg = (totalKg > 0 && totalFraisPoids > 0) ? (totalFraisPoids / totalKg) : 0;
  const out = {};
  L.forEach(l => {
    const pu = Number(l.prix_unitaire) || 0;
    const q = qteDe(l);
    out[l.id] = {
      prix_fournisseur: pu,
      part_frais: Math.round(pu * coef * q + parKg * q),   // ce que cette ligne supporte
      prix_reel: Math.round(pu * (1 + coef) + parKg),     // valeur (%) + poids (F/kg)
      quantite: q,
    };
  });
  return { coef, parKg, totalFrais, totalFraisValeur, totalFraisPoids, totalValeur, totalKg, lignes: out };
}

// ── LECTURE ────────────────────────────────────────────────────────────────
async function achatFraisLire(achatId){
  try{
    const{data,error}=await SB.from('gp_achats_frais').select('*')
      .eq('admin_id',GP_ADMIN_ID).eq('achat_id',achatId).order('date');
    if(error) throw error;
    return data || [];
  }catch(e){
    console.warn('frais d\'achat illisibles', e);
    return null;   // null = on n'a PAS pu lire ; [] = il n'y en a pas
  }
}

// Combien de lots ont été produits depuis que cette marchandise est entrée en
// stock. Sert uniquement à AVERTIR : leur coût ne bougera pas.
async function achatLotsDepuis(dateEntree){
  if(!dateEntree) return 0;
  try{
    const{data,error}=await SB.from('gp_lots').select('id')
      .eq('admin_id',GP_ADMIN_ID).gte('date',String(dateEntree).slice(0,10)).limit(500);
    if(error) throw error;
    return (data||[]).length;
  }catch(e){ return 0; }
}

// ── ÉCRITURE D'UN FRAIS ────────────────────────────────────────────────────
// UNE SEULE SAISIE (DG, 30/11/2026) : avec une caisse, le frais entre dans le
// coût ET l'argent sort — par le chemin des dépenses (`gp_depenses` +
// `_debiterCaisseDepense`), donc il apparaît aussi dans Dépenses et dans le
// relevé de la caisse. Sans caisse (« déjà payé ailleurs »), il ne touche qu'au coût.
// Si l'argent ne peut pas sortir, le frais est RETIRÉ : jamais un coût
// sans sa sortie de caisse annoncée.
async function achatFraisAjouter(achatId, libelle, montant, date, caisseId){
  const m = Math.round(Number(montant) || 0);
  const lib = String(libelle || '').trim();
  if(!lib) return { error: 'Donne un libellé au frais (dédouanement, transport…).' };
  if(m <= 0) return { error: 'Le montant doit être supérieur à zéro.' };
  const jour = date || new Date().toISOString().slice(0,10);
  const qui = (typeof GP_USER!=='undefined' && GP_USER && GP_USER.email) ? String(GP_USER.email).split('@')[0] : null;
  try{
    const{data:a}=await SB.from('gp_achats').select('cloture_le,ref,fournisseur_nom').eq('id',achatId).maybeSingle();
    if(a && a.cloture_le){
      return { error: 'Cet achat est clôturé le '+String(a.cloture_le).slice(0,10)+'. Rouvre-le d\'abord si un frais manque.' };
    }
    const{data:f,error}=await SB.from('gp_achats_frais').insert({
      admin_id:GP_ADMIN_ID, achat_id:achatId, libelle:lib, montant:m, date:jour,
      caisse_id:caisseId || null, cree_par_nom:qui,
    }).select().maybeSingle();
    if(error) throw error;
    if(!caisseId) return { frais:f };

    // L'argent sort : une dépense liée à l'achat, débitée de la caisse choisie.
    let dep = null;
    try{
      const r = await SB.from('gp_depenses').insert({
        admin_id:GP_ADMIN_ID,
        saisi_par:(typeof GP_USER!=='undefined' && GP_USER) ? GP_USER.id : null,
        date:jour,
        categorie: fraisAuPoids(lib) ? 'transport' : 'autre',
        description: lib + ' — achat ' + ((a && a.ref) || '') + ((a && a.fournisseur_nom) ? ' (' + a.fournisseur_nom + ')' : ''),
        montant:m,
        point_vente:(typeof GP_POINT_VENTE!=='undefined' && GP_POINT_VENTE) || 'Production',
      }).select().maybeSingle();
      if(r.error) throw r.error;
      dep = r.data;
      await _debiterCaisseDepense(dep, caisseId);
      try{ await SB.from('gp_depenses').update({caisse_debitee:true}).eq('id',dep.id); }catch(_){}
      const u = await SB.from('gp_achats_frais').update({depense_id:dep.id}).eq('id',f.id);
      if(u.error) throw u.error;
      return { frais:{...f, depense_id:dep.id}, depense:dep };
    }catch(e){
      // Retour arrière : ni frais, ni dépense à moitié faits.
      try{ if(dep) await SB.from('gp_mouvements_caisse').delete().eq('depense_id',dep.id).eq('admin_id',GP_ADMIN_ID); }catch(_){}
      try{ if(dep) await SB.from('gp_depenses').delete().eq('id',dep.id); }catch(_){}
      try{ await SB.from('gp_achats_frais').delete().eq('id',f.id); }catch(_){}
      return { error:'L\'argent n\'a pas pu sortir de la caisse (' + ((e && e.message) || e) + ') — rien n\'a été enregistré, réessaie.' };
    }
  }catch(e){ return { error:(e && e.message) || String(e) }; }
}

// Retirer un frais : s'il avait sorti de l'argent, la dépense et son mouvement
// de caisse partent avec lui (l'argent revient dans la caisse).
async function achatFraisRetirer(fraisId){
  try{
    const{data:f,error:e0}=await SB.from('gp_achats_frais').select('*').eq('id',fraisId).eq('admin_id',GP_ADMIN_ID).maybeSingle();
    if(e0) throw e0;
    if(!f) return { error:'Frais introuvable.' };
    if(f.depense_id){
      const m=await SB.from('gp_mouvements_caisse').delete().eq('depense_id',f.depense_id).eq('admin_id',GP_ADMIN_ID);
      if(m.error) throw m.error;
      const d=await SB.from('gp_depenses').delete().eq('id',f.depense_id);
      if(d.error) throw d.error;
    }
    const{error}=await SB.from('gp_achats_frais').delete().eq('id',fraisId).eq('admin_id',GP_ADMIN_ID);
    if(error) throw error;
    return { rendu: f.depense_id ? Number(f.montant)||0 : 0 };
  }catch(e){ return { error:(e && e.message) || String(e) }; }
}

// ── APPLIQUER LE COÛT RÉEL ────────────────────────────────────────────────
// Recalcule `gp_stock_mp.prix_unit` des entrées de cet achat et republie le
// prix de l'ingrédient. N'écrit RIEN sur les lots : le passé ne bouge pas.
async function achatAppliquerCoutReel(achatId){
  try{
    const[{data:lignes},frais]=await Promise.all([
      SB.from('gp_achats_lignes').select('*').eq('achat_id',achatId),
      achatFraisLire(achatId),
    ]);
    if(frais === null) return { error:'Frais illisibles — coût non recalculé.' };
    const L = lignes || [];
    const calc = coutReelAchat(L, frais);
    let majStock = 0, majPrix = 0;
    for(const l of L){
      const c = calc.lignes[l.id];
      if(!c) continue;
      try{
        const{error}=await SB.from('gp_stock_mp').update({prix_unit:c.prix_reel})
          .eq('admin_id',GP_ADMIN_ID).eq('achat_id',achatId).eq('ingredient_id',l.ingredient_id);
        if(!error) majStock++;
      }catch(_){}
      if(l.ingredient_id && typeof majPrixMP==='function'){
        try{ await majPrixMP(l.ingredient_id, c.prix_reel); majPrix++; }catch(_){}
      }
    }
    return { calc, majStock, majPrix };
  }catch(e){ return { error:(e && e.message) || String(e) }; }
}

// ── CLÔTURE ───────────────────────────────────────────────────────────────
async function achatCloturer(achatId){
  try{
    const{error}=await SB.from('gp_achats').update({
      cloture_le:new Date().toISOString().slice(0,10),
      cloture_par_nom:(typeof GP_USER!=='undefined' && GP_USER && GP_USER.email) ? String(GP_USER.email).split('@')[0] : null,
    }).eq('id',achatId).eq('admin_id',GP_ADMIN_ID);
    if(error) throw error;
    return {};
  }catch(e){ return { error:(e && e.message) || String(e) }; }
}

async function achatRouvrir(achatId){
  try{
    const{error}=await SB.from('gp_achats').update({cloture_le:null,cloture_par_nom:null})
      .eq('id',achatId).eq('admin_id',GP_ADMIN_ID);
    if(error) throw error;
    return {};
  }catch(e){ return { error:(e && e.message) || String(e) }; }
}

// ── ENGAGÉ, PAS ENCORE REÇU ───────────────────────────────────────────────
// L'argent est sorti, la marchandise n'est pas là. Pour un import à deux mois,
// c'est l'information qui manquait le plus.
function achatsEngagesNonRecus(achats, paiements, frais){
  const PAS_RECU = ['brouillon','confirme','en_livraison'];
  const parAchat = {};
  (paiements||[]).forEach(p=>{ parAchat[p.achat_id]=(parAchat[p.achat_id]||0)+(Number(p.montant)||0); });
  (frais||[]).forEach(f=>{ parAchat[f.achat_id]=(parAchat[f.achat_id]||0)+(Number(f.montant)||0); });
  const auj = new Date();
  return (achats||[])
    .filter(a => PAS_RECU.includes(a.statut) && (parAchat[a.id]||0) > 0)
    .map(a => {
      const d = a.date_commande ? new Date(String(a.date_commande).slice(0,10)+'T00:00:00') : null;
      const jours = d ? Math.max(0, Math.round((auj - d)/86400000)) : null;
      return { id:a.id, ref:a.ref, statut:a.statut, fournisseur:a.fournisseur_nom||a.fournisseur||'—',
               paye:parAchat[a.id]||0, date_commande:a.date_commande||null, jours };
    })
    .sort((x,y)=>(y.jours||0)-(x.jours||0));
}

if(typeof window!=='undefined'){
  window.coutReelAchat = coutReelAchat;
  window.fraisAuPoids = fraisAuPoids;
  window.achatFraisRetirer = achatFraisRetirer;
  window.achatFraisLire = achatFraisLire;
  window.achatLotsDepuis = achatLotsDepuis;
  window.achatFraisAjouter = achatFraisAjouter;
  window.achatAppliquerCoutReel = achatAppliquerCoutReel;
  window.achatCloturer = achatCloturer;
  window.achatRouvrir = achatRouvrir;
  window.achatsEngagesNonRecus = achatsEngagesNonRecus;
}
if(typeof module!=='undefined' && module.exports){ module.exports = { coutReelAchat, fraisAuPoids }; }
