// Corre Certo — Edge Function "lembrete"
// Quem chama é o pg_cron (supabase/cron-lembrete.sql), com um corpo JSON:
//   {}                  → 13:00 UTC: "Bora lançar o corre de ontem?" pra todas as inscrições
//   {"tipo":"contas"}   → 12:00 UTC: pra cada conta não paga do dono das inscrições,
//                         "Daqui 2 dias vence <conta>: R$ X" (2 dias antes) e
//                         "Hoje vence <conta>: R$ X. Já pagou?" (no dia).
//                         Dia 31 em mês curto vence no último dia do mês.
//   {"tipo":"leitor"}   → 23:00 UTC (20h): pra quem acompanha alguém (tabela acesso), se o dono
//                         está 2 dias ou mais sem lançar ("O Vinicius tá há 3 dias sem lançar")
//                         ou tem conta atrasada no mês ("Conta atrasada: Aluguel").
//   {"tipo":"recado","id":N} → na hora (gatilho no banco): push pro dono com o recado novo.
//   Pra testar, dá pra mandar também "hoje": "2026-12-08".
//
// Secrets (Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY   chave pública VAPID (a mesma do config.js)
//   VAPID_PRIVATE_KEY  chave privada VAPID (só aqui, nunca no app)
//   VAPID_SUBJECT      mailto:seu-email@exemplo.com
//   LEMBRETE_SECRET    senha que o pg_cron manda no cabeçalho Authorization
// SUPABASE_URL e a chave de serviço o Supabase já fornece sozinho
// (SUPABASE_SERVICE_ROLE_KEY nos projetos antigos, SUPABASE_SECRET_KEYS nos novos).

