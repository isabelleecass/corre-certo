/* Corre Certo — camada de dados
   - Cópia local em IndexedDB: o app abre na hora e funciona sem internet.
   - Com o Supabase configurado (config.js), sincroniza com a nuvem.
   - Fila offline: o que foi salvo sem sinal fica guardado e é enviado quando
     a internet volta (evento "online", ao abrir o app e ao voltar pra ele).
   - Conflito: ganha o registro com atualizado_em mais recente. O banco garante
     isso (trigger em supabase/schema.sql) e a cópia local segue a mesma regra. */

const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';

const CFG = window.CORRE_CONFIG || {};
const configurado = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
const LOCAL = 'local'; // conta usada quando não tem login (ou antes do primeiro login)
const CAMPOS_DIA = ['ganho', 'horas', 'entregas', 'gas', 'comida', 'outros'];
const CAMPOS_CFG = ['meta', 'folgas', 'ferias', 'lembrete', 'fixos', 'pagos', 'nome', 'boas_vindas_em', 'tanque', 'tanques_semana', 'margem_comida', 'ultimo_fechamento', 'reserva_mov', 'reserva_meta'];

const agora = () => new Date().toISOString();
const ms = t => Date.parse(t || 0) || 0;
const num = v => (v === '' || v == null) ? null : (parseFloat(String(v).replace(',', '.')) || 0);
const inteiro = v => { const x = num(v); return x == null ? null : Math.round(x); };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Link de "Esqueci a senha" que voltou com erro (vencido ou já usado): guarda a mensagem e limpa o endereço
let erroLink = '';
{
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('error_description') || h.get('error_code')) {
    erroLink = /expired|invalid/i.test(h.get('error_code') + ' ' + h.get('error_description'))
      ? 'Esse link de trocar a senha venceu ou já foi usado. Pede outro em "Esqueci a senha".'
      : 'Não deu pra usar o link: ' + (h.get('error_description') || h.get('error_code')).replace(/\+/g, ' ');
    history.replaceState(null, '', location.pathname + location.search);
  }
}
let recuperando = false; // abriu pelo link do e-mail: mostra a tela "Nova senha"

/* ===== IndexedDB ===== */
let db;
function abrirDB() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('corre-certo', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('contas');                  // id da conta → { config, dias }
      r.result.createObjectStore('fila', { keyPath: 'chave' }); // o que falta enviar
      r.result.createObjectStore('meta');                    // sessão, escolhas, etc.
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}
function pedido(store, modo, fn) {
  return new Promise((ok, erro) => {
    const t = db.transaction(store, modo);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r ? r.result : undefined);
    t.onerror = t.onabort = () => erro(t.error);
  });
}
const idb = {
  get: (st, k) => pedido(st, 'readonly', s => s.get(k)),
  all: st => pedido(st, 'readonly', s => s.getAll()),
  put: (st, v, k) => pedido(st, 'readwrite', s => (k === undefined ? s.put(v) : s.put(v, k))),
  del: (st, k) => pedido(st, 'readwrite', s => s.delete(k))
};

