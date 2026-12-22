console.info('Huy sano');

const languageKey = 'skweb-interface-language';
const authorMessage = 'Idea y arquitectura por Nelson caste ¡Huy Sano!';
const analysisInstallButton = document.querySelector('#instalarApp');
const isAnalysis = Boolean(analysisInstallButton);

const menu = document.createElement('div');
menu.className = 'huySanoMenu';
menu.dataset.languageMenu = '';

const moreOptions = document.createElement('button');
moreOptions.className = 'huySanoMoreOptions';
moreOptions.type = 'button';
moreOptions.setAttribute('aria-label', isAnalysis ? 'Acerca de' : 'Más opciones');
moreOptions.title = isAnalysis ? 'Acerca de' : 'Más opciones';
moreOptions.setAttribute('aria-expanded', 'false');
moreOptions.setAttribute('aria-controls', 'huySanoMenuPanel');
moreOptions.textContent = '⋮';

const panel = document.createElement('div');
panel.id = 'huySanoMenuPanel';
panel.className = 'huySanoMenuPanel';
panel.hidden = true;
panel.setAttribute('role', 'group');

const heading = document.createElement('h2');
heading.className = 'huySanoMenuHeading';
heading.id = 'huySanoMenuHeading';
heading.textContent = isAnalysis ? 'Acerca de' : 'Idioma';
panel.setAttribute('aria-labelledby', heading.id);
panel.append(heading);

const languageButtons = [];
if (!isAnalysis) {
  panel.setAttribute('aria-label', 'Idioma y autoría');
  const languageGroup = document.createElement('div');
  languageGroup.className = 'huySanoLanguageOptions';
  languageGroup.setAttribute('role', 'group');
  languageGroup.setAttribute('aria-labelledby', heading.id);

  for (const [value, label] of [['es', 'Español'], ['en', 'English']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.interfaceLanguage = value;
    button.lang = value;
    button.textContent = label;
    languageGroup.append(button);
    languageButtons.push(button);
  }

  panel.append(languageGroup);
} else {
  panel.setAttribute('aria-label', 'Acerca de');
}

const author = document.createElement('p');
author.className = 'huySanoAuthor';
author.textContent = authorMessage;
panel.append(author);
menu.append(moreOptions, panel);

const signature = document.createElement('div');
signature.className = 'huySanoSignature';
signature.setAttribute('aria-hidden', 'true');
signature.textContent = 'Huy sano';
document.body.append(signature);
window.setTimeout(() => signature.remove(), 45);

function setLanguage(language, notify = false) {
  const selected = language === 'en' ? 'en' : 'es';
  document.documentElement.lang = selected;
  heading.textContent = selected === 'en' ? 'Language' : 'Idioma';
  moreOptions.setAttribute('aria-label', selected === 'en' ? 'More options' : 'Más opciones');
  moreOptions.title = selected === 'en' ? 'More options' : 'Más opciones';
  for (const button of languageButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.interfaceLanguage === selected));
  }
  if (notify) {
    window.dispatchEvent(new CustomEvent('skweb-language-changed', { detail: { language: selected } }));
  }
}

let language = 'es';
try {
  language = localStorage.getItem(languageKey) === 'en' ? 'en' : 'es';
} catch {}
if (!isAnalysis) setLanguage(language);

const closeMenu = () => {
  panel.hidden = true;
  moreOptions.setAttribute('aria-expanded', 'false');
};

moreOptions.addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  moreOptions.setAttribute('aria-expanded', String(!panel.hidden));
});

for (const button of languageButtons) {
  button.addEventListener('click', () => {
    language = button.dataset.interfaceLanguage;
    try {
      localStorage.setItem(languageKey, language);
    } catch {}
    setLanguage(language, true);
    closeMenu();
    moreOptions.focus();
  });
}

document.addEventListener('click', event => {
  if (!menu.contains(event.target)) closeMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    closeMenu();
    moreOptions.focus();
  }
});

if (analysisInstallButton) {
  const actions = document.createElement('div');
  actions.className = 'huySanoAnalysisInstallGroup';
  analysisInstallButton.parentNode.insertBefore(actions, analysisInstallButton);
  actions.append(analysisInstallButton, menu);
} else {
  const syncGroup = document.querySelector('.adminSyncGroup')
    || document.querySelector('.plazaSyncGroup')
    || document.querySelector('#productionSync');

  if (syncGroup) {
    const actions = document.createElement('div');
    actions.className = 'huySanoSyncMenuGroup';
    syncGroup.parentNode.insertBefore(actions, syncGroup);
    actions.append(syncGroup, menu);
  } else {
    const syncButton = document.querySelector('#sync');
    const accountBar = syncButton?.parentNode;
    if (syncButton && accountBar) {
      const actions = document.createElement('div');
      actions.className = 'huySanoSyncMenuGroup';
      const syncDetails = document.createElement('div');
      syncDetails.className = 'huySanoSyncDetails';
      accountBar.insertBefore(actions, syncButton);
      actions.append(syncDetails, menu);
      syncDetails.append(syncButton);
      const versionStamp = accountBar.nextElementSibling;
      if (versionStamp?.className.split(/\s+/).includes('appVersionStamp')) syncDetails.append(versionStamp);
    } else {
      const header = document.querySelector('header');
      if (header) header.append(menu);
      else document.body.append(menu);
    }
  }
}
