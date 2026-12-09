// ════════════════════════════════════════════════════════════════════════════
// PROVENDA — Impression des reçus en BLUETOOTH (DG 02/12/2026)
// La secrétaire imprime depuis son téléphone Android (Chrome) sur la JPrinter
// B410 (« GL-B410_BLE », langage TSC/TSPL). Validé sur papier par les tests
// bt-test.html n° 1 à 4 :
//   • la B410 CENTRE l'image déclarée par SIZE : on déclare 80 mm ;
//   • sur le rouleau actuel, seule la bande ~8 → 66 mm s'imprime (rouleau 58 mm) :
//     le reçu fait 54 mm de large, posé à 10 mm ;
//   • le reçu est DESSINÉ (canvas) puis envoyé en points noirs (BITMAP) :
//     accents, gras, montants alignés, QR.
// Réglage PAR APPAREIL (localStorage) : le PC garde l'impression normale.
// Les 3 boutons 🖨️ existants passent par ici quand le téléphone est en Bluetooth.
// ════════════════════════════════════════════════════════════════════════════

const BT_PT_MM = 8;                 // 203 dpi
const BT_SIZE_MM = 80;              // largeur déclarée (l'imprimante centre)
const BT_FORMATS = {
  '58': { largeurMm: 54, decalageMm: 10 },   // rouleau actuel (mesuré au test n° 4)
  '80': { largeurMm: 72, decalageMm: 4 },    // rouleau 80 mm (non essayé)
};
// Services BLE des imprimantes chinoises : Chrome n'ouvre QUE ceux déclarés.
const BT_SERVICES = [
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb',
];
const BT_CAR_B410 = 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f';

// ── Réglage de l'appareil ────────────────────────────────────────────────
function btLire(cle, defaut){ try{ const v = localStorage.getItem(cle); return v == null ? defaut : v; }catch(_){ return defaut; } }
function btEcrire(cle, v){ try{ localStorage.setItem(cle, v); }catch(_){} }
function btModeImpression(){ return btLire('prov_imp_mode', ''); }          // '' | 'bt' | 'normal'
function btLargeurPapier(){ return btLire('prov_imp_largeur', '58') === '80' ? '80' : '58'; }
// Décalage fin PAR APPAREIL (DG 08/12) : une 2e B410 du même modèle coupait le
// bord gauche du reçu. + = vers la droite, - = vers la gauche, en mm, ajouté au
// décalage du format ; le reçu reste toujours dans la largeur déclarée (SIZE).
const BT_DECALAGE_MIN = -10, BT_DECALAGE_MAX = 20;
function btBorner(v, a, b){ return Math.max(a, Math.min(b, v)); }
function btDecalageReglage(){
  const v = parseInt(btLire('prov_imp_decalage', '0'), 10);
  return Number.isFinite(v) ? btBorner(v, BT_DECALAGE_MIN, BT_DECALAGE_MAX) : 0;
}
function btDecalageMm(largeur, reglage){
  const f = BT_FORMATS[largeur || btLargeurPapier()];
  const r = reglage == null ? btDecalageReglage() : reglage;
  return btBorner(f.decalageMm + r, 0, BT_SIZE_MM - f.largeurMm);
}
function btDisponible(){ return !!(typeof navigator !== 'undefined' && navigator.bluetooth); }
function btActif(){ return btModeImpression() === 'bt' && btDisponible(); }

// ── Connexion ────────────────────────────────────────────────────────────
let _btDevice = null, _btCar = null, _btConnexion = null;

function btExpliquerErreur(e){
  const n = (e && e.name) || '', m = (e && e.message) || String(e || '');
  if(n === 'NotFoundError') return 'aucune imprimante choisie dans la liste. Vérifie qu\'elle est allumée, puis réessaie.';
  if(n === 'SecurityError') return 'Chrome demande d\'appuyer de nouveau sur le bouton pour choisir l\'imprimante.';
  if(n === 'NotAllowedError') return 'le Bluetooth n\'est pas autorisé pour PROVENDA dans Chrome.';
  if(/disconnect|déconnect|GATT|Connection/i.test(m)) return 'l\'imprimante ne répond plus (éteinte, trop loin, ou Bluetooth coupé).';
  return m || 'erreur inconnue.';
}

async function _btChoisirCar(gatt){
  const services = await gatt.getPrimaryServices();
  const cand = [];
  for(const s of services){
    let chars = [];
    try{ chars = await s.getCharacteristics(); }catch(_){ continue; }
    chars.forEach(c => { if(c.properties.write || c.properties.writeWithoutResponse) cand.push(c); });
  }
  return cand.find(c => c.uuid === BT_CAR_B410)
      || cand.find(c => c.properties.writeWithoutResponse)
      || cand[0] || null;
}

async function _btBrancher(device){
  const gatt = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const car = await _btChoisirCar(gatt);
  if(!car) throw new Error('cette imprimante n\'accepte pas l\'impression en Bluetooth.');
  _btDevice = device; _btCar = car;
  if(!device._provEcoute){
    device._provEcoute = true;
    device.addEventListener('gattserverdisconnected', () => { _btCar = null; });
  }
  btEcrire('prov_imp_nom', device.name || '');
  return car;
}

// À appeler AU CLIC, avant toute attente réseau : Chrome n'ouvre la liste des
// imprimantes que pendant le geste de l'utilisateur. Renvoie une promesse.
// Chronomètre du reçu (DG 09/12 : « le 1er vient vite, le 2e trop lent ») :
// départ AU CLIC (btPreparer est appelé au clic), pour mesurer chaque étape.
let _btChrono = null;
function btPreparer(){
  const t = Date.now();
  if(_btCar && _btDevice && _btDevice.gatt.connected){
    _btChrono = { clic: t, connecte: t, deja: true };
    return Promise.resolve(_btCar);
  }
  if(_btConnexion) return _btConnexion;
  const chrono = _btChrono = { clic: t, connecte: null, deja: false };
  let p;
  if(_btDevice){
    p = _btBrancher(_btDevice);                    // déjà choisie : on rebranche
  } else {
    // requestDevice est appelé TOUT DE SUITE (geste de l'utilisateur).
    p = navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES })
          .then(_btBrancher);
  }
  _btConnexion = p.then(c => { chrono.connecte = Date.now(); return c; }).finally(() => { _btConnexion = null; });
  return _btConnexion;
}

