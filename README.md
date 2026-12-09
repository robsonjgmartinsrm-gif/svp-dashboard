# Bolão dos Amigos

Painel da Lotofácil com login Supabase, cotas semanais e jogos por grupo.
A pasta `dist/` contém o site estático. A migração em `supabase/migrations/`
configura as tabelas e políticas para um banco novo.

- O cadastro usa e-mail e senha. Configure o SMTP e as URLs de redirecionamento
  do Supabase Auth para o endereço publicado.
- Os bolões ficam abertos a contas com e-mail confirmado. Após o login, escolha o bolão e toque em Entrar no bolão, sem código. As permissões para administrar o grupo não mudam.
- Apenas o administrador pode criar bolões, cadastrar jogos e confirmar pagamentos.
  Após aplicar a migração em um ambiente novo, insira o e-mail do administrador,
  em minúsculas, em `bolao_private.admin_emails` pelo SQL Editor. A conta precisa
  ter o e-mail confirmado.
- O cliente usa somente a chave publicável do Supabase. As permissões são
  verificadas no banco.

### Retorno da confirmação por e-mail

No Supabase Auth, configure como Site URL a raiz HTTPS do Bolão e adicione
`https://bolao-lotofacil-amigos.hardyblackbird4.chatgpt.site/confirmar-email.html`
em Redirect URLs. Mantenha `{{ .ConfirmationURL }}` no modelo Confirm signup.
Os novos cadastros enviam o endereço da tela de confirmação ao Supabase.
A página verifica o usuário no Supabase antes de mostrar sucesso e remove
da barra o fragmento com as credenciais da confirmação. Links já enviados
podem continuar apontando para a configuração anterior.

### Tela inicial do celular

O site inclui um manifesto instalável, ícones e a opção **Instalar no celular** no fim da página. No Android, abra no Chrome; no iPhone, abra no Safari e use **Compartilhar → Adicionar à Tela de Início**. A instalação não substitui o login. É necessário estar online para acessar o painel; o service worker não armazena respostas do Supabase nem intercepta a confirmação de cadastro.
