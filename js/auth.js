// ── UTILS ──────────────────────────────────────────
function fmt(n){return new Intl.NumberFormat('fr-FR').format(Math.round(n||0)+0);}  // +0 : jamais « -0 »
function fmtKg(n){return Number(n||0).toFixed(1);}
function fmtDate(d){return d?new Date(d+'T12:00:00').toLocaleDateString('fr-FR'):'—';}
function today(){return new Date().toISOString().slice(0,10);}
function thisMonth(){return new Date().toISOString().slice(0,7);}

// Les lignes d'une liste de ventes, TOUTES. Deux plafonds à contourner : 1000
// lignes rendues par lecture, et une adresse trop longue au-delà de quelques
// centaines d'identifiants. Donc par paquets de 200 ventes, page par page.
// Une erreur est LEVÉE.
async function lignesDesVentes(ids, colonnes){
  const paquets=[];
  for(let i=0;i<ids.length;i+=200) paquets.push(ids.slice(i,i+200));
  const R=await Promise.all(paquets.map(p=>_impToutesPages(()=>
    SB.from('gp_ventes_lignes').select(colonnes).in('vente_id',p))));
  return R.flat();
}

// Une lecture COMPLÈTE, page par page, au format { data, error } des appels
// directs. Un échec n'est jamais muet : message rouge, et data = null.
// `construire` refabrique la requête à chaque page (un constructeur ne se rejoue pas).
async function _lirePages(construire, quoi){
  try{ return { data: await _impToutesPages(construire), error: null }; }
  catch(e){
    if(typeof notify==='function') notify((quoi||'Lecture')+' incomplète : '+String(e&&e.message||e),'r');
    return { data: null, error: e };
  }
}

// Un salaire réglé par « Payer » existe DEUX fois : la fiche de paie (gp_salaires)
// et la dépense qui a sorti l'argent. Tout total « dépenses + salaires » doit
// donc retirer la dépense, et garder la fiche, rangée dans SON mois.
// On se fie au lien depense_id, jamais à la catégorie : un salaire saisi à la
// main en dépense, sans fiche de paie, doit rester compté.
async function idsDepensesDeSalaires(){
  const{data}=await _lirePages(()=>SB.from('gp_salaires').select('id,depense_id')
    .eq('admin_id',GP_ADMIN_ID).not('depense_id','is',null),'Salaires payés (dépenses peut-être comptées deux fois) : lecture');
  return new Set((data||[]).map(s=>s.depense_id));
}
// `D` doit contenir la colonne id.
async function depensesHorsSalaires(D, ids){
  const s=ids||await idsDepensesDeSalaires();
  return (D||[]).filter(d=>!s.has(d.id));
}

// Sépare le CA d'une liste de ventes entre provenderie (formules + MP) et ferme (lapin/œuf/poulet).
// Retourne deux maps { venteId => montant } : provenderie + ferme.
// Pour les ventes anciennes sans lignes ferme, tout va dans provenderie automatiquement.
async function separerCAProvFerme(venteIds){
  if(!venteIds || !venteIds.length) return { provenderie:{}, ferme:{} };
  let L=[];
  try{ L = await lignesDesVentes(venteIds,'vente_id,montant_ligne,type_produit'); }
  catch(e){ notify('Lignes de vente illisibles, les montants affichés sont faux : '+(e.message||e),'r'); }
  const prov = {}, ferme = {};
  (L||[]).forEach(l => {
    const m = Number(l.montant_ligne||0);
    if(l.type_produit === 'ferme'){
      ferme[l.vente_id] = (ferme[l.vente_id]||0) + m;
    } else {
      prov[l.vente_id] = (prov[l.vente_id]||0) + m;
    }
  });
  return { provenderie:prov, ferme };
}

// Calcule le ratio provenderie d'une vente (utile pour répartir le montant_paye au prorata)
// Retourne 1.0 si pas de ligne ferme, sinon prov / (prov + ferme)
function ratioProvenderie(venteId, provMap, fermeMap){
  const p = provMap[venteId] || 0;
  const f = fermeMap[venteId] || 0;
  const total = p + f;
  if(total === 0) return 1.0; // vente vide ou ancienne sans lignes — par défaut 100% provenderie
  return p / total;
}

function notify(msg,type=''){
  const el=document.getElementById('notif-toast');
  el.textContent=msg;el.className='notif show '+(type==='r'?'red':type==='gold'?'gold':'');
  setTimeout(()=>el.classList.remove('show'),3500);
}
function togglePw(id,btn){
  const el=document.getElementById(id);
  el.type=el.type==='password'?'text':'password';
  btn.textContent=el.type==='password'?'👁':'🙈';
}
function showAuthForm(f){
  // Le formulaire d'inscription n'existe plus (PROVENDA fermée) : chaque bloc est
  // testé avant d'être touché, sinon un élément absent casse aussi les autres.
  const lf=document.getElementById('auth-login-form'); if(lf)lf.style.display=f==='login'?'block':'none';
  const sf=document.getElementById('auth-signup-form'); if(sf)sf.style.display=f==='signup'?'block':'none';
  const jf=document.getElementById('auth-join-form');  if(jf)jf.style.display=f==='join'?'block':'none';
}

// UN NOM DE FORMULE SE COMPARE COMME UN NOM D’ALIMENT EN STOCK.
// La casse, les espaces en trop et les accents ne font pas une autre recette.
// `gp_prix_formules.formule_nom` est du texte libre, unique à l’orthographe
// près : deux casses = deux lignes = deux prix. Résultat, « Lapin repro A » ne
// trouvait ni la composition, ni l’espèce, ni le prix de « LAPIN Repro A ».
// Même règle que le stock (_normFormule, distribution.js) ; le repli sert au
// cas où ce fichier-là n’est pas encore chargé.
function _nomFormuleCle(s){
  return (typeof _normFormule==='function')
    ? _normFormule(s)
    : String(s==null?'':s).normalize('NFD').replace(/\p{Diacritic}/gu,'')
        .replace(/\s+/g,' ').trim().toLowerCase();
}

// QUAND LA GRILLE PORTE DEUX PRIX POUR LE MÊME PRODUIT.
// « Lapin repro A » est à 288 F et « LAPIN Repro A » à 300 F, pour 294 ventes.
// Rapprocher les orthographes sans traiter ce cas aurait fait dépendre le prix
// de l’ordre des clés de GP_PRIX : un prix de vente qui change tout seul.
// On relit donc le conflit et on l’AFFICHE, au lieu de trancher en silence.
let GP_PRIX_AMBIGUS = {};
function prixAmbigu(nom){
  return GP_PRIX_AMBIGUS[_nomFormuleCle(nom)] || null;
}

// Cherche un prix dans une grille (détail ou gros) sans buter sur l’orthographe.
function prixGrille(map, nom){
  if(!map) return 0;
  const k=_nomFormuleCle(nom);
  const cles=Object.keys(map).filter(n=>_nomFormuleCle(n)===k && Number(map[n])>0);
  if(!cles.length) return 0;
  const prix=[...new Set(cles.map(n=>Number(map[n])))].sort((x,y)=>x-y);
  if(prix.length>1) GP_PRIX_AMBIGUS[k]={orthographes:cles, prix};
  else delete GP_PRIX_AMBIGUS[k];
  // 1. L’orthographe exactement demandée fait foi : rien ne change pour elle.
  if(Number(map[nom])>0) return Number(map[nom]);
  // 2. Sinon celle de la formule active — c’est la fiche de référence.
  const active=(FORMULES_SADARI||[]).find(f=>_nomFormuleCle(f.nom)===k);
  if(active && Number(map[active.nom])>0) return Number(map[active.nom]);
  // 3. À défaut le plus élevé, jamais le premier venu dans l’ordre des clés.
  return prix[prix.length-1];
}

function getAllFormules(){
  // Les noms LIBRES de la grille de prix restent proposés — la vente s’en sert.
  // Mais plus ceux qui ne sont qu’une autre orthographe d’une formule active :
  // ils ajoutaient un doublon dans tous les menus, sans composition derrière,
  // et c’est en en choisissant un que l’aperçu de production restait muet.
  const vues=new Set(FORMULES_SADARI.map(f=>_nomFormuleCle(f.nom)));
  const custom=Object.keys(GP_PRIX)
    .filter(k=>!vues.has(_nomFormuleCle(k)))
    .map(k=>({nom:k,prix_defaut:GP_PRIX[k]}));
  return [...FORMULES_SADARI,...custom];
}
function getPrix(formuleNom){
  const p=prixGrille(GP_PRIX, formuleNom);
  if(p) return p;
  const k=_nomFormuleCle(formuleNom);
  const f=FORMULES_SADARI.find(x=>_nomFormuleCle(x.nom)===k);
  return (f && Number(f.prix_defaut)) || 0;
}
function getFormule(nom){
  const k=_nomFormuleCle(nom);
  return FORMULES_SADARI.find(f=>_nomFormuleCle(f.nom)===k);
}

