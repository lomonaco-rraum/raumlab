/* ==========================================================================
   estereo_GRAF — MOTOR DE DIBUJO (estereo-graf.js)
   Lo usan las dos pestañas (Mapa de cubos y Equirrectangular): la página
   elige la plantilla con <body data-proyeccion="cubo|equi"> y todo lo que
   depende de ella vive en proyecciones.js.

   Modelo: el dibujo se guarda como TRAZOS VECTORIALES, cada punto como una
   dirección 3D (desde el centro, donde está quien mira) + presión. No importa
   en qué plantilla ni en qué vista se hizo el trazo: todos terminan en la
   misma lista, y cada capa se "rasteriza" sobre su propio canvas con la
   forma de la plantilla. Eso permite deshacer (se vuelve a dibujar la capa
   sin el último trazo) y que un mismo proyecto (.egr) se abra en las dos
   pestañas.

   Orden de composición en pantalla (de abajo hacia arriba):
     papel blanco · fondo cargado · meridianos · grilla de perspectiva ·
     capas · vista previa de la recta · límites de caras.
   Al exportar se usa lo mismo sin plantilla (salvo "Imagen plana").
   ========================================================================== */

import { angulo, arcosGrilla } from './cubo.js';
import { crearProyeccionCubo, crearProyeccionEqui, reproyectar } from './proyecciones.js';
import { crearVistaInterior } from './vistaInterior.js';

const ES_MOVIL = window.matchMedia('(max-width: 768px)').matches
    || /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);

// Lado de cara del cubo en píxeles (en el equirrectangular, W = 4S: misma
// cantidad de píxeles por grado). En celular, la mitad: una plantilla de
// 4096 px de ancho por capa pesa decenas de MB, demasiado para un teléfono.
const S = ES_MOVIL ? 512 : 1024;
const P = document.body.dataset.proyeccion === 'equi' ? crearProyeccionEqui(S) : crearProyeccionCubo(S);
const { W, H } = P;
// Los grosores se guardan "a escala 1024", así el mismo .egr se ve igual en
// celular y en escritorio.
const ESCALA = S / 1024;
const PAPEL = '#ffffff';
const TINTA_PLANTILLA = 'rgba(20, 20, 20, 0.55)';

function crearCanvas(w = W, h = H) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

const $ = (id) => document.getElementById(id);

/* ---------------------------------------------------------------- estado */

const estado = {
    herramienta: 'lapiz',
    color: '#141414',
    grosor: 4,
    grilla: true,
    bordes: true,
    meridianos: false,
    vista: 'plana',
    capas: [],
    capaActivaId: null,
    fondo: null // { dataURL, tipo: 'cruz' | 'equi' } — se guarda en el .egr
};

let historial = [];
let rehacerPila = [];
let contadorCapas = 0;

const lienzo = $('lienzo-plano');
lienzo.width = W;
lienzo.height = H;
const ctxLienzo = lienzo.getContext('2d');

const fondoCanvas = crearCanvas();
const grillaCanvas = crearCanvas();
const bordesCanvas = crearCanvas();
const meridianosCanvas = crearCanvas();
const temporalCanvas = crearCanvas();
const ctxTemporal = temporalCanvas.getContext('2d');

const superficie = $('lienzo-superficie');
const contenedorInterior = $('lienzo-interior');
const vistaInterior = crearVistaInterior(contenedorInterior, lienzo, S, P.id);

/* ------------------------------------------------------------ mensajes */

let timerMensaje = null;
function mensaje(texto, persistente = false) {
    const el = $('estado-mensaje');
    el.textContent = texto;
    clearTimeout(timerMensaje);
    if (!persistente && texto) timerMensaje = setTimeout(() => { el.textContent = ''; }, 4000);
}

/* -------------------------------------------------- plantilla (overlays) */

