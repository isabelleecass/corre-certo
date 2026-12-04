# Corre Certo

App (PWA) pra lançar o corre do dia, marcar as contas do mês e acompanhar a meta.

- **Boas-vindas** (primeira vez): nome, contas do mês, meta, lembretes e resumo. Dá pra refazer em ⚙️ Ajustes.
- **Hoje**: lança o dia. Se tiver conta vencendo em até 2 dias ou atrasada, aparece no topo com o "Paguei".
- **Mês**: os dias lançados e o progresso.
- **Contas**: as contas do mês por vencimento, com "Paguei" (e as reservas sem vencimento, com "Separei").
  O mês novo começa sem nada pago. Dia 31 em mês curto vence no último dia do mês.
- **Meta**: a conta aberta: quanto quer tirar limpo + gasolina e comida previstas = quanto precisa faturar (por dia e em horas), e o que sobra livre depois das contas.
- **Ajustes** (engrenagem no topo): editar contas (nome, grupo, valor, dia do vencimento), meta, folgas,
  férias, lembrete, conta e instalação.
Os dados ficam no aparelho (IndexedDB) e, com o Supabase configurado, sincronizam na nuvem:
quem lança (dono) vê e edita; quem recebeu acesso (leitor) só vê.

## Publicar
Settings → Pages → Source: **Deploy from a branch** → `main` / `(root)`.
O app fica em `https://<usuario>.github.io/corre-certo/`.

## Ligar a sincronização (Supabase)
1. Crie um projeto em supabase.com.
2. **SQL Editor** → cole e rode `supabase/schema.sql` (pode rodar de novo depois: ele só acrescenta o que falta).
3. **Authentication → URL Configuration**: em *Site URL* e *Redirect URLs* coloque
   `https://<usuario>.github.io/corre-certo/`.
4. **Authentication → Sign In / Providers → Email**: desligue **Confirm email** e salve.
   O login é por e-mail e senha.
   **Esqueci a senha** (na tela de entrar) manda um e-mail com link de volta pro app, que abre a
   tela "Nova senha". O e-mail padrão do Supabase só chega pra quem é da equipe do projeto
   (e no máximo uns 2 por hora); pra chegar pra qualquer pessoa, configure um SMTP próprio
   (Authentication → Emails → SMTP Settings, ex.: Resend). O link usa o *Redirect URL* do passo 3.
   Sem SMTP, a saída é rodar `supabase/trocar-senha.sql` no SQL Editor
   (não apague o usuário: isso apaga os dados dele).
5. **Project Settings → API**: copie *Project URL* e a chave *anon* pro `config.js`.
   Suba a `VERSAO` no `sw.js` e publique.
6. Cada pessoa abre o app e toca em **Criar conta** (e-mail e senha).
7. **SQL Editor** → rode `supabase/dar-acesso.sql` com os dois e-mails.

## Ligar os avisos (Web Push: contas às 9h, lembrete de lançar às 10h, quem acompanha às 20h)
1. Abra `https://<usuario>.github.io/corre-certo/ferramentas/chaves.html` e toque em **Gerar chaves**.
   Guarde as três (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, LEMBRETE_SECRET).
2. `config.js`: cole a **pública** em `VAPID_PUBLIC_KEY`, suba a `VERSAO` no `sw.js` e publique.
3. Supabase → **Edge Functions → Deploy a new function → Via Editor**: nome `lembrete`,
   cole `supabase/functions/lembrete/index.ts` e publique. Nos detalhes da função,
   **desligue "Verify JWT"** (quem protege é o LEMBRETE_SECRET).
4. **Edge Functions → Secrets**: crie `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT` (`mailto:seu-email`) e `LEMBRETE_SECRET`.
5. **SQL Editor**: rode `supabase/cron-lembrete.sql` (troque o Project URL e o LEMBRETE_SECRET).
   Ele agenda três avisos: `contas-diario` (12:00 UTC = 9h), `lembrete-diario` (13:00 UTC = 10h) e
   `leitor-diario` (23:00 UTC = 20h: quem acompanha recebe se o dono está 2+ dias sem lançar ou tem conta atrasada).
6. No app: **⚙️ Ajustes → Ativar lembrete**. No iPhone, só com o app instalado na tela de início.

## Instalar no celular
- **Android/Chrome:** ⚙️ Ajustes → "Instalar o Corre Certo" (ou menu ⋮ → Instalar app).
- **iPhone/Safari:** Compartilhar → Adicionar à Tela de Início.

## Atualizar
Ao mudar qualquer arquivo, mude a `VERSAO` em `sw.js` (`v19` → `v20`…) pra o celular baixar a versão nova.
