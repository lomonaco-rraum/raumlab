/* ==========================================================================
   estereo_GRAF — MALLAS 3D (mallas3d.js)
   Cómo se arma en Three.js cada cosa dibujada en Espacial (trazos, imágenes
   y textos). Lo usan Espacial (para dibujar y editar) y las pestañas planas
   (para proyectar lo de Espacial desde un punto de vista): así se ve igual
   en las tres.
   ========================================================================== */

import * as THREE from 'three';
import { geometriaCinta, geometriaTubo } from './tubo.js';
import { cargarFuente, cargarImagen, factorPresion, textoComoLienzo } from './trazos2d.js';

const GRADO = Math.PI / 180;

/* ------------------------------------------------------------ materiales */

const materiales = new Map();
export function material(color) {
    if (!materiales.has(color)) {
        materiales.set(color, new THREE.MeshStandardMaterial({
            color, roughness: 0.75, metalness: 0, side: THREE.DoubleSide
        }));
    }
    return materiales.get(color);
}

// Factor 0..1 por punto para afinar las puntas: sube desde cada extremo a
// lo largo de T metros. minimo = cuánto queda en la punta misma.
function afinado(puntos, T, minimo) {
    const s = [0];
    for (let i = 1; i < puntos.length; i++) {
        const a = puntos[i - 1], b = puntos[i];
        s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    const L = s[s.length - 1];
    if (L === 0) return s.map(() => 1); // un toque: sin afinar
    const largo = Math.max(1e-6, Math.min(T, L / 3));
    return s.map((x) => minimo + (1 - minimo) * Math.sqrt(Math.min(1, x / largo, (L - x) / largo)));
}

// Geometría según el tipo de trazo (los trazos sin pincel son tubos).
//   tubo   (Cilíndrico) diámetro = grosor, según la presión; puntas romas
//   tinta  (Trazo) igual, pero se afina en las puntas
//   cinta  trazo chato de ancho = 2 × grosor, apoyado sobre la superficie
export function geometriaDe(trazo) {
    const pres = trazo.puntos.map((p) => factorPresion(p[3]));
    if (trazo.pincel === 'cinta') {
        const base = (trazo.grosor / 1000) * 2;
        const af = afinado(trazo.puntos, base * 3, 0.35);
        return geometriaCinta(trazo.puntos, pres.map((f, i) => base * f * af[i]), trazo.normales);
    }
    const base = trazo.grosor / 2000;
    let radios = pres.map((f) => base * f);
    if (trazo.pincel === 'tinta') {
        const af = afinado(trazo.puntos, Math.max(0.03, base * 24), 0.12);
        radios = radios.map((r, i) => r * af[i]);
    }
    return geometriaTubo(trazo.puntos, radios);
}

// La malla de un trazo, una imagen o un texto (los elementos necesitan
// prepararElementos antes).
export function mallaDe(trazo) {
    const m = trazo.elemento ? mallaElemento(trazo) : new THREE.Mesh(geometriaDe(trazo), material(trazo.color));
    m.userData.trazo = trazo;
    return m;
}

// Libera lo propio de una malla (los materiales de trazo y las texturas de
// imagen son compartidos y quedan).
export function liberarMalla(m) {
    m.parent?.remove(m);
    if (m.userData.trazo?.elemento) {
        // La textura de una imagen es compartida (por dataURL); la de un
        // texto, propia.
        if (m.material.map && m.userData.texturaPropia) m.material.map.dispose();
        m.material.dispose();
    }
    if (m.geometry !== LAMINA) m.geometry.dispose();
}

/* ------------------------------------------- imágenes y textos en 3D */

// Una imagen o un texto es una lámina apoyada sobre la superficie de dibujo
// (se curva con ella), de cara a quien la puso (en metros). Vive en la capa,
// junto a los trazos, y sale en el GLB.
//   { tipo: 'espacial', elemento: 'imagen' | 'texto', posicion: [x,y,z],
//     normal: [x,y,z], giro: grados, opacidad: 0..1,
//     envoltura: null (plano) | { tipo: 'cilindro' | 'esfera' | 'traza', … }
//       (la superficie donde se apoyó, tal como era en ese momento),
//     imagen → dataURL, aspecto (alto/ancho), tamano: ancho en m
//     texto  → texto, fuente, peso, cursiva, color, tamano: alto de letra en m }
export const LAMINA = new THREE.BufferGeometry(); // provisoria, hasta armar la propia
const texturasImagen = new Map(); // dataURL → THREE.Texture

// Antes de crear mallas de elementos: decodificar imágenes y cargar
// tipografías (asincrónico; crear la malla después es inmediato).
export async function prepararElementos(items) {
    await Promise.all(items.filter((t) => t.elemento).map(async (t) => {
        if (t.elemento === 'texto') return cargarFuente(t);
        if (texturasImagen.has(t.dataURL)) return null;
        try {
            const tex = new THREE.Texture(await cargarImagen(t.dataURL));
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            texturasImagen.set(t.dataURL, tex);
        } catch (err) {
            console.error(err);
        }
        return null;
    }));
}

export function mallaElemento(item) {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.02, side: THREE.DoubleSide });
    const m = new THREE.Mesh(LAMINA, mat);
    m.userData.trazo = item;
    actualizarMallaElemento(m, item);
    return m;
}

