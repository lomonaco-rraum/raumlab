/* ==========================================================================
   estereo_GRAF — CAJA DE NAVEGACIÓN (cuboVista.js)

   Un cubo chico en la esquina del visor que gira con la cámara. Se toca:
     una cara    → vista paralela de frente a esa cara (frente, lateral, superior)
     un vértice  → axonometría isométrica
   Devuelve la dirección elegida (desde el centro hacia la cámara) con sus
   componentes en -1, 0 o 1; qué hacer con ella lo decide quien la usa.
   ========================================================================== */

import * as THREE from 'three';

// Rótulos de las caras, en el orden de BoxGeometry: +x, -x, +y, -y, +z, -z.
const ROTULOS = ['DERECHA', 'IZQUIERDA', 'SUPERIOR', 'INFERIOR', 'FRENTE', 'ATRÁS'];
// Plano de dibujo de cada cara (mismo orden).
const PLANO_DE_CARA = ['lateral', 'lateral', 'planta', 'planta', 'frente', 'frente'];
const BORDE = 0.17; // franja de los vértices (y aristas), en fracción del lado (1)

function texturaCara(rotulo, marcada) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = marcada ? '#dcdcdc' : '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    // Borde fino y gris: cada arista la dibujan las dos caras que la
    // comparten, así que suma; en negro pleno quedaba muy marcada.
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, 126.5, 126.5);
    ctx.fillStyle = '#141414';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let tam = 26;
    const fuente = (t) => `${marcada ? 600 : 400} ${t}px Geist, system-ui, sans-serif`;
    ctx.font = fuente(tam);
    while (ctx.measureText(rotulo).width > 112 && tam > 10) ctx.font = fuente(--tam);
    ctx.fillText(rotulo, 64, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
}

export function crearCuboVista(contenedor, { alElegir, titulo }) {
    const caja = document.createElement('div');
    caja.className = 'eg-cubo-vista';
    if (titulo) caja.title = titulo;
    contenedor.appendChild(caja);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    caja.appendChild(renderer.domElement);

    const escena = new THREE.Scene();
    const camara = new THREE.OrthographicCamera(-0.9, 0.9, 0.9, -0.9, 0.1, 10);

    const materiales = ROTULOS.map((r) => new THREE.MeshBasicMaterial({ map: texturaCara(r, false) }));
    const cubo = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), materiales);
    escena.add(cubo);

    // Señal de la zona bajo el puntero (cara o vértice).
    const senal = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.28, depthTest: false })
    );
    senal.visible = false;
    senal.renderOrder = 2;
    escena.add(senal);

    let planoMarcado = null;
    function marcarPlano(plano) {
        if (plano === planoMarcado) return;
        planoMarcado = plano;
        materiales.forEach((m, i) => {
            m.map.dispose();
            m.map = texturaCara(ROTULOS[i], PLANO_DE_CARA[i] === plano);
            m.needsUpdate = true;
        });
    }

    function ajustarTamano() {
        const lado = caja.clientWidth;
        if (lado) renderer.setSize(lado, lado, false);
    }
    new ResizeObserver(ajustarTamano).observe(caja);

    // La zona tocada: cada componente es -1, 0 o 1.
    const raycaster = new THREE.Raycaster();
    function zonaEn(e) {
        const r = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camara);
        const hit = raycaster.intersectObject(cubo, false)[0];
        if (!hit) return null;
        const p = hit.point;
        const comp = (v) => (Math.abs(v) > 0.5 - BORDE ? Math.sign(v) : 0);
        const z = new THREE.Vector3(comp(p.x), comp(p.y), comp(p.z));
        // Solo caras y vértices: la franja de una arista cuenta como la cara
        // tocada.
        if (Math.abs(z.x) + Math.abs(z.y) + Math.abs(z.z) === 2) return hit.face.normal.clone().round();
        return z;
    }

    function mostrarSenal(z) {
        senal.visible = !!z;
        if (!z) return;
        const centro = (c) => (c ? c * (0.5 - BORDE / 2) : 0);
        const largo = (c) => (c ? BORDE : 1 - 2 * BORDE);
        senal.position.set(centro(z.x), centro(z.y), centro(z.z)).addScaledVector(z, 0.01);
        senal.scale.set(largo(z.x), largo(z.y), largo(z.z));
    }

    const lienzo = renderer.domElement;
    lienzo.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') mostrarSenal(zonaEn(e));
    });
    lienzo.addEventListener('pointerleave', () => mostrarSenal(null));
    lienzo.addEventListener('click', (e) => {
        const z = zonaEn(e);
        if (z) alElegir(z);
    });

    // Gira con la cámara principal: se ve el cubo como se ve la escena.
    function render(camaraPrincipal) {
        camara.quaternion.copy(camaraPrincipal.quaternion);
        camara.position.set(0, 0, 3).applyQuaternion(camara.quaternion);
        camara.updateMatrixWorld();
        renderer.render(escena, camara);
    }

    return { render, marcarPlano, caja };
}

// Plano de dibujo que corresponde a una zona de cara (o null si no es cara).
export function planoDeZona(z) {
    const n = Math.abs(z.x) + Math.abs(z.y) + Math.abs(z.z);
    if (n !== 1) return null;
    if (z.x) return 'lateral';
    if (z.y) return 'planta';
    return 'frente';
}
