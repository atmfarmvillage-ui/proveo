// ── Passer une formule d'ESSAI en production ─────────────────────
// Une formule d'essai gagnante ne devient pas un nouveau produit : on copie
// sa recette DANS la formule de production qu'elle remplace. Ainsi le nom,
// le prix, le sac, le stock, le catalogue et l'historique des ventes restent
// ceux du produit que les clients connaissent. Trois étapes :
//   1. l'ancienne recette est mise de côté (copie désactivée « – ANCIENNE date »),
//      pour pouvoir revenir en arrière ;
//   2. la recette d'essai remplace celle de la formule de production ;
//   3. la formule ESSAI est désactivée (ses lots restent dans l'historique).

function feEstEssai(nom){ return /(^|[^a-z0-9])essai([^a-z0-9]|$)/i.test(String(nom || '')); }

function _feMots(nom){
  return String(nom || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(m => m && m !== 'essai');
}

// Ressemblance de deux noms (mots communs / mots en tout), de 0 à 1.
function _feRessemblance(a, b){
  const A = new Set(_feMots(a)), B = new Set(_feMots(b));
  if(!A.size || !B.size) return 0;
  let n = 0; A.forEach(m => { if(B.has(m)) n++; });
  return n / (A.size + B.size - n);
}

// Les formules de production possibles, la plus probable en premier :
// même espèce et même stade, puis même espèce, puis les autres ;
// à égalité, le nom le plus ressemblant.
function feCibles(essai, formules){
  const note = f => (f.espece === essai.espece ? 2 : 0)
    + (f.espece === essai.espece && (f.stade || '') === (essai.stade || '') ? 1 : 0);
  return (formules || [])
    .filter(f => f && f.id !== essai.id && f.actif !== false && !feEstEssai(f.nom))
    .map(f => ({ f, n: note(f), r: _feRessemblance(f.nom, essai.nom) }))
    .sort((x, y) => (y.n - x.n) || (y.r - x.r) || String(x.f.nom).localeCompare(String(y.f.nom), 'fr'))
    .map(x => Object.assign({}, x.f, { _proche: x.n >= 2, _note: x.n }));
}

// Le premier choix n'est sûr que s'il est seul à sa note (même espèce + même
// stade, ou à défaut même espèce). Sinon on fait choisir : un mauvais choix
// remplacerait la recette d'un autre produit.
function feChoixSur(cibles){
  if(!cibles || !cibles.length || cibles[0]._note < 2) return false;
  return cibles.filter(f => f._note === cibles[0]._note).length === 1;
}

function feNomArchive(nom, date){
  const d = date || new Date();
  const p = n => String(n).padStart(2, '0');
  return `${nom} – ANCIENNE ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function _feCle(i){ return _feMots(i && i.nom).join(' '); }

// Matière par matière : avant (production) / après (essai), en kg pour 100 kg.
function feEcarts(ancien, nouveau){
  const lignes = new Map();
  const ajoute = (liste, champ) => (liste || []).forEach(i => {
    const cle = (i && i.id) ? 'id:' + i.id : 'nom:' + _feCle(i);
    const l = lignes.get(cle) || { nom: i.nom, avant: 0, apres: 0 };
    l[champ] += Number(i.pct) || 0;
    lignes.set(cle, l);
  });
  ajoute(ancien, 'avant'); ajoute(nouveau, 'apres');
  // une même matière sans id d'un côté et avec id de l'autre : on regroupe par nom
  const parNom = new Map();
  lignes.forEach(l => {
    const k = _feCle(l);
    const d = parNom.get(k);
    if(d){ d.avant += l.avant; d.apres += l.apres; } else parNom.set(k, Object.assign({}, l));
  });
  const r = v => Math.round(v * 100) / 100;
  return [...parNom.values()].map(l => ({ nom: l.nom, avant: r(l.avant), apres: r(l.apres) }))
    .sort((a, b) => (b.apres - a.apres) || (b.avant - a.avant));
}

function _feTotal(ing){ return Math.round((ing || []).reduce((s, i) => s + (Number(i.pct) || 0), 0) * 100) / 100; }

function _feEsc(x){
  return String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── Fenêtre ──────────────────────────────────────────────────────
let FE_ESSAI = null;

function _feModal(){
  let m = document.getElementById('fe-modal');
  if(!m){
    m = document.createElement('div');
    m.id = 'fe-modal';
    m.style.cssText = 'display:none;position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.6);align-items:flex-start;justify-content:center;padding:12px;overflow-y:auto';
    m.onclick = e => { if(e.target === m) feFermer(); };
    document.body.appendChild(m);
  }
  return m;
}

function feFermer(){
  const m = document.getElementById('fe-modal');
  if(m){ m.style.display = 'none'; m.innerHTML = ''; }
  FE_ESSAI = null;
}

async function feOuvrir(id){
  const essai = FORMULES_SADARI.find(x => x.id === id);
  if(!essai){ notify('Formule introuvable : rechargez la page.', 'r'); return; }
  FE_ESSAI = essai;
  const cibles = feCibles(essai, FORMULES_SADARI);
  const m = _feModal();
  if(!cibles.length){
    notify('Aucune formule de production à remplacer : créez-la d\'abord.', 'r');
    FE_ESSAI = null; return;
  }
  const sur = feChoixSur(cibles);
  const opts = (sur ? '' : '<option value="" selected>— choisissez la formule à remplacer —</option>')
    + cibles.map((f, k) => `<option value="${_feEsc(f.id)}" ${sur && k === 0 ? 'selected' : ''}>${_feEsc(f.nom)}${f._proche ? '' : ' (autre espèce)'}</option>`).join('');
  m.innerHTML = `<div style="background:var(--card);color:var(--text);border-radius:12px;max-width:560px;width:100%;padding:16px;margin-top:20px">
    <div style="font-weight:700;font-size:16px;margin-bottom:4px">✅ Passer en production</div>
    <div style="font-size:13px;color:var(--textm);margin-bottom:12px">Essai : <b>${_feEsc(essai.nom)}</b> · <span id="fe-lots">lots fabriqués : …</span></div>
    <label style="font-size:13px;font-weight:600">Sa recette remplace celle de :</label>
    <select id="fe-cible" onchange="feAfficherEcarts()" style="width:100%;margin:4px 0 10px">${opts}</select>
    ${sur ? '' : '<div style="font-size:13px;color:var(--orange);margin:-4px 0 10px">Plusieurs formules de production peuvent correspondre : choisissez celle que cet essai remplace.</div>'}
    <div id="fe-ecarts"></div>
    <div style="font-size:12px;color:var(--textm);margin:10px 0">Le nom, le prix, le sac, le stock et l'historique des ventes ne changent pas : seule la recette change.
      L'ancienne recette est gardée de côté sous le nom <b id="fe-archive"></b>.
      La formule d'essai disparaît de la fabrication ; ses lots restent dans l'historique.</div>
    <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-bottom:10px"><input type="checkbox" id="fe-ok"> L'essai est gagné, je remplace la recette.</label>
    <div id="fe-err" style="color:var(--red);font-size:13px;margin-bottom:8px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button class="btn btn-out btn-sm" onclick="feFermer()">Annuler</button>
      <button class="btn btn-g btn-sm" id="fe-go" onclick="feValider()">Passer en production</button>
    </div></div>`;
  m.style.display = 'flex';
  feAfficherEcarts();
  // Les lots déjà faits avec l'essai : la preuve qu'il a été essayé.
  try{
    const { count, error } = await SB.from('gp_lots').select('id', { count: 'exact', head: true })
      .eq('admin_id', GP_ADMIN_ID).eq('formule_nom', essai.nom);
    const z = document.getElementById('fe-lots');
    if(z && FE_ESSAI === essai) z.textContent = error ? 'lots fabriqués : non lus (' + error.message + ')'
      : count ? `${count} lot(s) fabriqué(s)` : '⚠️ aucun lot fabriqué avec cet essai';
  }catch(e){
    const z = document.getElementById('fe-lots');
    if(z) z.textContent = 'lots fabriqués : non lus (' + e.message + ')';
  }
}

function feAfficherEcarts(){
  const essai = FE_ESSAI; if(!essai) return;
  const cible = FORMULES_SADARI.find(x => x.id === document.getElementById('fe-cible')?.value);
  const z = document.getElementById('fe-ecarts'); if(!z) return;
  const a0 = document.getElementById('fe-archive');
  if(!cible){ z.innerHTML = ''; if(a0) a0.textContent = '« … – ANCIENNE (date) »'; return; }
  const a = document.getElementById('fe-archive'); if(a) a.textContent = feNomArchive(cible.nom);
  const td = 'padding:3px 6px;border-bottom:1px solid var(--border)';
  const lignes = feEcarts(cible.ingredients, essai.ingredients).map(l => {
    const diff = Math.round((l.apres - l.avant) * 100) / 100;
    const coul = diff > 0 ? 'var(--green)' : diff < 0 ? 'var(--red)' : 'var(--textm)';
    return `<tr><td style="${td}">${_feEsc(l.nom)}</td><td style="${td};text-align:center">${l.avant || '—'}</td>
      <td style="${td};text-align:center;font-weight:600">${l.apres || '—'}</td>
      <td style="${td};text-align:center;color:${coul}">${diff ? (diff > 0 ? '+' : '') + diff : '='}</td></tr>`;
  }).join('');
  const espece = cible.espece !== essai.espece
    ? `<div style="color:var(--red);font-size:13px;margin-bottom:6px">⚠️ Attention : ce n'est pas la même espèce que l'essai.</div>` : '';
  z.innerHTML = `${espece}<div style="font-size:12px;color:var(--textm);margin-bottom:4px">kg pour 100 kg d'aliment</div>
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      <tr style="font-weight:700"><td style="${td}">Matière</td><td style="${td};text-align:center">Avant</td><td style="${td};text-align:center">Essai</td><td style="${td};text-align:center">Écart</td></tr>
      ${lignes}
      <tr style="font-weight:700"><td style="${td}">Total</td><td style="${td};text-align:center">${_feTotal(cible.ingredients)}</td><td style="${td};text-align:center">${_feTotal(essai.ingredients)}</td><td style="${td}"></td></tr>
    </table>`;
}

async function feValider(){
  const essai = FE_ESSAI; if(!essai) return;
  const err = document.getElementById('fe-err');
  const montre = t => { if(err) err.textContent = t; };
  const cible = FORMULES_SADARI.find(x => x.id === document.getElementById('fe-cible')?.value);
  if(!cible){ montre('Choisissez la formule de production à remplacer.'); return; }
  if(!document.getElementById('fe-ok')?.checked){ montre('Cochez la case « L\'essai est gagné » pour confirmer.'); return; }
  const tot = _feTotal(essai.ingredients);
  if(!essai.ingredients?.length || Math.abs(tot - 100) > 0.5){ montre(`La recette d'essai fait ${tot} kg pour 100 kg : corrigez-la d'abord.`); return; }
  const btn = document.getElementById('fe-go'); if(btn){ btn.disabled = true; btn.textContent = 'En cours…'; }
  const fin = () => { if(btn){ btn.disabled = false; btn.textContent = 'Passer en production'; } };

  // 1. Mettre l'ancienne recette de côté (relue en base : on garde la vraie).
  const { data: row, error: e0 } = await SB.from('gp_formules').select('*').eq('id', cible.id).single();
  if(e0 || !row){ montre('Impossible de relire la formule de production (' + (e0?.message || 'introuvable') + '). Rien n\'a changé.'); fin(); return; }
  const copie = {};
  ['admin_id', 'espece', 'stade', 'poids_sac', 'ordre', 'mode_prix', 'prix_defaut', 'ingredients',
   'cout_emballage_kg', 'cout_mo_tonne', 'cout_transport_lot', 'avec_emballage', 'avec_transport']
    .forEach(k => { if(k in row) copie[k] = row[k]; });
  // Sans nom commercial : une copie de côté ne doit jamais se regrouper avec le produit vendu.
  Object.assign(copie, { nom: feNomArchive(row.nom), nom_commercial: null, actif: false });
  const { error: e1 } = await SB.from('gp_formules').insert(copie);
  if(e1){ montre('L\'ancienne recette n\'a pas pu être mise de côté (' + e1.message + '). Rien n\'a changé.'); fin(); return; }

  // 2. La recette d'essai remplace celle de production.
  const ing = essai.ingredients.map(i => ({ nom: i.nom, pct: Number(i.pct), id: i.id || null }));
  const { error: e2 } = await SB.from('gp_formules').update({ ingredients: ing }).eq('id', cible.id);
  if(e2){ montre('La recette n\'a pas pu être remplacée (' + e2.message + '). La formule de production est inchangée.'); fin(); return; }

  // 3. L'essai sort de la fabrication.
  const { error: e3 } = await SB.from('gp_formules').update({ actif: false }).eq('id', essai.id);

  feFermer();
  await loadFormules();
  if(typeof populateSelects === 'function') populateSelects();
  if(typeof renderPrixFormules === 'function') renderPrixFormules();
  if(typeof renderCustomFormules === 'function') renderCustomFormules();
  if(e3) notify(`Recette passée dans « ${cible.nom} », mais l'essai reste visible (${e3.message}) : supprimez-le avec ✕.`, 'r');
  else notify(`« ${cible.nom} » fabrique maintenant la recette de l'essai ✓ (ancienne recette gardée de côté)`, 'gold');
}

if(typeof module !== 'undefined') module.exports = { feEstEssai, feCibles, feChoixSur, feNomArchive, feEcarts, _feRessemblance };
