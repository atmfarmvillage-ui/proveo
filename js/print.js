// ══════════════════════════════════════════════════
// PROVENDA — MODULE IMPRESSION
// Reçu thermique 58mm + Étiquettes sac A4 (8/page)
// ══════════════════════════════════════════════════

// ── BASE DE DONNÉES NUTRITIONNELLE ─────────────────
const NUTRI_DB = {
  'mais':       {prot:8.5,  mg:3.8,  cb:2.2,  mm:1.3,  em:3300, ca:0.03, lys:0.24, met:0.18},
  'ble':        {prot:11.5, mg:1.8,  cb:2.8,  mm:1.8,  em:3070, ca:0.05, lys:0.33, met:0.21},
  'son de ble': {prot:15.0, mg:3.5,  cb:10.5, mm:5.5,  em:1630, ca:0.14, lys:0.60, met:0.24},
  'son de riz': {prot:12.0, mg:13.0, cb:12.0, mm:10.0, em:2800, ca:0.08, lys:0.45, met:0.20},
  'soja':       {prot:44.0, mg:1.8,  cb:6.5,  mm:6.5,  em:2240, ca:0.30, lys:2.80, met:0.62},
  // « huile » et « graisse » AVANT « palmiste » : « Huile Palmiste » contient les deux mots
  // et la 1re cle trouvee gagne. Sans cet ordre, une HUILE (8800 kcal) etait lue comme un
  // TOURTEAU (1670 kcal) — a elle seule, l'erreur amputait l'energie de l'aliment.
  'huile':      {prot:0.0,  mg:99.0, cb:0.0,  mm:0.0,  em:8800, ca:0.00, lys:0.00, met:0.00},
  'graisse':    {prot:0.0,  mg:99.0, cb:0.0,  mm:0.0,  em:8800, ca:0.00, lys:0.00, met:0.00},
  'palmiste':   {prot:16.0, mg:7.5,  cb:17.0, mm:4.5,  em:1670, ca:0.29, lys:0.58, met:0.36},

  'poisson':    {prot:65.0, mg:9.5,  cb:0.5,  mm:18.0, em:2890, ca:5.50, lys:5.10, met:1.90},
  'premix':     {prot:0.0,  mg:0.0,  cb:0.0,  mm:60.0, em:0,    ca:20.0, lys:0.00, met:0.00},
  'coquilles':  {prot:0.0,  mg:0.0,  cb:0.0,  mm:97.0, em:0,    ca:38.0, lys:0.00, met:0.00},
  'huitres':    {prot:0.0,  mg:0.0,  cb:0.0,  mm:97.0, em:0,    ca:38.0, lys:0.00, met:0.00},
  'phosphate':  {prot:0.0,  mg:0.0,  cb:0.0,  mm:95.0, em:0,    ca:24.0, lys:0.00, met:0.00},
  'lysine':     {prot:95.0, mg:0.0,  cb:0.0,  mm:0.5,  em:3600, ca:0.00, lys:78.8, met:0.00},
  'methionine': {prot:58.0, mg:0.0,  cb:0.0,  mm:0.5,  em:3600, ca:0.00, lys:0.00, met:99.0},
  'threonine':  {prot:78.0, mg:0.0,  cb:0.0,  mm:0.5,  em:3600, ca:0.00, lys:0.00, met:0.00},
  'sel':        {prot:0.0,  mg:0.0,  cb:0.0,  mm:99.0, em:0,    ca:0.00, lys:0.00, met:0.00},
  'graisse':    {prot:0.0,  mg:99.0, cb:0.0,  mm:0.0,  em:8800, ca:0.00, lys:0.00, met:0.00},
  'huile':      {prot:0.0,  mg:99.0, cb:0.0,  mm:0.0,  em:8800, ca:0.00, lys:0.00, met:0.00},
  'foin':       {prot:18.0, mg:2.5,  cb:28.0, mm:8.0,  em:1400, ca:1.20, lys:0.70, met:0.25},
  'fecule':     {prot:1.0,  mg:0.5,  cb:0.5,  mm:0.5,  em:3500, ca:0.00, lys:0.00, met:0.00},
  'liant':      {prot:1.0,  mg:0.5,  cb:0.5,  mm:0.5,  em:3500, ca:0.00, lys:0.00, met:0.00},
  'blend':      {prot:0.0,  mg:0.0,  cb:5.0,  mm:5.0,  em:0,    ca:0.00, lys:0.00, met:0.00},
};

// Deux ecritures du meme ingredient doivent se rejoindre : « Sel  (NaCl) » et
// « Sel (NaCl) » coexistent dans les formules. On ne comparait ni les espaces ni la
// ponctuation : la fiche etait remplie et l'etiquette repondait quand meme « valeur
// manquante ». Meme regle que gp_norm_nom() cote SQL.
// Equation de prediction de l'energie digestible LAPIN (Maertens et al., 1988).
// Coefficients isoles ici pour qu'un nutritionniste puisse les auditer ou les remplacer
// par ceux de sa propre reference sans toucher au reste du calcul.
const MAERTENS = { a: 4253, b: 32.6, c: 144.4 };
// Coefficient de digestibilite de la proteine, aliment compose lapin.
const COEF_PROT_DIG = 0.72;

function normalise(s){
  return String(s||'').toLowerCase()
    .replace(/[àáâä]/g,'a').replace(/[éèêë]/g,'e')
    .replace(/[îï]/g,'i').replace(/[ôö]/g,'o').replace(/[ùûü]/g,'u')
    .replace(/ç/g,'c')
    .replace(/[^a-z0-9]/g,'');
}