// Grilla de perspectiva cúbica (6 puntos de fuga), la misma en las dos
// plantillas: son rectas del espacio que cada proyección dibuja a su manera.
function construirGrilla() {
    const ctx = grillaCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const { finas, fuga, horizonte, puntosFuga } = arcosGrilla(8);
    const lw = Math.max(1, 1.5 * ESCALA);
    ctx.lineCap = 'round';

    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.10)';
    finas.forEach(([a, b]) => P.dibujarArco(ctx, a, b));

    ctx.strokeStyle = 'rgba(20, 20, 20, 0.16)';
    fuga.forEach(([a, b]) => P.dibujarArco(ctx, a, b));

    // Horizonte (altura de los ojos).
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.38)';
    ctx.lineWidth = lw * 1.6;
    horizonte.forEach(([a, b]) => P.dibujarArco(ctx, a, b));

    // Puntos de fuga: un trazo de largo cero con punta redonda = un punto.
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.45)';
    ctx.lineWidth = 8 * ESCALA + 2;
    puntosFuga.forEach((d) => P.dibujarArco(ctx, d, d));
}

function construirBordes() {
    const ctx = bordesCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = TINTA_PLANTILLA;
    ctx.fillStyle = TINTA_PLANTILLA;
    ctx.font = `300 ${Math.round(26 * ESCALA)}px Geist, sans-serif`;
    P.dibujarBordes(ctx, ESCALA);
}

function construirMeridianos() {
    if (!P.dibujarMeridianos) return;
    const ctx = meridianosCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.14)';
    P.dibujarMeridianos(ctx, ESCALA);
}

/* ------------------------------------------------------------ composición */

function componer(ctx, { plantilla, temporal }) {
    ctx.clearRect(0, 0, W, H);
    P.rellenarPapel(ctx, PAPEL);
    if (estado.fondo) ctx.drawImage(fondoCanvas, 0, 0);
    if (plantilla && estado.meridianos && P.dibujarMeridianos) ctx.drawImage(meridianosCanvas, 0, 0);
    if (plantilla && estado.grilla) ctx.drawImage(grillaCanvas, 0, 0);
    estado.capas.forEach((capa) => { if (capa.visible) ctx.drawImage(capa.canvas, 0, 0); });
    if (temporal) ctx.drawImage(temporalCanvas, 0, 0);
    if (plantilla && estado.bordes) ctx.drawImage(bordesCanvas, 0, 0);
}

let composicionPendiente = false;
function refrescar() {
    if (composicionPendiente) return;
    composicionPendiente = true;
    requestAnimationFrame(() => {
        composicionPendiente = false;
        componer(ctxLienzo, { plantilla: true, temporal: true });
        if (estado.vista === 'interior') vistaInterior.actualizarTextura();
    });
}

/* ---------------------------------------------------------------- trazos */

// Presión real solo con lápiz de tablet; mouse y dedo usan 0.5 (= grosor
// elegido tal cual).
function factorPresion(p) {
    return 0.25 + 1.5 * p;
}

function dibujarSegmento(ctx, a, b, trazo) {
    ctx.lineWidth = Math.max(0.6, trazo.grosor * ESCALA * factorPresion((a[3] + b[3]) / 2));
    P.dibujarArco(ctx, [a[0], a[1], a[2]], [b[0], b[1], b[2]]);
}

function prepararContexto(ctx, trazo) {
    ctx.globalCompositeOperation = trazo.herramienta === 'goma' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = trazo.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
}

function dibujarTrazo(ctx, trazo) {
    const pts = trazo.puntos;
    if (!pts.length) return;
    ctx.save();
    prepararContexto(ctx, trazo);
    if (pts.length === 1) dibujarSegmento(ctx, pts[0], pts[0], trazo);
    for (let i = 1; i < pts.length; i++) dibujarSegmento(ctx, pts[i - 1], pts[i], trazo);
    ctx.restore();
}

function rasterizarCapa(capa) {
    const ctx = capa.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    capa.trazos.forEach((t) => dibujarTrazo(ctx, t));
}

/* ----------------------------------------------------------------- capas */

function crearCapa(nombre) {
    contadorCapas += 1;
    return {
        id: `capa-${Date.now()}-${contadorCapas}`,
        nombre: nombre || `Capa ${contadorCapas}`,
        visible: true,
        trazos: [],
        canvas: crearCanvas()
    };
}

