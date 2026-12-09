/**
 * SUPERMERCADO CASA MOTA — LOCATION.JS
 * Modal "¿Dónde llevamos tu pedido?" — GPS + Nominatim reverse geocoding
 * Guard de checkout — bloquea confirmación si no hay dirección
 *
 * 589 · ZONA DE ENTREGA (pedido del dueño 05-dic): solo se entrega dentro del
 *   municipio de Hato Mayor del Rey y cuenta el PUNTO DE ENTREGA, no dónde
 *   está el teléfono.
 *   · El modal tiene un mapa (Leaflet, vendor/leaflet-1.9.4) con la línea del
 *     municipio. Marcar el punto es OBLIGATORIO: tocando el mapa, arrastrando
 *     el punto o con «Detectar mi ubicación». Debajo dice si está dentro o
 *     fuera de la zona.
 *   · Al confirmar el pedido: sin punto, o con el punto FUERA del municipio,
 *     NO se crea el pedido; se abre este modal con el motivo.
 *   · En «Mi ubicación» (sin pedido de por medio) se puede guardar un punto
 *     fuera, con aviso: el pedido se frena al confirmar.
 *   · Si el límite del municipio no carga (fallo de red), no se bloquea: no se
 *     pierde una venta por eso.
 *   Comprobación en la tienda (no en la base): para clientes normales basta.
 *
 * Depende de: api.js (DB, _SB_URL, _SB_HEADERS), auth.v33.js (getClientSession, setClientSession),
 *             js/zona-entrega.js (ZonaEntrega)
 */

// ═══════════════════════════════════════════════════════════════════════════════
//  ESTADO
// ═══════════════════════════════════════════════════════════════════════════════

let _gpsModalCallback   = null;   // función a llamar cuando el usuario confirme
let _gpsDetectedLat     = null;
let _gpsDetectedLng     = null;
let _gpsDetectedAddress = '';
let _gpsDetectedCity    = '';

// 589 · mapa del punto de entrega
let _locMapa = null, _locMarca = null, _locCapaZona = null, _locLeafletProm = null;

// 591 · GPS que NUNCA se queda «Obteniendo tu ubicación…» para siempre.
//   El tiempo de espera del navegador no corre mientras el teléfono pregunta
//   el permiso, y en algunos iPhone (o en la app sin permiso declarado) el GPS
//   no contesta nunca. Ahora hay un reloj PROPIO: a los 20 s se para, se avisa
//   y el cliente marca el punto tocando el mapa (el pedido no se pierde).
//   Se toma primero una posición aproximada (wifi/antenas) y se afina con el
//   GPS: sirve la primera con precisión ≤ 60 m o la mejor a los 9 s.
const LOC_GPS = { espera: 15000, buena: 9000, precisa: 60, aviso: 5000, nominatim: 8000, dudosa: 150 };
let _locGpsIntento = 0;     // cada intento tiene su número: los viejos se ignoran
let _locGpsWatch   = null;
let _locGpsTimers  = [];

// ═══════════════════════════════════════════════════════════════════════════════
//  TELÉFONO — máscara 809-696-1013
// ═══════════════════════════════════════════════════════════════════════════════
// El formateo real vive en api.js (fmtPhoneDO) para que la tienda y el panel
// usen exactamente la misma regla. Aquí solo se envuelve por si api.js aún no
// ha cargado, y se engancha la máscara al <input type="tel"> del modal.

const _locFmtTel = v =>
  (typeof fmtPhoneDO === 'function') ? fmtPhoneDO(v) : String(v || '').trim();

const _locFmtTelParcial = v =>
  (typeof fmtPhoneDOPartial === 'function') ? fmtPhoneDOPartial(v) : String(v || '');

/** Inserta los guiones mientras el cliente escribe. Solo reformatea cuando el
 *  cursor está al final, para no hacerlo saltar si edita en medio del número. */
function _locBindPhoneMask(input) {
  if (!input || input._telMaskBound) return;
  input._telMaskBound = true;
  input.setAttribute('inputmode', 'numeric');
  input.setAttribute('maxlength', '12');          // 809-696-1013
  input.addEventListener('input', () => {
    const alFinal = input.selectionStart === input.value.length;
    const nuevo   = _locFmtTelParcial(input.value);
    if (nuevo !== input.value && alFinal) {
      input.value = nuevo;
      try { input.setSelectionRange(nuevo.length, nuevo.length); } catch (e) {}
    }
  });
  input.addEventListener('blur', () => { input.value = _locFmtTelParcial(input.value); });
}

// ═══════════════════════════════════════════════════════════════════════════════
//  API PÚBLICA
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Muestra el modal de dirección.
 * @param {function} onConfirm — llamada cuando el usuario guarda la dirección
 * @param {boolean}  forceOpen — si true, no comprueba si ya tiene dirección
 */