// La FICHE de la matiere premiere fait foi. NUTRI_DB n'est qu'un secours pour les
// ingredients jamais renseignes. Renvoie null si l'ingredient est INCONNU : avant, on
// renvoyait des zeros et l'etiquette s'imprimait quand meme — un aliment lapin sortait
// a 901 kcal au lieu de 2527, sur un document remis au client.
// L'ENERGIE DEPEND DE L'ESPECE. Un lapin digere la cellulose bien mieux qu'une poule :
// son de ble, tourteau de palmiste, epluchure de manioc lui apportent nettement plus.
// Avec une seule valeur partagee, l'aliment lapin sortait a 1809 kcal au lieu de 2527.
// La valeur specifique prime ; a defaut on retombe sur l'energie volaille (nutri_em).
function _emEspece(ing, espece){
  const k = { lapin:'nutri_em_lapin', porc:'nutri_em_porc', tilapia:'nutri_em_poisson' }[espece];
  if(k && ing[k] != null) return +ing[k] || 0;
  return +ing.nutri_em || 0;
}

function findNutri(nom, espece){
  const G = (typeof GP_INGREDIENTS !== 'undefined' && GP_INGREDIENTS) || [];
  const ing = G.find(i => normalise(i.nom || '') === normalise(nom || ''));
  if(ing && ing.nutri_prot != null){
    return { prot:+ing.nutri_prot||0, mg:+ing.nutri_mg||0, cb:+ing.nutri_cb||0, mm:+ing.nutri_mm||0,
             em:_emEspece(ing, espece), ca:+ing.nutri_ca||0, lys:+ing.nutri_lys||0, met:+ing.nutri_met||0 };
  }
  // Les cles de NUTRI_DB contiennent des espaces (« son de ble ») : elles doivent
  // passer par la MEME normalisation, sinon plus aucune ne correspondrait.
  const n = normalise(nom);
  for(const [key, val] of Object.entries(NUTRI_DB)){
    if(n.includes(normalise(key))) return val;
  }
  return null;
}

function calcNutri(formule){
  let prot=0, mg=0, cb=0, mm=0, em=0, ca=0, lys=0, met=0;
  const manquants=[];
  (formule.ingredients||[]).forEach(ing=>{
    const pct=ing.pct/100;
    const v=findNutri(ing.nom, formule.espece);
    if(!v){ manquants.push(ing.nom); return; }   // jamais de zero silencieux
    prot+=pct*v.prot; mg+=pct*v.mg; cb+=pct*v.cb; mm+=pct*v.mm;
    em+=pct*v.em; ca+=pct*v.ca; lys+=pct*v.lys; met+=pct*v.met;
  });
  // ── ENERGIE : la methode depend de l'espece (pratique professionnelle) ──
  // Volaille, porc, poisson : SOMME des energies tabulees des ingredients.
  // LAPIN : EQUATION de prediction sur la composition finale.
  //   Maertens et al. (1988) : ED (kcal/kg) = 4253 - 32,6 x CB(%) - 144,4 x cendres(%)
  // Chez le lapin, la digestibilite de l'ensemble est gouvernee par la cellulose et les
  // cendres : additionner des energies par ingredient donne un resultat systematiquement
  // trop bas (2183 au lieu de 2527 sur LAPIN engraissement A).
  let emFinal = em, emMethode = 'somme des ingrédients';
  if(formule.espece === 'lapin'){
    emFinal = Math.max(0, MAERTENS.a - MAERTENS.b * cb - MAERTENS.c * mm);
    emMethode = 'équation Maertens (1988)';
  }
  return{
    mm:mm.toFixed(2), prot:prot.toFixed(2), mg:mg.toFixed(2),
    cb:cb.toFixed(2), lys:lys.toFixed(2), met:met.toFixed(2),
    ca:ca.toFixed(2), em:Math.round(emFinal), emMethode,
    // Proteine digestible : coefficient de digestibilite applique a la proteine brute.
    // 0,72 pour un aliment compose lapin — valeur retrouvee sur l'etiquette de reference
    // (16,9 % brute -> 12,18 % digestible). Ne s'affiche que pour le lapin, ou elle est
    // d'usage ; on n'invente pas une ligne pour les especes ou elle ne se declare pas.
    protDig: (formule.espece === 'lapin') ? (prot * COEF_PROT_DIG).toFixed(2) : null,
    manquants
  };
}

// ── REÇU THERMIQUE 58mm ────────────────────────────
function genNumRecu(){
  const d=new Date();
  return 'RC-'+d.getFullYear().toString().slice(2)+
    String(d.getMonth()+1).padStart(2,'0')+
    String(d.getDate()).padStart(2,'0')+'-'+
    String(Math.floor(Math.random()*9000)+1000);
}

