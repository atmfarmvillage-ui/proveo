// ═══ ENVOYER UNE VENTE D'ALIMENT DANS AGRI-X ═══
// La vente est déjà enregistrée : rien ici ne la modifie. La secrétaire cherche la ferme, choisit l'atelier et l'aliment,
// relit, puis envoie. AGRI-X relit la vente lui-même dans la base : les chiffres de cet écran ne servent qu'à choisir.
// Écran de partage des sacs : js/repartition_sadari.js (le même fichier que dans AGRI-X).
const AGX_URL = 'https://gfa-ia.avifarmer.net/pont/provenda/';
let _AGX = { vente: null, ferme: null, etat: null, ateliers: null, propositions: null, envoi: false, tour: 0 };
let _AGX_SUIVI = { quand: 0, d: null, tout: false };
const _agxEsc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const _agxNb = (x) => String(Math.round((Number(x) || 0) * 100) / 100).replace('.', ',');
const _agxF = (x) => Math.round(Number(x) || 0).toLocaleString('fr-FR') + ' F';
const _agxJour = (d) => String(d || '').slice(0, 10).split('-').reverse().slice(0, 2).join('/');

async function _agxAppel(action, corps) {
  const jeton = (await SB.auth.getSession())?.data?.session?.access_token;
  if (!jeton) throw new Error('Reconnecte-toi à PROVENDA.');
  let r;
  try { r = await fetch(AGX_URL + action, { method: corps ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: corps ? JSON.stringify(corps) : undefined }); }
  catch (e) { throw new Error('Pas de connexion avec AGRI-X. La vente est bien enregistrée : réessaie plus tard.'); }
  const d = await r.json().catch(() => null);
  if (!d || !d.ok) throw new Error((d && d.error) || `AGRI-X n'a pas répondu (${r.status}).`);
  return d;
}

// ─────────── Les boutons ───────────
// Clients déjà reliés à une ferme, et où en est chaque vente envoyée. Gardé 2 minutes.
async function _agxSuivi(frais) {
  if (!frais && _AGX_SUIVI.d && Date.now() - _AGX_SUIVI.quand < 120000) return _AGX_SUIVI.d;
  _AGX_SUIVI.d = await _agxAppel('clients'); _AGX_SUIVI.quand = Date.now();
  return _AGX_SUIVI.d;
}
const _agxConnu = (d, id, nom) => (d.clients || []).includes(id) || (d.noms || []).includes(RepSadari._pur.norm(nom));   // déjà relié, ou même nom qu'une ferme
function agxBoutonVente(v) {
  if (!v || !v.client_id) return '';
  return `<button class="btn btn-out btn-sm agx-btn" data-v="${_agxEsc(v.id)}" data-c="${_agxEsc(v.client_id)}" data-n="${_agxEsc(v.client_nom)}" onclick="agxOuvrir('${_agxEsc(v.id)}')" title="Envoyer dans AGRI-X" style="display:none;padding:4px 7px">🌾</button>`;
}
const _AGX_ETATS = { attente_accord: ['🌾 attend le patron', 'var(--gold)'], a_repartir: ['🌾 patron répartit', 'var(--gold)'], envoyee: ['🌾 envoyé', 'var(--green)'], gardee: ['🌾 envoyé', 'var(--green)'],
  annulation_a_decider: ['🌾 à décider', 'var(--red)'], refusee: ['🌾 refusé', 'var(--red)'], annulee: ['🌾 pas envoyé', 'var(--textm)'] };