// Envoi par paquets : gros si le téléphone accepte, sinon plus petits.
let _btTaillePaquet = 0;
// ⚠️ 09/12 : l'essai « paquets jusqu'à 509 o + pause 4 ms » a fait que PLUS
// AUCUN reçu ne sortait (l'imprimante perd les octets envoyés trop vite).
// Retour EXACT aux réglages validés sur papier : 180 → 100 → 20 o, pause 12 ms.
// La vitesse se gagne en envoyant MOINS d'octets (mode ⚡ Rapide), pas plus vite.
async function btEnvoyer(car, octets){
  const sansRep = !!car.properties.writeWithoutResponse;
  const tailles = _btTaillePaquet ? [_btTaillePaquet] : [180, 100, 20];
  let t = 0, i = 0;
  while(i < octets.length){
    const taille = tailles[t];
    const morceau = octets.slice(i, i + taille);
    try{
      if(sansRep) await car.writeValueWithoutResponse(morceau);
      else await car.writeValueWithResponse(morceau);
    }catch(e){
      if(!_btTaillePaquet && t < tailles.length - 1){ t++; continue; }
      throw e;
    }
    if(!_btTaillePaquet) _btTaillePaquet = taille;
    i += taille;
    await new Promise(r => setTimeout(r, sansRep ? 12 : 0));
  }
}

// ── Contenu du reçu (pur : testable sans téléphone) ─────────────────────
// Reprend imprimerRecuThermique (print.js) : mêmes montants, même ordre.

// Produit véto (compté à l'unité, pas au kg) ? D'après le catalogue véto chargé.
function btEstVeto(nom){
  if(!nom || typeof GP_VETO_CATALOGUE === 'undefined' || !Array.isArray(GP_VETO_CATALOGUE)) return false;
  const k = String(nom).trim().toLowerCase();
  return GP_VETO_CATALOGUE.some(p => String(p.nom || '').trim().toLowerCase() === k);
}

// Contenu du QR de la carte de fidélité (même format que qr_clients.js :
// provenda:c:<admin>:<client>:<token>). null si client anonyme ou sans carte.
function btPayloadCarte(client){
  if(!client || !client.id || !client.qr_token) return null;
  if(typeof clientAnonyme === 'function' ? clientAnonyme(client.nom) : /^inconnu\b/i.test(String(client.nom || '').trim())) return null;
  // 08/12 : de préférence le LIEN de la carte (le client le scanne avec son téléphone ;
  // la caisse le lit aussi), sinon l'ancien format.
  if(typeof lienCarteClient === 'function'){ const l = lienCarteClient(client); if(l) return l; }
  if(typeof composerPayloadQR === 'function') return composerPayloadQR(client);
  return (typeof GP_ADMIN_ID !== 'undefined' && GP_ADMIN_ID) ? 'provenda:c:' + GP_ADMIN_ID + ':' + client.id + ':' + client.qr_token : null;
}

// Ventes à un seul article (ex. 60f8fbd2, 02/12) : l'article est DANS la vente
// (formule_nom, qte_vendue, prix_unitaire), sans ligne de détail. On le reprend.
function btLignesVente(vente){
  if(vente.lignes && vente.lignes.length) return vente.lignes;
  if(!vente.formule_nom) return [];
  const remise = Number(vente.remise_montant || 0);
  return [{ formule_nom: vente.formule_nom, quantite: Number(vente.qte_vendue || 0),
            prix_unitaire: Number(vente.prix_unitaire || 0),
            montant_ligne: Number(vente.montant_total || 0) + remise,
            type_produit: vente.type_produit || null }];
}

function btRecuModele(vente, cfg, client){
  cfg = cfg || {};
  const F = n => (typeof fmt === 'function' ? fmt(n) : String(Math.round(Number(n) || 0)));
  const prov = cfg.nom_provenderie || 'PROVENDERIE SADARI';
  const lignes = btLignesVente(vente);
  const remise = Number(vente.remise_montant || 0);
  const sousTotal = lignes.length ? lignes.reduce((s, l) => s + Number(l.montant_ligne || 0), 0)
                                  : (Number(vente.montant_total || 0) + remise);
  const total = Math.max(0, sousTotal - remise);
  const paye = Number(vente.montant_paye || 0);
  const remis = Number(vente.montant_remis || paye);
  const monnaie = Number(vente.monnaie_rendue || 0);
  const reste = Math.max(0, total - paye);
  const statut = reste <= 0 ? 'PAYÉ' : paye > 0 ? 'PARTIEL' : 'IMPAYÉ';
  const ref = vente.ref || (vente.id ? String(vente.id).slice(0, 8) : '—');
  const date = vente.date ? String(vente.date).split('-').reverse().join('/') : new Date().toLocaleDateString('fr-FR');

  const ops = [];
  ops.push({ k: 'centre', t: prov, taille: 40, gras: true });
  if(cfg.adresse) ops.push({ k: 'centre', t: cfg.adresse, taille: 22 });
  if(cfg.telephone) ops.push({ k: 'centre', t: 'Tél : ' + cfg.telephone, taille: 22 });
  ops.push({ k: 'trait' });
  ops.push({ k: 'centre', t: 'REÇU DE VENTE', taille: 28, gras: true });
  ops.push({ k: 'ligne', a: 'N°', b: ref, taille: 24 });
  ops.push({ k: 'ligne', a: 'Date', b: date, taille: 24 });
  ops.push({ k: 'ligne', a: 'Client', b: vente.client_nom || 'Comptant', taille: 24 });
  if(vente.point_vente) ops.push({ k: 'ligne', a: 'Point de vente', b: vente.point_vente, taille: 24 });
  ops.push({ k: 'trait' });
  lignes.forEach(l => {
    const sansKg = ['veto', 'service', 'prestation'].includes(l.type_produit) || btEstVeto(l.formule_nom);
    const q = Number(l.quantite || 0);
    // COMPACT (DG 02/12 : « imagine 30 articles ») : 1 seule ligne quand on
    // vend UNE unité ; 2 lignes seulement si la quantité doit se lire.
    if(q === 1 && sansKg){
      ops.push({ k: 'ligne', a: l.formule_nom || '—', b: F(l.montant_ligne || 0) + ' F', taille: 24 });
    } else {
      ops.push({ k: 'texte', t: l.formule_nom || '—', taille: 24, gras: true, serre: true });
      ops.push({ k: 'ligne', a: '   ' + (Number.isInteger(q) ? q : q.toFixed(1)) + (sansKg ? '' : ' kg') + ' × ' + F(l.prix_unitaire || 0) + ' F',
                 b: F(l.montant_ligne || 0) + ' F', taille: 22, serre: true });
    }
  });
  if(lignes.length) ops.push({ k: 'trait' });
  if(remise > 0){
    ops.push({ k: 'ligne', a: 'Sous-total', b: F(sousTotal) + ' F', taille: 24 });
    ops.push({ k: 'ligne', a: 'Remise' + (vente.remise_motif ? ' (' + vente.remise_motif + ')' : ''), b: '- ' + F(remise) + ' F', taille: 24 });
  }
  ops.push({ k: 'ligne', a: 'TOTAL', b: F(total) + ' F', taille: 36, gras: true });
  if(remis !== paye) ops.push({ k: 'ligne', a: 'Remis par le client', b: F(remis) + ' F', taille: 24 });
  ops.push({ k: 'ligne', a: 'Encaissé', b: F(paye) + ' F', taille: 24 });
  if(monnaie > 0) ops.push({ k: 'ligne', a: 'Monnaie rendue', b: F(monnaie) + ' F', taille: 26, gras: true });
  if(reste > 0) ops.push({ k: 'ligne', a: 'Reste dû', b: F(reste) + ' F', taille: 28, gras: true });
  ops.push({ k: 'trait' });
  ops.push({ k: 'statut', t: statut });
  ops.push({ k: 'centre', t: 'Merci pour votre confiance, à bientôt !', taille: 22 });
  // QR = la CARTE DE FIDÉLITÉ du client (même contenu que sa carte : la caisse
  // le scanne pour cumuler les points). Pas de client nommé → pas de QR.
  const qr = btPayloadCarte(client);
  if(qr) ops.push({ k: 'qr', data: qr });
  ops.push({ k: 'centre', t: new Date().toLocaleString('fr-FR'), taille: 20 });
  return { ops, total, paye, reste, statut, ref };
}

