const PROVENDA_VERSION = '3.36.0';

// ══════════════════════════════════════════════════
// PROVENDA — CONFIGURATION SUPABASE
// ══════════════════════════════════════════════════
const GP_URL = 'https://edvgtxzwpopqflaxbown.supabase.co';
const GP_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVkdmd0eHp3cG9wcWZsYXhib3duIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYxMTQ3MDksImV4cCI6MjA5MTY5MDcwOX0.kLbvBJUg91_6yp_MXcf0RrozQ6qB3R7ZOXuMcmiVXoY';
let SB = null;
let GP_USER = null;
let GP_ROLE = 'secretaire';
let GP_EST_GERANT = false; // true si le membre est gérant (traité comme admin, sauf Configuration)
let GP_ADMIN_ID = null;
let GP_CONFIG = {};
let GP_INGREDIENTS = [];
// Administrateur de la PLATEFORME (celui qui vend PROVENDA) : il voit la salle
// d'attente et active les comptes. Distinct du propriétaire d'une provenderie cliente.
let GP_EST_PLATEFORME = false;

// Version affichée dans l'en-tête : sans elle, impossible de savoir si un écran
// qui déraille tourne sur la dernière version ou sur une copie en cache.
if(typeof document !== 'undefined'){
  const _v = () => { const el = document.getElementById('tb-version'); if(el) el.textContent = 'v' + PROVENDA_VERSION; };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _v); else _v();
}
let GP_CLIENTS = [];
let GP_PRIX = {};
let GP_REMISE_MAX = 5;
let GP_CHARTS = {};
let GP_POINT_VENTE = null;
let GP_MEMBRE_ID = null;   // id gp_membres du membre connecté — sert à ne montrer QUE ses commissions
let GP_PRIX_GROS = {}; // Prix grossiste par formule // Point de vente du membre connecté
let GP_STOCK_VENTE = {}; // {formule_nom: qte_disponible en kg} au PDV courant — pour le menu de vente
let GP_CATEGORIES = []; // [{espece, espece_label, espece_icon, categorie, categorie_label, ordre}]
let GP_BESOINS = [];    // [{espece, categorie, pb_min, pb_max, em_min, ..., source}]
let GP_CONTRAINTES_MP = []; // [{espece, ingredient_pattern, pct_min, pct_max, note}]

// ── PRIX D'ACHAT D'UNE MATIÈRE : la seule écriture de fiche ouverte aux membres ──
// Depuis que l'écriture dans `gp_ingredients` est réservée à l'admin et aux gérants,
// une secrétaire qui saisit un achat ne pouvait plus faire suivre le prix — et la RLS
// refuse SANS erreur, donc l'écran aurait annoncé un prix à jour qui ne l'était pas.
// La fonction `mp_maj_prix` (security definer) ne touche QUE `prix_actuel`, après
// avoir vérifié que le demandeur appartient bien au compte propriétaire de la fiche.
// Repli sur l'écriture directe tant que la fonction n'est pas déployée : l'admin, lui,
// a toujours le droit d'écrire.
async function majPrixMP(ingredientId, prix){
  const p = Number(prix);
  if(!ingredientId || !(p > 0)) return false;
  const _cache = () => {
    const i = (GP_INGREDIENTS||[]).find(x => x.id === ingredientId);
    if(i) i.prix_actuel = p;
  };
  try{
    const { data, error } = await SB.rpc('mp_maj_prix', { p_id: ingredientId, p_prix: p });
    if(!error){ if(data === true) _cache(); return data === true; }
  }catch(_){ /* fonction absente : on tente l'écriture directe */ }
  const { error } = await SB.from('gp_ingredients').update({ prix_actuel: p }).eq('id', ingredientId);
  if(error) return false;
  _cache();
  return true;
}

// Normalisation pour recherche insensible aux accents et à la casse
// "Drèche d'Orge" → "dreche d orge" → matche "dreche", "orge", "dreche d orge", etc.
function normalizeSearch(s){
  return (s||'').toString().toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu,'')   // retire accents (toutes les marques diacritiques)
    .replace(/[^a-z0-9 ]/g,' ')                       // autres chars → espace
    .replace(/\s+/g,' ').trim();
}

// Nom de MP normalisé pour l'IDENTITÉ (pas la recherche) : casse, accents et
// espaces (dont insécables) ignorés, MAIS ponctuation conservée — « Manioc 65 »
// et « Manioc 65 (INRA 200) » restent deux produits distincts.
// Référence unique : production, stratégie d'achat et stock doivent l'utiliser,
// sinon les mêmes sacs repartent sur deux libellés.
function normalizeMpNom(s){
  return (s||'').toString()
    .normalize('NFD').replace(/\p{Diacritic}/gu,'')
    .replace(/\s+/g,' ').trim().toLowerCase();
}

