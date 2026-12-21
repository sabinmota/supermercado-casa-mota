/* ════════════════════════════════════════════════════════════════════════════
 * POS · PUNTO DE VENTA AUXILIAR · Casa Mota
 * Creado: 2026-09-20 · build POS-1 · POS-2 y POS-3 el 2026-09-23
 *
 * 🔴 FICHERO NUEVO. No modifica ni `app.js` ni `admin.v33.js`. Si este módulo
 *    se borrara, el resto del proyecto seguiría igual. Es deliberado: el POS
 *    va a manejar NCF fiscales y no puede arriesgar la tienda ni el panel.
 *
 * 🔴 VA EN UN .js EXTERNO Y NO EN UN <script> DE pos.html A PROPÓSITO.
 *    Este código construye HTML en cadenas de texto; dentro de un script
 *    embebido, una secuencia de cierre de etiqueta rompe el parseo y el resto
 *    de la página se pinta como texto visible SIN dar un solo error de
 *    consola. Ya ocurrió en este proyecto.
 *
 * 🔴 SOLO CARACTERES NORMALES. En POS-3 se coló un carácter de uso privado
 *    (el logo de Apple escrito como texto): en Windows sale como un cuadrado
 *    y las herramientas de edición no podían localizar la línea. Hubo que
 *    reescribir el fichero entero para sacarlo.
 *
 * DEPENDE DE (cargados antes en pos.html):
 *   · js/api.js          → const DB, _SB_URL, _SB_HEADERS, _valeAdmin
 *   · js/auth.v33.js     → login(correo, clave) vía RPC verify_staff_password
 *   · js/pos-anuncios.js → window.CASAMOTA_ANUNCIOS_POS (opcional)
 * ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── Estado ─────────────────────────────────────────────────────────────── */
  var _cajera     = null;   // ficha de staff de la sesión
  var _productos  = [];     // catálogo en memoria
  var _porBarcode = {};     // índice barcode → producto
  var _porId      = {};     // POS-62 · índice id → producto (ahorro de líneas recuperadas)
  var _lineas     = [];     // líneas de la venta en curso
  var _caja       = '01';
  var _formaPago  = 'efectivo';   // B4 · efectivo | tarjeta | transferencia
  var _idCobro    = null;         // B4 · id único del cobro en curso (evita duplicados)
  var _guardando  = false;        // B4 · hay un guardado en marcha
  var _ultimoPeso = null;   // { peso, nombre } de la última etiqueta de báscula
  var _ultimoTicket = null; // POS-17 · datos del último ticket (para «Reimprimir»)
  var _ultimaLinea  = null; // POS-38 · línea del ÚLTIMO artículo escaneado (para F5)
  var _cobroPendiente = null; // POS-40 · { id, firma } de un cobro enviado sin respuesta

  /* POS-2 · LÍMITE DE ITBIS (pedido del dueño, 2026-09-23)
   *   estado 'libre'    → factura con normalidad
   *   estado 'ultima'   → se alcanzó el límite CON una factura abierta: se
   *                       puede COBRAR esa factura, pero no añadirle nada
   *   estado 'cerrada'  → la caja no registra ni cobra ventas nuevas
   *   (POS-13: el estado 'sin_dato' se ELIMINÓ; `fallo` solo marca que la
   *    última consulta no se pudo hacer, sin bloquear) */
  var _limite = { valor: null, acumulado: 0, estado: 'libre', fallo: null };

  /* ════════════════════════════════════════════════════════════════════════
   * DESCIFRADO DEL CÓDIGO DE BÁSCULA
   *
   * 🔴 FÓRMULA VERIFICADA CONTRA TRES ETIQUETAS REALES (2026-09-21).
   *    NO está deducida: se comprobó que el peso extraído × el precio por
   *    libra del catálogo da EXACTAMENTE el total impreso por la báscula.
   *
   *      0 001006 00025 4   → 0,25 lb × 220,00 =  55,00  ✅ etiqueta:  55,00
   *      0 001081 00166 5   → 1,66 lb × 335,00 = 556,10  ✅ etiqueta: 556,10
   *      0 008110 00152 8   → 1,52 lb × 260,00 = 395,20  ✅ etiqueta: 395,20
   *
   *    La tercera etiqueta fue la decisiva: con solo la primera (0,25) no se
   *    podía distinguir entre centésimas y milésimas de libra. El 1,66
   *    descarta las milésimas. UNA sola muestra no habría demostrado nada.
   *
   * ESTRUCTURA (13 dígitos):
   *      0        001006        00025      4
   *      prefijo  barcode(6)    peso×100   control EAN-13 (se DESCARTA)
   *
   * 🔴 EL ÚLTIMO DÍGITO NO ES DATO. Si se incluyera en el peso, 00025+4
   *    daría 2,54 lb en vez de 0,25 → el queso se cobraría diez veces de más.
   * ════════════════════════════════════════════════════════════════════════ */
  var LARGO_BASCULA   = 13;
  var PREFIJO_BASCULA = '0';
  var PESO_MAXIMO_LB  = 200;   // nada que se venda al peso llega a 200 lb

  /* Dígito de control EAN-13 de las 12 primeras cifras. */
  function controlEan13(d12) {
    var suma = 0;
    for (var i = 0; i < 12; i++) { suma += Number(d12.charAt(i)) * (i % 2 ? 3 : 1); }
    return (10 - (suma % 10)) % 10;
  }

  function descifrarBascula(codigo) {
    var s = String(codigo || '').replace(/\D/g, '');

    /* 🔴 POS-4 (2026-09-23) · LA PISTOLA MANDA 12 CIFRAS, NO 13.
     *    Etiqueta del bacalao: impresa `0 001040 00079 1` (13). La pistola
     *    envió `001040000791` (12): un EAN-13 que empieza por 0 lo lee como
     *    UPC-A y QUITA ESE 0. El POS solo aceptaba 13 cifras, así que la
     *    etiqueta no se reconocía como pesada y se buscaba entera en el
     *    catálogo → «no está en el catálogo». Visto por el dueño en caja.
     *    Las TRES etiquetas probadas antes eran de 13 porque se TECLEARON
     *    copiándolas del papel, no se escanearon: la prueba no reproducía
     *    lo que hace la pistola.
     *    Arreglo: con 12 cifras se repone el 0 delante y sigue igual. */
    if (s.length === LARGO_BASCULA - 1) { s = PREFIJO_BASCULA + s; }
    if (s.length !== LARGO_BASCULA) { return null; }

    /* 🔴 Y SE EXIGE EL DÍGITO DE CONTROL. Aceptar 12 cifras amplía qué
     *    códigos pueden confundirse con una pesada (cualquier UPC-A de
     *    fábrica que empiece por 0). La báscula imprime un control EAN-13
     *    válido (verificado en las cinco etiquetas reales: 0001006000254,
     *    0001081001665, 0008110001528, 0001040000791, 0001036001122);
     *    un código ajeno que casualmente encaje tiene 9 de 10 papeletas de
     *    fallar aquí. Además `procesar()` mira el catálogo ANTES. */
    if (controlEan13(s) !== Number(s.charAt(12))) { return null; }

    /* 🔴 EL PREFIJO SE COMPRUEBA, Y ES LA CORRECCIÓN MÁS IMPORTANTE.
     *
     *    PRIMERA VERSIÓN: descifraba CUALQUIER código de 13 cifras como si
     *    fuera una pesada, sin mirar el primer dígito. El dueño escaneó unos
     *    vasos desechables con código `7460234530057` y el POS lo troceó así:
     *
     *        7 · 460234 · 53005 · 7   →  «producto 460234», 530,05 lb
     *
     *    De ahí el mensaje absurdo que vio. Y el «no encontrado» fue el caso
     *    CON SUERTE: si `460234` hubiera existido en el catálogo, habría
     *    cobrado ese otro producto con 530 libras de peso, **sin dar ningún
     *    error y con la factura cuadrada**.
     *
     *    Las tres etiquetas reales de la báscula empiezan TODAS por 0:
     *        0001006000254 · 0001081001665 · 0008110001528
     *    Ese 0 es el marcador de producto pesado. Un EAN-13 de fábrica
     *    empieza por el prefijo de país (7 en R. Dominicana, 8 en España…),
     *    nunca por 0 salvo los UPC-A estadounidenses — y a esos los protege
     *    el orden de `procesar()`, que mira el catálogo ANTES de llegar aquí.
     *
     *    ⚠️ Yo diagnostiqué al dueño que la causa era «los EAN que empiezan
     *    por 0». Era FALSO: el suyo empieza por 7. La causa real era no
     *    comprobar el prefijo en absoluto. Se corrigió al IMPRIMIR el troceo
     *    del código real, no razonando sobre él. */
    if (s.charAt(0) !== PREFIJO_BASCULA) { return null; }

    var barcode = s.substring(1, 7);           // 6 cifras del producto
    var crudo   = s.substring(7, 12);          // 5 cifras de peso
    // El dígito 13 (s[12]) es el control EAN-13 y NO se usa.

    var peso = parseInt(crudo, 10) / 100;      // centésimas de libra
    if (!isFinite(peso) || peso <= 0) { return null; }

    /* Tope de cordura: un peso disparatado significa que el código NO era
     * una pesada aunque empiece por 0. Más vale «no reconocido» que cobrar
     * 500 libras de queso. */
    if (peso > PESO_MAXIMO_LB) { return null; }

    return { barcode: barcode, peso: peso };
  }

  /* ── Utilidades ─────────────────────────────────────────────────────────── */
  function dosDig(n) { return String(n).padStart(2, '0'); }

  function dinero(n) {
    return (Math.round(Number(n) * 100) / 100)
      .toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function $(id) { return document.getElementById(id); }

  /* ════════════════════════════════════════════════════════════════════════
   * ITBIS · EXTRACCIÓN, no suma
   *
   * ⚠️ LOS PRECIOS DEL CATÁLOGO YA INCLUYEN EL IMPUESTO (confirmado por el
   *    dueño). Así que el ITBIS se SACA de dentro del precio:
   *
   *      base  = precio / (1 + tasa/100)
   *      itbis = precio - base
   *
   *    Verificado contra el recibo del programa viejo:
   *      50,00 / 1,18 = 42,37  ·  itbis 7,63  ·  suma 50,00  ✅
   *
   * 🔴 SI SE SUMARA en vez de extraer, el cliente pagaría el impuesto DOS
   *    VECES y el total no cuadraría con el precio de la estantería.
   * ════════════════════════════════════════════════════════════════════════ */
  function desglosar(importe, tasa) {
    var t    = Number(tasa);
    var base = importe / (1 + t / 100);
    return {
      base:  Math.round(base * 100) / 100,
      itbis: Math.round((importe - base) * 100) / 100
    };
  }

  /* ── Aviso en pantalla ──────────────────────────────────────────────────── */
  var _tAviso = null;
  function avisar(texto, tipo) {
    var el = $('pos-aviso');
    if (!el) { return; }
    el.textContent = texto;
    el.className = 'pos-aviso pos-aviso--' + (tipo || 'info');
    el.hidden = false;
    if (_tAviso) { clearTimeout(_tAviso); }
    // Los errores se quedan más tiempo: son los que hay que leer.
    _tAviso = setTimeout(function () { el.hidden = true; },
                         tipo === 'error' ? 6000 : 3000);
  }

  function pitar(malo) {
    /* Sonido generado, sin fichero externo: un .mp3 obligaría a subir un
     * binario y a que el navegador lo cachee. Y sobre todo, la cajera NO
     * mira la pantalla mientras escanea: el oído es el canal real. */
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var osc = ctx.createOscillator();
      var g   = ctx.createGain();
      osc.connect(g); g.connect(ctx.destination);
      osc.frequency.value = malo ? 220 : 880;   // grave = error, agudo = OK
      g.gain.value = 0.15;
      /* POS-20 · 🔴 EL FINAL DEL PITIDO SE PROGRAMA EN EL RELOJ DE AUDIO, NO CON
       * setTimeout. Con setTimeout, al abrirse la ventana de imprimir (que
       * CONGELA el JavaScript de la página) el apagado no llegaba nunca y el
       * pitido se quedaba sonando: el «zumbido que no termina» del dueño. */
      var dur = (malo ? 260 : 90) / 1000;
      osc.onended = function () { try { ctx.close(); } catch (e2) { /* nada */ } };
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch (e) { /* sin audio: el aviso visual sigue estando */ }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * LOGIN DE CAJERA
   * Reutiliza `login()` de js/auth.v33.js → RPC `verify_staff_password`.
   * 🔴 NO se compara ninguna contraseña en el navegador. Desde el build 395
   *    la clave no sale de la base: antes el navegador se descargaba la
   *    columna `password` de TODO el personal y cualquiera podía leerla.
   * ════════════════════════════════════════════════════════════════════════ */
  function montarLogin() {
    var form = $('pos-login-form');
    if (!form) { return; }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      entrar();
    });
  }

  async function entrar() {
    var correo = ($('pos-correo').value || '').trim();
    var clave  = ($('pos-clave').value  || '').trim();
    var err    = $('pos-login-error');
    var btn    = $('pos-entrar');

    if (!correo || !clave) {
      err.textContent = 'Escriba su usuario y su contraseña.';
      err.hidden = false;
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Comprobando…';
    err.hidden = true;

    /* 🔴 EL MENSAJE DICE QUÉ FALLÓ, NO «no se pudo entrar».
     *    Primera versión: cualquier problema mostraba «Usuario o contraseña
     *    incorrectos», así que una función SQL ausente, un fallo de red y una
     *    clave mal escrita se veían IGUAL. El dueño no pudo entrar y no había
     *    forma de saber por qué.
     *    Regla del build 421c: cuando un fallo no da información, el trabajo
     *    no es adivinar la causa sino conseguir información. */
    try {
      if (typeof login !== 'function') {
        err.innerHTML = '<b>Falta js/auth.v33.js.</b> La función de acceso no ' +
                        'está cargada. Es un fallo de la página, no de su clave.';
        err.hidden = false;
        return;
      }
      if (typeof DB === 'undefined') {
        err.innerHTML = '<b>Falta js/api.js.</b> No hay conexión con la base. ' +
                        'Es un fallo de la página, no de su clave.';
        err.hidden = false;
        return;
      }

      var r = await login(correo, clave);

      if (!r) {
        err.innerHTML = '<b>La verificación no devolvió respuesta.</b> ' +
                        'Puede ser un problema de red.';
        err.hidden = false;
        return;
      }
      if (!r.ok) {
        err.textContent = r.msg || 'Usuario o contraseña incorrectos.';
        err.hidden = false;
        console.warn('[POS] acceso denegado:', r.msg);
        return;
      }
      if (!r.user || !r.user.id) {
        err.innerHTML = '<b>Entró, pero la ficha llegó incompleta.</b> ' +
                        'Avise al administrador.';
        err.hidden = false;
        return;
      }

      /* 471 · permiso «Punto de Venta» del rol (js/auth.v33.js · canUsePOS).
       * Hoy lo tienen los 3 roles; si algún día se le quita a uno, aquí se
       * le cierra la puerta de la caja. */
      if (typeof getRole === 'function' && !getRole(String(r.user.role || '').toLowerCase()).canUsePOS) {
        err.textContent = 'Su rol no tiene permiso para usar el Punto de Venta.';
        err.hidden = false;
        return;
      }

      _cajera = r.user;
      await arrancarCaja();

    } catch (e) {
      /* El motivo real va a la consola; en pantalla, algo entendible pero
       * que NO culpe a la contraseña si el problema es otro. */
      console.error('[POS] error al entrar:', e);
      err.innerHTML = '<b>No se pudo completar el acceso.</b><br>' +
                      '<span style="font-size:.82rem">' + esc(e && e.message ? e.message : e) +
                      '</span>';
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }
  }

  /* ── Arranque de la caja ────────────────────────────────────────────────── */
  async function arrancarCaja() {
    $('pos-login').hidden = true;
    $('pos-caja').hidden  = false;

    var nombre = [_cajera.firstName, _cajera.lastName].filter(Boolean).join(' ');
    $('pos-cajera').textContent = nombre || _cajera.email || '—';
    // POS-62 · iniciales de la cajera en el círculo de la barra
    var ini = $('pos-cajera-ini');
    if (ini) {
      ini.textContent = ((_cajera.firstName || '').charAt(0) + (_cajera.lastName || '').charAt(0)).toUpperCase() ||
                        String(_cajera.email || '?').charAt(0).toUpperCase();
    }
    // POS-62 · número de esta caja (1-4) y último NCF emitido en esta computadora
    leerCaja();
    pintarUltimoNcf();

    /* POS-40 · ANTES de pintar (que guarda) y de cargarLimite (que cuenta la
     * factura abierta para el límite de ITBIS). */
    var recuperadas = recuperarFactura();

    $('pos-cargando').hidden = false;
    try {
      /* full:true → hacen falta `barcode`, `itbis_tasa` y `es_pesado`, que no
       * están en el select ligero de la tienda. */
      // 518 · costos:false → la caja no necesita el costo (seguridad/97).
      _productos = await DB.getProducts({ full: true, costos: false });
      indexar();
      montarPromo();
      $('pos-cargando').hidden = true;
      $('pos-total-articulos').textContent = _productos.length;
      avisar(recuperadas
        ? 'Se recuperó la factura en curso (' + recuperadas + (recuperadas === 1 ? ' línea' : ' líneas') + ')'
        : 'Catálogo cargado: ' + _productos.length + ' productos', 'ok');
      $('pos-entrada').focus();
      if (!cajaElegida()) { abrirCaja(true); }   // POS-62 · la primera vez: ¿qué caja es?
    } catch (e) {
      $('pos-cargando').textContent =
        'No se pudo cargar el catálogo. Revise la conexión y recargue.';
      avisar('Error al cargar el catálogo', 'error');
    }
    pintar();
    relojArranca();
    await cargarLimite();
  }

  function indexar() {
    _porBarcode = {};
    _porId = {};   // POS-62 · para el ahorro de las líneas recuperadas
    for (var z = 0; z < _productos.length; z++) { _porId[_productos[z].id] = _productos[z]; }
    for (var i = 0; i < _productos.length; i++) {
      var p = _productos[i];
      if (p.deleted === true) { continue; }
      var b = String(p.barcode || '').trim();
      if (b) { _porBarcode[b] = p; }
    }
    /* 494 · Código ALTERNATIVO (seguridad/86): apunta al MISMO producto, así
     * que escanearlo suma en la misma línea (anadir agrupa por p.id). Va en
     * una segunda pasada para que un código principal nunca quede tapado
     * por el alternativo de otro producto. */
    for (var j = 0; j < _productos.length; j++) {
      var q = _productos[j];
      if (q.deleted === true) { continue; }
      var a = String(q.barcode_alt || '').trim().toUpperCase();   // 513 · alfanumérico
      if (a && !_porBarcode[a]) { _porBarcode[a] = q; }
    }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * ENTRADA DE CÓDIGOS
   * La pistola Motorola es TECLADO-EMULADO: escribe el código en el campo
   * con el foco y manda Enter. No hace falta driver ni permiso.
   * ════════════════════════════════════════════════════════════════════════ */
  function montarEntrada() {
    var inp = $('pos-entrada');
    if (!inp) { return; }

    inp.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') { return; }
      ev.preventDefault();
      var v = (inp.value || '').trim();
      inp.value = '';
      if (v) { procesar(v); }
    });

    /* El foco vuelve siempre al campo: si la cajera toca un botón y luego
     * escanea, el código se perdería en la nada. */
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'BUTTON' ||
                t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) { return; }
      if (noEncAbierta()) { return; }   // POS-56 · la ventana de «no añadido» manda
      if (hayVentanaAbierta()) { return; }   // POS-62 · con una ventana abierta (buscar, caja…) no se roba el foco
      if (!$('pos-caja').hidden && !$('pos-modal-pago').hidden === false) {
        inp.focus();
      }
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * 🔴🔴 EL ORDEN DE ESTAS COMPROBACIONES ES UN FALLO YA COMETIDO.
   *
   * PRIMERA VERSIÓN: probaba la báscula ANTES que el código normal, «porque
   * un código de 13 cifras que empieza por 0 podría confundirse con un EAN».
   * Estaba exactamente al revés, y el dueño lo encontró en un minuto:
   *
   *   Escaneó un paquete de vasos desechables. Su código EAN-13 real empieza
   *   por 0 y tiene 13 cifras — como CUALQUIER producto de origen
   *   estadounidense (los UPC-A de 12 dígitos se representan con un 0
   *   delante). Mi función lo troceó como si fuera una pesada, sacó un
   *   «producto 460234» inventado de la mitad del código y dijo que NO
   *   ESTABA EN EL CATÁLOGO.
   *
   *   El producto SÍ estaba. El error era mío, y el mensaje culpaba al
   *   catálogo — mandando al dueño a registrar un artículo ya registrado.
   *
   * ARREGLO, y el criterio es el correcto: **el catálogo manda.** Si el
   * código escaneado existe tal cual en `barcode`, ES ese producto y no hay
   * nada que interpretar. Solo cuando NO existe tiene sentido preguntarse si
   * será una etiqueta de báscula.
   *
   * Esto vale para cualquier EAN que empiece por 0 — que son miles.
   * ════════════════════════════════════════════════════════════════════════ */
  /* POS-44 · La búsqueda del código va en una función APARTE para que la
   * caja (procesar) y el verificador de precio (F3) reconozcan EXACTAMENTE
   * los mismos códigos. Si cada uno tuviera su copia, con el tiempo uno
   * reconocería una etiqueta de báscula y el otro no. No añade nada.
   * Devuelve { s, p, cantidad, esPeso } o, si no lo encuentra, { s, p:null, bas }. */
  function identificar(codigo) {
    var s = String(codigo).replace(/\s/g, '');

    /* 513 · El código alternativo puede llevar letras: tecleado en
     *       minúsculas también se reconoce. */
    if (!_porBarcode[s] && _porBarcode[s.toUpperCase()]) {
      return { s: s, p: _porBarcode[s.toUpperCase()], cantidad: 1, esPeso: false };
    }

    /* 1 · ¿El código existe TAL CUAL en el catálogo? Entonces es ese producto.
     *     Va primero a propósito: un dato real gana a cualquier heurística. */
    var p = _porBarcode[s];
    if (p) { return { s: s, p: p, cantidad: 1, esPeso: false }; }

    /* 1b · Mismo código sin ceros a la izquierda. Las bases de datos suelen
     *      guardar «7501234567890» mientras el lector manda
     *      «07501234567890», o al revés. */
    var sinCeros = s.replace(/^0+/, '');
    if (sinCeros && sinCeros !== s && _porBarcode[sinCeros]) {
      return { s: s, p: _porBarcode[sinCeros], cantidad: 1, esPeso: false };
    }

    /* 1c · POS-59 · Mismo código CON o SIN el dígito de control (28-nov).
     *   Caso real del dueño: «Semillas Mixtas Semillas De Luz» está guardado
     *   como 8907654765472 (13 cifras) y la pistola mandó 890765476547 (12:
     *   sin el último dígito, que es el de control). El buscador del panel lo
     *   encontraba porque busca «contiene»; la caja exige el código exacto.
     *   🔴 El dígito de control se CALCULA, no se adivina: solo casa si cuadra,
     *      así que no puede confundir dos productos distintos. Y va ANTES de
     *      la báscula: el catálogo manda (ver arriba). */
    if (/^\d{12}$/.test(s)) {
      // UPC-A de 12 que el catálogo guardó como EAN-13 (con un 0 delante)
      if (_porBarcode['0' + s]) { return { s: s, p: _porBarcode['0' + s], cantidad: 1, esPeso: false }; }
      // EAN-13 que llegó sin su dígito de control
      var conControl = s + controlEan13(s);
      if (_porBarcode[conControl]) { return { s: s, p: _porBarcode[conControl], cantidad: 1, esPeso: false }; }
    }
    if (/^\d{13}$/.test(s) && controlEan13(s.slice(0, 12)) === Number(s.charAt(12))) {
      // El catálogo lo guardó SIN el dígito de control y la pistola lo manda completo
      var sinControl = s.slice(0, 12);
      if (_porBarcode[sinControl]) { return { s: s, p: _porBarcode[sinControl], cantidad: 1, esPeso: false }; }
    }

    /* 2 · No está en el catálogo → ¿será una etiqueta de báscula? */
    var bas = descifrarBascula(s);
    if (bas) {
      var pPesado = _porBarcode[bas.barcode];
      if (pPesado) { return { s: s, p: pPesado, cantidad: bas.peso, esPeso: true }; }
      return { s: s, p: null, bas: bas };
    }

    /* 3 · Ni código conocido ni báscula */
    return { s: s, p: null, bas: null };
  }

  function procesar(codigo) {
    var r = identificar(codigo);
    if (r.p) { anadir(r.p, r.cantidad, r.esPeso); return; }

    /* POS-56 · Ya no es la cinta roja de abajo: una VENTANA que bloquea la
     * caja hasta pulsar OK (pedido del dueño: la cinta podía pasar
     * desapercibida y la cajera empacaba el artículo sin cobrarlo). */
    if (r.bas) {
      /* Ni como código entero ni como báscula. El mensaje dice LAS DOS cosas
       * que se intentaron, para no mandar a registrar algo que ya existe. */
      noAnadido('Artículo NO encontrado', 'Código ' + r.s,
                'No está en el catálogo. Se probó también como etiqueta de báscula ' +
                '(producto ' + r.bas.barcode + ') y tampoco. Búsquelo con el botón ' +
                '«Buscar por nombre» o aparte el artículo para revisarlo.');
      return;
    }

    /* Ni código conocido ni báscula */
    noAnadido('Artículo NO encontrado', 'Código ' + r.s,
              'No está en el catálogo. Búsquelo con el botón «Buscar por nombre» ' +
              'o aparte el artículo para revisarlo.');
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-56 · VENTANA «ARTÍCULO NO AÑADIDO» · BLOQUEA LA CAJA HASTA PULSAR OK
   *   Se usa cuando un artículo escaneado NO entra en la factura: código que
   *   no está en el catálogo, producto sin ITBIS o sin precio. En los tres
   *   casos el peligro es el mismo: que la cajera lo empaque sin cobrarlo.
   * 🔴 Mientras está abierta se tragan TODAS las teclas (capturadas en el
   *    documento antes que nadie): la pistola no puede añadir nada.
   * 🔴 La pistola manda Enter al final de cada lectura. Ese Enter NO cierra
   *    la ventana: si llegó precedido de cifras es otra lectura, se pita, se
   *    descarta y se avisa en la ventana para escanearla después.
   *    Solo cierra un Enter pulsado a mano (sin cifras justo antes) o el
   *    botón OK. Esc NO cierra: el dueño quiere que se pulse OK.
   * ════════════════════════════════════════════════════════════════════════ */
  var _noenc = { abierta: false, desde: 0, buf: '', ultTecla: 0, ignoradas: [] };

  function noEncAbierta() {
    var m = $('pos-modal-noenc');
    return !!(m && !m.hidden);
  }

  function noAnadido(titulo, codigo, texto) {
    pitar(true);
    var m = $('pos-modal-noenc');
    if (!m) { avisar(codigo + ' · ' + texto, 'error'); return; }   // respaldo: nunca en silencio
    var av = $('pos-aviso'); if (av) { av.hidden = true; }
    $('pos-noenc-tit').textContent = titulo;
    $('pos-noenc-cod').textContent = codigo;
    $('pos-noenc-txt').textContent = texto;
    var otro = $('pos-noenc-otro'); otro.hidden = true; otro.textContent = '';
    _noenc = { abierta: true, desde: Date.now(), buf: '', ultTecla: 0, ignoradas: [] };
    m.hidden = false;
    if (document.activeElement && document.activeElement.blur) { document.activeElement.blur(); }
    var caja = m.querySelector('.pos-noenc__caja'); if (caja) { caja.focus(); }
    /* Un segundo pitido, por si la cajera no estaba mirando. */
    setTimeout(function () { if (noEncAbierta()) { pitar(true); } }, 450);
  }

  function cerrarNoEncontrado() {
    var m = $('pos-modal-noenc');
    if (!m || m.hidden) { return; }
    m.hidden = true;
    _noenc.abierta = false;
    var e = $('pos-entrada'); if (e && !hayVentanaAbierta()) { e.focus(); }
  }

  function montarNoEncontrado() {
    on('pos-noenc-ok', 'click', function () {
      /* Un instante de gracia: que el clic no sea el mismo gesto que abrió. */
      if (Date.now() - _noenc.desde < 400) { return; }
      cerrarNoEncontrado();
    });

    document.addEventListener('keydown', function (ev) {
      if (!noEncAbierta()) { return; }
      ev.preventDefault();
      ev.stopImmediatePropagation();       // ni la pistola ni los atajos pasan
      var ahora = Date.now();
      if (ev.key === 'Enter') {
        if (_noenc.buf) {
          /* Otra lectura de la pistola con la ventana abierta: NO se factura. */
          var cod = _noenc.buf; _noenc.buf = '';
          _noenc.ignoradas.push(cod);
          pitar(true);
          var otro = $('pos-noenc-otro');
          otro.textContent = 'También se leyó ' + (_noenc.ignoradas.length > 1
            ? _noenc.ignoradas.length + ' códigos más (' + _noenc.ignoradas.join(', ') + ')'
            : 'el código ' + cod) + ' y NO se añadió. Vuelva a escanearlo después de pulsar OK.';
          otro.hidden = false;
          return;
        }
        if (ev.repeat) { return; }
        if (ahora - _noenc.desde < 700) { return; }          // el Enter de la propia lectura
        if (ahora - _noenc.ultTecla < 250) { return; }       // aún llegan cifras
        cerrarNoEncontrado();
        return;
      }
      if (ev.key && ev.key.length === 1) {
        if (ahora - _noenc.ultTecla > 1500) { _noenc.buf = ''; }
        _noenc.buf += ev.key;
        _noenc.ultTecla = ahora;
      }
    }, true);
  }

  /* ════════════════════════════════════════════════════════════════════════
   * AÑADIR LÍNEA
   * 🔴 SE NIEGA A FACTURAR UN PRODUCTO SIN TASA DE ITBIS.
   *    Es deliberado y es la decisión más importante de este fichero. Si se
   *    asumiera una tasa por omisión:
   *      · 0  → se deja de cobrar un impuesto que sí corresponde
   *      · 18 → se cobra impuesto sobre un producto exento
   *    Las dos salidas son un error FISCAL que no da ningún síntoma: la
   *    factura sale cuadrada y el descuadre aparece en la declaración.
   *    Quedan 524 productos sin tasa decidida; el POS los señala en caja.
   * ════════════════════════════════════════════════════════════════════════ */
  function anadir(p, cantidad, esPeso) {
    /* POS-2 · Con el límite alcanzado no entra NADA más, ni en la factura
     * abierta («hasta donde llegue») ni en una nueva. */
    if (_limite.estado !== 'libre') {
      pitar(true);
      mostrarLimite();
      return;
    }

    if (p.itbis_tasa === null || p.itbis_tasa === undefined || p.itbis_tasa === '') {
      /* POS-56 · ventana que bloquea: tampoco entra en la factura. */
      noAnadido('Artículo NO añadido', '«' + p.name + '»',
                'No tiene ITBIS asignado y no se puede facturar hasta que se le ' +
                'ponga la tasa en el panel. Aparte el artículo.');
      return;
    }

    var precio = Number(p.price) || 0;

    /* Un producto pesado con precio 0 daría una línea a cero sin avisar. */
    if (precio <= 0) {
      /* POS-56 · ventana que bloquea: tampoco entra en la factura. */
      noAnadido('Artículo NO añadido', '«' + p.name + '»',
                'No tiene precio en el catálogo. Revise su ficha y aparte el artículo.');
      return;
    }

    /* Los pesados NO se agrupan: cada etiqueta es una pesada distinta y
     * sumarlas escondería de qué pesada viene cada importe. */
    if (!esPeso) {
      for (var i = 0; i < _lineas.length; i++) {
        if (_lineas[i].id === p.id && !_lineas[i].esPeso) {
          _lineas[i].cantidad += cantidad;
          _ultimaLinea = _lineas[i];
          pitar(false); pintar(); ultimoProducto(p);
          comprobarLimite();
          return;
        }
      }
    }

    _ultimaLinea = {
      id:       p.id,
      nombre:   p.name,
      barcode:  p.barcode || '',
      precio:   precio,
      cantidad: cantidad,
      tasa:     Number(p.itbis_tasa),
      esPeso:   !!esPeso,
      unidad:   p.unit || '',
      image:    p.image || '',
      // POS-62 · precio anterior de la oferta (para «Ahorro en ofertas»). Solo pantalla:
      // no va a la base (lineasParaGuardar no lo manda).
      antes:    Number(p.originalPrice) > precio ? Number(p.originalPrice) : 0
    };
    _lineas.push(_ultimaLinea);

    if (esPeso) { _ultimoPeso = { peso: cantidad, nombre: p.name }; }

    pitar(false);
    pintar();
    ultimoProducto(p);
    comprobarLimite();
  }

  /* Foto del último producto escaneado · pedido por el dueño.
   * Confirma de un vistazo que se leyó el artículo correcto sin tener que
   * buscar la línea en la lista. */
  function ultimoProducto(p) {
    var caja = $('pos-ultimo');
    if (!caja) { return; }
    var img = p.image
      ? '<img src="' + esc(p.image) + '" alt="" class="pos-ultimo__img">'
      : '<div class="pos-ultimo__sinfoto">' + esc((p.name || '?').charAt(0)) + '</div>';
    caja.innerHTML =
      img +
      '<div class="pos-ultimo__txt">' +
        '<b>' + esc(p.name) + '</b>' +
        '<span>RD$ ' + dinero(p.price) + (p.unit ? ' / ' + esc(p.unit) : '') + '</span>' +
      '</div>';
    caja.hidden = false;
  }

  /* ── Búsqueda por texto ─────────────────────────────────────────────────── */
  function buscarPorTexto(texto) {
    var q = String(texto).toLowerCase().trim();
    if (q.length < 2) { return; }

    var hits = [];
    for (var i = 0; i < _productos.length && hits.length < 24; i++) {
      var p = _productos[i];
      if (p.deleted === true) { continue; }
      if (String(p.name || '').toLowerCase().indexOf(q) >= 0) { hits.push(p); }
    }

    var cont = $('pos-resultados');
    if (!hits.length) {
      cont.innerHTML = '<p class="pos-vacio">Sin resultados para «' + esc(texto) + '»</p>';
      avisar('No se encontró «' + texto + '»', 'error');
      return;
    }

    var h = '';
    for (var k = 0; k < hits.length; k++) {
      var x = hits[k];
      var sinTasa = (x.itbis_tasa === null || x.itbis_tasa === undefined);
      h += '<button type="button" class="pos-hit' + (sinTasa ? ' pos-hit--sintasa' : '') +
           '" data-id="' + esc(x.id) + '">' +
             '<span class="pos-hit__n">' + esc(x.name) + '</span>' +
             /* POS-58 · pedido del dueño: también la unidad de medida, para
              * distinguir presentaciones del mismo producto (360g, lb…).
              * Mismo formato que la foto del último producto: «RD$ 65.00 / 360g». */
             '<span class="pos-hit__p">RD$ ' + dinero(x.price) +
               (x.unit ? ' <span class="pos-hit__u">/ ' + esc(x.unit) + '</span>' : '') + '</span>' +
             (sinTasa ? '<span class="pos-hit__av">sin ITBIS</span>' : '') +
           '</button>';
    }
    cont.innerHTML = h;

    var btns = cont.querySelectorAll('button[data-id]');
    for (var j = 0; j < btns.length; j++) {
        btns[j].addEventListener('click', function (ev) {
        var id = ev.currentTarget.getAttribute('data-id');
        /* POS-62 · la búsqueda va en una ventana: se cierra ANTES de añadir, por
         * si el artículo abre la ventana de «no añadido» (sin ITBIS o sin precio). */
        cerrarBuscar();
        for (var m = 0; m < _productos.length; m++) {
          if (_productos[m].id === id) { anadir(_productos[m], 1, false); break; }
        }
        if (!hayVentanaAbierta()) { $('pos-entrada').focus(); }
      });
    }
  }

  /* ── Pintar la venta ────────────────────────────────────────────────────── */
  /* POS-62 · precio anterior de la oferta de una línea. Las líneas nuevas lo
   * traen (l.antes); las recuperadas tras recargar se buscan en el catálogo. */
  function precioAntes(l) {
    if (Number(l.antes) > l.precio) { return Number(l.antes); }
    if (l.antes === undefined && _porId[l.id] && Number(_porId[l.id].originalPrice) > l.precio) {
      return Number(_porId[l.id].originalPrice);
    }
    return 0;
  }

  function totales() {
    var neto = 0, itbis = 0, arts = 0, ahorro = 0;
    for (var i = 0; i < _lineas.length; i++) {
      var l   = _lineas[i];
      var imp = l.precio * l.cantidad;
      var d   = desglosar(imp, l.tasa);
      neto  += imp;
      itbis += d.itbis;
      arts  += l.esPeso ? 1 : l.cantidad;
      var ant = precioAntes(l);
      if (ant) { ahorro += (ant - l.precio) * l.cantidad; }
    }
    return {
      neto:  Math.round(neto * 100) / 100,
      itbis: Math.round(itbis * 100) / 100,
      base:  Math.round((neto - itbis) * 100) / 100,
      arts:  arts,
      ahorro: Math.round(ahorro * 100) / 100   // POS-62 · solo pantalla
    };
  }

  function pintar() {
    var cont = $('pos-lineas');
    if (!_lineas.length) {
      cont.innerHTML = '<p class="pos-vacio">Escanee el primer producto</p>';
    } else {
      var h = '<table class="pos-tabla"><thead><tr>' +
              '<th class="pos-td-foto"></th><th>Artículo</th><th class="n">Cant</th>' +
              '<th class="n">Precio</th><th class="n">Importe</th><th></th>' +
              '</tr></thead><tbody>';
      for (var i = 0; i < _lineas.length; i++) {
        var l = _lineas[i];
        var imp = l.precio * l.cantidad;
        // POS-62 · foto pequeña, último escaneado resaltado y sello de oferta
        var foto = l.image
          ? '<img src="' + esc(l.image) + '" alt="" class="pos-lfoto" onerror="this.style.visibility=\'hidden\'">'
          : '<span class="pos-lfoto pos-lfoto--letra">' + esc((l.nombre || '?').charAt(0)) + '</span>';
        h += '<tr' + (l === _ultimaLinea ? ' class="pos-tr--ultima"' : '') + '>' +
               '<td class="pos-td-foto">' + foto + '</td>' +
               '<td>' + esc(l.nombre) +
                 (precioAntes(l) ? '<span class="pos-oferta">OFERTA</span>' : '') +
                 (l.esPeso ? '<span class="pos-peso">' + l.cantidad.toFixed(2) +
                             ' lb pesado</span>' : '') +
                 (l.barcode && !l.esPeso ? '<span class="pos-lcod">' + esc(l.barcode) + '</span>' : '') +
               '</td>' +
               '<td class="n">' + (l.esPeso ? l.cantidad.toFixed(2) : l.cantidad) + '</td>' +
               '<td class="n">' + dinero(l.precio) + '</td>' +
               '<td class="n"><b>' + dinero(imp) + '</b></td>' +
               '<td class="n"><button type="button" class="pos-quitar" ' +
                 'data-i="' + i + '" aria-label="Quitar">✕</button></td>' +
             '</tr>';
      }
      h += '</tbody></table>';
      cont.innerHTML = h;
      // POS-62 · que el último escaneado siempre se vea
      var ult = cont.querySelector('.pos-tr--ultima');
      if (ult && ult.scrollIntoView) { ult.scrollIntoView({ block: 'nearest' }); }

      var qs = cont.querySelectorAll('.pos-quitar');
      for (var j = 0; j < qs.length; j++) {
        qs[j].addEventListener('click', function (ev) {
          var idx = parseInt(ev.currentTarget.getAttribute('data-i'), 10);
          /* POS-12 · quitar un artículo exige la clave de un administrador. */
          pedirAutorizacion('quitar_articulo', idx);
        });
      }
    }

    guardarFactura();   // POS-40 · cada cambio de la factura queda guardado
    var t = totales();
    pintarIndicadores(t);
    if ($('pos-arts')) { $('pos-arts').textContent = t.arts; }   // (diseño viejo)
    $('pos-base').textContent  = dinero(t.base);
    $('pos-itbis').textContent = dinero(t.itbis);
    $('pos-neto').textContent  = dinero(t.neto);
    if ($('pos-ahorro')) {   // POS-62
      $('pos-ahorro').textContent = dinero(t.ahorro);
      var fa = $('pos-ahorro').closest('.pos-fila');
      if (fa) { fa.classList.toggle('pos-fila--sinahorro', !(t.ahorro > 0)); }
    }
    $('pos-cobrar').disabled   = !_lineas.length || _limite.estado === 'cerrada';
  }

  /* ── Reloj ──────────────────────────────────────────────────────────────── */
  var DIAS  = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function relojArranca() {
    function tic() {
      var n = new Date();
      var el = $('pos-reloj');
      var fe = $('pos-fecha');   // POS-62 · fecha arriba, hora debajo
      if (el && fe) {
        fe.textContent = DIAS[n.getDay()] + ', ' + n.getDate() + ' ' + MESES[n.getMonth()] + ' ' + n.getFullYear();
        el.textContent = dosDig(n.getHours()) + ':' + dosDig(n.getMinutes()) + ':' + dosDig(n.getSeconds());
      } else if (el) {
        el.textContent = dosDig(n.getDate()) + '/' + dosDig(n.getMonth() + 1) + '/' +
                         n.getFullYear() + '  ' + dosDig(n.getHours()) + ':' +
                         dosDig(n.getMinutes()) + ':' + dosDig(n.getSeconds());
      }
    }
    tic();
    setInterval(tic, 1000);
  }

  /* ── Cobro ──────────────────────────────────────────────────────────────── */
  /* 🔴 CADA `addEventListener` COMPROBADO ANTES DE ENGANCHARLO.
   *    El arnés destapó `Cannot read properties of null (reading
   *    'addEventListener')`: al ejecutar este fichero sin el HTML del POS,
   *    `$('pos-cobrar')` devuelve null y el error ABORTA el resto de `init()`.
   *
   *    En `pos.html` los ids existen, así que «funcionaba». Pero el riesgo
   *    real es otro: si alguien renombra un id en el HTML, el POS se
   *    quedaría a medio montar —por ejemplo sin el listener del escáner— y
   *    el mensaje de consola no diría qué id falta. `on()` lo dice. */
  function on(id, evento, fn) {
    var el = $(id);
    if (!el) {
      console.warn('[POS] falta el elemento #' + id + ': su acción queda sin montar');
      return false;
    }
    el.addEventListener(evento, fn);
    return true;
  }

  function montarCobro() {
    on('pos-cobrar', 'click', abrirPago);
    on('pos-pago-cancelar', 'click', cerrarPago);
    on('pos-recibido', 'input', calcularCambio);
    on('pos-recibido', 'keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); confirmarCobro(); }
    });
    on('pos-pago-aceptar', 'click', confirmarCobro);
    on('pos-nueva-venta', 'click', nuevaVenta);
    on('pos-reimprimir', 'click', reimprimir);
    var formas = document.querySelectorAll('.pos-forma');
    for (var f = 0; f < formas.length; f++) {
      formas[f].addEventListener('click', function (ev) {
        elegirForma(ev.currentTarget.getAttribute('data-forma'));
      });
    }
    /* POS-12 · «Vaciar» también exige clave: si no, bastaría vaciar la
     * factura para saltarse el seguro de la ✕. */
    on('pos-vaciar', 'click', function () {
      if (!_lineas.length) { return; }
      pedirAutorizacion('vaciar_factura', null);
    });
    on('pos-aut-cancelar', 'click', cerrarAutorizacion);
    on('pos-aut-aceptar', 'click', confirmarAutorizacion);
    on('pos-aut-clave', 'keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); confirmarAutorizacion(); }
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-12 · CLAVE ADMINISTRATIVA para quitar artículos o vaciar la factura
   * (pedido del dueño, seguridad/73).
   * POS-39 · el dueño: SOLO la clave, sin correo (seguridad/83 · RPC
   * pos_autorizar_clave). La base prueba la clave contra los administradores
   * activos y dice quién autorizó.
   *
   * 🔴 LA CLAVE SE COMPRUEBA EN LA BASE, NO AQUÍ. El navegador solo envía
   *    la clave; si la base dice que no, NO se borra nada.
   * 🔴 Si no hay conexión, NO se borra (sin autorización comprobada no hay
   *    borrado). Queda registro en la base de cada autorización y de cada
   *    intento fallido; con 5 fallos en 10 min se bloquea.
   * 🔴 La clave NO se guarda: el campo se vacía al cerrar la ventana.
   * ════════════════════════════════════════════════════════════════════════ */
  var _aut = null;   // { accion, idx, linea } mientras la ventana está abierta

  var MENSAJES_AUT = {
    CLAVE_INCORRECTA:    'Clave incorrecta, o no es la de un administrador.',
    DEMASIADOS_INTENTOS: 'Demasiados intentos fallidos. Espere 10 minutos o avise al administrador.',
    SESION_CADUCADA:     'Su sesión caducó. Salga y vuelva a entrar a la caja.',
    SESION_INVALIDA:     'Su sesión no es válida. Salga y vuelva a entrar a la caja.',
    ACCION_INVALIDA:     'Acción no válida.'
  };

  /* POS-62 · `unaUnidad` = F4 «Anular último artículo»: si la línea lleva varias
   * unidades (se escaneó varias veces o se subió con F5) se quita SOLO UNA; si
   * lleva una (o es un pesado), la línea entera. Para la base es la misma acción
   * de siempre ('quitar_articulo'), con la cantidad que de verdad se quita. */
  function pedirAutorizacion(accion, idx, unaUnidad) {
    var l = (idx !== null && idx !== undefined) ? _lineas[idx] : null;
    if (accion === 'quitar_articulo' && !l) { return; }
    var parcial = !!(unaUnidad && l && !l.esPeso && l.cantidad > 1);
    _aut = { accion: accion, idx: idx, linea: l, parcial: parcial };
    $('pos-aut-que').textContent = accion === 'vaciar_factura'
      ? 'Vaciar toda la factura (' + _lineas.length + (_lineas.length === 1 ? ' línea' : ' líneas') +
        ', RD$ ' + dinero(totales().neto) + ')'
      : parcial
        ? 'Anular el último artículo: 1 ud. de ' + l.nombre + ' · RD$ ' + dinero(l.precio) +
          ' (quedan ' + (l.cantidad - 1) + ')'
        : (unaUnidad ? 'Anular el último artículo: ' : 'Quitar: ') + l.nombre + ' · ' +
          (l.esPeso ? l.cantidad.toFixed(2) + ' lb' : l.cantidad + ' ud.') +
          ' · RD$ ' + dinero(l.precio * l.cantidad);
    $('pos-aut-clave').value = '';
    $('pos-aut-error').hidden = true;
    $('pos-aut-aceptar').disabled = false;
    $('pos-aut-aceptar').textContent = 'Autorizar';
    $('pos-modal-aut').hidden = false;
    $('pos-aut-clave').focus();
  }

  function cerrarAutorizacion() {
    _aut = null;
    $('pos-aut-clave').value = '';   // la clave no se queda en pantalla
    $('pos-modal-aut').hidden = true;
    var e = $('pos-entrada'); if (e) { e.focus(); }
  }

  async function confirmarAutorizacion() {
    if (!_aut) { return; }
    var clave  = $('pos-aut-clave').value || '';
    var err = $('pos-aut-error');
    if (!clave) {
      err.textContent = 'Escriba la clave del administrador.';
      err.hidden = false; return;
    }
    var btn = $('pos-aut-aceptar');
    btn.disabled = true; btn.textContent = 'Comprobando…';
    err.hidden = true;
    var pedido = _aut;
    try {
      var res = await fetch(_SB_URL + '/rpc/pos_autorizar_clave', {
        method: 'POST', headers: _SB_HEADERS,
        body: JSON.stringify({
          p_vale:    (typeof _valeAdmin === 'function') ? _valeAdmin() : '',
          p_clave:   clave,
          p_accion:  pedido.accion,
          p_detalle: pedido.linea
            ? (function (q) {   // POS-62 · con F4 parcial se registra 1 ud.
                return { nombre: pedido.linea.nombre, barcode: pedido.linea.barcode, cantidad: q,
                         precio: pedido.linea.precio, importe: Math.round(pedido.linea.precio * q * 100) / 100,
                         anular_ultimo: !!pedido.parcial || undefined };
              })(pedido.parcial ? 1 : pedido.linea.cantidad)
            : { lineas: _lineas.length, total: totales().neto }
        })
      });
      var txt = await res.text();
      if (res.status === 404 || txt.indexOf('PGRST202') >= 0) {
        throw new Error('Falta ejecutar seguridad/83-autorizar-solo-clave.sql en Supabase. No se borró nada.');
      }
      if (!res.ok) {
        for (var k in MENSAJES_AUT) { if (txt.indexOf(k) >= 0) { throw new Error(MENSAJES_AUT[k]); } }
        throw new Error('No se pudo comprobar la clave (HTTP ' + res.status + '). No se borró nada.');
      }
      var j = JSON.parse(txt); if (Array.isArray(j)) { j = j[0]; }
      /* seguridad/74 · con clave incorrecta la base NO da error (para que el
       * intento quede registrado): responde { ok:false, error:'CLAVE_INCORRECTA' }. */
      if (j && j.ok === false && j.error && MENSAJES_AUT[j.error]) {
        var quedan = Number(j.intentos_restantes);
        throw new Error(MENSAJES_AUT[j.error] +
          (isFinite(quedan) && j.error === 'CLAVE_INCORRECTA'
            ? (quedan > 0 ? (quedan === 1 ? ' Le queda 1 intento.' : ' Le quedan ' + quedan + ' intentos.') : ' La caja queda bloqueada 10 minutos.')
            : ''));
      }
      if (!j || j.ok !== true) { throw new Error('La base no confirmó la autorización. No se borró nada.'); }
      aplicarBorrado(pedido, j.autorizo);
      cerrarAutorizacion();
    } catch (e) {
      console.error('[POS] autorización:', e);
      err.textContent = (e instanceof TypeError)
        ? 'Sin conexión: no se pudo comprobar la clave. No se borró nada.'
        : (e && e.message ? e.message : String(e));
      err.hidden = false;
      $('pos-aut-clave').value = '';
      $('pos-aut-clave').focus();
      pitar(true);
    } finally {
      btn.disabled = false; btn.textContent = 'Autorizar';
    }
  }

  function aplicarBorrado(pedido, autorizo) {
    if (pedido.accion === 'vaciar_factura') {
      _lineas = [];
      _ultimoPeso = null;
      _ultimaLinea = null;
      var u = $('pos-ultimo'); if (u) { u.hidden = true; }
      /* Si se vacía la factura que quedaba abierta tras el límite, ya no
       * hay nada que cobrar: la caja se cierra. */
      if (_limite.estado === 'ultima') { _limite.estado = 'cerrada'; mostrarLimite(); }
      avisar('Factura vaciada · autorizó ' + (autorizo || 'administrador'), 'ok');
    } else {
      /* Se busca la MISMA línea (no solo el índice), por si la lista cambió
       * mientras se escribía la clave. */
      var i = _lineas.indexOf(pedido.linea);
      if (i >= 0 && pedido.parcial && _lineas[i].cantidad > 1) {
        _lineas[i].cantidad -= 1;   // POS-62 · F4: solo una unidad
        avisar('Anulado 1 ud. de «' + pedido.linea.nombre + '» · autorizó ' + (autorizo || 'administrador'), 'ok');
      } else {
        if (i >= 0) { _lineas.splice(i, 1); }
        if (_ultimaLinea === pedido.linea) {   // POS-62 · el «dúltimo» pasa a la línea anterior
          _ultimaLinea = _lineas.length ? _lineas[_lineas.length - 1] : null;
          var uu = $('pos-ultimo'); if (uu && !_ultimaLinea) { uu.hidden = true; }
        }
        avisar('Artículo quitado · autorizó ' + (autorizo || 'administrador'), 'ok');
      }
    }
    pintar();
  }

  function abrirPago() {
    if (!_lineas.length) { return; }
    /* 'ultima' SÍ deja cobrar (la factura abierta al llegar al límite).
     * 'cerrada' no. */
    if (_limite.estado === 'cerrada') {
      pitar(true); mostrarLimite(); return;
    }
    var t = totales();
    /* Un identificador por COBRO (no por intento): si la red falla y se pulsa
     * «Cobrar» otra vez, la base reconoce el mismo id y NO duplica la venta. */
    /* POS-40 · si un cobro anterior se ENVIÓ y no llegó respuesta (recarga a
     * media, caída de red) y la factura es EXACTAMENTE la misma, se reutiliza
     * su id: si la base ya la había guardado, la devuelve en vez de cobrarla
     * dos veces. Si la factura cambió, id nuevo (si no, la base devolvería
     * la venta vieja como si fuera la nueva). */
    _idCobro = (_cobroPendiente && _cobroPendiente.firma === firmaVenta())
      ? _cobroPendiente.id : nuevoIdLocal();
    _guardando = false;
    $('pos-pago-total').textContent = dinero(t.neto);
    $('pos-recibido').value = '';
    $('pos-cambio').textContent = '0.00';
    $('pos-pago-error').hidden = true;
    $('pos-pago-hecho').hidden = true;
    document.querySelector('#pos-modal-pago .pos-modal__caja').hidden = false;
    $('pos-modal-pago').hidden = false;
    elegirForma('efectivo');
  }

  function cerrarPago() {
    if (_guardando) { return; }   // no se cierra mientras se guarda
    $('pos-modal-pago').hidden = true;
    $('pos-entrada').focus();
  }

  function elegirForma(forma) {
    _formaPago = forma;
    var bs = document.querySelectorAll('.pos-forma');
    for (var i = 0; i < bs.length; i++) {
      var act = bs[i].getAttribute('data-forma') === forma;
      bs[i].classList.toggle('pos-forma--activa', act);
      bs[i].setAttribute('aria-pressed', act ? 'true' : 'false');
    }
    $('pos-bloque-efectivo').hidden = forma !== 'efectivo';
    calcularCambio();
    if (forma === 'efectivo') { $('pos-recibido').focus(); }
    else { $('pos-pago-aceptar').focus(); }
  }

  function calcularCambio() {
    var t   = totales();
    var btn = $('pos-pago-aceptar');
    if (_formaPago !== 'efectivo') {
      $('pos-falta').hidden = true;
      btn.disabled = _guardando;
      return;
    }
    var rec = parseFloat($('pos-recibido').value) || 0;
    var cam = Math.round((rec - t.neto) * 100) / 100;
    var el  = $('pos-cambio');
    el.textContent = dinero(cam > 0 ? cam : 0);
    /* Si falta dinero se dice, en vez de dejar un cambio en 0 que parece
     * correcto. */
    var falta = $('pos-falta');
    if (cam < 0) {
      falta.textContent = 'Faltan RD$ ' + dinero(Math.abs(cam));
      falta.hidden = false;
    } else {
      falta.hidden = true;
    }
    btn.disabled = _guardando || cam < 0;
  }

  /* ════════════════════════════════════════════════════════════════════════
   * B4 · GUARDAR LA VENTA (seguridad/71 · RPC pos_registrar_venta)
   *
   * 🔴 LA VENTA NO SE DA POR HECHA HASTA QUE LA BASE LA CONFIRMA. Si falla
   *    la red, la factura SIGUE en pantalla y la cajera puede reintentar: el
   *    mismo `_idCobro` impide que se guarde dos veces.
   * 🔴 LA BASE RECALCULA TOTALES E ITBIS y comprueba el límite con la fila
   *    bloqueada: el navegador no decide lo que se factura.
   * ════════════════════════════════════════════════════════════════════════ */
  function nuevoIdLocal() {
    try { if (window.crypto && crypto.randomUUID) { return 'POS-' + crypto.randomUUID(); } }
    catch (e) { /* sigue abajo */ }
    return 'POS-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }

  var MENSAJES_COBRO = {
    SESION_INVALIDA:   'Su sesión no es válida. Salga y vuelva a entrar a la caja.',
    SESION_CADUCADA:   'Su sesión caducó. Salga y vuelva a entrar a la caja; la factura no se ha perdido.',
    CUENTA_DESACTIVADA:'Su usuario está desactivado. Avise al administrador.',
    VENTA_VACIA:       'La factura está vacía.',
    VENTA_INVALIDA:    'Hay un artículo con datos incorrectos (precio, cantidad o ITBIS). Revise la factura.',
    TOTAL_NO_CUADRA:   'El total no cuadra con la base de datos. Recargue la caja con Ctrl + F5 e inténtelo de nuevo.',
    PAGO_INVALIDO:     'Forma de pago no válida.',
    PAGO_INSUFICIENTE: 'El efectivo recibido no cubre el total.',
    LIMITE_ALCANZADO:  'Se alcanzó el límite de ITBIS. La venta NO se guardó.'
  };

  function lineasParaGuardar() {
    var r = [];
    for (var i = 0; i < _lineas.length; i++) {
      var l = _lineas[i];
      r.push({ id: l.id, nombre: l.nombre, barcode: l.barcode, precio: l.precio,
               cantidad: l.cantidad, tasa: l.tasa, esPeso: l.esPeso });
    }
    return r;
  }

  async function guardarVenta(cuerpo) {
    var res = await fetch(_SB_URL + '/rpc/pos_registrar_venta', {
      method: 'POST', headers: _SB_HEADERS, body: JSON.stringify(cuerpo)
    });
    var txt = await res.text();
    if (res.status === 404 || txt.indexOf('PGRST202') >= 0) {
      throw new Error('Falta ejecutar seguridad/71-guardar-ventas-pos.sql en Supabase. La venta NO se guardó.');
    }
    if (!res.ok) {
      for (var k in MENSAJES_COBRO) {
        if (txt.indexOf(k) >= 0) { var e = new Error(MENSAJES_COBRO[k]); e.codigo = k; throw e; }
      }
      throw new Error('La base respondió con un error (HTTP ' + res.status + '). La venta NO se guardó.');
    }
    var j = JSON.parse(txt);
    return Array.isArray(j) ? j[0] : j;
  }

  async function confirmarCobro() {
    if (_guardando || !_lineas.length) { return; }
    var btn = $('pos-pago-aceptar');
    if (btn.disabled) { return; }
    var t = totales();
    var rec = _formaPago === 'efectivo' ? (parseFloat($('pos-recibido').value) || 0) : t.neto;
    if (_formaPago === 'efectivo' && rec < t.neto) { calcularCambio(); return; }

    _guardando = true;
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    $('pos-pago-error').hidden = true;
    /* POS-40 · se anota ANTES de enviar: si la página se recarga mientras
     * la base guarda, al volver se reutiliza este id (ver abrirPago). */
    _cobroPendiente = { id: _idCobro, firma: firmaVenta() };
    guardarFactura();

    try {
      var r = await guardarVenta({
        p_vale:       (typeof _valeAdmin === 'function') ? _valeAdmin() : '',
        p_id_local:   _idCobro,
        p_caja:       _caja,
        p_forma_pago: _formaPago,
        p_recibido:   Math.round(rec * 100) / 100,
        p_lineas:     lineasParaGuardar(),
        p_total:      t.neto,
        p_itbis:      t.itbis
      });
      /* POS-19 · NCF B02: se pide DESPUÉS de guardar, con el número de la
       * venta. Si falla, la venta YA está guardada: sale como ticket sin
       * NCF y se avisa (nunca se inventa un NCF en el navegador). */
      r.ncfInfo = await pedirNcf(r.numero);
      ventaGuardada(r);
    } catch (e) {
      console.error('[POS] no se guardó la venta:', e);
      var err = $('pos-pago-error');
      err.textContent = (e && e.message ? e.message : String(e)) +
        (e && e.codigo ? '' : (e instanceof TypeError ? ' (sin conexión: revise la red y pulse Cobrar otra vez)' : ''));
      err.hidden = false;
      pitar(true);
      if (e && e.codigo === 'LIMITE_ALCANZADO') {
        _limite.estado = 'cerrada';
        $('pos-modal-pago').hidden = true;
        mostrarLimite();
      }
    } finally {
      _guardando = false;
      btn.textContent = 'Cobrar';
      calcularCambio();
    }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-19 · NCF B02 (seguridad/77 · RPC pos_asignar_ncf)
   * Rango B0200000001 → B0201000000 · vence 31/12/2027 (datos del dueño).
   * 🔴 El contador vive en la BASE: dos cajas nunca dan el mismo NCF.
   * 🔴 Reintento = el MISMO NCF de esa venta (no se gasta otro).
   * Devuelve {ok, ncf, vence, restantes, dias} o {ok:false, error}.
   * ════════════════════════════════════════════════════════════════════════ */
  var MENSAJES_NCF = {
    NCF_VENCIDO:       'Los comprobantes B02 están VENCIDOS. Este ticket sale SIN NCF. Avise al administrador.',
    NCF_AGOTADO:       'Se acabaron los comprobantes B02. Este ticket sale SIN NCF. Avise al administrador.',
    NCF_SIN_SECUENCIA: 'No hay secuencia de comprobantes B02 configurada. Este ticket sale SIN NCF.',
    SESION_INVALIDA:   'Su sesión no es válida para pedir el NCF. Este ticket sale SIN NCF.',
    VENTA_NO_EXISTE:   'La venta no se encontró al pedir el NCF. Este ticket sale SIN NCF.'
  };
  var AVISO_NCF_DIAS = 30, AVISO_NCF_QUEDAN = 1000;

  async function pedirNcf(numero) {
    try {
      var res = await fetch(_SB_URL + '/rpc/pos_asignar_ncf', {
        method: 'POST', headers: _SB_HEADERS,
        body: JSON.stringify({ p_vale: (typeof _valeAdmin === 'function') ? _valeAdmin() : '', p_numero: numero })
      });
      var txt = await res.text();
      if (res.status === 404 || txt.indexOf('PGRST202') >= 0) {
        return { ok: false, error: 'FALTA_SQL', mensaje: 'Falta ejecutar seguridad/77-ncf-b02.sql en Supabase. Este ticket sale SIN NCF.' };
      }
      if (!res.ok) { return { ok: false, error: 'HTTP', mensaje: 'No se pudo pedir el NCF (HTTP ' + res.status + '). Este ticket sale SIN NCF.' }; }
      var j = JSON.parse(txt);
      j = Array.isArray(j) ? j[0] : j;
      if (!j || !j.ok) {
        var cod = j && j.error ? j.error : 'DESCONOCIDO';
        return { ok: false, error: cod, mensaje: MENSAJES_NCF[cod] || ('No se pudo asignar el NCF (' + cod + '). Este ticket sale SIN NCF.') };
      }
      return j;
    } catch (e) {
      return { ok: false, error: 'RED', mensaje: 'Sin conexión al pedir el NCF. Este ticket sale SIN NCF; pulse «Reimprimir ticket» para reintentarlo.' };
    }
  }

  /* Aviso en la ventana de venta guardada: error de NCF, o que se acerca el
   * vencimiento / el final del rango. */
  function avisoNcf(info) {
    var el = $('pos-hecho-ncf');
    if (!el) { return; }
    el.className = 'pos-hecho__ncf';
    if (!info) { el.hidden = true; return; }
    if (!info.ok) {
      el.textContent = info.mensaje || 'Este ticket sale SIN NCF.';
      el.classList.add('pos-hecho__ncf--error');
      el.hidden = false;
      return;
    }
    var partes = ['NCF ' + info.ncf];
    var dias = Number(info.dias), quedan = Number(info.restantes);
    if (isFinite(dias) && dias <= AVISO_NCF_DIAS) {
      partes.push('⚠ los comprobantes vencen en ' + dias + (dias === 1 ? ' día' : ' días'));
      el.classList.add('pos-hecho__ncf--aviso');
    }
    if (isFinite(quedan) && quedan <= AVISO_NCF_QUEDAN) {
      partes.push('⚠ quedan ' + quedan + ' comprobantes');
      el.classList.add('pos-hecho__ncf--aviso');
    }
    el.textContent = partes.join(' · ');
    el.hidden = false;
  }

  function fechaDMA(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  function ventaGuardada(r) {
    var nombres = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
    var nInfo = r.ncfInfo || null;
    /* POS-17 · el ticket se arma ANTES de vaciar la factura, con lo que la
     * BASE devolvió (número, total, cambio), no con lo que calculó la pantalla. */
    _ultimoTicket = {
      numero:  r.numero,
      lineas:  _lineas.slice(),
      arts:    totales().arts,
      total:   Number(r.total) || 0,
      /* POS-18 · ITBIS cobrado: el que calculó y guardó la BASE. Solo si la
       * base no lo devolviera se usa el de pantalla. */
      itbis:   isFinite(Number(r.itbis)) && r.itbis !== null ? Number(r.itbis) : totales().itbis,
      cambio:  Number(r.cambio) || 0,
      forma:   _formaPago,
      cajera:  _cajera ? ([_cajera.firstName, _cajera.lastName].filter(Boolean).join(' ') || _cajera.email || '') : '',
      caja:    _caja,
      fecha:   new Date(),
      ncf:     nInfo && nInfo.ok ? nInfo.ncf : '',
      ncfVence: nInfo && nInfo.ok ? fechaDMA(nInfo.vence) : ''
    };
    avisoNcf(nInfo);
    if (nInfo && nInfo.ok && nInfo.ncf) { guardarUltimoNcf(nInfo.ncf); }   // POS-62 · barra de arriba
    document.querySelector('#pos-modal-pago .pos-modal__caja').hidden = true;
    $('pos-hecho-num').textContent = String(r.numero).padStart(6, '0');
    $('pos-hecho-forma').textContent = 'RD$ ' + dinero(r.total) + ' · ' + (nombres[_formaPago] || _formaPago) +
      (r.repetida ? ' · (ya estaba guardada)' : '');
    $('pos-hecho-cambio').textContent = dinero(r.cambio);
    $('pos-hecho-cambio-caja').hidden = _formaPago !== 'efectivo';
    $('pos-pago-hecho').hidden = false;
    pitar(false);

    /* El límite: la base devuelve lo acumulado CON esta venta. Si era la
     * última factura permitida, la caja se cierra. */
    if (isFinite(Number(r.acumulado)) && r.acumulado !== null) { _limite.acumulado = Number(r.acumulado); }
    var itbisVenta = Number(r.itbis) || 0;
    _limite.acumulado -= itbisVenta;   // trasCobrar lo vuelve a sumar
    _lineas = [];
    _ultimoPeso = null;
    _ultimaLinea = null;
    _cobroPendiente = null;   // POS-40 · cobrada: ya no hay nada pendiente
    var u = $('pos-ultimo'); if (u) { u.hidden = true; }
    trasCobrar(itbisVenta);
    pintar();
    $('pos-nueva-venta').focus();
    imprimirTicket(_ultimoTicket, false);
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-17 · TICKET DE VENTA · Epson TM-T88VII (rollo 80 mm, 72 mm útiles)
   *
   * Sigue la muestra aprobada (documentos/recibo-pos-muestra.html).
   * 🔴 SIN NCF todavía: el comprobante fiscal exige la numeración atómica en
   *    la base (B2). Por eso el título es «TICKET DE VENTA» y no «FACTURA
   *    CONSUMIDOR FINAL»: poner ese título sin NCF sería un papel fiscal falso.
   * Sale por la ventana de impresión de Chrome; con «--kiosk-printing» y la
   * Epson como predeterminada sale sin preguntar.
   * ════════════════════════════════════════════════════════════════════════ */
  var C39 = {
    '0':'nnnwwnwnn', '1':'wnnwnnnnw', '2':'nnwwnnnnw', '3':'wnwwnnnnn',
    '4':'nnnwwnnnw', '5':'wnnwwnnnn', '6':'nnwwwnnnn', '7':'nnnwnnwnw',
    '8':'wnnwnnwnn', '9':'nnwwnnwnn', '*':'nnwnwwnwn'
  };

  /* Code 39 (el mismo de la muestra). Devuelve una imagen, o '' si no se
   * pudo: mejor sin barras que unas barras a medias que parezcan válidas. */
  function barrasCode39(valor) {
    var texto = '*' + String(valor).replace(/\D/g, '') + '*';
    var E = 2, A = 6, ALTO = 40, tramos = [];
    for (var i = 0; i < texto.length; i++) {
      var pat = C39[texto[i]];
      if (!pat) { return ''; }
      for (var k = 0; k < pat.length; k++) { tramos.push({ b: k % 2 === 0, w: pat[k] === 'w' ? A : E }); }
      if (i < texto.length - 1) { tramos.push({ b: false, w: E }); }
    }
    var total = 0;
    for (var m = 0; m < tramos.length; m++) { total += tramos[m].w; }
    try {
      var cv = document.createElement('canvas');
      cv.width = total; cv.height = ALTO;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, total, ALTO);
      ctx.fillStyle = '#000';
      var x = 0;
      for (var n = 0; n < tramos.length; n++) { if (tramos[n].b) { ctx.fillRect(x, 0, tramos[n].w, ALTO); } x += tramos[n].w; }
      return cv.toDataURL('image/png');
    } catch (e) { return ''; }
  }

  function htmlTicket(d, copia) {
    var num = String(d.numero).padStart(6, '0');
    var f = d.fecha instanceof Date ? d.fecha : new Date();
    var fecha = dosDig(f.getDate()) + '/' + dosDig(f.getMonth() + 1) + '/' + f.getFullYear();
    var hora  = dosDig(f.getHours()) + ':' + dosDig(f.getMinutes()) + ':' + dosDig(f.getSeconds());
    var barras = barrasCode39(num);
    var formas = { efectivo: 'EFECTIVO', tarjeta: 'TARJETA', transferencia: 'TRANSFERENCIA' };

    var filas = '';
    for (var i = 0; i < d.lineas.length; i++) {
      var l = d.lineas[i];
      var cant = l.esPeso ? l.cantidad.toFixed(2) + ' lb' : String(l.cantidad);
      filas += '<tr><td class="t-art" colspan="4">' + esc(l.nombre) + '</td></tr>' +
               '<tr><td></td><td class="n">' + esc(cant) + '</td><td class="n">' + dinero(l.precio) +
               '</td><td class="n">' + dinero(l.precio * l.cantidad) + '</td></tr>';
    }

    var pago = d.forma === 'efectivo'
      ? '<div class="f"><span>EFECTIVO RECIBIDO</span><span>' + dinero(d.total + d.cambio) + '</span></div>' +
        '<div class="f t-b"><span>CAMBIO</span><span>' + dinero(d.cambio) + '</span></div>'
      : '<div class="f t-b"><span>PAGADO CON</span><span>' + (formas[d.forma] || esc(d.forma)) + '</span></div>';

    return '<div class="t-logo">' +
             '<img src="images/logo-casamota.png" alt="" class="t-logo__img">' +
             /* POS-33 · Solo el nombre comercial (el dueño no quiere la razón social en el ticket). */
             '<div class="t-razon"><div class="t-b t-grande-nom">SUPERMERCADO CASA MOTA</div></div>' +
           '</div>' +
           '<div class="c t-mini">RNC: 1-1301137-5<br>Melchor Contín Alfau 5<br>' +
             'Hato Mayor del Rey, Rep. Dom.<br>Tel: 809-553-2226</div>' +
           '<hr class="t-solida">' +
           /* POS-19 · con NCF es factura fiscal B02; sin NCF, ticket (nunca
            * se imprime «FACTURA» sin comprobante). */
           '<div class="c t-titulo">' + (d.ncf ? 'FACTURA DE CONSUMO' : 'TICKET DE VENTA') + '</div>' +
           '<div class="c t-b">' + (copia ? '(COPIA)' : '(ORIGINAL)') + '</div>' +
           '<hr>' +
           '<div class="t-dos">' +
             '<div><div class="t-mini">DOCUMENTO No.</div><div class="t-b t-num">' + num + '</div>' +
               (barras ? '<img src="' + barras + '" alt="" class="t-barras">' : '') + '</div>' +
             (d.ncf
               ? '<div class="t-der"><div class="t-mini">COMPROBANTE<br>CONSUMIDOR FINAL</div>' +
                   '<div class="t-b t-ncf">' + esc(d.ncf) + '</div>' +
                   '<div class="t-mini">VÁLIDO HASTA: ' + esc(d.ncfVence) + '</div></div>'
               : '<div class="t-der"><div class="t-mini">SIN NCF</div></div>') +
           '</div>' +
           '<hr>' +
           '<div class="t-dos"><div class="t-b">VENTA AL CONTADO</div>' +
             '<div class="t-der t-mini">CAJA ' + esc(d.caja) + '<br>' + fecha + ' ' + hora + '</div></div>' +
           '<hr class="t-solida">' +
           '<table class="t-lineas"><tr><th>ARTÍCULO</th><th class="n">CANT</th>' +
             '<th class="n">PRECIO</th><th class="n">VALOR</th></tr>' + filas + '</table>' +
           '<hr class="t-solida">' +
           '<div class="f t-mini"><span>ARTÍCULOS</span><span>' + esc(d.arts) + '</span></div>' +
           /* POS-18 · desglose: subtotal sin ITBIS + ITBIS cobrado = TOTAL */
           '<div class="f"><span>SUBTOTAL (SIN ITBIS)</span><span>' + dinero(d.total - (Number(d.itbis) || 0)) + '</span></div>' +
           '<div class="f"><span>ITBIS</span><span>' + dinero(Number(d.itbis) || 0) + '</span></div>' +
           '<div class="f t-total"><span>TOTAL</span><span>RD$ ' + dinero(d.total) + '</span></div>' +
           '<hr>' + pago +
           '<hr class="t-solida">' +
           '<div class="t-mini">ATENDIDO POR: <b>' + esc(String(d.cajera || '').toUpperCase()) + '</b></div>' +
           '<hr>' +
           '<div class="t-pie">¡Gracias por preferirnos!<br>supermercadocasamota.com</div>';
  }

  /* Reimprimir: si el ticket salió SIN NCF (red, por ejemplo), se vuelve a
   * pedir. La base devuelve el mismo si ya lo tenía: nunca se gasta otro. */
  async function reimprimir() {
    var d = _ultimoTicket;
    if (!d) { return; }
    if (!d.ncf) {
      var info = await pedirNcf(d.numero);
      if (info && info.ok) { d.ncf = info.ncf; d.ncfVence = fechaDMA(info.vence); }
      avisoNcf(info);
    }
    imprimirTicket(d, true);
  }

  function imprimirTicket(d, copia) {
    if (!d) { return; }
    var r = $('pos-recibo');
    if (!r) { return; }
    r.innerHTML = htmlTicket(d, copia);
    /* POS-20 · se deja terminar el pitido de «venta guardada» antes de abrir
     * la ventana de imprimir. */
    setTimeout(function () {
      try { window.print(); } catch (e) { console.error('[POS] impresión del ticket:', e); }
    }, 350);
  }

  function nuevaVenta() {
    $('pos-pago-hecho').hidden = true;
    $('pos-modal-pago').hidden = true;
    var e = $('pos-entrada');
    if (e) { e.focus(); }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-2 · INDICADORES LATERALES (peso y artículos)
   * Idea tomada de la caja de la competencia. PESO es el de la ÚLTIMA
   * etiqueta de báscula escaneada: este POS no está conectado a la balanza,
   * lee el peso impreso en la etiqueta.
   * ════════════════════════════════════════════════════════════════════════ */
  function pintarIndicadores(t) {
    var el = $('pos-ind-peso');
    if (!el) { return; }
    el.textContent = _ultimoPeso ? _ultimoPeso.peso.toFixed(2) : '0.00';
    $('pos-ind-peso-sub').textContent = _ultimoPeso ? _ultimoPeso.nombre : 'Sin pesados';
    $('pos-ind-arts').textContent = (Math.round(t.arts * 100) / 100);
    /* POS-62 · contador propio «Líneas»: solo el número (antes «3 líneas»). */
    $('pos-ind-lineas').textContent = _lineas.length;
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-2/3 · FRANJA DE ABAJO
   *
   * Alterna, cada 7 s:
   *   · el ANUNCIO DE LA APP (js/pos-anuncios.js) — el único diseñado, por
   *     decisión del dueño (23-sep: «ya no me hagas ningún diseño de
   *     publicidad excepto el de la app»);
   *   · las OFERTAS DEL CATÁLOGO: productos con `originalPrice` > `price`,
   *     los mismos que la tienda online muestra como oferta. Cambiar una
   *     oferta en el panel la cambia aquí sin mantener dos listas.
   * ════════════════════════════════════════════════════════════════════════ */
  var _ofertas = [], _iOferta = 0, _tOferta = null;
  var ROTACION_MS = 7000;
  /* POS-6 · logo de la tienda a la izquierda del lema, alto de la franja. */
  var LEMA = '<div class="pos-promo__lema">' +
      /* POS-9 · el marco recorta el margen blanco que trae el PNG, para que
         el dibujo del logo se vea más grande dentro del mismo alto. */
      '<span class="pos-promo__logo-marco"><img class="pos-promo__logo" src="images/logo-casamota.png?v=433" ' +
        'alt="Supermercado Casa Mota" onerror="this.parentNode.style.display=\'none\'"></span>' +
      /* POS-8 · lema debajo del logo, letra Playfair Display itálica, marrón,
         sin caja de fondo (el fondo es el de la franja). */
      '<div class="pos-promo__lema-txt">Lo Nuestro<span class="pos-promo__puntos">..!</span></div>' +
    '</div>';

  function listarOfertas(productos) {
    var r = [];
    for (var i = 0; i < productos.length; i++) {
      var p = productos[i];
      var ahora = Number(p.price), antes = Number(p.originalPrice);
      if (p.deleted === true || !(ahora > 0) || !(antes > ahora)) { continue; }
      r.push(p);
    }
    r.sort(function (a, b) {
      return (1 - a.price / a.originalPrice) < (1 - b.price / b.originalPrice) ? 1 : -1;
    });
    return r.slice(0, 30);
  }

  /* Anuncio, oferta, anuncio, oferta… */
  function intercalar(anuncios, ofertas) {
    var r = [], i = 0, j = 0;
    while (i < anuncios.length || j < ofertas.length) {
      if (i < anuncios.length) { r.push({ anuncio: anuncios[i++] }); }
      if (j < ofertas.length)  { r.push({ oferta:  ofertas[j++] }); }
    }
    return r;
  }

  function montarPromo() {
    var caja = $('pos-promo');
    if (!caja) { return; }
    var anuncios = Array.isArray(window.CASAMOTA_ANUNCIOS_POS) ? window.CASAMOTA_ANUNCIOS_POS : [];
    _ofertas = intercalar(anuncios, listarOfertas(_productos));
    if (_tOferta) { clearInterval(_tOferta); _tOferta = null; }
    _iOferta = 0;
    pintarOferta();
    if (_ofertas.length > 1) { _tOferta = setInterval(pintarOferta, ROTACION_MS); }
  }

  function htmlAnuncioApp(a) {
    return '<div class="pos-anuncio pos-anuncio--app">' +
        '<div class="pos-anuncio__movil"><img src="' + esc(a.imagen) + '" alt="" ' +
          'onerror="this.parentNode.style.display=\'none\'"></div>' +
        '<div class="pos-anuncio__txt">' +
          '<b class="pos-anuncio__titulo">' + esc(a.titulo) + '</b>' +
          '<span class="pos-anuncio__linea">' + esc(a.texto) + '</span>' +
        '</div>' +
        '<div class="pos-anuncio__app-der">' +
          '<span class="pos-anuncio__sello">' + esc(a.sello) + '</span>' +
          '<span class="pos-anuncio__web">' + esc(a.web) + '</span>' +
        '</div>' +
      '</div>';
  }

  function htmlOferta(p) {
    var pct = Math.round((1 - p.price / p.originalPrice) * 100);
    var img = p.image
      ? '<img class="pos-promo__img" src="' + esc(p.image) + '" alt="">'
      : '<div class="pos-promo__img pos-promo__img--letra">' + esc((p.name || '?').charAt(0)) + '</div>';
    return '<div class="pos-promo__oferta">' + img +
        '<div class="pos-promo__txt">' +
          '<span class="pos-promo__sello">OFERTA · -' + pct + '%</span>' +
          '<b class="pos-promo__nombre">' + esc(p.name) + '</b>' +
          '<span class="pos-promo__precios"><s>RD$ ' + dinero(p.originalPrice) + '</s> ' +
            '<b>RD$ ' + dinero(p.price) + '</b>' + (p.unit ? ' / ' + esc(p.unit) : '') + '</span>' +
        '</div>' +
      '</div>' + LEMA;
  }

  function pintarOferta() {
    var caja = $('pos-promo');
    if (!caja) { return; }
    caja.className = 'pos-promo';
    if (!_ofertas.length) {
      caja.innerHTML = '<div class="pos-promo__vacia">Pregunte por nuestras ofertas de la semana</div>' + LEMA;
      return;
    }
    var pieza = _ofertas[_iOferta % _ofertas.length];
    _iOferta++;
    if (pieza.anuncio) {
      caja.className = 'pos-promo pos-promo--app';
      caja.innerHTML = htmlAnuncioApp(pieza.anuncio);
      return;
    }
    caja.innerHTML = htmlOferta(pieza.oferta);
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-2 · LÍMITE DE ITBIS FACTURADO
   *
   * Regla del dueño, literal: al llegar a la suma de ITBIS fijada en el
   * panel, la caja deja de facturar y lo dice con una ventana desde abajo.
   * Si ocurre CON UNA FACTURA ABIERTA, esa factura se puede cobrar tal como
   * quedó; después no se registra ni se cobra ninguna más.
   *
   * DECISIONES DEL DUEÑO (23-sep): suma TODAS LAS CAJAS y lo desbloquea él
   * SUBIENDO EL LÍMITE en el panel. POS-10: el límite YA NO VA POR FECHA
   * (ni día ni semana): cuenta TODO el ITBIS facturado y se detiene al
   * llegar a la cifra programada (seguridad/70).
   *
   * 🔴 LÍMITE Y ACUMULADO SALEN DE LA BASE, en UNA llamada (RPC
   *    `pos_estado_limite`, seguridad/69). Un contador en el navegador se
   *    pondría a cero al recargar y no vería las otras cajas. Y el límite
   *    NO se guarda en `settings`: esa tabla se escribe con la clave pública
   *    y cualquiera podría subirlo.
   *
   * 🔴 POS-13 · SE ELIMINÓ EL BLOQUEO «sin_dato». Antes, si UNA consulta de
   *    las de cada 60 s fallaba (un corte de red), la caja se bloqueaba y
   *    mostraba «Llegamos al límite de facturación» con RD$ 22.88 de RD$
   *    10,000 — falso y alarmante (visto por el dueño en caja). Sobraba:
   *    el límite REAL lo impone la base al cobrar (`pos_registrar_venta`,
   *    seguridad/71, con la fila bloqueada). Si la consulta falla, la caja
   *    conserva el último estado conocido y lo marca «sin comprobar» arriba.
   *
   * Se vuelve a consultar cada 60 s: así ve lo que cobran las demás cajas
   * y se desbloquea sin recargar cuando el dueño sube el límite.
   * ════════════════════════════════════════════════════════════════════════ */
  var _tLimite = null;
  var REVISAR_LIMITE_MS = 60000;

  async function cargarLimite() {
    var r = await leerEstadoLimite();
    aplicarEstado(r);
    if (!_tLimite) {
      _tLimite = setInterval(async function () {
        aplicarEstado(await leerEstadoLimite());
      }, REVISAR_LIMITE_MS);
    }
  }

  /* Devuelve { limite, acumulado } · 'NO_INSTALADO' · { fallo: motivo } (error). */
  async function leerEstadoLimite() {
    try {
      var vale = (typeof _valeAdmin === 'function') ? _valeAdmin() : '';
      var res = await fetch(_SB_URL + '/rpc/pos_estado_limite', {
        method: 'POST', headers: _SB_HEADERS, body: JSON.stringify({ p_vale: vale })
      });
      var txt = await res.text();
      if (res.status === 404 || txt.indexOf('PGRST202') >= 0) { return 'NO_INSTALADO'; }
      if (!res.ok) {
        console.error('[POS] estado del límite · HTTP ' + res.status + ' · ' + txt);
        if (/SESION_(INVALIDA|CADUCADA)|CUENTA_DESACTIVADA/.test(txt)) { return { fallo: 'SESION' }; }
        return { fallo: 'HTTP ' + res.status };
      }
      var j = JSON.parse(txt);
      if (Array.isArray(j)) { j = j[0]; }
      var lim  = j && j.limite !== null && j.limite !== undefined ? Number(j.limite) : null;
      var acum = j ? Number(j.acumulado) : NaN;
      if (!isFinite(acum) || acum < 0) { return { fallo: 'RESPUESTA' }; }
      return { limite: (isFinite(lim) && lim > 0) ? lim : null, acumulado: acum };
    } catch (e) {
      console.error('[POS] estado del límite ·', e);
      return { fallo: 'RED' };
    }
  }

  /* Aplica lo que dice la base.
   *  · Sin límite, o límite subido por encima de lo facturado → se
   *    desbloquea (así «la desbloqueo subiendo el límite» funciona sin
   *    recargar). Si había factura abierta en 'ultima', vuelve a admitir artículos.
   *  · Si la consulta FALLA no se cambia nada (ni bloquea ni desbloquea):
   *    se marca «sin comprobar». La base sigue imponiendo el límite al cobrar. */
  var _avisoSesion = false;
  function aplicarEstado(r) {
    if (r === 'NO_INSTALADO') {
      _limite.valor = null; _limite.estado = 'libre'; _limite.fallo = null;
      pintarTopLimite(); return;
    }
    if (!r || r.fallo) {
      _limite.fallo = r ? r.fallo : 'RED';
      if (_limite.fallo === 'SESION') {
        // POS-71 · Con la sesión vencida no tiene sentido seguir preguntando
        // cada minuto: solo llena los registros de Supabase de SESION_CADUCADA
        // (una caja olvidada abierta toda la noche = ~700 errores). Se para
        // aquí; al volver a entrar, cargarLimite() lo arranca de nuevo.
        if (_tLimite) { clearInterval(_tLimite); _tLimite = null; }
        if (!_avisoSesion) {
          _avisoSesion = true;
          avisar('Su sesión de caja caducó. Termine esta venta, salga y vuelva a entrar.', 'error');
        }
      }
      pintarTopLimite(); return;
    }
    _limite.fallo = null;
    _avisoSesion = false;
    _limite.valor = r.limite;
    _limite.acumulado = r.acumulado;

    var abierta = totales().itbis;
    var bajo = !r.limite || (r.acumulado + abierta) < r.limite;

    if (bajo) {
      if (_limite.estado !== 'libre') {
        _limite.estado = 'libre';
        var hoja = $('pos-limite'); if (hoja) { hoja.hidden = true; }
        var ent = $('pos-entrada');
        if (ent) { ent.classList.remove('pos-entrada--bloqueada');
                   ent.removeAttribute('placeholder'); }   // POS-57 · el campo va en blanco
        avisar('Límite actualizado: la caja vuelve a facturar', 'ok');
      }
    } else if (_limite.estado === 'libre') {
      _limite.estado = _lineas.length ? 'ultima' : 'cerrada';
      mostrarLimite();
    }
    pintarTopLimite();
    pintar();
  }

  /* Se llama tras cada artículo añadido. Si lo ya facturado más la factura
   * abierta llega al límite, esa factura es la última. */
  function comprobarLimite() {
    if (!_limite.valor || _limite.estado !== 'libre') { pintarTopLimite(); return; }
    var total = _limite.acumulado + totales().itbis;
    if (total >= _limite.valor) {
      _limite.estado = _lineas.length ? 'ultima' : 'cerrada';
      mostrarLimite();
    }
    pintarTopLimite();
  }

  /* Para cuando exista el cobro real (paso B4): suma lo cobrado y, si la
   * factura cobrada era la última, cierra la caja. */
  function trasCobrar(itbisCobrado) {
    _limite.acumulado += Number(itbisCobrado) || 0;
    if (_limite.estado === 'ultima' ||
        (_limite.valor && _limite.acumulado >= _limite.valor)) {
      _limite.estado = 'cerrada';
      mostrarLimite();
    }
    pintarTopLimite();
  }

  function mostrarLimite() {
    var hoja = $('pos-limite');
    if (!hoja) { return; }
    var txt = $('pos-limite-txt');
    if (_limite.estado === 'ultima') {
      txt.textContent = 'Puede cobrar esta factura tal como está. No se pueden añadir ' +
                        'más artículos, y después de cobrarla la caja no registrará ventas nuevas.';
    } else {
      txt.textContent = 'Se alcanzó el límite de ITBIS programado (todas las cajas). Esta caja no ' +
                        'puede registrar ni cobrar más ventas hasta que el administrador suba el límite.';
    }
    $('pos-limite-cifras').textContent = _limite.valor
      ? 'ITBIS facturado: RD$ ' + dinero(_limite.acumulado + totales().itbis) +
        '  ·  Límite: RD$ ' + dinero(_limite.valor)
      : '';
    hoja.hidden = false;
    var ent = $('pos-entrada');
    if (ent) { ent.classList.add('pos-entrada--bloqueada');
               ent.placeholder = 'Límite de facturación alcanzado'; }
  }

  /* POS-64 · pedido del dueño (16-dic): el contador «ITBIS RD$ … / …» YA NO se
   * muestra en la barra de la caja (las cajeras no deben verlo). El límite
   * sigue funcionando igual: se consulta cada minuto, la base lo comprueba al
   * cobrar y, al llegar, sale la hoja roja «Llegamos al límite de facturación». */
  var MOSTRAR_LIMITE_ARRIBA = false;

  function pintarTopLimite() {
    var top = document.querySelector('.pos-top');
    if (!top) { return; }
    var el = $('pos-top-limite');
    if (!MOSTRAR_LIMITE_ARRIBA || !_limite.valor) { if (el) { el.remove(); } return; }
    if (!el) {
      el = document.createElement('span');
      el.id = 'pos-top-limite';
      /* POS-62 · el reloj ya no es hijo directo de la barra (va dentro de su
       * bloque de fecha): insertBefore con él daría error. Va antes de la cajera. */
      var ref = $('pos-top-cajera');
      top.insertBefore(el, (ref && ref.parentNode === top) ? ref : null);
    }
    var usado = _limite.acumulado + totales().itbis;
    el.className = 'pos-top__limite' + (_limite.estado === 'libre' ? '' : ' pos-top__limite--rojo');
    el.textContent = 'ITBIS RD$ ' + dinero(usado) + ' / ' + dinero(_limite.valor) +
                     (_limite.fallo ? ' · sin comprobar' : '');
    el.title = _limite.fallo ? 'No se pudo consultar el límite ahora mismo; se reintenta cada minuto. ' +
                               'La base de datos sigue comprobándolo al cobrar.' : '';
  }

  /* ── Arranque ───────────────────────────────────────────────────────────── */
  function init() {
    /* Si este fichero se carga fuera de `pos.html` —por ejemplo en un arnés—
     * no hay nada que montar y no debe dar error: las funciones puras
     * (descifrarBascula, desglosar) tienen que seguir siendo verificables. */
    if (!$('pos-caja')) { return; }

    montarLogin();
    montarEntrada();
    montarCobro();
    montarNoEncontrado();   // POS-56 · ANTES que los atajos: sus teclas van primero
    on('pos-limite-ok', 'click', function () {
      $('pos-limite').hidden = true;
      var e = $('pos-entrada');
      if (e) { e.focus(); }
    });

    var bq = $('pos-buscar');
    if (bq) {
      bq.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          buscarPorTexto(bq.value);
        }
        if (ev.key === 'Escape') { ev.preventDefault(); cerrarBuscar(); }   // POS-62
      });
    }

    montarDisenoNuevo();   // POS-62 · F4, buscar, caja, teclado, salir
    montarCierre();
    montarCantidad();
    montarVerificador();   // POS-44
    montarAtajos();
    montarSesionVencida();   // POS-72 · si la sesión caduca, sale sola
    reanudarSesion();   // POS-40 · tras recargar, vuelve sola a la caja
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-72 · SESIÓN CADUCADA → SE SALE SOLA (pedido del dueño)
   * js/sesion-viva.js v2 detecta la respuesta SESION_CADUCADA de la base y
   * lanza «cm:sesion-vencida». Aquí: se guarda la factura abierta (vuelve
   * al entrar la MISMA cajera, como tras un corte de luz), se borra la
   * sesión y se vuelve a la pantalla de entrada con el motivo escrito.
   * ════════════════════════════════════════════════════════════════════════ */
  var MOTIVO_KEY = 'cm_pos_motivo_salida';

  function montarSesionVencida() {
    window.addEventListener('cm:sesion-vencida', function (ev) {
      ev.preventDefault();   // la caja gestiona su propia salida (no va al login del panel)
      if (_tLimite) { clearInterval(_tLimite); _tLimite = null; }
      try { guardarFactura(); } catch (e) { /* nada */ }
      try { if (typeof _borrarValeAdmin === 'function') { _borrarValeAdmin(); } } catch (e) { /* nada */ }
      try { if (typeof clearSession === 'function') { clearSession(); } } catch (e) { /* nada */ }
      try { sessionStorage.setItem(MOTIVO_KEY, _lineas.length ? 'factura' : 'caducada'); } catch (e) { /* nada */ }
      window._cmSalidaForzada = true;
      window.location.reload();
    });
    /* Al volver a la pantalla de entrada: decir por qué. */
    var motivo = null;
    try { motivo = sessionStorage.getItem(MOTIVO_KEY); sessionStorage.removeItem(MOTIVO_KEY); } catch (e) { motivo = null; }
    var err = $('pos-login-error');
    if (motivo && err) {
      err.textContent = motivo === 'factura'
        ? 'Su sesión caducó y se cerró sola. La factura que tenía abierta se guardó: vuelva a entrar con su usuario y aparecerá.'
        : 'Su sesión caducó y se cerró sola. Vuelva a entrar.';
      err.hidden = false;
    }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-40 · RECARGAR LA PÁGINA YA NO BORRA LA FACTURA (pedido del dueño)
   *
   * El botón «recargar» de la barra del navegador NO se puede desactivar
   * desde una página: ningún navegador lo permite. En vez de eso:
   *   1 · la factura se guarda en el equipo en cada cambio (desde pintar()).
   *   2 · al recargar, si la sesión de la cajera sigue viva EN LA BASE, la
   *       caja vuelve sola, sin pedir la clave, con la factura tal cual.
   *   3 · si la sesión caducó, se pide entrar; la factura se recupera solo si
   *       entra LA MISMA cajera.
   *
   * 🔴 localStorage (no sessionStorage): sobrevive también a cerrar la pestaña
   *    por error o a un apagón. No lleva nada secreto, solo las líneas. Va con
   *    el id de la cajera y caduca a las 12 h: nadie ve una factura ajena.
   * 🔴 La sesión NO se da por buena en el navegador: se pregunta a la base
   *    (admin_renovar_sesion, SQL 79). Sin respuesta buena, se pide entrar.
   * 🔴 Cobro a medias: ver _cobroPendiente en abrirPago / confirmarCobro.
   * ════════════════════════════════════════════════════════════════════════ */
  /* 🔴 UNA CLAVE POR CAJERA. Con una sola clave compartida, la prueba cazó
   * que al entrar otra cajera (factura vacía) se BORRABA la factura que la
   * primera tenía guardada. Ahora cada una tiene la suya y nadie toca la
   * de otra. Las de más de 12 h se limpian al arrancar. */
  var FACTURA_PREFIJO = 'cm_pos_factura:';
  var FACTURA_MAX_MS = 12 * 60 * 60 * 1000;

  function claveFactura() { return FACTURA_PREFIJO + (_cajera && _cajera.id ? _cajera.id : ''); }

  function firmaVenta() { return JSON.stringify(lineasParaGuardar()); }

  function guardarFactura() {
    if (!_cajera || !_cajera.id) { return; }   // aún sin cajera: nada que guardar
    try {
      if (!_lineas.length && !_cobroPendiente) { localStorage.removeItem(claveFactura()); return; }
      localStorage.setItem(claveFactura(), JSON.stringify({
        v: 1, cajera: _cajera.id, t: Date.now(),
        lineas: _lineas, ultima: _lineas.indexOf(_ultimaLinea),
        peso: _ultimoPeso, cobro: _cobroPendiente
      }));
    } catch (e) { /* sin almacenamiento (modo privado): la caja sigue igual */ }
  }

  function limpiarFacturasViejas() {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(FACTURA_PREFIJO) !== 0) { continue; }
        var d = null;
        try { d = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { d = null; }
        if (!d || !(Date.now() - Number(d.t) < FACTURA_MAX_MS)) { localStorage.removeItem(k); }
      }
    } catch (e) { /* nada */ }
  }

  /* Devuelve cuántas líneas se recuperaron (0 si nada). */
  function recuperarFactura() {
    limpiarFacturasViejas();
    if (!_cajera || !_cajera.id) { return 0; }
    var d = null;
    try { d = JSON.parse(localStorage.getItem(claveFactura()) || 'null'); } catch (e) { d = null; }
    if (!d || d.v !== 1 || !Array.isArray(d.lineas)) { return 0; }
    if (!_cajera || d.cajera !== _cajera.id) { return 0; }          // es de otra cajera
    if (!(Date.now() - Number(d.t) < FACTURA_MAX_MS)) { return 0; } // demasiado vieja
    var buenas = d.lineas.filter(function (l) {
      return l && l.id && isFinite(Number(l.precio)) && Number(l.cantidad) > 0 && isFinite(Number(l.tasa));
    });
    _lineas = buenas;
    _ultimaLinea = (d.ultima >= 0 && buenas.length === d.lineas.length) ? (buenas[d.ultima] || null)
                                                                        : (buenas[buenas.length - 1] || null);
    _ultimoPeso = d.peso || null;
    _cobroPendiente = (d.cobro && d.cobro.id) ? d.cobro : null;
    return buenas.length;
  }

  async function reanudarSesion() {
    var s = (typeof getSession === 'function') ? getSession() : null;
    var v = (typeof _valeAdmin === 'function') ? _valeAdmin() : '';
    if (!s || !s.id || !v || typeof _SB_URL === 'undefined') { return; }
    if (typeof getRole === 'function' && !getRole(String(s.role || '').toLowerCase()).canUsePOS) { return; }
    var btn = $('pos-entrar');
    if (btn) { btn.disabled = true; btn.textContent = 'Recuperando la caja…'; }
    try {
      var res = await fetch(_SB_URL + '/rpc/admin_renovar_sesion', {
        method: 'POST', headers: _SB_HEADERS, body: JSON.stringify({ p_vale: v })
      });
      var j = null;
      try { j = JSON.parse(await res.text()); j = Array.isArray(j) ? j[0] : j; } catch (e2) { j = null; }
      if (!res.ok || !j || j.ok !== true) { return; }   // caducada o no válida: que entre
      _cajera = s;
      await arrancarCaja();
    } catch (e) {
      console.warn('[POS] no se pudo reanudar la sesión:', e && e.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
    }
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-38 · F5 = CAMBIAR LA CANTIDAD DEL ÚLTIMO ARTÍCULO (pedido del dueño)
   *   Si un cliente lleva 7 iguales, se escanea UNO, se pulsa F5, se escribe
   *   7 y Enter. Sin pasar la pistola 7 veces.
   *
   * «Último artículo» = el último ESCANEADO (el de la foto de la derecha),
   * aunque al repetirse se haya sumado a una línea de más arriba. Si esa
   * línea ya no está, se usa la última de la lista.
   *
   * 🔴 SOLO SUBE la cantidad. Bajarla sería quitar artículos sin la clave de
   *    administrador que exige la ✕ (POS-12): con F5 cualquiera borraría
   *    6 de 7 sin dejar rastro. Para bajar, la ✕ de siempre.
   * 🔴 La ventana enseña el total ANTES de aceptar («7 × RD$ 45 = RD$ 315»)
   *    para cazar un 70 tecleado por un 7 antes de que entre.
   * 🔴 Si con la ventana abierta se dispara la pistola, el código cae en este
   *    campo y su Enter lo aceptaría como cantidad: por eso solo valen 1 a 3
   *    cifras y un número largo se rechaza diciendo que parece un código.
   * 🔴 Los PESADOS no se tocan: su cantidad es el peso de la etiqueta.
   * ════════════════════════════════════════════════════════════════════════ */
  var CANT_MAX = 999;
  var _cant = null;   // { linea } mientras la ventana está abierta

  function lineaParaCantidad() {
    if (_ultimaLinea && _lineas.indexOf(_ultimaLinea) >= 0) { return _ultimaLinea; }
    return _lineas.length ? _lineas[_lineas.length - 1] : null;
  }

  function abrirCantidad() {
    var l = lineaParaCantidad();
    if (!l) { pitar(true); avisar('No hay artículos en la factura. Escanee uno primero.', 'error'); return; }
    if (l.esPeso) {
      pitar(true);
      avisar('«' + l.nombre + '» es un pesado: su cantidad es el peso de la etiqueta y no se cambia a mano.', 'error');
      return;
    }
    if (_limite.estado !== 'libre') { pitar(true); mostrarLimite(); return; }
    _cant = { linea: l };
    $('pos-cant-nombre').textContent = l.nombre;
    $('pos-cant-precio').textContent = 'RD$ ' + dinero(l.precio) + ' cada uno · ahora lleva ' + l.cantidad;
    var inp = $('pos-cant-num');
    inp.value = String(l.cantidad);
    $('pos-cant-error').hidden = true;
    calcularCantidad();
    $('pos-modal-cant').hidden = false;
    inp.focus();
    inp.select();   // escribir encima directamente, sin borrar antes
  }

  function cerrarCantidad() {
    _cant = null;
    $('pos-modal-cant').hidden = true;
    var e = $('pos-entrada'); if (e) { e.focus(); }
  }

  /* Devuelve el número, o NaN si no son de 1 a 3 cifras. */
  function leerCantidad() {
    var v = String($('pos-cant-num').value || '').trim();
    return /^\d{1,3}$/.test(v) ? parseInt(v, 10) : NaN;
  }

  function calcularCantidad() {
    if (!_cant) { return; }
    var n = leerCantidad(), el = $('pos-cant-total');
    el.textContent = (n >= 1)
      ? n + ' × RD$ ' + dinero(_cant.linea.precio) + ' = RD$ ' + dinero(n * _cant.linea.precio)
      : '—';
  }

  function errorCantidad(texto) {
    var err = $('pos-cant-error');
    err.textContent = texto;
    err.hidden = false;
    pitar(true);
    var inp = $('pos-cant-num'); inp.focus(); inp.select();
  }

  function confirmarCantidad() {
    if (!_cant) { return; }
    var l = _cant.linea;
    if (_lineas.indexOf(l) < 0) { cerrarCantidad(); return; }   // la línea ya no existe
    var bruto = String($('pos-cant-num').value || '').trim();
    var n = leerCantidad();
    if (/^\d{4,}$/.test(bruto)) {
      $('pos-cant-num').value = '';
      errorCantidad('Eso parece un código de barras. Escriba solo la cantidad (de 1 a ' + CANT_MAX + ').');
      return;
    }
    if (!(n >= 1 && n <= CANT_MAX)) {
      errorCantidad('Escriba una cantidad entera de 1 a ' + CANT_MAX + '.');
      return;
    }
    if (n < l.cantidad) {
      errorCantidad('Con F5 solo se puede subir la cantidad. Para bajarla, quite el artículo con la ✕ ' +
                    '(pide la clave de un administrador) y vuelva a escanearlo.');
      return;
    }
    l.cantidad = n;
    cerrarCantidad();
    pitar(false);
    pintar();
    avisar('«' + l.nombre + '» · cantidad ' + n, 'ok');
    comprobarLimite();
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-62 · DISEÑO NUEVO (estilo PriceSmart, colores Casa Mota · 16-dic)
   *   · F4 / botón rojo «Anular último artículo» (pide la clave de un
   *     administrador, igual que la ✕ y «Vaciar»).
   *   · Número de esta caja (1-4), guardado en ESTA computadora.
   *   · Último NCF emitido en esta computadora, en la barra de arriba.
   *   · «Buscar por nombre» en una ventana.
   *   · Teclado numérico en pantalla (listo para las pantallas táctiles).
   *   · «Salir»: cierra la sesión de la cajera (solo sin factura abierta).
   * ════════════════════════════════════════════════════════════════════════ */
  var CAJA_CLAVE = 'cm_pos_caja';
  var NCF_CLAVE  = 'cm_pos_ultimo_ncf';

  function cajaElegida() {
    try { return /^[1-4]$/.test(localStorage.getItem(CAJA_CLAVE) || ''); } catch (e) { return false; }
  }

  /* La base recibe «01»…«04» (mismo formato que el «01» de siempre). */
  function leerCaja() {
    var n = '';
    try { n = localStorage.getItem(CAJA_CLAVE) || ''; } catch (e) { n = ''; }
    if (/^[1-4]$/.test(n)) { _caja = '0' + n; }
    var el = $('pos-caja-num');
    if (el) { el.textContent = /^[1-4]$/.test(n) ? n : '—'; }
  }

  function abrirCaja(primera) {
    if (!primera && hayVentanaAbierta()) { return; }
    if (!primera && (_lineas.length || _cobroPendiente)) {
      pitar(true);
      avisar('Cobre o vacíe la factura antes de cambiar el número de caja.', 'error');
      return;
    }
    var m = $('pos-modal-caja');
    if (!m) { return; }
    var actual = '';
    try { actual = localStorage.getItem(CAJA_CLAVE) || ''; } catch (e) { actual = ''; }
    var bs = m.querySelectorAll('[data-caja]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].classList.toggle('pos-cajasel__btn--activa', bs[i].getAttribute('data-caja') === actual);
    }
    $('pos-caja-cancelar').hidden = !!primera;   // la primera vez hay que elegir
    m.dataset.primera = primera ? '1' : '';
    m.hidden = false;
    if (bs[0]) { bs[0].focus(); }
  }

  function cerrarCaja() {
    var m = $('pos-modal-caja');
    if (m) { m.hidden = true; }
    var e = $('pos-entrada'); if (e && !hayVentanaAbierta()) { e.focus(); }
  }

  function elegirCaja(n) {
    if (!/^[1-4]$/.test(String(n))) { return; }
    try { localStorage.setItem(CAJA_CLAVE, String(n)); } catch (e) { /* sin almacenamiento */ }
    _caja = '0' + n;
    leerCaja();
    cerrarCaja();
    avisar('Esta computadora es la Caja ' + n, 'ok');
  }

  function pintarUltimoNcf() {
    var el = $('pos-ultimo-ncf');
    if (!el) { return; }
    var v = '';
    try { v = localStorage.getItem(NCF_CLAVE) || ''; } catch (e) { v = ''; }
    el.textContent = v || '—';
  }

  function guardarUltimoNcf(ncf) {
    try { localStorage.setItem(NCF_CLAVE, String(ncf)); } catch (e) { /* nada */ }
    pintarUltimoNcf();
  }

  function abrirBuscar() {
    if (hayVentanaAbierta()) { return; }
    var m = $('pos-modal-buscar');
    if (!m) { return; }
    m.hidden = false;
    var q = $('pos-buscar');
    if (q) { q.focus(); q.select(); }
  }

  function cerrarBuscar() {
    var m = $('pos-modal-buscar');
    if (!m || m.hidden) { return; }
    m.hidden = true;
    var e = $('pos-entrada'); if (e && !hayVentanaAbierta()) { e.focus(); }
  }

  /* F4 · el último ESCANEADO (el mismo que usa F5). */
  function anularUltimo() {
    if (hayVentanaAbierta()) { return; }
    var l = lineaParaCantidad();
    if (!l) { pitar(true); avisar('No hay artículos en la factura.', 'error'); return; }
    pedirAutorizacion('quitar_articulo', _lineas.indexOf(l), true);
  }

  function salirCaja() {
    if (hayVentanaAbierta()) { return; }
    if (_lineas.length || _cobroPendiente) {
      pitar(true);
      avisar('Hay una factura abierta. Cóbrela o vacíela antes de salir.', 'error');
      return;
    }
    if (!window.confirm('¿Salir de la caja?\n\nSe cerrará la sesión de ' +
        (($('pos-cajera') && $('pos-cajera').textContent) || 'la cajera') + '.')) { return; }
    /* Igual que logout() del panel, pero vuelve a la pantalla de entrada de la
     * CAJA (logout() mandaría al login del panel). */
    try {
      var v = (typeof _valeAdmin === 'function') ? _valeAdmin() : '';
      if (v && typeof _SB_URL !== 'undefined') {
        fetch(_SB_URL + '/rpc/admin_cerrar_sesion', {
          method: 'POST', headers: _SB_HEADERS, body: JSON.stringify({ p_vale: v }), keepalive: true
        }).catch(function () {});
      }
    } catch (e) { /* sin red: el vale caduca solo */ }
    try { if (typeof _borrarValeAdmin === 'function') { _borrarValeAdmin(); } } catch (e) { /* nada */ }
    try { if (typeof clearSession === 'function') { clearSession(); } } catch (e) { /* nada */ }
    window.location.reload();
  }

  /* Teclado numérico: escribe en el campo de escaneo. «Intro» hace lo mismo
   * que el Enter de la pistola; «CANT.» lo mismo que F5. */
  function pulsarTecla(t) {
    if (hayVentanaAbierta()) { return; }
    var inp = $('pos-entrada');
    if (!inp) { return; }
    if (t === 'borrar')  { inp.value = inp.value.slice(0, -1); }
    else if (t === 'limpiar') { inp.value = ''; }
    else if (t === 'cant') { abrirCantidad(); }
    else if (t === 'intro') {
      var v = (inp.value || '').trim();
      inp.value = '';
      if (v) { procesar(v); }
    }
    else if (/^[0-9.]$/.test(t)) { inp.value += t; }
    if (!hayVentanaAbierta()) { inp.focus(); }
  }

  function montarDisenoNuevo() {
    on('pos-btn-anular', 'click', anularUltimo);
    on('pos-btn-buscar', 'click', abrirBuscar);
    on('pos-buscar-cerrar', 'click', cerrarBuscar);
    on('pos-btn-salir', 'click', salirCaja);
    on('pos-btn-caja', 'click', function () { abrirCaja(false); });
    on('pos-caja-cancelar', 'click', cerrarCaja);
    var mc = $('pos-modal-caja');
    if (mc) {
      mc.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-caja]');
        if (b) { elegirCaja(b.getAttribute('data-caja')); }
      });
      mc.addEventListener('keydown', function (ev) {
        if (/^[1-4]$/.test(ev.key)) { ev.preventDefault(); elegirCaja(ev.key); }
        if (ev.key === 'Escape' && !mc.dataset.primera) { ev.preventDefault(); cerrarCaja(); }
      });
    }
    var tk = $('pos-teclado');
    if (tk) {
      /* mousedown sin acción por defecto: el botón no le roba el foco al campo
       * de escaneo (la pistola sigue escribiendo donde debe). */
      tk.addEventListener('mousedown', function (ev) { if (ev.target.closest('[data-tecla]')) { ev.preventDefault(); } });
      tk.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-tecla]');
        if (b) { pulsarTecla(b.getAttribute('data-tecla')); }
      });
    }
  }

  function montarCantidad() {
    /* POS-51 · botón «Cantidad F5» de la barra verde: lo mismo que F5. Si no
     * se abre la ventana (sin artículos, pesado, límite), el foco vuelve a la
     * pistola para no perder la siguiente lectura. */
    on('pos-btn-cant', 'click', function () {
      if (hayVentanaAbierta()) { return; }
      abrirCantidad();
      if ($('pos-modal-cant').hidden && !hayVentanaAbierta()) { var e = $('pos-entrada'); if (e) { e.focus(); } }
    });
    on('pos-cant-cancelar', 'click', cerrarCantidad);
    on('pos-cant-aceptar', 'click', confirmarCantidad);
    on('pos-cant-num', 'input', calcularCantidad);
    on('pos-cant-num', 'keydown', function (ev) {
      if (ev.key === 'Enter')  { ev.preventDefault(); confirmarCantidad(); }
      if (ev.key === 'Escape') { ev.preventDefault(); cerrarCantidad(); }
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-44 · F3 = VERIFICADOR DE PRECIO (pedido del dueño)
   *   La cajera pulsa F3, dispara la pistola y ve la FOTO y el PRECIO del
   *   artículo SIN que entre en la factura. Puede verificar varios seguidos
   *   (cada lectura sustituye a la anterior) y cierra con Esc o con el botón
   *   para seguir facturando donde estaba.
   *
   * 🔴 NO TOCA LA FACTURA: no llama a anadir(), no cambia _lineas,
   *    _ultimaLinea ni la foto del «último producto», y no guarda nada.
   * 🔴 Reconoce los mismos códigos que la caja (identificar(): código, sin
   *    ceros, alternativo y báscula). Una etiqueta de báscula enseña además
   *    el peso y el importe de ESA etiqueta.
   * 🔴 Funciona también con el límite de ITBIS alcanzado: consultar no factura.
   * 🔴 El precio sale del catálogo cargado en la caja (el mismo que cobraría).
   * ════════════════════════════════════════════════════════════════════════ */
  function abrirVerificador() {
    $('pos-ver-res').innerHTML = '<p class="pos-ver__espera">Apunte la pistola al artículo y dispare…</p>';
    $('pos-modal-ver').hidden = false;
    var inp = $('pos-ver-cod');
    inp.value = '';
    inp.focus();
  }

  function cerrarVerificador() {
    $('pos-modal-ver').hidden = true;
    var e = $('pos-entrada'); if (e) { e.focus(); }
  }

  function verificarPrecio(codigo) {
    var v = String(codigo || '').trim();
    var res = $('pos-ver-res');
    if (!v) { return; }
    var r = identificar(v);
    if (!r.p) {
      pitar(true);
      res.innerHTML = '<p class="pos-ver__no">El código <b>' + esc(r.s) + '</b> no está en el catálogo.</p>';
      return;
    }
    var p = r.p;
    var precio = Number(p.price) || 0;
    var foto = p.image
      ? '<img src="' + esc(p.image) + '" alt="" class="pos-ver__img">'
      : '<div class="pos-ver__sinfoto">' + esc((p.name || '?').charAt(0)) + '</div>';
    var extra = '';
    if (r.esPeso) {
      extra = '<p class="pos-ver__peso">Esta etiqueta: ' + String(r.cantidad).replace('.', ',') + ' ' +
              esc(p.unit || 'lb') + ' = <b>RD$ ' + dinero(Math.round(precio * r.cantidad * 100) / 100) + '</b></p>';
    }
    var oferta = (Number(p.originalPrice) > precio)
      ? '<p class="pos-ver__antes">Antes RD$ ' + dinero(p.originalPrice) + '</p>' : '';
    var aviso = (precio <= 0) ? '<p class="pos-ver__no">Sin precio en el catálogo. Revise su ficha.</p>' : '';
    res.innerHTML =
      foto +
      '<div class="pos-ver__txt">' +
        '<p class="pos-ver__nombre">' + esc(p.name) + '</p>' +
        '<p class="pos-ver__precio">RD$ ' + dinero(precio) +
          (p.unit ? ' <small>/ ' + esc(p.unit) + '</small>' : '') + '</p>' +
        oferta + extra + aviso +
        '<p class="pos-ver__cod">Código ' + esc(r.s) + '</p>' +
      '</div>';
    pitar(precio <= 0);
  }

  /* POS-60 · Botón «Actualizar productos» (pedido del dueño, 16-dic).
   * Vuelve a leer el catálogo de la base SIN recargar la página, así no se
   * pierde la factura que se está escaneando. Las líneas ya escaneadas NO se
   * tocan (se quedan con el precio con que entraron); lo nuevo vale para lo
   * que se escanee después. Si falla la conexión, se queda el catálogo viejo. */
  var _refrescando = false;
  async function refrescarCatalogo() {
    if (_refrescando) { return; }
    if (hayVentanaAbierta()) { avisar('Cierre la ventana abierta antes de actualizar', 'error'); return; }
    _refrescando = true;
    var btn = $('pos-btn-refrescar');
    if (btn) { btn.disabled = true; btn.classList.add('pos-top__refrescar--girando'); }
    avisar('Actualizando productos…', 'info');
    try {
      var lista = await DB.getProducts({ full: true, costos: false });
      if (!lista || !lista.length) { throw new Error('lista vacía'); }
      // Cuántos cambiaron de precio, para informar de verdad
      var antes = {};
      for (var i = 0; i < _productos.length; i++) { antes[_productos[i].id] = _productos[i]; }
      var cambiados = 0, nuevos = 0;
      for (var j = 0; j < lista.length; j++) {
        var v = antes[lista[j].id];
        if (!v) { nuevos++; }
        else if (Number(v.price) !== Number(lista[j].price) || v.itbis_tasa !== lista[j].itbis_tasa ||
                 (v.barcode || '') !== (lista[j].barcode || '')) { cambiados++; }
      }
      _productos = lista;
      indexar();
      montarPromo();
      $('pos-total-articulos').textContent = _productos.length;
      var partes = [];
      if (cambiados) { partes.push(cambiados + (cambiados === 1 ? ' con cambios' : ' con cambios')); }
      if (nuevos)    { partes.push(nuevos + (nuevos === 1 ? ' nuevo' : ' nuevos')); }
      avisar('Productos actualizados: ' + _productos.length +
             (partes.length ? ' (' + partes.join(', ') + ')' : ' (ningún cambio)') +
             (_lineas.length ? '. La factura en curso se conserva.' : ''), 'ok');
    } catch (e) {
      avisar('No se pudo actualizar: revise la conexión. Se sigue con la lista anterior.', 'error');
    } finally {
      _refrescando = false;
      if (btn) { btn.disabled = false; btn.classList.remove('pos-top__refrescar--girando'); }
      var inp = $('pos-entrada'); if (inp && !hayVentanaAbierta()) { inp.focus(); }
    }
  }

  function montarVerificador() {
    on('pos-btn-refrescar', 'click', refrescarCatalogo);   // POS-60
    on('pos-btn-ver', 'click', function () { if (!hayVentanaAbierta()) { abrirVerificador(); } });
    on('pos-ver-cerrar', 'click', cerrarVerificador);
    on('pos-ver-cod', 'keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        var inp = $('pos-ver-cod');
        var v = inp.value;
        inp.value = '';               // listo para el siguiente artículo
        verificarPrecio(v);
      }
      if (ev.key === 'Escape') { ev.preventDefault(); cerrarVerificador(); }
    });
    /* Clic fuera del campo dentro de la ventana: el foco vuelve al campo,
     * para que la siguiente lectura de la pistola no se pierda. */
    on('pos-modal-ver', 'click', function (ev) {
      if (ev.target && ev.target.tagName !== 'BUTTON') { $('pos-ver-cod').focus(); }
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-14 · ATAJOS DE TECLADO (pedido del dueño: «más fácil que el ratón»)
   *   F9 → Procesar pago (hace lo mismo que el botón, con sus mismas reglas)
   *   F7 → Cierre de turno (POS-16: el dueño lo pidió en F7, no F6)
   * Solo con la caja abierta y sin otra ventana encima. Se anula la acción
   * propia del navegador (F7 activa la navegación con cursor en Chrome).
   * ════════════════════════════════════════════════════════════════════════ */
  function hayVentanaAbierta() {
    var ids = ['pos-modal-pago', 'pos-modal-aut', 'pos-modal-cierre', 'pos-limite', 'pos-modal-cant', 'pos-modal-ver', 'pos-modal-noenc',
               'pos-modal-buscar', 'pos-modal-caja'];   // POS-62
    for (var i = 0; i < ids.length; i++) { var e = $(ids[i]); if (e && !e.hidden) { return true; } }
    return false;
  }

  /* POS-29 · el dueño: una cajera pulsa F5 sin querer y se pierde la factura
   * y la sesión. Con la caja abierta se ANULA la recarga por teclado
   * (F5, Ctrl+R, Ctrl+F5, Ctrl+Shift+R). El botón de recargar del navegador
   * no se puede anular: para ése, si hay artículos, el navegador pregunta
   * antes de salir (beforeunload). */
  /* POS-30 · el dueño pide dejar LIBRE Ctrl+Shift+R: tres teclas a la vez no
   * se pulsan por error, y le sirve para actualizar la caja. */
  /* POS-38 · F5 SOLO (sin Ctrl) deja de ser «recargar» en la caja: ahora
   * abre «cambiar cantidad». Siguen anulados Ctrl+R y Ctrl+F5. */
  function esRecarga(ev) {
    var k = String(ev.key || '').toLowerCase();
    var ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && ev.shiftKey && k === 'r') { return false; }
    return ctrl && (k === 'r' || ev.key === 'F5');
  }

  function esF5Solo(ev) {
    return ev.key === 'F5' && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
  }

  function montarAntiRecarga() {
    document.addEventListener('keydown', function (ev) {
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }        // en la pantalla de entrada sí se puede
      if (esF5Solo(ev)) {
        ev.preventDefault();                       // F5 nunca recarga con la caja abierta
        ev.stopPropagation();
        if (ev.repeat) { return; }                 // tecla mantenida: una sola ventana
        if (hayVentanaAbierta()) { return; }
        abrirCantidad();
        return;
      }
      if (!esRecarga(ev)) { return; }
      ev.preventDefault();
      ev.stopPropagation();
      pitar(true);
      avisar('Recargar está desactivado en la caja para no perder la factura.', 'error');
    }, true);

    window.addEventListener('beforeunload', function (ev) {
      var caja = $('pos-caja');
      if (_abriendoCalc) { return; }   // POS-41 · abrir la calculadora no es salir
      if (window._cmSalidaForzada) { return; }   // POS-72 · sesión caducada: la factura ya se guardó
      if (!caja || caja.hidden || !_lineas.length) { return; }
      ev.preventDefault();
      ev.returnValue = '';   // Chrome muestra su aviso «¿Salir del sitio?»
      return '';
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-41 · CALCULADORA DE WINDOWS (botón de la barra verde o F1)
   * Se abre con el enlace del sistema «ms-calculator:» (Windows 10 y 11).
   * La primera vez Chrome pregunta «¿Abrir Calculadora?»: marcar «Permitir
   * siempre» y ya no vuelve a preguntar.
   * 🔴 Chrome puede tomar ese enlace como «salir de la página» y sacar el
   *    aviso «¿Salir del sitio?»: durante un instante se apaga ese aviso.
   *    La página NO se va (el enlace lo atiende Windows), y aunque se fuera,
   *    la factura está guardada (POS-40).
   * 🔴 F1 normalmente abre la Ayuda de Chrome en otra pestaña: se anula.
   * ════════════════════════════════════════════════════════════════════════ */
  var _abriendoCalc = false;

  function abrirCalculadora() {
    if (!/Windows/i.test(navigator.userAgent || '')) {
      pitar(true);
      avisar('La calculadora solo se puede abrir en un ordenador con Windows.', 'error');
      return;
    }
    _abriendoCalc = true;
    var a = document.createElement('a');
    a.href = 'ms-calculator:';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      _abriendoCalc = false;
      var e = $('pos-entrada');
      if (e && !hayVentanaAbierta()) { e.focus(); }
    }, 1500);
  }

  function montarAtajos() {
    montarAntiRecarga();
    on('pos-btn-calc', 'click', abrirCalculadora);
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'F1') { return; }
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }        // en la pantalla de entrada no
      ev.preventDefault();                         // que no abra la Ayuda de Chrome
      if (ev.repeat) { return; }
      abrirCalculadora();                          // también con el pago abierto (para el cambio)
    });
    /* POS-44 · F3 = verificador de precio. Se anula la búsqueda de Chrome.
     * Si el verificador ya está abierto, F3 lo cierra (vuelta a facturar). */
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'F3') { return; }
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }        // en la pantalla de entrada no
      ev.preventDefault();                         // que no abra «Buscar» de Chrome
      if (ev.repeat) { return; }
      if (!$('pos-modal-ver').hidden) { cerrarVerificador(); return; }
      if (hayVentanaAbierta()) { return; }
      abrirVerificador();
    });
    /* POS-62 · F4 = «Anular último artículo» (pide la clave de un administrador).
     * Alt+F4 sigue siendo de Windows (cerrar ventana): no se toca. */
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'F4' || ev.ctrlKey || ev.altKey || ev.metaKey) { return; }
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }
      ev.preventDefault();
      if (ev.repeat) { return; }
      anularUltimo();
    });
    /* POS-61 · F2 = «Actualizar productos» (pedido del dueño). Va en orden con
     * los botones de la barra: Actualizar F2 · Verificador F3 · Cantidad F5. */
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'F2' || ev.ctrlKey || ev.altKey || ev.metaKey) { return; }
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }        // en la pantalla de entrada no
      ev.preventDefault();
      if (ev.repeat) { return; }                   // tecla mantenida: una sola vez
      refrescarCatalogo();                         // ya avisa si hay una ventana abierta
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'F9' && ev.key !== 'F7') { return; }
      var caja = $('pos-caja');
      if (!caja || caja.hidden) { return; }        // aún en la pantalla de entrada
      ev.preventDefault();
      if (hayVentanaAbierta()) { return; }
      if (ev.key === 'F9') {
        var b = $('pos-cobrar');
        if (b && !b.disabled) { abrirPago(); }
        else { pitar(true); avisar(_lineas.length ? 'Esta caja no puede cobrar ahora.' : 'No hay artículos que cobrar.', 'error'); }
      } else {
        abrirCierre();
      }
    });
  }

  /* ════════════════════════════════════════════════════════════════════════
   * POS-14 · CIERRE DE TURNO (seguridad/75 · RPC pos_resumen_turno / pos_cerrar_turno)
   *
   * POS-15 · decisión del dueño: la caja pide SOLO el FONDO inicial (ya no
   * el efectivo contado). La BASE calcula totales y el EFECTIVO QUE DEBE HABER
   * EN CAJA (fondo + ventas en efectivo), lo GUARDA y lo devuelve; el
   * supervisor cuenta con la cajera. Aquí solo se muestra y se imprime.
   * 🔴 No se puede cerrar con una factura abierta: primero cobrarla o vaciarla.
   * 🔴 Impresión: ventana de impresión del navegador con un recibo de 80 mm
   *    (Epson TM-T88VII, confirmada por el dueño el 25-sep). Para imprimir sin la ventana, abrir la caja en Chrome
   *    con «--kiosk-printing» (ver el README).
   * ════════════════════════════════════════════════════════════════════════ */
  var _cierre = null;
  var _cierreDia = '';   // POS-66 · día que se está cerrando (para la confirmación)
  var MENSAJES_CIERRE = {
    SIN_VENTAS:        'No hay ventas en este turno: no hay nada que cerrar.',
    FONDO_INVALIDO:    'El fondo de caja no es válido.',
    SESION_INVALIDA:   'Su sesión no es válida. Salga y vuelva a entrar a la caja.',
    SESION_CADUCADA:   'Su sesión caducó. Salga y vuelva a entrar a la caja.',
    CUENTA_DESACTIVADA:'Su usuario está desactivado.'
  };

  async function rpcCierre(nombre, cuerpo) {
    var res = await fetch(_SB_URL + '/rpc/' + nombre, {
      method: 'POST', headers: _SB_HEADERS, body: JSON.stringify(cuerpo)
    });
    var txt = await res.text();
    if (res.status === 404 || txt.indexOf('PGRST202') >= 0) {
      throw new Error('Falta ejecutar seguridad/75-cierre-de-turno.sql en Supabase.');
    }
    if (!res.ok) {
      for (var k in MENSAJES_CIERRE) { if (txt.indexOf(k) >= 0) { throw new Error(MENSAJES_CIERRE[k]); } }
      throw new Error('La base respondió con un error (HTTP ' + res.status + ').');
    }
    var j = JSON.parse(txt);
    return Array.isArray(j) ? j[0] : j;
  }

  function montarCierre() {
    on('pos-btn-cierre', 'click', abrirCierre);
    on('pos-cierre-cancelar', 'click', cerrarVentanaCierre);
    on('pos-cierre-aceptar', 'click', confirmarCierre);
    on('pos-cierre-listo', 'click', cerrarVentanaCierre);
    on('pos-cierre-siguiente', 'click', abrirCierre);   // POS-66 · siguiente día pendiente / hoy
    on('pos-cierre-imprimir', 'click', function () { if (_cierre) { imprimirCierre(_cierre); } });
    on('pos-cierre-fondo', 'keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); confirmarCierre(); }
    });
  }

  async function abrirCierre() {
    if (_lineas.length) {
      pitar(true);
      avisar('Hay una factura abierta. Cóbrela o vacíela antes de cerrar el turno.', 'error');
      return;
    }
    _cierre = null;
    $('pos-cierre-paso1').hidden = false;
    $('pos-cierre-paso2').hidden = true;
    $('pos-cierre-error').hidden = true;
    $('pos-cierre-fondo').value = '';
    $('pos-cierre-aceptar').disabled = true;
    var nombre = _cajera ? [_cajera.firstName, _cajera.lastName].filter(Boolean).join(' ') || _cajera.email : '—';
    $('pos-cierre-quien').textContent = 'Cajera: ' + nombre + ' · Caja ' + _caja;
    $('pos-cierre-resumen').textContent = 'Cargando las ventas del turno…';
    $('pos-modal-cierre').hidden = false;
    try {
      var r = await rpcCierre('pos_resumen_turno', { p_vale: (typeof _valeAdmin === 'function') ? _valeAdmin() : '' });
      var n = Number(r.ventas) || 0, an = Number(r.anuladas) || 0;
      /* POS-65 · (seguridad/127) el cierre es SOLO del día. Si la cajera tiene
       * ventas de días anteriores sin cerrar, NO entran: se avisa y se consultan
       * en el panel (Ventas POS). */
      var pend = r.pendientes && Number(r.pendientes.ventas) > 0 ? r.pendientes : null;
      var avisoPend;
      if (r.pendiente) {
        /* POS-66 · (seguridad/128, opción A del dueño) hay días sin cerrar: la
         * base devuelve el MÁS ANTIGUO. Se cierra aparte, con su fondo y su
         * recibo; después el siguiente y al final el de hoy. */
        var nd = Number(r.dias_pendientes) || 1;
        avisoPend = '<p class="pos-cierre__pend">⚠️ <b>Día sin cerrar: ' + esc(r.dia) + '</b>' +
          (nd > 1 ? ' (1 de ' + nd + ' días pendientes)' : '') +
          '. Se cierra aparte: escriba el fondo con que empezó <b>ese día</b>. ' +
          'Después se cierra ' + (nd > 1 ? 'el siguiente día pendiente' : 'el día de hoy') + '.</p>';
      } else {
        avisoPend = pend
          ? '<p class="pos-cierre__pend">⚠️ Tiene <b>' + Number(pend.ventas) + (Number(pend.ventas) === 1 ? ' venta' : ' ventas') +
            '</b> de días anteriores sin cerrar (RD$ ' + dinero(pend.total) +
            (pend.primero ? ', del ' + esc(pend.primero) + (pend.ultimo && pend.ultimo !== pend.primero ? ' al ' + esc(pend.ultimo) : '') : '') +
            '). <b>No entran en este cierre</b>: avísele al administrador.</p>'
          : '';
      }
      _cierreDia = r.dia || '';
      if (!n && !an) {
        $('pos-cierre-resumen').innerHTML = esc(r.dia ? 'No hay ventas hoy (' + r.dia + '): no hay nada que cerrar.' : MENSAJES_CIERRE.SIN_VENTAS) + avisoPend;
        return;
      }
      $('pos-cierre-resumen').innerHTML =
        (r.dia ? '<div class="f"><span>Día</span><b>' + esc(r.dia) + (r.pendiente ? ' (pendiente)' : '') + '</b></div>' : '') +
        '<div class="f"><span>Ventas del turno</span><b>' + n + '</b></div>' +
        (an ? '<div class="f"><span>Anuladas (no suman)</span><b>' + an + '</b></div>' : '') +
        '<div class="f"><span>Total vendido</span><b>RD$ ' + dinero(r.total) + '</b></div>' +
        '<div class="f"><span>En efectivo</span><b>RD$ ' + dinero(r.efectivo) + '</b></div>' +
        avisoPend;
      $('pos-cierre-aceptar').disabled = false;
      $('pos-cierre-fondo').focus();
    } catch (e) {
      $('pos-cierre-resumen').textContent = e && e.message ? e.message : String(e);
    }
  }

  function cerrarVentanaCierre() {
    $('pos-modal-cierre').hidden = true;
    var e = $('pos-entrada'); if (e) { e.focus(); }
  }

  async function confirmarCierre() {
    var btn = $('pos-cierre-aceptar');
    if (btn.disabled) { return; }
    var err = $('pos-cierre-error');
    var fondoTxt = String($('pos-cierre-fondo').value || '').trim();
    var fondo = fondoTxt === '' ? 0 : Number(fondoTxt);
    if (!isFinite(fondo) || fondo < 0) {
      err.textContent = MENSAJES_CIERRE.FONDO_INVALIDO; err.hidden = false; return;
    }
    if (!window.confirm('¿Cerrar el turno' + (_cierreDia ? ' del ' + _cierreDia : '') +
                        ' con un fondo inicial de RD$ ' + dinero(fondo) + '?\n' +
                        'Después de cerrarlo no se puede cambiar.')) { return; }
    btn.disabled = true; btn.textContent = 'Cerrando…'; err.hidden = true;
    try {
      var r = await rpcCierre('pos_cerrar_turno', {
        p_vale: (typeof _valeAdmin === 'function') ? _valeAdmin() : '',
        p_caja: _caja, p_fondo: Math.round(fondo * 100) / 100
      });
      _cierre = r;
      mostrarResultadoCierre(r);
      imprimirCierre(r);
    } catch (e) {
      err.textContent = e && e.message ? e.message : String(e);
      err.hidden = false; pitar(true);
    } finally {
      btn.disabled = false; btn.textContent = 'Cerrar turno';
    }
  }

  function filasCierre(r) {
    function f(a, b, fuerte) { return '<div class="f' + (fuerte ? ' g' : '') + '"><span>' + a + '</span><b>' + b + '</b></div>'; }
    var tk = (r.primer_ticket !== null && r.primer_ticket !== undefined)
      ? String(r.primer_ticket).padStart(6, '0') + ' a ' + String(r.ultimo_ticket).padStart(6, '0') : '—';
    // POS-65 · el día del cierre (los 10 primeros caracteres de «hasta»: DD/MM/YYYY)
    var dia = String(r.hasta || '').slice(0, 10);
    return (dia ? f('Día', esc(dia), true) : '') +
           f('Desde', esc(r.desde || '—')) + f('Hasta', esc(r.hasta)) +
           f('Tickets', tk) + f('Ventas', esc(r.ventas)) +
           (Number(r.anuladas) ? f('Anuladas (no suman)', esc(r.anuladas) + ' · RD$ ' + dinero(r.anulado_total)) : '') +
           '<hr>' +
           f('Efectivo', 'RD$ ' + dinero(r.efectivo)) +
           f('Tarjeta', 'RD$ ' + dinero(r.tarjeta)) +
           f('Transferencia', 'RD$ ' + dinero(r.transferencia)) +
           f('TOTAL VENDIDO', 'RD$ ' + dinero(r.total), true) +
           f('ITBIS incluido', 'RD$ ' + dinero(r.itbis)) +
           '<hr>' +
           f('Fondo inicial', 'RD$ ' + dinero(r.fondo)) +
           f('+ Ventas en efectivo', 'RD$ ' + dinero(r.efectivo)) +
           f('= Efectivo que debe haber en caja', 'RD$ ' + dinero(r.esperado), true);
  }

  function mostrarResultadoCierre(r) {
    $('pos-cierre-veredicto').innerHTML = 'Efectivo que debe haber en caja<big>RD$ ' + dinero(r.esperado) + '</big>';
    $('pos-cierre-tabla').innerHTML = filasCierre(r);
    $('pos-cierre-paso1').hidden = true;
    $('pos-cierre-paso2').hidden = false;
    /* POS-66 · se cerró un día pendiente: botón para seguir con el siguiente
     * (o con el de hoy). Sin el SQL 128, `pendiente` no viene y no sale. */
    var sig = $('pos-cierre-siguiente');
    if (sig) {
      var q = Number(r.quedan) || 0;
      sig.hidden = !r.pendiente;
      sig.textContent = q > 0
        ? 'Cerrar el siguiente día pendiente (quedan ' + q + ')'
        : 'Cerrar ahora el día de hoy';
    }
    $('pos-cierre-imprimir').focus();
  }

  function imprimirCierre(r) {
    $('pos-recibo').innerHTML =
      '<h1>SUPERMERCADO CASA MOTA</h1>' +
      '<div class="c">CIERRE DE TURNO Nº ' + esc(String(r.cierre).padStart(5, '0')) + '</div>' +
      '<div class="c">Cajera: ' + esc(r.cajera) + ' · Caja ' + esc(r.caja) + '</div>' +
      '<hr>' + filasCierre(r) + '<hr>' +
      '<div class="f"><span>Efectivo contado:</span><b>RD$ ____________</b></div>' +
      '<div class="firma">Firma cajera</div>' +
      '<div class="firma">Firma supervisor</div>';
    try { window.print(); } catch (e) { console.error('[POS] impresión:', e); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* Se expone solo lo que hace falta verificar desde un arnés. */
  window.CasaMotaPOS = {
    descifrarBascula: descifrarBascula,
    _procesar:        function (c) { procesar(c); },
    _anadir:          function (p) { anadir(p, 1, false); },
    desglosar:        desglosar,
    _totales:         totales,
    _lineas:          function () { return _lineas; },
    _ofertas:         listarOfertas,
    _intercalar:      intercalar,
    _mostrarPieza:    function (n) { _iOferta = n; pintarOferta(); },
    _limite:          {
      estado:     function () { return _limite.estado; },
      fijar:      function (valor, acumulado) {
                    _limite.valor = valor; _limite.acumulado = acumulado || 0;
                    _limite.estado = 'libre'; comprobarLimite();
                  },
      trasCobrar: trasCobrar,
      aplicar:    aplicarEstado
    },
    /* B4 · para el arnés */
    _cobro: {
      abrir:      abrirPago,
      forma:      elegirForma,
      confirmar:  confirmarCobro,
      lineas:     lineasParaGuardar,
      idCobro:    function () { return _idCobro; },
      abrirCierre: abrirCierre,
      confirmarCierre: confirmarCierre,
      pedirAut:   pedirAutorizacion,
      confirmarAut: confirmarAutorizacion,
      anadirPrueba: function (p, c, peso) { anadir(p, c, peso); },
      abrirCantidad: abrirCantidad,
      confirmarCantidad: confirmarCantidad,
      ticket:     function () { return _ultimoTicket; },
      reimprimir: reimprimir,
      pintarTicket: function (d, copia) { $('pos-recibo').innerHTML = htmlTicket(d, copia); }
    }
  };
})();
