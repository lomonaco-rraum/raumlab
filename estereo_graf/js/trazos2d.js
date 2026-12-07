/* ==========================================================================
   estereo_GRAF — TRAZOS PLANOS Y FONDO (trazos2d.js)
   Cómo se pinta un trazo de las pestañas Mapa de cubos / Equirrectangular
   (puntos = direcciones) sobre una plantilla, y cómo se lleva una imagen de
   fondo a una plantilla. Lo usan esas dos pestañas para dibujar, y Espacial
   para armar el entorno 360° que rodea la escena.

   Los trazos espaciales (tipo: 'espacial', puntos = posiciones en metros)
   conviven en las mismas capas del .egr; acá se ignoran.
   ========================================================================== */

import { crearProyeccionCubo, crearProyeccionEqui, muestrear, reproyectar } from './proyecciones.js';
import { CARAS, IDS_CARAS, angulo, normalizar, slerp } from './cubo.js';

export const esEspacial = (trazo) => trazo.tipo === 'espacial';
export const esImagen = (trazo) => trazo.tipo === 'imagen';
export const esTexto = (trazo) => trazo.tipo === 'texto';
// Imágenes y textos: elementos que se eligen, mueven y ajustan.
export const esElemento = (trazo) => esImagen(trazo) || esTexto(trazo);

/* ---------------------------------------------------- textos insertados */

// Un texto es como una imagen: se escribe en un lienzo con su tipografía y
// color, y ese lienzo se pega en la esfera.
//   { tipo: 'texto', texto, fuente: geist|grotesk|serif|mono, peso: 100|400|700,
//     cursiva, color, centro, tamano: alto de la letra en grados, giro, opacidad }
export const FUENTES = {
    geist: '"Geist", sans-serif',
    grotesk: '"Space Grotesk", sans-serif',
    serif: '"IBM Plex Serif", serif',
    mono: '"IBM Plex Mono", monospace'
};
const CUERPO = 160;      // px de la letra en el lienzo intermedio
const INTERLINEA = 1.25;

const fuenteCSS = (t) => `${t.cursiva ? 'italic ' : ''}${t.peso || 400} ${CUERPO}px ${FUENTES[t.fuente] || FUENTES.geist}`;

const textosListos = new Map(); // clave → { datos, alto, aspecto }

function textoListo(t) {
    const clave = JSON.stringify([t.texto, t.fuente, t.peso, t.cursiva, t.color]);
    if (textosListos.has(clave)) return textosListos.get(clave);
    const lineas = String(t.texto || ' ').split('\n');
    const c = document.createElement('canvas');
    let ctx = c.getContext('2d');
    ctx.font = fuenteCSS(t);
    const ancho = Math.max(...lineas.map((l) => ctx.measureText(l || ' ').width));
    const margen = Math.round(CUERPO * 0.25);
    c.width = Math.min(8192, Math.ceil(ancho + 2 * margen));
    c.height = Math.ceil(lineas.length * CUERPO * INTERLINEA + 2 * margen);
    ctx = c.getContext('2d');
    ctx.font = fuenteCSS(t);
    ctx.fillStyle = t.color || '#141414';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lineas.forEach((l, i) => ctx.fillText(l, c.width / 2, margen + (i + 0.5) * CUERPO * INTERLINEA));
    const listo = {
        lienzo: c, // Espacial lo usa como textura
        datos: ctx.getImageData(0, 0, c.width, c.height),
        // Alto total en "letras": para pasar el tamaño (alto de la letra) a
        // alto del rectángulo.
        altoEnLetras: c.height / CUERPO,
        aspecto: c.height / c.width
    };
    // Mientras se escribe se generan muchas versiones: no acumular.
    if (textosListos.size > 40) textosListos.clear();
    textosListos.set(clave, listo);
    return listo;
}

// Para Espacial (textos sobre las superficies 3D): la tipografía se carga
// antes (asincrónico) y después el lienzo sale al instante.
export function cargarFuente(t) {
    return document.fonts.load(fuenteCSS(t)).catch(() => null);
}
export function textoComoLienzo(t) {
    const { lienzo, aspecto, altoEnLetras } = textoListo(t);
    return { lienzo, aspecto, altoEnLetras };
}