function printRecu(vente){
  const cfg=GP_CONFIG||{};
  const num=genNumRecu();
  const now=new Date();
  const dateStr=now.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
  const heureStr=now.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  const statut=vente.statut_paiement==='paye'?'PAYE':vente.statut_paiement==='partiel'?'PARTIEL':'CREDIT';
  const montantPaye=Number(vente.montant_paye||0);
  const reste=Number(vente.montant_total||0)-montantPaye;
  const logoHtml=cfg.logo_url
    ?('<img src="'+cfg.logo_url+'" style="width:60px;height:60px;object-fit:contain;margin-bottom:4px">')
    :'<div style="font-size:28px;margin-bottom:4px">&#127807;</div>';

  const html='<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Recu '+num+'</title>'
    +'<style>'
    +'@page{size:58mm auto;margin:2mm}'
    +'*{margin:0;padding:0;box-sizing:border-box}'
    +'body{font-family:"Courier New",monospace;font-size:11px;width:54mm;color:#000;background:#fff;padding:2mm}'
    +'.c{text-align:center}.b{font-weight:bold}'
    +'.l{border-top:1px dashed #000;margin:4px 0}'
    +'.r{display:flex;justify-content:space-between;margin:2px 0}'
    +'.t{font-size:13px;font-weight:bold;text-transform:uppercase;margin:3px 0}'
    +'.s{font-size:10px;color:#333}'
    +'.sp{background:#000;color:#fff;padding:2px 6px;font-weight:bold;font-size:12px}'
    +'.spar{border:1px solid #000;padding:2px 6px;font-weight:bold;font-size:12px}'
    +'.scr{background:#333;color:#fff;padding:2px 6px;font-weight:bold;font-size:12px}'
    +'.tot{font-size:14px;font-weight:bold;margin:4px 0}'
    +'@media print{body{width:54mm}button{display:none}}'
    +'</style></head><body>'
    +'<div class="c">'+logoHtml
    +'<div class="t">'+(cfg.nom_provenderie||'PROVENDERIE')+'</div>'
    +(cfg.telephone?'<div class="s">'+cfg.telephone+'</div>':'')
    +(cfg.localisation?'<div class="s">'+cfg.localisation+'</div>':'')
    +'</div>'
    +'<div class="l"></div>'
    +'<div class="c b" style="font-size:12px;letter-spacing:1px">RECU DE VENTE</div>'
    +'<div class="c s">'+num+'</div>'
    +'<div class="c s">'+dateStr+' a '+heureStr+'</div>'
    +'<div class="l"></div>'
    +'<div class="r"><span class="b">Client :</span><span>'+(vente.client_nom||'--')+'</span></div>'
    +(vente.client_tel?'<div class="r"><span>Tel :</span><span>'+vente.client_tel+'</span></div>':'')
    +'<div class="l"></div>'
    +'<div class="b" style="margin-bottom:3px">ALIMENT</div>'
    +'<div style="font-size:10px;margin-bottom:2px">'+(vente.formule_nom||'--')+'</div>'
    +'<div class="r"><span>Quantite :</span><span class="b">'+Number(vente.qte_vendue||0).toFixed(1)+' kg</span></div>'
    +'<div class="r"><span>Prix/kg :</span><span>'+fmt(vente.prix_unitaire)+' FCFA</span></div>'
    +(Number(vente.remise_montant||0)>0?'<div class="r"><span>Remise :</span><span>- '+fmt(vente.remise_montant)+' FCFA</span></div>':'')
    +'<div class="l"></div>'
    +'<div class="r tot"><span>TOTAL :</span><span>'+fmt(vente.montant_total)+' FCFA</span></div>'
    +(vente.statut_paiement!=='paye'?'<div class="r"><span>Paye :</span><span>'+fmt(montantPaye)+' FCFA</span></div><div class="r b"><span>Reste :</span><span>'+fmt(reste)+' FCFA</span></div>':'')
    +'<div class="l"></div>'
    +'<div class="c" style="margin:4px 0"><span class="'+(vente.statut_paiement==='paye'?'sp':vente.statut_paiement==='partiel'?'spar':'scr')+'">'+statut+'</span></div>'
    +'<div class="l"></div>'
    +'<div class="c" style="font-size:10px;font-style:italic">Merci pour votre confiance !</div>'
    +'<div style="height:10mm"></div>'
    +'<div class="c"><button onclick="window.print()" style="padding:6px 16px;font-size:12px;cursor:pointer;background:#000;color:#fff;border:none;border-radius:4px">Imprimer</button></div>'
    +'</body></html>';

  const w=window.open('','_blank','width=300,height=600');
  w.document.write(html);
  w.document.close();
  setTimeout(function(){w.print();},500);
}

