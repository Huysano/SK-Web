console.info('Huy sano');

const moreOptions = document.createElement('button');
moreOptions.className = 'huySanoMoreOptions';
moreOptions.type = 'button';
moreOptions.setAttribute('aria-label', 'Más opciones');
moreOptions.title = 'Más opciones';
moreOptions.textContent = '⋮';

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
document.body.append(signature, moreOptions, aboutDialog);
window.setTimeout(() => signature.remove(), 45);
