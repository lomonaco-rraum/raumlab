/* ==========================================================================
   estereo_GRAF — TRAZOS PLANOS Y FONDO (trazos2d.js)
   Cómo se pinta un trazo de las pestañas Mapa de cubos / Equirrectangular
   (puntos = direcciones) sobre una plantilla, y cómo se lleva una imagen de
   fondo a una plantilla. Lo usan esas dos pestañas para dibujar, y Espacial
   para armar el entorno 360° que rodea la escena.

   Los trazos espaciales (tipo: 'espacial', puntos = posiciones en metros)
   conviven en las mismas capas del .egr; acá se ignoran.
   ========================================================================== */

import { crearProyeccionCubo, crearProyeccionEqui, reproyectar } from './proyecciones.js';

export const esEspacial = (trazo) => trazo.tipo === 'espacial';

// Presión real solo con lápiz de tablet; mouse y dedo usan 0.5 (= grosor
// elegido tal cual).
export function factorPresion(p) {
    return 0.25 + 1.5 * p;
}

// escala: los grosores se guardan "a escala 1024" (lado de cara del cubo).
export function crearDibujante(P, escala) {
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

    function dibujarTrazo(ctx, trazo) {
        if (esEspacial(trazo)) return;
        const pts = trazo.puntos;
        if (!pts.length) return;
        ctx.save();
        prepararContexto(ctx, trazo);
        if (pts.length === 1) dibujarSegmento(ctx, pts[0], pts[0], trazo);
        for (let i = 1; i < pts.length; i++) dibujarSegmento(ctx, pts[i - 1], pts[i], trazo);
        ctx.restore();
    }

    return { dibujarSegmento, prepararContexto, dibujarTrazo };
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
