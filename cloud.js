/* cloud.js — camada Supabase do ZAMP
   Carregamento inicial, autosave (diff por campo), tempo real, presença e autenticação opcional.
   Nenhum dado é guardado em localStorage ou IndexedDB. A sessão de login (opcional) usa cookie. */
const CFGENV = window.APP_CONFIG || {};
var CLOUD = { sb: null, session: null, profile: null, CID: 'c' + Math.random().toString(36).slice(2, 10) };
const J = JSON.stringify, jp = JSON.parse;
function canon(v) { if (Array.isArray(v)) return v.map(canon); if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach(k => o[k] = canon(v[k])); return o } return v }
const CJ = v => J(canon(v));
const sy = t => { const e = document.getElementById('sy'); if (e) e.textContent = t };
const stamp = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const bkey = b => nn(b.bkn || b.nome) || 'X';
const chk = r => { if (r && r.error) throw r.error; return r };
async function batch(a, n, f) { for (let i = 0; i < a.length; i += n) await f(a.slice(i, i + n)) }
const uniqueLast = (rows, key) => { const m = new Map(); rows.forEach(r => m.set(key(r), r)); return [...m.values()] };
async function fetchAll(t, order = 'id') { let out = [], i = 0; for (;;) { const { data, error } = await CLOUD.sb.from(t).select('*').order(order).range(i, i + 999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; i += 1000 } return out }

/* sessão de login em cookie (sem localStorage) */
const cookieStore = {
  getItem(k) { const p = []; for (let i = 0; ; i++) { const m = document.cookie.match(new RegExp('(?:^|; )' + k + '_' + i + '=([^;]*)')); if (!m) break; p.push(m[1]) } return p.length ? decodeURIComponent(p.join('')) : null },
  setItem(k, v) { this.removeItem(k); const e = encodeURIComponent(v); for (let i = 0; i * 3000 < e.length; i++) document.cookie = k + '_' + i + '=' + e.slice(i * 3000, (i + 1) * 3000) + ';path=/;max-age=2592000;SameSite=Lax' + (location.protocol === 'https:' ? ';Secure' : '') },
  removeItem(k) { for (let i = 0; i < 8; i++) document.cookie = k + '_' + i + '=;path=/;max-age=0' }
};

/* ---------- conversão linha <-> banco ---------- */
const rowToDb = r => ({ id: r.id, loja_id: r.st, n: r.n || 0, dados: jp(J(r)), atualizado_por: CLOUD.CID });
const dbToRow = d => ({ ...d.dados, id: d.id, st: d.loja_id, n: d.n });
const diffObj = (o, last) => { const d = {}; for (const k in o) if (CJ(o[k]) !== CJ(last[k])) d[k] = o[k]; for (const k in last) if (!(k in o)) d[k] = ''; return d };

var LASTR = new Map(), LASTB = new Map(), LASTC = new Map(), LASTK = new Map(), LASTL = {}, LASTM = '', LASTCF = '', HID = new Set(), ST0 = 0, RUN = false, RERUN = false, REM = 0, DEFER = false;
const metaObj = () => ({ cus: CUS, order: ORDER, tpl: TPLO, marcas: MARCAS, bm: BM });
function setMeta(m) { CUS = m.cus || []; ORDER = m.order || []; TPLO = m.tpl || {}; if (m.marcas) Object.assign(MARCAS, m.marcas); BM = m.bm || [] }
const cocaRest = s => { const { docs, ...rest } = s; return rest };

/* ---------- carga inicial ---------- */
function hydrate(q) {
  const [pe, lo, co, ck, st, cf, hi] = q;
  if (pe.length) { R = pe.map(dbToRow).sort((a, b) => (a.n || 0) - (b.n || 0)); RM = new Map(R.map(r => [r.id, r])); SEQ = R.reduce((m, r) => Math.max(m, r.n || 0), 0); LASTR = new Map(R.map(r => [r.id, CJ(r)])) }
  BL = lo.map(d => d.dados); lo.forEach(d => LASTB.set(d.id, CJ(d.dados)));
  const lists = {}; st.forEach(x => { if (x.ativo) (lists[x.lista] = lists[x.lista] || []).push(x.valor) });
  for (const k in lists) { L[k] = lists[k]; LASTL[k] = CJ(lists[k]) }
  cf.forEach(x => { if (x.chave === 'meta') { setMeta(x.valor); LASTM = CJ(x.valor) } if (x.chave === 'coca_cfg') { ZC.get().cfg = x.valor; LASTCF = CJ(x.valor) } });
  const c = ZC.get();
  if (co.length) {
    c.stores = co.map(d => { const s = ZC.mk({}); Object.assign(s, d.dados, { id: d.id }); LASTC.set(d.id, CJ(cocaRest(s))); return s });
    ck.forEach(x => { const s = c.stores.find(y => y.id === x.coca_id); if (s) { s.docs[x.chave] = x.dados; LASTK.set(x.id, CJ(x.dados)) } });
  }
  H = []; c.hist = [];
  hi.forEach(h => { HID.add(h.id); const e = { t: new Date(h.ts).toLocaleString('pt-BR'), u: h.usuario, l: h.loja, c: h.categoria, k: h.campo, a: h.antes, b: h.depois, _s: 1 }; (h.modulo === 'coca' ? c.hist : H).push(e) });
  ZC.set(c); dirty.clear(); gone.clear(); FV++; DV++; FK = '';
  return pe.length + co.length + lo.length > 0;
}

/* ---------- autosave ---------- */
async function pushPend() {
  const sb = CLOUD.sb, cur = new Map(R.map(r => [r.id, CJ(r)])), ins = [], pat = [], del = [];
  cur.forEach((s, id) => { const l = LASTR.get(id); if (l === undefined) ins.push(RM.get(id)); else if (l !== s) { const d = diffObj(RM.get(id), jp(l)); if (Object.keys(d).length) pat.push({ id, patch: d }) } });
  LASTR.forEach((_, id) => { if (!cur.has(id)) del.push(id) });
  await batch(ins, 300, async a => chk(await sb.from('pendencias').upsert(uniqueLast(a.map(rowToDb), r => r.id), { onConflict: 'id' })));
  await batch(pat, 200, async a => chk(await sb.rpc('patch_dados', { p_tabela: 'pendencias', p: a, p_user: CLOUD.CID })));
  await batch(del, 200, async a => chk(await sb.from('pendencias').delete().in('id', a)));
  cur.forEach((s, id) => LASTR.set(id, s)); del.forEach(id => LASTR.delete(id));
}
async function pushBase() {
  const sb = CLOUD.sb, ch = [], latest = new Map();
  BL.forEach(b => latest.set(bkey(b), b));
  latest.forEach((b, k) => { const x = CJ(b); if (LASTB.get(k) !== x) ch.push([k, b, x]) });
  await batch(ch, 300, async a => {
    const rows = uniqueLast(a.map(([k, b]) => ({ id: k, dados: jp(J(b)), atualizado_por: CLOUD.CID })), r => r.id);
    chk(await sb.from('lojas').upsert(rows, { onConflict: 'id' }));
  });
  ch.forEach(([k, , x]) => LASTB.set(k, x));
}
async function pushCoca() {
  const sb = CLOUD.sb, c = ZC.get(), ins = [], pat = [], del = [], cks = [];
  c.stores.forEach(s => { const r = cocaRest(s), x = CJ(r), l = LASTC.get(s.id); if (l === undefined) ins.push([s.id, r, x]); else if (l !== x) { const d = diffObj(r, jp(l)); if (Object.keys(d).length) pat.push({ id: s.id, patch: d, x }) }
    for (const k in (s.docs || {})) { const id = s.id + ':' + k, y = CJ(s.docs[k]); if (LASTK.get(id) !== y) cks.push([id, s.id, k, s.docs[k], y]) } });
  LASTC.forEach((_, id) => { if (!c.stores.some(s => s.id === id)) del.push(id) });
  await batch(ins, 200, async a => chk(await sb.from('coca_cola').upsert(uniqueLast(a.map(([id, r]) => ({ id, dados: jp(J(r)), atualizado_por: CLOUD.CID })), r => r.id), { onConflict: 'id' })));
  await batch(pat, 200, async a => chk(await sb.rpc('patch_dados', { p_tabela: 'coca_cola', p: a.map(({ id, patch }) => ({ id, patch })), p_user: CLOUD.CID })));
  await batch(del, 200, async a => chk(await sb.from('coca_cola').delete().in('id', a)));
  await batch(cks, 300, async a => chk(await sb.from('checklists').upsert(uniqueLast(a.map(([id, cid, k, d]) => ({ id, coca_id: cid, chave: k, dados: jp(J(d)), atualizado_por: CLOUD.CID })), r => r.id), { onConflict: 'id' })));
  ins.forEach(([id, , x]) => LASTC.set(id, x)); pat.forEach(p => LASTC.set(p.id, p.x)); del.forEach(id => { LASTC.delete(id); [...LASTK.keys()].forEach(k => k.startsWith(id + ':') && LASTK.delete(k)) }); cks.forEach(([id, , , , y]) => LASTK.set(id, y));
}
async function pushMisc() {
  const sb = CLOUD.sb;
  for (const k in L) { const x = CJ(L[k]); if (LASTL[k] !== x) { chk(await sb.rpc('replace_lista', { p_lista: k, p_valores: L[k] })); LASTL[k] = x } }
  const m = CJ(metaObj()); if (m !== LASTM) { chk(await sb.from('config').upsert({ chave: 'meta', valor: jp(J(metaObj())) })); LASTM = m }
  const c = ZC.get(), cf = CJ(c.cfg || {}); if (cf !== LASTCF) { chk(await sb.from('config').upsert({ chave: 'coca_cfg', valor: jp(J(c.cfg || {})) })); LASTCF = cf }
  const rows = [], mark = [];
  H.filter(h => !h._s).slice(0, 1500).forEach(h => { mark.push(h); rows.push({ modulo: 'geral', usuario: h.u, loja: h.l, categoria: h.c, campo: h.k, antes: String(h.a ?? ''), depois: String(h.b ?? '') }) });
  c.hist.filter(h => !h._s).slice(0, 1500).forEach(h => { mark.push(h); rows.push({ modulo: 'coca', usuario: h.u, loja: h.l, categoria: '', campo: h.k, antes: String(h.a ?? ''), depois: String(h.b ?? '') }) });
  await batch(rows, 200, async a => { const r = chk(await sb.from('historico').insert(a).select('id')); (r.data || []).forEach(x => HID.add(x.id)) });
  mark.forEach(h => h._s = 1);
}
async function syncPush() {
  if (!CLOUD.sb || RO) return; if (RUN) { RERUN = true; return } RUN = true;
  try { await pushPend(); await pushBase(); await pushCoca(); await pushMisc(); sy('☁ Salvo ' + stamp()); window.onbeforeunload = null }
  catch (e) { console.error(e); sy('⚠ Falha ao salvar: ' + (e.message || e) + ' (nova tentativa)'); setTimeout(syncSched, 5000) }
  RUN = false; if (RERUN) { RERUN = false; syncSched() }
}
function syncSched() { if (!CLOUD.sb || RO) return; clearTimeout(ST0); sy('⏳ Salvando…'); window.onbeforeunload = () => 'Salvando alterações…'; ST0 = setTimeout(syncPush, 700) }

/* ---------- tempo real ---------- */
function rd(force) {
  clearTimeout(REM); REM = setTimeout(() => {
    try { updTot() } catch (e) { }
    const a = document.activeElement;
    if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName) && !a.dataset.f && a.id !== 'bq' && a.closest('#mn')) { DEFER = true; return }
    DEFER = false;
    if (MODE === 'coca') ZC.render(); else if (MODE === 'base') $('#mn').innerHTML = baseView(); else if (!force && $('#vw')) { FV++; paint(true); updTot() } else show();
  }, 250);
}
document.addEventListener('focusout', () => { if (DEFER) setTimeout(rd, 200) });
async function refetchLista(k) { const { data } = await CLOUD.sb.from('status').select('*').eq('lista', k).eq('ativo', true).order('ordem'); if (data) { const v = data.map(x => x.valor), x = CJ(v); if (LASTL[k] !== x) { L[k] = v; LASTL[k] = x; rd(true) } } }
function listen() {
  const sb = CLOUD.sb, ch = sb.channel('zamp', { config: { presence: { key: CLOUD.CID } } });
  const on = (t, f) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, p => { try { f(p) } catch (e) { console.error(t, e) } });
  on('pendencias', p => {
    if (p.eventType === 'DELETE') { const r = RM.get(p.old.id); if (r) { R.splice(R.indexOf(r), 1); RM.delete(p.old.id) } LASTR.delete(p.old.id); DV++; FV++; return rd() }
    const d = p.new; if (d.atualizado_por === CLOUD.CID) return;
    const n = dbToRow(d), r = RM.get(d.id), l = LASTR.has(d.id) ? jp(LASTR.get(d.id)) : {};
    if (!r) { R.push(n); RM.set(n.id, n); SEQ = Math.max(SEQ, n.n || 0) } else for (const k in n) if (CJ(n[k]) !== CJ(l[k])) r[k] = n[k];
    LASTR.set(d.id, CJ(n)); R.sort((a, b) => (a.n || 0) - (b.n || 0)); DV++; FV++; rd();
  });
  on('lojas', p => { if (p.eventType === 'DELETE') return; const d = p.new; if (d.atualizado_por === CLOUD.CID) return; const x = CJ(d.dados); if (LASTB.get(d.id) === x) return; LASTB.set(d.id, x); const i = BL.findIndex(b => bkey(b) === d.id); i < 0 ? BL.push(d.dados) : BL[i] = d.dados; rd() });
  on('coca_cola', p => {
    const c = ZC.get();
    if (p.eventType === 'DELETE') { const i = c.stores.findIndex(s => s.id === p.old.id); if (i >= 0) c.stores.splice(i, 1); LASTC.delete(p.old.id); return rd() }
    const d = p.new; if (d.atualizado_por === CLOUD.CID) return; const i = c.stores.findIndex(s => s.id === d.id);
    if (i >= 0) { if (CJ(cocaRest(c.stores[i])) !== LASTC.get(d.id)) return; Object.assign(c.stores[i], d.dados) } else { const s = ZC.mk({}); Object.assign(s, d.dados, { id: d.id }); c.stores.push(s) }
    LASTC.set(d.id, CJ(d.dados)); rd();
  });
  on('checklists', p => { if (p.eventType === 'DELETE') return; const d = p.new; if (d.atualizado_por === CLOUD.CID) return; const s = ZC.get().stores.find(x => x.id === d.coca_id); if (!s) return; if (LASTK.has(d.id) && CJ(s.docs[d.chave]) !== LASTK.get(d.id)) return; s.docs[d.chave] = d.dados; LASTK.set(d.id, CJ(d.dados)); rd() });
  on('status', p => { const k = (p.new && p.new.lista) || (p.old && p.old.lista); if (k) refetchLista(k) });
  on('config', p => { if (p.eventType === 'DELETE') return; const d = p.new, x = CJ(d.valor); if (d.chave === 'meta' && x !== LASTM) { setMeta(d.valor); LASTM = x; rd(true) } if (d.chave === 'coca_cfg' && x !== LASTCF) { ZC.get().cfg = d.valor; LASTCF = x; rd() } });
  on('historico', p => { if (p.eventType !== 'INSERT' || HID.has(p.new.id)) return; const h = p.new; HID.add(h.id); const e = { t: new Date(h.ts).toLocaleString('pt-BR'), u: h.usuario, l: h.loja, c: h.categoria, k: h.campo, a: h.antes, b: h.depois, _s: 1 }; if (h.modulo === 'coca') ZC.get().hist.unshift(e); else H.unshift(e) });
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState(), nomes = Object.values(st).map(a => a[0] && a[0].nome).filter(Boolean), el = document.getElementById('on');
    if (el) { el.textContent = '👥 ' + nomes.length + ' online'; el.title = nomes.join(', ') }
  });
  ch.subscribe(async s => { if (s === 'SUBSCRIBED') { await ch.track({ nome: PF.user, perfil: PF.role }); sy(RO ? '👁 Somente visualização · ao vivo' : '☁ Conectado · salvamento automático') } if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') sy('⚠ Tempo real indisponível, recarregue a página') });
}

/* ---------- autenticação opcional ---------- */
function openAuth(req) {
  let d = document.getElementById('aud'); if (!d) { d = document.createElement('dialog'); d.id = 'aud'; document.body.appendChild(d) }
  d.innerHTML = `<div style="display:grid;gap:8px;min-width:290px"><h3 style="margin:0">Entrar</h3><p class="mu" style="margin:0">${req ? 'Login obrigatório para acessar.' : 'Opcional: identifique-se para registrar seu nome e perfil de acesso.'}</p><input id="au_e" type="email" placeholder="E-mail"><input id="au_p" type="password" placeholder="Senha (mín. 6)"><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="b p" id="au_in" type="button">Entrar</button><button class="b" id="au_up" type="button">Criar conta</button><button class="b" id="au_ml" type="button">Link por e-mail</button><a href="/senha.html" style="font-size:12px;color:var(--ac);align-self:center;text-decoration:none">Recuperar ou alterar senha</a>${req ? '' : '<button class="b" id="au_x" type="button">Fechar</button>'}</div><div class="mu" id="au_m"></div></div>`;
  const m = t => d.querySelector('#au_m').textContent = t, v = id => d.querySelector(id).value.trim(), sb = CLOUD.sb;
  d.querySelector('#au_in').onclick = async () => { const { error } = await sb.auth.signInWithPassword({ email: v('#au_e'), password: v('#au_p') }); error ? m(error.message) : location.reload() };
  d.querySelector('#au_up').onclick = async () => { const { data, error } = await sb.auth.signUp({ email: v('#au_e'), password: v('#au_p'), options: { emailRedirectTo: location.origin } }); if (error) m(error.message); else if (data.session) location.reload(); else m('Conta criada. Confirme o e-mail e depois entre.') };
  d.querySelector('#au_ml').onclick = async () => { const { error } = await sb.auth.signInWithOtp({ email: v('#au_e'), options: { emailRedirectTo: location.origin } }); m(error ? error.message : 'Link enviado. Abra o e-mail neste aparelho.') };
  const x = d.querySelector('#au_x'); if (x) x.onclick = () => d.close();
  if (req) d.addEventListener('cancel', e => e.preventDefault());
  d.showModal();
}
function authButton() {
  const b = document.getElementById('au'); if (!b) return;
  b.textContent = CLOUD.session ? '👤 ' + (CLOUD.profile && CLOUD.profile.nome || 'Conta') + ' · Sair' : '👤 Entrar';
  b.onclick = () => CLOUD.session ? ask('Sair da conta?', () => CLOUD.sb.auth.signOut().then(() => location.reload())) : openAuth(false);
}
function savePrefs() { if (CLOUD.sb && CLOUD.profile) CLOUD.sb.rpc('atualizar_meu_perfil', { p_nome: PF.user, p_prefs: { theme: PF.theme } }) }

/* ---------- entrada ---------- */
async function syncInit() {
  if (!CFGENV.SUPABASE_URL || !CFGENV.SUPABASE_ANON_KEY || !window.supabase) { RO = true; sy('⚠ Configure SUPABASE_URL e SUPABASE_ANON_KEY'); toast('Banco não configurado. Veja o README.', 'err'); return false }
  const sb = CLOUD.sb = supabase.createClient(CFGENV.SUPABASE_URL, CFGENV.SUPABASE_ANON_KEY, { auth: { storage: cookieStore, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const { data: { session } } = await sb.auth.getSession(); CLOUD.session = session;
  if (session) { const { data } = await sb.from('usuarios').select('*').eq('id', session.user.id).maybeSingle(); CLOUD.profile = data || { nome: session.user.email, perfil: 'Consulta', ativo: true, prefs: {} } }
  authButton();
  if (CFGENV.REQUIRE_AUTH && !session) { RO = true; sy('🔒 Login obrigatório'); openAuth(true); return false }
  if (CLOUD.profile) { PF.user = CLOUD.profile.nome || CLOUD.profile.email || PF.user; if (ROLES.includes(CLOUD.profile.perfil)) PF.role = CLOUD.profile.perfil; if (CLOUD.profile.prefs && CLOUD.profile.prefs.theme) PF.theme = CLOUD.profile.prefs.theme; RO = CLOUD.profile.ativo === false || CLOUD.profile.perfil === 'Consulta' }
  else { PF.user = 'Convidado ' + CLOUD.CID.slice(-3); RO = CFGENV.ANON_READONLY === true }
  try {
    const T = p => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('tempo esgotado')), 20000))]);
    const q = await T(Promise.all([fetchAll('pendencias'), fetchAll('lojas'), fetchAll('coca_cola'), fetchAll('checklists'), fetchAll('status', 'lista'), fetchAll('config', 'chave'),
      sb.from('historico').select('*').order('ts', { ascending: false }).limit(1500).then(r => chk(r).data)]));
    const had = hydrate(q); listen(); sy(RO ? '👁 Somente visualização · ao vivo' : '☁ Conectado · salvamento automático'); return had;
  } catch (e) { console.error(e); RO = true; sy('⚠ Sem conexão com o banco'); toast('Erro ao carregar do Supabase: ' + (e.message || e), 'err'); return true }
}
