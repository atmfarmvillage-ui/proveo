// ══════════════════════════════════════════════════
// PROVENDA — CARTES CLIENT QR
// Génération QR (logo SADARI + couleurs) + envoi WhatsApp + scan caméra
// ══════════════════════════════════════════════════

// ── GÉNÉRATION DU TOKEN ──────────────────────────
// S'assure qu'un client a un qr_token. Génère et persiste si absent.
async function assurerQRToken(client){
  if(client?.qr_token) return client.qr_token;
  const token = (crypto.randomUUID ? crypto.randomUUID() : (Date.now()+'-'+Math.random().toString(36).slice(2)));
  const{error}=await SB.from('gp_clients').update({qr_token:token})
    .eq('id', client.id).eq('admin_id', GP_ADMIN_ID);
  if(error){ console.warn('qr_token update:', error); }
  client.qr_token = token;
  // Mettre à jour le cache local
  const i = GP_CLIENTS.findIndex(c=>c.id===client.id);
  if(i>=0) GP_CLIENTS[i].qr_token = token;
  return token;
}

// ── GÉNÉRATION DE L'IMAGE QR ─────────────────────
// Utilise QRious (lib browser fiable, produit des QR scannables partout)
// + overlay manuel du logo SADARI au centre via canvas.
async function genererImageQR(payload){
  if(typeof QRious === 'undefined'){
    throw new Error('Lib QRious non chargée');
  }
  const size = 480;
  // QRious génère directement dans un canvas que nous fournissons
  const canvas = document.createElement('canvas');
  new QRious({
    element: canvas,
    value: payload,
    size: size,
    level: 'H',           // 30% de redondance pour résister au logo
    padding: 12,
    background: '#FFFFFF',
    foreground: '#16A34A' // vert PROVENDA
  });
  // Overlay logo SADARI au centre
  await dessinerLogoCentre(canvas);
  return new Promise((resolve, reject)=>{
    canvas.toBlob(b=>{
      if(!b) return reject(new Error('Conversion PNG échouée'));
      resolve(b);
    }, 'image/png');
  });
}

// Dessine le logo au centre du canvas QR (zone blanche + logo)
async function dessinerLogoCentre(canvas){
  return new Promise((resolve)=>{
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const logoSize = Math.round(size * 0.18); // 18% — sûr pour niveau H
    const x = (size - logoSize) / 2;
    const y = (size - logoSize) / 2;
    // Zone blanche pour le logo (avec marge)
    const margin = 6;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x - margin, y - margin, logoSize + margin*2, logoSize + margin*2);
    // Charger et dessiner le logo
    const img = new Image();
    img.onload = ()=>{
      ctx.drawImage(img, x, y, logoSize, logoSize);
      resolve();
    };
    img.onerror = ()=>{ resolve(); /* QR sans logo si erreur — pas grave */ };
    img.src = '/icons/logo.png';
  });
}

// Helper : compose le payload QR
function composerPayloadQR(client){
  return `provenda:c:${GP_ADMIN_ID}:${client.id}:${client.qr_token}`;
}

