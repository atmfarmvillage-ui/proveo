// ═══ RÉPARTIR UNE VENTE D'ALIMENT SADARI ENTRE LES ATELIERS D'UNE FERME ═══
// LE MÊME FICHIER dans PROVENDA (js/) et dans AGRI-X (js/pages/) : la secrétaire et le patron voient le même écran.
// L'appli PROPOSE, la personne vérifie : d'abord ce qui a été choisi la dernière fois, sinon ce que le nom de l'aliment dit sans
// aucun doute (un seul atelier possible, un seul aliment possible). Au moindre doute la case reste vide. Le total doit tomber juste.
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
  // ── Ce que le nom de la formule dit clairement ──
  const SYN = { lapine: 'lapin', lapereau: 'lapin', porcelet: 'porc', truie: 'porc', verrat: 'porc', cochon: 'porc', porcin: 'porc', cane: 'canard', caneton: 'canard', pintadeau: 'pintade', dindon: 'dinde', dindonneau: 'dinde', chevreau: 'chevre', caprin: 'chevre', brebi: 'mouton', agneau: 'mouton', ovin: 'mouton', cunicole: 'lapin' };
  const ANIMAUX = ['lapin', 'porc', 'canard', 'caille', 'pintade', 'dinde', 'oie', 'pigeon', 'goliath', 'brahma', 'chevre', 'mouton', 'boeuf', 'vache', 'bovin', 'veau', 'aulacode', 'agouti', 'poisson', 'tilapia', 'clarias', 'silure', 'cheval', 'chien', 'coq', 'coquelet'];
  const STADES = [['preponte', /^(preponte|prepondeuse)$/], ['ponte', /^ponte$/], ['demarrage', /^(demarrage|demarreur|demar|starter)$/], ['croissance', /^(croissance|croiss|grower)$/], ['finition', /^(finition|finisseur)$/],
    ['engraissement', /^(engraissement|engrais)$/], ['repro', /^(repro|reproduction|reproducteur|reproductrice)$/], ['gestation', /^(gestation|gestante)$/], ['allaitement', /^(allaitement|allaitante|lactation)$/], ['sevrage', /^(sevrage|sevre|postsevrage)$/], ['bourrage', /^(bourrage|bourage)$/]];
  const VAGUES = ['poule', 'poulet', 'chair', 'ponte', 'pondeuse', 'repro', 'reproduction', 'reproducteur', 'volaille', 'elevage', 'aliment', 'bande', 'incubateur'];
  const mots = (s) => norm(s).replace(/œ/g, 'oe').replace(/\b(pre|post)[\s-]+(?=pon|sevr)/g, '$1').split(/[^a-z0-9]+/).filter(Boolean).map((m) => { const x = m.length > 3 ? m.replace(/(eaux)$/, 'eau').replace(/s$/, '') : m; return SYN[x] || x; });
  const stades = (M) => STADES.filter(([, r]) => M.some((m) => r.test(m))).map(([k]) => k);
  const variante = (M) => M.filter((m) => /^[a-z]$|^\d+$/.test(m)).join(' ');   // « Lapin repro A » n'est pas « Lapin repro B »
  function devinerAtelier(formule, ateliers) {
    const M = mots(formule), betes = M.filter((m) => ANIMAUX.includes(m));
    const L = (ateliers || []).filter((a) => {
      if (a.type === 'bande') return !betes.length && (a.genre === 'Poulets de chair' ? M.includes('chair') && !M.includes('pondeuse') : (M.includes('pondeuse') || M.includes('ponte') || M.includes('preponte')) && !M.includes('chair'));
      const S = mots(a.nom + ' ' + String(a.code || a.cle.split(':')[1] || '').replace(/_/g, ' '));
      return S.some((m) => m.length > 2 && !VAGUES.includes(m) && M.includes(m));
    });
    const animaux = [...new Set(betes)];
    return L.length === 1 && animaux.length < 2 ? L[0] : null;
  }
  function devinerAliment(formule, atelier) {
    const L = ((atelier && atelier.aliments) || []).filter((x) => !x.autre), M = mots(formule), s = stades(M).join();
    if (atelier && atelier.type === 'bande') { const b = L.filter((x) => x.id === s); return b.length === 1 ? b[0] : null; }
    const pareil = L.filter((x) => mots(x.nom).join(' ') === M.join(' ')); if (pareil.length === 1) return pareil[0];
    const v = variante(M);
    const bons = s ? L.filter((x) => stades(mots(x.nom)).join() === s) : [];
    if (bons.length !== 1) return null;
    const w = variante(mots(bons[0].nom)); return v && w && v !== w ? null : bons[0];
  }
  function etatInitial(ligne, propositions, ateliers) {
    const p = (propositions || {})[norm(ligne.formule)], poids = poidsPossibles(ligne.kg, Number(ligne.poids_sac));
    const ps = [Number(ligne.poids_sac), p && Number(p.poids_sac)].find((x) => poids.includes(x)) || poids[0];
    const bons = ((p && p.parts) || []).filter((x) => { const a = ateliers.find((y) => y.cle === x.cle); return a && a.aliments.some((y) => String(y.id) === String(x.aliment)); });
    let parts = bons.map((x) => ({ cle: x.cle, aliment: String(x.aliment), sacs: bons.length === 1 ? nb(ligne.kg / ps) : '' }));
    if (!parts.length) {
      const a = devinerAtelier(ligne.formule, ateliers), al = a && devinerAliment(ligne.formule, a);
      parts = [a ? { cle: a.cle, aliment: al ? String(al.id) : '', sacs: nb(ligne.kg / ps), auto: { cle: 1, aliment: al ? 1 : 0, sacs: 1 } } : { cle: '', aliment: '', sacs: '' }];
    }
    return { ligne, poids, poids_sac: ps, parts, propose: bons.length > 0, deja: false };
  }
  // 24/12 : un produit véto va à UN atelier, ou à toute la ferme. Proposé comme la dernière fois, jamais deviné.
  function etatVeto(ligne, propositions, ateliers) {
    const p = (propositions || {})[norm(ligne.formule)], ok = p && p.cle && ateliers.some((a) => a.cle === p.cle);
    return { ligne, veto: true, cle: ok ? p.cle : '', propose: !!ok, deja: false };
  }
  function infoVeto(l) {
    const j = (d) => String(d || '').split('-').reverse().join('/');
    const lots = (l.lots || []).map((x) => `${x.numero_lot ? 'lot ' + x.numero_lot : 'lot sans numéro'}${x.date_peremption ? ', périme le ' + j(x.date_peremption) : ', sans date'}`).join(' ; ');
    if (l.materiel) return lots;
    const d = (x) => (x === null || x === undefined ? 'pas connu' : x === 0 ? 'aucun' : `${x} j`);
    return [lots, `délai viande : ${d(l.delai_viande_j)}, œufs : ${d(l.delai_oeufs_j)}`].filter(Boolean).join(' · ');
  }
  const qteVeto = (l) => `${nb(l.qte)} ${esc(l.unite || 'unité')}`;
  function carteVeto(l, i, ateliers) {
    const a = ateliers.find((x) => x.cle === l.cle), bande = ateliers.filter((x) => x.type === 'bande'), esp = ateliers.filter((x) => x.type !== 'bande');
    const opt = (x) => `<option value="${esc(x.cle)}" ${x.cle === l.cle ? 'selected' : ''}>${esc(x.nom)}${x.type === 'bande' ? ' (' + esc(x.genre) + ')' : ''}</option>`;
    const info = infoVeto(l.ligne);
    return `<div style="border:1px solid var(--border2);border-radius:10px;padding:12px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div style="font-weight:800;font-size:14px">${l.ligne.materiel ? '🧰' : '💊'} ${esc(l.ligne.formule)}</div><div style="font-weight:700;font-size:13px">${qteVeto(l.ligne)}</div></div>
      ${info ? `<div style="font-size:12px;color:var(--textm);margin-top:4px">${esc(info)}</div>` : ''}
      <label style="display:flex;align-items:center;gap:8px;margin:8px 0 0;font-size:13px;text-transform:none;letter-spacing:normal;cursor:pointer"><input type="checkbox" data-rs="deja" data-i="${i}" ${l.deja ? 'checked' : ''} style="width:20px;height:20px;min-height:0;margin:0"> Déjà dans AGRI-X (saisi à la main) : ne pas l'envoyer</label>
      ${l.deja ? `<div style="font-size:13px;color:var(--textm);margin-top:6px">Ce produit ne partira pas : ni confirmation, ni dépense. Décoche si tu t'es trompée.</div>` : `
      <div style="margin-top:10px"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">Pour qui ?</div>
        <select data-rs="vcle" data-i="${i}" style="width:100%;min-height:40px;box-sizing:border-box"><option value="" ${l.cle ? '' : 'selected'}>Toute la ferme (tous les techniciens le voient)</option>${bande.length ? `<optgroup label="Volaille">${bande.map(opt).join('')}</optgroup>` : ''}${esp.length ? `<optgroup label="Élevages">${esp.map(opt).join('')}</optgroup>` : ''}</select>
        ${l.propose ? `<div style="font-size:11px;font-weight:700;color:var(--goldd);margin-top:3px">proposé comme la dernière fois, vérifie</div>` : ''}
        <div style="font-size:12px;color:var(--textm);margin-top:5px">${a ? (a.techniciens.length ? `À confirmer par <b>${esc(a.techniciens.map((t) => t.nom).join(' ou '))}</b>` : 'Aucun technicien désigné pour cet atelier : le patron confirmera.') : 'N\'importe quel technicien de la ferme pourra confirmer.'}</div></div>`}
    </div>`;
  }
  const placeKg = (l) => l.parts.reduce((t, p) => t + (num(p.sacs) > 0 ? num(p.sacs) : 0) * l.poids_sac, 0);

  // Pur : ce qui manque, champ par champ.
  function verifier(E, ateliers) {
    const erreurs = [];
    E.forEach((l, i) => {
      if (l.deja || l.veto) return;   // déjà saisi à la main, ou produit véto (toute la ferme est un choix valable) : rien à placer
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
    const dit = (p, c) => (p.auto && p.auto[c] ? '<div data-rs-auto="' + c + '" style="font-size:11px;font-weight:700;color:var(--goldd);margin-top:3px">' + (c === 'sacs' ? 'proposé' : 'proposé, vérifie') + '</div>' : '');
    const st = 'width:100%;min-height:40px;box-sizing:border-box';
    box.innerHTML = E.map((l, i) => {
      if (l.veto) return carteVeto(l, i, ateliers);
      const total = l.ligne.kg / l.poids_sac, reste = r2(l.ligne.kg - placeKg(l)), juste = Math.abs(reste) <= 0.01;
      return `<div style="border:1px solid var(--border2);border-radius:10px;padding:12px;margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div style="font-weight:800;font-size:14px">🌾 ${esc(l.ligne.formule)}</div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;text-transform:none;letter-spacing:normal;margin:0"><span>${nb(l.ligne.kg)} kg en</span>
            <select data-rs="poids" data-i="${i}" style="min-height:36px;width:auto">${l.poids.map((p) => `<option value="${p}" ${p === l.poids_sac ? 'selected' : ''}>${p === 1 ? 'vrac (au kilo)' : `${nb(l.ligne.kg / p)} sac${l.ligne.kg / p > 1 ? 's' : ''} de ${nb(p)} kg`}</option>`).join('')}</select></label>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin:8px 0 0;font-size:13px;text-transform:none;letter-spacing:normal;cursor:pointer"><input type="checkbox" data-rs="deja" data-i="${i}" ${l.deja ? 'checked' : ''} style="width:20px;height:20px;min-height:0;margin:0"> Déjà dans AGRI-X (saisi à la main) : ne pas l'envoyer</label>
        ${l.deja ? `<div style="font-size:13px;color:var(--textm);margin-top:6px">Cet aliment ne partira pas : ni sacs à confirmer, ni dépense. Décoche si tu t'es trompée.</div></div>` : `
        ${l.propose ? `<div style="font-size:12px;color:var(--goldd);font-weight:700;margin-top:6px">Proposé comme la dernière fois : vérifie avant d'envoyer.</div>` : ''}
        ${l.parts.map((p, j) => {
          const a = ateliers.find((x) => x.cle === p.cle), bande = ateliers.filter((x) => x.type === 'bande'), esp = ateliers.filter((x) => x.type !== 'bande');
          const opt = (x) => `<option value="${esc(x.cle)}" ${x.cle === p.cle ? 'selected' : ''}>${esc(x.nom)}${x.type === 'bande' ? ' (' + esc(x.genre) + ')' : ''}${x.techniciens.length ? ' : ' + esc(x.techniciens.map((t) => t.nom).join(', ')) : ''}</option>`;
          return `<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border2)">
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start">
              <div style="flex:2 1 170px;min-width:0"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">Atelier</div>
                <select data-rs="cle" data-i="${i}" data-j="${j}" style="${st}${faux(i, j, 'cle')}"><option value="">Choisis l'atelier</option>${bande.length ? `<optgroup label="Volaille">${bande.map(opt).join('')}</optgroup>` : ''}${esp.length ? `<optgroup label="Élevages">${esp.map(opt).join('')}</optgroup>` : ''}</select>${dit(p, 'cle')}</div>
              <div style="flex:2 1 170px;min-width:0"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">C'est quel aliment de la ferme ?</div>
                <select data-rs="aliment" data-i="${i}" data-j="${j}" style="${st}${faux(i, j, 'aliment')}" ${a ? '' : 'disabled'}><option value="">${a ? "Choisis l'aliment" : "L'atelier d'abord"}</option>${a ? a.aliments.map((x) => `<option value="${esc(x.id)}" ${String(x.id) === p.aliment ? 'selected' : ''}>${esc(x.nom)}${x.autre ? ' (autre élevage)' : ''}</option>`).join('') : ''}</select>${dit(p, 'aliment')}</div>
              <div style="flex:0 1 92px"><div style="font-size:11px;color:var(--textm);margin-bottom:3px">${l.poids_sac === 1 ? 'Kilos' : 'Sacs'}</div>
                <input data-rs="sacs" data-i="${i}" data-j="${j}" type="text" inputmode="decimal" value="${esc(p.sacs)}" style="${st};text-align:center;font-weight:700${faux(i, j, 'sacs')}">${dit(p, 'sacs')}</div>
              ${l.parts.length > 1 ? `<button type="button" data-rs="oter" data-i="${i}" data-j="${j}" class="btn btn-out" style="min-height:40px;padding:0 12px;margin-top:17px" title="Enlever">✕</button>` : ''}
            </div>
            ${a ? `<div style="font-size:12px;color:var(--textm);margin-top:5px">${a.techniciens.length ? `À confirmer par <b>${esc(a.techniciens.map((t) => t.nom).join(' ou '))}</b>` : '<span style="color:var(--red)">Aucun technicien n\'est désigné pour cet atelier : le patron confirmera lui-même.</span>'}</div>
              ${a.aliments.length ? '' : '<div style="font-size:12px;color:var(--red);margin-top:3px">La liste d\'aliments de la ferme est vide : laisse le patron répartir.</div>'}` : ''}
          </div>`; }).join('')}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button type="button" data-rs="plus" data-i="${i}" class="btn btn-out" style="min-height:36px;padding:0 12px;font-size:12px">➕ Partager avec un autre atelier</button>
          <div data-rs-reste="${i}" style="font-size:13px;font-weight:800;color:${juste ? 'var(--green)' : 'var(--red)'}">${juste ? `✓ ${sacs(total, l.poids_sac)} placés` : reste > 0 ? `Reste ${sacs(reste / l.poids_sac, l.poids_sac)} à placer` : `${sacs(-reste / l.poids_sac, l.poids_sac)} de trop`}</div>
        </div></div>`}`; }).join('');
  }
  function brancher(box) {
    if (box._rsPret) return; box._rsPret = true;
    const de = (el) => { const l = box._rs.E[Number(el.dataset.i)]; return { l, p: (l.parts || [])[Number(el.dataset.j)] }; };
    box.addEventListener('change', (ev) => {
      const el = ev.target, q = el.dataset && el.dataset.rs; if (!q) return;
      const { l, p } = de(el); box._rs.rouge = [];
      if (q === 'deja') { l.deja = el.checked; dessiner(box); return; }
      if (q === 'vcle') { l.cle = el.value; l.propose = false; dessiner(box); return; }
      if (q === 'poids') { const av = l.poids_sac; l.poids_sac = Number(el.value); l.parts.forEach((x) => { if (num(x.sacs) > 0) x.sacs = nb(num(x.sacs) * av / l.poids_sac); }); }
      if (p && p.auto) p.auto[q] = 0;
      if (q === 'cle') { p.cle = el.value; const al = devinerAliment(l.ligne.formule, box._rs.ateliers.find((x) => x.cle === p.cle)); p.aliment = al ? String(al.id) : ''; p.auto = Object.assign({}, p.auto, { cle: 0, aliment: al ? 1 : 0 }); const reste = r2((l.ligne.kg - placeKg(l)) / l.poids_sac); if (p.cle && !String(p.sacs).trim() && reste > 0) p.sacs = nb(reste); }
      if (q === 'aliment') p.aliment = el.value;
      if (q === 'sacs') p.sacs = el.value.trim();
      dessiner(box);
    });
    box.addEventListener('input', (ev) => {   // le reste suit pendant la frappe, sans redessiner sous les doigts
      const el = ev.target; if (!el.dataset || el.dataset.rs !== 'sacs') return;
      const { l, p } = de(el); p.sacs = el.value.trim();
      if (p.auto && p.auto.sacs) { p.auto.sacs = 0; const m = el.parentNode.querySelector('[data-rs-auto]'); if (m) m.remove(); }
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
    ouvrir(box, { lignes, ateliers, propositions }) { box._rs = { E: (lignes || []).map((l) => (l.genre === 'veto' ? etatVeto(l, propositions, ateliers || []) : etatInitial(l, propositions, ateliers || []))), ateliers: ateliers || [], rouge: [] }; brancher(box); dessiner(box); },
    lire(box) {
      const { E, ateliers } = box._rs, erreurs = verifier(E, ateliers);
      box._rs.rouge = erreurs; dessiner(box);
      return { ok: !erreurs.length, erreurs: erreurs.filter((e, k) => erreurs.findIndex((x) => x.i === e.i) === k).map((e) => e.msg), lignes: E.map((l) => l.deja ? { ligne_id: l.ligne.id, deja: true } : l.veto ? { ligne_id: l.ligne.id, cle: l.cle } : ({ ligne_id: l.ligne.id, poids_sac: l.poids_sac, parts: l.parts.map((p) => ({ cle: p.cle, aliment: p.aliment, sacs: num(p.sacs) })) })), deja: E.filter((l) => l.deja).map((l) => String(l.ligne.id)) };
    },
    // Le résumé à relire avant d'envoyer.
    resume(box) {
      const { E, ateliers } = box._rs;
      return E.map((l) => l.veto && !l.deja ? (() => { const a = ateliers.find((x) => x.cle === l.cle), info = infoVeto(l.ligne);
          return `<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div style="font-weight:800">${l.ligne.materiel ? '🧰' : '💊'} ${esc(l.ligne.formule)} : ${qteVeto(l.ligne)}</div><div style="margin-top:6px;font-size:13px">pour <b>${a ? esc(a.nom) : 'toute la ferme'}</b>${info ? `<div style="font-size:12px;color:var(--textm)">${esc(info)}</div>` : ''}</div></div>`; })() : l.deja ? `<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div style="font-weight:800;color:var(--textm)">🌾 ${esc(l.ligne.formule)} : déjà dans AGRI-X, pas envoyé</div></div>` : `<div style="padding:10px 0;border-bottom:1px solid var(--border)"><div style="font-weight:800">🌾 ${esc(l.ligne.formule)} : ${sacs(l.ligne.kg / l.poids_sac, l.poids_sac)}${l.poids_sac === 1 ? '' : ` de ${nb(l.poids_sac)} kg`}</div>
        ${l.parts.map((p) => { const a = ateliers.find((x) => x.cle === p.cle) || { nom: '', techniciens: [], aliments: [] }, al = a.aliments.find((x) => String(x.id) === p.aliment) || {};
          return `<div style="margin-top:6px;font-size:13px"><b>${sacs(num(p.sacs), l.poids_sac)}</b> pour <b>${esc(a.nom)}</b>, en « ${esc(al.nom || '')} »<div style="font-size:12px;color:var(--textm)">${a.techniciens.length ? 'À confirmer par ' + esc(a.techniciens.map((t) => t.nom).join(' ou ')) : 'À confirmer par le patron'}</div>${p.auto && (p.auto.cle || p.auto.aliment) ? `<div style="font-size:12px;font-weight:700;color:var(--goldd)">${p.auto.cle && p.auto.aliment ? 'Atelier et aliment proposés' : p.auto.cle ? 'Atelier proposé' : 'Aliment proposé'} par l'appli : vérifie.</div>` : ''}</div>`; }).join('')}</div>`).join('');
    },
    _pur: { etatVeto, infoVeto, devinerAtelier, devinerAliment, poidsPossibles, etatInitial, verifier, norm },
  };
  racine.RepSadari = RepSadari;
  if (typeof module !== 'undefined' && module.exports) module.exports = RepSadari;
})(typeof window !== 'undefined' ? window : globalThis);
