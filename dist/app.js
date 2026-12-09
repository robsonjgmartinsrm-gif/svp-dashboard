import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { supabaseUrl, supabaseKey } from './config.js';
import { initPush } from './avisos.js';

const db = createClient(supabaseUrl, supabaseKey, {
  auth: { storageKey: 'bolao-dos-amigos-auth' }
});
const el = id => document.getElementById(id);
const show = (id, visible) => { el(id).hidden = !visible; };
const status = message => { el('notice').textContent = message; };
const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(new Date());
function shift(key, days) {
  const date = new Date(key + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
const monday = key => shift(key, -((new Date(key+'T12:00:00Z').getUTCDay()+6)%7));
const short = key => key.slice(8)+'/'+key.slice(5,7);
const money = cents => (cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const value = result => {
  if (result.error) throw result.error;
  return result.data;
};
const push = initPush(db);
let session, admin = false, pool = '', week = monday(today), games = [], request = 0;
let mode, selectedPool, selectedWeek, participantView = false;
const manage = () => admin && !participantView;

function updateRoleControls() {
  show('create',manage());
  show('view-mode',admin);
  el('view-mode').textContent = participantView ? 'Voltar à administração' : 'Ver como participante';
}
function showJoin() {
  const form = el('join-form');
  form.elements.name.value = session.user.user_metadata?.full_name || '';
  el('join-title').textContent = admin ? 'Participar com minha cota' : 'Participar deste bolão';
  show('join',true);
}

function act(control, operation, report = status) {
  return async event => {
    event.preventDefault();
    const button = event.submitter || control;
    if (button.disabled) return;
    button.disabled = true;
    report('');
    try { await operation(event); }
    catch (error) {
      let message = error.message || 'Não foi possível concluir. Tente novamente.';
      if (error.code === 'invalid_credentials' || error.message === 'Invalid login credentials') {
        message = 'E-mail ou senha incorretos. Confira os dados e tente de novo.';
      } else if (error.code === 'email_not_confirmed') {
        message = 'Sua conta ainda aguarda a confirmação do primeiro cadastro. Confira sua caixa de entrada.';
      }
      report(message);
    }
    finally { button.disabled = false; }
  };
}
function renderGames() {
  const day = el('day').value;
  el('games').innerHTML = games.filter(game => !day || game.date === day).map(game =>
    '<article class="game"><div class="game-head"><strong>Concurso '+game.contest+
    '</strong><span class="muted">'+short(game.date)+'</span></div><div class="balls">'+
    game.numbers.map(number => '<span>'+String(number).padStart(2,'0')+'</span>').join('')+
    '</div></article>'
  ).join('') || '<p class="muted">Nenhum jogo registrado no período.</p>';
}
async function loadPool() {
  const revision = ++request;
  show('dashboard',false);
  show('join',false);
  el('title').textContent = el('pool').selectedOptions[0]?.dataset.name || 'Meus bolões';
  el('subtitle').textContent = pool ? 'Cotas da semana e jogos do grupo.' : 'Selecione um bolão para abrir o painel.';
  const end = shift(week,6);
  el('week').value = week;
  el('period').textContent = short(week)+' a '+short(end);
  el('day').min = week;
  el('day').max = end;
  if (!pool) return;
  const id = pool;
  const member = value(await db.from('pool_members').select('user_id')
    .eq('pool_id',id).eq('user_id',session.user.id).maybeSingle());
  if (revision !== request) return;
  if (!member) {
    showJoin();
    if (!manage()) return;
  }
  const paymentQuery = db.from('pool_payments').select('user_id,paid').eq('pool_id',id).eq('week',week);
  if (!manage()) paymentQuery.eq('user_id',session.user.id);
  const responses = await Promise.all([
    db.from('pool_members').select('user_id,name,joined_on').eq('pool_id',id).order('name'),
    db.from('pool_weeks').select('fee_cents').eq('pool_id',id).eq('week',week).maybeSingle(),
    paymentQuery,
    db.from('pool_games').select('date,contest,numbers').eq('pool_id',id)
      .gte('date',week).lte('date',end).order('date',{ascending:false}).order('contest',{ascending:false})
  ]);
  if (revision !== request) return;
  const [members, pricing, payments, records] = responses.map(value);
  const people = members.filter(person => person.joined_on <= end);
  const eligible = new Set(people.map(person => person.user_id));
  const paid = new Set(payments.filter(payment => payment.paid && eligible.has(payment.user_id))
    .map(payment => payment.user_id));
  const amount = pricing?.fee_cents ?? 2500;
  games = records;
  el('fee').value = (amount/100).toFixed(2);
  el('fee-label').textContent = money(amount)+' por pessoa nesta semana.';
  const metrics = manage()
    ? [['Recebido',money(paid.size*amount)],['Falta receber',money((people.length-paid.size)*amount)],['Cotas pagas',paid.size+' de '+people.length]]
    : [['Participantes',people.length],['Minha cota',paid.has(session.user.id)?'Paga':people.some(person=>person.user_id===session.user.id)?'Pendente':'Sem cota']];
  metrics.push(['Jogos na semana',games.length]);
  el('metrics').innerHTML = metrics.map(([label,amount]) =>
    '<div class="metric"><span>'+label+'</span><strong>'+amount+'</strong></div>').join('');
  el('people').innerHTML = people.map(person => {
    const isPaid = paid.has(person.user_id);
    const badge = isPaid ? 'paid' : 'pending';
    const text = isPaid ? 'Pago' : 'Pendente';
    const payment = manage()
      ? '<button class="'+badge+'" data-user="'+person.user_id+'" aria-pressed="'+isPaid+'">'+text+'</button>'
      : person.user_id === session.user.id ? '<span class="'+badge+'">'+text+'</span>' : '';
    return '<div class="row"><span class="person"><span class="avatar">'+
      escape(person.name.slice(0,2).toUpperCase())+'</span>'+escape(person.name)+'</span>'+payment+'</div>';
  }).join('') || '<p class="muted">Nenhum participante nesta semana.</p>';
  renderGames();
  show('fee-form',manage());
  show('add-game',manage());
  show('dashboard',true);
}
async function loadDirectory() {
  const active = session;
  const data = await Promise.all([
    db.from('pools').select('id,name').order('name'),
    db.from('pool_members').select('pool_id').eq('user_id',active.user.id),
    db.rpc('bolao_is_admin')
  ]);
  if (session?.user.id !== active.user.id) return;
  const [pools,memberships,isAdmin] = data.map(value);
  admin = isAdmin;
  const mine = new Set(memberships.map(item => item.pool_id));
  el('pool').innerHTML = '<option value="">Selecione um bolão</option>'+
    pools.map(item => '<option value="'+item.id+'" data-name="'+escape(item.name)+'">'+
      escape(item.name)+'</option>').join('');
  if (!pools.some(item=>item.id===pool)) pool='';
  if (!pool) pool=pools.find(item=>admin||mine.has(item.id))?.id || pools[0]?.id || '';
  el('pool').value=pool;
  updateRoleControls();
  await loadPool();
}
async function onSession(next) {
  const changed = session?.user.id !== next?.user.id;
  session = next;
  show('auth',!session);
  show('app',Boolean(session));
  show('logout',Boolean(session));
  if (changed || !session) void push.refresh(next?.user.id);
  if (!session || changed) {
    request++;
    participantView=false;
    pool='';
    week=monday(today);
    games=[];
    show('join',false);
    show('dashboard',false);
  }
  if (session && changed) await loadDirectory();
}
function showSignup(signup) {
  show('auth-form',!signup);
  show('signup-form',signup);
  show('recovery-form',false);
  el('auth-title').textContent = signup ? 'Criar conta' : 'Entre para acompanhar seus bolões';
}
function normalizePhone(input) {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^0-9]/g,'');
  if (/^\+[1-9][0-9]{7,14}$/.test(trimmed.replace(/[ ()-]/g,''))) return '+'+digits;
  if (/^[0-9 ()-]+$/.test(trimmed)) {
    if (/^[1-9][0-9]{9,10}$/.test(digits)) return '+55'+digits;
    if (/^55[1-9][0-9]{9,10}$/.test(digits)) return '+'+digits;
  }
  throw new Error('Informe um telefone com DDD. Para números de fora do Brasil, inclua o código do país com +.');
}
el('show-signup').onclick = () => { status(''); showSignup(true); el('signup-form').elements.full_name.focus(); };
el('show-login').onclick = () => { status(''); showSignup(false); el('auth-form').elements.email.focus(); };
el('show-recovery').onclick = () => {
  status('');
  const email = el('recovery-form').elements.email;
  email.value = el('auth-form').elements.email.value;
  el('auth-form').elements.password.value = '';
  show('auth-form',false);
  show('recovery-form',true);
  el('auth-title').textContent = 'Recuperar senha';
  email.focus();
};
el('return-login').onclick = () => {
  status('');
  showSignup(false);
  el('auth-form').elements.email.focus();
};
el('recovery-form').onsubmit = act(el('recovery-form'), async event => {
  const email = new FormData(event.currentTarget).get('email').trim();
  const redirectTo = new URL('/confirmar-email.html',window.location.origin).href;
  const {error} = await db.auth.resetPasswordForEmail(email,{redirectTo});
  if (error?.code === 'over_email_send_rate_limit' || error?.status === 429) {
    throw new Error('Aguarde um momento antes de solicitar outro link.');
  }
  if (error && !['user_not_found','email_not_confirmed'].includes(error.code)) {
    throw new Error('Não foi possível solicitar o link agora. Tente novamente.');
  }
  showSignup(false);
  el('auth-form').elements.email.value = email;
  status('Se esse e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Confira também o spam.');
});
el('auth-form').onsubmit = act(el('auth-form'), async event => {
  const form = new FormData(event.currentTarget);
  value(await db.auth.signInWithPassword({email:form.get('email').trim(),password:form.get('password')}));
  el('auth-form').reset();
});
el('signup-form').onsubmit = act(el('signup-form'), async event => {
  const form = new FormData(event.currentTarget);
  const fullName = form.get('full_name').trim().replace(/\s+/g,' ');
  if (!fullName.includes(' ') || fullName.length < 3) throw new Error('Informe seu nome completo.');
  const phone = normalizePhone(form.get('phone'));
  const email = form.get('email').trim();
  const emailRedirectTo = new URL('/confirmar-email.html',window.location.origin).href;
  const data = value(await db.auth.signUp({
    email,password:form.get('password'),
    options:{emailRedirectTo,data:{full_name:fullName,phone}}
  }));
  el('signup-form').reset();
  showSignup(false);
  if (!data.session) {
    el('auth-form').elements.email.value = email;
    status('Confira seu e-mail para confirmar a conta e voltar ao bolão.');
  }
});
el('logout').onclick = act(el('logout'), async () => {
  try { await push.clear(); } catch { /* Signing out must remain available offline. */ }
  value(await db.auth.signOut());
});
el('pool').onchange = act(el('pool'), async event => {
  pool = event.target.value;
  el('day').value = '';
  await loadPool();
});
el('reload-pools').onclick = act(el('reload-pools'),loadDirectory);
el('view-mode').onclick = act(el('view-mode'), async () => {
  if (!admin) return;
  participantView = !participantView;
  updateRoleControls();
  await loadPool();
});
el('week').onchange = act(el('week'), async event => {
  if (event.target.value) week=monday(event.target.value);
  el('day').value='';
  await loadPool();
});
el('day').onchange=renderGames;
el('clear-day').onclick=()=>{el('day').value='';renderGames();};
el('join-form').onsubmit = act(el('join-form'), async event => {
  const data = new FormData(event.currentTarget);
  const target = pool;
  value(await db.rpc('bolao_join',{target,invite:null,display_name:data.get('name').trim()}));
  el('join-form').reset();
  await loadDirectory();
});
el('fee-form').onsubmit = act(el('fee-form'), async () => {
  value(await db.from('pool_weeks').upsert({pool_id:pool,week,fee_cents:Math.round(el('fee').valueAsNumber*100)}));
  await loadPool();
});
el('people').onclick = async event => {
  const button = event.target.closest('button[data-user]');
  if (!button) return;
  await act(button, async () => {
    value(await db.from('pool_payments').upsert({
      pool_id:pool,week,user_id:button.dataset.user,paid:button.getAttribute('aria-pressed')!=='true'
    }));
    await loadPool();
  })(event);
};
const editor = el('editor');
function openEditor(kind) {
  mode=kind;
  selectedPool=pool;
  selectedWeek=week;
  el('feedback').textContent='';
  el('form-title').textContent=kind==='pool'?'Criar bolão':'Registrar jogo';
  el('fields').innerHTML=kind==='pool'
    ? '<label>Nome do bolão <input name="name" placeholder="Bolão Stellantis" minlength="2" maxlength="80" required></label>'
    : '<label>Data do jogo <input name="date" type="date" required></label><label>Concurso <input name="contest" type="number" min="1" max="99999999" step="1" required></label><label>Dezenas <textarea name="numbers" rows="3" required placeholder="Separe por espaços ou vírgulas"></textarea><span class="muted">De 15 a 20 dezenas distintas entre 01 e 25.</span></label>';
  if (kind==='game') el('entry').elements.date.value=el('day').value||(monday(today)===week?today:week);
  editor.showModal();
}
el('create').onclick=()=>openEditor('pool');
el('add-game').onclick=()=>openEditor('game');
el('cancel').onclick=()=>editor.close();
el('entry').onsubmit = act(el('entry'), async event => {
  const data = new FormData(event.currentTarget);
  if (mode==='pool') {
    pool=value(await db.rpc('bolao_create',{pool_name:data.get('name').trim()}));
    el('day').value='';
  } else {
    const tokens=data.get('numbers').trim().split(/[\s,;]+/);
    const numbers=tokens.map(Number).sort((a,b)=>a-b);
    if (numbers.length<15||numbers.length>20||new Set(numbers).size!==numbers.length||
        tokens.some(token=>!/^\d{1,2}$/.test(token)||Number(token)<1||Number(token)>25)) {
      throw new Error('Informe de 15 a 20 dezenas distintas entre 01 e 25.');
    }
    const date=data.get('date');
    value(await db.from('pool_games').insert({pool_id:selectedPool,date,contest:Number(data.get('contest')),numbers}));
    if (pool===selectedPool && week===selectedWeek) { week=monday(date); el('day').value=date; }
  }
  editor.close();
  try { await loadDirectory(); }
  catch (error) { status(error.message); }
}, message => { el('feedback').textContent=message; });
db.auth.onAuthStateChange((_event,next) => {
  setTimeout(() => onSession(next).catch(error=>status(error.message)),0);
});