const capaActiva = () => estado.capas.find((c) => c.id === estado.capaActivaId) || null;

// Íconos de visibilidad: trazo fino, mismo color que el texto.
const ICONO_OJO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICONO_OJO_TACHADO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 20L20 4"/></svg>`;

// Cambiar el nombre en el lugar: el nombre pasa a ser un campo de texto.
// Enter o salir del campo guarda; Escape cancela.
function renombrarCapa(capa, fila, botonNombre) {
    const campo = document.createElement('input');
    campo.type = 'text';
    campo.className = 'eg-capa-campo';
    campo.value = capa.nombre;
    campo.setAttribute('aria-label', 'Nombre de la capa');
    let terminado = false;
    const terminar = (guardar) => {
        if (terminado) return;
        terminado = true;
        const nuevo = campo.value.trim();
        if (guardar && nuevo) capa.nombre = nuevo;
        renderListaCapas();
    };
    campo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); terminar(true); }
        else if (e.key === 'Escape') { e.preventDefault(); terminar(false); }
    });
    campo.addEventListener('blur', () => terminar(true));
    fila.replaceChild(campo, botonNombre);
    campo.focus();
    campo.select();
}

function renderListaCapas() {
    const lista = $('lista-capas');
    lista.innerHTML = '';
    // La de arriba de la lista es la que se dibuja encima.
    [...estado.capas].reverse().forEach((capa) => {
        const fila = document.createElement('div');
        fila.className = 'eg-capa' + (capa.id === estado.capaActivaId ? ' activa' : '');

        const nombre = document.createElement('button');
        nombre.type = 'button';
        nombre.className = 'eg-capa-nombre';
        nombre.textContent = capa.nombre;
        nombre.title = 'Clic: dibujar en esta capa · doble clic: cambiar el nombre';
        nombre.addEventListener('click', () => {
            estado.capaActivaId = capa.id;
            // Solo se mueve la marca (sin rearmar la lista), así el doble
            // clic para renombrar funciona también sobre una capa no activa.
            lista.querySelectorAll('.eg-capa').forEach((f) => f.classList.toggle('activa', f === fila));
        });
        nombre.addEventListener('dblclick', () => renombrarCapa(capa, fila, nombre));

        const ver = document.createElement('button');
        ver.type = 'button';
        ver.className = 'eg-capa-ver';
        ver.innerHTML = capa.visible ? ICONO_OJO : ICONO_OJO_TACHADO;
        ver.setAttribute('aria-label', capa.visible ? 'Ocultar capa' : 'Mostrar capa');
        ver.title = capa.visible ? 'Ocultar capa' : 'Mostrar capa';
        ver.setAttribute('aria-pressed', String(capa.visible));
        ver.addEventListener('click', () => {
            capa.visible = !capa.visible;
            renderListaCapas();
            refrescar();
        });

        fila.append(nombre, ver);
        lista.appendChild(fila);
    });
    $('btn-borrar-capa').disabled = estado.capas.length <= 1;
}

$('btn-agregar-capa').addEventListener('click', () => {
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    renderListaCapas();
});

$('btn-borrar-capa').addEventListener('click', () => {
    const capa = capaActiva();
    if (!capa || estado.capas.length <= 1) return;
    if (capa.trazos.length && !window.confirm(`¿Borrar "${capa.nombre}" con todo lo dibujado en ella?`)) return;
    estado.capas = estado.capas.filter((c) => c !== capa);
    historial = historial.filter((a) => a.capaId !== capa.id);
    rehacerPila = rehacerPila.filter((a) => a.capaId !== capa.id);
    estado.capaActivaId = estado.capas[estado.capas.length - 1].id;
    renderListaCapas();
    actualizarBotonesHistorial();
    refrescar();
});

/* ------------------------------------------------------ deshacer/rehacer */

