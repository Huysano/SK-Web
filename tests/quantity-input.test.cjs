const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function editor(step) {
  const handlers = new Map();
  const field = {type: 'number', step, value: '12', matches: () => true, select() { this.selected = true; }};
  const document = {addEventListener: (type, handler) => handlers.set(type, handler)};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../quantity-input.js'), 'utf8'), {document});
  function event(type, details = {}) {
    let rejected = false;
    handlers.get(type)({target: field, preventDefault: () => { rejected = true; }, ...details});
    return rejected;
  }
  return {field, event};
}

test('touch and keyboard focus select the current quantity, including a second tap', () => {
  for (const [step, keyboard] of [['1', 'numeric'], ['any', 'decimal']]) {
    const {field, event} = editor(step);
    event('pointerdown');
    assert.equal(field.inputMode, keyboard);
    for (const type of ['focusin', 'click', 'click']) {
      field.selected = false;
      event(type);
      assert.equal(field.selected, true);
      assert.equal(field.value, '12');
    }
    field.readOnly = true;
    field.selected = false;
    event('click');
    assert.equal(field.selected, false);
  }
});

test('only numeric input reaches each quantity field, including paste and drop', () => {
  for (const step of ['any', '1']) {
    const {event} = editor(step);
    const insert = data => event('beforeinput', {inputType: 'insertText', data});
    for (const value of ['0', '5', '123']) assert.equal(insert(value), false);
    for (const value of ['e', '-', '+', '1e3', '9 unidades', '1.7.2']) assert.equal(insert(value), true);
    for (const value of ['.', ',', '2.75', '2,75']) assert.equal(insert(value), step === '1');
    for (const [type, source] of [['paste', 'clipboardData'], ['drop', 'dataTransfer']]) {
      assert.equal(event(type, {[source]: {getData: () => '12kg'}}), true);
      assert.equal(event(type, {[source]: {getData: () => '12'}}), false);
    }
    assert.equal(event('beforeinput', {inputType: 'deleteContentBackward', data: null}), false);
  }
});

test('a keyboard that collapses the native selection still replaces only on the first digit', () => {
  const {event, field} = editor('1');
  function type(digits) {
    for (const digit of digits) {
      if (!event('beforeinput', {inputType: 'insertText', data: digit})) field.value += digit;
    }
  }
  event('focusin');
  event('click');
  type('e');
  assert.equal(field.value, '12');
  type('34');
  assert.equal(field.value, '34');
  event('click');
  type('567');
  assert.equal(field.value, '567');
  event('click');
  event('keydown', {key: 'End'});
  type('8');
  assert.equal(field.value, '5678');
});
