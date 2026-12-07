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
     capas · lo de Espacial (desde el punto de vista) · vista previa de la
     recta · límites de caras.
   Al exportar se usa lo mismo sin plantilla (salvo "Imagen plana").
   ========================================================================== */

import { angulo, arcosGrilla } from './cubo.js';
import { crearProyeccionCubo, crearProyeccionEqui } from './proyecciones.js';
import {
    baseImagen, cargarImagen, crearDibujante, dibujarFondo, dibujarMuestraPincel, direccionEnImagen,
    esElemento, esEspacial, esTexto, fotoDe, opacidadDe, prepararImagenes, restaurarFoto, tipoDeFondo, uvEnImagen
} from './trazos2d.js';
import { crearVistaInterior } from './vistaInterior.js';
import { ALTURA_OJOS, hayEspacial, planta, prepararProyeccion, proyectar, puntoValido } from './proyeccion3d.js';
import { pdfConImagen } from './pdf.js';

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
    pincel: 'linea',     // linea | grafito | tinta | carbonilla | aguada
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
// Lo dibujado en Espacial, visto desde el punto elegido (solo se ve).
const proyeccionCanvas = crearCanvas();
let hayProyeccion = false;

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
// Las guías se pintan con cualquier proyección y escala (Pr, esc): las de
// pantalla, y las de la plantilla para imprimir a otro tamaño.
function pintarGrilla(ctx, Pr, esc) {
    const { finas, fuga, horizonte, puntosFuga } = arcosGrilla(8);
    const lw = Math.max(1, 1.5 * esc);
    ctx.save();
    ctx.lineCap = 'round';

    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.10)';
    finas.forEach(([a, b]) => Pr.dibujarArco(ctx, a, b));

    ctx.strokeStyle = 'rgba(20, 20, 20, 0.16)';
    fuga.forEach(([a, b]) => Pr.dibujarArco(ctx, a, b));

    // Horizonte (altura de los ojos).
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.38)';
    ctx.lineWidth = lw * 1.6;
    horizonte.forEach(([a, b]) => Pr.dibujarArco(ctx, a, b));

    // Puntos de fuga: un trazo de largo cero con punta redonda = un punto.
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.45)';
    ctx.lineWidth = 8 * esc + 2;
    puntosFuga.forEach((d) => Pr.dibujarArco(ctx, d, d));
    ctx.restore();
}

function pintarBordes(ctx, Pr, esc) {
    ctx.save();
    ctx.strokeStyle = TINTA_PLANTILLA;
    ctx.fillStyle = TINTA_PLANTILLA;
    ctx.font = `300 ${Math.round(26 * esc)}px Geist, sans-serif`;
    Pr.dibujarBordes(ctx, esc);
    ctx.restore();
}

function pintarMeridianos(ctx, Pr, esc) {
    if (!Pr.dibujarMeridianos) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.14)';
    Pr.dibujarMeridianos(ctx, esc);
    ctx.restore();
}

function construirGrilla() {
    const ctx = grillaCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    pintarGrilla(ctx, P, ESCALA);
}

function construirBordes() {
    const ctx = bordesCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    pintarBordes(ctx, P, ESCALA);
}

function construirMeridianos() {
    const ctx = meridianosCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    pintarMeridianos(ctx, P, ESCALA);
}

/* ------------------------------------------------------------ composición */

function componer(ctx, { plantilla, temporal }) {
    ctx.clearRect(0, 0, W, H);
    P.rellenarPapel(ctx, PAPEL);
    if (estado.fondo) ctx.drawImage(fondoCanvas, 0, 0);
    if (plantilla && estado.meridianos && P.dibujarMeridianos) ctx.drawImage(meridianosCanvas, 0, 0);
    if (plantilla && estado.grilla) ctx.drawImage(grillaCanvas, 0, 0);
    estado.capas.forEach((capa) => { if (capa.visible) ctx.drawImage(capa.canvas, 0, 0); });
    if (hayProyeccion) ctx.drawImage(proyeccionCanvas, 0, 0);
    if (temporal) {
        // Aguada en curso: se sella opaca y acá se le pone la transparencia.
        ctx.globalAlpha = opacidadTemporal;
        ctx.drawImage(temporalCanvas, 0, 0);
        ctx.globalAlpha = 1;
    }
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

// Cómo se pinta cada trazo: compartido con Espacial (trazos2d.js). Los
// trazos espaciales de la misma capa se ignoran acá, pero se conservan.
const { dibujarSegmento, prepararContexto, dibujarTrazo, enVivo, borrador } = crearDibujante(P, ESCALA);
let opacidadTemporal = 1;
let selladorVivo = null; // pincel en curso: sella de a tramos en el temporal

// `excepto`: un trazo que se está arrastrando (se pinta aparte, encima).
function rasterizarCapa(capa, excepto = null) {
    const ctx = capa.canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    capa.trazos.forEach((t) => t !== excepto && dibujarTrazo(ctx, t));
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
            if (capa.id !== estado.capaActivaId) deseleccionarImagen();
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
            if (capa.trazos.some(esEspacial)) actualizarProyeccion();
            refrescar();
        });

        fila.append(nombre, ver);
        lista.appendChild(fila);
    });
    $('btn-borrar-capa').disabled = estado.capas.length <= 1;
}

$('btn-agregar-capa').addEventListener('click', () => {
    deseleccionarImagen();
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    renderListaCapas();
});

$('btn-borrar-capa').addEventListener('click', () => {
    const capa = capaActiva();
    if (!capa || estado.capas.length <= 1) return;
    if (capa.trazos.length && !window.confirm(`¿Borrar "${capa.nombre}" con todo lo dibujado en ella?`)) return;
    deseleccionarImagen();
    estado.capas = estado.capas.filter((c) => c !== capa);
    historial = historial.filter((a) => a.capaId !== capa.id);
    rehacerPila = rehacerPila.filter((a) => a.capaId !== capa.id);
    estado.capaActivaId = estado.capas[estado.capas.length - 1].id;
    renderListaCapas();
    actualizarBotonesHistorial();
    if (capa.trazos.some(esEspacial)) actualizarProyeccion();
    refrescar();
});

/* ------------------------------------------------------ deshacer/rehacer */

function actualizarBotonesHistorial() {
    $('btn-deshacer').disabled = historial.length === 0;
    $('btn-rehacer').disabled = rehacerPila.length === 0;
}