function actualizarBotonesHistorial() {
    $('btn-deshacer').disabled = historial.length === 0;
    $('btn-rehacer').disabled = rehacerPila.length === 0;
}

function registrarTrazo(capa, trazo) {
    capa.trazos.push(trazo);
    historial.push({ capaId: capa.id, trazo });
    if (historial.length > 200) historial.shift();
    rehacerPila = [];
    actualizarBotonesHistorial();
}

function deshacer() {
    const accion = historial.pop();
    if (!accion) return;
    const capa = estado.capas.find((c) => c.id === accion.capaId);
    if (capa) {
        const i = capa.trazos.lastIndexOf(accion.trazo);
        if (i >= 0) capa.trazos.splice(i, 1);
        rasterizarCapa(capa);
    }
    rehacerPila.push(accion);
    actualizarBotonesHistorial();
    refrescar();
}

function rehacer() {
    const accion = rehacerPila.pop();
    if (!accion) return;
    const capa = estado.capas.find((c) => c.id === accion.capaId);
    if (capa) {
        capa.trazos.push(accion.trazo);
        dibujarTrazo(capa.canvas.getContext('2d'), accion.trazo);
    }
    historial.push(accion);
    actualizarBotonesHistorial();
    refrescar();
}

$('btn-deshacer').addEventListener('click', deshacer);
$('btn-rehacer').addEventListener('click', rehacer);

document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.target.matches('input[type="text"]')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); deshacer(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); rehacer(); }
});

/* ------------------------------------------------------------- dibujar */

const punteros = new Map();
let punteroDibujo = null;
let trazoActual = null;
let recta = null; // { a, b } mientras se arrastra la herramienta Recta
let gesto = null;

const r5 = (x) => Math.round(x * 1e5) / 1e5;

function direccionDeEvento(e) {
    if (estado.vista === 'plana') {
        const r = lienzo.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        const y = ((e.clientY - r.top) / r.height) * H;
        if (x < 0 || y < 0 || x >= W || y >= H) return null;
        return P.direccionDePixel(x, y);
    }
    return vistaInterior.direccionDePantalla(e.clientX, e.clientY);
}

function punto(d, e) {
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return [r5(d[0]), r5(d[1]), r5(d[2]), Math.round(p * 100) / 100];
}

function nuevoTrazo(p) {
    trazoActual = {
        herramienta: estado.herramienta,
        color: estado.color,
        grosor: estado.grosor,
        puntos: [p]
    };
    const ctx = capaActiva().canvas.getContext('2d');
    ctx.save();
    prepararContexto(ctx, trazoActual);
    dibujarSegmento(ctx, p, p, trazoActual);
    ctx.restore();
    refrescar();
}

function cerrarTrazo() {
    if (trazoActual) registrarTrazo(capaActiva(), trazoActual);
    trazoActual = null;
}

function cancelarTrazo() {
    if (trazoActual) rasterizarCapa(capaActiva());
    trazoActual = null;
    recta = null;
    ctxTemporal.clearRect(0, 0, W, H);
    punteroDibujo = null;
    refrescar();
}

function empezarDibujo(e) {
    const capa = capaActiva();
    if (!capa) return;
    if (!capa.visible) {
        mensaje('La capa activa está oculta: mostrala para dibujar en ella.');
        return;
    }
    punteroDibujo = e.pointerId;
    const d = direccionDeEvento(e);
    if (estado.herramienta === 'recta') {
        recta = d ? { a: punto(d, e), b: null } : null;
        return;
    }
    trazoActual = null;
    if (d) nuevoTrazo(punto(d, e));
}

