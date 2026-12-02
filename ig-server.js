/* ============================================================
   FlowPilot — servidor de webhook do Instagram
   - Recebe DMs e comentários da sua conta profissional (Graph API
     com Instagram Login, host graph.instagram.com).
   - Casa a mensagem/comentário com as palavras-chave do banco
     (as mesmas que você edita no painel) e responde:
       • DM  -> resposta direta
       • Comentário -> resposta privada no direct (comment-to-DM)
                        + resposta pública opcional no comentário
   - Config vem do Supabase (tabela bot_config), recarregada sozinha.
   Sem dependências externas (fetch + crypto nativos do Node 18+).
   ============================================================ */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT          = process.env.PORT || 3000;
const VERIFY_TOKEN  = process.env.IG_VERIFY_TOKEN;      // você inventa; usa igual na Meta
const IG_TOKEN      = process.env.IG_ACCESS_TOKEN;      // token da sua conta (painel da Meta)
const APP_SECRET    = process.env.IG_APP_SECRET;        // segredo do app (p/ validar assinatura)
const SUPA_URL      = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPA_KEY      = process.env.SUPABASE_ANON_KEY;
const PUBLIC_REPLY  = process.env.IG_COMMENT_PUBLIC_REPLY || 'Te mandei no direct! 💜';
const GRAPH         = 'https://graph.instagram.com/v21.0';
const REFRESH_MS    = Number(process.env.POLL_CONFIG_MS || 15000);

for (const [k, v] of Object.entries({ IG_VERIFY_TOKEN: VERIFY_TOKEN, IG_ACCESS_TOKEN: IG_TOKEN, SUPABASE_URL: SUPA_URL, SUPABASE_ANON_KEY: SUPA_KEY })) {
  if (!v) { console.error(`❌ Falta a variável ${k}.`); process.exit(1); }
}

/* ---------- config (Supabase) ---------- */
let config = { welcome: { text: '', buttons: [] }, fallback: '', keywords: [] };
async function supa(path, opts = {}) {
  const r = await fetch(`${SUPA_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
async function refreshConfig() {
  try {
    const rows = await supa('bot_config?id=eq.main&select=welcome,fallback,keywords');
    if (rows && rows[0]) config = { welcome: rows[0].welcome || {}, fallback: rows[0].fallback || '', keywords: rows[0].keywords || [] };
  } catch (e) { console.error('config:', e.message); }
}
async function logEvent(ev) { try { await supa('bot_events', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(ev) }); } catch {} }

/* ---------- matching ---------- */
function norm(s) { return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
function matchKw(text) {
  const t = norm(text);
  return config.keywords.find(k => (k.match === 'exact' ? t === norm(k.keyword) : t.includes(norm(k.keyword))));
}

/* ---------- Instagram Graph API ---------- */
async function igPost(path, body) {
  const r = await fetch(`${GRAPH}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${IG_TOKEN}` },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) console.error('IG erro:', JSON.stringify(d));
  return d;
}
// DM para um usuário (recipient por IGSID)
function sendDM(igsid, text) { return igPost('me/messages', { recipient: { id: igsid }, message: { text } }); }
// Resposta privada a um comentário (comment-to-DM)
function privateReply(commentId, text) { return igPost('me/messages', { recipient: { comment_id: commentId }, message: { text } }); }
// Resposta pública no próprio comentário
function publicReply(commentId, text) { return igPost(`${commentId}/replies`, { message: text }); }

/* ---------- tratadores ---------- */
async function onMessage(igsid, text) {
  const hit = matchKw(text);
  const reply = hit ? hit.reply : config.fallback;
  if (reply) await sendDM(igsid, reply.replace(/{nome}/g, ''));
  logEvent({ chat_id: String(igsid), kind: hit ? 'keyword' : 'fallback', matched: hit ? hit.keyword : null, text_in: text });
}
async function onComment(commentId, text, fromId) {
  const hit = matchKw(text);
  if (!hit) return; // sem palavra casando, não faz nada no comentário
  // manda a resposta no direct (comment-to-DM)
  await privateReply(commentId, (hit.reply || '').replace(/{nome}/g, ''));
  // e responde publicamente no comentário, se configurado
  if (PUBLIC_REPLY) await publicReply(commentId, PUBLIC_REPLY);
  logEvent({ chat_id: String(fromId || ''), kind: 'comment', matched: hit.keyword, text_in: text });
}

/* ---------- webhook ---------- */
function verifySignature(raw, header) {
  if (!APP_SECRET) return true; // se não configurou o segredo, não valida (menos seguro)
  if (!header) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(header)); } catch { return false; }
}

function handleEvent(body) {
  // Instagram manda entry[].messaging[] (DMs) e entry[].changes[] (comentários)
  for (const entry of body.entry || []) {
    for (const m of entry.messaging || []) {
      if (m.message && m.message.text && !m.message.is_echo) onMessage(m.sender.id, m.message.text);
    }
    for (const ch of entry.changes || []) {
      if (ch.field === 'comments' && ch.value && ch.value.text) {
        onComment(ch.value.id, ch.value.text, ch.value.from && ch.value.from.id);
      }
    }
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://x`);

  // verificação do webhook (GET)
  if (req.method === 'GET' && url.pathname === '/webhook') {
    if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === VERIFY_TOKEN) {
      res.writeHead(200); return res.end(url.searchParams.get('hub.challenge'));
    }
    res.writeHead(403); return res.end('forbidden');
  }

  // recebimento de eventos (POST)
  if (req.method === 'POST' && url.pathname === '/webhook') {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      if (!verifySignature(raw, req.headers['x-hub-signature-256'])) { res.writeHead(401); return res.end('bad signature'); }
      res.writeHead(200); res.end('EVENT_RECEIVED'); // responde rápido; processa depois
      try { handleEvent(JSON.parse(raw)); } catch (e) { console.error('parse:', e.message); }
    });
    return;
  }

  // health check
  if (url.pathname === '/health' || url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', keywords: config.keywords.length }));
  }
  res.writeHead(404); res.end();
});

(async () => {
  await refreshConfig();
  setInterval(refreshConfig, REFRESH_MS);
  server.listen(PORT, () => console.log(`🌐 Instagram webhook em :${PORT}/webhook · ${config.keywords.length} palavra(s)-chave`));
})();
