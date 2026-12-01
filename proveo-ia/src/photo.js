// ══════════════════════════════════════════════════
// ✨ PHOTO JOLIE — détourage du produit (DG 01/12/2026 : « comme ZONEO »)
//
// Même moteur que ZONEO : binding Cloudflare Images (wrangler.jsonc
// "images":{"binding":"IMAGES"}), aucun réglage de zone à activer.
// Le produit est découpé et posé au centre d'un carré blanc de 800 px.
// Gratuit jusqu'à 5 000 / mois ; au-delà, Cloudflare REFUSE (erreur 9422)
// au lieu de facturer — on le dit sans faire peur.
//
// L'appelant est sur un autre domaine (provenda.avifarmer.net) : l'image
// renvoyée porte donc les en-têtes CORS, comme le JSON.
// ══════════════════════════════════════════════════

async function authOk(jwt, env) {
  if (!jwt) return false;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` },
    });
    return r.ok;
  } catch (e) { return false; }
}

export async function handleDetourer(request, env, { json, cors }) {
  if (request.method !== 'POST') return json({ error: 'POST uniquement' }, 405);
  const jwt = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ error: 'Non connecté.' }, 401);
  if (!env.IMAGES) return json({ error: 'Détourage non configuré sur le serveur.' }, 503);
  if (!(await authOk(jwt, env))) return json({ error: 'Session expirée — reconnecte-toi.' }, 401);

  const buf = await request.arrayBuffer().catch(() => null);
  if (!buf || !buf.byteLength) return json({ error: 'Aucune image reçue.' }, 400);
  if (buf.byteLength > 8 * 1024 * 1024) return json({ error: 'Image trop lourde (8 Mo maximum).' }, 413);
  try {
    const out = await env.IMAGES.input(new Response(buf).body)
      .transform({ segment: 'foreground' })
      .transform({ width: 800, height: 800, fit: 'pad', background: '#FFFFFF' })
      .output({ format: 'image/jpeg', quality: 88 });
    const r = out.response();
    return new Response(r.body, { headers: { ...cors, 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
  } catch (e) {
    const m = String((e && e.message) || e);
    const quota = /9422/.test(m);
    return json({ error: quota
      ? 'Le quota de détourage du mois est atteint — garde la photo d\'origine, ça repart le 1er du mois.'
      : 'Le détourage a échoué (' + m.slice(0, 160) + ').' }, quota ? 429 : 502);
  }
}
