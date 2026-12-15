/* ═══════════════════════════════════════════════════════════════════════════
 * 600 · PESTAÑA «PRODUCTOS AL MAYOR» (pedido del dueño, 15-dic)
 *
 * Lista solo los productos que tienen datos al por mayor (p.mayor), igual que
 * «Productos» lista los de la tienda. Usa los MISMOS datos que ya carga el
 * panel (DB.getProducts({full:true}) → p.costo, p.mayor, p.mayorDesc): no hay
 * SQL nuevo ni lecturas aparte.
 *
 * Columnas: foto · nombre · unidad al por mayor · costo al por mayor (con
 * «unitario × N» si se calcula solo, seguridad/126) · Precio 1 + markup ·
 * Precio 2 + markup · estado (en la tienda /mayor o no) · acciones.
 * El lápiz abre la MISMA ficha del producto (openProductModal).
 *
 * Depende de admin.v33.js (adminProducts, fmt$, _admBuscar, _markupDe,
 * _margenDe, _colorMargen, _mayorUnidades, _renderPaginator, _pages, PAGE_SIZE,
 * catLabel, openProductModal, viewProduct). Se carga DESPUÉS de admin.v33.js.
 * ═══════════════════════════════════════════════════════════════════════════ */

let _pmSortField = '';
let _pmSortDir   = 'asc';

const _pmDebounced = (typeof debounce === 'function')
  ? debounce(() => { _pages.productosmayor = 1; renderProductosMayor(); }, 220)
  : () => { _pages.productosmayor = 1; renderProductosMayor(); };

/* ¿Tiene algo al por mayor? (fila en producto_mayor) */
function _pmTieneMayor(p) {
  const m = p && p.mayor;
  return !!(m && (m.activo || m.unidad || m.precio !== null || m.costo !== null || m.precio2 !== null));
}

function _pmNum(v) {
  return (v === null || v === undefined || v === '' || !isFinite(Number(v))) ? null : Number(v);
}

/* Lista filtrada y ordenada (la usan la tabla, el contador y el paginador) */
function _pmFiltrados() {
  const q      = document.getElementById('pmSearch')?.value || '';
  const cat    = document.getElementById('pmCatFilter')?.value || '';
  const estado = document.getElementById('pmEstadoFilter')?.value || 'activos';
  const lista = (adminProducts || []).filter(p => {
    if (!p || !p.name || !_pmTieneMayor(p)) return false;
    const m = p.mayor;
    if (estado === 'activos'   && !m.activo) return false;
    if (estado === 'inactivos' &&  m.activo) return false;
    if (estado === 'sincosto'  && _pmNum(m.costo) !== null && _pmNum(m.costo) > 0) return false;
    if (estado === 'amano'     && _mayorUnidades(m.unidad)) return false;
    if (cat && p.category !== cat) return false;
    return _admBuscar(q, p.name, p.description, p.barcode, p.barcode_alt, m.unidad, p.category, p.refs_txt);
  });

  const valor = (p, f) => {
    const m = p.mayor || {};
    switch (f) {
      case 'name':     return (p.name || '').toLowerCase();
      case 'unidad':   return (m.unidad || '').toLowerCase();
      case 'costo':    return _pmNum(m.costo);
      case 'precio':   return _pmNum(m.precio);
      case 'precio2':  return _pmNum(m.precio2);
      case 'markup':   return _markupDe({ price: m.precio, costo: m.costo });
      case 'markup2':  return _markupDe({ price: m.precio2, costo: m.costo });
      default:         return null;
    }
  };
  if (_pmSortField) {
    lista.sort((a, b) => {
      const va = valor(a, _pmSortField), vb = valor(b, _pmSortField);
      // los vacíos siempre al final
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      if (va < vb) return _pmSortDir === 'asc' ? -1 : 1;
      if (va > vb) return _pmSortDir === 'asc' ? 1 : -1;
      return 0;
    });
  } else if (q.trim() && typeof _admOrdenarRelevancia === 'function') {
    _admOrdenarRelevancia(lista, q, 'name');
  } else {
    lista.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
  }
  return lista;
}