// Lo que se pega en la esfera: ImageData de la imagen o del texto.
function fuenteDe(item) {
    if (esTexto(item)) return textoListo(item).datos;
    return imagenesListas.get(item.dataURL) || null;
}

/* ------------------------------------------------- imágenes insertadas */

// Una imagen plana pegada en la esfera: es un rectángulo plano en el espacio,
// tangente a la esfera en la dirección "centro" (a distancia 1 de quien
// mira). Por eso desde adentro se ve derecha, y en la plantilla aparece
// deformada como corresponde a cada proyección.
//   { tipo: 'imagen', dataURL, centro: [x, y, z], tamano: grados de ancho,
//     aspecto: alto / ancho, giro: grados, opacidad: 0..1 }
// Vive dentro de una capa, en la misma lista que los trazos (respeta el
// orden: lo dibujado después queda encima).

const imagenesListas = new Map(); // dataURL → ImageData

// Hay que llamarla antes de pintar capas con imágenes o textos (decodificar
// imágenes y cargar tipografías es asincrónico, y pintar no).
export async function prepararImagenes(capas) {
    const pendientes = new Set();
    const fuentes = new Set();
    capas.forEach((c) => c.trazos.forEach((t) => {
        if (esImagen(t) && !imagenesListas.has(t.dataURL)) pendientes.add(t.dataURL);
        if (esTexto(t)) fuentes.add(fuenteCSS(t));
    }));
    await Promise.all([...fuentes].map((f) => document.fonts.load(f).catch(() => null)));
    await Promise.all([...pendientes].map(async (url) => {
        try {
            const img = await cargarImagen(url);
            imagenesListas.set(url, imagenAImageData(img, img.width, img.height));
        } catch (err) {
            console.error(err);
        }
    }));
}

const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const punto3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Centro, eje hacia la derecha (e1), eje hacia abajo (e2) y medio ancho /
// medio alto del rectángulo sobre el plano tangente.
export function baseImagen(item) {
    const c = normalizar(item.centro);
    const arriba = Math.abs(c[1]) < 0.999 ? [0, 1, 0] : [0, 0, -1];
    const d1 = normalizar(cruz(c, arriba));
    const d2 = cruz(c, d1);
    const g = (item.giro || 0) * Math.PI / 180;
    const cg = Math.cos(g), sg = Math.sin(g);
    const e1 = [d1[0] * cg + d2[0] * sg, d1[1] * cg + d2[1] * sg, d1[2] * cg + d2[2] * sg];
    const e2 = [d2[0] * cg - d1[0] * sg, d2[1] * cg - d1[1] * sg, d2[2] * cg - d1[2] * sg];
    if (esTexto(item)) {
        // Texto: el tamaño es el alto de la letra (en grados).
        const { altoEnLetras, aspecto } = textoListo(item);
        const alto = Math.min(170, item.tamano * altoEnLetras);
        const hh = Math.tan((alto * Math.PI / 180) / 2);
        return { c, e1, e2, hw: hh / aspecto, hh };
    }
    // Imagen: el tamaño es el ancho (en grados).
    const hw = Math.tan((item.tamano * Math.PI / 180) / 2);
    return { c, e1, e2, hw, hh: hw * item.aspecto };
}

// (u, v) en [-1, 1] de la dirección d dentro de la imagen, o null si cae afuera.
export function uvEnImagen(base, d) {
    const den = punto3(d, base.c);
    if (den <= 1e-6) return null;
    const q = [d[0] / den - base.c[0], d[1] / den - base.c[1], d[2] / den - base.c[2]];
    const u = punto3(q, base.e1) / base.hw, v = punto3(q, base.e2) / base.hh;
    return Math.abs(u) <= 1 && Math.abs(v) <= 1 ? [u, v] : null;
}

export function direccionEnImagen(base, u, v) {
    return normalizar([
        base.c[0] + u * base.hw * base.e1[0] + v * base.hh * base.e2[0],
        base.c[1] + u * base.hw * base.e1[1] + v * base.hh * base.e2[1],
        base.c[2] + u * base.hw * base.e1[2] + v * base.hh * base.e2[2]
    ]);
}