// ── ÉTIQUETTES SAC A4 — 8 PAR PAGE ────────────────
function printFicheTechnique(formule){
  const cfg=GP_CONFIG||{};
  const nutri=calcNutri(formule);
  // GARDE-FOU : une etiquette porte le RCCM de l entreprise et part chez le client.
  // Si un ingredient n a pas de valeurs nutritionnelles, on ne publie PAS un chiffre
  // invente : on dit lequel manque. Mieux vaut pas d etiquette qu une etiquette fausse.
  if(nutri.manquants && nutri.manquants.length){
    alert(["Valeurs nutritionnelles manquantes : impossible d imprimer cette etiquette.", "",
           ...nutri.manquants.map(m => "  - " + m), "",
           "Renseigne-les dans Matieres Premieres (bouton nutrition sur la ligne), puis reessaie.",
           "Sans elles, l etiquette annoncerait des valeurs fausses au client."]
          .join(String.fromCharCode(10)));
    return;
  }
  const now=new Date();
  const dateProd=now.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
  const expDate=new Date(now);
  expDate.setDate(expDate.getDate()+90);
  const dateExp=expDate.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
  const logoHtml=cfg.logo_url
    ?('<img src="'+cfg.logo_url+'" style="height:36px;object-fit:contain">')
    :'<span style="font-size:20px">&#127807;</span>';
  const emLabel=['lapin'].includes(formule.espece)?'ED Lapin (kcal/kg)'
    :['porc'].includes(formule.espece)?'ED Porc (kcal/kg)'
    :['tilapia'].includes(formule.espece)?'ED Poisson (kcal/kg)'
    :'EM Volaille (kcal/kg)';

  // Identite legale : lue dans gp_config via _cfgEtat (une seule source pour tous les
  // documents), valeurs de l'etiquette papier en secours si la config est vide.
  const E = (k, def) => { try { return (typeof _cfgEtat === 'function' && _cfgEtat(k)) || def; } catch(_) { return def; } };
  const ident = {
    nom:  cfg.nom_provenderie || 'PROVENDERIE SADARI',
    a1:   E('activite1', 'Vente-expertise en production et nutrition animale, vente de produits vétérinaires'),
    a2:   E('activite2', 'Vente de matières premières et provende'),
    a3:   E('activite3', 'Vente de poules, lapin, canard, porc'),
    rccm: E('rccm', ''), nif: E('nif', ''), cnss: E('cnss', ''),
    mail: E('email_pro', ''), tel: cfg.telephone || E('tel_pro', ''),
  };
  const ligne = (lib, val, unite) =>
    '<tr><td>' + lib + '</td><td>' + val + '</td><td>' + (unite || '') + '</td></tr>';

  function lbl(){
    return '<div class="label">'
      +'<div class="ident">'
        +'<div class="ident-top">'
          +'<div class="ident-logo">'+logoHtml+'</div>'
          +'<div class="ident-nom">'+ident.nom+'</div>'
          +'<div class="ident-logo">'+logoHtml+'</div>'
        +'</div>'
        +'<div class="ident-act">'+ident.a1+'</div>'
        +'<div class="ident-act">'+ident.a2+'</div>'
        +'<div class="ident-act">'+ident.a3+'</div>'
        +'<div class="ident-leg">'
          +(ident.rccm?'N° RCCM : '+ident.rccm:'')
          +(ident.nif?'&nbsp;&nbsp;·&nbsp;&nbsp;NIF : '+ident.nif:'')
          +(ident.cnss?'&nbsp;&nbsp;·&nbsp;&nbsp;N° CNSS : '+ident.cnss:'')
        +'</div>'
        +'<div class="ident-leg">'
          +(ident.mail?'E-mail : '+ident.mail:'')
          +(ident.tel?'&nbsp;&nbsp;·&nbsp;&nbsp;Tél : '+ident.tel:'')
        +'</div>'
      +'</div>'
      +'<div class="bandeau">'+formule.nom+'</div>'
      +'<table class="nt">'
        +'<thead><tr><th>Composition</th><th colspan="2">Apport</th></tr></thead>'
        +'<tbody>'
          +ligne('Matière Minérale', nutri.mm, '%')
          +ligne('Protéine brute',   nutri.prot, '%')
          +ligne('Matière grasse',   nutri.mg, '%')
          +ligne('Cellulose Brute',  nutri.cb, '%')
          +ligne('Lysine',           nutri.lys, '%')
          +ligne('Méthionine',       nutri.met, '%')
          +ligne('Calcium',          nutri.ca, '%')
          +ligne(emLabel,            nutri.em, 'kcal')
          +(nutri.protDig ? ligne('Prot. Digestible', nutri.protDig, '%') : '')
          +'<tr class="sep"><td>Date de production</td><td colspan="2">'+dateProd+'</td></tr>'
          +'<tr><td>Date d&rsquo;expiration</td><td colspan="2">'+dateExp+'</td></tr>'
        +'</tbody>'
      +'</table>'
      +(cfg.localisation?'<div class="lieu">'+cfg.localisation+'</div>':'')
    +'</div>';
  }

  const html='<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Etiquettes -- '+formule.nom+'</title>'
    +'<style>'
    +'@page{size:A4;margin:8mm}'
    +'*{box-sizing:border-box;margin:0;padding:0}'
    +'body{font-family:Arial,sans-serif;font-size:10px;background:#fff;color:#000}'
    // 8 etiquettes par page : l'en-tete legal complet tient dans un huitieme d'A4
    // au prix de corps de texte reduits. Ne pas remonter les tailles sans repasser a 6.
    +'.page{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;width:194mm;height:281mm}'
    +'.label{border:1px solid #000;display:flex;flex-direction:column;overflow:hidden;background:#fff}'
    +'.ident{padding:.8mm 1.5mm .5mm;text-align:center;border-bottom:1px solid #000}'
    +'.ident-top{display:flex;align-items:center;justify-content:center;gap:2mm}'
    +'.ident-logo{width:8mm;flex-shrink:0}'
    +'.ident-logo img{max-width:100%;height:auto}'
    +'.ident-nom{font-size:9px;font-weight:bold;letter-spacing:.2px}'
    +'.ident-act{font-size:5.2px;line-height:1.25;color:#000}'
    +'.ident-leg{font-size:5.2px;line-height:1.3;margin-top:.3mm}'
    +'.bandeau{text-align:center;font-size:10px;font-weight:bold;padding:.45mm 0;border-bottom:1px solid #000}'
    +'.nt{width:100%;border-collapse:collapse;flex:1;font-size:7.6px}'
    +'.nt th{font-size:7.6px;font-weight:bold;padding:.35mm 1.5mm;text-align:left;border-bottom:1px solid #000;line-height:1.12}'
    +'.nt th:last-child{text-align:right}'
    +'.nt td{padding:.28mm 1.5mm;border-bottom:.4px solid #999;line-height:1.12}'
    +'.nt td:nth-child(2){font-weight:bold;text-align:right;white-space:nowrap}'
    +'.nt td:nth-child(3){width:7mm;text-align:left;padding-left:.8mm;color:#333}'
    +'.nt tr.sep td{border-top:1px solid #000}'
    +'.lieu{font-size:5px;text-align:center;color:#333;padding:.2mm 0;line-height:1.1}'
    +'@media print{button{display:none!important}}'
    +'</style></head><body>'
    +'<div class="page">'
    +lbl()+lbl()+lbl()+lbl()
    +lbl()+lbl()+lbl()+lbl()
    +'</div>'
    +'<div style="text-align:center;margin-top:10px">'
    +'<button onclick="window.print()" style="padding:8px 24px;font-size:13px;cursor:pointer;background:#1b5e20;color:#fff;border:none;border-radius:6px">Imprimer les 8 &eacute;tiquettes</button>'
    +'</div>'
    +'</body></html>';

  const w=window.open('','_blank','width=880,height=720');
  w.document.write(html);
  w.document.close();
}

