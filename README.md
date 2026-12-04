# Corre Certo

App (PWA) pra lançar o corre do dia, controlar os gastos fixos e acompanhar a meta do mês.
Os dados ficam no aparelho (IndexedDB) e, com o Supabase configurado, sincronizam na nuvem:
quem lança (dono) vê e edita; quem recebeu acesso (leitor) só vê.

## Publicar
Settings → Pages → Source: **Deploy from a branch** → `main` / `(root)`.
O app fica em `https://<usuario>.github.io/corre-certo/`.

## Ligar a sincronização (Supabase)
1. Crie um projeto em supabase.com.
2. **SQL Editor** → cole e rode `supabase/schema.sql`.
3. **Authentication → URL Configuration**: em *Site URL* e *Redirect URLs* coloque
   `https://<usuario>.github.io/corre-certo/`.
4. **Authentication → Emails → Magic Link**: acrescente o código no texto do e-mail,
   por exemplo `<p>Ou digite este código no app: <b>{{ .Token }}</b></p>`.
   (No iPhone, o link abre no Safari, que é separado do app instalado; o código resolve.)
5. **Project Settings → API**: copie *Project URL* e a chave *anon* pro `config.js`.
   Suba a `VERSAO` no `sw.js` e publique.
6. Cada pessoa entra no app uma vez com o próprio e-mail.
7. **SQL Editor** → rode `supabase/dar-acesso.sql` com os dois e-mails.

## Instalar no celular
- **Android/Chrome:** aba Meta → "Instalar o Corre Certo" (ou menu ⋮ → Instalar app).
- **iPhone/Safari:** Compartilhar → Adicionar à Tela de Início.

## Atualizar
Ao mudar qualquer arquivo, mude a `VERSAO` em `sw.js` (`v5` → `v6`…) pra o celular baixar a versão nova.
