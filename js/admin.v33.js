/**
 * SUPERMERCADO CASA MOTA — ADMIN PANEL JS
 * Dashboard · Productos CRUD · Pedidos · Inventario · Clientes · Personal · Configuración
 */

// ─── Helper de formato de precio ─────────────────────────────────────────────
/**
 * Formatea un número como precio con separador de miles y 2 decimales.
 * Implementación manual 100% compatible con todos los navegadores móviles.
 * Ejemplo: 2450 → "2,450.00"  |  1500.5 → "1,500.50"  |  1090.85 → "1,090.85"
 */
function fmt$(n) {
  const num = Math.abs(parseFloat(n) || 0);
  const sign = (parseFloat(n) || 0) < 0 ? '-' : '';
  const fixed = num.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const intWithCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${intWithCommas}.${decPart}`;
}

/**
 * Genera HTML de estrellas con soporte de media estrella.
 * Ej: 4.5 → 4 llenas + 1 mitad | 4.9 → 5 llenas | 4.2 → 4 llenas + 1 vacía
 */
function renderStars(rating) {
  const r = parseFloat(rating) || 0;
  const full     = Math.floor(r);
  const half     = (r - full) >= 0.25 && (r - full) < 0.75 ? 1 : 0;
  const extraFull = (r - full) >= 0.75 ? 1 : 0;
  const totalFull = full + extraFull;
  const empty    = 5 - totalFull - half;
  let html = '';
  for (let i = 0; i < totalFull; i++) html += '<i class="fas fa-star"></i>';
  if (half)                           html += '<i class="fas fa-star-half-stroke"></i>';
  for (let i = 0; i < empty; i++)    html += '<i class="far fa-star"></i>';
  return html;
}

/* ═══════════════════════════════════════════════════════════════════════════
   BÚSQUEDA POR PALABRAS SUELTAS — BUILD 399
   ═══════════════════════════════════════════════════════════════════════════
   PROBLEMA QUE RESUELVE (el mismo que ya se arregló en la tienda en build 398):
   antes todos los buscadores del panel hacían `texto.includes(q)`, o sea que
   exigían la FRASE COMPLETA Y LITERAL. Escribir "aceite crisol" no encontraba
   "Aceite de Soya Crisol" porque entre las dos palabras está "de Soya".
   Con una sola palabra funcionaba (una palabra siempre es contigua); al añadir
   la segunda se rompía. Eso obligaba al empleado a recordar el nombre exacto
   con sus puntos y señales, lo cual es imposible con miles de artículos.

   AHORA: la consulta se parte en palabras y se exige que TODAS aparezcan en
   el texto del registro, en CUALQUIER orden y en CUALQUIER posición.
   ─────────────────────────────────────────────────────────────────────────── */

/** Quita acentos, pasa a minúsculas y recorta. */
function _admNorm(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/* Palabras de relleno: el empleado puede escribirlas o no. */
const _ADM_PALABRAS_VACIAS = new Set([
  'de','del','la','el','los','las','y','con','para','en','al','un','una','por','sin'
]);

/**
 * "Aceite de Crisol" → ['aceite','crisol']
 * OJO: si al quitar el relleno la lista quedara vacía (ej. buscar solo "de"),
 * se devuelven las palabras originales. Nunca puede devolver [] con texto,
 * porque [] significa "coincide con todo" en _admCoincide().
 */
function _admTokens(q) {
  const todos = _admNorm(q)
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')   // fuera puntos, comas, guiones, etc.
    .split(/\s+/)
    .filter(t => t.length > 0);
  if (!todos.length) return [];
  const utiles = todos.filter(t => !_ADM_PALABRAS_VACIAS.has(t));
  return utiles.length ? utiles : todos;
}

/** ¿Están TODAS las palabras buscadas dentro de este texto? */
function _admCoincide(texto, tokens) {
  if (!tokens || !tokens.length) return true;
  const limpio = _admNorm(texto).replace(/[^\p{L}\p{N}\s]+/gu, ' ');
  return tokens.every(tok => limpio.includes(tok));
}

/**
 * Atajo para los filtros: une varios campos en un solo texto y comprueba.
 * Uso:  _admBuscar(q, p.name, p.description, p.barcode)
 * Devuelve true cuando q está vacío (no filtra).
 *
 * Los códigos de barras y los teléfonos se comprueban además de forma
 * literal, porque ahí sí importa la cadena seguida de dígitos.
 */
function _admBuscar(q, ...campos) {
  const texto = campos.filter(v => v !== null && v !== undefined && v !== '').join(' ');
  if (!q || !String(q).trim()) return true;
  const bruto = _admNorm(q);
  // 1) Coincidencia literal directa: cubre códigos de barras y teléfonos
  //    escritos igual que están guardados.
  if (bruto && _admNorm(texto).includes(bruto)) return true;

  // 2) Solo dígitos → comparar también ignorando guiones, espacios y
  //    paréntesis. Así "5551234" encuentra "809-555-1234", y un código de
  //    barras se localiza aunque esté guardado con separadores.
  const soloDig = bruto.replace(/\D+/g, '');
  if (soloDig.length >= 4 && texto.replace(/\D+/g, '').includes(soloDig)) return true;

  // 3) Por palabras sueltas, en cualquier orden.
  return _admCoincide(texto, _admTokens(q));
}

/**
 * BUILD 399 — AVISO VISIBLE DE «SIN RESULTADOS» EN LAS TABLAS.
 * Antes, cuando un filtro no devolvía nada, el <tbody> se quedaba
 * COMPLETAMENTE EN BLANCO. El único aviso era el contador pequeño de arriba
 * ("Sin resultados"), que pasa desapercibido: parecía que el panel se había
 * quedado colgado o que se habían borrado los datos.
 *
 * Devuelve true si pintó el aviso (o sea: no hay filas que renderizar).
 */
function _admSinResultados(tbodyId, hayBusqueda, texto = 'No se encontraron resultados') {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return false;
  const cols = tbody.closest('table')?.querySelectorAll('thead th')?.length || 8;
  const sugerencia = hayBusqueda
    ? 'Revisa lo que escribiste o borra el texto de búsqueda para ver todo de nuevo.'
    : 'Prueba a cambiar los filtros.';
  tbody.innerHTML =
    '<tr><td colspan="' + cols + '" style="text-align:center;padding:34px 16px;color:#8a8a8a">' +
      '<i class="fas fa-magnifying-glass" style="font-size:1.8rem;opacity:.28;display:block;margin-bottom:10px"></i>' +
      '<div style="font-weight:700;font-size:.95rem;color:#555;margin-bottom:4px">' + texto + '</div>' +
      '<div style="font-size:.82rem">' + sugerencia + '</div>' +
    '</td></tr>';
  return true;
}

/**
 * Ordena por relevancia según la primera palabra buscada:
 * empieza por ella > la contiene > el resto.
 * Se aplica solo cuando no hay una ordenación explícita elegida por el
 * usuario, para no pisarle su decisión de ordenar por precio o por stock.
 */
function _admOrdenarRelevancia(lista, q, campoNombre = 'name') {
  const tokens = _admTokens(q);
  if (!tokens.length) return lista;
  const primera = tokens[0];
  const puntos = item => {
    const nom = _admNorm(item?.[campoNombre]);
    if (nom.startsWith(primera)) return 0;
    if (nom.includes(primera))   return 1;
    return 2;
  };
  return lista.sort((a, b) => puntos(a) - puntos(b));
}

// ─── Estado ──────────────────────────────────────────────────────────────────
// Los datos ahora vienen de la API RESTful. Se inicializan vacíos y se
// cargan de forma asíncrona en DOMContentLoaded (ver initAdminData()).
let adminProducts = [];
let orders        = [];
let customers     = [];
let staffList     = [];
let editingProductId  = null;
let editingOrderId    = null;
let editingCustomerId = null;
let deleteCustomerId  = null;

// ─── BUILD 404 · LA CAUSA REAL DE «GUARDAR NO HACE NADA» EN CLIENTES ─────────
//
// `_savingCustomer` es el cerrojo anti-doble-clic del modal de clientes. Se
// USABA en cuatro sitios pero NUNCA se declaraba en ningún archivo (su gemelo
// `_savingStaff` sí está declarado con `let`, ver más abajo en saveStaff — ahí
// se ve el descuido).
//
// La PRIMERA línea de saveCustomer() es `if (_savingCustomer) return;`. LEER una
// variable no declarada lanza `ReferenceError`, así que la función moría en su
// primera instrucción: no validaba, no armaba el cuerpo, no llamaba a Supabase y
// no mostraba ningún aviso. Desde fuera, el botón «Guardar cliente» simplemente
// no hacía nada — sin error visible, sin toast, sin pista.
//
// Por qué desconcertaba: `closeCustomerModal()` hace `_savingCustomer = false`,
// y una ASIGNACIÓN en modo no estricto CREA la global. Es decir, si el usuario
// abría y cerraba el modal antes, el guardado empezaba a funcionar. De ahí la
// intermitencia y el que pareciera un problema de permisos de la base.
//
// Medido en producción: el PATCH a `customers` con el cuerpo exacto del panel
// devuelve 200 OK y los datos persisten. La base ya estaba bien; el freno era
// esta línea.
let _savingCustomer = false;
let editingStaffId    = null;
let deleteStaffId     = null;
let sidebarCollapsed  = false;
let salesChartInstance = null;
/* BUILD 462 · Instancia del gráfico «El ritmo de tus ventas». Se guarda por
 * el mismo motivo que la del dónut: Chart.js NO permite dos gráficos sobre el
 * mismo <canvas>, y crear uno nuevo sin destruir el anterior deja al viejo
 * escuchando el ratón por debajo — el cursor muestra datos fantasma de una
 * gráfica que ya no se ve. Con la referencia se puede destruir o actualizar. */
let trendChartInstance = null;
let _dashboardLoaded  = false; // evita doble render en init
let currentSession    = null;

function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

// ── Debounce: evita re-renderizar en cada tecla (previene parpadeo de imágenes)
function debounce(fn, ms) {
  let t;
  return function(...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), ms);
  };
}
const _debouncedRenderProducts  = debounce(() => { _pages.products = 1; renderProductsTable(); }, 220);
const _debouncedRenderInventory = debounce(() => { _pages.inventory = 1; renderInventory(); }, 220);

// ── Paginación universal ──────────────────────────────────────────────────────
const PAGE_SIZE = 20;  // filas por página en todas las secciones
const _pages = { products: 1, orders: 1, inventory: 1, customers: 1, staff: 1, productosmayor: 1 };   // 600 · + productos al mayor

/**
 * Renderiza el paginador. Solo se muestra cuando hay más de PAGE_SIZE filas.
 */
function _renderPaginator(paginatorId, currentPage, totalItems, section, scrollToId) {
  const wrap = document.getElementById(paginatorId);
  if (!wrap) return;

  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  if (totalPages <= 1) { wrap.innerHTML = ''; return; }

  const nums = new Set([1, totalPages]);
  for (let i = Math.max(1, currentPage - 2); i <= Math.min(totalPages, currentPage + 2); i++) nums.add(i);
  const sorted = [...nums].sort((a, b) => a - b);

  let numsHTML = '';
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) numsHTML += `<span class="pg-dots">…</span>`;
    numsHTML += `<button class="pg-num${p === currentPage ? ' pg-active' : ''}"
      onclick="_goPage('${section}','${scrollToId}',${p})">${p}</button>`;
    prev = p;
  }

  wrap.innerHTML = `
    <div class="pg-bar">
      <div class="pg-nums">
        <button class="pg-arrow" onclick="_goPage('${section}','${scrollToId}',${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>
          <i class="fas fa-chevron-left"></i>
        </button>
        ${numsHTML}
        <button class="pg-arrow" onclick="_goPage('${section}','${scrollToId}',${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>
          <i class="fas fa-chevron-right"></i>
        </button>
      </div>
      <div class="pg-actions">
        <button class="pg-action-btn" onclick="_goPage('${section}','${scrollToId}',${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>
          <i class="fas fa-chevron-left"></i> Anterior
        </button>
        <button class="pg-action-btn pg-action-last" onclick="_goPage('${section}','${scrollToId}',${totalPages})" ${currentPage === totalPages ? 'disabled' : ''}>
          <i class="fas fa-forward-step"></i> Última
        </button>
      </div>
    </div>`;
}

/** Navega a una página de cualquier sección y re-renderiza */
function _goPage(section, scrollToId, page) {
  const totals = {
    // BUILD 399: estos contadores DEBEN usar exactamente el mismo criterio de
    // búsqueda que los render*(), o la paginación mostraría un número de
    // páginas distinto al de las filas realmente listadas.
    products: (() => {
      const q = document.getElementById('prodSearch')?.value || '';
      const cat = document.getElementById('prodCatFilter')?.value || '';
      const badge = document.getElementById('prodBadgeFilter')?.value || '';
      return adminProducts.filter(p =>
        _admBuscar(q, p.name, p.description, p.barcode, p.barcode_alt, p.unit, p.category, p.refs_txt) &&
        (!cat || p.category === cat) && (!badge || p.badge === badge) &&
        _pasaFiltroVenta(p)   // 491 · MISMO criterio que renderProductsTable
      ).length;
    })(),
    orders: (() => {
      const q = document.getElementById('orderSearch')?.value || '';
      const status = document.getElementById('orderStatusFilter')?.value || '';
      return orders.filter(o =>
        _admBuscar(q, o.customer, o.id, o.email, o.phone) &&
        (!status || o.status === status)
      ).length;
    })(),
    inventory: (() => {
      const q = document.getElementById('invSearch')?.value || '';
      const filter = document.getElementById('invStockFilter')?.value || '';
      return adminProducts.filter(p =>
        _admBuscar(q, p.name, p.description, p.barcode, p.barcode_alt, p.unit, p.category, p.refs_txt) &&
        (!filter || (filter === 'low' ? p.stock < 20 : p.stock >= 20))
      ).length;
    })(),
    customers: (() => {
      const q = document.getElementById('custSearch')?.value || '';
      return customers.filter(c =>
        _admBuscar(q, c.name, c.email, c.phone)
      ).length;
    })(),
    staff: (() => {
      const q = document.getElementById('staffSearch')?.value || '';
      const role = document.getElementById('staffRoleFilter')?.value || '';
      const status = document.getElementById('staffStatusFilter')?.value || '';
      return staffList.filter(s =>
        _admBuscar(q, s.firstName, s.lastName, s.email, s.cargo) &&
        (!role || s.role === role) && (!status || s.status === status)
      ).length;
    })(),
    // 600 · pestaña «Productos al mayor» (js/productos-mayor.js): mismo filtro que su tabla
    productosmayor: (typeof _pmTotal === 'function') ? _pmTotal() : 0,
  };
  const totalPages = Math.max(1, Math.ceil((totals[section] || 1) / PAGE_SIZE));
  _pages[section] = Math.max(1, Math.min(page, totalPages));

  const renders = {
    products: renderProductsTable,
    orders: renderOrdersTable,
    inventory: renderInventory,
    customers: renderCustomers,
    staff: renderStaff,
    productosmayor: (typeof renderProductosMayor === 'function') ? renderProductosMayor : null,   // 600
  };
  if (renders[section]) renders[section]();

  const el = document.getElementById(scrollToId);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ─── TELÉFONO — Formato automático + helpers de prefijo ─────────────────────
// Formatea el input en tiempo real: tras 3 dígitos inserta guión automáticamente
// Resultado esperado en el input: "000-0000"
function phoneAutoFormat(input) {
  let val = input.value.replace(/\D/g, '');  // solo dígitos
  if (val.length > 7) val = val.slice(0, 7); // máx 7 dígitos (3+4)
  if (val.length > 3) {
    val = val.slice(0, 3) + '-' + val.slice(3);
  }
  input.value = val;
}

// Formatea cédula dominicana en tiempo real: "000-0000000-0"
// Estructura: 3 dígitos + guión + 7 dígitos + guión + 1 dígito
function cedulaAutoFormat(input) {
  // Preservar posición del cursor para no saltar al final
  const cursorPos = input.selectionStart;
  const prevLen   = input.value.length;

  let val = input.value.replace(/\D/g, ''); // solo dígitos
  if (val.length > 11) val = val.slice(0, 11); // máx 11 dígitos

  let formatted = '';
  if (val.length <= 3) {
    formatted = val;
  } else if (val.length <= 10) {
    formatted = val.slice(0, 3) + '-' + val.slice(3);
  } else {
    formatted = val.slice(0, 3) + '-' + val.slice(3, 10) + '-' + val.slice(10);
  }

  input.value = formatted;

  // Reposicionar el cursor teniendo en cuenta los guiones insertados
  const newLen  = formatted.length;
  const delta   = newLen - prevLen;
  const newPos  = Math.max(0, cursorPos + delta);
  try { input.setSelectionRange(newPos, newPos); } catch(e) {}
}

// Lee el número completo combinando prefijo + input: "809-000-0000"
function getPhoneValue(inputId, prefixId) {
  const prefix = document.getElementById(prefixId)?.value || '809';
  const number = document.getElementById(inputId)?.value.trim() || '';
  if (!number) return '';
  return `${prefix}-${number}`;
}

// Carga un número guardado ("809-000-0000" o "(809) 000-0000") en el widget
function setPhoneValue(inputId, prefixId, fullPhone) {
  if (!fullPhone) {
    const el = document.getElementById(inputId);
    if (el) el.value = '';
    return;
  }
  // Extraer dígitos del número completo
  const digits = fullPhone.replace(/\D/g, ''); // ej: "8090001234"
  if (digits.length < 7) {
    // No tiene prefijo de área — colocar tal cual
    const el = document.getElementById(inputId);
    if (el) el.value = fullPhone;
    return;
  }
  // Los primeros 3 dígitos son el prefijo, el resto el número
  const prefix = digits.slice(0, 3);  // "809"
  const rest   = digits.slice(3);     // "0001234"
  // Formatear la parte numérica: "000-1234"
  const formatted = rest.length > 3
    ? rest.slice(0, 3) + '-' + rest.slice(3, 7)
    : rest;

  const selEl = document.getElementById(prefixId);
  const inpEl = document.getElementById(inputId);
  // Seleccionar el prefijo solo si existe como <option> en el <select>
  if (selEl) {
    const opt = Array.from(selEl.options).find(o => o.value === prefix);
    if (opt) selEl.value = prefix;
  }
  if (inpEl) inpEl.value = formatted;
}

// ─── BARCODE HELPERS ──────────────────────────────────────────────────────────

/**
 * Valida si un código de barras cumple los estándares EAN / UPC.
 * Retorna { valid: bool, type: string, error: string }
 */
function _validateEAN(code) {
  if (!code || typeof code !== 'string') return { valid: false, type: '', error: 'Campo vacío' };

  // Solo dígitos
  if (!/^\d+$/.test(code)) {
    return { valid: false, type: '', error: 'Solo se permiten números (sin letras ni símbolos)' };
  }

  const len = code.length;
  const validLengths = { 6: 'UPC-E', 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13', 14: 'ITF-14' };

  /* 552 · Pedido del dueño: un producto chino trae el código 6911272409
   * (10 cifras) y el panel lo rechazaba sin remedio porque solo admitía
   * 6, 8, 12, 13 o 14. Hay códigos reales de otras longitudes (Code 128,
   * Code 39, ITF de suplidor) que la pistola lee igual, y la caja, la tienda
   * y /mayor ya los buscan tal cual. Ahora una longitud fuera del estándar
   * (6–14 cifras, lo que cabe en el campo) se trata como el dígito de
   * control malo del build 493: aviso naranja y se guarda CONFIRMANDO.
   * Menos de 6 cifras sigue bloqueado (no es un código, es un despiste). */
  if (!validLengths[len]) {
    if (len >= 6 && len <= 14) {
      return {
        valid: false,
        confirmable: true,
        type: 'No estándar',
        error: `${len} dígitos: no es un EAN/UPC (esos tienen 8, 12, 13 o 14)`
      };
    }
    return { valid: false, type: '', error: `Longitud inválida (${len} dígitos). Debe tener de 6 a 14` };
  }

  // ── UPC-E de 6 dígitos (sin número de sistema ni check) ──────────────────
  if (len === 6) return { valid: true, type: 'UPC-E', error: '' };

  // ── UPC-E de 8 dígitos (formato completo: 0/1 + 6 payload + check) ───────
  // Muchos productos americanos usan este formato. Se expande a UPC-A para
  // verificar el dígito verificador (el algoritmo EAN-8 estándar NO aplica).
  //
  // Regla de expansión oficial GS1:
  //   d0 = número de sistema (0 ó 1)
  //   payload = d1 d2 d3 d4 d5 d6  (6 dígitos)
  //   d7 = dígito verificador
  //
  //   Según d6 (último del payload):
  //   0,1,2 → UPC-A = d0 d1 d2 d6 0 0 0 0 0 d3 d4 d5   (11 dígitos)
  //   3     → UPC-A = d0 d1 d2 d3 0 0 0 0 0 0 d4 d5     (11 dígitos)  ← corrección
  //   4     → UPC-A = d0 d1 d2 d3 d4 0 0 0 0 0 d5       (11 dígitos)
  //   5–9   → UPC-A = d0 d1 d2 d3 d4 d5 0 0 0 0 d6      (11 dígitos)
  if (len === 8) {
    const sys   = parseInt(code[0]);
    const chk   = parseInt(code[7]);
    const d     = code.slice(1, 7).split('').map(Number); // payload [0..5]
    const last  = d[5];

    // Solo UPC-E si comienza con 0 o 1
    if (sys === 0 || sys === 1) {
      let upcA11 = '';
      if      (last <= 2) upcA11 = `${sys}${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`;
      else if (last === 3) upcA11 = `${sys}${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
      else if (last === 4) upcA11 = `${sys}${d[0]}${d[1]}${d[2]}${d[3]}0000${d[4]}`;
      else                 upcA11 = `${sys}${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}000${last}`;

      if (upcA11.length === 11) {
        const da = upcA11.split('').map(Number);
        let s = 0;
        da.forEach((v, i) => { s += (i % 2 === 0) ? v * 3 : v; });
        const expected = (10 - (s % 10)) % 10;
        if (expected === chk) {
          return { valid: true, type: 'UPC-E', error: '' };
        }
      }
    }

    // No es UPC-E válido → intentar como EAN-8 estándar
    const digs8   = code.split('').map(Number);
    const chk8    = digs8.pop();
    let   sum8    = 0;
    digs8.forEach((v, i) => { sum8 += (i % 2 === 0) ? v * 3 : v; });
    const exp8 = (10 - (sum8 % 10)) % 10;
    if (exp8 === chk8) return { valid: true, type: 'EAN-8', error: '' };

    // Ningún formato de 8 dígitos válido
    // 493 · confirmable: el formato es bueno y solo falla el dígito de control
    // → saveProduct deja guardarlo si el dueño lo confirma (etiquetas propias).
    return {
      valid: false,
      confirmable: true,
      type: 'EAN-8 / UPC-E',
      error: `Dígito verificador inválido para EAN-8 y UPC-E`
    };
  }

  // ── EAN-8 ya cubierto arriba. Aquí: UPC-A (12), EAN-13, ITF-14 ───────────
  const digits = code.split('').map(Number);
  const check  = digits.pop();
  let sum = 0;
  digits.forEach((d, i) => {
    // Longitud par (12→11, 14→13): pos pares ×3, impares ×1
    // Longitud impar (13→12): pos pares ×1, impares ×3
    const isOdd = (i % 2 === 0);
    if (len % 2 === 0) {
      sum += isOdd ? d * 3 : d;
    } else {
      sum += isOdd ? d : d * 3;
    }
  });
  const calcCheck = (10 - (sum % 10)) % 10;

  if (calcCheck !== check) {
    return {
      valid: false,
      confirmable: true,   // 493 · ver arriba: se puede guardar confirmando
      type: validLengths[len],
      error: `Dígito verificador incorrecto (esperado: ${calcCheck}, ingresado: ${check})`
    };
  }

  return { valid: true, type: validLengths[len], error: '' };
}

/* ════════════════════════════════════════════════════════════════════════════
 * BUILD 452 · CASILLA «CONTIENE ALCOHOL»
 * ════════════════════════════════════════════════════════════════════════════
 * Casa Mota vende alcohol, y las Directrices de la App Store (1.4.3 / 5.6)
 * exigen verificar la edad. La tienda decide con esta regla:
 *
 *      es alcohol  SI  categoría ∈ CATEGORIAS_ALCOHOL_ADM  O  es_alcohol
 *
 * La casilla existe porque `bebidas` es una categoría MIXTA: agua y jugos
 * conviviendo con unos 50 productos alcohólicos. Las tres categorías que son
 * 100 % alcohol quedan protegidas solas, aunque nadie marque nada.
 *
 * ⚠️ Esta lista debe coincidir con CATEGORIAS_ALCOHOL de js/app.js. Están
 *    duplicadas porque el panel y la tienda no comparten ficheros — si algún
 *    día se añade una categoría de alcohol, hay que tocar LOS DOS sitios.
 */
/* 🔴 Slugs leídos del censo REAL de la base. Ver la nota extensa en
 * js/app.js → CATEGORIAS_ALCOHOL: los nombres `whiskys_rones` y
 * `vinos_licores` del primer intento NO EXISTÍAN (el real es
 * `whiskys_y_rones`, y los vinos están en `bodega`), lo que habría dejado 34
 * rones y whiskys sin aviso de edad y sin ningún error visible.
 *
 * ⚠️ `bodega` es MIXTA (29 productos, 19 con alcohol) → va por casilla. */
const CATEGORIAS_ALCOHOL_ADM = ['whiskys_y_rones', 'cervezas'];

/**
 * Muestra el aviso «esta categoría es alcohol siempre» cuando corresponde.
 *
 * No desactiva ni fuerza la casilla a propósito: un campo deshabilitado que
 * se marca solo confunde, y forzarla haría creer que el dato guardado es lo
 * único que protege al producto. La tienda aplica el OR, así que el producto
 * está cubierto por la categoría aunque la casilla quede desmarcada; el aviso
 * está solo para que el dueño lo SEPA y no piense que falta marcar algo.
 */
function _syncAvisoAlcohol() {
  const aviso = document.getElementById('pEsAlcoholAuto');
  const cat   = document.getElementById('pCategory');
  if (!aviso || !cat) return;
  const esCatAlcohol = CATEGORIAS_ALCOHOL_ADM.includes(String(cat.value || ''));
  aviso.style.display = esCatAlcohol ? 'block' : 'none';
}

/**
 * Validación en tiempo real del campo pBarcode:
 * - Verifica formato EAN/UPC
 * - Verifica unicidad contra otros productos
 */
function _checkBarcodeUnique(val, excludeId = null) {
  const status   = document.getElementById('pBarcodeStatus');
  const inputEl  = document.getElementById('pBarcode');
  if (!status) return;

  // Campo vacío
  if (!val || !val.trim()) {
    status.innerHTML = `<span style="color:#e53935">⚠️ Obligatorio</span>`;
    if (inputEl) { inputEl.style.borderColor = ''; inputEl.style.boxShadow = ''; }
    return;
  }

  // Solo dígitos — feedback inmediato si hay letras
  if (!/^\d+$/.test(val)) {
    status.innerHTML = `<span style="color:#e53935">❌ Solo números</span>`;
    if (inputEl) {
      inputEl.style.borderColor = '#e53935';
      inputEl.style.boxShadow   = '0 0 0 3px rgba(229,57,53,.15)';
    }
    return;
  }

  const len = val.length;

  // Mientras escribe — feedback de longitud en curso
  if (len < 6) {
    status.innerHTML = `<span style="color:#9ca3af">Escribe ${6 - len} dígito(s) más…</span>`;
    if (inputEl) { inputEl.style.borderColor = ''; inputEl.style.boxShadow = ''; }
    return;
  }

  // Validar EAN/UPC completo
  const eanResult = _validateEAN(val);

  /* 493 · Solo falla el dígito de control: aviso NARANJA, no rojo, porque se
   * puede guardar confirmando (etiquetas propias del suplidor). Se sigue
   * comprobando que no esté repetido: eso nunca se puede saltar. */
  if (!eanResult.valid && eanResult.confirmable) {
    const dupNs = _codigoEnUso(val, excludeId ?? editingProductId);
    if (dupNs) {
      status.innerHTML = `<span style="color:#e65100">⚠️ Ya asignado a "${dupNs.name}"</span>`;
    } else {
      status.innerHTML = `<span style="color:#b45309" title="${eanResult.error}">⚠️ No cumple el estándar · al guardar se pedirá confirmar</span>`;
    }
    if (inputEl) {
      inputEl.style.borderColor = '#e65100';
      inputEl.style.boxShadow   = '0 0 0 3px rgba(230,81,0,.15)';
    }
    return;
  }

  if (!eanResult.valid) {
    status.innerHTML = `<span style="color:#e53935">❌ ${eanResult.error}</span>`;
    if (inputEl) {
      inputEl.style.borderColor = '#e53935';
      inputEl.style.boxShadow   = '0 0 0 3px rgba(229,57,53,.15)';
    }
    return;
  }

  // Verificar unicidad (494 · también contra los códigos alternativos)
  const dup = _codigoEnUso(val, excludeId ?? editingProductId);
  if (dup) {
    status.innerHTML = `<span style="color:#e65100">⚠️ Ya asignado a "${dup.name}"</span>`;
    if (inputEl) {
      inputEl.style.borderColor = '#e65100';
      inputEl.style.boxShadow   = '0 0 0 3px rgba(230,81,0,.15)';
    }
    return;
  }

  // ✅ Todo correcto
  status.innerHTML = `<span style="color:#1a7c3e;font-weight:600">✅ ${eanResult.type} válido</span>`;
  if (inputEl) {
    inputEl.style.borderColor = '#1a7c3e';
    inputEl.style.boxShadow   = '0 0 0 3px rgba(26,124,62,.15)';
  }
}

/* ═══ 494 · CÓDIGO ALTERNATIVO (products.barcode_alt · seguridad/86) ═══════════
 * El mismo producto puede llegar del suplidor con otro código. Un código,
 * sea principal o alternativo, identifica a UN solo producto: por eso los
 * dos se comprueban contra los dos campos de todos los demás. */
function _codigoEnUso(code, excludeId) {
  // 513 · sin distinguir mayúsculas: «abc123» y «ABC123» son el mismo código
  const c = String(code || '').trim().toUpperCase();
  if (!c) return null;
  return adminProducts.find(p =>
    String(p.id) !== String(excludeId) &&
    (String(p.barcode || '').trim().toUpperCase() === c || String(p.barcode_alt || '').trim().toUpperCase() === c)
  ) || null;
}

/* Aviso en vivo del campo pBarcodeAlt. Vacío = nada (es opcional). */
function _checkBarcodeAlt(val) {
  const status  = document.getElementById('pBarcodeAltStatus');
  const inputEl = document.getElementById('pBarcodeAlt');
  if (!status) return;
  const pinta = (html, color) => {
    status.innerHTML = html;
    if (!inputEl) return;
    inputEl.style.borderColor = color || '';
    inputEl.style.boxShadow   = color ? `0 0 0 3px ${color}26` : '';
  };
  /* 513 · ALFANUMÉRICO (pedido del dueño): letras y números. Las letras se
   * guardan en MAYÚSCULAS, que es como las manda la pistola, para que un
   * código tecleado a mano coincida con el escaneado. */
  if (inputEl && inputEl.value !== inputEl.value.toUpperCase()) {
    const pos = inputEl.selectionStart;
    inputEl.value = inputEl.value.toUpperCase();
    try { inputEl.setSelectionRange(pos, pos); } catch (e) { /* sin cursor */ }
  }
  const v = String(val || '').trim().toUpperCase();
  if (!v) { pinta('', ''); return; }
  if (!/^[A-Z0-9]+$/.test(v)) { pinta('<span style="color:#e53935">❌ Solo letras y números</span>', '#e53935'); return; }
  if (v.length < 6) { pinta(`<span style="color:#9ca3af">Escribe ${6 - v.length} carácter(es) más…</span>`, ''); return; }

  const principal = (document.getElementById('pBarcode')?.value || '').trim().toUpperCase();
  if (v === principal) { pinta('<span style="color:#e53935">❌ Es igual al código principal</span>', '#e53935'); return; }

  const dup = _codigoEnUso(v, editingProductId);
  if (dup) { pinta(`<span style="color:#e65100">⚠️ Ya asignado a "${_escAdm(dup.name)}"</span>`, '#e65100'); return; }

  // Con letras no es un EAN/UPC: no hay dígito de control que comprobar.
  if (!/^\d+$/.test(v)) { pinta('<span style="color:#1a7c3e;font-weight:600">✅ Código alfanumérico</span>', '#1a7c3e'); return; }

  const ean = _validateEAN(v);
  if (!ean.valid && ean.confirmable) {
    pinta(`<span style="color:#b45309" title="${ean.error}">⚠️ No cumple el estándar · al guardar se pedirá confirmar</span>`, '#e65100'); return;
  }
  if (!ean.valid) { pinta(`<span style="color:#e53935">❌ ${ean.error}</span>`, '#e53935'); return; }
  pinta(`<span style="color:#1a7c3e;font-weight:600">✅ ${ean.type} válido</span>`, '#1a7c3e');
}

function _escAdm(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Búsqueda inmediata por código de barras en gestión de productos
// _barcodeSearchProducts e _barcodeSearchInventory eliminados:
// prodSearch e invSearch ya buscan por nombre, descripción y código de barras.

// Búsqueda/escaneo de barcode en modal de nuevo pedido
// commit=true → añade la línea directamente (al presionar Enter)
function noBarcodeLookup(val, commit = false) {
  const msg = document.getElementById('noBarcodeMsg');
  const input = document.getElementById('noBarcodeInput');
  if (!val || !val.trim()) {
    if (msg) msg.textContent = 'Listo para escanear';
    return;
  }
  const code = val.trim();
  const prod = adminProducts.find(p =>
    (p.barcode && String(p.barcode).trim() === code) ||
    (p.barcode_alt && String(p.barcode_alt).trim() === code));   // 494

  if (!prod) {
    if (msg) msg.innerHTML = `<span style="color:#e53935">⚠️ Código no encontrado</span>`;
    return;
  }

  if (prod.stock <= 0) {
    if (msg) msg.innerHTML = `<span style="color:#e53935">🚫 Sin stock: ${prod.name}</span>`;
    return;
  }

  if (commit) {
    // Buscar si ya existe una línea para este producto
    const existing = noLines.findIndex(l => String(l.productId) === String(prod.id));
    if (existing > -1) {
      // Incrementar cantidad si hay stock suficiente
      const line = noLines[existing];
      if (line.cantidad < prod.stock) {
        line.cantidad++;
        _noRenderLines();
        _noUpdateTotals();
        if (msg) msg.innerHTML = `<span style="color:#1a7c3e">✅ +1 "${prod.name}" (x${line.cantidad})</span>`;
      } else {
        if (msg) msg.innerHTML = `<span style="color:#e53935">⚠️ Stock máximo alcanzado para "${prod.name}"</span>`;
      }
    } else {
      // Agregar nueva línea
      noLines.push({ productId: String(prod.id), cantidad: 1 });
      _noRenderLines();
      _noUpdateTotals();
      if (msg) msg.innerHTML = `<span style="color:#1a7c3e">✅ Agregado: "${prod.name}"</span>`;
    }
    if (input) input.value = '';
    // Limpiar mensaje después de 2 s
    setTimeout(() => { if (msg) msg.textContent = 'Listo para escanear'; }, 2000);
  } else {
    // Solo mostrar preview mientras escribe
    if (msg) msg.innerHTML = `<i class="fas fa-check-circle" style="color:#1a7c3e"></i> <span style="color:#1a7c3e">${prod.name} · RD$ ${fmt$(prod.price)} · Stock: ${prod.stock}</span>`;
  }
}

// ─── Init ─────────────────────────────────────────────────────────────────────

/**
 * Carga todos los datos desde la API al arrancar el panel.
 * Garantiza que adminProducts, orders, customers, staffList y drivers
 * estén poblados antes de renderizar cualquier tabla.
 */
async function initAdminData() {
  const spinnerEl = document.getElementById('globalLoadingSpinner');
  if (spinnerEl) spinnerEl.style.display = 'flex';

  // Helper: timeout global para no quedar colgados nunca
  function withTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error(`Timeout (${ms}ms): ${label}`)), ms)
      )
    ]);
  }

  // ── FASE 1a: Órdenes + config + categorías (datos ligeros para el dashboard) ─
  let fase1OK = false;
  for (let intento = 1; intento <= 3; intento++) {
    try {
      // Timeout de 30s — datos ligeros, deben llegar rápido
      const [ords, cfg, cats] = await withTimeout(
        Promise.all([
          DB.getOrders(),
          DB.getSettings(),
          DB.getCategories(),
        ]),
        30000,
        `Fase1a intento ${intento}`
      );

      orders           = ords;
      adminCategories  = (cats || []).map(c => ({ ...c, icon: _sanitizeIcon(c.icon) }));
      _cache.orders    = orders;
      _cache.settings  = cfg;
      fase1OK = true;
      break;

    } catch(e) {
      console.warn(`initAdminData fase 1a intento ${intento}/3:`, e.message || e);
      if (intento < 3) await new Promise(r => setTimeout(r, 2000));
    }
  }

  // Ocultar loader y renderizar dashboard con lo que tenemos
  if (spinnerEl) spinnerEl.style.display = 'none';

  if (!fase1OK) {
    console.error('initAdminData: Fase 1a fallida tras 3 intentos — usando datos locales');
  }

  try { renderDashboardKpis(); } catch(e) { console.error('renderDashboardKpis:', e); }
  try { renderTopProducts();   } catch(e) { console.error('renderTopProducts:',   e); }
  try { renderRecentOrders();  } catch(e) { console.error('renderRecentOrders:',  e); }
  // Gráfico: esperar 2 frames para que el canvas tenga dimensiones reales
  requestAnimationFrame(() => requestAnimationFrame(() => {
    try { renderSalesChart(); } catch(e) { console.error('renderSalesChart:', e); }
  }));
  try { updatePendingBadge();  } catch(e) { console.error('updatePendingBadge:',  e); }
  try { renderOrdersTable();   } catch(e) { console.error('renderOrdersTable:',   e); }

  // ── FASE 1b: Productos (paginado — puede tardar más por los 1645 registros) ───
  setTimeout(async () => {
    try {
      const prods = await withTimeout(DB.getProducts({full:true}), 45000, 'Fase1b productos');
      adminProducts   = prods.length > 0 ? prods : deepClone(PRODUCTS);
      _cache.products = adminProducts;
      try { renderProductsTable(); } catch(e) {}
      try { renderInventory();     } catch(e) {}
      try { renderDashboardKpis(); } catch(e) {} // refrescar KPI "Productos activos"
      // ── Ahora que hay productos, dibujar los gráficos del dashboard ──
      try { renderTopProducts();   } catch(e) {}
      requestAnimationFrame(() => requestAnimationFrame(() => {
        try { renderSalesChart();  } catch(e) {}
      }));
    } catch(e) {
      console.warn('initAdminData fase 1b (productos):', e.message || e);
      if (!adminProducts.length && typeof PRODUCTS !== 'undefined') {
        adminProducts = deepClone(PRODUCTS);
      }
      try { renderProductsTable(); } catch(e2) {}
      try { renderInventory();     } catch(e2) {}
    }
  }, 50);

  /* ── FASE 2: Clientes, staff, repartidores en segundo plano ──────────────────
   *
   * 🔴 BUILD 427 · `Promise.all` → `Promise.allSettled`. NO ES COSMÉTICO.
   *
   * EL FALLO QUE ESTO CIERRA, y el dueño lo vivió entero: `Promise.all` rechaza
   * la promesa ENTERA en cuanto UNA sola falla. Cuando `getCustomers()` empezó a
   * dar 400 (el JS viejo pedía una columna revocada), el `await` saltó al
   * `catch` y **las líneas de asignación no se ejecutaron nunca**: `staffList` y
   * `drivers` se quedaron vacíos y sus tablas sin pintar.
   *
   * Resultado: **UN fallo en Clientes vació TRES pantallas**. Personal y
   * Repartidores aparecían en blanco teniendo permisos perfectos y datos
   * intactos — hasta el punto de que parecía que se habían borrado los
   * empleados. El susto fue mucho mayor que el fallo real.
   *
   * Con `allSettled` cada consulta se resuelve por su cuenta: la que falla deja
   * su pantalla vacía y avisa, y las otras dos cargan con normalidad. Un fallo
   * se queda contenido donde ocurre.
   *
   * 🔴 SE CONSERVA LO ANTERIOR AL FALLO: si una lista no llega, NO se machaca
   * con `[]` lo que ya hubiera en memoria. Borrar datos buenos porque una
   * consulta falló es perder información por partida doble.
   */
  setTimeout(async () => {
    let res;
    try {
      res = await withTimeout(
        Promise.allSettled([
          DB.getCustomers(),
          DB.getStaff(),
          DB.getDrivers(),
        ]),
        30000,
        'Fase2'
      );
    } catch (e) {
      console.warn('initAdminData fase 2 (timeout global):', e.message || e);
      return;
    }

    const [rCust, rStaff, rDrv] = res;
    const fallos = [];

    if (rCust.status === 'fulfilled' && Array.isArray(rCust.value)) {
      customers = rCust.value;
      _cache.customers = customers;
    } else {
      fallos.push('Clientes');
      console.error('[fase2] Clientes no cargó:', rCust.reason);
    }

    // BUILD 395 · Antes: `stf.length > 0 ? stf : DEFAULT_STAFF`. Esa lista de
    // ejemplo ya no existe (llevaba contraseñas en claro). Si la consulta no
    // devuelve personal, la lista se queda vacía: es la verdad.
    if (rStaff.status === 'fulfilled' && Array.isArray(rStaff.value)) {
      staffList = rStaff.value;
      _cache.staff = staffList;
    } else {
      fallos.push('Personal');
      console.error('[fase2] Personal no cargó:', rStaff.reason);
    }

    if (rDrv.status === 'fulfilled' && Array.isArray(rDrv.value)) {
      drivers = rDrv.value;
      _cache.drivers = drivers;
    } else {
      fallos.push('Repartidores');
      console.error('[fase2] Repartidores no cargó:', rDrv.reason);
    }

    try { renderCustomers(); } catch(e) {}
    try { renderStaff();     } catch(e) {}
    try { loadCategories();  } catch(e) {}

    /* 🔴 SE AVISA EN PANTALLA. Antes el fallo solo iba a consola, así que una
     * lista vacía era indistinguible de «no hay datos» — y eso fue justo lo
     * que hizo pensar que se habían borrado los clientes. */
    if (fallos.length && typeof showAdminToast === 'function') {
      showAdminToast(
        'No se pudo cargar: ' + fallos.join(', ') +
        '. Los datos NO se han perdido; es un fallo de lectura. Recarga la página.',
        'error'
      );
    }
  }, 100);
}

document.addEventListener('DOMContentLoaded', () => {
  // Autenticación: redirigir a login si no hay sesión
  currentSession = requireAuth();
  if (!currentSession) return;

  // Aplicar permisos según rol
  applyPermissions(currentSession);

  document.getElementById('dashDate').textContent = new Date().toLocaleDateString('es-DO', { weekday:'long', year:'numeric', month:'long', day:'numeric' });

  // Cargar todos los datos desde la API (settings se carga al navegar a su sección)
  initAdminData();
  // Cargar display de API keys de IA (si ya estaban guardadas)
  if (typeof loadAiKeysDisplay === 'function') setTimeout(loadAiKeysDisplay, 500);

  // Listener para actualizar permisos del select de rol en modal Personal
  const sRole = document.getElementById('sRole');
  if (sRole) sRole.addEventListener('change', updateRolePermissions);
});

// ─── NAVEGACIÓN ──────────────────────────────────────────────────────────────
function showSection(id, el) {
  // Control de acceso: verificar si el rol puede ver esta sección
  if (currentSession) {
    const role = getRole(currentSession.role);
    if (!role.sections.includes(id)) {
      showAdminToast('No tienes permiso para acceder a esta sección', 'error');
      return false;
    }
  }
  document.querySelectorAll('.section-content').forEach(s => {
    s.classList.remove('active', 'section-nav-animate');
  });
  document.querySelectorAll('.nav-link').forEach(a => a.classList.remove('active'));
  const sec = document.getElementById('sec-' + id);
  if (sec) {
    sec.style.display = '';
    sec.classList.add('active');
    // La animación de entrada solo al navegar manualmente (no en carga inicial)
    requestAnimationFrame(() => sec.classList.add('section-nav-animate'));
  }
  if (el) el.classList.add('active');
  document.getElementById('breadcrumb').textContent = el?.querySelector('span')?.textContent || id;
  // Resetear paginación al cambiar de sección
  const sectionToPage = { orders:'orders', products:'products', inventory:'inventory', customers:'customers', staff:'staff', productosmayor:'productosmayor' };
  if (sectionToPage[id]) _pages[sectionToPage[id]] = 1;

  // El dashboard siempre recarga (el usuario puede querer ver datos frescos)
  if (id === 'dashboard')  loadDashboard();
  if (id === 'orders')     { DB.getOrders().then(list => { orders = list; renderOrdersTable(); updatePendingBadge(); if (typeof pvRegistrarLista === 'function') pvRegistrarLista(list); }).catch(() => { renderOrdersTable(); updatePendingBadge(); }); }
  if (id === 'products')   { DB.getProducts({full:true}).then(list => { if(list.length) adminProducts = list; renderProductsTable(); }).catch(() => renderProductsTable()); }
  if (id === 'productosmayor') { if (typeof loadProductosMayor === 'function') loadProductosMayor(); }   // 600
  if (id === 'inventory')  { DB.getProducts({full:true}).then(list => { if(list.length) adminProducts = list; renderInventory(); }).catch(() => renderInventory()); }
  if (id === 'staff')      renderStaff();
  if (id === 'customers')  { DB.getCustomers ? DB.getCustomers().then(list => { if(list.length) customers = list; renderCustomers(); }).catch(() => renderCustomers()) : renderCustomers(); }
  if (id === 'drivers')    { drivers = getDrivers(); renderDrivers(); }
  if (id === 'loyalty')         loadLoyalty();
  if (id === 'settings')        { loadSettings(); if (typeof loadAiKeysDisplay === 'function') loadAiKeysDisplay(); initAutoReload(); }
  if (id === 'reportes')       { if (typeof loadReportes       === 'function') loadReportes(); }
  if (id === 'cupones')        { if (typeof loadCupones        === 'function') loadCupones(); }
  if (id === 'mayoristas')     { if (typeof loadMayoristas     === 'function') loadMayoristas(); }   // 523
  if (id === 'notificaciones') { if (typeof loadNotificaciones === 'function') loadNotificaciones(); }
  if (id === 'categories')      loadCategories();
  if (id === 'respaldo')        initRespaldo();

  // Vigilancia de pedidos (js/pedidos-vigilancia.js): arranca el sondeo de 30 s
  // al entrar en Pedidos/Dashboard y lo detiene al salir. Va con guarda porque
  // el módulo es opcional: si no está cargado, el panel funciona igual.
  if (typeof pvNotificarSeccion === 'function') pvNotificarSeccion(id);

  return false;
}

function toggleSidebar() {
  sidebarCollapsed = !sidebarCollapsed;
  document.getElementById('sidebar').classList.toggle('collapsed', sidebarCollapsed);
  document.getElementById('mainContent').classList.toggle('expanded', sidebarCollapsed);
}

// ─── DASHBOARD ───────────────────────────────────────────────────────────────

/**
 * Anima un número desde 0 hasta `end` en `duration` ms.
 * Si el valor NO es numérico (ej: "RD$ 1,200") lo anima extrayendo el número.
 */
function _animateKpi(el, targetVal, duration = 900) {
  if (!el) return;
  el.style.opacity = '1';

  // Detectar si es un valor monetario tipo "RD$ 1,234.56"
  const moneyMatch = String(targetVal).match(/^(RD\$\s*)([\d,]+\.?\d*)$/);
  const isNumber   = typeof targetVal === 'number' || (/^\d+$/.test(String(targetVal).trim()));

  if (moneyMatch) {
    const prefix = moneyMatch[1];
    const end    = parseFloat(moneyMatch[2].replace(/,/g, ''));
    let start    = 0;
    const step   = (ts) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      const ease     = 1 - Math.pow(1 - progress, 3); // easeOutCubic
      const current  = Math.round(ease * end);
      el.textContent = prefix + fmt$(current);
      if (progress < 1) requestAnimationFrame(step);
      else el.textContent = targetVal;
    };
    requestAnimationFrame(step);

  } else if (isNumber) {
    const end  = parseInt(String(targetVal).trim(), 10);
    let start  = 0;
    const step = (ts) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      const ease     = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(ease * end);
      if (progress < 1) requestAnimationFrame(step);
      else el.textContent = end;
    };
    requestAnimationFrame(step);

  } else {
    // Valor no numérico: aparece directo
    el.textContent = String(targetVal);
  }
}

function _setKpi(id, val, animate = true) {
  const el = document.getElementById(id);
  if (!el) return;
  if (animate) {
    _animateKpi(el, val);
  } else {
    el.style.opacity = '1';
    el.textContent   = String(val);
  }
}

/* ─── BUILD 455 · PESTAÑAS DEL DASHBOARD ────────────────────────────────────
 *
 * QUÉ HACEN Y QUÉ NO, dicho sin rodeos: son **navegación visual**, no filtros.
 * Mueven la clase `active` y desplazan la vista hasta la zona elegida. **No
 * cambian ni un dato.**
 *
 * 🔴 POR QUÉ NO FILTRAN, Y ES UNA DECISIÓN, NO UNA CARENCIA:
 * filtrar de verdad significaría tres conjuntos de datos distintos con sus
 * consultas, y eso es otro trabajo. Lo que NO se podía hacer es dejar unas
 * pestañas que PARECEN filtrar y no filtran: sería el defecto del build 423b
 * —«un dato equivocado que acierta por casualidad es peor que uno vacío»—
 * porque el dueño creería estar viendo solo ventas y estaría viendo todo.
 * Desplazar es honesto: hace algo visible y coherente con su nombre.
 *
 * Si más adelante se quieren filtros reales, este es el sitio donde van.
 *
 * @param {string} vista  'resumen' | 'ventas' | 'operacion'
 * @param {HTMLElement} btn  la pestaña pulsada
 */
function filtrarDashboard(vista, btn) {
  /* 1 · Mover el estado activo.
   * 🔴 BUILD 456 · El estilo de la pestaña activa lo decide `aria-selected`,
   * no una clase `.active`. Es deliberado: así el aspecto y lo que anuncia un
   * lector de pantalla salen del MISMO atributo y no pueden discrepar. Con dos
   * marcas separadas bastaba olvidar una para que la pestaña se viera activa
   * pero se anunciara como no seleccionada — un fallo que nadie ve. */
  document.querySelectorAll('.dsh-tab').forEach(t => {
    t.setAttribute('aria-selected', t === btn ? 'true' : 'false');
  });

  /* 2 · BUILD 462 · Abrir o cerrar «El ritmo de tus ventas».
   *
   * Esto es lo ÚNICO del panel que sí cambia contenido, y por eso vive solo
   * en la pestaña «Ventas»: es la que promete ventas y ahora entrega una
   * gráfica que antes no existía.
   *
   * 🔴 EL ORDEN IMPORTA Y NO ES CAPRICHO: primero se quita el `hidden`, y
   * SOLO DESPUÉS se pinta. Un <canvas> dentro de un elemento oculto mide
   * 0×0, y Chart.js dibujaría sobre un lienzo de tamaño cero: ni error, ni
   * aviso, ni gráfica. Es el mismo fallo mudo que ya obligó a poner el
   * reintento por `offsetWidth === 0` en renderSalesChart (l. 1399).
   *
   * Se usa la propiedad `.hidden` y no `style.display` para que el CSS
   * mande sobre cómo se muestra el panel y los lectores de pantalla lo
   * salten mientras está cerrado. */
  const panelRitmo = document.getElementById('panelRitmoVentas');
  if (panelRitmo) {
    if (vista === 'ventas') {
      panelRitmo.hidden = false;
      renderTrendChart();
    } else {
      panelRitmo.hidden = true;
    }
  }

  /* ─── BUILD 464 · AQUÍ NO SE DESPLAZA LA PÁGINA. NUNCA. ──────────────────
   *
   * 🔴 ESTA AUSENCIA ES LA FUNCIÓN. No es que falte código: es que el código
   * que había SOBRABA y hacía daño. Se retiró un `scrollIntoView({behavior:
   * 'smooth'})` que llevaba la vista hasta la zona de cada pestaña.
   *
   * POR QUÉ ERA UN DEFECTO, en palabras del dueño: «cuando se mueve, si yo
   * le tengo que dar clic a otro botón, tengo que subir la página de nuevo
   * hacia arriba, y eso es una molestia». Tenía razón, y el fallo es de
   * diseño, no de ejecución: **al desplazar la vista, las pestañas se van
   * fuera de la pantalla, así que el control que acabas de usar desaparece
   * justo cuando querrías volver a usarlo.** Cada cambio de pestaña costaba
   * un viaje de vuelta con la rueda del ratón.
   *
   * Verificado en la grabación del diseño de referencia que mandó el dueño:
   * al pulsar «Ventas» (0:03.9) el panel se despliega y **el encabezado y la
   * fila de pestañas no se mueven ni un píxel**; al pulsar «Resumen»
   * (0:06.2) se repliega y el contenido de abajo vuelve a subir solo. La
   * barra de desplazamiento no cambia de posición en ningún momento. Es un
   * acordeón dentro de una vista quieta.
   *
   * ⚠️ NO se sustituye por `scrollIntoView({block:'nearest'})` ni por
   * ninguna variante «suave»: cualquiera de ellas desplaza en ALGÚN caso —
   * justo cuando el panel abierto no cabe entero, que es el caso más
   * frecuente— y el síntoma volvería de forma intermitente. Un defecto que
   * aparece a veces es más difícil de encontrar que uno que aparece
   * siempre. La única forma de garantizar que la fila de pestañas no se
   * mueve es **no llamar a nada que desplace**.
   *
   * Tampoco se toca `document.activeElement`: el navegador deja el foco en
   * la pestaña pulsada, que es justo donde debe quedarse para poder pasar a
   * la siguiente con el tabulador.
   *
   * El contenido de abajo SÍ se recoloca, y eso es correcto y esperado: al
   * abrirse el panel empuja lo que tiene debajo, exactamente como en la
   * grabación. Empujar el contenido no es desplazar la vista.
   *
   * ⚠️⚠️ DEUDA CONOCIDA Y DECLARADA, NO UN DESCUIDO:
   * al retirar el desplazamiento, **«Resumen» y «Operación» quedan haciendo
   * lo MISMO** — ambas cierran el panel de ventas. Antes se distinguían
   * porque cada una llevaba la vista a un sitio distinto, y esa distinción
   * se ha ido con el scroll.
   *
   * NO se ha inventado aquí un panel para «Operación» por dos motivos:
   * (1) el dueño pidió expresamente que al arreglar una cosa no se cambie
   * otra que no pidió; (2) el diseño de referencia SÍ tiene un contenedor
   * propio para esa pestaña (`editorialOperation`), así que lo correcto es
   * llenarlo con datos de operación de verdad, y eso es un trabajo aparte
   * que hay que acordar, no improvisar.
   * **Queda dicho para que nadie lo descubra como sorpresa.** */
}

/* ─── BUILD 462 · «STOCK BAJO» LLEVA A INVENTARIO **YA FILTRADO** ───────────
 *
 * 🔴 NAVEGAR NO BASTA. Si la tarjeta dice «Stock bajo · 18» y al pulsarla
 * abriera Inventario con los 1.900 productos, el dueño tendría que buscar a
 * mano esos 18. El botón habría cumplido literalmente y fallado de hecho.
 *
 * No se inventa ningún filtro nuevo: se REUTILIZA el que ya existe en el
 * desplegable `invStockFilter` (admin.html:695), cuya opción `low` aplica
 * `stock < 20` — exactamente el mismo umbral con el que renderDashboardKpis
 * (l. 1040) cuenta la cifra de la tarjeta. Al usar el mismo criterio, el
 * número de la tarjeta y el de filas listadas NO pueden discrepar. Si mañana
 * se cambia el umbral, se cambia en un sitio.
 *
 * ⚠️ COMPROBACIÓN DEL VALOR, no por manía: asignar `sel.value = 'low'` cuando
 * esa <option> no existe NO lanza ningún error — el navegador deja el select
 * vacío en silencio y se mostraría el inventario entero como si nada. Por eso
 * se relee el valor después de escribirlo.
 */
function irAStockBajo() {
  const enlace = document.querySelector('.nav-link[data-section="inventory"]');

  // showSection devuelve false cuando el rol no tiene permiso; en ese caso ya
  // ha avisado con su propio aviso y aquí no hay nada más que hacer.
  if (showSection('inventory', enlace) === false) return;

  const sel = document.getElementById('invStockFilter');
  if (!sel) return;                       // sin desplegable: queda en Inventario

  sel.value = 'low';
  if (sel.value !== 'low') {              // la opción no existe → no fingir
    console.warn('[irAStockBajo] El filtro «low» no existe en invStockFilter; '
               + 'se muestra el inventario completo.');
    return;
  }

  _pages.inventory = 1;                   // empezar por la primera página
  renderInventory();
}

function renderDashboardKpis() {
  // Usa los datos YA cargados en memoria — sin llamadas HTTP adicionales
  const totalSales = orders.reduce((s,o) => s + (o.status !== 'cancelado' ? (Number(o.total) || 0) : 0), 0);
  const lowStock   = adminProducts.filter(p => Number(p.stock) < 20).length;
  _setKpi('kpiSales',    `RD$ ${fmt$(totalSales)}`);
  _setKpi('kpiOrders',   orders.length);
  // Usar el total real de la BD si está disponible (evita el límite de 500)
  const totalProds = (typeof _totalProductsInDB !== 'undefined' && _totalProductsInDB > 0)
    ? _totalProductsInDB
    : adminProducts.length;
  _setKpi('kpiProducts', totalProds);
  _setKpi('kpiLowStock', lowStock);

  // Notificaciones no leídas (usa el array global cargado por extras.v32.js)
  const notiArr    = (typeof notificaciones !== 'undefined') ? notificaciones : [];
  const noLeidas   = notiArr.filter(n => n.leido === false).length;
  const totalNoti  = notiArr.length;
  _setKpi('kpiNotiNoLeidas', noLeidas);
  const sub = document.getElementById('kpiNotiSublabel');
  if (sub) sub.textContent = noLeidas === 1 ? 'sin leer' : noLeidas > 1 ? 'sin leer' : totalNoti > 0 ? 'todas leídas' : 'sin notificaciones';
}

async function loadDashboard() {
  // 1. Mostrar datos actuales en memoria DE INMEDIATO
  renderDashboardKpis();
  renderSalesChart();
  if (adminProducts.length > 0) renderTopProducts();
  if (orders.length > 0)        renderRecentOrders();

  // 2. Refrescar desde Supabase y re-renderizar TODO
  try {
    const [prods, ords] = await Promise.all([ DB.getProducts({full:true}), DB.getOrders() ]);

    if (prods.length > 0) adminProducts = prods;
    if (ords.length  > 0) orders        = ords;

    renderDashboardKpis();
    renderTopProducts();
    renderRecentOrders();
    /* BUILD 462 · Repintar «El ritmo de tus ventas» SOLO si está abierto.
     * Sin esto, quien lo deja desplegado y pulsa recargar seguiría viendo
     * los pedidos de antes mientras el resto del panel ya muestra los
     * nuevos: dos verdades distintas en la misma pantalla.
     * La condición evita pintar sobre un lienzo oculto (mide 0×0 y Chart.js
     * no protestaría; simplemente no dibujaría nada). */
    const pr = document.getElementById('panelRitmoVentas');
    if (pr && !pr.hidden) renderTrendChart();

  } catch(e) {
    console.warn('loadDashboard: error al refrescar desde API', e);
    // Si falla, mostrar botón de reintento en el widget
    renderTopProducts();
    renderRecentOrders();
    _showDashboardRetry();
  }
}

/** Muestra un botón de reintento en el dashboard cuando la API falla */
function _showDashboardRetry() {
  const el = document.getElementById('topProducts');
  if (!el || adminProducts.length > 0) return;
  el.innerHTML = `
    <li style="padding:16px 0;text-align:center">
      <div style="color:var(--text-light);font-size:.84rem;margin-bottom:10px">
        <i class="fas fa-wifi" style="margin-right:6px;color:#e53935"></i>
        No se pudo conectar con el servidor
      </div>
      <button onclick="loadDashboard()" style="
        background:var(--primary);color:#fff;border:none;border-radius:8px;
        padding:8px 18px;font-size:.85rem;cursor:pointer;font-weight:600">
        <i class="fas fa-rotate-right" style="margin-right:6px"></i>Reintentar
      </button>
    </li>`;
}

/* BUILD 457 · Escape de texto para plantillas HTML.
 *
 * 🔴 NO EXISTÍA EN ESTE FICHERO. Lo comprobé con `Grep` antes de darlo por
 * hecho: cero apariciones de `_escapeHtml`, `_escapeAttr` o similar en las
 * ~8.000 líneas. Si las hubiera usado suponiendo que estaban, la lista de
 * productos habría lanzado `_escapeAttr is not defined` y el widget entero
 * se habría quedado vacío.
 *
 * Y de paso cubre un riesgo que ya estaba ahí: `${name}` se inyectaba CRUDO
 * en la plantilla. Un producto llamado, por ejemplo, `Ron <b>Barceló</b>`
 * pintaría etiquetas de verdad en lugar de texto. Nombre y URL de imagen
 * salen de la base, así que quien pueda editar productos podía inyectar
 * marcado en el panel. No es una vulnerabilidad remota grave —hay que ser
 * personal autorizado para escribir ahí— pero es gratis cerrarla. */
function _escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/* Para valores que van DENTRO de un atributo entre comillas dobles: además de
 * lo anterior hay que neutralizar la comilla, o el valor cierra el atributo
 * antes de tiempo y lo que siga se interpreta como más atributos. */
function _escapeAttr(v) {
  return _escapeHtml(v).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* NOTA · Aquí había una función `_miniaturaSinFoto(img)` global, pensada para
 * invocarse desde `onerror="_miniaturaSinFoto(this)"`.
 * SE RETIRÓ: el respaldo se engancha ahora con `addEventListener` dentro de
 * `renderTopProducts()`, que no depende del ámbito global. Se borra en lugar
 * de dejarla «por si acaso»: una función sin llamadores es código muerto que
 * el siguiente que lea el fichero tiene que descartar a mano. */

function renderTopProducts() {
  const el = document.getElementById('topProducts');
  if (!el) return;

  // ── Sin datos aún: mostrar indicador de carga (transitorio)
  if (!adminProducts || adminProducts.length === 0) {
    el.innerHTML = '<li style="color:var(--text-light);font-size:.84rem;padding:12px 0">' +
      '<i class="fas fa-spinner fa-spin" style="margin-right:6px"></i>Cargando productos…</li>';
    return;
  }

  /* ══════════════════════════════════════════════════════════════════════
     BUILD 459 · «MÁS VENDIDOS» AHORA MIDE VENTAS DE VERDAD

     🔴 LO QUE HACÍA ANTES, Y POR QUÉ ERA UN DATO FALSO:
     agrupaba por nombre y ordenaba por `rating` — la VALORACIÓN. O sea que
     un producto con 5 estrellas y CERO ventas encabezaba la lista de «más
     vendidos», y uno que se vende a diario pero sin reseñas no aparecía.
     El título decía una cosa y la cifra medía otra.

     No daba ningún error: la lista salía, con cinco productos y sus barras.
     Por eso llevaba tanto tiempo ahí. **Un dato equivocado que se ve
     correcto es peor que un hueco vacío** (misma lección que el 423b y el
     logo del 457).

     AHORA: unidades realmente vendidas, contadas desde `productLines` de
     los pedidos, excluyendo los cancelados —un pedido cancelado no es una
     venta y su stock ya se repuso (`restoreStock`, l. 3827)—.

     ⚠️ NOMBRES DE CAMPO VERIFICADOS EN EL CÓDIGO, NO SUPUESTOS:
     la línea de pedido usa `productId` y **`cantidad`** (en español), según
     `restoreStock` (l. 3835-3837) y el guardado (l. 4546). Un `quantity` en
     inglés habría contado CERO en todos los productos y la lista habría
     salido vacía sin un solo error. */
  const ventas = new Map();
  (orders || []).forEach(o => {
    if (!o || o.status === 'cancelado') return;
    const lineas = Array.isArray(o.productLines) ? o.productLines : [];
    lineas.forEach(l => {
      if (!l) return;
      const uds = Number(l.cantidad) || 0;
      if (uds <= 0) return;
      // Se agrupa por id cuando lo hay; si no, por nombre. Agrupar solo por
      // nombre mezclaría dos productos distintos que se llamen igual.
      const prod  = adminProducts.find(p => String(p.id) === String(l.productId));
      const clave = l.productId ? 'id:' + l.productId : 'nom:' + (l.nombre || l.name || '');
      const nombre = (prod && prod.name) || l.nombre || l.name || 'Producto';
      if (!nombre) return;
      /* BUILD 465 · Se arrastra el ID DEL PRODUCTO, no solo el nombre.
       *
       * 🔴 Es el cambio que hace posible abrir la ficha al pulsar. Antes la
       * lista se quedaba en `[nombre, unidades]` y el id se perdía aquí
       * mismo; sin él, para saber a qué producto corresponde una fila había
       * que buscarlo POR NOMBRE, y dos productos que se llamen igual son
       * indistinguibles: se abriría la ficha equivocada sin dar ningún
       * error. Con el id no hay ambigüedad posible.
       *
       * ⚠️ `prod` puede ser `null` (producto borrado del catálogo, o línea
       * antigua sin `productId`). En ese caso se guarda `id: null` A
       * PROPÓSITO, y más abajo esa fila se pinta SIN enlace: es preferible
       * una fila que no invita a pulsar que un enlace que no lleva a
       * ninguna parte. */
      const fila = ventas.get(clave) || { name: nombre, uds: 0, id: (prod ? prod.id : null) };
      fila.uds += uds;
      // Si una línea posterior sí encuentra el producto, se aprovecha el id.
      if (fila.id == null && prod) fila.id = prod.id;
      ventas.set(clave, fila);
    });
  });

  const sorted = [...ventas.values()]
    .sort((a, b) => b.uds - a.uds || a.name.localeCompare(b.name, 'es'))
    .slice(0, 5)
    .map(f => [f.name, f.uds, f.id]);

  if (!sorted.length) {
    /* Mensaje HONESTO: no es que no haya productos, es que no hay ventas
       todavía. Decir «sin productos registrados» cuando el catálogo tiene
       2.000 artículos mandaría a buscar un fallo donde no lo hay. */
    el.innerHTML = '<li style="color:var(--text-light);font-size:.84rem;padding:12px 0">' +
      'Todavía no hay ventas registradas en los pedidos.</li>';
    return;
  }

  const max = sorted[0][1] || 1; // evita división por cero

  /* BUILD 457 · MINIATURA REAL DEL PRODUCTO.
   *
   * 🔴 LA CAUSA REAL, Y NO ES LA QUE YO SUPUSE PRIMERO.
   * El dueño mandó una captura con el mismo iconito de tienda repetido en las
   * cinco filas. Mi primera hipótesis fue que al panel no le llegaba la
   * columna `image`. **La comprobé y era FALSA:** el panel carga con
   * `DB.getProducts({full:true})`, que pide `*` (`js/api.js:1113`), así que
   * `image` sí llega. Los productos de la captura tampoco están en ningún
   * fichero local —lo verifiqué con `Grep`— o sea que vienen de la base.
   *
   * La causa está en el GUARDADO, en la línea ~3010 de este mismo fichero:
   *     image: document.getElementById('pImage').value.trim()
   *            || 'images/logo-casamota.png'
   * Cuando se guarda un producto sin foto, **se escribe la ruta del logo en
   * la base de datos como si fuera su imagen**. Así que no falta el dato: el
   * dato ES el logo. Por eso se ve idéntico en todas las filas y por eso no
   * hay ningún error — la imagen carga perfectamente, solo que es el logo.
   *
   * Es la misma familia de fallo que el 454 (guardar con la subida en vuelo
   * metía el logo) y que el slug de alcohol del 452: **un valor por omisión
   * que se guarda como si fuera un dato real y luego nadie distingue uno de
   * otro.**
   *
   * ARREGLO AQUÍ: se trata el logo como «sin foto», no como una foto. No se
   * toca la base de datos ni el guardado desde este build — corregir las
   * fichas ya guardadas es otra tarea (queda anotada como deuda) y tocar el
   * guardado sin medir cuántos productos dependen de ese valor sería
   * arriesgado. Esto hace que el panel diga la verdad de inmediato.
   *
   * ⚠️ Y NO se añade `image` al select de la tienda: eso no era el problema,
   * y habría hecho esperar 7 MB a todos los clientes por nada. */
  const LOGO_RESPALDO = 'images/logo-casamota.png';

  const _imagenDe = (nombre) => {
    const p = adminProducts.find(x => x && x.name === nombre);
    const img = (p && typeof p.image === 'string') ? p.image.trim() : '';
    if (!img) return null;
    // El logo guardado como imagen NO es una foto del producto: se descarta
    // para que salga la inicial y el dueño pueda ver a qué fichas les falta.
    if (img === LOGO_RESPALDO || /logo-casamota/i.test(img)) return null;
    return img;
  };

  /* Celda de la miniatura.
   * Si el producto no tiene foto NO se pone el logo: se pone una inicial
   * sobre un círculo tenue. Motivo concreto: el logo repetido cinco veces
   * es indistinguible de un icono decorativo, y el dueño no puede saber que
   * a ESE producto le falta la foto. Una inicial distinta por producto sí
   * se lee como «aquí falta algo», que es información útil para él. */
  const _inicialDe = (nombre) =>
    (String(nombre || '?').trim().charAt(0) || '?').toUpperCase();

  const _miniatura = (nombre) => {
    const src = _imagenDe(nombre);
    const ini = _escapeAttr(_inicialDe(nombre));
    if (src) {
      /* `onerror` llama a una función NOMBRADA en vez de llevar el código
       * dentro del atributo. Mi primera versión metía un `Object.assign` de
       * varias líneas ahí: con comillas anidadas dentro de un atributo que
       * ya va entre comillas, es de las cosas más fáciles de romper del
       * lenguaje, y el fallo solo se vería cuando una imagen fallara —o sea
       * casi nunca en pruebas, y justo cuando importa en producción. */
      /* Sin `onerror=` en el atributo. Se marca con `data-ini` y el listener
       * se engancha DESPUÉS de insertar el HTML (ver más abajo).
       *
       * 🔴 POR QUÉ NO USO EL ATRIBUTO: el código de un `onerror="..."` se
       * evalúa en el ÁMBITO GLOBAL. Mi verificación lo demostró en vivo —
       * la consola soltó «_miniaturaSinFoto is not defined» dos veces— y una
       * imagen rota se quedó a la vista en lugar de caer a la inicial.
       * En `admin.html` la función SÍ es global (comprobado: el script se
       * carga con `<script src>` clásico, sin `type="module"`), así que ahí
       * habría funcionado... hasta el día que alguien envuelva el fichero o
       * lo cargue como módulo, y entonces fallaría justo cuando una foto no
       * carga: el caso menos probado y más visible. Un listener no depende
       * del ámbito y no puede romperse por eso. */
      return `<img class="dsh-top__thumb" src="${_escapeAttr(src)}"
                   alt="" loading="lazy" decoding="async"
                   data-ini="${ini}">`;
    }
    return `<span class="dsh-top__thumb dsh-top__thumb--none"
                  title="Este producto no tiene foto">${_escapeHtml(_inicialDe(nombre))}</span>`;
  };

  el.innerHTML = sorted.map(([name, uds, pid], i) => {
    const pct = Math.max(8, Math.round(((uds || 0) / max) * 100));
    /* BUILD 459 · La etiqueta dice UNIDADES, no estrellas. Antes ponía
     * «★ 4.8», que era coherente con el orden por valoración pero no con el
     * título del panel. Si la cifra y el título no miden lo mismo, uno de
     * los dos engaña. */
    const label = uds === 1 ? '1 ud.' : uds.toLocaleString('es-DO') + ' uds.';

    /* ── BUILD 465 · EL NOMBRE ABRE LA FICHA DEL PRODUCTO ─────────────────
     * Lo pidió el dueño comparando con el diseño original: «si le doy clic
     * a cualquiera de los productos me sale de una vez el modal del detalle
     * con solo darle un clic».
     *
     * 🔴 SE REUTILIZA `viewProduct(id)`, QUE YA EXISTE (l. ~2470) y es
     * exactamente el modal de su captura: foto, categoría, precio, stock,
     * unidad, valoración, descripción, código de barras y el botón «Editar
     * producto». **No se escribe un modal nuevo.** Duplicarlo habría creado
     * dos fichas que enseñan lo mismo y que el día de mañana se
     * desincronizan: se corrige una y la otra se queda vieja.
     *
     * 🔴 ES UN <button>, NO UN <span onclick>. Mismo motivo que en las
     * tarjetas del build 462: un `onclick` sobre un `<span>` no se alcanza
     * con el tabulador ni se anuncia como control, así que quien no use
     * ratón no puede abrirlo.
     *
     * 🔴 Y SOLO SE PONE ENLACE SI HAY ID. Si el producto se borró del
     * catálogo (o la línea del pedido es antigua y no guardó `productId`),
     * `pid` es nulo: la fila se pinta como texto normal. **Un botón que al
     * pulsarlo no hace nada es peor que no tener botón** — el dueño
     * pulsaría dos o tres veces pensando que la página se ha colgado. Aquí
     * ni siquiera parece pulsable, que es la verdad.
     *
     * El id va por `_escapeAttr` aunque venga de la base: es un UUID, pero
     * escapar en el borde es la regla, no una excepción que haya que
     * justificar cada vez. */
    const nombreHtml = (pid != null && pid !== '')
      ? `<button type="button" class="dsh-top__name dsh-top__name--link"
                 onclick="viewProduct('${_escapeAttr(pid)}')"
                 title="Ver la ficha de ${_escapeAttr(name)}">${_escapeHtml(name)}</button>`
      : `<span class="dsh-top__name" title="${_escapeAttr(name)}">${_escapeHtml(name)}</span>`;

    /* BUILD 457 · La miniatura la construye `_miniatura()`, que decide entre
     * la foto real y la inicial. El nombre va por `_escapeHtml` y el título
     * completo en `title=` para poder leerlo cuando el nombre es largo y la
     * columna lo recorta con puntos suspensivos. */
    return `
    <li class="dsh-top__row" style="animation-delay:${.08 + i * .09}s">
      <span class="dsh-top__rank">${i + 1}</span>
      ${_miniatura(name)}
      ${nombreHtml}
      <span class="dsh-top__bar"><span class="dsh-top__fill" data-pct="${pct}"></span></span>
      <span class="dsh-top__sales">${label}</span>
    </li>`;
  }).join('');

  /* ── BUILD 457 · Respaldo de las fotos que no cargan ─────────────────────
   * Se engancha AQUÍ, justo tras escribir el HTML, y no con un `onerror=` en
   * el atributo (ver el motivo en `_miniatura`).
   *
   * 🔴 SE COMPRUEBA `complete && naturalWidth === 0` ADEMÁS DE ESCUCHAR EL
   * EVENTO. Motivo: si la imagen ya había fallado antes de que este código
   * corra —está en caché como error, o el HTML se insertó hace un instante y
   * la descarga murió al momento— el evento `error` YA PASÓ y nunca se vuelve
   * a emitir. El listener solo no bastaría y quedaría el icono de imagen
   * rota, que es precisamente lo que hay que evitar. */
  el.querySelectorAll('img.dsh-top__thumb').forEach(img => {
    const caer = () => {
      img.onerror = null;
      const span = document.createElement('span');
      span.className = 'dsh-top__thumb dsh-top__thumb--none';
      span.title = 'La foto de este producto no se pudo cargar';
      span.textContent = (img.dataset && img.dataset.ini) || '?';
      if (img.parentNode) img.replaceWith(span);
    };
    img.addEventListener('error', caer, { once: true });
    if (img.complete && img.naturalWidth === 0) caer();
  });

  /* ── Animar las barras ───────────────────────────────────────────────────
   * 🔴 BUILD 456 · Este selector decía `.top-bar-fill`, la clase ANTIGUA.
   * Al renombrar la plantilla a `.dsh-top__fill` habría dejado de encontrar
   * nada: las barras se quedarían a anchura 0 —invisibles— y **no habría
   * ningún error**, porque `querySelectorAll` sin resultados devuelve una
   * lista vacía y el `forEach` no se ejecuta.
   * Es el mismo fallo mudo que el slug de alcohol del 452: lo que no existe
   * no protesta, simplemente no se aplica. Lo encontró revisar los
   * llamadores tras renombrar, no una prueba. */
  requestAnimationFrame(() => {
    document.querySelectorAll('#topProducts .dsh-top__fill').forEach(bar => {
      const pct = bar.dataset.pct || '0';
      setTimeout(() => { bar.style.width = pct + '%'; }, 150);
    });
  });
}

/* BUILD 456 · Traduce el estado de un pedido a la píldora del rediseño.
 * Se hace con un mapa explícito y no concatenando `dsh-chip--${estado}`:
 * así un estado nuevo o mal escrito cae en el gris neutro en vez de quedarse
 * SIN clase y pintarse como texto suelto — el fallo mudo de siempre. */
function _chipPedido(estado) {
  const MAPA = {
    pendiente:  'wait',
    preparando: 'road',
    enviado:    'road',
    camino:     'road',
    entregado:  'done',
    completado: 'done',
    cancelado:  'void',
  };
  return 'dsh-chip dsh-chip--' + (MAPA[String(estado || '').toLowerCase()] || 'wait');
}

function renderRecentOrders() {
  const recent = [...orders].sort((a,b) => b.id - a.id).slice(0,6);
  document.getElementById('recentOrdersTbody').innerHTML = recent.map((o,i) => `
    <tr class="anim-row" style="animation-delay:${.05 + i * .07}s">
      <td class="is-num"><strong>#${o.order_number || o.id}</strong></td>
      <td>${o.customer}</td>
      <td class="is-soft">${o.items} productos</td>
      <td class="is-num"><strong>RD$ ${fmt$(o.total)}</strong></td>
      <td><span class="${_chipPedido(o.status)}">${ucFirst(o.status)}</span></td>
      <td class="is-soft is-num">${o.date}</td>
    </tr>`).join('');
}

/** Retira el placeholder animado del gráfico. Idempotente: si ya se quitó, no
 *  hace nada. Se extrajo de la animación del chart porque ahora también hay que
 *  llamarlo en la ruta de actualización sin animación (update('none')), donde
 *  Chart.js NO dispara onComplete. */
function _ocultarSkeletonGrafico() {
  const sk = document.getElementById('salesChartSkeleton');
  if (!sk || !sk.parentNode) return;
  sk.style.transition = 'opacity .35s';
  sk.style.opacity = '0';
  setTimeout(() => { if (sk && sk.parentNode) sk.remove(); }, 380);
}

function renderSalesChart() {
  // ── Canvas ───────────────────────────────────────────────────────────────────
  const canvasEl = document.getElementById('salesChart');
  if (!canvasEl) return;

  // Si el canvas aún no tiene dimensiones reales (está oculto o no renderizado),
  // esperamos un frame y reintentamos hasta que esté listo
  if (canvasEl.offsetWidth === 0 || canvasEl.offsetHeight === 0) {
    requestAnimationFrame(() => {
      setTimeout(() => renderSalesChart(), 150);
    });
    return;
  }

  // ── Datos ────────────────────────────────────────────────────────────────────
  // Construir set de slugs válidos — solo los que existen en adminCategories
  const validSlugs = new Set(
    (adminCategories || []).map(c => c.slug || c.id).filter(Boolean)
  );

  /* ══════════════════════════════════════════════════════════════════════
     BUILD 459 · AHORA SON VENTAS REALES, NO UNA ESTIMACIÓN

     🔴 LO QUE HABÍA ANTES lo confesaba su propio comentario: «este gráfico
     NO son ventas reales. Es una ESTIMACIÓN a partir del precio de
     catálogo». Multiplicaba el precio por un peso sacado de la suma de los
     códigos de carácter del id (5-24). Un número inventado, estable entre
     repintados —eso ya se arregló en su día, antes era `Math.random()` y
     cambiaba solo— pero inventado igual.

     El panel presentaba ese número bajo el título «Ventas por categoría».
     Nadie puede decidir nada con eso, y peor: parece que sí se puede.

     AHORA: importe realmente facturado por categoría, sumando las líneas de
     los pedidos NO cancelados. Mismo criterio que el KPI «Ventas del mes»
     (l. 1039), así que las dos cifras por fin concuerdan — antes el KPI
     usaba pedidos reales y el gráfico una estimación, y no cuadraban.

     ⚠️ CAMPOS VERIFICADOS EN EL CÓDIGO: la línea usa `productId`,
     `cantidad` y `precio` (español), según `restoreStock` (l. 3835) y el
     guardado del pedido. Si la línea no trae precio se usa el del catálogo.
     La categoría se toma del PRODUCTO, no de la línea: la línea guarda lo
     que se vendió, no en qué categoría estaba. */
  const catTotals = {};
  (orders || []).forEach(o => {
    if (!o || o.status === 'cancelado') return;
    const lineas = Array.isArray(o.productLines) ? o.productLines : [];
    lineas.forEach(l => {
      if (!l) return;
      const prod = adminProducts.find(p => String(p.id) === String(l.productId));
      if (!prod) return;                       // producto borrado del catálogo
      if (!validSlugs.has(prod.category)) return;
      const uds     = Number(l.cantidad) || 0;
      const precio  = Number(l.precio) || Number(prod.price) || 0;
      const importe = uds * precio;
      if (importe <= 0) return;
      const label = catLabel(prod.category);
      catTotals[label] = (catTotals[label] || 0) + importe;
    });
  });
  /* ══════════════════════════════════════════════════════════════════════
     BUILD 463 · LAS CINCO PRIMERAS + «OTRAS CATEGORÍAS»

     Lo pidió el dueño mirando su propio panel, y los números le daban la
     razón: la tienda tiene 14 categorías con ventas y la leyenda las
     listaba TODAS, una línea cada una. **Cinco de ellas marcaban 0 %** —
     ocupaban su renglón para no decir nada— y la tarjeta tenía que crecer
     a lo alto para caber, que es la razón de que el cuadro saliera tan
     grande. El diseño de referencia ya lo resolvía así; su propio
     comentario decía «at most five categories + others».

     🔴 «OTRAS» NO ES UN REDONDEO NI UN DESCARTE: es la SUMA EXACTA de
     todo lo que no entra en el top 5. El total del centro del anillo no
     cambia ni un peso, y los porcentajes siguen sumando 100. Si se
     descartara la cola, el importe central bajaría y el dueño vería
     menos ventas de las que hizo — un dato equivocado que parece
     correcto, justo lo que este proyecto lleva builds evitando.

     ⚠️ El nombre lleva la CUENTA («Otras (9 categorías)») a propósito.
     Un «Otras · 8 %» a secas no dice si esconde dos categorías o veinte,
     y el dueño no podría juzgar si vale la pena mirarlas. Con la cuenta,
     el resumen es honesto sobre lo que resume.

     Solo se agrupa si SOBRAN al menos dos: con seis categorías, meter la
     sexta en un cajón llamado «Otras (1 categoría)» ocuparía la misma
     línea y encima ocultaría su nombre. Agrupar una sola no simplifica
     nada, solo esconde.
     ══════════════════════════════════════════════════════════════════════ */
  const TOPE_CATEGORIAS = 5;

  // De mayor a menor importe: «las cinco primeras» debe significar las cinco
  // que más venden, no las cinco que el recorrido encontró antes.
  const ordenadas = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

  let labels, data;
  if (ordenadas.length > TOPE_CATEGORIAS + 1) {
    const cabeza = ordenadas.slice(0, TOPE_CATEGORIAS);
    const cola   = ordenadas.slice(TOPE_CATEGORIAS);
    const sumaCola = cola.reduce((s, [, v]) => s + v, 0);
    labels = [...cabeza.map(([k]) => k),
              `Otras (${cola.length} categorías)`];
    data   = [...cabeza.map(([, v]) => v), sumaCola];
  } else {
    labels = ordenadas.map(([k]) => k);
    data   = ordenadas.map(([, v]) => v);
  }

  /* BUILD 455b · Paleta del rediseño: verdes, terracota y arenas, en vez de
   * los primarios saturados de antes (azul #1565c0, rojo #e53935, morado).
   * Los seis primeros son los del diseño; los dos últimos amplían la serie
   * por si aparecen más categorías, en el mismo registro cromático.
   * BUILD 463 · Ahora son como mucho SEIS porciones (5 + «Otras»), así que
   * los seis primeros bastan siempre y el gris #D1D5DB cae de forma natural
   * en «Otras»: es el color neutro de la paleta y se lee como «el resto»
   * sin competir con las categorías reales. */
  const colors = ['#1B4D3E','#7A9A7C','#C4593B','#D4AF8B','#DFDCAC','#D1D5DB','#4E7C64','#A8703E'];

  // ── ANTIPARPADEO 1: no dibujar un gráfico vacío ─────────────────────────────
  // initAdminData() llama aquí dos veces: primero al llegar los pedidos (fase
  // 1a, cuando adminProducts aún está vacío → gráfico en blanco) y otra vez al
  // llegar los 1.913 productos (fase 1b → gráfico real). Pintar el vacío no
  // aporta nada y añade una reconstrucción visible. Mejor dejar el skeleton
  // puesto hasta que haya datos de verdad.
  //
  // OJO: solo se aplaza mientras los productos NO han llegado. Si ya llegaron y
  // aun así no hay categorías válidas, hay que seguir y retirar el skeleton — si
  // no, se quedaría girando indefinidamente cuando la fase 1b falla.
  const productosCargados = Array.isArray(adminProducts) && adminProducts.length > 0;
  if (labels.length === 0) {
    if (!productosCargados) return;          // aún cargando: esperar
    _ocultarSkeletonGrafico();               // cargado pero sin datos: no dejar el placeholder colgado
    if (salesChartInstance) { salesChartInstance.destroy(); salesChartInstance = null; }
    return;
  }

  // ── ANTIPARPADEO 2: actualizar en vez de destruir y recrear ─────────────────
  // Recrear el chart relanza la animación de 1,1 s desde cero, y eso es lo que
  // se percibía como «recarga y recarga varias veces». Si las categorías son
  // las mismas, basta con sustituir los datos y actualizar sin animación.
  if (salesChartInstance) {
    const mismasEtiquetas =
      salesChartInstance.data.labels.length === labels.length &&
      salesChartInstance.data.labels.every((l, i) => l === labels[i]);

    if (mismasEtiquetas) {
      salesChartInstance.data.datasets[0].data = data;
      salesChartInstance.update('none');   // 'none' = sin animación, sin parpadeo
      _ocultarSkeletonGrafico();
      return;
    }
    // Si cambiaron las categorías, sí hay que reconstruirlo.
    salesChartInstance.destroy();
    salesChartInstance = null;
  }

  // ── Crear chart ──────────────────────────────────────────────────────────────
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;

  /* ─── BUILD 455b · DOS COMPLEMENTOS DIBUJADOS A MANO ──────────────────────
   * El diseño pide dos cosas que Chart.js no trae de serie:
   *   (a) el porcentaje escrito ENCIMA de cada segmento
   *   (b) el total en el centro del agujero
   *
   * 🔴 NO se añade la librería `chartjs-plugin-datalabels`: son ~15 KB más y
   * otra dependencia de CDN que puede caerse, para algo que son veinte líneas
   * de canvas. Se registran como complementos locales de ESTE gráfico —no con
   * `Chart.register`, que los aplicaría a TODOS los gráficos del panel,
   * incluidos los de Reportes, que no los quieren.
   *
   * El color del texto se decide por el brillo del propio segmento: sobre el
   * verde oscuro hace falta texto blanco y sobre la arena clara, oscuro.
   * Fijar un solo color dejaría la mitad de las cifras ilegibles. */
  const _pctSobreSegmento = {
    id: 'pctSobreSegmento',
    afterDatasetsDraw(chart) {
      const { ctx: c } = chart;
      const meta  = chart.getDatasetMeta(0);
      const total = data.reduce((s, v) => s + v, 0) || 1;
      c.save();
      c.font = '600 11.5px Inter, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      meta.data.forEach((arco, i) => {
        const pct = (data[i] / total) * 100;
        /* BUILD 462 · Umbral 5 % → 4 %. Con el anillo algo más grueso (68 %
         * de hueco en vez de 72 %) el número dispone de ~37 px de banda en
         * lugar de 32, y una porción del 4 % ya lo admite sin pisar a la
         * vecina. No se baja más: por debajo del 4 % el arco es más estrecho
         * que el propio texto y se solaparían. Las que quedan fuera SÍ
         * muestran su cifra en la leyenda, que volvió a tener la columna de
         * porcentajes en este mismo build. */
        if (pct < 4) return;
        const { x, y } = arco.tooltipPosition();
        // Luminancia aproximada del relleno (fórmula estándar ITU-R BT.601).
        const hex = colors[i % colors.length].replace('#', '');
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        const luz = (r * 299 + g * 587 + b * 114) / 1000;
        c.fillStyle = luz > 150 ? '#3d4a42' : '#ffffff';
        c.fillText(Math.round(pct) + '%', x, y);
      });
      c.restore();
    }
  };

  const _totalEnElCentro = {
    id: 'totalEnElCentro',
    afterDraw(chart) {
      const { ctx: c } = chart;
      const meta = chart.getDatasetMeta(0);
      if (!meta.data.length) return;
      const { x, y } = meta.data[0];     // centro del anillo
      const total = data.reduce((s, v) => s + v, 0);
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      /* BUILD 460 · Cifra más grande y subtítulo corregido.
       * · 15px → 19px: con el anillo más fino hay más sitio dentro, y en el
       *   diseño de referencia la cifra es claramente el elemento dominante.
       * · «Total estimado» → «Ventas en productos»: además de ser el texto
       *   del diseño, la palabra ESTIMADO ya era FALSA desde el build 459.
       *   El gráfico dejó de estimar: suma las líneas de los pedidos no
       *   cancelados. Dejarla haría desconfiar de un dato que ahora es real. */
      /* BUILD 462 · Se reajusta a la referencia medida (ref.css:186-187):
       * cifra de 15-16 px y subtítulo de 9-10 px. En el 460 la subí a 19 px
       * razonando que «con el anillo más fino hay más sitio dentro», pero el
       * hueco se estrechó al limitar el anillo a 248 px de ancho en este
       * build, y 19 px rozaban los bordes. Con el importe en el centro y sin
       * decimales, 16 px es legible y deja aire. */
      c.fillStyle = '#20352a';
      c.font = '700 16px Inter, system-ui, sans-serif';
      c.fillText('RD$ ' + fmt$(total), x, y - 6);
      c.fillStyle = '#7d8276';
      c.font = '400 9.5px Inter, system-ui, sans-serif';
      c.fillText('Ventas en productos', x, y + 11);
      c.restore();
    }
  };

  salesChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors.slice(0, labels.length),
        /* BUILD 462 · El borde blanco pasa de 2 a 3 px y se añade
         * `spacing: 1`. Es lo que da el aire entre porciones del diseño de
         * referencia: sin separación, dos verdes contiguos de la paleta
         * (#1B4D3E y #7A9A7C, o #7A9A7C y #4E7C64) se leen como una sola
         * porción y el anillo parece «sucio». Con el corte blanco cada
         * categoría se distingue aunque los colores sean vecinos. */
        borderWidth: 3,
        borderColor: '#fff',
        spacing: 1,
        /* Al pasar el ratón la porción se separa un poco en vez de cambiar
         * de color: se ve cuál se está mirando sin falsear la paleta. */
        hoverOffset: 6,
        hoverBorderColor: '#fff',
      }]
    },
    // Complementos SOLO de este gráfico, no globales.
    plugins: [_pctSobreSegmento, _totalEnElCentro],
    options: {
      /* BUILD 462 · Anillo de 72 % → 68 % de hueco.
       *
       * Corrijo un exceso mío del build 460, donde pasé de 62 a 72 % para
       * afinarlo. Medido sobre la propia captura del dueño y sobre el diseño
       * de referencia, el hueco está en el entorno del 65-70 %: con 72 % la
       * banda de color quedaba tan delgada que los porcentajes escritos
       * encima casi la desbordaban — que es parte de lo que el dueño llamó
       * «un poco mediocre». 68 % deja banda suficiente para el número y
       * sigue siendo un anillo fino, no el grueso de antes del 460. */
      cutout: '68%',
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 4, bottom: 4 } },
      animation: {
        duration: 1100,
        easing: 'easeInOutQuart',
        animateRotate: true,   // gira desde 0° hasta el valor real
        animateScale: true,    // escala desde el centro
        onComplete: () => _ocultarSkeletonGrafico()
      },
      plugins: {
        /* BUILD 455d · Leyenda interna APAGADA. Se pinta en HTML justo
         * debajo, porque la de Chart.js no admite una columna de
         * porcentajes alineada a la derecha. */
        legend: { display: false },
        tooltip: {
          callbacks: { label: c => ` RD$ ${fmt$(c.parsed)}` }
        }
      }
    }
  });

  _pintarLeyendaVentas(labels, data, colors);
}

/* ─── BUILD 455d · LEYENDA DEL GRÁFICO, EN HTML ─────────────────────────────
 *
 * Reproduce la del diseño: círculo de color · nombre de la categoría ·
 * porcentaje alineado a la derecha, en columna.
 *
 * 🔴 RECIBE los mismos `labels`, `data` y `colors` que se le pasaron al
 * gráfico, en vez de recalcularlos. Si los recalculase por su cuenta, el día
 * que cambie la fórmula de `catTotals` la leyenda y el gráfico dirían cosas
 * distintas — que es exactamente el defecto del ranking del build 423e: dos
 * sitios calculando el mismo dato y discrepando.
 *
 * Los porcentajes se redondean para mostrar, así que pueden sumar 99 o 101.
 * Es lo normal en cualquier gráfico circular y el diseño hace lo mismo; no se
 * fuerza el cuadre porque falsearía alguna categoría.
 */
function _pintarLeyendaVentas(labels, data, colors) {
  const ul = document.getElementById('salesLegend');
  if (!ul) return;                       // el id no existe: no se rompe nada

  const total = data.reduce((s, v) => s + (Number(v) || 0), 0) || 1;

  /* 🔴 BUILD 462 · VUELVE EL PORCENTAJE A LA LEYENDA. Deshago lo que hice en
   * el build 460, donde lo quité argumentando que ya estaba escrito sobre su
   * porción del anillo y repetirlo sobraba.
   *
   * El argumento era falso para las categorías pequeñas: `_pctSobreSegmento`
   * SALTA las porciones por debajo del 5 % (l. 1528) porque su número no
   * cabría sin pisar a la vecina. De esas, el porcentaje no se veía en
   * ninguna parte salvo pasando el ratón — y una cifra que solo existe al
   * pasar el ratón no existe en una captura, en una impresión, ni para quien
   * navega con teclado. El diseño de referencia (ref.css:189) las lista
   * todas, alineadas a la derecha.
   *
   * Los porcentajes se redondean para mostrar, así que pueden sumar 99 o
   * 101. Es lo normal en cualquier gráfico circular y no se fuerza el cuadre
   * porque eso falsearía alguna categoría. El `title` sigue dando el importe
   * exacto en pesos, que es el dato sin redondear. */
  ul.innerHTML = labels.map((etiqueta, i) => {
    const pct   = Math.round((data[i] / total) * 100);
    const color = colors[i % colors.length];
    // `textContent` no vale aquí porque se arma una cadena; las etiquetas
    // salen de `catLabel()`, que devuelve nombres del catálogo propio, no
    // texto escrito por un visitante.
    return `
      <li class="dsh-legend__row" title="${etiqueta}: RD$ ${fmt$(data[i])} · ${pct}%">
        <span class="dsh-legend__dot" style="background:${color}"></span>
        <span class="dsh-legend__name">${etiqueta}</span>
        <span class="dsh-legend__pct">${pct}%</span>
      </li>`;
  }).join('');
}

/* ═══════════════════════════════════════════════════════════════════════════
   BUILD 462 · «EL RITMO DE TUS VENTAS» · gráfica de línea, día a día
   ───────────────────────────────────────────────────────────────────────────
   Es el panel que el dueño echó en falta del diseño de referencia. Se abre
   desde la pestaña «Ventas» o desde la tarjeta «Ventas del mes».

   🔴 SUMA `o.total`, EL MISMO CAMPO QUE EL INDICADOR «Ventas del mes»
   (renderDashboardKpis, l. 1039), y con el mismo criterio: fuera los
   cancelados. Es deliberado. La tentación era sumar las líneas de producto
   —como hace el dónut— pero el total del pedido incluye envío y descuentos y
   las líneas no. Si esta gráfica sumara líneas, al sumar sus puntos NO daría
   la cifra de la tarjeta de arriba, y el dueño vería dos números distintos
   para lo mismo en la MISMA pantalla, sin saber cuál creer. Que el dónut
   difiera es correcto y está dicho: él mide «ventas EN PRODUCTOS», y así lo
   escribe en su centro.

   🔴 EL CALENDARIO SE RELLENA ENTERO, incluidos los días sin una sola venta.
   Si solo se pintaran los días con pedidos, una línea entre el día 3 y el
   día 11 parecería una semana de ventas sostenidas cuando fueron ocho días
   cerrados. El hueco tiene que verse como lo que es: un cero.

   Ventana: 30 días. Si en los últimos 30 no hay ningún pedido pero sí los
   hay más atrás (base de pruebas, tienda recién parada), la ventana se
   desplaza hasta el último pedido y el pie lo DICE. Preferible a enseñar una
   línea plana en cero que haría pensar que se perdieron las ventas.
   ═══════════════════════════════════════════════════════════════════════════ */
const _DIAS_RITMO = 30;

/** Fecha → 'aaaa-mm-dd' en hora local. No se usa `toISOString()`: ese
 *  convierte a UTC y en República Dominicana (UTC−4) manda un pedido de las
 *  21:30 al día siguiente. La gráfica quedaría corrida un día sin avisar. */
function _claveDia(ms) {
  const d = new Date(ms);
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

function _etiquetaDia(ms) {
  return new Date(ms).toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
}

function renderTrendChart() {
  const canvasEl = document.getElementById('trendChart');
  if (!canvasEl) return;
  const nota = document.getElementById('trendNote');

  /* Si el lienzo aún mide cero, esperar. Ocurre en el instante en que se
   * quita el `hidden`: el navegador todavía no ha recalculado la maqueta.
   * Sin esto, Chart.js dibujaría sobre 0×0 — sin error y sin gráfica. */
  if (canvasEl.offsetWidth === 0 || canvasEl.offsetHeight === 0) {
    requestAnimationFrame(() => setTimeout(renderTrendChart, 120));
    return;
  }

  // ── Datos ──────────────────────────────────────────────────────────────
  const validos = (orders || []).filter(o => o && o.status !== 'cancelado');

  if (!validos.length) {
    if (trendChartInstance) { trendChartInstance.destroy(); trendChartInstance = null; }
    if (nota) nota.textContent = 'Todavía no hay pedidos que dibujar.';
    return;
  }

  // Importe por día, en una sola pasada.
  const porDia = new Map();
  let ultimoMs = 0;
  validos.forEach(o => {
    const ms = _orderTime(o);          // entiende ISO y «dd/mm/aaaa HH:MM»
    if (!ms) return;                   // fecha ilegible: no se inventa una
    if (ms > ultimoMs) ultimoMs = ms;
    const k = _claveDia(ms);
    porDia.set(k, (porDia.get(k) || 0) + (Number(o.total) || 0));
  });

  if (!porDia.size) {
    if (trendChartInstance) { trendChartInstance.destroy(); trendChartInstance = null; }
    if (nota) nota.textContent = 'Los pedidos no traen una fecha legible.';
    return;
  }

  // ── Ventana de 30 días ─────────────────────────────────────────────────
  const hoy = new Date(); hoy.setHours(12, 0, 0, 0);   // mediodía: inmune al horario de verano
  let finMs = hoy.getTime();

  // ¿Hay algo en los últimos 30 días? Si no, la ventana se muda al último pedido.
  const inicioNormal = finMs - (_DIAS_RITMO - 1) * 86400000;
  const hayReciente  = ultimoMs >= inicioNormal;
  let desplazada = false;
  if (!hayReciente) {
    const u = new Date(ultimoMs); u.setHours(12, 0, 0, 0);
    finMs = u.getTime();
    desplazada = true;
  }

  const etiquetas = [];
  const importes  = [];
  for (let i = _DIAS_RITMO - 1; i >= 0; i--) {
    const ms = finMs - i * 86400000;
    etiquetas.push(_etiquetaDia(ms));
    importes.push(porDia.get(_claveDia(ms)) || 0);   // día sin ventas = 0, no hueco
  }

  if (nota) {
    nota.textContent = desplazada
      ? `Sin pedidos en los últimos 30 días · se muestran los 30 días hasta el ${_etiquetaDia(finMs)}`
      : 'Últimos 30 días · importe de pedidos no cancelados';
  }

  // ── Pintar ─────────────────────────────────────────────────────────────
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;

  /* Si ya existe, se ACTUALIZA en vez de destruir y recrear: volver a crearlo
   * relanza la animación entera cada vez que se abre la pestaña, y eso es lo
   * que en el dónut se percibía como «se recarga sola varias veces». */
  if (trendChartInstance) {
    trendChartInstance.data.labels = etiquetas;
    trendChartInstance.data.datasets[0].data = importes;
    trendChartInstance.update('none');
    return;
  }

  // Degradado del relleno. Se crea con la altura REAL del lienzo; con una
  // altura fija el degradado se cortaría a media gráfica en otra pantalla.
  const alto = canvasEl.height || 246;
  const relleno = ctx.createLinearGradient(0, 0, 0, alto);
  relleno.addColorStop(0,   'rgba(46,93,70,.26)');
  relleno.addColorStop(1,   'rgba(46,93,70,.02)');

  trendChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: etiquetas,
      datasets: [{
        label: 'Ventas',
        data: importes,
        borderColor: '#2E5D46',
        borderWidth: 2,
        backgroundColor: relleno,
        fill: true,
        tension: .35,                 // curva suave, como el diseño
        pointRadius: 3,
        pointBackgroundColor: '#fff',
        pointBorderColor: '#2E5D46',
        pointBorderWidth: 1.6,
        pointHoverRadius: 5,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },   // una sola serie: la leyenda sobra
        tooltip: {
          callbacks: {
            label: c => ` RD$ ${fmt$(c.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: '#e6e8e0' },
          ticks: {
            color: '#8a918c',
            font: { size: 10, family: 'Inter, system-ui, sans-serif' },
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 10,
          }
        },
        y: {
          beginAtZero: true,
          grid: { color: '#eff0ea' },
          border: { display: false },
          ticks: {
            color: '#8a918c',
            font: { size: 10, family: 'Inter, system-ui, sans-serif' },
            maxTicksLimit: 6,
            callback: v => 'RD$ ' + fmt$(v),
          }
        }
      }
    }
  });
}

// ─── PRODUCTOS TABLE ──────────────────────────────────────────────────────────
// ─── ORDENAMIENTO DE TABLA DE PRODUCTOS ──────────────────────────────────────
let _prodSortField = null;   // campo activo: 'name' | 'category' | 'price' | 'stock'
let _prodSortDir   = 'asc';  // 'asc' | 'desc'

function sortProductsBy(field) {
  if (_prodSortField === field) {
    // Mismo campo → invertir dirección
    _prodSortDir = _prodSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    // Campo nuevo → ascendente por defecto
    _prodSortField = field;
    _prodSortDir   = 'asc';
  }
  // Actualizar íconos en los headers
  ['name','category','price','_margen','_markup','itbis_tasa','stock'].forEach(f => {   // 477 · + ITBIS · 518 + margen · 584 + markup
    const icon = document.getElementById(`sort-icon-${f}`);
    const th   = icon?.closest('th');
    if (!icon) return;
    if (f === _prodSortField) {
      icon.textContent = _prodSortDir === 'asc' ? '↑' : '↓';
      th?.classList.add('sort-active');
    } else {
      icon.textContent = '⇅';
      th?.classList.remove('sort-active');
    }
  });
  _pages.products = 1;
  renderProductsTable();
}

// ═══════════════════════════════════════════════════════════════════════════════
//  BUILD 406 · REFRESCO DE PRODUCTOS (botón 🔄 + al volver a la pestaña)
//
//  El problema que resuelve: el script de sincronización de precios (sync/) escribe
//  DIRECTO en Supabase. El panel, en cambio, guarda los productos en memoria
//  (`adminProducts`) al entrar a la sección y no los vuelve a pedir. Resultado: si
//  dejas el panel abierto, sincronizas precios y miras la lista, sigues viendo los
//  precios VIEJOS y parece que la sincronización no funcionó. Caso real: la Azúcar
//  Refina (barcode 72912348) ya estaba a $70 en la base y el panel mostraba $75.
//
//  Se implementan las dos vías, por decisión del usuario:
//   (A) botón 🔄 manual — control total, nunca sorprende.
//   (B) automático al VOLVER a la pestaña — cubre el flujo real: sincronizas en la
//       otra pestaña y regresas.
//
//  ⚠️ REGLA DE ORO: JAMÁS refrescar si hay un modal abierto. Recargar
//  `adminProducts` mientras el usuario escribe en el formulario de un producto le
//  borraría lo que lleva escrito. Por eso `_hayModalAbierto()` se consulta SIEMPRE
//  en la vía automática. El botón manual también la respeta y avisa.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * ¿Hay algún modal REALMENTE visible ahora mismo?
 *
 * 🔴 BUILD 407 · CORRIGE EL FALSO POSITIVO DEL BUILD 406.
 *
 * PROBLEMA 1 (el que vio el usuario). El build 406 hacía:
 *     document.querySelector('.modal-backdrop:not(.hidden)')
 * y avisaba «Cierra la ventana abierta antes de actualizar» aunque NO hubiera
 * ninguna ventana abierta, dejando el botón 🔄 inservible.
 * Causa: en este panel los modales no se cierran todos igual. La mayoría usa la
 * clase `.hidden`, pero `catDeleteModalBackdrop` se abre y cierra con
 * `style.display = 'flex'/'none'` (líneas ~6560/6594) y NUNCA lleva `.hidden`,
 * así que `:not(.hidden)` lo contaba como abierto para siempre.
 *
 * PROBLEMA 2 (descubierto al probar el arreglo). El primer intento de arreglo
 * copió el `offsetParent !== null` de `js/pedidos-vigilancia.js`. NO FUNCIONA
 * AQUÍ, y está medido:
 *
 *   elemento             offsetParent   getClientRects()   display
 *   fixed VISIBLE        null  🔴       1                  flex
 *   fixed OCULTO         null           0                  none
 *   absolute VISIBLE     objeto ✅      1                  flex
 *
 * Por especificación, `offsetParent` devuelve `null` para todo elemento con
 * `position: fixed`, ESTÉ VISIBLE O NO. Y `css/admin.v33.css` línea 1042 define
 * `.modal-backdrop { position: fixed; ... }`. Es decir: con offsetParent, TODOS
 * los modales de este panel parecen cerrados siempre → la protección no
 * protegería nada y un refresco automático podría borrar lo que el usuario está
 * escribiendo en un formulario abierto.
 *
 * SOLUCIÓN. `getClientRects().length` sí distingue: cuenta las cajas que el
 * navegador realmente pinta. Da 0 si el elemento está oculto por su propio
 * `display:none`, por la clase `.hidden`, o por cualquier ancestro oculto — los
 * tres casos medidos. Funciona igual con `position: fixed`.
 *
 * (`checkVisibility()` daría lo mismo pero no existe en Safari antiguo, y este
 * panel se usa también desde iPhone.)
 *
 * ⚠️ NOTA PARA EL FUTURO: `_pvHayModalAbierto()` en `js/pedidos-vigilancia.js`
 * (línea ~192) usa `offsetParent` sobre estos mismos `.modal-backdrop`, así que
 * arrastra este mismo defecto. Se deja constancia aquí; se corregirá aparte para
 * no mezclar dos cambios en un solo build.
 */
function _hayModalAbierto() {
  const modales = document.querySelectorAll('.modal-backdrop, .cat-modal-backdrop');
  for (const m of modales) {
    if (m.getClientRects().length > 0) return true;
  }
  return false;
}

let _refrescandoProds = false;

/**
 * Recarga los productos desde Supabase y repinta la tabla.
 * @param {boolean} manual  true = lo pidió el usuario con el botón (muestra avisos).
 */
async function refrescarProductos(manual = false) {
  if (_refrescandoProds) return;

  // Nunca pisar un formulario abierto.
  if (_hayModalAbierto()) {
    if (manual) showAdminToast('Cierra la ventana abierta antes de actualizar', 'error');
    return;
  }

  _refrescandoProds = true;
  const btn = document.getElementById('btnRefreshProds');
  const ico = btn ? btn.querySelector('i') : null;
  if (ico) ico.classList.add('fa-spin');
  if (btn) btn.disabled = true;

  try {
    const lista = await DB.getProducts({ full: true });
    if (lista && lista.length) {
      // Detectar qué cambió, para poder informar de verdad y no mentir con un
      // «actualizado» genérico cuando no cambió nada.
      const antes = {};
      (adminProducts || []).forEach(p => { antes[p.id] = p; });
      let cambiados = 0, nuevos = 0;
      lista.forEach(p => {
        const v = antes[p.id];
        if (!v) { nuevos++; return; }
        if (Number(v.price) !== Number(p.price) ||
            Number(v.stock) !== Number(p.stock) ||
            (v.name || '') !== (p.name || '')) cambiados++;
      });

      adminProducts = lista;
      DBCached.invalidateProducts();
      renderProductsTable();

      if (manual) {
        const partes = [];
        if (cambiados) partes.push(`${cambiados} con cambios`);
        if (nuevos)    partes.push(`${nuevos} nuevo(s)`);
        showAdminToast(
          partes.length
            ? `Productos actualizados — ${partes.join(', ')}`
            : 'Ya estaba al día — ningún cambio',
          'success'
        );
      } else if (cambiados || nuevos) {
        // Automático: solo molestar si REALMENTE cambió algo.
        showAdminToast(`Lista actualizada — ${cambiados + nuevos} producto(s) con cambios`, 'success');
      }

      // Sello de última actualización, para que se vea de cuándo son los datos.
      const sello = document.getElementById('prodRefreshStamp');
      if (sello) {
        const h = new Date();
        sello.textContent = 'Datos de ' +
          String(h.getHours()).padStart(2, '0') + ':' +
          String(h.getMinutes()).padStart(2, '0');
      }
    } else if (manual) {
      showAdminToast('No se pudo leer la lista de productos', 'error');
    }
  } catch (e) {
    console.error('refrescarProductos:', e);
    if (manual) showAdminToast('Error al actualizar: ' + (e?.message || e), 'error');
  } finally {
    _refrescandoProds = false;
    if (ico) ico.classList.remove('fa-spin');
    if (btn) btn.disabled = false;
  }
}

// ── (B) Refresco al VOLVER a la pestaña ──────────────────────────────────────
//
// Solo actúa si: la pestaña se vuelve visible + estás en la sección Productos +
// no hay modal abierto + han pasado al menos 10 s desde el último refresco (para
// no recargar 1.900 productos por cada alt-tab).
let _ultimoRefrescoProds = 0;

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;

  const sec = document.getElementById('sec-products');
  const enProductos = sec && sec.classList.contains('active');
  if (!enProductos) return;
  if (_hayModalAbierto()) return;

  const ahora = Date.now();
  if (ahora - _ultimoRefrescoProds < 10000) return;
  _ultimoRefrescoProds = ahora;

  refrescarProductos(false);
});

/* 491 · «Solo venta en caja» (seguridad/80). La casilla, la ficha y el
 * guardado viven en js/solo-caja.js; aquí solo la etiqueta de la tabla y el
 * filtro, porque los usan renderProductsTable y _goPage (mismo criterio). */
function _esSoloCajaAdm(p) {
  return !!p && (p.solo_caja === true || p.solo_caja === 'true' || p.solo_caja === 1);
}
function _pasaFiltroVenta(p) {
  const v = document.getElementById('prodVentaFilter')?.value || '';
  if (v === 'caja')   return _esSoloCajaAdm(p);
  if (v === 'tienda') return !_esSoloCajaAdm(p);
  return true;
}

/* 518 · MARGEN (seguridad/97). (precio − costo) / precio, en %.
 * El costo es `CostoUltimo` del programa viejo, que ya trae su ITBIS, igual
 * que el precio de venta: se comparan los dos tal cual, sin quitar impuestos.
 * Sin costo (o sin precio) no hay margen: null, y se pinta «—». */
function _margenDe(p) {
  const precio = Number(p && p.price);
  const costo  = (p && p.costo !== null && p.costo !== undefined && p.costo !== '') ? Number(p.costo) : NaN;
  if (!isFinite(precio) || precio <= 0 || !isFinite(costo)) return null;
  return (precio - costo) / precio * 100;
}
// Color del margen: rojo si se vende con pérdida, ámbar si es bajo (< 10 %).
function _colorMargen(m) {
  return m === null ? '#9ca3af' : m < 0 ? '#c62828' : m < 10 ? '#b45309' : '#1a7c3e';
}
/* Líneas bajo el % del margen («costo RD$ …» y, si hay pérdida, el aviso).
 * 585 · sin partir en dos renglones (nowrap) y compartidas con la celda del
 * markup, que las lleva INVISIBLES: las dos celdas miden lo mismo y los dos
 * porcentajes quedan a la misma altura (la tabla centra en vertical). */
function _lineasMargen(p) {
  const ganancia = Number(p.price) - Number(p.costo);
  return `<br><small style="color:#888;white-space:nowrap" title="Costo">costo RD$ ${fmt$(p.costo)}</small>` +
         (ganancia < 0 ? '<br><small style="color:#c62828;white-space:nowrap">vende con pérdida</small>' : '');
}
function _celdaMargen(p) {
  const m = _margenDe(p);
  if (m === null) return '<span style="color:#ccc;font-size:.78rem" title="Sin costo">—</span>';
  return `<span style="font-weight:700;color:${_colorMargen(m)}">${m.toFixed(1)} %</span>` + _lineasMargen(p);
}
/* 584 · Columna MARKUP de la tabla: solo el porcentaje, mismo color que el margen.
 * 585 · alineado con el margen (mismas líneas debajo, pero invisibles). */
function _celdaMarkup(p) {
  const k = _markupDe(p);
  if (k === null) return '<span style="color:#ccc;font-size:.78rem" title="Sin costo">—</span>';
  return `<span style="font-weight:700;color:${_colorMargen(_margenDe(p))}" title="Markup ${k.toFixed(2)} % sobre el costo">${k.toFixed(1)} %</span>` +
         `<span style="visibility:hidden" aria-hidden="true">${_lineasMargen(p)}</span>`;
}
// Margen en vivo en el formulario del producto (precio y costo del propio formulario).
function _pintarMargen() {
  const el = document.getElementById('pMargen');
  if (!el) return;
  const precio = parseFloat(document.getElementById('pPrice')?.value);
  const cRaw   = (document.getElementById('pCosto')?.value || '').trim();
  const m = _margenDe({ price: precio, costo: cRaw === '' ? null : parseFloat(cRaw) });
  // 581 · Markup = (precio − costo) ÷ costo (sobre el costo). Mismo color que el margen.
  const mk = document.getElementById('pMarkup');
  const k = _markupDe({ price: precio, costo: cRaw === '' ? null : parseFloat(cRaw) });
  if (mk) {
    if (k === null) { mk.textContent = '—'; mk.style.color = '#6b7280'; mk.style.fontWeight = ''; mk.title = ''; }
    else {
      mk.textContent = `${k.toFixed(1)} %`;
      mk.style.color = _colorMargen(m);
      mk.style.fontWeight = '700';
      mk.title = `Markup ${k.toFixed(2)} % sobre el costo`;
    }
  }
  if (m === null) { el.textContent = '—'; el.style.color = '#6b7280'; el.style.fontWeight = ''; el.title = ''; return; }
  // 582 · solo el porcentaje, como el markup (pedido del dueño: sin «gana RD$ …»)
  el.textContent = `${m.toFixed(1)} %`;
  el.title = `Margen ${m.toFixed(2)} % sobre el precio`;
  el.style.color = _colorMargen(m);
  el.style.fontWeight = '700';
}
/* 581 · MARKUP (sobre el costo). Sin costo, costo 0 o sin precio → null («—»). */
function _markupDe(p) {
  const precio = Number(p && p.price);
  const costo  = (p && p.costo !== null && p.costo !== undefined && p.costo !== '') ? Number(p.costo) : NaN;
  if (!isFinite(precio) || precio <= 0 || !isFinite(costo) || costo <= 0) return null;
  return (precio - costo) / costo * 100;
}

/* 521 · AL POR MAYOR (seguridad/98) y, como referencia para la multiplicación
 * del dueño, el costo unitario del programa viejo.
 * 586 · Precio 1 y Precio 2, cada uno con su MARKUP debajo (sobre el mismo
 * costo al por mayor). Sin margen en este cuadro (pedido del dueño 30-nov).
 * Mismos colores que el margen: verde / ámbar (< 10 % de margen) / rojo. */
function _pintarMarkupMayor(idEl, precio, costo) {
  const mk = document.getElementById(idEl);
  if (!mk) return;
  const k = _markupDe({ price: precio, costo });
  if (k === null) { mk.textContent = '—'; mk.style.color = '#6b7280'; mk.title = ''; return; }
  mk.textContent = `${k.toFixed(1)} %`;
  mk.title = `Markup ${k.toFixed(2)} % sobre el costo`;
  mk.style.color = _colorMargen(_margenDe({ price: precio, costo }));
}
/* 599 · (seguridad/126) Cuántas unidades trae la «Unidad al por mayor».
 * MISMA regla que public._mayor_unidades de la base:
 *   Caja/Fardo/Paquete/Paca/Bulto + N + «\» o «/» → N  («Caja 24\1», «Caja18\1», «Fardo 20/2» → 20)
 *   «Docena» → 12 · con tabs/Lbs/Libs/libra → null · lo demás → null (a mano). */
function _mayorUnidades(unidad) {
  const t = String(unidad || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!t) return null;
  if (/(tabs|lbs|libs|libra)/.test(t)) return null;
  if (/^docenas?$/.test(t)) return 12;
  const m = t.match(/^(?:cajas?|fardos?|paquetes?|pacas?|bultos?) ?([0-9]{1,5}) ?[\\/]/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 2 ? n : null;
}
function _pintarMayor() {
  if (!document.getElementById('pMayorBox')) return;
  const elC = document.getElementById('pMayorCosto');
  const ref = document.getElementById('pMayorRef');
  const cu  = (document.getElementById('pCosto')?.value || '').trim();
  const cuN = cu === '' ? NaN : parseFloat(cu);
  // 599 · Con número claro en la unidad y costo unitario: costo al por mayor = unitario × N
  const n = _mayorUnidades(document.getElementById('pMayorUnidad')?.value);
  const auto = !!(elC && n && isFinite(cuN) && cuN >= 0);
  if (elC) {
    if (auto) {
      elC.value = (Math.round(cuN * n * 100) / 100).toFixed(2);
      elC.readOnly = true;
      elC.style.background = '#f7f8f7';
      elC.title = 'Se calcula solo: costo unitario × unidades de la caja/fardo';
    } else if (elC.readOnly) {
      elC.readOnly = false; elC.style.background = ''; elC.title = '';
    }
  }
  const cRaw  = (elC?.value || '').trim();
  const costo = cRaw === '' ? null : parseFloat(cRaw);
  _pintarMarkupMayor('pMayorMarkup',  parseFloat(document.getElementById('pMayorPrecio')?.value),  costo);
  _pintarMarkupMayor('pMayorMarkup2', parseFloat(document.getElementById('pMayorPrecio2')?.value), costo);
  if (ref) {
    const uni = (document.getElementById('pUnit')?.value || '').trim() || 'unidad';
    if (auto) {
      ref.textContent = `${fmt$(cuN)} × ${n} = ${fmt$(Math.round(cuN * n * 100) / 100)} (se calcula solo)`;
    } else if (cu === '') {
      ref.textContent = 'Sin costo unitario cargado';
    } else {
      ref.textContent = `Costo unitario: RD$ ${fmt$(cuN)} por ${uni}` + (n ? '' : ' · a mano (la unidad no dice cuántas trae)');
    }
  }
}

/* Lee el bloque «Al por mayor». Devuelve null si el bloque no existe (admin.html
 * viejo: no se toca nada), { error } si un dato no vale, o los datos a guardar. */
function _leerBloqueMayor() {
  if (!document.getElementById('pMayorBox')) return null;
  const activo = !!document.getElementById('pMayorActivo')?.checked;
  const unidad = (document.getElementById('pMayorUnidad')?.value || '').trim();
  const pRaw   = (document.getElementById('pMayorPrecio')?.value || '').trim();
  const cRaw   = (document.getElementById('pMayorCosto')?.value || '').trim();
  // 586 · Precio 2 (solo panel). Si el campo no existe (admin.html viejo), no se manda.
  const el2    = document.getElementById('pMayorPrecio2');
  const p2Raw  = el2 ? (el2.value || '').trim() : '';
  const precio = pRaw === '' ? null : parseFloat(pRaw);
  const costo  = cRaw === '' ? null : parseFloat(cRaw);
  const precio2 = p2Raw === '' ? null : parseFloat(p2Raw);
  if (precio !== null && (!isFinite(precio) || precio < 0)) return { error: 'El Precio 1 al por mayor debe ser un número igual o mayor que 0.', campo: 'pMayorPrecio' };
  if (precio2 !== null && (!isFinite(precio2) || precio2 < 0)) return { error: 'El Precio 2 al por mayor debe ser un número igual o mayor que 0.', campo: 'pMayorPrecio2' };
  if (costo  !== null && (!isFinite(costo)  || costo  < 0)) return { error: 'El costo al por mayor debe ser un número igual o mayor que 0.',  campo: 'pMayorCosto' };
  if (activo && !unidad)                     return { error: 'Para vender al por mayor indique la unidad (Caja, Fardo, Saco…).', campo: 'pMayorUnidad' };
  if (activo && !(precio > 0))               return { error: 'Para vender al por mayor ponga un Precio 1 mayor que 0 (es el de la tienda al por mayor).', campo: 'pMayorPrecio' };
  const r2 = n => n === null ? null : Math.round(n * 100) / 100;
  const datos = { activo, unidad, precio: precio === null ? '' : r2(precio), costo: costo === null ? '' : r2(costo) };
  if (el2) datos.precio2 = precio2 === null ? '' : r2(precio2);
  return { datos,
           mayor: (!activo && !unidad && precio === null && costo === null && precio2 === null) ? null
                  : { activo, unidad, precio: r2(precio), costo: r2(costo), precio2: r2(precio2) } };
}

function _cargarBloqueMayor(m, desc) {
  if (!document.getElementById('pMayorBox')) return;
  const d = document.getElementById('pMayorDesc');   // 536 · descripción al por mayor
  if (d) { d.value = desc || ''; d.style.borderColor = ''; }
  document.getElementById('pMayorActivo').checked = !!(m && m.activo);
  document.getElementById('pMayorUnidad').value   = (m && m.unidad) || '';
  document.getElementById('pMayorPrecio').value   = (m && m.precio !== null && m.precio !== undefined) ? m.precio : '';
  document.getElementById('pMayorCosto').value    = (m && m.costo  !== null && m.costo  !== undefined) ? m.costo  : '';
  const p2 = document.getElementById('pMayorPrecio2');   // 586
  if (p2) p2.value = (m && m.precio2 !== null && m.precio2 !== undefined) ? m.precio2 : '';
  _pintarMayor();
}

/* ¿Cambió algo del bloque respecto a lo guardado? Evita una llamada inútil. */
function _mayorCambio(antes, ahora) {
  const a = antes || { activo: false, unidad: '', precio: null, costo: null, precio2: null };
  const b = ahora || { activo: false, unidad: '', precio: null, costo: null, precio2: null };
  return !!a.activo !== !!b.activo || (a.unidad || '') !== (b.unidad || '')
      || (a.precio ?? null) !== (b.precio ?? null) || (a.costo ?? null) !== (b.costo ?? null)
      || (a.precio2 ?? null) !== (b.precio2 ?? null);   // 586
}

/* 477 · Columna ITBIS de la tabla de Productos (pedido del dueño, 26-sep).
 * Mismos colores que la ficha de detalle (css/panel-2026.css · .itl-pill). */
function _celdaItbis(t) {
  if (t === null || t === undefined || t === '' || !isFinite(Number(t))) {
    return '<span class="itl-pill itl-pill--sin" title="La caja no factura este producto hasta que tenga tasa">Sin asignar</span>';
  }
  const n = Number(t);
  return '<span class="itl-pill itl-pill--' + (n === 18 ? '18' : n === 16 ? '16' : '0') + '">' +
         n + ' %' + (n === 0 ? ' exento' : '') + '</span>';
}

/* 544 · Texto de cada badge. Un solo sitio para la tabla y la ficha. */
function _badgeTexto(b) {
  return b === 'offer' ? 'Oferta'
       : b === 'new' ? 'Nuevo'
       : b === 'unavailable' ? 'No disponible'
       : 'Favorito';
}

/* 547 · Pedido del dueño: en la lista de Productos, la foto lleva en la
 * esquina superior derecha el icono «Mayor» (cajas apiladas) si el producto
 * tiene marcada la casilla de vender al por mayor (`p.mayor.activo`). Así se
 * ve de un vistazo cuáles ya están en la tienda del Mayor y cuáles no.
 * Al marcar la casilla el panel ya exige unidad y precio > 0, así que
 * «activo» equivale a «aparece en /mayor». */
function _fotoConMayor(p) {
  const enMayor = !!(p.mayor && p.mayor.activo);
  return `<span class="td-img-wrap">` +
    `<img src="${p.image}" alt="${p.name}" class="td-img" onerror="this.src='images/logo-casamota.png'" />` +
    (enMayor
      ? `<span class="td-mayor" title="Se vende en la tienda al por mayor${p.mayor.unidad ? ' · ' + p.mayor.unidad : ''}${Number(p.mayor.precio) > 0 ? ' · RD$ ' + fmt$(p.mayor.precio) : ''}"><i class="fas fa-boxes-stacked"></i></span>`
      : '') +
    `</span>`;
}

function renderProductsTable() {
  const q       = document.getElementById('prodSearch')?.value || '';
  const cat     = document.getElementById('prodCatFilter')?.value || '';
  const badge   = document.getElementById('prodBadgeFilter')?.value || '';

  const filtered = adminProducts
    .filter(p => {
      if (!p || !p.name) return false;
      // BUILD 399: búsqueda por palabras sueltas en cualquier orden.
      const matchQ = _admBuscar(q, p.name, p.description, p.barcode, p.barcode_alt, p.unit, p.category, p.refs_txt);
      const matchC = !cat   || p.category === cat;
      const matchB = !badge || p.badge    === badge;
      return matchQ && matchC && matchB && _pasaFiltroVenta(p);   // 491
    })
    // Ordenamiento por columna clicada, o por defecto más reciente primero
    .sort((a, b) => {
      if (_prodSortField) {
        let va = a[_prodSortField], vb = b[_prodSortField];
        // 518 · margen calculado; los que no tienen costo van al final
        if (_prodSortField === '_margen' || _prodSortField === '_markup') {   // 584 · markup igual
          const f = _prodSortField === '_margen' ? _margenDe : _markupDe;
          va = f(a); vb = f(b);
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
        }
        // Normalizar para comparación
        if (typeof va === 'string') va = va.toLowerCase();
        if (typeof vb === 'string') vb = vb.toLowerCase();
        // 477 · ITBIS: «sin asignar» va antes que el 0 % (si no, se mezclarían)
        if (_prodSortField === 'itbis_tasa') { va = va ?? -1; vb = vb ?? -1; }
        va = va ?? '';
        vb = vb ?? '';
        if (va < vb) return _prodSortDir === 'asc' ? -1 :  1;
        if (va > vb) return _prodSortDir === 'asc' ?  1 : -1;
        return 0;
      }
      // Sin orden activo → más reciente primero
      return (Number(b.created_at) || 0) - (Number(a.created_at) || 0);
    });

  // BUILD 399: al buscar y sin columna de orden elegida, lo más parecido
  // primero. Si el usuario clicó una columna, se respeta SU orden.
  if (q.trim() && !_prodSortField) _admOrdenarRelevancia(filtered, q, 'name');

  const total = filtered.length;
  const pg    = _pages.products;
  const start = (pg - 1) * PAGE_SIZE;
  const list  = filtered.slice(start, start + PAGE_SIZE);
  const from  = total === 0 ? 0 : start + 1;
  const to    = Math.min(start + PAGE_SIZE, total);

  document.getElementById('prodCount').textContent =
    total === 0 ? 'Sin resultados' : `${from}–${to} de ${total} producto${total !== 1 ? 's' : ''}`;

  const canEdit   = !currentSession || getRole(currentSession.role).canCreateProducts;
  const canDelete = !currentSession || getRole(currentSession.role).canDeleteProducts;
  const tbody     = document.getElementById('productsTbody');

  // ── Limpiar y renderizar solo la página actual ──────────────────────────
  tbody.innerHTML = '';

  // BUILD 399: aviso visible en lugar de una tabla en blanco.
  if (total === 0) {
    _admSinResultados('productsTbody', !!q.trim(), 'No se encontraron productos');
    _renderPaginator('prodPaginator', 1, 0, 'products', 'productsTable');
    return;
  }

  // 2) Insertar cada fila de la página
  list.forEach(p => {
    const discount   = p.originalPrice ? Math.round((1 - p.price / p.originalPrice) * 100) : null;
    const stockClass = p.stock === 0 ? 'stock-zero' : p.stock < 20 ? 'stock-low' : 'stock-ok';
    const badgeHTML  = p.badge
      ? `<span class="badge-pill badge-${p.badge}">${_badgeTexto(p.badge)}</span>`
      : `<span class="badge-pill badge-none">—</span>`;

    const tr = document.createElement('tr');
    tr.dataset.pid = p.id;
    tr.innerHTML = `
      <td>${_fotoConMayor(p)}</td>
      <td>${p.name}${_esSoloCajaAdm(p) ? ' <span class="sc-pill" title="Se factura en la caja; no se muestra en la tienda ni en la app">Solo caja</span>' : ''}</td>
      <td><span class="td-cat">${catLabel(p.category)}</span></td>
      <td><strong>RD$ ${fmt$(p.price)}</strong>${p.originalPrice ? `<br><small style="text-decoration:line-through;color:#aaa">RD$ ${fmt$(p.originalPrice)}</small>` : ''}</td>
      <td>${_celdaMargen(p)}</td>
      <td>${_celdaMarkup(p)}</td>
      <td>${_celdaItbis(p.itbis_tasa)}</td>
      <td><span class="${stockClass}">${p.stock}</span></td>
      <td>${p.unit ? `<span class="td-unit-pill">${p.unit}</span>` : `<span style="color:#ddd;font-size:.78rem">—</span>`}</td>
      <td>${badgeHTML}</td>
      <td><span class="vp-stars">${renderStars(p.rating)}</span></td>
      <td>${p.barcode ? `<span style="font-family:monospace;font-size:.8rem;background:#f4f4f4;padding:2px 6px;border-radius:4px;letter-spacing:.04em"><i class="fas fa-barcode" style="color:#666;margin-right:3px"></i>${p.barcode}</span>` : `<span style="color:#ddd;font-size:.78rem">—</span>`}</td>
      <td>
        <div class="action-btns">
          <button class="action-btn action-btn-view" onclick="viewProduct('${p.id}')" title="Ver artículo"><i class="fas fa-eye"></i></button>
          ${canEdit   ? `<button class="action-btn action-btn-edit" onclick="openProductModal('${p.id}')" title="Editar"><i class="fas fa-pen"></i></button>` : ''}
          ${canDelete ? `<button class="action-btn action-btn-del"  onclick="deleteProduct('${p.id}')"  title="Eliminar"><i class="fas fa-trash"></i></button>` : ''}
          ${!canEdit && !canDelete ? '<span style="color:#bbb;font-size:.78rem">Sin permiso</span>' : ''}
        </div>
      </td>`;
    tbody.appendChild(tr);
  });

  _renderPaginator('prodPaginator', pg, total, 'products', 'productsTable');
}

// ─── MODAL PRODUCTO ───────────────────────────────────────────────────────────
function openProductModal(id = null) {
  editingProductId = id;
  const modal = document.getElementById('prodModalBackdrop');
  document.getElementById('prodModalTitle').textContent = id ? 'Editar Producto' : 'Nuevo Producto';

  if (id) {
    const p = adminProducts.find(x => String(x.id) === String(id));
    if (!p) return;
    document.getElementById('pName').value          = p.name;
    document.getElementById('pPrice').value         = p.price;
    document.getElementById('pOriginalPrice').value = p.originalPrice || '';
    // 518 · costo (seguridad/97). Si el campo no está (admin.html viejo), se salta.
    const _costoEl = document.getElementById('pCosto');
    if (_costoEl) _costoEl.value = (p.costo === null || p.costo === undefined) ? '' : p.costo;
    _pintarMargen();
    document.getElementById('pUnit').value          = p.unit;
    _cargarBloqueMayor(p.mayor, p.mayorDesc);   // 521 · 536 · al por mayor (después de unidad y costo: los usa de referencia)
    // BUILD 412: `?? 0` para que un producto con stock nulo en la base no
    // escriba el texto "undefined" en un <input type="number">, que el
    // navegador descarta dejando el campo en blanco sin avisar.
    document.getElementById('pStock').value         = p.stock ?? 0;
    document.getElementById('pBadge').value         = p.badge || '';
    document.getElementById('pRating').value        = p.rating;
    document.getElementById('pDescription').value   = p.description;
    /* 🔴 `|| ''` OBLIGATORIO desde el build 458. Un producto sin foto guarda
     * ahora `null`, y asignar `null` a un `<input>` escribe literalmente la
     * palabra «null» en el campo. Al guardar, esa palabra se convertiría en
     * la URL de la imagen: un dato corrupto que además NO daría ningún error
     * —el campo tendría texto, así que el `|| null` de saveProduct ni se
     * activaría—. Es el único punto del panel que el cambio a `null` rompía;
     * lo encontré revisando los consumidores de `image` antes de tocar nada,
     * no después. */
    document.getElementById('pImage').value         = p.image || '';
    document.getElementById('pBarcode').value       = p.barcode || '';
    _checkBarcodeUnique(p.barcode || '', p.id);
    /* 494 · Si el campo no está (admin.html viejo con este JS nuevo), se
     * salta: un fichero desparejado nunca debe impedir editar productos. */
    const _altEl = document.getElementById('pBarcodeAlt');
    if (_altEl) { _altEl.value = p.barcode_alt || ''; _checkBarcodeAlt(p.barcode_alt || ''); }

    /* BUILD 452 · Casilla «Contiene alcohol».
     * El valor puede llegar como true o 'true' según el camino (REST devuelve
     * boolean, la caché de localStorage lo serializa a texto). Se normaliza
     * igual que en la tienda (js/app.js → esAlcohol). */
    const _alcEl = document.getElementById('pEsAlcohol');
    if (_alcEl) {
      _alcEl.checked = (p.es_alcohol === true || p.es_alcohol === 'true' ||
                        p.es_alcohol === 1);
    }
    _syncAvisoAlcohol();

    /* ─── BUILD 382 · Categoría al abrir para editar ──────────────────────────
     * Antes se hacía `pCategory.value = p.category` a secas. Si la categoría del
     * producto ya no existe entre las <option>, el navegador NO da error: deja
     * el <select> en la primera opción («— Selecciona una categoría —») EN
     * SILENCIO. El formulario aparentaba estar bien y, al guardar, el producto
     * se llevaba otra categoría distinta sin que nadie lo hubiera decidido.
     * Peor aún: se perdía el rastro de cuál era la categoría original.
     *
     * Ahora, si el slug guardado no está en la lista, se añade una <option>
     * temporal marcada para que se VEA el problema y haya que resolverlo a mano.
     */
    const _catSel = document.getElementById('pCategory');
    const _catVal = String(p.category || '');
    _catSel.value = _catVal;

    // .value queda vacío cuando el slug no existe entre las opciones.
    if (_catVal && _catSel.value !== _catVal) {
      const opt = document.createElement('option');
      opt.value       = _catVal;
      opt.textContent = `⚠️ ${_catVal} — categoría eliminada, elige otra`;
      opt.dataset.huerfana = '1';
      _catSel.prepend(opt);
      _catSel.value = _catVal;
      showAdminToast(
        `⚠️ Este producto usa la categoría "${_catVal}", que ya no existe. `
        + 'Por eso no aparece en la tienda. Elige una categoría válida antes de guardar.',
        'error'
      );
    }

    // Mostrar preview de la imagen existente
    resetImgUpload();
    if (p.image) setImgPreview(p.image, '✅ Imagen actual del producto');
    // Cargar imágenes adicionales
    _loadExtraImages(Array.isArray(p.images) ? p.images : []);
  } else {
    ['pName','pPrice','pOriginalPrice','pCosto','pUnit','pStock','pRating','pDescription','pImage','pBarcode','pBarcodeAlt']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    _pintarMargen();   // 518
    _cargarBloqueMayor(null);   // 521
    _checkBarcodeAlt('');   // 494 · limpia el aviso y el borde del alternativo
    /* BUILD 452 · La casilla es un checkbox, no un input de texto: no se limpia
     * con `.value = ''` (eso la dejaría marcada con el estado del producto
     * anterior). Hay que poner `.checked = false` explícitamente. */
    const _alcNuevo = document.getElementById('pEsAlcohol');
    if (_alcNuevo) _alcNuevo.checked = false;
    _syncAvisoAlcohol();
    // BUILD 382: retirar la <option> huérfana que pudiera haber dejado una
    // edición anterior, para que no se ofrezca al crear un producto nuevo.
    document.getElementById('pCategory')
      .querySelectorAll('option[data-huerfana]').forEach(o => o.remove());
    document.getElementById('pCategory').value = '';
    document.getElementById('pBadge').value    = '';
    _loadExtraImages([]);
    const bcStatus = document.getElementById('pBarcodeStatus');
    if (bcStatus) bcStatus.textContent = '';
    resetImgUpload();
  }
  modal.classList.remove('hidden');
  // Siempre mostrar el scroll desde arriba al abrir el modal
  const modalBody = document.querySelector('#prodModal .modal-body');
  if (modalBody) {
    modalBody.scrollTop = 0;
    requestAnimationFrame(() => { modalBody.scrollTop = 0; });
  }
}

function closeProductModal() {
  // Si hay un guardado en curso, NO cerrar el modal — esperar a que termine
  // Esto evita que el usuario cancele mientras el POST ya fue enviado al servidor
  if (_savingProduct) {
    showAdminToast('⏳ Guardando producto, espera un momento…', 'info');
    return;
  }
  document.getElementById('prodModalBackdrop').classList.add('hidden');
  editingProductId = null;
  // Resetear flag de guardado y restaurar botón
  _savingProduct = false;
  const saveBtn = document.querySelector('[onclick="saveProduct()"]');
  if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = '<i class="fas fa-save"></i> Guardar producto'; }
  // Limpiar preview de imagen
  resetImgUpload();
}

// ─── VISTA PREVIA DEL ARTÍCULO ────────────────────────────────────────────────

function viewProduct(id) {
  const p = adminProducts.find(x => String(x.id) === String(id));
  if (!p) return;

  const modal = document.getElementById('viewProductBackdrop');
  if (!modal) return;

  // ── Construir lista de todas las imágenes ──────────────────────────────────
  const allImgs = [p.image, ...(Array.isArray(p.images) ? p.images : [])]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i);   // deduplicar

  // ── Carrusel en vp-img-wrap ────────────────────────────────────────────────
  const wrap = document.getElementById('vpImgWrap');
  if (wrap) {
    // Badge (siempre fuera del carrusel para que no se mueva)
    const badgeEl = document.getElementById('vpBadge');

    if (allImgs.length <= 1) {
      // ── Una sola imagen: simple, sin controles ──
      wrap.innerHTML = `
        <img id="vpImage" src="${allImgs[0] || 'images/logo-casamota.png'}"
             alt="${p.name}"
             style="width:100%;height:100%;object-fit:contain;padding:16px;display:block;cursor:zoom-in"
             onclick="_vpLightboxFromCarousel()"
             onerror="this.src='images/logo-casamota.png'" />`;
    } else {
      // ── Múltiples imágenes: carrusel físico ────
      const slides = allImgs.map((url, i) => `
        <div class="vp-car-slide" data-idx="${i}" onclick="if(!_vpDragged)_vpLightboxFromCarousel()">
          <img src="${url}" alt="${p.name} ${i+1}"
               onerror="this.src='images/logo-casamota.png'" />
        </div>`).join('');

      const dots = allImgs.map((_, i) =>
        `<button class="vp-car-dot${i===0?' vp-car-dot--active':''}" data-idx="${i}" onclick="_vpCarGo(${i})" aria-label="Imagen ${i+1}"></button>`
      ).join('');

      // Todos los controles van DENTRO del viewport — igual que en la tienda
      wrap.innerHTML = `
        <div class="vp-car-viewport" id="vpCarViewport">
          <div class="vp-car-strip" id="vpCarStrip">${slides}</div>
          <button class="vp-car-arrow vp-car-arrow--prev" onclick="_vpCarGo(_vpCarIdx-1)" aria-label="Anterior">
            <i class="fas fa-chevron-left"></i>
          </button>
          <button class="vp-car-arrow vp-car-arrow--next" onclick="_vpCarGo(_vpCarIdx+1)" aria-label="Siguiente">
            <i class="fas fa-chevron-right"></i>
          </button>
          <div class="vp-car-dots" id="vpCarDots">${dots}</div>
          <div class="vp-car-counter" id="vpCarCounter">1 / ${allImgs.length}</div>
        </div>`;

      // Inicializar estado y touch del carrusel VP
      _vpCarIdx   = 0;
      _vpCarTotal = allImgs.length;
      requestAnimationFrame(() => _vpCarInit());
    }

    // Re-insertar badge (se borró con innerHTML)
    if (badgeEl) {
      wrap.appendChild(badgeEl);
      if (p.badge) {
        const badgeLabel = _badgeTexto(p.badge);
        // Colores por tipo de badge (inline para evitar conflictos con caché CSS)
        const badgeColors = {
          offer:       { bg: '#ffebee', color: '#c62828' },
          new:         { bg: '#e8f5e9', color: '#2e7d32' },
          best:        { bg: '#fff3e0', color: '#e65100' },
          unavailable: { bg: '#c62828', color: '#ffffff' }   // 544
        };
        const bc = badgeColors[p.badge] || { bg: '#f5f5f5', color: '#333' };
        badgeEl.textContent        = badgeLabel;
        badgeEl.className          = 'vp-badge';
        badgeEl.style.display      = '';
        badgeEl.style.background   = bc.bg;
        badgeEl.style.color        = bc.color;
      } else {
        badgeEl.style.display      = 'none';
        badgeEl.style.background   = '';
        badgeEl.style.color        = '';
      }
    }
  }

  // ── Datos del producto ─────────────────────────────────────────────────────
  document.getElementById('vpName').textContent     = p.name || '—';
  document.getElementById('vpCategory').textContent = catLabel(p.category) || p.category || '—';

  const priceEl = document.getElementById('vpPrice');
  const origEl  = document.getElementById('vpOriginalPrice');
  if (priceEl) priceEl.textContent = p.price ? `RD$ ${fmt$(p.price)}` : '—';
  if (origEl) {
    if (p.originalPrice && Number(p.originalPrice) > Number(p.price)) {
      origEl.textContent   = `RD$ ${fmt$(p.originalPrice)}`;
      origEl.style.display = '';
    } else {
      origEl.style.display = 'none';
    }
  }

  const discountEl = document.getElementById('vpDiscount');
  if (discountEl) {
    if (p.originalPrice && Number(p.originalPrice) > Number(p.price)) {
      const pct = Math.round((1 - p.price / p.originalPrice) * 100);
      discountEl.textContent   = `-${pct}%`;
      discountEl.style.display = '';
    } else {
      discountEl.style.display = 'none';
    }
  }

  const stockEl = document.getElementById('vpStock');
  if (stockEl) {
    const s = Number(p.stock);
    stockEl.textContent = s > 0 ? `${s} en stock` : 'Sin stock';
    stockEl.className   = 'vp-stock-badge ' + (s > 10 ? 'stock-ok' : s > 0 ? 'stock-low' : 'stock-out');
  }

  const unitEl = document.getElementById('vpUnit');
  if (unitEl) unitEl.textContent = p.unit ? `Unidad: ${p.unit}` : '';

  /* 586 · Al por mayor en «Ver artículo»: Precio 1 (el de /mayor) y Precio 2
   * (sugerido, solo panel), cada uno con su markup sobre el costo al por mayor.
   * Sin datos al por mayor (ni Precio 1 ni Precio 2) → el bloque no sale. */
  const vpMay = document.getElementById('vpMayor');
  if (vpMay) {
    const m  = p.mayor || null;
    const p1 = m && Number(m.precio)  > 0 ? Number(m.precio)  : null;
    const p2 = m && Number(m.precio2) > 0 ? Number(m.precio2) : null;
    if (!p1 && !p2) { vpMay.hidden = true; vpMay.innerHTML = ''; }
    else {
      const c = m && m.costo !== null && m.costo !== undefined && m.costo !== '' ? Number(m.costo) : null;
      const caja = (etq, precio, nota) => {
        if (!precio) return `<div class="vp-mayor__precio"><small>${etq}</small><b style="color:#bbb">—</b></div>`;
        const k = _markupDe({ price: precio, costo: c });
        const color = _colorMargen(_margenDe({ price: precio, costo: c }));
        return `<div class="vp-mayor__precio" title="${nota}"><small>${etq}</small><b>RD$ ${fmt$(precio)}</b>` +
               `<em style="color:${k === null ? '#9ca3af' : color}">Markup ${k === null ? '—' : k.toFixed(1) + ' %'}</em></div>`;
      };
      vpMay.innerHTML =
        `<div class="vp-mayor__tit"><i class="fas fa-boxes-stacked"></i> Al por mayor${m.unidad ? ' · ' + _escAdm(m.unidad) : ''}` +
        `${c !== null ? ` <small>· costo RD$ ${fmt$(c)}</small>` : ''}${m.activo ? '' : ' <small>· no está en la tienda al por mayor</small>'}</div>` +
        `<div class="vp-mayor__fila">${caja('Precio 1', p1, 'El de la tienda al por mayor')}${caja('Precio 2 · solo panel', p2, 'Precio sugerido más bajo')}</div>`;
      vpMay.hidden = false;
    }
  }

  const ratingEl = document.getElementById('vpRating');
  if (ratingEl) ratingEl.innerHTML = `<span class="vp-stars">${renderStars(Number(p.rating)||0)}</span>`;

  const descEl = document.getElementById('vpDescription');
  if (descEl) descEl.textContent = p.description || 'Sin descripción.';

  const bcEl = document.getElementById('vpBarcode');
  if (bcEl) {
    bcEl.textContent   = p.barcode ? `${p.barcode}` : 'Sin código asignado';
    bcEl.style.opacity = p.barcode ? '1' : '0.45';
  }
  // 494 · código alternativo, a continuación del principal
  const bcAltEl = document.getElementById('vpBarcodeAlt');
  if (bcAltEl) {
    bcAltEl.textContent = p.barcode_alt ? ` · Alt: ${p.barcode_alt}` : '';
    bcAltEl.hidden      = !p.barcode_alt;
  }

  /* BUILD 452b · Aviso 18+ en la vista de detalle.
   *
   * Faltaba: la casilla se añadió al formulario de EDICIÓN, pero la vista de
   * detalle es otro modal distinto y se quedó sin el aviso. Lo detectó el
   * dueño comparando el panel con la tienda.
   *
   * 🔴 Se usa EXACTAMENTE la misma regla que la tienda (categoría 100 % de
   * alcohol O casilla marcada). Escribir aquí otra condición —por ejemplo
   * mirar solo `p.es_alcohol`— haría que el panel y la tienda discreparan: un
   * ron de `whiskys_y_rones` con la casilla en false mostraría el aviso en la
   * tienda y no en el panel, y el dueño no tendría forma de saber cuál de los
   * dos miente. */
  const avisoEl = document.getElementById('vpAvisoEdad');
  if (avisoEl) {
    const _marcado = (p.es_alcohol === true || p.es_alcohol === 'true' ||
                      p.es_alcohol === 1);
    const _esAlcohol = _marcado ||
                       CATEGORIAS_ALCOHOL_ADM.includes(String(p.category || ''));
    avisoEl.style.display = _esAlcohol ? 'flex' : 'none';
  }

  const editBtn = document.getElementById('vpEditBtn');
  if (editBtn) editBtn.onclick = () => { closeViewProduct(); openProductModal(p.id); };

  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

// ─── CARRUSEL DE VISTA PREVIA ADMIN ──────────────────────────────────────────
let _vpCarIdx   = 0;
let _vpCarTotal = 0;
let _vpDragX    = null;
let _vpDragged  = false;

function _vpCarInit() {
  const strip    = document.getElementById('vpCarStrip');
  const viewport = document.getElementById('vpCarViewport');
  if (!strip || !viewport) return;

  const W = viewport.offsetWidth || 300;
  strip.style.width = `${W * _vpCarTotal}px`;
  strip.querySelectorAll('.vp-car-slide').forEach(s => { s.style.width = W + 'px'; });
  _vpCarSnap(false);

  // Touch
  viewport.addEventListener('touchstart', e => {
    _vpDragX   = e.touches[0].clientX;
    _vpDragged = false;
  }, { passive: true });
  viewport.addEventListener('touchmove', e => {
    if (_vpDragX === null) return;
    if (Math.abs(e.touches[0].clientX - _vpDragX) > 8) _vpDragged = true;
  }, { passive: true });
  viewport.addEventListener('touchend', e => {
    if (_vpDragX === null) return;
    const dx = e.changedTouches[0].clientX - _vpDragX;
    if (Math.abs(dx) > 40) _vpCarGo(_vpCarIdx + (dx < 0 ? 1 : -1));
    _vpDragX = null;
  });

  // Mouse drag (desktop)
  let _mX = null;
  viewport.addEventListener('mousedown', e => { _mX = e.clientX; _vpDragged = false; });
  viewport.addEventListener('mousemove', e => { if (_mX !== null && Math.abs(e.clientX - _mX) > 8) _vpDragged = true; });
  viewport.addEventListener('mouseup',   e => {
    if (_mX === null) return;
    const dx = e.clientX - _mX;
    if (Math.abs(dx) > 40) _vpCarGo(_vpCarIdx + (dx < 0 ? 1 : -1));
    _mX = null;
  });
}

function _vpCarGo(idx) {
  _vpCarIdx = Math.max(0, Math.min(idx, _vpCarTotal - 1));
  _vpCarSnap(true);
  _vpCarUpdateUI();
}

function _vpCarSnap(animate) {
  const strip    = document.getElementById('vpCarStrip');
  const viewport = document.getElementById('vpCarViewport');
  if (!strip || !viewport) return;
  const W = viewport.offsetWidth || 300;
  strip.style.transition = animate ? 'transform .35s cubic-bezier(.25,.46,.45,.94)' : 'none';
  strip.style.transform  = `translateX(${-_vpCarIdx * W}px)`;
}

function _vpCarUpdateUI() {
  // Contador
  const counter = document.getElementById('vpCarCounter');
  if (counter) counter.textContent = `${_vpCarIdx + 1} / ${_vpCarTotal}`;
  // Dots
  document.querySelectorAll('#vpCarDots .vp-car-dot').forEach((d, i) => {
    d.classList.toggle('vp-car-dot--active', i === _vpCarIdx);
  });
}

function closeViewProduct() {
  const modal = document.getElementById('viewProductBackdrop');
  if (modal) modal.classList.add('hidden');
  document.body.style.overflow = '';
}

// ─── LIGHTBOX — Visor de imagen ampliada (admin viewProduct) ─────────────────
// Igual al de la tienda: pinch-to-zoom, doble toque zoom×2.5, arrastre, rueda
(function() {
  let _scale     = 1;
  let _posX      = 0;
  let _posY      = 0;
  let _lastDist  = 0;
  let _lastTap   = 0;
  let _dragStart = null;
  let _hintTimer = null;

  function _getDist(t) {
    const dx = t[0].clientX - t[1].clientX;
    const dy = t[0].clientY - t[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function _applyTransform(img) {
    img.style.transform = `translate(${_posX}px,${_posY}px) scale(${_scale})`;
  }

  function _reset(img) {
    _scale = 1; _posX = 0; _posY = 0;
    img.style.transition = 'transform .3s ease';
    _applyTransform(img);
    setTimeout(() => { if (img) img.style.transition = ''; }, 300);
  }

  function _bindGestures(img) {
    if (img._vpLbBound) return;
    img._vpLbBound = true;

    // ── Touch: pinch-zoom + doble toque + arrastre ──────────────────────────
    img.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        e.preventDefault();
        _lastDist = _getDist(e.touches);
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - _lastTap < 300) {
          e.preventDefault();
          if (_scale > 1) {
            _reset(img);
          } else {
            _scale = 2.5; _posX = 0; _posY = 0;
            img.style.transition = 'transform .3s ease';
            _applyTransform(img);
            setTimeout(() => { img.style.transition = ''; }, 300);
          }
          _lastTap = 0;
        } else {
          _lastTap = now;
          _dragStart = { x: e.touches[0].clientX - _posX, y: e.touches[0].clientY - _posY };
        }
      }
    }, { passive: false });

    img.addEventListener('touchmove', e => {
      e.preventDefault();
      if (e.touches.length === 2) {
        const dist = _getDist(e.touches);
        const delta = dist / _lastDist;
        _lastDist = dist;
        _scale = Math.min(5, Math.max(1, _scale * delta));
        _applyTransform(img);
      } else if (e.touches.length === 1 && _scale > 1 && _dragStart) {
        _posX = e.touches[0].clientX - _dragStart.x;
        _posY = e.touches[0].clientY - _dragStart.y;
        _applyTransform(img);
      }
    }, { passive: false });

    img.addEventListener('touchend', () => {
      _dragStart = null;
      if (_scale <= 1) { _scale = 1; _posX = 0; _posY = 0; _applyTransform(img); }
    });

    // ── Rueda del ratón (desktop) ───────────────────────────────────────────
    img.addEventListener('wheel', e => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.85 : 1.15;
      _scale = Math.min(5, Math.max(1, _scale * delta));
      _applyTransform(img);
    }, { passive: false });
  }

  // ── API pública ─────────────────────────────────────────────────────────────
  window._vpOpenLightbox = function(src, alt) {
    const lb  = document.getElementById('vpLightbox');
    const img = document.getElementById('vpLbImg');
    if (!lb || !img) return;

    // Reset zoom
    _scale = 1; _posX = 0; _posY = 0;
    img.style.transform  = '';
    img.style.transition = '';

    img.src = src || '';
    img.alt = alt  || '';
    lb.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    // Vincular gestos (solo la primera vez por elemento)
    _bindGestures(img);

    // Cerrar con Escape
    document._vpLbKey = e => { if (e.key === 'Escape') window._vpCloseLightbox(); };
    document.addEventListener('keydown', document._vpLbKey);

    // Hint — desvanece a los 2.5s
    const hint = document.getElementById('vpLbHint');
    if (hint) {
      hint.style.opacity = '1';
      clearTimeout(_hintTimer);
      _hintTimer = setTimeout(() => { if (hint) hint.style.opacity = '0'; }, 2500);
    }
  };

  window._vpCloseLightbox = function() {
    const lb  = document.getElementById('vpLightbox');
    const img = document.getElementById('vpLbImg');
    if (lb)  lb.style.display = 'none';
    if (img) { _scale = 1; _posX = 0; _posY = 0; img.style.transform = ''; }
    // Restaurar scroll solo si el modal viewProduct sigue abierto
    const vpModal = document.getElementById('viewProductBackdrop');
    if (!vpModal || vpModal.classList.contains('hidden')) {
      document.body.style.overflow = '';
    }
    if (document._vpLbKey) {
      document.removeEventListener('keydown', document._vpLbKey);
      document._vpLbKey = null;
    }
  };
})();

/** Abre el lightbox con la imagen del slide activo (carrusel) o imagen simple */
function _vpLightboxFromCarousel() {
  // Caso 1: imagen simple (sin carrusel)
  const simpleImg = document.querySelector('#vpImgWrap > img');
  if (simpleImg) {
    window._vpOpenLightbox(simpleImg.src, simpleImg.alt);
    return;
  }
  // Caso 2: carrusel — usar slide activo
  const slides = document.querySelectorAll('.vp-car-slide');
  if (slides.length > 0) {
    const slide = slides[_vpCarIdx] || slides[0];
    const img   = slide.querySelector('img');
    if (img) window._vpOpenLightbox(img.src, img.alt);
  }
}

// ─── Helpers de carga de imagen en modal producto ─────────────────────────────
// ── GALERÍA DE IMÁGENES ADICIONALES ─────────────────────────────────────────

// Array temporal con las URLs extra mientras el modal está abierto
let _extraImages = [];

/**
 * Renderiza la cuadrícula de imágenes adicionales en el modal.
 */
function _renderExtraImagesGrid() {
  const grid = document.getElementById('extraImagesGrid');
  const btn  = document.getElementById('btnAddExtraImg');
  if (!grid) return;

  grid.innerHTML = _extraImages.map((url, i) => `
    <div style="position:relative;border:2px solid #e5e7eb;border-radius:10px;overflow:hidden;aspect-ratio:1;background:#f9fafb">
      <img src="${url}" alt="Foto ${i+2}"
           style="width:100%;height:100%;object-fit:contain;padding:4px"
           onerror="this.src='images/logo-casamota.png'" />
      <button type="button" onclick="_removeExtraImage(${i})"
              title="Eliminar"
              style="position:absolute;top:3px;right:3px;background:rgba(229,57,53,.9);color:#fff;
                     border:none;border-radius:50%;width:20px;height:20px;font-size:.65rem;
                     cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1">
        <i class="fas fa-times"></i>
      </button>
      <div style="position:absolute;bottom:0;left:0;right:0;background:rgba(0,0,0,.45);color:#fff;
                  font-size:.6rem;text-align:center;padding:2px 0">Foto ${i+2}</div>
    </div>`).join('');

  // Ocultar botón si ya hay 4 imágenes extra
  if (btn) btn.style.display = _extraImages.length >= 4 ? 'none' : 'inline-flex';
}

/** Carga imágenes adicionales al abrir modal en modo edición */
function _loadExtraImages(arr) {
  _extraImages = arr.slice(0, 4);
  _renderExtraImagesGrid();
}

/** Agrega un slot nuevo — abre file picker o muestra input URL */
function addExtraImageSlot() {
  if (_extraImages.length >= 4) return;
  // Mostramos un pequeño dialog inline
  const url = prompt('Pega la URL de la imagen adicional (o deja vacío para subir desde tu equipo):');
  if (url === null) return; // cancelado
  if (url.trim()) {
    _extraImages.push(url.trim());
    _renderExtraImagesGrid();
  } else {
    // Abrir file picker
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        const b64 = await _compressImage(file, 400);
        // Igual que la imagen principal: a R2, y si falla se queda el base64.
        // Aquí importa más aún, porque `images` alimenta el carrusel y antes
        // llegó a pesar 7 MB entre 120 productos.
        let valor = b64;
        try {
          valor = await _uploadToR2(b64);
        } catch (e) {
          console.warn('⚠️ [Casa Mota] Imagen extra: falló R2, se guarda base64:', e && e.message);
          showAdminToast('R2 no disponible: la imagen se guarda en la base de datos', 'error');
        }
        _extraImages.push(valor);
        _renderExtraImagesGrid();
      } catch { showAdminToast('Error al cargar la imagen', 'error'); }
    };
    inp.click();
  }
}

/** Elimina una imagen extra por índice */
function _removeExtraImage(idx) {
  _extraImages.splice(idx, 1);
  _renderExtraImagesGrid();
}

function resetImgUpload() {
  const zone        = document.getElementById('imgUploadZone');
  const placeholder = document.getElementById('imgUploadPlaceholder');
  const preview     = document.getElementById('imgPreview');
  const status      = document.getElementById('imgUploadStatus');
  const fileInput   = document.getElementById('pImageFile');
  const clearBtn    = document.getElementById('btnClearImage');
  if (zone)        zone.classList.remove('drag-over');
  if (placeholder) placeholder.style.display = 'flex';
  if (preview)     { preview.style.display = 'none'; preview.src = ''; }
  if (status)      status.textContent = '';
  if (fileInput)   fileInput.value = '';
  if (clearBtn)    clearBtn.style.display = 'none';
}

function setImgPreview(src, label) {
  const placeholder = document.getElementById('imgUploadPlaceholder');
  const preview     = document.getElementById('imgPreview');
  const status      = document.getElementById('imgUploadStatus');
  const clearBtn    = document.getElementById('btnClearImage');
  if (placeholder) placeholder.style.display = 'none';
  if (preview)     { preview.src = src; preview.style.display = 'block'; }
  if (status)      status.textContent = label || '';
  if (clearBtn)    { clearBtn.style.display = 'flex'; }
}

// ─── SUBIDA A R2 ─────────────────────────────────────────────────────────────
// Hasta la build 384 el panel guardaba las fotos como base64 dentro de la
// columna `image`. Eso hacía crecer la carga de la tienda con cada producto
// nuevo: 277 productos acumulaban ~11 MB. Ahora la foto se sube a R2 y en la
// base de datos solo queda la URL (~60 bytes), igual que los 1639 productos
// que ya se migraron en junio.
const _R2_WORKER = 'https://r2-proxy-casamota.supermercadocasamota.workers.dev';
// Token compartido con el Worker (variable UPLOAD_TOKEN en Cloudflare).
//
// Sobre por qué está a la vista: este fichero lo sirve el navegador, así que no
// es un secreto. No lo es tampoco la clave de administración que ya viaja en
// x-admin-key. Lo que aporta es que subir al bucket deje de ser algo que
// cualquiera pueda hacer sin más: hay que leer el panel para encontrarlo, y se
// puede rotar en Cloudflare y aquí el día que haga falta.
// La protección de verdad sería que el token lo emitiera un servidor tras
// comprobar la sesión, y eso este sitio estático no lo puede hacer.
const _R2_TOKEN  = 'CM-Upload-7Qw2ePastel';
const _R2_CDN    = 'https://img.supermercadocasamota.com';

// Convierte el dataURL que produce _compressImage() en binario para el PUT.
// Subir el base64 tal cual desperdiciaría el 33 % del ancho de banda.
function _dataUrlToBlob(dataUrl) {
  const [cabecera, datos] = dataUrl.split(',');
  const mime  = (cabecera.match(/:(.*?);/) || [null, 'image/jpeg'])[1];
  const bytes = atob(datos);
  const buf   = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  return new Blob([buf], { type: mime });
}

/**
 * Sube una imagen a R2 y devuelve su URL pública del CDN.
 * Lanza excepción si falla, para que quien llama pueda caer en base64.
 *
 * ─── BUILD 454 · UN SOLO INTENTO NO BASTA: EL WORKER SE DUERME ──────────────
 *
 * SÍNTOMA QUE REPORTÓ EL DUEÑO, y es el dato que resolvió el caso:
 * subió un JPG, salió «⚠️ R2 no disponible»; canceló, volvió a editar, subió
 * EL MISMO fichero y **a la segunda lo aceptó**.
 *
 * 🔴 DOS TEORÍAS MÍAS FUERON REFUTADAS POR ESE DATO, Y NO DEBEN VOLVER:
 *
 *   (1) «Es una carrera: se pulsa Guardar antes de que termine la subida.»
 *       Falso. El texto de estado decía «⚠️ R2 no disponible» ANTES de
 *       guardar, o sea que la subida ya había terminado — mal, pero terminado.
 *
 *   (2) «El base64 se sale del tope de 180 KB y por eso lo rechaza.»
 *       Falso, y el propio síntoma lo demuestra: **el mismo fichero pesa lo
 *       mismo en los dos intentos.** Si el tamaño fuera la causa, fallaría
 *       siempre, no una vez de cada dos. Además el PNG que sí funcionó pesaba
 *       31 KB y el bucle de calidad ni se activa a ese tamaño.
 *
 * CAUSA REAL: **arranque en frío del Worker de Cloudflare.**
 * `r2-proxy-casamota` es un Worker propio, y los Workers se DUERMEN cuando no
 * reciben tráfico. La primera petición tras un rato de inactividad tiene que
 * despertarlo, y si ese arranque tropieza (o excede el tiempo), responde con
 * error. La segunda petición lo encuentra ya caliente y funciona.
 *
 * Por eso el PNG «funcionó desde el principio»: fue el primero que se subió y
 * despertó al Worker. El JPG llegó más tarde, cuando ya se había vuelto a
 * dormir. **El formato era una coincidencia, no la causa** — y es justo el tipo
 * de correlación falsa que habría llevado a «arreglar» la compresión de JPEG,
 * que estaba perfectamente bien.
 *
 * ARREGLO: reintentar, que es exactamente lo que el dueño hacía a mano.
 * Tres intentos con espera creciente (0 · 800 ms · 2000 ms). Un fallo
 * transitorio deja de ser visible; uno permanente sigue avisando igual.
 *
 * 🔴 QUÉ NO SE REINTENTA, Y ES LO QUE HACE ÚTIL ESTA FUNCIÓN:
 * el 401 sale del bucle en el PRIMER intento. Un token mal configurado no se
 * arregla esperando, así que insistir solo retrasaría el aviso 2,8 segundos y
 * ocultaría la diferencia entre «Cloudflare estaba dormido» y «el token está
 * mal». Distinguir esas dos cosas es justo lo que permite arreglar la segunda.
 */
async function _uploadToR2(dataUrl) {
  const blob = _dataUrlToBlob(dataUrl);
  const uuid = (crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const key  = `productos/${uuid}.jpg`;

  // Esperas antes de cada intento. La primera es 0: el camino normal no se
  // penaliza con ningún retraso.
  const ESPERAS = [0, 800, 2000];
  let ultimoError = null;

  for (let intento = 0; intento < ESPERAS.length; intento++) {
    if (ESPERAS[intento] > 0) {
      await new Promise(r => setTimeout(r, ESPERAS[intento]));
    }

    const ctrl  = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try {
      res = await fetch(`${_R2_WORKER}/put/${key}`, {
        method:  'PUT',
        headers: {
          'Content-Type':   blob.type || 'image/jpeg',
          'x-upload-token': _R2_TOKEN,
        },
        body:    blob,
        signal:  ctrl.signal,
      });
    } catch (e) {
      // Red caída o abortado por tiempo: son los casos que MÁS se benefician
      // del reintento, así que se registra y se sigue.
      ultimoError = new Error(`R2 no respondió (${e && e.name === 'AbortError' ? 'tiempo agotado' : (e && e.message) || 'error de red'})`);
      console.warn(`⚠️ [Casa Mota] R2 intento ${intento + 1}/${ESPERAS.length} falló:`, ultimoError.message);
      continue;
    } finally {
      clearTimeout(timer);
    }

    // 401 = el Worker no reconoce el token. Suele significar que se cambió en
    // Cloudflare y no aquí, o al contrario. Merece un mensaje propio: si no, el
    // panel cae en base64 sin decir por qué y el problema pasa desapercibido.
    // 🔴 NO SE REINTENTA: esperar no arregla un token equivocado.
    if (res.status === 401) {
      throw new Error('R2 rechazó el token de subida (revisar UPLOAD_TOKEN en Cloudflare)');
    }

    if (!res.ok) {
      ultimoError = new Error(`R2 respondió ${res.status}`);
      console.warn(`⚠️ [Casa Mota] R2 intento ${intento + 1}/${ESPERAS.length} falló: HTTP ${res.status}`);
      continue;
    }

    let json;
    try {
      json = await res.json();
    } catch (e) {
      ultimoError = new Error('R2 devolvió una respuesta ilegible');
      console.warn(`⚠️ [Casa Mota] R2 intento ${intento + 1}/${ESPERAS.length}: respuesta no es JSON`);
      continue;
    }

    if (!json.ok) {
      ultimoError = new Error(json.error || 'R2 rechazó la subida');
      console.warn(`⚠️ [Casa Mota] R2 intento ${intento + 1}/${ESPERAS.length} falló:`, ultimoError.message);
      continue;
    }

    // Comprobar que el objeto se guardó de verdad. El Worker ha devuelto
    // ok:true con size:0 en pruebas, así que no basta con confiar en la
    // respuesta. Un objeto vacío SÍ merece reintento: es el patrón típico de
    // un arranque en frío que contestó antes de escribir el cuerpo.
    if (!json.size) {
      ultimoError = new Error('R2 guardó un objeto vacío');
      console.warn(`⚠️ [Casa Mota] R2 intento ${intento + 1}/${ESPERAS.length}: objeto vacío`);
      continue;
    }

    if (intento > 0) {
      console.log(`✅ [Casa Mota] R2 aceptó la imagen en el intento ${intento + 1}.`);
    }
    return `${_R2_CDN}/${key}`;
  }

  throw ultimoError || new Error('R2 no aceptó la imagen tras 3 intentos');
}

/**
 * Comprime una imagen usando canvas y devuelve un base64 JPEG ≤ maxKB KB.
 * Reduce primero las dimensiones (máx. 600px) y luego la calidad JPEG.
 */
function _compressImage(file, maxKB = 180) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = function(e) {
      const img = new Image();
      img.onerror = reject;
      img.onload = function() {
        // Tamaño máximo 600×600 px
        const MAX_DIM = 600;
        let w = img.width, h = img.height;
        if (w > MAX_DIM || h > MAX_DIM) {
          if (w > h) { h = Math.round(h * MAX_DIM / w); w = MAX_DIM; }
          else       { w = Math.round(w * MAX_DIM / h); h = MAX_DIM; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        // Reducir calidad hasta que el base64 quepa en maxKB
        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxKB * 1024 * 1.37 && quality > 0.25) {
          quality -= 0.08;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ─── BUILD 454 · «¿HAY UNA IMAGEN EN CAMINO AHORA MISMO?» ──────────────────
 *
 * Existe porque `saveProduct` (línea ~2561) lee el campo así:
 *     image: document.getElementById('pImage').value.trim() || 'images/logo-casamota.png'
 *
 * Ese `||` es correcto cuando el empleado NO puso imagen. Pero `handleImgFile`
 * es asíncrono —comprime y luego sube—, así que mientras la subida está en
 * curso el campo está VACÍO, y pulsar «Guardar» en ese momento guardaba **el
 * logo de Casa Mota** en lugar de la foto del producto.
 *
 * 🔴 Y NO DABA NINGÚN ERROR, porque nada falló: el valor por omisión hizo su
 * trabajo. Es el mismo patrón de «fallo mudo» del build 452 —lo que no existe
 * no protesta— pero aquí con un agravante: **el dato equivocado parece
 * correcto**, porque en la tabla se ve una imagen, solo que es la del logo.
 * Un dato falso que se ve bien es peor que un hueco vacío (lección del 423b).
 *
 * Con el reintento de `_uploadToR2` la ventana pasa de ~1 s a hasta ~3,8 s, o
 * sea que el riesgo AUMENTA justo al arreglar lo otro. Por eso los dos
 * arreglos van en el mismo build: uno sin el otro empeora esto.
 */
let _subiendoImagen = false;

// Cargar imagen desde archivo local → comprimir → preview
function handleImgFile(input) {
  const file = input.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showAdminToast('Solo se aceptan archivos de imagen.', 'error'); return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showAdminToast('La imagen supera los 10 MB. Elige un archivo más pequeño.', 'error');
    return;
  }
  const status = document.getElementById('imgUploadStatus');
  if (status) status.textContent = '⏳ Comprimiendo imagen…';
  _subiendoImagen = true;

  _compressImage(file, 180)
    .then(async base64 => {
      const sizeKB = Math.round(base64.length * 0.75 / 1024);
      // Preview inmediato con el base64 local: el usuario ve la foto ya,
      // sin esperar a que termine la subida.
      setImgPreview(base64, `⏳ ${file.name} · ${sizeKB} KB · subiendo a R2…`);
      if (status) status.textContent = `⏳ Subiendo a R2…`;

      try {
        const url = await _uploadToR2(base64);
        // En la BD va la URL (~60 bytes), no el base64 (~180 KB)
        document.getElementById('pImage').value = url;
        setImgPreview(base64, `✅ ${file.name} · ${sizeKB} KB · en R2 (CDN)`);
      } catch (e) {
        // R2 no disponible tras los 3 intentos: guardar base64. El producto se
        // guarda igual; solo pierde la ventaja del CDN. Preferible a bloquear.
        console.warn('⚠️ [Casa Mota] Falló la subida a R2, se guarda base64:', e && e.message);
        document.getElementById('pImage').value = base64;
        setImgPreview(base64, `⚠️ ${file.name} · ${sizeKB} KB · guardada en la BD (R2 no disponible)`);
      } finally {
        // BUILD 454 · Se baja en `finally`: por los dos caminos el campo
        // #pImage ya tiene valor (URL o base64), así que guardar es seguro.
        _subiendoImagen = false;
      }
    })
    .catch(() => {
      // Fallback: leer sin comprimir si canvas falla
      const reader = new FileReader();
      reader.onload = function(ev) {
        document.getElementById('pImage').value = ev.target.result;
        setImgPreview(ev.target.result, `✅ ${file.name} (sin comprimir)`);
        _subiendoImagen = false;
      };
      /* BUILD 454 · `onerror` TAMBIÉN baja la bandera. Sin esto, un fichero
       * ilegible la dejaría en `true` para siempre y el botón «Guardar»
       * quedaría bloqueado el resto de la sesión — habríamos cambiado una
       * imagen perdida por un panel que no guarda nada. */
      reader.onerror = function() {
        console.warn('⚠️ [Casa Mota] No se pudo leer el fichero de imagen.');
        showAdminToast('No se pudo leer ese archivo de imagen.', 'error');
        _subiendoImagen = false;
      };
      reader.readAsDataURL(file);
    });
}

/* ─── Drag & drop sobre la zona ─────────────────────────────────────────────
 *
 * 🔴 BUILD 454 · TERCER DEFECTO, ENCONTRADO AL LEER ESTA FUNCIÓN COMPLETA:
 * **arrastrar una imagen NUNCA la subía a R2.** Esta función comprimía y
 * guardaba el base64 directamente, sin llamar a `_uploadToR2`, así que cada
 * imagen arrastrada metía **~180 KB en la columna `image`** de la base en vez
 * de una URL de ~60 bytes. Tres mil veces más grande, y el producto pierde el
 * CDN. **Nadie lo había notado porque el resultado se VE bien**: la imagen
 * aparece en la tabla, solo que vive en el sitio equivocado.
 *
 * Y además no tocaba `_subiendoImagen`, con lo que el arreglo de la bandera no
 * la habría cubierto: quedaría media función protegida y media no — el patrón
 * exacto del 452b, donde el aviso 18+ se puso en el formulario de edición y se
 * olvidó el modal de vista.
 *
 * ARREGLO: delega en `handleImgFile` mediante un `DataTransfer`, en vez de
 * duplicar el flujo. **Duplicar era lo que había causado el defecto**: dos
 * caminos para la misma tarea y solo uno mantenido. Ahora hay UN solo camino,
 * así que compresión, subida a R2 con reintento, bandera y mensajes son
 * necesariamente idénticos.
 */
function handleImgDrop(e) {
  e.preventDefault();
  document.getElementById('imgUploadZone').classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (!file || !file.type.startsWith('image/')) {
    showAdminToast('Solo se aceptan archivos de imagen.', 'error'); return;
  }

  const input = document.getElementById('pImageFile');
  // `DataTransfer` permite rellenar un <input type="file"> por código. Así
  // `handleImgFile` recibe el fichero por su vía normal y el <input> queda
  // coherente con lo que se ve en pantalla (antes se quedaba vacío).
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    handleImgFile(input);
    return;
  } catch (err) {
    /* Navegador que no permite escribir `input.files`. Se pasa un objeto con
     * la misma forma que `handleImgFile` espera (`.files[0]`), de modo que
     * sigue habiendo UN solo flujo: no se reimplanta la compresión ni la
     * subida. El <input> se queda vacío, que es lo único que se pierde. */
    console.warn('⚠️ [Casa Mota] DataTransfer no disponible, se delega directo:', err && err.message);
    handleImgFile({ files: [file] });
  }
}

// Preview al escribir URL manualmente
function previewFromUrl(url) {
  const clearBtn = document.getElementById('btnClearImage');
  if (!url || url.length < 5) { resetImgUpload(); return; }
  const placeholder = document.getElementById('imgUploadPlaceholder');
  const preview     = document.getElementById('imgPreview');
  const status      = document.getElementById('imgUploadStatus');
  if (placeholder) placeholder.style.display = 'none';
  if (preview) {
    preview.style.display = 'block';
    preview.src = url;
    preview.onerror = () => {
      preview.style.display = 'none';
      if (placeholder) placeholder.style.display = 'flex';
      if (status)   status.textContent = '⚠️ No se pudo cargar la imagen desde esa URL';
      if (clearBtn) clearBtn.style.display = 'none';
    };
    preview.onload = () => {
      if (status)   status.textContent = '✅ Imagen cargada desde URL';
      if (clearBtn) clearBtn.style.display = 'flex';
    };
  }
}

// Eliminar imagen seleccionada y volver al estado vacío
function clearProductImage() {
  document.getElementById('pImage').value = '';
  resetImgUpload();
  showAdminToast('🗑️ Imagen eliminada', 'info');
}

// Convierte un error de API en un mensaje legible para el usuario
// (evita mostrar HTML de Cloudflare o mensajes técnicos crudos)
function _friendlyApiError(err) {
  if (!err) return 'Error desconocido';
  const msg = err.message || '';
  if (msg.includes('520') || msg.includes('521') || msg.includes('522') || msg.includes('524')) {
    return '⚠️ El servidor no respondió (error de red transitorio). Intenta de nuevo en unos segundos.';
  }
  if (msg.includes('502') || msg.includes('503') || msg.includes('504')) {
    return '⚠️ El servidor está ocupado. Intenta de nuevo en unos segundos.';
  }
  if (msg.includes('500')) {
    return '⚠️ Error interno del servidor (500). Verifica los datos e intenta de nuevo.';
  }
  if (msg.includes('AbortError') || msg.includes('abort')) {
    return '⚠️ La operación tardó demasiado. Verifica tu conexión e intenta de nuevo.';
  }
  if (msg.includes('NetworkError') || msg.includes('Failed to fetch')) {
    return '⚠️ Sin conexión a internet. Verifica tu red e intenta de nuevo.';
  }
  // Fallback: mostrar solo los primeros 80 caracteres (no HTML completo)
  return msg.replace(/<[^>]+>/g, '').substring(0, 80) || 'Error desconocido';
}

let _savingProduct = false; // evita doble envío al hacer clic repetido

function saveProduct() {
  // Bloquear si ya hay un guardado en curso
  if (_savingProduct) return;
  // Activar flag YA — antes de cualquier async — para que doble clic quede bloqueado
  _savingProduct = true;
  const saveBtn = document.querySelector('[onclick="saveProduct()"]');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }

  const _unlock = () => {
    _savingProduct = false;
    if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = '<i class="fas fa-save"></i> Guardar producto'; }
  };

  /* ─── BUILD 454 · NO GUARDAR CON UNA IMAGEN A MEDIO SUBIR ─────────────────
   * Si la subida sigue en curso, `#pImage` está vacío y la línea ~2600 pondría
   * `images/logo-casamota.png` — el producto quedaría con el logo en vez de su
   * foto, **sin un solo error**. Se avisa y se deja el formulario intacto para
   * que el empleado solo tenga que volver a pulsar.
   *
   * Va ANTES de la validación de permisos a propósito: es lo único que puede
   * corromper el dato guardado, y no depende del rol de quien guarda. */
  if (_subiendoImagen) {
    showAdminToast('⏳ La imagen aún se está subiendo. Espera a que diga «en R2» y vuelve a guardar.', 'error');
    _unlock(); return;
  }

  // Validar permisos
  if (currentSession) {
    const role = getRole(currentSession.role);
    if (!role.canCreateProducts) { showAdminToast('No tienes permiso para crear o editar productos', 'error'); _unlock(); return; }
    if (!role.canEditPrices && !editingProductId) { showAdminToast('No tienes permiso para cambiar precios', 'error'); _unlock(); return; }
  }
  const name     = document.getElementById('pName').value.trim();
  const category = document.getElementById('pCategory').value.trim();
  const price    = parseFloat(document.getElementById('pPrice').value);
  const unit     = document.getElementById('pUnit').value.trim();
  /* ─── BUILD 412 · EL STOCK PUEDE SER 0 (Y PUEDE IR VACÍO) ──────────────────
   * Antes: el campo era `required` en admin.html y aquí se rechazaba con
   * `stock <= 0`. Resultado: para marcar un artículo agotado había que
   * inventarse una cantidad falsa (poner 1 cuando en realidad no queda nada),
   * lo que dejaba el inventario mintiendo y permitía que un cliente comprase
   * algo inexistente.
   *
   * 0 NO es un error: es un estado legítimo que significa «agotado». El resto
   * del sistema ya lo trataba así y era esta validación la única que lo
   * impedía — comprobado:
   *   · admin.v33.js:602  bloquea añadir al carrito del TPV si `stock <= 0`
   *   · admin.v33.js:1431 pinta la fila con la clase `stock-zero`
   *   · admin.v33.js:1676 la vista previa muestra «Sin stock» / `stock-out`
   *   · admin.v33.js:3919 el panel de inventario rotula «🔴 Sin stock»
   *   · app.js:2839       impide finalizar el pedido si `stock < cantidad`
   *   · favorites.js:162  marca el favorito como no disponible
   * Ninguno de esos sitios necesita cambio: ya esperaban el 0.
   *
   * Campo vacío = 0. Al quitar `required` del HTML el campo puede quedarse en
   * blanco, y `parseInt('')` devuelve NaN. Interpretarlo como 0 es lo que el
   * usuario quiere decir al dejarlo vacío («no hay»); si en su lugar lo
   * dejásemos en NaN, se guardaría `null` en la base y las comparaciones de
   * arriba (`stock < cantidad`) dejarían de proteger el pedido.
   *
   * Lo que SÍ se sigue rechazando: un número negativo. No existe «menos tres
   * unidades en el almacén», y un negativo sí rompería el aviso de stock bajo.
   */
  const _stockRaw = document.getElementById('pStock').value.trim();
  const stock     = _stockRaw === '' ? 0 : parseInt(_stockRaw, 10);
  if (!name)     { showAdminToast('⚠️ El nombre es obligatorio', 'error'); document.getElementById('pName')?.focus(); _unlock(); return; }

  /* ─── BUILD 382 · CATEGORÍA OBLIGATORIA, AL CREAR Y AL EDITAR ───────────────
   * Esta función es la ÚNICA vía por la que el panel crea o edita un producto
   * (comprobado: las demás escrituras de productos solo tocan `stock`), así
   * que validar aquí cubre los dos casos que pedía el usuario.
   *
   * Tres agujeros que tenía la versión anterior:
   *
   * 1. NO COMPROBABA QUE LA CATEGORÍA EXISTA. Bastaba que el <select> tuviera
   *    algo. Si se editaba un producto cuya categoría fue borrada, el <select>
   *    conservaba el slug viejo y `!category` daba false → se guardaba con una
   *    categoría inexistente y el producto seguía invisible en la tienda. Era
   *    posible re-guardar la «Canada Dry» sin arreglarla.
   *
   * 2. SE PODÍA GUARDAR MIENTRAS EL <select> DECÍA «⏳ Cargando categorías…»
   *    (admin.html:1293). Ese option tiene value="", así que el aviso salía,
   *    pero decía «selecciona una categoría» cuando no había ninguna que
   *    seleccionar: mensaje engañoso.
   *
   * 3. NO MARCABA EL CAMPO EN ROJO, al contrario que el código de barras. El
   *    toast desaparece; en un formulario largo no se veía dónde estaba el fallo.
   */
  const catField = document.getElementById('pCategory');

  const _catError = (msg) => {
    showAdminToast(msg, 'error');
    catField?.focus();
    if (catField) {
      catField.style.borderColor = '#e53935';
      catField.style.boxShadow   = '0 0 0 3px rgba(229,57,53,.18)';
      setTimeout(() => { catField.style.borderColor = ''; catField.style.boxShadow = ''; }, 3000);
    }
  };

  // Agujero 2: las categorías aún no han cargado.
  const _catsListas = (adminCategories && adminCategories.length > 0);
  if (!_catsListas) {
    _catError('⏳ Las categorías aún no han cargado. Espera un momento y vuelve a guardar.');
    _unlock(); return;
  }

  if (!category) { _catError('⚠️ Debes seleccionar una categoría'); _unlock(); return; }

  // Agujero 1: la categoría debe EXISTIR de verdad. Mismo criterio que
  // validSlugs (L919) y que catLabel(): slug, o id como respaldo.
  const _slugsValidos = new Set(
    adminCategories.map(c => c.slug || c.id).filter(Boolean)
  );
  if (!_slugsValidos.has(category)) {
    _catError(
      `⚠️ La categoría "${category}" ya no existe. Elige una de la lista: `
      + 'si guardas con una categoría inexistente, el producto desaparece de la tienda.'
    );
    _unlock(); return;
  }
  if (isNaN(price) || price <= 0) { showAdminToast('⚠️ El precio debe ser mayor a 0', 'error'); document.getElementById('pPrice')?.focus(); _unlock(); return; }
  if (!unit)     { showAdminToast('⚠️ La unidad es obligatoria (ej: lb, unidad, litro…)', 'warn'); document.getElementById('pUnit')?.focus(); _unlock(); return; }
  // Ver el comentario de BUILD 412 arriba: 0 = agotado, es válido. Solo se
  // rechaza lo que no puede existir: texto sin número o cantidad negativa.
  if (isNaN(stock) || stock < 0) { showAdminToast('⚠️ El stock no puede ser negativo. Pon 0 si el producto está agotado.', 'warn'); document.getElementById('pStock')?.focus(); _unlock(); return; }

  const barcodeVal   = document.getElementById('pBarcode').value.trim();
  const barcodeField = document.getElementById('pBarcode');

  // ── Helper: resaltar campo en rojo y hacer foco ──────────────────────────
  const _barcodeError = (msg) => {
    showAdminToast(msg, 'error');
    barcodeField?.focus();
    if (barcodeField) {
      barcodeField.style.borderColor = '#e53935';
      barcodeField.style.boxShadow   = '0 0 0 3px rgba(229,57,53,.18)';
      setTimeout(() => { barcodeField.style.borderColor = ''; barcodeField.style.boxShadow = ''; }, 3000);
    }
  };

  // 1) Obligatorio
  if (!barcodeVal) { _barcodeError('⚠️ El código de barras es obligatorio'); _unlock(); return; }

  // 2) Validar formato EAN / UPC (longitud + solo números + dígito verificador)
  const eanResult = _validateEAN(barcodeVal);
  if (!eanResult.valid && !eanResult.confirmable) {
    _barcodeError(`⚠️ Código inválido: ${eanResult.error}`);
    _unlock(); return;
  }

  // 3) Verificar que no esté duplicado en otro producto (ANTES de preguntar:
  //    no tiene sentido confirmar un código que de todos modos no se acepta)
  //    494 · también contra los códigos alternativos de los demás productos
  const dup = _codigoEnUso(barcodeVal, editingProductId);
  if (dup) { _barcodeError(`⚠️ Ese código ya está asignado a "${dup.name}"`); _unlock(); return; }

  /* 4) 493 · Pedido del dueño: un código que solo falla el dígito de control
   *    (etiquetas propias del suplidor, como 011254367945) se puede guardar
   *    si se confirma. Letras, longitudes raras y repetidos siguen bloqueados.
   *    Se pregunta SOLO si el código cambió o es un producto nuevo: editar el
   *    precio de un producto que ya lo tenía no vuelve a preguntar. */
  if (!eanResult.valid && eanResult.confirmable) {
    const previo = editingProductId
      ? (adminProducts.find(p => String(p.id) === String(editingProductId)) || {}).barcode
      : null;
    if (String(previo || '') !== barcodeVal) {
      const seguir = window.confirm(
        'El código ' + barcodeVal + ' no cumple el estándar de códigos de barras ' +
        '(' + eanResult.error + ').\n\n' +
        'Si lo tecleó a mano, revíselo: puede tener una cifra mal copiada.\n' +
        'Si es el código que trae la etiqueta del producto (lo leyó la pistola), ' +
        'puede guardarlo igualmente.\n\n¿Guardarlo igualmente?'
      );
      if (!seguir) { barcodeField?.focus(); _unlock(); return; }
    }
  }

  /* 5) 494 · Código ALTERNATIVO (opcional). Sin repetir (contra los dos
   *    campos de los demás) y distinto del principal.
   *    513 · ALFANUMÉRICO: letras y números, en mayúsculas. Si es solo
   *    números se comprueba como EAN/UPC igual que antes (si solo falla el
   *    dígito de control se pide confirmar); con letras no hay estándar que
   *    comprobar. */
  const altField = document.getElementById('pBarcodeAlt');
  const altVal   = (altField?.value || '').trim().toUpperCase();
  if (altField) altField.value = altVal;
  const _altError = (msg) => {
    showAdminToast(msg, 'error');
    altField?.focus();
    if (altField) {
      altField.style.borderColor = '#e53935';
      altField.style.boxShadow   = '0 0 0 3px rgba(229,57,53,.18)';
    }
  };
  if (altVal && !/^\d+$/.test(altVal)) {
    if (!/^[A-Z0-9]+$/.test(altVal)) { _altError('⚠️ El código alternativo solo admite letras y números (sin espacios ni signos).'); _unlock(); return; }
    if (altVal.length < 6) { _altError('⚠️ El código alternativo debe tener al menos 6 caracteres.'); _unlock(); return; }
    if (altVal === String(barcodeVal || '').trim().toUpperCase()) { _altError('⚠️ El código alternativo es igual al principal. Bórrelo o ponga otro.'); _unlock(); return; }
    const altDupL = _codigoEnUso(altVal, editingProductId);
    if (altDupL) { _altError(`⚠️ El código alternativo ya está asignado a "${altDupL.name}"`); _unlock(); return; }
  } else if (altVal) {
    if (altVal === barcodeVal) { _altError('⚠️ El código alternativo es igual al principal. Bórrelo o ponga otro.'); _unlock(); return; }
    const altEan = _validateEAN(altVal);
    if (!altEan.valid && !altEan.confirmable) { _altError(`⚠️ Código alternativo inválido: ${altEan.error}`); _unlock(); return; }
    const altDup = _codigoEnUso(altVal, editingProductId);
    if (altDup) { _altError(`⚠️ El código alternativo ya está asignado a "${altDup.name}"`); _unlock(); return; }
    if (!altEan.valid && altEan.confirmable) {
      const previoAlt = editingProductId
        ? (adminProducts.find(p => String(p.id) === String(editingProductId)) || {}).barcode_alt
        : null;
      if (String(previoAlt || '') !== altVal) {
        const seguirAlt = window.confirm(
          'El código alternativo ' + altVal + ' no cumple el estándar de códigos de barras ' +
          '(' + altEan.error + ').\n\n' +
          'Si lo tecleó a mano, revíselo: puede tener una cifra mal copiada.\n' +
          'Si es el código que trae la etiqueta del producto (lo leyó la pistola), ' +
          'puede guardarlo igualmente.\n\n¿Guardarlo igualmente?'
        );
        if (!seguirAlt) { altField?.focus(); _unlock(); return; }
      }
    }
  }

  const data = {
    name,
    category,
    price,
    originalPrice: parseFloat(document.getElementById('pOriginalPrice').value) || null,
    unit:          unit,
    stock:         stock,
    badge:         document.getElementById('pBadge').value || null,
    rating:        Math.min(5, Math.max(1, parseFloat(document.getElementById('pRating').value) || 4.5)),
    description:   document.getElementById('pDescription').value.trim(),
    /* 🔴 BUILD 458 · SIN FOTO SE GUARDA `null`, NO EL LOGO.
     *
     * Antes decía `|| 'images/logo-casamota.png'`. Eso escribía la ruta del
     * logo en la base COMO SI FUERA la imagen del producto, y de ahí salió
     * lo que reportó el dueño en el build 457: el top 5 con el mismo iconito
     * repetido cinco veces. No faltaba el dato — el dato ERA el logo, así
     * que cargaba sin un solo error y nadie podía distinguir «este producto
     * no tiene foto» de «este producto tiene el logo por foto».
     *
     * `null` dice la verdad: no hay imagen. Y permite contarlos con un
     * `WHERE image IS NULL`, cosa que con el logo era imposible.
     *
     * ⚠️ NO CONFUNDIR CON EL ARREGLO DEL 454. Aquel cerró la VENTANA DE
     * TIEMPO en la que se guardaba con una subida en vuelo (bandera
     * `_subiendoImagen`, justo arriba). Cubría el caso «sí hay foto pero aún
     * no ha llegado». Este cubre el otro: «de verdad no hay foto». Son dos
     * fallos distintos sobre la misma línea; el 454 no tocó el `||`.
     *
     * MEDIDO ANTES DE CAMBIARLO, que era la deuda que dejé anotada:
     *  · La TIENDA (`js/app.js`) ya lo soporta: sus accesos son `if (p.image)`
     *    y `p.image || ''` (líneas 218, 272, 321, 949, 2002). Un nulo no la
     *    rompe; de hecho la línea 321 ya trata el logo como «sin foto».
     *  · Los 5 `<img src="${...image}">` del panel (1850, 3336, 3383, 4242,
     *    4316) llevan todos `onerror` que cae al logo, así que un nulo enseña
     *    el logo en vez de un icono roto.
     *  · El ÚNICO punto que sí se rompía era `pImage.value = p.image`
     *    (línea ~1893): con `null` habría escrito el texto «null» en el
     *    campo y al guardar esa palabra se habría convertido en la URL de la
     *    imagen. Corregido ahí con `|| ''`. */
    image:         document.getElementById('pImage').value.trim() || null,
    images:        _extraImages.length > 0 ? [..._extraImages] : [],
    barcode:       barcodeVal || null,
    reviews:       0,
    isNew:         false,
    /* BUILD 452 · Se guarda SIEMPRE el estado de la casilla, también cuando la
     * categoría ya es de alcohol. Así el dato queda explícito en la base y no
     * depende de que la tienda recuerde la lista de categorías. La tienda
     * aplica `categoría ∈ (las tres) OR es_alcohol`, de modo que desmarcar la
     * casilla en una categoría de alcohol NO desprotege el producto. */
    es_alcohol:    !!document.getElementById('pEsAlcohol')?.checked,
  };
  /* 494 · El alternativo se guarda SOLO si el campo existe en la página. Con
   * un admin.html viejo (sin el campo) mandar `null` BORRARÍA el código
   * alternativo que ya tuviera el producto, sin avisar. */
  if (altField) data.barcode_alt = altVal || null;   // seguridad/86

  /* 518 · COSTO (seguridad/97). Igual que el alternativo: solo si el campo
   * existe en la página, para que un admin.html viejo no BORRE el costo que
   * puso la sincronización. Vacío = sin costo. La base lo guarda aparte
   * (la tienda no lo puede leer) en la misma operación que el producto. */
  const costoField = document.getElementById('pCosto');
  let costoVal = null;
  if (costoField) {
    const cRaw = (costoField.value || '').trim();
    if (cRaw !== '') {
      costoVal = parseFloat(cRaw);
      if (!isFinite(costoVal) || costoVal < 0) {
        showAdminToast('⚠️ El costo debe ser un número igual o mayor que 0 (o déjelo vacío).', 'error');
        costoField.focus(); _unlock(); return;
      }
      costoVal = Math.round(costoVal * 100) / 100;
    }
    data.costo = costoVal;
  }

  /* 521 · AL POR MAYOR (seguridad/98). Se valida AQUÍ, antes de guardar nada,
   * para no dejar el producto guardado y el bloque al por mayor a medias.
   * Va en su propia función de la base (no dentro de admin_guardar_producto),
   * así que se guarda DESPUÉS del producto, cuando ya hay id. */
  const _bm = _leerBloqueMayor();
  if (_bm && _bm.error) {
    showAdminToast('⚠️ ' + _bm.error, 'error');
    document.getElementById(_bm.campo)?.focus(); _unlock(); return;
  }
  const _guardarMayorDe = async (prodId, antes) => {
    if (!_bm || !prodId || !_mayorCambio(antes, _bm.mayor)) return { ok: true, mayor: antes || null };
    try {
      await DB.guardarMayor(prodId, _bm.datos);
      return { ok: true, mayor: _bm.mayor };
    } catch (e) {
      return { ok: false, mayor: antes || null, msg: (e && e.message) || String(e) };
    }
  };
  /* 536 · Descripción al por mayor (seguridad/107). Solo se llama si cambió.
   * Si el campo no existe (admin.html viejo) no se toca nada. */
  const _descEl = document.getElementById('pMayorDesc');
  const _descNueva = _descEl ? _descEl.value.trim().slice(0, 500) : null;
  const _guardarDescMayorDe = async (prodId, antes) => {
    const a = antes || '';
    if (_descNueva === null || !prodId || _descNueva === a) return { ok: true, desc: a };
    try {
      await DB.guardarMayorDesc(prodId, _descNueva);
      return { ok: true, desc: _descNueva };
    } catch (e) {
      return { ok: false, desc: a, msg: (e && e.message) || String(e) };
    }
  };

  // ── El bloqueo y _unlock ya están definidos al inicio de la función ──────────

  if (editingProductId) {
    const idx = adminProducts.findIndex(p => String(p.id) === String(editingProductId));
    const updated = idx > -1 ? { ...adminProducts[idx], ...data } : { id: editingProductId, ...data };
    // Usar PATCH con solo los campos editados (data) → mucho más rápido que PUT completo
    const _mayorAntes = idx > -1 ? adminProducts[idx].mayor : null;
    const _descAntes  = idx > -1 ? (adminProducts[idx].mayorDesc || '') : '';   // 536
    DB.saveProduct(updated, data)
      .then(async saved => {
        const rm = await _guardarMayorDe(editingProductId, _mayorAntes);   // 521
        const rd = await _guardarDescMayorDe(editingProductId, _descAntes); // 536
        if (idx > -1) adminProducts[idx] = { ...updated, ...(saved || {}), mayor: rm.mayor, mayorDesc: rd.desc };
        DBCached.invalidateProducts();
        _unlock();                    // ← desbloquear ANTES de cerrar el modal
        closeProductModal();
        if (!rm.ok) showAdminToast('Producto guardado, pero NO el precio al por mayor: ' + rm.msg, 'error');
        else if (!rd.ok) showAdminToast('Producto guardado, pero NO la descripción al por mayor: ' + rd.msg, 'error');
        else showAdminToast('Producto actualizado ✅', 'success');
        requestAnimationFrame(() => {
          const sec = document.querySelector('.section-content.active')?.id;
          if (sec === 'sec-inventory') renderInventory();
          else if (sec === 'sec-productosmayor' && typeof renderProductosMayor === 'function') renderProductosMayor();   // 600
          else renderProductsTable();
        });
      })
      .catch(err => {
        const msg = _friendlyApiError(err);
        showAdminToast('Error al guardar el producto: ' + msg, 'error');
        _unlock();
      });
  } else {
    // Limpiar payload antes de POST — la API de Genspark rechaza:
    //  - campos null/undefined
    //  - arrays vacíos (images:[])
    //  - isNew (no existe en schema de products)
    //  - reviews (lo generamos en 0 pero puede causar conflicto)
    const VALID_FIELDS = new Set(['name','category','price','originalPrice','unit','stock','badge','rating','description','image','images','barcode','isNew','reviews']);
    const newProd = Object.fromEntries(
      Object.entries(data)
        .filter(([k, v]) =>
          VALID_FIELDS.has(k) &&
          v !== null &&
          v !== undefined &&
          v !== '' &&
          !(Array.isArray(v) && v.length === 0)
        )
    );
    // ── POST: Genspark usa tables/, producción usa Supabase ──────────────
    if (typeof _IS_GENSPARK !== 'undefined' && _IS_GENSPARK) {
      // ── Genspark: fetch directo a tables/products ────────────────────────
      fetch('tables/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newProd)
      })
        .then(async res => {
          if (!res.ok) {
            const txt = await res.text();
            throw new Error(`API error ${res.status}: ${txt}`);
          }
          return res.json();
        })
        .then(saved => {
          const finalProd = saved || newProd;
          if (!finalProd.created_at) finalProd.created_at = new Date().toISOString();
          adminProducts.push(finalProd);
          if (typeof _totalProductsInDB !== 'undefined') _totalProductsInDB = adminProducts.length;
          DBCached.invalidateProducts();
          _pages.products = 1;
          _unlock();
          closeProductModal();
          showAdminToast('Producto creado ✅', 'success');
          requestAnimationFrame(() => {
            const sec = document.querySelector('.section-content.active')?.id;
            if (sec === 'sec-inventory') renderInventory();
            else if (sec === 'sec-productosmayor' && typeof renderProductosMayor === 'function') renderProductosMayor();   // 600
            else renderProductsTable();
          });
        })
        .catch(err => {
          console.error('Error al crear producto:', err);
          const msg = _friendlyApiError(err);
          showAdminToast('Error al crear el producto: ' + msg, 'error');
          _unlock();
        });
    } else {
      // ── Producción/Supabase: usar DB.saveProduct ─────────────────────────
      if (costoVal !== null) newProd.costo = costoVal;   // 518
      DB.saveProduct(newProd)
        .then(async saved => {
          const finalProd = saved || newProd;
          finalProd.costo = costoVal;                      // 518 · para el margen en pantalla
          const rm = await _guardarMayorDe(finalProd.id, null);   // 521
          finalProd.mayor = rm.mayor;
          const rd = await _guardarDescMayorDe(finalProd.id, '');  // 536
          finalProd.mayorDesc = rd.desc;
          if (!finalProd.created_at) finalProd.created_at = new Date().toISOString();
          adminProducts.unshift(finalProd);
          if (typeof _totalProductsInDB !== 'undefined') _totalProductsInDB = adminProducts.length;
          DBCached.invalidateProducts();
          _pages.products = 1;
          _unlock();
          closeProductModal();
          if (!rm.ok) showAdminToast('Producto creado, pero NO el precio al por mayor: ' + rm.msg + ' — ábralo y guárdelo de nuevo.', 'error');
          else if (!rd.ok) showAdminToast('Producto creado, pero NO la descripción al por mayor: ' + rd.msg + ' — ábralo y guárdelo de nuevo.', 'error');
          else showAdminToast('Producto creado ✅', 'success');
          requestAnimationFrame(() => {
            const sec = document.querySelector('.section-content.active')?.id;
            if (sec === 'sec-inventory') renderInventory();
            else if (sec === 'sec-productosmayor' && typeof renderProductosMayor === 'function') renderProductosMayor();   // 600
            else renderProductsTable();
          });
        })
        .catch(err => {
          console.error('Error al crear producto:', err);
          const msg = _friendlyApiError(err);
          showAdminToast('Error al crear el producto: ' + msg, 'error');
          _unlock();
        });
    }
  }
}

function deleteProduct(id) {
  if (currentSession && !getRole(currentSession.role).canDeleteProducts) {
    showAdminToast('No tienes permiso para eliminar productos', 'error'); return;
  }
  if (!confirm('¿Eliminar este producto? Esta acción no se puede deshacer.')) return;
  DB.deleteProduct(id)
    .then(() => {
      adminProducts = adminProducts.filter(p => String(p.id) !== String(id));
      // Actualizar el conteo total real para el KPI del dashboard
      if (typeof _totalProductsInDB !== 'undefined' && _totalProductsInDB > 0) _totalProductsInDB--;
      DBCached.invalidateProducts();
      renderProductsTable();
      renderInventory();
      showAdminToast('Producto eliminado', 'info');
    })
    /* 🔴 BUILD 453 · ANTES ESTE `catch` ERA `.catch(() => …)` — DESCARTABA EL
     * ERROR Y MOSTRABA SIEMPRE «Error al eliminar el producto».
     *
     * Eso es exactamente el defecto que el build 416 corrigió en `_rpcStaff`:
     * un manejador que oculta la causa no protege al usuario, le impide
     * arreglar el problema. Con el 401 de la clave `anon` en pantalla salía un
     * mensaje genérico mientras la consola tenía el motivo real, y hubo que ir
     * a leer la consola para saber qué pasaba.
     *
     * Ahora los mensajes de `_ERRORES_PRODUCTO` («Tu sesión caducó. Vuelve a
     * entrar al panel.») llegan al aviso, que es donde mira el empleado. */
    .catch(err => {
      console.error('[Casa Mota] Fallo al eliminar producto:', err);
      showAdminToast(
        (err && err.message) ? err.message : 'Error al eliminar el producto',
        'error'
      );
    });
}

// saveAdminProducts() ya no hace falta (sustituida por DB.saveProduct)
function saveAdminProducts() {
  // Deprecated: cada operación ahora llama directamente a DB.saveProduct/deleteProduct
}

// ─── PEDIDOS ──────────────────────────────────────────────────────────────────

/**
 * Actualiza SOLO la fila del pedido en la tabla de fondo (sin re-renderizar todo).
 * Se usa cuando el modal ya actualizó sus propios campos via DOM directo.
 */
function _patchOrderRow(orderId) {
  // Si el modal está abierto, NO tocar la tabla de fondo — causa reflow y mueve el modal.
  // La tabla se actualizará sola cuando se cierre el modal y se llame renderOrdersTable().
  const backdrop = document.getElementById('orderModalBackdrop');
  if (backdrop && !backdrop.classList.contains('hidden')) {
    updatePendingBadge();
    return;
  }

  const o = orders.find(x => x.id === orderId);
  if (!o) return;
  const tbody = document.getElementById('ordersTbody');
  if (!tbody) return;
  const rows = tbody.querySelectorAll('tr');
  rows.forEach(row => {
    const viewBtn = row.querySelector(`[onclick="openOrderModal('${orderId}')"]`);
    if (!viewBtn) return;
    const cells = row.querySelectorAll('td');
    if (cells[4]) cells[4].innerHTML = `<strong>RD$ ${fmt$(o.total)}</strong>`;
    if (cells[3]) cells[3].textContent = `${o.productLines ? o.productLines.length : o.items} productos`;
  });
  updatePendingBadge();
}

function renderOrdersTable() {
  const q      = document.getElementById('orderSearch')?.value || '';
  const status = document.getElementById('orderStatusFilter')?.value || '';
  const canal  = document.getElementById('orderCanalFilter')?.value || '';   // 523

  let list = orders.filter(o => {
    // BUILD 399: por palabras sueltas. Se añaden id y teléfono al texto
    // buscable para poder localizar un pedido por cualquiera de los dos.
    const matchQ = _admBuscar(q, o.customer, o.id, o.email, o.phone);
    const matchS = !status || o.status === status;
    const matchC = !canal || (canal === 'mayor' ? !!o.esMayor : !o.esMayor);
    return matchQ && matchS && matchC;
  });

  // Ordenar por fecha más reciente primero (formato DD/MM/YYYY HH:MM)
  list.sort((a, b) => {
    const parseDate = d => {
      if (!d) return 0;
      // Soporta "DD/MM/YYYY HH:MM" y timestamps numéricos
      if (typeof d === 'number') return d;
      const [datePart, timePart = '00:00'] = d.split(' ');
      const [dd, mm, yyyy] = datePart.split('/');
      const [hh, mi] = timePart.split(':');
      return new Date(yyyy, mm - 1, dd, hh, mi).getTime();
    };
    return parseDate(b.date) - parseDate(a.date); // más reciente primero
  });

  const total = list.length;
  const pg    = _pages.orders;
  const start = (pg - 1) * PAGE_SIZE;
  const page  = list.slice(start, start + PAGE_SIZE);
  const from  = total === 0 ? 0 : start + 1;
  const to    = Math.min(start + PAGE_SIZE, total);

  document.getElementById('orderCount').textContent =
    total === 0 ? 'Sin resultados' : `${from}–${to} de ${total} pedido${total !== 1 ? 's' : ''}`;

  // BUILD 399: aviso visible en lugar de una tabla en blanco.
  if (total === 0) {
    _admSinResultados('ordersTbody', !!q.trim(), 'No se encontraron pedidos');
    _renderPaginator('ordersPaginator', 1, 0, 'orders', 'ordersTable');
    return;
  }

  document.getElementById('ordersTbody').innerHTML = page.map(o => {
    const sourceBadge = o.source === 'tienda'
      ? `<span style="font-size:.68rem;background:#dbeafe;color:#1d4ed8;padding:2px 7px;border-radius:10px;font-weight:700;margin-left:4px"><i class="fas fa-store"></i> Tienda</span>`
      : '';
    // 523 · pedido al por mayor (seguridad/99-100)
    const mayorBadge = o.esMayor
      ? `<span class="myr-badge" title="Pedido al por mayor"><i class="fas fa-boxes-stacked"></i> MAYOR</span>`
      : '';
    return `
    <tr${o.source==='tienda' ? ' style="background:rgba(29,78,216,.03)"' : ''}>
      <td><strong>#${o.order_number || o.id}</strong>${sourceBadge}${mayorBadge}</td>
      <td>${o.customer}</td>
      <td>${o.email}</td>
      <td>${o.items} productos</td>
      <td><strong>RD$ ${fmt$(o.total)}</strong></td>
      <td><span class="status-pill status-${o.status}">${ucFirst(o.status)}</span></td>
      <td>${o.date}</td>
      <td>
        <div class="action-btns">
          <button class="action-btn action-btn-view" onclick="openOrderModal('${o.id}')" title="Ver detalle"><i class="fas fa-eye"></i></button>
          <button class="action-btn" style="background:linear-gradient(135deg,#1565c0,#42a5f5);color:#fff" onclick="printOrderPDF('${o.id}')" title="Imprimir PDF"><i class="fas fa-file-pdf"></i></button>
          <button class="action-btn action-btn-del"  onclick="deleteOrder('${o.id}')" title="Eliminar"><i class="fas fa-trash"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('');

  _renderPaginator('ordersPaginator', pg, total, 'orders', 'ordersTable');
}

function openOrderModal(id) {
  const o = orders.find(x => String(x.id) === String(id));
  if (!o) return;
  editingOrderId = id;
  document.getElementById('orderModalTitle').textContent = `Pedido #${o.order_number || o.id} — ${o.customer}`;

  _renderOrderModalProducts(o);
  _toggleDriverRequired();   // pinta el aviso si el estado ya exige repartidor

  document.getElementById('orderModalBackdrop').classList.remove('hidden');
  // Bloquear scroll del body para evitar reflow que resetea el scroll del modal
  document.body.style.overflow = 'hidden';
}

// ── Renderiza (o re-renderiza) la sección de productos + resto del modal ──────
function _renderOrderModalProducts(o) {
  /* 523 · Un pedido AL POR MAYOR no se edita aquí: el editor recalcula con
   * el precio de la TIENDA, y la base lo rechaza (PEDIDO_MAYOR_LINEAS). Se
   * muestra en solo lectura con su propio aviso. */
  const isPending = o.status === 'pendiente' && !o.esMayor;
  const lines     = o.productLines || [];
  const subtotal  = lines.reduce((s, l) => s + l.subtotal, 0);

  // ── Filas de productos ────────────────────────────────────────────────────
  const productRowsHTML = lines.length > 0
    ? lines.map((l, idx) => {
        const stockAvail = _getProductStock(l.productId);
        if (isPending) {
          // Fila editable: controles de cantidad + botón eliminar
          const hasSust   = 'sustitucion' in l;
          const sustBadge = !hasSust ? '' : l.sustitucion
            ? `<span class="sust-badge sust-badge--yes" title="Cliente autorizó sustituir"><i class="fas fa-shuffle"></i> Sustituible</span>`
            : `<span class="sust-badge sust-badge--no" title="No autorizado"><i class="fas fa-ban"></i> No sustituir</span>`;
          return `
            <tr class="order-prod-row" id="opr-${idx}">
              <td>
                <div style="display:flex;align-items:center;gap:10px">
                  <img src="${l.image}" alt="${l.name}"
                       onerror="this.src='images/logo-casamota.png'"
                       style="width:44px;height:44px;border-radius:8px;object-fit:cover;border:1px solid #eee;flex-shrink:0" />
                  <div>
                    <div style="font-weight:600;font-size:.9rem">${l.name}</div>
                    <div style="font-size:.75rem;color:#888;text-transform:capitalize">${catLabel(l.category)} · ${l.unit}</div>
                    <div style="font-size:.7rem;color:#aaa;margin-top:2px">Stock disp.: <b>${stockAvail + l.cantidad}</b></div>
                    ${sustBadge ? `<div style="margin-top:4px">${sustBadge}</div>` : ''}
                  </div>
                </div>
              </td>
              <td style="text-align:center">
                <div class="opd-qty-ctrl">
                  <button class="opd-qty-btn" onclick="orderLineQty(${idx},-1)" title="Disminuir">
                    <i class="fas fa-minus"></i>
                  </button>
                  <input class="opd-qty-input" type="number" min="1" max="${stockAvail + l.cantidad}"
                         value="${l.cantidad}" id="opd-qty-${idx}"
                         onchange="orderLineQtySet(${idx}, this.value)"
                         onclick="this.select()" />
                  <button class="opd-qty-btn" onclick="orderLineQty(${idx},+1)" title="Aumentar">
                    <i class="fas fa-plus"></i>
                  </button>
                </div>
              </td>
              <td style="text-align:right;white-space:nowrap">
                RD$ ${fmt$(l.price)}
              </td>
              <td style="text-align:right;white-space:nowrap;font-weight:700;color:var(--green)" id="opd-sub-${idx}">
                RD$ ${fmt$(l.subtotal)}
              </td>
              <td style="text-align:center;width:44px">
                <button class="opd-del-btn" onclick="orderLineRemove(${idx})" title="Eliminar producto del pedido">
                  <i class="fas fa-trash"></i>
                </button>
              </td>
            </tr>`;
        } else {
          // Fila de sólo lectura (cualquier otro estado)
          const hasSustRO   = 'sustitucion' in l;
          const sustBadgeRO = !hasSustRO ? '' : l.sustitucion
            ? `<span class="sust-badge sust-badge--yes"><i class="fas fa-shuffle"></i> Sustituible</span>`
            : `<span class="sust-badge sust-badge--no"><i class="fas fa-ban"></i> No sustituir</span>`;
          return `
            <tr class="order-prod-row">
              <td>
                <div style="display:flex;align-items:center;gap:10px">
                  <img src="${l.image}" alt="${l.name}"
                       onerror="this.src='images/logo-casamota.png'"
                       style="width:44px;height:44px;border-radius:8px;object-fit:cover;border:1px solid #eee;flex-shrink:0" />
                  <div>
                    <div style="font-weight:600;font-size:.9rem">${l.name}</div>
                    <div style="font-size:.75rem;color:#888;text-transform:capitalize">${catLabel(l.category)} · ${l.unit}</div>
                    ${sustBadgeRO ? `<div style="margin-top:4px">${sustBadgeRO}</div>` : ''}
                  </div>
                </div>
              </td>
              <td style="text-align:center">
                <span class="order-qty-badge">${l.cantidad}</span>
              </td>
              <td style="text-align:right;white-space:nowrap">
                RD$ ${fmt$(l.price)}
              </td>
              <td style="text-align:right;white-space:nowrap;font-weight:700;color:var(--green)">
                RD$ ${fmt$(l.subtotal)}
              </td>
            </tr>`;
        }
      }).join('')
    : `<tr><td colspan="${isPending?5:4}" style="text-align:center;color:#aaa;padding:20px">Sin detalle de productos disponible</td></tr>`;

  // Banner de aviso editable
  const editBanner = isPending ? `
    <div class="opd-edit-banner">
      <i class="fas fa-pen-to-square"></i>
      <span>Pedido <b>pendiente</b> — puedes ajustar cantidades o eliminar productos. Los cambios afectan el inventario y el total del pedido.</span>
    </div>` : (o.esMayor ? `
    <div class="opd-edit-banner myr-banner">
      <i class="fas fa-boxes-stacked"></i>
      <span>Pedido <b>al por mayor</b> — precios al por mayor y no descuenta inventario. Sus productos no se cambian aquí (si hace falta, cancélalo y toma uno nuevo); sí puedes cambiar el estado, el repartidor y las notas.</span>
    </div>` : '');

  // Cabecera de tabla (columna extra de acciones si es editable)
  const thActions = isPending ? `<th style="width:44px"></th>` : '';

  document.getElementById('orderModalBody').innerHTML = `

    <!-- INFO DEL CLIENTE -->
    <div class="order-customer-banner">
      <div class="order-customer-avatar">${o.customer.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase()}</div>
      <div class="order-customer-info">
        <div class="order-customer-name">${o.customer}</div>
        <div class="order-customer-meta">
          <span><i class="fas fa-envelope"></i> ${o.email}</span>
          <span><i class="fas fa-phone"></i> ${o.phone}</span>
          <span><i class="fas fa-calendar"></i> ${o.date}</span>
        </div>
      </div>
      <span class="status-pill status-${o.status}" style="margin-left:auto;align-self:flex-start">${ucFirst(o.status)}</span>
    </div>

    <!-- DIRECCIÓN -->
    <div class="order-address-row">
      <i class="fas fa-location-dot"></i>
      ${(()=>{
        const cl   = customers.find(c=>c.id===o.clientId||c.email===o.email);
        const city = o.city || cl?.city || '';
        const addr = [o.address, city].filter(Boolean).join(', ') || 'Sin dirección registrada';
        const mapBtn = cl&&cl.mapLink ? `<a href="${cl.mapLink}" target="_blank" rel="noopener" class="btn-map-link" style="margin-left:auto;font-size:.75rem"><i class="fas fa-map-location-dot"></i> Ver en Maps</a>` : '';
        return `<span>${addr}</span>${mapBtn}`;
      })()}
    </div>

    <!-- BANNER EDICIÓN -->
    ${editBanner}

    <!-- TABLA DE PRODUCTOS -->
    <div class="order-products-section">
      <div class="order-section-title">
        <i class="fas fa-cart-shopping"></i>
        Productos del pedido
        <span class="order-items-count" id="opd-items-count">${lines.length} artículo${lines.length!==1?'s':''}</span>
      </div>
      <div class="order-products-table-wrap">
        <table class="order-products-table">
          <thead>
            <tr>
              <th>Producto</th>
              <th style="text-align:center">Cant.</th>
              <th style="text-align:right">Precio unit.</th>
              <th style="text-align:right">Subtotal</th>
              ${thActions}
            </tr>
          </thead>
          <tbody id="opd-tbody">${productRowsHTML}</tbody>
        </table>
      </div>
      ${(()=>{
        const _sub  = lines.reduce((s,l) => s + (Number(l.subtotal)||(Number(l.price)*Number(l.cantidad||1))), 0);
        const _ship = Number(o.shipping || 0);
        const _desc = Number(o.descuento || 0);
        const _cup  = o.cuponUsado || '';
        return `
        <div class="opd-totals-box">
          <div class="opd-totals-row">
            <span>Subtotal:</span>
            <span>RD$ ${fmt$(_sub)}</span>
          </div>
          <div class="opd-totals-row">
            <span>Envío:</span>
            <span style="color:${_ship===0?'#1a7c3e':'#555'}">${_ship===0?'<strong>¡Gratis!</strong>':'RD$ '+fmt$(_ship)}</span>
          </div>
          ${_desc > 0 ? `
          <div class="opd-totals-row" style="color:#1a7c3e;font-weight:600">
            <span><i class="fas fa-tag"></i> Descuento${_cup ? ` (${_cup})` : ''}:</span>
            <span>- RD$ ${fmt$(_desc)}</span>
          </div>` : ''}
          <div class="opd-totals-row opd-totals-total">
            <span>Total del pedido:</span>
            <span id="opd-total-cell">RD$ ${fmt$(o.total)}</span>
          </div>
        </div>`;
      })()}
    </div>

    <!-- MÉTODO DE PAGO -->
    ${o.payMethodLabel ? `
    <div style="display:flex;align-items:center;gap:10px;background:#f0faf4;border:1px solid #b2dfcc;border-radius:10px;padding:10px 14px;margin-bottom:4px">
      <div style="width:36px;height:36px;border-radius:9px;background:#1a7c3e22;display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <i class="fas fa-${o.payMethod==='efectivo'?'money-bill-wave':o.payMethod&&o.payMethod.includes('tarjeta')?'credit-card':'building-columns'}" style="color:#1a7c3e;font-size:1rem"></i>
      </div>
      <div>
        <div style="font-size:.72rem;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:.4px">Método de pago</div>
        <div style="font-size:.92rem;font-weight:700;color:#1a1a2e">${o.payMethodLabel}</div>
      </div>
    </div>` : ''}

    <!-- COMPROBANTE FISCAL -->
    ${o.fiscalSolicitado ? `
    <div style="display:flex;align-items:center;gap:10px;background:#fff8e1;border:1px solid #ffe082;border-radius:10px;padding:10px 14px;margin-bottom:4px">
      <div style="width:36px;height:36px;border-radius:9px;background:#fff3cd;display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <i class="fas fa-file-invoice" style="color:#f9a825;font-size:1rem"></i>
      </div>
      <div>
        <div style="font-size:.72rem;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:.4px">Comprobante Fiscal (NCF)</div>
        <div style="font-size:.92rem;font-weight:700;color:#1a1a2e">${o.fiscalNombre || '—'}</div>
        <div style="font-size:.82rem;color:#555">RNC / Cédula: <strong>${o.fiscalRNC || '—'}</strong></div>
      </div>
    </div>` : ''}

    <!-- CAMBIAR ESTADO -->
    <div class="order-status-section">
      <div class="order-section-title"><i class="fas fa-rotate"></i> Actualizar estado del pedido</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <select class="form-input" id="orderStatusEdit" style="max-width:240px" onchange="_toggleDriverRequired()">
          <option value="pendiente"  ${o.status==='pendiente' ?'selected':''}>⏳ Pendiente</option>
          <option value="procesando" ${o.status==='procesando'?'selected':''}>⚙️ Procesando</option>
          <option value="enviado"    ${o.status==='enviado'   ?'selected':''}>🚚 Enviado</option>
          <option value="entregado"  ${o.status==='entregado' ?'selected':''}>✅ Entregado</option>
          <option value="cancelado"  ${o.status==='cancelado' ?'selected':''}>❌ Cancelado</option>
        </select>
        <div style="font-size:.8rem;color:#888">El cliente será notificado al cambiar el estado.</div>
      </div>

      <!-- REPARTIDOR ASIGNADO — sin esto los KPIs de Repartidores quedan siempre en 0 -->
      <div style="margin-top:14px">
        <label for="orderDriverEdit" style="font-size:.8rem;font-weight:600;color:#888;text-transform:uppercase;letter-spacing:.4px">
          <i class="fas fa-motorcycle"></i> Repartidor asignado
        </label>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:6px">
          <select class="form-input" id="orderDriverEdit" style="max-width:300px" onchange="_toggleDriverRequired()">
            <option value="">— Selecciona un repartidor —</option>
            ${(typeof drivers !== 'undefined' ? drivers : [])
              .filter(d => d.status !== 'inactivo')
              .map(d => `<option value="${d.id}" ${String(o.driverId||'') === String(d.id) ? 'selected' : ''}>${d.name}${d.zone ? ' · ' + d.zone : ''}</option>`)
              .join('')}
            <option value="_retiro" ${o.driverId === '_retiro' ? 'selected' : ''}>🏬 Retiro en tienda (sin repartidor)</option>
          </select>
          <div id="orderDriverHint" style="font-size:.8rem;color:#888"></div>
        </div>
      </div>
    </div>

    <!-- NOTAS INTERNAS -->
    <div class="form-group" style="margin-top:16px">
      <label style="font-size:.8rem;font-weight:600;color:#888;text-transform:uppercase;letter-spacing:.4px">
        <i class="fas fa-note-sticky"></i> Notas internas (opcional)
      </label>
      <textarea class="form-input form-textarea" id="orderNotes" rows="2"
                placeholder="Instrucciones de entrega, observaciones…"
                style="margin-top:6px">${o.notes || ''}</textarea>
    </div>`;
}

/**
 * Marca visualmente si el repartidor es obligatorio según el estado elegido.
 * «Enviado» y «Entregado» exigen saber QUIÉN lo llevó: es el dato que alimenta
 * las columnas Asignados / Entregados / Pendientes de la pantalla Repartidores.
 */
function _toggleDriverRequired() {
  const st   = document.getElementById('orderStatusEdit')?.value;
  const sel  = document.getElementById('orderDriverEdit');
  const hint = document.getElementById('orderDriverHint');
  if (!sel || !hint) return;

  const obligatorio = (st === 'enviado' || st === 'entregado');
  if (obligatorio && !sel.value) {
    hint.innerHTML = '<span style="color:#e65100;font-weight:700">⚠️ Obligatorio para «Enviado» y «Entregado»</span>';
    sel.style.borderColor = '#f57c00';
  } else if (obligatorio) {
    hint.innerHTML = '<span style="color:#1a7c3e;font-weight:600">✓ Asignado</span>';
    sel.style.borderColor = '';
  } else {
    hint.textContent = 'Opcional en este estado.';
    sel.style.borderColor = '';
  }
}

// ── Helper: stock actual de un producto en adminProducts (en memoria) ─────────
//
// 🔴 BUILD 411 · AQUÍ ESTABA EL «SIN STOCK DISPONIBLE» CON 1000 UNIDADES.
//
// Antes: `adminProducts.find(x => Number(x.id) === Number(productId))`.
//
// LOS ids DE PRODUCTO SON UUID, o sea TEXTO:
//     "9cee8fdd-7ece-4014-8c13-0b4dde509dd3"
// Y `Number("9cee8fdd-…")` no da un número: da **NaN**.
//
// El detalle que lo hacía invisible: en JavaScript **`NaN === NaN` es `false`**.
// Así que la comparación fallaba SIEMPRE, para CUALQUIER producto — no era un
// caso raro de un artículo concreto. `.find()` no encontraba nunca nada y esta
// función devolvía `0` a secas, con lo que el panel creía que TODO el catálogo
// estaba agotado.
//
// Por qué el modal mostraba «Stock disp.: 1» en vez de 0: la plantilla pinta
// `stockAvail + l.cantidad` (línea ~2671), o sea `0 + 1`. Ese «1» venía de la
// cantidad del pedido, no del inventario. El inventario real era 1000.
//
// MEDIDO contra la base real antes de tocar nada:
//     id = "9cee8fdd-…"  ·  typeof "string"  ·  Number(id) = NaN
//     Number(id) === Number(id)  →  false   🔴
//     String(id) === String(id)  →  true    ✅
//     «Maní Salado Clásico Planters» · stock real en la base: 1000
//
// Se compara con `String()` porque abarca los dos mundos: los UUID actuales y
// los ids numéricos de los pedidos antiguos (`String(7) === String("7")`).
function _getProductStock(productId) {
  const p = adminProducts.find(x => String(x.id) === String(productId));
  return p ? (p.stock || 0) : 0;
}

// ── Cambiar cantidad de una línea en el modal (botones +/−) ──────────────────
function orderLineQty(lineIdx, delta) {
  const o = orders.find(x => x.id === editingOrderId);
  if (!o || o.status !== 'pendiente') return;
  const line = o.productLines[lineIdx];
  if (!line) return;

  const newQty = line.cantidad + delta;

  if (newQty <= 0) {
    // Misma lógica que eliminar
    orderLineRemove(lineIdx);
    return;
  }

  _guardarLineasPedido(o, lineIdx, newQty);
}

/* SEGURIDAD 95 · Cambiar la cantidad de una línea la hace LA BASE
 * (`admin_editar_lineas_pedido`): comprueba el stock con la fila bloqueada,
 * mueve solo la diferencia y recalcula importes, todo en una operación. Antes
 * eran dos llamadas sueltas (stock y pedido) con la clave publicada: si una
 * fallaba, quedaban descuadrados. Si no hay stock, no se acepta (decisión A)
 * y la pantalla vuelve a la cantidad anterior. Los elementos que se repintan
 * son los mismos de antes: la pantalla no cambia. */
let _guardandoLineas = false;
async function _guardarLineasPedido(o, lineIdx, newQty) {
  if (_guardandoLineas) return;
  _guardandoLineas = true;
  const line   = o.productLines[lineIdx];
  const antes  = line.cantidad;
  const lineas = o.productLines.map((l, i) => ({ productId: l.productId, cantidad: i === lineIdx ? newQty : l.cantidad }));
  const input  = document.getElementById(`opd-qty-${lineIdx}`);
  try {
    const saved = await DB.editarLineasPedido(o.id, lineas);
    const lin   = (saved?.productLines || []).find(l => String(l.productId) === String(line.productId));
    _reflejarStockLocal(line.productId, -(newQty - antes));
    line.cantidad = newQty;
    line.subtotal = lin ? Number(lin.subtotal) : parseFloat((line.price * newQty).toFixed(2));
    if (saved) { o.total = saved.total; o.subtotal = saved.subtotal; }
    DBCached.invalidateOrders();

    const _mb1 = document.getElementById('orderModalBody');
    const _st1 = _mb1 ? _mb1.scrollTop : 0;
    const subEl  = document.getElementById(`opd-sub-${lineIdx}`);
    const minBtn = document.querySelector(`#opr-${lineIdx} .opd-qty-btn`);
    if (input)  input.value = newQty;
    if (subEl)  subEl.textContent = `RD$ ${fmt$(line.subtotal)}`;
    if (minBtn) minBtn.innerHTML = `<i class="fas fa-minus"></i>`;
    const totalCell = document.getElementById('opd-total-cell');
    if (totalCell) totalCell.textContent = `RD$ ${fmt$(o.total)}`;
    if (_mb1) requestAnimationFrame(() => { _mb1.scrollTop = _st1; });
    _patchOrderRow(editingOrderId);
  } catch (e) {
    if (input) input.value = antes;   // la base no aceptó: se vuelve a lo guardado
    showAdminToast(e?.message || 'No se pudo cambiar la cantidad', 'warning');
  } finally {
    _guardandoLineas = false;
  }
}

// Refleja en la memoria del panel el stock que acaba de mover la base.
function _reflejarStockLocal(productId, delta) {
  const p = adminProducts.find(x => String(x.id) === String(productId));
  if (p) p.stock = Math.max(0, (Number(p.stock) || 0) + delta);
  DBCached.invalidateProducts();
}

// ── Cambiar cantidad via input directo ────────────────────────────────────────
function orderLineQtySet(lineIdx, rawVal) {
  const o = orders.find(x => x.id === editingOrderId);
  if (!o || o.status !== 'pendiente') return;
  const line = o.productLines[lineIdx];
  if (!line) return;

  const newQty = Math.max(1, parseInt(rawVal, 10) || 1);
  const diff   = newQty - line.cantidad; // positivo = aumenta, negativo = disminuye

  if (diff === 0) return;

  _guardarLineasPedido(o, lineIdx, newQty);   // SEGURIDAD 95 · ver arriba
}

// ── Eliminar una línea de producto del pedido ─────────────────────────────────
function orderLineRemove(lineIdx) {
  const o = orders.find(x => x.id === editingOrderId);
  if (!o || o.status !== 'pendiente') return;
  if (o.productLines.length <= 1) {
    showAdminToast('No puedes eliminar el único producto. Cancela el pedido si es necesario.', 'warning');
    return;
  }
  const line = o.productLines[lineIdx];
  if (!line) return;

  if (!confirm(`¿Eliminar "${line.name}" del pedido?`)) return;

  // SEGURIDAD 95 · la base quita la línea, repone su stock y recalcula, en
  // una sola operación. Antes el aviso «Stock repuesto» salía aunque fallara.
  const lineas = o.productLines.filter((_, i) => i !== lineIdx)
                   .map(l => ({ productId: l.productId, cantidad: l.cantidad }));
  DB.editarLineasPedido(o.id, lineas)
    .then(saved => {
      _reflejarStockLocal(line.productId, line.cantidad);
      o.productLines.splice(lineIdx, 1);
      if (saved) { o.total = saved.total; o.subtotal = saved.subtotal; }
      DBCached.invalidateOrders();
      showAdminToast(`"${line.name}" eliminado del pedido. Stock repuesto.`, 'info');
      _renderOrderModalProducts(o);
      _patchOrderRow(editingOrderId);
    })
    .catch(e => showAdminToast(e?.message || 'No se pudo quitar el producto', 'error'));
}

function closeOrderModal() {
  _savingOrderStatus = false;
  const prevId = editingOrderId;
  document.getElementById('orderModalBackdrop').classList.add('hidden');
  editingOrderId = null;
  document.body.style.overflow = '';
  // Ahora sí actualizamos la tabla de fondo sin interferir con el modal
  if (prevId) {
    const o = orders.find(x => x.id === prevId);
    if (o) {
      const tbody = document.getElementById('ordersTbody');
      if (tbody) {
        const rows = tbody.querySelectorAll('tr');
        rows.forEach(row => {
          const viewBtn = row.querySelector(`[onclick="openOrderModal('${prevId}')"]`);
          if (!viewBtn) return;
          const cells = row.querySelectorAll('td');
          if (cells[4]) cells[4].innerHTML = `<strong>RD$ ${fmt$(o.total)}</strong>`;
          if (cells[3]) cells[3].textContent = `${o.productLines ? o.productLines.length : o.items} productos`;
        });
      }
    }
    updatePendingBadge();
  }
}

// SEGURIDAD 95 · `restoreStock` borrada: al cancelar o mandar a la papelera,
// el stock lo repone la base dentro de admin_guardar_pedido / admin_borrar_pedido.

let _savingOrderStatus = false;
function saveOrderStatus() {
  if (_savingOrderStatus) return;
  if (!editingOrderId) return;
  _savingOrderStatus = true;
  const _btnOS = document.querySelector('#orderModalBackdrop .btn-primary[onclick="saveOrderStatus()"]');
  if (_btnOS) { _btnOS.disabled = true; _btnOS.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }
  const _unlockOS = () => {
    _savingOrderStatus = false;
    if (_btnOS) { _btnOS.disabled = false; _btnOS.innerHTML = '<i class="fas fa-save"></i> Actualizar estado'; }
  };
  const newStatus = document.getElementById('orderStatusEdit').value;
  const notes     = document.getElementById('orderNotes')?.value || '';

  // ── Repartidor obligatorio en «enviado» y «entregado» ─────────────────────
  // Sin este dato, las columnas Asignados/Entregados/Pendientes de la pantalla
  // Repartidores se quedan permanentemente en 0.
  const driverSel = document.getElementById('orderDriverEdit');
  const driverVal = driverSel ? driverSel.value : '';
  if ((newStatus === 'enviado' || newStatus === 'entregado') && !driverVal) {
    showAdminToast(`⚠️ Indica qué repartidor lo llevó antes de marcarlo como «${newStatus}»`, 'warn');
    _toggleDriverRequired();
    driverSel?.focus();
    _unlockOS();
    return;
  }

  const idx = orders.findIndex(o => o.id === editingOrderId);
  if (idx === -1) { _unlockOS(); return; }   // antes salía sin desbloquear el botón

  const order      = orders[idx];
  const prevStatus = order.status;

  /* SEGURIDAD 95 · El STOCK al cancelar o reactivar lo mueve la base dentro de
   * `admin_guardar_pedido`, en la misma operación que cambia el estado. Si al
   * reactivar no hay stock, la base lo rechaza (decisión A) y no se cambia nada.
   *
   * Por eso los PUNTOS se aplican ahora DESPUÉS de que la base confirme
   * (`_efectosPuntos`, llamada en el `.then`). Antes iban primero: si el
   * guardado fallaba, los puntos ya se habían movido para un cambio de estado
   * que nunca ocurrió. */
  const _efectosPuntos = () => {
  // ── Puntos de fidelización ────────────────────────────────────────────────
  // Caso A: pedido pasa a ENTREGADO → acumular puntos al cliente
  if (newStatus === 'entregado' && prevStatus !== 'entregado') {
    /* BUILD 426b · decisión A: sobre lo pagado de bolsillo, no sobre el total
     * ya rebajado por el canje. Ver `baseParaPuntos` para el razonamiento. */
    const base = baseParaPuntos(order);
    const pts  = calcPoints(base);
    if (pts > 0) {
      // Buscar cliente por email o por clientId
      const cust = customers.find(c =>
        c.id === order.clientId || c.email === order.email
      );
      if (cust) {
        addPointsToCustomer(cust.id, pts,
          `🛒 Pedido #${order.order_number || order.id} entregado (RD$ ${fmt$(base)})`,
          order.id
        );
        showAdminToast(`+${pts} puntos acreditados a ${cust.name}`, 'success');
      }
    }
  }
  /* 🔴 BUILD 426a · Caso C: se CANCELA el pedido → devolver los puntos canjeados
   *
   * Decisión 6 del dueño: si el pedido no se entrega, el cliente recupera los
   * puntos que gastó en él.
   *
   * POR QUÉ VA AQUÍ Y NO EN EL CASO B: los puntos GANADOS se acreditan al
   * entregar (caso A) y se retiran al revertir la entrega (caso B). Los puntos
   * CANJEADOS son otra cosa: se gastaron al hacer el pedido, mucho antes de
   * entregarlo. Un pedido puede cancelarse sin haber estado nunca entregado, y
   * en ese caso el caso B no se ejecuta jamás. Meter la devolución ahí dejaría
   * sin reintegro justo el escenario más común: cancelar un pedido pendiente.
   *
   * POR QUÉ NO SE COMPRUEBA ANTES SI EL PEDIDO TUVO CANJE: la RPC ya lo hace y
   * responde `devueltos: 0` sin tocar nada. Repetir la comprobación aquí con
   * los datos del navegador significaría fiarse de una copia que puede estar
   * vieja. Además la RPC es idempotente (`puntosDevueltos`), así que un doble
   * clic o un cambio de estado repetido no regala puntos dos veces.
   *
   * NO se usa `await`: `saveOrderStatus` no es asíncrona y convertirla movería
   * mucho más de lo que este build debe tocar. El fallo se registra y se avisa,
   * pero no se traga en silencio — que es como se perdieron datos en el 423d. */
  if (newStatus === 'cancelado' && prevStatus !== 'cancelado') {
    DB.devolverPuntosCanje(order.id)
      .then(res => {
        if (res && res.devueltos > 0) {
          const cust = customers.find(c =>
            c.id === order.clientId || c.email === order.email
          );
          const quien = cust ? cust.name : 'el cliente';
          showAdminToast(
            `↩️ Se devolvieron ${res.devueltos} puntos a ${quien}`, 'success');

          /* Refrescar el saldo en memoria. Mismo patrón que la línea 814: la
           * base ya recalculó puntos y nivel, así que se relee en vez de
           * intentar reproducir la cuenta aquí y arriesgar que difieran. */
          if (DB.getCustomers) {
            DB.getCustomers()
              .then(list => { if (list && list.length) { customers = list; renderCustomers(); } })
              .catch(() => {});
          }
        }
      })
      .catch(err => {
        console.error('[426a] No se pudieron devolver los puntos del canje:', err);
        showAdminToast(
          'El pedido se canceló, pero NO se pudieron devolver los puntos ' +
          'canjeados. Revísalo en la ficha del cliente.', 'error');
      });
  }

  // Caso B: se revierte un pedido entregado → descontar puntos
  if (prevStatus === 'entregado' && newStatus !== 'entregado') {
    /* 🔴 BUILD 426b · LA MISMA BASE QUE EL CASO A, OBLIGATORIAMENTE.
     * Si se acreditara sobre `baseParaPuntos` y se reversara sobre
     * `order.total`, cada reversión de un pedido con canje dejaría un saldo
     * descuadrado —puntos regalados o robados— que nadie notaría hasta que un
     * cliente reclamara. Estas dos ramas SIEMPRE se cambian juntas. */
    const pts = calcPoints(baseParaPuntos(order));
    if (pts > 0) {
      const cust = customers.find(c =>
        c.id === order.clientId || c.email === order.email
      );
      if (cust) {
        addPointsToCustomer(cust.id, -pts,
          `↩️ Pedido #${order.order_number || order.id} revertido de entregado`,
          order.id
        );
      }
    }
  }
  };   // fin de _efectosPuntos
  // ─────────────────────────────────────────────────────────────────────────

  // Guardar el repartidor. Cadena vacía → null, para no ensuciar la columna.
  // El valor '_retiro' se envía tal cual: _orderToSupa() (js/api.js) lo traduce
  // a deliveryType='retiro' y pone driverId=null, porque desde el build 378 la
  // columna es UUID con clave ajena y no acepta valores inventados.
  // SEGURIDAD 95 · se manda una copia; la memoria solo cambia si la base acepta.
  const _cambios = { ...orders[idx], status: newStatus, notes };
  if (driverSel) _cambios.driverId = driverVal || null;

  DB.updateOrder(orders[idx].id, _cambios)
    .then(() => {
      orders[idx].status = newStatus;
      orders[idx].notes  = notes;
      if (driverSel) orders[idx].driverId = driverVal || null;
      // El stock que acaba de mover la base, reflejado en la memoria del panel
      const _signo = (newStatus === 'cancelado' && prevStatus !== 'cancelado') ?  1
                   : (prevStatus === 'cancelado' && newStatus !== 'cancelado') ? -1 : 0;
      // 523 · un pedido al por mayor nunca movió stock: no se refleja nada.
      if (_signo && !order.esMayor) {
        (order.productLines || []).forEach(l => _reflejarStockLocal(l.productId, _signo * (Number(l.cantidad) || 0)));
        showAdminToast(_signo > 0 ? 'Stock repuesto al inventario por cancelación' : 'Stock descontado de nuevo al reactivar', 'info');
      }
      /* 523 · Un mayorista no es un cliente de la tienda: sin puntos. Además su
       * pedido no lleva correo ni clientId, y la búsqueda por correo vacío
       * podría acreditar puntos a un cliente cualquiera sin correo. */
      if (!order.esMayor) _efectosPuntos();
      DBCached.invalidateOrders();
      renderOrdersTable();
      renderInventory();
      updatePendingBadge();
      // Refrescar los KPIs de Repartidores si esa vista está montada
      if (typeof renderDrivers === 'function' && document.getElementById('driversTbody')) {
        try { renderDrivers(); } catch (_) {}
      }
      _unlockOS();
      closeOrderModal();
      showAdminToast('Pedido actualizado correctamente', 'success');
      // ── Notificación automática al cliente ──────────────────────
      if (newStatus !== prevStatus && !order.esMayor && typeof sendOrderStatusNotification === 'function') {
        sendOrderStatusNotification(orders[idx], newStatus);
      }
    })
    // SEGURIDAD 95 · se muestra el motivo real (p. ej. «No hay stock… quedan 2»).
    .catch(err => { _unlockOS(); showAdminToast('No se guardó el pedido: ' + (err?.message || 'error'), 'error'); });
}

function deleteOrder(id) {
  if (!confirm('¿Eliminar este pedido?')) return;
  // Normalizar a string para comparaciones seguras
  const sid   = String(id);
  const order = orders.find(o => String(o.id) === sid);
  /* SEGURIDAD 95 · Lo hace la base (`admin_borrar_pedido`): si el pedido
   * estaba activo lo cancela de verdad —repone stock, resta los contadores del
   * cliente, le devuelve los puntos canjeados— y le AVISA de que fue
   * cancelado. Si estaba entregado, no repone stock: la mercancía ya salió.
   * Antes el stock se reponía desde aquí, también en pedidos entregados. */
  DB.deleteOrder(sid)
    .then(() => {
      const st = order ? String(order.status || '') : '';
      if (order && st !== 'cancelado' && st !== 'entregado') {
        (order.productLines || []).forEach(l => _reflejarStockLocal(l.productId, Number(l.cantidad) || 0));
        showAdminToast('Stock repuesto y cliente avisado de la cancelación', 'info');
      }
      orders = orders.filter(o => String(o.id) !== sid);
      DBCached.invalidateOrders();
      renderOrdersTable();
      renderInventory();
      updatePendingBadge();
      showAdminToast('Pedido eliminado', 'info');
    })
    .catch(() => showAdminToast('Error al eliminar el pedido', 'error'));
}

// ─── NUEVO PEDIDO (desde admin) ───────────────────────────────────────────────
let noLines = []; // líneas del pedido en construcción

function openNewOrderModal() {
  noLines = [];

  // Poblar select de clientes desde memoria
  const selC = document.getElementById('noClient');
  if (selC) {
    selC.innerHTML = '<option value="">— Selecciona un cliente —</option>' +
      customers.map(c => `<option value="${c.id}">${c.name} — ${c.email}</option>`).join('');
  }

  // Poblar select de repartidores desde memoria
  const selD = document.getElementById('noDriver');
  if (selD) {
    selD.innerHTML = '<option value="">— Sin asignar —</option>' +
      drivers.filter(d => d.status !== 'inactivo')
             .map(d => `<option value="${d.id}">${d.name} (${d.zone||'sin zona'})</option>`).join('');
  }

  // Resetear campos
  ['noAddress','noCity','noNotes','noMapLink','noBarcodeInput'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const noBarcodeMsg = document.getElementById('noBarcodeMsg');
  if (noBarcodeMsg) noBarcodeMsg.textContent = 'Listo para escanear';
  _noResetMap();
  const noStatus = document.getElementById('noStatus');
  if (noStatus) noStatus.value = 'pendiente';
  const noPayMethod = document.getElementById('noPayMethod');
  if (noPayMethod) noPayMethod.value = 'efectivo';

  const clientInfo = document.getElementById('noClientInfo');
  if (clientInfo) clientInfo.classList.add('hidden');

  _noRenderLines();
  _noUpdateTotals();

  document.getElementById('newOrderBackdrop').classList.remove('hidden');
}

function closeNewOrderModal() {
  _savingNewOrder = false;
  document.getElementById('newOrderBackdrop').classList.add('hidden');
  noLines = [];
  _noResetMap();
}

// ── Helpers de Google Maps en el modal de nuevo pedido ───────────────────────
function _noResetMap() {
  const preview = document.getElementById('noMapPreview');
  const frame   = document.getElementById('noMapFrame');
  const btn     = document.getElementById('noMapLinkBtn');
  if (preview) preview.style.display = 'none';
  if (frame)   frame.src = '';
  if (btn)     btn.style.display = 'none';
}

function noPreviewMap() {
  const url     = (document.getElementById('noMapLink')?.value || '').trim();
  const preview = document.getElementById('noMapPreview');
  const frame   = document.getElementById('noMapFrame');
  const btn     = document.getElementById('noMapLinkBtn');
  if (!preview || !frame) return;

  if (!url) { _noResetMap(); return; }
  if (btn) { btn.href = url; btn.style.display = ''; }

  // ── URL corta goo.gl / maps.app → iframe no puede seguir redirects.
  //    Usar Google Maps embed con la dirección de texto del pedido (sin API Key)
  if (url.includes('goo.gl') || url.includes('maps.app')) {
    const oldOv = document.getElementById('noMapOverlay');
    if (oldOv) oldOv.style.display = 'none';
    const oldPh = document.getElementById('noMapPlaceholder');
    if (oldPh) oldPh.style.display = 'none';
    frame.style.display = 'block';

    const addrVal = (document.getElementById('noAddress')?.value || '').trim();
    const cityVal = (document.getElementById('noCity')?.value || '').trim();
    const query   = [addrVal, cityVal].filter(Boolean).join(', ');

    if (query) {
      // Google Maps embed con dirección de texto — no requiere API Key
      frame.src = `https://maps.google.com/maps?q=${encodeURIComponent(query + ', República Dominicana')}&output=embed&z=17`;
      // Overlay transparente → al tocar abre el link ORIGINAL (pin exacto)
      preview.style.position = 'relative';
      let ov = document.getElementById('noMapOverlay');
      if (!ov) {
        ov = document.createElement('a');
        ov.id = 'noMapOverlay';
        ov.target = '_blank';
        ov.rel = 'noopener';
        ov.title = 'Abrir ubicación exacta en Google Maps';
        ov.style.cssText = 'position:absolute;inset:0;z-index:2;display:block;cursor:pointer;';
        preview.appendChild(ov);
      }
      ov.href = url;
      ov.style.display = 'block';
      preview.style.display = '';
    } else {
      frame.style.display = 'none';
      let ph = document.getElementById('noMapPlaceholder');
      if (!ph) { ph = document.createElement('div'); ph.id = 'noMapPlaceholder'; preview.appendChild(ph); }
      ph.style.cssText = 'display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;height:180px;background:linear-gradient(135deg,#e8f0fe,#d2e3fc);';
      ph.innerHTML = '<i class="fas fa-map-location-dot" style="font-size:2.5rem;color:#1a56c4;opacity:.8"></i>'
        + '<a href="' + url + '" target="_blank" rel="noopener" '
        + 'style="padding:8px 20px;background:#1a56c4;color:#fff;border-radius:8px;font-size:.8rem;text-decoration:none;font-weight:600">'
        + '<i class="fas fa-external-link-alt"></i> Abrir en Google Maps</a>';
      ph.style.display = 'flex';
      preview.style.display = '';
    }
    return;
  }

  // URL normal → ocultar overlay y placeholder si existían
  const ov = document.getElementById('noMapOverlay');
  if (ov) ov.style.display = 'none';
  const ph = document.getElementById('noMapPlaceholder');
  if (ph) ph.style.display = 'none';
  frame.style.display = 'block';

  let embedSrc = '';

  // 1) Ya es una URL de embed → usar directamente
  if (url.includes('maps/embed')) {
    embedSrc = url;

  } else if (url.includes('google.com/maps') || url.includes('maps.google.com')) {

    // 2) Coordenadas decimales @LAT,LNG
    const atMatch = url.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
    if (atMatch) {
      embedSrc = `https://maps.google.com/maps?q=${atMatch[1]},${atMatch[2]}&z=17&output=embed`;

    // 3) Parámetro ?q= o &q=
    } else {
      const qMatch = url.match(/[?&]q=([^&]+)/);
      if (qMatch) {
        embedSrc = `https://maps.google.com/maps?q=${qMatch[1]}&output=embed`;

      // 4) /place/NOMBRE_O_COORDS en el path
      } else {
        const placeMatch = url.match(/\/place\/([^/@?]+)/);
        if (placeMatch) {
          embedSrc = `https://maps.google.com/maps?q=${placeMatch[1]}&output=embed`;
        } else {
          // 5) Fallback: usar URL completa como query
          embedSrc = `https://maps.google.com/maps?q=${encodeURIComponent(url)}&output=embed`;
        }
      }
    }
  }

  if (embedSrc) {
    frame.src = embedSrc;
    preview.style.display = '';
  } else {
    preview.style.display = 'none';
  }
}

// Botón "Del cliente" → carga el mapLink guardado del cliente seleccionado
function noUseClientMap() {
  const clientId = document.getElementById('noClient')?.value;
  if (!clientId) { showAdminToast('Primero selecciona un cliente', 'warning'); return; }
  const c = customers.find(x => x.id === clientId);
  if (!c || !c.mapLink) {
    showAdminToast('Este cliente no tiene ubicación guardada en Maps', 'warning');
    return;
  }
  const inp = document.getElementById('noMapLink');
  if (inp) inp.value = c.mapLink;
  noPreviewMap();
  showAdminToast('Ubicación del cliente cargada', 'success');
}

// Al seleccionar cliente → rellenar dirección y mostrar info
function onNoClientChange() {
  const id  = document.getElementById('noClient')?.value;
  const box = document.getElementById('noClientInfo');
  if (!id) { box.classList.add('hidden'); return; }

  const c = customers.find(x => x.id === id);
  if (!c) { box.classList.add('hidden'); return; }

  // Autorellenar dirección
  const addrEl = document.getElementById('noAddress');
  const cityEl = document.getElementById('noCity');
  if (addrEl && !addrEl.value) addrEl.value = c.address || '';
  if (cityEl && !cityEl.value) cityEl.value = c.city    || '';

  box.classList.remove('hidden');
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;background:#f0faf4;border:1px solid #b2dfcc;border-radius:8px;padding:10px 14px">
      <div style="width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#1a7c3e,#27a35a);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.85rem;flex-shrink:0">
        ${c.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase()}
      </div>
      <div style="flex:1;font-size:.83rem">
        <strong>${c.name}</strong>
        <div style="color:#666">${c.email} · ${c.phone||'—'}</div>
        ${c.mapLink ? `<a href="${c.mapLink}" target="_blank" style="font-size:.75rem;color:#1a56c4"><i class="fas fa-location-dot"></i> Ver ubicación en Maps</a>` : ''}
      </div>
      <span style="font-size:.72rem;font-weight:700;padding:3px 9px;border-radius:20px;background:${c.status==='deshabilitado'||c.status==='inactivo'?'#fce4ec':'#e8f5ee'};color:${c.status==='deshabilitado'||c.status==='inactivo'?'#c62828':'#1a7c3e'}">
        ${c.status==='deshabilitado'||c.status==='inactivo'?'🚫 Deshabilitado':'✅ Habilitado'}
      </span>
      <span style="font-size:.72rem;font-weight:700;padding:3px 9px;border-radius:20px;margin-left:4px;background:${(c.loyaltyTier||'bronce')==='vip'?'#f3eeff':(c.loyaltyTier||'bronce')==='oro'?'#fff8e1':(c.loyaltyTier||'bronce')==='plata'?'#f1f5f9':'#fff3e0'};color:${(c.loyaltyTier||'bronce')==='vip'?'#7c3aed':(c.loyaltyTier||'bronce')==='oro'?'#c77a00':(c.loyaltyTier||'bronce')==='plata'?'#475569':'#b45309'}">
        ${{vip:'💎 VIP',oro:'🥇 Oro',plata:'🥈 Plata',bronce:'🥉 Bronce'}[(c.loyaltyTier||'bronce')]||'🥉 Bronce'}
      </span>
    </div>`;
}

// Agregar línea de producto vacía
function noAddProductLine() {
  noLines.push({ productId: '', cantidad: 1 });
  _noRenderLines();
}

// Eliminar línea
function noRemoveLine(idx) {
  noLines.splice(idx, 1);
  _noRenderLines();
  _noUpdateTotals();
}

// Cambiar producto seleccionado en una línea
function noLineProductChange(idx, productId) {
  noLines[idx].productId = productId;
  const prod = adminProducts.find(p => String(p.id) === String(productId));
  if (prod && noLines[idx].cantidad > prod.stock) noLines[idx].cantidad = prod.stock || 1;

  // ── Actualizar imagen e info INMEDIATAMENTE sin re-renderizar toda la lista ──
  const imgBox = document.getElementById(`no-img-${idx}`);
  if (imgBox) {
    if (prod) {
      imgBox.innerHTML = `<img src="${prod.image}" alt="${prod.name}"
        onerror="this.src='images/logo-casamota.png'"
        style="width:46px;height:46px;border-radius:8px;object-fit:cover;border:1px solid #eee;flex-shrink:0" />`;
    } else {
      imgBox.innerHTML = `<div style="width:46px;height:46px;border-radius:8px;background:#f0f0f0;display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <i class="fas fa-image" style="color:#ccc;font-size:1.1rem"></i>
      </div>`;
    }
  }

  // Actualizar info del producto (stock / precio / unidad) debajo del selector
  const lineDiv = document.getElementById(`no-line-${idx}`);
  if (lineDiv) {
    const infoEl = lineDiv.querySelector('.no-prod-info');
    if (infoEl) {
      infoEl.innerHTML = prod
        ? `Stock disponible: <b>${prod.stock}</b> · RD$ ${fmt$(prod.price)} / ${prod.unit || 'u.'}`
        : '';
    }
  }

  // Actualizar max del input de cantidad y subtotal
  const qInput = document.getElementById(`no-qty-${idx}`);
  if (qInput && prod) qInput.max = prod.stock;

  // Actualizar subtotal de la línea inmediatamente
  const subEl = document.getElementById(`no-sub-${idx}`);
  if (subEl) {
    subEl.textContent = prod
      ? `RD$ ${fmt$(prod.price * (noLines[idx].cantidad || 1))}`
      : '—';
  }

  _noUpdateTotals();
}

// Cambiar cantidad de una línea
function noLineQtyChange(idx, val) {
  const qty  = Math.max(1, parseInt(val, 10) || 1);
  const prod = adminProducts.find(p => String(p.id) === String(noLines[idx].productId));
  if (prod && qty > prod.stock) {
    showAdminToast(`Stock insuficiente para "${prod.name}" (disponible: ${prod.stock})`, 'warning');
    document.getElementById(`no-qty-${idx}`).value = Math.min(qty, prod.stock);
    noLines[idx].cantidad = Math.min(qty, prod.stock);
  } else {
    noLines[idx].cantidad = qty;
  }
  _noUpdateTotals();
}

// Renderizar líneas de productos
function _noRenderLines() {
  const container = document.getElementById('noProductLines');
  if (!container) return;

  if (noLines.length === 0) {
    container.innerHTML = `
      <div class="no-empty-lines">
        <i class="fas fa-basket-shopping" style="font-size:2rem;color:#ddd;margin-bottom:8px"></i>
        <div style="color:#aaa;font-size:.85rem">Aún no hay productos. Pulsa "+ Agregar producto".</div>
      </div>`;
    _noUpdateTotals();
    return;
  }

  container.innerHTML = noLines.map((line, idx) => {
    const prod = adminProducts.find(p => String(p.id) === String(line.productId));
    const prodOptions = adminProducts
      .filter(p => p.stock > 0)
      .map(p => `<option value="${p.id}" ${String(p.id)===String(line.productId)?'selected':''}>${p.name} (Stock: ${p.stock}) — RD$ ${fmt$(p.price)}</option>`)
      .join('');

    // Foto del producto (si está seleccionado)
    const imgHTML = prod
      ? `<img src="${prod.image}" alt="${prod.name}"
              onerror="this.src='images/logo-casamota.png'"
              style="width:46px;height:46px;border-radius:8px;object-fit:cover;border:1px solid #eee;flex-shrink:0" />`
      : `<div style="width:46px;height:46px;border-radius:8px;background:#f0f0f0;display:flex;align-items:center;justify-content:center;flex-shrink:0">
           <i class="fas fa-image" style="color:#ccc;font-size:1.1rem"></i>
         </div>`;

    const maxQty    = prod ? prod.stock : 999;
    const subtotal  = prod ? `RD$ ${fmt$(prod.price * line.cantidad)}` : '—';
    const isOne     = line.cantidad === 1;

    return `
      <div class="no-prod-line" id="no-line-${idx}">
        <!-- Foto -->
        <div class="no-prod-img" id="no-img-${idx}">${imgHTML}</div>

        <!-- Selector de producto -->
        <div class="no-prod-select">
          <select class="form-input" id="no-sel-${idx}"
                  onchange="noLineProductChange(${idx},this.value)"
                  style="font-size:.82rem">
            <option value="">— Selecciona producto —</option>
            ${prodOptions}
          </select>
          <div class="no-prod-info" style="font-size:.72rem;color:#aaa;margin-top:3px">${prod ? `Stock disponible: <b>${prod.stock}</b> · RD$ ${fmt$(prod.price)} / ${prod.unit||'u.'}` : ''}</div>
        </div>

        <!-- Controles cantidad -->
        <div class="no-qty-ctrl">
          <button class="no-qty-btn" onclick="noLineQty(${idx},-1)" title="Disminuir">
            <i class="fas fa-minus"></i>
          </button>
          <input class="no-qty-input" type="number" id="no-qty-${idx}"
                 value="${line.cantidad}" min="1" max="${maxQty}"
                 onchange="noLineQtyChange(${idx},this.value)"
                 onclick="this.select()" />
          <button class="no-qty-btn" onclick="noLineQty(${idx},+1)" title="Aumentar">
            <i class="fas fa-plus"></i>
          </button>
        </div>

        <!-- Subtotal -->
        <div class="no-prod-subtotal" id="no-sub-${idx}">${subtotal}</div>

        <!-- Eliminar -->
        <button class="no-del-line-btn" onclick="noRemoveLine(${idx})" title="Eliminar línea">
          <i class="fas fa-trash"></i>
        </button>
      </div>`;
  }).join('');
}

// Botones +/− en líneas de producto
function noLineQty(idx, delta) {
  const line = noLines[idx];
  if (!line) return;
  const newQty = line.cantidad + delta;
  if (newQty <= 0) { noRemoveLine(idx); return; }
  const prod = adminProducts.find(p => String(p.id) === String(line.productId));
  if (delta > 0 && prod && newQty > prod.stock) {
    showAdminToast(`Stock máximo para "${prod.name}": ${prod.stock}`, 'warning');
    return;
  }
  line.cantidad = newQty;
  // Actualizar UI sin re-renderizar todo
  const input   = document.getElementById(`no-qty-${idx}`);
  const subEl   = document.getElementById(`no-sub-${idx}`);
  const minBtn  = document.querySelector(`#no-line-${idx} .no-qty-btn`);
  if (input)  input.value = newQty;
  if (subEl && prod)  subEl.textContent = `RD$ ${fmt$(prod.price * newQty)}`;
  if (minBtn) minBtn.innerHTML = `<i class="fas fa-minus"></i>`;
  _noUpdateTotals();
}

// Calcular y mostrar totales
function _noUpdateTotals() {
  // Leer config desde caché en memoria (no localStorage)
  const cachedSettings = _cache.settings || {};
  const shippingFee    = parseFloat(cachedSettings.shippingFee    || '150');
  const freeThreshold  = parseFloat(cachedSettings.freeShippingMin || '1500');

  let subtotal = 0;
  noLines.forEach(line => {
    const prod = adminProducts.find(p => String(p.id) === String(line.productId));
    if (prod) subtotal += prod.price * line.cantidad;
  });

  const shipping = subtotal >= freeThreshold ? 0 : (noLines.length > 0 ? shippingFee : 0);
  const total    = subtotal + shipping;

  const box = document.getElementById('noTotalsBox');
  if (box) box.style.display = noLines.length > 0 ? '' : 'none';

  const subEl  = document.getElementById('noSubtotal');
  const shipEl = document.getElementById('noShipping');
  const shipRow= document.getElementById('noShippingRow');
  const totEl  = document.getElementById('noTotal');

  if (subEl)  subEl.textContent  = `RD$ ${fmt$(subtotal)}`;
  if (shipEl) shipEl.textContent = shipping === 0 ? '🎉 Gratis' : `RD$ ${fmt$(shipping)}`;
  if (shipRow) shipRow.style.color = shipping === 0 ? '#1a7c3e' : '';
  if (totEl)  totEl.textContent  = `RD$ ${fmt$(total)}`;
}

// Guardar el nuevo pedido
let _savingNewOrder = false;
async function saveNewOrder() {
  if (_savingNewOrder) return;
  const clientId = document.getElementById('noClient')?.value;
  if (!clientId) { showAdminToast('Selecciona un cliente', 'error'); return; }

  const validLines = noLines.filter(l => l.productId);
  if (validLines.length === 0) { showAdminToast('Agrega al menos un producto', 'error'); return; }

  // Verificar stock
  for (const line of validLines) {
    const prod = adminProducts.find(p => String(p.id) === String(line.productId));
    if (!prod) continue;
    if (line.cantidad > prod.stock) {
      showAdminToast(`Stock insuficiente para "${prod.name}" (disponible: ${prod.stock})`, 'error');
      return;
    }
  }

  const client = customers.find(c => c.id === clientId);
  if (!client) { showAdminToast('Cliente no encontrado', 'error'); return; }
  let shippingFee = 150, freeThreshold = 1500;
  try {
    const settings = await DB.getSettings();
    shippingFee   = parseFloat(settings.shippingFee     || 150);
    freeThreshold = parseFloat(settings.freeShippingMin || 1500);
  } catch(e) { /* usa defaults */ }

  const payMethodMap = {
    efectivo:         'Efectivo contra entrega',
    tarjeta_credito:  'Tarjeta',
    transferencia:    'Transferencia bancaria',
  };
  const payMethod = document.getElementById('noPayMethod')?.value || 'efectivo';

  // Construir líneas de productos
  const productLines = validLines.map(line => {
    const prod = adminProducts.find(p => String(p.id) === String(line.productId));
    return {
      productId: prod.id,
      name:      prod.name,
      image:     prod.image,
      category:  prod.category,
      unit:      prod.unit || 'unidad',
      price:     prod.price,
      cantidad:  line.cantidad,
      subtotal:  parseFloat((prod.price * line.cantidad).toFixed(2)),
    };
  });

  const subtotal = productLines.reduce((s, l) => s + l.subtotal, 0);
  const shipping = subtotal >= freeThreshold ? 0 : shippingFee;
  const total    = parseFloat((subtotal + shipping).toFixed(2));

  // El número de pedido lo asigna la base de datos (secuencia de Postgres).
  // Antes se calculaba aquí como max()+1 sobre la lista en memoria, que además
  // podía estar desactualizada respecto a los pedidos entrados desde la tienda.
  // Ver supabase_alter.sql, bloque 12.1.

  const now     = new Date();
  const dateStr = `${String(now.getDate()).padStart(2,'0')}/${String(now.getMonth()+1).padStart(2,'0')}/${now.getFullYear()} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;

  const driverId = document.getElementById('noDriver')?.value || null;

  const newOrder = {
    clientId:       client.id,
    customer:       client.name,
    email:          client.email,
    phone:          client.phone || '',
    address:        (document.getElementById('noAddress')?.value || client.address || '').trim(),
    city:           (document.getElementById('noCity')?.value    || client.city    || '').trim(),
    items:          productLines.length,
    productLines,
    total,
    subtotal,
    shipping,
    status:         document.getElementById('noStatus')?.value || 'pendiente',
    payMethod,
    payMethodLabel: payMethodMap[payMethod] || payMethod,
    notes:          document.getElementById('noNotes')?.value.trim() || '',
    mapLink:        document.getElementById('noMapLink')?.value.trim() || '',
    date:           dateStr,
    source:         'admin',
    driverId:       driverId || null,
    createdAt:      now.toISOString(),
  };

  // SEGURIDAD 94 · El stock, los precios, el envió y los contadores del
  // cliente los pone LA BASE al crear el pedido (`admin_crear_pedido`), en la
  // misma operación. Aquí solo se refleja en memoria cuando la base confirma.

  // Bloquear botón
  _savingNewOrder = true;
  const _btnNO = document.getElementById('noSaveBtn');
  if (_btnNO) { _btnNO.disabled = true; _btnNO.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }
  const _unlockNO = () => {
    _savingNewOrder = false;
    if (_btnNO) { _btnNO.disabled = false; _btnNO.innerHTML = '<i class="fas fa-save"></i> Crear pedido'; }
  };

  // Guardar pedido en API y en memoria
  DB.createOrder(newOrder)
    .then(saved => {
      // Reflejo en memoria con lo que guardó la base
      (saved?.productLines || []).forEach(line => {
        const p = adminProducts.find(x => String(x.id) === String(line.productId));
        if (p) p.stock = Math.max(0, (Number(p.stock) || 0) - (Number(line.cantidad) || 0));
      });
      DBCached.invalidateProducts();
      const cIdx = customers.findIndex(c => c.id === clientId);
      if (cIdx !== -1) {
        customers[cIdx].orders    = (customers[cIdx].orders || 0) + 1;
        customers[cIdx].spent     = (customers[cIdx].spent  || 0) + (Number(saved?.total) || total);
        customers[cIdx].lastOrder = dateStr;
        DBCached.invalidateCustomers();
      }
      orders.unshift(saved || newOrder);
      DBCached.invalidateOrders();
      // Registrar el pedido en la vigilancia para que no lo anuncie como
      // "nuevo" 30 s después: acabas de crearlo tú desde aquí.
      if (typeof pvRegistrarLista === 'function') pvRegistrarLista(orders);
      _unlockNO();
      closeNewOrderModal();
      renderOrdersTable();
      updatePendingBadge();
      renderInventory();
      // El número lo puso la base de datos: se lee de la fila devuelta.
      const num = saved && saved.order_number != null ? ` #${saved.order_number}` : '';
      showAdminToast(`✅ Pedido${num} creado para ${client.name}`, 'success');
    })
    .catch(err => {
      _unlockNO();
      // SEGURIDAD 94 · la base explica el motivo (stock, precio…): se muestra.
      showAdminToast('No se creó el pedido: ' + (err?.message || 'error desconocido'), 'error');
    });
}

function updatePendingBadge() {
  // Badges del sidebar desactivados — los conteos se muestran en las KPI cards del Dashboard
}

// ─── INVENTARIO ───────────────────────────────────────────────────────────────
// ─── ORDENAMIENTO INVENTARIO ────────────────────────────────────────────────
let _invSortField = null;
let _invSortDir   = 'asc';

function sortInventoryBy(field) {
  if (_invSortField === field) {
    _invSortDir = _invSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    _invSortField = field;
    _invSortDir   = 'asc';
  }
  ['name','category','stock'].forEach(f => {
    const icon = document.getElementById(`inv-sort-icon-${f}`);
    const th   = icon?.closest('th');
    if (!icon) return;
    if (f === _invSortField) {
      icon.textContent = _invSortDir === 'asc' ? '↑' : '↓';
      th?.classList.add('sort-active');
    } else {
      icon.textContent = '⇅';
      th?.classList.remove('sort-active');
    }
  });
  _pages.inventory = 1;
  renderInventory();
}

function renderInventory() {
  const q      = document.getElementById('invSearch')?.value || '';
  const filter = document.getElementById('invStockFilter')?.value || '';

  const list = adminProducts.filter(p => {
    // BUILD 399: por palabras sueltas en cualquier orden.
    const matchQ = _admBuscar(q, p.name, p.description, p.barcode, p.barcode_alt, p.unit, p.category, p.refs_txt);
    const matchF = !filter || (filter === 'low' ? Number(p.stock) < 20 : Number(p.stock) >= 20);
    return matchQ && matchF;
  }).sort((a, b) => {
    if (_invSortField) {
      let va = a[_invSortField], vb = b[_invSortField];
      if (typeof va === 'string') va = va.toLowerCase();
      if (typeof vb === 'string') vb = vb.toLowerCase();
      va = va ?? ''; vb = vb ?? '';
      if (va < vb) return _invSortDir === 'asc' ? -1 :  1;
      if (va > vb) return _invSortDir === 'asc' ?  1 : -1;
      return 0;
    }
    return (Number(b.created_at) || 0) - (Number(a.created_at) || 0);
  });

  const total = adminProducts.reduce((s, p) => s + (Number(p.stock) || 0), 0);
  const low   = adminProducts.filter(p => Number(p.stock) > 0 && Number(p.stock) < 20).length;
  const zero  = adminProducts.filter(p => Number(p.stock) === 0).length;

  document.getElementById('invTotal').textContent = total;
  document.getElementById('invLow').textContent   = low;
  document.getElementById('invZero').textContent  = zero;

  const filtTotal = list.length;
  const pg        = _pages.inventory;
  const start     = (pg - 1) * PAGE_SIZE;
  const page      = list.slice(start, start + PAGE_SIZE);
  const from      = filtTotal === 0 ? 0 : start + 1;
  const to        = Math.min(start + PAGE_SIZE, filtTotal);

  document.getElementById('invCount').textContent =
    filtTotal === 0 ? 'Sin resultados' : `${from}–${to} de ${filtTotal} producto${filtTotal !== 1 ? 's' : ''}`;

  const tbody = document.getElementById('inventoryTbody');
  tbody.innerHTML = '';

  // BUILD 399: aviso visible en lugar de una tabla en blanco.
  if (filtTotal === 0) {
    _admSinResultados('inventoryTbody', !!q.trim(), 'No se encontraron productos');
    _renderPaginator('invPaginator', 1, 0, 'inventory', 'inventoryTable');
    return;
  }

  page.forEach(p => {
    const _stock   = Number(p.stock) || 0;
    const cls      = _stock === 0 ? 'stock-zero' : _stock < 20 ? 'stock-low' : 'stock-ok';
    const label    = _stock === 0 ? '🔴 Sin stock' : _stock < 20 ? '🟡 Stock bajo' : '🟢 Normal';
    const pct      = Math.min(100, Math.round(_stock / 150 * 100));
    const barColor = p.stock === 0 ? '#e53935' : p.stock < 20 ? '#f57c00' : '#1a7c3e';

    const tr = document.createElement('tr');
    tr.dataset.invid = p.id;
    tr.innerHTML = `
      <td>
        <div style="display:flex;align-items:center;gap:10px">
          <img src="${p.image}" alt="${p.name}" class="td-img" onerror="this.src='images/logo-casamota.png'"
               style="cursor:zoom-in" title="Ver imagen"
               onclick="viewProduct('${p.id}')"/>
          <div style="display:flex;align-items:center;gap:6px">
            <strong>${p.name}</strong>
            <button class="action-btn action-btn-view" title="Ver imágenes del producto"
                    onclick="viewProduct('${p.id}')">
              <i class="fas fa-eye"></i>
            </button>
          </div>
        </div>
      </td>
      <td><span class="td-cat">${catLabel(p.category)}</span></td>
      <td>
        <span class="${cls}" style="font-size:1.05rem">${_stock}</span>
        <div class="stock-bar-wrap"><div class="stock-bar" style="width:${pct}%;background:${barColor}"></div></div>
      </td>
      <td>${label}</td>
      <td>${p.barcode ? `<span style="font-family:monospace;font-size:.8rem;background:#f4f4f4;padding:2px 6px;border-radius:4px;letter-spacing:.04em"><i class="fas fa-barcode" style="color:#666;margin-right:3px"></i>${p.barcode}</span>` : `<span style="color:#ddd;font-size:.78rem">—</span>`}</td>
      <td>
        <div class="inv-adjust">
          <button class="inv-btn" onclick="adjustStock('${p.id}',-5)">-5</button>
          <button class="inv-btn" onclick="adjustStock('${p.id}',-1)">-1</button>
          <span class="inv-qty">${_stock}</span>
          <button class="inv-btn" onclick="adjustStock('${p.id}',1)">+1</button>
          <button class="inv-btn" onclick="adjustStock('${p.id}',10)">+10</button>
        </div>
      </td>`;
    tbody.appendChild(tr);
  });

  _renderPaginator('invPaginator', pg, filtTotal, 'inventory', 'inventoryTable');
}

// SEGURIDAD 95 · La base suma/resta (nunca baja de 0) y devuelve el stock
// real; la pantalla muestra ese número, no uno calculado aquí.
function adjustStock(id, delta) {
  const p = adminProducts.find(x => x.id === id);
  if (!p) return;
  DB.ajustarStock(p.id, delta)
    .then(nuevo => {
      const n = Number(Array.isArray(nuevo) ? nuevo[0] : nuevo);
      p.stock = Number.isFinite(n) ? n : Math.max(0, (Number(p.stock) || 0) + delta);
      DBCached.invalidateProducts();
      renderInventory();
      renderProductsTable();
    })
    .catch(err => {
      console.error('[adjustStock]', err);
      showAdminToast(`No se guardó el stock de "${p.name}": ${err.message}`, 'error');
    });
}

function exportInventory() {
  const rows = [['ID','Nombre','Categoría','Precio','Stock','Badge','Código de barras']];
  adminProducts.forEach(p => rows.push([p.id, p.name, p.category, p.price, p.stock, p.badge||'', p.barcode||'']));
  const csv = rows.map(r => r.join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = 'inventario-casamota.csv';
  a.click();
  showAdminToast('Inventario exportado como CSV', 'success');
}

// ─── PROGRAMA DE PUNTOS / FIDELIZACIÓN ───────────────────────────────────────
const LOYALTY_KEY     = 'cm_loyalty_config';
/* 🔴 BUILD 425 · EL NIVEL SE CALCULA POR PUNTOS. NO SE ASIGNA A MANO.
 *
 * Decisión del dueño (opción A): «el nivel sube solo comprando». El
 * desplegable del panel pasa a ser informativo.
 *
 * POR QUÉ ERA NECESARIO: había DOS criterios para el mismo dato. El panel
 * dejaba elegir el nivel a mano, mientras «Mis puntos» y Fidelización lo
 * CALCULABAN — así que el mismo cliente aparecía como Oro en su ficha y
 * Bronce en la pantalla de puntos. Y peor: `admin_ajustar_puntos`
 * (46-cerrar-fidelidad.sql:65) YA recalculaba el nivel al acreditar puntos,
 * o sea que **lo que el dueño asignaba a mano se deshacía solo en el primer
 * pedido.** No era un guardado que fallara: era la base recalculando.
 *
 * 🔴 LA FUENTE DE VERDAD ES LA BASE: `public.nivel_por_puntos(puntos)`
 * (seguridad/51-niveles-por-puntos.sql). Estos umbrales son una COPIA para
 * pintar sin ir a la red, y tienen que coincidir con esa función. El
 * verificador del 425 los compara uno contra otro, porque tener el mismo
 * número escrito en cuatro sitios sin nada que los ate es exactamente la
 * trampa de `ranking`/`loyaltyTier` que costó los builds 423e y 424.
 *
 * UMBRALES BAJADOS a peticion del dueño. Los anteriores (500/1500/3000)
 * exigían RD$ 15.000 de compra para llegar a Oro, y en un supermercado de
 * barrio con tickets de RD$ 500-1.500 eso tardaba casi un año. Ahora:
 *   Plata  200 pts = RD$  2.000 gastados
 *   Oro    600 pts = RD$  6.000
 *   VIP  1.500 pts = RD$ 15.000
 * (con la config vigente de 1 punto por cada RD$ 10). */
/* BUILD 437 · El gris de Plata pasa a un plateado azulado.
 *
 * 🔴 POR QUÉ: `#888` es el gris universal de «desactivado». El dueño vio el
 *    círculo de su único cliente Plata y lo leyó como apagado frente a los
 *    Bronce — su frase fue «no sé por qué está más opaco que los demás».
 *    Y tenía razón en lo que importa: el cliente de MAYOR nivel parecía el
 *    menos importante. Un color que comunica lo contrario de lo que significa
 *    es un defecto, aunque el código haga exactamente lo que se le pidió.
 *
 * 🔴 LO QUE NO SE HIZO, Y ES LA DECISIÓN DE FONDO: igualar todos los círculos.
 *    El color del círculo ES el nivel del cliente, visible de un vistazo sin
 *    leer la etiqueta. Pintarlos todos igual habría quitado el síntoma
 *    borrando la información. Con clientes en Oro y VIP la diferencia se
 *    explicará sola.
 *
 * 🔴 UN SOLO CAMBIO, CUATRO SITIOS ARREGLADOS: `color` alimenta el círculo
 *    (línea ~4466), la etiqueta del nivel, la barra de progreso y la cifra de
 *    puntos. Por eso se toca la constante y no cada uso — tocar los cuatro
 *    por separado es como se fabrican incoherencias.
 *
 * `#8E9BAA` es plateado con matiz azulado: contrasta sobre blanco, se
 * distingue del marrón de Bronce y no se lee como «inhabilitado». */
const LOYALTY_LEVELS  = [
  { name: 'Bronce', min: 0,    max: 199,      icon: '🥉', color: '#cd7f32', bg: '#fdf3e7' },
  { name: 'Plata',  min: 200,  max: 599,      icon: '🥈', color: '#8E9BAA', bg: '#eef2f6' },
  { name: 'Oro',    min: 600,  max: 1499,     icon: '🥇', color: '#c9a500', bg: '#fffbea' },
  { name: 'VIP',    min: 1500, max: Infinity, icon: '💎', color: '#7c3aed', bg: '#f3eeff' },
];

// Config por defecto (se sobreescribe con lo guardado en localStorage)
// Config por defecto: por cada RD$ 10 → 1 punto, cada punto vale RD$ 1
const LOYALTY_DEFAULTS = {
  pesosPerPoint:  10,   // cada cuántos RD$ se gana el punto
  pointsEarned:   1,    // cuántos puntos se ganan
  pointValue:     1,    // cuántos RD$ vale 1 punto al canjear
  expiryMonths:   6,
  levels: LOYALTY_LEVELS,
};

// Cache en memoria para la config de fidelización (evita llamadas repetidas)
let _loyaltyConfigCache = null;

/* 🔴 BUILD 427 · ESTA FUNCIÓN NUNCA LEÍA LA CONFIGURACIÓN DEL DUEÑO
 *
 * EL FALLO, encontrado porque el dueño revisó un pedido a mano: con la base
 * configurada en «RD$ 100 = 1 punto», una compra de RD$ 530 acreditó 53 puntos
 * en vez de 5. El sistema usaba RD$ 10. Diez veces de más, en TODOS los pedidos
 * desde que existe la fidelización.
 *
 * Eran DOS defectos encadenados, y el primero es de los que no se ven leyendo
 * por encima:
 *
 *   1. `const saved = {};` — un objeto VACÍO. Todas las lecturas `saved.x`
 *      daban `undefined`, así que cada `??` caía en el valor por omisión.
 *      La línea parecía «leer lo guardado» y no leía nada: el nombre de la
 *      variable describía una intención que el código no cumplía.
 *
 *   2. La lectura real (`DB.getSettings().then(...)`) era ASÍNCRONA, pero la
 *      función devolvía la caché ANTES de que llegara. Y como la primera línea
 *      es `if (_loyaltyConfigCache) return`, ese valor equivocado quedaba
 *      FIJADO para toda la sesión. Si el `.then()` llegaba después de que se
 *      entregara un pedido, no servía de nada.
 *
 * 🔴 Y ESO EXPLICA EL «+2 pts DEL PEDIDO #11» QUE LLEVABA MESES EN EL BACKLOG:
 * no era aleatorio ni un dato corrupto, era una CARRERA entre la lectura de
 * settings y el cálculo de puntos. Según cuál ganara, el mismo pedido valía
 * 10 o 100 pesos por punto.
 *
 * EL ARREGLO: se lee `_cache.settings`, que la fase 1a de `initAdminData`
 * (línea ~666) ya rellena ANTES de que se pueda entregar ningún pedido. Es el
 * mismo patrón que `_noUpdateTotals` (línea ~3755) usa para el envío, así que
 * no se inventa un mecanismo nuevo: se usa el que el panel ya tenía.
 *
 * 🔴 POR QUÉ NO SE HIZO `async`: `calcPoints` se llama desde `saveOrderStatus`,
 * que no es asíncrona. Convertirla arrastraría a media docena de funciones y
 * este build debe tocar lo mínimo. La caché ya está poblada cuando se necesita.
 *
 * 🔴 LA CACHÉ SE INVALIDA al guardar la configuración (ver `_loyaltyConfigCache
 * = null` en el guardado), para que un cambio del dueño surta efecto sin tener
 * que recargar el panel.
 */
function getLoyaltyConfig() {
  const saved = (typeof _cache === 'object' && _cache && _cache.settings) || {};

  /* Si la caché aún no tiene settings, NO se congela el resultado: se devuelve
   * el valor por omisión pero sin guardarlo, para que la próxima llamada
   * vuelva a intentarlo. Congelar un default fue exactamente el defecto 2. */
  const hayConfig = saved.loyaltyPesosPerPoint != null;

  if (_loyaltyConfigCache && _loyaltyConfigCache._desdeBase) {
    return _loyaltyConfigCache;
  }

  const cfg = {
    pesosPerPoint: parseInt(saved.loyaltyPesosPerPoint ?? LOYALTY_DEFAULTS.pesosPerPoint, 10),
    pointsEarned:  parseInt(saved.loyaltyPointsEarned  ?? LOYALTY_DEFAULTS.pointsEarned,  10),
    pointValue:    parseInt(saved.loyaltyPointValue    ?? LOYALTY_DEFAULTS.pointValue,    10),
    expiryMonths:  parseInt(saved.loyaltyExpiryMonths  ?? LOYALTY_DEFAULTS.expiryMonths,  10),
    levels: LOYALTY_DEFAULTS.levels,
    _desdeBase: hayConfig,
  };

  /* Un valor absurdo (0 o negativo) provocaría una división por cero y puntos
   * infinitos. Se cae al valor por omisión y se avisa en consola. */
  if (!Number.isFinite(cfg.pesosPerPoint) || cfg.pesosPerPoint <= 0) {
    console.error('[fidelidad] pesosPerPoint inválido:', saved.loyaltyPesosPerPoint,
                  '— se usa', LOYALTY_DEFAULTS.pesosPerPoint);
    cfg.pesosPerPoint = LOYALTY_DEFAULTS.pesosPerPoint;
    cfg._desdeBase = false;
  }

  if (hayConfig) _loyaltyConfigCache = cfg;
  return cfg;
}

// Alias corto para todo el código existente
const LOYALTY = {
  get pesosPerPoint() { return getLoyaltyConfig().pesosPerPoint; },
  get pointsEarned()  { return getLoyaltyConfig().pointsEarned; },
  get pointValue()    { return getLoyaltyConfig().pointValue; },
  get expiryMonths()  { return getLoyaltyConfig().expiryMonths; },
  get levels()        { return getLoyaltyConfig().levels || LOYALTY_LEVELS; },
};

// Devuelve el nivel según puntos
function getLoyaltyLevel(points) {
  const lvls = (getLoyaltyConfig().levels || LOYALTY_LEVELS);
  return [...lvls].reverse().find(l => points >= (l.min||0)) || lvls[0];
}

// ── MÓDULO ADMIN: Fidelización ────────────────────────────────────────────────
const LOYALTY_LEVEL_META = LOYALTY_LEVELS; // Referencia fija para el formulario

function loadLoyalty() {
  const cfg = getLoyaltyConfig();

  // Rellenar campos de configuración
  const pesosEl  = document.getElementById('lCfgPesosPerPoint');
  const earnedEl = document.getElementById('lCfgPointsEarned');
  const valueEl  = document.getElementById('lCfgPointValue');
  const expiryEl = document.getElementById('lCfgExpiry');
  if (pesosEl)  pesosEl.value  = cfg.pesosPerPoint;
  if (earnedEl) earnedEl.value = cfg.pointsEarned;
  if (valueEl)  valueEl.value  = cfg.pointValue;
  if (expiryEl) expiryEl.value = cfg.expiryMonths;
  _updateRulePreview();

  // Renderizar campos de niveles
  const levelsWrap = document.getElementById('lCfgLevels');
  if (levelsWrap) {
    levelsWrap.innerHTML = LOYALTY_LEVEL_META.map((lvl, i) => `
      <div style="background:${lvl.bg};border:1px solid ${lvl.color}44;border-radius:10px;padding:10px 12px">
        <div style="font-size:.8rem;font-weight:800;color:${lvl.color};margin-bottom:6px">${lvl.icon} ${lvl.name}</div>
        <div style="display:flex;align-items:center;gap:6px">
          <label style="font-size:.72rem;color:#888;white-space:nowrap">Desde (pts)</label>
          <input type="number" class="form-input" id="lLvlMin_${i}"
                 value="${(cfg.levels[i]||lvl).min}" min="0" step="1"
                 style="padding:5px 8px;font-size:.82rem"
                 ${i === 0 ? 'readonly style="padding:5px 8px;font-size:.82rem;background:#f9f9f9"' : ''} />
        </div>
      </div>`).join('');
  }

  // KPIs
  renderLoyaltyKpis();
  renderLoyaltyRanking();
  renderLoyaltyHist();
}

// Actualiza los textos de vista previa en tiempo real
function _updateRulePreview() {
  const pesos  = parseInt(document.getElementById('lCfgPesosPerPoint')?.value || '10', 10);
  const earned = parseInt(document.getElementById('lCfgPointsEarned')?.value  || '1',  10);
  const value  = parseInt(document.getElementById('lCfgPointValue')?.value    || '1',  10);

  // Preview acumulación
  const ruleEl = document.getElementById('lRulePreviewText');
  if (ruleEl) {
    const valid = !isNaN(pesos) && pesos >= 1 && !isNaN(earned) && earned >= 1;
    ruleEl.textContent = valid
      ? `Por cada RD$ ${pesos} el cliente gana ${earned} punto${earned!==1?'s':''}`
      : 'Completa los campos para ver la vista previa';
  }

  // Preview valor del punto
  const valEl = document.getElementById('lValuePreviewText');
  if (valEl && !isNaN(value) && value >= 1) {
    const example = 100;
    valEl.textContent = `${example} puntos = RD$ ${(example * value).toLocaleString('es-DO')} de descuento al canjear`;
  }
}

function saveLoyaltyConfig() {
  const pesos  = parseInt(document.getElementById('lCfgPesosPerPoint')?.value, 10);
  const earned = parseInt(document.getElementById('lCfgPointsEarned')?.value,  10);
  const expiry = parseInt(document.getElementById('lCfgExpiry')?.value, 10);

  const value  = parseInt(document.getElementById('lCfgPointValue')?.value,  10);

  if (isNaN(pesos) || pesos < 1) {
    showAdminToast('El monto en RD$ debe ser al menos 1', 'error'); return;
  }
  if (isNaN(earned) || earned < 1) {
    showAdminToast('Los puntos ganados deben ser al menos 1', 'error'); return;
  }
  if (isNaN(value) || value < 1) {
    showAdminToast('El valor del punto debe ser al menos RD$ 1', 'error'); return;
  }
  if (isNaN(expiry) || expiry < 0) {
    showAdminToast('La caducidad debe ser 0 o más meses', 'error'); return;
  }

  // Leer umbrales de niveles
  const newLevels = LOYALTY_LEVEL_META.map((lvl, i) => {
    const minVal = i === 0 ? 0 : parseInt(document.getElementById(`lLvlMin_${i}`)?.value || lvl.min, 10);
    const nextMin = i < LOYALTY_LEVEL_META.length - 1
      ? parseInt(document.getElementById(`lLvlMin_${i+1}`)?.value || (lvl.max + 1), 10)
      : Infinity;
    return { ...lvl, min: minVal, max: i < LOYALTY_LEVEL_META.length - 1 ? nextMin - 1 : Infinity };
  });

  // Validar que cada nivel empiece después del anterior
  for (let i = 1; i < newLevels.length; i++) {
    if (newLevels[i].min <= newLevels[i-1].min) {
      showAdminToast(`El mínimo de "${newLevels[i].name}" debe ser mayor al de "${newLevels[i-1].name}"`, 'error');
      return;
    }
  }

  /* 🔴 BUILD 427 · `_desdeBase: true` NO SOBRA.
   * `getLoyaltyConfig` solo se queda con una caché marcada así; sin la marca
   * la descartaría y volvería a leer `_cache.settings`, que todavía tiene los
   * valores ANTERIORES hasta que Supabase responda. El dueño guardaría RD$ 100
   * y el siguiente pedido seguiría calculándose con el valor viejo. */
  const cfg = { pesosPerPoint: pesos, pointsEarned: earned, pointValue: value,
                expiryMonths: expiry, levels: newLevels, _desdeBase: true };
  _loyaltyConfigCache = cfg;

  /* La caché de settings que lee `getLoyaltyConfig` también se actualiza, para
   * que ambas fuentes digan lo mismo desde este instante. */
  if (typeof _cache === 'object' && _cache) {
    _cache.settings = { ...(_cache.settings || {}),
      loyaltyPesosPerPoint: pesos,
      loyaltyPointsEarned:  earned,
      loyaltyPointValue:    value,
      loyaltyExpiryMonths:  expiry,
    };
  }

  DB.saveSettings({
    loyaltyPesosPerPoint: pesos,
    loyaltyPointsEarned:  earned,
    loyaltyPointValue:    value,
    loyaltyExpiryMonths:  expiry,
  }).then(() => {
    DBCached.invalidateSettings();
    showAdminToast(`✅ Guardado: RD$ ${pesos} → ${earned} pt${earned!==1?'s':''} · 1 pt = RD$ ${value}`, 'success');
    renderLoyaltyKpis();
    renderLoyaltyRanking();
  }).catch(() => showAdminToast('Error al guardar configuración de fidelización', 'error'));
}

function renderLoyaltyKpis() {
  /* BUILD 467 · Fuera las cuentas eliminadas, igual que en la lista.
   *
   * ⚠️ Hoy no cambia ninguna cifra, porque `cliente_borrar_cuenta` pone
   *    `loyaltyPoints = 0` y los filtros de abajo exigen «> 0». Se añade
   *    igualmente por dos motivos: (1) si mañana se borrara una cuenta por
   *    otra vía que no pusiera los puntos a cero, aparecería en el ranking
   *    de fidelidad un «Cliente eliminado»; (2) dejar dos criterios
   *    distintos de «qué cliente cuenta» en el mismo panel es como se
   *    fabrican cifras que no cuadran entre pantallas. */
  const all   = customers.filter(c => c.deleted !== true && c.deleted !== 'true');
  const withPts = all.filter(c => (c.loyaltyPoints || 0) > 0);
  const total   = withPts.reduce((s, c) => s + (c.loyaltyPoints || 0), 0);
  const avg     = withPts.length ? Math.round(total / withPts.length) : 0;
  const cfg     = getLoyaltyConfig();
  const topLevels = (cfg.levels || LOYALTY_LEVELS).slice(-2); // Oro y VIP
  const topMin  = topLevels[0]?.min || 1500;
  const topCount = all.filter(c => (c.loyaltyPoints || 0) >= topMin).length;

  const el = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
  el('lKpiActive', withPts.length);
  el('lKpiTotal',  total.toLocaleString('es-DO'));
  el('lKpiAvg',    avg.toLocaleString('es-DO'));
  el('lKpiTop',    topCount);
}

/* BUILD 436 · EL PUESTO SE MUESTRA EN NÚMERO, NO CON UNA MEDALLA.
 *
 * 🔴 EL DEFECTO: la posición se pintaba con una medalla de PODIO según el
 *    puesto en la lista — oro al primero, plata al segundo, bronce al tercero.
 *    Y los niveles de fidelidad usan LOS MISMOS TRES EMOJIS (ver
 *    LOYALTY_LEVELS): Bronce, Plata y Oro. La etiqueta del nivel va justo al
 *    lado, en la misma fila.
 *    Medido en la pantalla del dueño: Carlos Manuel, con 81 pts y nivel
 *    BRONCE, lucía una medalla de PLATA por ser el 2.º de la lista. Dos
 *    clientes del mismo nivel con medallas distintas — y el 3.º coincidía por
 *    pura casualidad, lo que lo hacía aún más confuso. Con tres clientes todos
 *    en Bronce, el primero habría llevado medalla de ORO sin ser Oro.
 *    El mismo símbolo para dos conceptos distintos en una sola fila es lo que
 *    llevó al dueño a leer «bronce» donde la etiqueta decía «Plata».
 *    Ahora la ÚNICA medalla de cada fila es la de su nivel real.
 *
 * 🔴 Y UNA LECCIÓN SOBRE DÓNDE VAN LOS COMENTARIOS: la primera versión de
 *    este arreglo puso esta explicación DENTRO de la plantilla, como comentario
 *    HTML. Los emojis del texto se inyectaban en cada fila: el arnés contó 25
 *    medallas para 5 clientes. Un comentario dentro de una plantilla no es un
 *    comentario, es contenido. Por eso vive aquí fuera. */
function renderLoyaltyRanking() {
  const q   = document.getElementById('lSearch')?.value || '';
  // BUILD 467 · mismo criterio que la lista de Clientes y que los KPIs:
  // una cuenta eliminada no aparece en el ranking de fidelidad.
  const all = customers.filter(c => c.deleted !== true && c.deleted !== 'true');
  const list = all
    // BUILD 399: por palabras sueltas ("maria perez" encuentra "María de los
    // Santos Pérez").
    .filter(c => _admBuscar(q, c.name, c.email, c.phone))
    .sort((a, b) => (b.loyaltyPoints || 0) - (a.loyaltyPoints || 0));

  const wrap = document.getElementById('loyaltyRankingList');
  if (!wrap) return;

  if (list.length === 0) {
    wrap.innerHTML = `<div style="color:#bbb;text-align:center;padding:24px;font-size:.88rem">Sin clientes</div>`;
    return;
  }

  wrap.innerHTML = list.map((c, i) => {
    const pts  = c.loyaltyPoints || 0;
    const lvl  = getLoyaltyLevel(pts);
    const cfg  = getLoyaltyConfig();
    const levs = cfg.levels || LOYALTY_LEVELS;
    const nextLvl = levs.find(l => l.min > pts);
    const pct  = nextLvl
      ? Math.min(100, Math.round((pts - lvl.min) / (nextLvl.min - lvl.min) * 100))
      : 100;
    const initials = c.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
    /* BUILD 436 · El PUESTO se pinta como número (1º, 2º, 3º…), no con las
     * medallas 🥇🥈🥉 que había antes.
     *
     * 🔴 POR QUÉ, Y LO DESCUBRIÓ EL DUEÑO MIRANDO SU PROPIA LISTA: en esta
     *    misma fila, dos casillas más a la derecha, está la etiqueta del
     *    NIVEL de fidelidad — y los niveles TAMBIÉN se llaman Bronce, Plata y
     *    Oro y TAMBIÉN usan medallas (ver LOYALTY_LEVELS, líneas 4181-4183).
     *    Había dos medallas por fila significando cosas distintas, pegadas, y
     *    el ojo las leía como una sola.
     *
     * 🔴 EL EFECTO MEDIDO EN SU PANTALLA: Carlos Manuel, con 81 pts y nivel
     *    BRONCE, lucía una medalla de PLATA por ir segundo en la lista.
     *    Mercasid, también Bronce, una de bronce — o sea dos clientes del
     *    MISMO nivel con medallas DISTINTAS. Y con tres clientes todos
     *    Bronce, el primero habría llevado ORO sin ser Oro.
     *
     * El puesto es una posición ordinal y cambia según quién más esté en la
     * lista; el nivel es una categoría ganada con puntos. Un número no se
     * confunde con una categoría. */
    return `
      <div style="display:flex;align-items:center;gap:12px;padding:10px 8px;border-bottom:1px solid #f5f5f5;${i===0?'background:#fdf3e7;border-radius:8px;':''}">
        <div style="font-size:.95rem;font-weight:900;color:${i<3?'#7c3aed':'#bbb'};min-width:26px;text-align:center">${i+1}º</div>
        <div style="width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,${lvl.color},${lvl.color}99);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.78rem;flex-shrink:0">${initials}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:.87rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.name}</div>
          <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
            <span style="font-size:.7rem;background:${lvl.bg};color:${lvl.color};border-radius:20px;padding:1px 7px;font-weight:700;border:1px solid ${lvl.color}44">${lvl.icon} ${lvl.name}</span>
            <div style="flex:1;background:#e0e0e0;border-radius:10px;height:4px;max-width:80px">
              <div style="height:100%;border-radius:10px;background:${lvl.color};width:${pct}%"></div>
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <div style="font-weight:800;color:${lvl.color};font-size:.95rem">${pts.toLocaleString('es-DO')}</div>
          <div style="font-size:.7rem;color:#bbb">pts</div>
        </div>
        <button onclick="openAdjustPointsModal('${c.id}')"
                title="Gestionar puntos"
                style="background:#f3eeff;color:#7c3aed;border:1px solid #d8b4fe;border-radius:6px;padding:5px 8px;cursor:pointer;font-size:.8rem;flex-shrink:0">
          <i class="fas fa-star"></i>
        </button>
      </div>`;
  }).join('');
}

function renderLoyaltyHist() {
  const tbody = document.getElementById('loyaltyHistTbody');
  if (!tbody) return;

  const all = customers;

  // Recopilar todos los movimientos con nombre del cliente
  const moves = [];
  all.forEach(c => {
    (c.loyaltyHistory || []).forEach(h => {
      moves.push({ clientName: c.name, clientId: c.id, ...h });
    });
  });

  // Ordenar por fecha descendente (usamos índice original como proxy)
  // Los movimientos ya están en orden inverso (unshift) dentro de cada cliente
  const countEl = document.getElementById('lHistCount');
  if (countEl) countEl.textContent = `${moves.length} movimiento${moves.length!==1?'s':''}`;

  if (moves.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#bbb;padding:24px">Sin movimientos aún</td></tr>`;
    return;
  }

  tbody.innerHTML = moves.slice(0, 100).map(m => {
    const ptsCls = m.pts > 0 ? 'color:#1a7c3e;font-weight:700' : m.pts < 0 ? 'color:#e53935;font-weight:700' : 'color:#888';
    const ptsStr = m.pts > 0 ? `+${m.pts}` : m.pts < 0 ? `${m.pts}` : '—';
    const initials = m.clientName.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
    return `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:8px">
            <div class="cust-avatar" style="width:30px;height:30px;font-size:.72rem">${initials}</div>
            <div>
              <div style="font-weight:600;font-size:.85rem">${m.clientName}</div>
            </div>
          </div>
        </td>
        <td><span style="${ptsCls}">${ptsStr} pts</span></td>
        <td style="font-size:.83rem;color:#555;max-width:220px">${m.reason || '—'}</td>
        <td style="font-size:.8rem;color:#888">${m.date || '—'}</td>
        <td><strong>${(m.balance||0).toLocaleString('es-DO')} pts</strong></td>
        <td>
          <button class="action-btn" onclick="openAdjustPointsModal('${m.clientId}')" title="Gestionar puntos"
                  style="background:#f3eeff;color:#7c3aed;border:1px solid #d8b4fe">
            <i class="fas fa-star"></i>
          </button>
        </td>
      </tr>`;
  }).join('');
}

/* Pinta una fecha que puede venir en DOS formatos distintos.
 *
 * 🔴 BUILD 421b · POR QUÉ HACE FALTA ESTO.
 *
 * `customers.lastLogin` y `customers.createdAt` son BIGINT en la base
 * (supabase_alter.sql:161 y :142), pero el JS les mandaba texto
 * («01/09/2026 14:30»). Postgres rechazaba la escritura y el `catch` la
 * descartaba como «no crítica», así que **el último acceso de los clientes
 * nunca se guardó**. Desde el 421b se manda el número, que es lo correcto.
 *
 * Pero quedan filas viejas: las de `staff`, que SÍ se guardaron bien como
 * número desde el build 397, y cualquier fila donde alguna vez entrase texto.
 * Si esta función asumiera un solo formato, el panel mostraría
 * «1756742400000» o «Invalid Date» según el caso.
 *
 * Regla: si son solo dígitos, es epoch en milisegundos → se formatea.
 * Si no, ya es texto legible → se devuelve tal cual. */
function _fechaFlexible(valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  const s = String(valor).trim();
  if (/^\d+$/.test(s)) {
    let ms = Number(s);
    // Un epoch en SEGUNDOS son 10 dígitos; en milisegundos, 13.
    if (s.length <= 10) ms = ms * 1000;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '—';
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }
  return s;
}

// Calcula puntos ganados por un total de compra (sin fracciones)
function calcPoints(total) {
  const cfg = getLoyaltyConfig();
  const pesos  = cfg.pesosPerPoint || 10;
  const earned = cfg.pointsEarned  || 1;
  return Math.floor((total || 0) / pesos) * earned;
}

/* 🔴 BUILD 426b · SOBRE QUÉ MONTO SE GANAN LOS PUNTOS — decisión A del dueño
 *
 * EL PROBLEMA QUE ESTO ARREGLA (la «doble penalidad»):
 *
 * `calcPoints` recibía `order.total`, y el total ya viene REBAJADO por el
 * canje. Un cliente con 300 pts en un pedido de RD$ 1.000 que canjea 200:
 *
 *     paga 800 · gasta 200 pts · gana calcPoints(800) = 80 → queda en 180
 *     sin canjear:                gana calcPoints(1000) = 100 → queda en 400
 *
 * Canjear le costaba 220 puntos, no 200. El cliente que usa el beneficio
 * salía castigado por usarlo. Con cupones el defecto ya existía; nadie lo
 * notaba porque el canje no existía todavía.
 *
 * LA REGLA (decisión A): los puntos se ganan sobre lo que el cliente pagó de
 * su bolsillo ANTES DEL ENVÍO, sin restar lo que pagó con puntos:
 *
 *     base = subtotal − descuento_de_cupón
 *
 * Y por qué cada término:
 *
 * · SE SUMA de vuelta `puntosDescuento` (o se parte del subtotal, que es lo
 *   mismo): los puntos NO son un descuento comercial, son un medio de pago.
 *   El cliente ya «pagó» esos RD$ 200 cuando acumuló los puntos. Restarlos
 *   otra vez es cobrárselos dos veces.
 *
 * · SE RESTA el descuento del cupón: ese dinero NO entró a la caja y nadie lo
 *   pagó nunca. Premiar con puntos un dinero que el supermercado regaló sería
 *   regalar dos veces sobre lo mismo.
 *
 * · SE EXCLUYE el envío: es un costo de logística que se paga a un tercero,
 *   no consumo del cliente. Coherente con la decisión 2 (los puntos no pagan
 *   el envío), así que tampoco generan puntos.
 *
 * · SE EXCLUYE `ceroCentavos`: es un redondeo de céntimos, ruido contable.
 *
 * 🔴 POR QUÉ NO SE TOCÓ `calcPoints`: esa función convierte pesos en puntos y
 * lo hace bien. El defecto nunca estuvo ahí, sino en QUÉ MONTO se le pasaba.
 * Cambiarla por dentro habría escondido la regla de negocio dentro de una
 * calculadora, y quien leyera `calcPoints(order.total)` seguiría creyendo que
 * los puntos se ganan sobre el total. Se separa el «cuánto vale un peso en
 * puntos» del «sobre qué monto se cuenta».
 *
 * 🔴 PEDIDOS VIEJOS: los de antes del 426 no tienen `puntosDescuento` (llega
 * `undefined` → 0) y su `subtotal` ya está guardado. La fórmula les da el
 * mismo resultado de siempre. No hay que migrar nada ni recalcular historia.
 *
 * 🔴 RESPALDO SI FALTA EL SUBTOTAL: alguna fila antigua puede tener `subtotal`
 * nulo. En ese caso se reconstruye desde el total sumando lo que se le restó,
 * en vez de devolver 0 y dejar al cliente sin sus puntos en silencio.
 *
 * @param   {object} order  Pedido tal como está en memoria
 * @returns {number}        Monto en RD$ sobre el que se ganan puntos
 */
function baseParaPuntos(order) {
  if (!order) return 0;

  const cupon = Number(order.descuentoMonto) || 0;
  const ptsRD = Number(order.puntosDescuento) || 0;
  const envio = Number(order.shipping ?? order.envio) || 0;

  let subtotal = Number(order.subtotal);

  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    /* Pedido antiguo sin subtotal: se rehace desde el total deshaciendo lo que
     * el checkout le restó. `descuento` es el acumulado (cupón + puntos), así
     * que se usa ese y no `descuentoMonto` para no dejarse nada fuera. */
    const desc  = Number(order.descuento) || 0;
    const cero  = Number(order.ceroCentavos) || 0;
    const total = Number(order.total) || 0;
    subtotal = Math.max(0, total + cero + desc - envio);
  }

  /* El descuento del cupón puede venir en `descuentoMonto` (monto fijo) o solo
   * dentro de `descuento` (porcentaje). Si el pedido tuvo canje, `descuento`
   * es cupón + puntos, así que el cupón es la diferencia. */
  let cuponReal = cupon;
  if (!cuponReal) {
    const acumulado = Number(order.descuento) || 0;
    cuponReal = Math.max(0, acumulado - ptsRD);
  }

  return Math.max(0, subtotal - cuponReal);
}

// Añade puntos a un cliente y registra en historial
function addPointsToCustomer(customerId, pts, reason, orderId = null) {
  if (pts === 0) return;
  const idx = customers.findIndex(c => c.id === customerId);
  if (idx === -1) return;

  if (!customers[idx].loyaltyPoints)   customers[idx].loyaltyPoints   = 0;
  if (!customers[idx].loyaltyHistory)  customers[idx].loyaltyHistory  = [];

  customers[idx].loyaltyPoints     += pts;
  if (customers[idx].loyaltyPoints < 0) customers[idx].loyaltyPoints = 0;
  customers[idx].loyaltyLastActivity = Date.now();

  customers[idx].loyaltyHistory.unshift({
    date:    new Date().toLocaleDateString('es-DO'),
    pts,
    reason,
    orderId,
    balance: customers[idx].loyaltyPoints
  });

  /* 🔴 BUILD 419 · Antes esta línea hacía `DB.patchCustomer` directo, o sea un
   * PATCH a la tabla con la llave `anon` que está publicada en el código fuente
   * del sitio. Cualquiera podía regalarse puntos desde la consola del navegador
   * sin ser empleado — y 1 punto vale RD$ 1 al canjear, así que era dinero.
   * Ahora pasa por `admin_ajustar_puntos`, que exige vale de panel y registra
   * QUIÉN hizo el movimiento en el historial.
   *
   * Se corrigen además dos defectos que estaban en la línea anterior:
   *
   * 1. `loyaltyLastActivity` se calculaba arriba (línea 4337) y NO se enviaba.
   *    Es la fecha que usa `checkPointsExpiry` para caducar a los 6 meses, así
   *    que se actualizaba en pantalla y se perdía al recargar: un cliente que
   *    compra cada mes podía perder sus puntos porque en la base su "última
   *    actividad" seguía congelada. La RPC ahora la escribe siempre.
   *
   * 2. `customers[customers.findIndex(...)]` aparecía TRES veces en la misma
   *    línea cuando `idx` ya existía desde la 4329.
   *
   * El saldo autoritativo lo calcula la base, no el navegador: se le manda el
   * DELTA (`pts`) y ella devuelve el saldo resultante. Si dos empleados dan
   * puntos al mismo cliente a la vez, el `FOR UPDATE` de la RPC lo serializa;
   * antes el último PATCH sobrescribía al otro. */
  DB.adjustCustomerPoints(customerId, pts, reason, orderId)
    .then(res => {
      if (!res) return;
      const j = customers.findIndex(c => c.id === customerId);
      if (j === -1) return;
      /* La base manda: se sobrescribe lo que el navegador había supuesto. */
      if (typeof res.puntos === 'number')     customers[j].loyaltyPoints       = res.puntos;
      if (res.nivel)                          customers[j].loyaltyTier         = res.nivel;
      if (res.historial)                      customers[j].loyaltyHistory      = res.historial;
      if (res.ultima_actividad)               customers[j].loyaltyLastActivity = Number(res.ultima_actividad);
      DBCached.invalidateCustomers();
    })
    .catch(logFail(`guardar los puntos de "${customers[idx].name}"`));
  DBCached.invalidateCustomers();
}

// Verifica y aplica vencimiento de puntos (6 meses sin actividad)
function checkPointsExpiry(customer) {
  if (!customer.loyaltyLastActivity || !customer.loyaltyPoints) return customer;
  const lastAct   = new Date(Number(customer.loyaltyLastActivity));
  const monthsDiff = (Date.now() - lastAct) / (1000 * 60 * 60 * 24 * 30);
  if (monthsDiff >= LOYALTY.expiryMonths && customer.loyaltyPoints > 0) {
    customer.loyaltyPoints        = 0;
    customer.loyaltyLastActivity  = Date.now();
    if (!customer.loyaltyHistory) customer.loyaltyHistory = [];
    customer.loyaltyHistory.unshift({
      date:    new Date().toLocaleDateString('es-DO'),
      pts:     0,
      reason:  `⏰ Puntos vencidos por inactividad (${LOYALTY.expiryMonths} meses)`,
      balance: 0
    });
  }
  return customer;
}

// Renderiza el badge de nivel para usarlo en tablas
function loyaltyBadgeHTML(points) {
  const lvl = getLoyaltyLevel(points || 0);
  return `<span style="display:inline-flex;align-items:center;gap:4px;background:${lvl.bg};color:${lvl.color};border-radius:20px;padding:2px 9px;font-size:.72rem;font-weight:700;border:1px solid ${lvl.color}33">${lvl.icon} ${lvl.name}</span>`;
}

// Modal de ajuste manual de puntos
function openAdjustPointsModal(customerId) {
  const c = customers.find(x => x.id === customerId);
  if (!c) return;
  checkPointsExpiry(c);
  const pts   = c.loyaltyPoints || 0;
  const lvl   = getLoyaltyLevel(pts);
  const nextLvl = LOYALTY.levels.find(l => l.min > pts);
  const ptsToNext = nextLvl ? nextLvl.min - pts : null;

  // Historial (últimas 10 entradas)
  const history = (c.loyaltyHistory || []).slice(0, 10);
  const histHTML = history.length === 0
    ? `<div style="color:#bbb;text-align:center;padding:16px;font-size:.85rem">Sin movimientos aún</div>`
    : history.map(h => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid #f0f0f0;font-size:.83rem">
          <div>
            <span style="color:${h.pts > 0 ? '#1a7c3e' : h.pts < 0 ? '#e53935' : '#888'};font-weight:700">
              ${h.pts > 0 ? '+' : ''}${h.pts !== 0 ? h.pts + ' pts' : '—'}
            </span>
            <span style="color:#666;margin-left:8px">${h.reason}</span>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px">
            <span style="font-size:.72rem;color:#aaa">${h.date}</span>
            <span style="font-size:.72rem;color:#888">Saldo: <b>${h.balance}</b></span>
          </div>
        </div>`).join('');

  document.getElementById('orderModalTitle').textContent = `🎯 Puntos — ${c.name}`;
  document.getElementById('orderModalBody').innerHTML = `
    <!-- Tarjeta de nivel -->
    <div style="background:${lvl.bg};border:2px solid ${lvl.color}44;border-radius:14px;padding:18px 20px;margin-bottom:18px;display:flex;align-items:center;gap:16px">
      <div style="font-size:2.6rem;line-height:1">${lvl.icon}</div>
      <div style="flex:1">
        <div style="font-size:1rem;font-weight:800;color:${lvl.color}">${lvl.name}</div>
        <div style="font-size:1.8rem;font-weight:900;color:${lvl.color};line-height:1.1">${pts.toLocaleString('es-DO')} <span style="font-size:.9rem">pts</span></div>
        ${ptsToNext !== null
          ? `<div style="font-size:.75rem;color:#888;margin-top:4px">Faltan <b>${ptsToNext}</b> pts para <b>${nextLvl.name} ${nextLvl.icon}</b></div>
             <div style="background:#e0e0e0;border-radius:10px;height:6px;margin-top:6px;overflow:hidden">
               <div style="height:100%;border-radius:10px;background:${lvl.color};width:${Math.min(100,Math.round((pts - lvl.min)/(nextLvl.min - lvl.min)*100))}%;transition:width .4s"></div>
             </div>`
          : `<div style="font-size:.75rem;color:${lvl.color};margin-top:4px;font-weight:700">🏆 Nivel máximo alcanzado</div>`
        }
      </div>
    </div>

    <!-- Ajuste manual -->
    <div style="background:#f8f9fa;border-radius:10px;padding:14px 16px;margin-bottom:16px">
      <div style="font-weight:700;font-size:.88rem;margin-bottom:10px;color:#333"><i class="fas fa-sliders" style="color:#1a7c3e;margin-right:6px"></i>Ajuste manual de puntos</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
        <div style="flex:1;min-width:100px">
          <label style="font-size:.75rem;color:#888;display:block;margin-bottom:4px">Puntos (+ bonificar / − descontar)</label>
          <input type="number" id="adjPtsAmount" placeholder="Ej: 50 ó -30"
                 style="width:100%;border:1.5px solid #e0e0e0;border-radius:8px;padding:8px 10px;font-size:.92rem;outline:none" />
        </div>
        <div style="flex:2;min-width:160px">
          <label style="font-size:.75rem;color:#888;display:block;margin-bottom:4px">Motivo</label>
          <input type="text" id="adjPtsReason" placeholder="Ej: Bono bienvenida, Canje solicitado…"
                 style="width:100%;border:1.5px solid #e0e0e0;border-radius:8px;padding:8px 10px;font-size:.92rem;outline:none" />
        </div>
        <button onclick="applyPointsAdjustment('${c.id}')"
                style="background:#1a7c3e;color:#fff;border:none;border-radius:8px;padding:9px 18px;font-weight:700;cursor:pointer;font-size:.88rem;white-space:nowrap">
          <i class="fas fa-check"></i> Aplicar
        </button>
      </div>
    </div>

    <!-- Historial -->
    <div style="font-weight:700;font-size:.88rem;margin-bottom:8px;color:#333"><i class="fas fa-clock-rotate-left" style="color:#1a7c3e;margin-right:6px"></i>Historial (últimos 10 movimientos)</div>
    <div style="max-height:220px;overflow-y:auto;padding-right:4px">${histHTML}</div>

    <div style="margin-top:14px;display:flex;gap:10px">
      <button class="btn-secondary" style="flex:1" onclick="closeOrderModal();openCustomerModal('${c.id}')"><i class="fas fa-pen"></i> Editar cliente</button>
    </div>`;

  document.getElementById('orderModalBackdrop').classList.remove('hidden');
}

// Aplica el ajuste desde el modal
function applyPointsAdjustment(customerId) {
  const amtEl    = document.getElementById('adjPtsAmount');
  const reasonEl = document.getElementById('adjPtsReason');
  const amt    = parseInt(amtEl?.value || '0', 10);
  const reason = (reasonEl?.value || '').trim() || 'Ajuste manual';

  if (isNaN(amt) || amt === 0) {
    showAdminToast('Introduce un valor distinto de 0', 'error'); return;
  }
  addPointsToCustomer(customerId, amt, `✏️ ${reason}`);
  showAdminToast(`${amt > 0 ? '+' : ''}${amt} puntos aplicados a ${customers.find(c=>c.id===customerId)?.name}`, 'success');
  // Refrescar el modal
  openAdjustPointsModal(customerId);
}

// ─── CLIENTES ─────────────────────────────────────────────────────────────────

// ── Estadísticas de cliente calculadas EN VIVO desde los pedidos ──────────────
// Las columnas customers.orders / spent / lastOrder son contadores denormalizados
// que solo se incrementan al crear un pedido (app.js:2986 y admin.v33.js:3174).
// Nunca se recalculan, así que se desincronizan con: cancelaciones, pedidos
// borrados, pedidos creados antes de que existiera ese código, o un PATCH que
// falla en silencio (todos usan .catch(() => {})). Por eso aquí NO se leen:
// se cuentan los pedidos reales. Los contadores solo se usan como respaldo si
// el array de pedidos no está disponible.

const _txt = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Etiqueta corta de un pedido: "#12". Si el pedido es antiguo y su
 *  order_number es el UUID entero, se abrevia a los 6 últimos caracteres
 *  ("#4C9A1F") en vez de escupir 36 caracteres en pantalla. */
function _orderShortLabel(o) {
  if (!o) return '—';
  const n = String(o.order_number ?? o.id ?? '').trim();
  if (!n) return '—';
  if (/^\d{1,6}$/.test(n)) return '#' + n;                    // correlativo normal
  return '#' + n.replace(/-/g, '').slice(-6).toUpperCase();   // UUID → cola corta
}

/** Las fechas se guardan como "dd/mm/aaaa HH:MM" (app.js:2886), que Date() no
 *  entiende. Se convierte a milisegundos para poder ordenar. */
function _orderTime(o) {
  if (o?.created_at) { const t = Number(o.created_at); if (!isNaN(t) && t > 0) return t; }
  const m = String(o?.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime();
  const t = Date.parse(o?.date || '');
  return isNaN(t) ? 0 : t;
}

/** Pedidos de un cliente. El email manda (identificador fiable); si el pedido
 *  no lo trae, se compara por nombre normalizado. Misma regla que js/chat.js. */
function _ordersOfCustomer(c) {
  if (!Array.isArray(orders) || !orders.length) return null;   // null = sin datos
  const email  = _txt(c.email);
  const nombre = _txt(c.name);
  return orders.filter(o => {
    if (o.deleted) return false;
    if (String(o.clientId || '') && String(o.clientId) === String(c.id)) return true;
    const oe = _txt(o.email);
    if (email && oe) return oe === email;
    return nombre && _txt(o.customer) === nombre;
  });
}

/** {count, spent, cancelled, last, lastLabel} de un cliente. */
function _customerStats(c) {
  const mine = _ordersOfCustomer(c);

  // Sin pedidos cargados (fallo de red, vista abierta antes de tiempo):
  // devolvemos los contadores guardados para no mostrar ceros falsos.
  if (mine === null) {
    return {
      count: Number(c.orders) || 0,
      spent: Number(c.spent)  || 0,
      cancelled: 0,
      lastLabel: c.lastOrder || '—',
      estimado: true,
    };
  }

  const validos = mine.filter(o => o.status !== 'cancelado');
  const last    = mine.slice().sort((a, b) => _orderTime(a) - _orderTime(b)).pop();

  return {
    count:     validos.length,
    spent:     validos.reduce((s, o) => s + (Number(o.total) || 0), 0),
    cancelled: mine.length - validos.length,
    lastLabel: last ? `${_orderShortLabel(last)} · ${last.date || 's/f'}` : '—',
    estimado:  false,
  };
}

/** Teléfono siempre con guiones al mostrarlo, venga como venga de la BD. */
const _telAdmin = v => (typeof fmtPhoneDO === 'function' ? fmtPhoneDO(v) : (v || ''));

function renderCustomers() {
  const q    = document.getElementById('custSearch')?.value || '';
  const sort = document.getElementById('custSortFilter')?.value || '';

  /* BUILD 467 · LAS CUENTAS ELIMINADAS NO SE LISTAN.
   *
   * 🔴 El dueño borró una cuenta de prueba con el mecanismo nuevo
   *    (`cliente_borrar_cuenta`, exigido por Apple) y la ficha siguió
   *    apareciendo aquí — y lo peor: **con la etiqueta verde «✅ Habilitado»**.
   *    Una cuenta eliminada mostrada como habilitada es un dato falso en
   *    pantalla, del mismo tipo que los widgets del build 459.
   *
   *    La causa: el borrado es LÓGICO (`deleted = true`) porque `orders`
   *    referencia el id y un DELETE físico dejaría pedidos huérfanos. El
   *    panel nunca había filtrado por esa columna porque hasta ahora ningún
   *    cliente podía borrarse a sí mismo.
   *
   * ⚠️ Se filtra AQUÍ y no en la carga de datos a propósito: `customers` lo
   *    usan también las estadísticas de fidelidad y el buscador de pedidos.
   *    Quitarlas del origen cambiaría cifras que nadie ha pedido cambiar. */
  const vivos = customers.filter(c => c.deleted !== true && c.deleted !== 'true');

  // BUILD 399: por palabras sueltas. El teléfono sigue encontrándose por
  // coincidencia literal dentro de _admBuscar().
  let list = vivos.filter(c => _admBuscar(q, c.name, c.email, c.phone));

  if (sort === 'name')   list = list.sort((a,b) => a.name.localeCompare(b.name));
  // Ordenar por los mismos números que se muestran (calculados), no por los
  // contadores guardados, o la lista saldría ordenada por cifras que no se ven.
  if (sort === 'spent')  list = list.sort((a,b) => _customerStats(b).spent - _customerStats(a).spent);
  if (sort === 'orders') list = list.sort((a,b) => _customerStats(b).count - _customerStats(a).count);

  const total = list.length;
  const pg    = _pages.customers;
  const start = (pg - 1) * PAGE_SIZE;
  const page  = list.slice(start, start + PAGE_SIZE);
  const from  = total === 0 ? 0 : start + 1;
  const to    = Math.min(start + PAGE_SIZE, total);

  document.getElementById('custCount').textContent =
    total === 0 ? 'Sin resultados' : `${from}–${to} de ${total} cliente${total !== 1 ? 's' : ''}`;

  // BUILD 399: aviso visible en lugar de una tabla en blanco.
  if (total === 0) {
    _admSinResultados('customersTbody', !!q.trim(), 'No se encontraron clientes');
    _renderPaginator('custPaginator', 1, 0, 'customers', 'customersTable');
    return;
  }

  document.getElementById('customersTbody').innerHTML = page.map((c,i) => {
    // Estado: habilitado / deshabilitado (controla acceso a la tienda)
    const statusMap   = { habilitado:'cst-activo', deshabilitado:'cst-inactivo', activo:'cst-activo', inactivo:'cst-inactivo' };
    const statusLabel = { habilitado:'✅ Habilitado', deshabilitado:'🚫 Deshabilitado', activo:'✅ Habilitado', inactivo:'🚫 Deshabilitado' };
    const stCls    = statusMap[c.status] || 'cst-activo';
    // Ranking: bronce / plata / oro / vip (independiente del estado)
    const rankingMap   = { vip:'cst-vip', oro:'cst-oro', plata:'cst-plata', bronce:'cst-bronce' };
    const rankingLabel = { vip:'💎 VIP', oro:'🥇 Oro', plata:'🥈 Plata', bronce:'🥉 Bronce' };
    const rkVal  = (c.loyaltyTier || 'bronce').toLowerCase();
    const rkCls  = rankingMap[rkVal]  || 'cst-bronce';
    const rkLbl  = rankingLabel[rkVal] || '🥉 Bronce';
    const initials = c.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
    // Indicador de acceso a la tienda (tiene contraseña o es OAuth?)
    const _isOAuth   = !!(c.authProvider && c.authProvider !== '');
    const _oauthIcon = c.authProvider === 'apple' ? 'fa-apple' : 'fa-google';
    const _oauthLbl  = c.authProvider === 'apple' ? 'Apple' : 'Google';
    const accessIcon = _isOAuth
      ? `<span title="Accede vía ${_oauthLbl}" style="display:inline-flex;align-items:center;gap:3px;background:#e8f0ff;color:#1a56c4;border-radius:12px;padding:2px 8px;font-size:.72rem;font-weight:600"><i class="fab ${_oauthIcon}"></i> ${_oauthLbl}</span>`
      : (c.has_password ?? !!c.password)
        ? `<span title="Puede iniciar sesión en la tienda" style="display:inline-flex;align-items:center;gap:3px;background:#e8f5ee;color:#1a7c3e;border-radius:12px;padding:2px 8px;font-size:.72rem;font-weight:600"><i class="fas fa-circle-check"></i> Acceso</span>`
        : `<span title="Sin contraseña — no puede entrar a la tienda" style="display:inline-flex;align-items:center;gap:3px;background:#fff3cd;color:#856404;border-radius:12px;padding:2px 8px;font-size:.72rem;font-weight:600"><i class="fas fa-lock"></i> Sin acceso</span>`;
    // Pedidos / gastado / último pedido: calculados en vivo, no leídos del cliente
    const st = _customerStats(c);
    return `
    <tr>
      <td><strong>${i+1}</strong></td>
      <td>
        <div style="display:flex;align-items:center;gap:10px">
          <div class="cust-avatar">${initials}</div>
          <div>
            <div style="font-weight:600">${c.name}</div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:3px">
              <span class="cust-status ${stCls}">${statusLabel[c.status]||'✅ Habilitado'}</span>
              <span class="cust-status ${rkCls}">${rkLbl}</span>
              ${accessIcon}
            </div>
          </div>
        </div>
      </td>
      <td>${c.email}</td>
      <td>${_telAdmin(c.phone) || '&mdash;'}</td>
      <td style="max-width:160px;font-size:0.83rem;color:#555">${c.address || '&mdash;'}</td>
      <td><strong>${st.count}</strong>${st.cancelled ? `<br><small style="color:#c62828;font-size:.7rem">${st.cancelled} cancelado${st.cancelled > 1 ? 's' : ''}</small>` : ''}</td>
      <td><strong style="color:#1a7c3e">RD$ ${fmt$(st.spent)}</strong></td>
      <td style="font-size:.82rem">${st.lastLabel}</td>
      <td>
        <div class="action-btns">
          <button class="action-btn action-btn-view" onclick="viewCustomerDetail('${c.id}')" title="Ver detalle"><i class="fas fa-eye"></i></button>
          <button class="action-btn" onclick="openAdjustPointsModal('${c.id}')" title="Puntos" style="background:#f3eeff;color:#7c3aed;border:1px solid #d8b4fe"><i class="fas fa-star"></i></button>
          <button class="action-btn action-btn-edit" onclick="openCustomerModal('${c.id}')" title="Editar"><i class="fas fa-pen"></i></button>
          <button class="action-btn action-btn-del"  onclick="askDeleteCustomer('${c.id}')" title="Eliminar"><i class="fas fa-trash"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('');

  _renderPaginator('custPaginator', pg, total, 'customers', 'customersTable');
}

function openCustomerModal(id) {
  editingCustomerId = id || null;
  const isEdit = !!id;
  document.getElementById('custModalTitle').textContent = isEdit ? 'Editar Cliente' : 'Nuevo Cliente';

  // Ajustar etiquetas e indicadores de contraseña según modo
  const passHint = document.getElementById('cPassHint');
  const passReq  = document.getElementById('cPassReq');
  const pass2Req = document.getElementById('cPass2Req');
  // Limpiar contraseñas siempre
  const cp  = document.getElementById('cPassword');
  const cp2 = document.getElementById('cPassword2');
  if (cp)  cp.value  = '';
  if (cp2) cp2.value = '';

  if (isEdit) {
    // Modo edición: contraseña OPCIONAL — quitar asterisco, mostrar hint, limpiar bordes de error
    if (passHint) passHint.classList.remove('hidden');
    if (passReq)  passReq.style.display  = 'none';
    if (pass2Req) pass2Req.style.display = 'none';
    if (cp)  {
      cp.placeholder   = 'Nueva contraseña (opcional)';
      cp.style.borderColor = '';
      cp.style.boxShadow   = '';
    }
    if (cp2) {
      cp2.placeholder  = 'Repetir nueva contraseña';
      cp2.style.borderColor = '';
      cp2.style.boxShadow   = '';
    }
  } else {
    // Modo creación: contraseña OBLIGATORIA — mostrar asterisco, ocultar hint
    if (passHint) passHint.classList.add('hidden');
    if (passReq)  passReq.style.display  = '';
    if (pass2Req) pass2Req.style.display = '';
    if (cp)  cp.placeholder  = 'Mínimo 6 caracteres';
    if (cp2) cp2.placeholder = 'Repetir contraseña';
  }

  if (isEdit) {
    const c = customers.find(x => x.id === id);
    if (!c) return;
    document.getElementById('cName').value    = c.name    || '';
    document.getElementById('cEmail').value   = c.email   || '';
    setPhoneValue('cPhone', 'cPhonePrefix', c.phone || '');
    document.getElementById('cCedula').value  = c.cedula  || '';
    document.getElementById('cAddress').value = c.address || '';
    document.getElementById('cCity').value    = c.city    || '';
    // Normalizar status legacy (activo→habilitado, inactivo→deshabilitado)
    const rawStatus = (c.status || 'habilitado').toLowerCase();
    const normStatus = rawStatus === 'activo' ? 'habilitado' : rawStatus === 'inactivo' ? 'deshabilitado' : rawStatus;
    document.getElementById('cStatus').value   = normStatus;
    /* 🔴 BUILD 425 · NIVEL INFORMATIVO, NO EDITABLE.
     *
     * El nivel lo calcula la base desde los puntos. Se deja el desplegable
     * para MOSTRARLO —así el empleado ve de un golpe en qué nivel está el
     * cliente— pero deshabilitado, porque elegirlo a mano no serviría de nada:
     * `admin_ajustar_puntos` lo recalcularía en el primer pedido.
     *
     * Se pinta también el saldo de puntos y lo que falta para el nivel
     * siguiente, que es la información que de verdad explica POR QUÉ está en
     * ese nivel. Un campo bloqueado sin explicación se percibe como un fallo. */
    const rawRanking = (c.loyaltyTier || 'bronce').toLowerCase();
    const selRk = document.getElementById('cRanking');
    selRk.value    = rawRanking;
    selRk.disabled = true;
    selRk.title    = 'El nivel lo calcula el sistema según los puntos acumulados';

    const _ptsCli = Number(c.loyaltyPoints || 0);
    const _lvls   = (typeof LOYALTY_LEVELS !== 'undefined') ? LOYALTY_LEVELS : [];
    const _sig    = _lvls.find(l => l.min > _ptsCli);
    const _ayuda  = document.getElementById('cRankingAyuda');
    if (_ayuda) {
      _ayuda.innerHTML = _sig
        ? `<i class="fas fa-circle-info"></i> ${_ptsCli} puntos acumulados — `
          + `le faltan <b>${_sig.min - _ptsCli}</b> para ${_sig.icon} ${_sig.name}. `
          + `El nivel lo calcula el sistema, no se asigna a mano.`
        : `<i class="fas fa-circle-info"></i> ${_ptsCli} puntos acumulados — `
          + `nivel máximo alcanzado. El nivel lo calcula el sistema.`;
    }
    document.getElementById('cNotes').value   = c.notes   || '';
    document.getElementById('cMapLink').value = c.mapLink || '';
    previewCustMap();

    // ── GPS: mostrar iframe con coordenadas si el cliente las tiene ──
    _renderCustGpsPreview(c.locLat, c.locLng);

    // ── OAuth: mostrar info o form de contraseña según tipo de cliente ──
    const custAccessForm = document.getElementById('custAccessForm');
    const cOauthInfo     = document.getElementById('cOauthInfo');
    const isOAuthClient  = !!(c.authProvider && c.authProvider !== '');

    if (isOAuthClient) {
      // Ocultar form de contraseña — mostrar bloque informativo OAuth
      if (custAccessForm) custAccessForm.style.display = 'none';
      if (cOauthInfo) {
        const oauthProviderLabel = c.authProvider === 'apple' ? 'Apple ID' : 'Google';
        const oauthProviderIcon  = c.authProvider === 'apple' ? 'fa-apple' : 'fa-google';
        document.getElementById('cOauthInfoHeader').innerHTML =
          `<i class="fab ${oauthProviderIcon}"></i> Acceso vía ${oauthProviderLabel}`;
        document.getElementById('cOauthInfoBody').innerHTML =
          `<i class="fab ${oauthProviderIcon}" style="font-size:1.2rem"></i>
           <span>Este cliente inicia sesión con su cuenta de <strong>${oauthProviderLabel}</strong>. No necesita ni puede tener contraseña manual asignada.</span>`;
        cOauthInfo.style.display = '';
      }
    } else {
      // Restaurar form de contraseña — ocultar bloque OAuth
      if (custAccessForm) custAccessForm.style.display = '';
      if (cOauthInfo)     cOauthInfo.style.display     = 'none';
    }
  } else {
    setPhoneValue('cPhone', 'cPhonePrefix', '');
    ['cName','cEmail','cCedula','cAddress','cCity','cNotes','cMapLink'].forEach(f => {
      document.getElementById(f).value = '';
    });
    document.getElementById('cStatus').value  = 'habilitado';
    document.getElementById('cRanking').value = 'bronce';
    // Modo nuevo cliente: siempre mostrar form contraseña, ocultar OAuth
    const custAccessForm = document.getElementById('custAccessForm');
    const cOauthInfo     = document.getElementById('cOauthInfo');
    if (custAccessForm) custAccessForm.style.display = '';
    if (cOauthInfo)     cOauthInfo.style.display     = 'none';
    previewCustMap();
    _renderCustGpsPreview(null, null);
  }
  document.getElementById('custModalBackdrop').classList.remove('hidden');
  setTimeout(() => document.getElementById('cName').focus(), 100);
}

/** Resalta un campo en rojo para indicar error de validación */
function _markError(fieldId) {
  const el = document.getElementById(fieldId);
  if (el) {
    el.style.borderColor = '#e53935';
    el.style.boxShadow   = '0 0 0 2px rgba(229,57,53,.18)';
    // Quitar el rojo cuando el usuario empieza a corregir
    el.addEventListener('input', function clear() {
      el.style.borderColor = '';
      el.style.boxShadow   = '';
      el.removeEventListener('input', clear);
    }, { once: true });
  }
}

function toggleCustPass(fieldId, iconId) {
  const inp  = document.getElementById(fieldId);
  const icon = document.getElementById(iconId);
  if (!inp) return;
  inp.type = inp.type === 'password' ? 'text' : 'password';
  if (icon) icon.className = inp.type === 'password' ? 'fas fa-eye' : 'fas fa-eye-slash';
}

function closeCustomerModal() {
  _savingCustomer = false;
  document.getElementById('custModalBackdrop').classList.add('hidden');
  editingCustomerId = null;
  const cp  = document.getElementById('cPassword');
  const cp2 = document.getElementById('cPassword2');
  if (cp)  cp.value  = '';
  if (cp2) cp2.value = '';
  const ml = document.getElementById('cMapLink');
  if (ml) ml.value = '';
  previewCustMap();
}

// ── Preview del mapa en el modal de cliente ───────────────────────────────────
function previewCustMap() {
  const url     = (document.getElementById('cMapLink')?.value || '').trim();
  const preview = document.getElementById('cMapPreview');
  const frame   = document.getElementById('cMapFrame');
  const btn     = document.getElementById('cMapLinkBtn');
  if (!preview || !frame) return;

  if (!url) {
    preview.style.display = 'none';
    if (btn) btn.style.display = 'none';
    frame.src = '';
    return;
  }

  // Mostrar botón "Ver"
  if (btn) { btn.href = url; btn.style.display = ''; }

  // ── URL corta goo.gl / maps.app → el iframe no puede seguir redirects.
  //    Usar Google Maps embed con la dirección de texto del cliente (sin API Key)
  if (url.includes('goo.gl') || url.includes('maps.app')) {
    const oldPh = document.getElementById('cMapPlaceholder');
    if (oldPh) oldPh.style.display = 'none';
    frame.style.display = 'block';

    const addrVal = (document.getElementById('cAddress')?.value || '').trim();
    const cityVal = (document.getElementById('cCity')?.value || '').trim();
    const query   = [addrVal, cityVal].filter(Boolean).join(', ');

    // Ocultar overlay anterior si existía
    const oldOv = document.getElementById('cMapOverlay');
    if (oldOv) oldOv.style.display = 'none';

    if (query) {
      // Google Maps embed con dirección de texto — no requiere API Key
      frame.src = `https://maps.google.com/maps?q=${encodeURIComponent(query + ', República Dominicana')}&output=embed&z=17`;
      frame.style.display = 'block';
      // Overlay transparente encima del iframe → al tocar abre el link ORIGINAL (pin exacto)
      preview.style.position = 'relative';
      let ov = document.getElementById('cMapOverlay');
      if (!ov) {
        ov = document.createElement('a');
        ov.id = 'cMapOverlay';
        ov.target = '_blank';
        ov.rel = 'noopener';
        ov.title = 'Abrir ubicación exacta en Google Maps';
        ov.style.cssText = 'position:absolute;inset:0;z-index:2;display:block;cursor:pointer;';
        preview.appendChild(ov);
      }
      ov.href = url;
      ov.style.display = 'block';
      preview.style.display = '';
    } else {
      // Sin dirección → placeholder simple con botón
      frame.style.display = 'none';
      let ph = document.getElementById('cMapPlaceholder');
      if (!ph) { ph = document.createElement('div'); ph.id = 'cMapPlaceholder'; preview.appendChild(ph); }
      ph.style.cssText = 'display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;height:180px;background:linear-gradient(135deg,#e8f0fe,#d2e3fc);';
      ph.innerHTML = '<i class="fas fa-map-location-dot" style="font-size:2.5rem;color:#1a56c4;opacity:.8"></i>'
        + '<a href="' + url + '" target="_blank" rel="noopener" '
        + 'style="padding:8px 20px;background:#1a56c4;color:#fff;border-radius:8px;font-size:.8rem;text-decoration:none;font-weight:600">'
        + '<i class="fas fa-external-link-alt"></i> Abrir en Google Maps</a>';
      ph.style.display = 'flex';
      preview.style.display = '';
    }
    return;
  }

  // URL normal → ocultar overlay y placeholder si existían
  const ov = document.getElementById('cMapOverlay');
  if (ov) ov.style.display = 'none';
  const ph = document.getElementById('cMapPlaceholder');
  if (ph) ph.style.display = 'none';
  frame.style.display = 'block';

  // Construir src embebible para el iframe (sin API Key)
  let embedSrc = '';

  // 1) Ya es URL de embed → usar directamente
  if (url.includes('maps/embed')) {
    embedSrc = url;

  // 2) URL larga google.com/maps o maps.google.com
  } else if (url.includes('google.com/maps') || url.includes('maps.google.com')) {
    // 2a) Coordenadas @LAT,LNG
    const atMatch = url.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/);
    if (atMatch) {
      embedSrc = `https://maps.google.com/maps?q=${atMatch[1]},${atMatch[2]}&z=17&output=embed`;
    } else {
      // 2b) Parámetro ?q= o &q=
      const qMatch = url.match(/[?&]q=([^&]+)/);
      if (qMatch) {
        embedSrc = `https://maps.google.com/maps?q=${qMatch[1]}&output=embed`;
      } else {
        // 2c) /place/NOMBRE en el path
        const placeMatch = url.match(/\/place\/([^/@?]+)/);
        if (placeMatch) {
          embedSrc = `https://maps.google.com/maps?q=${placeMatch[1]}&output=embed`;
        } else {
          // 2d) Fallback: URL completa como query
          embedSrc = `https://maps.google.com/maps?q=${encodeURIComponent(url)}&output=embed`;
        }
      }
    }
  }

  if (embedSrc) {
    frame.src = embedSrc;
    preview.style.display = '';
  } else {
    preview.style.display = 'none';
  }
}

/**
 * Muestra u oculta el bloque GPS en el modal de edición de cliente.
 * Si hay locLat/locLng → muestra iframe embed + coordenadas + link.
 * Si no hay → oculta el bloque completamente.
 */
function _renderCustGpsPreview(lat, lng) {
  const wrap    = document.getElementById('cGpsPreview');
  const frame   = document.getElementById('cGpsFrame');
  const openBtn = document.getElementById('cGpsOpenBtn');
  const coords  = document.getElementById('cGpsCoords');
  if (!wrap || !frame) return;

  const hasGPS = lat && lng && parseFloat(lat) !== 0 && parseFloat(lng) !== 0;

  if (!hasGPS) {
    wrap.style.display = 'none';
    if (frame) frame.src = '';
    return;
  }

  const latF = parseFloat(lat);
  const lngF = parseFloat(lng);
  const mapsUrl  = `https://maps.google.com/maps?q=${latF},${lngF}&z=17`;
  const embedUrl = `https://maps.google.com/maps?q=${latF},${lngF}&z=17&output=embed`;

  frame.src = embedUrl;
  if (openBtn) { openBtn.href = mapsUrl; }
  if (coords)  { coords.textContent = `📍 GPS: ${latF.toFixed(5)}, ${lngF.toFixed(5)}`; }
  wrap.style.display = '';
}


function saveCustomer() {
  if (_savingCustomer) return;
  const name     = document.getElementById('cName').value.trim();
  const email    = document.getElementById('cEmail').value.trim();
  const phone    = document.getElementById('cPhone')?.value.trim() || '';
  const cedula   = document.getElementById('cCedula').value.trim();
  const address  = document.getElementById('cAddress').value.trim();
  const city     = document.getElementById('cCity').value.trim();
  const password = document.getElementById('cPassword')?.value  || '';
  const password2= document.getElementById('cPassword2')?.value || '';

  // ── Resetear bordes de error anteriores ──────────────────────────────────────
  ['cName','cEmail','cPhone','cCedula','cAddress','cCity'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.borderColor = '';
  });

  // ── Validar campos obligatorios ───────────────────────────────────────────────
  //
  // BUILD 403 · Los clientes que se registran con Google/Apple llegan SOLO con
  // nombre y email: el proveedor no entrega teléfono, cédula, dirección ni
  // ciudad. Exigirlos al EDITAR hacía imposible corregirles nada — el botón
  // «Guardar» no hacía aparentemente nada porque la función salía por aquí.
  //
  // Regla: al CREAR se exige todo (el empleado tiene los datos delante). Al
  // EDITAR solo se exige lo que identifica al cliente (nombre y email); lo
  // demás se puede ir completando poco a poco, que es justo para lo que se
  // entra a editar. Nunca se bloquea por un dato que el cliente no dio.
  const missing = [];
  if (!name)  { missing.push('Nombre completo'); _markError('cName'); }
  if (!email) { missing.push('Email');           _markError('cEmail'); }

  // BUILD 405 · La cédula/RNC ya NO es obligatoria en ningún caso (ni al crear).
  // Muchos clientes de mostrador no la dan y no hay razón de negocio para
  // frenar el registro por eso. El asterisco rojo también se quitó de su
  // etiqueta en admin.html para que el formulario no prometa lo que no exige.
  // Nota: `cedula` se sigue leyendo y guardando cuando el empleado la escribe.
  if (!editingCustomerId) {
    if (!phone)   { missing.push('Teléfono');     _markError('cPhone'); }
    if (!address) { missing.push('Dirección');    _markError('cAddress'); }
    if (!city)    { missing.push('Ciudad');       _markError('cCity'); }
  }

  if (missing.length > 0) {
    showAdminToast(
      `Faltan campos obligatorios: ${missing.join(', ')}`,
      'error'
    );
    return;
  }

  if (!/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    _markError('cEmail');
    showAdminToast('El email no tiene un formato válido', 'error'); return;
  }
  const duplicate = customers.find(c => c.email === email && c.id !== editingCustomerId);
  if (duplicate) { _markError('cEmail'); showAdminToast('Ya existe un cliente con ese email', 'error'); return; }

  // Contraseña: obligatoria en creación, opcional en edición
  if (!editingCustomerId && !password) {
    showAdminToast('La contraseña es obligatoria para crear el acceso del cliente', 'error'); return;
  }
  if (password && password.length < 6) {
    showAdminToast('La contraseña debe tener al menos 6 caracteres', 'error'); return;
  }
  if (password && password !== password2) {
    showAdminToast('Las contraseñas no coinciden', 'error'); return;
  }

  const now   = new Date();
  const today = `${String(now.getDate()).padStart(2,'0')}/${String(now.getMonth()+1).padStart(2,'0')}/${now.getFullYear()}`;

  const data = {
    name,
    email,
    phone:       _telAdmin(getPhoneValue('cPhone', 'cPhonePrefix')),
    cedula:      document.getElementById('cCedula').value.trim(),
    address:     document.getElementById('cAddress').value.trim(),
    city:        document.getElementById('cCity').value.trim(),
    notes:       document.getElementById('cNotes').value.trim(),
    mapLink:     document.getElementById('cMapLink').value.trim(),
  };

  /* `status` se envía siempre: desde SEGURIDAD 92 `DB.patchCustomer` va
   * SIEMPRE por `admin_guardar_cliente` (vale del panel). */
  data.status      = document.getElementById('cStatus').value;

  /* 🔴 BUILD 425 · `loyaltyTier` YA NO SE ENVÍA DESDE AQUÍ. NO LO VUELVAS A AÑADIR.
   *
   * El nivel lo calcula LA BASE a partir de los puntos
   * (`public.nivel_por_puntos`, llamada desde `admin_ajustar_puntos`). Si este
   * formulario lo mandara, **pisaría el cálculo** y volveríamos al problema de
   * los dos criterios: el panel diciendo una cosa y la pantalla de puntos
   * otra.
   *
   * El desplegable `cRanking` sigue existiendo pero está DESHABILITADO: sirve
   * para MOSTRAR el nivel, no para elegirlo. Ver `openCustomerModal`.
   *
   * ⚠️ Si algún día hay que premiar a un cliente por encima de sus compras, la
   * vía es REGALARLE PUNTOS con `admin_ajustar_puntos` (queda auditado con
   * motivo y actor), no reabrir la edición del nivel. Tenga en cuenta que con
   * `pointValue: 1` cada punto regalado es RD$ 1 de canje. */

  // Solo actualizar contraseña si se ingresó una nueva
  if (password) data.password = password;

  _savingCustomer = true;
  const _btnC = document.querySelector('#custModalBackdrop .btn-primary[onclick="saveCustomer()"]');
  if (_btnC) { _btnC.disabled = true; _btnC.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }
  const _unlockC = () => {
    _savingCustomer = false;
    if (_btnC) { _btnC.disabled = false; _btnC.innerHTML = '<i class="fas fa-save"></i> Guardar cliente'; }
  };

  // BUILD 395 · Igual que en saveStaff(): la contraseña va a Supabase, donde un
  // disparador la cifra, pero no se copia al array local en claro.
  const _localC = (() => {
    const { password: _pw, ...resto } = data;
    return password ? { ...resto, has_password: true } : resto;
  })();

  if (editingCustomerId) {
    const idx = customers.findIndex(c => c.id === editingCustomerId);
    if (idx > -1) customers[idx] = { ...customers[idx], ..._localC };
    // ── PATCH: solo los campos del formulario (evita enviar campos JS que no existen en Supabase)
    DB.patchCustomer(editingCustomerId, data)
      .then(() => { _unlockC(); DBCached.invalidateCustomers(); renderCustomers(); closeCustomerModal(); showAdminToast('Cliente actualizado correctamente', 'success'); })
      .catch(err => { _unlockC(); console.error('saveCustomer PATCH error:', err); showAdminToast('Error al guardar cliente: ' + (err?.message || err), 'error'); });
  } else {
    // ── Solo enviamos a Supabase los campos que existen en la tabla ──────────
    const newC = {
      // NO incluir id: Supabase lo genera como UUID automáticamente
      name:                 data.name,
      email:                data.email,
      phone:                data.phone    || '',
      cedula:               data.cedula   || '',
      address:              data.address  || '',
      city:                 data.city     || '',
      status:               data.status      || 'habilitado',
      /* 🔴 BUILD 419 · Era `data.ranking`, que NO EXISTE — el formulario guarda
       * ese valor en `data.loyaltyTier` (línea 5040 antes del cambio). Bug
       * preexistente: TODOS los clientes creados desde el panel quedaban en
       * 'bronce' aunque se eligiera Oro o VIP. */
      loyaltyTier:          data.loyaltyTier || 'bronce',
      notes:                data.notes    || '',
      mapLink:              data.mapLink  || '',
      password:             data.password || '',
      orders:               0,
      spent:                0,
      /* 🔴 BUILD 419 · `loyaltyPoints`, `loyaltyHistory`, `loyaltyLastActivity`,
       * `access` y `deleted` SE QUITARON de este INSERT.
       *
       * Las cinco están revocadas a `anon`. Este INSERT sí pasa por la RPC
       * (crear siempre exige contraseña), así que técnicamente pasarían — pero
       * mencionarlas no aporta nada: el SQL les puso DEFAULT en la tabla
       * (0, [], NULL, true, false), que es exactamente lo que se enviaba.
       *
       * Dejarlas sería además una trampa para el futuro: si algún día crear
       * sin contraseña se permite, el INSERT se iría por el camino directo y
       * daría 403 sin que nadie recuerde por qué. */
    };
    DB.createCustomer(newC)
      .then(saved => {
        // Añadir al array local con el registro real devuelto por Supabase (tiene UUID real)
        // BUILD 395 · El respaldo local nunca lleva la contraseña en claro.
        const { password: _pwC, ...newCSafe } = newC;
        /* 🔴 BUILD 422b1 · SE FUSIONA, YA NO SE SUSTITUYE.
         *
         * Antes esto era `saved || {…}`: se usaba la fila de Supabase TAL CUAL
         * porque traía las 27 columnas. Desde el 422b1 la escritura solo pide
         * de vuelta cinco (`id,name,email,authProvider,avatar`) para no
         * mencionar columnas que el 422b2 va a cerrar — así que quedarse solo
         * con `saved` pintaría el cliente recién creado SIN teléfono, sin
         * cédula y sin estado hasta recargar la página.
         *
         * Se combinan las dos mitades: los datos del formulario (que son los
         * que el empleado acaba de escribir) y lo que la base confirma, que
         * manda porque incluye el UUID real. */
        const record = {
          ...newCSafe,
          has_password: !!newC.password,
          ...(saved || {}),
          id: (saved && saved.id) || 'tmp_' + Date.now(),
        };
        customers.push(record);
        _unlockC();
        DBCached.invalidateCustomers();
        renderCustomers();
        closeCustomerModal();
        showAdminToast('Cliente creado — ya puede iniciar sesión en la tienda', 'success');
      })
      .catch(err => { _unlockC(); console.error('createCustomer error:', err); showAdminToast('Error al crear cliente: ' + (err?.message || err), 'error'); });
  }
}

function askDeleteCustomer(id) {
  const c = customers.find(x => x.id === id);
  if (!c) return;
  deleteCustomerId = id;
  document.getElementById('custDeleteName').textContent = c.name;
  document.getElementById('custDeleteBackdrop').classList.remove('hidden');
}

function closeCustDeleteModal() {
  document.getElementById('custDeleteBackdrop').classList.add('hidden');
  deleteCustomerId = null;
}

function confirmDeleteCustomer() {
  if (!deleteCustomerId) return;

  // Se guarda innerHTML, no textContent: el botón lleva un <i> de Font Awesome
  // dentro y con textContent lo perderíamos al restaurarlo.
  const btn = document.getElementById('custDeleteConfirmBtn');
  const htmlOriginal = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled  = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Eliminando…';
  }

  // DB.deleteCustomer (build 372) desvincula primero los pedidos del cliente
  // para no dejarlos huérfanos, y sólo entonces borra la ficha. Por eso puede
  // tardar más que antes y por eso devuelve el número de pedidos afectados.
  const idBorrado = deleteCustomerId;
  DB.deleteCustomer(idBorrado)
    .then(res => {
      customers = customers.filter(c => c.id !== idBorrado);
      DBCached.invalidateCustomers();
      // Los pedidos cambiaron (clientId → null): el caché ya no es válido.
      DBCached.invalidateOrders();
      renderCustomers();
      closeCustDeleteModal();
      const n = (res && res.pedidosDesvinculados) || 0;
      showAdminToast(
        n > 0
          ? `Cliente eliminado — sus ${n} pedido${n === 1 ? '' : 's'} se conservan en el historial`
          : 'Cliente eliminado',
        'info'
      );
    })
    .catch(err => {
      console.error('deleteCustomer error:', err);
      showAdminToast('Error al eliminar cliente: ' + (err?.message || err), 'error');
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.innerHTML = htmlOriginal; }
    });
}

function viewCustomerDetail(id) {
  const c = customers.find(x => x.id === id);
  if (!c) return;
  const statusLabel = { activo:'Activo', inactivo:'Inactivo', vip:'⭐ VIP' };
  const stCls = c.status === 'vip' ? 'cst-vip' : c.status === 'inactivo' ? 'cst-inactivo' : 'cst-activo';
  const initials = c.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
  // Pedidos / gastado / último pedido: contados en vivo desde `orders`
  const st = _customerStats(c);

  // Estado de acceso a la tienda — detectar clientes OAuth (Google/Apple)
  const isOAuth    = !!(c.authProvider && c.authProvider !== '');
  // BUILD 395 · `has_password` lo calcula la base de datos (true/false). El
  // navegador ya no recibe la columna `password`, así que mirar `c.password`
  // marcaría a TODOS los clientes como "Sin contraseña" — un dato falso, y sin
  // ningún error que lo delate. El `?? !!c.password` es solo por si el panel se
  // abre antes de ejecutar seguridad/31-contrasenas.sql.
  const hasAccess  = (c.has_password ?? !!c.password) || isOAuth;
  const oauthLabel = c.authProvider === 'apple' ? 'Apple ID' : 'Google';
  const oauthIcon  = c.authProvider === 'apple' ? 'fa-apple' : 'fa-google';
  const accessBadge = isOAuth
    ? `<span style="display:inline-flex;align-items:center;gap:5px;background:#e8f0ff;color:#1a56c4;border:1px solid #b3d1ff;border-radius:20px;padding:3px 10px;font-size:.78rem;font-weight:700"><i class="fab ${oauthIcon}"></i> Acceso vía ${oauthLabel}</span>`
    : hasAccess
      ? `<span style="display:inline-flex;align-items:center;gap:5px;background:#e8f5ee;color:#1a7c3e;border:1px solid #b2dfcc;border-radius:20px;padding:3px 10px;font-size:.78rem;font-weight:700"><i class="fas fa-circle-check"></i> Acceso activo</span>`
      : `<span style="display:inline-flex;align-items:center;gap:5px;background:#fff3cd;color:#856404;border:1px solid #ffc107;border-radius:20px;padding:3px 10px;font-size:.78rem;font-weight:700"><i class="fas fa-triangle-exclamation"></i> Sin contraseña</span>`;

  document.getElementById('orderModalTitle').textContent = 'Perfil: ' + c.name;
  document.getElementById('orderModalBody').innerHTML = `
    <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px;flex-wrap:wrap">
      <div class="cust-avatar" style="width:60px;height:60px;font-size:1.5rem">${initials}</div>
      <div style="flex:1">
        <div style="font-size:1.2rem;font-weight:700;margin-bottom:6px">${c.name}</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="cust-status ${stCls}">${statusLabel[c.status]||'Activo'}</span>
          <span class="cust-status ${ {vip:'cst-vip',oro:'cst-oro',plata:'cst-plata',bronce:'cst-bronce'}[(c.loyaltyTier||'bronce').toLowerCase()] || 'cst-bronce' }">${ {vip:'💎 VIP',oro:'🥇 Oro',plata:'🥈 Plata',bronce:'🥉 Bronce'}[(c.loyaltyTier||'bronce').toLowerCase()] || '🥉 Bronce' }</span>
          ${accessBadge}
        </div>
      </div>
    </div>

    ${!hasAccess ? `
    <div style="background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:10px 14px;margin-bottom:16px;display:flex;align-items:center;gap:10px;font-size:.85rem;color:#795548">
      <i class="fas fa-info-circle" style="color:#f9a825;font-size:1rem"></i>
      <span>Este cliente <strong>no puede iniciar sesión</strong> en la tienda. <a href="javascript:void(0)" onclick="closeOrderModal();openCustomerModal('${c.id}')" style="color:#1a7c3e;font-weight:700;text-decoration:underline">Editar para asignar contraseña →</a></span>
    </div>` : isOAuth ? `
    <div style="background:#e8f0ff;border:1px solid #b3d1ff;border-radius:8px;padding:10px 14px;margin-bottom:16px;display:flex;align-items:center;gap:10px;font-size:.85rem;color:#1a56c4">
      <i class="fab ${oauthIcon}" style="font-size:1rem"></i>
      <span>Este cliente inicia sesión con su cuenta de <strong>${oauthLabel}</strong>. No requiere contraseña manual.</span>
    </div>` : ''}

    <div class="order-detail-grid">
      <div class="order-detail-item"><label>Email</label><span>${c.email}</span></div>
      <div class="order-detail-item"><label>Teléfono</label><span>${_telAdmin(c.phone)||'—'}</span></div>
      <div class="order-detail-item"><label>Cédula / RNC</label><span>${c.cedula||'—'}</span></div>
      <div class="order-detail-item"><label>Ciudad</label><span>${c.city||'—'}</span></div>
      <div class="order-detail-item"><label>Dirección</label><span>${c.address||'—'}</span></div>
      ${(() => {
        // Prioridad: 1) locLat/locLng (GPS), 2) mapLink (manual)
        const hasGPS     = c.locLat && c.locLng;
        const gpsUrl     = hasGPS ? `https://maps.google.com/maps?q=${c.locLat},${c.locLng}&z=17` : '';
        const embedUrl   = hasGPS ? `https://maps.google.com/maps?q=${c.locLat},${c.locLng}&z=17&output=embed` : '';
        const manualLink = c.mapLink || '';
        const hasAnyMap  = hasGPS || manualLink;
        const finalUrl   = hasGPS ? gpsUrl : manualLink;

        if (!hasAnyMap) return `<div class="order-detail-item"><label><i class="fas fa-location-dot" style="color:#ccc"></i> Ubicación Maps</label><span style="color:#bbb;font-size:.82rem">No registrada</span></div>`;

        return `<div class="order-detail-item" style="grid-column:1/-1">
          <label><i class="fas fa-location-dot" style="color:#e53935"></i> Ubicación ${hasGPS ? 'GPS' : 'Maps'}</label>
          ${hasGPS ? `
          <div style="margin-top:6px;border-radius:10px;overflow:hidden;border:1px solid #b3d1ff;margin-bottom:8px">
            <iframe src="${embedUrl}" width="100%" height="180" style="border:0;display:block" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>
          </div>` : ''}
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px">
            <a href="${finalUrl}" target="_blank" rel="noopener" class="btn-map-link"><i class="fas fa-map-location-dot"></i> Abrir en Google Maps</a>
            ${hasGPS ? `<span style="font-size:.73rem;color:#888"><i class="fas fa-satellite-dish" style="color:#1a56c4"></i> Coordenadas GPS: ${parseFloat(c.locLat).toFixed(5)}, ${parseFloat(c.locLng).toFixed(5)}</span>` : ''}
            <span style="font-size:.73rem;color:#aaa">Compartir con el repartidor</span>
          </div>
        </div>`;
      })()}
      <div class="order-detail-item"><label>Pedidos realizados</label><span><strong>${st.count}</strong>${st.cancelled ? ` <small style="color:#c62828">(+${st.cancelled} cancelado${st.cancelled > 1 ? 's' : ''})</small>` : ''}</span></div>
      <div class="order-detail-item"><label>Total gastado</label><span style="color:#1a7c3e;font-weight:700">RD$ ${fmt$(st.spent)}</span></div>
      <div class="order-detail-item"><label>Último pedido</label><span>${st.lastLabel}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-star" style="color:#7c3aed"></i> Puntos acumulados</label><span style="font-weight:800;font-size:1.05rem;color:#7c3aed">${(c.loyaltyPoints||0).toLocaleString('es-DO')} pts &nbsp;${loyaltyBadgeHTML(c.loyaltyPoints||0)}</span></div>
      ${c.createdAt ? `<div class="order-detail-item"><label>Registrado</label><span>${_fechaFlexible(c.createdAt)}</span></div>` : ''}
      ${c.lastLogin ? `<div class="order-detail-item"><label>Último acceso tienda</label><span>${_fechaFlexible(c.lastLogin)}</span></div>` : ''}
    </div>
    ${c.notes ? `<div style="margin-top:16px"><label style="font-size:0.8rem;color:#888;font-weight:600;display:block;margin-bottom:6px">NOTAS INTERNAS</label><p style="margin:0;padding:12px;background:#f8f9fa;border-radius:8px;font-size:0.9rem">${c.notes}</p></div>` : ''}
    <div style="margin-top:16px;display:flex;gap:10px">
      <button class="btn-secondary" style="flex:1" onclick="closeOrderModal();openCustomerModal('${c.id}')"><i class="fas fa-pen"></i> Editar cliente</button>
      <button style="flex:1;background:#7c3aed;color:#fff;border:none;border-radius:8px;padding:9px 14px;font-weight:700;cursor:pointer;font-size:.88rem;display:flex;align-items:center;justify-content:center;gap:6px" onclick="closeOrderModal();openAdjustPointsModal('${c.id}')"><i class="fas fa-star"></i> Gestionar puntos</button>
    </div>`;
  document.getElementById('orderModalBackdrop').classList.remove('hidden');
}

// ─── PERSONAL (CRUD completo) ─────────────────────────────────────────────────
function renderStaff() {
  // staffList ya está en memoria (cargado desde API en initAdminData)
  const q      = document.getElementById('staffSearch')?.value || '';
  const role   = document.getElementById('staffRoleFilter')?.value  || '';
  const status = document.getElementById('staffStatusFilter')?.value || '';

  let list = staffList.filter(s => {
    // BUILD 399: por palabras sueltas, así "perez juan" también encuentra a
    // "Juan Pérez" (antes había que escribir el nombre en el orden exacto).
    const matchQ = _admBuscar(q, s.firstName, s.lastName, s.email, s.cargo);
    const matchR = !role   || s.role   === role;
    const matchS = !status || s.status === status;
    return matchQ && matchR && matchS;
  });

  // KPIs
  document.getElementById('staffTotal').textContent      = staffList.length;
  document.getElementById('staffSuperadmin').textContent = staffList.filter(s=>s.role==='superadmin').length;
  document.getElementById('staffAdmin').textContent      = staffList.filter(s=>s.role==='admin').length;
  document.getElementById('staffOperador').textContent   = staffList.filter(s=>s.role==='operador').length;

  const total = list.length;
  const pg    = _pages.staff;
  const start = (pg - 1) * PAGE_SIZE;
  const page  = list.slice(start, start + PAGE_SIZE);
  const from  = total === 0 ? 0 : start + 1;
  const to    = Math.min(start + PAGE_SIZE, total);

  document.getElementById('staffCount').textContent =
    total === 0 ? 'Sin resultados' : `${from}–${to} de ${total} empleado${total !== 1 ? 's' : ''}`;

  const roleColors = { superadmin:'#7c3aed', admin:'#1565c0', operador:'#1a7c3e' };
  const roleLabels = { superadmin:'Super Admin', admin:'Administrador', operador:'Operador' };
  const roleIcons  = { superadmin:'fa-crown', admin:'fa-user-shield', operador:'fa-user-gear' };

  // Saber si el usuario actual puede gestionar personal
  const canManage = currentSession && getRole(currentSession.role).canManageStaff;
  // No permitir eliminar la propia cuenta
  const myId = currentSession ? currentSession.id : null;

  // BUILD 399: aviso visible en lugar de una tabla en blanco.
  if (total === 0) {
    _admSinResultados('staffTbody', !!q.trim(), 'No se encontró personal');
    _renderPaginator('staffPaginator', 1, 0, 'staff', 'staffTable');
    return;
  }

  document.getElementById('staffTbody').innerHTML = page.map((s,i) => {
    const initials = (s.firstName[0] + s.lastName[0]).toUpperCase();
    const color    = roleColors[s.role] || '#1a7c3e';
    const statusCls = s.status === 'activo' ? 'sstatus-activo' : 'sstatus-inactivo';
    const isMe = s.id === myId;
    return `
    <tr${isMe ? ' style="background:rgba(26,124,62,.04)"' : ''}>
      <td><strong>${i+1}</strong>${isMe ? ' <span style="font-size:.7rem;background:#e8f5ee;color:#1a7c3e;padding:1px 6px;border-radius:10px;font-weight:700">Tú</span>' : ''}</td>
      <td>
        <div style="display:flex;align-items:center;gap:10px">
          <div class="staff-avatar" style="background:${color}">${initials}</div>
          <div>
            <div style="font-weight:600">${s.firstName} ${s.lastName}</div>
            <div style="font-size:.78rem;color:#888">${s.cedula || ''}</div>
          </div>
        </div>
      </td>
      <td>${s.cargo || '&mdash;'}</td>
      <td>${s.email}</td>
      <td>${s.phone || '&mdash;'}</td>
      <td><span class="role-badge role-${s.role}"><i class="fas ${roleIcons[s.role]}"></i> ${roleLabels[s.role]}</span></td>
      <td><span class="staff-status ${statusCls}">${s.status === 'activo' ? 'Activo' : 'Inactivo'}</span></td>
      <td style="font-size:.8rem;color:#888">${s.lastLogin ? _fechaFlexible(s.lastLogin) : 'Nunca'}</td>
      <td>
        <div class="action-btns">
          ${canManage ? `
          <button class="action-btn action-btn-edit" onclick="openStaffModal('${s.id}')" title="Editar"><i class="fas fa-pen"></i></button>
          ${!isMe ? `<button class="action-btn action-btn-del" onclick="askDeleteStaff('${s.id}')" title="Eliminar"><i class="fas fa-trash"></i></button>` : ''}
          ` : '<span style="color:#bbb;font-size:.78rem">Sin permiso</span>'}
        </div>
      </td>
    </tr>`;
  }).join('');

  _renderPaginator('staffPaginator', pg, total, 'staff', 'staffTable');
}

function openStaffModal(id) {
  editingStaffId = id || null;
  const isEdit = !!id;
  document.getElementById('staffModalTitle').textContent = isEdit ? 'Editar Empleado' : 'Nuevo Empleado';

  // Hint de contraseña en modo edición
  const hint  = document.getElementById('sPassHint');
  const pLbl  = document.getElementById('sPassLabel');
  const p2Lbl = document.getElementById('sPass2Label');
  if (isEdit) {
    if (hint)  hint.textContent  = 'Dejar en blanco para no cambiar la contraseña.';
    if (pLbl)  pLbl.innerHTML    = 'Nueva contraseña';
    if (p2Lbl) p2Lbl.innerHTML   = 'Confirmar nueva contraseña';
  } else {
    if (hint)  hint.textContent  = '';
    if (pLbl)  pLbl.innerHTML    = 'Contraseña <span class="req">*</span>';
    if (p2Lbl) p2Lbl.innerHTML   = 'Confirmar contraseña <span class="req">*</span>';
  }

  if (isEdit) {
    const s = staffList.find(x => x.id === id);
    if (!s) return;
    document.getElementById('sFirstName').value = s.firstName || '';
    document.getElementById('sLastName').value  = s.lastName  || '';
    document.getElementById('sCedula').value    = s.cedula    || '';
    setPhoneValue('sPhone', 'sPhonePrefix', s.phone || '');
    document.getElementById('sCargo').value     = s.cargo     || '';
    document.getElementById('sRole').value      = s.role      || 'operador';
    document.getElementById('sEmail').value     = s.email     || '';
    document.getElementById('sPassword').value  = '';
    document.getElementById('sPassword2').value = '';
    document.getElementById('sNotes').value     = s.notes     || '';
    // Estado
    document.querySelectorAll('input[name="sStatus"]').forEach(r => {
      r.checked = r.value === s.status;
    });
  } else {
    setPhoneValue('sPhone', 'sPhonePrefix', '');
    ['sFirstName','sLastName','sCedula','sCargo','sEmail','sPassword','sPassword2','sNotes'].forEach(f => {
      document.getElementById(f).value = '';
    });
    document.getElementById('sRole').value = 'operador';
    document.querySelectorAll('input[name="sStatus"]').forEach(r => {
      r.checked = r.value === 'activo';
    });
  }

  updateStaffAvatar();
  updateRolePermissions();
  document.getElementById('staffModalBackdrop').classList.remove('hidden');
  setTimeout(() => document.getElementById('sFirstName').focus(), 100);
}

function closeStaffModal() {
  _savingStaff = false;
  document.getElementById('staffModalBackdrop').classList.add('hidden');
  editingStaffId = null;
}

let _savingStaff = false;
function saveStaff() {
  if (_savingStaff) return;
  const firstName = document.getElementById('sFirstName').value.trim();
  const lastName  = document.getElementById('sLastName').value.trim();
  const email     = document.getElementById('sEmail').value.trim();
  const password  = document.getElementById('sPassword').value;
  const password2 = document.getElementById('sPassword2').value;
  const cargo     = document.getElementById('sCargo').value.trim();
  const role      = document.getElementById('sRole').value;
  const status    = document.querySelector('input[name="sStatus"]:checked')?.value || 'activo';

  // Validaciones
  if (!firstName) { showAdminToast('El nombre es obligatorio', 'error'); return; }
  if (!lastName)  { showAdminToast('El apellido es obligatorio', 'error'); return; }
  if (!cargo)     { showAdminToast('El cargo es obligatorio', 'error'); return; }
  if (!email || !/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    showAdminToast('El email no es válido', 'error'); return;
  }
  // Email duplicado
  const dup = staffList.find(s => s.email.toLowerCase() === email.toLowerCase() && s.id !== editingStaffId);
  if (dup) { showAdminToast('Ya existe un empleado con ese email', 'error'); return; }

  // Cédula y Teléfono obligatorios
  const sCedula = document.getElementById('sCedula').value.trim();
  const sPhone  = document.getElementById('sPhone')?.value.trim() || '';
  const missingS = [];
  if (!sCedula) { missingS.push('Cédula'); _markError('sCedula'); }
  if (!sPhone)  { missingS.push('Teléfono'); _markError('sPhone'); }
  if (missingS.length > 0) {
    showAdminToast(`Faltan campos obligatorios: ${missingS.join(', ')}`, 'error');
    return;
  }

  // Contraseña (obligatoria solo en creación)
  if (!editingStaffId && !password) {
    showAdminToast('La contraseña es obligatoria', 'error'); return;
  }
  if (password && password.length < 6) {
    showAdminToast('La contraseña debe tener al menos 6 caracteres', 'error'); return;
  }
  if (password && password !== password2) {
    showAdminToast('Las contraseñas no coinciden', 'error'); return;
  }

  const now   = new Date();
  const today = `${String(now.getDate()).padStart(2,'0')}/${String(now.getMonth()+1).padStart(2,'0')}/${now.getFullYear()}`;

  const data = {
    firstName,
    lastName,
    email,
    cedula:  document.getElementById('sCedula').value.trim(),
    phone:   getPhoneValue('sPhone', 'sPhonePrefix'),
    cargo,
    role,
    status,
    notes:   document.getElementById('sNotes').value.trim(),
  };
  if (password) data.password = password;

  _savingStaff = true;
  const _btnS = document.querySelector('#staffModalBackdrop .btn-primary[onclick="saveStaff()"]');
  if (_btnS) { _btnS.disabled = true; _btnS.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }
  const _unlockS = () => {
    _savingStaff = false;
    if (_btnS) { _btnS.disabled = false; _btnS.innerHTML = '<i class="fas fa-save"></i> Guardar empleado'; }
  };

  // BUILD 395 · La contraseña se manda a Supabase, pero NO se guarda en la copia
  // local. En la base la cifra un disparador (ver seguridad/31-contrasenas.sql),
  // así que la copia local guardaría la versión legible y quedaría desincronizada.
  // `has_password` alimenta el sello "Acceso / Sin contraseña".
  const _local = (() => {
    const { password: _pw, ...resto } = data;
    return password ? { ...resto, has_password: true } : resto;
  })();

  if (editingStaffId) {
    const idx = staffList.findIndex(s => s.id === editingStaffId);
    if (idx > -1) staffList[idx] = { ...staffList[idx], ..._local };
    // Actualizar sesión si se edita la propia cuenta
    if (currentSession && currentSession.id === editingStaffId) {
      const { password: _pw, ...safe } = staffList[idx];
      setSession(safe);
      currentSession = safe;
      applyPermissions(currentSession);
    }
    DB.patchStaff(editingStaffId, data)
      .then(() => { _unlockS(); DBCached.invalidateStaff(); renderStaff(); closeStaffModal(); showAdminToast('Empleado actualizado correctamente', 'success'); })
      // BUILD 397 · La copia local se actualizó antes de llamar a la base. Si la
      // base rechaza el cambio, esa copia estaría mintiendo: hay que recargarla
      // desde el servidor en vez de dejar en pantalla algo que no se guardó.
      .catch(err => {
        _unlockS();
        console.error('saveStaff PATCH error:', err);
        DBCached.invalidateStaff();
        DB.getStaff().then(lista => { staffList = lista; renderStaff(); }).catch(() => {});
        showAdminToast('Error al guardar empleado: ' + (err?.message || err), 'error');
      });
  } else {
    // ── Nuevo empleado: solo campos que existen en la tabla staff de Supabase ──
    // NO incluir id (Supabase lo genera como UUID), ni campos JS internos
    const newS = {
      firstName,
      lastName,
      email,
      cedula:    document.getElementById('sCedula').value.trim(),
      phone:     getPhoneValue('sPhone', 'sPhonePrefix'),
      cargo,
      role,
      status,
      notes:     document.getElementById('sNotes').value.trim(),
      avatar:    '',
      lastLogin: null,
    };
    if (password) newS.password = password;

    DB.createStaff(newS)
      .then(saved => {
        // BUILD 395 · El respaldo local nunca lleva la contraseña en claro.
        const { password: _pwN, ...newSafe } = newS;
        const record = saved || { ...newSafe, has_password: !!password, id: 'tmp_' + Date.now() };
        staffList.push(record);
        _unlockS();
        DBCached.invalidateStaff();
        renderStaff();
        closeStaffModal();
        showAdminToast('Empleado creado correctamente', 'success');
      })
      .catch(err => { _unlockS(); console.error('createStaff error:', err); showAdminToast('Error al crear empleado: ' + (err?.message || err), 'error'); });
  }
}

function askDeleteStaff(id) {
  const s = staffList.find(x => x.id === id);
  if (!s) return;
  deleteStaffId = id;
  document.getElementById('staffDeleteName').textContent = s.firstName + ' ' + s.lastName;
  document.getElementById('staffDeleteBackdrop').classList.remove('hidden');
}

function closeStaffDeleteModal() {
  document.getElementById('staffDeleteBackdrop').classList.add('hidden');
  deleteStaffId = null;
}

function confirmDeleteStaff() {
  if (!deleteStaffId) return;
  if (deleteStaffId === currentSession?.id) {
    showAdminToast('No puedes eliminar tu propia cuenta', 'error');
    closeStaffDeleteModal();
    return;
  }
  DB.deleteStaff(deleteStaffId)
    .then(() => {
      staffList = staffList.filter(s => s.id !== deleteStaffId);
      DBCached.invalidateStaff();
      renderStaff();
      closeStaffDeleteModal();
      showAdminToast('Empleado eliminado', 'info');
    })
    // BUILD 397 · Mostrar el motivo real. La base ahora rechaza casos concretos
    // («no puedes dejar el sistema sin ningún Super Admin», «tu sesión caducó»)
    // y tragarse ese texto dejaba al usuario sin saber qué hacer.
    .catch(err => {
      console.error('deleteStaff error:', err);
      showAdminToast('Error al eliminar empleado: ' + (err?.message || err), 'error');
    });
}

// ─── Helpers del modal Personal ──────────────────────────────────────────────
function updateStaffAvatar() {
  const fn = document.getElementById('sFirstName')?.value || '';
  const ln = document.getElementById('sLastName')?.value  || '';
  const initials = ((fn[0]||'') + (ln[0]||'')).toUpperCase() || '??';
  const preview  = document.getElementById('staffAvatarPreview');
  if (preview) preview.textContent = initials;
}

function updateRolePermissions() {
  const roleKey = document.getElementById('sRole')?.value || 'operador';
  const role    = getRole(roleKey);
  const colors  = { superadmin:'#7c3aed', admin:'#1565c0', operador:'#1a7c3e' };
  const color   = colors[roleKey] || '#1a7c3e';

  // Actualizar color del avatar
  const preview = document.getElementById('staffAvatarPreview');
  if (preview) preview.style.background = `linear-gradient(135deg, ${color}, ${color}aa)`;

  const perms = [
    { label: 'Ver Dashboard',        key: 'sections', val: 'dashboard' },
    { label: 'Gestionar Productos',  key: 'canCreateProducts' },
    { label: 'Cambiar Precios',      key: 'canEditPrices' },
    { label: 'Eliminar Productos',   key: 'canDeleteProducts' },
    { label: 'Gestionar Pedidos',    key: 'sections', val: 'orders' },
    { label: 'Control Inventario',   key: 'sections', val: 'inventory' },
    { label: 'Gestionar Clientes',   key: 'sections', val: 'customers' },
    { label: 'Gestionar Personal',   key: 'canManageStaff' },
    { label: 'Configuración',        key: 'canManageSettings' },
    { label: 'Punto de Venta',       key: 'canUsePOS' },   // 471 · los 3 roles
  ];

  const container = document.getElementById('rolePermissions');
  if (!container) return;
  container.innerHTML = perms.map(p => {
    let allowed;
    if (p.val) {
      allowed = role.sections.includes(p.val);
    } else {
      allowed = !!role[p.key];
    }
    return `<span class="perm-chip ${allowed?'perm-yes':'perm-no'}">
      <i class="fas ${allowed?'fa-check':'fa-xmark'}"></i> ${p.label}
    </span>`;
  }).join('');
}

function toggleStaffPass(inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon  = document.getElementById(iconId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    if (icon) icon.className = 'fas fa-eye-slash';
  } else {
    input.type = 'password';
    if (icon) icon.className = 'fas fa-eye';
  }
}

// ─── CONFIGURACIÓN ────────────────────────────────────────────────────────────
// ─── CONFIGURACIÓN ────────────────────────────────────────────────────────────
const SETTINGS_KEY = 'cm_settings';

// Campos y sus valores por defecto
const SETTINGS_FIELDS = {
  settingName:        'Supermercado Casa Mota',
  settingAddress:     'Av. Winston Churchill #35, Santo Domingo',
  settingPhone:       '(809) 555-2684',
  settingWhatsapp:    '',
  settingEmail:       'info@casamota.com.do',
  settingShipping:    '150',
  settingFreeShipping:'1500',
  settingZone:        'Santo Domingo, Santiago, La Romana',
  settingHoursWk:     '7:00 AM – 10:00 PM',
  settingHoursSun:    '8:00 AM – 8:00 PM',
};

async function loadSettings() {
  let saved = {};
  try { saved = await DB.getSettings(); } catch(e) { saved = {}; }
  // mapeo campo HTML → campo API (todos los campos)
  const apiMap = {
    settingName:         'storeName',
    settingAddress:      'storeAddress',
    settingPhone:        'storePhone',
    settingWhatsapp:     'storeWhatsapp',
    settingEmail:        'storeEmail',
    settingShipping:     'shippingFee',
    settingFreeShipping: 'freeShippingMin',
    settingZone:         'serviceZones',
    settingHoursWk:      'hoursWeekday',
    settingHoursSun:     'hoursSunday',
  };
  Object.keys(SETTINGS_FIELDS).forEach(id => {
    const apiKey = apiMap[id];
    const val = apiKey && saved[apiKey] !== undefined ? String(saved[apiKey]) : SETTINGS_FIELDS[id];
    if (id === 'settingPhone') {
      setPhoneValue('settingPhone', 'settingPhonePrefix', val);
    } else if (id === 'settingWhatsapp') {
      setPhoneValue('settingWhatsapp', 'settingWhatsappPrefix', val);
    } else {
      const el = document.getElementById(id);
      if (el) el.value = val;
    }
  });
}

function saveSettings() {
  const data = {};
  let allOk  = true;

  // Validaciones básicas
  const name = document.getElementById('settingName')?.value.trim();
  if (!name) { showAdminToast('El nombre de la tienda no puede estar vacío', 'error'); allOk = false; }

  const email = document.getElementById('settingEmail')?.value.trim();
  if (email && !/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    showAdminToast('El email no tiene un formato válido', 'error'); allOk = false;
  }

  if (!allOk) return;

  // ── Bloquear TODOS los botones de guardar configuración ──────────────────
  const settingsBtns = document.querySelectorAll('#sec-settings button[onclick="saveSettings()"]');
  settingsBtns.forEach(btn => {
    btn.disabled = true;
    btn._originalHTML = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
  });

  const _restoreSettingsBtns = () => {
    settingsBtns.forEach(btn => {
      btn.disabled = false;
      btn.innerHTML = btn._originalHTML;
    });
  };

  Object.keys(SETTINGS_FIELDS).forEach(id => {
    if (id === 'settingPhone') {
      data[id] = getPhoneValue('settingPhone', 'settingPhonePrefix');
    } else if (id === 'settingWhatsapp') {
      data[id] = getPhoneValue('settingWhatsapp', 'settingWhatsappPrefix');
    } else {
      const el = document.getElementById(id);
      if (el) data[id] = el.value.trim();
    }
  });

  // Leer configuración actual para no perder campos no editables (loyalty, etc.)
  DB.getSettings().then(current => {
    const apiData = {
      ...current,                                          // preservar loyalty y otros campos
      storeName:       data.settingName         || '',
      storeAddress:    data.settingAddress      || '',
      storePhone:      data.settingPhone        || '',
      storeWhatsapp:   data.settingWhatsapp     || '',
      storeEmail:      data.settingEmail        || '',
      shippingFee:     parseFloat(data.settingShipping     || 150),
      freeShippingMin: parseFloat(data.settingFreeShipping || 1500),
      serviceZones:    data.settingZone         || '',
      hoursWeekday:    data.settingHoursWk      || '',
      hoursSunday:     data.settingHoursSun     || '',
    };
    return DB.saveSettings(apiData);
  })
    .then(() => {
      DBCached.invalidateSettings();
      _restoreSettingsBtns();
      showAdminToast('✅ Configuración guardada correctamente', 'success');
    })
    .catch(() => {
      _restoreSettingsBtns();
      showAdminToast('Error al guardar configuración', 'error');
    });
}

// ─── REPARTIDORES ─────────────────────────────────────────────────────────────
let drivers = []; // cargado desde API en initAdminData
let editingDriverId = null;
let deleteDriverId  = null;

const _debouncedRenderDrivers = debounce(() => renderDrivers(), 220);

function getDrivers()   { return drivers; }

// ── Render tabla ──────────────────────────────────────────────────────────────
function renderDrivers() {
  const q       = document.getElementById('drvSearch')?.value       || '';
  const stFilt  = document.getElementById('drvStatusFilter')?.value  || '';
  const vhFilt  = document.getElementById('drvVehicleFilter')?.value || '';

  const list = drivers.filter(d => {
    // BUILD 399: por palabras sueltas.
    const matchQ  = _admBuscar(q, d.name, d.phone, d.zone, d.address);
    const matchSt = !stFilt || d.status  === stFilt;
    const matchVh = !vhFilt || d.vehicle === vhFilt;
    return matchQ && matchSt && matchVh;
  });

  // KPIs globales (sobre todos, no sobre filtro)
  const allOrders = orders;
  document.getElementById('drvTotal').textContent     = drivers.length;
  document.getElementById('drvActive').textContent    = drivers.filter(d => d.status === 'activo' || d.status === 'en_ruta').length;
  document.getElementById('drvOnRoute').textContent   = drivers.filter(d => d.status === 'en_ruta').length;
  document.getElementById('drvDelivered').textContent = drivers.reduce((s,d) => s + _driverDelivered(d.id, allOrders), 0);
  document.getElementById('drvCount').textContent     = `${list.length} repartidor${list.length!==1?'es':''}`;

  const statusCfg = {
    activo:   { cls:'drv-activo',   label:'Activo',   icon:'fa-circle-check' },
    en_ruta:  { cls:'drv-en-ruta',  label:'En ruta',  icon:'fa-motorcycle'   },
    descanso: { cls:'drv-descanso', label:'Descanso', icon:'fa-mug-hot'      },
    inactivo: { cls:'drv-inactivo', label:'Inactivo', icon:'fa-circle-xmark' },
  };
  const vehicleIcon = { moto:'fa-motorcycle', bicicleta:'fa-bicycle', carro:'fa-car', a_pie:'fa-person-walking' };
  const vehicleLabel= { moto:'Moto', bicicleta:'Bicicleta', carro:'Carro', a_pie:'A pie' };

  const tbody = document.getElementById('driversTbody');
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:#aaa;padding:30px">No hay repartidores que coincidan con el filtro</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(d => {
    const st   = statusCfg[d.status] || statusCfg.activo;
    const ini  = d.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();
    const asgn = _driverAssigned(d.id, allOrders);
    const delv = _driverDelivered(d.id, allOrders);
    const pend = _driverPending(d.id, allOrders);
    const wBtn = d.whatsapp || d.phone
      ? `<a href="https://wa.me/${(d.whatsapp||d.phone).replace(/[^+\d]/g,'')}" target="_blank" class="drv-wa-btn" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>`
      : '';
    return `
      <tr>
        <td><div class="drv-avatar">${ini}</div></td>
        <td><strong style="font-size:.9rem">${d.name}</strong><br><small style="color:#aaa;font-size:.73rem">${d.cedula||''}</small></td>
        <td>
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:.85rem">${d.phone||'—'}</span>
            ${wBtn}
          </div>
        </td>
        <td><span class="drv-vehicle"><i class="fas ${vehicleIcon[d.vehicle]||'fa-motorcycle'}"></i> ${vehicleLabel[d.vehicle]||d.vehicle}</span></td>
        <td><span class="drv-status ${st.cls}"><i class="fas ${st.icon}"></i> ${st.label}</span></td>
        <td style="text-align:center"><span class="drv-num drv-num-total">${asgn}</span></td>
        <td style="text-align:center"><span class="drv-num drv-num-ok">${delv}</span></td>
        <td style="text-align:center"><span class="drv-num drv-num-pend">${pend}</span></td>
        <td style="font-size:.82rem;color:#666">${d.zone||'—'}</td>
        <td>
          <div class="action-btns">
            <button class="action-btn" style="background:#e8f0ff;color:#1a56c4" onclick="viewDriverDetail('${d.id}')" title="Ver perfil"><i class="fas fa-eye"></i></button>
            <button class="action-btn action-btn-edit" onclick="openDriverModal('${d.id}')" title="Editar"><i class="fas fa-pen"></i></button>
            <button class="action-btn action-btn-del" onclick="deleteDriver('${d.id}')" title="Eliminar"><i class="fas fa-trash"></i></button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

// ── Helpers de pedidos por repartidor ─────────────────────────────────────────
// Comparación por String(): driverId es UUID en la base de datos (build 378) y
// d.id puede ser número o UUID según de dónde venga. Con === estricto los
// contadores daban 0 aunque hubiera asignación.
//
// BUILD 379: se excluye explícitamente el centinela '_retiro'. No es el id de
// ningún repartidor: significa "retiro en tienda, sin reparto". Si un día
// existiera un repartidor cuyo id fuese la cadena '_retiro' se le atribuirían
// todos los pedidos retirados en tienda.
const _mismoDriver = (o, drvId) =>
  o.driverId != null && o.driverId !== '' && o.driverId !== '_retiro'
  && String(o.driverId) === String(drvId);

function _driverAssigned(drvId, allOrders) {
  return allOrders.filter(o => _mismoDriver(o, drvId)).length;
}
function _driverDelivered(drvId, allOrders) {
  return allOrders.filter(o => _mismoDriver(o, drvId) && o.status === 'entregado').length;
}
function _driverPending(drvId, allOrders) {
  return allOrders.filter(o => _mismoDriver(o, drvId) && ['pendiente','procesando','enviado'].includes(o.status)).length;
}

// ── Modal crear/editar ────────────────────────────────────────────────────────
function openDriverModal(id = null) {
  editingDriverId = id;
  document.getElementById('drvModalTitle').textContent = id ? 'Editar Repartidor' : 'Nuevo Repartidor';

  if (id) {
    const d = drivers.find(x => x.id === id);
    if (!d) return;
    document.getElementById('drvName').value      = d.name      || '';
    document.getElementById('drvCedula').value    = d.cedula    || '';
    setPhoneValue('drvPhone',    'drvPhonePrefix',    d.phone    || '');
    setPhoneValue('drvWhatsapp', 'drvWhatsappPrefix', d.whatsapp || '');
    document.getElementById('drvEmail').value     = d.email     || '';
    document.getElementById('drvStartDate').value = d.startDate || '';
    document.getElementById('drvVehicle').value   = d.vehicle   || 'moto';
    document.getElementById('drvPlate').value     = d.plate     || '';
    document.getElementById('drvZone').value      = d.zone      || '';
    document.getElementById('drvStatus').value    = d.status    || 'activo';
    document.getElementById('drvAddress').value   = d.address   || '';
    document.getElementById('drvNotes').value     = d.notes     || '';
  } else {
    setPhoneValue('drvPhone',    'drvPhonePrefix',    '');
    setPhoneValue('drvWhatsapp', 'drvWhatsappPrefix', '');
    ['drvName','drvCedula','drvEmail','drvPlate','drvZone','drvAddress','drvNotes'].forEach(f => {
      document.getElementById(f).value = '';
    });
    document.getElementById('drvVehicle').value   = 'moto';
    document.getElementById('drvStatus').value    = 'activo';
    document.getElementById('drvStartDate').value = new Date().toISOString().split('T')[0];
  }
  updateDrvAvatar();
  document.getElementById('drvModalBackdrop').classList.remove('hidden');
  setTimeout(() => document.getElementById('drvName').focus(), 100);
}

function closeDriverModal() {
  _savingDriver = false;
  document.getElementById('drvModalBackdrop').classList.add('hidden');
  editingDriverId = null;
}

function updateDrvAvatar() {
  const name = document.getElementById('drvName')?.value || '';
  const ini  = name.trim().split(' ').slice(0,2).map(w=>w[0]||'').join('').toUpperCase() || '?';
  const el   = document.getElementById('drvAvatarPreview');
  if (el) el.textContent = ini;
}

let _savingDriver = false;
function saveDriver() {
  if (_savingDriver) return;
  const name  = document.getElementById('drvName').value.trim();
  const phone = getPhoneValue('drvPhone', 'drvPhonePrefix');
  if (!name)  { showAdminToast('El nombre es obligatorio', 'error'); return; }
  if (!phone) { showAdminToast('El teléfono es obligatorio', 'error'); return; }

  // Cédula, Tipo de vehículo y Placa obligatorios
  const drvCedula  = document.getElementById('drvCedula').value.trim();
  const drvVehicle = document.getElementById('drvVehicle').value;
  const drvPlate   = document.getElementById('drvPlate').value.trim();
  const missingD   = [];
  if (!drvCedula)  { missingD.push('Cédula'); _markError('drvCedula'); }
  if (!drvVehicle) { missingD.push('Tipo de vehículo'); _markError('drvVehicle'); }
  if (!drvPlate)   { missingD.push('Placa / Matrícula'); _markError('drvPlate'); }
  if (missingD.length > 0) {
    showAdminToast(`Faltan campos obligatorios: ${missingD.join(', ')}`, 'error');
    return;
  }

  const data = {
    name,
    cedula:    document.getElementById('drvCedula').value.trim(),
    phone,
    whatsapp:  getPhoneValue('drvWhatsapp', 'drvWhatsappPrefix'),
    email:     document.getElementById('drvEmail').value.trim(),
    startDate: document.getElementById('drvStartDate').value,
    vehicle:   document.getElementById('drvVehicle').value,
    plate:     document.getElementById('drvPlate').value.trim(),
    zone:      document.getElementById('drvZone').value.trim(),
    status:    document.getElementById('drvStatus').value,
    address:   document.getElementById('drvAddress').value.trim(),
    notes:     document.getElementById('drvNotes').value.trim(),
  };

  _savingDriver = true;
  const _btnD = document.querySelector('#drvModalBackdrop .btn-primary[onclick="saveDriver()"]');
  if (_btnD) { _btnD.disabled = true; _btnD.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }
  const _unlockD = () => {
    _savingDriver = false;
    if (_btnD) { _btnD.disabled = false; _btnD.innerHTML = '<i class="fas fa-save"></i> Guardar'; }
  };

  if (editingDriverId) {
    // La memoria se actualiza SOLO si el guardado funciona. Antes se hacía antes
    // del PATCH, así que un error 400 dejaba la pantalla mostrando un cambio
    // que en realidad nunca llegó a la base de datos.
    const idx = drivers.findIndex(d => d.id === editingDriverId);
    DB.patchDriver(editingDriverId, data)
      .then(() => { if (idx > -1) drivers[idx] = { ...drivers[idx], ...data }; _unlockD(); DBCached.invalidateDrivers(); closeDriverModal(); renderDrivers(); showAdminToast('Repartidor actualizado correctamente', 'success'); })
      .catch(err => { _unlockD(); console.error('saveDriver PATCH error:', err); showAdminToast('Error al guardar repartidor: ' + (err?.message || err), 'error'); });
  } else {
    // NO incluir id ni campos JS internos — Supabase genera el UUID
    const newD = { ...data };
    DB.createDriver(newD)
      .then(saved => {
        const record = saved || { ...newD, id: 'tmp_' + Date.now() };
        drivers.push(record);
        _unlockD();
        DBCached.invalidateDrivers();
        closeDriverModal();
        renderDrivers();
        showAdminToast('Repartidor registrado correctamente', 'success');
      })
      .catch(err => { _unlockD(); console.error('createDriver error:', err); showAdminToast('Error al crear repartidor: ' + (err?.message || err), 'error'); });
  }
}

function deleteDriver(id) {
  const d = drivers.find(x => x.id === id);
  if (!d) return;
  if (!confirm(`¿Eliminar al repartidor "${d.name}"? Esta acción no se puede deshacer.`)) return;
  DB.deleteDriver(id)
    .then(() => { drivers = drivers.filter(x => x.id !== id); DBCached.invalidateDrivers(); renderDrivers(); showAdminToast('Repartidor eliminado', 'info'); })
    .catch(err => { console.error('deleteDriver error:', err); showAdminToast('Error al eliminar repartidor: ' + (err?.message || err), 'error'); });
}

// ── Vista de perfil detallado del repartidor ──────────────────────────────────
function viewDriverDetail(id) {
  const d = drivers.find(x => x.id === id);
  if (!d) return;

  const myOrders = orders.filter(o => o.driverId === id);
  const delivered = myOrders.filter(o => o.status === 'entregado');
  const pending   = myOrders.filter(o => ['pendiente','procesando','enviado'].includes(o.status));
  const cancelled = myOrders.filter(o => o.status === 'cancelado');
  const ini       = d.name.split(' ').slice(0,2).map(w=>w[0]).join('').toUpperCase();

  const statusCfg = {
    activo:   { cls:'drv-activo',   label:'Activo'  },
    en_ruta:  { cls:'drv-en-ruta',  label:'En ruta' },
    descanso: { cls:'drv-descanso', label:'Descanso'},
    inactivo: { cls:'drv-inactivo', label:'Inactivo'},
  };
  const st = statusCfg[d.status] || statusCfg.activo;

  const vehicleIcon = { moto:'fa-motorcycle', bicicleta:'fa-bicycle', carro:'fa-car', a_pie:'fa-person-walking' };
  const vehicleLabel= { moto:'Moto', bicicleta:'Bicicleta', carro:'Carro', a_pie:'A pie' };

  const waLink = d.whatsapp || d.phone
    ? `<a href="https://wa.me/${(d.whatsapp||d.phone).replace(/[^+\d]/g,'')}" target="_blank"
         style="display:inline-flex;align-items:center;gap:6px;background:#25d366;color:#fff;padding:5px 12px;border-radius:7px;text-decoration:none;font-size:.8rem;font-weight:700">
         <i class="fab fa-whatsapp"></i> WhatsApp
       </a>` : '';

  const ordersRowsHTML = myOrders.length > 0
    ? myOrders.slice(0,15).map(o => {
        const stO = { pendiente:'⏳', procesando:'⚙️', enviado:'🚚', entregado:'✅', cancelado:'❌' }[o.status] || '—';
        return `<tr>
          <td style="font-size:.82rem;font-weight:700">#${o.id}</td>
          <td style="font-size:.82rem">${o.customer}</td>
          <td style="font-size:.82rem">${o.date}</td>
          <td style="font-size:.82rem">${stO} ${o.status}</td>
          <td style="font-size:.82rem;text-align:right;font-weight:700;color:#1a7c3e">RD$ ${fmt$(o.total||0)}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="5" style="text-align:center;color:#aaa;padding:16px">Ningún pedido asignado aún</td></tr>`;

  document.getElementById('drvDetailTitle').textContent = 'Perfil: ' + d.name;
  document.getElementById('drvDetailBody').innerHTML = `
    <!-- Header -->
    <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px;flex-wrap:wrap">
      <div class="drv-avatar-big">${ini}</div>
      <div style="flex:1">
        <div style="font-size:1.15rem;font-weight:800;color:#1a1a2e">${d.name}</div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap">
          <span class="drv-status ${st.cls}"><i class="fas fa-circle"></i> ${st.label}</span>
          <span class="drv-vehicle"><i class="fas ${vehicleIcon[d.vehicle]||'fa-motorcycle'}"></i> ${vehicleLabel[d.vehicle]||d.vehicle}${d.plate?' · '+d.plate:''}</span>
        </div>
      </div>
      ${waLink}
    </div>

    <!-- Grid de datos -->
    <div class="order-detail-grid" style="margin-bottom:18px">
      <div class="order-detail-item"><label><i class="fas fa-phone"></i> Teléfono</label><span>${d.phone||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fab fa-whatsapp"></i> WhatsApp</label><span>${d.whatsapp||d.phone||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-envelope"></i> Email</label><span>${d.email||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-id-card"></i> Cédula</label><span>${d.cedula||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-location-dot"></i> Dirección</label><span>${d.address||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-map"></i> Zona de cobertura</label><span>${d.zone||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-calendar"></i> Fecha de ingreso</label><span>${d.startDate||'—'}</span></div>
      <div class="order-detail-item"><label><i class="fas fa-calendar-check"></i> Registrado</label><span>${d.createdAt||'—'}</span></div>
    </div>

    <!-- Stats de pedidos -->
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:18px">
      <div style="background:#e8f5ee;border-radius:10px;padding:14px;text-align:center">
        <div style="font-size:1.6rem;font-weight:800;color:#1a7c3e">${myOrders.length}</div>
        <div style="font-size:.75rem;color:#555;font-weight:600">Total asignados</div>
      </div>
      <div style="background:#e3f2fd;border-radius:10px;padding:14px;text-align:center">
        <div style="font-size:1.6rem;font-weight:800;color:#1565c0">${delivered.length}</div>
        <div style="font-size:.75rem;color:#555;font-weight:600">Entregados</div>
      </div>
      <div style="background:#fff8e1;border-radius:10px;padding:14px;text-align:center">
        <div style="font-size:1.6rem;font-weight:800;color:#f57c00">${pending.length}</div>
        <div style="font-size:.75rem;color:#555;font-weight:600">Pendientes</div>
      </div>
    </div>

    <!-- Historial de pedidos -->
    <div style="font-size:.78rem;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px">
      <i class="fas fa-clock-rotate-left"></i> Historial de pedidos asignados
    </div>
    <div style="overflow-x:auto;border-radius:8px;border:1px solid #eee">
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="background:#f8f9fa">
            <th style="padding:8px 12px;text-align:left;font-size:.75rem;color:#888">Pedido</th>
            <th style="padding:8px 12px;text-align:left;font-size:.75rem;color:#888">Cliente</th>
            <th style="padding:8px 12px;text-align:left;font-size:.75rem;color:#888">Fecha</th>
            <th style="padding:8px 12px;text-align:left;font-size:.75rem;color:#888">Estado</th>
            <th style="padding:8px 12px;text-align:right;font-size:.75rem;color:#888">Total</th>
          </tr>
        </thead>
        <tbody>${ordersRowsHTML}</tbody>
      </table>
    </div>

    ${d.notes ? `<div style="margin-top:14px;background:#f9f9f9;border-radius:8px;padding:12px;font-size:.85rem;color:#555"><b>Notas:</b> ${d.notes}</div>` : ''}

    <div style="display:flex;gap:10px;margin-top:18px">
      <button class="btn-secondary" style="flex:1" onclick="closeDriverDetail();openDriverModal('${d.id}')">
        <i class="fas fa-pen"></i> Editar repartidor
      </button>
      <button class="btn-primary" style="flex:1" onclick="closeDriverDetail();showSection('orders',document.querySelector('[data-section=orders]'))">
        <i class="fas fa-box"></i> Ver pedidos
      </button>
    </div>`;

  document.getElementById('drvDetailBackdrop').classList.remove('hidden');
}

function closeDriverDetail() {
  document.getElementById('drvDetailBackdrop').classList.add('hidden');
}

// ── Asignar repartidor a un pedido (desde el modal de pedido) ─────────────────
function assignDriverToOrder(orderId, driverId) {
  const idx = orders.findIndex(o => o.id === orderId);
  if (idx === -1) return;
  orders[idx].driverId = driverId || null;
  localStorage.setItem('cm_orders', JSON.stringify(orders));
  showAdminToast('Repartidor asignado al pedido', 'success');
  renderOrdersTable();
}

// ── Demo drivers ──────────────────────────────────────────────────────────────
function generateDemoDrivers() {
  return [
    { id:'drv_1', name:'Ramón Jiménez',  cedula:'001-1234567-8', phone:'(809) 111-2233', whatsapp:'(809) 111-2233',
      email:'ramon@casamota.com.do', startDate:'2024-01-15', vehicle:'moto', plate:'M-001234',
      zone:'Zona Norte / Ensanche Ozama', status:'activo',
      address:'C/ Las Palmas #12, Los Alcarrizos', notes:'Disponible de 8am a 6pm.', createdAt:'15/01/2024' },
    { id:'drv_2', name:'Pedro Santana',   cedula:'001-9876543-2', phone:'(809) 222-4455', whatsapp:'',
      email:'pedro@casamota.com.do',  startDate:'2024-03-10', vehicle:'bicicleta', plate:'',
      zone:'Zona Sur / Gazcue', status:'en_ruta',
      address:'Av. Independencia #88, Santo Domingo', notes:'Turno tarde.', createdAt:'10/03/2024' },
    { id:'drv_3', name:'Luis Fernández',  cedula:'002-3456789-1', phone:'(849) 333-6677', whatsapp:'(849) 333-6677',
      email:'luis@casamota.com.do',   startDate:'2024-06-01', vehicle:'carro', plate:'A-234567',
      zone:'Santiago / Zona Centro', status:'descanso',
      address:'C/ Del Sol #45, Santiago', notes:'Carro propio, zona amplia.', createdAt:'01/06/2024' },
  ];
}

// ─── BÚSQUEDA GLOBAL ──────────────────────────────────────────────────────────
function onGlobalSearch(val) {
  if (!val.trim()) return;

  // Detectar sección activa
  const activeSec = document.querySelector('.section-content.active');
  const secId = activeSec ? activeSec.id.replace('sec-', '') : 'products';

  // Buscar en la sección donde el usuario ya está
  const searchMap = {
    products:       () => { const el = document.getElementById('prodSearch');    if (el) { el.value = val; renderProductsTable(); } },
    inventory:      () => { const el = document.getElementById('invSearch');     if (el) { el.value = val; renderInventory(); } },
    orders:         () => { const el = document.getElementById('orderSearch');   if (el) { el.value = val; renderOrdersTable(); } },
    customers:      () => { const el = document.getElementById('custSearch');    if (el) { el.value = val; renderCustomers(); } },
    staff:          () => { const el = document.getElementById('staffSearch');   if (el) { el.value = val; renderStaff(); } },
    cupones:        () => { const el = document.getElementById('cuponSearch');  if (el) { el.value = val; if (typeof renderCupones        === 'function') renderCupones(); } },
    notificaciones: () => { const el = document.getElementById('notiSearch');   if (el) { el.value = val; if (typeof renderNotificaciones === 'function') renderNotificaciones(); } },
  };

  if (searchMap[secId]) {
    searchMap[secId]();
  } else {
    // Si la sección no tiene búsqueda propia, ir a Productos
    document.getElementById('prodSearch').value = val;
    showSection('products', document.querySelector('[data-section=products]'));
    renderProductsTable();
  }
}

// ─── TOAST ────────────────────────────────────────────────────────────────────
function showAdminToast(msg, type = 'success') {
  const container = document.getElementById('adminToasts');
  const t = document.createElement('div');
  t.className = `admin-toast ${type}`;
  const icons = { success:'fa-check-circle', error:'fa-circle-xmark', info:'fa-circle-info', warn:'fa-triangle-exclamation' };
  t.innerHTML = `<i class="fas ${icons[type]||'fa-circle-info'}"></i> ${msg}`;
  container.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, 3200);
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function catLabel(cat) {
  // Intentar usar las categorías dinámicas cargadas desde la API
  if (adminCategories && adminCategories.length > 0) {
    const found = adminCategories.find(c => (c.slug || c.id) === cat);
    if (found) return found.name;
  }
  // Fallback estático
  const m = {
    frutas:'Frutas', vegetales:'Vegetales', carnes:'Carnes', lacteos:'Lácteos',
    lacteos_frigerados:'Lácteos y Frigerados', lacteos_refrigerados:'Lácteos y Frigerados',
    panaderia:'Panadería', panaderia_reposteria:'Panadería y Repostería',
    mariscos:'Mariscos', bebidas:'Bebidas', despensa:'Despensa',
    embutidos:'Embutidos', cuidado_personal:'Cuidado Personal',
    electrodomesticos:'Electrodomésticos', ferreteria:'Ferretería',
    bebe:'Bebé', aceites_vinagres:'Aceites y Vinagres', enlatados:'Enlatados',
    hogar_limpieza:'Hogar y Limpieza', higiene_salud:'Higiene y Salud', bodega:'Bodega',
    dulces_caramelos:'Dulces y Caramelos', aceitunas_encurtidos:'Aceitunas y Encurtidos',
    pastas:'Pastas Alimenticias', granos:'Granos',
    granos_y_semillas:'Granos y Semillas', granos_y_tuberculos:'Granos y Tubérculos',
    tuberculos:'Tubérculos', condimentos:'Condimentos', codimentos:'Condimentos',
    control_de_plagas:'Control de Plagas', mascotas:'Mascotas',
    galletas_snack:'Galletas y Snack', vinos_licores:'Vinos y Licores',
    whiskys_rones:'Whiskys y Rones', desechables:'Desechables',
    cervezas:'Cervezas', agua_refrescos:'Agua y Refrescos',
  };
  return m[cat] || cat;
}
function ucFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

// ══════════════════════════════════════════════════════════════════════════════
// GESTIÓN DE CATEGORÍAS
// ══════════════════════════════════════════════════════════════════════════════

/** Lista en memoria de categorías cargadas desde la API */
let adminCategories = [];

/** UUID de la categoría que se está editando (null = nueva) */
let editingCategoryUuid = null;
/** Slug original de la categoría antes de editar (para detectar cambios) */
let editingCategoryOldSlug = null;

/** UUID de la categoría pendiente de eliminar */
let deletingCategoryUuid = null;
// BUILD 381: slug de la categoría que se va a borrar. Necesario para contar los
// productos que la usan (products.category guarda el slug, no el UUID).
let deletingCategorySlug = '';

// ─── Mapa de íconos FA Pro → FA Free (sanitización automática) ────────────────
const _FA_PRO_TO_FREE = {
  'fa-bottle-droplet' : 'fas fa-flask',
  'fa-jar'            : 'fas fa-box-open',
  'fa-sausage'        : 'fas fa-hotdog',
  'fa-candy-cane'     : 'fas fa-circle-dot',
  'fa-bottle-water'   : 'fas fa-droplet',
  'fa-pump-soap'      : 'fas fa-hand-sparkles',
  'fa-bread-slice'    : 'fas fa-cookie-bite',
  'fa-mug-saucer'     : 'fas fa-mug-hot',
  'fa-drumstick-bite' : 'fas fa-fire',
  'fa-apple-whole'    : 'fas fa-apple-alt',
  'fa-seedling'       : 'fas fa-spa',
  'fa-box-archive'    : 'fas fa-box-archive',   // este SÍ es free, lo dejamos
};

function _sanitizeIcon(icon) {
  if (!icon) return icon;
  for (const [pro, free] of Object.entries(_FA_PRO_TO_FREE)) {
    if (icon.includes(pro)) return free;
  }
  return icon;
}

// ─── Cargar y refrescar ───────────────────────────────────────────────────────

async function loadCategories() {
  try {
    const raw = await DB.getCategories();
    // Sanitizar íconos Pro → Free en tiempo de carga
    adminCategories = raw.map(c => ({ ...c, icon: _sanitizeIcon(c.icon) }));
  } catch(e) {
    console.warn('[Categories] Error al cargar:', e);
    adminCategories = [];
  }
  renderCategoriesTable();
  refreshCategorySelects();   // actualiza todos los <select> de categoría
}

// ─── Render tabla ─────────────────────────────────────────────────────────────

function renderCategoriesTable() {
  const search = document.getElementById('catSearch')?.value || '';
  const status = document.getElementById('catStatusFilter')?.value || '';

  // Ordenar siempre alfabéticamente por nombre
  let list = [...adminCategories].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
  );

  if (search) {
    // BUILD 399: por palabras sueltas en cualquier orden.
    list = list.filter(c => _admBuscar(search, c.name, c.id, c.slug, c.description));
  }
  if (status === 'active')   list = list.filter(c => c.active === true  || c.active === 'true');
  if (status === 'inactive') list = list.filter(c => c.active === false || c.active === 'false');

  // KPIs
  const total    = adminCategories.length;
  const activos  = adminCategories.filter(c => c.active === true || c.active === 'true').length;
  const inactivos= total - activos;
  _setText('catKpiTotal',    total);
  _setText('catKpiActive',   activos);
  _setText('catKpiInactive', inactivos);
  _setText('catCount', `${list.length} categoría${list.length !== 1 ? 's' : ''}`);

  const tbody = document.getElementById('categoriesTbody');
  if (!tbody) return;

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:32px;color:#aaa">
      <i class="fas fa-tags" style="font-size:2rem;display:block;margin-bottom:8px;opacity:.3"></i>
      No se encontraron categorías
    </td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(c => {
    const isActive = c.active === true || c.active === 'true';
    const apiUuid  = c.id; // UUID real de la API
    const safeName = (c.name || '').replace(/'/g, "\\'");
    // BUILD 381: el slug es la clave con la que los productos apuntan a la
    // categoría (products.category). Se pasa al modal de borrado para poder
    // contar cuántos productos quedarían huérfanos.
    const safeSlug = (c.slug || c.id || '').replace(/'/g, "\\'");
    const iconHtml = c.icon
      ? `<i class="${c.icon}" style="color:${c.color||'#1a7c3e'};font-size:1.3rem" title="${c.name}"></i>`
      : `<span style="font-size:1.4rem">${c.emoji || '🏷️'}</span>`;

    return `<tr data-uuid="${apiUuid}">
      <td style="text-align:center">${iconHtml}</td>
      <td>
        <strong>${c.name || '—'}</strong>
        ${c.emoji ? `<span style="margin-left:4px">${c.emoji}</span>` : ''}
      </td>
      <td><code class="cat-slug-badge">${c.slug || '—'}</code></td>
      <td style="color:#666;font-size:.85rem">${c.description || '<em style="color:#bbb">Sin descripción</em>'}</td>
      <td style="text-align:center;color:#888">${c.sort_order ?? '—'}</td>
      <td style="text-align:center">
        <span class="status-badge ${isActive ? 'status-active' : 'status-inactive'}">
          ${isActive ? 'Activa' : 'Inactiva'}
        </span>
      </td>
      <td>
        <div style="display:flex;gap:6px;justify-content:center">
          <button class="action-btn action-btn-edit" title="Editar"
                  onclick="openCategoryModal('${apiUuid}')">
            <i class="fas fa-pen"></i>
          </button>
          <button class="action-btn action-btn-delete" title="Eliminar"
                  onclick="openCatDeleteModal('${apiUuid}','${safeName}','${safeSlug}')">
            <i class="fas fa-trash"></i>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function _setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// ─── Modal crear / editar ─────────────────────────────────────────────────────

function openCategoryModal(uuid) {
  editingCategoryUuid = uuid || null;

  const titleEl  = document.getElementById('categoryModalTitle');
  const backdrop = document.getElementById('categoryModalBackdrop');

  if (uuid) {
    // Editar: buscar por UUID real de la API (campo id del sistema)
    const cat = adminCategories.find(c => c.id === uuid);
    if (!cat) { showAdminToast('Categoría no encontrada', 'error'); return; }

    titleEl.textContent = 'Editar Categoría';
    document.getElementById('catName').value    = cat.name       || '';
    document.getElementById('catSlug').value    = cat.slug       || '';
    document.getElementById('catDesc').value    = cat.description|| '';
    document.getElementById('catIcon').value    = cat.icon       || '';
    document.getElementById('catEmoji').value   = cat.emoji      || '';
    document.getElementById('catColor').value   = cat.color      || '#1a7c3e';
    document.getElementById('catOrder').value   = cat.sort_order ?? '';
    document.getElementById('catActive').value  = String(cat.active !== false && cat.active !== 'false');

    // Guardar slug original y habilitar edición con aviso
    editingCategoryOldSlug = cat.slug || '';
    const slugFld = document.getElementById('catSlug');
    slugFld.disabled = false;
    slugFld.style.background = '';
    slugFld.style.border = '2px solid #f59e0b';
    slugFld.title = 'Si cambias el slug, todos los productos de esta categoría se actualizarán automáticamente';
  } else {
    titleEl.textContent = 'Nueva Categoría';
    ['catName','catSlug','catDesc','catIcon','catEmoji'].forEach(id => {
      document.getElementById(id).value = '';
    });
    document.getElementById('catColor').value   = '#1a7c3e';
    document.getElementById('catOrder').value   = adminCategories.length + 1;
    document.getElementById('catActive').value  = 'true';
    document.getElementById('catSlug').disabled = false;
    document.getElementById('catSlug').style.background = '';
  }

  updateCatPreview();
  // El backdrop ya está en <body> directamente — solo mostrarlo con flex
  backdrop.style.cssText = backdrop.style.cssText; // fuerza repaint
  backdrop.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function closeCategoryModal() {
  const backdrop = document.getElementById('categoryModalBackdrop');
  backdrop.style.display = 'none';
  document.body.style.overflow = '';
  editingCategoryUuid = null;
}

// Auto-generar slug desde el nombre
function catAutoSlug() {
  if (editingCategoryUuid) return; // no auto-generar slug al editar
  const name = document.getElementById('catName').value;
  const slug = name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // quitar tildes
    .replace(/[^a-z0-9\s_]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  document.getElementById('catSlug').value = slug;
  updateCatPreview();
}

// Limpiar caracteres inválidos del slug
function catSlugClean() {
  const el = document.getElementById('catSlug');
  el.value = el.value.toLowerCase().replace(/[^a-z0-9_]/g, '');
  updateCatPreview();
}

// Actualizar la vista previa (tarjeta grande + pill + nota slug)
function updateCatPreview() {
  const name  = document.getElementById('catName')?.value  || 'Categoría';
  const icon  = (document.getElementById('catIcon')?.value  || '').trim();
  const emoji = (document.getElementById('catEmoji')?.value || '').trim();
  const color = document.getElementById('catColor')?.value  || '#1a7c3e';
  const slug  = document.getElementById('catSlug')?.value   || '';

  // Contenido del ícono (FA primero, emoji si no, fallback genérico)
  const iconHtmlColor = `<i class="${icon}" style="color:${color}"></i>`;
  const iconHtmlWhite = `<i class="${icon}" style="color:#fff"></i>`;
  const emojiHtml     = `<span style="font-size:2rem;line-height:1">${emoji}</span>`;
  const fallbackColor = `<i class="fas fa-tag" style="color:${color}"></i>`;
  const fallbackWhite = `<i class="fas fa-tag" style="color:#fff"></i>`;

  const cardIconContent = icon ? iconHtmlWhite : (emoji ? emojiHtml : fallbackWhite);
  const pillIconContent = icon ? iconHtmlColor : (emoji ? `<span>${emoji}</span>` : fallbackColor);

  // ── Tarjeta grande ──
  const card = document.getElementById('catPreviewCard');
  const cardIcon = document.getElementById('catPreviewCardIcon');
  if (card) {
    card.style.background = `linear-gradient(135deg, ${color}dd, ${color}99)`;
    card.style.borderColor = color;
  }
  if (cardIcon) cardIcon.innerHTML = cardIconContent;

  // Nombre en la tarjeta
  const cardName = document.getElementById('catPreviewName');
  if (cardName) cardName.textContent = name;

  // Cabecera del modal
  const headerIcon = document.getElementById('catHeaderIcon');
  if (headerIcon) {
    headerIcon.style.background = color + '22';
    headerIcon.style.color      = color;
    headerIcon.innerHTML = icon
      ? `<i class="${icon}"></i>`
      : (emoji ? emoji : '<i class="fas fa-tags"></i>');
  }

  // ── Pill de navegación ──
  const pill = document.getElementById('catPreviewPill');
  const pillIcon = document.getElementById('catPreviewIcon');
  const pillName = document.getElementById('catPreviewPillName');
  if (pill) {
    pill.style.borderColor = color;
    pill.style.color       = color;
  }
  if (pillIcon) pillIcon.innerHTML = pillIconContent;
  if (pillName) pillName.textContent = name;

  // ── Nota de slug ──
  const slugEl = document.getElementById('catPreviewSlug');
  if (slugEl) slugEl.textContent = slug || '—';
}

// ─── Guardar ─────────────────────────────────────────────────────────────────

async function saveCategory() {
  const name   = (document.getElementById('catName').value  || '').trim();
  const slug   = (document.getElementById('catSlug').value  || '').trim();
  const desc   = (document.getElementById('catDesc').value  || '').trim();
  const icon   = (document.getElementById('catIcon').value  || '').trim();
  const emoji  = (document.getElementById('catEmoji').value || '').trim();
  const color  = document.getElementById('catColor').value  || '#1a7c3e';
  const order  = parseInt(document.getElementById('catOrder').value) || 99;
  const active = document.getElementById('catActive').value !== 'false';

  // Validación
  if (!name) { showAdminToast('El nombre es obligatorio', 'error'); return; }
  if (!slug) { showAdminToast('El slug/ID es obligatorio', 'error'); return; }
  if (!/^[a-z0-9_]+$/.test(slug)) {
    showAdminToast('El slug solo puede tener letras minúsculas, números y _', 'error');
    return;
  }

  // Verificar slug único (solo en creación)
  if (!editingCategoryUuid) {
    const exists = adminCategories.some(c => c.slug === slug);
    if (exists) {
      showAdminToast(`Ya existe una categoría con el slug "${slug}"`, 'error');
      return;
    }
  }

  const btn = document.getElementById('catSaveBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…';

  // catData usa 'slug' como clave de negocio; 'id' lo gestiona la API como UUID
  const catData = { slug, name, description: desc, icon, emoji, color,
                    sort_order: order, active };

  try {
    // SEGURIDAD 89/90 · Por función con vale del panel (antes PUT/POST con la
    // clave pública, que dejaba a cualquiera editar o borrar categorías).
    if (editingCategoryUuid) {
      await DB.saveCategory(editingCategoryUuid, catData);
      showAdminToast(`Categoría "${name}" actualizada ✔`, 'success');
    } else {
      await DB.saveCategory(null, catData);
      showAdminToast(`Categoría "${name}" creada ✔`, 'success');
    }

    closeCategoryModal();
    await loadCategories();       // recargar lista + selects

    // ── Migrar productos si el slug cambió ───────────────────────────────────
    if (editingCategoryUuid && editingCategoryOldSlug && editingCategoryOldSlug !== slug) {
      await _migrateProductsCategory(editingCategoryOldSlug, slug);
    }

  } catch(e) {
    console.error('[saveCategory]', e);
    showAdminToast('Error al guardar la categoría: ' + (e?.message || e), 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Guardar';
    editingCategoryOldSlug = null;
  }
}

/**
 * Actualiza el campo `category` de todos los productos que tenían el slug viejo.
 * Se ejecuta automáticamente cuando se cambia el slug de una categoría.
 */
async function _migrateProductsCategory(oldSlug, newSlug) {
  try {
    // ── BUILD 381 · ESTA FUNCIÓN ESTABA ROTA EN PRODUCCIÓN ───────────────────
    // Usaba fetch('tables/products?limit=2000') y fetch('tables/products/ID').
    // 'tables/' es la API del entorno de DESARROLLO; en producción manda a
    // Supabase y devuelve 404. Resultado: al cambiar el slug de una categoría,
    // los productos NO se migraban y quedaban apuntando al slug viejo, es decir
    // INVISIBLES EN LA TIENDA — el mismo síntoma que «Canada Dry Club Soda».
    // El .catch() de abajo mostraba un toast de error genérico, así que parecía
    // un fallo puntual de red y no una función que nunca funcionó.
    // Es la novena ocurrencia del bug 'tables/' encontrada en el proyecto.
    // 1. Cargar todos los productos por la capa de datos única
    const allProducts = (typeof DB !== 'undefined' && DB.getProducts)
      ? await DB.getProducts({ full: true })
      : (adminProducts || []);

    // 2. Filtrar los que usan el slug viejo
    const toUpdate = allProducts.filter(p => p.category === oldSlug && !p.deleted);

    if (toUpdate.length === 0) {
      showAdminToast(`No había productos con categoría "${oldSlug}"`, 'info');
      return;
    }

    // 3. SEGURIDAD 95 · Una sola llamada: la base mueve todos los productos
    // en una transacción (o todos o ninguno), así no puede quedar a medias.
    let updated = 0;
    let fallidos = 0;
    try {
      const r = await DB.cambiarCategoria(oldSlug, newSlug);
      const n = Number(Array.isArray(r) ? r[0] : r);
      updated = Number.isFinite(n) ? n : toUpdate.length;
    } catch (e) {
      console.error('[_migrateProductsCategory]', e);
      fallidos = toUpdate.length;
    }

    if (typeof DBCached !== 'undefined' && DBCached.invalidateProducts) {
      DBCached.invalidateProducts();
    }

    if (fallidos > 0) {
      showAdminToast(
        `⚠️ ${updated} movido${updated !== 1 ? 's' : ''} a "${newSlug}", pero ${fallidos} falló${fallidos !== 1 ? 'aron' : ''}. `
        + `Revisa en Productos: los que fallaron siguen en "${oldSlug}" y no se ven en la tienda.`,
        'error'
      );
    } else {
      showAdminToast(
        `✔ ${updated} producto${updated !== 1 ? 's' : ''} movido${updated !== 1 ? 's' : ''} a "${newSlug}"`,
        'success'
      );
    }

    // 4. Recargar la lista de productos en pantalla
    if (typeof loadProducts === 'function') await loadProducts();

  } catch(e) {
    console.error('[_migrateProductsCategory]', e);
    showAdminToast('Error al migrar productos a la nueva categoría', 'error');
  }
}

// ─── Eliminar ─────────────────────────────────────────────────────────────────

/* ─── BUILD 381 · Aviso al borrar una categoría que tiene productos ──────────
 *
 * EL PROBLEMA QUE RESUELVE
 * El vínculo producto→categoría es texto libre: products.category guarda el
 * slug ("bebidas") y se compara contra categories.slug. Postgres NO lo vigila,
 * porque no hay clave ajena entre ambas tablas (decisión deliberada: ver
 * casamota-estado.md · "deuda 15"). Al borrar una categoría, sus productos
 * quedan apuntando a un slug que ya no existe, y entonces:
 *
 *   · js/app.js       → el producto DESAPARECE del catálogo. No se puede comprar
 *   · admin>Productos → sigue apareciendo, con la categoría en crudo
 *   · gráfico de categorías (L919) → se ignora EN SILENCIO
 *
 * Es exactamente lo que le pasó a «Canada Dry Club Soda»: activa, 1000 unidades
 * en stock, invisible para los clientes. Nadie se enteró hasta que un SQL de
 * diagnóstico la encontró.
 *
 * POR QUÉ UN AVISO Y NO UNA CLAVE AJENA
 * Una FK obliga a elegir, y las dos opciones son peores que esto:
 *   ON DELETE SET NULL  → los 141 productos de "bebidas" a NULL de golpe:
 *                         141 productos invisibles y sin avisar
 *   ON DELETE RESTRICT  → Postgres impide el borrado con un error técnico en
 *                         inglés, sin explicar qué hacer
 * El aviso informa del número exacto y deja la decisión en manos de quien sabe
 * lo que quiere: el usuario.
 */
async function _contarProductosDeCategoria(slug) {
  if (!slug) return 0;
  try {
    // Se usa DB.getProducts (capa de datos única) en lugar de fetch('tables/…'),
    // que en producción devuelve 404: 'tables/' es la API del entorno de
    // desarrollo, no Supabase.
    const productos = (typeof DB !== 'undefined' && DB.getProducts)
      ? await DB.getProducts({ full: true })
      : (adminProducts || []);
    return productos.filter(p =>
      String(p.category || '') === String(slug) && !p.deleted
    ).length;
  } catch (e) {
    console.error('[_contarProductosDeCategoria]', e);
    return -1;   // -1 = no se pudo contar; el modal lo dirá en vez de mentir
  }
}

async function openCatDeleteModal(uuid, name, slug) {
  deletingCategoryUuid = uuid;
  deletingCategorySlug = slug || '';

  const nameEl = document.getElementById('catDeleteName');
  if (nameEl) nameEl.textContent = name || uuid;

  const avisoEl = document.getElementById('catDeleteAviso');
  const btn     = document.getElementById('catDeleteConfirmBtn');

  // Se muestra el modal ya, y el recuento se rellena cuando llegue: contar
  // puede tardar y no debe retrasar la apertura.
  if (avisoEl) {
    avisoEl.style.display = 'block';
    avisoEl.className     = 'cat-del-aviso cat-del-aviso-cargando';
    avisoEl.innerHTML     = '<i class="fas fa-spinner fa-spin"></i> Comprobando si hay productos en esta categoría…';
  }
  // Botón bloqueado mientras se cuenta: evita borrar a ciegas si el usuario
  // es más rápido que la consulta.
  if (btn) btn.disabled = true;

  document.getElementById('catDeleteModalBackdrop').style.display = 'flex';

  const n = await _contarProductosDeCategoria(deletingCategorySlug);

  // Si el usuario cerró el modal mientras se contaba, no pintar nada.
  if (deletingCategoryUuid !== uuid) return;

  if (btn) btn.disabled = false;
  if (!avisoEl) return;

  if (n === -1) {
    avisoEl.className = 'cat-del-aviso cat-del-aviso-error';
    avisoEl.innerHTML =
      '<strong><i class="fas fa-triangle-exclamation"></i> No se pudo comprobar cuántos productos usan esta categoría.</strong>'
      + '<br>Revisa antes en <em>Productos</em> filtrando por esta categoría.';
  } else if (n === 0) {
    avisoEl.className = 'cat-del-aviso cat-del-aviso-ok';
    avisoEl.innerHTML =
      '<i class="fas fa-circle-check"></i> Ningún producto usa esta categoría. Se puede borrar sin efectos.';
  } else {
    avisoEl.className = 'cat-del-aviso cat-del-aviso-peligro';
    avisoEl.innerHTML =
      `<strong><i class="fas fa-triangle-exclamation"></i> ${n} producto${n !== 1 ? 's' : ''} `
      + `us${n !== 1 ? 'an' : 'a'} esta categoría.</strong>`
      + `<br>Si la borras, es${n !== 1 ? 'os' : 'e'} producto${n !== 1 ? 's' : ''} `
      + `<strong>desaparecerá${n !== 1 ? 'n' : ''} de la tienda</strong>: seguirá${n !== 1 ? 'n' : ''} `
      + `en el almacén con su stock, pero ningún cliente podrá encontrar${n !== 1 ? 'los' : 'lo'}.`
      + `<br><br>Antes de borrar, cámbia${n !== 1 ? 'les' : 'le'} la categoría en `
      + `<strong>Productos</strong>, o edita esta categoría y cámbiale el slug `
      + `(entonces los productos se migran automáticamente).`;
  }
}

function closeCatDeleteModal() {
  document.getElementById('catDeleteModalBackdrop').style.display = 'none';
  deletingCategoryUuid = null;
  deletingCategorySlug = '';
  const avisoEl = document.getElementById('catDeleteAviso');
  if (avisoEl) { avisoEl.style.display = 'none'; avisoEl.innerHTML = ''; }
}

async function confirmDeleteCategory() {
  if (!deletingCategoryUuid) return;

  const btn = document.getElementById('catDeleteConfirmBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Eliminando…';

  try {
    await DB.deleteCategory(deletingCategoryUuid);
    showAdminToast('Categoría eliminada', 'success');
    closeCatDeleteModal();
    await loadCategories();
  } catch(e) {
    console.error('[deleteCategory]', e);
    showAdminToast('Error al eliminar la categoría: ' + (e?.message || e), 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-trash"></i> Eliminar';
  }
}

// ─── Poblar selects dinámicamente ────────────────────────────────────────────

/**
 * Actualiza TODOS los <select> de categorías en el admin (filtro, form de producto)
 * con las categorías cargadas desde la API.
 */
function refreshCategorySelects() {
  const cats = adminCategories.length > 0
    ? adminCategories
    : _getBuiltinCategories();

  // Generar opciones ordenadas alfabéticamente por nombre
  const optionsHtml = cats
    .filter(c => c.active === true || c.active === 'true' || c.active === undefined)
    .slice()
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'))
    .map(c => `<option value="${c.slug || c.id}">${c.name}</option>`)
    .join('');

  // 1. Select del formulario de producto (#pCategory)
  const pCat = document.getElementById('pCategory');
  if (pCat) {
    const currentVal = pCat.value;
    pCat.innerHTML = `<option value="">— Selecciona una categoría —</option>${optionsHtml}`;
    if (currentVal) pCat.value = currentVal; // restaurar selección al editar
  }

  // 2. Select del filtro de productos (#prodCatFilter)
  const prodFilt = document.getElementById('prodCatFilter');
  if (prodFilt) {
    const currentVal = prodFilt.value;
    prodFilt.innerHTML = `<option value="">Todas las categorías</option>${optionsHtml}`;
    if (currentVal) prodFilt.value = currentVal;
  }

  // 3. Select del filtro del escáner / nueva orden (#noCatFilter) si existiera
  const noCat = document.getElementById('noCatFilter');
  if (noCat) {
    noCat.innerHTML = `<option value="">Todas las categorías</option>${optionsHtml}`;
  }
}

/** Categorías integradas como fallback — íconos 100% FA Free 6.4 */
function _getBuiltinCategories() {
  return [
    {slug:'aceites_vinagres',    name:'Aceites y Vinagres',    icon:'fas fa-flask',               active:true},
    {slug:'aceitunas_encurtidos',name:'Aceitunas y Encurtidos', icon:'fas fa-box-open',            active:true},
    {slug:'agua_refrescos',      name:'Agua y Refrescos',       icon:'fas fa-droplet',             active:true},
    {slug:'bebe',                name:'Bebé',                   icon:'fas fa-baby',                active:true},
    {slug:'bebidas',             name:'Bebidas',                icon:'fas fa-mug-hot',             active:true},
    {slug:'bodega',              name:'Bodega',                 icon:'fas fa-warehouse',           active:true},
    {slug:'carnes',              name:'Carnes',                 icon:'fas fa-fire',                active:true},
    {slug:'cuidado_personal',    name:'Cuidado Personal',       icon:'fas fa-hand-sparkles',       active:true},
    {slug:'despensa',            name:'Despensa',               icon:'fas fa-boxes-stacked',       active:true},
    {slug:'dulces_caramelos',    name:'Dulces y Caramelos',     icon:'fas fa-circle-dot',          active:true},
    {slug:'electrodomesticos',   name:'Electrodomésticos',      icon:'fas fa-blender',             active:true},
    {slug:'embutidos',           name:'Embutidos',              icon:'fas fa-hotdog',              active:true},
    {slug:'enlatados',           name:'Enlatados',              icon:'fas fa-box-archive',         active:true},
    {slug:'ferreteria',          name:'Ferretería',             icon:'fas fa-hammer',              active:true},
    {slug:'frutas',              name:'Frutas',                 icon:'fas fa-apple-alt',           active:true},
    {slug:'granos',              name:'Granos',                 icon:'fas fa-spa',                 active:true},
    {slug:'higiene_salud',       name:'Higiene y Salud',        icon:'fas fa-hand-holding-medical',active:true},
    {slug:'hogar_limpieza',      name:'Hogar y Limpieza',       icon:'fas fa-broom',               active:true},
    {slug:'lacteos',             name:'Lácteos',                icon:'fas fa-cheese',              active:true},
    {slug:'mariscos',            name:'Mariscos',               icon:'fas fa-fish',                active:true},
    {slug:'panaderia',           name:'Panadería',              icon:'fas fa-cookie-bite',         active:true},
    {slug:'pastas',              name:'Pastas Alimenticias',    icon:'fas fa-utensils',            active:true},
    {slug:'vegetales',           name:'Vegetales',              icon:'fas fa-leaf',                active:true},
  ];
}

// ─── DEMO DATA ────────────────────────────────────────────────────────────────
function generateDemoOrders() {
  const names    = ['Ana García','Carlos Mota','María Pérez','Luis Rodríguez','Carmen Díaz','José Martínez','Rosa Jiménez','Pedro Álvarez','Sandra Torres','Miguel López'];
  const statuses = ['pendiente','procesando','enviado','entregado','entregado','entregado','cancelado'];
  const addrs    = ['Av. Churchill #35','Calle El Conde #12','C/ Las Mercedes #88','Av. Independencia #210','C/ José Reyes #5'];
  const orders   = [];

  // Función interna para generar líneas de productos aleatorias
  function buildProductLines() {
    const pool = adminProducts && adminProducts.length > 0 ? adminProducts : PRODUCTS;
    const qty  = Math.floor(Math.random() * 6) + 1;  // 1-6 productos distintos
    const used = new Set();
    const lines = [];
    let attempts = 0;
    while (lines.length < qty && attempts < 40) {
      attempts++;
      const p   = pool[Math.floor(Math.random() * pool.length)];
      if (used.has(p.id)) continue;
      used.add(p.id);
      const cantidad = Math.floor(Math.random() * 4) + 1;
      lines.push({
        productId:  p.id,
        name:       p.name,
        image:      p.image,
        category:   p.category,
        unit:       p.unit || 'unidad',
        price:      p.price,
        cantidad,
        subtotal:   +(p.price * cantidad).toFixed(2),
      });
    }
    return lines;
  }

  for (let i = 1; i <= 24; i++) {
    const name  = names[i % names.length];
    const day   = String(Math.floor(Math.random()*28)+1).padStart(2,'0');
    const mon   = String(Math.floor(Math.random()*3)+1).padStart(2,'0');
    const lines = buildProductLines();
    const total = lines.reduce((s, l) => s + l.subtotal, 0);

    orders.push({
      id:           i,
      customer:     name,
      email:        name.toLowerCase().replace(' ','.')+`@gmail.com`,
      phone:        `(809) ${Math.floor(100+Math.random()*900)}-${Math.floor(1000+Math.random()*9000)}`,
      items:        lines.length,
      productLines: lines,          // ← Array detallado de productos
      total:        Math.round(total),
      status:       statuses[i % statuses.length],
      date:         `${day}/0${mon}/2026`,
      address:      addrs[i % addrs.length],
      notes:        '',
    });
  }
  return orders;
}

/* BUILD 395 · generateDemoCustomers() BORRADO.
 *
 * Generaba 12 clientes de ejemplo, y los 5 primeros llevaban la contraseña
 * escrita en claro dentro de un fichero que descarga cualquiera que abra el panel.
 *
 * Estaba definida y NO la llamaba nadie: ni un solo `.js` ni un solo `.html` del
 * proyecto la usaba. Cinco contraseñas publicadas a cambio de nada.
 *
 * Se encontró al hacer un repaso final buscando contraseñas en claro, después de
 * haber dado por limpios `auth.js` y `auth.v33.js`. Merece la pena recordarlo:
 * limpiar los sitios evidentes no es lo mismo que haber limpiado todos. */

// ══════════════════════════════════════════════════════════════════════════════
// SECCIÓN RESPALDO — bk* functions
// ══════════════════════════════════════════════════════════════════════════════

const BK_TABLES = [
  { name:'products',       label:'Productos',       icon:'🛒', statId:'bkStatProducts'   },
  { name:'categories',     label:'Categorías',      icon:'🏷️', statId:'bkStatCategories' },
  { name:'orders',         label:'Pedidos',         icon:'📦', statId:'bkStatOrders'     },
  { name:'customers',      label:'Clientes',        icon:'👥', statId:'bkStatCustomers'  },
  { name:'drivers',        label:'Repartidores',    icon:'🏍️', statId:'bkStatDrivers'    },
  { name:'staff',          label:'Personal',        icon:'👤', statId:null               },
  { name:'cupones',        label:'Cupones',         icon:'🎟️', statId:'bkStatCupones'    },
  { name:'notificaciones', label:'Notificaciones',  icon:'🔔', statId:null               },
  { name:'settings',       label:'Configuración',   icon:'⚙️', statId:null               },
];

// ─── BUILD 378 · Se eliminó BK_DB_MAP ────────────────────────────────────────
// Antes había un mapa tabla → función DB (DB.getProducts({full:true}),
// DB.getOrders(), _supaFetch('cupones?...limit=500')…). Se retiró porque tenía
// tres defectos que hacían el respaldo POCO FIABLE:
//
//   1. LÍMITES FIJOS. `cupones?limit=500`, `notificaciones?limit=1000`,
//      `settings?limit=50`. Hoy tienes 4 cupones, así que funciona. El día que
//      tengas 501 el respaldo SE CORTA EN SILENCIO y nada avisa. Es el mismo
//      error de clase que el `?page=` que ya corregimos.
//
//   2. DATOS TRANSFORMADOS. DB.getOrders() aplica _orderFromSupa() a cada
//      fila. Un respaldo debe ser FIEL A LA BASE DE DATOS, no a lo que la
//      aplicación muestra. Si la transformación cambia, el respaldo viejo deja
//      de corresponderse con nada.
//
//   3. FILAS BORRADAS FUERA. Algunas funciones DB filtran `deleted`. Un
//      respaldo debe incluirlas: si borras algo por error, el respaldo es
//      justo donde quieres encontrarlo.
//
// Ahora todo pasa por DB.exportTable(), que lee `select=*` crudo y pagina con
// la cabecera Range hasta agotar la tabla (js/api.js). Es la misma ruta ya
// verificada en producción: 1.969 registros, 20,28 MB.
// ─────────────────────────────────────────────────────────────────────────────

let _bkSelected    = new Set(BK_TABLES.map(t => t.name));
let _bkExportData  = {};
let _bkLogLines    = 0;
let _bkImportData  = null;
let _bkImportFile  = null;

// ─── Init sección ─────────────────────────────────────────────────────────────
function initRespaldo() {
  // Guard: sin DB.exportTable no hay respaldo posible. Mejor decirlo que
  // dejar al usuario pulsando un botón que produce un fichero vacío.
  if (typeof DB === 'undefined' || typeof DB.exportTable !== 'function') {
    const list = document.getElementById('bkTableList');
    if (list) {
      list.innerHTML = '<div style="background:#fef2f2;border:1.5px solid #fecaca;'
        + 'border-radius:10px;padding:14px 16px;color:#991b1b;font-size:.85rem">'
        + '<strong>No se puede exportar.</strong> No se cargó <code>js/api.js</code> '
        + 'o es una versión antigua sin <code>DB.exportTable()</code>. '
        + 'Recarga la página; si persiste, avisa al desarrollador.</div>';
    }
    const btn = document.getElementById('bkBtnExport');
    if (btn) btn.disabled = true;
    return;
  }
  _bkRenderTableList();
  _bkLoadStats();
  _bkRenderHistory();
  // Listener para mode replace/append
  document.querySelectorAll('input[name="bkMode"]').forEach(r =>
    r.addEventListener('change', () => {
      const warn = document.getElementById('bkReplaceWarning');
      if (warn) warn.style.display = r.value === 'replace' && r.checked ? 'flex' : 'none';
    })
  );
}

// ─── Contadores ──────────────────────────────────────────────────────────────
// Un solo recorrido rellena las tarjetas de arriba Y los contadores de la
// lista, usando DB.countTable().
//
// BUILD 378 — esto era un problema de rendimiento grave: antes _bkLoadStats()
// y _bkRenderTableList() llamaban cada una a las 9 funciones DB, es decir
// DESCARGABAN LAS TABLAS ENTERAS (los 1.913 productos con sus imágenes base64,
// ~19 MB) DOS VECES, solo para mostrar un número. Ahora se pide únicamente el
// conteo con la cabecera Range '0-0' + Prefer count=exact: 9 peticiones
// minúsculas en lugar de ~38 MB de descarga.
async function _bkLoadCounts() {
  for (const t of BK_TABLES) {
    let n = null;
    try {
      n = await DB.countTable(t.name);
    } catch { n = null; }

    const texto = (n === null) ? 'No disponible' : n.toLocaleString();

    // Tarjeta de stats (solo algunas tablas tienen)
    if (t.statId) {
      const card = document.getElementById(t.statId);
      if (card) card.textContent = texto;
    }
    // Contador en la lista de selección
    const fila = document.getElementById(`bkRowCount-${t.name}`);
    if (fila) fila.textContent = (n === null) ? '—' : `${n.toLocaleString()} reg.`;
  }
}

// Se mantiene el nombre _bkLoadStats por compatibilidad con initRespaldo().
async function _bkLoadStats() { return _bkLoadCounts(); }

// ─── Render lista de tablas exportar ─────────────────────────────────────────
function _bkRenderTableList() {
  const list = document.getElementById('bkTableList');
  if (!list) return;
  list.innerHTML = BK_TABLES.map(t => `
    <div class="bk-table-row active" id="bkRow-${t.name}" onclick="bkToggleTable('${t.name}')">
      <span class="bk-tr-icon">${t.icon}</span>
      <span class="bk-tr-name">${t.label}</span>
      <span class="bk-tr-count" id="bkRowCount-${t.name}">—</span>
      <i class="fas fa-check bk-tr-check"></i>
    </div>
  `).join('');
  // Los conteos los rellena _bkLoadCounts(), que corre justo después.
}

function bkToggleTable(name) {
  const row = document.getElementById(`bkRow-${name}`);
  if (_bkSelected.has(name)) { _bkSelected.delete(name); row?.classList.remove('active'); }
  else                        { _bkSelected.add(name);    row?.classList.add('active');    }
}
function bkSelectAll()   { BK_TABLES.forEach(t => { _bkSelected.add(t.name);    document.getElementById(`bkRow-${t.name}`)?.classList.add('active');    }); }
function bkDeselectAll() { BK_TABLES.forEach(t => { _bkSelected.delete(t.name); document.getElementById(`bkRow-${t.name}`)?.classList.remove('active'); }); }

// ─── LOG helpers ─────────────────────────────────────────────────────────────
function _bkLog(msg, type = '') {
  const body = document.getElementById('bkLogBody');
  if (!body) return;
  const ts   = new Date().toLocaleTimeString('es-DO');
  const line = document.createElement('div');
  line.className = `bk-log-line ${type}`;
  line.innerHTML = `<span class="ts">[${ts}]</span><span class="msg">${msg}</span>`;
  body.appendChild(line);
  body.scrollTop = body.scrollHeight;
  _bkLogLines++;
  const cnt = document.getElementById('bkLogCount');
  if (cnt) cnt.textContent = _bkLogLines;
}
function _bkLogImport(msg, type = '') {
  const body = document.getElementById('bkImportLogBody');
  if (!body) return;
  const ts   = new Date().toLocaleTimeString('es-DO');
  const line = document.createElement('div');
  line.className = `bk-log-line ${type}`;
  line.innerHTML = `<span class="ts">[${ts}]</span><span class="msg">${msg}</span>`;
  body.appendChild(line);
  body.scrollTop = body.scrollHeight;
  const cnt = document.getElementById('bkImportLogCount');
  if (cnt) cnt.textContent = parseInt(cnt.textContent || 0) + 1;
}

// ─── Exportar ─────────────────────────────────────────────────────────────────
async function bkStartExport() {
  if (!_bkSelected.size) { showAdminToast('Selecciona al menos una tabla', 'warn'); return; }

  _bkExportData = {};
  _bkLogLines   = 0;
  const logBody = document.getElementById('bkLogBody');
  if (logBody) logBody.innerHTML = '';

  const progressWrap = document.getElementById('bkProgressWrap');
  const logWrap      = document.getElementById('bkLog');
  const resultEl     = document.getElementById('bkResult');
  const btnExport    = document.getElementById('bkBtnExport');

  if (progressWrap) progressWrap.style.display = 'block';
  if (logWrap)      logWrap.style.display      = 'block';
  if (resultEl)     resultEl.style.display     = 'none';
  if (btnExport)    btnExport.disabled          = true;
  if (btnExport)    btnExport.innerHTML         = '<i class="fas fa-spinner fa-spin"></i> Exportando…';

  const tables  = BK_TABLES.filter(t => _bkSelected.has(t.name));
  const results = [];

  _bkLog(`🚀 Iniciando backup de ${tables.length} tabla(s)…`, 'info');

  for (let i = 0; i < tables.length; i++) {
    const t   = tables[i];
    const pct = Math.round((i / tables.length) * 100);
    _bkSetProgress(pct, `Exportando ${t.label} (${i+1}/${tables.length})…`);

    try {
      const rows = await _bkFetchAll(t);
      _bkExportData[t.name] = rows;
      const size = _bkFormatBytes(JSON.stringify(rows).length);
      results.push({ name:t.name, label:t.label, icon:t.icon, count:rows.length, size, status:'ok' });
      _bkLog(`✅ "${t.label}" — ${rows.length.toLocaleString()} registros (${size})`, 'ok');
    } catch(e) {
      // Una tabla que NO EXISTE no es un fallo del respaldo: es información.
      // Si todo se marca en rojo por igual, uno aprende a ignorar el rojo y
      // entonces un fallo de verdad pasa desapercibido.
      const msg = String(e.message || e);
      const noExiste = msg.includes('PGRST205')
                    || msg.includes('Could not find the table')
                    || /HTTP 404/.test(msg);
      if (noExiste) {
        results.push({ name:t.name, label:t.label, icon:t.icon, count:0, size:'—', status:'ausente' });
        _bkLog(`⏭️ "${t.label}" no existe en la base de datos — se omite (no es un fallo).`, 'info');
      } else {
        results.push({ name:t.name, label:t.label, icon:t.icon, count:0, size:'—', status:'error', err:msg });
        _bkLog(`❌ Error en "${t.label}": ${msg}`, 'err');
      }
    }
  }

  const okCount   = results.filter(r => r.status === 'ok').length;
  const ausentes  = results.filter(r => r.status === 'ausente').length;
  const conError  = results.filter(r => r.status === 'error').length;
  const totalFilas = results.reduce((s, r) => s + r.count, 0);
  const esperadas = tables.length - ausentes;   // las ausentes no cuentan como fracaso

  _bkSetProgress(100, conError === 0 ? '✅ Exportación completada' : '⚠️ Completada con errores');
  _bkLog(`🏁 Finalizado. ${okCount}/${esperadas} tablas — ${totalFilas.toLocaleString()} registros en total.`
    + (ausentes ? ` (${ausentes} inexistente${ausentes === 1 ? '' : 's'}, omitida${ausentes === 1 ? '' : 's'})` : ''),
    conError ? 'err' : 'info');

  // ── Barrera contra el respaldo vacío ──────────────────────────────────────
  // Un fichero de 0 registros que se descarga sin protestar es lo peor que
  // puede pasar: crees que tienes respaldo y no lo tienes. Aquí se dice claro
  // y se bloquea la descarga.
  const btnFinal = document.querySelector('#bkResult button');
  if (totalFilas === 0) {
    _bkLog('⛔ EL RESPALDO ESTÁ VACÍO — 0 registros en total. NO sirve como copia de seguridad.', 'err');
    _bkLog('   Revisa la conexión con Supabase y vuelve a intentarlo.', 'err');
    if (btnFinal) btnFinal.disabled = true;
    showAdminToast('⛔ El respaldo salió vacío — no sirve como copia', 'error');
  } else if (btnFinal) {
    btnFinal.disabled = false;
  }

  _bkShowResult(results);
  _bkSaveHistory(results);

  if (btnExport) { btnExport.disabled = false; btnExport.innerHTML = '<i class="fas fa-download"></i> Exportar y Descargar JSON'; }
}

// ─── _bkFetchAll — DB.exportTable(): select=* crudo, paginado por Range ──────
// Una sola ruta de código para todas las tablas. Sin límites fijos, sin
// transformaciones, incluyendo filas con deleted=true.
async function _bkFetchAll(tableCfg) {
  _bkLog(`   · Descargando "${tableCfg.label}" desde Supabase…`, 'ok');
  const rows = await DB.exportTable(tableCfg.name, {
    pageSize: 1000,
    onProgress: (acumulado, total) => {
      // Solo se informa en tablas grandes, para no llenar el log de ruido.
      if (total && total > 1000) {
        _bkLog(`   · ${acumulado.toLocaleString()} de ${total.toLocaleString()}…`, 'ok');
      }
    },
  });
  if (!Array.isArray(rows)) throw new Error('La respuesta no es un array');
  _bkLog(`   · ${rows.length.toLocaleString()} registros obtenidos`, 'ok');
  return rows;
}

function _bkSetProgress(pct, label) {
  const fill  = document.getElementById('bkProgressFill');
  const lbl   = document.getElementById('bkProgressLabel');
  if (fill) fill.style.width   = pct + '%';
  if (lbl)  lbl.textContent    = label;
}

function _bkShowResult(results) {
  const el    = document.getElementById('bkResult');
  const tbody = document.getElementById('bkResultTable');
  const sumEl = document.getElementById('bkResultSummary');
  if (!el || !tbody) return;

  const total = results.reduce((s,r) => s + r.count, 0);
  if (sumEl) sumEl.textContent = `${results.filter(r=>r.status==='ok').length} tablas · ${total.toLocaleString()} registros`;
  // El tamaño real del fichero importa: son ~20 MB por las imágenes base64.

  tbody.innerHTML = `
    <tr style="background:#dcfce7">
      <th style="padding:6px 10px;text-align:left;color:#166534">Tabla</th>
      <th style="padding:6px 10px;text-align:left;color:#166534">Registros</th>
      <th style="padding:6px 10px;text-align:left;color:#166534">Tamaño</th>
      <th style="padding:6px 10px;text-align:left;color:#166534">Estado</th>
    </tr>
    ${results.map(r => `
      <tr>
        <td style="padding:6px 10px;border-bottom:1px solid #d1fae5">${r.icon} <strong>${r.label}</strong></td>
        <td style="padding:6px 10px;border-bottom:1px solid #d1fae5">${r.count}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #d1fae5">${r.size}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #d1fae5">
          ${r.status==='ok'
            ? (r.count>0 ? `<span class="bk-badge-ok">✅ OK</span>` : `<span class="bk-badge-empty">⚠️ Vacía</span>`)
            : r.status==='ausente'
              ? `<span class="bk-badge-empty">⏭️ No existe</span>`
              : `<span class="bk-badge-err">❌ Error</span>`}
        </td>
      </tr>`).join('')}
  `;
  el.style.display = 'block';
}

function bkDownloadFinal() {
  if (!Object.keys(_bkExportData).length) { showAdminToast('Primero exporta los datos', 'warn'); return; }
  const now     = new Date();
  const stamp   = `${now.getFullYear()}${_bkPad(now.getMonth()+1)}${_bkPad(now.getDate())}_${_bkPad(now.getHours())}${_bkPad(now.getMinutes())}`;
  const payload = {
    _meta: {
      exportDate:   now.toISOString(),
      exportedBy:   'admin.html — Sección Respaldo',
      project:      'Casa Mota Supermercado',
      tables:       Object.keys(_bkExportData),
      totalRecords: Object.values(_bkExportData).reduce((s,a) => s + a.length, 0),
    },
    ..._bkExportData
  };
  const json = JSON.stringify(payload, null, 2);
  _bkDownloadJSON(json, `casamota-backup-${stamp}.json`);
  _bkLog(`💾 Descargado: casamota-backup-${stamp}.json (${_bkFormatBytes(json.length)})`, 'ok');
  showAdminToast('✅ Backup descargado correctamente', 'success');
}

// ─── Importar ─────────────────────────────────────────────────────────────────
function bkHandleDrop(e) {
  e.preventDefault();
  document.getElementById('bkImportZone')?.classList.remove('bk-drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) _bkProcessFile(file);
}
function bkHandleFile(input) {
  const file = input.files?.[0];
  if (file) _bkProcessFile(file);
  input.value = '';
}
function _bkProcessFile(file) {
  if (!file.name.endsWith('.json')) { showAdminToast('Solo se aceptan archivos .json', 'error'); return; }
  _bkImportFile = file;
  const reader  = new FileReader();
  reader.onload = e => {
    try {
      _bkImportData = JSON.parse(e.target.result);
      _bkShowImportInfo(file, _bkImportData);
    } catch {
      showAdminToast('Error al leer el archivo JSON', 'error');
      _bkImportData = null;
    }
  };
  reader.readAsText(file);
}

function _bkShowImportInfo(file, data) {
  const infoEl = document.getElementById('bkFileInfo');
  const optsEl = document.getElementById('bkImportOpts');
  const listEl = document.getElementById('bkImportTableList');
  if (!infoEl || !optsEl || !listEl) return;

  const meta    = data._meta || {};
  const tables  = Object.keys(data).filter(k => k !== '_meta');
  const total   = tables.reduce((s,k) => s + (Array.isArray(data[k]) ? data[k].length : 0), 0);
  const stamp   = meta.exportDate ? new Date(meta.exportDate).toLocaleString('es-DO') : 'Desconocida';

  infoEl.style.display = 'block';
  infoEl.innerHTML = `
    <div style="display:flex;gap:10px;align-items:flex-start">
      <span style="font-size:1.8rem">📂</span>
      <div>
        <strong>${file.name}</strong><br>
        <span style="color:#6b7280">Tamaño: ${_bkFormatBytes(file.size)}</span> &nbsp;|&nbsp;
        <span style="color:#6b7280">Exportado: ${stamp}</span><br>
        <span style="color:#1d4ed8;font-weight:700">${tables.length} tablas · ${total.toLocaleString()} registros totales</span>
      </div>
    </div>`;

  listEl.innerHTML = tables.map(t => {
    const cfg  = BK_TABLES.find(x => x.name === t) || { icon:'📋', label:t };
    const cnt  = Array.isArray(data[t]) ? data[t].length : 0;
    return `
      <div class="bk-table-row active" id="bkImportRow-${t}" onclick="bkToggleImportTable('${t}')">
        <span class="bk-tr-icon">${cfg.icon}</span>
        <span class="bk-tr-name">${cfg.label}</span>
        <span class="bk-tr-count">${cnt} reg.</span>
        <i class="fas fa-check bk-tr-check"></i>
      </div>`;
  }).join('');

  optsEl.style.display = 'block';
}

let _bkImportSelected = new Set();
function bkToggleImportTable(name) {
  const row = document.getElementById(`bkImportRow-${name}`);
  if (_bkImportSelected.has(name)) { _bkImportSelected.delete(name); row?.classList.remove('active'); }
  else                              { _bkImportSelected.add(name);    row?.classList.add('active');    }
}

async function bkStartImport() {
  if (!_bkImportData) { showAdminToast('Carga un archivo JSON primero', 'warn'); return; }

  const tables = Object.keys(_bkImportData)
    .filter(k => k !== '_meta')
    .filter(k => {
      const row = document.getElementById(`bkImportRow-${k}`);
      return row && row.classList.contains('active');
    });

  if (!tables.length) { showAdminToast('Selecciona al menos una tabla para importar', 'warn'); return; }

  const mode = document.querySelector('input[name="bkMode"]:checked')?.value || 'append';
  const conf = mode === 'replace'
    ? confirm(`⚠️ MODO REEMPLAZAR: Se eliminarán TODOS los datos actuales de ${tables.length} tabla(s) antes de importar.\n\n¿Estás seguro?`)
    : true;
  if (!conf) return;

  const logEl  = document.getElementById('bkImportLog');
  const btnImp = document.getElementById('bkBtnImport');
  const logCnt = document.getElementById('bkImportLogCount');
  if (logEl)  logEl.style.display  = 'block';
  if (logCnt) logCnt.textContent   = '0';
  if (btnImp) { btnImp.disabled = true; btnImp.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Importando…'; }

  const logBody = document.getElementById('bkImportLogBody');
  if (logBody) logBody.innerHTML = '';

  _bkLogImport(`🚀 Iniciando importación — modo: ${mode === 'replace' ? 'REEMPLAZAR' : 'AGREGAR'}`, 'info');

  let totalImported = 0;
  let totalErrors   = 0;

  for (const tableName of tables) {
    const rows = _bkImportData[tableName];
    if (!Array.isArray(rows)) { _bkLogImport(`⚠️ "${tableName}" no contiene un array válido`, 'err'); continue; }

    _bkLogImport(`📋 Tabla "${tableName}" — ${rows.length} registros…`, 'info');

    // Si modo replace, no podemos borrar en bloque, advertimos
    if (mode === 'replace') {
      _bkLogImport(`   ⚠️ Modo Reemplazar: los registros existentes no se eliminan automáticamente (usa el admin para limpiar primero)`, 'err');
    }

    let ok = 0, err = 0;
    for (const row of rows) {
      try {
        const body = { ...row };
        // Quitar campos del sistema para evitar conflictos
        delete body.gs_project_id;
        delete body.gs_table_name;
        // Para Supabase: quitar id para que lo genere automáticamente (evita duplicados)
        // Solo lo quitamos si ya existe ese id en Supabase (modo append)
        // En modo replace el usuario ya limpió manualmente
        delete body.id;
        delete body.created_at;
        delete body.updated_at;

        // SEGURIDAD 89/90 · Estas tres tablas ya no aceptan escrituras con la
        // clave pública: se importan por sus funciones con el vale del panel.
        if (tableName === 'categories')          await DB.saveCategory(null, body);
        else if (tableName === 'drivers')        await DB.createDriver(body);
        else if (tableName === 'notificaciones') await DB.crearNotificacion(body);
        // SEGURIDAD 92/93 · pedidos y clientes por sus funciones del panel.
        // El personal NO se importa: el respaldo no trae contraseñas y un
        // empleado sin clave no podría entrar; se da de alta en Personal.
        else if (tableName === 'orders')         await DB.createOrder(_orderFromSupa(body));
        else if (tableName === 'customers')      await DB.createCustomer(body);
        else if (tableName === 'staff')          throw new Error('El personal se da de alta desde Personal.');
        // SEGURIDAD 95 · productos y configuración por sus funciones del panel.
        else if (tableName === 'products')       await DB.saveProduct({}, body);
        else if (tableName === 'settings')       await DB.saveSettings(body);
        // 524 · cupones por su función del panel (seguridad/101 cerró la tabla).
        else if (tableName === 'cupones')        await _rpcStaff('admin_guardar_cupon', { p_vale: _valeAdmin(), p_id: null, p_datos: body }, _ERRORES_CUPON);
        else await _supaFetch(`${tableName}`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify(body)
        });
        ok++; totalImported++;
      } catch(e) { err++; totalErrors++; }
    }
    _bkLogImport(`   ✅ ${ok} importados · ❌ ${err} errores`, ok > 0 ? 'ok' : 'err');
  }

  _bkLogImport(`🏁 Importación finalizada — ${totalImported} registros importados · ${totalErrors} errores.`, 'info');
  showAdminToast(`✅ Importación completa: ${totalImported} registros`, 'success');

  if (btnImp) { btnImp.disabled = false; btnImp.innerHTML = '<i class="fas fa-upload"></i> Iniciar Importación'; }

  // Refrescar stats
  _bkLoadStats();
  _bkRenderTableList();
}

// ─── Historial (localStorage) ─────────────────────────────────────────────────
const BK_HISTORY_KEY = 'casamota_bk_history';

function _bkSaveHistory(results) {
  const ok    = results.filter(r => r.status === 'ok');
  const total = ok.reduce((s,r) => s + r.count, 0);
  const entry = {
    date:    new Date().toISOString(),
    tables:  ok.length,
    records: total,
    size:    _bkFormatBytes(JSON.stringify(_bkExportData).length),
    label:   ok.map(r => r.label).join(', ')
  };
  let hist = [];
  try { hist = JSON.parse(localStorage.getItem(BK_HISTORY_KEY) || '[]'); } catch { hist = []; }
  hist.unshift(entry);
  if (hist.length > 20) hist = hist.slice(0, 20);
  localStorage.setItem(BK_HISTORY_KEY, JSON.stringify(hist));
  _bkRenderHistory();
}

function _bkRenderHistory() {
  const listEl = document.getElementById('bkHistoryList');
  if (!listEl) return;
  let hist = [];
  try { hist = JSON.parse(localStorage.getItem(BK_HISTORY_KEY) || '[]'); } catch { hist = []; }
  if (!hist.length) {
    listEl.innerHTML = '<p style="color:#9ca3af;font-size:.85rem;text-align:center;padding:20px">No hay backups registrados aún.</p>';
    return;
  }
  listEl.innerHTML = hist.map((h, i) => {
    const d = new Date(h.date).toLocaleString('es-DO');
    return `
      <div class="bk-history-item">
        <span class="bk-hi-icon">🛡️</span>
        <div class="bk-hi-info">
          <div class="bk-hi-name">Backup #${hist.length - i} — ${h.size}</div>
          <div class="bk-hi-meta">${d} · ${h.tables} tablas · ${h.records.toLocaleString()} registros</div>
          <div class="bk-hi-meta" style="margin-top:2px;font-size:.72rem;color:#9ca3af">${h.label}</div>
        </div>
        <span class="bk-badge-ok">✅ OK</span>
      </div>`;
  }).join('');
}

function bkClearHistory() {
  if (!confirm('¿Limpiar el historial de backups?')) return;
  localStorage.removeItem(BK_HISTORY_KEY);
  _bkRenderHistory();
  showAdminToast('Historial limpiado', 'info');
}

// ─── Utilidades ───────────────────────────────────────────────────────────────
function _bkFormatBytes(bytes) {
  if (bytes < 1024)       return bytes + ' B';
  if (bytes < 1024*1024)  return (bytes/1024).toFixed(1) + ' KB';
  return (bytes/(1024*1024)).toFixed(2) + ' MB';
}
function _bkPad(n) { return String(n).padStart(2,'0'); }
function _bkDownloadJSON(json, filename) {
  const blob = new Blob([json], { type:'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ─── BUILD 378 · Se eliminó el Checklist de ficheros del proyecto ────────────
// Aquí vivían _bkInitChecklist() y _bkUpdateChecklist(), que gestionaban una
// lista de casillas con enlaces para descargar a mano cada .html/.js/.css.
// Se retiraron por dos razones:
//
//   1. ESTABA INCOMPLETO Y MENTÍA. Decía «Backup 100% Completo» pero le
//      faltaban js/location.js (23 KB) y js/pedidos-vigilancia.js. Un
//      indicador que afirma completitud y no la tiene es peor que ninguno.
//      Además exigía actualizarlo a mano cada vez que se crea un fichero:
//      deuda garantizada, y ya se había quedado atrás dos veces.
//
//   2. RESOLVÍA UN PROBLEMA QUE YA NO EXISTE. El código está en GitHub
//      (sabinmota/supermercado-casa-mota). Git ya es el respaldo del código,
//      con historial completo. Lo que NO está en Git es la base de datos, y de
//      eso se encarga la exportación JSON de esta misma sección.
//
// Se eliminó también su clave de localStorage 'casamota_bk_checklist'.
// ─────────────────────────────────────────────────────────────────────────────

// ═══════════════════════════════════════════════════════════════════════════
// ─── MIGRACIÓN DE IMÁGENES ────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════

let _migProducts  = [];   // todos los productos cargados
let _migImageList = [];   // [{name, url, isCdn}]
/* 532 · Generación del ZIP en curso (AbortController) o null si no hay ninguna.
 * Sirve para tres cosas: el botón «Cancelar» corta la descarga de la imagen
 * que esté bajando en ese momento (no espera a que termine), impide lanzar
 * dos ZIP a la vez y bloquea «Re-escanear» mientras tanto. */
let _migZipCancelar = null;

// ── Detecta si una URL es del CDN de Genspark ────────────────────────────
function _migIsCdn(url) {
  if (!url || typeof url !== 'string') return false;
  return url.includes('genspark.ai') || url.includes('gensparkspace.com');
}

// ── Formatea bytes ────────────────────────────────────────────────────────
function _migFmtBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b/1024).toFixed(1) + ' KB';
  return (b/1048576).toFixed(2) + ' MB';
}

// ── Log en pantalla ───────────────────────────────────────────────────────
function _migLog(msg, type='info') {
  const el = document.getElementById('migLog');
  if (!el) return;
  const color = type==='ok' ? '#34d399' : type==='error' ? '#f87171' : type==='warn' ? '#fbbf24' : '#94a3b8';
  const time  = new Date().toLocaleTimeString('es-ES');
  el.innerHTML += `<div style="color:${color}">[${time}] ${msg}</div>`;
  el.scrollTop = el.scrollHeight;
}

// ── Actualiza barra de progreso ───────────────────────────────────────────
function _migSetProgress(pct, label) {
  const bar   = document.getElementById('migProgressBar');
  const pctEl = document.getElementById('migProgressPct');
  const lblEl = document.getElementById('migProgressLabel');
  if (bar)   bar.style.width = pct + '%';
  if (pctEl) pctEl.textContent = pct + '%';
  if (lblEl) lblEl.textContent = label || '';
}

// ── PASO 1: Escanear imágenes ─────────────────────────────────────────────
async function migScanImages() {
  const btnScan = document.getElementById('migBtnScan');
  const btnZip  = document.getElementById('migBtnZip');
  const btnTxt  = document.getElementById('migBtnTxt');
  const btnJson = document.getElementById('migBtnJson');

  btnScan.disabled = true;
  btnScan.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Escaneando...';

  // Mostrar log y progreso
  const logEl  = document.getElementById('migLog');
  const progWr = document.getElementById('migProgressWrap');
  if (logEl)  { logEl.innerHTML = ''; logEl.style.display = 'block'; }
  if (progWr) progWr.style.display = 'block';

  _migLog('🔍 Cargando productos desde la base de datos...');
  _migSetProgress(5, 'Cargando productos...');

  try {
    // Cargar TODOS los productos usando DB.getProducts() (ya tiene paginación Supabase)
    _migLog('📡 Conectando con Supabase...', 'ok');
    _migSetProgress(10, 'Cargando productos...');
    const allProds = await DB.getProducts({full:true});
    _migProducts = allProds;
    _migLog(`✅ Total productos: ${allProds.length}`, 'ok');
    _migSetProgress(40, 'Analizando imágenes...');

    // Analizar imágenes
    _migImageList = [];
    let sinImg = 0;

    allProds.forEach((p, i) => {
      const url = p.image || '';
      if (!url) { sinImg++; return; }
      // Nombre de archivo seguro basado en nombre del producto
      const safeName = (p.name || `producto_${i}`)
        .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
        .replace(/[^a-zA-Z0-9_\-]/g,'_')
        .substring(0, 60);
      const ext = url.includes('.png') ? '.png'
                : url.includes('.webp') ? '.webp'
                : url.includes('.gif') ? '.gif'
                : '.jpg';
      _migImageList.push({
        id:     p.id,
        name:   p.name || `Producto ${i}`,
        file:   `${safeName}_${i}${ext}`,
        url:    url,
        isCdn:  _migIsCdn(url)
      });
    });

    const cdnCount   = _migImageList.filter(x => x.isCdn).length;
    const localCount = _migImageList.filter(x => !x.isCdn).length;

    // Actualizar stats
    document.getElementById('migTotalProducts').textContent = allProds.length;
    document.getElementById('migTotalImages').textContent   = _migImageList.length;
    document.getElementById('migCdnImages').textContent     = cdnCount;
    document.getElementById('migLocalImages').textContent   = localCount;

    _migLog(`🖼️  Con imagen: ${_migImageList.length} | Sin imagen: ${sinImg}`, 'ok');
    _migLog(`☁️  En CDN Genspark: ${cdnCount}`, cdnCount > 0 ? 'warn' : 'ok');
    _migLog(`💾 Locales/otras: ${localCount}`, 'ok');
    _migSetProgress(70, 'Generando vista previa...');

    // Renderizar tabla de vista previa
    _migRenderTable();
    _migSetProgress(100, '✅ Escaneo completado');

    // Habilitar botones
    btnZip.disabled  = false;
    btnZip.style.background = '';
    btnTxt.disabled  = false;
    btnJson.disabled = false;

    _migLog(`🎉 Escaneo completado. ${cdnCount} imágenes listas para descargar en ZIP.`, 'ok');

  } catch(err) {
    _migLog('❌ Error al escanear: ' + err.message, 'error');
    _migSetProgress(0, 'Error');
  }

  btnScan.disabled = false;
  btnScan.innerHTML = '<i class="fas fa-magnifying-glass"></i> Re-escanear';
}

// ── Renderiza tabla de vista previa ───────────────────────────────────────
function _migRenderTable() {
  const wrap = document.getElementById('migResultsWrap');
  const tbl  = document.getElementById('migResultsTable');
  if (!wrap || !tbl) return;

  if (_migImageList.length === 0) {
    tbl.innerHTML = '<p style="color:#9ca3af;text-align:center;padding:16px">No se encontraron imágenes.</p>';
    wrap.style.display = 'block';
    return;
  }

  let html = `
    <table style="width:100%;border-collapse:collapse;font-size:.78rem">
      <thead>
        <tr style="background:#f3f4f6;position:sticky;top:0">
          <th style="padding:8px 10px;text-align:left;font-weight:600;color:#374151">#</th>
          <th style="padding:8px 10px;text-align:left;font-weight:600;color:#374151">Vista</th>
          <th style="padding:8px 10px;text-align:left;font-weight:600;color:#374151">Producto</th>
          <th style="padding:8px 10px;text-align:left;font-weight:600;color:#374151">Archivo ZIP</th>
          <th style="padding:8px 10px;text-align:center;font-weight:600;color:#374151">Origen</th>
        </tr>
      </thead>
      <tbody>`;

  _migImageList.forEach((img, i) => {
    const badge = img.isCdn
      ? `<span style="background:#fff3e0;color:#e65100;padding:2px 7px;border-radius:999px;font-size:.7rem;font-weight:600">CDN Genspark</span>`
      : `<span style="background:#e8f5ee;color:#1a7c3e;padding:2px 7px;border-radius:999px;font-size:.7rem;font-weight:600">Local/Otro</span>`;
    html += `
      <tr style="border-bottom:1px solid #f0f0f0">
        <td style="padding:6px 10px;color:#9ca3af">${i+1}</td>
        <td style="padding:6px 10px">
          <img src="${img.url}" alt="" style="width:38px;height:38px;object-fit:cover;border-radius:6px;border:1px solid #e5e7eb"
               onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><rect fill=%22%23f3f4f6%22 width=%2240%22 height=%2240%22/><text x=%2250%25%22 y=%2255%25%22 font-size=%2212%22 text-anchor=%22middle%22>❌</text></svg>'">
        </td>
        <td style="padding:6px 10px;color:#1f2937;font-weight:500">${img.name}</td>
        <td style="padding:6px 10px;color:#6b7280;font-family:monospace;font-size:.72rem">${img.file}</td>
        <td style="padding:6px 10px;text-align:center">${badge}</td>
      </tr>`;
  });

  html += '</tbody></table>';
  tbl.innerHTML = html;
  wrap.style.display = 'block';
}

// ── PASO 2: Descargar ZIP ─────────────────────────────────────────────────
/* 532 · Botón «Cancelar». Corta YA la imagen que esté bajando (no espera a
 * que termine) y la generación no descarga nada. Si se pulsa en el último
 * paso («Comprimiendo…», unos segundos), ese paso termina pero el ZIP se
 * descarta: tampoco se descarga. */
function migCancelZip() {
  if (!_migZipCancelar || _migZipCancelar.signal.aborted) return;
  _migZipCancelar.abort();
  const b = document.getElementById('migBtnCancel');
  if (b) {
    b.disabled = true;
    b.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Cancelando...';
  }
  _migLog('⏹️ Cancelando por petición del usuario...', 'warn');
}

async function migDownloadZip() {
  if (_migZipCancelar) return;               // ya hay un ZIP generándose
  if (_migImageList.length === 0) {
    showAdminToast('Primero haz clic en "Escanear imágenes"', 'error'); return;
  }

  const ctrl = new AbortController();
  _migZipCancelar = ctrl;
  /* 532 · Copia de la lista: «Re-escanear» la sustituye, y antes podía
   * cambiarla a mitad de la descarga (el bucle leía la lista nueva con el
   * total de la vieja). Además, «Re-escanear» queda bloqueado hasta el final. */
  const lista = _migImageList.slice();

  const btn       = document.getElementById('migBtnZip');
  const btnScan   = document.getElementById('migBtnScan');
  const btnCancel = document.getElementById('migBtnCancel');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generando ZIP...';
  if (btnScan) btnScan.disabled = true;
  if (btnCancel) {
    btnCancel.disabled = false;
    btnCancel.innerHTML = '<i class="fas fa-xmark"></i> Cancelar';
    btnCancel.style.display = '';
  }

  const logEl  = document.getElementById('migLog');
  const progWr = document.getElementById('migProgressWrap');
  if (logEl)  { logEl.innerHTML = ''; logEl.style.display = 'block'; }
  if (progWr) progWr.style.display = 'block';

  _migLog('📦 Iniciando descarga de imágenes...');
  _migSetProgress(0, 'Iniciando...');

  let zip        = new JSZip();
  const folder   = zip.folder('casamota-imagenes');
  const total    = lista.length;
  let ok = 0, fail = 0;

  try {
  for (let i = 0; i < total; i++) {
    if (ctrl.signal.aborted) break;
    const img = lista[i];
    const pct = Math.round(((i+1)/total)*85);
    _migSetProgress(pct, `Descargando ${i+1}/${total}: ${img.name.substring(0,30)}...`);

    try {
      // `signal`: «Cancelar» corta esta descarga al instante
      const resp = await fetch(img.url, { mode: 'cors', signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      folder.file(img.file, blob);
      ok++;
      if (i % 20 === 0 || i === total-1) {
        _migLog(`✅ ${ok}/${total} imágenes descargadas`, 'ok');
      }
    } catch(err) {
      if (ctrl.signal.aborted) break;        // cancelado: no es un error de la imagen
      fail++;
      _migLog(`⚠️ Error en "${img.name}": ${err.message} — URL: ${img.url.substring(0,60)}`, 'warn');
      // Agregar un archivo de texto con la URL para descarga manual
      folder.file(img.file.replace(/\.\w+$/,'.url.txt'), img.url);
    }
  }

  if (ctrl.signal.aborted) {
    _migLog(`⏹️ Generación cancelada. No se ha descargado nada (iban ${ok} de ${total} imágenes).`, 'warn');
    _migSetProgress(0, 'Cancelado');
    showAdminToast('Generación del ZIP cancelada', 'info');
    return;
  }

  _migLog(`📦 Generando archivo ZIP (${ok} imágenes + ${fail} con error)...`);
  _migSetProgress(90, 'Comprimiendo ZIP...');

  try {
    const content = await zip.generateAsync({ type:'blob', compression:'STORE' },
      meta => _migSetProgress(90 + Math.round(meta.percent * 0.1), `Comprimiendo ${Math.round(meta.percent)}%...`)
    );

    if (ctrl.signal.aborted) {
      _migLog('⏹️ Generación cancelada al comprimir. El ZIP se ha descartado, no se ha descargado.', 'warn');
      _migSetProgress(0, 'Cancelado');
      showAdminToast('Generación del ZIP cancelada', 'info');
      return;
    }

    const now  = new Date();
    const ts   = `${now.getFullYear()}${_bkPad(now.getMonth()+1)}${_bkPad(now.getDate())}_${_bkPad(now.getHours())}${_bkPad(now.getMinutes())}`;
    const fname = `casamota-imagenes-${ts}.zip`;

    const url = URL.createObjectURL(content);
    const a   = document.createElement('a');
    a.href = url; a.download = fname; a.click();
    URL.revokeObjectURL(url);

    _migSetProgress(100, '✅ ZIP descargado correctamente');
    _migLog(`🎉 ZIP generado: ${fname} | ✅ ${ok} imágenes | ⚠️ ${fail} errores`, 'ok');
    showAdminToast(`ZIP descargado: ${ok} imágenes (${fail} con error)`, ok > 0 ? 'success' : 'error');

    // BUILD 378: aquí se marcaba la casilla #chkIMG del Checklist. El Checklist
    // se eliminó, así que estas dos líneas ya no tienen destino. Se retiran
    // porque _bkUpdateChecklist() ya no existe y lanzaría un ReferenceError
    // justo DESPUÉS de generar el ZIP correctamente — el peor momento posible.

  } catch(err) {
    _migLog('❌ Error generando ZIP: ' + err.message, 'error');
    showAdminToast('Error generando ZIP: ' + err.message, 'error');
  }

  } finally {
    // Pase lo que pase (terminado, cancelado o error) todo vuelve a su sitio
    // y se sueltan las imágenes que el ZIP guardaba en memoria.
    zip = null;
    _migZipCancelar = null;
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-file-zipper"></i> Descargar ZIP';
    if (btnScan) btnScan.disabled = false;
    if (btnCancel) btnCancel.style.display = 'none';
  }
}

// ── PASO 3: Exportar lista de URLs en TXT ─────────────────────────────────
function migExportTxt() {
  if (_migImageList.length === 0) {
    showAdminToast('Primero escanea las imágenes', 'error'); return;
  }
  let txt = `CASAMOTA — Lista de imágenes de productos\nGenerado: ${new Date().toLocaleString('es-ES')}\nTotal: ${_migImageList.length} imágenes\n`;
  txt += '='.repeat(70) + '\n\n';
  _migImageList.forEach((img, i) => {
    txt += `[${i+1}] ${img.name}\n`;
    txt += `    Archivo: ${img.file}\n`;
    txt += `    URL:     ${img.url}\n`;
    txt += `    Origen:  ${img.isCdn ? 'CDN Genspark' : 'Local/Otro'}\n\n`;
  });
  const blob = new Blob([txt], { type:'text/plain;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `casamota-imagenes-urls-${new Date().toISOString().slice(0,10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showAdminToast(`Lista exportada: ${_migImageList.length} URLs`, 'success');
}

// ══════════════════════════════════════════════════════════════════════════════
// ─── AUTO-RELOAD DE PRODUCTOS ─────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════
//
//  Lógica:
//  • Estado persistido en localStorage bajo la clave _AR_KEY
//  • _arTimer: referencia al setInterval del countdown (tick cada 1s)
//  • Usa Date.now() como fuente de verdad — no se desincroniza con pestañas inactivas
//  • Al cumplirse el tiempo: recarga adminProducts + renderProductsTable()
//    y actualiza también la tienda pública vía refreshStoreProducts() si existe
//
const _AR_KEY       = 'cm_autoreload';   // localStorage key
const _AR_TICK_MS   = 1000;              // tick del countdown

let _arTimer        = null;  // setInterval handle
let _arNextReloadTs = 0;     // timestamp epoch cuando debe dispararse la próxima recarga

// ── helpers ───────────────────────────────────────────────────────────────

function _arLoadState() {
  try { return JSON.parse(localStorage.getItem(_AR_KEY) || '{}'); } catch { return {}; }
}
function _arSaveState(patch) {
  const s = { ..._arLoadState(), ...patch };
  localStorage.setItem(_AR_KEY, JSON.stringify(s));
}

function _arFmtCountdown(ms) {
  if (ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
}

// ── initAutoReload — aplica estado guardado a los controles ───────────────

function initAutoReload() {
  const state    = _arLoadState();
  const enabled  = !!state.enabled;
  const interval = parseInt(state.interval) || 5;

  // Sincronizar controles HTML
  const toggle   = document.getElementById('arToggle');
  const selInt   = document.getElementById('arInterval');
  if (toggle)  toggle.checked = enabled;
  if (selInt)  selInt.value   = String(interval);

  _arApplyToggleStyle(enabled);

  if (enabled) {
    // Si ya había un nextTs futuro, usarlo; si no, crear uno nuevo
    const saved = parseInt(state.nextTs) || 0;
    _arNextReloadTs = saved > Date.now() ? saved : Date.now() + interval * 60_000;
    _arSaveState({ nextTs: _arNextReloadTs });
    _arStartTick();
  } else {
    _arStopTick();
  }
}

// ── onArToggleChange — disparado por el checkbox ──────────────────────────

// ── arToggleClick — entrada única de click para el toggle ────────────────
// Evita el doble-disparo que ocurre cuando el <label> y los <span> hijos
// comparten el mismo evento de click (el checkbox se marca y se desmarca
// en el mismo tick quedando igual que antes).

function arToggleClick() {
  const toggle = document.getElementById('arToggle');
  if (!toggle) return;
  toggle.checked = !toggle.checked;   // flip manual — SIN propagar evento
  onArToggleChange();
}

function onArToggleChange() {
  const toggle  = document.getElementById('arToggle');
  const enabled = toggle ? toggle.checked : false;
  const selInt  = document.getElementById('arInterval');
  const interval = parseInt(selInt?.value) || 5;

  _arApplyToggleStyle(enabled);
  _arSaveState({ enabled, interval });

  if (enabled) {
    _arNextReloadTs = Date.now() + interval * 60_000;
    _arSaveState({ nextTs: _arNextReloadTs });
    _arStartTick();
    showAdminToast(`Auto-recarga activada — cada ${interval} min`, 'success');
  } else {
    _arStopTick();
    showAdminToast('Auto-recarga desactivada', 'info');
  }
}

// ── onArIntervalChange — cambia el intervalo sin desactivar ───────────────

function onArIntervalChange() {
  const selInt  = document.getElementById('arInterval');
  const interval = parseInt(selInt?.value) || 5;
  const toggle  = document.getElementById('arToggle');
  const enabled = toggle ? toggle.checked : false;

  _arSaveState({ interval });

  if (enabled) {
    // Reiniciar countdown con el nuevo intervalo
    _arNextReloadTs = Date.now() + interval * 60_000;
    _arSaveState({ nextTs: _arNextReloadTs });
    _arStopTick();
    _arStartTick();
    showAdminToast(`Intervalo cambiado a ${interval} min`, 'info');
  }
}

// ── arForceReload — botón "Recargar ahora" ────────────────────────────────

async function arForceReload() {
  await _arDoReload();
  // Reiniciar countdown
  const state    = _arLoadState();
  const interval = parseInt(state.interval) || 5;
  const toggle   = document.getElementById('arToggle');
  const enabled  = toggle ? toggle.checked : false;
  if (enabled) {
    _arNextReloadTs = Date.now() + interval * 60_000;
    _arSaveState({ nextTs: _arNextReloadTs });
    _arStopTick();
    _arStartTick();
  }
}

// ── _arStartTick — arranca el setInterval del countdown ──────────────────

function _arStartTick() {
  _arStopTick(); // garantizar que no haya doble timer
  _arShowBadge(true);
  _arUpdateBadge();
  _arTimer = setInterval(async () => {
    const now = Date.now();
    if (now >= _arNextReloadTs) {
      // Primero reiniciar el timestamp para que el badge no quede pegado en 00:00
      const state    = _arLoadState();
      const interval = parseInt(state.interval) || 5;
      _arNextReloadTs = now + interval * 60_000;
      _arSaveState({ nextTs: _arNextReloadTs });
      // Luego disparar la recarga (async, no bloquea el tick)
      _arDoReload();
    }
    _arUpdateBadge();
  }, _AR_TICK_MS);
}

// ── _arStopTick — detiene el countdown ───────────────────────────────────

function _arStopTick() {
  if (_arTimer !== null) { clearInterval(_arTimer); _arTimer = null; }
  _arShowBadge(false);
}

// ── _arDoReload — recarga datos y re-renderiza la tabla de productos ──────

async function _arDoReload() {
  // Flash visual en badge: parpadea azul para indicar que está recargando
  const badge = document.getElementById('arCountdownBadge');
  if (badge) { badge.style.background = '#dbeafe'; badge.style.borderColor = '#93c5fd'; }
  const textEl = document.getElementById('arCountdownText');
  if (textEl) textEl.textContent = '⟳';

  try {
    const list = await DB.getProducts({ full: true });
    if (list && list.length) {
      adminProducts = list;
      // Siempre actualizar datos en memoria — sin importar qué sección está visible
      // Re-renderizar Productos si está activa
      const secProd = document.getElementById('sec-products');
      if (secProd && secProd.classList.contains('active')) {
        renderProductsTable();
      }
      // Re-renderizar Inventario si está activo
      const secInv = document.getElementById('sec-inventory');
      if (secInv && secInv.classList.contains('active')) {
        if (typeof renderInventory === 'function') renderInventory();
      }
    }
    // Toast de confirmación siempre visible (esté en cualquier sección)
    const state    = _arLoadState();
    const interval = parseInt(state.interval) || 5;
    showAdminToast(`✅ Productos actualizados — próxima recarga en ${interval} min`, 'success');

    // Marcar última recarga en la card
    const now   = new Date();
    const label = now.toLocaleTimeString('es-ES', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const el = document.getElementById('arLastReloadTime');
    if (el) el.textContent = label;
    const wrap = document.getElementById('arLastReload');
    if (wrap) wrap.style.display = '';
    _arSaveState({ lastReload: now.toISOString() });
  } catch (err) {
    console.warn('[AutoReload] Error recargando productos:', err);
    showAdminToast('⚠️ Error en auto-recarga de productos', 'error');
  } finally {
    // Restaurar color del badge
    if (badge) { badge.style.background = '#ecfeff'; badge.style.borderColor = '#a5f3fc'; }
  }
}

// ── _arUpdateBadge — actualiza el texto del countdown ────────────────────

function _arUpdateBadge() {
  const remaining = _arNextReloadTs - Date.now();
  const textEl = document.getElementById('arCountdownText');
  if (textEl) textEl.textContent = _arFmtCountdown(remaining);
}

// ── _arShowBadge — muestra u oculta badge + botón + último reload ─────────

function _arShowBadge(visible) {
  const badge  = document.getElementById('arCountdownBadge');
  const btn    = document.getElementById('arForceBtn');
  if (badge) badge.style.display = visible ? '' : 'none';
  if (btn)   btn.style.display   = visible ? 'flex' : 'none';
  if (!visible) {
    const wrap = document.getElementById('arLastReload');
    if (wrap) wrap.style.display = 'none';
  }
}

// ── _arApplyToggleStyle — visual del toggle switch ────────────────────────

function _arApplyToggleStyle(enabled) {
  const track = document.getElementById('arToggleTrack');
  const thumb = document.getElementById('arToggleThumb');
  const label = document.getElementById('arToggleLabel');
  // OFF = rojo   |   ON = verde
  if (track) track.style.background = enabled ? '#16a34a' : '#ef4444';
  if (thumb) thumb.style.transform  = enabled ? 'translateX(22px)' : 'translateX(0)';
  if (label) {
    label.textContent = enabled ? 'Activado' : 'Desactivado';
    label.style.color = enabled ? '#16a34a'  : '#ef4444';
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// ─── FIN AUTO-RELOAD DE PRODUCTOS ─────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

// ── PASO 4: Exportar JSON con rutas actualizadas ──────────────────────────
function migExportJsonUpdated() {
  if (_migProducts.length === 0) {
    showAdminToast('Primero escanea las imágenes', 'error'); return;
  }

  // Clonar productos y actualizar las rutas de imagen a rutas locales relativas
  const updated = _migProducts.map((p, i) => {
    const found = _migImageList.find(img => img.id === p.id);
    if (found) {
      return { ...p, image: `images/products/${found.file}`, _image_original: p.image };
    }
    return { ...p };
  });

  const json = JSON.stringify({
    _meta: {
      generado: new Date().toISOString(),
      descripcion: 'Productos con rutas de imagen actualizadas para servidor privado',
      instrucciones: 'Sube las imágenes del ZIP a la carpeta images/products/ de tu servidor, luego importa este JSON en el panel de Respaldo.'
    },
    products: updated
  }, null, 2);

  _bkDownloadJSON(json, `casamota-products-rutas-locales-${new Date().toISOString().slice(0,10)}.json`);
  showAdminToast('JSON con rutas actualizadas descargado', 'success');
}
