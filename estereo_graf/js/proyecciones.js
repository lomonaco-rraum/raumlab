/* ==========================================================================
   estereo_GRAF — PROYECCIONES (proyecciones.js)
   Las dos plantillas planas del módulo, con la misma interfaz, para que el
   motor (estereo-graf.js) no sepa en cuál está dibujando:

     id, S, W, H                    tamaño (S = lado de cara del cubo; en el
                                    equirrectangular W = 4S, así ambos tienen
                                    la misma cantidad de píxeles por grado)
     direccionDePixel(x, y)         píxel → dirección 3D (null = fuera de la
                                    plantilla, p. ej. celdas vacías de la cruz)
     muestra(d)                     dirección → [x, y, minX, minY, maxX, maxY]
                                    (píxel donde leer + rectángulo del que no
                                    salirse al interpolar)
     rellenarPapel(ctx, color)      pinta solo la zona útil de la plantilla
     dibujarArco(ctx, a, b)         traza el arco a→b (una recta del espacio
                                    vista desde el centro) con el estilo que
                                    ya tenga el contexto
     dibujarBordes(ctx, escala)     límites de las caras del cubo + nombres
     dibujarMeridianos(ctx, escala) solo equirrectangular

   Como los trazos se guardan como direcciones, un mismo proyecto (.egr) se
   dibuja igual en las dos.
   ========================================================================== */

import {
    CARAS, IDS_CARAS, angulo, caraDeDireccion, direccionDeCara, direccionDeLonLat,
    direccionDePixelCruz, lonLatDeDireccion, normalizar, pixelCruz, slerp, tramosPorCara, uvEnCara
} from './cubo.js';

/* ------------------------------------------------------------------ cubo */

