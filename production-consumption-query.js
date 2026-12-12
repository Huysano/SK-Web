// Vista de solo lectura. El registro y la sincronización pertenecen a Producción.
(() => {
  'use strict';
  const section = document.getElementById('queries');
  const form = section.querySelector('#productionConsumptionFilters');
  const {from,to,search} = form.elements;
  const status = section.querySelector('[role="status"]');
  const table = section.querySelector('.tableWrap');
  const excel = section.querySelector('#productionConsumptionExcel');
  const tabs = section.querySelectorAll('[data-summary]');
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const displayDate = value => value.split('-').reverse().join('/');
  const clock = new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const hour = value => Number.isFinite(Date.parse(value)) ? clock.format(new Date(value)) : '';
  const headers = {
    detail:['Fecha','Hora registro','Equipo','Repuesto','Cantidad','Mecánico','Registrado por'],
    daily:['Fecha','Equipo','Repuesto','Cantidad'],
    part:['Repuesto','Cantidad']
  };
  let generation = 0, records = null, mode = 'detail', values = [];

  function summarize(rows) {
    if (mode === 'detail') return rows.map(row => [
      displayDate(row.date),hour(row.timestamp),row.assetLabel || row.assetId,
      row.item,row.quantity,row.person,row.operator
    ]);
    // El servicio de movimientos identifica el equipo por ID y devuelve el nombre del repuesto.
    const groups = new Map();
    for (const row of rows) {
      const equipment = row.assetLabel || row.assetId;
      const key = JSON.stringify(mode === 'daily' ? [row.date,row.assetId || equipment,row.item] : [row.item]);
      if (!groups.has(key)) groups.set(key,mode === 'daily'
        ? [displayDate(row.date),equipment,row.item,0] : [row.item,0]);
      const group = groups.get(key);
      group[group.length-1] += Number(row.quantity);
    }
    const result = [...groups.values()];
    if (mode === 'part') result.sort((a,b) => a[0].localeCompare(b[0],'es',{numeric:true}));
    return result;
  }

  function drawRow(cells,tag) {
    const tr = document.createElement('tr');
    for (const [index,value] of cells.entries()) {
      const cell = document.createElement(tag);
      if (tag === 'th') cell.scope = 'col';
      else cell.dataset.label = headers[mode][index];
      cell.textContent = value === '' || value == null ? '—' : value;
      tr.append(cell);
    }
    return tr;
  }

  function render() {
    if (!records) return;
    table.dataset.summary = mode;
    const terms = normalize(search.value).split(/\s+/).filter(Boolean);
    const rows = records.filter(row => terms.every(term => row.searchText.includes(term)));
    values = summarize(rows);
    excel.disabled = table.hidden = !values.length;
    section.querySelector('thead').replaceChildren(drawRow(headers[mode],'th'));
    section.querySelector('tbody').replaceChildren(...values.map(row => drawRow(row,'td')));
    if (!rows.length) {
      status.textContent = records.length ? 'Ningún consumo coincide con la búsqueda.' : 'No hay consumos confirmados en Producción para estas fechas.';
      return;
    }
    const total = rows.reduce((sum,row) => sum + Number(row.quantity),0);
    status.textContent = rows.length + (rows.length === 1 ? ' consumo' : ' consumos') +
      ' · Cantidad total: ' + total.toLocaleString('es-CO') + (mode === 'detail' ? '' : ' · Agrupación por nombre del repuesto');
  }

  function clear(message) {
    generation++;
    records = null;
    values = [];
    excel.disabled = table.hidden = true;
    section.querySelector('tbody').replaceChildren();
    status.textContent = message;
    form.querySelector('[type="submit"]').disabled = false;
  }

  async function load() {
    clear('');
    const filters = {from:from.value,to:to.value};
    if (!filters.from || !filters.to || filters.from > filters.to) return clear('Selecciona un rango de fechas válido.');
    if (!navigator.onLine) return clear('Conéctate a internet para consultar Producción.');
    const current = generation;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    status.textContent = 'Consultando Producción…';
    try {
      const unique = new Map();
      let offset = 0;
      while (true) {
        const page = await window.SKAdminAuth.request('adminProductionMovements',{...filters,offset});
        if (current !== generation || !section.classList.contains('active')) return;
        if (!Array.isArray(page?.rows) || (page.more && !page.rows.length)) throw new Error('Producción devolvió una consulta incompleta. Vuelve a consultar.');
        for (const row of page.rows) {
          if (row.type !== 'Consumo' || !row.id || row.date < filters.from || row.date > filters.to) continue;
          if (!row.date || !row.item || !(Number(row.quantity) > 0) || !Number.isFinite(Number(row.quantity))) throw new Error('Hay un consumo incompleto en Producción. Revisa sus datos antes de calcular totales.');
          unique.set(row.id,{...row,searchText:normalize([row.item,row.assetLabel || row.assetId,row.person,row.operator].join(' '))});
        }
        if (!page.more) break;
        // La paginación incluye ingresos y movimientos de bodega, incluso en páginas sin consumos.
        offset += page.rows.length;
        status.textContent = 'Consultando Producción… ' + offset + ' movimientos revisados.';
      }
      records = [...unique.values()];
      render();
    } catch (error) {
      if (current === generation) clear(error.message === 'Solicitud no válida'
        ? 'La consulta requiere actualizar el servicio central.' : error.message || 'No se pudo consultar Producción. Vuelve a intentarlo.');
    } finally {
      if (current === generation) submit.disabled = false;
    }
  }

  form.addEventListener('submit',event => { event.preventDefault(); void load(); });
  for (const field of [from,to]) {
    const reset = () => clear('Pulsa Consultar para ver las fechas seleccionadas.');
    field.addEventListener('input',reset);
    field.addEventListener('change',reset);
  }
  search.addEventListener('input',render);
  for (const tab of tabs) tab.addEventListener('click',() => {
    mode = tab.dataset.summary;
    for (const other of tabs) {
      other.classList.toggle('active',other === tab);
      other.setAttribute('aria-pressed',String(other === tab));
    }
    render();
  });
  excel.addEventListener('click',() => {
    if (!values.length) return;
    const name = 'Consumos_Produccion_' + mode + '_' + from.value + '_' + to.value + '.xlsx';
    window.SKDownloadTableExcel([headers[mode],...values],name,false,'Consumos',headers[mode].map(label =>
      ({Fecha:15,'Hora registro':17,Equipo:30,Repuesto:42,Cantidad:13})[label] || 32));
  });
  window.addEventListener('skweb-open-queries',() => {
    if (!from.value && !to.value) {
      to.value = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota'}).format(new Date());
      const first = new Date(to.value+'T00:00:00Z');
      first.setUTCDate(first.getUTCDate()-6);
      from.value = first.toISOString().slice(0,10);
    }
    search.value = '';
    void load();
  });
  new MutationObserver(() => {
    if (!section.classList.contains('active')) clear('');
  }).observe(section,{attributes:true,attributeFilter:['class']});
})();