/* ===== Formatos ===== */
// Mesmo formato pra registro local e vindo do servidor (a ordem das chaves importa pra comparar)
function fazDia(r, ts) {
  const d = { data: String(r.data).slice(0, 10) };
  CAMPOS_DIA.forEach(k => d[k] = k === 'entregas' ? inteiro(r[k]) : num(r[k]));
  d.atualizado_em = ts ?? r.atualizado_em;
  return d;
}
function fazConfig(c, ts) {
  const o = {};
  CAMPOS_CFG.forEach(k => o[k] = c[k] === undefined ? null : structuredClone(c[k]));
  o.atualizado_em = ts ?? c.atualizado_em;
  return o;
}
// Linhas pro banco
const linhaDia = (uid, d) => ({ user_id: uid, ...fazDia(d) });
// Dia do vencimento: 1 a 31, ou null (sem vencimento, ex.: caixinha da moto)
const diaVenc = d => { const x = parseInt(d, 10); return x >= 1 && x <= 31 ? x : null; };
// pagos: { '2026-12': { '<id da conta>': '2026-12-08' } }, só com formatos válidos
const limpaPagos = p => {
  const out = {};
  if (!p || typeof p !== 'object') return out;
  for (const [ym, contas] of Object.entries(p)) {
    if (!/^\d{4}-\d{2}$/.test(ym) || !contas || typeof contas !== 'object') continue;
    const m = {};
    for (const [id, data] of Object.entries(contas)) if (/^\d{4}-\d{2}-\d{2}$/.test(data)) m[String(id)] = data;
    if (Object.keys(m).length) out[ym] = m;
  }
  return out;
};
const limpaMov = m => (Array.isArray(m) ? m : []).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.data) && (x.tipo === 'entrada' || x.tipo === 'saida') && num(x.valor) > 0)
  .map(x => ({ id: String(x.id ?? ''), data: x.data, valor: num(x.valor), tipo: x.tipo, motivo: String(x.motivo ?? '').slice(0, 80),
    ...(x.conta != null ? { conta: String(x.conta) } : {}), ...(/^\d{4}-\d{2}$/.test(x.ym || '') ? { ym: x.ym } : {}) }));
const linhaConfig = (uid, c) => ({
  user_id: uid,
  meta: num(c.meta) ?? 0,
  folgas: inteiro(c.folgas) ?? 0,
  ferias: inteiro(c.ferias) ?? 0,
  lembrete: !!c.lembrete,
  // Custos do corre previstos (null = usa o padrão do app)
  tanque: num(c.tanque),
  tanques_semana: num(c.tanques_semana),
  margem_comida: num(c.margem_comida),
  // Último mês com a tela de fechamento vista ('AAAA-MM')
  // Reserva acumulada: movimentações (entrada = "Separei", saída = "Usei") e a meta (null = 3× as contas)
  reserva_mov: limpaMov(c.reserva_mov),
  reserva_meta: num(c.reserva_meta),
  ultimo_fechamento: /^\d{4}-\d{2}$/.test(c.ultimo_fechamento || '') ? c.ultimo_fechamento : null,
  fixos: (c.fixos || []).map(f => ({ id: f.id, grupo: f.grupo, nome: f.nome ?? '', valor: num(f.valor), dia: diaVenc(f.dia) })),
  pagos: limpaPagos(c.pagos),
  // nome: null = config de antes das boas-vindas; '' = passou pelas boas-vindas sem dizer o nome
  nome: typeof c.nome === 'string' ? c.nome.trim().slice(0, 40) : null,
  boas_vindas_em: c.boas_vindas_em && !isNaN(Date.parse(c.boas_vindas_em)) ? new Date(c.boas_vindas_em).toISOString() : null,
  atualizado_em: c.atualizado_em
});
// Junta duas cópias: em cada dia (e na config) fica o atualizado_em mais recente.
// Empate: fica o de "a" (a cópia local), pra não apagar o que está sendo digitado.
function junta(a, b) {
  const dias = new Map((a.dias || []).map(d => [d.data, d]));
  for (const d of b.dias || []) {
    const x = dias.get(d.data);
    if (!x || ms(d.atualizado_em) > ms(x.atualizado_em)) dias.set(d.data, d);
  }
  let config = a.config || null;
  if (b.config && (!config || ms(b.config.atualizado_em) > ms(config.atualizado_em))) config = b.config;
  return { config, dias: [...dias.values()].sort((x, y) => x.data.localeCompare(y.data)) };
}

