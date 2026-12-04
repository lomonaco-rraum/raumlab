/* ==========================================================================
   estereo_GRAF — GEOMETRÍA DEL CUBO (cubo.js)
   Traduce entre tres sistemas de coordenadas:
     - dirección 3D (vector desde el centro del cubo, donde está quien mira),
     - cara + (u, v) en [-1, 1] dentro de esa cara,
     - píxel de la cruz 4:3 (la plantilla desplegada).

   La cruz es la misma que usa espacio_INM (ver SHEET_LAYOUT en
   espacio_inm/espacio-inm.js), así un mapa exportado acá se abre allá tal cual:

              [ py ]
       [ nx ][ pz ][ px ][ nz ]
              [ ny ]

   Vista desde adentro: pz = adelante, nx = izquierda, px = derecha,
   nz = atrás, py = arriba, ny = abajo. Cada cara se define por su normal N
   (hacia dónde mira), su eje horizontal A (u crece hacia la derecha de la
   cara en la cruz) y su eje vertical B (v crece hacia abajo en la cruz):
       dirección = N + u·A + v·B
   Los ejes están elegidos para que los bordes que se tocan en la cruz sean
   continuos también en el espacio.
   ========================================================================== */

export const CARAS = {
    pz: { N: [0, 0, -1], A: [1, 0, 0],  B: [0, -1, 0], col: 1, fila: 1, nombre: 'Adelante' },
    nx: { N: [-1, 0, 0], A: [0, 0, -1], B: [0, -1, 0], col: 0, fila: 1, nombre: 'Izquierda' },
    px: { N: [1, 0, 0],  A: [0, 0, 1],  B: [0, -1, 0], col: 2, fila: 1, nombre: 'Derecha' },
    nz: { N: [0, 0, 1],  A: [-1, 0, 0], B: [0, -1, 0], col: 3, fila: 1, nombre: 'Atrás' },
    py: { N: [0, 1, 0],  A: [1, 0, 0],  B: [0, 0, -1], col: 1, fila: 0, nombre: 'Arriba' },
    ny: { N: [0, -1, 0], A: [1, 0, 0],  B: [0, 0, 1],  col: 1, fila: 2, nombre: 'Abajo' }
};

export const IDS_CARAS = ['pz', 'nx', 'px', 'nz', 'py', 'ny'];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function normalizar(d) {
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
}

// Cara a la que apunta una dirección (la componente de mayor valor absoluto).
export function caraDeDireccion(d) {
    const ax = Math.abs(d[0]), ay = Math.abs(d[1]), az = Math.abs(d[2]);
    if (ax >= ay && ax >= az) return d[0] > 0 ? 'px' : 'nx';
    if (ay >= ax && ay >= az) return d[1] > 0 ? 'py' : 'ny';
    return d[2] > 0 ? 'nz' : 'pz';
}

// (u, v) de una dirección proyectada sobre una cara dada (puede caer fuera de
// [-1, 1] si la dirección no apunta a esa cara — útil para cortar en bordes).
export function uvEnCara(d, id) {
    const c = CARAS[id];
    const n = dot(d, c.N);
    return [dot(d, c.A) / n, dot(d, c.B) / n];
}

export function direccionDeCara(id, u, v) {
    const c = CARAS[id];
    return normalizar([
        c.N[0] + u * c.A[0] + v * c.B[0],
        c.N[1] + u * c.A[1] + v * c.B[1],
        c.N[2] + u * c.A[2] + v * c.B[2]
    ]);
}

// Píxel de la cruz (lado de cara = S) → dirección, o null si cae en una
// celda vacía de la cruz.
export function direccionDePixelCruz(x, y, S) {
    const col = Math.floor(x / S), fila = Math.floor(y / S);
    const id = IDS_CARAS.find(k => CARAS[k].col === col && CARAS[k].fila === fila);
    if (!id) return null;
    const u = ((x - col * S) / S) * 2 - 1;
    const v = ((y - fila * S) / S) * 2 - 1;
    return direccionDeCara(id, u, v);
}

// (u, v) de una cara → píxel dentro de la cruz.
export function pixelCruz(id, u, v, S) {
    const c = CARAS[id];
    return [c.col * S + (u + 1) / 2 * S, c.fila * S + (v + 1) / 2 * S];
}