// Acciones del historial (las viejas, sin tipo, son "agregar"):
//   agregar  { capaId, trazo }
//   borrar   { capaId, trazo, indice }
//   cambiar  { capaId, trazo, antes, despues }  (fotos: mover, ajustar)
function registrar(accion) {
    historial.push(accion);
    if (historial.length > 200) historial.shift();
    rehacerPila = [];
    actualizarBotonesHistorial();
}

function registrarTrazo(capa, trazo) {
    capa.trazos.push(trazo);
    registrar({ tipo: 'agregar', capaId: capa.id, trazo });
}

// Un cambio en curso (arrastre, deslizador, texto): la foto de antes se
// toma al empezar y el cambio se registra al terminar, de una sola vez.
let cambioPendiente = null; // { item, antes }

function empezarCambio(item) {
    if (!item || (cambioPendiente && cambioPendiente.item === item)) return;
    cerrarCambio();
    cambioPendiente = { item, antes: fotoDe(item) };
}

function cerrarCambio() {
    const c = cambioPendiente;
    cambioPendiente = null;
    if (!c) return;
    const despues = fotoDe(c.item);
    if (despues === c.antes) return;
    const capa = estado.capas.find((k) => k.trazos.includes(c.item));
    if (capa) registrar({ tipo: 'cambiar', capaId: capa.id, trazo: c.item, antes: c.antes, despues });
}

// Aplica (o revierte) una acción sobre su capa.
function aplicarAccion(accion, haciaAtras) {
    const capa = estado.capas.find((c) => c.id === accion.capaId);
    if (!capa) return;
    const tipo = accion.tipo || 'agregar';
    if (tipo === 'cambiar') {
        restaurarFoto(accion.trazo, haciaAtras ? accion.antes : accion.despues);
    } else if ((tipo === 'agregar') === haciaAtras) {
        const i = capa.trazos.lastIndexOf(accion.trazo);
        if (i >= 0) capa.trazos.splice(i, 1);
    } else {
        const i = tipo === 'borrar' ? Math.min(accion.indice, capa.trazos.length) : capa.trazos.length;
        capa.trazos.splice(i, 0, accion.trazo);
        if (i === capa.trazos.length - 1) {
            // Arriba de todo: alcanza con pintarlo encima.
            dibujarTrazo(capa.canvas.getContext('2d'), accion.trazo);
            return;
        }
    }
    rasterizarCapa(capa);
}

async function deshacer() {
    cerrarCambio();
    const accion = historial.pop();
    if (!accion) return;
    deseleccionarImagen();
    rehacerPila.push(accion);
    actualizarBotonesHistorial();
    await prepararImagenes([{ trazos: [accion.trazo] }]);
    aplicarAccion(accion, true);
    refrescar();
}

async function rehacer() {
    cerrarCambio();
    const accion = rehacerPila.pop();
    if (!accion) return;
    deseleccionarImagen();
    historial.push(accion);
    actualizarBotonesHistorial();
    await prepararImagenes([{ trazos: [accion.trazo] }]);
    aplicarAccion(accion, false);
    refrescar();
}

$('btn-deshacer').addEventListener('click', deshacer);
$('btn-rehacer').addEventListener('click', rehacer);

document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.target.matches('input[type="text"], textarea')) return;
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

// Atributos comunes de un trazo nuevo. El pincel no se aplica a la goma, y
// "linea" no se guarda (así quedan iguales a los trazos de antes).
function baseTrazo(herramienta) {
    const t = { herramienta, color: estado.color, grosor: estado.grosor };
    if (herramienta !== 'goma' && estado.pincel !== 'linea') t.pincel = estado.pincel;
    return t;
}

function nuevoTrazo(p) {
    trazoActual = { ...baseTrazo(estado.herramienta), puntos: [p] };
    if (trazoActual.pincel) {
        // Pincel: se arma en el temporal y se pasa a la capa al soltar.
        selladorVivo = enVivo(trazoActual);
        opacidadTemporal = opacidadDe(trazoActual);
        selladorVivo(ctxTemporal, p, p);
        refrescar();
        return;
    }
    const ctx = capaActiva().canvas.getContext('2d');
    ctx.save();
    prepararContexto(ctx, trazoActual);
    dibujarSegmento(ctx, p, p, trazoActual);
    ctx.restore();
    refrescar();
}

function cerrarTrazo() {
    if (trazoActual) {
        if (selladorVivo) {
            // Se repinta entero (con la punta final) directo en la capa.
            ctxTemporal.clearRect(0, 0, W, H);
            dibujarTrazo(capaActiva().canvas.getContext('2d'), trazoActual);
            selladorVivo = null;
            opacidadTemporal = 1;
            refrescar();
        }
        registrarTrazo(capaActiva(), trazoActual);
    }
    trazoActual = null;
}

function cancelarTrazo() {
    if (trazoActual && !selladorVivo) rasterizarCapa(capaActiva());
    trazoActual = null;
    selladorVivo = null;
    opacidadTemporal = 1;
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
    if (estado.herramienta === 'seleccionar') {
        tomarImagen(d, e);
        return;
    }
    if (estado.herramienta === 'imagen' || estado.herramienta === 'texto') {
        ponerElemento(d);
        return;
    }
    if (estado.herramienta === 'recta') {
        recta = d ? { a: punto(d, e), b: null } : null;
        return;
    }
    trazoActual = null;
    if (d) nuevoTrazo(punto(d, e));
}