// Rectángulos de la plantilla a recorrer para pintar la imagen (en la cruz,
// uno por cara que toca; en el equirrectangular, uno que puede pasarse de
// los bordes y se envuelve).
function regionesImagen(P, base) {
    if (P.id === 'cubo') return regionesEnCubo(P, base);
    // Más muestras sobre el lado largo (textos de una línea son muy finitos).
    const Nu = Math.min(200, Math.ceil(24 * Math.max(1, base.hw / base.hh)));
    const Nv = Math.min(200, Math.ceil(24 * Math.max(1, base.hh / base.hw)));
    const N = Math.max(Nu, Nv);
    const muestras = [];
    for (let j = 0; j <= Nv; j++) {
        for (let i = 0; i <= Nu; i++) muestras.push(direccionEnImagen(base, -1 + 2 * i / Nu, -1 + 2 * j / Nv));
    }
    // Equirrectangular: x desenvuelta alrededor del centro de la imagen.
    const [xc] = P.muestra(base.c);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    muestras.forEach((d) => {
        let [x, y] = P.muestra(d);
        if (x - xc > P.W / 2) x -= P.W;
        else if (xc - x > P.W / 2) x += P.W;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    });
    // Si la imagen tapa un polo, ocupa todo el ancho hasta ese borde.
    if (uvEnImagen(base, [0, 1, 0])) { y0 = 0; x0 = 0; x1 = P.W; }
    if (uvEnImagen(base, [0, -1, 0])) { y1 = P.H; x0 = 0; x1 = P.W; }
    const m = Math.max(x1 - x0, y1 - y0) / N + 2;
    x0 = Math.floor(x0 - m); x1 = Math.ceil(x1 + m);
    if (x1 - x0 > P.W) { x0 = 0; x1 = P.W; }
    return [{ x0, y0: Math.floor(Math.max(0, y0 - m)), x1, y1: Math.ceil(Math.min(P.H, y1 + m)), envolver: true }];
}

// En la cruz, exacto: el rectángulo (plano) se recorta contra la pirámide de
// cada cara (cinco semiespacios que pasan por el ojo), y lo que queda se
// proyecta sobre la cara. Como la proyección desde el centro lleva rectas a
// rectas, la caja de esos vértices es la zona justa a recorrer. (Con
// muestras sueltas se perdía la franja junto al borde en la cara vecina.)
function regionesEnCubo(P, base) {
    const { c, e1, e2, hw, hh } = base;
    const esquinas = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [
        c[0] + u * hw * e1[0] + v * hh * e2[0],
        c[1] + u * hw * e1[1] + v * hh * e2[1],
        c[2] + u * hw * e1[2] + v * hh * e2[2]
    ]);
    const S = P.S;
    const regiones = [];
    IDS_CARAS.forEach((id) => {
        const { N, A, B, col, fila } = CARAS[id];
        const planos = [
            N.map((x) => x),
            N.map((x, k) => x - A[k]), N.map((x, k) => x + A[k]),
            N.map((x, k) => x - B[k]), N.map((x, k) => x + B[k])
        ];
        let poli = esquinas;
        for (const n of planos) {
            const sig = [];
            for (let i = 0; i < poli.length; i++) {
                const p = poli[i], q = poli[(i + 1) % poli.length];
                const dp = punto3(p, n), dq = punto3(q, n);
                if (dp >= 0) sig.push(p);
                if ((dp >= 0) !== (dq >= 0)) {
                    const t = dp / (dp - dq);
                    sig.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]);
                }
            }
            poli = sig;
            if (!poli.length) return;
        }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        poli.forEach((p) => {
            const dn = punto3(p, N);
            if (dn <= 1e-9) return;
            const x = col * S + (punto3(p, A) / dn + 1) / 2 * S;
            const y = fila * S + (punto3(p, B) / dn + 1) / 2 * S;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x);
            y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        });
        if (x0 > x1) return;
        regiones.push({
            x0: Math.floor(Math.max(col * S, x0 - 2)), y0: Math.floor(Math.max(fila * S, y0 - 2)),
            x1: Math.ceil(Math.min((col + 1) * S, x1 + 2)), y1: Math.ceil(Math.min((fila + 1) * S, y1 + 2)),
            envolver: false,
            cara: id
        });
    });
    return regiones;
}

