const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const signatureScript = fs.readFileSync(path.join(root, 'huy-sano-signature.js'), 'utf8');

const sharedVersion = '20261222-global-menu-language';
const syncMenuCssVersion = '20261222-sync-menu-row';
const authorMessage = 'Idea y arquitectura por Nelson caste ¡Huy Sano!';
const adminLanguageScript = fs.readFileSync(path.join(root, 'admin-language.js'), 'utf8');

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.attributes = {};
    this.listeners = {};
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.hidden = false;
    this.className = '';
  }

  get nextElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children;
    return siblings[siblings.indexOf(this) + 1] || null;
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
    if (child.parentNode) {
      const siblings = child.parentNode.children;
      siblings.splice(siblings.indexOf(child), 1);
    }
    const index = this.children.indexOf(reference);
    child.parentNode = this;
    this.children.splice(index, 0, child);
  }

  querySelector(selector) {
    const matches = element => selector.startsWith('#')
      ? element.id === selector.slice(1)
      : selector.startsWith('.')
        ? element.className.split(/\s+/).includes(selector.slice(1))
        : false;

    for (const child of this.children) {
      if (matches(child)) return child;
      const match = child.querySelector(selector);
      if (match) return match;
    }
    return null;
  }

  querySelectorAll(selector) {
    const matches = element => selector === '[data-interface-language]'
      ? element.dataset.interfaceLanguage !== undefined
      : selector.startsWith('.')
        ? element.className.split(/\s+/).includes(selector.slice(1))
        : false;
    return this.children.flatMap(child => [
      ...(matches(child) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }

  contains(element) {
    return this === element || this.children.some(child => child.contains(element));
  }

  addEventListener(name, listener) {
    this.listeners[name] = listener;
  }

  remove() {
    if (this.parentNode) {
      const siblings = this.parentNode.children;
      siblings.splice(siblings.indexOf(this), 1);
    }
    this.removed = true;
  }

  focus() {
    this.focused = true;
  }

  dispatch(name, event = {}) {
    this.listeners[name]?.(event);
  }
}

function runSignatureScript(body, { language = 'es' } = {}) {
  const timeouts = [];
  const consoleMessages = [];
  const dispatched = [];
  const documentListeners = {};
  const localStorage = {
    value: language,
    getItem() { return this.value; },
    setItem(key, value) { this.value = value; },
  };
  vm.runInNewContext(signatureScript, {
    document: {
      body,
      documentElement: new Element('html'),
      createElement: tagName => new Element(tagName),
      querySelector: selector => body.querySelector(selector),
      addEventListener: (name, listener) => { documentListeners[name] = listener; },
    },
    window: {
      setTimeout: (callback, delay) => timeouts.push({ callback, delay }),
      dispatchEvent: event => dispatched.push(event),
    },
    CustomEvent: class {
      constructor(type, options) {
        this.type = type;
        this.detail = options.detail;
      }
    },
    localStorage,
    console: { info: (...message) => consoleMessages.push(message) },
  });
  return { timeouts, consoleMessages, dispatched, localStorage, documentListeners };
}

test('all active apps load the versioned shared menu and offline caches', () => {
  const apps = [
    ['.', 'sw.js'],
    ['analisis', null],
    ['plaza', 'plaza/sw.js'],
    ['desmin', 'desmin/sw.js'],
    ['frentes', 'frentes/sw.js'],
    ['obras-civiles', 'obras-civiles/sw.js'],
    ['produccion', 'produccion/sw.js'],
    ['selectivos', 'selectivos/sw.js'],
  ];

  for (const [app, worker] of apps) {
    const html = fs.readFileSync(path.join(root, app, 'index.html'), 'utf8');
    assert.match(html, /<meta name="author" content="Huy sano">/);
    const cssVersion = app === 'analisis' ? sharedVersion : syncMenuCssVersion;
    assert.match(html, new RegExp(`huy-sano-signature\\.css\\?v=${cssVersion}`));
    assert.match(html, new RegExp(`huy-sano-signature\\.js\\?v=${sharedVersion}`));
    if (worker) {
      const source = fs.readFileSync(path.join(root, worker), 'utf8');
      assert.match(source, new RegExp(`huy-sano-signature\\.css\\?v=${cssVersion}`));
      assert.match(source, new RegExp(`huy-sano-signature\\.js\\?v=${sharedVersion}`));
      if (worker === 'frentes/sw.js') assert.match(source, /const CACHE='sk-frentes-'\+VERSION\+'-sync-menu-row'/);
      else if (worker !== 'sw.js') assert.match(source, new RegExp(`(?:VERSION|CACHE)='[^']*${syncMenuCssVersion}'`));
    }
  }
});

test('sync and menu remain in a centered horizontal row inside headers', () => {
  const css = fs.readFileSync(path.join(root, 'huy-sano-signature.css'), 'utf8');
  const [, rules] = css.match(/\.huySanoSyncMenuGroup\s*\{([^}]*)\}/) || [];
  assert.ok(rules);
  assert.match(rules, /display:\s*flex\s*;/);
  assert.match(rules, /flex-direction:\s*row\s*;/);
  assert.match(rules, /align-items:\s*center\s*;/);
});

test('SK Admin keeps sync details together and exposes one language-and-author menu', () => {
  const body = new Element('body');
  const header = new Element('header');
  const actions = new Element('div');
  actions.className = 'headerActions';
  const install = new Element('button');
  install.id = 'installBtn';
  const syncGroup = new Element('div');
  syncGroup.className = 'adminSyncGroup';
  const sync = new Element('button');
  sync.id = 'updateAppBtn';
  const syncInfo = new Element('small');
  syncInfo.id = 'adminLastSync';
  syncGroup.append(sync, syncInfo);
  actions.append(install, syncGroup);
  header.append(actions);
  body.append(header);

  const run = runSignatureScript(body);
  const toolbar = actions.querySelector('.huySanoSyncMenuGroup');
  const menu = toolbar.querySelector('.huySanoMenu');
  const moreOptions = menu.querySelector('.huySanoMoreOptions');
  const panel = menu.querySelector('.huySanoMenuPanel');
  const languageButtons = panel.querySelectorAll('[data-interface-language]');
  const buttons = body.querySelectorAll('.huySanoMoreOptions');

  assert.deepEqual(run.consoleMessages, [['Huy sano']]);
  assert.equal(buttons.length, 1);
  assert.deepEqual(toolbar.children, [syncGroup, menu]);
  assert.deepEqual(syncGroup.children, [sync, syncInfo]);
  assert.equal(moreOptions.textContent, '⋮');
  assert.equal(moreOptions.attributes['aria-label'], 'Más opciones');
  assert.equal(panel.children[0].textContent, 'Idioma');
  assert.deepEqual(languageButtons.map(button => button.textContent), ['Español', 'English']);
  assert.equal(panel.children[2].textContent, authorMessage);
  assert.equal(languageButtons[0].attributes['aria-pressed'], 'true');

  moreOptions.dispatch('click');
  assert.equal(panel.hidden, false);
  assert.equal(moreOptions.attributes['aria-expanded'], 'true');
  languageButtons[1].dispatch('click');
  assert.equal(run.localStorage.value, 'en');
  assert.equal(languageButtons[1].attributes['aria-pressed'], 'true');
  assert.equal(run.dispatched[0].type, 'skweb-language-changed');
  assert.equal(run.dispatched[0].detail.language, 'en');
  assert.equal(panel.hidden, true);

  assert.deepEqual(run.timeouts.map(({ delay }) => delay), [45]);
  run.timeouts[0].callback();
  assert.equal(body.querySelector('.huySanoSignature'), null);
});

test('other sync headers keep their information under the sync control', () => {
  for (const [groupSelector, syncId] of [
    ['.plazaSyncGroup', 'syncBtn'],
    ['#productionSync', 'sync'],
  ]) {
    const body = new Element('body');
    const header = new Element('header');
    const group = new Element('div');
    group.id = groupSelector.startsWith('#') ? groupSelector.slice(1) : undefined;
    group.className = groupSelector.startsWith('.') ? groupSelector.slice(1) : '';
    const sync = new Element('button');
    sync.id = syncId;
    const status = new Element('small');
    status.textContent = 'SIN SINCRONIZAR';
    group.append(sync, status);
    header.append(group);
    body.append(header);

    runSignatureScript(body);
    const toolbar = header.querySelector('.huySanoSyncMenuGroup');
    assert.deepEqual(toolbar.children[0], group);
    assert.equal(group.children[1], status);
    assert.equal(toolbar.querySelectorAll('.huySanoMoreOptions').length, 1);
  }
});

test('Frentes keeps its version stamp beneath sync when adding the menu', () => {
  const body = new Element('body');
  const workspace = new Element('section');
  const accountBar = new Element('div');
  accountBar.className = 'accountBar';
  const sync = new Element('button');
  sync.id = 'sync';
  const versionStamp = new Element('div');
  versionStamp.className = 'appVersionStamp';
  accountBar.append(sync);
  workspace.append(accountBar, versionStamp);
  body.append(workspace);

  runSignatureScript(body);
  const toolbar = accountBar.querySelector('.huySanoSyncMenuGroup');
  const details = toolbar.querySelector('.huySanoSyncDetails');

  assert.deepEqual(details.children, [sync, versionStamp]);
  assert.equal(toolbar.children[1].className, 'huySanoMenu');
});

test('Análisis places only Acerca de next to INSTALAR APP', () => {
  const body = new Element('body');
  const aside = new Element('aside');
  const userActions = new Element('div');
  userActions.className = 'usuario';
  const install = new Element('button');
  install.id = 'instalarApp';
  const update = new Element('button');
  update.id = 'actualizarApp';
  const controls = new Element('div');
  controls.className = 'accionesUsuario';
  controls.append(update);
  userActions.append(install, controls);
  aside.append(userActions);
  body.append(aside);

  runSignatureScript(body);
  const actions = userActions.querySelector('.huySanoAnalysisInstallGroup');
  const menu = actions.querySelector('.huySanoMenu');
  const panel = menu.querySelector('.huySanoMenuPanel');

  assert.deepEqual(actions.children, [install, menu]);
  assert.equal(actions.querySelectorAll('.huySanoMoreOptions').length, 1);
  assert.equal(panel.children[0].textContent, 'Acerca de');
  assert.equal(panel.children[1].textContent, authorMessage);
  assert.equal(panel.querySelectorAll('[data-interface-language]').length, 0);
  assert.equal(userActions.querySelector('#actualizarApp'), update);
});

test('shared menu and language support add no inline styles or duplicate controls', () => {
  assert.doesNotMatch(signatureScript, /\.style\b|innerHTML/);
  assert.doesNotMatch(adminLanguageScript, /\.style\b|innerHTML|createElement\(['"]style['"]\)/);
  assert.doesNotMatch(signatureScript, /createElement\(['"]dialog['"]\)/);

  const signatureCss = fs.readFileSync(path.join(root, 'huy-sano-signature.css'), 'utf8');
  assert.match(signatureCss, /\.huySanoMoreOptions\s*\{[^}]*background:\s*transparent/s);
  assert.match(signatureCss, /\.huySanoMoreOptions\s*\{[^}]*border:\s*0/s);
  assert.match(signatureCss, /\.huySanoMoreOptions\s*\{[^}]*box-shadow:\s*none/s);
  assert.match(signatureCss, /\.huySanoAnalysisInstallGroup/);
  const analysisPanelRules = [...signatureCss.matchAll(/\.huySanoAnalysisInstallGroup \.huySanoMenuPanel\s*\{([^}]*)\}/gs)];
  assert.ok(analysisPanelRules.length > 0);
  assert.match(analysisPanelRules[0][1], /right:\s*0/);
  assert.ok(analysisPanelRules.every(([, declarations]) => !/left\s*:/.test(declarations)));
});
