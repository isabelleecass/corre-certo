-- Troca a senha de alguém que esqueceu (login do Corre Certo é por e-mail e senha).
-- Troque o e-mail e a senha nova (mínimo 6 caracteres) e rode no SQL Editor.
-- Não apague o usuário pra "recriar": apagar o usuário apaga os dados dele.

update auth.users
set encrypted_password = extensions.crypt('SENHA-NOVA-AQUI', extensions.gen_salt('bf')),
    updated_at = now()
where email = 'email-da-pessoa@exemplo.com';

-- Conferir (tem que aparecer 1 linha):
select email, updated_at from auth.users where email = 'email-da-pessoa@exemplo.com';
