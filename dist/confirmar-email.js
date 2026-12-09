import { supabaseUrl, supabaseKey } from './config.js';

const url = new URL(window.location.href);
const hash = new URLSearchParams(url.hash.slice(1));
const param = key => hash.get(key) ?? url.searchParams.get(key);
const accessToken = hash.get('access_token');
const linkError = param('error') || param('error_code');
const type = param('type');
const isSignup = type === 'signup';
const isRecovery = type === 'recovery';
window.history.replaceState(null, '', url.pathname);

const render = (title, message) => {
  document.getElementById('title').textContent = title;
  document.getElementById('message').textContent = message;
};

const userEndpoint = new URL('/auth/v1/user', supabaseUrl);
const authHeaders = { apikey: supabaseKey, Authorization: 'Bearer ' + accessToken };
const requestOptions = { cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer' };

function showPasswordForm() {
  document.getElementById('flow-label').textContent = 'RECUPERAÇÃO DE SENHA';
  render('Crie uma nova senha', 'Use pelo menos 6 caracteres.');
  const form = document.getElementById('password-form');
  const feedback = document.getElementById('password-error');
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    feedback.textContent = '';
    const {password, confirmation} = form.elements;
    if (password.value !== confirmation.value) {
      feedback.textContent = 'As senhas precisam ser iguais.';
      confirmation.focus();
      return;
    }
    button.disabled = true;
    try {
      const response = await fetch(userEndpoint, {
        ...requestOptions,
        method:'PUT',
        headers:{...authHeaders,'Content-Type':'application/json'},
        body:JSON.stringify({password:password.value})
      });
      if (response.status === 401 || response.status === 403) {
        form.reset();
        form.hidden = true;
        render('Link inválido ou expirado', 'Volte ao Bolão e solicite outro link em Esqueci minha senha.');
        return;
      }
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        feedback.textContent = detail.code === 'same_password'
          ? 'Escolha uma senha diferente da atual.'
          : detail.code === 'weak_password'
            ? 'Escolha uma senha mais forte e tente novamente.'
            : 'Não foi possível salvar a senha. Tente novamente.';
        return;
      }
      form.reset();
      form.hidden = true;
      render('Senha alterada', 'Volte ao Bolão e entre com seu e-mail e a nova senha.');
    } catch {
      feedback.textContent = 'Não foi possível salvar a senha. Confira a conexão e tente novamente.';
    } finally {
      button.disabled = false;
    }
  });
}

async function showResult() {
  if (linkError) {
    render('Link inválido ou expirado', 'Volte ao Bolão para entrar ou solicitar um novo link em Esqueci minha senha.');
    return;
  }
  if (!accessToken || (!isSignup && !isRecovery)) {
    render('Confirme pelo seu e-mail', 'Abra o link de confirmação que você recebeu ao criar sua conta. Se já confirmou, vá para o Bolão.');
    return;
  }
  try {
    const response = await fetch(userEndpoint, {...requestOptions,headers:authHeaders});
    if (response.status === 401 || response.status === 403) {
      render('Link inválido ou expirado', 'Volte ao Bolão para entrar ou solicitar um novo link em Esqueci minha senha.');
      return;
    }
    if (!response.ok) throw new Error('Não foi possível verificar.');
    if (isRecovery) {
      showPasswordForm();
      return;
    }
    const user = await response.json();
    if (user.email_confirmed_at) {
      render('Parabéns, seu e-mail foi verificado!', 'Sua conta já está confirmada. Volte ao Bolão e entre com seu e-mail e senha.');
      return;
    }
    render('E-mail ainda não confirmado', 'Abra o link enviado ao seu e-mail para concluir o cadastro.');
  } catch {
    render('Não conseguimos verificar agora', 'Confira sua conexão e abra novamente o link enviado ao seu e-mail.');
  }
}
await showResult();
