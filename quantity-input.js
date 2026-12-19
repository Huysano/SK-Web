// Cantidades en movimientos de bodega y en las filas de repuestos agregadas al formulario.
(() => {
  'use strict';

  const fields = [
    'input[name="quantity"]', 'input[name="cantidad"]',
    'input[data-delivery-quantity]', 'input[data-income-quantity]',
    '.quantityStepper input'
  ].join(',');

  function editable(field) {
    return field?.type === 'number' && !field.readOnly && !field.disabled && field.matches(fields);
  }

  function setKeyboard(field) {
    field.inputMode = field.step === '1' ? 'numeric' : 'decimal';
  }

  let replaceOnEntry = null;

  function select(event) {
    const field = event.target;
    if (editable(field)) {
      setKeyboard(field);
      field.select();
      replaceOnEntry = field;
    }
  }

  document.addEventListener('pointerdown', event => {
    if (editable(event.target)) setKeyboard(event.target);
  });
  // El clic sucede después de que el navegador coloca el cursor al tocar el campo.
  document.addEventListener('click', select);
  document.addEventListener('focusin', select);
  document.addEventListener('focusout', () => { replaceOnEntry = null; });
  document.addEventListener('keydown', event => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      replaceOnEntry = null;
    }
  });

  function validInsertion(field, text) {
    return field.step === '1' ? /^\d+$/.test(text) : /^\d*(?:[.,]\d*)?$/.test(text);
  }

  document.addEventListener('beforeinput', event => {
    const field = event.target;
    if (!editable(field)) return;
    if (event.inputType.startsWith('insert')) {
      const text = event.data ?? event.dataTransfer?.getData('text/plain');
      if (text != null && !validInsertion(field, text)) {
        event.preventDefault();
        return;
      }
      // Los teclados móviles pueden contraer la selección nativa de type=number.
      if (replaceOnEntry === field && text) field.value = '';
    }
    replaceOnEntry = null;
  }, true);

  // Algunos teclados y navegadores no incluyen el portapapeles en beforeinput.
  for (const [type, source] of [['paste', 'clipboardData'], ['drop', 'dataTransfer']]) {
    document.addEventListener(type, event => {
      if (editable(event.target) && event[source] &&
          !validInsertion(event.target, event[source].getData('text/plain'))) event.preventDefault();
    }, true);
  }
})();