/* ===== Estado ===== */
let sb = null;          // cliente do Supabase (depois que carregou)
let sessao = null;      // { userId, email }
let vendo = LOCAL;      // conta que está na tela
let donos = [];         // contas que me deram acesso de leitura
let estado = { config: null, dias: [] };
let naFila = 0, semSinal = false, erroSync = '';
let sincronizou = false; // já terminou uma sincronização (com ou sem sucesso) desde o login/abertura
let nomes = {};          // id do dono → nome (pros botões "Do Vinicius")
const ouvintes = new Set();
const avisa = tipo => ouvintes.forEach(f => { try { f(tipo); } catch (e) { console.error(e); } });

async function carregaConta() {
  const c = (await idb.get('contas', vendo)) || {};
  estado = { config: c.config || null, dias: c.dias || [] };
}
const gravaConta = () => idb.put('contas', { config: estado.config, dias: estado.dias }, vendo);
async function contaFila() {
  naFila = sessao ? (await idb.all('fila')).filter(i => i.conta === sessao.userId).length : 0;
}
async function escolheVendo() {
  const v = await idb.get('meta', 'vendo:' + sessao.userId);
  if (v && (v === sessao.userId || donos.includes(v))) return v;
  return donos[0] || sessao.userId; // quem tem acesso a alguém abre direto no corre dele
}
function enfileira(tabela, conta, linha) {
  const chave = tabela === 'config' ? `config:${conta}` : `dias:${conta}:${linha.data}`;
  return idb.put('fila', { chave, tabela, conta, linha }); // mesma chave = substitui (fica só o último)
}

/* ===== Abrir ===== */
async function abrir() {
  db = await abrirDB();
  await migrarLocalStorage();
  if (configurado) {
    sessao = (await idb.get('meta', 'sessao')) || null;
    if (sessao) {
      donos = (await idb.get('meta', 'donos:' + sessao.userId)) || [];
      nomes = (await idb.get('meta', 'nomes:' + sessao.userId)) || {};
      vistosPendentes = new Set((await idb.get('meta', 'vistos:' + sessao.userId)) || []);
      vendo = await escolheVendo();
    }
  }
  await carregaConta();
  await contaFila();
  ligaEventos();
}

// Dados da versão antiga (localStorage) viram a conta "local"; no primeiro login vão pra nuvem
async function migrarLocalStorage() {
  if (await idb.get('meta', 'migrado')) return;
  let velho = null;
  try { velho = JSON.parse(localStorage.getItem('corre-certo-v1')); } catch (e) {}
  if (velho) {
    const ts = agora();
    await idb.put('contas', {
      config: fazConfig(velho, ts),
      dias: (velho.dias || []).filter(d => d && d.data).map(d => fazDia(d, ts))
    }, LOCAL);
  }
  await idb.put('meta', true, 'migrado'); // o localStorage antigo fica lá como cópia de segurança
}

/* ===== Conectar ao Supabase ===== */
let conectando = null;
function conectar() {
  if (!configurado) return Promise.resolve();
  if (sb) return Promise.resolve();
  return conectando ||= (async () => {
    try {
      const { createClient } = await import(SUPABASE_ESM);
      sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'corre-certo-auth' }
      });
    } catch (e) {
      // Sem internet e sem a biblioteca guardada: segue offline e tenta de novo quando voltar
      conectando = null;
      semSinal = true;
      avisa('status');
      return;
    }
    sb.auth.onAuthStateChange((ev, s) => setTimeout(async () => {
      // Abriu pelo link de "Esqueci a senha": já entra na conta e pede a senha nova
      if (ev === 'PASSWORD_RECOVERY' && s) { recuperando = true; await aplicaSessao(s); avisa('conta'); return; }
      if (ev === 'SIGNED_OUT') aplicaSessao(null);
      else if (s) aplicaSessao(s);
      // Abriu sem sessão válida: só desloga se tiver internet (offline o token pode só ter vencido)
      else if (ev === 'INITIAL_SESSION' && navigator.onLine) aplicaSessao(null);
    }, 0));
    avisa('status');
  })();
}

