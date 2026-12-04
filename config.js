/* Configuração do Corre Certo — cole aqui as 3 chaves.

   SUPABASE_URL e SUPABASE_ANON_KEY
     supabase.com → seu projeto → Project Settings → API
     - SUPABASE_URL: "Project URL" (algo como https://abcdefgh.supabase.co)
     - SUPABASE_ANON_KEY: a chave "anon" / "public" (a "publishable key" também serve)
     NUNCA cole aqui a chave "service_role" / "secret": ela passa por cima das
     regras de acesso e este arquivo fica público no GitHub.
     A chave anon pode ficar pública; quem protege os dados são as regras (RLS).

   VAPID_PUBLIC_KEY (lembrete diário)
     A chave PÚBLICA gerada em ferramentas/chaves.html.
     A privada NUNCA vem pra cá: ela fica só nos secrets da Edge Function.

   Deixando tudo vazio, o app funciona só no aparelho, sem login e sem lembrete.
   Depois de mudar este arquivo, suba a VERSAO no sw.js. */
window.CORRE_CONFIG = {
  SUPABASE_URL: 'https://eiizlkmixofnnmlfsvlk.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_S25M-lbkYoDvcgObNpWFDg_JtTNjuf4',
  VAPID_PUBLIC_KEY: 'BCJVNjBricHpkATTeprPuDpjGw7RRG7DtI5QfRfE84HeP1dQaAkUEHqq7Fil-Bozp6khHi7foLB9y-SNZCLfsqc'
};