function seguirDibujo(e) {
    const d = direccionDeEvento(e);

    if (estado.herramienta === 'seleccionar') {
        arrastrarImagen(d);
        return;
    }
    if (estado.herramienta === 'imagen' || estado.herramienta === 'texto') return;

    if (estado.herramienta === 'recta') {
        if (!d) return;
        if (!recta) { recta = { a: punto(d, e), b: null }; return; }
        recta.b = punto(d, e);
        ctxTemporal.clearRect(0, 0, W, H);
        dibujarTrazo(ctxTemporal, { ...baseTrazo('recta'), puntos: [recta.a, recta.b] });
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
    if (selladorVivo) {
        selladorVivo(ctxTemporal, prev, p);
        refrescar();
        return;
    }
    const ctx = capaActiva().canvas.getContext('2d');
    ctx.save();
    prepararContexto(ctx, trazoActual);
    dibujarSegmento(ctx, prev, p, trazoActual);
    ctx.restore();
    refrescar();
}

function terminarDibujo() {
    if (estado.herramienta === 'seleccionar' || estado.herramienta === 'imagen' || estado.herramienta === 'texto') {
        if (arrastreImagen) cerrarCambio();
        if (arrastreTrazo) {
            soltarTrazo();
            cerrarCambio();
        }
        arrastreImagen = null;
        punteroDibujo = null;
        return;
    }
    if (estado.herramienta === 'recta') {
        if (recta && recta.b) {
            const trazo = { ...baseTrazo('recta'), puntos: [recta.a, recta.b] };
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

/* ------------------------------------------------ imágenes y textos */

// Elementos insertados (imagen o texto). El elegido queda marcado con un
// contorno y sus ajustes aparecen solos: al insertarlo, o al tocarlo con la
// herramienta Seleccionar (flecha). Arrastrar lo mueve sobre la esfera.
// (Los nombres dicen "imagen" por historia; valen para los dos.)
let imagenSel = null;
let imagenPendiente = null; // { dataURL, aspecto }: elegida y lista para poner
let arrastreImagen = null; // última dirección del puntero mientras se arrastra
let repintadoImagenPendiente = false;

function contornoImagen() {
    ctxTemporal.clearRect(0, 0, W, H);
    if (trazoSel) {
        if (trazoLevantado) dibujarTrazo(ctxTemporal, trazoSel);
        dibujarHalo(ctxTemporal, trazoSel);
    }
    if (imagenSel) {
        const base = baseImagen(imagenSel);
        const esquinas = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => direccionEnImagen(base, u, v));
        ctxTemporal.save();
        ctxTemporal.strokeStyle = 'rgba(20, 20, 20, 0.85)';
        ctxTemporal.lineWidth = Math.max(1.5, 3 * ESCALA);
        ctxTemporal.setLineDash([12 * ESCALA, 8 * ESCALA]);
        for (let k = 0; k < 4; k++) P.dibujarArco(ctxTemporal, esquinas[k], esquinas[(k + 1) % 4]);
        ctxTemporal.restore();
    }
    refrescar();
}

// Mientras se ajusta: borrador rápido en cada cuadro; 250 ms después del
// último cambio, la versión definitiva.
let timerImagenFinal = null;
function repintarImagen() {
    const item = imagenSel;
    clearTimeout(timerImagenFinal);
    timerImagenFinal = setTimeout(() => {
        borrador(null);
        const capa = estado.capas.find((c) => c.trazos.includes(item));
        if (capa) rasterizarCapa(capa);
        refrescar();
    }, 250);
    if (repintadoImagenPendiente) return;
    repintadoImagenPendiente = true;
    requestAnimationFrame(() => {
        repintadoImagenPendiente = false;
        const capa = estado.capas.find((c) => imagenSel && c.trazos.includes(imagenSel));
        if (capa) {
            borrador(imagenSel);
            rasterizarCapa(capa);
            borrador(null);
        }
        contornoImagen();
    });
}

function sincronizarPanelImagen() {
    // Con un trazo elegido, del panel queda solo "Quitar".
    $('panel-elemento').classList.toggle('hidden', !imagenSel && !trazoSel);
    $('ajustes-elemento').classList.toggle('hidden', !imagenSel);
    actualizarAyudaHerramienta();
    if (!imagenSel) {
        $('campos-texto').classList.add('hidden');
        $('btn-ajustar-cara').classList.add('hidden');
        return;
    }
    const texto = esTexto(imagenSel);
    $('campos-texto').classList.toggle('hidden', !texto);
    $('btn-ajustar-cara').classList.toggle('hidden', texto);
    // Tamaño: ancho de la imagen, o alto de la letra en el texto.
    const tam = $('input-elemento-tamano');
    tam.min = texto ? 1 : 5;
    tam.max = texto ? 40 : 150;
    tam.step = texto ? 0.5 : 1;
    if (texto) {
        if (document.activeElement !== $('input-texto')) $('input-texto').value = imagenSel.texto;
        document.querySelectorAll('[data-fuente]').forEach((b) => b.classList.toggle('active-item', b.dataset.fuente === imagenSel.fuente));
        document.querySelectorAll('[data-peso]').forEach((b) => b.classList.toggle('active-item', Number(b.dataset.peso) === imagenSel.peso));
        $('btn-cursiva').classList.toggle('active-item', !!imagenSel.cursiva);
        $('btn-cursiva').setAttribute('aria-pressed', String(!!imagenSel.cursiva));
        $('input-texto-color').value = imagenSel.color;
        $('valor-texto-color').textContent = imagenSel.color.toUpperCase();
    }
    const fijar = (id, valor, rotulo) => {
        $(`input-elemento-${id}`).value = valor;
        $(`valor-elemento-${id}`).textContent = rotulo;
    };
    fijar('tamano', imagenSel.tamano, `${texto ? imagenSel.tamano.toFixed(1) : Math.round(imagenSel.tamano)}°`);
    fijar('giro', imagenSel.giro, `${Math.round(imagenSel.giro)}°`);
    fijar('opacidad', Math.round(imagenSel.opacidad * 100), `${Math.round(imagenSel.opacidad * 100)}%`);
}

function seleccionarImagen(item) {
    trazoSel = null;
    imagenSel = item;
    sincronizarPanelImagen();
    contornoImagen();
}

// Suelta lo elegido (imagen, texto o trazo).
function deseleccionarImagen() {
    cerrarCambio();
    if (!imagenSel && !trazoSel) return;
    if (trazoSel) soltarTrazo();
    imagenSel = null;
    trazoSel = null;
    arrastreImagen = null;
    sincronizarPanelImagen();
    contornoImagen();
}

// Elige la imagen o el texto de más arriba de la capa activa bajo el
// puntero; si no hay, el trazo más cercano.
function tomarImagen(d, e) {
    const capa = capaActiva();
    const item = d && capa ? [...capa.trazos].reverse().find((t) => esElemento(t) && uvEnImagen(baseImagen(t), d)) : null;
    if (!item) {
        const trazo = d && capa ? trazoBajo(capa, d, e) : null;
        if (trazo) {
            if (trazo !== trazoSel) seleccionarTrazo(trazo);
            empezarCambio(trazo);
            arrastreTrazo = d;
            return;
        }
        deseleccionarImagen();
        const hay = capa && capa.trazos.some((t) => esElemento(t) || esTrazoMovible(t));
        mensaje(hay ? 'Tocá una imagen, un texto o un trazo de la capa activa.' : 'La capa activa está vacía.');
        return;
    }
    if (item !== imagenSel) seleccionarImagen(item);
    empezarCambio(item); // si se arrastra, se puede deshacer
    arrastreImagen = d;
}

// Rotación que lleva la dirección a hasta b, aplicada a v (Rodrigues).
function rotarComo(a, b, v) {
    const eje = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const s = Math.hypot(...eje);
    if (s < 1e-9) return v;
    const k = eje.map((x) => x / s);
    const ang = angulo(a, b), c = Math.cos(ang), sn = Math.sin(ang);
    const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    const kxv = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    return [0, 1, 2].map((i) => v[i] * c + kxv[i] * sn + k[i] * kv * (1 - c));
}

/* -------------------------------------------- elegir y mover trazos */

// Con Seleccionar, si no hay imagen ni texto bajo el puntero, se toma el
// trazo más cercano (de la capa activa). Arrastrarlo lo gira sobre la
// esfera, igual que una imagen. Lo borrado con la goma no se mueve con él.
let trazoSel = null;
let arrastreTrazo = null; // última dirección mientras se arrastra
let trazoLevantado = false; // ya se repintó la capa sin él

const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const escalar = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unitario = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / n, v[1] / n, v[2] / n];
};

// Distancia angular de d al arco de círculo máximo a→b.
function distanciaAArco(a, b, d) {
    const n = cruz(a, b);
    const s = Math.hypot(...n);
    if (s < 1e-9) return angulo(a, d);
    const u = n.map((x) => x / s);
    const sd = escalar(d, u);
    const q = unitario([d[0] - sd * u[0], d[1] - sd * u[1], d[2] - sd * u[2]]);
    if (escalar(cruz(a, q), u) >= 0 && escalar(cruz(q, b), u) >= 0) return Math.asin(Math.min(1, Math.abs(sd)));
    return Math.min(angulo(a, d), angulo(b, d));
}

function distanciaATrazo(t, d) {
    const pts = t.puntos.map((p) => unitario(p));
    if (pts.length === 1) return angulo(pts[0], d);
    let min = Infinity;
    for (let i = 1; i < pts.length; i++) min = Math.min(min, distanciaAArco(pts[i - 1], pts[i], d));
    return min;
}

function esTrazoMovible(t) {
    return !esElemento(t) && !esEspacial(t) && t.herramienta !== 'goma' && t.puntos && t.puntos.length;
}

// El trazo más cercano a d, si está a menos de ~10 px de pantalla (más el
// medio grosor del trazo).
function trazoBajo(capa, d, e) {
    const vecina = direccionDeEvento({ clientX: e.clientX + 10, clientY: e.clientY });
    const tolPantalla = vecina ? angulo(d, vecina) : 0.02;
    const radPorPx = (2 * Math.PI) / W;
    let elegido = null, min = Infinity;
    capa.trazos.forEach((t) => {
        if (!esTrazoMovible(t)) return;
        const dist = distanciaATrazo(t, d);
        if (dist < tolPantalla + (t.grosor * ESCALA / 2) * radPorPx && dist <= min) {
            min = dist;
            elegido = t; // a igual distancia, el de más arriba
        }
    });
    return elegido;
}

// Marca del trazo elegido: un halo gris translúcido a lo largo del trazo,
// de ~8 px de pantalla a cada lado (el mapa se ve achicado: se convierte).
const lienzoHalo = crearCanvas();
function dibujarHalo(ctx, t) {
    const h = lienzoHalo.getContext('2d');
    h.clearRect(0, 0, W, H);
    const mapaPorPantalla = lienzo.clientWidth ? W / lienzo.clientWidth : 1;
    dibujarTrazo(h, {
        herramienta: t.herramienta === 'recta' ? 'recta' : 'lapiz',
        color: '#141414',
        grosor: t.grosor + (16 * mapaPorPantalla) / ESCALA,
        puntos: t.puntos.map((p) => [p[0], p[1], p[2], 0.5])
    });
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.drawImage(lienzoHalo, 0, 0);
    ctx.restore();
}

function seleccionarTrazo(t) {
    imagenSel = null;
    trazoSel = t;
    sincronizarPanelImagen();
    contornoImagen();
}

function arrastrarTrazo(d) {
    if (!trazoSel || !arrastreTrazo || !d) return;
    const capa = estado.capas.find((c) => c.trazos.includes(trazoSel));
    if (!capa) return;
    if (!trazoLevantado) {
        // Mientras se arrastra, la capa se pinta sin él y él va encima.
        rasterizarCapa(capa, trazoSel);
        trazoLevantado = true;
    }
    trazoSel.puntos = trazoSel.puntos.map((p) => [...rotarComo(arrastreTrazo, d, p).map(r5), p[3]]);
    arrastreTrazo = d;
    contornoImagen();
}

function soltarTrazo() {
    if (trazoLevantado) {
        const capa = estado.capas.find((c) => c.trazos.includes(trazoSel));
        if (capa) rasterizarCapa(capa);
    }
    trazoLevantado = false;
    arrastreTrazo = null;
    contornoImagen();
}

function arrastrarImagen(d) {
    if (trazoSel) {
        arrastrarTrazo(d);
        return;
    }
    if (!imagenSel || !arrastreImagen || !d) return;
    imagenSel.centro = rotarComo(arrastreImagen, d, imagenSel.centro).map(r5);
    arrastreImagen = d;
    repintarImagen();
}

// Antes de insertar: la capa activa tiene que estar visible.
function capaParaInsertar() {
    const capa = capaActiva();
    if (capa && !capa.visible) {
        mensaje('La capa activa está oculta: mostrala para insertar.');
        return null;
    }
    return capa;
}

// Achica la imagen si es muy grande (el .egr la guarda adentro) y la deja
// como dataURL; PNG si puede tener transparencia, JPEG si no.
async function leerImagenParaInsertar(archivo) {
    const original = await leerComoDataURL(archivo);
    const img = await cargarImagen(original);
    const MAX = 2048;
    const k = Math.min(1, MAX / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    const conAlfa = /png|webp|gif/i.test(archivo.type);
    if (k === 1 && /png|jpe?g/i.test(archivo.type)) return { dataURL: original, w, h };
    const c = crearCanvas(w, h);
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return { dataURL: c.toDataURL(conAlfa ? 'image/png' : 'image/jpeg', 0.9), w, h };
}

// Herramientas Imagen y Texto: se elige la herramienta (la imagen, además,
// pide el archivo) y se toca dónde ponerlo. Lo puesto queda elegido, con la
// flecha activa: si no se suelta el dedo, se sigue arrastrando.

$('input-imagen').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    try {
        mensaje('Leyendo la imagen…', true);
        const { dataURL, w, h } = await leerImagenParaInsertar(archivo);
        const muestra = { tipo: 'imagen', dataURL };
        await prepararImagenes([{ trazos: [muestra] }]);
        imagenPendiente = { dataURL, aspecto: Math.round((h / w) * 1e4) / 1e4 };
        mensaje('');
        actualizarAyudaHerramienta();
    } catch (err) {
        console.error(err);
        mensaje('No se pudo leer la imagen.');
    }
});