function seguirDibujo(e) {
    const d = direccionDeEvento(e);

    if (estado.herramienta === 'recta') {
        if (!d) return;
        if (!recta) { recta = { a: punto(d, e), b: null }; return; }
        recta.b = punto(d, e);
        ctxTemporal.clearRect(0, 0, W, H);
        dibujarTrazo(ctxTemporal, { herramienta: 'recta', color: estado.color, grosor: estado.grosor, puntos: [recta.a, recta.b] });
        refrescar();
        return;
    }

    // Afuera de la cruz (celdas vacías de la plantilla): el trazo se corta y
    // vuelve a empezar al reentrar.
    if (!d) { cerrarTrazo(); return; }
    const p = punto(d, e);
    if (!trazoActual) { nuevoTrazo(p); return; }
    const prev = trazoActual.puntos[trazoActual.puntos.length - 1];
    if (angulo([prev[0], prev[1], prev[2]], d) < 0.0008) return;
    trazoActual.puntos.push(p);
    const ctx = capaActiva().canvas.getContext('2d');
    ctx.save();
    prepararContexto(ctx, trazoActual);
    dibujarSegmento(ctx, prev, p, trazoActual);
    ctx.restore();
    refrescar();
}

function terminarDibujo() {
    if (estado.herramienta === 'recta') {
        if (recta && recta.b) {
            const trazo = { herramienta: 'recta', color: estado.color, grosor: estado.grosor, puntos: [recta.a, recta.b] };
            dibujarTrazo(capaActiva().canvas.getContext('2d'), trazo);
            registrarTrazo(capaActiva(), trazo);
        }
        recta = null;
        ctxTemporal.clearRect(0, 0, W, H);
        refrescar();
    } else {
        cerrarTrazo();
    }
    punteroDibujo = null;
}

function datosGesto() {
    const [p1, p2] = [...punteros.values()];
    return { cx: (p1.x + p2.x) / 2, cy: (p1.y + p2.y) / 2, dist: Math.hypot(p1.x - p2.x, p1.y - p2.y) };
}

superficie.addEventListener('contextmenu', (e) => e.preventDefault());

superficie.addEventListener('pointerdown', (e) => {
    superficie.setPointerCapture(e.pointerId);
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY, tipo: e.pointerType });

    // Dos dedos: mirar alrededor (y acercar con pellizco). Cancela el trazo
    // que el primer dedo pudo haber empezado.
    if (e.pointerType === 'touch' && punteros.size === 2) {
        cancelarTrazo();
        gesto = { tipo: 'dedos', ...datosGesto() };
        return;
    }
    if (e.pointerType === 'touch' && punteros.size > 2) return;

    // Mouse: botón derecho o del medio para mirar alrededor.
    if (e.pointerType === 'mouse' && e.button !== 0) {
        if (estado.vista === 'interior') gesto = { tipo: 'mouse', x: e.clientX, y: e.clientY };
        return;
    }
    if (gesto) return;
    empezarDibujo(e);
});

superficie.addEventListener('pointermove', (e) => {
    if (punteros.has(e.pointerId)) punteros.set(e.pointerId, { x: e.clientX, y: e.clientY, tipo: e.pointerType });

    if (gesto && gesto.tipo === 'mouse') {
        vistaInterior.girar(e.clientX - gesto.x, e.clientY - gesto.y);
        gesto.x = e.clientX;
        gesto.y = e.clientY;
        return;
    }
    if (gesto && gesto.tipo === 'dedos' && punteros.size === 2) {
        const g = datosGesto();
        if (estado.vista === 'interior') {
            vistaInterior.girar(g.cx - gesto.cx, g.cy - gesto.cy);
            if (gesto.dist > 0 && g.dist > 0) vistaInterior.acercar(gesto.dist / g.dist);
        } else if (gesto.dist > 0 && g.dist > 0) {
            acercarPlano(g.dist / gesto.dist, g.cx, g.cy);
        }
        Object.assign(gesto, g);
        return;
    }
    if (e.pointerId !== punteroDibujo) return;
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    (eventos.length ? eventos : [e]).forEach(seguirDibujo);
});

function soltar(e) {
    punteros.delete(e.pointerId);
    if (gesto) {
        if (gesto.tipo === 'mouse' || punteros.size === 0) gesto = null;
        return;
    }
    if (e.pointerId === punteroDibujo) terminarDibujo();
}
superficie.addEventListener('pointerup', soltar);
superficie.addEventListener('pointercancel', soltar);

