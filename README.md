# Bolão dos Amigos

Painel da Lotofácil com login Supabase, cotas semanais e jogos por grupo.
A pasta `dist/` contém o site estático. A migração em `supabase/migrations/`
configura as tabelas e políticas para um banco novo.

- O cadastro usa e-mail e senha. Configure o SMTP e as URLs de redirecionamento
  do Supabase Auth para o endereço publicado.
- A lista de bolões fica disponível após o login. O acesso ao grupo exige seu convite.
- Apenas o administrador pode criar bolões, cadastrar jogos e confirmar pagamentos.
  Após aplicar a migração em um ambiente novo, insira o e-mail do administrador,
  em minúsculas, em `bolao_private.admin_emails` pelo SQL Editor. A conta precisa
  ter o e-mail confirmado.
- O cliente usa somente a chave publicável do Supabase. As permissões são
  verificadas no banco.
