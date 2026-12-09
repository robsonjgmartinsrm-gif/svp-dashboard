import { supabaseUrl, supabaseKey } from './config.js';

const url = new URL(window.location.href);
const hash = new URLSearchParams(url.hash.slice(1));
const param = key => hash.get(key) ?? url.searchParams.get(key);
const accessToken = hash.get('access_token');
const linkError = param('error') || param('error_code');
const isSignup = param('type') === 'signup';
window.history.replaceState(null, '', url.pathname);

const render = (title, message) => {
  document.getElementById('title').textContent = title;
  document.getElementById('message').textContent = message;
};

async function showResult() {
  if (linkError) {
    render('Link inválido ou expirado', 'Se você já confirmou o cadastro, volte ao Bolão e entre com seu e-mail e senha.');
    return;
  }
  if (!accessToken || !isSignup) {
    render('Confirme pelo seu e-mail', 'Abra o link de confirmação que você recebeu ao criar sua conta. Se já confirmou, vá para o Bolão.');
    return;
  }
  try {
    const response = await fetch(new URL('/auth/v1/user', supabaseUrl), {
      headers: { apikey: supabaseKey, Authorization: 'Bearer ' + accessToken },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    if (response.status === 401 || response.status === 403) {
      render('Link inválido ou expirado', 'Se você já confirmou o cadastro, volte ao Bolão e entre com seu e-mail e senha.');
      return;
    }
    if (!response.ok) throw new Error('Não foi possível verificar.');
    const user = await response.json();
    if (user.email_confirmed_at) {
      render('Parabéns, seu e-mail foi verificado!', 'Sua conta já está confirmada. Volte ao Bolão e entre com seu e-mail e senha.');
      return;
    }
    render('E-mail ainda não confirmado', 'Abra o link enviado ao seu e-mail para concluir o cadastro.');
  } catch {
    render('Não conseguimos verificar agora', 'Se você já clicou no link enviado por e-mail, volte ao Bolão e tente entrar.');
  }
}
await showResult();