// ── Dessin + conversion en commandes TSC ────────────────────────────────
// QR fabriqué SUR LE TÉLÉPHONE (QRious, déjà chargé pour les cartes) : pas
// besoin de réseau. Noir pur pour le papier thermique.
// 08/12 : le 1er QR « lien » ne passait pas au téléphone. Causes : pas de marge
// blanche (zone de silence) et modules de taille INÉGALE (QR redimensionné ×0,75
// avec la toile du reçu). Désormais : QR réduit à 1 pixel = 1 module, puis posé
// à un nombre ENTIER de points d'impression par module (7 pt ≈ 0,9 mm), sans lissage.
const BT_QR_PT_MODULE = 7;
function _btChargerQR(data){
  try{
    if(typeof QRious === 'undefined') return Promise.resolve(null);
    const S = 1000, c = document.createElement('canvas');
    new QRious({ element: c, value: data, size: S, level: 'L', padding: 0, background: '#FFFFFF', foreground: '#000000' });
    const px = c.getContext('2d').getImageData(0, 0, S, S).data;
    const noir = (x, y) => px[(y * S + x) * 4] < 128;
    let o = 0; while(o < S && !noir(o, o)) o++;                  // coin du motif de repérage
    let run = 0; while(o + run < S && noir(o + run, o)) run++;   // largeur du motif = 7 modules
    const ms = run / 7, n = Math.round((S - 2 * o) / ms);
    if(!(ms >= 2) || n < 21 || n > 177) return Promise.resolve(null);
    const q = document.createElement('canvas'); q.width = n; q.height = n;
    const gq = q.getContext('2d'); gq.fillStyle = '#fff'; gq.fillRect(0, 0, n, n); gq.fillStyle = '#000';
    for(let my = 0; my < n; my++) for(let mx = 0; mx < n; mx++){
      if(noir(Math.floor(o + (mx + .5) * ms), Math.floor(o + (my + .5) * ms))) gq.fillRect(mx, my, 1, 1);
    }
    q.n = n;
    return Promise.resolve(q);
  }catch(_){ return Promise.resolve(null); }
}

// Coupe un texte trop long en plusieurs lignes (largeur en points logiques).
function _btCouper(g, txt, largeur){
  const mots = String(txt).split(/\s+/), out = [];
  let cur = '';
  mots.forEach(m => {
    const essai = cur ? cur + ' ' + m : m;
    if(g.measureText(essai).width <= largeur || !cur) cur = essai;
    else { out.push(cur); cur = m; }
  });
  if(cur) out.push(cur);
  return out;
}

// Le reçu est dessiné DEUX fois : la 1re (sur une toile minuscule) mesure sa
// hauteur, la 2e dessine sur une toile de la hauteur EXACTE. Plus de plafond :
// 30, 60 ou 100 articles passent sans que le bas (total, QR) soit coupé.
async function btDessinerRecu(modele){
  const fmtP = BT_FORMATS[btLargeurPapier()];
  const W = fmtP.largeurMm * BT_PT_MM, LW = 576, k = W / LW;
  const qrOp = modele.ops.find(o => o.k === 'qr');
  const qrImg = qrOp ? await _btChargerQR(qrOp.data) : null;
  const mesure = document.createElement('canvas'); mesure.width = W; mesure.height = 8;
  const gm = mesure.getContext('2d'); gm.scale(k, k);
  const yFin = _btMiseEnPage(gm, modele, qrImg, LW) + 40;          // + marge avant la coupe
  const h = Math.ceil(yFin * k / 8) * 8;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, h); g.fillStyle = '#000';
  g.scale(k, k);
  _btMiseEnPage(g, modele, qrImg, LW);
  return { g, W, h };
}

