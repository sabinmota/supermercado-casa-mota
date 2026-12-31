/**
 * SUPERMERCADO CASA MOTA — LECTOR DE FACTURAS CON IA (Cloudflare Pages Function)
 * ---------------------------------------------------------------------------
 * Ruta: POST /api/factura-ia · 553 · SOLO Super Admin y Administrador
 *
 * El panel (js/conta.js, «Recepción de mercancía») manda la FOTO de una
 * factura de proveedor (o una página de un PDF, ya convertida en imagen por el
 * navegador); aquí se pasa a DeepSeek y se devuelven las líneas (código,
 * descripción, cantidad, costo) para que el empleado las REVISE y corrija
 * antes de confirmar.
 *
 * 🔴 LA FOTO NO SE GUARDA EN NINGÚN SITIO (decisión del dueño): se recibe, se
 *    reenvía a DeepSeek en la misma petición y se olvida. No se escribe en la
 *    base, ni en un almacén de archivos, ni en el registro (console) del servidor.
 *
 * 588 · SOLO DEEPSEEK (decisión del dueño 30-nov): Groq / qwen3.8 leía las
 *   facturas con muchos errores y YA NO SE USA en el lector, ni como respaldo.
 *   Si DeepSeek falla, el panel lo dice claro y se puede reintentar o meter las
 *   líneas a mano. (Maya, el chat del panel, sigue usando su GROQ_API_KEY en
 *   functions/api/chat.js: eso no se toca.)
 *
 * 598 · IA DE RESPALDO Y TEXTO DEL PDF (decisión del dueño 12-dic, opción c):
 *   · Groq vuelve SOLO como respaldo MANUAL: nunca entra sola. Si DeepSeek
 *     falla, el panel ofrece el botón «Probar con la otra IA» y la lectura
 *     sale marcada «Leída con Groq · revísala línea por línea».
 *   · Los PDF con texto (facturas electrónicas) mandan el TEXTO de cada
 *     página («texto»), no la foto: más rápido y sin errores al leer cifras.
 *     Con texto, Groq usa un modelo de TEXTO (lo que mejor hace); con foto,
 *     su modelo de visión.
 *   Petición: { imagen | texto, pagina, de, lector: 'deepseek' | 'groq' | 'openrouter' }.
 *
 * 607 · OPENROUTER como tercer lector, SOLO A MANO (pedido del dueño 26-dic;
 *   sustituye al Claude directo de 606). Botón «Leer con <modelo>» en
 *   Recepción; nunca entra solo. OpenRouter habla el MISMO formato que
 *   DeepSeek/Groq (chat/completions), así que solo cambian la dirección, la
 *   clave y el modelo. Con una sola clave se elige cualquier modelo (Claude
 *   Opus, GPT, Gemini…) en OPENROUTER_MODEL. Se cobra en su saldo de OpenRouter.
 *
 * CONFIGURACIÓN · Cloudflare Pages → Settings → Variables and Secrets:
 *   · DEEPSEEK_API_KEY  (secreto, OBLIGATORIA para el lector principal)
 *   · GROQ_API_KEY      (secreto, la MISMA de Maya) → activa el respaldo
 *   · GROQ_TEXT_MODEL   opcional (por defecto «openai/gpt-oss-120b»)
 *   · GROQ_VISION_MODEL opcional (por defecto «qwen/qwen3.8-27b»)
 *     Los dos tienen que estar marcados en console.groq.com › Allowed Models.
 *   · DEEPSEEK_MODEL    nombre exacto del modelo (si falta: «deepseek-chat»)
 *   · DEEPSEEK_BASE_URL opcional (por defecto https://api.deepseek.com)
 *   609 · DEEPSEEK A TRAVÉS DE OPENROUTER (pedido del dueño 26-dic):
 *   · Si existe OPENROUTER_API_KEY, el lector PRINCIPAL («Analizar con IA»)
 *     llama a DeepSeek por OpenRouter en vez de por api.deepseek.com.
 *   · DEEPSEEK_OPENROUTER_MODEL opcional (por defecto
 *     «deepseek/deepseek-v4.1-flash-1214», el que pidió el dueño).
 *   · DEEPSEEK_VIA = «directo» → vuelve a usar api.deepseek.com con
 *     DEEPSEEK_API_KEY (por si OpenRouter falla o se acaba su saldo).
 *   · OPENROUTER_API_KEY (secreto) → activa el botón de OpenRouter (607)
 *   · OPENROUTER_MODEL   nombre EXACTO del modelo tal como sale en
 *     openrouter.ai/models (p. ej. «proveedor/modelo»; sin valor por defecto:
 *     no se adivina). Para fotos tiene que ser un modelo que lea imágenes.
 *   🔴 La clave NUNCA va en un archivo del repositorio (.env): se publicaría.
 *
 * RESPUESTA ILEGIBLE (captura del dueño 30-nov, Casa Hnos. Jerez: «DeepSeek no
 *   pudo leer la factura (no devolvió las líneas en formato legible)»). El modo
 *   JSON de DeepSeek a veces devuelve el contenido vacío, y una factura larga
 *   puede cortar la respuesta. Ahora: (1) se intenta con modo JSON; (2) si no
 *   se puede leer, se repite UNA vez sin modo JSON; (3) el JSON se saca aunque
 *   venga con texto alrededor o comas sobrantes; (4) si la respuesta se cortó,
 *   se aprovechan las líneas completas y se avisa de que pueden faltar.
 *
 * QUIÉN PUEDE USARLO (antes de gastar nada en DeepSeek):
 *   Se pregunta a la base `conta_avisos(vale)` (seguridad/111). Esa función
 *   pasa por `_conta_sesion`, que exige vale vivo + empleado activo + rol
 *   superadmin/admin (en el vale Y en `staff`). Así no hace falta otro SQL y
 *   la regla es LA MISMA que la del resto de Contabilidad.
 *     200 → adelante · SIN_PERMISO_CONTABILIDAD → 403 · SESION_* → 401 ·
 *     base caída o sin respuesta → 503 (nunca se llama a DeepSeek sin confirmar).
 */

/* Supabase: la MISMA dirección y clave pública que js/api.js y chat.js. */
const SB_URL  = 'https://lpnkdlfejsesxozowlda.supabase.co/rest/v1';
const SB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxwbmtkbGZlanNlc3hvem93bGRhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5MTk2MTQsImV4cCI6MjA5NjQ5NTYxNH0.Q_n9DA1RaruL5oSVPJjbu4GX-wm_8s4UZM1HMw8IaBo';

/* 588 · DeepSeek es el ÚNICO lector. */
const DEEPSEEK_TIMEOUT_MS = 90_000;
const DEEPSEEK_MAX_TOKENS = 8192;
const DEEPSEEK_ESPERA_S   = 20;   // ocupado / saturado → el panel reintenta solo tras esta espera
/* 595 · Cloudflare corta la petición del panel si pasa de ~100 s (502/524 SIN
 * respuesta del lector: el panel solo podía decir «no respondió (502)»). Los
 * dos intentos (modo JSON y sin él) juntos no pasan de 85 s, y el segundo solo
 * se hace si quedan al menos 20 s. */
const PRESUPUESTO_MS   = 85_000;
const MIN_SEGUNDO_MS   = 20_000;
const ESPERA_FALLO_S   = 10;     // DeepSeek con error 5xx → el panel reintenta solo

/* 598 · Groq: respaldo manual (texto del PDF o foto) */
const GROQ_URL        = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MAX_TOKENS = 8192;
const MAX_TEXTO_CHARS = 60_000;   // texto de UNA página de PDF (una factura larga ronda 5-15 mil)