// ── PERMISSIONS GRANULAIRES ────────────────────────
// canDelete : seulement l'admin (jamais la secrétaire)
function canDelete(){
  return GP_ROLE === 'admin' || GP_EST_GERANT;
}
// canModify : admin OU créateur (saisi_par) dans les 24h
function canModify(record){
  if(GP_ROLE === 'admin' || GP_EST_GERANT) return true;
  if(GP_ROLE !== 'secretaire') return false;
  if(!record) return false;
  const createur = record.saisi_par || record.cree_par || record.enregistre_par;
  if(createur !== GP_USER?.id) return false;
  const createdAt = record.created_at || record.cree_le;
  if(!createdAt) return false;
  const ageMs = Date.now() - new Date(createdAt).getTime();
  return ageMs < 24*60*60*1000; // 24h
}
// canStockInitial : seulement l'admin
function canStockInitial(){
  return GP_ROLE === 'admin' || GP_EST_GERANT;
}

// ── AUTH ───────────────────────────────────────────
async function doLogin(){
  if(!SB)return;
  const email=document.getElementById('a_email').value.trim();
  const pass=document.getElementById('a_pass').value;
  const err=document.getElementById('a_err');
  if(!email||!pass){err.textContent='Email et mot de passe requis.';return;}
  err.textContent='Connexion...';
  const{data,error}=await SB.auth.signInWithPassword({email,password:pass});
  if(error){err.textContent=error.message==='Invalid login credentials'?'Email ou mot de passe incorrect.':error.message;return;}
  err.textContent='';
  bootApp(data.user);
}
// PROVENDA est fermée, mais la porte n'est pas murée : un prospect qui vient de
// voir la démonstration crée son accès et attend qu'on l'appelle. Le compte naît
// SANS rien — ni provenderie, ni équipe, ni essai. C'est l'administrateur de la
// plateforme qui l'active depuis « Comptes en attente ».
async function doSignup(){
  if(!SB)return;
  const nom=document.getElementById('s_nom').value.trim();
  const email=document.getElementById('s_email').value.trim();
  const pass=document.getElementById('s_pass').value;
  const tel=document.getElementById('s_tel')?.value.trim()||null;
  const prov=document.getElementById('s_prov')?.value.trim()||null;
  const err=document.getElementById('s_err');const ok=document.getElementById('s_ok');
  if(!nom||!email||!pass){err.textContent='Nom, email et mot de passe requis.';return;}
  if(pass.length<6){err.textContent='Mot de passe min. 6 caractères.';return;}
  err.textContent='Création...';
  // Le nom, le téléphone et la provenderie souhaitée voyagent dans les métadonnées :
  // ils survivent même si la confirmation par e-mail est exigée, et alimentent la
  // salle d'attente à la première connexion.
  const{data,error}=await SB.auth.signUp({email,password:pass,options:{data:{nom,telephone:tel,provenderie:prov}}});
  if(error){err.textContent=error.message;return;}
  err.textContent='';
  // « Vous serez contacté » n'engageait personne : le compte entrait en salle
  // d'attente sans que QUICONQUE soit prévenu, et on ne le découvrait qu'en
  // ouvrant l'écran. Un prospect qui attend sans nouvelle est une vente perdue.
  // C'est donc LUI qui envoie le message, déjà écrit : il sait qui il est.
  const _msgProsp = '🔔 Bonjour, je viens de créer mon accès PROVENDA.'
    + '\nNom : ' + nom
    + (prov ? '\nProvenderie : ' + prov : '')
    + (tel ? '\nTéléphone : ' + tel : '')
    + '\nEmail : ' + email
    + '\nJ\'attends l\'activation de mon compte.';
  ok.innerHTML='<div style="font-weight:600">✓ Votre accès est créé.</div>'
    +'<div style="font-size:11px;margin-top:4px">Il doit être activé par l\'administrateur. '
    +'Gardez votre mot de passe.</div>'
    +'<a href="https://wa.me/22899313110?text='+encodeURIComponent(_msgProsp)+'" target="_blank" '
    +'style="display:block;margin-top:10px;background:rgba(37,211,102,.15);border:1px solid rgba(37,211,102,.4);'
    +'color:#25D366;padding:10px;border-radius:8px;font-size:13px;text-decoration:none;text-align:center;font-weight:600">'
    +'📲 Prévenir l\'administrateur maintenant</a>'
    +'<div style="font-size:10px;color:#94A3B8;margin-top:4px;text-align:center">'
    +'Un message déjà écrit s\'ouvrira dans WhatsApp — c\'est le plus rapide pour être activé.</div>';
  // Si une session existe déjà, on inscrit tout de suite en salle d'attente ;
  // sinon `bootApp` le fera à la première connexion.
  if(data?.user && typeof attInscrireEnAttente==='function'){
    try{ await attInscrireEnAttente(data.user); }catch(_){}
  }
}

async function _doSignupAncien(){
  if(!SB)return;
  const nom=document.getElementById('s_nom').value.trim();
  const email=document.getElementById('s_email').value.trim();
  const pass=document.getElementById('s_pass').value;
  const err=document.getElementById('s_err');const ok=document.getElementById('s_ok');
  if(!nom||!email||!pass){err.textContent='Tous les champs requis.';return;}
  if(pass.length<6){err.textContent='Mot de passe min. 6 caractères.';return;}
  err.textContent='Création...';
  const{data,error}=await SB.auth.signUp({email,password:pass,options:{data:{nom}}});
  if(error){err.textContent=error.message;return;}
  err.textContent='';ok.textContent='✓ Compte créé ! Connectez-vous.';
  if(data?.user){
    // Vérifier si cet email est un membre en attente
    const{data:membre}=await SB.from('gp_membres').select('*')
      .eq('email',email).is('user_id',null).maybeSingle();
    if(membre){
      await SB.from('gp_membres').update({user_id:data.user.id,code_invitation:null,code_expire_le:null})
        .eq('id',membre.id);
      ok.textContent='✓ Compte créé ! Vous êtes membre de l\'équipe. Connectez-vous.';
    } else {
      // Nouvel admin — initialiser le trial de 30 jours
      await SB.from('gp_config').upsert({
        user_id:data.user.id,
        plan:'TRIAL',
        trial_debut:new Date().toISOString(),
        trial_utilise:true,
        plan_expire_le:new Date(Date.now()+30*24*60*60*1000).toISOString()
      },{onConflict:'user_id'});
    }
  }
  setTimeout(()=>showAuthForm('login'),2000);
}
async function doForgot(){
  const email=document.getElementById('a_email').value.trim()||prompt('Entrez votre email :');
  if(!email)return;
  await SB.auth.resetPasswordForEmail(email,{redirectTo:window.location.href});
  notify('Email de réinitialisation envoyé !','gold');
}
async function doLogout(){
  await SB.auth.signOut();
  GP_USER=null;GP_ROLE='secretaire';GP_ADMIN_ID=null;
  document.getElementById('authScreen').classList.remove('hidden');
  ['topbar','sidebar','main'].forEach(id=>document.getElementById(id).style.display='none');
  document.body.classList.remove('app-ready');
}