// ── ÉTIQUETTE ROULEAU 80 × 50 mm ───────────────────
// Second modèle, à côté de l'A4 : celui-ci sort d'une imprimante à rouleau.
// On ne RÉDUIT pas l'A4 — ses textes sont déjà à 5 points, les ramener à 3,7
// donnerait une bouillie grise sur une tête thermique (203 dpi = 8 points par
// millimètre, rien n'est lisible sous 6-7 points). On enlève donc du contenu :
// le bloc légal complet (activités, RCCM, NIF, CNSS, e-mail) se réduit à une
// ligne, et l'analyse passe sur DEUX colonnes — c'est ce qui libère le plus de
// hauteur, 5 lignes au lieu de 10.
// Noir et blanc strict : un aplat de couleur sort gris sale sur du thermique et
// use la tête pour rien.
function printEtiquetteRouleau(formule, opts){
  opts = opts || {};
  const cfg = GP_CONFIG || {};
  const nutri = calcNutri(formule);
  // Même garde-fou que l'A4 : une étiquette fausse est pire que pas d'étiquette.
  if(nutri.manquants && nutri.manquants.length){
    alert(["Valeurs nutritionnelles manquantes : impossible d imprimer cette etiquette.", "",
           ...nutri.manquants.map(m => "  - " + m), "",
           "Renseigne-les dans Matieres Premieres (bouton nutrition sur la ligne), puis reessaie.",
           "Sans elles, l etiquette annoncerait des valeurs fausses au client."]
          .join(String.fromCharCode(10)));
    return;
  }
  const base = opts.date ? new Date(opts.date) : new Date();
  const fr = d => d.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});
  const dProd = fr(base);
  const exp = new Date(base); exp.setDate(exp.getDate()+90);
  const dExp = fr(exp);
  const emLabel = ['lapin'].includes(formule.espece) ? 'ED Lapin'
    : ['porc'].includes(formule.espece) ? 'ED Porc'
    : ['tilapia'].includes(formule.espece) ? 'ED Poisson'
    : 'EM Volaille';
  const E = (k, def) => { try { return (typeof _cfgEtat === 'function' && _cfgEtat(k)) || def; } catch(_) { return def; } };
  const nomProv = cfg.nom_provenderie || 'PROVENDERIE SADARI';
  const tel = cfg.telephone || E('tel_pro','');
  const lieu = cfg.localisation || E('siege','');

  // Deux colonnes de valeurs : la gauche puis la droite, ligne par ligne.
  const vals = [
    ['Mat. minérale', nutri.mm, '%'],
    ['Protéine brute', nutri.prot, '%'],
    ['Mat. grasse', nutri.mg, '%'],
    ['Cellulose brute', nutri.cb, '%'],
    ['Lysine', nutri.lys, '%'],
    ['Méthionine', nutri.met, '%'],
    ['Calcium', nutri.ca, '%'],
    [emLabel, nutri.em, 'kcal/kg'],
  ];
  if(nutri.protDig) vals.push(['Prot. digestible', nutri.protDig, '%']);
  const moitie = Math.ceil(vals.length/2);
  const cell = v => v ? '<td class="l">'+v[0]+'</td><td class="v">'+v[1]+'</td><td class="u">'+v[2]+'</td>' : '<td colspan="3"></td>';
  const rangs = [];
  for(let i=0;i<moitie;i++){
    rangs.push('<tr>'+cell(vals[i])+'<td class="gap"></td>'+cell(vals[i+moitie])+'</tr>');
  }

  const etiquette = ''
    +'<div class="et">'
      +'<div class="tete">'
        +'<div class="prov">'+nomProv+'</div>'
        +'<div class="prod">'+formule.nom+'</div>'
      +'</div>'
      +'<table class="nt"><tbody>'+rangs.join('')+'</tbody></table>'
      +'<div class="bas">'
        +'<div class="dates"><span>Production : <b>'+dProd+'</b></span>'
          +'<span>Expiration : <b>'+dExp+'</b></span></div>'
        +(opts.lot?'<div class="lot">Lot '+opts.lot+'</div>':'')
        +'<div class="pied">'+[tel,lieu].filter(Boolean).join(' · ')+'</div>'
      +'</div>'
    +'</div>';

  const html = '<!DOCTYPE html><html><head><meta charset="UTF-8">'
    +'<title>Etiquette rouleau -- '+formule.nom+'</title><style>'
    // Une étiquette par page, au format exact du rouleau : l'imprimante avance
    // d'une vignette à chaque page, sans marge à retrancher.
    +'@page{size:80mm 50mm;margin:0}'
    +'*{box-sizing:border-box;margin:0;padding:0}'
    +'body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#000}'
    +'.et{width:80mm;height:50mm;padding:2mm 2.5mm;display:flex;flex-direction:column;'
      +'page-break-after:always;break-after:page;overflow:hidden}'
    +'.et:last-of-type{page-break-after:auto;break-after:auto}'
    +'.tete{text-align:center;border-bottom:.6mm solid #000;padding-bottom:.6mm;flex-shrink:0}'
    +'.prov{font-size:7pt;font-weight:bold;letter-spacing:.4px;text-transform:uppercase}'
    +'.prod{font-size:10pt;font-weight:bold;line-height:1.15;margin-top:.3mm}'
    +'.nt{width:100%;border-collapse:collapse;font-size:7pt;flex:1;margin-top:.8mm}'
    +'.nt td{padding:.25mm 0;line-height:1.2;vertical-align:baseline}'
    +'.nt .l{white-space:nowrap}'
    +'.nt .v{font-weight:bold;text-align:right;padding-right:.5mm;white-space:nowrap}'
    +'.nt .u{font-size:6pt;white-space:nowrap}'
    +'.nt .gap{width:3mm}'
    +'.bas{flex-shrink:0;border-top:.3mm solid #000;padding-top:.6mm}'
    +'.dates{display:flex;justify-content:space-between;font-size:7pt;line-height:1.25}'
    +'.lot{font-size:7pt;font-weight:bold;line-height:1.25}'
    +'.pied{font-size:6pt;text-align:center;line-height:1.2;margin-top:.3mm}'
    +'.barre{padding:10px;text-align:center;font-family:Arial,sans-serif}'
    +'@media print{.barre{display:none!important}}'
    +'</style></head><body>'
    +'<div class="barre">'
      +'<label style="font-size:13px">Nombre d\'étiquettes : '
      +'<input id="nb" type="number" min="1" max="500" value="'+(opts.nb||1)+'" style="width:70px;padding:4px;font-size:13px"></label> '
      +'<button onclick="refaire()" style="padding:6px 14px;font-size:13px;cursor:pointer">Préparer</button> '
      +'<button onclick="window.print()" style="padding:6px 18px;font-size:13px;cursor:pointer;background:#1b5e20;color:#fff;border:none;border-radius:6px">Imprimer</button>'
      +'<div style="font-size:11px;color:#555;margin-top:6px">Format 80 × 50 mm — choisis ce format dans les options d\'impression.</div>'
    +'</div>'
    +'<div id="zone"></div>'
    +'<script>'
    +'var MODELE=' + JSON.stringify(etiquette) + ';'
    +'function refaire(){var n=Math.max(1,Math.min(500,parseInt(document.getElementById("nb").value,10)||1));'
    +'document.getElementById("zone").innerHTML=new Array(n+1).join(MODELE);}'
    +'refaire();'
    +'<\/script>'
    +'</body></html>';

  const w = window.open('','_blank','width=520,height=640');
  w.document.write(html);
  w.document.close();
}