/* Lo usa _goPage (admin.v33.js) para saber cuántas páginas hay */
function _pmTotal() { return _pmFiltrados().length; }

function sortProductosMayorBy(field) {
  if (_pmSortField === field) _pmSortDir = _pmSortDir === 'asc' ? 'desc' : 'asc';
  else { _pmSortField = field; _pmSortDir = (field === 'name' || field === 'unidad') ? 'asc' : 'desc'; }
  document.querySelectorAll('#productosMayorTable .sort-icon[data-pm]').forEach(ic => {
    const activo = ic.dataset.pm === _pmSortField;
    ic.textContent = activo ? (_pmSortDir === 'asc' ? '↑' : '↓') : '⇅';
    ic.closest('th')?.classList.toggle('sort-active', activo);
  });
  _pages.productosmayor = 1;
  renderProductosMayor();
}

function _pmCeldaMarkup(precio, costo) {
  const k = _markupDe({ price: precio, costo });
  if (k === null) return '<span style="color:#ccc;font-size:.78rem">—</span>';
  const col = _colorMargen(_margenDe({ price: precio, costo }));
  return `<span style="font-weight:700;color:${col}" title="Markup ${k.toFixed(2)} % sobre el costo al por mayor">${k.toFixed(1)} %</span>`;
}

function _pmCeldaCosto(p) {
  const m = p.mayor || {};
  const c = _pmNum(m.costo);
  const n = _mayorUnidades(m.unidad);
  const cu = _pmNum(p.costo);
  let html = c === null ? '<span style="color:#d97706;font-size:.8rem">Sin costo</span>' : `RD$ ${fmt$(c)}`;
  if (n && cu !== null) {
    const calc = Math.round(cu * n * 100) / 100;
    const cuadra = c !== null && Math.abs(calc - c) < 0.005;
    html += `<br><small style="color:${cuadra ? '#6b7280' : '#c62828'}" title="${cuadra ? 'Se calcula solo: costo unitario × unidades' : 'No cuadra con costo unitario × unidades (se corrige al ejecutar el SQL 126 o al guardar la ficha)'}">${fmt$(cu)} × ${n}${cuadra ? '' : ' = ' + fmt$(calc)}</small>`;
  } else if (!n) {
    html += `<br><small style="color:#9ca3af">a mano</small>`;
  }
  return html;
}

