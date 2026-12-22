const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const signatureScript = fs.readFileSync(path.join(root, 'huy-sano-signature.js'), 'utf8');

test('the signature, menu, and about dialog are available in every active app', () => {
  for (const app of ['.', 'analisis', 'plaza', 'desmin', 'frentes', 'obras-civiles', 'produccion', 'selectivos']) {
    const html = fs.readFileSync(path.join(root, app, 'index.html'), 'utf8');
    assert.match(html, /<meta name="author" content="Huy sano">/);
    assert.match(html, /Firma discreta del proyecto\./);
    assert.match(html, /huy-sano-signature\.css\?v=20261222-huy-sano-menu/);
    assert.match(html, /huy-sano-signature\.js\?v=20261222-huy-sano-menu/);
  }

  const appended = [];
  const timeouts = [];
  const consoleMessages = [];
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.attributes = {};
      this.listeners = {};
      this.children = [];
      this.parentNode = null;
    }

    setAttribute(name, value) {
      this.attributes[name] = value;
    }

    append(...children) {
      for (const child of children) {
        if (child.parentNode) {
          const siblings = child.parentNode.children;
          siblings.splice(siblings.indexOf(child), 1);
        }
        child.parentNode = this;
        this.children.push(child);
      }
    }

    insertBefore(child, reference) {
      const index = this.children.indexOf(reference);
      child.parentNode = this;
      this.children.splice(index, 0, child);
    }

    querySelector(selector) {
      const matches = element => selector.startsWith('#')
        ? element.id === selector.slice(1)
        : element.className === selector.slice(1);

      for (const child of this.children) {
        if (matches(child)) return child;
        const match = child.querySelector(selector);
        if (match) return match;
      }
      return null;
    }

    addEventListener(name, listener) {
      this.listeners[name] = listener;
    }

    showModal() {
      this.open = true;
    }

    close() {
      this.open = false;
    }

    remove() {
      this.removed = true;
    }

    dispatch(name, event = {}) {
      this.listeners[name](event);
    }
  }

  const adminSyncGroup = new Element('div');
  const syncControl = new Element('button');
  syncControl.id = 'updateAppBtn';
  adminSyncGroup.append(syncControl);

  vm.runInNewContext(signatureScript, {
    document: {
      createElement(tagName) {
        const element = new Element(tagName);
        return element;
      },
      querySelector: selector => selector === '.adminSyncGroup' ? adminSyncGroup : null,
      body: { append: (...children) => appended.push(...children) },
    },
    window: { setTimeout: (callback, delay) => timeouts.push({ callback, delay }) },
    console: { info: (...message) => consoleMessages.push(message) },
  });

  const [signature, dialog] = appended;
  const moreOptions = adminSyncGroup.querySelector('.huySanoMoreOptions');
  assert.deepEqual(consoleMessages, [['Huy sano']]);
  assert.equal(signature.textContent, 'Huy sano');
  assert.equal(signature.attributes['aria-hidden'], 'true');
  assert.equal(moreOptions.parentNode.className, 'huySanoHeaderActions huySanoSyncActions');
  assert.equal(moreOptions.parentNode.parentNode, adminSyncGroup);
  assert.equal(moreOptions.textContent, '⋮');
  assert.equal(moreOptions.attributes['aria-label'], 'Más opciones');
  assert.equal(moreOptions.title, 'Más opciones');
  assert.equal(dialog.tagName, 'dialog');
  assert.equal(dialog.children[0].children[0].textContent, 'Acerca de');
  assert.equal(dialog.children[1].textContent, 'Idea y arquitectura por Nelson caste ¡Huy Sano!');

  moreOptions.dispatch('click');
  assert.equal(dialog.open, true);
  dialog.children[0].children[1].dispatch('click');
  assert.equal(dialog.open, false);
  moreOptions.dispatch('click');
  dialog.dispatch('click', { target: dialog });
  assert.equal(dialog.open, false);
  assert.deepEqual(timeouts.map(({ delay }) => delay), [45]);
  timeouts[0].callback();
  assert.equal(signature.removed, true);

  for (const [containerSelector, controlId] of [
    ['.plazaSyncGroup', 'syncBtn'],
    ['#productionSync', 'sync'],
    ['.accionesUsuario', 'actualizarApp'],
    ['.bar', 'sessionActions'],
  ]) {
    const container = new Element('div');
    const control = new Element('button');
    control.id = controlId;
    container.append(control);

    vm.runInNewContext(signatureScript, {
      document: {
        createElement: tagName => new Element(tagName),
        querySelector: selector => selector === containerSelector ? container : null,
        body: { append: () => {} },
      },
      window: { setTimeout: () => {} },
      console: { info: () => {} },
    });

    const actions = control.parentNode;
    assert.match(actions.className, /^huySanoHeaderActions /);
    assert.equal(actions.children[0], control);
    assert.equal(actions.children[1].className, 'huySanoMoreOptions');
    assert.equal(actions.parentNode, container);
  }

  const signatureCss = fs.readFileSync(path.join(root, 'huy-sano-signature.css'), 'utf8');
  assert.match(signatureCss, /\.huySanoHeaderActions \.huySanoMoreOptions\s*\{/);
  assert.doesNotMatch(signatureCss, /\.huySanoMoreOptions\s*\{[^}]*position:\s*fixed/s);
});