async function aplicaSessao(s) {
  if (!s) {
    if (!sessao) return;
    sessao = null; donos = []; nomes = {}; vendo = LOCAL; sincronizou = false; recados = []; vistosPendentes = new Set();
    await idb.del('meta', 'sessao');
    await carregaConta(); await contaFila();
    avisa('conta');
    return;
  }
  const novo = { userId: s.user.id, email: s.user.email };
  const trocou = !sessao || sessao.userId !== novo.userId;
  sessao = novo;
  await idb.put('meta', sessao, 'sessao');
  if (trocou) {
    sincronizou = false; // conta nova neste aparelho: espera a nuvem antes de decidir as boas-vindas
    await adotarLocal();
    donos = (await idb.get('meta', 'donos:' + sessao.userId)) || [];
    nomes = (await idb.get('meta', 'nomes:' + sessao.userId)) || {};
    vendo = await escolheVendo();
    recados = []; vistosPendentes = new Set((await idb.get('meta', 'vistos:' + sessao.userId)) || []);
    await carregaConta(); await contaFila();
    avisa('conta');
  }
  sincronizar();
}

// Primeiro login neste aparelho: o que estava só no aparelho vai pra conta (e pra nuvem)
async function adotarLocal() {
  const local = await idb.get('contas', LOCAL);
  if (!local || (!local.config && !(local.dias || []).length)) return;
  const minha = (await idb.get('contas', sessao.userId)) || { config: null, dias: [] };
  await idb.put('contas', junta(minha, local), sessao.userId);
  if (local.config) await enfileira('config', sessao.userId, local.config);
  for (const d of local.dias || []) await enfileira('dias', sessao.userId, d);
  await idb.del('contas', LOCAL);
}

/* ===== Salvar ===== */
async function salvarDia(reg) {
  if (dados.soLeitura) return;
  const d = fazDia(reg, agora());
  estado.dias = estado.dias.filter(x => x.data !== d.data).concat(d).sort((x, y) => x.data.localeCompare(y.data));
  await gravaConta();
  if (sessao) {
    await enfileira('dias', sessao.userId, d);
    await contaFila(); avisa('status');
    sincronizarLogo(0);
  }
}
async function salvarConfig(c) {
  if (dados.soLeitura) return;
  estado.config = fazConfig(c, agora());
  await gravaConta();
  if (sessao) {
    await enfileira('config', sessao.userId, estado.config);
    await contaFila(); avisa('status');
    sincronizarLogo(1500); // espera parar de digitar
  }
}

/* ===== Sincronizar ===== */
function falha(error, status) {
  const msg = error?.message || String(error);
  const e = new Error(msg);
  e.status = status;
  e.rede = !navigator.onLine || !status || /fetch|network|load failed|internet/i.test(msg);
  return e;
}

let timer = null;
function sincronizarLogo(espera) { clearTimeout(timer); timer = setTimeout(sincronizar, espera); }

let rodando = null, denovo = false;
function sincronizar() {
  if (!configurado || !sessao) return Promise.resolve();
  if (!sb) return conectar();          // a sessão vem pelo onAuthStateChange, que chama de novo
  if (rodando) { denovo = true; return rodando; }
  rodando = (async () => {
    do {
      denovo = false;
      try {
        if (!navigator.onLine) throw falha('offline', 0);
        await enviarFila();
        await atualizaDonos();
        await puxar(vendo);
        await puxarRecados();
        semSinal = false;
      } catch (e) {
        if (e.rede) semSinal = true;
        else { erroSync = 'Não deu pra sincronizar agora. Tenta de novo daqui a pouco.'; console.warn(e); }
      }
      await contaFila();
      if (!naFila && !semSinal) erroSync = '';
      sincronizou = true;
      avisa('status');
    } while (denovo);
  })().finally(() => { rodando = null; });
  return rodando;
}