// ── FONCTIONS APPELÉES DEPUIS L'UI ─────────────────
function imprimerVente(venteJson){
  const vente=JSON.parse(decodeURIComponent(venteJson));
  if(typeof btReglageFait==='function' && !btReglageFait()) return;
  // Bluetooth : le reçu complet (avec ses lignes) passe par le chemin du tableau de bord.
  if(typeof btActif==='function' && btActif() && vente.id && typeof imprimerDepuisDashboard==='function'){ imprimerDepuisDashboard(vente.id); return; }
  printRecu(vente);
}

function imprimerFiche(formuleNom){
  const f=getAllFormules().find(function(x){return x.nom===formuleNom;});
  if(f) printFicheTechnique(f);
  else notify('Formule introuvable','r');
}

// Le même contenu, mais pour une imprimante à rouleau. `lot` et `date` sont
// facultatifs : la page Production les fournit, la page Formules non.
function imprimerFicheRouleau(formuleNom, lot, date){
  const f=getAllFormules().find(function(x){return x.nom===formuleNom;});
  if(f) printEtiquetteRouleau(f, {lot:lot||null, date:date||null});
  else notify('Formule introuvable','r');
}

async function imprimerDerniereVente(){
  const res=await SB.from('gp_ventes').select('*')
    .eq('admin_id',GP_ADMIN_ID).is('deleted_at',null)
    .order('created_at',{ascending:false})
    .limit(1).maybeSingle();
  if(res.data) printRecu(res.data);
  else notify('Aucune vente trouvee','r');
}

// ── IMPRESSION DEPUIS LA PAGE PRODUCTION ───────────
function imprimerEtiquettesLot(formuleNom, numLot, qteProduite, dateLot){
  const f = getAllFormules().find(function(x){ return x.nom === formuleNom; });
  if(!f){ notify('Formule introuvable','r'); return; }
  printFicheTechniqueLot(f, numLot, qteProduite, dateLot);
}