// Interpolación esférica entre dos direcciones (camino más corto sobre la
// esfera). Una recta en el espacio vista desde el centro es un arco de este
// tipo, y sobre cada cara del cubo se ve como un segmento recto.
export function slerp(a, b, t) {
    const c = Math.min(1, Math.max(-1, dot(a, b)));
    const ang = Math.acos(c);
    if (ang < 1e-6) return a.slice();
    const s = Math.sin(ang);
    const wa = Math.sin((1 - t) * ang) / s, wb = Math.sin(t * ang) / s;
    return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
}

export function angulo(a, b) {
    return Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
}

// Parte el arco a→b en tramos que caen enteros dentro de una sola cara.
// Devuelve [{ id, a:[u,v], b:[u,v] }, ...] listo para dibujar segmentos rectos.
export function tramosPorCara(a, b) {
    const tramos = [];
    const ang = angulo(a, b);
    // Paso fino solo para detectar cambios de cara; dentro de una cara el
    // arco ya es recto, así que alcanza con unir extremos.
    const pasos = Math.max(1, Math.ceil(ang / 0.02));
    let prev = a, caraPrev = caraDeDireccion(a);
    let inicioTramo = a;

    for (let i = 1; i <= pasos; i++) {
        const p = i === pasos ? b : normalizar(slerp(a, b, i / pasos));
        const caraP = caraDeDireccion(p);
        if (caraP !== caraPrev) {
            // Bisección para ubicar el punto exacto del borde entre prev y p.
            let lo = prev, hi = p;
            for (let k = 0; k < 14; k++) {
                const m = normalizar(slerp(lo, hi, 0.5));
                if (caraDeDireccion(m) === caraPrev) lo = m; else hi = m;
            }
            const borde = normalizar(slerp(lo, hi, 0.5));
            tramos.push({ id: caraPrev, a: uvEnCara(inicioTramo, caraPrev), b: uvEnCara(borde, caraPrev) });
            inicioTramo = borde;
            caraPrev = caraP;
        }
        prev = p;
    }
    tramos.push({ id: caraPrev, a: uvEnCara(inicioTramo, caraPrev), b: uvEnCara(b, caraPrev) });
    return tramos;
}

// Dirección de un punto de un equirectangular (lon/lat) y al revés.
// lon = 0 es "adelante" (centro de la imagen), crece hacia la derecha.
export function direccionDeLonLat(lon, lat) {
    const cl = Math.cos(lat);
    return [Math.sin(lon) * cl, Math.sin(lat), -Math.cos(lon) * cl];
}

export function lonLatDeDireccion(d) {
    return [Math.atan2(d[0], -d[2]), Math.asin(Math.max(-1, Math.min(1, d[1])))];
}

// Grilla de perspectiva cúbica (6 puntos de fuga) como ARCOS en el espacio
// (pares de direcciones), independiente de la proyección: cada plantilla los
// dibuja a su manera (rectos en la cruz, curvos en el equirrectangular).
// En cada cara: paralelas a sus dos ejes (horizontales y verticales en la
// cruz) y rectas que fugan al centro de la cara (el punto de fuga).
export function arcosGrilla(n = 8) {
    // Los extremos quedan apenas adentro del borde: justo sobre la arista la
    // cara es ambigua y el arco dejaría un punto suelto en la cara vecina.
    const E = 0.9995;
    const finas = [], fuga = [], horizonte = [], puntosFuga = [];
    IDS_CARAS.forEach((id) => {
        const centro = direccionDeCara(id, 0, 0);
        puntosFuga.push(centro);
        for (let k = 1; k < n; k++) {
            const t = -1 + (2 * k) / n;
            finas.push([direccionDeCara(id, t, -E), direccionDeCara(id, t, E)]);
            finas.push([direccionDeCara(id, -E, t), direccionDeCara(id, E, t)]);
        }
        for (let k = 0; k <= n; k++) {
            const t = -1 + (2 * k) / n;
            [[t, -1], [t, 1], [-1, t], [1, t]].forEach(([u, v]) => fuga.push([centro, direccionDeCara(id, u * E, v * E)]));
        }
        if (CARAS[id].fila === 1) horizonte.push([direccionDeCara(id, -E, 0), direccionDeCara(id, E, 0)]);
    });
    return { finas, fuga, horizonte, puntosFuga };
}