async function enviarFila() {
  const itens = (await idb.all('fila')).filter(i => i.conta === sessao.userId);
  for (const it of itens) {
    const linha = it.tabela === 'dias' ? linhaDia(it.conta, it.linha) : linhaConfig(it.conta, it.linha);
    const { error, status } = await sb.from(it.tabela).upsert(linha, { onConflict: it.tabela === 'dias' ? 'user_id,data' : 'user_id' });
    if (error) {
      const e = falha(error, status);
      if (status === 401) sb.auth.refreshSession().catch(() => {});
      if (e.rede || status === 401 || status >= 500) throw e; // tenta de novo depois
      // Recusado de vez (dado inválido, sem permissão): tira da fila pra não travar o resto
      console.warn('Lançamento recusado pelo servidor', it, error);
      erroSync = 'Um lançamento foi recusado pelo servidor.';
      await idb.del('fila', it.chave);
      continue;
    }
    // Só tira da fila se não mudou enquanto enviava
    const atual = await idb.get('fila', it.chave);
    if (atual && atual.linha.atualizado_em === it.linha.atualizado_em) await idb.del('fila', it.chave);
  }
}

async function atualizaDonos() {
  const { data, error, status } = await sb.from('acesso').select('dono_id').eq('leitor_id', sessao.userId);
  if (error) throw falha(error, status);
  const novos = data.map(r => r.dono_id).sort();
  if (novos.length) {
    // Nome de cada dono (a config dele, que o leitor pode ler)
    const r = await sb.from('config').select('user_id, nome').in('user_id', novos);
    if (!r.error) {
      const n = Object.fromEntries(r.data.map(x => [x.user_id, x.nome || '']));
      if (!igual(n, nomes)) { nomes = n; await idb.put('meta', nomes, 'nomes:' + sessao.userId); avisa('dados'); }
    }
  }
  if (igual(novos, donos)) return;
  donos = novos;
  await idb.put('meta', donos, 'donos:' + sessao.userId);
  const antes = vendo;
  vendo = await escolheVendo();
  if (vendo !== antes) await carregaConta();
  avisa('conta');
}

/* ===== Recados (quem acompanha → dono) ===== */
// Dono: recados ainda não vistos. Leitor: o último recado que ele deixou pro dono que está vendo.
let recados = [], vistosPendentes = new Set();
async function puxarRecados() {
  // "Vi" tocado sem internet: manda agora
  for (const id of [...vistosPendentes]) {
    const { error, status } = await sb.from('recados').update({ visto_em: agora() }).eq('id', id);
    if (!error) vistosPendentes.delete(id);
    else if (falha(error, status).rede) throw falha(error, status);
    else vistosPendentes.delete(id);
  }
  await idb.put('meta', [...vistosPendentes], 'vistos:' + sessao.userId);
  const conta = vendo;
  const q = sb.from('recados').select('id, dono_id, leitor_id, texto, criado_em, visto_em').eq('dono_id', conta);
  const { data, error, status } = conta === sessao.userId ? await q : await q.eq('leitor_id', sessao.userId);
  if (error) { if (falha(error, status).rede) throw falha(error, status); return; } // tabela ainda não criada: sem recados
  if (conta !== vendo) return;
  const ord = data.map(r => ({ ...r, id: Number(r.id) })).sort((a, b) => Date.parse(a.criado_em) - Date.parse(b.criado_em));
  const novo = conta === sessao.userId ? ord.filter(r => !r.visto_em && !vistosPendentes.has(r.id)) : ord.slice(-1);
  if (igual(novo, recados)) return;
  recados = novo;
  avisa('dados');
}
async function deixarRecado(texto) {
  const t = String(texto || '').trim().slice(0, 140);
  if (!t) throw new Error('Escreve o recado.');
  await conectar();
  if (!sb || !sessao || vendo === sessao.userId) throw new Error('Precisa de internet pra mandar o recado.');
  const { error, status } = await sb.from('recados').insert({ dono_id: vendo, leitor_id: sessao.userId, texto: t });
  if (error) throw new Error(falha(error, status).rede ? 'Sem internet. Tenta de novo quando tiver sinal.' : 'Não deu pra mandar o recado: ' + error.message);
  await puxarRecados().catch(() => {});
}
async function marcarVisto(id) {
  recados = recados.filter(r => r.id !== id);
  vistosPendentes.add(id);
  if (sessao) await idb.put('meta', [...vistosPendentes], 'vistos:' + sessao.userId);
  avisa('dados');
  sincronizarLogo(0);
}