superficie.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (estado.vista === 'interior') vistaInterior.acercar(e.deltaY > 0 ? 1.08 : 1 / 1.08);
    else acercarPlano(e.deltaY > 0 ? 1 / 1.12 : 1.12, e.clientX, e.clientY);
}, { passive: false });

/* ---------------------------------------------------- zoom (vista plana) */

// La cruz se agranda con un transform CSS (no se re-dibuja nada): el punto
// bajo el cursor queda fijo, y nunca se aleja más que el encuadre inicial.
const zoomPlano = { z: 1, ox: 0, oy: 0, baseW: 0, baseH: 0 };

function aplicarZoomPlano() {
    const { z, baseW, baseH } = zoomPlano;
    const maxX = ((z - 1) * baseW) / 2, maxY = ((z - 1) * baseH) / 2;
    zoomPlano.ox = Math.max(-maxX, Math.min(maxX, zoomPlano.ox));
    zoomPlano.oy = Math.max(-maxY, Math.min(maxY, zoomPlano.oy));
    lienzo.style.transform = z === 1 ? '' : `translate(${zoomPlano.ox}px, ${zoomPlano.oy}px) scale(${z})`;
}

function acercarPlano(factor, clientX, clientY) {
    const r = superficie.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const z = zoomPlano.z;
    const z2 = Math.max(1, Math.min(8, z * factor));
    if (z2 === z) return;
    // Punto de la cruz bajo el cursor, relativo al centro, antes del zoom.
    const lx = (clientX - cx - zoomPlano.ox) / z;
    const ly = (clientY - cy - zoomPlano.oy) / z;
    zoomPlano.z = z2;
    zoomPlano.ox = clientX - cx - z2 * lx;
    zoomPlano.oy = clientY - cy - z2 * ly;
    aplicarZoomPlano();
}

/* -------------------------------------------------------------- vistas */

function ajustarLienzoPlano() {
    const r = superficie.getBoundingClientRect();
    const margen = 16;
    let w = r.width - margen * 2;
    let h = (w * H) / W;
    if (h > r.height - margen * 2) {
        h = r.height - margen * 2;
        w = (h * W) / H;
    }
    lienzo.style.width = `${Math.max(0, w)}px`;
    lienzo.style.height = `${Math.max(0, h)}px`;
    zoomPlano.baseW = Math.max(0, w);
    zoomPlano.baseH = Math.max(0, h);
    aplicarZoomPlano();
}
new ResizeObserver(ajustarLienzoPlano).observe(superficie);

const TACTIL = ES_MOVIL || matchMedia('(pointer: coarse)').matches;
const AYUDA_VISTA = {
    plana: TACTIL ? 'Dos dedos para acercar' : 'Rueda para acercar',
    interior: TACTIL
        ? 'Un dedo dibuja · dos dedos miran alrededor y acercan'
        : 'Clic derecho y arrastrar para mirar alrededor · rueda para acercar'
};

function cambiarVista(vista) {
    cancelarTrazo();
    estado.vista = vista;
    lienzo.classList.toggle('hidden', vista !== 'plana');
    contenedorInterior.classList.toggle('hidden', vista !== 'interior');
    document.querySelectorAll('[data-vista]').forEach((b) => b.classList.toggle('active', b.dataset.vista === vista));
    $('ayuda-vista').textContent = AYUDA_VISTA[vista];
    if (vista === 'interior') {
        vistaInterior.ajustarTamano();
        vistaInterior.actualizarTextura();
    }
}
document.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => cambiarVista(b.dataset.vista)));

/* --------------------------------------------------------- herramientas */

document.querySelectorAll('[data-herramienta]').forEach((b) => {
    b.addEventListener('click', () => {
        estado.herramienta = b.dataset.herramienta;
        document.querySelectorAll('[data-herramienta]').forEach((x) => x.classList.toggle('active-item', x === b));
    });
});

$('input-color').addEventListener('input', (e) => {
    estado.color = e.target.value;
    $('valor-color').textContent = e.target.value.toUpperCase();
});