// ── BOOT & INIT ─────────────────────────────────────
async function bootApp(user){
  GP_USER=user;
  // Check if admin or member
  // Recherche du membre. maybeSingle() renvoyait une ERREUR des qu'il trouvait
  // plus d'une ligne, et cette erreur etait traitee comme « aucun membre » :
  // l'app basculait alors sur l'espace personnel de l'utilisateur — vide — sans
  // rien dire. Un doublon dans gp_membres suffisait a ejecter un admin de son
  // entreprise. On distingue les trois cas, et on ordonne pour que le compte
  // retenu soit toujours le meme en cas de doublon.
  const _lireMembre = async (champ, valeur) => {
    const{data,error}=await SB.from('gp_membres').select('*')
      .eq(champ,valeur).order('id',{ascending:true}).limit(2);
    if(error) return {erreur:error.message};
    return {membre:(data&&data[0])||null, doublon:!!(data&&data.length>1)};
  };

  let res = await _lireMembre('user_id', user.id);
  let trouveParEmail = false;
  // Pas trouvé par user_id : compte récemment créé via code d'invitation.
  if(!res.erreur && !res.membre && user.email){
    res = await _lireMembre('email', user.email);
    trouveParEmail = !!res.membre;
  }

  // Un echec de lecture n'est PAS un compte sans entreprise : le dire, plutot
  // que d'ouvrir un espace vide qui ferait croire a une perte de donnees.
  if(res.erreur){
    document.getElementById('authScreen').classList.remove('hidden');
    ['topbar','sidebar','main'].forEach(id=>{const el=document.getElementById(id); if(el)el.style.display='none';});
    document.body.classList.remove('app-ready');
    const e=document.getElementById('a_err');
    if(e)e.textContent='Impossible de lire votre compte : '+res.erreur+'. Vos données sont intactes — reessayez, puis prevenez votre administrateur.';
    return;
  }

  let membre = res.membre;
  if(res.doublon){
    console.warn('gp_membres : plusieurs lignes pour ce compte — la premiere est retenue. A dedoublonner.');
  }
  if(membre && trouveParEmail){
    // Lier le user_id — l'email sert de clé (RLS autorise user_id = auth.uid() OR admin_id)
    const{error:updErr}=await SB.from('gp_membres').update({
      user_id:user.id,
      code_invitation:null,
      code_expire_le:null
    }).eq('email',user.email).is('user_id',null);
    if(updErr) console.warn('Update user_id failed silently:', updErr.message);
  }

  if(membre){
    // Vérifier si le compte est désactivé
    if(membre.actif===false){
      await SB.auth.signOut();
      document.getElementById('authScreen').classList.remove('hidden');
      ['topbar','sidebar','main'].forEach(id=>document.getElementById(id).style.display='none');
      document.body.classList.remove('app-ready');
      document.getElementById('a_err').textContent='Votre compte a été désactivé. Contactez votre administrateur.';
      return;
    }
    GP_ROLE=membre.role;
    GP_ADMIN_ID=membre.admin_id;
    GP_POINT_VENTE=membre.point_vente||null;
    GP_MEMBRE_ID=membre.id||null;
    // Le gérant représente l'administration : traité comme un admin
    // dans toute l'app (sauf la page Configuration, cachée plus bas).
    GP_EST_GERANT=(membre.role==='gerant');
    if(GP_EST_GERANT)GP_ROLE='admin';
    // Détecter le type de PDV du membre (secondaire = revendeur cloisonné ; principal = vue réseau)
    GP_EST_SECONDAIRE=false; GP_EST_PRINCIPAL=false;
    if(!GP_EST_GERANT && GP_POINT_VENTE){
      try{
        const{data:pv}=await SB.from('gp_points_vente').select('type_pdv')
          .eq('admin_id',GP_ADMIN_ID).eq('nom',GP_POINT_VENTE).maybeSingle();
        GP_EST_SECONDAIRE=(pv?.type_pdv==='secondaire');
        GP_EST_PRINCIPAL=(pv?.type_pdv==='principal');
      }catch(e){}
    }
    // Noms des PDV "principaux" → pôle central (Production + Principal partagent les clients)
    GP_PDV_PRINCIPAUX=[];
    try{
      const{data:_pp}=await SB.from('gp_points_vente').select('nom')
        .eq('admin_id',GP_ADMIN_ID).eq('type_pdv','principal');
      GP_PDV_PRINCIPAUX=(_pp||[]).map(p=>p.nom).filter(Boolean);
    }catch(e){}
  } else {
    // PROVENDA est FERMÉE. Avant, un compte sans invitation devenait
    // automatiquement admin de sa propre provenderie : n'importe qui pouvait
    // s'inscrire et repartir avec un espace de travail. Désormais, seul un
    // propriétaire déclaré (`gp_config.plan = 'OWNER'`) entre sans passer par
    // gp_membres. Tous les autres sont refusés et déconnectés.
    let _proprietaire=false;
    try{
      const{data:cfg}=await SB.from('gp_config').select('plan,plateforme')
        .eq('user_id',user.id).maybeSingle();
      _proprietaire = !!cfg && String(cfg.plan||'').toUpperCase()==='OWNER';
      GP_EST_PLATEFORME = !!(cfg && cfg.plateforme);
    }catch(e){ /* lecture impossible : on refuse, on n'ouvre pas par défaut */ }
    if(!_proprietaire){
      // Salle d'attente : on garde la trace de qui frappe à la porte, AVANT de
      // déconnecter — c'est le seul instant où la session permet d'écrire la ligne.
      if(typeof attInscrireEnAttente==='function'){ try{ await attInscrireEnAttente(user); }catch(_){} }
      try{ await SB.auth.signOut(); }catch(_){}
      document.getElementById('authScreen').classList.remove('hidden');
      ['topbar','sidebar','main'].forEach(id=>{const el=document.getElementById(id); if(el)el.style.display='none';});
      document.body.classList.remove('app-ready');
      const e=document.getElementById('a_err');
      if(e)e.textContent='Votre accès existe, mais il n\'est pas encore activé. L\'administrateur doit vous ouvrir une provenderie — vous serez contacté.';
      return;
    }
    GP_ROLE='admin';
    GP_ADMIN_ID=user.id;
    GP_POINT_VENTE=null;
    GP_EST_GERANT=false;
    GP_EST_SECONDAIRE=false;
    GP_EST_PRINCIPAL=false;
    GP_PDV_PRINCIPAUX=[];
  }
  // Show UI
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('topbar').style.display='flex';
  document.getElementById('sidebar').style.display='block';
  // Injection des éléments décoratifs sidebar (barre gauche pulsante + shimmer + underline doré)
  document.querySelectorAll('#sidebar .nav-item').forEach(el=>{
    if(!el.querySelector('.left-bar')){
      const bar=document.createElement('span');bar.className='left-bar';el.prepend(bar);
    }
    if(!el.querySelector('.nav-shimmer')){
      const sh=document.createElement('span');sh.className='nav-shimmer';el.appendChild(sh);
    }
    if(!el.querySelector('.nav-underline')){
      const ul=document.createElement('span');ul.className='nav-underline';el.appendChild(ul);
    }
  });
  // Flash doré au clic
  document.querySelectorAll('#sidebar .nav-item').forEach(el=>{
    el.addEventListener('click',()=>{
      el.classList.remove('flash');void el.offsetWidth;el.classList.add('flash');
    });
  });
  // Charger les surcharges d'accès du tenant (Phase 2) AVANT d'appliquer les restrictions
  await loadAccessOverrides();
  // Gérer visibilité nav selon rôle (appel unique)
  applyRoleRestrictions();
  // Transformer le menu en accordéon (groupes repliés par défaut)
  if(typeof initNavAccordion==='function') initNavAccordion();
  // Barre d'onglets mobile (role-aware) + activer son affichage
  if(typeof initMobileTabbar==='function') initMobileTabbar();
  document.body.classList.add('app-ready');
  // Marquer le body avec le rôle effectif → permet aux règles CSS .role-X de cacher/montrer des actions
  document.body.classList.remove('role-admin','role-secretaire','role-vendeur','role-logistique','role-daf','role-directeur','role-technicien','role-gerant');
  document.body.classList.add(GP_EST_GERANT?'role-gerant':('role-'+GP_ROLE));
  document.getElementById('main').style.display='block';
  // Set role in topbar
  document.getElementById('tb-role-badge').textContent=GP_EST_GERANT?'GÉRANT':GP_ROLE.toUpperCase();
  document.getElementById('tb-role-badge').className='tb-role '+(GP_EST_GERANT?'gerant':GP_ROLE);
  document.getElementById('tb-user-info').textContent=user.email?.split('@')[0]||'';
  // Afficher le point de vente dans la topbar et formulaire vente
  const pvNomEl=document.getElementById('vt-pv-nom');
  const pvHiddenEl=document.getElementById('vt_pv');
  if(pvNomEl)pvNomEl.textContent=GP_POINT_VENTE||'Siège principal';
  if(pvHiddenEl)pvHiddenEl.value=GP_POINT_VENTE||'';
  // Point de vente dans dépenses
  const depPvNomEl=document.getElementById('dep-pv-nom');
  const depPvHiddenEl=document.getElementById('dep_pv');
  if(depPvNomEl)depPvNomEl.textContent=GP_POINT_VENTE||'Siège principal';
  if(depPvHiddenEl)depPvHiddenEl.value=GP_POINT_VENTE||'';
  const pvBadge=document.getElementById('tb-pv-badge');
  if(pvBadge){
    if(GP_POINT_VENTE){
      pvBadge.innerHTML=pvBadgeHtml(GP_POINT_VENTE);
      pvBadge.style.display='inline-block';
      pvBadge.style.background='none';
      pvBadge.style.border='none';
      pvBadge.style.padding='0';
    }
    else pvBadge.style.display='none';
  }
  // (role restrictions déjà appliquées ci-dessus)
  // Load base data — loadFormules d'abord car loadPrix() s'appuie dessus
  await loadFormules();
  await Promise.all([loadConfig(),loadIngredients(),loadClients(),loadPrix(),loadCategoriesAliment(),loadBesoinsNutritionnels(),loadContraintesMP()]);
  // 🔄 Rattrapage auto : stock des ventes + caisse des dépenses non débitées (connexion coupée avant)
  if(typeof synchroniserStockVentes==='function'){ try{ synchroniserStockVentes(); }catch(e){} }
  if(typeof synchroniserCaisseDepenses==='function'){ try{ synchroniserCaisseDepenses(); }catch(e){} }
  if(typeof synchroniserCaissePaiementsMP==='function'){ try{ synchroniserCaissePaiementsMP(); }catch(e){} }
  if(typeof synchroniserCaisseVentes==='function'){ try{ synchroniserCaisseVentes(); }catch(e){} }
  if(typeof synchroniserStockLivraisons==='function'){ try{ synchroniserStockLivraisons(); }catch(e){} }
  if(typeof synchroniserStockProduction==='function'){ try{ synchroniserStockProduction(); }catch(e){} }
  if(typeof synchroniserStockAchats==='function'){ try{ synchroniserStockAchats(); }catch(e){} }
  // Set defaults
  const todayStr=new Date().toISOString().slice(0,10);
  const monthStr=new Date().toISOString().slice(0,7);
  ['lot_date','mp_date','vt_date','dep_date','bj_date'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=todayStr;});
  ['lot-filtre-mois','mp-filtre-mois','dep-filtre-mois','inv-mois','rpt-mois','inv-phys-mois'].forEach(id=>{const el=document.getElementById(id);if(el)el.value=monthStr;});
  const vtDate=document.getElementById('vt-filtre-date');if(vtDate)vtDate.value=todayStr;
  try{populateSelects();}catch(e){console.warn('populateSelects:',e);}
  // renderDashboard est async — il faut catcher la promesse, sinon les erreurs laissent "Chargement..." figé
  renderDashboard().catch(e=>{
    console.error('renderDashboard FAILED:',e);
    const sub=document.getElementById('dash-date-sub');
    if(sub) sub.textContent='⚠ Erreur de chargement — voir console (F12). '+(e?.message||'');
  });
  // Fonctions optionnelles — ne bloquent pas le boot
  try{verifierLicence();}catch(e){}
  try{verifierEtEnvoyerMessages();}catch(e){}
  // Mise à jour automatique via SW réseau-first
  try{mettreAJourPresence(true);}catch(e){}
  try{checkPendingRemises();}catch(e){}
  try{if(typeof initNotifications==='function') initNotifications();}catch(e){}
  try{if(typeof initReservationsRealtime==='function') initReservationsRealtime();}catch(e){}
  try{if(typeof initIA==='function') initIA();}catch(e){}
  const lotRef=document.getElementById('lot_ref');
  if(lotRef)lotRef.value='LOT-'+new Date().getFullYear()+'-'+String(Math.floor(Math.random()*900)+100);
  // Auto refresh page entière toutes les 3 min (était 30s, trop agressif).
  // Réduit à 1 fois / 3 min car le Realtime sync ci-dessous rafraîchit déjà sur changement DB.
  // Skip si l'onglet est caché (browser inactif).
  setInterval(()=>{
    if(document.visibilityState!=='visible') return;
    const active=document.querySelector('.page.active')?.id?.replace('page-','');
    const pagesJamaisRefresh2=['achats','production'];
    // Ne pas rafraîchir si travail en cours (saisie / modal / vente-achat)
    if(active&&!pagesJamaisRefresh2.includes(active)&&!_travailEnCoursGP())showGP(active);
    checkPendingRemises();
  },180000); // 3 minutes

  // Realtime sync — recharger la page active à chaque changement DB
  initRealtimeSync();
}
// Pages visibles par le technicien nutritionniste (liste blanche stricte)
const PAGES_TECHNICIEN=['dashboard','achats','matieres','stock','inventaire_physique','production','formules','licence','aide'];
// PDV SECONDAIRE (revendeur cloisonné) : menu restreint à ses propres opérations.
// 'stock_central' (consultation stock principal/production + réappro) sera ajouté à l'étape 3.
var GP_EST_SECONDAIRE = false;
var GP_EST_PRINCIPAL = false;   // secrétaire du PDV principal → vue stock réseau (lecture seule)
const PAGES_PDV_SECONDAIRE=['dashboard','ventes','devis','veto','reservations','clients','suivi','classement','distribution','equipe','caisse','stock_central','marketing','aide'];

