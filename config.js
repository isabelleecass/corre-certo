/* Configuração do Supabase
   Onde achar: supabase.com → seu projeto → Project Settings → API
   - SUPABASE_URL: "Project URL" (algo como https://abcdefgh.supabase.co)
   - SUPABASE_ANON_KEY: a chave "anon" / "public" (a "publishable key" também serve)

   NUNCA cole aqui a chave "service_role" / "secret": ela passa por cima das
   regras de acesso e este arquivo fica público no GitHub.
   A chave anon pode ficar pública; quem protege os dados são as regras (RLS).

   Deixando os dois vazios, o app funciona só no aparelho, sem login. */
window.CORRE_CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: ''
};
