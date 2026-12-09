export function initPush(db) {
  const get = id => document.getElementById(id);
  const panel = get('push-settings'), enable = get('push-turn-on'),
    disable = get('push-turn-off'), status = get('push-status');
  let account, revision = 0, ready, registration;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const supported = () => (!isIOS || standalone) && 'PushManager' in window &&
    'Notification' in window && 'serviceWorker' in navigator;
  async function request(body) {
    const { data, error } = await db.functions.invoke('bolao-push', { body });
    if (error) throw error;
    return data;
  }
  async function worker() {
    if (registration?.active) return registration;
    if (!ready) {
      ready = navigator.serviceWorker.register('/bolao-sw.js')
        .then(() => Promise.race([navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('worker')), 8000))]))
        .then(result => (registration = result))
        .finally(() => { ready = undefined; });
    }
    return ready;
  }
  async function refresh(user) {
    const current = ++revision;
    account = user;
    panel.hidden = !user;
    if (!user) return;
    enable.disabled = true;
    disable.hidden = true;
    if (!supported()) {
      status.textContent = isIOS && !standalone
        ? 'No iPhone, adicione o Bolão à tela inicial pelo Safari e abra pelo ícone para ativar.'
        : 'Este navegador não oferece avisos. No Android, abra o Bolão no Chrome.';
      return;
    }
    if (Notification.permission === 'denied') {
      status.textContent = 'Notificações bloqueadas. Libere nas configurações do navegador ou do celular.';
      return;
    }
    status.textContent = 'Os avisos aparecem mesmo com o Bolão fechado.';
    try {
      const subscription = await (await worker()).pushManager.getSubscription();
      const active = subscription && (await request({ op: 'status', endpoint: subscription.endpoint })).active;
      if (current !== revision) return;
      if (active) {
        disable.hidden = false;
        enable.disabled = true;
        status.textContent = 'Avisos ativos neste aparelho.';
      } else {
        enable.disabled = false;
      }
    } catch {
      if (current !== revision) return;
      enable.disabled = false;
      status.textContent = 'Não foi possível conferir os avisos. Toque em Ativar avisos para tentar novamente.';
    }
  }
  enable.onclick = async () => {
    const user = account;
    if (!user || !supported()) return;
    enable.disabled = true;
    let fresh;
    try {
      // Permission must be requested immediately after the participant's tap.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { await refresh(user); return; }
      const reg = await worker();
      let sub = await reg.pushManager.getSubscription();
      if (sub && !(await request({ op: 'status', endpoint: sub.endpoint })).active) {
        await sub.unsubscribe();
        sub = null;
      }
      if (!sub) {
        const { publicKey } = await request({ op: 'key' });
        const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4-publicKey.length%4)%4)), c => c.charCodeAt(0));
        sub = fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      if (user !== account) throw new Error('session');
      if (!(await request({ op: 'subscribe', ...sub.toJSON() })).active) throw new Error('opt-in');
      disable.hidden = false;
      status.textContent = 'Avisos ativos neste aparelho.';
    } catch {
      if (fresh) await fresh.unsubscribe().catch(() => {});
      if (user !== account) return;
      enable.disabled = false;
      status.textContent = 'Não deu para ativar os avisos. Tente de novo pelo Chrome ou pelo ícone do Bolão.';
    }
  };
  async function clear() {
    if (!supported()) return;
    const reg = registration || await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    try { await request({ op: 'unsubscribe', endpoint: sub.endpoint }); }
    finally { await sub.unsubscribe(); }
  }
  disable.onclick = async () => {
    const user = account;
    disable.disabled = true;
    try { await clear(); }
    catch {
      if (user === account) status.textContent = 'Não foi possível confirmar a desativação. Confira a permissão no celular.';
    } finally { disable.disabled = false; }
    if (user === account) await refresh(user);
  };
  return { refresh, clear };
}