// Textura, tamaño, posición y orientación de la lámina según el item.
export function actualizarMallaElemento(m, item) {
    let ancho, alto;
    if (item.elemento === 'texto') {
        const { lienzo, aspecto, altoEnLetras } = textoComoLienzo(item);
        if (m.userData.lienzo !== lienzo) {
            if (m.material.map && m.userData.texturaPropia) m.material.map.dispose();
            const tex = new THREE.CanvasTexture(lienzo);
            tex.colorSpace = THREE.SRGBColorSpace;
            m.material.map = tex;
            m.material.needsUpdate = true;
            m.userData.lienzo = lienzo;
            m.userData.texturaPropia = true;
        }
        alto = item.tamano * altoEnLetras;
        ancho = alto / aspecto;
    } else {
        const tex = texturasImagen.get(item.dataURL) || null;
        if (m.material.map !== tex) {
            m.material.map = tex;
            m.material.needsUpdate = true;
        }
        ancho = item.tamano;
        alto = item.tamano * item.aspecto;
    }
    m.material.opacity = item.opacidad ?? 1;

    if (m.geometry !== LAMINA) m.geometry.dispose();
    m.geometry = geometriaLamina(item, ancho, alto);
}

// Ejes de la lámina en su punto de apoyo: z = normal (hacia quien mira),
// y = "arriba" (la vertical del mundo apoyada en la lámina; si la lámina
// está acostada, hacia el fondo), x = derecha; con el giro aplicado.
function ejesLamina(item) {
    const z = new THREE.Vector3(...item.normal).normalize();
    const ref = Math.abs(z.y) > 0.98 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const y0 = ref.sub(z.clone().multiplyScalar(ref.dot(z))).normalize();
    const x0 = new THREE.Vector3().crossVectors(y0, z);
    const g = (item.giro || 0) * GRADO, c = Math.cos(g), s = Math.sin(g);
    const x = x0.clone().multiplyScalar(c).addScaledVector(y0, s);
    const y = x0.clone().multiplyScalar(-s).addScaledVector(y0, c);
    return { x, y, z };
}

const SEPARACION = 0.003; // 3 mm hacia quien mira: que no se mezcle con la guía