// Dessine le reçu sur `g` (coordonnées logiques, largeur LW). Renvoie le bas.
function _btMiseEnPage(g, modele, qrImg, LW){
  const POL = 'system-ui, Roboto, Arial, sans-serif';
  const police = (taille, gras) => { g.font = (gras ? '700 ' : '') + taille + 'px ' + POL; };
  g.fillStyle = '#000';
  let y = 0;
  modele.ops.forEach(o => {
    if(o.k === 'centre' || o.k === 'texte'){
      police(o.taille, o.gras);
      g.textAlign = o.k === 'centre' ? 'center' : 'left';
      _btCouper(g, o.t, LW - 8).forEach(l => { y += o.taille + (o.serre ? 6 : 8); g.fillText(l, o.k === 'centre' ? LW / 2 : 4, y); });
    } else if(o.k === 'ligne'){
      police(o.taille, o.gras);
      const lb = g.measureText(o.b).width;
      const gauche = _btCouper(g, o.a, LW - lb - 24);
      gauche.forEach((l, i) => {
        y += o.taille + (o.serre ? 6 : 10);
        g.textAlign = 'left'; g.fillText(l, 4, y);
        if(i === 0){ g.textAlign = 'right'; g.fillText(o.b, LW - 4, y); }
      });
    } else if(o.k === 'trait'){
      y += 14; g.fillRect(0, y, LW, 3); y += 6;
    } else if(o.k === 'statut'){
      police(34, true); g.textAlign = 'center';
      const lt = g.measureText(o.t).width + 40;
      y += 14; g.fillRect((LW - lt) / 2, y, lt, 50);
      g.fillStyle = '#fff'; g.fillText(o.t, LW / 2, y + 38); g.fillStyle = '#000';
      y += 58;
    } else if(o.k === 'qr' && qrImg){
      police(24, true); g.textAlign = 'center'; y += 34; g.fillText('Votre carte de fidélité', LW / 2, y);
      // Position et taille en POINTS D'IMPRESSION entiers (k = points / unité logique).
      const k = g.getTransform ? g.getTransform().a : 1;
      const cote = qrImg.n * BT_QR_PT_MODULE;                    // en points
      y += 36;
      const xPt = Math.floor((LW * k - cote) / 2), yPt = Math.round(y * k);
      g.imageSmoothingEnabled = false;
      g.drawImage(qrImg, xPt / k, yPt / k, cote / k, cote / k);
      g.imageSmoothingEnabled = true;
      y = yPt / k + cote / k + 14;
      police(20); y += 28; g.fillText('Scannez-le : vos points et vos bons', LW / 2, y);
      y += 26; g.fillText('Présentez-le à la caisse', LW / 2, y);
    }
  });
  return y;
}

function _btOctets(txt){
  const out = new Uint8Array(txt.length);
  for(let i = 0; i < txt.length; i++){ const c = txt.charCodeAt(i); out[i] = c < 256 ? c : 63; }
  return out;
}

// Image → commandes TSC. BITMAP mode 0 : bit 1 = blanc, bit 0 = noir.
// `trancheMm` (facultatif) : découpe en étiquettes successives de cette hauteur
// sur papier continu (GAP 0) → l'imprimante démarre dès la 1re tranche et la
// longueur n'a plus de limite. Sans : un seul bloc (validé au test n° 4).
const BT_TRANCHE_MM = 80;
// Par défaut : UN bloc (seul mode vérifié sur papier). Les tranches s'activent
// quand le test « 30 articles » aura montré qu'elles se recollent sans trou.
function btModeTranches(){ return btLire('prov_imp_tranches', '0') === '1'; }
// ── Rendu RAPIDE (DG 09/12) : l'imprimante écrit elle-même ───────────────
// Au lieu d'une image (~45 000 octets), on envoie le TEXTE avec ses polices
// internes (TSPL TEXT, CODEPAGE 1252 : accents validés au test n° 2) et le QR
// fabriqué par l'imprimante (QRCODE) : ~1 500 octets, quelques dixièmes de
// seconde même en paquets de 20 octets. Même contenu que l'image (btRecuModele).
// Polices TSC à chasse fixe : largeur du caractère en points (espace compris).
const BT_POLICES = { '2': { l: 12, h: 20 }, '3': { l: 16, h: 24 }, '4': { l: 24, h: 32 } };
function btModeRendu(){ return btLire('prov_imp_rendu', 'image') === 'texte' ? 'texte' : 'image'; }
// Unicode → octets CP1252 (les espaces fines des montants fr-FR deviennent des espaces).
const _BT_CP1252 = { 0x2014: 0x97, 0x2013: 0x96, 0x2019: 0x92, 0x2018: 0x91, 0x201C: 0x93, 0x201D: 0x94,
  0x2026: 0x85, 0x20AC: 0x80, 0x202F: 0x20, 0x00A0: 0x20, 0x2009: 0x20 };
