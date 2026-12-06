/* ==========================================================================
   estereo_GRAF — TUBO DE UN TRAZO ESPACIAL (tubo.js)
   Convierte una polilínea 3D (con un radio por punto, según la presión) en
   una malla de tubo cerrada: anillos de SEGMENTOS lados unidos entre sí, más
   una tapa en cada punta. Mismo tipo de malla que los GLB "Trazo en el aire"
   y "Dibujo en un prisma de aire" (POSITION + NORMAL, triángulos), para que
   lo exportado entre en in_SITE de la misma manera.
   ========================================================================== */

import * as THREE from 'three';

const SEGMENTOS = 10;

// puntos: [[x, y, z], ...] en metros; radios: un radio (m) por punto.
export function geometriaTubo(puntos, radios) {
    const n = puntos.length;
    if (n === 0) return new THREE.BufferGeometry();
    if (n === 1) {
        const g = new THREE.SphereGeometry(radios[0], SEGMENTOS, Math.max(4, SEGMENTOS / 2));
        g.translate(puntos[0][0], puntos[0][1], puntos[0][2]);
        return g;
    }

    const P = puntos.map((p) => new THREE.Vector3(p[0], p[1], p[2]));

    // Tangente en cada punto (diferencia centrada).
    const T = P.map((p, i) => {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
        const t = new THREE.Vector3().subVectors(b, a);
        return t.lengthSq() > 1e-12 ? t.normalize() : new THREE.Vector3(0, 0, 1);
    });

    // Marco que viaja con el trazo sin girar sobre sí mismo (transporte
    // paralelo por proyección): así el tubo no se "retuerce".
    const N = [];
    const auxiliar = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    N[0] = new THREE.Vector3().crossVectors(T[0], auxiliar).normalize();
    for (let i = 1; i < n; i++) {
        const v = N[i - 1].clone().addScaledVector(T[i], -N[i - 1].dot(T[i]));
        N[i] = v.lengthSq() > 1e-12 ? v.normalize() : N[i - 1].clone();
    }
    const B = T.map((t, i) => new THREE.Vector3().crossVectors(t, N[i]));

    const posiciones = [], normales = [], indices = [];
    const dir = new THREE.Vector3();

    // Anillos.
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < SEGMENTOS; k++) {
            const ang = (k / SEGMENTOS) * Math.PI * 2;
            dir.copy(N[i]).multiplyScalar(Math.cos(ang)).addScaledVector(B[i], Math.sin(ang));
            posiciones.push(P[i].x + dir.x * radios[i], P[i].y + dir.y * radios[i], P[i].z + dir.z * radios[i]);
            normales.push(dir.x, dir.y, dir.z);
        }
    }
    for (let i = 0; i < n - 1; i++) {
        for (let k = 0; k < SEGMENTOS; k++) {
            const a = i * SEGMENTOS + k;
            const b = i * SEGMENTOS + ((k + 1) % SEGMENTOS);
            const c = a + SEGMENTOS, d = b + SEGMENTOS;
            // Orden antihorario visto desde afuera: la cara mira hacia afuera.
            indices.push(a, b, c, b, d, c);
        }
    }

    // Tapas: un abanico por punta, con su propia normal (hacia afuera).
    const tapa = (i, signo) => {
        const base = posiciones.length / 3;
        const nx = T[i].x * signo, ny = T[i].y * signo, nz = T[i].z * signo;
        posiciones.push(P[i].x, P[i].y, P[i].z);
        normales.push(nx, ny, nz);
        for (let k = 0; k < SEGMENTOS; k++) {
            const j = (i * SEGMENTOS + k) * 3;
            posiciones.push(posiciones[j], posiciones[j + 1], posiciones[j + 2]);
            normales.push(nx, ny, nz);
        }
        for (let k = 0; k < SEGMENTOS; k++) {
            const a = base + 1 + k, b = base + 1 + ((k + 1) % SEGMENTOS);
            if (signo > 0) indices.push(base, a, b); else indices.push(base, b, a);
        }
    };
    tapa(0, -1);
    tapa(n - 1, 1);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posiciones, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normales, 3));
    g.setIndex(indices);
    g.computeBoundingSphere();
    return g;
}

// CINTA: trazo chato, como una pincelada en el aire. Se apoya sobre la
// superficie de dibujo: su ancho corre sobre la superficie (perpendicular
// al trazo y a la normal de la superficie en ese punto).
// puntos: [[x, y, z], ...]; anchos: ancho total (m) por punto;
// normales: [[nx, ny, nz], ...] de la superficie, una por punto.
export function geometriaCinta(puntos, anchos, normales) {
    const n = puntos.length;
    if (n === 0) return new THREE.BufferGeometry();
    const P = puntos.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const Nm = P.map((_, i) => {
        const m = normales && normales[i];
        return m ? new THREE.Vector3(m[0], m[1], m[2]).normalize() : new THREE.Vector3(0, 0, 1);
    });

    const posiciones = [], indices = [];
    let ladoPrevio = null;
    for (let i = 0; i < n; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
        const t = new THREE.Vector3().subVectors(b, a);
        let lado = new THREE.Vector3().crossVectors(t, Nm[i]);
        if (lado.lengthSq() < 1e-14) {
            // Un solo punto (o sin avance): cinta corta en una dirección fija.
            lado = ladoPrevio ? ladoPrevio.clone() : new THREE.Vector3().crossVectors(Nm[i], new THREE.Vector3(0, 1, 0));
            if (lado.lengthSq() < 1e-12) lado.set(1, 0, 0);
        }
        lado.normalize();
        // Sin vueltas bruscas: el lado no se da vuelta entre un punto y otro.
        if (ladoPrevio && lado.dot(ladoPrevio) < 0) lado.negate();
        ladoPrevio = lado;
        const w = anchos[i] / 2;
        posiciones.push(P[i].x + lado.x * w, P[i].y + lado.y * w, P[i].z + lado.z * w);
        posiciones.push(P[i].x - lado.x * w, P[i].y - lado.y * w, P[i].z - lado.z * w);
    }
    if (n === 1) {
        // Un toque: un cuadradito del ancho del pincel.
        const t = new THREE.Vector3().crossVectors(ladoPrevio, Nm[0]).normalize().multiplyScalar(anchos[0] / 2);
        const [x1, y1, z1, x2, y2, z2] = posiciones;
        posiciones.length = 0;
        posiciones.push(x1 - t.x, y1 - t.y, z1 - t.z, x2 - t.x, y2 - t.y, z2 - t.z);
        posiciones.push(x1 + t.x, y1 + t.y, z1 + t.z, x2 + t.x, y2 + t.y, z2 + t.z);
    }
    const filas = posiciones.length / 6;
    for (let i = 0; i < filas - 1; i++) {
        const a = 2 * i;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posiciones, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
}