async function ponerElemento(d) {
    const capa = capaParaInsertar();
    if (!capa || !d) return;
    let item;
    if (estado.herramienta === 'imagen') {
        if (!imagenPendiente) {
            mensaje('Primero elegí la imagen: tocá de nuevo el ícono de imagen.');
            return;
        }
        item = { tipo: 'imagen', ...imagenPendiente, centro: d.map(r5), tamano: 60, giro: 0, opacidad: 1 };
        imagenPendiente = null;
    } else {
        item = {
            tipo: 'texto',
            texto: 'Texto',
            fuente: 'geist',
            peso: 400,
            cursiva: false,
            color: estado.color,
            centro: d.map(r5),
            tamano: 6,
            giro: 0,
            opacidad: 1
        };
    }
    await prepararImagenes([{ trazos: [item] }]);
    registrarTrazo(capa, item);
    dibujarTrazo(capa.canvas.getContext('2d'), item);
    elegirHerramienta('seleccionar');
    seleccionarImagen(item);
    // Si el puntero sigue apretado, arrastrar lo mueve.
    if (punteroDibujo !== null) arrastreImagen = d;
    if (esTexto(item)) {
        // Listo para escribir: el texto de muestra queda seleccionado.
        $('input-texto').focus({ preventScroll: true });
        $('input-texto').select();
    }
}

