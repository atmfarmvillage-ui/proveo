// ═══ RÉPARTIR UNE VENTE D'ALIMENT SADARI ENTRE LES ATELIERS D'UNE FERME ═══
// LE MÊME FICHIER dans PROVENDA (js/) et dans AGRI-X (js/pages/) : la secrétaire et le patron voient le même écran.
// Rien n'est choisi à leur place : l'appli propose au plus ce qui a été choisi la dernière fois, et le total doit tomber juste.
//   RepSadari.ouvrir(boite, { lignes, ateliers, propositions }) puis RepSadari.lire(boite) → { ok, lignes, erreurs }
(function (racine) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const r2 = (x) => Math.round(x * 100) / 100;
  const nb = (x) => String(r2(Number(x) || 0)).replace('.', ',');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const num = (v) => Number(String(v == null ? '' : v).replace(',', '.'));
  const sacs = (n, ps) => (ps === 1 ? `${nb(n)} kg` : `${nb(n)} sac${n > 1 ? 's' : ''}`);

  // Les poids de sac possibles : ceux qui tombent juste, et toujours « au kilo ».
  function poidsPossibles(kg, voulu) {
    const L = [50, 25, 15, 10, 5].filter((p) => Math.abs(kg / p - Math.round(kg / p)) < 1e-6);
    if (voulu > 0 && voulu <= 100 && !L.includes(voulu) && Math.abs(kg / voulu - Math.round(kg / voulu)) < 1e-6) L.unshift(voulu);
    return L.filter((p) => p !== 1).concat(1);
  }
  function etatInitial(ligne, propositions, ateliers) {
    const p = (propositions || {})[norm(ligne.formule)], poids = poidsPossibles(ligne.kg, Number(ligne.poids_sac));
    const ps = [Number(ligne.poids_sac), p && Number(p.poids_sac)].find((x) => poids.includes(x)) || poids[0];
    const bons = ((p && p.parts) || []).filter((x) => { const a = ateliers.find((y) => y.cle === x.cle); return a && a.aliments.some((y) => String(y.id) === String(x.aliment)); });
    const parts = bons.length ? bons.map((x) => ({ cle: x.cle, aliment: String(x.aliment), sacs: bons.length === 1 ? String(ligne.kg / ps) : '' })) : [{ cle: '', aliment: '', sacs: '' }];
    return { ligne, poids, poids_sac: ps, parts, propose: bons.length > 0 };
  }
  const placeKg = (l) => l.parts.reduce((t, p) => t + (num(p.sacs) > 0 ? num(p.sacs) : 0) * l.poids_sac, 0);

  // Pur : ce qui manque, champ par champ.
  function verifier(E, ateliers) {
    const erreurs = [];
    E.forEach((l, i) => {
      const vus = {};
      l.parts.forEach((p, j) => {
        const a = ateliers.find((x) => x.cle === p.cle);
        if (!a) erreurs.push({ i, j, champ: 'cle', msg: `${l.ligne.formule} : choisis l'atelier` });
        if (!p.aliment) erreurs.push({ i, j, champ: 'aliment', msg: `${l.ligne.formule} : choisis l'aliment de la ferme` });
        if (!(num(p.sacs) > 0)) erreurs.push({ i, j, champ: 'sacs', msg: `${l.ligne.formule} : mets la quantité${a ? ' pour ' + a.nom : ''}` });
        const k = p.cle + '|' + p.aliment;
        if (a && p.aliment && vus[k]) erreurs.push({ i, j, champ: 'cle', msg: `${l.ligne.formule} : ${a.nom} est mis deux fois` });
        vus[k] = 1;
      });
      const reste = r2(l.ligne.kg - placeKg(l));
      if (Math.abs(reste) > 0.01 && !erreurs.some((e) => e.i === i)) {
        erreurs.push({ i, j: l.parts.length - 1, champ: 'sacs', msg: reste > 0 ? `${l.ligne.formule} : il reste ${sacs(reste / l.poids_sac, l.poids_sac)} à placer` : `${l.ligne.formule} : ${sacs(-reste / l.poids_sac, l.poids_sac)} de trop` });
      }
    });
    return erreurs;
  }

  function dessiner(box) {
    const { E, ateliers } = box._rs, rouge = box._rs.rouge || [];
    const faux = (i, j, c) => (rouge.some((e) => e.i === i && e.j === j && e.champ === c) ? ';border:2px solid var(--red)' : '');
    const st = 'width:100%;min-height:40px;box-sizing:border-box';
    box.innerHTML = E.map((l, i) => {
      const total = l.ligne.kg / l.poids_sac, reste = r2(l.ligne.kg - placeKg(l)), juste = Math.abs(reste) <= 0.01;
      return `<div style="border:1px solid var(--border2);border-radius:10px;padding:12px;margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div style="font-weight:800;font-size:14px">🌾 ${esc(l.ligne.formule)}</div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;text-transform:none;letter-spacing:normal;margin:0"><span>${nb(l.ligne.kg)} kg en</span>
            <select data-rs="poids" data-i="${i}" style="min-height:36px;width:auto">${l.poids.map((p) => `<option value="${p}" ${p === l.poids_sac ? 'selected' : ''}>${p === 1 ? 'vrac (au kilo)' : `${nb(l.ligne.kg / p)} sac${l.ligne.kg / p > 1 ? 's' : ''} de ${nb(p)} kg`}</option>`).join('')}</select></label>
        </div>
        ${l.propose ? `<div style="font-size:12px;color:var(--gold);font-weight:700;margin-top:6px">Proposé comme la dernière fois : vérifie avant d'envoyer.</div>` : ''}
        ${l.parts.map((p, j) => {
          const a = ateliers.find((x) => x.cle === p.cle), bande = ateliers.filter((x) => x.type === 'bande'), esp = ateliers.filter((x) => x.type !== 'bande');
          const opt = (x) => `<option value="${esc(x.cle)}" ${x.cle === p.cle ? 'selected' : ''}>${esc(x.nom)}${x.type === 'bande' ? ' (' + esc(x.genre) + ')' : ''}${x.techniciens.length ? ' : ' + esc(x.techniciens.map((t) => t.nom).join(', ')) : ''}</option>`;
          return `<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border2)">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end">
              <div style="flex:2 1 170px;min-width:0"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">Atelier</div>
                <select data-rs="cle" data-i="${i}" data-j="${j}" style="${st}${faux(i, j, 'cle')}"><option value="">Choisis l'atelier</option>${bande.length ? `<optgroup label="Volaille">${bande.map(opt).join('')}</optgroup>` : ''}${esp.length ? `<optgroup label="Élevages">${esp.map(opt).join('')}</optgroup>` : ''}</select></div>
              <div style="flex:2 1 170px;min-width:0"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">C'est quel aliment de la ferme ?</div>
                <select data-rs="aliment" data-i="${i}" data-j="${j}" style="${st}${faux(i, j, 'aliment')}" ${a ? '' : 'disabled'}><option value="">${a ? "Choisis l'aliment" : "L'atelier d'abord"}</option>${a ? a.aliments.map((x) => `<option value="${esc(x.id)}" ${String(x.id) === p.aliment ? 'selected' : ''}>${esc(x.nom)}${x.autre ? ' (autre élevage)' : ''}</option>`).join('') : ''}</select></div>
              <div style="flex:0 1 92px"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">${l.poids_sac === 1 ? 'Kilos' : 'Sacs'}</div>
                <input data-rs="sacs" data-i="${i}" data-j="${j}" type="text" inputmode="decimal" value="${esc(p.sacs)}" style="${st};text-align:center;font-weight:700${faux(i, j, 'sacs')}"></div>
              ${l.parts.length > 1 ? `<button type="button" data-rs="oter" data-i="${i}" data-j="${j}" class="btn btn-out" style="min-height:40px;padding:0 12px" title="Enlever">✕</button>` : ''}
            </div>
            ${a ? `<div style="font-size:12px;color:var(--textm);margin-top:5px">${a.techniciens.length ? `À confirmer par <b>${esc(a.techniciens.map((t) => t.nom).join(' ou '))}</b>` : '<span style="color:var(--red)">Aucun technicien n\'est désigné pour cet atelier : le patron confirmera lui-même.</span>'}</div>
              ${a.aliments.length ? '' : '<div style="font-size:12px;color:var(--red);margin-top:3px">La liste d\'aliments de la ferme est vide : laisse le patron répartir.</div>'}` : ''}
          </div>`; }).join('')}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button type="button" data-rs="plus" data-i="${i}" class="btn btn-out" style="min-height:36px;padding:0 12px;font-size:12px">➕ Partager avec un autre atelier</button>
          <div data-rs-reste="${i}" style="font-size:13px;font-weight:800;color:${juste ? 'var(--green)' : 'var(--red)'}">${juste ? `✓ ${sacs(total, l.poids_sac)} placés` : reste > 0 ? `Reste ${sacs(reste / l.poids_sac, l.poids_sac)} à placer` : `${sacs(-reste / l.poids_sac, l.poids_sac)} de trop`}</div>
        </div></div>`; }).join('');
  }
  function brancher(box) {
    if (box._rsPret) return; box._rsPret = true;
    const de = (el) => { const l = box._rs.E[Number(el.dataset.i)]; return { l, p: l.parts[Number(el.dataset.j)] }; };
    box.addEventListener('change', (ev) => {
      const el = ev.target, q = el.dataset && el.dataset.rs; if (!q) return;
      const { l, p } = de(el); box._rs.rouge = [];
      if (q === 'poids') { const av = l.poids_sac; l.poids_sac = Number(el.value); l.parts.forEach((x) => { if (num(x.sacs) > 0) x.sacs = nb(num(x.sacs) * av / l.poids_sac); }); }
      if (q === 'cle') { p.cle = el.value; p.aliment = ''; const reste = r2((l.ligne.kg - placeKg(l)) / l.poids_sac); if (p.cle && !String(p.sacs).trim() && reste > 0) p.sacs = nb(reste); }
      if (q === 'aliment') p.aliment = el.value;
      if (q === 'sacs') p.sacs = el.value.trim();
      dessiner(box);
    });
    box.addEventListener('input', (ev) => {   // le reste suit pendant la frappe, sans redessiner sous les doigts
      const el = ev.target; if (!el.dataset || el.dataset.rs !== 'sacs') return;
      const { l, p } = de(el); p.sacs = el.value.trim();
      const z = box.querySelector(`[data-rs-reste="${el.dataset.i}"]`), reste = r2(l.ligne.kg - placeKg(l)), juste = Math.abs(reste) <= 0.01;
      z.style.color = juste ? 'var(--green)' : 'var(--red)';
      z.textContent = juste ? `✓ ${sacs(l.ligne.kg / l.poids_sac, l.poids_sac)} placés` : reste > 0 ? `Reste ${sacs(reste / l.poids_sac, l.poids_sac)} à placer` : `${sacs(-reste / l.poids_sac, l.poids_sac)} de trop`;
    });
    box.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-rs="plus"],[data-rs="oter"]'); if (!el) return;
      const l = box._rs.E[Number(el.dataset.i)]; box._rs.rouge = [];
      if (el.dataset.rs === 'plus') l.parts.push({ cle: '', aliment: '', sacs: '' }); else l.parts.splice(Number(el.dataset.j), 1);
      dessiner(box);
    });
  }
  const RepSadari = {
    ouvrir(box, { lignes, ateliers, propositions }) { box._rs = { E: (lignes || []).map((l) => etatInitial(l, propositions, ateliers || [])), ateliers: ateliers || [], rouge: [] }; brancher(box); dessiner(box); },
    lire(box) {
      const { E, ateliers } = box._rs, erreurs = verifier(E, ateliers);
      box._rs.rouge = erreurs; dessiner(box);
      return { ok: !erreurs.length, erreurs: erreurs.filter((e, k) => erreurs.findIndex((x) => x.i === e.i) === k).map((e) => e.msg), lignes: E.map((l) => ({ ligne_id: l.ligne.id, poids_sac: l.poids_sac, parts: l.parts.map((p) => ({ cle: p.cle, aliment: p.aliment, sacs: num(p.sacs) })) })) };
    },
    // Le résumé à relire avant d'envoyer.
    resume(box) {
      const { E, ateliers } = box._rs;
      return E.map((l) => `<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div style="font-weight:800">🌾 ${esc(l.ligne.formule)} : ${sacs(l.ligne.kg / l.poids_sac, l.poids_sac)}${l.poids_sac === 1 ? '' : ` de ${nb(l.poids_sac)} kg`}</div>
        ${l.parts.map((p) => { const a = ateliers.find((x) => x.cle === p.cle) || { nom: '', techniciens: [], aliments: [] }, al = a.aliments.find((x) => String(x.id) === p.aliment) || {};
          return `<div style="margin-top:6px;font-size:13px"><b>${sacs(num(p.sacs), l.poids_sac)}</b> pour <b>${esc(a.nom)}</b>, en « ${esc(al.nom || '')} »<div style="font-size:12px;color:var(--textm)">${a.techniciens.length ? 'À confirmer par ' + esc(a.techniciens.map((t) => t.nom).join(' ou ')) : 'À confirmer par le patron'}</div></div>`; }).join('')}</div>`).join('');
    },
    _pur: { poidsPossibles, etatInitial, verifier, norm },
  };
  racine.RepSadari = RepSadari;
  if (typeof module !== 'undefined' && module.exports) module.exports = RepSadari;
})(typeof window !== 'undefined' ? window : globalThis);