// Cómo se apoya un punto de la lámina sobre la superficie donde se puso
// (item.envoltura, guardada al ponerla o moverla). o = desplazamiento desde
// el punto de apoyo, en el plano tangente; devuelve el punto ya apoyado.
//   plano     tal cual (sin envoltura)
//   cilindro  se enrolla sin estirarse (como papel en una columna)
//   esfera    se apoya siguiendo la curvatura (distancias medidas sobre
//             la esfera desde el punto de apoyo: se deforma hacia los bordes)
//   traza     sigue la curva a lo largo y sube derecho, sin estirarse
function crearEnvolvedor(item) {
    const env = item.envoltura;
    const P = new THREE.Vector3(...item.posicion);
    const z = new THREE.Vector3(...item.normal).normalize();
    if (!env) {
        const base = P.clone().addScaledVector(z, SEPARACION);
        return (o) => base.clone().add(o);
    }
    if (env.tipo === 'cilindro') {
        const Y = new THREE.Vector3(0, 1, 0);
        const radial = new THREE.Vector3(P.x - env.x, 0, P.z - env.z).normalize();
        const T = new THREE.Vector3().crossVectors(Y, radial);
        const R = env.radio + Math.sign(z.dot(radial) || 1) * SEPARACION;
        return (o) => {
            const phi = o.dot(T) / R;
            const r = radial.clone().multiplyScalar(Math.cos(phi)).addScaledVector(T, Math.sin(phi));
            return new THREE.Vector3(env.x, P.y + o.y, env.z).addScaledVector(r, R);
        };
    }
    if (env.tipo === 'esfera') {
        const C = new THREE.Vector3(env.x, env.y, env.z);
        const n0 = P.clone().sub(C).normalize();
        const R = env.radio + Math.sign(z.dot(n0) || 1) * SEPARACION;
        return (o) => {
            const d = o.length();
            if (d < 1e-9) return C.clone().addScaledVector(n0, R);
            const a = d / env.radio;
            const dir = n0.clone().multiplyScalar(Math.cos(a)).addScaledVector(o, Math.sin(a) / d);
            return C.clone().addScaledVector(dir, R);
        };
    }
    // Traza: curva (en el plano base) extruida a lo largo de E.
    const E = new THREE.Vector3(...env.normal).normalize();
    const pts = env.puntos.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const largos = [0];
    for (let i = 1; i < pts.length; i++) largos.push(largos[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const tangente = (i) => pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(0, Math.min(i, pts.length - 2))]).normalize();
    // Punto y tangente de la curva a la distancia u (más allá de las puntas,
    // sigue derecho).
    const enCurva = (u) => {
        let i = 0;
        while (i < pts.length - 2 && largos[i + 1] < u) i++;
        const t = tangente(i);
        const seg = largos[i + 1] - largos[i] || 1e-9;
        const k = (u - largos[i]) / seg;
        const p = (u < 0 || u > largos[largos.length - 1])
            ? (u < 0 ? pts[0].clone().addScaledVector(t, u) : pts[pts.length - 1].clone().addScaledVector(t, u - largos[largos.length - 1]))
            : pts[i].clone().lerp(pts[i + 1], Math.max(0, Math.min(1, k)));
        return { p, t };
    };
    const h0 = P.clone().sub(pts[0]).dot(E);
    const Pb = P.clone().addScaledVector(E, -h0);
    // Distancia sobre la curva del punto de apoyo: el más cercano.
    let u0 = 0, mejor = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
        const ab = pts[i + 1].clone().sub(pts[i]);
        const k = Math.max(0, Math.min(1, Pb.clone().sub(pts[i]).dot(ab) / (ab.lengthSq() || 1e-9)));
        const dist = pts[i].clone().addScaledVector(ab, k).distanceTo(Pb);
        if (dist < mejor) { mejor = dist; u0 = largos[i] + k * ab.length(); }
    }
    const T0 = enCurva(u0).t;
    const N0 = new THREE.Vector3().crossVectors(T0, E).normalize();
    const lado = Math.sign(z.dot(N0) || 1);
    return (o) => {
        const { p, t } = enCurva(u0 + o.dot(T0));
        const n = new THREE.Vector3().crossVectors(t, E).normalize().multiplyScalar(lado * SEPARACION);
        return p.addScaledVector(E, h0 + o.dot(E)).add(n);
    };
}

// Malla de la lámina: una grilla (un vértice cada ~5 cm) apoyada punto por
// punto sobre la superficie. Coordenadas ya en el mundo.
function geometriaLamina(item, ancho, alto) {
    const { x, y } = ejesLamina(item);
    const nx = Math.max(1, Math.min(120, Math.ceil(ancho / 0.05)));
    const ny = Math.max(1, Math.min(120, Math.ceil(alto / 0.05)));
    const envolver = crearEnvolvedor(item);
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= ny; j++) {
        const v = j / ny;
        for (let i = 0; i <= nx; i++) {
            const u = i / nx;
            const o = x.clone().multiplyScalar((u - 0.5) * ancho).addScaledVector(y, (v - 0.5) * alto);
            const p = envolver(o);
            pos.push(p.x, p.y, p.z);
            uv.push(u, v);
        }
    }
    for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
            const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
            idx.push(a, b, d, a, d, c);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    g.userData.grilla = { nx, ny };
    return g;
}