function openLocationModal(onConfirm, forceOpen = false) {
  _locGpsIntento++; _locGpsParar();   // 591 · un GPS de antes no pisa este
  _gpsModalCallback = onConfirm || null;
  _gpsDetectedLat   = null;
  _gpsDetectedLng   = null;

  // Pre-rellenar con dirección actual si existe
  const client = (typeof getClientSession === 'function') ? getClientSession() : null;
  const existingAddress = (client && client.address) ? client.address : '';
  const existingCity    = (client && client.city)    ? client.city    : '';
  const existingPhone   = (client && client.phone)   ? client.phone   : '';

  const modal = document.getElementById('locationModal');
  if (!modal) { console.warn('[location.js] #locationModal no encontrado'); return; }

  // Resetear estado del modal
  _locSetStep('idle');

  // Pre-rellenar campos
  const addrInput  = document.getElementById('locAddressInput');
  const cityInput  = document.getElementById('locCityInput');
  const phoneInput = document.getElementById('locPhoneInput');
  if (addrInput)  addrInput.value  = existingAddress;
  if (cityInput)  cityInput.value  = existingCity;
  // El teléfono se muestra SIEMPRE con guiones, aunque en la BD esté sin ellos
  if (phoneInput) {
    phoneInput.value = _locFmtTel(existingPhone);
    _locBindPhoneMask(phoneInput);
  }

  // 589 · punto guardado (si lo hay); si no, el cliente debe marcarlo
  if (client && _locNum(client.locLat) !== null && _locNum(client.locLng) !== null) {
    _gpsDetectedLat = _locNum(client.locLat);
    _gpsDetectedLng = _locNum(client.locLng);
  }
  _locHideError();
  const usar = document.getElementById('locUsarDirBtn');
  if (usar) usar.hidden = true;

  // Mostrar modal
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  // 589 · mapa con la zona (se carga al abrir: la tienda no paga Leaflet si no se usa)
  _locIniciarMapa();
}

/** Cierra el modal sin guardar */
function closeLocationModal() {
  const modal = document.getElementById('locationModal');
  if (modal) modal.classList.add('hidden');
  // si el pago sigue abierto debajo, la página sigue bloqueada
  const chk = document.getElementById('checkoutModal');
  document.body.style.overflow = (chk && !chk.classList.contains('hidden')) ? 'hidden' : '';
  _gpsModalCallback = null;
  _locGpsIntento++; _locGpsParar();   // 591 · se deja de escuchar el GPS
}

/**
 * Guard de checkout: si el cliente no tiene dirección, abre el modal primero.
 * Si ya tiene dirección, ejecuta onProceed directamente.
 * @param {function} onProceed — función a ejecutar cuando la dirección esté lista
 */