function _btCp1252(txt){
  let out = '';
  for(const ch of String(txt)){
    const c = ch.codePointAt(0);
    out += String.fromCharCode(_BT_CP1252[c] != null ? _BT_CP1252[c] : (c < 256 ? c : 63));
  }
  return out.replace(/"/g, "'");                       // le guillemet fermerait la chaîne TSPL
}
function _btCouperCar(txt, n){
  const mots = String(txt).split(/\s+/), out = []; let cur = '';
  mots.forEach(m => {
    while(m.length > n){ if(cur){ out.push(cur); cur = ''; } out.push(m.slice(0, n)); m = m.slice(n); }
    const essai = cur ? cur + ' ' + m : m;
    if(essai.length <= n) cur = essai; else { out.push(cur); cur = m; }
  });
  if(cur || !out.length) out.push(cur);
  return out;
}
// taille du modèle (px logiques du rendu image) → police TSC
function _btPolice(taille){ return taille >= 34 ? '4' : taille >= 26 ? '3' : '2'; }
// DG 09/12 : QR du reçu rapide plus petit (7 → 5 points/module : 36 → 26 mm).
const BT_QR_RAPIDE_MODULE = 5;
// DG 09/12 : « les reçus avec beaucoup d'achats ne s'impriment pas » : UNE
// étiquette trop longue dépasse ce que l'imprimante accepte. Le reçu part en
// PAGES de 100 mm au plus, coupées ENTRE deux lignes (jamais dans une ligne,
// le QR ou le cadre PAYÉ), sur papier continu (GAP 0).
const BT_PAGE_MM = 100;
// Jusqu'à 130 mm : UNE étiquette, comme les reçus déjà sortis sur papier.
const BT_PAGE_UNIQUE_MM = 130;
const BT_MS_PAR_MM = 20;      // pause entre deux pages : 100 mm → 2 s

function btPagesTexte(modele, decalageMm, largeurMm){
  const X0 = decalageMm * BT_PT_MM, LP = largeurMm * BT_PT_MM;   // en points
  const blocs = [];          // { haut, bas, cmds: [[y, (yy) => 'commande']] }
  let bloc = null;
  const ouvrir = () => { bloc = { haut: Infinity, bas: 0, cmds: [] }; blocs.push(bloc); };
  const poser = (yy, h, f) => { bloc.haut = Math.min(bloc.haut, yy); bloc.bas = Math.max(bloc.bas, yy + h); bloc.cmds.push([yy, f]); };
  let y = 4;
  const texte = (x, yy, pol, t, gras) => {
    const s = _btCp1252(t), h = BT_POLICES[pol].h;
    poser(yy, h, v => 'TEXT ' + (X0 + x) + ',' + v + ',"' + pol + '",0,1,1,"' + s + '"');
    if(gras) poser(yy, h, v => 'TEXT ' + (X0 + x + 1) + ',' + v + ',"' + pol + '",0,1,1,"' + s + '"');
  };
  modele.ops.forEach(o => {
    ouvrir();
    if(o.k === 'centre' || o.k === 'texte'){
      const pol = _btPolice(o.taille), P = BT_POLICES[pol], n = Math.floor(LP / P.l);
      _btCouperCar(o.t, n).forEach((l, i) => {
        if(i) ouvrir();                                   // un nom long peut se couper entre ses lignes
        const x = o.k === 'centre' ? Math.max(0, Math.floor((LP - l.length * P.l) / 2)) : 0;
        texte(x, y, pol, l, o.gras); y += P.h + (o.serre ? 4 : 6);
      });
    } else if(o.k === 'ligne'){
      const pol = _btPolice(o.taille), P = BT_POLICES[pol], n = Math.floor(LP / P.l);
      const b = String(o.b), place = Math.max(4, n - b.length - 1);
      _btCouperCar(o.a, place).forEach((l, i) => {
        if(i) ouvrir();
        texte(0, y, pol, l, o.gras);
        if(i === 0) texte(LP - b.length * P.l, y, pol, b, o.gras);
        y += P.h + (o.serre ? 4 : 6);
      });
    } else if(o.k === 'trait'){
      y += 6; const yb = y; poser(yb, 2, v => 'BAR ' + X0 + ',' + v + ',' + LP + ',2'); y += 10;
    } else if(o.k === 'statut'){
      const P = BT_POLICES['4'], lt = o.t.length * P.l + 32, bx = Math.floor((LP - lt) / 2);
      y += 6;
      texte(bx + 16, y + 6, '4', o.t, true);
      const yr = y;                                                      // texte blanc sur fond noir
      poser(yr, P.h + 12, v => 'REVERSE ' + (X0 + bx) + ',' + v + ',' + lt + ',' + (P.h + 12));
      y += P.h + 20;
    } else if(o.k === 'qr'){
      const P = BT_POLICES['3'];
      y += 10; texte(Math.floor((LP - 23 * P.l) / 2), y, '3', 'Votre carte de fidélité', true); y += P.h + 14;
      const n = 41, cote = n * BT_QR_RAPIDE_MODULE;                   // lien court → version 6 (41 modules)
      const xq = X0 + Math.floor((LP - cote) / 2), d = _btCp1252(o.data), yq = y;
      poser(yq, cote, v => 'QRCODE ' + xq + ',' + v + ',L,' + BT_QR_RAPIDE_MODULE + ',A,0,"' + d + '"');
      y += cote + 14;
      const P2 = BT_POLICES['2'];
      ['Scannez-le : vos points et vos bons', 'Présentez-le à la caisse'].forEach(l => {
        texte(Math.max(0, Math.floor((LP - l.length * P2.l) / 2)), y, '2', l); y += P2.h + 4;
      });
    }
  });
  // Mise en pages : on remplit une page tant que le bloc suivant y tient en entier.
  const pleins = blocs.filter(b => b.cmds.length), pages = [];
  const total = Math.max(0, ...pleins.map(b => b.bas)) + 40;
  const MAX = total <= BT_PAGE_UNIQUE_MM * BT_PT_MM ? Infinity : BT_PAGE_MM * BT_PT_MM;
  let page = null;
  pleins.forEach(b => {
    if(!page || b.bas - page.debut > MAX){
      page = { debut: page ? Math.max(0, b.haut - 4) : 0, blocs: [] };
      pages.push(page);
    }
    page.blocs.push(b);
  });
  return pages.map((p, i) => {
    const fin = i === pages.length - 1;
    const bas = Math.max(...p.blocs.map(b => b.bas)) - p.debut;
    const hMm = fin ? Math.ceil((bas + 40) / BT_PT_MM) + 2 : Math.ceil((bas + 4) / BT_PT_MM);
    const cmds = [];
    p.blocs.forEach(b => b.cmds.forEach(([yy, f]) => cmds.push(f(yy - p.debut))));
    const tete = ['SIZE ' + BT_SIZE_MM + ' mm,' + hMm + ' mm', 'GAP 0 mm,0 mm', 'DIRECTION 1', 'REFERENCE 0,0', 'CODEPAGE 1252', 'CLS'];
    return { octets: _btOctets(tete.concat(cmds, ['PRINT 1,1', '']).join('\r\n')), hMm };
  });
}
// Tout le reçu rapide d'un bloc d'octets (tests, mesure).
function btCommandesTexte(modele, decalageMm, largeurMm){
  const pages = btPagesTexte(modele, decalageMm, largeurMm);
  const out = new Uint8Array(pages.reduce((s, p) => s + p.octets.length, 0));
  let i = 0; pages.forEach(p => { out.set(p.octets, i); i += p.octets.length; });
  return out;
}

// Bandes de lignes contenant de l'encre (octet ≠ 0xFF), fusionnées tant
// qu'elles se suivent ; chaque bande est recadrée à ses octets utiles.
function _btBandesEncrees(data, lb, y0, hb){
  const bandes = []; let cur = null;
  for(let y = y0; y < y0 + hb; y++){
    let a = -1, z = -1;
    for(let o = 0; o < lb; o++) if(data[y * lb + o] !== 0xFF){ if(a < 0) a = o; z = o; }
    if(a < 0){ cur = null; continue; }
    if(cur && cur.y + cur.n === y){ cur.n++; cur.o0 = Math.min(cur.o0, a); cur.o1 = Math.max(cur.o1, z + 1); }
    else { cur = { y, n: 1, o0: a, o1: z + 1 }; bandes.push(cur); }
  }
  return bandes;
}
function btCommandesImage(px, W, h, decalageMm, trancheMm){
  const lb = W / 8, data = new Uint8Array(lb * h);
  for(let yy = 0; yy < h; yy++) for(let xx = 0; xx < W; xx++){
    const i = (yy * W + xx) * 4;
    const noir = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) < 150;
    if(!noir) data[yy * lb + (xx >> 3)] |= (0x80 >> (xx & 7));
  }
  const pas = trancheMm ? trancheMm * BT_PT_MM : h;      // hauteur d'une tranche, en points (multiple de 8)
  const morceaux = [];
  const x0 = decalageMm * BT_PT_MM;
  for(let y0 = 0; y0 < h; y0 += pas){
    const hb = Math.min(pas, h - y0);                     // h est un multiple de 8 → hb aussi
    const hMm = trancheMm ? hb / BT_PT_MM : Math.ceil(hb / BT_PT_MM) + 2;
    // ⚠️ 09/12 : retour au BITMAP UNIQUE validé sur papier. L'envoi « bandes
    // encrées seulement » (_btBandesEncrees, gardée pour un essai contrôlé)
    // est parti en même temps que la panne : on ne le remet qu'après un test seul.
    morceaux.push(_btOctets(['SIZE ' + BT_SIZE_MM + ' mm,' + hMm + ' mm', 'GAP 0 mm,0 mm', 'DIRECTION 1', 'REFERENCE 0,0', 'CLS',
      'BITMAP ' + x0 + ',0,' + lb + ',' + hb + ',0,'].join('\r\n')));
    morceaux.push(data.subarray(y0 * lb, (y0 + hb) * lb));
    morceaux.push(_btOctets('\r\nPRINT 1,1\r\n'));
  }
  let n = 0; morceaux.forEach(m => n += m.length);
  const out = new Uint8Array(n); let o = 0;
  morceaux.forEach(m => { out.set(m, o); o += m.length; });
  return out;
}