function printFicheTechniqueLot(formule, numLot, qteProduite, dateLot){
  const cfg = GP_CONFIG || {};
  const nutri = calcNutri(formule);
  // GARDE-FOU : une etiquette porte le RCCM de l entreprise et part chez le client.
  // Si un ingredient n a pas de valeurs nutritionnelles, on ne publie PAS un chiffre
  // invente : on dit lequel manque. Mieux vaut pas d etiquette qu une etiquette fausse.
  if(nutri.manquants && nutri.manquants.length){
    alert(["Valeurs nutritionnelles manquantes : impossible d imprimer cette etiquette.", "",
           ...nutri.manquants.map(m => "  - " + m), "",
           "Renseigne-les dans Matieres Premieres (bouton nutrition sur la ligne), puis reessaie.",
           "Sans elles, l etiquette annoncerait des valeurs fausses au client."]
          .join(String.fromCharCode(10)));
    return;
  }

  // Date production depuis le lot
  const dProd = dateLot
    ? new Date(dateLot+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'})
    : new Date().toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});

  // Date expiration = +90 jours
  const expDate = dateLot ? new Date(dateLot+'T12:00:00') : new Date();
  expDate.setDate(expDate.getDate() + 90);
  const dExp = expDate.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'});

  const logoHtml = cfg.logo_url
    ? ('<img src="'+cfg.logo_url+'" style="height:32px;object-fit:contain">')
    : '<span style="font-size:18px">&#127807;</span>';

  const emLabel = ['lapin'].includes(formule.espece) ? 'ED Lapin (kcal/kg)'
    : ['porc'].includes(formule.espece) ? 'ED Porc (kcal/kg)'
    : ['tilapia'].includes(formule.espece) ? 'ED Poisson (kcal/kg)'
    : 'EM Volaille (kcal/kg)';

  function lbl(){
    return '<div class="label">'
      +'<div class="lbl-h">'
        +'<div class="lbl-logo">'+logoHtml+'</div>'
        +'<div class="lbl-info">'
          +'<div class="lbl-prov">'+(cfg.nom_provenderie||'PROVENDERIE SADARI')+'</div>'
          +'<div class="lbl-nom">'+formule.nom+'</div>'
          +'<div class="lbl-stade">'+(formule.stade||'')+'</div>'
        +'</div>'
      +'</div>'
      +'<table class="nt">'
        +'<thead><tr><th>Composition</th><th>Apport</th><th></th></tr></thead>'
        +'<tbody>'
          +'<tr><td>Matiere Minerale</td><td>'+nutri.mm+'</td><td>%</td></tr>'
          +'<tr><td>Proteine brute</td><td>'+nutri.prot+'</td><td>%</td></tr>'
          +'<tr><td>Matiere grasse</td><td>'+nutri.mg+'</td><td>%</td></tr>'
          +'<tr><td>Cellulose Brute</td><td>'+nutri.cb+'</td><td>%</td></tr>'
          +'<tr><td>Lysine</td><td>'+nutri.lys+'</td><td>%</td></tr>'
          +'<tr><td>Methionine</td><td>'+nutri.met+'</td><td>%</td></tr>'
          +'<tr><td>Calcium</td><td>'+nutri.ca+'</td><td>%</td></tr>'
          +'<tr><td>'+emLabel+'</td><td>'+nutri.em+'</td><td></td></tr>'
          +(nutri.protDig ? '<tr><td>Prot. Digestible</td><td>'+nutri.protDig+'</td><td>%</td></tr>' : '')
        +'</tbody>'
      +'</table>'
      +'<div class="lbl-f">'
        +'<div class="lbl-d lbl-lot"><span>N° Lot</span><span class="lot-num">'+numLot+'</span></div>'
        +'<div class="lbl-d"><span>Date production</span><span>'+dProd+'</span></div>'
        +'<div class="lbl-d"><span>Date expiration</span><span>'+dExp+'</span></div>'
        +(cfg.telephone?'<div class="lbl-c">'+cfg.telephone+(cfg.localisation?' | '+cfg.localisation:'')+'</div>':'')
      +'</div>'
    +'</div>';
  }

  const html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Lot '+numLot+' -- '+formule.nom+'</title>'
    +'<style>'
    +'@page{size:A4;margin:8mm}'
    +'*{box-sizing:border-box;margin:0;padding:0}'
    +'body{font-family:Arial,sans-serif;font-size:10px;background:#fff;color:#000}'
    +'.page{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(4,1fr);gap:4mm;width:194mm;height:281mm}'
    +'.label{border:1.5px solid #1b5e20;border-radius:2mm;display:flex;flex-direction:column;overflow:hidden}'
    +'.lbl-h{background:#1b5e20;color:#fff;padding:3px 6px;display:flex;align-items:center;gap:6px;flex-shrink:0}'
    +'.lbl-logo{width:36px;text-align:center;flex-shrink:0}'
    +'.lbl-prov{font-size:7px;text-transform:uppercase;letter-spacing:.8px;opacity:.85}'
    +'.lbl-nom{font-size:9px;font-weight:bold;line-height:1.2;margin:1px 0}'
    +'.lbl-stade{font-size:7px;opacity:.8;font-style:italic}'
    +'.nt{width:100%;border-collapse:collapse;flex:1;font-size:9px}'
    +'.nt thead tr{border-bottom:1px solid #1b5e20}'
    +'.nt th{font-size:8px;font-weight:bold;padding:2px 4px;text-align:left;color:#1b5e20;background:#f1f8e9}'
    +'.nt td{padding:2px 4px;border-bottom:.5px solid #e8f5e9}'
    +'.nt td:nth-child(2){font-weight:bold;text-align:right;padding-right:2px;color:#1b5e20}'
    +'.nt td:nth-child(3){width:20px;color:#555;font-size:8px}'
    +'.nt tr:nth-child(even){background:#f9fbe7}'
    +'.lbl-f{border-top:1px solid #c8e6c9;padding:3px 6px;font-size:8px;background:#f9fbe7;flex-shrink:0}'
    +'.lbl-d{display:flex;justify-content:space-between;margin-bottom:1px}'
    +'.lbl-d span:first-child{color:#555}'
    +'.lbl-d span:last-child{font-weight:bold}'
    +'.lbl-lot{background:#e8f5e9;border-radius:2px;padding:1px 3px;margin-bottom:2px}'
    +'.lot-num{color:#1b5e20;font-weight:900;font-size:9px;letter-spacing:.5px}'
    +'.lbl-c{color:#777;font-size:7px;text-align:center;margin-top:2px}'
    +'@media print{button{display:none!important}}'
    +'</style></head><body>'
    +'<div style="text-align:center;margin-bottom:6px;font-size:11px;color:#333">'
    +'<strong>'+formule.nom+'</strong> &nbsp;|&nbsp; Lot : <strong>'+numLot+'</strong> &nbsp;|&nbsp; '+qteProduite+' kg &nbsp;|&nbsp; '+dProd
    +'</div>'
    +'<div class="page">'
    +lbl()+lbl()+lbl()+lbl()
    +lbl()+lbl()+lbl()+lbl()
    +'</div>'
    +'<div style="text-align:center;margin-top:10px">'
    +'<button onclick="window.print()" style="padding:8px 24px;font-size:13px;cursor:pointer;background:#1b5e20;color:#fff;border:none;border-radius:6px">'
    +'Imprimer les 8 etiquettes — Lot '+numLot
    +'</button>'
    +'</div>'
    +'</body></html>';

  const w = window.open('','_blank','width:880,height:720');
  w.document.write(html);
  w.document.close();
}

