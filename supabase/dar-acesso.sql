-- Dá acesso de leitura: o LEITOR passa a ver (só ver) os dados do DONO.
-- Rode DEPOIS que as duas pessoas já tiverem entrado no app pelo menos uma vez
-- (é o primeiro login que cria a conta delas).
-- Troque os dois e-mails e rode no SQL Editor.

insert into public.acesso (dono_id, leitor_id)
select dono.id, leitor.id
from auth.users dono, auth.users leitor
where dono.email   = 'email-do-amigo@exemplo.com'   -- quem lança (Android)
  and leitor.email = 'seu-email@exemplo.com'        -- quem só vê (iPhone)
on conflict do nothing;

-- Conferir:
select d.email as dono, l.email as leitor
from public.acesso a
join auth.users d on d.id = a.dono_id
join auth.users l on l.id = a.leitor_id;

-- Pra tirar o acesso depois:
-- delete from public.acesso
-- where dono_id   = (select id from auth.users where email = 'email-do-amigo@exemplo.com')
--   and leitor_id = (select id from auth.users where email = 'seu-email@exemplo.com');