// ── QR = LIEN DE LA CARTE (DG 08/12) ─────────────────────────────────────
// Le QR du reçu ouvre la carte du client quand IL le scanne avec son téléphone,
// et la caisse le lit aussi (lireQRCarte). null si un identifiant n'est pas un
// UUID (vieux jetons « date-xxx ») : on garde alors l'ancien format.
const CARTE_ORIGIN_FIDELITE = 'https://fidelite.avifarmer.net';
const _RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function lienCarteClient(client){
  if(!client || !client.id || !client.qr_token || typeof GP_ADMIN_ID === 'undefined' || !GP_ADMIN_ID) return null;
  if(![client.id, client.qr_token, GP_ADMIN_ID].every(x => _RE_UUID.test(String(x)))) return null;
  // Nom et n° de membre NON inclus : la carte les relit en base (get_carte_data).
  // Lien plus court = QR moins dense = lisible sur papier thermique (08/12 : le
  // QR avec le nom ne passait pas au téléphone).
  return CARTE_ORIGIN_FIDELITE + '/carte#' + encoderLienCarte({
    c: client.id, t: client.qr_token, a: GP_ADMIN_ID, n: '', m: '', pa: null, pn: '', og: '3'
  });
}
function _uuidDepuisOctets(b){
  const h = Array.from(b).map(x => x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
// Lit un QR de carte, ancien format (provenda:c:…) OU lien de carte.
// → { adminId, clientId, token } ou null si ce n'est pas une carte.
function lireQRCarte(texte){
  const s = String(texte || '').trim();
  const m = s.match(/^provenda:c:([^:]+):([^:]+):(.+)$/);
  if(m) return { adminId: m[1], clientId: m[2], token: m[3] };
  const l = s.match(/^https?:\/\/fidelite\.avifarmer\.net\/carte(?:\.html)?\/?#([A-Za-z0-9_-]+)$/);
  if(!l) return null;
  try{
    const std = l[1].replace(/-/g,'+').replace(/_/g,'/');
    const bin = atob(std + '='.repeat((4 - std.length % 4) % 4));
    if(bin.length < 50 || bin.charCodeAt(0) !== 0x01) return null;
    const b = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return { clientId: _uuidDepuisOctets(b.slice(2,18)), token: _uuidDepuisOctets(b.slice(18,34)), adminId: _uuidDepuisOctets(b.slice(34,50)) };
  }catch(_){ return null; }
}

// ── HELPERS CANVAS (carte de fidélité) ───────────
function _rrPath(ctx,x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
function _rrFill(ctx,x,y,w,h,r){ _rrPath(ctx,x,y,w,h,r); ctx.fill(); }
function _fitText(ctx,text,maxW){ if(ctx.measureText(text).width<=maxW) return text; let t=text; while(t.length>3 && ctx.measureText(t+'…').width>maxW) t=t.slice(0,-1); return t+'…'; }
function _canvasToBlob(cv){ return new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('toBlob échoué')),'image/png')); }
function _chargerLogoImg(){
  return new Promise((resolve)=>{
    const img=new Image();
    img.onload=()=>resolve(img);
    img.onerror=()=>resolve(null);
    img.src='/icons/logo.png'; // same-origin → pas de taint canvas
  });
}

// ── CARTE FIDÉLITÉ — RECTO (branding + nom client) ──
async function genererCarteRecto(client){
  const W=640,H=400;
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const ctx=cv.getContext('2d');
  // Fond dégradé vert PROVENDA
  const g=ctx.createLinearGradient(0,0,W,H);
  g.addColorStop(0,'#16A34A'); g.addColorStop(1,'#0C5424');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
  // Liseré or en haut
  ctx.fillStyle='#E8C547'; ctx.fillRect(0,0,W,5);

  const nomProv=(GP_CONFIG?.nom_provenderie)||'SADARI';
  const tel=(GP_CONFIG?.telephone)||'';

  // Logo + nom provenderie
  const logo=await _chargerLogoImg();
  if(logo){ ctx.save(); _rrPath(ctx,32,30,56,56,12); ctx.clip(); ctx.drawImage(logo,32,30,56,56); ctx.restore(); }
  ctx.textBaseline='middle'; ctx.textAlign='left';
  ctx.fillStyle='#FFFFFF'; ctx.font='bold 26px Outfit, Arial, sans-serif';
  ctx.fillText(nomProv.toUpperCase(),100,50);
  ctx.fillStyle='rgba(255,255,255,.8)'; ctx.font='13px Outfit, Arial, sans-serif';
  ctx.fillText('Gestion Provenderie',100,72);

  // Titre
  ctx.textAlign='center'; ctx.fillStyle='#FFE082'; ctx.font='bold 23px Outfit, Arial, sans-serif';
  ctx.fillText('★  CARTE DE FIDÉLITÉ  ★',W/2,140);

  // Bloc nom client
  ctx.fillStyle='rgba(255,255,255,.12)'; _rrFill(ctx,40,170,W-80,76,14);
  ctx.textAlign='left'; ctx.fillStyle='#FFFFFF'; ctx.font='bold 30px Outfit, Arial, sans-serif';
  ctx.fillText(_fitText(ctx,(client.nom||'Client').toUpperCase(),W-120),62,198);
  ctx.fillStyle='rgba(255,255,255,.7)'; ctx.font='13px "DM Mono", monospace';
  ctx.fillText('Membre N° '+(client.id||'').slice(0,6).toUpperCase(),62,226);

  // Tagline
  ctx.textAlign='center'; ctx.fillStyle='#FFE082'; ctx.font='17px Outfit, Arial, sans-serif';
  ctx.fillText('🎁 Cumulez des points à chaque achat',W/2,288);

  // Footer : contact SADARI (gros) + crédit PROVENDA (très discret)
  ctx.fillStyle='rgba(255,255,255,.55)'; ctx.font='11px Outfit, Arial, sans-serif';
  ctx.fillText('Valable dans tous nos points de vente',W/2,330);
  ctx.fillStyle='#FFFFFF'; ctx.font='bold 15px Outfit, Arial, sans-serif';
  ctx.fillText(`${nomProv}${tel?'   ·   '+tel:''}`,W/2,356);
  ctx.fillStyle='rgba(255,255,255,.32)'; ctx.font='9px Outfit, Arial, sans-serif';
  ctx.fillText('propulsé par PROVENDA',W/2,386);

  return _canvasToBlob(cv);
}

// ── CARTE FIDÉLITÉ — VERSO (QR + instructions) ──
async function genererCarteVerso(client){
  const W=640,H=400;
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const ctx=cv.getContext('2d');
  ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,0,W,H);
  // Bandeau vert haut
  ctx.fillStyle='#16A34A'; ctx.fillRect(0,0,W,46);
  ctx.fillStyle='#FFFFFF'; ctx.font='bold 18px Outfit, Arial, sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.fillText('📲 Scannez votre carte',W/2,23);

  // QR centré
  const qrSize=224;
  const qrCanvas=document.createElement('canvas');
  new QRious({element:qrCanvas, value:composerPayloadQR(client), size:qrSize, level:'H', padding:8, background:'#FFFFFF', foreground:'#16A34A'});
  await dessinerLogoCentre(qrCanvas);
  ctx.drawImage(qrCanvas,(W-qrSize)/2,66,qrSize,qrSize);

  const nomProv=(GP_CONFIG?.nom_provenderie)||'SADARI';
  const tel=(GP_CONFIG?.telephone)||'';
  // Instructions
  ctx.fillStyle='#0F1B14'; ctx.font='15px Outfit, Arial, sans-serif';
  ctx.fillText('Présentez cette carte à chaque visite',W/2,322);
  ctx.fillStyle='rgba(15,27,20,.6)'; ctx.font='12px Outfit, Arial, sans-serif';
  ctx.fillText('pour cumuler vos points et gagner des cadeaux',W/2,344);
  // Footer
  ctx.fillStyle='#16A34A'; ctx.font='bold 14px Outfit, Arial, sans-serif';
  ctx.fillText(`${nomProv}${tel?'   ·   '+tel:''}`,W/2,372);
  ctx.fillStyle='rgba(0,0,0,.28)'; ctx.font='9px Outfit, Arial, sans-serif';
  ctx.fillText('propulsé par PROVENDA',W/2,390);

  return _canvasToBlob(cv);
}

