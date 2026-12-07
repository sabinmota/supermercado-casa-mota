/**
 * SUPERMERCADO CASA MOTA — ZONA DE ENTREGA · 589
 * ---------------------------------------------------------------------------
 * Pedido del dueño (05-dic): solo se entrega dentro del MUNICIPIO de
 * Hato Mayor del Rey. Lo que cuenta es el PUNTO DE ENTREGA marcado en el mapa,
 * no dónde está el teléfono (alguien en la capital puede pedir para su familia
 * en Hato Mayor).
 *
 * El límite del municipio es el oficial de OpenStreetMap (relación 7405683,
 * «Hato Mayor», admin_level 6, municipio 93001), descargado el 05-dic y
 * guardado en datos/zona-hato-mayor.json (licencia ODbL: «© OpenStreetMap»).
 * Incluye los distritos municipales del municipio. No incluye Sabana de la
 * Mar ni El Valle (son otros municipios de la provincia).
 *
 * Uso:
 *   ZonaEntrega.cargar()          → Promise (lee el límite una sola vez)
 *   ZonaEntrega.dentro(lat, lng)  → true / false · null si aún no se cargó
 *   ZonaEntrega.contornos()       → anillos [lat, lng] para dibujarlos en Leaflet
 *
 * Si el fichero no carga, dentro() devuelve null y quien lo usa NO bloquea
 * (no se pierde una venta por un fallo de red). Ver js/location.js.
 */
(function (global) {
  'use strict';

  var URL_ZONA = 'datos/zona-hato-mayor.json?v=1';
  var NOMBRE   = 'Hato Mayor del Rey';
  var CENTRO   = [18.7629, -69.2569];   // centro del pueblo (el supermercado)

  var poligonos = null;   // [ [anilloExterior, hueco1, …], … ] con puntos [lng, lat]
  var prom = null;

  // Acepta la respuesta de Nominatim (lista), un objeto con «geojson» o un GeoJSON suelto.
  function leerGeo(j) {
    var g = Array.isArray(j) ? (j[0] && j[0].geojson) : (j && (j.geojson || j.geometry || j));
    if (!g || !g.type) return null;
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates;
    return null;
  }

  function cargar() {
    if (poligonos) return Promise.resolve(poligonos);
    if (prom) return prom;
    prom = fetch(URL_ZONA, { cache: 'force-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) {
        var p = leerGeo(j);
        if (!p || !p.length || !p[0] || !p[0][0] || p[0][0].length < 4) throw new Error('límite vacío');
        poligonos = p;
        return p;
      })
      .catch(function (e) {
        prom = null;   // se vuelve a intentar la próxima vez
        console.warn('[zona de entrega] no se pudo leer el límite del municipio:', e && e.message);
        throw e;
      });
    return prom;
  }

  // Rayo hacia la derecha: ¿cuántas veces corta el borde? Impar = dentro.
  function enAnillo(lat, lng, anillo) {
    var dentro = false;
    for (var i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      var xi = anillo[i][0], yi = anillo[i][1], xj = anillo[j][0], yj = anillo[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) dentro = !dentro;
    }
    return dentro;
  }

  function dentro(lat, lng) {
    if (!poligonos) return null;
    lat = Number(lat); lng = Number(lng);
    if (!isFinite(lat) || !isFinite(lng)) return false;
    return poligonos.some(function (pol) {
      if (!enAnillo(lat, lng, pol[0])) return false;
      for (var h = 1; h < pol.length; h++) if (enAnillo(lat, lng, pol[h])) return false;   // hueco
      return true;
    });
  }

  function contornos() {
    if (!poligonos) return null;
    return poligonos.map(function (pol) {
      return pol.map(function (anillo) { return anillo.map(function (p) { return [p[1], p[0]]; }); });
    });
  }

  global.ZonaEntrega = {
    NOMBRE: NOMBRE,
    CENTRO: CENTRO,
    cargar: cargar,
    dentro: dentro,
    contornos: contornos,
    listo: function () { return !!poligonos; },
  };
})(window);
