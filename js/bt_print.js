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
function btPreparer(){
  if(_btCar && _btDevice && _btDevice.gatt.connected) return Promise.resolve(_btCar);
  if(_btConnexion) return _btConnexion;
  let p;
  if(_btDevice){
    p = _btBrancher(_btDevice);                    // déjà choisie : on rebranche
  } else {
    // requestDevice est appelé TOUT DE SUITE (geste de l'utilisateur).
    p = navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES })
          .then(_btBrancher);
  }
  _btConnexion = p.finally(() => { _btConnexion = null; });
  return _btConnexion;
}

// Envoi par paquets : gros si le téléphone accepte, sinon plus petits.
let _btTaillePaquet = 0;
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
function btRecuModele(vente, cfg){
  cfg = cfg || {};
  const F = n => (typeof fmt === 'function' ? fmt(n) : String(Math.round(Number(n) || 0)));
  const prov = cfg.nom_provenderie || 'PROVENDERIE SADARI';
  const lignes = vente.lignes || [];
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
    const sansKg = ['veto', 'service', 'prestation'].includes(l.type_produit);
    const q = Number(l.quantite || 0);
    ops.push({ k: 'texte', t: l.formule_nom || '—', taille: 26, gras: true });
    ops.push({ k: 'ligne', a: (Number.isInteger(q) ? q : q.toFixed(1)) + (sansKg ? '' : ' kg') + ' × ' + F(l.prix_unitaire || 0) + ' F',
               b: F(l.montant_ligne || 0) + ' F', taille: 24 });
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
  const qr = prov + '\nRecu ' + ref + '\nDate ' + (vente.date || '') + '\nTotal ' + F(total) + ' F\n' + (cfg.telephone || '');
  ops.push({ k: 'qr', data: qr });
  ops.push({ k: 'centre', t: new Date().toLocaleString('fr-FR'), taille: 20 });
  return { ops, total, paye, reste, statut, ref };
}

// ── Dessin + conversion en commandes TSC ────────────────────────────────
function _btChargerQR(data){
  return new Promise(res => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const fin = setTimeout(() => res(null), 3500);
    img.onload = () => { clearTimeout(fin); res(img); };
    img.onerror = () => { clearTimeout(fin); res(null); };
    img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=0&data=' + encodeURIComponent(data);
  });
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

async function btDessinerRecu(modele){
  const fmtP = BT_FORMATS[btLargeurPapier()];
  const W = fmtP.largeurMm * BT_PT_MM, LW = 576, k = W / LW, HMAX = 4000;
  const qrOp = modele.ops.find(o => o.k === 'qr');
  const qrImg = qrOp ? await _btChargerQR(qrOp.data) : null;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = HMAX;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, HMAX); g.fillStyle = '#000';
  g.scale(k, k);
  const POL = 'system-ui, Roboto, Arial, sans-serif';
  const police = (taille, gras) => { g.font = (gras ? '700 ' : '') + taille + 'px ' + POL; };
  let y = 0;
  modele.ops.forEach(o => {
    if(o.k === 'centre' || o.k === 'texte'){
      police(o.taille, o.gras);
      g.textAlign = o.k === 'centre' ? 'center' : 'left';
      _btCouper(g, o.t, LW - 8).forEach(l => { y += o.taille + 8; g.fillText(l, o.k === 'centre' ? LW / 2 : 4, y); });
    } else if(o.k === 'ligne'){
      police(o.taille, o.gras);
      const lb = g.measureText(o.b).width;
      const gauche = _btCouper(g, o.a, LW - lb - 24);
      gauche.forEach((l, i) => {
        y += o.taille + 10;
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
      y += 14; g.drawImage(qrImg, (LW - 200) / 2, y, 200, 200); y += 200;
      police(18); g.textAlign = 'center'; y += 24; g.fillText('Scannez pour conserver ce reçu', LW / 2, y);
    }
  });
  y += 40;                                         // marge avant la coupe
  const h = Math.min(HMAX, Math.ceil(y * k / 8) * 8);
  return { g, W, h };
}

function _btOctets(txt){
  const out = new Uint8Array(txt.length);
  for(let i = 0; i < txt.length; i++){ const c = txt.charCodeAt(i); out[i] = c < 256 ? c : 63; }
  return out;
}

// Image → commandes TSC. BITMAP mode 0 : bit 1 = blanc, bit 0 = noir.
function btCommandesImage(px, W, h, decalageMm){
  const lb = W / 8, data = new Uint8Array(lb * h);
  for(let yy = 0; yy < h; yy++) for(let xx = 0; xx < W; xx++){
    const i = (yy * W + xx) * 4;
    const noir = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) < 150;
    if(!noir) data[yy * lb + (xx >> 3)] |= (0x80 >> (xx & 7));
  }
  const hMm = Math.ceil(h / BT_PT_MM) + 2;
  const tete = _btOctets(['SIZE ' + BT_SIZE_MM + ' mm,' + hMm + ' mm', 'GAP 0 mm,0 mm', 'DIRECTION 1', 'REFERENCE 0,0', 'CLS',
    'BITMAP ' + (decalageMm * BT_PT_MM) + ',0,' + lb + ',' + h + ',0,'].join('\r\n'));
  const pied = _btOctets('\r\nPRINT 1,1\r\n');
  const out = new Uint8Array(tete.length + data.length + pied.length);
  out.set(tete, 0); out.set(data, tete.length); out.set(pied, tete.length + data.length);
  return out;
}

// ── Point d'entrée : imprimer un reçu. Renvoie true SEULEMENT si envoyé. ─
// `connexion` : la promesse de btPreparer() lancée au clic (sinon on la lance).
async function btImprimerRecu(vente, connexion){
  let car;
  try{
    car = await (connexion || btPreparer());
  }catch(e){
    btEchec('Connexion à l\'imprimante impossible : ' + btExpliquerErreur(e), vente);
    return false;
  }
  try{
    notify('🖨️ Impression en cours…', 'gold');
    const modele = btRecuModele(vente, (typeof GP_CONFIG !== 'undefined' && GP_CONFIG) || {});
    const { g, W, h } = await btDessinerRecu(modele);
    const px = g.getImageData(0, 0, W, h).data;
    const octets = btCommandesImage(px, W, h, BT_FORMATS[btLargeurPapier()].decalageMm);
    if(!_btDevice.gatt.connected) car = await _btBrancher(_btDevice);
    await btEnvoyer(car, octets);
    notify('✓ Reçu imprimé', '');
    return true;
  }catch(e){
    btEchec('Le reçu n\'est pas parti : ' + btExpliquerErreur(e), vente);
    return false;
  }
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
    <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
      <button class="btn btn-g" style="flex:1;justify-content:center" onclick="btEnregistrerReglage()">✓ Enregistrer</button>
      <button class="btn btn-out" style="flex:1;justify-content:center" onclick="btEnregistrerReglage(true)">🧾 Enregistrer + test</button>
    </div>
  </div>`;
  m.style.display = 'flex';
}

function btEnregistrerReglage(avecTest){
  const mode = (document.querySelector('input[name="bt-mode"]:checked') || {}).value;
  const larg = (document.querySelector('input[name="bt-larg"]:checked') || {}).value || '58';
  if(!mode){ notify('Choisis Bluetooth ou impression normale', 'r'); return; }
  btEcrire('prov_imp_mode', mode); btEcrire('prov_imp_largeur', larg);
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