// ── Surcharges d'accès par tenant (Phase 2 : grille éditable) ──
// GP_ACCESS_OVERRIDES = { "<page>": { "<role>": true|false } }. Vide = comportement par défaut.
var GP_ACCESS_OVERRIDES = {};
async function loadAccessOverrides(){
  GP_ACCESS_OVERRIDES = {};
  try{
    const{data}=await SB.from('gp_role_access').select('overrides').eq('admin_id',GP_ADMIN_ID).maybeSingle();
    if(data&&data.overrides&&typeof data.overrides==='object') GP_ACCESS_OVERRIDES=data.overrides;
  }catch(e){ GP_ACCESS_OVERRIDES={}; }
}
// Surcharge éventuelle pour le rôle courant sur `page` : true/false, ou null si aucune (→ moteur inchangé).
// Admin toujours tout ; Config non surchargeable ; PDV secondaire = profil "hard" non surchargé.
function _surchargeAcces(page){
  if(typeof GP_EST_SECONDAIRE!=='undefined' && GP_EST_SECONDAIRE) return null;
  const realRole=(typeof GP_EST_GERANT!=='undefined'&&GP_EST_GERANT)?'gerant':(GP_ROLE||'admin');
  if(realRole==='admin'||page==='config') return null;
  const o=GP_ACCESS_OVERRIDES&&GP_ACCESS_OVERRIDES[page];
  if(o&&typeof o[realRole]==='boolean') return o[realRole];
  return null;
}
function applyRoleRestrictions(){
  document.querySelectorAll('.nav-item').forEach(el=>{
    const page=el.dataset.page;
    // Surcharge d'accès (Phase 2) : prioritaire si définie par l'admin
    const _sa=_surchargeAcces(page);
    if(_sa!==null){ el.style.display=_sa?'flex':'none'; return; }
    // PDV secondaire : liste blanche stricte (revendeur cloisonné)
    if(GP_EST_SECONDAIRE){
      el.style.display=PAGES_PDV_SECONDAIRE.includes(page)?'flex':'none';
      return;
    }
    // Technicien : seules les pages de sa liste blanche
    if(GP_ROLE==='technicien'){
      el.style.display=PAGES_TECHNICIEN.includes(page)?'flex':'none';
      return;
    }
    // Gérant (aliasé admin) : tout sauf la Configuration
    if(GP_EST_GERANT&&page==='config'){
      el.style.display='none';
      return;
    }
    const roles=el.dataset.roles;
    // data-roles a priorité absolue sur admin-only
    if(roles){
      const allowed=roles.split(',').map(r=>r.trim());
      el.style.display=allowed.includes(GP_ROLE)?'flex':'none';
      return;
    }
    // Sinon : admin-only standard
    if(el.classList.contains('admin-only')){
      el.style.display=GP_ROLE==='admin'?'flex':'none';
      return;
    }
    // Par défaut : visible
    el.style.display='flex';
  });
}
// ── MENU ACCORDÉON ────────────────────────────────
// Regroupe dynamiquement les .nav-item sous chaque .nav-sect, rend le titre
// cliquable, replie tout par défaut, ouvre le groupe de la page active.
function initNavAccordion(){
  const sb=document.getElementById('sidebar');
  if(!sb || sb.dataset.accordion) return;
  const sects=Array.prototype.slice.call(sb.querySelectorAll('.nav-sect'));
  sects.forEach((sect,i)=>{
    const gid='g'+i;
    const items=[];
    let n=sect.nextElementSibling;
    while(n && !n.classList.contains('nav-sect')){ const next=n.nextElementSibling; items.push(n); n=next; }
    const wrap=document.createElement('div');
    wrap.className='nav-group-items collapsed';
    wrap.dataset.gid=gid;
    sect.parentNode.insertBefore(wrap, sect.nextSibling);
    items.forEach(it=>wrap.appendChild(it));
    sect.classList.add('nav-sect-toggle','collapsed');
    sect.dataset.gid=gid;
    sect.setAttribute('role','button');
    sect.onclick=function(){ toggleNavGroup(gid); };
    // Masquer le groupe entier si tous ses items sont cachés par le rôle
    const visible=items.some(it=>it.style.display!=='none');
    if(!visible){ sect.style.display='none'; wrap.style.display='none'; }
  });
  sb.dataset.accordion='1';
  openActiveNavGroup();
}
function toggleNavGroup(gid){
  const sect=document.querySelector('.nav-sect-toggle[data-gid="'+gid+'"]');
  const wrap=document.querySelector('.nav-group-items[data-gid="'+gid+'"]');
  if(!sect||!wrap) return;
  const willOpen=sect.classList.contains('collapsed');
  sect.classList.toggle('collapsed',!willOpen);
  wrap.classList.toggle('collapsed',!willOpen);
}
function openActiveNavGroup(){
  const act=document.querySelector('#sidebar .nav-item.active');
  if(!act) return;
  const wrap=act.closest('.nav-group-items');
  if(!wrap) return;
  wrap.classList.remove('collapsed');
  const sect=document.querySelector('.nav-sect-toggle[data-gid="'+wrap.dataset.gid+'"]');
  if(sect) sect.classList.remove('collapsed');
}

// ── BARRE D'ONGLETS MOBILE ────────────────────────
// Masque les onglets dont la page est interdite au rôle (« Plus » reste).
function initMobileTabbar(){
  document.querySelectorAll('#mobile-tabbar .mtab[data-page]').forEach(t=>{
    t.style.display = (typeof pageAutoriseePourRole!=='function' || pageAutoriseePourRole(t.dataset.page)) ? 'flex' : 'none';
  });
}

