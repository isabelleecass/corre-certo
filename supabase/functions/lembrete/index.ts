// Corre Certo — Edge Function "lembrete"
// Manda o push "Bora lançar o corre de ontem?" pra todas as inscrições de push_subs.
// Quem chama é o pg_cron (supabase/cron-lembrete.sql), todo dia às 13:00 UTC.
//
// Secrets (Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY   chave pública VAPID (a mesma do config.js)
//   VAPID_PRIVATE_KEY  chave privada VAPID (só aqui, nunca no app)
//   VAPID_SUBJECT      mailto:seu-email@exemplo.com
//   LEMBRETE_SECRET    senha que o pg_cron manda no cabeçalho Authorization
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY o Supabase já fornece sozinho.

import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import webpush from 'npm:web-push@3.6.7';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Falta o secret ${k}`);
  return v;
};

webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
const SEGREDO = env('LEMBRETE_SECRET');
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false }
});

const MENSAGEM = JSON.stringify({
  title: 'Bora lançar o corre de ontem?',
  body: 'Toca aqui pra abrir na aba Hoje.',
  url: './?tab=hoje'
});

const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.headers.get('Authorization') !== `Bearer ${SEGREDO}`) return json(401, { erro: 'não autorizado' });

  const { data: subs, error } = await sb.from('push_subs').select('id, subscription');
  if (error) return json(500, { erro: error.message });

  let enviados = 0, removidos = 0, falhas = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      // TTL: se o celular estiver sem sinal, o aviso ainda chega em até 6 horas
      await webpush.sendNotification(s.subscription, MENSAGEM, { TTL: 6 * 60 * 60, urgency: 'normal' });
      enviados++;
    } catch (e) {
      const st = (e as { statusCode?: number }).statusCode;
      if (st === 404 || st === 410) {
        // Inscrição morreu (app desinstalado, permissão tirada): limpa
        await sb.from('push_subs').delete().eq('id', s.id);
        removidos++;
      } else {
        falhas++;
        console.error('Falha ao enviar', s.id, st, (e as Error).message);
      }
    }
  }));

  console.log({ enviados, removidos, falhas });
  return json(200, { enviados, removidos, falhas });
});
