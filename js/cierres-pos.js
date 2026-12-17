/* ════════════════════════════════════════════════════════════════════════════
 * CIERRES DE TURNO · pestaña de «Ventas POS» en el panel
 * Creado 2026-09-23 · build 472 · depende de seguridad/76-leer-cierres-pos.sql
 *
 * Pedido del dueño: revisar los cuadres de cada cajera. Muestra los cierres:
 * cajera, caja, ventas, totales por forma de pago, fondo y EFECTIVO QUE DEBE
 * HABER EN CAJA. Al pulsar uno se ve el cuadre completo y se puede reimprimir.
 *
 * 604 · HISTORIAL (seguridad/127 · RPC admin_cierres_historial, 16-dic):
 *   filtros propios de la pestaña: PERSONAL (todos o uno) y rango DESDE–HASTA
 *   (máx. 1 año), con atajos Hoy / 7 días / Este mes. Columna «Fecha».
 *   Si el SQL 127 aún no está, se usa la función vieja (un solo día, el del
 *   selector «Día» de arriba) y se avisa.
 *
 * 🔴 FICHERO APARTE: no toca admin.v33.js ni ventas-pos.js.
 * 🔴 Los cierres NO se leen de la tabla (`pos_cierres` sin permisos para la
 *    clave pública): RPC con vale + rol superadmin/admin EN LA BASE.
 * 🔴 Todo texto de la base se ESCAPA antes de pintarlo.
 *
 * DEPENDE DE: js/api.js (_SB_URL, _SB_HEADERS, _valeAdmin)
 * ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function dinero(n) {
    return 'RD$ ' + Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function tk(n) { return (n === null || n === undefined) ? '—' : String(n).padStart(6, '0'); }
  function dos(n) { return String(n).padStart(2, '0'); }
  /* Fecha de HOY en República Dominicana (UTC−4, sin horario de verano) como YYYY-MM-DD */
  function hoyRD(menosDias) {
    var d = new Date(Date.now() - 4 * 3600 * 1000 - (menosDias || 0) * 86400000);
    return d.getUTCFullYear() + '-' + dos(d.getUTCMonth() + 1) + '-' + dos(d.getUTCDate());
  }
  function dmy(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : iso; }

  var MENSAJES = {
    NO_INSTALADO:       'Falta ejecutar seguridad/76-leer-cierres-pos.sql en Supabase.',
    ROL_NO_AUTORIZADO:  'Solo el superadministrador o un administrador puede ver los cierres.',
    SESION_INVALIDA:    'Su sesión caducó. Vuelva a entrar al panel.',
    SESION_CADUCADA:    'Su sesión caducó. Vuelva a entrar al panel.',
    CUENTA_DESACTIVADA: 'Su usuario está desactivado.',
    RANGO_INVALIDO:     'Rango de fechas no válido: «Hasta» debe ser igual o posterior a «Desde», y como máximo un año.'
  };

  var _cierres = [];
  var _abierto = null;
  var _pestana = 'ventas';
  var _sinHistorial = false;   // el SQL 127 aún no está: modo viejo (un día)
  var _personaCargada = false;

  async function rpc(nombre, cuerpo) {
    var res = await fetch(_SB_URL + '/rpc/' + nombre, {
      method: 'POST', headers: _SB_HEADERS, body: JSON.stringify(cuerpo)
    });
    var txt = await res.text();
    if (res.status === 404 || txt.indexOf('PGRST202') >= 0) { var e0 = new Error('NO_INSTALADO'); e0.noInstalado = true; throw e0; }
    if (!res.ok) {
      for (var k in MENSAJES) { if (txt.indexOf(k) >= 0) { throw new Error(MENSAJES[k]); } }
      throw new Error('No se pudieron leer los cierres (HTTP ' + res.status + ').');
    }
    var j = JSON.parse(txt);
    return Array.isArray(j) ? j[0] : j;
  }

  function vale() { return (typeof _valeAdmin === 'function') ? _valeAdmin() : ''; }

  /* 604 · historial (persona + rango); si no existe, la función vieja de un día */
  async function pedir() {
    if (!_sinHistorial) {
      try {
        return await rpc('admin_cierres_historial', {
          p_vale: vale(), p_desde: $('vcDesde').value || null, p_hasta: $('vcHasta').value || null,
          p_cajera: $('vcPersona').value || null
        });
      } catch (e) {
        if (!e.noInstalado) { throw e; }
        _sinHistorial = true;
      }
    }
    try {
      var r = await rpc('admin_cierres_pos', { p_vale: vale(), p_dia: ($('vpDia') && $('vpDia').value) || null });
      r = r || {};
      r.viejo = true;
      return r;
    } catch (e2) {
      if (e2.noInstalado) { throw new Error(MENSAJES.NO_INSTALADO); }
      throw e2;
    }
  }

  function filasCuadre(c) {
    function f(a, b, fuerte) { return '<div class="f' + (fuerte ? ' g' : '') + '"><span>' + a + '</span><b>' + b + '</b></div>'; }
    var dia = c.fecha || String(c.hasta || '').slice(0, 10);
    return (dia ? f('Día', esc(dia), true) : '') +
           f('Desde', esc(c.desde || '—')) + f('Hasta', esc(c.hasta)) +
           f('Tickets', tk(c.primer_ticket) + ' a ' + tk(c.ultimo_ticket)) +
           f('Ventas', esc(c.ventas)) +
           (Number(c.anuladas) ? f('Anuladas (no suman)', esc(c.anuladas)) : '') +
           '<hr>' +
           f('Efectivo', dinero(c.efectivo)) + f('Tarjeta', dinero(c.tarjeta)) +
           f('Transferencia', dinero(c.transferencia)) +
           f('TOTAL VENDIDO', dinero(c.total), true) + f('ITBIS incluido', dinero(c.itbis)) +
           '<hr>' +
           f('Fondo inicial', dinero(c.fondo)) + f('+ Ventas en efectivo', dinero(c.efectivo)) +
           f('= Efectivo que debe haber en caja', dinero(c.esperado), true);
  }

  function pintarPersonal(lista) {
    var sel = $('vcPersona');
    if (!sel || !Array.isArray(lista)) { return; }
    var actual = sel.value;
    var h = '<option value="">Todo el personal</option>';
    for (var i = 0; i < lista.length; i++) {
      var p = lista[i];
      h += '<option value="' + esc(p.id) + '">' + esc(p.nombre) + ' (' + esc(p.cierres) + ')</option>';
    }
    sel.innerHTML = h;
    sel.value = actual;          // conserva la elección (si sigue en la lista)
    if (sel.value !== actual) { sel.value = ''; }
    _personaCargada = true;
  }

  function pintarTitulo(r) {
    var t = $('vcTitulo'), lbl = $('vcNumLbl');
    var nombre = '';
    var sel = $('vcPersona');
    if (sel && sel.value) { nombre = (sel.options[sel.selectedIndex] || {}).text || ''; nombre = nombre.replace(/\s*\(\d+\)$/, ''); }
    var rango;
    if (r && r.viejo) { rango = 'del día ' + dmy(r.dia || ($('vpDia') && $('vpDia').value) || ''); }
    else {
      var d = $('vcDesde').value, h = $('vcHasta').value;
      rango = (d && h && d !== h) ? 'del ' + dmy(d) + ' al ' + dmy(h) : 'del ' + dmy(d || h || hoyRD());
    }
    if (t) {
      t.innerHTML = 'Cierres de turno ' + esc(rango) + (nombre ? ' · ' + esc(nombre) : '') +
                    ' <small>(pulse un cierre para ver el cuadre completo)</small>';
    }
    if (lbl) { lbl.textContent = 'Cierres'; }
  }

  function pintar() {
    var total = 0, esperado = 0, itbis = 0, cajeras = {};
    for (var i = 0; i < _cierres.length; i++) {
      var c = _cierres[i];
      total += Number(c.total) || 0; esperado += Number(c.esperado) || 0; itbis += Number(c.itbis) || 0;
      cajeras[c.cajera || '—'] = true;
    }
    var nombres = Object.keys(cajeras);
    $('vcNum').textContent = _cierres.length;
    $('vcCajeras').textContent = nombres.length ? nombres.join(', ') : '—';
    $('vcTotal').textContent = dinero(total);
    $('vcEsperado').textContent = dinero(esperado);
    $('vcItbis').textContent = dinero(itbis);

    var cuerpo = $('vcCuerpo');
    if (!_cierres.length) {
      cuerpo.innerHTML = '<tr><td colspan="9" class="vp-vacio">No hay cierres de turno con estos filtros.</td></tr>';
      return;
    }
    var h = '';
    for (var j = 0; j < _cierres.length; j++) {
      var x = _cierres[j];
      var fecha = x.fecha || String(x.hasta || '').slice(0, 10);
      h += '<tr class="vp-fila vc-fila" data-i="' + j + '" tabindex="0">' +
             '<td><b>Nº ' + esc(String(x.cierre).padStart(5, '0')) + '</b></td>' +
             '<td>' + esc(fecha) + '</td>' +
             '<td>' + esc(x.hora) + '</td>' +
             '<td>' + esc(x.cajera) + '</td>' +
             '<td>' + esc(x.caja) + '</td>' +
             '<td class="n">' + esc(x.ventas) + '</td>' +
             '<td class="n">' + dinero(x.total) + '</td>' +
             '<td class="n">' + dinero(x.fondo) + '</td>' +
             '<td class="n"><b class="vc-esperado">' + dinero(x.esperado) + '</b></td>' +
           '</tr>';
      if (_abierto === j) {
        h += '<tr class="vp-detalle"><td colspan="9"><div class="vc-cuadre">' +
               '<div class="vc-cuadre__tabla">' + filasCuadre(x) + '</div>' +
               '<button type="button" class="vc-imprimir" data-imprimir="' + j + '">' +
               '<i class="fas fa-print"></i> Imprimir cierre</button>' +
             '</div></td></tr>';
      }
    }
    cuerpo.innerHTML = h;
  }

  /* Reimprime el cierre en papel de 80 mm, en una ventana aparte, para no
   * alterar el panel ni su CSS. */
  function imprimir(c) {
    var v = window.open('', '_blank', 'width=420,height=700');
    if (!v) { window.alert('El navegador bloqueó la ventana de impresión. Permita las ventanas emergentes para este sitio.'); return; }
    /* POS-22 · medido en la Star TSP100: con margen 0 se corta el principio
     * y la Courier sale casi invisible. Arial negrita + margen 3 mm. */
    /* POS-24 · 70 mm centrados (todo el ancho se cortaba a los lados). */
    /* POS-27 · sin ancho fijo: ocupa el área imprimible que dé el driver
     * (con 72 mm fijos Chrome encogía la página entera). */
    var css = 'body{margin:0}' +
      '.r{width:auto;max-width:100%;box-sizing:border-box;margin:0;padding:0 0 4mm;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:12.5px;line-height:1.35;color:#000}' +
      'h1{font-size:15px;text-align:center;margin:0 0 2px}.c{text-align:center}' +
      '.f{display:flex;justify-content:space-between;gap:6px}.g{font-weight:700;font-size:13px}' +
      'hr{border:0;border-top:1px dashed #000;margin:4px 0}' +
      '.firma{margin-top:12mm;border-top:1px solid #000;text-align:center;padding-top:1mm}';
    v.document.open();
    v.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cierre ' +
      esc(String(c.cierre).padStart(5, '0')) + '</title><style>' + css + '</style></head><body><div class="r">' +
      '<h1>SUPERMERCADO CASA MOTA</h1>' +
      '<div class="c">CIERRE DE TURNO Nº ' + esc(String(c.cierre).padStart(5, '0')) + ' (COPIA)</div>' +
      '<div class="c">Cajera: ' + esc(c.cajera) + ' · Caja ' + esc(c.caja) + '</div>' +
      '<hr>' + filasCuadre(c) + '<hr>' +
      '<div class="f"><span>Efectivo contado:</span><b>RD$ ____________</b></div>' +
      '<div class="firma">Firma cajera</div><div class="firma">Firma supervisor</div>' +
      '</div></body></html>');
    v.document.close();
    v.focus();
    setTimeout(function () { v.print(); }, 250);
  }

  async function cargar() {
    if (!$('vcCuerpo')) { return; }
    var est = $('vcEstado');
    est.hidden = false; est.className = 'vp-estado'; est.textContent = 'Cargando…';
    _abierto = null;
    try {
      var r = await pedir();
      _cierres = (r && Array.isArray(r.cierres)) ? r.cierres : [];
      if (r && Array.isArray(r.personal)) { pintarPersonal(r.personal); }
      // Modo viejo (falta el SQL 127): los filtros nuevos no sirven todavía
      var filtros = document.querySelector('.vc-filtros');
      if (filtros) { filtros.classList.toggle('vc-filtros--viejo', !!(r && r.viejo)); }
      pintarTitulo(r);
      if (r && r.viejo) {
        est.hidden = false;
        est.className = 'vp-estado vp-estado--error';
        est.textContent = 'Falta ejecutar seguridad/127-cierre-del-dia-e-historial.sql en Supabase: por ahora solo se ven los cierres del día elegido arriba.';
      } else {
        est.hidden = true;
      }
      pintar();
    } catch (e) {
      _cierres = [];
      pintar();
      est.hidden = false;
      est.className = 'vp-estado vp-estado--error';
      est.textContent = e && e.message ? e.message : String(e);
    }
  }

  function rango(cual) {
    var hoy = hoyRD();
    if (cual === 'hoy') { $('vcDesde').value = hoy; $('vcHasta').value = hoy; }
    else if (cual === '7') { $('vcDesde').value = hoyRD(6); $('vcHasta').value = hoy; }
    else if (cual === 'mes') { $('vcDesde').value = hoy.slice(0, 8) + '01'; $('vcHasta').value = hoy; }
    cargar();
  }

  function elegir(pest) {
    _pestana = pest;
    var esVentas = pest === 'ventas';
    $('vpPanelVentas').hidden = !esVentas;
    $('vpPanelCierres').hidden = esVentas;
    $('vpTabVentas').classList.toggle('vp-tab--activa', esVentas);
    $('vpTabCierres').classList.toggle('vp-tab--activa', !esVentas);
    $('vpTabVentas').setAttribute('aria-selected', esVentas ? 'true' : 'false');
    $('vpTabCierres').setAttribute('aria-selected', esVentas ? 'false' : 'true');
    if (!esVentas) {
      // Primera vez: el rango empieza en el día elegido arriba (o hoy)
      if (!$('vcDesde').value && !$('vcHasta').value) {
        var d = ($('vpDia') && $('vpDia').value) || hoyRD();
        $('vcDesde').value = d; $('vcHasta').value = d;
      }
      cargar();
    }
  }

  function montar() {
    if (!$('vpPanelCierres')) { return; }
    $('vpTabVentas').addEventListener('click', function () { elegir('ventas'); });
    $('vpTabCierres').addEventListener('click', function () { elegir('cierres'); });
    /* «Actualizar» de arriba también recarga los cierres si la pestaña está
     * abierta. El selector «Día» de arriba solo manda en el modo viejo. */
    ['vpDia', 'vpHoy', 'vpRecargar'].forEach(function (id) {
      var el = $(id); if (!el) { return; }
      el.addEventListener(id === 'vpDia' ? 'change' : 'click', function () {
        if (_pestana !== 'cierres') { return; }
        if (id === 'vpRecargar' || _sinHistorial) { setTimeout(cargar, 0); }
      });
    });
    // 604 · filtros propios del historial
    var b = $('vcBuscar'); if (b) { b.addEventListener('click', cargar); }
    var p = $('vcPersona'); if (p) { p.addEventListener('change', cargar); }
    ['vcDesde', 'vcHasta'].forEach(function (id) {
      var el = $(id); if (el) { el.addEventListener('change', cargar); }
    });
    document.querySelectorAll('[data-vc-rango]').forEach(function (btn) {
      btn.addEventListener('click', function () { rango(btn.getAttribute('data-vc-rango')); });
    });

    $('vcCuerpo').addEventListener('click', function (ev) {
      var bi = ev.target.closest('[data-imprimir]');
      if (bi) { imprimir(_cierres[parseInt(bi.getAttribute('data-imprimir'), 10)]); return; }
      var tr = ev.target.closest('.vc-fila');
      if (!tr) { return; }
      var i = parseInt(tr.getAttribute('data-i'), 10);
      _abierto = (_abierto === i) ? null : i;
      pintar();
    });
    $('vcCuerpo').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target.classList.contains('vc-fila')) { ev.target.click(); }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', montar);
  } else {
    montar();
  }

  window.CasaMotaCierresPOS = { _cargar: cargar, _elegir: elegir, _imprimir: imprimir, _rango: rango };
})();