// ── ROUTER COMPLET ────────────────────────────────
var PAGE_RENDERERS = {
  aide:          function(){ if(typeof renderAide==='function') renderAide(); },
  dashboard:     renderDashboard,
  impayes:       function(){ if(typeof renderImpayes==='function') renderImpayes(); },
  stock:         function(){ if(typeof populateFournisseurSelect==='function') populateFournisseurSelect(); renderStockNiveaux(); },
  matieres:      function(){ if(typeof populateFournisseurSelect==='function') populateFournisseurSelect(); renderMatieresPremieresPage(); },
  inventaire:    renderInventaire,
  inventaire_physique: function(){
    const el=document.getElementById('invp-mois');
    if(el&&!el.value)el.value=thisMonth();
    renderInventairePhysique();
  },
  production:    function(){ renderLots(); if(typeof ensureFavorisFormules==='function') ensureFavorisFormules();
                   // Le taux reel de main-d'oeuvre est mesure une fois par ouverture de page,
                   // puis re-applique a chaque apercu de lot sans nouvelle requete.
                   if(typeof coutMoReelParKg==='function') coutMoReelParKg(true).then(()=>{ if(typeof previewLot==='function') previewLot(); });
                   if(typeof loadEmballages==='function') loadEmballages();
                 },
  rapport:       renderRapport,
  formules:      function(){
    if(typeof populateFournisseurSelect==='function') populateFournisseurSelect();
    loadFormules().then(()=>{
      renderPrixFormules();
      if(typeof renderCustomFormules==='function') renderCustomFormules();
      if(typeof renderMargeAliment==='function') renderMargeAliment();
      populateSelects();
      if(typeof ensureFavorisFormules==='function') ensureFavorisFormules();
    });
    loadIngredients().then(()=>{renderIngrAdmin();populateSelects();
      if(typeof renderMargeAliment==='function') renderMargeAliment();});
    if(typeof loadPrix==='function') loadPrix().then(()=>{ if(typeof renderMargeAliment==='function') renderMargeAliment(); });
  },
  ventes: async function(){
    if(!GP_CLIENTS.length)await loadClients();
    await loadStockVente();
    await loadServices();
    populateSelects();
    if(typeof setupVentePdvSelector === 'function') await setupVentePdvSelector();
    if(typeof loadStockVente === 'function') await loadStockVente();
    if(typeof loadFavorisFormules==='function') loadFavorisFormules();
    if(typeof remplirApportePar==='function') await remplirApportePar('vt_cl_apporte_par');
    await renderVentes();
  },
  devis:         function(){ if(typeof renderDevis==='function') renderDevis(); },
  depenses:      renderDep,
  bilan_jour:    typeof renderBilanJour==="function"?renderBilanJour:(typeof renderBilanAvance==="function"&&renderBilanAvance),
  corbeille:     typeof renderCorbeille==="function"&&renderCorbeille,
  bilan_avance:  function(){
    const bm=document.getElementById('bilan-mois');
    const rm=document.getElementById('rapport-mois');
    if(bm&&!bm.value)bm.value=thisMonth();
    if(rm&&!rm.value)rm.value=thisMonth();
    renderBilanAvance();
  },
  remises:       renderRemises,
  clients: async function(){
    if(!GP_CLIENTS.length)await loadClients();
    if(typeof remplirApportePar==='function') await remplirApportePar('cl_apporte_par','cl_apporte_aide');
    await renderClients();
  },
  suivi:         renderSuivi,
  classement:    renderClassement,
  fournisseurs:  renderFournisseurs,
  achats:        renderAchats,
  caisse:        renderCaisse,
  distribution:  function(){ renderDistribution(); if(typeof ensureFavorisFormules==='function') ensureFavorisFormules(); },
  veto:          function(){ if(typeof renderVeto==='function') renderVeto(); },
  ferme:         function(){ if(typeof renderProduitsFerme==='function') renderProduitsFerme(); },
  emballages:    function(){ if(typeof renderEmballages==='function') renderEmballages(); },
  comparatif:    function(){ if(typeof renderComparatifPDV==='function') renderComparatifPDV(); if(typeof renderFrequentation==='function') renderFrequentation(); },   // 📹 fréquentation (caméras MIGNA, E1)
  alertes:       function(){ if(typeof renderAlertes==='function') renderAlertes(); },
  reversements:  renderReversements,
  paiements_mp:  renderPaiementsMP,
  stock_pf:      renderStockPF,
  benefices:     renderBenefices,
  ventes_bilan:  renderBilanVentes,
  salaires:      function(){
    const sm=document.getElementById('sal-mois');
    const ss=document.getElementById('sal_mois_saisie');
    const pd=document.getElementById('point-date');
    if(sm&&!sm.value)sm.value=thisMonth();
    if(ss&&!ss.value)ss.value=thisMonth();
    if(pd&&!pd.value)pd.value=today();
    if(typeof remplirSelectOuvriers==='function')remplirSelectOuvriers();
    if(typeof showSalTab==='function')showSalTab('bulletins'); else renderSalaires();
  },
  pointage:      function(){ if(typeof ouvrirPagePointage==='function') return ouvrirPagePointage(); },
  dettes:        renderDettes,
  equipe:        function(){renderPDV();initChat();if(typeof renderComptesAttente==='function')renderComptesAttente();if(typeof renderProveoAccessMatrix==='function')renderProveoAccessMatrix(true);},
  licence:       renderPageLicenceClient,
  config:        function(){ loadConfigForm(); if(typeof initPushUI==='function') initPushUI(); if(typeof renderServicesAdmin==='function') renderServicesAdmin(); if(typeof loadCreditPlafond==='function') loadCreditPlafond(); if(typeof loadReglesPaie==='function') loadReglesPaie(); if(typeof loadEtatEntete==='function') loadEtatEntete(); },
  directeur:     function(){
    const el=document.getElementById('dir-mois');
    if(el&&!el.value)el.value=thisMonth();
    showDirecteur();
  },
  mes_rapports:  showMesRapports,
  marketing:     typeof renderMarketing==="function" && renderMarketing,
};

// Renvoie true si le rôle courant a le droit d'ouvrir cette page.
// Même logique que applyRoleRestrictions() — les sous-pages sans entrée de menu ne sont pas restreintes ici.
function pageAutoriseePourRole(page){
  // Surcharge d'accès (Phase 2) : prioritaire si définie
  const _sa=_surchargeAcces(page);
  if(_sa!==null) return _sa;
  // PDV secondaire : liste blanche stricte (cohérent avec applyRoleRestrictions)
  if(GP_EST_SECONDAIRE)return PAGES_PDV_SECONDAIRE.includes(page);
  // Technicien : liste blanche stricte (cohérent avec applyRoleRestrictions)
  if(GP_ROLE==='technicien')return PAGES_TECHNICIEN.includes(page);
  // Gérant (aliasé admin) : tout sauf la Configuration
  if(GP_EST_GERANT&&page==='config')return false;
  const navEl=document.querySelector(`.nav-item[data-page="${page}"]`);
  if(!navEl)return true;
  const roles=navEl.dataset.roles;
  if(roles)return roles.split(',').map(r=>r.trim()).includes(GP_ROLE);
  if(navEl.classList.contains('admin-only'))return GP_ROLE==='admin';
  return true;
}
function showGP(page){
  // Garde-fou : empêche d'atteindre une page interdite au rôle (ex. via la console)
  if(!pageAutoriseePourRole(page)){
    if(typeof notify==='function')notify('Accès non autorisé pour votre rôle','r');
    return;
  }
  // Fermer sidebar sur mobile
  if(window.innerWidth<=768)closeSidebar();
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
  const pageEl=document.getElementById('page-'+page);
  if(pageEl)pageEl.classList.add('active');
  const navEl=document.querySelector(`[data-page="${page}"]`);
  if(navEl)navEl.classList.add('active');
  if(typeof openActiveNavGroup==='function')openActiveNavGroup(); // ouvrir le groupe de la page active
  document.querySelectorAll('#mobile-tabbar .mtab').forEach(t=>t.classList.toggle('active', t.dataset.page===page)); // surligner l'onglet mobile
  if(typeof PAGE_RENDERERS!=='undefined'&&PAGE_RENDERERS[page]){
    try{
      const r=PAGE_RENDERERS[page]();
      const trigger=()=>{if(typeof animateKpis==='function')animateKpis(pageEl);};
      if(r&&typeof r.then==='function')r.then(trigger,trigger);
      else setTimeout(trigger,50);
    }
    catch(e){console.error('Erreur page',page,e);}
  }
}