// paso > 1: borrador (se calcula 1 de cada paso × paso píxeles y se
// agranda), para que arrastrar y ajustar respondan rápido.
//
// Para cada píxel de la región: la dirección hacia la que mira (sin
// normalizar: el cálculo de (u, v) no depende del largo), el punto donde esa
// dirección corta el plano de la imagen, y de ahí el color. Todo con números
// sueltos, sin crear arreglos, porque son millones de píxeles.
function dibujarImagen(P, ctx, item, paso = 1) {
    const fuente = fuenteDe(item);
    if (!fuente) return;
    const b = baseImagen(item);
    const { c, e1, e2, hw, hh } = b;
    const [cx, cy, cz] = c;
    const ax = e1[0] / hw, ay = e1[1] / hw, az = e1[2] / hw;
    const bx = e2[0] / hh, by = e2[1] / hh, bz = e2[2] / hh;
    const fw = fuente.width, fh = fuente.height;
    const S = P.S;

    regionesImagen(P, b).forEach(({ x0, y0, x1, y1, envolver, cara }) => {
        const w = x1 - x0, h = y1 - y0;
        if (w <= 0 || h <= 0) return;
        const ws = Math.ceil(w / paso), hs = Math.ceil(h / paso);
        const lienzo = document.createElement('canvas');
        lienzo.width = ws;
        lienzo.height = hs;
        const lctx = lienzo.getContext('2d');
        const salida = lctx.createImageData(ws, hs);
        const datos = salida.data;

        // Equirrectangular: seno/coseno de la longitud, una vez por columna.
        let sinLon = null, cosLon = null;
        if (P.id === 'equi') {
            sinLon = new Float64Array(ws);
            cosLon = new Float64Array(ws);
            for (let px = 0; px < ws; px++) {
                let X = x0 + (px + 0.5) * paso;
                X = ((X % P.W) + P.W) % P.W;
                const lon = (X / P.W - 0.5) * 2 * Math.PI;
                sinLon[px] = Math.sin(lon);
                cosLon[px] = Math.cos(lon);
            }
        }
        const C = cara ? CARAS[cara] : null;

        for (let py = 0; py < hs; py++) {
            const Y = y0 + (py + 0.5) * paso;
            let sl = 0, cl = 0, v = 0;
            if (C) v = ((Y - C.fila * S) / S) * 2 - 1;
            else {
                const lat = (0.5 - Y / P.H) * Math.PI;
                sl = Math.sin(lat);
                cl = Math.cos(lat);
            }
            for (let px = 0; px < ws; px++) {
                let dx, dy, dz;
                if (C) {
                    const u = ((x0 + (px + 0.5) * paso - C.col * S) / S) * 2 - 1;
                    dx = C.N[0] + u * C.A[0] + v * C.B[0];
                    dy = C.N[1] + u * C.A[1] + v * C.B[1];
                    dz = C.N[2] + u * C.A[2] + v * C.B[2];
                } else {
                    dx = sinLon[px] * cl;
                    dy = sl;
                    dz = -cosLon[px] * cl;
                }
                const den = dx * cx + dy * cy + dz * cz;
                if (den <= 1e-6) continue;
                const qx = dx / den - cx, qy = dy / den - cy, qz = dz / den - cz;
                const u2 = qx * ax + qy * ay + qz * az;
                if (u2 < -1 || u2 > 1) continue;
                const v2 = qx * bx + qy * by + qz * bz;
                if (v2 < -1 || v2 > 1) continue;
                muestrear(fuente, (u2 + 1) / 2 * fw - 0.5, (v2 + 1) / 2 * fh - 0.5, 0, 0, fw - 1, fh - 1,
                    datos, (py * ws + px) * 4);
            }
        }
        lctx.putImageData(salida, 0, 0);
        ctx.save();
        ctx.globalAlpha = item.opacidad ?? 1;
        if (C) {
            // El borrador agrandado no se tiene que pasar a la cara vecina.
            ctx.beginPath();
            ctx.rect(C.col * S, C.fila * S, S, S);
            ctx.clip();
        }
        const dibujar = (x) => ctx.drawImage(lienzo, 0, 0, ws, hs, x, y0, ws * paso, hs * paso);
        dibujar(x0);
        if (envolver && x0 < 0) dibujar(x0 + P.W);
        if (envolver && x1 > P.W) dibujar(x0 - P.W);
        ctx.restore();
    });
}