// Cambios del texto: cada uno puede necesitar una tipografía que todavía
// no se cargó, así que se espera a que esté antes de repintar.
// `deUnaVez`: botones (un clic = un paso de deshacer). Escribir o elegir
// color se registra al terminar (evento change).
async function cambiarTexto(cambios, deUnaVez = false) {
    if (!imagenSel || !esTexto(imagenSel)) return;
    empezarCambio(imagenSel);
    Object.assign(imagenSel, cambios);
    if (deUnaVez) cerrarCambio();
    sincronizarPanelImagen();
    await prepararImagenes([{ trazos: [imagenSel] }]);
    repintarImagen();
}

$('input-texto').addEventListener('input', (e) => cambiarTexto({ texto: e.target.value }));
$('input-texto').addEventListener('change', cerrarCambio);
document.querySelectorAll('[data-fuente]').forEach((b) => b.addEventListener('click', () => cambiarTexto({ fuente: b.dataset.fuente }, true)));
document.querySelectorAll('[data-peso]').forEach((b) => b.addEventListener('click', () => cambiarTexto({ peso: Number(b.dataset.peso) }, true)));
$('btn-cursiva').addEventListener('click', () => imagenSel && cambiarTexto({ cursiva: !imagenSel.cursiva }, true));
$('input-texto-color').addEventListener('input', (e) => cambiarTexto({ color: e.target.value }));
$('input-texto-color').addEventListener('change', cerrarCambio);

[['tamano', (v) => v], ['giro', (v) => v], ['opacidad', (v) => v / 100]].forEach(([id, conv]) => {
    $(`input-elemento-${id}`).addEventListener('input', (e) => {
        if (!imagenSel) return;
        empezarCambio(imagenSel);
        imagenSel[id] = conv(Number(e.target.value));
        sincronizarPanelImagen();
        repintarImagen();
    });
    // Al soltar el deslizador: un solo paso de deshacer por arrastre.
    $(`input-elemento-${id}`).addEventListener('change', cerrarCambio);
});

// Encaja la imagen justa en la cara del cubo más cercana a su centro:
// centrada, sin giro, 90° de ancho y cuadrada (se estira si no lo era; la
// proporción original queda guardada en el .egr por si hace falta).
$('btn-ajustar-cara').addEventListener('click', () => {
    if (!imagenSel || esTexto(imagenSel)) return;
    const c = imagenSel.centro;
    const k = [0, 1, 2].reduce((m, i) => (Math.abs(c[i]) > Math.abs(c[m]) ? i : m), 0);
    const centro = [0, 0, 0];
    centro[k] = c[k] < 0 ? -1 : 1;
    empezarCambio(imagenSel);
    if (imagenSel.aspectoOriginal === undefined && imagenSel.aspecto !== 1) imagenSel.aspectoOriginal = imagenSel.aspecto;
    Object.assign(imagenSel, { centro, giro: 0, tamano: 90, aspecto: 1 });
    cerrarCambio();
    sincronizarPanelImagen();
    repintarImagen();
});

$('btn-quitar-elemento').addEventListener('click', () => {
    const item = imagenSel || trazoSel;
    if (!item) return;
    const capa = estado.capas.find((c) => c.trazos.includes(item));
    deseleccionarImagen();
    if (!capa) return;
    const indice = capa.trazos.indexOf(item);
    capa.trazos.splice(indice, 1);
    registrar({ tipo: 'borrar', capaId: capa.id, trazo: item, indice });
    rasterizarCapa(capa);
    refrescar();
    mensaje(esTexto(item) ? 'Texto quitado.' : esElemento(item) ? 'Imagen quitada.' : 'Trazo quitado.');
});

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

    // Arrastrar la vista: con el botón derecho o el de la rueda, o con la
    // herramienta Mover vista (izquierdo o un dedo). En la vista plana
    // desplaza el mapa acercado; desde adentro, mira alrededor.
    if ((e.pointerType === 'mouse' && e.button !== 0) || estado.herramienta === 'vista') {
        if (!gesto) gesto = { tipo: 'arrastre', id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
    }
    if (gesto) return;
    empezarDibujo(e);
});

function arrastrarVista(dx, dy) {
    if (estado.vista === 'interior') vistaInterior.girar(dx, dy);
    else desplazarPlano(dx, dy);
}

