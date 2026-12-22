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
    assert.match(html, /huy-sano-signature\.css\?v=20261222-huy-sano/);
    assert.match(html, /huy-sano-signature\.js\?v=20261222-huy-sano/);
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
    }

    setAttribute(name, value) {
      this.attributes[name] = value;
    }

    append(...children) {
      this.children.push(...children);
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

  vm.runInNewContext(signatureScript, {
    document: {
      createElement(tagName) {
        const element = new Element(tagName);
        return element;
      },
      body: { append: (...children) => appended.push(...children) },
    },
    window: { setTimeout: (callback, delay) => timeouts.push({ callback, delay }) },
    console: { info: (...message) => consoleMessages.push(message) },
  });

  const [signature, moreOptions, dialog] = appended;
  assert.deepEqual(consoleMessages, [['Huy sano']]);
  assert.equal(signature.textContent, 'Huy sano');
  assert.equal(signature.attributes['aria-hidden'], 'true');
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
});