// ── Point d'entrée : imprimer un reçu. Renvoie true SEULEMENT si envoyé. ─
// `connexion` : la promesse de btPreparer() lancée au clic (sinon on la lance).
async function btImprimerRecu(vente, connexion, opts){
  opts = opts || {};
  const tEntree = Date.now();
  let car;
  try{
    car = await (connexion || btPreparer());
  }catch(e){
    btEchec('Connexion à l\'imprimante impossible : ' + btExpliquerErreur(e), vente);
    return false;
  }
  const tCx = Date.now();
  // Chrono du clic en cours seulement (un vieux chrono ne doit pas fausser la mesure).
  const ch = _btChrono && _btChrono.clic <= tEntree && tEntree - _btChrono.clic < 120000 ? _btChrono : { clic: tEntree, connecte: tCx, deja: false };
  try{
    notify('🖨️ Impression en cours…', 'gold');
    // Le client de la vente : sa carte de fidélité va sur le reçu (token créé
    // s'il n'en a pas encore, comme quand on génère sa carte).
    let client = null;
    if(vente.client_id && typeof GP_CLIENTS !== 'undefined' && Array.isArray(GP_CLIENTS)){
      client = GP_CLIENTS.find(c => c.id === vente.client_id) || null;
      const anonyme = typeof clientAnonyme === 'function' ? clientAnonyme(client && client.nom) : false;
      if(client && !client.qr_token && !anonyme && typeof assurerQRToken === 'function'){
        try{ await assurerQRToken(client); }catch(_){}
      }
    }
    const tClient = Date.now();
    const modele = btRecuModele(vente, (typeof GP_CONFIG !== 'undefined' && GP_CONFIG) || {}, client);
    const rendu = opts.rendu || btModeRendu();
    let octets, pages = null;
    if(rendu === 'texte'){
      pages = btPagesTexte(modele, btDecalageMm(), BT_FORMATS[btLargeurPapier()].largeurMm);
      octets = { length: pages.reduce((s, p) => s + p.octets.length, 0) };
    } else {
      const { g, W, h } = await btDessinerRecu(modele);
      const px = g.getImageData(0, 0, W, h).data;
      const tranches = opts.tranches != null ? opts.tranches : btModeTranches();
      octets = btCommandesImage(px, W, h, btDecalageMm(), tranches ? BT_TRANCHE_MM : 0);
      if(opts.mesure) opts.mesure.hauteurMm = h / BT_PT_MM;
    }
    if(opts.mesure) opts.mesure.octets = octets.length;
    const tPrep = Date.now();
    const rebranche = !_btDevice.gatt.connected;
    if(rebranche) car = await _btBrancher(_btDevice);
    const tRe = Date.now();
    if(pages){
      // Page par page : on laisse l'imprimante finir une page (≈ 50 mm/s,
      // prudent) avant d'envoyer la suivante, pour ne pas saturer sa mémoire.
      for(let i = 0; i < pages.length; i++){
        await btEnvoyer(car, pages[i].octets);
        if(i < pages.length - 1) await new Promise(r => setTimeout(r, pages[i].hMm * BT_MS_PAR_MM));
      }
    } else await btEnvoyer(car, octets);
    const tFin = Date.now();
    // Le temps de CHAQUE étape est affiché et gardé (réglage « 🖨️ Imprimante »).
    const msg = btTexteChrono({ clic: ch.clic, connecte: ch.connecte, deja: ch.deja, entree: tEntree, cx: tCx,
      client: tClient, prep: tPrep, re: tRe, fin: tFin, rebranche, rendu, octets: octets.length, paquet: _btTaillePaquet, pages: pages ? pages.length : 1 });
    btEcrire('prov_imp_dernier', new Date().toLocaleTimeString('fr-FR') + ' — ' + msg);
    notify(msg, '');
    return true;
  }catch(e){
    btEchec('Le reçu n\'est pas parti : ' + btExpliquerErreur(e), vente);
    return false;
  }
}