/* 607 · OpenRouter: lector manual (mismo formato chat/completions) */
const OPENROUTER_URL        = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MAX_TOKENS = 8192;
const OPENROUTER_CABECERAS  = { 'HTTP-Referer': 'https://supermercadocasamota.com', 'X-Title': 'Casa Mota - Lector de facturas' };
/* 609 · DeepSeek por OpenRouter: modelo por defecto (pedido del dueño) */
const DEEPSEEK_OR_MODELO    = 'deepseek/deepseek-v4.1-flash-1214';
function deepseekPorOpenRouter(env) {
  return Boolean(env.OPENROUTER_API_KEY) && String(env.DEEPSEEK_VIA || '').trim().toLowerCase() !== 'directo';
}
function modeloDe(v, def) {
  const m = String(v || '').trim();
  return /^[A-Za-z0-9._:\/-]{2,80}$/.test(m) ? m : def;
}
/* Qué IA lee y con qué modelo. conImagen = la página va como foto. */
function lectorCfg(env, lector, conImagen) {
  if (lector === 'openrouter') {   // 607
    return { id: 'openrouter', nombre: 'OpenRouter', url: OPENROUTER_URL, clave: env.OPENROUTER_API_KEY,
      modelo: modeloDe(env.OPENROUTER_MODEL, ''), extra: {}, maxTokens: OPENROUTER_MAX_TOKENS,
      variableClave: 'OPENROUTER_API_KEY', variableModelo: 'OPENROUTER_MODEL',
      // Cabeceras opcionales de OpenRouter: identifican la app en su panel de uso
      cabeceras: OPENROUTER_CABECERAS };
  }
  if (lector === 'groq') {
    const modelo = conImagen
      ? modeloDe(env.GROQ_VISION_MODEL, 'qwen/qwen3.8-27b')
      : modeloDe(env.GROQ_TEXT_MODEL, 'openai/gpt-oss-120b');
    // Modelos que «piensan» antes de contestar: que no gasten la respuesta pensando
    const extra = /gpt-oss/i.test(modelo) ? { reasoning_effort: 'low', include_reasoning: false }
      : /qwen/i.test(modelo) ? { reasoning_format: 'hidden' } : {};
    return { id: 'groq', nombre: 'Groq', url: GROQ_URL, clave: env.GROQ_API_KEY, modelo, extra,
      maxTokens: GROQ_MAX_TOKENS, variableClave: 'GROQ_API_KEY',
      variableModelo: conImagen ? 'GROQ_VISION_MODEL' : 'GROQ_TEXT_MODEL' };
  }
  /* 609 · Lector principal: DeepSeek por OpenRouter (si hay clave de OpenRouter) */
  if (deepseekPorOpenRouter(env)) {
    return { id: 'deepseek', nombre: 'DeepSeek', viaOpenRouter: true, url: OPENROUTER_URL,
      clave: env.OPENROUTER_API_KEY, modelo: modeloDe(env.DEEPSEEK_OPENROUTER_MODEL, DEEPSEEK_OR_MODELO),
      extra: {}, maxTokens: DEEPSEEK_MAX_TOKENS, cabeceras: OPENROUTER_CABECERAS,
      variableClave: 'OPENROUTER_API_KEY', variableModelo: 'DEEPSEEK_OPENROUTER_MODEL' };
  }
  return { id: 'deepseek', nombre: 'DeepSeek', url: urlDeepseek(env), clave: env.DEEPSEEK_API_KEY,
    modelo: modeloDeepseek(env), extra: {}, maxTokens: DEEPSEEK_MAX_TOKENS,
    variableClave: 'DEEPSEEK_API_KEY', variableModelo: 'DEEPSEEK_MODEL' };
}
function modeloDeepseek(env) {
  const m = String(env.DEEPSEEK_MODEL || '').trim();
  return /^[A-Za-z0-9._:\/-]{2,80}$/.test(m) ? m : 'deepseek-chat';
}
function urlDeepseek(env) {
  const b = String(env.DEEPSEEK_BASE_URL || '').trim().replace(/\/+$/, '');
  const base = /^https:\/\/[A-Za-z0-9.-]+(\/[A-Za-z0-9._\/-]*)?$/.test(b) ? b : 'https://api.deepseek.com';
  return base + '/chat/completions';
}

/* La foto llega ya reducida por el navegador (≈1.800 px, JPEG, < 3,8 MB en
 * base64): viaja rápido y no se gastan tokens de más. */
const MAX_BODY_BYTES  = 4_500_000;
const MAX_IMAGEN_CHARS = 4_000_000;
const MAX_LINEAS = 300;

const VALE_MIN_LARGO  = 32;
const VALE_TIMEOUT_MS = 6_000;

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });

