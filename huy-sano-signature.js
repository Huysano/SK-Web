console.info('Huy sano');

const moreOptions = document.createElement('button');
moreOptions.className = 'huySanoMoreOptions';
moreOptions.type = 'button';
moreOptions.setAttribute('aria-label', 'Más opciones');
moreOptions.title = 'Más opciones';
moreOptions.textContent = '⋮';

function placeMoreOptions(container, selector, actionsClass = 'huySanoSyncActions') {
  const control = container?.querySelector(selector);
  if (!control) return false;

  const actions = document.createElement('div');
  actions.className = `huySanoHeaderActions ${actionsClass}`;
  control.parentNode.insertBefore(actions, control);
  actions.append(control, moreOptions);
  return true;
}

const adminSyncGroup = document.querySelector('.adminSyncGroup');
const plazaSyncGroup = document.querySelector('.plazaSyncGroup');
const productionSyncGroup = document.querySelector('#productionSync');
const accountActions = document.querySelector('.accionesUsuario');
const frontHeader = document.querySelector('.bar');
let menuPlaced = placeMoreOptions(adminSyncGroup, '#updateAppBtn')
  || placeMoreOptions(plazaSyncGroup, '#syncBtn')
  || placeMoreOptions(productionSyncGroup, '#sync')
  || placeMoreOptions(accountActions, '#actualizarApp', 'huySanoAccountSyncActions');

if (!menuPlaced && frontHeader) {
  const sessionActions = frontHeader.querySelector('#sessionActions');
  const actions = document.createElement('div');
  actions.className = 'huySanoHeaderActions huySanoAccountActions';
  if (sessionActions) {
    sessionActions.parentNode.insertBefore(actions, sessionActions);
    actions.append(sessionActions, moreOptions);
  } else {
    frontHeader.append(actions);
    actions.append(moreOptions);
  }
  menuPlaced = true;
}

if (!menuPlaced) {
  const header = document.querySelector('header');
  const actions = document.createElement('div');
  actions.className = 'huySanoHeaderActions huySanoAccountActions';
  if (header) header.append(actions);
  else document.body.append(actions);
  actions.append(moreOptions);
}

const aboutDialog = document.createElement('dialog');
aboutDialog.className = 'huySanoAboutDialog';
aboutDialog.setAttribute('aria-labelledby', 'huySanoAboutTitle');
const aboutHeader = document.createElement('div');
aboutHeader.className = 'huySanoAboutHeader';
const aboutTitle = document.createElement('h2');
aboutTitle.id = 'huySanoAboutTitle';
aboutTitle.textContent = 'Acerca de';
const closeButton = document.createElement('button');
closeButton.className = 'huySanoAboutClose';
closeButton.type = 'button';
closeButton.setAttribute('aria-label', 'Cerrar');
closeButton.textContent = '×';
aboutHeader.append(aboutTitle, closeButton);

const aboutCopy = document.createElement('p');
aboutCopy.textContent = 'Idea y arquitectura por Nelson caste ¡Huy Sano!';
aboutDialog.append(aboutHeader, aboutCopy);

moreOptions.addEventListener('click', () => aboutDialog.showModal());
closeButton.addEventListener('click', () => aboutDialog.close());
aboutDialog.addEventListener('click', event => {
  if (event.target === aboutDialog) aboutDialog.close();
});

const signature = document.createElement('div');
signature.className = 'huySanoSignature';
signature.setAttribute('aria-hidden', 'true');
signature.textContent = 'Huy sano';
document.body.append(signature, aboutDialog);
window.setTimeout(() => signature.remove(), 45);
