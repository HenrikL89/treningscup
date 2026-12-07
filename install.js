// Installation is local to the device; never handles invitation codes or sessions.
(() => {
  let deferred = null, installed = false;
  const mode = window.matchMedia('(display-mode: standalone)');
  const standalone = () => installed || mode.matches || navigator.standalone === true;
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(navigator.userAgent);
  const byId = id => document.getElementById(id);
  function update(message) {
    const panel = byId('install-panel'), button = byId('install-button'), help = byId('install-help');
    if (!panel || !button || !help) return;
    panel.hidden = standalone();
    button.hidden = !deferred;
    help.textContent = message || (apple ? 'iPhone/iPad: Åpne i Safari, trykk Del (firkant med pil opp), velg Legg til på Hjem-skjerm. Slå på Åpne som nettapp hvis valget vises, og trykk Legg til.' : deferred ? 'Trykk Installer appen og bekreft i nettleseren.' : android ? 'Android: Åpne i Chrome. Trykk ⋮ øverst og velg Installer app eller Legg til på startskjermen. Hvis du allerede har installert appen, finner du den blant appene dine.' : 'Åpne i Chrome eller Edge og se etter Installer app i adressefeltet eller nettlesermenyen. På mobilen kan du også legge siden til på hjemskjermen.');
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); deferred = event; update();
  });
  window.addEventListener('appinstalled', () => { installed = true; deferred = null; update(); });
  if (mode.addEventListener) mode.addEventListener('change', () => update());
  document.addEventListener('DOMContentLoaded', () => {
    const panel = byId('install-panel');
    if (new URLSearchParams(location.search).get('install') === '1') panel.open = true;
    byId('install-button').addEventListener('click', async () => {
      const prompt = deferred;
      if (!prompt) { update(); return; }
      deferred = null; byId('install-button').disabled = true;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') {
          update('Installasjonen er bekreftet. Se etter Treningscup blant appene dine.');
        } else update('Installasjonen ble avbrutt. Du kan også installere fra nettlesermenyen.');
      } catch { update('Nettleseren kunne ikke vise installasjonsvinduet. Bruk nettlesermenyen i stedet.'); }
      finally { byId('install-button').disabled = false; }
    });
    update();
  });
})();