function renderProductosMayor() {
  const tbody = document.getElementById('productosMayorTbody');
  if (!tbody) return;
  const q = document.getElementById('pmSearch')?.value || '';
  const filtrados = _pmFiltrados();

  // Resumen arriba: cuántos hay en total, en la tienda /mayor y sin costo
  const todos = (adminProducts || []).filter(_pmTieneMayor);
  const res = document.getElementById('pmResumen');
  if (res) {
    const act = todos.filter(p => p.mayor.activo).length;
    const sinC = todos.filter(p => !(_pmNum(p.mayor.costo) > 0)).length;
    res.innerHTML =
      `<span class="pm-chip"><b>${todos.length}</b> con datos al por mayor</span>` +
      `<span class="pm-chip pm-chip--ok"><b>${act}</b> en la tienda al por mayor</span>` +
      (sinC ? `<span class="pm-chip pm-chip--aviso"><b>${sinC}</b> sin costo</span>` : '');
  }

  if (!_pages.productosmayor) _pages.productosmayor = 1;
  const total = filtrados.length;
  const pg    = _pages.productosmayor;
  const start = (pg - 1) * PAGE_SIZE;
  const list  = filtrados.slice(start, start + PAGE_SIZE);
  const cnt = document.getElementById('pmCount');
  if (cnt) cnt.textContent = total === 0 ? 'Sin resultados'
    : `${start + 1}–${Math.min(start + PAGE_SIZE, total)} de ${total} producto${total !== 1 ? 's' : ''}`;

  tbody.innerHTML = '';
  if (total === 0) {
    _admSinResultados('productosMayorTbody', !!q.trim(),
      todos.length ? 'No hay productos al por mayor con estos filtros' : 'Todavía no hay productos al por mayor');
    _renderPaginator('pmPaginator', 1, 0, 'productosmayor', 'productosMayorTable');
    return;
  }

  const canEdit = !currentSession || getRole(currentSession.role).canCreateProducts;
  list.forEach(p => {
    const m = p.mayor || {};
    const tr = document.createElement('tr');
    tr.dataset.pid = p.id;
    tr.innerHTML = `
      <td><img src="${p.image || 'images/logo-casamota.png'}" alt="${p.name}" class="td-img" onerror="this.src='images/logo-casamota.png'" /></td>
      <td>${p.name}<br><small style="color:#9ca3af">Tienda: RD$ ${fmt$(p.price)}${p.unit ? ' · ' + p.unit : ''}</small></td>
      <td><span class="td-cat">${catLabel(p.category)}</span></td>
      <td>${m.unidad ? `<span class="td-unit-pill">${m.unidad}</span>` : '<span style="color:#d97706;font-size:.78rem">Sin unidad</span>'}</td>
      <td>${_pmCeldaCosto(p)}</td>
      <td>${_pmNum(m.precio) !== null ? `<strong>RD$ ${fmt$(m.precio)}</strong>` : '<span style="color:#ccc">—</span>'}</td>
      <td>${_pmCeldaMarkup(m.precio, m.costo)}</td>
      <td>${_pmNum(m.precio2) !== null ? `RD$ ${fmt$(m.precio2)}` : '<span style="color:#ccc">—</span>'}</td>
      <td>${_pmCeldaMarkup(m.precio2, m.costo)}</td>
      <td>${m.activo
            ? '<span class="pm-estado pm-estado--si" title="Aparece en la tienda al por mayor">En venta</span>'
            : '<span class="pm-estado pm-estado--no" title="Tiene datos, pero la casilla «Vender al por mayor» está apagada">Apagado</span>'}</td>
      <td>
        <div class="action-btns">
          <button class="action-btn action-btn-view" onclick="viewProduct('${p.id}')" title="Ver artículo"><i class="fas fa-eye"></i></button>
          ${canEdit ? `<button class="action-btn action-btn-edit" onclick="openProductModal('${p.id}')" title="Editar (bloque «Al por mayor» en la ficha)"><i class="fas fa-pen"></i></button>` : ''}
        </div>
      </td>`;
    tbody.appendChild(tr);
  });
  _renderPaginator('pmPaginator', pg, total, 'productosmayor', 'productosMayorTable');
}

/* Al entrar en la pestaña: lee la lista fresca (trae costos y al por mayor) */
function loadProductosMayor() {
  renderProductosMayor();   // lo que ya hay en memoria, al instante
  DB.getProducts({ full: true })
    .then(list => { if (list && list.length) adminProducts = list; renderProductosMayor(); })
    .catch(() => renderProductosMayor());
}

/* Botón «Actualizar» de la pestaña */
async function refrescarProductosMayor() {
  const btn = document.getElementById('btnRefreshPm');
  const ico = btn?.querySelector('i');
  if (typeof _hayModalAbierto === 'function' && _hayModalAbierto()) {
    showAdminToast('Cierra la ventana abierta antes de actualizar', 'error'); return;
  }
  if (btn) btn.disabled = true;
  if (ico) ico.classList.add('fa-spin');
  try {
    const list = await DB.getProducts({ full: true });
    if (list && list.length) {
      adminProducts = list;
      if (typeof DBCached !== 'undefined') DBCached.invalidateProducts();
      renderProductosMayor();
      showAdminToast('Lista al por mayor actualizada', 'success');
      const s = document.getElementById('pmRefreshStamp');
      if (s) { const h = new Date(); s.textContent = 'Datos de ' + String(h.getHours()).padStart(2, '0') + ':' + String(h.getMinutes()).padStart(2, '0'); }
    } else showAdminToast('No se pudo leer la lista de productos', 'error');
  } catch (e) {
    showAdminToast('No se pudo leer la lista de productos', 'error');
  } finally {
    if (btn) btn.disabled = false;
    if (ico) ico.classList.remove('fa-spin');
  }
}
