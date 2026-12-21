/* ════════════════════════════════════════════════════════════════════════════
 * 479 · LA SESIÓN DEL PANEL (Y DE LA CAJA) SE RENUEVA MIENTRAS SE USA
 * Creado 2026-09-26 · depende de seguridad/79-renovar-sesion-panel.sql
 *
 * Pedido del dueño: que no salga «Tu sesión caducó. Vuelve a entrar al panel».
 * El vale dura 12 horas desde que se entra. Con este fichero, mientras haya
 * ACTIVIDAD (ratón, teclado, pistola de la caja), se renueva a 12 horas más.
 * Solo caduca tras 12 horas SEGUIDAS sin tocar nada.
 *
 * 🔴 SIN ACTIVIDAD NO SE RENUEVA: si fuera por reloj, un panel abandonado
 *    seguiría abierto para siempre, que es justo lo que no se quiere.
 * 🔴 Como mucho una renovación cada 10 minutos (no se llama a la base en
 *    cada tecla).
 * 🔴 Si falla (sin red, sesión ya caducada), no avisa ni molesta: el aviso
 *    normal del panel sale solo si de verdad hace falta volver a entrar.
 *
 * DEPENDE DE: js/api.js (_SB_URL, _SB_HEADERS, _valeAdmin). Fichero aparte:
 * no toca admin.v33.js ni pos.js.
 * ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var CADA_MS      = 10 * 60 * 1000;   // mínimo entre dos renovaciones
  var REVISAR_MS   = 60 * 1000;        // cada minuto se mira si toca renovar
  var _ultimaRenov = 0;                // cuándo se renovó por última vez
  var _ultimaAct   = Date.now();       // última actividad (abrir la página cuenta)
  var _enCurso     = false;
  var _desactivado = false;            // falta el SQL 79: no se insiste
  var _cerrando    = false;            // v2 · ya se está sacando al usuario
  var VENCIDA_RE   = /SESION_(INVALIDA|CADUCADA)|CUENTA_DESACTIVADA/;

  function vale() {
    try { return (typeof _valeAdmin === 'function') ? _valeAdmin() : ''; } catch (e) { return ''; }
  }

  async function renovar() {
    if (_enCurso || _desactivado) { return; }
    var v = vale();
    if (!v || typeof _SB_URL === 'undefined') { return; }
    _enCurso = true;
    try {
      var res = await fetch(_SB_URL + '/rpc/admin_renovar_sesion', {
        method: 'POST', headers: _SB_HEADERS, body: JSON.stringify({ p_vale: v })
      });
      var txt = await res.text();
      if (res.status === 404 || txt.indexOf('PGRST202') >= 0) {
        _desactivado = true;
        console.warn('[sesión] Falta ejecutar seguridad/79-renovar-sesion-panel.sql: la sesión no se renueva.');
        return;
      }
      var j = null;
      try { j = JSON.parse(txt); j = Array.isArray(j) ? j[0] : j; } catch (e) { j = null; }
      if (j && j.ok) { _ultimaRenov = Date.now(); }
      else if (j && j.error) {
        console.warn('[sesión] no se renovó:', j.error);
        _ultimaRenov = Date.now();
        if (VENCIDA_RE.test(String(j.error))) { sesionVencida(); }   // v2
      }
    } catch (e) {
      /* sin red: se reintenta en la próxima revisión */
    } finally {
      _enCurso = false;
    }
  }

  function revisar() {
    /* Solo si hubo actividad DESPUÉS de la última renovación y ya pasaron 10 min */
    if (_ultimaAct > _ultimaRenov && Date.now() - _ultimaRenov >= CADA_MS) { renovar(); }
  }

  function actividad() {
    _ultimaAct = Date.now();
    if (Date.now() - _ultimaRenov >= CADA_MS) { revisar(); }
  }

  ['click', 'keydown', 'mousemove', 'wheel', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, actividad, { passive: true, capture: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { actividad(); }
  });
  setInterval(revisar, REVISAR_MS);

  /* Al abrir la página, se renueva en cuanto haya vale (el login lo crea) */
  setTimeout(revisar, 3000);

  /* ══════════════════════════════════════════════════════════════════════
   * v2 (21-dic) · SI LA SESIÓN CADUCA, SE SALE SOLO (pedido del dueño)
   *
   * Se vigilan TODAS las llamadas a la base que llevan el vale de empleado
   * (las del panel, las de la caja, las de los sondeos automáticos). En
   * cuanto la base contesta SESION_CADUCADA / SESION_INVALIDA /
   * CUENTA_DESACTIVADA, se cierra la sesión:
   *   · Panel → se borra la sesión y va a login.html?motivo=caducada.
   *   · Caja  → avisa con el evento «cm:sesion-vencida»; pos.js guarda la
   *             factura abierta (se recupera al volver a entrar la misma
   *             cajera) y vuelve a su pantalla de entrada.
   * Así, en los registros de Supabase queda UN error, no cientos.
   * La base sigue siendo la que decide: esto solo reacciona a su respuesta.
   * ══════════════════════════════════════════════════════════════════════ */
  function sesionVencida() {
    if (_cerrando) { return; }
    _cerrando = true;
    window._cmSalidaForzada = true;   // los avisos «¿salir del sitio?» no deben frenar la salida
    console.warn('[sesión] la sesión caducó: se cierra.');
    var ev;
    try { ev = new CustomEvent('cm:sesion-vencida', { cancelable: true }); } catch (e) { ev = null; }
    /* La caja lo gestiona ella misma (pos.js llama a preventDefault). */
    if (ev && !window.dispatchEvent(ev)) { return; }
    try { if (typeof _borrarValeAdmin === 'function') { _borrarValeAdmin(); } } catch (e) { /* nada */ }
    try { if (typeof clearSession === 'function') { clearSession(); } else { sessionStorage.removeItem('cm_session'); } } catch (e) { /* nada */ }
    window.location.href = 'login.html?motivo=caducada';
  }

  if (typeof window.fetch === 'function' && !window.fetch._cmVigilado) {
    var _fetchOrig = window.fetch.bind(window);
    var vigilado = function (input, init) {
      var p = _fetchOrig(input, init);
      try {
        var url  = typeof input === 'string' ? input : ((input && input.url) || '');
        var body = (init && typeof init.body === 'string') ? init.body : '';
        var v    = vale();
        if (!_cerrando && v && url.indexOf('/rpc/') >= 0 && url.indexOf('admin_cerrar_sesion') < 0 &&
            body.indexOf(v) >= 0) {
          p.then(function (res) {
            if (res.ok || _cerrando) { return; }
            res.clone().text().then(function (t) {
              if (VENCIDA_RE.test(t)) { sesionVencida(); }
            }).catch(function () {});
          }, function () { /* sin red: no es caducidad */ });
        }
      } catch (e) { /* nunca romper la llamada original */ }
      return p;
    };
    vigilado._cmVigilado = true;
    window.fetch = vigilado;
  }

  window.CasaMotaSesionViva = { renovar: renovar, vencida: sesionVencida, _estado: function () {
    return { ultimaRenov: _ultimaRenov, ultimaAct: _ultimaAct, desactivado: _desactivado };
  } };
})();