// « ✓ Reçu imprimé en 9,8 s — vente 1,2 · connexion 6,1 · … » (pur : testable).
//  vente      = du clic jusqu'à l'appel (lecture de la vente en base, en parallèle de la connexion)
//  connexion  = attente RESTANTE de l'imprimante après ça (0 si elle était déjà branchée)
//  carte      = jeton de carte de fidélité créé si le client n'en avait pas
//  préparation = dessin + commandes ; reconnexion = si la liaison est tombée entre-temps
function btTexteChrono(c){
  const s = ms => (Math.max(0, ms) / 1000).toFixed(1).replace('.', ',');
  const etapes = [
    'vente ' + s(c.entree - c.clic),
    'connexion ' + s(c.cx - c.entree) + (c.deja ? ' (déjà branchée)' : ' (branchement ' + s((c.connecte || c.cx) - c.clic) + ')'),
  ];
  if(c.client - c.cx >= 100) etapes.push('carte ' + s(c.client - c.cx));
  etapes.push('préparation ' + s(c.prep - c.client));
  if(c.rebranche) etapes.push('reconnexion ' + s(c.re - c.prep));
  etapes.push('envoi ' + s(c.fin - c.re));
  return '✓ Reçu imprimé en ' + s(c.fin - c.clic) + ' s — ' + etapes.join(' · ') + ' s · '
    + (c.rendu === 'texte' ? 'rapide' : 'image') + (c.pages > 1 ? ' en ' + c.pages + ' pages' : '') + ' ' + Math.max(1, Math.round(c.octets / 1000)) + ' Ko, paquets de ' + c.paquet;
}