import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import webpush from 'npm:web-push@3.6.7';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Falta o secret ${k}`);
  return v;
};

webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
const SEGREDO = env('LEMBRETE_SECRET');
// Chave de serviço (passa por cima do RLS, por isso só existe aqui no servidor)
const chaveServico = (() => {
  const antiga = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (antiga) return antiga;
  const novas = Deno.env.get('SUPABASE_SECRET_KEYS'); // ex.: {"default":"sb_secret_..."}
  if (novas) {
    try { const o = JSON.parse(novas); const v = o.default ?? Object.values(o)[0]; if (v) return String(v); }
    catch { return novas; }
  }
  throw new Error('Falta a chave de serviço do Supabase (SUPABASE_SERVICE_ROLE_KEY ou SUPABASE_SECRET_KEYS)');
})();
const sb = createClient(env('SUPABASE_URL'), chaveServico, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const MENSAGEM = JSON.stringify({
  title: 'Bora lançar o corre de ontem?',
  body: 'Toca aqui pra abrir na aba Hoje.',
  url: './?tab=hoje'
});

type Sub = { id: number; user_id: string; subscription: webpush.PushSubscription };
type Conta = { id: number | string; nome?: string; valor?: number | null; dia?: number | null };

// ---- Datas (no fuso de Brasília) ----
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somaDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const ultimoDia = (ym: string) => { const [a, m] = ym.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); };
// A conta vence nesta data? (dia 31 em mês de 30 dias vence no dia 30; em fevereiro, no 28/29)
const venceEm = (c: Conta, iso: string) => {
  const dia = Number(c.dia);
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) return false;
  return Math.min(dia, ultimoDia(iso.slice(0, 7))) === Number(iso.slice(8, 10));
};
const brl = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.headers.get('Authorization') !== `Bearer ${SEGREDO}`) return json(401, { erro: 'não autorizado' });

  let corpo: { tipo?: string; hoje?: string; id?: number } = {};
  try { corpo = await req.json(); } catch { /* corpo vazio: lembrete de lançar */ }
  const tipo = corpo.tipo === 'contas' || corpo.tipo === 'leitor' || corpo.tipo === 'recado' ? corpo.tipo : 'lancar';

  const { data: subs, error } = await sb.from('push_subs').select('id, user_id, subscription');
  if (error) return json(500, { erro: error.message });

  // Monta a lista de envios: [inscrição, mensagem]
  const envios: [Sub, string][] = [];
  if (tipo === 'lancar') {
    for (const s of (subs ?? []) as Sub[]) envios.push([s, MENSAGEM]);
  } else if (tipo === 'recado') {
    const id = Number(corpo.id);
    const { data: rs, error: e1 } = Number.isSafeInteger(id)
      ? await sb.from('recados').select('id, dono_id, texto, criado_em, visto_em').eq('id', id)
      : { data: [], error: null };
    if (e1) return json(500, { erro: e1.message });
    const r = rs?.[0];
    // Só recado novo (de até 1 hora) e ainda não visto
    if (r && !r.visto_em && Date.now() - Date.parse(r.criado_em) < 60 * 60 * 1000) {
      const msg = JSON.stringify({ title: '💬 Recado novo', body: String(r.texto).slice(0, 140), url: './?tab=hoje', tag: `recado-${r.id}` });
      for (const s of (subs ?? []) as Sub[]) if (s.user_id === r.dono_id) envios.push([s, msg]);
    }
  } else if (tipo === 'leitor') {
    const hoje = /^\d{4}-\d{2}-\d{2}$/.test(corpo.hoje ?? '') ? corpo.hoje! : hojeBR();
    const leitores = new Set(((subs ?? []) as Sub[]).map(s => s.user_id));
    const { data: acessos, error: e1 } = leitores.size
      ? await sb.from('acesso').select('dono_id, leitor_id').in('leitor_id', [...leitores])
      : { data: [], error: null };
    if (e1) return json(500, { erro: e1.message });
    const donos = [...new Set((acessos ?? []).map(a => a.dono_id as string))];
    if (donos.length) {
      const [{ data: cfgs, error: e2 }, { data: dias, error: e3 }] = await Promise.all([
        sb.from('config').select('user_id, nome, fixos, pagos').in('user_id', donos),
        sb.from('dias').select('user_id, data, ganho, horas, entregas, gas, comida, outros').in('user_id', donos).gte('data', somaDias(hoje, -120))
      ]);
      if (e2 || e3) return json(500, { erro: (e2 ?? e3)!.message });
      const CAMPOS = ['ganho', 'horas', 'entregas', 'gas', 'comida', 'outros'];
      const ym = hoje.slice(0, 7), ultimo = ultimoDia(ym);
      for (const dono of donos) {
        const cfg = (cfgs ?? []).find(c => c.user_id === dono);
        const nome = String(cfg?.nome ?? '').trim() || 'parceiro';
        const msgs: string[] = [];
        // Dias sem lançar (igual ao app: conta o dia com qualquer campo preenchido)
        const lancados = (dias ?? []).filter(d => d.user_id === dono && CAMPOS.some(k => (d as Record<string, unknown>)[k] != null)).map(d => String(d.data).slice(0, 10)).sort();
        const ult = lancados[lancados.length - 1];
        const semLancar = ult ? Math.round((Date.parse(hoje + 'T12:00:00Z') - Date.parse(ult + 'T12:00:00Z')) / 864e5) : null;
        if (semLancar !== null && semLancar >= 2)
          msgs.push(JSON.stringify({ title: `O ${nome} tá há ${semLancar} dias sem lançar`, body: 'Toca pra ver o corre dele.', url: './?tab=mes', tag: `sem-lancar-${dono}` }));
        // Nunca lançou (ou nada nos últimos 120 dias): não avisa, pra não ficar mandando pra conta parada
        // Contas do mês que já venceram e não foram marcadas como pagas
        const pagos = ((cfg?.pagos ?? {}) as Record<string, Record<string, string>>)[ym] ?? {};
        const atrasadas = ((cfg?.fixos ?? []) as Conta[]).filter(c => {
          const dia = Number(c.dia);
          if (!Number.isInteger(dia) || dia < 1 || dia > 31) return false;
          return Math.min(dia, ultimo) < Number(hoje.slice(8, 10)) && !pagos[String(c.id)];
        });
        if (atrasadas.length === 1) {
          const c = atrasadas[0];
          msgs.push(JSON.stringify({ title: `Conta atrasada: ${c.nome || 'conta'}`, body: `${brl(Number(c.valor) || 0)}, venceu dia ${Math.min(Number(c.dia), ultimo)} e ainda não foi marcada como paga.`, url: './?tab=contas', tag: `atrasadas-${dono}` }));
        } else if (atrasadas.length > 1) {
          msgs.push(JSON.stringify({ title: `${atrasadas.length} contas atrasadas: ${atrasadas.map(c => c.nome || 'conta').join(', ')}`, body: `Do ${nome}. Toca pra ver as contas.`, url: './?tab=contas', tag: `atrasadas-${dono}` }));
        }
        // Só pros celulares de quem acompanha esse dono
        const deles = new Set((acessos ?? []).filter(a => a.dono_id === dono).map(a => a.leitor_id as string));
        for (const s of (subs ?? []) as Sub[]) if (deles.has(s.user_id)) for (const m of msgs) envios.push([s, m]);
      }
    }
  } else {
    const hoje = /^\d{4}-\d{2}-\d{2}$/.test(corpo.hoje ?? '') ? corpo.hoje! : hojeBR();
    const daqui2 = somaDias(hoje, 2);
    const donos = [...new Set(((subs ?? []) as Sub[]).map(s => s.user_id))];
    const { data: cfgs, error: e2 } = donos.length
      ? await sb.from('config').select('user_id, fixos, pagos').in('user_id', donos)
      : { data: [], error: null };
    if (e2) return json(500, { erro: e2.message });
    for (const cfg of cfgs ?? []) {
      const pagos = (cfg.pagos ?? {}) as Record<string, Record<string, string>>;
      const pago = (c: Conta, iso: string) => !!pagos[iso.slice(0, 7)]?.[String(c.id)];
      const msgs: string[] = [];
      for (const c of (cfg.fixos ?? []) as Conta[]) {
        const nome = c.nome || 'conta', valor = brl(Number(c.valor) || 0);
        if (venceEm(c, daqui2) && !pago(c, daqui2))
          msgs.push(JSON.stringify({ title: `Daqui 2 dias vence ${nome}: ${valor}`, body: 'Toca pra ver suas contas.', url: './?tab=contas', tag: `conta-${c.id}` }));
        if (venceEm(c, hoje) && !pago(c, hoje))
          msgs.push(JSON.stringify({ title: `Hoje vence ${nome}: ${valor}. Já pagou?`, body: 'Toca pra marcar como paga.', url: './?tab=contas', tag: `conta-${c.id}` }));
      }
      // Só pros celulares do dono das contas (quem acompanha não recebe)
      for (const s of (subs ?? []) as Sub[]) if (s.user_id === cfg.user_id) for (const m of msgs) envios.push([s, m]);
    }
  }

  let enviados = 0, removidos = 0, falhas = 0;
  const mortas = new Set<number>();
  // Um celular de cada vez por inscrição (várias contas no mesmo dia), inscrições em paralelo
  const porSub = new Map<number, [Sub, string][]>();
  for (const e of envios) porSub.set(e[0].id, [...(porSub.get(e[0].id) ?? []), e]);
  await Promise.all([...porSub.values()].map(async (lista) => { for (const [s, msg] of lista) {
    if (mortas.has(s.id)) continue;
    try {
      // TTL: se o celular estiver sem sinal, o aviso ainda chega em até 6 horas
      await webpush.sendNotification(s.subscription, msg, { TTL: 6 * 60 * 60, urgency: 'normal' });
      enviados++;
    } catch (e) {
      const st = (e as { statusCode?: number }).statusCode;
      if (st === 404 || st === 410) {
        // Inscrição morreu (app desinstalado, permissão tirada): limpa
        await sb.from('push_subs').delete().eq('id', s.id);
        mortas.add(s.id);
        removidos++;
      } else {
        falhas++;
        console.error('Falha ao enviar', s.id, st, (e as Error).message);
      }
    }
  } }));

  console.log({ tipo, enviados, removidos, falhas });
  return json(200, { tipo, enviados, removidos, falhas });
});