// ── DATA LOADERS ───────────────────────────────────
async function loadConfig(){
  const{data}=await SB.from('gp_config').select('*').eq('user_id',GP_ADMIN_ID).maybeSingle();
  if(data){
    GP_CONFIG=data;
    if(data.couleur)applyColor(data.couleur);
    if(data.nom_provenderie){
      document.getElementById('tb-name').textContent=data.nom_provenderie;
      // Mettre à jour le lien rejoindre dans la page login
      const joinLink=document.getElementById('join-link-text');
      if(joinLink)joinLink.textContent='🔑 Rejoindre '+data.nom_provenderie;
      const joinTitle=document.getElementById('join-form-title');
      if(joinTitle)joinTitle.textContent='Rejoindre '+data.nom_provenderie;
    }
    if(data.logo_url)applyLogo(data.logo_url);
    if(data.remise_max!==undefined)GP_REMISE_MAX=data.remise_max||5;
  }
}
// Charge les formules depuis la DB et REMPLIT le tableau global FORMULES_SADARI
// (vidé puis re-rempli pour préserver la référence partagée par tous les modules).
async function loadFormules(){
  const{data}=await SB.from('gp_formules').select('*')
    .eq('admin_id',GP_ADMIN_ID).eq('actif',true).order('nom');
  FORMULES_SADARI.length=0;
  (data||[]).forEach(f=>{
    FORMULES_SADARI.push({
      id:f.id,
      nom:f.nom,
      // Nom de VENTE, facultatif. Vide = on vend sous le nom technique.
      nom_commercial:f.nom_commercial||'',
      espece:f.espece||'autre',
      stade:f.stade||'',
      prix_defaut:Number(f.prix_defaut)||0,
      // Poids du sac : c'est lui qui impose le conditionnement a la vente.
      poids_sac:Number(f.poids_sac)||0,
      ingredients:Array.isArray(f.ingredients)?f.ingredients:(f.ingredients?JSON.parse(f.ingredients):[]),
      cout_emballage_kg:Number(f.cout_emballage_kg)||0,
      cout_mo_tonne:Number(f.cout_mo_tonne)||0,
      cout_transport_lot:Number(f.cout_transport_lot)||0,
      avec_emballage:f.avec_emballage!==false,
      avec_transport:f.avec_transport===true,
      actif:f.actif!==false,
    });
  });
}

// Charge les catégories (standards admin_id NULL + custom admin_id=moi)
async function loadCategoriesAliment(){
  const{data} = await SB.from('gp_categories_aliment')
    .select('*').or(`admin_id.is.null,admin_id.eq.${GP_ADMIN_ID}`)
    .eq('actif', true).order('espece').order('ordre');
  GP_CATEGORIES = data || [];
}

// Charge les contraintes d'incorporation MP × espèce
async function loadContraintesMP(){
  const{data} = await SB.from('gp_contraintes_mp')
    .select('*').or(`admin_id.is.null,admin_id.eq.${GP_ADMIN_ID}`);
  GP_CONTRAINTES_MP = data || [];
}

// Charge les besoins nutritionnels (standards + custom)
async function loadBesoinsNutritionnels(){
  const{data} = await SB.from('gp_besoins_nutritionnels')
    .select('*').or(`admin_id.is.null,admin_id.eq.${GP_ADMIN_ID}`)
    .order('espece').order('categorie');
  // Custom override standard si même espèce+catégorie
  const map = new Map();
  (data||[]).forEach(b => {
    const k = b.espece + '|' + b.categorie;
    const prev = map.get(k);
    if(!prev || (b.admin_id && !prev.admin_id)) map.set(k, b);
  });
  GP_BESOINS = Array.from(map.values());
}

async function loadIngredients(){
  const{data}=await SB.from('gp_ingredients').select('*').eq('admin_id',GP_ADMIN_ID).order('nom');
  GP_INGREDIENTS=data||[];
}
// Cloisonnement PDV : CHAQUE PDV ne voit QUE ses propres données/KPI.
// Seuls l'admin/gérant (et le principal = vue réseau) voient tout le réseau.
// Tout autre membre (secrétaire, vendeur, revendeur secondaire) est scopé à SON PDV.
function estCloisonnePDV(){
  return GP_ROLE!=='admin' && !GP_EST_PRINCIPAL;
}
// PDV du membre connecté (repli "Production" pour le siège)
function pdvCourant(){
  return (typeof GP_POINT_VENTE!=='undefined' && GP_POINT_VENTE) ? GP_POINT_VENTE : 'Production';
}
// Une ligne (point_vente) appartient-elle au périmètre du membre connecté ?
// Siège (sans PDV) : voit le non-assigné (null) + "Production". PDV réel : son PDV exact.
function appartientAuPDV(pv){
  if(!estCloisonnePDV()) return true;
  if(GP_POINT_VENTE) return pv===GP_POINT_VENTE;
  return !pv || pv==='Production';
}
// Applique le cloisonnement PDV à une requête Supabase sur une table ayant "point_vente".
function scopeQueryPDV(q){
  if(!estCloisonnePDV()) return q;
  if(GP_POINT_VENTE) return q.eq('point_vente', GP_POINT_VENTE);
  return q.or('point_vente.is.null,point_vente.eq.Production'); // siège
}

// ── PÔLE CENTRAL (partage clients Production + Principal) ──
// Pour la VISIBILITÉ DES CLIENTS (liste, sélection en vente, historique, fidélité) :
// - admin / gérant : tout ; - PDV SECONDAIRE : uniquement le sien (isolé) ;
// - Siège (Production) OU Principal : pôle central = null + "Production" + PDV principaux.
// Un client d'un PDV du pôle peut donc acheter dans un autre PDV du pôle et cumuler ses points.
// NB : les CHIFFRES (classement, dettes, top3) restent strictement par PDV vendeur (scopeQueryPDV).
function _estPoleCentral(){
  if(GP_ROLE==='admin' || GP_EST_GERANT) return false; // couvert par "voit tout"
  return (!GP_POINT_VENTE) || (typeof GP_EST_PRINCIPAL!=='undefined' && GP_EST_PRINCIPAL);
}
function _polePointsVenteOr(){
  const noms=(typeof GP_PDV_PRINCIPAUX!=='undefined'?GP_PDV_PRINCIPAUX:[])||[];
  return ['point_vente.is.null','point_vente.eq.Production', ...noms.map(n=>`point_vente.eq.${n}`)].join(',');
}
function scopeQueryClientsPole(q){
  if(GP_ROLE==='admin' || GP_EST_GERANT) return q;              // tout
  if(_estPoleCentral()) return q.or(_polePointsVenteOr());       // pôle central
  return q.eq('point_vente', GP_POINT_VENTE);                    // secondaire / PDV réel : strict
}
function appartientAuPoleClients(pv){
  if(GP_ROLE==='admin' || GP_EST_GERANT) return true;
  if(_estPoleCentral()) return !pv || pv==='Production' || ((typeof GP_PDV_PRINCIPAUX!=='undefined'?GP_PDV_PRINCIPAUX:[])||[]).includes(pv);
  return pv===GP_POINT_VENTE;
}
async function loadClients(){
  // Page par page : le serveur coupe à 1000 lignes sans prévenir. Tri par id en
  // second pour que les pages ne se chevauchent pas quand deux clients ont le même total.
  let tout=[], from=0;
  try{
    for(;;){
      let q=SB.from('gp_clients').select('*').eq('admin_id',GP_ADMIN_ID)
        .order('total_achats',{ascending:false}).order('id',{ascending:true});
      // Pôle central : Production + Principal partagent leurs clients ; un secondaire reste isolé.
      q=scopeQueryClientsPole(q);
      const{data,error}=await q.range(from,from+999);
      if(error) throw error;
      if(!data||!data.length) break;
      tout=tout.concat(data);
      if(data.length<1000) break;
      from+=1000;
    }
  }catch(e){
    // On garde ce qui a été lu, mais on dit que la liste est incomplète.
    if(typeof notify==='function') notify('Liste des clients incomplète : '+String(e&&e.message||e),'r');
  }
  GP_CLIENTS=tout;
}
async function loadPrix(){
  const{data}=await SB.from('gp_prix_formules').select('*').eq('admin_id',GP_ADMIN_ID);
  GP_PRIX={};GP_PRIX_GROS={};
  if(data)data.forEach(p=>{
    GP_PRIX[p.formule_nom]=p.prix;
    if(p.prix_gros)GP_PRIX_GROS[p.formule_nom]=p.prix_gros;
  });
  FORMULES_SADARI.forEach(f=>{if(!GP_PRIX[f.nom])GP_PRIX[f.nom]=f.prix_defaut;});
}
function populateSelects(){
  const allF=getAllFormules();
  // Formule selects
  ['lot_formule','vt_formule','pf_formule'].forEach(id=>{
    const el=document.getElementById(id);if(!el)return;
    const groups={};
    allF.forEach(f=>{const esp=f.espece||'autre';if(!groups[esp])groups[esp]=[];groups[esp].push(f);});
    const filtrerStock = id==='vt_formule' && typeof vtFiltrerStockActif==='function' && vtFiltrerStockActif();
    let nbOpt=0, corps='';
    Object.entries(groups).forEach(([esp,fs])=>{
      // PRODUCTION : seules les VRAIES formules. `getAllFormules()` ajoute les
    // noms trouvés dans la grille de prix, qui n'ont aucune composition — on
    // ne peut pas produire une recette qui n'existe pas. Elles restent
    // proposées à la vente, où seul le nom compte. Le marqueur : une vraie
    // formule vient de la base, donc elle a un `id`.
    const liste=(id==='vt_formule' && typeof vtFormulesPourVente==='function') ? vtFormulesPourVente(fs)
      : (id==='lot_formule' ? fs.filter(f=>f && f.id) : fs);
      if(!liste.length) return; // ne pas afficher d'optgroup vide
      corps+=`<optgroup label="${ESPECE_ICON[esp]||''} ${esp.charAt(0).toUpperCase()+esp.slice(1)}">`;
      liste.forEach(f=>{corps+=`<option value="${f.nom}">${id==='vt_formule'?vtFormuleLabel(f):f.nom}</option>`;nbOpt++;});
      corps+='</optgroup>';
    });
    const placeholder = !allF.length
      ? '<option value="">— Aucune formule enregistrée —</option>'
      : (filtrerStock && nbOpt===0
          ? '<option value="">— Aucune formule en stock à ce PDV —</option>'
          : '<option value="">— Sélectionner une formule —</option>');
    let html = placeholder + corps;
    // Raccourci de création — sur le select de production uniquement
    if(id==='lot_formule')html+='<option value="__creer__">➕ Créer une formule…</option>';
    el.innerHTML=html;
  });
  // Client select
  const vtCl=document.getElementById('vt_client');
  if(vtCl)vtCl.innerHTML='<option value="">— Choisir ou nouveau client —</option><option value="__nouveau__">➕ Nouveau client</option>'+
    GP_CLIENTS.map(c=>`<option value="${c.id}">${c.nom} — ${c.telephone||'—'}</option>`).join('');
  const appCl=document.getElementById('app_client');
  if(appCl)appCl.innerHTML='<option value="">— Sélectionner —</option>'+
    GP_CLIENTS.map(c=>`<option value="${c.id}">${c.nom} — ${c.telephone||'—'}</option>`).join('');
  // MP select
  const mpIngr=document.getElementById('mp_ingr');
  if(mpIngr)mpIngr.innerHTML='<option value="">— Sélectionner —</option>'+
    GP_INGREDIENTS.map(i=>`<option value="${i.id}" data-prix="${i.prix_actuel}">${i.nom} (${fmt(i.prix_actuel)} F/${i.unite||'kg'})</option>`).join('');
}
// ── SYSTÈME DE LICENCE & TRIAL ────────────────────
function verifierLicence(){
  const cfg = GP_CONFIG || {};
  const now = new Date();
  const expiry = cfg.plan_expire_le ? new Date(cfg.plan_expire_le) : null;
  const plan = cfg.plan || 'TRIAL';

  // Plan OWNER (équipe interne) : aucune vérification, accès illimité
  if(plan === 'OWNER') return;

  // Secrétaires — pas de vérification, l'admin gère
  if(GP_ROLE === 'secretaire') return;

  // Pas de config encore — nouveau compte, trial démarré
  if(!expiry) return;

  const joursRestants = expiry ? Math.ceil((expiry - now) / 86400000) : 0;

  if(joursRestants > 0){
    // Licence active — afficher bannière si trial et < 7 jours
    if(plan === 'TRIAL' && joursRestants <= 5){
      afficherBanniereTrial(joursRestants);
    }
  } else {
    // Licence expirée — bloquer l'accès
    afficherModalExpire(plan);
  }
}

