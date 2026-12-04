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

## Ligar o lembrete diário (Web Push, 10h)
1. Abra `https://<usuario>.github.io/corre-certo/ferramentas/chaves.html` e toque em **Gerar chaves**.
   Guarde as três (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, LEMBRETE_SECRET).
2. `config.js`: cole a **pública** em `VAPID_PUBLIC_KEY`, suba a `VERSAO` no `sw.js` e publique.
3. Supabase → **Edge Functions → Deploy a new function → Via Editor**: nome `lembrete`,
   cole `supabase/functions/lembrete/index.ts` e publique. Nos detalhes da função,
   **desligue "Verify JWT"** (quem protege é o LEMBRETE_SECRET).
4. **Edge Functions → Secrets**: crie `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT` (`mailto:seu-email`) e `LEMBRETE_SECRET`.
5. **SQL Editor**: rode `supabase/cron-lembrete.sql` (troque o Project URL e o LEMBRETE_SECRET).
6. No app: aba **Meta → Ativar lembrete**. No iPhone, só com o app instalado na tela de início.

## Instalar no celular
- **Android/Chrome:** aba Meta → "Instalar o Corre Certo" (ou menu ⋮ → Instalar app).
- **iPhone/Safari:** Compartilhar → Adicionar à Tela de Início.

## Atualizar
Ao mudar qualquer arquivo, mude a `VERSAO` em `sw.js` (`v8` → `v9`…) pra o celular baixar a versão nova.