export function crearProyeccionCubo(S) {
    const W = 4 * S, H = 3 * S;

    return {
        id: 'cubo', S, W, H,

        direccionDePixel: (x, y) => direccionDePixelCruz(x, y, S),

        muestra(d) {
            const id = caraDeDireccion(d);
            const [u, v] = uvEnCara(d, id);
            const c = CARAS[id];
            const [x, y] = pixelCruz(id, u, v, S);
            return [x - 0.5, y - 0.5, c.col * S, c.fila * S, c.col * S + S - 1, c.fila * S + S - 1];
        },

        // Para sellar pinceles: las caras que toca un sello de radio r en la
        // dirección d, cada una con su función dirección → píxel (válida
        // también un poco afuera de la cara) y el recorte de la cara.
        mapasLocales(d, r) {
            const ids = new Set([caraDeDireccion(d)]);
            const ref = Math.abs(d[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
            const e1 = normalizar([ref[1] * d[2] - ref[2] * d[1], ref[2] * d[0] - ref[0] * d[2], ref[0] * d[1] - ref[1] * d[0]]);
            const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
            for (let k = 0; k < 8; k++) {
                const a = (k / 8) * 2 * Math.PI, c = Math.cos(a) * r * 1.5, s = Math.sin(a) * r * 1.5;
                ids.add(caraDeDireccion([d[0] + e1[0] * c + e2[0] * s, d[1] + e1[1] * c + e2[1] * s, d[2] + e1[2] * c + e2[2] * s]));
            }
            const salida = [];
            ids.forEach((id) => {
                const cara = CARAS[id];
                if (d[0] * cara.N[0] + d[1] * cara.N[1] + d[2] * cara.N[2] < 0.2) return;
                salida.push({
                    aPixel: (v) => { const [u, w] = uvEnCara(v, id); return pixelCruz(id, u, w, S); },
                    recorte: [cara.col * S, cara.fila * S, S, S]
                });
            });
            return salida;
        },

        rellenarPapel(ctx, color) {
            ctx.fillStyle = color;
            IDS_CARAS.forEach((id) => ctx.fillRect(CARAS[id].col * S, CARAS[id].fila * S, S, S));
        },

        // Dentro de una cara el arco es recto; al pasar a otra cara se corta
        // en el borde y sigue en la vecina, aunque en la cruz no esté al lado.
        dibujarArco(ctx, a, b) {
            tramosPorCara(a, b).forEach((t) => {
                const c = CARAS[t.id];
                const [x1, y1] = pixelCruz(t.id, t.a[0], t.a[1], S);
                const [x2, y2] = pixelCruz(t.id, t.b[0], t.b[1], S);
                ctx.save();
                ctx.beginPath();
                ctx.rect(c.col * S, c.fila * S, S, S);
                ctx.clip();
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
                ctx.restore();
            });
        },

        dibujarBordes(ctx, escala) {
            const lw = Math.max(1, 2 * escala);
            ctx.lineWidth = lw;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            IDS_CARAS.forEach((id) => {
                const c = CARAS[id];
                ctx.strokeRect(c.col * S + lw / 2, c.fila * S + lw / 2, S - lw, S - lw);
                ctx.fillText(c.nombre.toUpperCase(), c.col * S + 18 * escala, c.fila * S + 16 * escala);
            });
        }
    };
}

/* --------------------------------------------------------- equirrectangular */

const GRADO = Math.PI / 180;

export function crearProyeccionEqui(S) {
    const W = 4 * S, H = 2 * S;

    const pixel = (d) => {
        const [lon, lat] = lonLatDeDireccion(d);
        return [(lon / (2 * Math.PI) + 0.5) * W, (0.5 - lat / Math.PI) * H];
    };

    // Arco a→b muestreado en pasos cortos (en el equirrectangular las rectas
    // del espacio son curvas). Si cruza el borde izquierdo/derecho de la
    // imagen (atrás, lon = ±180°), se corta y sigue del otro lado.
    function dibujarArco(ctx, a, b) {
        const ang = angulo(a, b);
        const pasos = Math.max(1, Math.ceil(ang / (0.6 * GRADO)));
        let prev = pixel(a);
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        for (let i = 1; i <= pasos; i++) {
            const p = pixel(i === pasos ? b : normalizar(slerp(a, b, i / pasos)));
            const dx = p[0] - prev[0];
            if (Math.abs(dx) > W / 2) {
                // Cruce del borde: punto de corte interpolado sobre x = 0 / W.
                const pDesenvuelto = dx < 0 ? p[0] + W : p[0] - W;
                const borde = dx < 0 ? W : 0;
                const t = (borde - prev[0]) / (pDesenvuelto - prev[0]);
                const y = prev[1] + t * (p[1] - prev[1]);
                ctx.lineTo(borde, y);
                ctx.moveTo(W - borde, y);
            }
            ctx.lineTo(p[0], p[1]);
            prev = p;
        }
        ctx.stroke();
    }

    // Aristas del cubo (12) como arcos, para ver dónde cae cada cara.
    const ARISTAS = [];
    IDS_CARAS.forEach((id) => {
        const e = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (let k = 0; k < 4; k++) {
            ARISTAS.push([direccionDeCara(id, ...e[k]), direccionDeCara(id, ...e[(k + 1) % 4])]);
        }
    });

    return {
        id: 'equi', S, W, H,

        direccionDePixel(x, y) {
            if (x < 0 || y < 0 || x >= W || y >= H) return null;
            return direccionDeLonLat((x / W - 0.5) * 2 * Math.PI, (0.5 - y / H) * Math.PI);
        },

        muestra(d) {
            const [x, y] = pixel(d);
            return [x - 0.5, y - 0.5, 0, 0, W - 1, H - 1];
        },

        // Para sellar pinceles: dirección → píxel "desenvuelto" alrededor del
        // centro del sello (sin saltar de un borde al otro), y una copia
        // corrida un ancho si el sello cruza la costura de atrás.
        mapasLocales(d, r) {
            const [x0, y0] = pixel(d);
            const local = (corrimiento) => (v) => {
                let [x, y] = pixel(v);
                if (x - x0 > W / 2) x -= W;
                else if (x0 - x > W / 2) x += W;
                return [x + corrimiento, y];
            };
            const salida = [{ aPixel: local(0), recorte: null }];
            const cosLat = Math.max(0.05, Math.cos((0.5 - y0 / H) * Math.PI));
            const margen = (r * 1.5 * W) / (2 * Math.PI * cosLat) + 2;
            if (x0 < margen) salida.push({ aPixel: local(W), recorte: null });
            if (x0 > W - margen) salida.push({ aPixel: local(-W), recorte: null });
            return salida;
        },

        rellenarPapel(ctx, color) {
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, W, H);
        },

        dibujarArco,

        dibujarBordes(ctx, escala) {
            ctx.lineWidth = Math.max(1, 2 * escala);
            ARISTAS.forEach(([a, b]) => dibujarArco(ctx, a, b));

            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            const etiqueta = (texto, lonGrados, latGrados) => {
                const [x, y] = pixel(direccionDeLonLat(lonGrados * GRADO, latGrados * GRADO));
                ctx.fillText(texto, x, y);
            };
            etiqueta('ADELANTE', 0, 38);
            etiqueta('DERECHA', 90, 38);
            etiqueta('IZQUIERDA', -90, 38);
            etiqueta('ARRIBA', 0, 72);
            etiqueta('ABAJO', 0, -72);
            // "Atrás" queda partido entre los dos bordes de la imagen.
            ctx.textAlign = 'right';
            etiqueta('ATRÁS', 178, 38);
            ctx.textAlign = 'left';
            etiqueta('ATRÁS', -178, 38);
        },

        // Meridianos y paralelos cada 15°; el ecuador (horizonte) va aparte,
        // en la grilla de perspectiva.
        dibujarMeridianos(ctx, escala) {
            ctx.lineWidth = Math.max(1, 1.2 * escala);
            ctx.beginPath();
            for (let lon = -180; lon <= 180; lon += 15) {
                const x = (lon / 360 + 0.5) * W;
                ctx.moveTo(x, 0);
                ctx.lineTo(x, H);
            }
            for (let lat = -75; lat <= 75; lat += 15) {
                if (lat === 0) continue;
                const y = (0.5 - lat / 180) * H;
                ctx.moveTo(0, y);
                ctx.lineTo(W, y);
            }
            ctx.stroke();
        }
    };
}

/* ------------------------------------------------------------ reproyección */

// Muestreo bilineal de un ImageData sin salirse del rectángulo dado (para no
// mezclar colores de la cara vecina en la cruz).
export function muestrear(src, x, y, minX, minY, maxX, maxY, salida, o) {
    x = Math.min(Math.max(x, minX), maxX);
    y = Math.min(Math.max(y, minY), maxY);
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, maxX), y1 = Math.min(y0 + 1, maxY);
    const fx = x - x0, fy = y - y0;
    const w = src.width, d = src.data;
    const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
    for (let k = 0; k < 4; k++) {
        const arriba = d[i00 + k] + (d[i10 + k] - d[i00 + k]) * fx;
        const abajo = d[i01 + k] + (d[i11 + k] - d[i01 + k]) * fx;
        salida[o + k] = arriba + (abajo - arriba) * fy;
    }
}

// Pasa una imagen de una proyección a otra (cruz ↔ equirrectangular, o la
// misma con otro tamaño): para cada píxel del destino, busca hacia dónde
// mira y lee ese punto en el origen. Devuelve un canvas del tamaño destino.
export function reproyectar(srcImageData, projOrigen, projDestino) {
    const canvas = document.createElement('canvas');
    canvas.width = projDestino.W;
    canvas.height = projDestino.H;
    const ctx = canvas.getContext('2d');
    const salida = ctx.createImageData(projDestino.W, projDestino.H);
    for (let y = 0; y < projDestino.H; y++) {
        for (let x = 0; x < projDestino.W; x++) {
            const d = projDestino.direccionDePixel(x + 0.5, y + 0.5);
            if (!d) continue;
            const [sx, sy, minX, minY, maxX, maxY] = projOrigen.muestra(d);
            muestrear(srcImageData, sx, sy, minX, minY, maxX, maxY, salida.data, (y * projDestino.W + x) * 4);
        }
    }
    ctx.putImageData(salida, 0, 0);
    return canvas;
}