// ── REÇU THERMIQUE 80mm ───────────────────────────
function imprimerRecuThermique(vente, connexionBt){
  // Téléphone réglé en Bluetooth (bt_print.js) : le reçu part vers la B410.
  // Renvoie une promesse : true si imprimé, false sinon (la vente n'est alors
  // PAS marquée « reçu imprimé »).
  if(typeof btActif==='function' && btActif()) return btImprimerRecu(vente, connexionBt);
  const cfg=GP_CONFIG||{};
  const prov=cfg.nom_provenderie||'PROVENDERIE SADARI';
  // Vente à un seul article sans ligne de détail : l'article est dans la vente.
  const lignes=(typeof btLignesVente==='function') ? btLignesVente(vente) : (vente.lignes||[]);
  const remiseRecu=Number(vente.remise_montant||0);
  const sousTotalRecu=lignes.length?lignes.reduce((s,l)=>s+Number(l.montant_ligne||0),0):(Number(vente.montant_total||0)+remiseRecu);
  const total=Math.max(0,sousTotalRecu-remiseRecu);
  const paye=Number(vente.montant_paye||0);
  const remis=Number(vente.montant_remis||paye);
  const monnaie=Number(vente.monnaie_rendue||0);
  const reste=Math.max(0,total-paye);
  const statut=reste<=0?'✅ PAYÉ':paye>0?'⚠ PARTIEL':'❌ IMPAYÉ';

  // Messages de fidélité dynamiques
  const msgs=[
    'Merci pour votre confiance ! 🌾 Votre fidélité est notre force.',
    'Merci de choisir '+prov+' ! Ensemble, faisons prospérer nos élevages.',
    'Votre satisfaction est notre priorité. À bientôt ! 🐔🐰',
    'Merci et bonne production ! Que vos animaux prospèrent. 🌱',
  ];
  const merci=msgs[Math.floor(Math.random()*msgs.length)];

  const estPaye = reste <= 0 && paye > 0;
  const ref = vente.ref || vente.id?.slice(0,8) || '—';
  // QR = la CARTE DE FIDÉLITÉ du client (comme le reçu Bluetooth, bt_print.js).
  // Client anonyme ou sans carte → pas de QR.
  let qrUrl = '';
  try{
    const cli = (vente.client_id && typeof GP_CLIENTS!=='undefined' && Array.isArray(GP_CLIENTS)) ? GP_CLIENTS.find(c=>c.id===vente.client_id) : null;
    const payload = typeof btPayloadCarte==='function' ? btPayloadCarte(cli) : null;
    if(payload && typeof QRious!=='undefined') qrUrl = new QRious({ value: payload, size: 264, level: 'L', padding: 0, foreground: '#000000', background: '#FFFFFF' }).toDataURL();
  }catch(_){ qrUrl=''; }

  const css=`
    @page{size:80mm auto;margin:2mm 3mm}
    @media print{
      body{margin:0;padding:0}
      .no-print{display:none!important}
    }
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Courier New',Courier,monospace;font-size:11px;width:76mm;color:#000;background:#fff;position:relative}
    .center{text-align:center}
    .right{text-align:right}
    .bold{font-weight:bold}
    .line{border-top:1px dashed #000;margin:4px 0}
    .row{display:flex;justify-content:space-between;padding:1px 0}
    h1{font-size:14px;font-weight:bold;text-align:center;margin-bottom:2px}
    h2{font-size:11px;text-align:center;font-weight:normal;margin-bottom:2px}
    .statut{font-size:12px;font-weight:bold;text-align:center;margin:4px 0;padding:3px}
    .merci{font-size:10px;text-align:center;margin-top:6px;font-style:italic}
    table{width:100%;border-collapse:collapse;font-size:10px}
    th{text-align:left;font-weight:bold;border-bottom:1px solid #000;padding:1px 2px}
    td{padding:1px 2px}
    .num{text-align:right}
    .tampon-paye{position:absolute;top:38%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);border:3px solid #16a34a;color:#16a34a;font-size:28px;font-weight:bold;padding:4px 18px;letter-spacing:2px;opacity:.55;pointer-events:none;font-family:Arial,sans-serif;border-radius:6px}
    .qr-box{text-align:center;margin-top:8px;padding-top:6px;border-top:1px dashed #000}
    .qr-box img{width:120px;height:120px;image-rendering:pixelated;margin:8px 0}
    .qr-box .qr-cap{font-size:8px;color:#555;margin-top:2px}`;

  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Reçu</title>
<style>${css}</style></head><body>
${estPaye?'<div class="tampon-paye">PAYÉ ✓</div>':''}
<div class="center">
  <h1>${prov}</h1>
  ${cfg.adresse?`<h2>${cfg.adresse}</h2>`:''}
  ${cfg.telephone?`<h2>Tél: ${cfg.telephone}</h2>`:''}
</div>
<div class="line"></div>
<div class="center bold" style="font-size:12px">REÇU DE VENTE</div>
<div class="line"></div>
<div class="row"><span>N° :</span><span>${vente.ref||vente.id?.slice(0,8)||'—'}</span></div>
<div class="row"><span>Date :</span><span>${vente.date||new Date().toLocaleDateString('fr-FR')}</span></div>
<div class="row"><span>Client :</span><span>${vente.client_nom||'Comptant'}</span></div>
${vente.point_vente?`<div class="row"><span>PDV :</span><span>${vente.point_vente}</span></div>`:''}
<div class="line"></div>
${lignes.length?`
<table>
  <thead><tr><th>Produit</th><th class="num">Kg</th><th class="num">P.U</th><th class="num">Mnt</th></tr></thead>
  <tbody>
  ${lignes.map(l=>`<tr>
    <td style="max-width:28mm;overflow:hidden">${l.formule_nom||'—'}</td>
    <td class="num">${Number(l.quantite||0)}</td>
    <td class="num">${fmt(l.prix_unitaire||0)}</td>
    <td class="num">${fmt(l.montant_ligne||0)}</td>
  </tr>`).join('')}
  </tbody>
</table>
<div class="line"></div>`:''}
${remiseRecu>0?`<div class="row"><span>Sous-total</span><span>${fmt(sousTotalRecu)} F</span></div>
<div class="row"><span>Remise${vente.remise_motif?' ('+vente.remise_motif+')':''}</span><span>- ${fmt(remiseRecu)} F</span></div>`:''}
<div class="row bold"><span>TOTAL</span><span>${fmt(total)} F</span></div>
${remis!==paye?`<div class="row"><span>Remis client</span><span>${fmt(remis)} F</span></div>`:''}
<div class="row"><span>Encaissé</span><span>${fmt(paye)} F</span></div>
${monnaie>0?`<div class="row bold" style="background:#000;color:#fff;padding:2px 4px"><span>💰 Monnaie rendue</span><span>${fmt(monnaie)} F</span></div>`:''}
${reste>0?`<div class="row bold"><span>Reste dû</span><span>${fmt(reste)} F</span></div>`:''}
<div class="line"></div>
<div class="statut">${statut}</div>
<div class="line"></div>
<div class="merci">${merci}</div>
${qrUrl?`<div class="qr-box">
  <div style="font-size:10px;font-weight:bold">Votre carte de fidélité</div>
  <img src="${qrUrl}" alt="QR">
  <div class="qr-cap">Scannez-le : vos points et vos bons · Présentez-le à la caisse</div>
</div>`:''}
<div class="center" style="font-size:9px;margin-top:4px">${new Date().toLocaleString('fr-FR')}</div>
</body></html>`;

  // Créer iframe caché pour impression directe sans popup
  const iframe=document.createElement('iframe');
  iframe.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  iframe.contentDocument.open();
  iframe.contentDocument.write(html);
  iframe.contentDocument.close();
  iframe.onload=()=>{
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(()=>iframe.remove(),2000);
  };
}