// Deshacer un cambio (mover, ajustar): una "foto" de cómo estaba un trazo,
// imagen o texto, y volver a ella. La imagen en sí (dataURL) no cambia
// nunca, así que no entra en la foto.
export function fotoDe(t) {
    const { dataURL, ...resto } = t;
    return JSON.stringify(resto);
}

export function restaurarFoto(t, foto) {
    const datos = JSON.parse(foto);
    Object.keys(t).forEach((k) => {
        if (k !== 'dataURL' && !(k in datos)) delete t[k];
    });
    Object.assign(t, datos);
}

// Presión real solo con lápiz de tablet; mouse y dedo usan 0.5 (= grosor
// elegido tal cual).
export function factorPresion(p) {
    return 0.25 + 1.5 * p;
}

/* ----------------------------------------------------------- pinceles */

// "linea" es el trazo continuo de siempre (los trazos viejos no tienen
// pincel). Los demás se pintan SELLANDO una pequeña textura a lo largo del
// trazo. Cada sello se apoya sobre la esfera (no sobre la imagen plana):
// en el equirrectangular se estira hacia los polos y en la cruz se parte en
// los bordes de cara, igual que todo lo demás, así que desde adentro se ve
// como una marca de pincel normal.
//
//   escala   radio del sello respecto de grosor/2
//   paso     distancia entre sellos, en radios
//   alfa(p)  opacidad de cada sello según la presión
//   opacidad opacidad del trazo entero (aguada: dentro de un trazo es
//            pareja, pero dos trazos superpuestos oscurecen)
export const PINCELES = {
    grafito:    { escala: 0.9, paso: 0.28, alfa: (p) => 0.2 + 0.6 * p, tam: (p) => 0.75 + 0.5 * p, variantes: 6 },
    carbonilla: { escala: 2.4, paso: 0.22, alfa: (p) => 0.2 + 0.45 * p, tam: (p) => 0.8 + 0.4 * p, variantes: 6 },
    tinta:      { escala: 1.0, paso: 0.12, alfa: () => 1, tam: factorPresion, variantes: 1, afinar: true },
    aguada:     { escala: 2.2, paso: 0.15, alfa: () => 1, tam: () => 1, variantes: 1, opacidad: 0.38 }
};

export const pincelDe = (trazo) => (trazo.herramienta !== 'goma' && PINCELES[trazo.pincel]) ? trazo.pincel : 'linea';
export const opacidadDe = (trazo) => PINCELES[pincelDe(trazo)]?.opacidad ?? 1;

// Azar repetible: el mismo trazo se pinta siempre igual (al reabrir, al
// deshacer, en la otra pestaña).
function azar(semilla) {
    let a = semilla >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function semillaDe(trazo) {
    const p = trazo.puntos[0];
    // Solo del primer punto: mientras se dibuja tiene que dar lo mismo que
    // al repintar el trazo terminado.
    return Math.floor((p[0] * 7919 + p[1] * 104729 + p[2] * 1299709) * 1e4);
}

function rgbDe(color) {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Texturas de sello (64 × 64, ya coloreadas), una por pincel/color/variante.
const sellos = new Map();
function sello(pincel, color, variante) {
    const clave = `${pincel}|${color}|${variante}`;
    if (sellos.has(clave)) return sellos.get(clave);
    const N = 64;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    const [r, g, b] = rgbDe(color);
    const rnd = azar(variante * 9973 + pincel.length * 31);

    // Carbonilla: borde irregular (radio que varía con el ángulo) y grano
    // grueso (ruido de 8 × 8 interpolado).
    const bordes = Array.from({ length: 16 }, () => 0.62 + 0.38 * rnd());
    const grueso = Array.from({ length: 81 }, () => rnd());
    const ruidoGrueso = (u, v) => {
        const x = (u + 1) * 4, y = (v + 1) * 4;
        const x0 = Math.min(7, Math.floor(x)), y0 = Math.min(7, Math.floor(y));
        const fx = x - x0, fy = y - y0;
        const q = (i, j) => grueso[j * 9 + i];
        return (q(x0, y0) * (1 - fx) + q(x0 + 1, y0) * fx) * (1 - fy) + (q(x0, y0 + 1) * (1 - fx) + q(x0 + 1, y0 + 1) * fx) * fy;
    };

    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            const u = ((x + 0.5) / N) * 2 - 1, v = ((y + 0.5) / N) * 2 - 1;
            const d = Math.hypot(u, v);
            let a = 0;
            if (pincel === 'grafito') {
                if (d < 1) a = rnd() < 0.42 ? (1 - d * d) * (0.45 + 0.55 * rnd()) : 0;
            } else if (pincel === 'carbonilla') {
                const ang = (Math.atan2(v, u) / (2 * Math.PI) + 0.5) * 16;
                const i0 = Math.floor(ang) % 16, f = ang - Math.floor(ang);
                const borde = bordes[i0] * (1 - f) + bordes[(i0 + 1) % 16] * f;
                if (d < borde) a = Math.min(1, (borde - d) * 6) * (0.35 + 0.65 * ruidoGrueso(u, v)) * (rnd() < 0.7 ? 1 : 0.3);
            } else {
                // Disco con borde suave (antialias).
                a = Math.min(1, Math.max(0, (1 - d) * N * 0.5));
            }
            const o = (y * N + x) * 4;
            img.data[o] = r;
            img.data[o + 1] = g;
            img.data[o + 2] = b;
            img.data[o + 3] = Math.round(a * 255);
        }
    }
    ctx.putImageData(img, 0, 0);
    sellos.set(clave, c);
    return c;
}