// ── FORMULES (chargées dynamiquement depuis la DB par loadFormules) ─
// Le tableau est rempli au boot par loadFormules() depuis gp_formules.
// Toutes les références FORMULES_SADARI dans les autres modules
// continuent de fonctionner — elles voient les formules saisies par l'admin.
const FORMULES_SADARI = [];
const ESPECE_ICON={lapin:'🐰',pondeuse:'🥚',chair:'🐔',porc:'🐷',canard:'🦆',tilapia:'🐟',goliath:'🐔'};
const CAT_LABELS={matiere_premiere:'🌾 MP',salaire:'👤 Salaire',transport:'🚚 Transport',emballage:'📦 Emballage',energie:'⚡ Énergie',maintenance:'🔧 Maintenance',veto:'💊 Véto & matériel',autre:'📝 Autre'};
// ── FONCTIONS DATE ────────────────────────────────
function today(){
  return new Date().toISOString().slice(0,10);
}
function thisMonth(){
  return new Date().toISOString().slice(0,7);
}
function finMois(mois){
  const[y,m]=(mois||thisMonth()).split('-').map(Number);
  const lastDay=new Date(y,m,0).getDate();
  return `${mois}-${String(lastDay).padStart(2,'0')}`;
}
// LE SEPARATEUR DE MILLIERS DOIT SURVIVRE AU PDF.
// toLocaleString('fr-FR') separe avec U+202F (espace fine insecable) depuis
// ICU 72. Les polices standard de jsPDF sont encodees en WinAnsi, ou ce
// caractere n'existe pas : il retombait sur « / » et le devis du client
// affichait « 99/015 F ». U+00A0 est dans WinAnsi (0xA0), s'imprime comme une
// espace, et reste insecable a l'ecran — un montant ne se coupe pas en deux.
// Teste sur jspdf 2.5.1, la version que charge index.html.
function fmt(n){
  return Number(n||0).toLocaleString('fr-FR').replace(/\u202f/g, '\u00a0');
}
function fmtKg(n){
  return Number(n||0).toLocaleString('fr-FR',{maximumFractionDigits:1});
}

// ══════════════════════════════════════════════════
// ANTI-DOUBLON GLOBAL — empêche le double-clic (ou re-clic réseau lent)
// d'enregistrer 2× la même action (vente, dépense, paiement, transfert…).
// Sur le 1er clic d'un bouton d'action : on le verrouille ~2,5 s (grisé) ;
// les clics suivants sur CE bouton sont ignorés. Si la liste se rafraîchit,
// le nouveau bouton est immédiatement réutilisable.
// ══════════════════════════════════════════════════
(function(){
  const MUT = /(save|enregistr|payer|paiement|encaisse|confirm|valid|supprim|delete|donner|échang|echang|transfert|soumettre|recept|rembours|ajouter|creer|créer|generer|générer)/i;
  const WIN = 2500; // ms
  document.addEventListener('click', function(e){
    const b = e.target.closest('button, .btn');
    if(!b) return;
    const sig = (b.getAttribute('onclick')||'') + ' ' + (b.textContent||'');
    if(!MUT.test(sig)) return;
    if(b.dataset._locked){                 // clic répété trop rapide → on bloque
      e.preventDefault(); e.stopImmediatePropagation(); return false;
    }
    b.dataset._locked = '1';               // 1er clic : on laisse passer + on verrouille
    const opq = b.style.opacity;
    b.style.opacity = '.55';
    setTimeout(function(){
      try{ if(b){ delete b.dataset._locked; b.style.opacity = opq; } }catch(_){}
    }, WIN);
  }, true); // phase capture : bloque avant l'onclick inline
})();

// ── RATTRAPAGE STOCK au RETOUR de connexion ──
// Dès que le réseau revient, on déduit le stock des ventes restées non déduites.
window.addEventListener('online', function(){
  if(typeof synchroniserStockVentes==='function'){ try{ synchroniserStockVentes(); }catch(e){} }
  if(typeof synchroniserCaisseDepenses==='function'){ try{ synchroniserCaisseDepenses(); }catch(e){} }
  if(typeof synchroniserCaissePaiementsMP==='function'){ try{ synchroniserCaissePaiementsMP(); }catch(e){} }
  if(typeof synchroniserCaisseVentes==='function'){ try{ synchroniserCaisseVentes(); }catch(e){} }
  if(typeof synchroniserStockLivraisons==='function'){ try{ synchroniserStockLivraisons(); }catch(e){} }
  if(typeof synchroniserStockProduction==='function'){ try{ synchroniserStockProduction(); }catch(e){} }
  if(typeof synchroniserStockAchats==='function'){ try{ synchroniserStockAchats(); }catch(e){} }
});

// ── Lecture complete d une table, page par page ──
// Supabase plafonne CHAQUE requete a 1000 lignes. Pour un CALCUL sur tout
// un historique (solde de caisse, niveau de stock), lire une seule page rend
// un resultat faux sans lever la moindre erreur — le pire des cas, parce que
// le chiffre a l ecran reste credible.
// `construire` doit rendre une NOUVELLE requete a chaque appel : une requete
// Supabase deja executee ne peut pas etre rejouee.
async function _fetchAllPages(construire, page=1000){
  let all=[], from=0;
  for(;;){
    const{data,error}=await construire().order('id',{ascending:true}).range(from, from+page-1);
    // Un solde calculé sur une lecture coupée est faux : on le dit.
    if(error){ if(typeof notify==='function') notify('Lecture incomplète, montants peut-être faux : '+error.message,'r'); break; }
    if(!data||!data.length) break;
    all=all.concat(data);
    if(data.length<page) break;
    from+=page;
  }
  return all;
}

// Tous les mouvements de caisse : le seul point d entree pour un calcul de solde.
function _fetchAllMvtsCaisse(affiner){
  return _fetchAllPages(()=>{
    let q=SB.from('gp_mouvements_caisse').select('*').eq('admin_id',GP_ADMIN_ID);
    return affiner ? affiner(q) : q;
  });
}