// ── UPLOAD VERS STORAGE (pour fallback WhatsApp) ──
async function uploaderQRClient(client, blob){
  const path = `${GP_ADMIN_ID}/${client.id}.png`;
  const{error}=await SB.storage.from('client-qr').upload(path, blob, {
    upsert:true, contentType:'image/png'
  });
  if(error) throw error;
  const{data}=SB.storage.from('client-qr').getPublicUrl(path);
  return data?.publicUrl||null;
}

// ── MODAL APERÇU + ENVOI ─────────────────────────
let _carteRectoBlob = null;
let _carteVersoBlob = null;
let _qrClient = null;

async function ouvrirCarteClient(clientId){
  const client = GP_CLIENTS.find(c=>c.id===clientId);
  if(!client){ notify('Client introuvable','r'); return; }
  const modal = document.getElementById('modal-carte-qr');
  if(!modal){ notify('Modal carte introuvable','r'); return; }
  modal.style.display='flex';
  document.getElementById('cqr-client-nom').textContent = client.nom||'';
  document.getElementById('cqr-client-tel').textContent = client.telephone||'(pas de téléphone)';
  document.getElementById('cqr-preview').innerHTML = '<div style="color:var(--textm);font-size:12px;padding:30px">⏳ Génération de la carte…</div>';
  document.getElementById('cqr-err').textContent='';
  try{
    await assurerQRToken(client);
    _qrClient = client;
    _carteRectoBlob = await genererCarteRecto(client);
    _carteVersoBlob = await genererCarteVerso(client);
    const urlR = URL.createObjectURL(_carteRectoBlob);
    const urlV = URL.createObjectURL(_carteVersoBlob);
    document.getElementById('cqr-preview').innerHTML =
      `<div style="display:flex;flex-direction:column;gap:10px;align-items:center">
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase;letter-spacing:1px">Recto</div>
        <img src="${urlR}" style="width:100%;max-width:300px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.3)">
        <div style="font-size:10px;color:var(--textm);text-transform:uppercase;letter-spacing:1px;margin-top:4px">Verso</div>
        <img src="${urlV}" style="width:100%;max-width:300px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.3)">
      </div>`;
  }catch(e){
    document.getElementById('cqr-err').textContent = 'Erreur : '+(e.message||e);
    document.getElementById('cqr-preview').innerHTML='';
  }
}