/* ── ¿Super Admin / Administrador con sesión viva? (seguridad/111) ─────────── */
async function comprobarPermiso(vale) {
  let res;
  try {
    res = await fetch(`${SB_URL}/rpc/conta_avisos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SB_ANON, Authorization: `Bearer ${SB_ANON}` },
      body: JSON.stringify({ p_vale: vale }),
      signal: AbortSignal.timeout(VALE_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: 503, error: 'No se pudo comprobar tu sesión ahora mismo. Vuelve a intentarlo.' };
  }
  if (res.ok) return { ok: true };
  const t = await res.text().catch(() => '');
  if (t.includes('SIN_PERMISO_CONTABILIDAD')) {
    return { ok: false, status: 403, error: 'Leer facturas con IA es solo para Super Admin y Administrador.' };
  }
  if (t.includes('SESION_') || t.includes('CUENTA_DESACTIVADA')) {
    return { ok: false, status: 401, error: 'Tu sesión del panel caducó. Vuelve a entrar.' };
  }
  if (res.status === 404 || t.includes('PGRST202')) {
    return { ok: false, status: 503, error: 'Falta el SQL 111 de Contabilidad en la base.' };
  }
  return { ok: false, status: 503, error: 'No se pudo comprobar tu sesión ahora mismo. Vuelve a intentarlo.' };
}

/* ── Topes de uso (memoria de esta copia del servidor) ────────────────────────
 * La protección de verdad es la sesión; esto solo frena insistencias. */
/* 559 · Una factura de varias páginas = una petición por página (+ reintentos). */
const TOPE = { VENTANA_MS: 60_000, POR_IP: 20, GLOBAL: 40 };
const _ips = new Map();
let _global = { inicio: 0, n: 0 };

function topeIp(ip, ahora = Date.now()) {
  if (_ips.size > 1000) _ips.clear();
  const marcas = (_ips.get(ip) || []).filter(t => t > ahora - TOPE.VENTANA_MS);
  if (marcas.length >= TOPE.POR_IP) {
    _ips.set(ip, marcas);
    return Math.max(1, Math.ceil((marcas[0] + TOPE.VENTANA_MS - ahora) / 1000));
  }
  marcas.push(ahora);
  _ips.set(ip, marcas);
  return 0;
}
function topeGlobal(ahora = Date.now()) {
  if (ahora - _global.inicio > TOPE.VENTANA_MS) _global = { inicio: ahora, n: 0 };
  if (_global.n >= TOPE.GLOBAL) return Math.max(1, Math.ceil((_global.inicio + TOPE.VENTANA_MS - ahora) / 1000));
  _global.n += 1;
  return 0;
}

/* ── Instrucciones para la IA ─────────────────────────────────────────────── */
const PROMPT = `Eres un asistente que transcribe facturas de proveedores de un supermercado de República Dominicana.
Mira la foto y devuelve SOLO un objeto JSON (sin texto antes ni después) con esta forma exacta:
{
  "numero": "número de la factura tal como aparece (o \\"\\" si no se ve)",
  "fecha": "fecha de emisión en formato AAAA-MM-DD (o \\"\\")",
  "ncf": "NCF o e-CF si aparece (ej. B0100000123 o E310000000123), o \\"\\"",
  "proveedor": { "nombre": "nombre de la empresa que EMITE/VENDE la factura (la del logo o la cabecera), o \\"\\"",
                 "rnc": "RNC de esa empresa emisora tal cual está impreso, o \\"\\"" },
  "cliente_rnc": "RNC del CLIENTE (a quien se le vende, el comprador), o \\"\\"",
  "subtotal": número con el SUBTOTAL del bloque de totales (antes del ITBIS), o null,
  "descuento": número con el DESCUENTO total del bloque de totales, o null,
  "itbis": número con el ITBIS (impuesto) TOTAL cobrado en la factura, o null,
  "total": número con el TOTAL A PAGAR final de la factura (ya con ITBIS), o null,
  "exento": número con el SUB-TOTAL EXENTO / TOTAL EXENTO de la factura completa si aparece (o el Sub-total de la columna NO GRAVADO), o null,
  "tasa_itbis": porcentaje del ITBIS que dice el pie (\"18% ITBIS\" → 18, \"ITBIS 16%\" → 16), o null,
  "lineas": [
    { "codigo": "código del artículo o de barras si aparece, o \\"\\"",
      "descripcion": "descripción del artículo tal como está escrita",
      "cantidad": número de la columna CANT./CANTIDAD tal cual (cajas, fardos o unidades facturadas),
      "cajas": número de la columna CAJA si la factura tiene DOS columnas de cantidad (CAJA y UNIDAD), o null,
      "unidades": número de la columna UNIDAD si la factura tiene DOS columnas de cantidad (CAJA y UNIDAD), o null,
      "unidad": "unidad facturada si aparece (CJ, UND, FD, PQ, SC…) o \\"\\"",
      "empaque": unidades vendibles que trae cada caja/fardo: de la columna de unidad (\\"CJ * 12\\" → 12) o, si no está ahí, de la descripción \\"A/B medida\\" (\\"4/128 OZ\\" → 4, \\"24/350 ML\\" → 24), o null,
      "costo_unitario": precio de UNA unidad facturada (una caja si se factura por caja) SIN ITBIS: la columna PRECIO tal cual (si la línea trae una columna DESCUENTO en pesos, NO la restes tú: va en \"descuento_linea\"),
      "precio_con_itbis": precio de UNA unidad facturada CON ITBIS si hay esa columna, o null,
      "importe": total de la línea SIN ITBIS si hay esa columna, o null (NUNCA el número de la columna DESCUENTO),
      "descuento_linea": número de la columna DESCUENTO (en pesos) de la línea si la hay, o null. El sistema lo resta del VALOR antes del ITBIS,
      "precio_impreso": el número de la columna PRECIO tal cual está impreso en esa línea (también en las de regalo), o null,
      "importe_columna": \"gravado\" si el importe de la línea está en la columna GRAVADO, \"no_gravado\" si está en la columna NO GRAVADO / EXENTO, o null si la factura no tiene esas dos columnas,
      "unidades_totales": número de la columna UNIDADES cuando la factura trae UNIDADES y CAJAS en columnas separadas (total de unidades de la línea), o null,
      "descuento_especial": número (sin signo) de una fila \"Descuento por especial\" / \"Descuento\" SIN código que está justo DEBAJO de esta línea, o null,
      "importe_con_itbis": total de la línea CON ITBIS si hay esa columna (p. ej. VALOR C/ITBIS), o null,
      "itbis": ITBIS de la LÍNEA entera si hay columna de ITBIS (p. ej. VALOR ITBIS), o null,
      "exenta": true si la línea está marcada como exenta (una \\"E\\" junto al código o la cantidad), o false,
      "promocion": true si es una línea de REGALO o bonificación (la columna TOTAL final está en 0.00 o vacía, o el DESCUENTO de la línea es igual a cantidad × precio, o marcada BONIF, PRM, PROMO, REGALO u oferta tipo 5+1), o false }
  ],
  "pagina": { "numero": número de esta página si lo dice (\\"Página 2 de 3\\" → 2), o null,
              "de": total de páginas de la factura si lo dice (\\"Página 2 de 3\\" → 3), o null,
              "cantidad": suma de cantidades del pie de ESTA página (p. ej. \\"Sub total Cantidad Página 2\\"),
              "subtotal": subtotal SIN ITBIS de ESTA página (gravado + exento),
              "itbis": ITBIS de ESTA página,
              "exento": subtotal EXENTO de ESTA página (p. ej. \\"SUB-TOTAL EXENTO Página 2\\"), o null,
              "total": total general de ESTA página } o null si la página no trae totales de página
}
Reglas:
- 🔴 "proveedor" es la empresa que VENDE y emite la factura: su nombre y su RNC suelen estar ARRIBA, junto al logo (p. ej. "MERLODIST, S.R.L. RNC: 130276137"). NO es el bloque "Cliente", "Facturar a", "Vendido a" ni "RNC cliente": ese es el comprador (el supermercado) y va en "cliente_rnc". Si no lo ves claro, pon "".
- Una entrada en "lineas" por cada fila de artículo. NO incluyas filas de subtotal, ITBIS, descuento, total, flete ni notas.
- 🔴 Si hay DOS columnas de cantidad, CAJA y UNIDAD (p. ej. "CAJA 10.00 · UNIDAD 0.00"): copia las dos en "cajas" y "unidades". "cantidad" = CAJA si es mayor que 0; si CAJA es 0, "cantidad" = UNIDAD, "unidad": "UND" y "empaque": 1. El "costo_unitario" es entonces PRECIO CAJA si se factura por caja, o PRECIO (por unidad) si se factura por unidades.
- 🔴 BONIFICACIÓN: si la columna TOTAL final de una línea está en 0.00 o vacía, esa línea es un REGALO aunque tenga precio y aunque la columna DESCUENTO traiga un número (ese descuento es el 100 % del valor): "promocion": true, "costo_unitario": 0, "importe": 0. El número del DESCUENTO va SOLO en "descuento_linea".
- 🔴 "cantidad" es el número de la columna CANT. TAL CUAL. Ejemplo: "1.00 CJ * 12" → cantidad 1, unidad "CJ", empaque 12. "2.00 CJ * 24" → cantidad 2, empaque 24. NUNCA uses el empaque (12, 24…) ni el tamaño del producto (12/32 OZ, 24/350 ML…) como cantidad, y NUNCA multipliques la cantidad por el empaque.
- "costo_unitario" es el precio de UNA unidad facturada SIN ITBIS: la columna PRECIO o PRECIO/UND S/ITBIS (si hay % de descuento, el precio ya descontado). NO le sumes el ITBIS. NO lo dividas entre el empaque.
- 🔴 DESCUENTO EN PESOS POR LÍNEA (columnas PRECIO · VALOR · DESCUENTO · ITBIS · MONTO): copia PRECIO en "costo_unitario" y en "precio_impreso", VALOR (cantidad × precio) en "importe", DESCUENTO en "descuento_linea", ITBIS en "itbis" y MONTO en "importe_con_itbis". Ejemplo: 5 × 2,982.23 = 14,911.15 · descuento 2,910.96 · ITBIS 2,160.03 · monto 14,160.22 → costo_unitario 2982.23, importe 14911.15, descuento_linea 2910.96, itbis 2160.03, importe_con_itbis 14160.22. NO restes tú el descuento.
- 🔴 FACTURAS CON COLUMNAS «GRAVADO» Y «NO GRAVADO» (p. ej. GOYA): el ITBIS NO viene por línea; solo el 18 % al pie. Cada línea tiene su importe en UNA de las dos columnas: si está en GRAVADO → "importe_columna": "gravado" e "itbis": null (el sistema lo calcula); si está en NO GRAVADO → "importe_columna": "no_gravado", "exenta": true, "itbis": 0. NUNCA dejes "importe_columna" en null en una factura así. En "importe" copia el número de esa columna TAL CUAL.
  Columnas «Unidades | Cajas | Codigo»: "cantidad" = CAJAS, "unidades_totales" = UNIDADES, "costo_unitario" = PRECIO (es el precio de UNA caja).
  Ejemplos reales: "24 | 2 | 2195 | 12/12.5 OZ. FL. AGUA DE COCO | 1,380.00 | 2,760.00 |" → cantidad 2, unidades_totales 24, costo_unitario 1380, importe 2760, importe_columna "gravado", itbis null. "14 | 1 | 2612 | 14/32 OZ. ARROZ INTEGRAL | 1,540.00 | | 1,540.00" → cantidad 1, unidades_totales 14, costo_unitario 1540, importe 1540, importe_columna "no_gravado", exenta true, itbis 0.
- 🔴 FILA «Descuento por especial» (sin unidades, sin cajas y sin código, con un número negativo en PRECIO): NO es una línea. Va en "descuento_especial" de la línea de ARRIBA (sin signo). El importe de esa línea de arriba YA lo trae restado: "48 | 2 | 2785 | 24/11.8 OZ AGUA DE COCO | 1,800.00 | 3,312.00" + "Descuento por especial -144.00" → cantidad 2, costo_unitario 1800, importe 3312 (2 × 1,800 − 2 × 144), descuento_especial 144.
- 🔴 NO CORRAS LOS PRECIOS: el PRECIO de cada línea está en la MISMA fila que su código. Las filas de descuento no tienen código: después de ellas, la siguiente línea sigue con SU propio precio. Comprueba cada línea: cantidad (cajas) × precio = importe de su columna (salvo las que tienen descuento especial). Si no cuadra, vuelve a leer ESA fila.
- Pie con dos columnas (Gravado | No gravado): "subtotal" = la suma de los dos Sub-total; "exento" = el Sub-total de NO GRAVADO; "descuento" = la suma de los descuentos del pie (p. ej. «Descuento por Avería»); "itbis" = el ITBIS impreso; "total" = Total General; "tasa_itbis" = el % del ITBIS.
- Comprueba CADA línea: cantidad × precio_con_itbis ≈ importe_con_itbis (o cantidad × costo_unitario ≈ importe). OJO: muchas facturas ponen en la columna TOTAL el importe YA CON ITBIS (cantidad × precio + ITBIS de la línea = TOTAL, p. ej. 10 × 2,443.00 + 3,908.80 = 28,338.80): en ese caso ese TOTAL va en "importe_con_itbis", no en "importe", y la cantidad está bien. Si no cuadra de ninguna de las dos formas, vuelve a leer la columna CANT.
- Si el pie de la página trae "Sub total Cantidad Página", la suma de tus cantidades de esa página debe dar ese número.
- "empaque": léelo de la columna de unidad ("CJ * 12"). Si no está ahí y la descripción trae «A/B medida», el empaque es A: "ACEITE 4/128 OZ" → 4 (4 galones de 128 oz), "24/350 ML" → 24, "1/24/350 ML" → 24. El tamaño de cada unidad (128 OZ, 350 ML, 360 GRS) NUNCA es el empaque. Si B no lleva medida (144/1, 20/5) o no hay nada, pon null: NO lo inventes.
- "itbis" de la línea: cópialo de la columna de ITBIS tal cual. Una casilla vacía NO es exenta: pon null.
- Columna UNIDAD con texto: "Unidad", "UND", "Saco", "Funda" → "unidad" con ese texto y "empaque": 1. "Fardo de 6 Unidades" → "unidad": "Fardo de 6 Unidades" y "empaque": 6. Copia SIEMPRE el texto completo de esa columna en "unidad".
- Línea de REGALO ("promocion": true): copia la cantidad regalada tal cual y pon "costo_unitario": 0 e "importe": 0. NO la juntes con la línea cobrada: va en su propia entrada. Los envases en préstamo (canastas, gavetas) NO son promoción.
- Copia las columnas TAL CUAL están impresas; no calcules tú el ITBIS. Si la columna PRECIO ya trae el ITBIS incluido (precio × cantidad = importe + ITBIS), pon ese precio en "costo_unitario" igualmente, el importe impreso en "importe" y el ITBIS impreso en "itbis": el sistema lo separa.
- TOTALES: casi siempre están al pie de la última página, en un bloque con filas como SUBTOTAL, DESCUENTO, ITBIS (o "ITBIS 18%", "ITBIS 16%", "I.T.B.I.S.", "IMPUESTO", "IMP.") y TOTAL / TOTAL A PAGAR / NETO A PAGAR. Léelo con mucho cuidado, cifra por cifra.
- "itbis" es SOLO el importe del impuesto (no el subtotal ni el total). Si hay varias filas de ITBIS (varias tasas), súmalas. Si la factura dice ITBIS 0 o exento, pon 0.
- Comprueba: normalmente subtotal − descuento + itbis = total. Si no te cuadra, vuelve a leer esas cifras.
- "subtotal", "descuento", "itbis" y "total" son SOLO los de la FACTURA COMPLETA (normalmente al pie de la última página). Los que dicen "Página N" o "van" son de la página: van en "pagina", NO en esos campos. Si esta página no trae los totales de la factura completa, pon null en subtotal, descuento, itbis y total.
- Los números van sin "RD$", sin separador de miles y con punto decimal (1,250.50 → 1250.5). Si la factura usa coma decimal (1.250,50), conviértelo igual.
- Si una línea no muestra el precio por unidad pero sí el importe y la cantidad, pon "costo_unitario": null y rellena "importe".
- Si un dato no se lee con seguridad, pon null (números) o "" (textos). NO inventes datos.
- Las fechas dominicanas suelen venir como DD/MM/AAAA: conviértelas a AAAA-MM-DD.
- Mantén el orden de las líneas de la factura.`;

/* ── Limpieza de lo que devuelve la IA ────────────────────────────────────── */
function aNumero(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).replace(/RD\$|\$|\s/gi, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // 1.250,50
  else if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');                               // 12,50
  else s = s.replace(/,/g, '');                                                                // 1,250.50
  const n = Number(s);
  return isFinite(n) ? n : null;
}
function aTexto(v, max) {
  return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
function aFecha(v) {
  const s = aTexto(v, 20);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) {
    const d = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(s);
    if (d) m = [null, d[3].length === 2 ? '20' + d[3] : d[3], d[2], d[1]];
  }
  if (!m) return '';
  const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || da < 1 || da > 31) return '';
  const dt = new Date(Date.UTC(y, mo - 1, da));
  if (dt.getUTCMonth() !== mo - 1) return '';
  return dt.toISOString().slice(0, 10);
}
const r2 = n => Math.round(n * 100) / 100;
const r3 = n => Math.round(n * 1000) / 1000;

/* 131 · archivo = la factura llegó como .md/.txt: solo entonces se acepta el
 * «costo_unidad_archivo» (costo por unidad ya calculado por el dueño). En fotos
 * y PDF del proveedor se ignora: una columna «precio unidad» sin ITBIS no es eso. */
function limpiar(obj, archivo) {
  const o = (obj && typeof obj === 'object') ? obj : {};
  const lineasIn = Array.isArray(o.lineas) ? o.lineas : (Array.isArray(o.items) ? o.items : []);
  const lineas = [];
  const precios = [];   // 567 · precio impreso de cada regalo (paralelo a lineas)
  for (const x of lineasIn.slice(0, MAX_LINEAS)) {
    if (!x || typeof x !== 'object') continue;
    const descripcion = aTexto(x.descripcion ?? x.description, 200);
    if (!descripcion) continue;
    let cantidad = aNumero(x.cantidad ?? x.qty);
    let costo = aNumero(x.costo_unitario ?? x.precio ?? x.price);
    const precioLeido = aNumero(x.precio_impreso) ?? costo;   // 567 · precio impreso aunque sea regalo
    let imp = aNumero(x.importe);
    const pc = aNumero(x.precio_con_itbis);
    let ic = aNumero(x.importe_con_itbis ?? x.total);
    let emp = aNumero(x.empaque);
    let unidadTxt = aTexto(x.unidad, 10);
    if (!(emp >= 1 && emp <= 1000 && Number.isInteger(emp))) emp = null;   // 1 = se factura por unidad
    /* 576 · Und/caja desde la columna UNIDAD (Coopearroz 2754173): «Unidad»
     * (sacos de 50 y 25 lb) → 1; «Fardo de 6 Unidades» → 6. Antes, si la IA
     * dejaba el empaque vacío, la línea quedaba en «falta und/caja». */
    if (emp === null) {
      const uFull = aTexto(x.unidad, 60);
      const mU = /(?:de|x|\*|\/)\s*(\d{1,4})\s*(?:unidades|unidad|unid|und|uds|u)\b/i.exec(uFull);
      if (mU && Number(mU[1]) >= 1 && Number(mU[1]) <= 1000) emp = Number(mU[1]);
      else if (/^(unidad(es)?|und|unid|uds?|u|saco|sacos|funda|fundas|pieza|piezas|pza|pz|botella|lata|gal[oó]n)\.?$/i.test(uFull.trim())) emp = 1;
    }
    /* 567 · Facturas con DOS columnas de cantidad, CAJA y UNIDAD (Merlodist):
     * «CAJA 0 · UNIDAD 10» son 10 UNIDADES sueltas (empaque 1), no 10 cajas.
     * Si no, la bonificación de 10 unidades se contaba como 10 cajas de 20. */
    const cjs = aNumero(x.cajas), uds = aNumero(x.unidades);
    if (cjs !== null || uds !== null) {
      if (cjs > 0 && !(uds > 0)) cantidad = cjs;
      else if (!(cjs > 0) && uds > 0) { cantidad = uds; emp = 1; unidadTxt = 'UND'; }
    }
    if (cantidad !== null && (cantidad <= 0 || cantidad > 999999)) cantidad = null;
    /* 567 · BONIFICACIÓN con el valor en la columna DESCUENTO (Merlodist:
     * «10 UND × 122.15 · DESCUENTO 1,221.50 · TOTAL 0.00»). La IA ponía ese
     * descuento como importe y la línea se cobraba. Si el descuento de la
     * línea es todo su valor (o es lo mismo que el «importe» leído), es regalo. */
    const descL = aNumero(x.descuento_linea);
    if (descL > 0 && cantidad > 0 && costo > 0) {
      const bruto = cantidad * costo, tol = Math.max(0.05, bruto * 0.003);
      const todo = Math.abs(descL - bruto) <= tol;
      const impEsDesc = imp !== null && Math.abs(imp - descL) <= 0.05;
      if (todo && (impEsDesc || imp === null || imp === 0 || x.promocion === true)) {
        imp = 0; costo = 0; ic = ic > 0 ? 0 : ic;
      }
    }
    /* 567 · Regla del dueño: TOTAL final de la línea en 0.00 = bonificación,
     * aunque la línea traiga precio. Si la IA la marca como regalo y el total
     * impreso es 0, lo que leyó como «importe» era el descuento. */
    if (x.promocion === true && ic === 0) { imp = 0; costo = 0; }
    /* 574 · DESCUENTO DE LA LÍNEA EN PESOS (César Iglesias FV-0971253203:
     * 5 FA × PRECIO 2,982.23 = VALOR 14,911.15 · DESCUENTO 2,910.96 · ITBIS
     * 2,160.03 · MONTO 14,160.22). La IA copiaba PRECIO y VALOR y el descuento
     * se quedaba fuera: costo por unidad 93.18 en vez de 77.33 (cálculo del
     * dueño). Se resta AQUÍ: base = VALOR − DESCUENTO; costo = base ÷ cantidad.
     * Nunca dos veces: si el precio leído ya es menor que el impreso, o
     * VALOR + ITBIS ya da el MONTO, el descuento ya estaba dentro. */
    let descAplicado = 0;
    const itL = aNumero(x.itbis);
    if (descL > 0 && cantidad > 0 && costo > 0) {
      const bruto = cantidad * costo, tol = Math.max(0.05, bruto * 0.002);
      const neto = bruto - descL;
      const it = itL > 0 ? itL : 0;
      const yaDentro = (precioLeido > 0 && costo < precioLeido - 0.005) ||
        (ic > 0 && Math.abs(bruto + it - ic) <= tol && Math.abs(neto + it - ic) > tol);
      if (neto > tol && !yaDentro) {
        const cuadra = (ic > 0 && Math.abs(neto + it - ic) <= tol) || imp === null ||
          Math.abs(imp - bruto) <= tol || Math.abs(imp - neto) <= tol || (it > 0 && Math.abs(imp - (neto + it)) <= tol);
        if (cuadra) {
          // la IA puso el MONTO (con ITBIS) como importe
          if (imp !== null && it > 0 && Math.abs(imp - (neto + it)) <= tol && Math.abs(imp - neto) > tol && !(ic > 0)) ic = imp;
          imp = r2(neto);
          costo = neto / cantidad;
          descAplicado = r2(descL);
        }
      }
    }
    /* 567 · El TOTAL impreso de la línea YA trae el ITBIS (Merlodist:
     * 10 × 2,443.00 + 3,908.80 = 28,338.80) y la IA lo puso como «importe».
     * La cantidad está bien: el importe pasa a «con ITBIS» y no se corrige. */
    const itPre = aNumero(x.itbis);
    if (imp > 0 && costo > 0 && cantidad > 0 && itPre > 0) {
      const bruto = cantidad * costo, tol = Math.max(0.05, (bruto + itPre) * 0.003);
      if (Math.abs(imp - (bruto + itPre)) <= tol && Math.abs(imp - bruto) > tol) {
        if (!(ic > 0)) ic = imp;
        imp = r2(bruto);
      }
    }
    /* 564 · Caso B (p. ej. Carbec): el PRECIO impreso ya trae el ITBIS y el
     * IMPORTE es la base: cantidad × precio = importe + ITBIS (de la línea, o
     * por unidad × cantidad). Se separa AQUÍ: costo = base por unidad e ITBIS
     * de la línea aparte. Así el costo por unidad sale = precio impreso (como
     * pide el método) y la cantidad no se «corrige» por error abajo
     * (importe ÷ precio con ITBIS daría 0.85 × la cantidad). */
    const itRaw = aNumero(x.itbis);
    let itbisB = null;
    if (imp > 0 && costo > 0 && cantidad > 0 && itRaw > 0) {
      const bruto = cantidad * costo, tol = Math.max(0.05, bruto * 0.003);
      if (Math.abs(bruto - (imp + itRaw)) <= tol) itbisB = itRaw;
      else if (Math.abs(bruto - (imp + cantidad * itRaw)) <= tol) itbisB = cantidad * itRaw;   // ITBIS impreso por unidad
    }
    if (itbisB !== null) costo = imp / cantidad;
    /* 565 · Regalo / bonificación: solo si la línea NO cobra nada (importe 0 o
     * vacío y precio 0 o vacío). Si la IA la marca pero trae importe, no es un
     * regalo: se trata como una línea normal. */
    const promocion = (imp === null || imp === 0) && (costo === null || costo === 0) &&
      (x.promocion === true || (imp === 0 && costo === 0));
    if (promocion) costo = 0;
    /* 562 · La cantidad se COMPRUEBA con los importes impresos de la línea:
     * importe / precio (sin ITBIS) o, si no, importe C/ITBIS / precio C/ITBIS.
     * Si la IA tomó el empaque como cantidad («1.00 CJ * 12» leído como 12),
     * los importes lo delatan y se corrige aquí, no se confía en la IA. */
    /* Primero el par CON ITBIS (son dos columnas impresas: PRECIO/UND C/ITBIS y
     * VALOR C/ITBIS); el par sin ITBIS a veces lo calcula la propia IA con su
     * cantidad equivocada y se «confirmaría» solo. */
    /* 575 · FACTURAS CON COLUMNAS «GRAVADO / NO GRAVADO» (Goya 272225): el
     * importe impreso en esa columna MANDA (ya trae el «Descuento por
     * especial»). Unidades ÷ Cajas = und/caja (método del dueño: el importe
     * se divide entre las UNIDADES: 5,040 ÷ 36, no ÷ 18). Si cajas × precio no
     * da el importe: o es el descuento especial (se anota), o la IA corrió el
     * precio de fila (se corrige: precio = importe ÷ cajas, y se avisa). */
    const colTxt = String(x.importe_columna || '').toLowerCase().replace(/[\s_.-]/g, '');
    const colGrav = colTxt === 'gravado';
    const colExe = colTxt === 'nogravado' || colTxt === 'exento';
    let precioCorr = false, colOK = false;
    if ((colGrav || colExe) && imp > 0 && cantidad > 0 && !promocion) {
      const uTot = aNumero(x.unidades_totales);
      if (uTot > 0 && uTot <= 999999) {
        const k = uTot / cantidad;
        if (Math.abs(k - Math.round(k)) < 1e-6 && Math.round(k) >= 1 && Math.round(k) <= 1000) emp = Math.round(k);
        else if (Number.isInteger(uTot)) { cantidad = uTot; emp = 1; unidadTxt = 'UND'; }   // la IA confundió cajas y unidades
      }
      const tolC = Math.max(0.05, imp * 0.002);
      if (!(costo > 0)) costo = imp / cantidad;
      else if (Math.abs(cantidad * costo - imp) > tolC) {
        const dif = cantidad * costo - imp, esp = aNumero(x.descuento_especial);
        if (dif > 0 && esp > 0 && (Math.abs(dif - esp * cantidad) <= tolC || Math.abs(dif - esp) <= tolC)) descAplicado = r2(dif);
        else precioCorr = true;
        costo = imp / cantidad;
      }
      colOK = true;
    }
    const ref = (ic > 0 && pc > 0) ? ic / pc : ((imp > 0 && costo > 0) ? imp / costo : null);
    let corregida = false, revisar = false;
    /* 567 · Antes de «corregir»: si cantidad × precio (+ ITBIS impreso de la
     * línea) ya da alguno de los totales impresos, la cantidad está bien.
     * Merlodist: 10 × 2,443 + 3,908.80 = 28,338.80 → se dejaba en 11.805. */
    let confirmada = false;
    if (cantidad > 0 && costo > 0) {
      const bruto = cantidad * costo, tol = Math.max(0.05, bruto * 0.003);
      const it = itPre > 0 ? itPre : 0;
      confirmada = [imp, ic].some(t => t > 0 && (Math.abs(t - bruto) <= tol || (it && Math.abs(t - (bruto + it)) <= tol)));
    }
    if (!confirmada && !colOK && ref !== null && ref > 0 && ref <= 999999) {
      if (cantidad === null || Math.abs(cantidad - ref) > Math.max(0.011, ref * 0.01)) {
        /* 567 · Las cajas/unidades se compran ENTERAS: una cantidad entera no
         * se cambia por una con decimales (11.805). Se deja y se pide revisar. */
        const refEntera = Math.abs(ref - Math.round(ref)) <= 0.02;
        /* 574 · VALOR menor que cantidad × precio y VALOR + ITBIS = MONTO (tres
         * columnas impresas que cuadran): el descuento ya está dentro del VALOR.
         * La cantidad está bien; el costo es VALOR ÷ cantidad. */
        const itE = itPre > 0 ? itPre : 0;
        const descDentro = cantidad !== null && Number.isInteger(cantidad) && !refEntera &&
          imp > 0 && costo > 0 && imp < cantidad * costo && ic > 0 && itE > 0 &&
          Math.abs(imp + itE - ic) <= Math.max(0.05, ic * 0.002);
        if (descDentro) { descAplicado = r2(cantidad * costo - imp); costo = imp / cantidad; }
        else if (cantidad !== null && Number.isInteger(cantidad) && !refEntera) revisar = true;
        else { cantidad = r3(ref); corregida = true; }
      }
    }
    // Sin corrección y la cantidad es justo el empaque de la caja: que lo mire una persona.
    if (!corregida && cantidad !== null && emp > 1 && cantidad === emp) revisar = true;
    if ((costo === null || costo < 0) && imp !== null && imp >= 0 && cantidad) costo = imp / cantidad;
    if (costo !== null && (costo < 0 || costo > 99999999)) costo = null;
    /* 563 · ITBIS de la LÍNEA (método de costeo): primero la resta de dos
     * columnas impresas (VALOR C/ITBIS − cantidad × precio sin ITBIS); si no
     * hay, la columna de ITBIS. Se guarda el importe, nunca una tasa
     * reconstruida (hay facturas con 16 % y 18 % mezclados). */
    let itbis = itbisB !== null ? r2(itbisB) : null;
    if (itbis === null && ic > 0 && costo !== null && cantidad) {
      const d = ic - r2(cantidad * costo);
      if (d >= -0.02) itbis = r2(Math.max(0, d));
    }
    if (itbis === null) {
      const it = aNumero(x.itbis);
      if (it !== null && it >= 0 && it < 1e9) itbis = r2(it);
    }
    const exenta = (x.exenta === true || colExe) && (itbis === null || itbis === 0);
    if (exenta) itbis = 0;
    // 131 · costo por unidad que trae el archivo (.md): se copia tal cual
    let cuArch = archivo ? aNumero(x.costo_unidad_archivo) : null;
    if (!(cuArch > 0 && cuArch < 1e8)) cuArch = null;
    lineas.push({
      codigo: aTexto(x.codigo ?? x.code, 40),
      descripcion,
      cantidad: cantidad === null ? null : r3(cantidad),
      costo_unitario: costo === null ? null : r2(costo),
      unidad: unidadTxt,
      empaque: emp,
      itbis,
      exenta,
      precio_con_itbis_incluido: itbisB !== null,
      descuento: descAplicado,   // 574 · descuento de la línea ya restado del precio
      gravado: colGrav ? true : (colExe ? false : null),   // 575 · columna GRAVADO / NO GRAVADO
      precio_corregido: precioCorr,                        // 575 · precio = importe ÷ cajas
      corregida,
      revisar,
      costo_unidad_archivo: cuArch === null ? null : Math.round(cuArch * 10000) / 10000,   // 131
    });
    precios.push(promocion ? precioLeido : null);
  }
  /* 567 · Bonificación en UNIDADES sueltas aunque la IA no separe CAJA/UNIDAD:
   * si el precio impreso del regalo × el empaque de la línea cobrada del mismo
   * código da el precio de la caja (122.15 × 20 = 2,443), el regalo son
   * unidades (empaque 1), no cajas. Merlodist: 200 + 10 = 210 unidades. */
  lineas.forEach((g, i) => {
    const p = precios[i];
    if (!(p > 0) || g.costo_unitario !== 0) return;
    const cod = g.codigo.toUpperCase(), des = g.descripcion.toUpperCase();
    const pag = lineas.find(l => l !== g && l.costo_unitario > 0 && l.empaque > 1 &&
      (cod && l.codigo ? l.codigo.toUpperCase() === cod : l.descripcion.toUpperCase() === des));
    if (!pag) return;
    const caja = pag.precio_con_itbis_incluido ? null : pag.costo_unitario;
    if (caja && Math.abs(p * pag.empaque - caja) <= Math.max(0.05, caja * 0.005)) {
      g.empaque = 1;
      if (!g.unidad) g.unidad = 'UND';
    }
  });
  const monto = (v, cero) => {
    const n = aNumero(v);
    return n !== null && (cero ? n >= 0 : n > 0) && n < 1e9 ? r2(n) : null;
  };
  const pg = (o.pagina && typeof o.pagina === 'object') ? o.pagina : null;
  const entero = v => { const n = aNumero(v); return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null; };
  const pagina = pg ? {
    numero: entero(pg.numero),
    de: entero(pg.de),
    cantidad: monto(pg.cantidad, false),
    subtotal: monto(pg.subtotal, true),
    itbis: monto(pg.itbis, true),
    exento: monto(pg.exento, true),
    total: monto(pg.total, false),
  } : null;
  /* 568 · Proveedor (empresa EMISORA): nombre y RNC. El RNC se deja solo en
   * dígitos (9 = RNC, 11 = cédula). Si coincide con el del cliente, la IA
   * tomó al comprador: se descarta ese RNC. */
  const pv = (o.proveedor && typeof o.proveedor === 'object') ? o.proveedor : {};
  const soloDig = v => aTexto(v, 30).replace(/\D/g, '');
  let rncProv = soloDig(pv.rnc ?? o.proveedor_rnc ?? o.rnc_proveedor);
  const rncCli = soloDig(o.cliente_rnc);
  if (!(rncProv.length === 9 || rncProv.length === 11) || (rncCli && rncProv === rncCli)) rncProv = '';
  const proveedor = {
    nombre: aTexto(pv.nombre ?? (typeof o.proveedor === 'string' ? o.proveedor : ''), 120),
    rnc: rncProv,
  };
  return {
    numero: aTexto(o.numero, 40),
    fecha: aFecha(o.fecha),
    ncf: aTexto(o.ncf, 20),
    proveedor: proveedor.nombre || proveedor.rnc ? proveedor : null,
    cliente_rnc: (rncCli.length === 9 || rncCli.length === 11) ? rncCli : '',
    pagina: pagina && Object.values(pagina).some(v => v !== null) ? pagina : null,
    subtotal: monto(o.subtotal, false),
    descuento: monto(o.descuento, true),
    itbis: monto(o.itbis ?? o.impuesto, true),
    exento: monto(o.exento, true),
    total: monto(o.total, false),
    // 575 · % del ITBIS del pie (solo tasas dominicanas razonables)
    tasa_itbis: (() => { const t = aNumero(o.tasa_itbis); return t > 0 && t <= 30 ? t : null; })(),
    lineas,
  };
}

/* Saca el objeto JSON de la respuesta de la IA. Devuelve { obj, cortada } o null.
 * 588 · Más tolerante (DeepSeek a veces añade texto, comas sobrantes o se corta):
 *   1) quita <think>…</think> y las vallas ```json;
 *   2) prueba el texto entero, y si no, desde la primera «{» hasta la última «}»
 *      (también sin comas sobrantes antes de «]» o «}»);
 *   3) si la respuesta se CORTÓ sin cerrar, recupera las líneas completas
 *      (cortada = true: el servidor avisa de que pueden faltar las últimas). */
function sacarJson(texto) {
  const t = String(texto || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '').trim();
  if (!t) return null;
  const probar = s => {
    try { const o = JSON.parse(s); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; }
    catch { return null; }
  };
  const sinComas = s => s.replace(/,\s*([\]}])/g, '$1');
  let o = probar(t);
  if (o) return { obj: o, cortada: false };
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    const s = t.slice(a, b + 1);
    o = probar(s) || probar(sinComas(s));
    if (o) return { obj: o, cortada: false };
  }
  if (a >= 0) {
    o = repararCortado(t.slice(a));
    if (o) return { obj: o, cortada: true };
  }
  return null;
}