function requireAddressBeforeCheckout(onProceed) {
  const client = (typeof getClientSession === 'function') ? getClientSession() : null;
  const hasAddress = client && client.address && client.address.trim().length > 2;

  if (hasAddress) {
    // Ya tiene dirección — proceder directamente
    if (typeof onProceed === 'function') onProceed();
  } else {
    // Sin dirección — mostrar modal GPS primero
    openLocationModal(() => {
      // Después de guardar la dirección, proceder
      if (typeof onProceed === 'function') onProceed();
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  PASO 1 — DETECTAR GPS
// ═══════════════════════════════════════════════════════════════════════════════

function _locEstadoGps(txt) {
  const el = document.getElementById('locStatusText');
  if (el) el.textContent = txt;
}

function _locGpsParar() {
  if (_locGpsWatch !== null && navigator.geolocation) {
    try { navigator.geolocation.clearWatch(_locGpsWatch); } catch (e) {}
  }
  _locGpsWatch = null;
  _locGpsTimers.forEach(clearTimeout);
  _locGpsTimers = [];
}

/* 'granted' | 'prompt' | 'denied' | 'desconocido' (sin esperar más de 1.5 s) */
async function _locPermisoGps() {
  try {
    if (!navigator.permissions || !navigator.permissions.query) return 'desconocido';
    const r = await Promise.race([
      navigator.permissions.query({ name: 'geolocation' }),
      new Promise(ok => setTimeout(() => ok(null), 1500)),
    ]);
    return (r && r.state) ? r.state : 'desconocido';
  } catch (e) { return 'desconocido'; }
}

/* En la app (Capacitor) se usa el GPS nativo si el plugin está instalado */
/* 592 · Dónde corre la tienda: app de iPhone, Safari de iPhone, Android u ordenador */
function _locEntorno() {
  let app = false;
  try { app = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); } catch (e) {}
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return { app, ios, android: /Android/i.test(ua) };
}

/* 592 · «Cancelar» bajo el spinner: el cliente no se queda esperando */
function locCancelarGPS() {
  _locGpsIntento++;
  _locGpsParar();
  _locSetStep('manual');
  _locShowError('Búsqueda cancelada. Toca en el mapa el lugar de entrega o arrastra el punto.');
  document.getElementById('locMapWrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function _locGpsNativo() {
  try {
    const C = window.Capacitor;
    return (C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.Geolocation)
      ? C.Plugins.Geolocation : null;
  } catch (e) { return null; }
}

/* 591 · Lee el GPS. Resuelve { lat, lng, acc } o rechaza { code }:
 *   1 = sin permiso · 2 = no disponible · 3 = se acabó el tiempo.
 * Pase lo que pase, termina como mucho a los LOC_GPS.espera ms. */
function _locLeerGps(intento) {
  return new Promise((resolver, rechazar) => {
    let mejor = null, fin = false, respondio = false;   // 592 · ¿el teléfono contestó algo?
    const terminar = (ok, v) => {
      if (fin) return;
      fin = true;
      _locGpsParar();
      ok ? resolver(v) : rechazar(v);
    };
    const tomar = pos => {
      if (fin || intento !== _locGpsIntento) return;
      respondio = true;
      const c = pos && pos.coords;
      if (!c) return;
      const p = { lat: Number(c.latitude), lng: Number(c.longitude), acc: Number(c.accuracy) || null };
      if (_locNum(p.lat) === null || _locNum(p.lng) === null) return;
      if (!mejor || (p.acc || 1e9) < (mejor.acc || 1e9)) mejor = p;
      if (mejor.acc !== null && mejor.acc <= LOC_GPS.precisa) terminar(true, mejor);
    };
    const fallo = err => {
      respondio = true;
      if (err && err.code === 1) terminar(false, { code: 1 });
      // 2 y 3: se sigue esperando hasta el límite (el GPS puede tardar en coger señal)
    };
    _locGpsTimers.push(setTimeout(() => { if (mejor) terminar(true, mejor); }, LOC_GPS.buena));
    // 592 · code 4 = el teléfono no contestó NADA (ni pidió permiso): suele ser
    // la ubicación apagada para Safari o la app sin permiso de ubicación
    _locGpsTimers.push(setTimeout(() => terminar(!!mejor, mejor || { code: respondio ? 3 : 4 }), LOC_GPS.espera));

    const nat = _locGpsNativo();
    if (nat) {
      (async () => {
        try {
          if (nat.requestPermissions) {
            const pr = await nat.requestPermissions();
            if (pr && pr.location === 'denied') return terminar(false, { code: 1 });
          }
          tomar(await nat.getCurrentPosition({ enableHighAccuracy: true, timeout: LOC_GPS.espera - 2000, maximumAge: 30000 }));
          if (mejor) terminar(true, mejor);
        } catch (e) {
          const m = String((e && (e.message || e)) || '').toLowerCase();
          if (m.includes('denied') || m.includes('permission')) terminar(false, { code: 1 });
        }
      })();
      return;
    }
    if (!navigator.geolocation) return terminar(false, { code: 2 });
    try {
      // GPS fino (sigue mandando posiciones hasta que se para)
      _locGpsWatch = navigator.geolocation.watchPosition(tomar, fallo,
        { enableHighAccuracy: true, timeout: LOC_GPS.espera, maximumAge: 30000 });
      // aproximada y rápida (wifi / antenas) por si el GPS fino tarda
      navigator.geolocation.getCurrentPosition(tomar, fallo,
        { enableHighAccuracy: false, timeout: LOC_GPS.espera, maximumAge: 60000 });
    } catch (e) { terminar(false, { code: 2 }); }
  });
}

async function locRequestGPS() {
  const intento = ++_locGpsIntento;
  _locGpsParar();
  _locHideError();
  if (!navigator.geolocation && !_locGpsNativo()) {
    _onGPSError({ code: 2 });
    return;
  }
  _locSetStep('loading');
  _locEstadoGps('Obteniendo tu ubicación…');

  // Si el permiso ya está negado, se dice al momento (sin esperar 20 s)
  if (!_locGpsNativo() && await _locPermisoGps() === 'denied') {
    if (intento === _locGpsIntento) _onGPSError({ code: 1 });
    return;
  }
  if (intento !== _locGpsIntento) return;
  _locGpsTimers.push(setTimeout(() => {
    if (intento === _locGpsIntento) _locEstadoGps('Buscando la señal del GPS… Si el teléfono pregunta, pulsa «Permitir».');
  }, LOC_GPS.aviso));

  try {
    const p = await _locLeerGps(intento);
    if (intento !== _locGpsIntento) return;
    await _onGPSSuccess(p, intento);
  } catch (err) {
    if (intento !== _locGpsIntento) return;
    _onGPSError(err);
  }
}

/* 591 · Dirección de un punto (OpenStreetMap). Como mucho LOC_GPS.nominatim ms. */
async function _locDireccionDe(lat, lng) {
  const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), LOC_GPS.nominatim) : null;
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1`,
      { headers: { 'Accept-Language': 'es' }, signal: ctrl ? ctrl.signal : undefined }
    );
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const a = data.address || {};
    const road   = a.road || a.pedestrian || a.footway || a.street || '';
    const barrio = a.suburb || a.neighbourhood || a.quarter || '';
    const partes = [];
    if (road)   partes.push(road + (a.house_number ? ' #' + a.house_number : ''));
    if (barrio) partes.push(barrio);
    const direccion = partes.join(', ') || String(data.display_name || '').split(',').slice(0, 2).join(',').trim();
    const ciudad = a.city || a.town || a.village || a.municipality || a.county || a.state || '';
    return { direccion, ciudad };
  } finally { if (t) clearTimeout(t); }
}

/* p = { lat, lng, acc } · 591: el punto se marca en el mapa PRIMERO; la
 * dirección escrita llega después (y si no llega, el punto ya está puesto). */
async function _onGPSSuccess(p, intento) {
  const lat = p.lat, lng = p.lng;
  _locShowMap(lat, lng);
  _gpsDetectedAddress = '';
  _gpsDetectedCity    = '';
  const usar = document.getElementById('locUsarDirBtn');
  if (usar) usar.hidden = true;
  _locSetStep('loading');
  _locEstadoGps('Ubicación detectada. Buscando la dirección…');

  let dir = null;
  try { dir = await _locDireccionDe(lat, lng); } catch (e) { dir = null; }
  if (intento !== undefined && intento !== _locGpsIntento) return;
  _locSetStep('detected');

  const avisos = [];
  if (dir && dir.direccion) {
    _gpsDetectedAddress = dir.direccion;
    _gpsDetectedCity    = dir.ciudad || '';
    const addrInput = document.getElementById('locAddressInput');
    const cityInput = document.getElementById('locCityInput');
    if (addrInput) addrInput.value = dir.direccion;
    if (cityInput && dir.ciudad) cityInput.value = dir.ciudad;
  } else {
    avisos.push('Tu punto quedó marcado en el mapa, pero no encontramos el nombre de la calle: escribe la dirección.');
  }
  if (p.acc && p.acc > LOC_GPS.dudosa) {
    avisos.push(`El GPS solo da una precisión de unos ${Math.round(p.acc)} m: revisa que el punto esté en el lugar de entrega y arrástralo si hace falta.`);
  }
  if (avisos.length) _locShowError(avisos.join(' '));
  else _locHideError();
}

function _onGPSError(err) {
  _locGpsParar();
  _locSetStep('manual');   // el botón vuelve a salir para intentarlo otra vez
  const E = _locEntorno();
  // 592 · cómo activar la ubicación según el teléfono
  const ajustes = E.app && E.ios
    ? 'Para usar el GPS: Ajustes › Casa Mota › Ubicación › «Al usar la app».'
    : E.ios
      ? 'Para usar el GPS: Ajustes › Privacidad y seguridad › Localización (activada) › Sitios web de Safari › «Al usar la app».'
      : E.android
        ? 'Para usar el GPS: activa la Ubicación del teléfono y permite la ubicación para este sitio en el navegador.'
        : 'Para usar el GPS: permite la ubicación para este sitio en el navegador.';
  const msgs = {
    1: `No diste permiso de ubicación. Toca en el mapa el lugar de entrega. ${ajustes}`,
    2: 'Este teléfono no deja leer el GPS. Toca en el mapa el lugar de entrega o arrastra el punto.',
    3: 'No pudimos leer el GPS de tu teléfono (sin señal o tardó demasiado). Toca en el mapa el lugar de entrega o arrastra el punto. También puedes volver a intentarlo.',
    // 592 · en la app de iPhone sin permiso declarado no existe «Ajustes › Casa Mota › Ubicación»:
    // no se manda al cliente a buscar algo que no está
    4: E.app && E.ios
      ? 'No pudimos leer el GPS. Toca en el mapa el lugar de entrega o arrastra el punto hasta tu casa.'
      : `Tu teléfono no respondió a la petición de ubicación. Toca en el mapa el lugar de entrega o arrastra el punto. ${ajustes}`,
  };
  _locShowError(msgs[err && err.code] || msgs[3]);
  document.getElementById('locMapWrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ═══════════════════════════════════════════════════════════════════════════════
//  PASO 2 — GUARDAR DIRECCIÓN
// ═══════════════════════════════════════════════════════════════════════════════

async function locConfirmAddress() {
  const addrInput  = document.getElementById('locAddressInput');
  const cityInput  = document.getElementById('locCityInput');
  const phoneInput = document.getElementById('locPhoneInput');
  const address    = (addrInput?.value  || '').trim();
  const city       = (cityInput?.value  || '').trim();
  // Normalizado a 809-696-1013 ANTES de guardar: así el panel nunca recibe
  // números pegados como "8096961013" (era el caso hasta el build 367).
  const phone      = _locFmtTel(phoneInput?.value || '');

  if (!address || address.length < 4) {
    _locShowError('Por favor ingresa una dirección válida (mínimo 4 caracteres).');
    addrInput?.focus();
    return;
  }

  // 589 · el punto de entrega en el mapa es OBLIGATORIO
  if (_locNum(_gpsDetectedLat) === null || _locNum(_gpsDetectedLng) === null) {
    _locShowError('Marca en el mapa el punto donde entregamos tu pedido: toca el mapa o usa «Detectar mi ubicación».');
    document.getElementById('locMapWrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  // 589 · fuera del municipio: con un pedido de por medio NO se sigue
  const zona = await _locZonaDe(_gpsDetectedLat, _gpsDetectedLng);
  if (zona === 'fuera' && typeof _gpsModalCallback === 'function') {
    _locShowError(`Ese punto está fuera de ${_locNombreZona()}. Solo entregamos dentro del municipio: mueve el punto dentro de la línea verde para hacer tu pedido.`);
    document.getElementById('locMapWrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  // El teléfono sigue siendo opcional, pero si lo escriben debe estar completo:
  // un número a medias no sirve para coordinar la entrega.
  if (phone && phone.replace(/\D/g, '').length !== 10) {
    _locShowError('El teléfono debe tener 10 dígitos. Ejemplo: 809-696-1013');
    if (phoneInput) { phoneInput.value = _locFmtTelParcial(phoneInput.value); phoneInput.focus(); }
    return;
  }

  // Botón de confirmar: loading state
  const btn = document.getElementById('locConfirmBtn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando…'; }

  try {
    const client = (typeof getClientSession === 'function') ? getClientSession() : null;
    if (!client) throw new Error('Sesión no encontrada');

    // Campos a actualizar · 589: el punto marcado en el mapa (obligatorio)
    const patch = {
      address,
      city:    city  || client.city  || '',
      locLat:  _locRed(_gpsDetectedLat),
      locLng:  _locRed(_gpsDetectedLng),
    };
    // Guardar teléfono solo si el usuario escribió algo
    if (phone) patch.phone = phone;

    // Guardar en Supabase. SEGURIDAD 92 · con el vale del cliente: la base
    // solo deja tocar su propia ficha y solo estos campos.
    await DB.actualizarMisDatos(patch);

    // Actualizar sesión local
    const updated = { ...client, ...patch };
    if (typeof setClientSession === 'function') setClientSession(updated);

    // Actualizar currentClient si existe en el scope global
    if (typeof currentClient !== 'undefined') {
      Object.assign(currentClient, patch);
    }

    // Cerrar modal · 589: closeLocationModal() borra el callback, así que se
    // guarda ANTES (antes se perdía y el pedido no seguía solo tras guardar).
    const seguir = _gpsModalCallback;
    closeLocationModal();
    _gpsModalCallback = seguir;

    // Mostrar toast de éxito · 589: si el punto quedó fuera de la zona, se avisa
    if (typeof showToast === 'function') {
      if (zona === 'fuera') {
        showToast(`<i class="fas fa-triangle-exclamation"></i> Dirección guardada, pero está <b>fuera de ${_locNombreZona()}</b>: solo entregamos dentro del municipio. Para hacer un pedido, marca un punto dentro de la zona.`, 'warning');
      } else {
        showToast('<i class="fas fa-location-dot"></i> Dirección guardada correctamente', 'success');
      }
    }
    _locPintarZonaCheckout();   // 589 · si el pago está abierto, se actualiza su aviso

    // Ejecutar callback (continuar con el checkout, etc.)
    if (typeof _gpsModalCallback === 'function') {
      _gpsModalCallback();
      _gpsModalCallback = null;
    }

    // Refrescar vista Mi Ubicación si está abierta
    if (typeof renderLocationSection === 'function') {
      renderLocationSection();
    }

  } catch(e) {
    _locShowError('Error al guardar la dirección. Intenta de nuevo.');
    console.error('[location.js] locConfirmAddress error:', e);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Confirmar dirección y teléfono'; }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  HELPERS UI
// ═══════════════════════════════════════════════════════════════════════════════

/** Pasos: 'idle' | 'loading' | 'detected' | 'manual' */
function _locSetStep(step) {
  const gpsBtn   = document.getElementById('locGpsBtn');
  const spinner  = document.getElementById('locSpinner');
  const detected = document.getElementById('locDetectedBadge');
  const statusEl = document.getElementById('locStatusText');

  if (gpsBtn)   gpsBtn.style.display   = (step === 'loading') ? 'none' : 'flex';
  if (spinner)  spinner.style.display  = (step === 'loading') ? 'flex' : 'none';
  if (detected) detected.style.display = (step === 'detected') ? 'flex' : 'none';
  if (statusEl) {
    statusEl.style.display = (step === 'loading') ? 'block' : 'none';
  }
}

/* 589 · El mapa ya no es un iframe de Google (no se podía marcar el punto):
 * es Leaflet con calles de OpenStreetMap, el punto se arrastra o se toca el
 * mapa, y se dibuja la línea del municipio. */
function _locShowMap(lat, lng) { _locFijarPunto(lat, lng, false); }
function _locHideMap() { /* 589 · el mapa siempre está visible */ }

function _locNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isFinite(n) && n !== 0 ? n : null;
}
const _locRed = n => _locNum(n) === null ? null : Math.round(Number(n) * 1e6) / 1e6;
const _locNombreZona = () => (window.ZonaEntrega && ZonaEntrega.NOMBRE) || 'Hato Mayor del Rey';

function _locCargarLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (_locLeafletProm) return _locLeafletProm;
  _locLeafletProm = new Promise((ok, mal) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/leaflet-1.9.4/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'vendor/leaflet-1.9.4/leaflet.js';
    s.onload = () => (window.L && window.L.map) ? ok(window.L) : mal(new Error('sin Leaflet'));
    s.onerror = () => { _locLeafletProm = null; mal(new Error('no cargó Leaflet')); };
    document.head.appendChild(s);
  });
  return _locLeafletProm;
}

/* 'dentro' | 'fuera' | 'desconocido' (el límite no cargó: no se bloquea) */
async function _locZonaDe(lat, lng) {
  if (_locNum(lat) === null || _locNum(lng) === null) return 'sin_punto';
  if (!window.ZonaEntrega) return 'desconocido';
  try { await ZonaEntrega.cargar(); } catch (e) { return 'desconocido'; }
  const d = ZonaEntrega.dentro(lat, lng);
  return d === true ? 'dentro' : d === false ? 'fuera' : 'desconocido';
}

async function _locIniciarMapa() {
  const lienzo = document.getElementById('locMapa');
  if (!lienzo) return;
  _locPintarZona();
  let L;
  try { L = await _locCargarLeaflet(); }
  catch (e) {
    _locShowError('No se pudo cargar el mapa (¿sin internet?). Revisa la conexión y vuelve a abrir esta ventana.');
    return;
  }
  const hay = _locNum(_gpsDetectedLat) !== null && _locNum(_gpsDetectedLng) !== null;
  const centro = (window.ZonaEntrega && ZonaEntrega.CENTRO) || [18.7629, -69.2569];
  if (!_locMapa) {
    L.Icon.Default.imagePath = 'vendor/leaflet-1.9.4/images/';
    _locMapa = L.map(lienzo, { zoomControl: true, attributionControl: true })
      .setView(hay ? [_gpsDetectedLat, _gpsDetectedLng] : centro, hay ? 17 : 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap',
    }).addTo(_locMapa);
    _locMapa.on('click', ev => _locFijarPunto(ev.latlng.lat, ev.latlng.lng, true));
  }
  // línea del municipio (una sola vez)
  if (!_locCapaZona && window.ZonaEntrega) {
    ZonaEntrega.cargar().then(() => {
      if (_locCapaZona || !_locMapa) return;
      _locCapaZona = L.polygon(ZonaEntrega.contornos(), {
        color: '#1a7c3e', weight: 2.5, opacity: .9, fillColor: '#1a7c3e', fillOpacity: .06, interactive: false,
      }).addTo(_locMapa);
      _locPintarZona();
      _locEncuadrar();
    }).catch(() => _locPintarZona());
  }
  if (hay) _locPonerMarca(_gpsDetectedLat, _gpsDetectedLng);
  else if (_locMarca) { _locMapa.removeLayer(_locMarca); _locMarca = null; }
  // estaba oculto: Leaflet tiene que volver a medir el hueco antes de centrar
  setTimeout(() => {
    if (!_locMapa) return;
    _locMapa.invalidateSize();
    _locMapa.setView(hay ? [_gpsDetectedLat, _gpsDetectedLng] : centro, hay ? Math.max(_locMapa.getZoom(), 16) : 14);
    _locEncuadrar();
  }, 80);
}

/* 589 · Si el punto guardado está FUERA del municipio, el mapa se aleja para
 * enseñar a la vez el punto y la línea verde: así el cliente ve hasta dónde
 * entregamos. Solo al abrir (no mientras arrastra el punto). */
async function _locEncuadrar() {
  if (!_locMapa || !_locCapaZona) return;
  if (_locNum(_gpsDetectedLat) === null || _locNum(_gpsDetectedLng) === null) return;
  if (await _locZonaDe(_gpsDetectedLat, _gpsDetectedLng) !== 'fuera') return;
  const b = _locCapaZona.getBounds().extend([_gpsDetectedLat, _gpsDetectedLng]);
  _locMapa.fitBounds(b, { padding: [18, 18], maxZoom: 15 });
}

function _locPonerMarca(lat, lng) {
  if (!_locMapa || !window.L) return;
  if (!_locMarca) {
    _locMarca = L.marker([lat, lng], { draggable: true, autoPan: true, title: 'Punto de entrega' }).addTo(_locMapa);
    _locMarca.on('dragend', () => { const p = _locMarca.getLatLng(); _locFijarPunto(p.lat, p.lng, true); });
  } else {
    _locMarca.setLatLng([lat, lng]);
  }
}

/* desdeMapa = lo tocó o lo arrastró el cliente (se ofrece usar la dirección del punto) */
function _locFijarPunto(lat, lng, desdeMapa) {
  if (_locNum(lat) === null || _locNum(lng) === null) return;
  _gpsDetectedLat = _locRed(lat);
  _gpsDetectedLng = _locRed(lng);
  _locHideError();
  if (_locMapa) {
    _locPonerMarca(_gpsDetectedLat, _gpsDetectedLng);
    if (!desdeMapa) _locMapa.setView([_gpsDetectedLat, _gpsDetectedLng], Math.max(_locMapa.getZoom(), 17));
  }
  const usar = document.getElementById('locUsarDirBtn');
  if (usar && desdeMapa) usar.hidden = false;
  _locPintarZona();
}

/* Aviso bajo el mapa: sin punto · dentro · fuera · desconocido */
async function _locPintarZona() {
  const el = document.getElementById('locZonaEstado');
  if (!el) return;
  const z = await _locZonaDe(_gpsDetectedLat, _gpsDetectedLng);
  const nombre = _locNombreZona();
  const txt = {
    sin_punto:   ['loc-zona--pend',  'fa-hand-pointer',          `<b>Marca en el mapa dónde entregamos</b>: toca el mapa o usa «Detectar mi ubicación». Entregamos solo dentro de ${nombre} (la línea verde).`],
    dentro:      ['loc-zona--ok',    'fa-circle-check',          `<b>Dentro de nuestra zona de entrega</b> (${nombre}). Si no es exacto, arrastra el punto.`],
    fuera:       ['loc-zona--fuera', 'fa-triangle-exclamation',  `<b>Este punto está fuera de ${nombre}.</b> Solo entregamos dentro del municipio (la línea verde): con este punto no se puede hacer el pedido.`],
    desconocido: ['loc-zona--pend',  'fa-circle-info',           `Entregamos solo dentro de ${nombre}. Arrastra el punto hasta el lugar exacto de entrega.`],
  }[z] || null;
  if (!txt) { el.hidden = true; return; }
  el.className = 'loc-zona ' + txt[0];
  el.innerHTML = `<i class="fas ${txt[1]}"></i><span>${txt[2]}</span>`;
  el.hidden = false;
}

/* «Usar la dirección de este punto»: rellena dirección y ciudad (OpenStreetMap) */
async function locUsarDireccionDelPunto() {
  const btn = document.getElementById('locUsarDirBtn');
  if (_locNum(_gpsDetectedLat) === null || !btn) return;
  btn.disabled = true;
  try {
    const { direccion: dir, ciudad } = await _locDireccionDe(_gpsDetectedLat, _gpsDetectedLng);   // 591
    if (dir) document.getElementById('locAddressInput').value = dir;
    if (ciudad) document.getElementById('locCityInput').value = ciudad;
    btn.hidden = true;
    if (!dir) _locShowError('Ese punto no tiene calle conocida: escribe la dirección a mano.');
  } catch (e) {
    _locShowError('No se pudo leer la dirección de ese punto: escríbela a mano.');
  } finally { btn.disabled = false; }
}

/* 589 · En el pago («Datos de entrega»): aviso de zona con botón para cambiar el punto */
async function _locPintarZonaCheckout() {
  const box = document.getElementById('chkDelivery');
  const modal = document.getElementById('checkoutModal');
  if (!box || !modal || modal.classList.contains('hidden')) return;
  const client = (typeof getClientSession === 'function') ? getClientSession() : null;
  if (!client) return;
  const z = await _locZonaDe(client.locLat, client.locLng);
  let el = document.getElementById('chkZonaEntrega');
  if (!el) { el = document.createElement('div'); el.id = 'chkZonaEntrega'; box.appendChild(el); }
  const nombre = _locNombreZona();
  const boton = '<button type="button" class="chk-zona-btn" onclick="openLocationModal(null, true)"><i class="fas fa-map-pin"></i> Cambiar punto de entrega</button>';
  if (z === 'dentro') {
    el.className = 'chk-zona chk-zona--ok';
    el.innerHTML = `<i class="fas fa-circle-check"></i><span>Punto de entrega dentro de nuestra zona (${nombre}).</span>`;
  } else if (z === 'fuera') {
    el.className = 'chk-zona chk-zona--fuera';
    el.innerHTML = `<i class="fas fa-triangle-exclamation"></i><span><b>Tu punto de entrega está fuera de ${nombre}.</b> Solo entregamos dentro del municipio: marca un punto dentro de la zona para poder confirmar el pedido.</span>${boton}`;
  } else if (z === 'sin_punto') {
    el.className = 'chk-zona chk-zona--fuera';
    el.innerHTML = `<i class="fas fa-map-location-dot"></i><span><b>Falta marcar en el mapa dónde entregamos.</b> Entregamos solo dentro de ${nombre}.</span>${boton}`;
  } else {
    el.remove();
  }
}

function _locShowError(msg) {
  const el = document.getElementById('locError');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'flex';
}

function _locHideError() {
  const el = document.getElementById('locError');
  if (el) el.style.display = 'none';
}

// ═══════════════════════════════════════════════════════════════════════════════
//  GUARD DE CHECKOUT — intercepta el botón "Confirmar pedido"
//  Se busca el botón por su onclick inline (confirmOrder) y se envuelve
//  para que primero compruebe la dirección del cliente.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Reemplaza la función global confirmOrder con una versión que verifica
 * dirección primero. Se llama desde DOMContentLoaded cuando app.js ya cargó.
 */
function _installCheckoutGuard() {
  // confirmOrder puede no existir aún si app.js tarda — reintentamos
  if (typeof window._origConfirmOrder !== 'undefined') return; // ya instalado

  const orig = window.confirmOrder;
  if (typeof orig !== 'function') {
    // app.js aún no cargó — reintentar en 500ms
    setTimeout(_installCheckoutGuard, 500);
    return;
  }

  // Guardar original
  window._origConfirmOrder = orig;

  // Reemplazar con versión con guard
  // 589 · además de la dirección: punto en el mapa y dentro del municipio
  window.confirmOrder = async function(btnEl) {
    const client = (typeof getClientSession === 'function') ? getClientSession() : null;
    const hasAddress = client && client.address && client.address.trim().length > 2;
    const zona = client ? await _locZonaDe(client.locLat, client.locLng) : 'sin_punto';

    if (!hasAddress || zona === 'sin_punto' || zona === 'fuera') {
      // Falta algo → abrir el modal; al guardar un punto válido, sigue el pedido
      openLocationModal(() => {
        window._origConfirmOrder(btnEl);
      });
      if (hasAddress && zona === 'fuera') {
        _locShowError(`Tu punto de entrega está fuera de ${_locNombreZona()}. Solo entregamos dentro del municipio: mueve el punto dentro de la línea verde para hacer tu pedido.`);
      } else if (hasAddress && zona === 'sin_punto') {
        _locShowError('Para hacer el pedido, marca en el mapa el punto exacto donde entregamos.');
      }
    } else {
      // Dirección y punto dentro de la zona (o el límite no cargó) → proceder
      window._origConfirmOrder(btnEl);
    }
  };

  // 589 · al abrir el pago, aviso de zona en «Datos de entrega»
  const origOpen = window.openCheckout;
  if (typeof origOpen === 'function' && !window._origOpenCheckout) {
    window._origOpenCheckout = origOpen;
    window.openCheckout = async function () {
      const r = await origOpen.apply(this, arguments);
      _locPintarZonaCheckout();
      return r;
    };
  }
  if (window.ZonaEntrega) ZonaEntrega.cargar().catch(() => {});   // listo antes de pagar

  console.log('[location.js] Guard de checkout instalado ✅');
}

// Instalar el guard cuando todo haya cargado
document.addEventListener('DOMContentLoaded', () => {
  // Esperar a que app.js defina confirmOrder (puede tardar si hay módulos async)
  setTimeout(_installCheckoutGuard, 800);
});

// ═══════════════════════════════════════════════════════════════════════════════
//  VISTA "MI UBICACIÓN" — renderLocationSection reemplazada/mejorada
//  Si app.js ya define renderLocationSection, la extendemos.
//  Si no, la definimos aquí completa.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Renderiza la sección "Mi Ubicación" en el panel de cuenta.
 * Muestra la dirección guardada, el mapa, y un botón para actualizar.
 */
function renderLocationSection() {
  const container = document.getElementById('locationViewContent');
  if (!container) return;

  const client = (typeof getClientSession === 'function') ? getClientSession() : null;
  if (!currentClient && !client) {
    container.innerHTML = '<p style="text-align:center;color:#aaa;padding:20px">Cargando…</p>';
    return;
  }

  const c = currentClient || client;
  const address = c.address || '';
  const city    = c.city    || '';
  const lat     = c.locLat  || null;
  const lng     = c.locLng  || null;

  const phone      = c.phone   || '';
  const hasAddress = address && address.trim().length > 2;

  // Mapa embed
  const mapHTML = (hasAddress && lat && lng)
    ? `<div style="border-radius:14px;overflow:hidden;border:1.5px solid #e2e8f0;margin-bottom:16px">
         <iframe src="https://maps.google.com/maps?q=${lat},${lng}&z=16&output=embed"
                 style="width:100%;height:200px;border:none;display:block"
                 loading="lazy" referrerpolicy="no-referrer-when-downgrade"
                 title="Tu ubicación de entrega"></iframe>
       </div>`
    : hasAddress
      ? `<div style="border-radius:14px;overflow:hidden;border:1.5px solid #e2e8f0;margin-bottom:16px">
           <iframe src="https://maps.google.com/maps?q=${encodeURIComponent(address+' '+city)}&output=embed"
                   style="width:100%;height:200px;border:none;display:block"
                   loading="lazy" referrerpolicy="no-referrer-when-downgrade"
                   title="Tu ubicación de entrega"></iframe>
         </div>`
      : '';

  // Estado: sin dirección
  const noAddrHTML = !hasAddress
    ? `<div style="text-align:center;padding:20px 16px;background:#fff8e1;border-radius:14px;border:1.5px dashed #f59e0b;margin-bottom:16px">
         <i class="fas fa-location-dot" style="font-size:2rem;color:#f59e0b;margin-bottom:10px;display:block"></i>
         <p style="font-weight:700;color:#92400e;margin:0 0 6px">Sin dirección de entrega</p>
         <p style="font-size:.83rem;color:#78350f;margin:0">Agrega tu dirección para que podamos entregarte</p>
       </div>`
    : '';

  // Datos guardados
  const dataHTML = hasAddress
    ? `<div style="background:#f9fbf9;border-radius:12px;border:1px solid #e8f5ee;padding:14px 16px;margin-bottom:16px">
         <div style="display:flex;align-items:flex-start;gap:10px;margin-bottom:10px">
           <i class="fas fa-location-dot" style="color:#e07b00;margin-top:2px;flex-shrink:0"></i>
           <div>
             <div style="font-size:.78rem;color:#888;font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px">Dirección</div>
             <div style="font-weight:600;color:#1a1a2e;font-size:.92rem">${_escLocHtml(address)}</div>
           </div>
         </div>
         ${city ? `<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
           <i class="fas fa-city" style="color:#0e7fc2;flex-shrink:0"></i>
           <div>
             <div style="font-size:.78rem;color:#888;font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px">Ciudad</div>
             <div style="font-weight:600;color:#1a1a2e;font-size:.92rem">${_escLocHtml(city)}</div>
           </div>
         </div>` : ''}
         ${phone ? `<div style="display:flex;align-items:center;gap:10px">
           <i class="fas fa-phone" style="color:#1a7c3e;flex-shrink:0"></i>
           <div>
             <div style="font-size:.78rem;color:#888;font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px">Teléfono</div>
             <div style="font-weight:600;color:#1a1a2e;font-size:.92rem">${_escLocHtml(phone)}</div>
           </div>
         </div>` : `<div style="display:flex;align-items:center;gap:10px">
           <i class="fas fa-phone" style="color:#ccc;flex-shrink:0"></i>
           <div>
             <div style="font-size:.78rem;color:#888;font-weight:600;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px">Teléfono</div>
             <div style="font-size:.82rem;color:#bbb">No registrado — actualiza para añadir</div>
           </div>
         </div>`}
       </div>`
    : '';

  container.innerHTML = `
    <div style="padding:16px">
      ${noAddrHTML}
      ${mapHTML}
      ${dataHTML}
      <button onclick="openLocationModal(null, true)"
              style="width:100%;padding:14px;background:linear-gradient(135deg,#e07b00,#f59e0b);color:#fff;border:none;border-radius:50px;font-size:.95rem;font-weight:700;font-family:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px;box-shadow:0 4px 14px rgba(224,123,0,.3)">
        <i class="fas fa-${hasAddress ? 'pen-to-square' : 'location-dot'}"></i>
        ${hasAddress ? 'Actualizar dirección y teléfono' : 'Agregar dirección de entrega'}
      </button>
      <p style="text-align:center;font-size:.75rem;color:#aaa;margin-top:12px">
        <i class="fas fa-lock" style="margin-right:4px"></i>Tu ubicación solo se usa para coordinar tu entrega
      </p>
    </div>`;
}

/** Escapa HTML para insertar texto en innerHTML de forma segura */
function _escLocHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