superficie.addEventListener('pointermove', (e) => {
    if (punteros.has(e.pointerId)) punteros.set(e.pointerId, { x: e.clientX, y: e.clientY, tipo: e.pointerType });

    if (gesto && gesto.tipo === 'arrastre') {
        if (e.pointerId !== gesto.id) return;
        arrastrarVista(e.clientX - gesto.x, e.clientY - gesto.y);
        gesto.x = e.clientX;
        gesto.y = e.clientY;
        return;
    }
    if (gesto && gesto.tipo === 'dedos' && punteros.size === 2) {
        const g = datosGesto();
        if (estado.vista === 'interior') {
            vistaInterior.girar(g.cx - gesto.cx, g.cy - gesto.cy);
            if (gesto.dist > 0 && g.dist > 0) vistaInterior.acercar(gesto.dist / g.dist);
        } else {
            if (gesto.dist > 0 && g.dist > 0) acercarPlano(g.dist / gesto.dist, g.cx, g.cy);
            desplazarPlano(g.cx - gesto.cx, g.cy - gesto.cy);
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
        if ((gesto.tipo === 'arrastre' && e.pointerId === gesto.id) || punteros.size === 0) gesto = null;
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

// Desplazar: solo tiene efecto con el mapa acercado (nunca se va del encuadre).
function desplazarPlano(dx, dy) {
    zoomPlano.ox += dx;
    zoomPlano.oy += dy;
    aplicarZoomPlano();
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
function actualizarAyudaVista() {
    const navegando = estado.herramienta === 'vista';
    let t;
    if (estado.vista === 'interior') {
        t = TACTIL
            ? (navegando ? 'Un dedo mira alrededor · dos dedos, también acercan' : 'Un dedo dibuja · dos dedos miran alrededor y acercan')
            : (navegando ? 'Arrastrá para mirar alrededor · rueda: acercar' : 'Clic derecho y arrastrar: mirar alrededor · rueda: acercar');
    } else {
        t = TACTIL
            ? (navegando ? 'Un dedo desplaza · dos dedos acercan y desplazan' : 'Dos dedos: acercar y desplazar')
            : (navegando ? 'Arrastrá para desplazar · rueda: acercar' : 'Rueda: acercar · clic derecho o de la rueda: desplazar');
    }
    $('ayuda-vista').textContent = t;
}

function cambiarVista(vista) {
    cancelarTrazo();
    estado.vista = vista;
    lienzo.classList.toggle('hidden', vista !== 'plana');
    contenedorInterior.classList.toggle('hidden', vista !== 'interior');
    document.querySelectorAll('[data-vista]').forEach((b) => b.classList.toggle('active', b.dataset.vista === vista));
    actualizarAyudaVista();
    if (vista === 'interior') {
        vistaInterior.ajustarTamano();
        vistaInterior.actualizarTextura();
    }
}
document.querySelectorAll('[data-vista]').forEach((b) => b.addEventListener('click', () => cambiarVista(b.dataset.vista)));

/* --------------------------------------------------------- herramientas */

// Lápiz, Recta, Goma, Seleccionar (flecha: elige imágenes y textos), Imagen
// o Texto (tocar dónde ponerlos). Debajo aparecen solo los ajustes de la
// herramienta elegida.
function elegirHerramienta(h) {
    estado.herramienta = h;
    document.querySelectorAll('[data-herramienta]').forEach((x) => x.classList.toggle('active-item', x.dataset.herramienta === h));
    const dibuja = h === 'lapiz' || h === 'recta' || h === 'goma';
    $('panel-trazo').classList.toggle('hidden', !dibuja);
    // La goma borra siempre igual: solo importa el grosor.
    $('fila-pinceles').classList.toggle('hidden', h === 'goma');
    $('campo-color').classList.toggle('hidden', h === 'goma');
    if (dibuja && h !== 'goma') dibujarMuestrasPinceles();
    if (h !== 'seleccionar') deseleccionarImagen();
    if (h !== 'imagen') imagenPendiente = null;
    superficie.classList.toggle('eg-navegando', h === 'vista');
    actualizarAyudaHerramienta();
    actualizarAyudaVista();
}

function actualizarAyudaHerramienta() {
    const h = estado.herramienta;
    let texto = '';
    if (h === 'seleccionar' && !imagenSel && !trazoSel) texto = 'Tocá una imagen, un texto o un trazo de la capa activa para moverlo (las imágenes y los textos, también para ajustarlos).';
    else if (h === 'texto') texto = 'Tocá la plantilla donde va el texto.';
    else if (h === 'imagen') texto = imagenPendiente ? 'Tocá la plantilla donde va la imagen.' : 'Elegí el archivo de la imagen (tocá de nuevo el ícono si se cerró la ventana).';
    $('ayuda-herramienta').textContent = texto;
    $('ayuda-herramienta').classList.toggle('hidden', !texto);
}

// Cada botón de pincel muestra cómo queda su trazo, en el color del texto
// del sitio (los botones están sobre el fondo oscuro).
function dibujarMuestrasPinceles() {
    document.querySelectorAll('[data-pincel]').forEach((b) => {
        const lienzo = b.querySelector('canvas');
        if (!lienzo) return;
        const r = lienzo.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        lienzo.width = Math.round(r.width * dpr);
        lienzo.height = Math.round(r.height * dpr);
        const color = getComputedStyle(b).color;
        dibujarMuestraPincel(lienzo, b.dataset.pincel, aHex(color));
    });
}
// "rgb(r, g, b)" → "#rrggbb" (los sellos de los pinceles se tiñen con hex).
function aHex(color) {
    const m = color.match(/\d+(\.\d+)?/g);
    if (!m || m.length < 3) return '#e8e8e8';
    return '#' + m.slice(0, 3).map((x) => Math.round(Number(x)).toString(16).padStart(2, '0')).join('');
}
document.fonts.ready.then(dibujarMuestrasPinceles);
new ResizeObserver(dibujarMuestrasPinceles).observe($('sidebar-right'));

document.querySelectorAll('[data-herramienta]').forEach((b) => {
    b.addEventListener('click', () => {
        elegirHerramienta(b.dataset.herramienta);
        // Imagen: cada toque del ícono abre el selector de archivos.
        if (b.dataset.herramienta === 'imagen') $('input-imagen').click();
    });
});

document.querySelectorAll('[data-pincel]').forEach((b) => {
    b.addEventListener('click', () => {
        estado.pincel = b.dataset.pincel;
        document.querySelectorAll('[data-pincel]').forEach((x) => x.classList.toggle('active-item', x === b));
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

// Casillas de las guías de la plantilla.
function alternar(casilla, clave) {
    casilla.checked = estado[clave];
    casilla.addEventListener('change', () => {
        estado[clave] = casilla.checked;
        refrescar();
    });
}
alternar($('btn-grilla'), 'grilla');
alternar($('btn-bordes'), 'bordes');
if ($('btn-meridianos')) alternar($('btn-meridianos'), 'meridianos');

/* ---------------------------------------------------------------- fondo */

function leerComoDataURL(archivo) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(archivo);
    });
}

// La imagen de fondo puede venir en cualquiera de las dos proyecciones; se
// lleva a la de esta pestaña (trazos2d.js).
async function aplicarFondo(fondo) {
    const img = await cargarImagen(fondo.dataURL);
    const ctx = fondoCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    dibujarFondo(ctx, img, fondo.tipo, P);
    estado.fondo = fondo;
    $('btn-quitar-fondo').classList.remove('hidden');
    refrescar();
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
    deseleccionarImagen();
    estado.capas = [];
    contadorCapas = 0;
    historial = [];
    rehacerPila = [];
    estado.fondo = null;
    fondoCanvas.getContext('2d').clearRect(0, 0, W, H);
    $('btn-quitar-fondo').classList.add('hidden');
}

// Ajustes de la pestaña Espacial (superficie de dibujo). Esta pestaña no los
// usa, pero los conserva para que guardar acá no los borre del proyecto.
let espacialGuardado = null;

function documentoVacio() {
    reiniciar();
    espacialGuardado = null;
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    $('input-nombre').value = '';
    actualizarProyeccion();
    renderListaCapas();
    actualizarBotonesHistorial();
    refrescar();
    marcarGuardado();
}

$('btn-nuevo').addEventListener('click', () => {
    const hayAlgo = estado.capas.some((c) => c.trazos.length) || estado.fondo;
    if (hayAlgo && !window.confirm('¿Empezar un dibujo nuevo? Se pierde lo que no hayas guardado.')) return;
    documentoVacio();
});

function datosProyecto() {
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
    if (espacialGuardado) datos.espacial = espacialGuardado;
    return datos;
}

// Aviso al recargar o salir (también al pasar a otra pestaña del módulo)
// si lo dibujado cambió desde lo último guardado o abierto: nada se guarda
// en el navegador. Se compara lo dibujado (capas, fondo, punto de vista).
let huellaGuardada = '';
const huella = () => JSON.stringify([estado.capas.map((c) => [c.nombre, c.visible, c.trazos]), estado.fondo, espacialGuardado?.punto || null]);
const marcarGuardado = () => { huellaGuardada = huella(); };
window.addEventListener('beforeunload', (e) => {
    if (huella() === huellaGuardada) return;
    e.preventDefault();
    e.returnValue = ''; // el navegador muestra su propio texto
});

$('btn-guardar').addEventListener('click', () => {
    descargar(new Blob([JSON.stringify(datosProyecto())], { type: 'application/json' }), `${nombreArchivo()}.egr`);
    marcarGuardado();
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
        espacialGuardado = datos.espacial || null;
        await prepararImagenes(datos.capas.map((c) => ({ trazos: Array.isArray(c.trazos) ? c.trazos : [] })));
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
        await prepararProyeccion(estado.capas);
        actualizarProyeccion();
        marcarGuardado();
        mensaje('Proyecto abierto.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo abrir el archivo.');
    }
});

/* ------------------------------------- lo de Espacial: punto de vista */

// Se vuelve a proyectar al abrir, al mover el punto y al mostrar u ocultar
// (o borrar) una capa que tenga algo de Espacial.
function actualizarProyeccion() {
    const ctx = proyeccionCanvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const c = proyectar(estado.capas, espacialGuardado?.punto, P);
    if (c) ctx.drawImage(c, 0, 0);
    hayProyeccion = !!c;
    actualizarNotaPunto();
    refrescar();
}

const fmtM = (v) => `${v.toFixed(2).replace('.', ',')} m`;

function actualizarNotaPunto() {
    const p = puntoValido(espacialGuardado?.punto);
    $('nota-punto').textContent = hayEspacial(estado.capas)
        ? `Lo dibujado en Espacial se ve desde x ${fmtM(p.x)} · z ${fmtM(p.z)}, con los ojos a ${fmtM(ALTURA_OJOS)}. Se edita en Espacial.`
        : 'Cuando el proyecto tenga algo dibujado en Espacial, se va a ver acá desde este punto.';
}

// Ventana con la planta: tocar dónde pararse.
let puntoPendiente = null;
let vistaPlanta = null;

function dibujarPlanta() {
    const lienzoP = $('planta-punto');
    const ctx = lienzoP.getContext('2d');
    ctx.drawImage(vistaPlanta.canvas, 0, 0);
    const [x, y] = vistaPlanta.aPixel(puntoPendiente);
    const r = lienzoP.width / 60;
    ctx.save();
    ctx.fillStyle = '#141414';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = r / 3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    // Hacia dónde queda la cara "Adelante".
    ctx.beginPath();
    ctx.moveTo(x - r * 0.8, y - r * 1.6);
    ctx.lineTo(x, y - r * 2.8);
    ctx.lineTo(x + r * 0.8, y - r * 1.6);
    ctx.fill();
    ctx.restore();
    $('valor-punto').textContent = `x ${fmtM(puntoPendiente.x)} · z ${fmtM(puntoPendiente.z)}`;
}

$('btn-punto').addEventListener('click', () => {
    puntoPendiente = puntoValido(espacialGuardado?.punto);
    const lienzoP = $('planta-punto');
    const lado = ES_MOVIL ? 640 : 800;
    lienzoP.width = lado;
    lienzoP.height = lado;
    vistaPlanta = planta(estado.capas, puntoPendiente, lado);
    dibujarPlanta();
    abrirVentana('modal-punto');
});

$('planta-punto').addEventListener('pointerdown', (e) => {
    const lienzoP = e.currentTarget;
    const r = lienzoP.getBoundingClientRect();
    const q = vistaPlanta.aMetros((e.clientX - r.left) * (lienzoP.width / r.width), (e.clientY - r.top) * (lienzoP.height / r.height));
    // Al centímetro.
    puntoPendiente = { x: Math.round(q.x * 100) / 100, z: Math.round(q.z * 100) / 100 };
    dibujarPlanta();
});

$('punto-centro').addEventListener('click', () => {
    puntoPendiente = { x: 0, z: 0 };
    dibujarPlanta();
});

$('punto-ok').addEventListener('click', () => {
    espacialGuardado = { ...(espacialGuardado || {}), punto: puntoPendiente };
    cerrarVentana('modal-punto');
    actualizarProyeccion();
    mensaje('Punto de vista cambiado.');
});

/* -------------------------------------------------------------- exportar */

// Arma la imagen en la proyección y el tamaño pedidos, volviendo a trazar
// todo (los trazos son direcciones: no se estira nada). lado = lado de cara
// del cubo en píxeles (el equirrectangular mide 4·lado × 2·lado).
//   dibujo: fondo + capas visibles; guias: { grilla, bordes, meridianos }
async function renderizar({ proyeccion, lado, dibujo, guias = {} }) {
    const Pr = proyeccion === 'equi' ? crearProyeccionEqui(lado) : crearProyeccionCubo(lado);
    const esc = lado / 1024;
    const c = crearCanvas(Pr.W, Pr.H);
    const ctx = c.getContext('2d');
    Pr.rellenarPapel(ctx, PAPEL);
    if (dibujo && estado.fondo) dibujarFondo(ctx, await cargarImagen(estado.fondo.dataURL), estado.fondo.tipo, Pr);
    if (guias.meridianos) pintarMeridianos(ctx, Pr, esc);
    if (guias.grilla) pintarGrilla(ctx, Pr, esc);
    if (dibujo) {
        const dib = crearDibujante(Pr, esc);
        // Cada capa por separado: la goma de una no borra las demás.
        const capaC = crearCanvas(Pr.W, Pr.H);
        const cctx = capaC.getContext('2d');
        estado.capas.forEach((capa) => {
            if (!capa.visible) return;
            cctx.clearRect(0, 0, Pr.W, Pr.H);
            capa.trazos.forEach((t) => dib.dibujarTrazo(cctx, t));
            ctx.drawImage(capaC, 0, 0);
        });
        const espacial = proyectar(estado.capas, espacialGuardado?.punto, Pr);
        if (espacial) ctx.drawImage(espacial, 0, 0);
    }
    if (guias.bordes) pintarBordes(ctx, Pr, esc);
    return c;
}

/* --------------------------------------------- ventanas (exportar, papel) */

function abrirVentana(id) {
    $(id).classList.remove('hidden');
}
function cerrarVentana(id) {
    $(id).classList.add('hidden');
}
document.querySelectorAll('.eg-modal').forEach((m) => {
    m.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => cerrarVentana(m.id)));
    // Tocar afuera de la caja también cierra.
    m.addEventListener('click', (e) => { if (e.target === m) cerrarVentana(m.id); });
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.eg-modal:not(.hidden)').forEach((m) => cerrarVentana(m.id));
});

// Calidades: lado de cara en píxeles. En celular no se ofrece la más alta
// (una imagen de 8192 px no entra en la memoria de muchos teléfonos).
const CALIDADES = [['Normal', 512], ['Alta', 1024], ['Muy alta', 2048]].filter(([, l]) => !ES_MOVIL || l <= 1024);

function actualizarCalidades() {
    const equi = $('exportar-tipo').value === 'equi';
    const sel = $('exportar-calidad');
    const previa = sel.value || '1024';
    sel.innerHTML = '';
    CALIDADES.forEach(([nombre, lado]) => {
        const o = document.createElement('option');
        o.value = String(lado);
        o.textContent = `${nombre} · ${4 * lado} × ${(equi ? 2 : 3) * lado} px`;
        sel.appendChild(o);
    });
    sel.value = CALIDADES.some(([, l]) => String(l) === previa) ? previa : '1024';
}
$('exportar-tipo').addEventListener('change', actualizarCalidades);

$('btn-exportar').addEventListener('click', () => {
    $('exportar-tipo').value = P.id;
    $('exportar-nombre').value = nombreArchivo();
    actualizarCalidades();
    abrirVentana('modal-exportar');
});

$('exportar-ok').addEventListener('click', async () => {
    const proyeccion = $('exportar-tipo').value;
    const lado = Number($('exportar-calidad').value);
    const nombre = ($('exportar-nombre').value.trim() || nombreArchivo()).replace(/[\\/:*?"<>|]+/g, '_');
    cerrarVentana('modal-exportar');
    mensaje('Generando la imagen…', true);
    await new Promise((r) => setTimeout(r, 30));
    try {
        const c = await renderizar({ proyeccion, lado, dibujo: true });
        c.toBlob((blob) => {
            if (!blob) { mensaje('No se pudo generar la imagen (¿demasiado grande para este equipo?).'); return; }
            descargar(blob, `${nombre}_${proyeccion === 'equi' ? 'equirrectangular' : 'mapa_de_cubos'}.png`);
            mensaje('Imagen exportada.');
        }, 'image/png');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo generar la imagen.');
    }
});

// Dibujo analógico: plantilla en PDF para imprimir a escala.
function actualizarAnalogico() {
    // Meridianos: solo existen en el equirrectangular.
    $('fila-analogico-meridianos').classList.toggle('hidden', $('analogico-tipo').value !== 'equi');
}
$('analogico-tipo').addEventListener('change', actualizarAnalogico);

$('btn-analogico').addEventListener('click', () => {
    $('analogico-tipo').value = P.id;
    actualizarAnalogico();
    abrirVentana('modal-analogico');
});

$('analogico-ok').addEventListener('click', async () => {
    const proyeccion = $('analogico-tipo').value;
    const papel = $('analogico-papel').value;
    const guias = {
        grilla: $('analogico-grilla').checked,
        bordes: $('analogico-bordes').checked,
        meridianos: proyeccion === 'equi' && $('analogico-meridianos').checked
    };
    const dibujo = $('analogico-dibujo').checked;
    cerrarVentana('modal-analogico');
    mensaje('Generando la plantilla…', true);
    await new Promise((r) => setTimeout(r, 30));
    try {
        // Unos 250–300 dpi en A4 y A3: alcanza para imprimir nítido.
        const c = await renderizar({ proyeccion, lado: papel === 'A3' ? 1024 : 768, dibujo, guias });
        const tipo = proyeccion === 'equi' ? 'equirrectangular' : 'mapa_de_cubos';
        const base = dibujo ? nombreArchivo() : 'plantilla';
        descargar(pdfConImagen(c, papel), `${base}_${tipo}_${papel}.pdf`);
        mensaje('Plantilla descargada.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo generar la plantilla.');
    }
});

/* ------------------------------------------------------------------ inicio */

construirGrilla();
construirBordes();
construirMeridianos();
// La tipografía de las etiquetas de las caras puede llegar después.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { construirBordes(); refrescar(); });
documentoVacio();
cambiarVista('plana');