/* 588 · Respuesta cortada (factura larga): se cierra en el último objeto o
 * lista COMPLETO y se añaden los cierres que faltan. Solo vale si quedan
 * líneas de productos. Nunca inventa datos: lo incompleto se descarta. */
function repararCortado(s) {
  const pila = [], cortes = [];
  let enStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (enStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') enStr = false;
      continue;
    }
    if (ch === '"') enStr = true;
    else if (ch === '{' || ch === '[') pila.push(ch);
    else if (ch === '}' || ch === ']') {
      pila.pop();
      if (pila.length) cortes.push({ i: i + 1, pila: pila.slice() });
    }
  }
  for (let k = cortes.length - 1, n = 0; k >= 0 && n < 300; k--, n++) {
    const c = cortes[k];
    const cierre = c.pila.slice().reverse().map(x => (x === '{' ? '}' : ']')).join('');
    const cand = (s.slice(0, c.i) + cierre).replace(/,\s*([\]}])/g, '$1');
    try {
      const o = JSON.parse(cand);
      const ls = o && (Array.isArray(o.lineas) ? o.lineas : o.items);
      if (Array.isArray(ls) && ls.length) return o;
    } catch { /* probar un corte anterior */ }
  }
  return null;
}

/* 598 · Cuando llega el TEXTO del PDF en vez de la foto. */
const AVISO_TEXTO = `

🔴 ESTA VEZ NO HAY FOTO: recibes el TEXTO de la página, sacado del PDF de la factura.
- Cada renglón del PDF va en su propia línea, de arriba abajo; dentro del renglón, las columnas van separadas por « | » en el mismo orden (de izquierda a derecha) que en la factura.
- El renglón con los nombres de columnas (CÓDIGO, DESCRIPCIÓN, CANT, PRECIO…) es la cabecera de la tabla: úsalo para saber qué número es cada columna.
- Una descripción larga puede venir partida en dos renglones (uno solo con texto, sin cifras): júntala con la línea de su código.
- Todas las reglas de arriba valen igual: donde dicen «foto», entiende «este texto». Copia las cifras TAL CUAL aparecen.

TEXTO DE LA PÁGINA:
`;