// Échec : on le DIT, avec « Réessayer » et l'accès au réglage.
function btEchec(message, vente){
  let m = document.getElementById('modal-bt-echec');
  if(!m){
    m = document.createElement('div'); m.id = 'modal-bt-echec';
    m.style.cssText = 'display:none;position:fixed;inset:0;z-index:1003;background:rgba(0,0,0,.7);align-items:center;justify-content:center;padding:16px';
    m.onclick = e => { if(e.target === m) m.style.display = 'none'; };
    document.body.appendChild(m);
  }
  window._btVenteEchec = vente;
  m.innerHTML = `<div style="background:var(--card2,#fff);border:1px solid var(--border,#ddd);border-radius:14px;padding:18px;max-width:420px;width:100%">
    <div style="font-weight:700;font-size:15px;margin-bottom:8px">🖨️ Reçu non imprimé</div>
    <div style="font-size:13px;line-height:1.5;margin-bottom:14px">${_btEsc(message)}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-g" style="flex:1;justify-content:center" onclick="btReessayer()">🔁 Réessayer</button>
      <button class="btn btn-out" style="flex:1;justify-content:center" onclick="document.getElementById('modal-bt-echec').style.display='none';btOuvrirReglage()">⚙️ Imprimante</button>
    </div>
    <button onclick="document.getElementById('modal-bt-echec').style.display='none'" style="margin-top:10px;width:100%;background:none;border:none;color:var(--textm,#666);font-size:13px;cursor:pointer">Fermer</button>
  </div>`;
  m.style.display = 'flex';
}
function _btEsc(s){ return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function btReessayer(){
  document.getElementById('modal-bt-echec').style.display = 'none';
  const v = window._btVenteEchec;
  if(!v) return;
  const ok = await btImprimerRecu(v, btPreparer());
  if(ok && v.id && typeof SB !== 'undefined'){
    try{ await SB.from('gp_ventes').update({ recu_imprime: true, recu_imprime_at: new Date().toISOString() }).eq('id', v.id); }catch(_){}
  }
}

// ── Réglage « Imprimante de ce téléphone » ───────────────────────────────
function btOuvrirReglage(){
  let m = document.getElementById('modal-bt-reglage');
  if(!m){
    m = document.createElement('div'); m.id = 'modal-bt-reglage';
    m.style.cssText = 'display:none;position:fixed;inset:0;z-index:1002;background:rgba(0,0,0,.7);align-items:center;justify-content:center;padding:16px';
    m.onclick = e => { if(e.target === m) m.style.display = 'none'; };
    document.body.appendChild(m);
  }
  const mode = btModeImpression() || (btDisponible() ? '' : 'normal');
  const larg = btLargeurPapier();
  const nom = btLire('prov_imp_nom', '');
  const choix = (val, titre, sous, dispo) => `<label style="display:flex;gap:10px;align-items:flex-start;border:1px solid var(--border,#ddd);border-radius:10px;padding:10px;margin-bottom:8px;cursor:pointer;${dispo ? '' : 'opacity:.5'}">
      <input type="radio" name="bt-mode" value="${val}" ${mode === val ? 'checked' : ''} ${dispo ? '' : 'disabled'} style="width:auto;margin-top:3px">
      <div style="font-size:13px;line-height:1.4"><b>${titre}</b><br><span style="color:var(--textm,#666);font-size:12px">${sous}</span></div></label>`;
  m.innerHTML = `<div style="background:var(--card2,#fff);border:1px solid var(--border,#ddd);border-radius:14px;padding:18px;max-width:440px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b>🖨️ Imprimante de cet appareil</b>
      <button onclick="document.getElementById('modal-bt-reglage').style.display='none'" style="background:none;border:none;color:var(--textm,#666);font-size:20px;cursor:pointer">✕</button></div>
    <div style="font-size:12px;color:var(--textm,#666);margin-bottom:12px">Ce réglage ne vaut que pour <b>cet appareil</b>. Les autres gardent le leur.</div>
    ${choix('bt', 'Bluetooth (imprimante B410)', btDisponible() ? 'Le reçu part directement du téléphone.' + (nom ? ' Dernière imprimante : ' + _btEsc(nom) + '.' : '') : 'Impossible ici : ouvre PROVENDA dans Chrome sur Android.', btDisponible())}
    ${choix('normal', 'Impression normale', 'La fenêtre d\'impression du navigateur (ordinateur).', true)}
    <div style="font-weight:600;font-size:13px;margin:12px 0 6px">Largeur du rouleau</div>
    <div style="display:flex;gap:8px">
      <label style="flex:1;border:1px solid var(--border,#ddd);border-radius:10px;padding:8px;font-size:13px;cursor:pointer"><input type="radio" name="bt-larg" value="58" ${larg === '58' ? 'checked' : ''} style="width:auto"> 58 mm</label>
      <label style="flex:1;border:1px solid var(--border,#ddd);border-radius:10px;padding:8px;font-size:13px;cursor:pointer"><input type="radio" name="bt-larg" value="80" ${larg === '80' ? 'checked' : ''} style="width:auto"> 80 mm</label>
    </div>
    <div style="font-weight:600;font-size:13px;margin:14px 0 6px">Type de reçu (Bluetooth)</div>
    <div style="display:flex;gap:8px">
      <label style="flex:1;border:1px solid var(--border,#ddd);border-radius:10px;padding:8px;font-size:12px;cursor:pointer;line-height:1.35"><input type="radio" name="bt-rendu" value="texte" ${btModeRendu() === 'texte' ? 'checked' : ''} style="width:auto"> <b>⚡ Rapide</b><br><span style="color:var(--textm,#666)">écrit par l'imprimante, 1 à 2 s</span></label>
      <label style="flex:1;border:1px solid var(--border,#ddd);border-radius:10px;padding:8px;font-size:12px;cursor:pointer;line-height:1.35"><input type="radio" name="bt-rendu" value="image" ${btModeRendu() === 'image' ? 'checked' : ''} style="width:auto"> <b>🖼️ Image</b><br><span style="color:var(--textm,#666)">plus joli, plus lent</span></label>
    </div>
    <div style="font-weight:600;font-size:13px;margin:14px 0 4px">Position du reçu sur le papier</div>
    <div style="font-size:12px;color:var(--textm,#666);margin-bottom:8px">Bord gauche coupé ? Pousse vers la droite. Bord droit coupé ? Vers la gauche. Puis « Enregistrer + test ».</div>
    <div style="display:flex;gap:8px;align-items:center">
      <button type="button" class="btn btn-out" style="flex:1;justify-content:center" onclick="btAjusterDecalage(-1)">← 1 mm</button>
      <div id="bt-decalage-val" data-val="${btDecalageReglage()}" style="flex:1.3;text-align:center;font-size:13px;font-weight:600">${_btTexteDecalage(btDecalageReglage())}</div>
      <button type="button" class="btn btn-out" style="flex:1;justify-content:center" onclick="btAjusterDecalage(1)">1 mm →</button>
    </div>
    <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
      <button class="btn btn-g" style="flex:1;justify-content:center" onclick="btEnregistrerReglage()">✓ Enregistrer</button>
      <button class="btn btn-out" style="flex:1;justify-content:center" onclick="btEnregistrerReglage(true)">🧾 Enregistrer + test</button>
    </div>
    ${(() => { let d = ''; try{ d = localStorage.getItem('prov_imp_dernier') || ''; }catch(_){}
      return d ? `<div style="margin-top:12px;font-size:11.5px;color:var(--textm,#666);line-height:1.4"><b>Dernier reçu :</b> ${d.replace(/[<>&]/g, '')}</div>` : ''; })()}
  </div>`;
  m.style.display = 'flex';
}

function _btTexteDecalage(v){
  return v === 0 ? 'Position d\'origine' : (v > 0 ? v + ' mm vers la droite' : (-v) + ' mm vers la gauche');
}
// Boutons ← / → : ne fait que préparer la valeur, enregistrée avec le reste.
// Au bout de la plage, on le DIT (sinon l'appui semble ne rien faire).
function btAjusterDecalage(pas){
  const dv = document.getElementById('bt-decalage-val'); if(!dv) return;
  const avant = parseInt(dv.dataset.val, 10) || 0;
  const v = btBorner(avant + pas, BT_DECALAGE_MIN, BT_DECALAGE_MAX);
  const larg = (document.querySelector('input[name="bt-larg"]:checked') || {}).value || btLargeurPapier();
  if(v === avant || btDecalageMm(larg, v) === btDecalageMm(larg, avant)){ notify('Le reçu ne peut pas aller plus loin de ce côté', 'r'); return; }
  dv.dataset.val = String(v); dv.textContent = _btTexteDecalage(v);
}

function btEnregistrerReglage(avecTest){
  const mode = (document.querySelector('input[name="bt-mode"]:checked') || {}).value;
  const larg = (document.querySelector('input[name="bt-larg"]:checked') || {}).value || '58';
  if(!mode){ notify('Choisis Bluetooth ou impression normale', 'r'); return; }
  btEcrire('prov_imp_mode', mode); btEcrire('prov_imp_largeur', larg);
  const rd = (document.querySelector('input[name="bt-rendu"]:checked') || {}).value;
  if(rd === 'texte' || rd === 'image') btEcrire('prov_imp_rendu', rd);
  const dv = document.getElementById('bt-decalage-val');
  if(dv) btEcrire('prov_imp_decalage', String(btBorner(parseInt(dv.dataset.val, 10) || 0, BT_DECALAGE_MIN, BT_DECALAGE_MAX)));
  document.getElementById('modal-bt-reglage').style.display = 'none';
  notify(mode === 'bt' ? '✓ Cet appareil imprime en Bluetooth' : '✓ Cet appareil utilise l\'impression normale', '');
  if(avecTest){
    const exemple = { ref: 'TEST', date: new Date().toISOString().slice(0, 10), client_nom: 'Essai imprimante',
      montant_paye: 3500, lignes: [{ formule_nom: 'Essai — à jeter', quantite: 1, prix_unitaire: 3500, montant_ligne: 3500, type_produit: 'veto' }] };
    if(mode === 'bt') btImprimerRecu(exemple, btPreparer());
    else if(typeof imprimerRecuThermique === 'function') imprimerRecuThermique(exemple);
  }
}

// Premier appui sur 🖨️ d'un téléphone jamais réglé : on demande UNE fois.
// Renvoie true si le choix est fait (on peut imprimer), false si on a ouvert le réglage.
function btReglageFait(){
  if(btModeImpression()) return true;
  if(!btDisponible()) return true;        // ordinateur / navigateur sans Bluetooth : rien à demander
  const mobile = /Android/i.test(navigator.userAgent || '');
  if(!mobile) return true;
  btOuvrirReglage();
  return false;
}