$('input-grosor').addEventListener('input', (e) => {
    estado.grosor = Number(e.target.value);
    $('valor-grosor').textContent = `${e.target.value} px`;
});

function alternar(boton, clave) {
    boton.addEventListener('click', () => {
        estado[clave] = !estado[clave];
        boton.classList.toggle('active-item', estado[clave]);
        boton.setAttribute('aria-pressed', String(estado[clave]));
        refrescar();
    });
}
alternar($('btn-grilla'), 'grilla');
alternar($('btn-bordes'), 'bordes');
if ($('btn-meridianos')) alternar($('btn-meridianos'), 'meridianos');

/* ---------------------------------------------------------------- fondo */

function cargarImagen(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

function leerComoDataURL(archivo) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(archivo);
    });
}

// La imagen de fondo puede venir en cualquiera de las dos proyecciones; se
// lleva a la de esta pestaña. Si ya coincide, alcanza con escalarla.
function imagenAImageData(img, w, h) {
    const c = crearCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
}

async function aplicarFondo(fondo) {
    const img = await cargarImagen(fondo.dataURL);
    const ctx = fondoCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (fondo.tipo === P.id || (fondo.tipo === 'cruz' && P.id === 'cubo')) {
        ctx.drawImage(img, 0, 0, W, H);
        // En la cruz, las celdas vacías de la imagen no se usan.
        if (P.id === 'cubo') {
            ctx.globalCompositeOperation = 'destination-in';
            P.rellenarPapel(ctx, '#000');
            ctx.globalCompositeOperation = 'source-over';
        }
    } else {
        // Origen en su propio tamaño (con tope, para no explotar la memoria).
        const sOrigen = Math.min(Math.round(img.width / 4), 2048);
        const origen = fondo.tipo === 'cruz' ? crearProyeccionCubo(sOrigen) : crearProyeccionEqui(sOrigen);
        ctx.drawImage(reproyectar(imagenAImageData(img, origen.W, origen.H), origen, P), 0, 0);
    }
    estado.fondo = fondo;
    $('btn-quitar-fondo').classList.remove('hidden');
    refrescar();
}

function tipoDeFondo(img) {
    const r = img.width / img.height;
    if (Math.abs(r - 4 / 3) < 0.03) return 'cruz';
    if (Math.abs(r - 2) < 0.03) return 'equi';
    return null;
}

$('input-fondo').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    try {
        const dataURL = await leerComoDataURL(archivo);
        const img = await cargarImagen(dataURL);
        const tipo = tipoDeFondo(img);
        if (!tipo) {
            mensaje(`El fondo tiene que ser un mapa de cubos (4:3) o un equirrectangular (2:1). Esta imagen es ${img.width}×${img.height}.`);
            return;
        }
        const tipoPestana = P.id === 'cubo' ? 'cruz' : 'equi';
        mensaje(tipo === tipoPestana ? 'Cargando fondo…' : 'Convirtiendo el fondo a esta plantilla…', true);
        await new Promise((r) => setTimeout(r, 30));
        await aplicarFondo({ dataURL, tipo });
        mensaje('Fondo cargado.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo leer la imagen.');
    }
});

$('btn-quitar-fondo').addEventListener('click', () => {
    estado.fondo = null;
    fondoCanvas.getContext('2d').clearRect(0, 0, W, H);
    $('btn-quitar-fondo').classList.add('hidden');
    refrescar();
});

/* ------------------------------------------------------- archivo (.egr) */