async function agxMajBoutons(frais) {
  const liste = document.getElementById('ventes-liste'); if (!liste || !liste.querySelector('.agx-btn')) return;
  const dire = (t) => { let z = document.getElementById('agx-souci'); if (!z && t) { z = document.createElement('div'); z.id = 'agx-souci'; z.style.cssText = 'color:var(--red);font-size:12px;margin:0 0 8px'; liste.parentNode.insertBefore(z, liste); } if (z) z.textContent = t; };
  let d; try { d = await _agxSuivi(frais); dire(''); } catch (e) { dire('🌾 Envoi vers AGRI-X indisponible : ' + ((e && e.message) || e)); return; }
  if (!d.ouvert) return;   // aucune ferme reliée : l'écran des ventes reste comme avant
  liste.querySelectorAll('.agx-btn').forEach((b) => {
    const st = (d.ventes || {})[b.dataset.v], e = _AGX_ETATS[st];
    b.style.display = st || _agxConnu(d, b.dataset.c, b.dataset.n) || _AGX_SUIVI.tout ? '' : 'none';
    b.textContent = e ? e[0] : '🌾 AGRI-X'; b.style.color = e ? e[1] : ''; b.style.borderColor = e ? e[1] : '';
  });
  if (!document.getElementById('agx-tout')) {
    const p = document.createElement('button');
    p.id = 'agx-tout'; p.type = 'button'; p.className = 'btn btn-out btn-sm'; p.style.cssText = 'margin:0 0 8px';
    p.onclick = () => { _AGX_SUIVI.tout = !_AGX_SUIVI.tout; p.textContent = _AGX_SUIVI.tout ? '🌾 Cacher AGRI-X pour les autres clients' : '🌾 Envoyer la vente d’un nouveau client dans AGRI-X'; agxMajBoutons(); };
    p.textContent = '🌾 Envoyer la vente d’un nouveau client dans AGRI-X';
    liste.parentNode.insertBefore(p, liste);
  }
}
// Après une vente d'aliment à un client connu d'AGRI-X : un grand bouton. Pour les autres, une petite ligne.
async function agxApresVente(vente, client) {
  const L = (vente && vente.lignes) || [];
  if (!client || !client.id || !L.some((l) => (l.type_produit || 'formule') === 'formule')) return;
  let d; try { d = await _agxSuivi(); } catch (e) { console.warn('[AGRI-X]', e && e.message); return; }
  const bloc = document.getElementById('vt-post-vente');
  if (!d.ouvert || !bloc || (window._lastVenteData || {}).id !== vente.id || document.getElementById('post-vente-agrix')) return;
  const connu = _agxConnu(d, client.id, client.nom), z = document.createElement('button');
  z.id = 'post-vente-agrix'; z.type = 'button'; z.onclick = () => agxOuvrir(vente.id);
  z.style.cssText = connu ? 'width:100%;min-height:46px;margin-top:8px;border-radius:8px;cursor:pointer;font-weight:800;font-size:14px;background:var(--g4);color:#fff;border:none;font-family:inherit'
    : 'width:100%;min-height:36px;margin-top:8px;cursor:pointer;font-size:12px;background:none;border:none;color:var(--textm);text-decoration:underline;font-family:inherit';
  z.textContent = connu ? '🌾 Envoyer dans AGRI-X' : 'Ce client a une ferme dans AGRI-X ? Envoie-lui cette vente';
  bloc.appendChild(z);
}
// Vente supprimée ou restaurée : AGRI-X suit. Si l'appel rate, AGRI-X relit de toute façon chaque heure.
async function agxSuivre(venteId) {
  try { const d = await _agxSuivi(); if (!d.ouvert || !(d.ventes || {})[venteId]) return; await _agxAppel('suivre', { vente_id: venteId }); _AGX_SUIVI.quand = 0; }
  catch (e) { console.warn('[AGRI-X] suivi', e && e.message); }
}