async function puxar(conta) {
  const [c, d] = await Promise.all([
    sb.from('config').select('*').eq('user_id', conta),
    sb.from('dias').select('*').eq('user_id', conta)
  ]);
  for (const r of [c, d]) if (r.error) throw falha(r.error, r.status);
  if (conta !== vendo) return; // trocou de conta enquanto baixava
  const servidor = { config: c.data[0] ? fazConfig(c.data[0]) : null, dias: d.data.map(r => fazDia(r)) };
  const novo = junta(estado, servidor);
  if (igual(novo, estado)) return;
  estado = novo;
  await gravaConta();
  avisa('dados');
}

/* ===== Login ===== */
// Login com e-mail e senha (sem e-mail de confirmação: "Confirm email" desligado no Supabase)
function traduz(error) {
  const m = error?.message || '', c = error?.code || '';
  if (c === 'invalid_credentials' || /invalid login credentials/i.test(m)) return 'E-mail ou senha errados. Se ainda não tem conta, toque em "Criar conta".';
  if (c === 'user_already_exists' || c === 'email_exists' || /already registered|already exists/i.test(m)) return 'Já existe uma conta com esse e-mail. Toque em "Entrar".';
  if (c === 'weak_password' || /password should be|at least/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (c === 'email_not_confirmed' || /not confirmed/i.test(m)) return 'Esse e-mail ainda não foi confirmado. Desligue "Confirm email" no Supabase (Authentication → Sign In / Providers → Email).';
  if (error?.status === 429 || /rate limit|too many/i.test(m)) return 'Muitas tentativas em pouco tempo. Espera uns minutos e tenta de novo.';
  if (/email/i.test(m) && /valid/i.test(m)) return 'Esse e-mail não parece certo.';
  if (/fetch|network|load failed/i.test(m)) return 'Sem internet. Tenta de novo quando tiver sinal.';
  return 'Não deu certo: ' + m;
}
async function entrar(email, senha) {
  await conectar();
  if (!sb) throw new Error('Sem internet. Tenta de novo quando tiver sinal.');
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
  if (error) throw new Error(traduz(error));
  await aplicaSessao(data.session);
}
async function criarConta(email, senha) {
  await conectar();
  if (!sb) throw new Error('Sem internet. Tenta de novo quando tiver sinal.');
  const { data, error } = await sb.auth.signUp({ email: email.trim(), password: senha });
  if (error) throw new Error(traduz(error));
  // Com "Confirm email" ligado, o Supabase não devolve sessão (e o e-mail padrão nem chega pra todo mundo)
  if (!data.session) throw new Error('Conta criada, mas o Supabase está pedindo confirmação por e-mail. Desligue "Confirm email" (Authentication → Sign In / Providers → Email) e toque em "Entrar".');
  await aplicaSessao(data.session);
}
// Manda o e-mail com o link pra trocar a senha (volta pro app, que mostra a tela "Nova senha")
async function esqueciSenha(email) {
  await conectar();
  if (!sb) throw new Error('Sem internet. Tenta de novo quando tiver sinal.');
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname });
  if (error) throw new Error(traduz(error));
}
async function novaSenha(senha) {
  await conectar();
  if (!sb) throw new Error('Sem internet. Tenta de novo quando tiver sinal.');
  const { error } = await sb.auth.updateUser({ password: senha });
  if (error) throw new Error(error.code === 'same_password' || /different from the old/i.test(error.message)
    ? 'A senha nova tem que ser diferente da antiga.' : traduz(error));
  recuperando = false;
  avisa('conta');
}
function cancelaRecuperacao() { recuperando = false; avisa('conta'); }
async function sair() {
  await contaFila();
  if (naFila) throw new Error('Ainda tem lançamento sem enviar. Espera sincronizar (precisa de internet) antes de sair.');
  const eu = sessao?.userId;
  try { await sb?.auth.signOut({ scope: 'local' }); } catch (e) {}
  if (eu) for (const id of [eu, ...donos]) await idb.del('contas', id); // não deixa dados no aparelho
  if (eu) await idb.del('meta', 'vendo:' + eu); // no próximo login o modo volta a ser escolhido sozinho
  await aplicaSessao(null);
}
async function ver(conta) {
  if (!sessao || conta === vendo) return;
  vendo = conta;
  recados = [];
  await idb.put('meta', conta, 'vendo:' + sessao.userId);
  await carregaConta();
  avisa('conta');
  sincronizar();
}