function fermerCarteClient(){
  const modal = document.getElementById('modal-carte-qr');
  if(modal) modal.style.display='none';
  _carteRectoBlob = null; _carteVersoBlob = null; _qrClient = null;
}

// ── ENCODAGE LIEN COURT (UUIDs en binaire + base64url dans le hash) ──
// Réduit l'URL de ~280 chars à ~140 chars sans serveur ni DB.
function _hexToBytes(hex){
  const out = new Uint8Array(hex.length/2);
  for(let i=0;i<out.length;i++) out[i] = parseInt(hex.substr(i*2,2),16);
  return out;
}
function _b64UrlEncode(bytes){
  let s = '';
  for(let i=0;i<bytes.length;i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function encoderLienCarte({c, t, a, n, m, pa, pn, og}){
  const enc = new TextEncoder();
  const nameBytes = enc.encode(String(n||'').slice(0,80));
  const memBytes  = enc.encode(String(m||'').slice(0,32));
  const pnBytes   = pa ? enc.encode(String(pn||'').slice(0,80)) : new Uint8Array(0);
  const hasParrain = !!pa;
  const ogByte = (parseInt(og,10)||1) & 0xff;
  let len = 1 /*version*/ + 1 /*flags*/ + 16*3 /*c,t,a*/
          + (hasParrain ? 16 : 0)
          + 1 + nameBytes.length
          + 1 + memBytes.length
          + (hasParrain ? 1 + pnBytes.length : 0)
          + 1 /*og*/;
  const buf = new Uint8Array(len);
  let o = 0;
  buf[o++] = 0x01;                          // version
  buf[o++] = hasParrain ? 0x01 : 0x00;      // flags
  buf.set(_hexToBytes(c.replace(/-/g,'')), o); o += 16;
  buf.set(_hexToBytes(t.replace(/-/g,'')), o); o += 16;
  buf.set(_hexToBytes(a.replace(/-/g,'')), o); o += 16;
  if(hasParrain){ buf.set(_hexToBytes(pa.replace(/-/g,'')), o); o += 16; }
  buf[o++] = nameBytes.length; buf.set(nameBytes, o); o += nameBytes.length;
  buf[o++] = memBytes.length;  buf.set(memBytes, o);  o += memBytes.length;
  if(hasParrain){ buf[o++] = pnBytes.length; buf.set(pnBytes, o); o += pnBytes.length; }
  buf[o++] = ogByte;
  return _b64UrlEncode(buf);
}

// Normalise un numéro de tél en format international WhatsApp (sans +, sans 0 initial, sans espace)
// Gère : "+228 90 12 34 56", "00228 90 12 34 56", "0 90 12 34 56", "90 12 34 56", "22890123456"
// defaultCountry = indicatif par défaut si le numéro est en format national (ex: 228 pour Togo)
function _normaliserNumWA(raw, defaultCountry){
  if(!raw) return '';
  let n = String(raw).replace(/[^0-9+]/g,'');
  if(n.startsWith('+')) n = n.slice(1);
  if(n.startsWith('00')) n = n.slice(2);
  const dc = String(defaultCountry||'228');
  // Déjà avec indicatif (commence par dc ET longueur cohérente >=10) → on garde
  if(n.startsWith(dc) && n.length >= dc.length + 8) return n;
  // Format national avec 0 initial (ex: "090123456") → remplacer 0 par indicatif
  if(n.startsWith('0')) return dc + n.slice(1);
  // Format national sans 0 (8 chiffres typique Afrique de l'Ouest) → préfixer
  if(n.length === 8 || n.length === 9) return dc + n;
  // Sinon on retourne tel quel (peut-être déjà un autre indicatif)
  return n;
}

// ── PARTAGE MINI-APP (URL personnalisée, installable sur téléphone) ──
// Ouvre DIRECTEMENT la conversation WhatsApp du client (pas de dialog de partage).
async function partagerMiniAppCarte(){
  if(!_qrClient){ notify('Génère d\'abord la carte','r'); return; }
  const client = _qrClient;
  await assurerQRToken(client);
  // Numéro de membre court basé sur l'id
  const num = (client.numero_membre || client.id.slice(0,6).toUpperCase());
  // Trouver le parrain pour affichage
  let parrainNom = '';
  if(client.parrain_id){
    const par = GP_CLIENTS.find(c=>c.id===client.parrain_id);
    if(par) parrainNom = par.nom||'';
  }
  // Lien court : tout encodé en base64url dans le hash → URL ~140 chars au lieu de ~280.
  const OG_V = '3';
  const token = encoderLienCarte({
    c: client.id, t: client.qr_token, a: GP_ADMIN_ID,
    n: client.nom||'', m: num,
    pa: parrainNom ? client.parrain_id : null,
    pn: parrainNom||'',
    og: OG_V
  });
  // Origine dédiée pour la mini-app carte → PWA totalement isolée de l'admin PROVENDA.
  // /carte (sans .html) car Cloudflare Pages strip l'extension.
  const CARTE_ORIGIN = 'https://fidelite.avifarmer.net';
  const url = CARTE_ORIGIN + '/carte#' + token;
  const nomProv = GP_CONFIG?.nom_provenderie || 'SADARI';
  const msg =
    `🌾 Bienvenue ${client.nom||''} chez ${nomProv} !\n\n` +
    `Voici *ta carte de fidélité numérique* — toujours dans ton téléphone, jamais oubliée :\n` +
    `👉 ${url}\n\n` +
    `• Présente le QR à la caisse pour cumuler des points 🎁\n` +
    `• Vois tes points en direct + bons dispo\n` +
    `• Localise nos points de vente 📍\n` +
    `• Installe-la sur ton écran d'accueil (Android : "Ajouter à l'écran" · iPhone : ⎙ Partager → "Sur l'écran d'accueil")\n\n` +
    `Invite un ami avec ton lien et reçois jusqu'à *200 pts* de parrainage 🤝`;
  // Numéro WA du client : prendre whatsapp puis telephone en fallback
  const numWA = _normaliserNumWA(client.whatsapp || client.telephone, '228');

  // Copier le message dans le presse-papier en parallèle (utile si WhatsApp ne pré-remplit pas)
  try{ await navigator.clipboard.writeText(msg); }catch(e){}

  if(!numWA){
    // Pas de numéro client → fallback navigator.share ou wa.me sans destinataire
    if(navigator.share){
      try{
        await navigator.share({ title:'Carte '+nomProv, text:msg });
        notify('Lien partagé ✓','gold');
        return;
      }catch(e){ if(e?.name==='AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    notify('⚠ Aucun numéro client — sélectionne le destinataire dans WhatsApp','r');
    return;
  }

  // Ouvrir DIRECTEMENT la conversation WhatsApp du client (web ou app selon le device)
  const waUrl = `https://wa.me/${numWA}?text=${encodeURIComponent(msg)}`;
  window.open(waUrl, '_blank');

  const errEl = document.getElementById('cqr-err');
  if(errEl){
    errEl.innerHTML = `<div style="background:rgba(22,163,74,.12);border:1px solid rgba(22,163,74,.4);color:var(--g6);padding:10px;border-radius:8px;font-size:11px;line-height:1.5">
      ✅ Conversation WhatsApp de <b>${client.nom||'le client'}</b> ouverte (+${numWA}).<br>
      Tape <b>Envoyer</b> dans WhatsApp pour valider.
    </div>`;
  }
  notify(`✅ WhatsApp ouvert : +${numWA}`,'gold');
}

// ── ENVOI WHATSAPP (2 images : recto + verso) ─────
async function envoyerCarteWhatsApp(){
  if(!_carteRectoBlob || !_carteVersoBlob || !_qrClient){ notify('Génère d\'abord la carte','r'); return; }
  const client = _qrClient;
  const tel = (client.telephone||'').replace(/\D/g,'');
  const nomProv = GP_CONFIG?.nom_provenderie || 'SADARI';
  const base = (client.nom||client.id||'client').replace(/[^a-zA-Z0-9]/g,'_');
  const msgTexte = `Bienvenue ${client.nom||''} 🌾\nVoici votre CARTE DE FIDÉLITÉ ${nomProv} (recto + verso).\nPrésentez le QR (verso) à chaque achat pour cumuler des points et gagner des cadeaux 🎁`;

  const fileR = new File([_carteRectoBlob], `carte-${base}-recto.png`, {type:'image/png'});
  const fileV = new File([_carteVersoBlob], `carte-${base}-verso.png`, {type:'image/png'});

  // ── Tentative 1 : Web Share API native (mobile) — partage les 2 images d'un coup ──
  if(navigator.canShare && navigator.canShare({files:[fileR,fileV]})){
    try{
      await navigator.share({ title:'Carte de fidélité '+nomProv, text:msgTexte, files:[fileR,fileV] });
      notify('Carte partagée ✓','gold');
      fermerCarteClient();
      return;
    }catch(e){ if(e?.name==='AbortError') return; }
  }

  // ── Tentative 2 (desktop) : télécharger les 2 PNG + ouvrir WhatsApp avec le texte ──
  telechargerCarteQR(); // télécharge recto + verso
  let urlR=null, urlV=null;
  try{
    urlR = await uploaderQRClient2(client, _carteRectoBlob, 'recto');
    urlV = await uploaderQRClient2(client, _carteVersoBlob, 'verso');
  }catch(e){}
  const liens = (urlR&&urlV) ? `\n\nRecto : ${urlR}\nVerso : ${urlV}` : '';
  const msg = encodeURIComponent(msgTexte + liens);
  if(tel){
    const p = (typeof detecterPays==='function')?detecterPays(tel):{numero_whatsapp:tel};
    window.open(`https://wa.me/${p.numero_whatsapp}?text=${msg}`, '_blank');
  } else {
    window.open('https://web.whatsapp.com/','_blank');
  }
  const errEl = document.getElementById('cqr-err');
  if(errEl){
    errEl.innerHTML = `<div style="background:rgba(232,197,71,.12);border:1px solid var(--gold);color:var(--gold);padding:10px;border-radius:8px;font-size:11px;line-height:1.5">
      📥 Les 2 images (recto + verso) ont été téléchargées + WhatsApp ouvert.<br>
      Glisse les 2 fichiers <strong>carte-${base}-recto.png</strong> et <strong>-verso.png</strong> depuis tes Téléchargements vers la conversation.${(urlR&&urlV)?'<br>(Liens de secours aussi dans le message.)':''}
    </div>`;
  }
  notify('2 images téléchargées — glisse-les dans WhatsApp','gold');
}

// Upload d'une face vers Storage (suffixe recto/verso)
async function uploaderQRClient2(client, blob, suffixe){
  const path = `${GP_ADMIN_ID}/${client.id}-${suffixe}.png`;
  const{error}=await SB.storage.from('client-qr').upload(path, blob, { upsert:true, contentType:'image/png' });
  if(error) throw error;
  const{data}=SB.storage.from('client-qr').getPublicUrl(path);
  return data?.publicUrl||null;
}

// ── TÉLÉCHARGEMENT LOCAL (recto + verso) ─────────
function telechargerCarteQR(){
  if(!_carteRectoBlob || !_carteVersoBlob || !_qrClient) return;
  const base = (_qrClient.nom||_qrClient.id||'client').replace(/[^a-zA-Z0-9]/g,'_');
  [[_carteRectoBlob,'recto'],[_carteVersoBlob,'verso']].forEach(([blob,suf])=>{
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href=url; a.download=`carte-${base}-${suf}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  });
}

// ── SCANNER QR (lecteur caméra) ──────────────────
let _qrScanner = null;

async function ouvrirScannerQR(){
  const modal = document.getElementById('modal-scan-qr');
  if(!modal) return;
  modal.style.display='flex';
  document.getElementById('sqr-err').textContent='';
  if(typeof Html5Qrcode === 'undefined'){
    document.getElementById('sqr-err').textContent='Lib scan non chargée. Recharge la page.';
    return;
  }
  try{
    // useBarCodeDetectorIfSupported = utilise le scanner NATIF du navigateur (comme WhatsApp Web)
    // → détection quasi instantanée au lieu du décodeur JS lent
    _qrScanner = new Html5Qrcode('sqr-reader', {
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      formatsToSupport: (typeof Html5QrcodeSupportedFormats!=='undefined') ? [Html5QrcodeSupportedFormats.QR_CODE] : undefined
    });
    // qrbox adaptatif : ~70% du plus petit côté de la vidéo (cadre plus grand = plus facile à viser)
    const qrboxFn = (vw, vh)=>{ const m=Math.floor(Math.min(vw,vh)*0.7); return {width:m,height:m}; };
    await _qrScanner.start(
      { facingMode: 'environment' },
      { fps: 15, qrbox: qrboxFn, aspectRatio: 1.0 },
      onScanQRSuccess,
      ()=>{} // erreurs de frame silencieuses
    );
  }catch(e){
    document.getElementById('sqr-err').textContent='Caméra inaccessible : '+(e.message||e);
  }
}

async function fermerScannerQR(){
  const modal = document.getElementById('modal-scan-qr');
  if(_qrScanner){
    try{ await _qrScanner.stop(); _qrScanner.clear(); }catch(e){}
    _qrScanner = null;
  }
  if(modal) modal.style.display='none';
}

// Scan depuis un fichier image (fallback si caméra trop lente / pas de carte physique)
async function scannerDepuisFichier(event){
  const file = event?.target?.files?.[0];
  if(!file) return;
  if(typeof Html5Qrcode === 'undefined'){
    document.getElementById('sqr-err').textContent='Lib scan non chargée.';
    return;
  }
  // Stopper la caméra live si en cours
  if(_qrScanner){
    try{ await _qrScanner.stop(); _qrScanner.clear(); }catch(e){}
    _qrScanner = null;
  }
  // Créer un scanner temporaire pour fichier
  try{
    const scannerFile = new Html5Qrcode('sqr-reader', {
      experimentalFeatures: { useBarCodeDetectorIfSupported: true }
    });
    const decoded = await scannerFile.scanFile(file, false);
    scannerFile.clear();
    await onScanQRSuccess(decoded);
  }catch(e){
    document.getElementById('sqr-err').textContent='Aucun QR détecté dans cette image. ('+(e?.message||e)+')';
  }
}

async function onScanQRSuccess(decodedText){
  // Formats acceptés : provenda:c:<adminId>:<clientId>:<token> OU lien de la carte
  // (QR des reçus depuis le 08/12, qui ouvre aussi la carte chez le client).
  const lu = lireQRCarte(decodedText);
  if(!lu){
    document.getElementById('sqr-err').textContent='QR non reconnu : ce n\'est pas une carte de fidélité PROVENDA';
    return;
  }
  const { adminId, clientId, token } = lu;
  if(adminId !== GP_ADMIN_ID){
    document.getElementById('sqr-err').textContent='Cette carte appartient à une autre provenderie.';
    return;
  }
  // Résolution via RPC security definer : la carte est valable dans TOUS les PDV du même compte
  // (contourne le cloisonnement PDV en lecture, mais reste limité au compte de l'appelant).
  const{data:client, error}=await SB.rpc('resoudre_client_qr', { p_token: token });
  if(error || !client){
    document.getElementById('sqr-err').textContent='Carte introuvable ou expirée. Régénérez la carte depuis la fiche client.';
    return;
  }
  // Mettre à jour le cache local si nécessaire
  const i = GP_CLIENTS.findIndex(c=>c.id===client.id);
  if(i>=0) GP_CLIENTS[i] = client; else GP_CLIENTS.push(client);
  await fermerScannerQR();
  if(typeof selectionnerClientVente === 'function'){
    selectionnerClientVente(client.id);
  }
  notify(`✓ Client ${client.nom} sélectionné`,'gold');
}

// ── RÉGÉNÉRATION (en cas de perte) ───────────────
async function regenererQRClient(clientId){
  if(!confirm('Régénérer la carte QR ? L\'ancienne carte ne fonctionnera plus.')) return;
  const client = GP_CLIENTS.find(c=>c.id===clientId);
  if(!client) return;
  const newToken = crypto.randomUUID ? crypto.randomUUID() : (Date.now()+'-'+Math.random().toString(36).slice(2));
  const{error}=await SB.from('gp_clients').update({qr_token:newToken})
    .eq('id', clientId).eq('admin_id', GP_ADMIN_ID);
  if(error){ notify('Erreur régénération : '+error.message,'r'); return; }
  client.qr_token = newToken;
  const i = GP_CLIENTS.findIndex(c=>c.id===clientId);
  if(i>=0) GP_CLIENTS[i].qr_token = newToken;
  notify('Nouvelle carte générée ✓','gold');
  // Ouvrir directement le modal pour envoi
  ouvrirCarteClient(clientId);
}