function afficherBanniereTrial(jours){
  const banniere = document.getElementById('trial-banniere');
  if(!banniere) return;
  banniere.style.display = 'flex';
  banniere.innerHTML = `
    <span>⏰ Votre essai gratuit expire dans <strong>${jours} jour${jours>1?'s':''}</strong></span>
    <a href="gp_paiement.html" style="background:var(--gold);color:#1a1a1a;padding:4px 14px;border-radius:20px;font-size:11px;font-weight:700;text-decoration:none;white-space:nowrap">Payer maintenant →</a>`;
}

function afficherModalExpire(plan){
  const modal = document.getElementById('licence-modal');
  if(!modal) return;
  const estTrial = plan === 'TRIAL';
  modal.style.display = 'flex';
  modal.innerHTML = `
    <div style="background:linear-gradient(135deg,#0E1428,#080B18);border:1px solid rgba(22,163,74,.3);border-radius:16px;padding:40px;max-width:440px;width:100%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.8)">
      <div style="font-size:48px;margin-bottom:16px">${estTrial?'⏰':'🔒'}</div>
      <div style="font-family:'Crimson Pro',serif;font-size:26px;font-weight:700;color:#E2E8F0;margin-bottom:10px">
        ${estTrial ? 'Votre essai gratuit est terminé' : 'Votre licence a expiré'}
      </div>
      <p style="color:#94A3B8;font-size:14px;margin-bottom:24px;line-height:1.6">
        ${estTrial
          ? 'Vos 30 jours d\'essai gratuit sont écoulés. Contactez-nous pour continuer à utiliser PROVENDA.'
          : 'Votre abonnement PROVENDA est expiré. Renouvelez pour accéder à vos données.'}
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:20px">
        <div style="background:rgba(22,163,74,.08);border:1px solid rgba(22,163,74,.2);border-radius:10px;padding:16px;text-align:center">
          <div style="font-size:11px;color:#94A3B8;margin-bottom:6px">MENSUEL</div>
          <div style="font-family:'Crimson Pro',serif;font-size:24px;color:#86EFAC;font-weight:700">20 000</div>
          <div style="font-size:10px;color:#94A3B8">FCFA / mois</div>
        </div>
        <div style="background:rgba(245,158,11,.08);border:2px solid rgba(245,158,11,.4);border-radius:10px;padding:16px;text-align:center;position:relative">
          <div style="position:absolute;top:-10px;left:50%;transform:translateX(-50%);background:var(--gold);color:#1a1a1a;padding:2px 10px;border-radius:20px;font-size:9px;font-weight:700;white-space:nowrap">2 MOIS OFFERTS</div>
          <div style="font-size:11px;color:#94A3B8;margin-bottom:6px">ANNUEL</div>
          <div style="font-family:'Crimson Pro',serif;font-size:24px;color:var(--gold);font-weight:700">200 000</div>
          <div style="font-size:10px;color:#94A3B8">FCFA / an</div>
        </div>
      </div>
      <a href="gp_paiement.html" style="display:block;background:linear-gradient(135deg,#16A34A,#15803D);color:white;padding:14px;border-radius:10px;font-size:16px;font-weight:700;text-decoration:none;margin-bottom:12px;transition:all .2s">
        💳 Payer maintenant et continuer
      </a>
      <!-- Un lien wa.me nu ouvre une conversation VIDE : le client doit se
           présenter lui-même et on ne sait ni qui écrit ni pourquoi. -->
      <a href="https://wa.me/22899313110?text=${encodeURIComponent(
          '💳 Bonjour, mon abonnement PROVENDA est arrivé à échéance.'
          + '\nCompte : ' + (GP_USER?.email || '')
          + '\nJe souhaite le renouveler.')}" target="_blank" style="display:block;background:rgba(37,211,102,.15);border:1px solid rgba(37,211,102,.3);color:#25D366;padding:10px;border-radius:8px;font-size:13px;text-decoration:none">
        📲 Contacter sur WhatsApp : (+228) 99313110
      </a>
      <button onclick="doLogout()" style="margin-top:12px;background:none;border:none;color:#475569;font-size:12px;cursor:pointer;font-family:'Outfit',sans-serif">
        Se déconnecter
      </button>
    </div>`;
}

// ── REJOINDRE UNE ÉQUIPE PAR CODE ────────────────
async function joinEquipe(){
  const email=document.getElementById('j_email')?.value.trim();
  const code=document.getElementById('j_code')?.value.trim();
  const pass=document.getElementById('j_pass')?.value;
  const err=document.getElementById('j_err');
  const ok=document.getElementById('j_ok');
  if(!email||!code||!pass){err.textContent='Tous les champs sont requis.';return;}
  if(pass.length<6){err.textContent='Mot de passe min. 6 caractères.';return;}
  err.textContent='Vérification du code...';

  // Chercher par code uniquement d'abord
  const{data:membreCode}=await SB.from('gp_membres').select('*')
    .eq('code_invitation',code)
    .maybeSingle();

  if(!membreCode){
    err.textContent='Code invalide. Vérifiez le code à 6 chiffres reçu par WhatsApp.';
    return;
  }

  // Charger le nom de la provenderie pour affichage
  const{data:cfg}=await SB.from('gp_config').select('nom_provenderie')
    .eq('user_id',membreCode.admin_id).maybeSingle();
  const nomProv=cfg?.nom_provenderie||'PROVENDA';
  const joinTitle=document.getElementById('join-form-title');
  if(joinTitle)joinTitle.textContent='Rejoindre '+nomProv;

  // Vérifier l'email (insensible à la casse)
  if(membreCode.email.toLowerCase().trim()!==email.toLowerCase().trim()){
    err.textContent='Email incorrect. Utilisez exactement l\'email indiqué dans le message WhatsApp : '+membreCode.email;
    return;
  }

  // Vérifier si déjà utilisé
  if(membreCode.user_id){
    err.textContent='Ce code a déjà été utilisé. Connectez-vous normalement.';
    return;
  }

  const membre=membreCode;

  // Vérifier expiration
  if(membre.code_expire_le&&new Date(membre.code_expire_le)<new Date()){
    err.textContent='Ce code a expiré (validité 48h). Demandez un nouveau code à votre admin.';
    return;
  }

  err.textContent='Création du compte...';

  // Créer le compte Supabase
  const{data,error}=await SB.auth.signUp({email,password:pass,options:{data:{nom:membre.nom}}});
  if(error){err.textContent=error.message;return;}
  if(!data?.user){err.textContent='Erreur lors de la création du compte.';return;}

  // Marquer le code comme utilisé (user_id sera lié au prochain login)
  // On utilise le code comme clé car l'user n'est pas encore authentifié
  await SB.from('gp_membres').update({
    code_invitation:'USED_'+data.user.id,
    code_expire_le:null
  }).eq('code_invitation',code);

  // Connexion automatique après création du compte
  err.textContent='';
  ok.innerHTML='<div style="color:var(--green);font-weight:600">✓ Compte créé ! Connexion en cours...</div>';
  const{data:loginData,error:loginErr}=await SB.auth.signInWithPassword({email,password:pass});
  if(loginErr||!loginData?.user){
    ok.innerHTML='<div style="color:var(--green)">✓ Compte créé !</div><div style="font-size:11px;color:var(--textm)">Connectez-vous maintenant.</div>';
    setTimeout(()=>showAuthForm('login'),2000);
  }
  // bootApp sera appelé automatiquement par onAuthStateChange
}