/* ===== Lembrete (Web Push) ===== */
// Guarda a inscrição deste celular em push_subs (precisa de internet e de login)
async function salvarPush(sub) {
  await conectar();
  if (!sb || !sessao) throw new Error('Entra na conta (e com internet) pra ativar o lembrete.');
  const { error, status } = await sb.from('push_subs')
    .upsert({ user_id: sessao.userId, subscription: sub }, { onConflict: 'user_id,endpoint' });
  if (error) throw new Error(falha(error, status).rede ? 'Sem internet. Tenta de novo quando tiver sinal.' : 'Não deu pra salvar o lembrete: ' + error.message);
}
async function removerPush(endpoint) {
  await conectar();
  if (!sb || !sessao) return;
  const { error, status } = await sb.from('push_subs').delete().eq('user_id', sessao.userId).eq('endpoint', endpoint);
  if (error) throw new Error(falha(error, status).rede ? 'Sem internet. Tenta de novo quando tiver sinal.' : error.message);
}

/* ===== Quando sincronizar ===== */
function ligaEventos() {
  if (!configurado) return;
  window.addEventListener('online', () => { semSinal = false; avisa('status'); sb ? sincronizar() : conectar(); });
  window.addEventListener('offline', () => { semSinal = true; avisa('status'); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
  // Com o app aberto, olha se tem novidade (ex.: o parceiro lançou) a cada minuto
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 60000);
}

export const dados = {
  configurado,
  abrir, conectar, sincronizar, deixarRecado, marcarVisto, salvarDia, salvarConfig, entrar, criarConta, esqueciSenha, novaSenha, cancelaRecuperacao, sair, ver, salvarPush, removerPush,
  aoMudar: fn => ouvintes.add(fn),
  get estado() { return estado; },
  get recados() { return recados; },
  get sessao() { return sessao; },
  get vendo() { return vendo; },
  get precisaLogin() { return configurado && !sessao; },
  get recuperando() { return recuperando && !!sessao; },
  get erroLink() { const m = erroLink; erroLink = ''; return m; },
  get soLeitura() { return !!sessao && vendo !== sessao.userId; },
  get contas() {
    if (!sessao) return [];
    return [{ id: sessao.userId, nome: 'Meus dados' }].concat(
      donos.map((id, i) => ({ id, dono: (nomes[id] || '').trim(), nome: donos.length > 1 ? `Parceiro ${i + 1}` : 'Do parceiro' })));
  },
  // Pode decidir as boas-vindas: sem Supabase, sem internet, ou já sincronizou depois do login
  get sincronizou() { return !configurado || !sessao || sincronizou || semSinal || !navigator.onLine; },
  // pendente: tem coisa na fila e está sem sinal → "Sem sinal — vai sincronizar depois"
  get status() {
    return { naFila, semSinal, erro: erroSync, pendente: naFila > 0 && (semSinal || !navigator.onLine) };
  }
};
