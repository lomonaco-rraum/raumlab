/* ==========================================================================
   estereo_GRAF — LO DE ESPACIAL VISTO DESDE UN PUNTO (proyeccion3d.js)
   Las pestañas planas muestran lo dibujado en Espacial (trazos, imágenes y
   textos en metros) tal como se ve parado en un punto de la escena, a la
   altura de los ojos: se renderizan las seis caras del cubo desde ahí
   (90° × 90° cada una, mismas mallas y luces que Espacial) y se arma la
   imagen en la plantilla que haga falta. Solo se ve: se edita en Espacial.

   El punto se guarda en el .egr, en espacial.punto = { x, z } (metros, en
   planta; 0,0 = el centro de la escena, donde se para "Altura de los
   ojos" en Espacial).
   ========================================================================== */

import * as THREE from 'three';
import { CARAS, IDS_CARAS } from './cubo.js';
import { liberarMalla, mallaDe, prepararElementos } from './mallas3d.js';
import { crearProyeccionCubo, reproyectar } from './proyecciones.js';
import { esEspacial } from './trazos2d.js';

export const ALTURA_OJOS = 1.6; // la misma de Espacial

export const puntoValido = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : { x: 0, z: 0 });

// Lo espacial de las capas visibles.
const itemsDe = (capas) => capas.filter((c) => c.visible).flatMap((c) => c.trazos.filter(esEspacial));

export const hayEspacial = (capas) => capas.some((c) => c.trazos.some(esEspacial));

// Imágenes y tipografías listas antes de proyectar.
export const prepararProyeccion = (capas) => prepararElementos(capas.flatMap((c) => c.trazos.filter(esEspacial)));

/* --------------------------------------------------------------- motor */

let motor = null;
function obtenerMotor() {
    if (motor) return motor;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const escena = new THREE.Scene();
    // Mismas luces que Espacial: los trazos se ven con el mismo volumen.
    escena.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.1));
    const luz = new THREE.DirectionalLight(0xffffff, 1.4);
    luz.position.set(3, 6, 4);
    escena.add(luz);
    const grupo = new THREE.Group();
    escena.add(grupo);
    const camara = new THREE.PerspectiveCamera(90, 1, 0.005, 2000);
    motor = { renderer, escena, grupo, camara };
    return motor;
}

function armar(items) {
    const { grupo } = obtenerMotor();
    items.forEach((t) => grupo.add(mallaDe(t)));
}

function desarmar() {
    const { grupo } = obtenerMotor();
    [...grupo.children].forEach(liberarMalla);
}

/* ---------------------------------------------------------- proyectar */

// Lo de Espacial visto desde el punto, en la plantilla Pr (cualquier
// tamaño), con fondo transparente para ponerlo sobre las capas. null si no
// hay nada que mostrar.
export function proyectar(capas, punto, Pr) {
    const items = itemsDe(capas);
    if (!items.length) return null;
    const { renderer, escena, camara } = obtenerMotor();
    const L = Pr.S;
    const p = puntoValido(punto);
    armar(items);
    try {
        renderer.setClearColor(0x000000, 0);
        renderer.setSize(L, L, false);
        camara.position.set(p.x, ALTURA_OJOS, p.z);

        // Cruz del mapa de cubos: cada cara es lo que se ve mirando hacia N,
        // con A a la derecha y B hacia abajo (como en cubo.js).
        const cruz = document.createElement('canvas');
        cruz.width = 4 * L;
        cruz.height = 3 * L;
        const ctx = cruz.getContext('2d');
        IDS_CARAS.forEach((id) => {
            const c = CARAS[id];
            camara.up.set(-c.B[0], -c.B[1], -c.B[2]);
            camara.lookAt(p.x + c.N[0], ALTURA_OJOS + c.N[1], p.z + c.N[2]);
            renderer.render(escena, camara);
            ctx.drawImage(renderer.domElement, c.col * L, c.fila * L);
        });
        if (Pr.id === 'cubo') return cruz;
        return reproyectar(ctx.getImageData(0, 0, cruz.width, cruz.height), crearProyeccionCubo(L), Pr);
    } finally {
        desarmar();
    }
}

/* ---------------------------------------------- planta para elegir el punto */

// Vista desde arriba de lo de Espacial, con grilla de 1 m, para tocar dónde
// pararse. Devuelve el canvas y cómo pasar de píxel a metros (y al revés).
// Arriba en la imagen = adelante (−z), como en las plantillas.
export function planta(capas, punto, lado) {
    const { renderer, escena } = obtenerMotor();
    const items = capas.flatMap((c) => c.trazos.filter(esEspacial));
    const p = puntoValido(punto);
    armar(items);
    // Encuadre: todo lo dibujado, el centro de la escena y el punto actual.
    const caja = new THREE.Box3().setFromObject(obtenerMotor().grupo);
    caja.expandByPoint(new THREE.Vector3(0, 0, 0));
    caja.expandByPoint(new THREE.Vector3(p.x, 0, p.z));
    const cx = (caja.min.x + caja.max.x) / 2, cz = (caja.min.z + caja.max.z) / 2;
    const medio = Math.max(2, (caja.max.x - caja.min.x) / 2 + 1, (caja.max.z - caja.min.z) / 2 + 1);

    const cam = new THREE.OrthographicCamera(-medio, medio, medio, -medio, 0.1, 1000);
    cam.position.set(cx, Math.max(50, caja.max.y + 10), cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(cx, 0, cz);

    const n = Math.ceil(medio) * 2 + 2;
    const grilla = new THREE.GridHelper(n, n, 0x8c8c8c, 0xcfcfcf);
    grilla.position.set(Math.round(cx), 0, Math.round(cz));
    escena.add(grilla);
    try {
        renderer.setClearColor(0xfafafa, 1);
        renderer.setSize(lado, lado, false);
        renderer.render(escena, cam);
        const c = document.createElement('canvas');
        c.width = lado;
        c.height = lado;
        c.getContext('2d').drawImage(renderer.domElement, 0, 0);
        const k = lado / (2 * medio); // px por metro
        return {
            canvas: c,
            aMetros: (px, py) => ({ x: cx + (px - lado / 2) / k, z: cz + (py - lado / 2) / k }),
            aPixel: (q) => [lado / 2 + (q.x - cx) * k, lado / 2 + (q.z - cz) * k]
        };
    } finally {
        escena.remove(grilla);
        grilla.geometry.dispose();
        grilla.material.dispose();
        desarmar();
    }
}
