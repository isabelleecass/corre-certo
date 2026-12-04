-- Agenda os avisos diários:
--   lembrete-diario: 13:00 UTC = 10:00 em Brasília, "Bora lançar o corre de ontem?"
--   contas-diario:   12:00 UTC =  9:00 em Brasília, contas que vencem daqui 2 dias e hoje
--   leitor-diario:   23:00 UTC = 20:00 em Brasília, pra quem acompanha: dono 2+ dias sem lançar ou conta atrasada
--   recados_avisa:   na hora, quando quem acompanha deixa um recado (precisa da tabela recados do schema.sql)
-- Atenção: o endereço é /functions/v1/<nome da função>. Se no deploy o Supabase deu outro nome
-- (ex.: clever-api), troque "lembrete" por ele nas URLs abaixo.
-- Rode no SQL Editor DEPOIS de publicar a Edge Function "lembrete" e cadastrar os secrets.
-- Troque as duas coisas marcadas com <<< antes de rodar.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Guarda no Vault (cofre do Supabase) o endereço do projeto e a senha do lembrete.
-- Se já tiver rodado antes, apague os dois em Project Settings → Vault, ou pule estas duas linhas.
select vault.create_secret('https://SEU-PROJETO.supabase.co', 'project_url');          -- <<< seu Project URL
select vault.create_secret('COLE-AQUI-O-LEMBRETE_SECRET', 'lembrete_secret');         -- <<< o mesmo valor do secret LEMBRETE_SECRET

-- Agenda (rodar de novo só atualiza o agendamento com esse nome)
select cron.schedule(
  'lembrete-diario',
  '0 13 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/lembrete',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lembrete_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

select cron.schedule(
  'contas-diario',
  '0 12 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/lembrete',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lembrete_secret')
    ),
    body := '{"tipo":"contas"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

select cron.schedule(
  'leitor-diario',
  '0 23 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/lembrete',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lembrete_secret')
    ),
    body := '{"tipo":"leitor"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Recado novo → push pro dono (chama a função na hora em que o leitor manda o recado)
create or replace function public.avisa_recado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/lembrete',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lembrete_secret')
    ),
    body := jsonb_build_object('tipo', 'recado', 'id', new.id),
    timeout_milliseconds := 30000
  );
  return new;
exception when others then
  return new; -- sem pg_net ou sem os segredos no Vault: o recado fica salvo, só não avisa
end $$;
revoke all on function public.avisa_recado() from public, anon, authenticated;
drop trigger if exists recados_avisa on public.recados;
create trigger recados_avisa after insert on public.recados
  for each row execute function public.avisa_recado();

-- ===== Úteis =====
-- Ver o agendamento:
--   select jobid, jobname, schedule from cron.job;
-- Ver se rodou (e se deu erro):
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Ver a resposta da função (enviados/removidos/falhas):
--   select status_code, content, created from net._http_response order by created desc limit 5;
-- Testar agora, sem esperar as 13:00 UTC: rode só o "select net.http_post(...)" de dentro do $$ acima.
-- Desligar:
--   select cron.unschedule('lembrete-diario');
--   select cron.unschedule('contas-diario');
--   select cron.unschedule('leitor-diario');
