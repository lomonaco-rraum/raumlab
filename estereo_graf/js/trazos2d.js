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
import { angulo, normalizar, slerp } from './cubo.js';

export const esEspacial = (trazo) => trazo.tipo === 'espacial';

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

    return { dibujarSegmento, prepararContexto, dibujarTrazo, enVivo };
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