/* 605 · Cuando la factura llega como ARCHIVO DE TEXTO (.md / .txt) que subió
 * el empleado (pedido del dueño 26-dic: más rápido y barato que una foto). */
const AVISO_ARCHIVO = `

🔴 ESTA VEZ NO HAY FOTO: recibes la factura ya pasada a un ARCHIVO DE TEXTO (Markdown o texto plano).
- Las tablas usan el formato Markdown: cada renglón va entre « | » y las columnas van separadas por « | ». La primera fila de cada tabla es la cabecera (nombres de las columnas); la fila «|---|---|» es solo la raya de separación: ignórala.
- Puede haber varias tablas (emisor, cliente, renglones, totales). Las LÍNEAS de la factura son SOLO las filas de la tabla de productos/renglones. Los totales (subtotal o importe bruto, descuentos, ITBIS, total o importe neto) salen de la tabla de totales del pie.
- Los asteriscos (**negrita**), las comillas invertidas y los títulos con # son solo formato: ignóralos. Una celda con «—» o vacía significa sin valor (null o 0).
- Si el archivo trae NOTAS o explicaciones, úsalas solo para entender las columnas (por ejemplo cuántas unidades trae cada caja o qué columna ya lleva el ITBIS). Las cifras se copian TAL CUAL de las tablas.
- Si el archivo trae una sección de «Instrucciones para el modelo», SÍGUELA para interpretar las columnas (empaque, regalos, ITBIS).
- 🔴 COSTO POR UNIDAD YA CALCULADO: si la tabla de renglones trae una columna con el costo de UNA unidad vendible ya calculado (p. ej. «COSTO x BOLSA», «Costo x unidad», «Costo/unidad», «Costo unitario final»), añade en CADA línea el campo "costo_unidad_archivo" con ese número TAL CUAL, también en las líneas de regalo o promoción. NO lo recalcules ni lo corrijas: lo calculó el dueño y es el que manda. NO uses columnas de referencia por libra o por kilo («COSTO x LB (ref.)»), ni el PRECIO del paquete o de la caja. Si no hay esa columna, "costo_unidad_archivo": null.
- Todas las reglas de arriba valen igual: donde dicen «foto», entiende «este archivo».

TEXTO DEL ARCHIVO:
`;