// ─────────── La fenêtre ───────────
function _agxFenetre(titre, corps, boutons) {
  let m = document.getElementById('agx-fen');
  if (!m) {
    m = document.createElement('div'); m.id = 'agx-fen';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(15,27,20,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div role="dialog" aria-modal="true" style="background:var(--g1);color:var(--text);border-radius:14px;width:100%;max-width:640px;max-height:92vh;display:flex;flex-direction:column;border:1px solid var(--border)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--border)"><div style="font-weight:800;font-size:16px">${titre}</div>
      <button type="button" onclick="agxFermer()" aria-label="Fermer" style="background:none;border:none;color:var(--textm);font-size:22px;cursor:pointer;min-width:40px;min-height:40px">✕</button></div>
    <div style="padding:14px 16px;overflow:auto;flex:1;min-height:0">${corps}<div id="agx-err" role="alert" style="color:var(--red);font-weight:700;font-size:13px;margin-top:8px"></div></div>
    ${boutons ? `<div style="display:flex;gap:8px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--border)">${boutons}</div>` : ''}</div>`;
}
const _agxBtn = (f, txt, cl) => `<button type="button" class="btn ${cl || 'btn-g'}" style="min-height:44px;padding:0 16px;justify-content:center;${cl ? '' : 'flex:1 1 180px'}" onclick="${f}">${txt}</button>`;
function _agxErr(t) { const z = document.getElementById('agx-err'); if (z) { z.textContent = t || ''; if (t) z.scrollIntoView({ block: 'nearest' }); } }
function agxFermer() { _AGX.tour++; const m = document.getElementById('agx-fen'); if (m) m.remove(); }

async function agxOuvrir(venteId) {
  const tour = ++_AGX.tour;
  _AGX = { vente: venteId, ferme: null, etat: null, ateliers: null, propositions: null, envoi: false, tour };
  _agxFenetre('🌾 Envoyer dans AGRI-X', '<div style="color:var(--textm)">Chargement…</div>');
  try { const d = await _agxAppel('etat?vente=' + encodeURIComponent(venteId)); if (_AGX.tour !== tour) return; _AGX.etat = d; }
  catch (e) { if (_AGX.tour === tour) _agxErr(e.message); return; }
  const { vente, livraison } = _AGX.etat;
  if (livraison && !['annulee', 'refusee'].includes(livraison.statut)) return _agxMontrerEtat();
  if (vente.supprimee) return _agxFenetre('🌾 Envoyer dans AGRI-X', 'Cette vente est supprimée.');
  if (!vente.lignes.length) return _agxFenetre('🌾 Envoyer dans AGRI-X', "Il n'y a ni aliment ni produit vétérinaire dans cette vente : rien ne part dans AGRI-X.");
  // Le poids des sacs : celui de la vente si on vient de la faire, sinon celui de la formule. Elle peut le changer.
  const V = (window._lastVenteData || {}).id === venteId ? (window._lastVenteData.lignes || []) : [];
  vente.lignes.forEach((l) => {
    if (l.genre === 'veto') return;   // 24/12 : un produit véto n'a pas de sac
    const x = V.find((y) => y.formule_nom === l.formule && Number(y.quantite) === l.kg);
    const p = x && Number(x.nb_sacs) > 0 ? l.kg / Number(x.nb_sacs) : (typeof GP_POIDS_SAC_VENTE !== 'undefined' ? Number(GP_POIDS_SAC_VENTE[l.formule]) : 0);
    if (p > 0) l.poids_sac = Math.round(p * 100) / 100;
  });
  _agxEtapeFerme();
}
function _agxVenteTexte() {
  const v = _AGX.etat.vente;
  return `<div style="font-size:13px;color:var(--textm)">Vente du ${_agxJour(v.date)} à <b style="color:var(--text)">${_agxEsc(v.client)}</b> : ${v.lignes.map((l) => (l.genre === 'veto' ? `${_agxEsc(l.formule)} ${_agxNb(l.qte)} ${_agxEsc(l.unite || 'unité')}` : `${_agxEsc(l.formule)} ${_agxNb(l.kg)} kg`)).join(' · ')}</div>
    ${v.autres ? `<div style="font-size:12px;color:var(--gold);margin-top:4px">Les autres produits de cette vente ne partent pas dans AGRI-X.</div>` : ''}`;
}

// 1. Quelle ferme ?
function _agxEtapeFerme() {
  const der = _AGX.etat.derniere, l = _AGX.etat.livraison;
  _agxFenetre('🌾 C’est pour quelle ferme ?', `${_agxVenteTexte()}
    ${l && l.statut === 'refusee' ? '<div style="font-size:13px;color:var(--red);font-weight:700;margin-top:8px">La dernière fois, le patron a refusé.</div>' : ''}
    <input type="text" id="agx-q" placeholder="Nom de la ferme, du patron, ou son numéro" autocomplete="off" style="width:100%;min-height:44px;margin-top:12px;box-sizing:border-box">
    ${der ? `<div style="font-size:12px;color:var(--gold);font-weight:700;margin-top:10px">La dernière fois pour ce client :</div>${_agxFermeHtml(der)}` : ''}<div id="agx-fermes" style="margin-top:8px"></div>`);
  let t; const q = document.getElementById('agx-q');
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(_agxChercher, 350); });
  if (!der) _agxChercher();
}
function _agxFermeHtml(f) {
  return `<button type="button" data-f="${_agxEsc(JSON.stringify(f))}" onclick="agxChoisirFerme(this)" style="display:block;width:100%;text-align:left;margin-top:6px;padding:12px;border-radius:10px;border:1px solid var(--border2);background:var(--g2);color:var(--text);cursor:pointer;font-family:inherit">
    <span style="display:block;font-weight:800;font-size:14px">🏠 ${_agxEsc(f.nom)}</span><span style="display:block;font-size:12px;color:var(--textm);margin-top:2px">${_agxEsc([f.proprio, f.ville].filter(Boolean).join(' · ') || 'Propriétaire non renseigné')}</span></button>`;
}
async function _agxChercher() {
  const q = document.getElementById('agx-q'), z = document.getElementById('agx-fermes'); if (!q || !z) return;
  const texte = q.value.trim();
  z.innerHTML = '<div style="color:var(--textm);font-size:13px">Recherche…</div>'; _agxErr('');
  try {
    const d = await _agxAppel('fermes?q=' + encodeURIComponent(texte));
    if (document.getElementById('agx-q') !== q || q.value.trim() !== texte) return;   // elle a continué à écrire
    z.innerHTML = d.fermes.length ? d.fermes.map(_agxFermeHtml).join('') : `<div style="font-size:13px;color:var(--textm)">${texte ? 'Aucune ferme reliée à SADARI ne porte ce nom.' : "Aucune ferme n'est encore reliée à SADARI."}</div>`;
  } catch (e) { z.innerHTML = ''; _agxErr(e.message); }
}
async function agxChoisirFerme(b) {
  const tour = _AGX.tour; _AGX.ferme = JSON.parse(b.dataset.f);
  _agxFenetre('🌾 ' + _agxEsc(_AGX.ferme.nom), '<div style="color:var(--textm)">Chargement des ateliers…</div>');
  try { const d = await _agxAppel('ateliers?ferme=' + encodeURIComponent(_AGX.ferme.id)); if (_AGX.tour !== tour) return; _AGX.ateliers = d.ateliers; _AGX.propositions = d.propositions; }
  catch (e) { if (_AGX.tour === tour) { _agxEtapeFerme(); _agxErr(e.message); } return; }
  _agxEtapePartage();
}

// 2. Quel atelier, quel aliment, combien de sacs ?
function _agxEtapePartage() {
  _agxFenetre('🌾 Qui reçoit les sacs ?', `<div style="font-size:13px;margin-bottom:10px">Ferme : <b>${_agxEsc(_AGX.ferme.nom)}</b> <a href="#" onclick="_agxEtapeFerme();return false" style="font-size:12px;color:var(--textm)">changer</a></div><div id="agx-rep"></div>`,
    _agxBtn('agxRelire()', 'Relire avant d’envoyer') + _agxBtn("agxRelire('patron')", 'Je ne sais pas : le patron répartit', 'btn-out'));
  RepSadari.ouvrir(document.getElementById('agx-rep'), { lignes: _AGX.etat.vente.lignes, ateliers: _AGX.ateliers, propositions: _AGX.propositions });
}

// 3. Relire, puis envoyer
function agxRelire(mode) {
  const box = document.getElementById('agx-rep'), v = _AGX.etat.vente; let partage;
  if (mode !== 'patron') {
    const r = RepSadari.lire(box); if (!r.ok) { _agxErr(r.erreurs.join(' · ')); return; }
    _AGX.lignes = r.lignes; _AGX.deja = r.deja; partage = RepSadari.resume(box);
  } else partage = `<div style="padding:10px 0;border-bottom:1px solid var(--border);font-size:13px"><b>Le patron répartit lui-même.</b> Il reçoit un message sur WhatsApp.</div>`;
  _AGX.mode = mode === 'patron' ? 'patron' : 'reparti';
  const reste = Math.max(0, v.total - v.paye);
  _AGX.partage = box;   // gardé tel quel : « Corriger » retrouve ses choix
  _agxFenetre('🌾 Relis avant d’envoyer', `<div style="font-size:14px">Ferme : <b>${_agxEsc(_AGX.ferme.nom)}</b>${_AGX.ferme.proprio ? ' · ' + _agxEsc(_AGX.ferme.proprio) : ''}</div>
    <div style="margin-top:4px">${_agxVenteTexte()}</div>${partage}
    <div style="font-size:13px;padding-top:10px">Dépense dans AGRI-X : <b>${_agxF(v.lignes.filter((l) => mode === 'patron' || !(_AGX.deja || []).includes(String(l.id))).reduce((t, l) => t + l.montant, 0))}</b><br>Vente : ${_agxF(v.total)}, payé ${_agxF(v.paye)}${reste > 0 ? `, <b style="color:var(--red)">reste ${_agxF(reste)}</b>` : ''}</div>`,
    _agxBtn('agxEnvoyer(this)', '✓ Envoyer dans AGRI-X') + _agxBtn('agxCorriger()', 'Corriger', 'btn-out'));
}
function agxCorriger() { const b = _AGX.partage; _agxEtapePartage(); const n = document.getElementById('agx-rep'); if (b && n) n.replaceWith(b); }
async function agxEnvoyer(b) {
  if (_AGX.envoi) return; _AGX.envoi = true; b.disabled = true; b.textContent = 'Envoi…'; _agxErr('');
  const poids = {}; _AGX.etat.vente.lignes.forEach((l) => { if (l.poids_sac) poids[l.id] = l.poids_sac; });
  try {
    const d = await _agxAppel('envoyer', { vente_id: _AGX.vente, ferme_id: _AGX.ferme.id, mode: _AGX.mode, lignes: _AGX.mode === 'patron' ? undefined : _AGX.lignes, poids });
    const ok = { envoyee: d.prevenus ? `Parti. ${d.prevenus} technicien${d.prevenus > 1 ? 's sont prévenus' : ' est prévenu'} sur WhatsApp.` : 'Parti. Aucun technicien n’a pu être prévenu sur WhatsApp : dis-leur d’ouvrir AGRI-X.',
      a_repartir: 'Parti. Le patron va répartir les sacs entre ses ateliers.', attente_accord: 'Parti. C’est la première fois : le patron doit d’abord accepter le lien avec SADARI dans AGRI-X. Après, tout passera seul.' }[d.statut] || 'Parti.';
    _agxFenetre('✓ Envoyé à ' + _agxEsc(_AGX.ferme.nom), `<div style="font-size:15px;line-height:1.5">${ok}</div>`, _agxBtn('agxFermer()', 'Fermer'));
    agxMajBoutons(true); const p = document.getElementById('post-vente-agrix'); if (p) p.remove();
  } catch (e) { b.disabled = false; b.textContent = '✓ Envoyer dans AGRI-X'; _agxErr(e.message); }
  finally { _AGX.envoi = false; }
}

// Déjà envoyée : où ça en est, et reprendre si elle s'est trompée (tant que personne n'a confirmé)
function _agxMontrerEtat() {
  const l = _AGX.etat.livraison, e = l.envois || [], confirme = e.some((x) => x.confirme);
  const txt = { attente_accord: 'Le patron n’a pas encore accepté le lien avec SADARI.', a_repartir: 'Le patron doit répartir les sacs entre ses ateliers.', envoyee: 'Les techniciens confirment leurs sacs.', gardee: 'Vente annulée chez SADARI, mais la ferme a gardé les sacs.', annulation_a_decider: 'La vente est annulée, mais des sacs sont déjà confirmés : le patron décide.' }[l.statut] || '';
  _agxFenetre('🌾 ' + _agxEsc(l.ferme), `${_agxVenteTexte()}<div style="font-size:14px;font-weight:700;margin-top:10px">${txt}</div>
    ${e.map((x) => `<div style="padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;color:${x.ecart ? 'var(--red)' : x.confirme ? 'var(--green)' : 'var(--gold)'}">${x.ecart ? '⚠️' : x.confirme ? '✓' : '⏳'} ${_agxEsc(x.produit)} : ${_agxNb(x.quantite)} ${x.unite === 'sac' && x.quantite > 1 ? 'sacs' : x.unite}${x.ecart ? `, ${_agxNb(x.recu)} reçus` : x.confirme ? ', reçu' : ', pas encore confirmé'}</div>`).join('')}
    ${l.par ? `<div style="font-size:12px;color:var(--textm);margin-top:8px">Envoyé par ${_agxEsc(l.par)}</div>` : ''}`,
    (!confirme && ['attente_accord', 'a_repartir', 'envoyee'].includes(l.statut) ? _agxBtn('agxReprendre(this)', 'C’est une erreur : reprendre l’envoi', 'btn-out') : '') + _agxBtn('agxFermer()', 'Fermer'));
}
async function agxReprendre(b) {
  if (_AGX.envoi || !confirm('Reprendre cet envoi ? Les sacs et la dépense seront enlevés d’AGRI-X. La vente reste dans PROVENDA.')) return;
  _AGX.envoi = true; b.disabled = true; _agxErr('');
  const id = _AGX.vente;
  try { await _agxAppel('retirer', { vente_id: id }); _AGX.envoi = false; agxMajBoutons(true); await agxOuvrir(id); }
  catch (e) { b.disabled = false; _AGX.envoi = false; _agxErr(e.message); }
}