// Dos direcciones perpendiculares a d (el plano tangente a la esfera).
function baseTangente(d) {
    const ref = Math.abs(d[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
    const e1 = normalizar([ref[1] * d[2] - ref[2] * d[1], ref[2] * d[0] - ref[0] * d[2], ref[0] * d[1] - ref[1] * d[0]]);
    const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
    return [e1, e2];
}

const mover = (d, e, r) => normalizar([d[0] + e[0] * r, d[1] + e[1] * r, d[2] + e[2] * r]);

// Recorre el trazo sobre la esfera y emite sellos parejos. Guarda su estado
// entre tramos, así se usa igual mientras se dibuja (de a un tramo) que al
// repintar el trazo entero. largo = largo total (ángulo) si se conoce, para
// afinar también el final.
function crearRecorrido(trazo, largo = null) {
    const cfg = PINCELES[pincelDe(trazo)];
    const rBase = (trazo.grosor / 2) * cfg.escala * (2 / 1024); // radianes
    const rnd = azar(semillaDe(trazo));
    const conVelocidad = cfg.afinar && trazo.herramienta !== 'recta';
    let resto = 0;     // cuánto falta para el próximo sello
    let s = 0;         // recorrido acumulado
    let vel = 0;       // velocidad suavizada (en radios por muestra)
    let primero = true;

    function radio(p, sAhora) {
        let r = rBase * cfg.tam(p);
        if (cfg.afinar) {
            // Más rápido = más fino (solo a mano alzada); puntas afinadas.
            if (conVelocidad) r *= Math.min(1.2, Math.max(0.5, 1.2 - 0.07 * vel));
            const T = Math.max(rBase * 4, Math.min(rBase * 10, (largo ?? Infinity) / 3));
            let k = Math.min(1, sAhora / T);
            if (largo != null) k = Math.min(k, (largo - sAhora) / T);
            r *= 0.18 + 0.82 * Math.sqrt(Math.max(0, k));
        }
        return Math.max(r, 2e-4);
    }

    return function tramo(a, b, emitir) {
        const A = [a[0], a[1], a[2]], B = [b[0], b[1], b[2]];
        const ang = angulo(A, B);
        if (!primero || ang > 0) vel = vel * 0.75 + (ang / rBase) * 0.25;
        let t = primero ? 0 : resto;
        primero = false;
        while (t <= ang + 1e-12) {
            const f = ang > 0 ? t / ang : 0;
            const d = f === 0 ? normalizar(A) : normalizar(slerp(A, B, f));
            const p = a[3] + (b[3] - a[3]) * f;
            const r = radio(p, s + t);
            const variante = Math.floor(rnd() * cfg.variantes);
            emitir(d, r, rnd() * Math.PI * 2, cfg.alfa(p), variante);
            t += r * cfg.paso;
        }
        resto = t - ang;
        s += ang;
    };
}

function largoDe(puntos) {
    let L = 0;
    for (let i = 1; i < puntos.length; i++) L += angulo(puntos[i - 1].slice(0, 3), puntos[i].slice(0, 3));
    return L;
}

// escala: los grosores se guardan "a escala 1024" (lado de cara del cubo).
export function crearDibujante(P, escala) {
    let auxiliar = null; // para la aguada: el trazo se arma aparte y se apoya con opacidad
    let imagenBorrador = null; // la imagen que se está ajustando: se pinta en borrador

    // Mientras se arrastra o se ajusta una imagen, se pinta en baja
    // resolución; al terminar, borrador(null) y se repinta bien.
    function borrador(item) {
        imagenBorrador = item;
    }

    function dibujarSegmento(ctx, a, b, trazo) {
        ctx.lineWidth = Math.max(0.6, trazo.grosor * escala * factorPresion((a[3] + b[3]) / 2));
        P.dibujarArco(ctx, [a[0], a[1], a[2]], [b[0], b[1], b[2]]);
    }

    function prepararContexto(ctx, trazo) {
        ctx.globalCompositeOperation = trazo.herramienta === 'goma' ? 'destination-out' : 'source-over';
        ctx.strokeStyle = trazo.color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }

    // Un sello en la dirección d, de radio r (radianes), girado rot. Se
    // aproxima localmente la proyección con una transformación afín.
    function sellar(ctx, imagen, d, r, rot, alfa, caja) {
        const [e1, e2] = baseTangente(d);
        const c = Math.cos(rot), s = Math.sin(rot);
        const f1 = [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s];
        const f2 = [e2[0] * c - e1[0] * s, e2[1] * c - e1[1] * s, e2[2] * c - e1[2] * s];
        const d1 = mover(d, f1, r), d2 = mover(d, f2, r);
        P.mapasLocales(d, r).forEach(({ aPixel, recorte }) => {
            const o = aPixel(d), u = aPixel(d1), v = aPixel(d2);
            const ux = u[0] - o[0], uy = u[1] - o[1], vx = v[0] - o[0], vy = v[1] - o[1];
            ctx.save();
            if (recorte) {
                ctx.beginPath();
                ctx.rect(...recorte);
                ctx.clip();
            }
            ctx.globalAlpha = alfa;
            ctx.setTransform(ux, uy, vx, vy, o[0], o[1]);
            ctx.drawImage(imagen, -1, -1, 2, 2);
            ctx.restore();
            if (caja) {
                const ext = (Math.abs(ux) + Math.abs(vx) + Math.abs(uy) + Math.abs(vy)) + 2;
                caja[0] = Math.min(caja[0], o[0] - ext);
                caja[1] = Math.min(caja[1], o[1] - ext);
                caja[2] = Math.max(caja[2], o[0] + ext);
                caja[3] = Math.max(caja[3], o[1] + ext);
            }
        });
    }

    function emisor(ctx, trazo, caja) {
        const pincel = pincelDe(trazo);
        return (d, r, rot, alfa, variante) => sellar(ctx, sello(pincel, trazo.color, variante), d, r, rot, alfa, caja);
    }

    function sellarTrazo(ctx, trazo, caja) {
        const tramo = crearRecorrido(trazo, largoDe(trazo.puntos));
        const emitir = emisor(ctx, trazo, caja);
        const pts = trazo.puntos;
        tramo(pts[0], pts[0], emitir);
        for (let i = 1; i < pts.length; i++) tramo(pts[i - 1], pts[i], emitir);
    }

    function dibujarTrazo(ctx, trazo) {
        if (esEspacial(trazo)) return;
        if (esElemento(trazo)) {
            dibujarImagen(P, ctx, trazo, trazo === imagenBorrador ? 3 : 1);
            return;
        }
        const pts = trazo.puntos;
        if (!pts.length) return;
        const pincel = pincelDe(trazo);
        if (pincel !== 'linea') {
            const opacidad = opacidadDe(trazo);
            if (opacidad === 1) {
                sellarTrazo(ctx, trazo, null);
                return;
            }
            if (!auxiliar || auxiliar.width !== P.W || auxiliar.height !== P.H) {
                auxiliar = document.createElement('canvas');
                auxiliar.width = P.W;
                auxiliar.height = P.H;
            }
            const caja = [Infinity, Infinity, -Infinity, -Infinity];
            const actx = auxiliar.getContext('2d');
            sellarTrazo(actx, trazo, caja);
            const x = Math.max(0, Math.floor(caja[0])), y = Math.max(0, Math.floor(caja[1]));
            const w = Math.min(P.W, Math.ceil(caja[2])) - x, h = Math.min(P.H, Math.ceil(caja[3])) - y;
            if (w > 0 && h > 0) {
                ctx.save();
                ctx.globalAlpha = opacidad;
                ctx.drawImage(auxiliar, x, y, w, h, x, y, w, h);
                ctx.restore();
                actx.clearRect(x, y, w, h);
            }
            return;
        }
        ctx.save();
        prepararContexto(ctx, trazo);
        if (pts.length === 1) dibujarSegmento(ctx, pts[0], pts[0], trazo);
        for (let i = 1; i < pts.length; i++) dibujarSegmento(ctx, pts[i - 1], pts[i], trazo);
        ctx.restore();
    }

    // Mientras se dibuja con un pincel: se sella de a tramos (sin la punta
    // final afinada, que se agrega al soltar, cuando se repinta entero).
    // Para la aguada se sella opaco y la opacidad la pone quien compone.
    function enVivo(trazo) {
        const tramo = crearRecorrido(trazo, null);
        return (ctx, a, b) => tramo(a, b, emisor(ctx, trazo, null));
    }

    return { dibujarSegmento, prepararContexto, dibujarTrazo, enVivo, borrador };
}

// Miniatura de un pincel para su botón: una onda pintada con el mismo motor
// (en la cara de adelante de un cubo chico) y recortada al lienzo del botón.
export function dibujarMuestraPincel(lienzo, pincel, color) {
    const S = 256;
    const P = crearProyeccionCubo(S);
    const dib = crearDibujante(P, S / 1024);
    const base = document.createElement('canvas');
    base.width = P.W;
    base.height = P.H;
    const puntos = [];
    for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const u = -0.8 + 1.6 * t, v = 0.13 * Math.sin(t * Math.PI * 2);
        const d = normalizar([u, -v, -1]); // cara de adelante: (u, v) → dirección
        puntos.push([d[0], d[1], d[2], 0.3 + 0.5 * Math.sin(t * Math.PI)]);
    }
    dib.dibujarTrazo(base.getContext('2d'), {
        herramienta: 'lapiz', pincel: pincel === 'linea' ? undefined : pincel, color, grosor: 22, puntos
    });
    // Recorte: franja central de la cara de adelante.
    const ancho = S * 0.9, alto = ancho * (lienzo.height / lienzo.width);
    const ctx = lienzo.getContext('2d');
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(base, S + (S - ancho) / 2, S + (S - alto) / 2, ancho, alto, 0, 0, lienzo.width, lienzo.height);
}

export function cargarImagen(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

function imagenAImageData(img, w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
}

// Pinta una imagen de fondo (tipo 'cruz' 4:3 o 'equi' 2:1) sobre la
// plantilla P. Si ya está en esa proyección, alcanza con escalarla; si no,
// se reproyecta.
export function dibujarFondo(ctx, img, tipo, P) {
    const mismaProyeccion = (tipo === 'cruz' && P.id === 'cubo') || (tipo === 'equi' && P.id === 'equi');
    if (mismaProyeccion) {
        ctx.drawImage(img, 0, 0, P.W, P.H);
        // En la cruz, las celdas vacías de la imagen no se usan.
        if (P.id === 'cubo') {
            ctx.save();
            ctx.globalCompositeOperation = 'destination-in';
            P.rellenarPapel(ctx, '#000');
            ctx.restore();
        }
        return;
    }
    // Origen en su propio tamaño (con tope, para no explotar la memoria).
    const sOrigen = Math.min(Math.round(img.width / 4), 2048);
    const origen = tipo === 'cruz' ? crearProyeccionCubo(sOrigen) : crearProyeccionEqui(sOrigen);
    ctx.drawImage(reproyectar(imagenAImageData(img, origen.W, origen.H), origen, P), 0, 0);
}

export function tipoDeFondo(img) {
    const r = img.width / img.height;
    if (Math.abs(r - 4 / 3) < 0.03) return 'cruz';
    if (Math.abs(r - 2) < 0.03) return 'equi';
    return null;
}