/* 588/598 · Una llamada al lector (DeepSeek o Groq). entrada = { imagen } o { texto }.
 * modoJson = pedir la respuesta en modo JSON. */
async function llamarIA(cfg, entrada, aviso, modoJson, tiempoMs) {
  const plazo = AbortSignal.timeout(Math.max(5_000, Math.min(DEEPSEEK_TIMEOUT_MS, tiempoMs || DEEPSEEK_TIMEOUT_MS)));
  const content = entrada.texto
    ? PROMPT + aviso + (entrada.archivo ? AVISO_ARCHIVO : AVISO_TEXTO) + entrada.texto
    : [
        { type: 'text', text: PROMPT + aviso },
        { type: 'image_url', image_url: { url: entrada.imagen } },
      ];
  const cuerpo = {
    model: cfg.modelo,
    temperature: 0,
    max_tokens: cfg.maxTokens,
    messages: [{ role: 'user', content }],
    ...cfg.extra,
  };
  if (modoJson) cuerpo.response_format = { type: 'json_object' };
  return fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.clave}`, ...(cfg.cabeceras || {}) },
    body: JSON.stringify(cuerpo),
    signal: plazo,
  });
}

/* 598 · Texto de la página: sin caracteres de control y sin espacios al final. */
function limpiarTextoPagina(s) {
  return String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** GET /api/factura-ia — salud: solo dice si está configurado (nunca la clave). */
export function onRequestGet(context) {
  const env = context.env || {};
  const dsCfg = lectorCfg(env, 'deepseek', true);   // 609 · directo o por OpenRouter
  const hay = Boolean(dsCfg.clave);
  const hayGroq = Boolean(env.GROQ_API_KEY);
  const orCfg = lectorCfg(env, 'openrouter', true);   // 607
  const hayOr = Boolean(orCfg.clave && orCfg.modelo);
  return json({
    openrouter: hayOr,
    modelo_openrouter: hayOr ? orCfg.modelo : '',
    ok: true,
    servicio: 'lector-facturas-casamota',
    lector: 'DeepSeek',
    configurado: hay,
    modelos: hay ? [`DeepSeek · ${dsCfg.modelo}${dsCfg.viaOpenRouter ? ' (vía OpenRouter)' : ''}`] : [],
    deepseek_via: dsCfg.viaOpenRouter ? 'openrouter' : 'directo',
    // 598 · IA de respaldo (solo a mano, con el botón «Probar con la otra IA»)
    respaldo: hayGroq,
    modelos_respaldo: hayGroq
      ? [`Groq · ${lectorCfg(env, 'groq', false).modelo} (texto)`, `Groq · ${lectorCfg(env, 'groq', true).modelo} (fotos)`]
      : [],
  });
}

/** POST /api/factura-ia — { imagen: "data:image/jpeg;base64,..." }
 * 595 · Pase lo que pase, contesta SIEMPRE con JSON y el motivo (antes un
 * fallo interno salía como una página de error de Cloudflare sin explicación). */
export async function onRequestPost(context) {
  try {
    return await atender(context);
  } catch (e) {
    const msg = String((e && (e.message || e)) || 'sin detalle').replace(/\s+/g, ' ').slice(0, 160);
    return json({ ok: false, error: `El lector de facturas falló por dentro (${msg}). Vuelve a pulsar «Analizar con IA»; si sigue, mete las líneas a mano.` }, 500);
  }
}

async function atender(context) {
  const { request, env } = context;

  if (!env || (!env.DEEPSEEK_API_KEY && !env.GROQ_API_KEY && !env.OPENROUTER_API_KEY)) {
    return json({ ok: false, error: 'Falta DEEPSEEK_API_KEY en Cloudflare (Settings → Variables and Secrets).' }, 500);
  }

  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return json({ ok: false, error: 'Origen no permitido.' }, 403);
  }

  const vale = (request.headers.get('X-CM-Vale') || '').trim();
  if (vale.length < VALE_MIN_LARGO) {
    return json({ ok: false, error: 'Solo para el personal con sesión en el panel.' }, 401);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'desconocida';
  const esperaIp = topeIp(ip);
  if (esperaIp) {
    return json({ ok: false, error: `Demasiadas lecturas seguidas. Espera ${esperaIp} s.`, espera: esperaIp }, 429, { 'Retry-After': String(esperaIp) });
  }

  const permiso = await comprobarPermiso(vale);
  if (!permiso.ok) return json({ ok: false, error: permiso.error }, permiso.status);

  const esperaG = topeGlobal();
  if (esperaG) {
    return json({ ok: false, error: `El lector está ocupado. Prueba en ${esperaG} s.`, espera: esperaG }, 429, { 'Retry-After': String(esperaG) });
  }

  const largo = Number(request.headers.get('Content-Length') || 0);
  if (largo > MAX_BODY_BYTES) return json({ ok: false, error: 'La foto es demasiado grande.' }, 413);
  const cuerpoTxt = await request.text();
  if (cuerpoTxt.length > MAX_BODY_BYTES) return json({ ok: false, error: 'La foto es demasiado grande.' }, 413);

  let body;
  try { body = JSON.parse(cuerpoTxt); } catch { return json({ ok: false, error: 'Petición no válida.' }, 400); }
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'Petición no válida.' }, 400);

  /* 598 · Qué IA lee (DeepSeek, o Groq solo cuando el empleado lo pide) y qué
   * se lee: el TEXTO de la página del PDF si llega, si no la foto. */
  const lector = body.lector === 'groq' || body.lector === 'openrouter' ? body.lector : 'deepseek';
  let entrada;
  const textoPag = typeof body.texto === 'string' ? limpiarTextoPagina(body.texto) : '';
  const esArchivo = body.fuente === 'archivo';   // 605 · .md / .txt subido por el empleado
  if (textoPag) {
    const que = esArchivo ? 'El archivo de texto' : 'El texto de esta página del PDF';
    if (textoPag.length > MAX_TEXTO_CHARS) return json({ ok: false, error: `${que} es demasiado largo (máximo ${MAX_TEXTO_CHARS} letras): divídelo en dos.`, usar_foto: true }, 413);
    if (textoPag.length < 20) return json({ ok: false, error: `${que} está vacío.`, usar_foto: true }, 400);
    entrada = { texto: textoPag, archivo: esArchivo };
  } else {
    const imagen = typeof body.imagen === 'string' ? body.imagen : '';
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imagen)) {
      return json({ ok: false, error: 'Falta la foto o no es JPG/PNG/WebP.' }, 400);
    }
    if (imagen.length > MAX_IMAGEN_CHARS) return json({ ok: false, error: 'La foto es demasiado grande.' }, 413);
    entrada = { imagen };
  }
  const cfg = lectorCfg(env, lector, !entrada.texto);
  if (lector === 'openrouter' && (!cfg.clave || !cfg.modelo)) {   // 607
    return json({ ok: false, sin_respaldo: true, error: !cfg.clave
      ? 'OpenRouter no está configurado: falta OPENROUTER_API_KEY en Cloudflare (Settings → Variables and Secrets).'
      : 'OpenRouter no está configurado: falta OPENROUTER_MODEL en Cloudflare con el nombre exacto del modelo (el que sale en openrouter.ai/models).' }, 500);
  }
  if (!cfg.clave) {
    return json(lector === 'groq'
      ? { ok: false, sin_respaldo: true, error: 'La IA de respaldo no está configurada: falta GROQ_API_KEY en Cloudflare (Settings → Variables and Secrets).' }
      : { ok: false, error: 'Falta DEEPSEEK_API_KEY en Cloudflare (Settings → Variables and Secrets).' }, 500);
  }

  /* 559 · Factura de varias páginas: el panel manda una página por petición
   * y dice cuál es; la IA sabe así que puede no haber totales en esta. */
  const de = Number.isInteger(body.de) && body.de > 1 && body.de <= 20 ? body.de : 1;
  const pagina = Number.isInteger(body.pagina) && body.pagina >= 1 && body.pagina <= de ? body.pagina : 1;
  const aviso = de > 1
    ? `\nEsta es la PÁGINA ${pagina} DE ${de} de la MISMA factura.` +
      (pagina < de ? ' Probablemente no tiene el bloque de totales: si no lo ves, pon null en subtotal, descuento, itbis y total.' : ' Es la última: el bloque de totales suele estar al pie.')
    : '';

  /* 598 · Se lee con la IA pedida. Si falla, se dice claro por qué; NUNCA se
   * pasa sola a la otra IA (eso lo decide el empleado con el botón). */
  const r = await probarIA(cfg, entrada, aviso);
  if (!r.ok) {
    const extra = r.espera ? { 'Retry-After': String(r.espera) } : {};
    return json({ ok: false, error: r.error, espera: r.espera || 0, diario: !!r.diario, lector: cfg.id }, r.status || 502, extra);
  }
  const factura = limpiar(r.crudo, !!entrada.archivo);   // 131
  const avisoModelo = r.cortada
    ? `La respuesta de ${cfg.nombre} se cortó: se aprovecharon ${factura.lineas.length} líneas completas y pueden faltar las últimas. Compáralas con la factura${entrada.texto ? '' : ' (si faltan, sube la factura en dos fotos)'}.`
    : '';
  return json({
    ok: true, lector: cfg.id, fuente: entrada.archivo ? 'archivo' : (entrada.texto ? 'texto' : 'foto'),
    modelo: `${cfg.nombre} · ${cfg.modelo}${cfg.viaOpenRouter ? ' · vía OpenRouter' : ''}${entrada.archivo ? ' · archivo de texto' : (entrada.texto ? ' · texto del PDF' : '')}`,
    aviso_modelo: avisoModelo, factura,
  });
}

/* 588/598 · Una lectura con la IA de cfg (DeepSeek o Groq). Devuelve
 *   { ok: true, crudo, cortada }                    → leyó la factura
 *   { ok: false, status, error, espera?, diario? }  → no pudo: mensaje claro para el panel
 * Respuesta ilegible o vacía en modo JSON → se repite UNA vez sin modo JSON.
 * Ocupado (429/503) o fallo suyo (5xx) → status 429 + espera: el panel reintenta solo.
 * Todo dentro de PRESUPUESTO_MS (595: Cloudflare corta hacia los 100 s). */
async function probarIA(cfg, entrada, aviso) {
  // 609 · `or` = la llamada va por OpenRouter (botón OpenRouter o DeepSeek por OpenRouter):
  // mismos avisos de saldo y errores del proveedor
  const N = cfg.nombre, modelo = cfg.modelo, groq = cfg.id === 'groq', or = cfg.id === 'openrouter' || !!cfg.viaOpenRouter;
  const fin = Date.now() + PRESUPUESTO_MS;
  let motivo = '';
  let sinExtra = false;
  // 607 · OpenRouter: UN intento sin modo JSON (no todos sus modelos lo admiten
  // y cada llamada se cobra; las instrucciones ya piden «SOLO un objeto JSON»)
  // 609 · DeepSeek (directo o por OpenRouter) mantiene sus 2 intentos: modo JSON y sin él
  const modos = cfg.id === 'openrouter' ? [false] : [true, false];
  for (let k = 0; k < modos.length; k++) {
    const modoJson = modos[k];
    const queda = fin - Date.now();
    if (k > 0 && queda < MIN_SEGUNDO_MS) {   // 595 · sin tiempo para el 2.º intento
      return { ok: false, status: 429, espera: ESPERA_FALLO_S,
        error: `${N} no devolvió las líneas a tiempo (${motivo || 'sin respuesta legible'}). Se vuelve a intentar en ${ESPERA_FALLO_S} s.` };
    }
    let res;
    try {
      res = await llamarIA(sinExtra ? { ...cfg, extra: {} } : cfg, entrada, aviso, modoJson, queda);
    } catch (e) {
      const tarde = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
      return { ok: false, status: 504,
        error: tarde ? `${N} tardó demasiado. Prueba otra vez${entrada.texto ? '' : ', con una foto más clara o con la factura en dos fotos'}.` : `No se pudo contactar con ${N}. Revisa la conexión y prueba otra vez.` };
    }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      let msg = '';
      try { msg = (JSON.parse(t).error || {}).message || ''; } catch { msg = t.slice(0, 160); }
      msg = String(msg).slice(0, 200);
      // 607 · OpenRouter sin saldo (402) o la petición pide más de lo que queda
      if (or && (res.status === 402 || /insufficient credits|more credits|can only afford/i.test(msg))) {
        return { ok: false, status: 502, error: 'La cuenta de OpenRouter no tiene saldo suficiente: recárgala en openrouter.ai › Credits y vuelve a intentarlo.' };
      }
      // 598 · el modelo no admite el ajuste de «pensar» (reasoning_*) → se repite sin él
      if (!sinExtra && res.status === 400 && Object.keys(cfg.extra || {}).length && /reasoning/i.test(msg)) {
        sinExtra = true; k--;
        continue;
      }
      // el modelo no acepta el modo JSON (o Groq no pudo validar su JSON) → se prueba sin él
      if (modoJson && (res.status === 400 || res.status === 422) && /response_format|json/i.test(msg) && !/image/i.test(msg)) {
        motivo = 'no acepta el modo JSON';
        continue;
      }
      if (res.status === 401) return { ok: false, status: 502, error: `La clave de ${N} (${cfg.variableClave}) no es válida: revísala en Cloudflare.` };
      if (res.status === 402 && !groq) return { ok: false, status: 502, error: 'La cuenta de DeepSeek no tiene saldo: recárgala en platform.deepseek.com y vuelve a intentarlo.' };
      if (res.status === 429 && groq && /(per day|\bTPD\b|\bRPD\b)/i.test(msg)) {
        return { ok: false, status: 429, diario: true,
          error: 'Groq llegó a su límite de hoy (cuenta gratuita). Prueba mañana o mete las líneas a mano.' };
      }
      if (or && res.status === 403) {
        return { ok: false, status: 502, error: `OpenRouter rechazó la petición con el modelo «${modelo}»${msg ? ' (' + msg.slice(0, 120) + ')' : ''}: revisa el modelo en OPENROUTER_MODEL o los permisos de la clave.` };
      }
      if (res.status === 429 || res.status === 503 || res.status === 529) {
        const ra = Number(res.headers.get('retry-after'));
        const seg = ra > 0 && ra <= 120 ? Math.ceil(ra) : DEEPSEEK_ESPERA_S;
        return { ok: false, status: 429, espera: seg, error: `${N} está ocupado. Se vuelve a intentar en ${seg} s.` };
      }
      if (res.status === 413) return { ok: false, status: 413, error: `La página es demasiado grande para ${N}.` };
      // 595 · fallo suyo (500/502/504): es pasajero → el panel reintenta solo
      if (res.status >= 500) {
        return { ok: false, status: 429, espera: ESPERA_FALLO_S,
          error: `${N} tuvo un fallo (${res.status}). Se vuelve a intentar en ${ESPERA_FALLO_S} s.` };
      }
      // 598 · Groq: modelo sin activar en «Allowed Models» o que no existe
      if (groq && (res.status === 403 || res.status === 404 || /(blocked|permission|does not exist|not found|do not have access)/i.test(msg))) {
        return { ok: false, status: 502,
          error: `El modelo «${modelo}» no está activado en Groq: márcalo en console.groq.com › Settings › Allowed Models (organización y proyecto) o pon otro en ${cfg.variableModelo} (Cloudflare).` };
      }
      if (!entrada.texto && /(image|vision|multimodal|image_url|unknown variant|content.*(type|part))/i.test(msg)) {
        return { ok: false, status: 502,
          error: `El modelo «${modelo}» de ${N} no lee fotos: pon en ${cfg.variableModelo} (Cloudflare) uno que las lea${groq ? ', o sube la factura en PDF' : ''}.` };
      }
      if (res.status === 404 || (/model/i.test(msg) && /(not exist|not found|invalid)/i.test(msg))) {
        return { ok: false, status: 502, error: `El modelo «${modelo}» no existe en ${N}: revisa ${cfg.variableModelo} en Cloudflare.` };
      }
      return { ok: false, status: 502, error: `${N} respondió con un error (${res.status})${msg ? ': ' + msg.slice(0, 160) : ''}.` };
    }
    let datos;
    try { datos = await res.json(); } catch { motivo = 'respuesta no válida'; continue; }
    // 607 · OpenRouter puede contestar 200 con { error } (el proveedor del modelo falló)
    if (or && datos && datos.error && !Array.isArray(datos.choices)) {
      const m2 = String((datos.error && datos.error.message) || '').slice(0, 160);
      return { ok: false, status: 429, espera: ESPERA_FALLO_S,
        error: `OpenRouter: el modelo «${modelo}» falló${m2 ? ' (' + m2 + ')' : ''}. Se vuelve a intentar en ${ESPERA_FALLO_S} s.` };
    }
    const ch = (datos && Array.isArray(datos.choices) && datos.choices[0]) || {};
    const contenido = ch.message && typeof ch.message.content === 'string' ? ch.message.content : '';
    const r = sacarJson(contenido);
    if (r) return { ok: true, crudo: r.obj, cortada: r.cortada };
    motivo = !contenido.trim() ? 'respuesta vacía'
      : (ch.finish_reason === 'length' ? 'la respuesta se cortó antes de la primera línea' : 'texto sin las líneas');
  }
  return { ok: false, status: 502,
    error: `${N} no devolvió las líneas en un formato legible (${motivo}; ${modos.length === 1 ? '1 intento' : '2 intentos'}). Prueba otra vez${entrada.texto ? '' : ' o con una foto más clara y recta'}; si sigue, mete las líneas a mano.` };
}

/* 553d · Aquí había `export const _pruebas`, que solo servía para las pruebas.
 * Se quita: en una Pages Function solo deben exportarse los onRequest*, y lo
 * que no se usa se borra (regla del dueño). */