function nombreArchivo() {
    const n = $('input-nombre').value.trim();
    return (n || 'estereo_graf').replace(/[\\/:*?"<>|]+/g, '_');
}

function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function reiniciar() {
    estado.capas = [];
    contadorCapas = 0;
    historial = [];
    rehacerPila = [];
    estado.fondo = null;
    fondoCanvas.getContext('2d').clearRect(0, 0, W, H);
    $('btn-quitar-fondo').classList.add('hidden');
}

function documentoVacio() {
    reiniciar();
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    $('input-nombre').value = '';
    renderListaCapas();
    actualizarBotonesHistorial();
    refrescar();
}

$('btn-nuevo').addEventListener('click', () => {
    const hayAlgo = estado.capas.some((c) => c.trazos.length) || estado.fondo;
    if (hayAlgo && !window.confirm('¿Empezar un dibujo nuevo? Se pierde lo que no hayas guardado.')) return;
    documentoVacio();
});

$('btn-guardar').addEventListener('click', () => {
    const datos = {
        formato: 'estereo_GRAF',
        version: 1,
        // Solo informativo: las dos pestañas abren cualquier .egr.
        modo: P.id === 'equi' ? 'equirrectangular' : 'mapa_de_cubos',
        nombre: $('input-nombre').value.trim(),
        capas: estado.capas.map((c) => ({
            nombre: c.nombre,
            visible: c.visible,
            trazos: c.trazos
        })),
        fondo: estado.fondo
    };
    descargar(new Blob([JSON.stringify(datos)], { type: 'application/json' }), `${nombreArchivo()}.egr`);
    mensaje('Proyecto guardado.');
});

$('input-abrir').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    try {
        const datos = JSON.parse(await archivo.text());
        if (datos.formato !== 'estereo_GRAF' || !Array.isArray(datos.capas)) {
            mensaje('Ese archivo no es un proyecto de estereo_GRAF.');
            return;
        }
        reiniciar();
        datos.capas.forEach((c) => {
            const capa = crearCapa(c.nombre);
            capa.visible = c.visible !== false;
            capa.trazos = Array.isArray(c.trazos) ? c.trazos : [];
            rasterizarCapa(capa);
            estado.capas.push(capa);
        });
        if (!estado.capas.length) estado.capas.push(crearCapa());
        estado.capaActivaId = estado.capas[estado.capas.length - 1].id;
        $('input-nombre').value = datos.nombre || archivo.name.replace(/\.egr$/i, '');
        if (datos.fondo && datos.fondo.dataURL) await aplicarFondo(datos.fondo);
        renderListaCapas();
        actualizarBotonesHistorial();
        refrescar();
        mensaje('Proyecto abierto.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo abrir el archivo.');
    }
});

/* -------------------------------------------------------------- exportar */

function exportarCanvas(canvas, sufijo) {
    canvas.toBlob((blob) => {
        if (!blob) { mensaje('No se pudo generar la imagen.'); return; }
        descargar(blob, `${nombreArchivo()}_${sufijo}.png`);
        mensaje('Imagen exportada.');
    }, 'image/png');
}

// Exporta en la proyección pedida: si es la de esta pestaña sale directo;
// si no, se reproyecta la composición (papel + fondo + capas visibles).
function exportarEn(destinoId, sufijo) {
    const limpio = crearCanvas();
    const ctx = limpio.getContext('2d');
    componer(ctx, { plantilla: false, temporal: false });
    if (destinoId === P.id) {
        exportarCanvas(limpio, sufijo);
        return;
    }
    mensaje(destinoId === 'equi' ? 'Generando el equirrectangular…' : 'Generando el mapa de cubos…', true);
    setTimeout(() => {
        const destino = destinoId === 'equi' ? crearProyeccionEqui(S) : crearProyeccionCubo(S);
        exportarCanvas(reproyectar(ctx.getImageData(0, 0, W, H), P, destino), sufijo);
    }, 30);
}

$('btn-exportar-cruz').addEventListener('click', () => exportarEn('cubo', 'mapa_de_cubos'));
$('btn-exportar-equi').addEventListener('click', () => exportarEn('equi', 'equirrectangular'));

$('btn-exportar-plana').addEventListener('click', () => {
    const c = crearCanvas();
    componer(c.getContext('2d'), { plantilla: true, temporal: false });
    exportarCanvas(c, 'plantilla');
});

/* ------------------------------------------------------------------ inicio */

construirGrilla();
construirBordes();
construirMeridianos();
// La tipografía de las etiquetas de las caras puede llegar después.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { construirBordes(); refrescar(); });
documentoVacio();
cambiarVista('plana');
