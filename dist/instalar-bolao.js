(() => {
  const help = document.getElementById('install-help');
  const button = document.getElementById('install-button');
  let installPrompt;
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
    help.hidden = true;
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    if (help.hidden) return;
    event.preventDefault();
    installPrompt = event;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = undefined;
    help.hidden = true;
  });
  button.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = undefined;
    button.hidden = true;
    try {
      const { outcome } = await prompt.prompt();
      if (outcome === 'accepted') help.hidden = true;
    } catch {
      // The browser's menu instructions are still available.
    }
  });
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/bolao-sw.js').catch(() => {
      // Menu-based installation still works in supported browsers.
    });
  }
})();