function toggleSidebar(){
  const sb=document.getElementById('sidebar');
  const ov=document.getElementById('overlay');
  sb.classList.toggle('open');
  if(ov)ov.classList.toggle('show');
}
function closeSidebar(){
  const sb=document.getElementById('sidebar');
  const ov=document.getElementById('overlay');
  sb.classList.remove('open');
  if(ov)ov.classList.remove('show');
}
// ── REALTIME SYNC GLOBAL ─────────────────────
let _realtimeChannel=null;
let _realtimeRerenderTimer=null;

// Vrai si l'utilisateur a un travail en cours qu'un auto-refresh effacerait :
// un champ en saisie, un modal ouvert, ou une vente/achat en construction.
function _travailEnCoursGP(){
  const ae=document.activeElement;
  if(ae && ['INPUT','SELECT','TEXTAREA'].includes(ae.tagName)) return true;
  const modalOuvert=[...document.querySelectorAll('[id^="modal-"]')].some(m=>{
    const d=getComputedStyle(m).display; return d==='flex'||d==='block';
  });
  if(modalOuvert) return true;
  try{ if(typeof VT_LIGNES!=='undefined' && VT_LIGNES.length) return true; }catch(e){}
  try{ if(typeof ACHAT_LIGNES!=='undefined' && ACHAT_LIGNES.length) return true; }catch(e){}
  return false;
}

function initRealtimeSync(){
  if(!GP_ADMIN_ID)return;
  // Supprimer l'ancien canal si existe
  if(_realtimeChannel){
    SB.removeChannel(_realtimeChannel);
    _realtimeChannel=null;
  }
  const tables=[
    'gp_ventes','gp_clients','gp_depenses','gp_lots',
    'gp_stock_mp','gp_fournisseurs','gp_achats',
    'gp_caisses','gp_mouvements_caisse','gp_membres',
    'gp_stock_produits_pdv','gp_livraisons_pdv',
    'gp_ingredients','gp_prix_formules','gp_points_vente'
  ];

  // Re-render debounced : regroupe les rafales (équipe qui save plusieurs trucs d'affilée)
  // en UN seul re-render après 3s d'inactivité. Skip si onglet caché ou formulaire actif.
  function scheduleRerender(){
    if(document.visibilityState!=='visible') return;
    if(_realtimeRerenderTimer) clearTimeout(_realtimeRerenderTimer);
    _realtimeRerenderTimer=setTimeout(()=>{
      _realtimeRerenderTimer=null;
      const active=document.querySelector('.page.active')?.id?.replace('page-','');
      // Ne jamais re-render si l'utilisateur a un travail en cours (saisie / modal / vente-achat)
      if(active&&PAGE_RENDERERS[active]&&!_travailEnCoursGP()){
        try{PAGE_RENDERERS[active]();}catch(e){}
      }
    },3000);
  }

  // Un seul canal pour tous les changements
  const channel=SB.channel('provenda-sync-'+GP_ADMIN_ID);

  tables.forEach(table=>{
    channel.on('postgres_changes',{
      event:'*',
      schema:'public',
      table:table,
      filter:'admin_id=eq.'+GP_ADMIN_ID
    },()=>{
      // Recharger les données globales si besoin (immédiat — pas debouncé)
      if(['gp_clients'].includes(table))loadClients();
      if(['gp_prix_formules'].includes(table))loadPrix();
      if(['gp_ingredients'].includes(table))loadIngredients();
      // Re-render de la page active : debouncé pour éviter les rafales
      scheduleRerender();
    });
  });

  _realtimeChannel=channel;
  channel.subscribe();
}

// ── MISE À JOUR AUTOMATIQUE ──────────────────




// ── ACTUALISATION PAGE ───────────────────────────
function refreshPage(){
  const btn=document.getElementById('refresh-btn');
  if(btn){btn.style.transform='rotate(360deg)';btn.style.transition='transform .5s';}
  setTimeout(()=>{if(btn)btn.style.transform='';},500);
  // Recharger la page active
  const active=document.querySelector('.page.active')?.id?.replace('page-','');
  if(active&&PAGE_RENDERERS[active]){
    try{PAGE_RENDERERS[active]();}catch(e){}
  }
  // Recharger les données globales
  Promise.all([loadClients(),loadPrix(),loadIngredients()]);
  notify('Données actualisées ✓','gold');
}

// ── PULL TO REFRESH (Android) ────────────────────
(function(){
  let startY=0, pulling=false;
  const threshold=80;

  document.addEventListener('touchstart',e=>{
    if(window.scrollY===0||document.getElementById('main').scrollTop===0){
      startY=e.touches[0].clientY;
      pulling=true;
    }
  },{passive:true});

  document.addEventListener('touchmove',e=>{
    if(!pulling)return;
    const dist=e.touches[0].clientY-startY;
    if(dist>20&&dist<threshold+20){
      const pct=Math.min(dist/threshold,1);
      const btn=document.getElementById('refresh-btn');
      if(btn)btn.style.transform=`rotate(${pct*180}deg)`;
    }
  },{passive:true});

  document.addEventListener('touchend',e=>{
    if(!pulling)return;
    const dist=e.changedTouches[0].clientY-startY;
    pulling=false;
    const btn=document.getElementById('refresh-btn');
    if(btn)btn.style.transform='';
    if(dist>threshold){
      refreshPage();
    }
  },{passive:true});
})();

// ── RECHERCHE FORMULE DANS LES SELECTS ───────────
function filtrerFormuleSelect(selectId, searchId){
  const search=normalizeSearch(document.getElementById(searchId)?.value||'');
  const sel=document.getElementById(selectId);
  if(!sel)return;
  const allF=getAllFormules();
  const groups={};
  allF.forEach(f=>{
    // Recherche élargie : nom + espèce + catégorie (stade). "ponte" retrouve aussi les pondeuses.
    const hay=normalizeSearch([f.nom,f.espece,f.stade,f.espece==='pondeuse'?'ponte':''].filter(Boolean).join(' '));
    if(!search||hay.includes(search)){
      if(!groups[f.espece])groups[f.espece]=[];
      groups[f.espece].push(f);
    }
  });
  const icons={pondeuse:'🐔',chair:'🐔',lapin:'🐰',porc:'🐷',canard:'🦆',tilapia:'🐟',goliath:'🐔'};
  const filtrerStock = selectId==='vt_formule' && typeof vtFiltrerStockActif==='function' && vtFiltrerStockActif();
  let corps='', flat=[];
  Object.entries(groups).forEach(([esp,fs])=>{
    const liste=(selectId==='vt_formule' && typeof vtFormulesPourVente==='function') ? vtFormulesPourVente(fs) : fs;
    if(!liste.length) return;
    corps+=`<optgroup label="${icons[esp]||'🌾'} ${esp.charAt(0).toUpperCase()+esp.slice(1)}">`;
    liste.forEach(f=>{corps+=`<option value="${f.nom}">${selectId==='vt_formule'?vtFormuleLabel(f):f.nom}</option>`;flat.push(f);});
    corps+='</optgroup>';
  });
  const placeholder = (filtrerStock && !flat.length)
    ? '<option value="">— Aucune formule en stock à ce PDV —</option>'
    : '<option value="">— Sélectionner une formule —</option>';
  sel.innerHTML=placeholder+corps;
  if(search && flat.length===1){
    sel.value=flat[0].nom;
  }
}

// Libellé d'une formule dans le menu de VENTE — avec le stock disponible au PDV courant.
function vtFormuleLabel(f){
  const q=GP_STOCK_VENTE?.[f.nom];
  if(q===undefined) return f.nom;          // pas de PDV, ou aucune info de stock
  if(q<=0) return `${f.nom} · rupture`;
  return `${f.nom} · ${fmtKg(q)} kg`;
}
