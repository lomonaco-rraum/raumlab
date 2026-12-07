/* ==========================================================================
   estereo_GRAF — DIBUJO ESPACIAL (espacial.js)

   Se dibuja sobre un PLANO GUÍA (Frente / Lateral / Planta) que se desplaza
   y gira: el puntero se proyecta sobre ese plano y ahí cae el trazo. Girando
   la vista y cambiando de plano se construye en 3D. Cada trazo es un TUBO
   en metros (tubo.js), como los GLB "Trazo en el aire".

   Proyecto: el mismo .egr que Mapa de cubos y Equirrectangular. Las capas
   son compartidas; cada capa puede tener trazos de entorno (direcciones,
   dibujados en las otras pestañas) y trazos espaciales (tipo: 'espacial',
   puntos = [x, y, z, presión] en metros). Acá se editan solo los
   espaciales; los de entorno se muestran como fondo 360° (junto con la
   imagen de fondo del proyecto) y se conservan al guardar.
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { geometriaCinta, geometriaTubo } from './tubo.js';
import { crearCuboVista, planoDeZona } from './cuboVista.js';
import { pdfConImagen } from './pdf.js';
import { crearProyeccionEqui } from './proyecciones.js';
import { cargarFuente, cargarImagen, crearDibujante, dibujarFondo, esEspacial, factorPresion, fotoDe, prepararImagenes, restaurarFoto, textoComoLienzo, tipoDeFondo } from './trazos2d.js';

const $ = (id) => document.getElementById(id);
const ES_MOVIL = window.matchMedia('(max-width: 768px)').matches
    || /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
const TACTIL = ES_MOVIL || matchMedia('(pointer: coarse)').matches;
const GRADO = Math.PI / 180;
const TINTA = '#141414';

/* ---------------------------------------------------------------- estado */

// Superficies curvas, en metros. El cilindro tiene el eje vertical y se
// apoya en el piso. La traza es una curva a mano alzada dibujada sobre un
// plano fundamental y extruida perpendicular a él (normal); sobre Planta se
// levanta desde el plano (haciaArriba), sobre Frente/Lateral se extiende
// mitad hacia cada lado.
function superficiesPorDefecto() {
    return {
        cilindro: { radio: 2, altura: 3, x: 0, z: 0 },
        esfera: { radio: 2, x: 0, y: 1.5, z: 0 },
        traza: { puntos: null, normal: null, altura: 3, haciaArriba: true }
    };
}

const estado = {
    herramienta: 'lapiz',
    pincel: 'tubo',      // tubo | cinta | tinta
    color: TINTA,
    grosor: 12,          // diámetro del tubo en mm
    plano: 'frente',     // frente | lateral | planta
    desplazamiento: 0,   // m, a lo largo de la normal del plano
    giro: 0,             // grados, alrededor del eje vertical
    superficie: 'plano', // plano | cilindro | esfera | traza
    ...superficiesPorDefecto(),
    armandoTraza: false, // true mientras se dibuja la curva de la traza
    piso: true,
    entorno: true,
    capas: [],
    capaActivaId: null,
    fondo: null          // { dataURL, tipo } — compartido con las otras pestañas
};

let historial = [];
let rehacerPila = [];
let contadorCapas = 0;
const mallas = new WeakMap(); // trazo → THREE.Mesh

/* ----------------------------------------------------------------- escena */

const superficie = $('lienzo-superficie');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
superficie.appendChild(renderer.domElement);

const escena = new THREE.Scene();
const FONDO_NEUTRO = new THREE.Color(0xFAFAFA);
escena.background = FONDO_NEUTRO;

// Dos cámaras: en perspectiva (la de siempre) y paralela (vistas planas y
// axonometrías, desde la caja de navegación). `camara` es la que se usa.
const camPersp = new THREE.PerspectiveCamera(50, 1, 0.01, 2000);
camPersp.position.set(0, 1.6, 4.5);
const camParalela = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
let camara = camPersp;

const controles = new OrbitControls(camara, renderer.domElement);
controles.target.set(0, 1.2, 0);
controles.enableDamping = true;
controles.dampingFactor = 0.08;
// Navegación: rueda = acercar; clic derecho o de la rueda = desplazar;
// girar = clic izquierdo (o un dedo) con la herramienta Mover vista. Con las
// demás herramientas, el izquierdo y un dedo dibujan. Dos dedos: girar y
// acercar. A la altura de los ojos no se desplaza: el derecho mira alrededor.
function configurarControles() {
    const navegando = estado.herramienta === 'vista';
    const enOjos = !!vistaGeneral;
    controles.mouseButtons = {
        LEFT: navegando ? THREE.MOUSE.ROTATE : -1,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: enOjos ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
    };
    controles.touches = { ONE: navegando ? THREE.TOUCH.ROTATE : -1, TWO: THREE.TOUCH.DOLLY_ROTATE };
    superficie.classList.toggle('eg-navegando', navegando);
    actualizarAyudaVista();
}
controles.update();

/* ------------------------------------------------ caja de navegación */

// Tocar la caja pone la vista en paralela: una cara da la vista plana de
// frente a esa cara (y pone el plano de dibujo en esa orientación); un
// vértice, una axonometría isométrica. Al girar a mano, la vista vuelve
// sola a perspectiva.
const DISTANCIA_PARALELA = 200; // lejos: nada de la escena queda detrás
const DURACION_TRANSICION = 350; // ms
let transicion = null;       // giro animado hacia la vista elegida
let dirParalela = null;      // dirección (centro → cámara) de la vista paralela

const cuboVista = crearCuboVista($('lienzo-superficie'), {
    titulo: 'Caja de navegación. Una cara: vista plana de frente y plano de dibujo en esa orientación. Un vértice: axonometría isométrica. Al girar la vista, vuelve a perspectiva.',
    alElegir: elegirVistaDeCaja
});

function elegirVistaDeCaja(zona) {
    const plano = planoDeZona(zona);
    const dir = zona.clone();
    if (plano) {
        // Vistas planas: de frente al plano de dibujo, con su giro. La de
        // planta (o desde abajo) apenas inclinada: así "arriba" en pantalla
        // queda hacia el fondo.
        if (plano === 'planta') dir.z = 1e-4;
        dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), estado.giro * GRADO);
        if (estado.plano !== plano) {
            estado.plano = plano;
            sincronizarSuperficie();
        }
    }
    irAVista(dir.normalize());
}

// Alto (m) que se ve a la distancia del centro de giro, con la cámara actual.
function altoVisible() {
    if (camara === camParalela) return (camParalela.top - camParalela.bottom) / camParalela.zoom;
    return 2 * camPersp.position.distanceTo(controles.target) * Math.tan((camPersp.fov * GRADO) / 2);
}

function encuadrarParalela(alto) {
    const w = superficie.clientWidth || 1, h = superficie.clientHeight || 1;
    camParalela.top = alto / 2;
    camParalela.bottom = -alto / 2;
    camParalela.left = (-alto / 2) * (w / h);
    camParalela.right = (alto / 2) * (w / h);
    camParalela.zoom = 1;
    camParalela.updateProjectionMatrix();
}

function usarCamara(c) {
    camara = c;
    controles.object = c;
    aplicarVisibilidadEscena();
    actualizarAyudaVista();
}

function aParalela(dir) {
    const alto = altoVisible();
    camParalela.position.copy(controles.target).addScaledVector(dir, DISTANCIA_PARALELA);
    camParalela.quaternion.copy(camara.quaternion);
    encuadrarParalela(alto);
    usarCamara(camParalela);
    // Sin inercia pendiente de un giro anterior: sin amortiguación, update()
    // la consume de una vez; después se vuelve a poner la dirección exacta.
    controles.enableDamping = false;
    controles.update();
    camParalela.position.copy(controles.target).addScaledVector(dir, DISTANCIA_PARALELA);
    controles.update();
    controles.enableDamping = true;
    dirParalela = camara.position.clone().sub(controles.target).normalize();
    giroAcumulado = 0;
}

// Mismo encuadre, ahora en perspectiva.
function aPerspectiva() {
    const alto = altoVisible();
    const dir = camara.position.clone().sub(controles.target).normalize();
    camPersp.position.copy(controles.target).addScaledVector(dir, alto / 2 / Math.tan((camPersp.fov * GRADO) / 2));
    camPersp.quaternion.copy(camara.quaternion);
    dirParalela = null;
    usarCamara(camPersp);
    controles.update();
}

function irAVista(dirFinal) {
    if (vistaGeneral) alternarOjos();
    dirParalela = null;
    const desde = camara.position.clone().sub(controles.target);
    const distancia = desde.length();
    desde.normalize();
    transicion = {
        t0: performance.now(),
        desde,
        giro: new THREE.Quaternion().setFromUnitVectors(desde, dirFinal),
        distancia,
        dirFinal
    };
}

// Un paso del giro animado (en animar). Al terminar, queda en paralela.
function avanzarTransicion() {
    const k = Math.min(1, Math.max(0, (performance.now() - transicion.t0) / DURACION_TRANSICION));
    const e = k * k * (3 - 2 * k);
    const q = new THREE.Quaternion().slerp(transicion.giro, e);
    const dir = k < 1 ? transicion.desde.clone().applyQuaternion(q) : transicion.dirFinal;
    camara.position.copy(controles.target).addScaledVector(dir, transicion.distancia);
    camara.lookAt(controles.target);
    if (k < 1) return;
    const { dirFinal } = transicion;
    transicion = null;
    aParalela(dirFinal);
}

// En paralela, girar a mano vuelve a perspectiva (acercar y desplazar, no).
// Un giro chico (los dedos que se corren al pellizcar) no cuenta: se
// deshace, así la vista plana sigue exacta; recién un giro deliberado
// (sumado a lo largo del gesto) pasa a perspectiva.
let giroAcumulado = 0;
controles.addEventListener('end', () => { giroAcumulado = 0; });
controles.addEventListener('change', () => {
    if (!dirParalela || transicion) return;
    const actual = camara.position.clone().sub(controles.target).normalize();
    const angulo = actual.angleTo(dirParalela);
    if (angulo < 1e-6) return;
    giroAcumulado += angulo;
    if (giroAcumulado > (TACTIL ? 0.08 : 0.02)) {
        aPerspectiva();
        return;
    }
    camara.position.copy(controles.target).addScaledVector(dirParalela, DISTANCIA_PARALELA);
    camara.lookAt(controles.target);
});

escena.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.1));
const luz = new THREE.DirectionalLight(0xffffff, 1.4);
luz.position.set(3, 6, 4);
escena.add(luz);

// Piso: grilla de 1 m.
const piso = new THREE.GridHelper(20, 20, 0x8c8c8c, 0xcfcfcf);
escena.add(piso);

// Vista a la altura de los ojos: parada en el centro de la escena, a 1,60 m.
// La cámara gira sobre sí misma (el centro de giro queda a 1 cm adelante de
// los ojos) y no se acerca ni se desplaza. Al salir, vuelve la vista general
// que había.
const ALTURA_OJOS = 1.6;
let vistaGeneral = null;

function alternarOjos() {
    transicion = null;
    if (camara !== camPersp) aPerspectiva();
    if (!vistaGeneral) {
        vistaGeneral = { posicion: camara.position.clone(), objetivo: controles.target.clone() };
        const frente = new THREE.Vector3().subVectors(controles.target, camara.position).setY(0);
        if (frente.lengthSq() < 1e-8) frente.set(0, 0, -1);
        frente.normalize();
        camara.position.set(0, ALTURA_OJOS, 0);
        controles.target.copy(camara.position).addScaledVector(frente, 0.01);
        controles.enableZoom = false;
        controles.enablePan = false;
    } else {
        camara.position.copy(vistaGeneral.posicion);
        controles.target.copy(vistaGeneral.objetivo);
        controles.enableZoom = true;
        controles.enablePan = true;
        vistaGeneral = null;
    }
    controles.update();
    $('btn-ojos').checked = !!vistaGeneral;
    configurarControles();
}

/* ------------------------------------------------------- entorno 360° */

// Esfera enorme que acompaña a la cámara (está "en el infinito"). Mismo
// criterio de lon/lat que la vista desde adentro de las otras pestañas,
// así el entorno queda orientado igual.
const PEQUI = crearProyeccionEqui(512);
const entornoCanvas = document.createElement('canvas');
entornoCanvas.width = PEQUI.W;
entornoCanvas.height = PEQUI.H;
const texturaEntorno = new THREE.CanvasTexture(entornoCanvas);
texturaEntorno.flipY = false;
texturaEntorno.wrapS = THREE.RepeatWrapping;
texturaEntorno.generateMipmaps = false;
texturaEntorno.minFilter = THREE.LinearFilter;

const esferaEntorno = new THREE.Mesh(
    new THREE.SphereGeometry(900, 48, 24),
    new THREE.ShaderMaterial({
        uniforms: { tEqui: { value: texturaEntorno } },
        vertexShader: /* glsl */`
            varying vec3 vDir;
            void main() {
                vDir = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */`
            uniform sampler2D tEqui;
            varying vec3 vDir;
            void main() {
                vec3 d = normalize(vDir);
                float lon = atan(d.x, -d.z);
                float lat = asin(clamp(d.y, -1.0, 1.0));
                gl_FragColor = texture2D(tEqui, vec2(lon / 6.28318530718 + 0.5, 0.5 - lat / 3.14159265359));
            }
        `,
        side: THREE.BackSide,
        depthWrite: false
    })
);
esferaEntorno.renderOrder = -1;
esferaEntorno.frustumCulled = false;
escena.add(esferaEntorno);

const dibujanteEntorno = crearDibujante(PEQUI, 512 / 1024);
let imagenFondo = null;

function reconstruirEntorno() {
    const ctx = entornoCanvas.getContext('2d');
    ctx.clearRect(0, 0, PEQUI.W, PEQUI.H);
    PEQUI.rellenarPapel(ctx, '#ffffff');
    if (imagenFondo && estado.fondo) dibujarFondo(ctx, imagenFondo, estado.fondo.tipo, PEQUI);
    // Cada capa por separado, como en las otras pestañas: la goma de una
    // capa no borra lo de las demás.
    estado.capas.forEach((capa) => {
        if (!capa.visible) return;
        const c = document.createElement('canvas');
        c.width = PEQUI.W;
        c.height = PEQUI.H;
        const cc = c.getContext('2d');
        capa.trazos.forEach((t) => dibujanteEntorno.dibujarTrazo(cc, t));
        ctx.drawImage(c, 0, 0);
    });
    texturaEntorno.needsUpdate = true;
}

function aplicarVisibilidadEscena() {
    piso.visible = estado.piso;
    // En vista paralela no hay horizonte en el infinito: sin entorno 360°.
    const conEntorno = estado.entorno && camara === camPersp;
    esferaEntorno.visible = conEntorno;
    escena.background = conEntorno ? null : FONDO_NEUTRO;
}

/* ------------------------------------------------------------ plano guía */

const guia = new THREE.Group();
{
    const lado = 4, paso = 0.5;
    guia.add(new THREE.Mesh(
        new THREE.PlaneGeometry(lado, lado),
        new THREE.MeshBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false })
    ));
    const lineas = [];
    for (let v = -lado / 2; v <= lado / 2 + 1e-6; v += paso) {
        lineas.push(-lado / 2, v, 0, lado / 2, v, 0, v, -lado / 2, 0, v, lado / 2, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lineas, 3));
    guia.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.22, depthWrite: false })));
    const borde = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-lado / 2, -lado / 2, 0), new THREE.Vector3(lado / 2, -lado / 2, 0),
            new THREE.Vector3(lado / 2, lado / 2, 0), new THREE.Vector3(-lado / 2, lado / 2, 0)
        ]),
        new THREE.LineBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.6 })
    );
    guia.add(borde);
}
escena.add(guia);

const planoMatematico = new THREE.Plane();

function actualizarPlano() {
    const base = new THREE.Quaternion();
    if (estado.plano === 'lateral') base.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    else if (estado.plano === 'planta') base.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const giro = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), estado.giro * GRADO);
    guia.quaternion.copy(giro.multiply(base));

    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(guia.quaternion);
    if (estado.plano === 'planta') guia.position.set(0, estado.desplazamiento, 0);
    else guia.position.set(0, 1.5, 0).addScaledVector(normal, estado.desplazamiento);
    planoMatematico.setFromNormalAndCoplanarPoint(normal, guia.position);
}

/* ------------------------------------------------- superficies curvas */

// Mismo tratamiento visual que el plano guía: velo muy tenue + líneas cada
// 0,5 m (o cada 15° en la esfera). No se exportan.
const MAT_RELLENO = new THREE.MeshBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false });
const MAT_LINEAS = new THREE.LineBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.22, depthWrite: false });
const guiaCurva = new THREE.Group();
escena.add(guiaCurva);
let superficieMalla = null; // la malla contra la que se proyecta el trazo

function segmentos(arr) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return new THREE.LineSegments(g, MAT_LINEAS);
}

// Valores 0, 0.5, 1 … hasta el máximo (incluido).
function cada(paso, desde, hasta) {
    const v = [];
    for (let x = desde; x < hasta - 1e-6; x += paso) v.push(x);
    v.push(hasta);
    return v;
}

function construirCilindro({ radio, altura, x, z }) {
    const malla = new THREE.Mesh(new THREE.CylinderGeometry(radio, radio, altura, 96, 1, true), MAT_RELLENO);
    malla.position.set(x, altura / 2, z);
    const l = [];
    const punto = (a, y) => [x + radio * Math.sin(a), y, z + radio * Math.cos(a)];
    for (let i = 0; i < 24; i++) {
        const a = (i / 24) * 2 * Math.PI;
        l.push(...punto(a, 0), ...punto(a, altura));
    }
    cada(0.5, 0, altura).forEach((y) => {
        for (let i = 0; i < 96; i++) {
            l.push(...punto((i / 96) * 2 * Math.PI, y), ...punto(((i + 1) / 96) * 2 * Math.PI, y));
        }
    });
    return [malla, segmentos(l)];
}

function construirEsfera({ radio, x, y, z }) {
    const malla = new THREE.Mesh(new THREE.SphereGeometry(radio, 96, 48), MAT_RELLENO);
    malla.position.set(x, y, z);
    const l = [];
    const punto = (lon, lat) => [
        x + radio * Math.cos(lat) * Math.sin(lon),
        y + radio * Math.sin(lat),
        z + radio * Math.cos(lat) * Math.cos(lon)
    ];
    for (let k = 0; k < 24; k++) {          // meridianos cada 15°
        const lon = k * 15 * GRADO;
        for (let i = 0; i < 36; i++) {
            l.push(...punto(lon, (-90 + i * 5) * GRADO), ...punto(lon, (-85 + i * 5) * GRADO));
        }
    }
    for (let lat = -75; lat <= 75; lat += 15) { // paralelos cada 15°
        for (let i = 0; i < 72; i++) {
            l.push(...punto(i * 5 * GRADO, lat * GRADO), ...punto((i + 1) * 5 * GRADO, lat * GRADO));
        }
    }
    return [malla, segmentos(l)];
}

function limitesTraza(t) {
    return t.haciaArriba ? [0, t.altura] : [-t.altura / 2, t.altura / 2];
}

function construirCinta(t) {
    const n = new THREE.Vector3(...t.normal);
    const [lo, hi] = limitesTraza(t);
    const pts = t.puntos.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const en = (p, h) => p.clone().addScaledVector(n, h).toArray();

    const pos = [];
    const idx = [];
    pts.forEach((p) => pos.push(...en(p, lo), ...en(p, hi)));
    for (let i = 0; i < pts.length - 1; i++) {
        const a = 2 * i;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const malla = new THREE.Mesh(g, MAT_RELLENO);

    // Líneas: la curva repetida cada 0,5 m de altura y generatrices cada
    // ~0,25 m a lo largo de la curva.
    const l = [];
    cada(0.5, lo, hi).forEach((h) => {
        for (let i = 0; i < pts.length - 1; i++) l.push(...en(pts[i], h), ...en(pts[i + 1], h));
    });
    let recorrido = 0.25;
    pts.forEach((p, i) => {
        if (i > 0) recorrido += p.distanceTo(pts[i - 1]);
        if (recorrido >= 0.25 || i === pts.length - 1) {
            l.push(...en(p, lo), ...en(p, hi));
            recorrido = 0;
        }
    });
    return [malla, segmentos(l)];
}

function reconstruirSuperficie() {
    guiaCurva.children.forEach((o) => o.geometry.dispose());
    guiaCurva.clear();
    superficieMalla = null;

    let partes = null;
    if (estado.superficie === 'cilindro') partes = construirCilindro(estado.cilindro);
    else if (estado.superficie === 'esfera') partes = construirEsfera(estado.esfera);
    else if (estado.superficie === 'traza' && estado.traza.puntos && !estado.armandoTraza) partes = construirCinta(estado.traza);
    if (partes) {
        guiaCurva.add(...partes);
        superficieMalla = partes[0];
        guiaCurva.updateMatrixWorld(true);
    }
    // El plano se ve cuando es la superficie, o mientras es la base de la
    // curva de la traza.
    guia.visible = estado.superficie === 'plano' || (estado.superficie === 'traza' && !superficieMalla);
}

/* ------------------------------------------------------------- mensajes */

let timerMensaje = null;
function mensaje(texto, persistente = false) {
    const el = $('estado-mensaje');
    el.textContent = texto;
    clearTimeout(timerMensaje);
    if (!persistente && texto) timerMensaje = setTimeout(() => { el.textContent = ''; }, 4000);
}

/* ------------------------------------------------------------ materiales */

const materiales = new Map();
function material(color) {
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
function geometriaDe(trazo) {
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

function crearMalla(trazo) {
    const m = trazo.elemento ? mallaElemento(trazo) : new THREE.Mesh(geometriaDe(trazo), material(trazo.color));
    m.userData.trazo = trazo;
    mallas.set(trazo, m);
    return m;
}

function quitarMalla(trazo) {
    const m = mallas.get(trazo);
    if (!m) return;
    m.parent?.remove(m);
    if (trazo.elemento) {
        // La textura de una imagen es compartida (por dataURL); la de un
        // texto, propia.
        if (m.material.map && m.userData.texturaPropia) m.material.map.dispose();
        m.material.dispose();
    }
    if (m.geometry !== LAMINA) m.geometry.dispose();
    mallas.delete(trazo);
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
const LAMINA = new THREE.BufferGeometry(); // provisoria, hasta armar la propia
const texturasImagen = new Map(); // dataURL → THREE.Texture

// Antes de crear mallas de elementos: decodificar imágenes y cargar
// tipografías (asincrónico; crear la malla después es inmediato).
async function prepararElementos(items) {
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

function mallaElemento(item) {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.02, side: THREE.DoubleSide });
    const m = new THREE.Mesh(LAMINA, mat);
    m.userData.trazo = item;
    actualizarMallaElemento(m, item);
    return m;
}

// Textura, tamaño, posición y orientación de la lámina según el item.
function actualizarMallaElemento(m, item) {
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

// La superficie de dibujo actual, tal como hace falta para apoyar ahí una
// lámina (se guarda en el elemento: si después se cambia la superficie, la
// lámina sigue como estaba).
function envolturaActual() {
    if (estado.superficie === 'cilindro') {
        const { radio, x, z } = estado.cilindro;
        return { tipo: 'cilindro', radio, x, z };
    }
    if (estado.superficie === 'esfera') {
        const { radio, x, y, z } = estado.esfera;
        return { tipo: 'esfera', radio, x, y, z };
    }
    if (estado.superficie === 'traza' && estado.traza.puntos) {
        return { tipo: 'traza', puntos: estado.traza.puntos, normal: estado.traza.normal };
    }
    return null;
}

// Normal exacta de la superficie en p (la de la malla es facetada).
function normalExacta(env, p, aprox) {
    if (env && env.tipo === 'cilindro') return new THREE.Vector3(p[0] - env.x, 0, p[2] - env.z).normalize().toArray();
    if (env && env.tipo === 'esfera') return new THREE.Vector3(p[0] - env.x, p[1] - env.y, p[2] - env.z).normalize().toArray();
    return aprox;
}

/* ----------------------------------------------------------------- capas */

function crearCapa(nombre) {
    contadorCapas += 1;
    const grupo = new THREE.Group();
    escena.add(grupo);
    return {
        id: `capa-${Date.now()}-${contadorCapas}`,
        nombre: nombre || `Capa ${contadorCapas}`,
        visible: true,
        trazos: [],
        grupo
    };
}

const capaActiva = () => estado.capas.find((c) => c.id === estado.capaActivaId) || null;
const capaPorId = (id) => estado.capas.find((c) => c.id === id) || null;

const ICONO_OJO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const ICONO_OJO_TACHADO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 20L20 4"/></svg>`;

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
    [...estado.capas].reverse().forEach((capa) => {
        const fila = document.createElement('div');
        fila.className = 'eg-capa' + (capa.id === estado.capaActivaId ? ' activa' : '');

        const nombre = document.createElement('button');
        nombre.type = 'button';
        nombre.className = 'eg-capa-nombre';
        nombre.textContent = capa.nombre;
        nombre.title = 'Clic: dibujar en esta capa · doble clic: cambiar el nombre';
        nombre.addEventListener('click', () => {
            if (capa.id !== estado.capaActivaId) deseleccionarElemento();
            estado.capaActivaId = capa.id;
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
            capa.grupo.visible = capa.visible;
            renderListaCapas();
            reconstruirEntorno();
        });

        fila.append(nombre, ver);
        lista.appendChild(fila);
    });
    $('btn-borrar-capa').disabled = estado.capas.length <= 1;
}

$('btn-agregar-capa').addEventListener('click', () => {
    deseleccionarElemento();
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    renderListaCapas();
});

$('btn-borrar-capa').addEventListener('click', () => {
    const capa = capaActiva();
    if (!capa || estado.capas.length <= 1) return;
    if (capa.trazos.length && !window.confirm(`¿Borrar "${capa.nombre}" con todo lo dibujado en ella (también lo dibujado en Mapa de cubos o Equirrectangular)?`)) return;
    deseleccionarElemento();
    capa.trazos.forEach(quitarMalla);
    escena.remove(capa.grupo);
    estado.capas = estado.capas.filter((c) => c !== capa);
    historial = historial.filter((a) => a.capaId !== capa.id);
    rehacerPila = rehacerPila.filter((a) => a.capaId !== capa.id);
    estado.capaActivaId = estado.capas[estado.capas.length - 1].id;
    renderListaCapas();
    actualizarBotonesHistorial();
    reconstruirEntorno();
});

/* ------------------------------------------------------ deshacer/rehacer */

function actualizarBotonesHistorial() {
    $('btn-deshacer').disabled = historial.length === 0;
    $('btn-rehacer').disabled = rehacerPila.length === 0;
}

function registrar(accion) {
    historial.push(accion);
    if (historial.length > 200) historial.shift();
    rehacerPila = [];
    actualizarBotonesHistorial();
}

function agregarTrazo(capa, trazo, indice = capa.trazos.length) {
    capa.trazos.splice(indice, 0, trazo);
    capa.grupo.add(crearMalla(trazo));
}

function sacarTrazo(capa, trazo) {
    const i = capa.trazos.indexOf(trazo);
    if (i >= 0) capa.trazos.splice(i, 1);
    quitarMalla(trazo);
    return i;
}

// Un cambio en curso (arrastre, deslizador, texto) sobre un trazo, imagen o
// texto: la foto de antes se toma al empezar y el cambio se registra al
// terminar, de una sola vez ({ tipo: 'cambiar', antes, despues }).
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

// Vuelve a armar la malla de un trazo o elemento que cambió.
function repintarTrazo(t) {
    const m = mallas.get(t);
    if (!m) return;
    if (t.elemento) {
        actualizarMallaElemento(m, t);
    } else {
        m.geometry.dispose();
        m.geometry = geometriaDe(t);
        m.material = material(t.color); // compartidos por color: se cambia, no se tiñe
    }
}

async function aplicarAccion(a, haciaAtras) {
    const capa = capaPorId(a.capaId);
    if (!capa) return;
    if (a.tipo === 'cambiar') {
        restaurarFoto(a.trazo, haciaAtras ? a.antes : a.despues);
        if (a.trazo.elemento) await prepararElementos([a.trazo]);
        repintarTrazo(a.trazo);
    } else if ((a.tipo === 'agregar') === haciaAtras) {
        sacarTrazo(capa, a.trazo);
    } else {
        agregarTrazo(capa, a.trazo, a.tipo === 'borrar' ? Math.min(a.indice, capa.trazos.length) : capa.trazos.length);
    }
}

function deshacer() {
    cerrarCambio();
    const a = historial.pop();
    if (!a) return;
    deseleccionarElemento();
    aplicarAccion(a, true);
    rehacerPila.push(a);
    actualizarBotonesHistorial();
}

function rehacer() {
    cerrarCambio();
    const a = rehacerPila.pop();
    if (!a) return;
    deseleccionarElemento();
    aplicarAccion(a, false);
    historial.push(a);
    actualizarBotonesHistorial();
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

/* --------------------------------------------------------------- dibujar */

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const punteros = new Set();
let punteroDibujo = null;
let trazoActual = null;   // lápiz o recta en curso
let mallaActual = null;
let actualizacionPendiente = false;
let inicioRecta = null;   // { x, y, presion } en pantalla, para la recta

const r4 = (x) => Math.round(x * 1e4) / 1e4;

function rayoDesde(x, y) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camara);
}

const presionDe = (e) => Math.round((e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5) * 100) / 100;

function interseccionPlano(x, y) {
    rayoDesde(x, y);
    // Plano casi de canto (o la cámara parada sobre él): el punto quedaría
    // en cualquier lado, mejor no dibujar.
    if (Math.abs(raycaster.ray.direction.dot(planoMatematico.normal)) < 0.03) return null;
    const p = raycaster.ray.intersectPlane(planoMatematico, new THREE.Vector3());
    if (!p || p.distanceTo(raycaster.ray.origin) < 0.05) return null;
    return p;
}

// Punto de la superficie de dibujo bajo el puntero. En las curvas cae en la
// cara más cercana a la vista (desde afuera, la de afuera; desde adentro,
// la de adentro).
// Además del punto, deja en ultimaNormal la normal de la superficie ahí
// (la usa la cinta para apoyarse sobre la superficie).
let ultimaNormal = [0, 0, 1];
const r3 = (x) => Math.round(x * 1e3) / 1e3;

function puntoEn(x, y, presion) {
    let p = null;
    if (superficieMalla) {
        rayoDesde(x, y);
        const hit = raycaster.intersectObject(superficieMalla, false).find((h) => h.distance > 0.05);
        if (hit) {
            p = hit.point;
            const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
            ultimaNormal = [r3(n.x), r3(n.y), r3(n.z)];
        }
    } else if (estado.superficie === 'plano') {
        p = interseccionPlano(x, y);
        const n = planoMatematico.normal;
        ultimaNormal = [r3(n.x), r3(n.y), r3(n.z)];
    }
    return p ? [r4(p.x), r4(p.y), r4(p.z), presion] : null;
}

// Agrega un punto al trazo en curso (y su normal, si es cinta).
function sumarPunto(trazo, p) {
    trazo.puntos.push(p);
    if (trazo.normales) trazo.normales.push(ultimaNormal);
}

// Recta sobre una superficie curva: se muestrea el segmento en pantalla y
// cada muestra se proyecta, así la línea sigue la curvatura. Si sale de la
// superficie, la recta llega hasta el borde.
function rectaSobreSuperficie(inicio, x, y) {
    const pts = [], normales = [];
    const N = 48;
    for (let i = 0; i <= N; i++) {
        const t = i / N;
        const p = puntoEn(inicio.x + (x - inicio.x) * t, inicio.y + (y - inicio.y) * t, inicio.presion);
        if (!p) {
            if (pts.length) break;
            continue;
        }
        pts.push(p);
        normales.push(ultimaNormal);
    }
    return { pts, normales };
}

/* ------------------------------------------- curva de la traza (base) */

let curvaTraza = null;   // puntos THREE.Vector3 mientras se dibuja
let lineaTraza = null;

function empezarCurvaTraza(p) {
    curvaTraza = [p];
    lineaTraza = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curvaTraza),
        new THREE.LineBasicMaterial({ color: 0x141414 })
    );
    escena.add(lineaTraza);
}

function extenderCurvaTraza(p) {
    if (p.distanceTo(curvaTraza[curvaTraza.length - 1]) < 0.01) return;
    curvaTraza.push(p);
    lineaTraza.geometry.dispose();
    lineaTraza.geometry = new THREE.BufferGeometry().setFromPoints(curvaTraza);
}

function descartarCurvaTraza() {
    if (lineaTraza) {
        escena.remove(lineaTraza);
        lineaTraza.geometry.dispose();
        lineaTraza.material.dispose();
    }
    lineaTraza = null;
    curvaTraza = null;
}

function cerrarCurvaTraza() {
    const pts = curvaTraza;
    descartarCurvaTraza();
    let largo = 0;
    for (let i = 1; i < pts.length; i++) largo += pts[i].distanceTo(pts[i - 1]);
    if (pts.length < 3 || largo < 0.2) {
        mensaje('La curva es muy corta: dibujala de nuevo.');
        return;
    }
    // Remuestreo parejo (cada ~3 cm), suavizado por la spline.
    const n = Math.min(400, Math.max(8, Math.round(largo / 0.03)));
    const parejos = new THREE.CatmullRomCurve3(pts).getSpacedPoints(n);
    estado.traza.puntos = parejos.map((p) => [r4(p.x), r4(p.y), r4(p.z)]);
    estado.traza.normal = planoMatematico.normal.toArray().map(r4);
    estado.traza.haciaArriba = estado.plano === 'planta';
    estado.armandoTraza = false;
    sincronizarSuperficie();
    mensaje('Superficie lista: ya podés dibujar sobre ella.');
}

function refrescarMallaActual() {
    if (actualizacionPendiente) return;
    actualizacionPendiente = true;
    requestAnimationFrame(() => {
        actualizacionPendiente = false;
        if (!trazoActual || !mallaActual) return;
        mallaActual.geometry.dispose();
        mallaActual.geometry = geometriaDe(trazoActual);
    });
}

// p recién salido de puntoEn (ultimaNormal corresponde a p).
function empezarTrazo(p) {
    trazoActual = {
        tipo: 'espacial',
        herramienta: estado.herramienta,
        color: estado.color,
        grosor: estado.grosor,
        puntos: [p]
    };
    // "tubo" no se guarda: así quedan iguales a los trazos de antes.
    if (estado.pincel !== 'tubo') trazoActual.pincel = estado.pincel;
    if (estado.pincel === 'cinta') trazoActual.normales = [ultimaNormal];
    mallaActual = new THREE.Mesh(geometriaDe(trazoActual), material(estado.color));
    escena.add(mallaActual);
}

function descartarTrazoActual() {
    if (mallaActual) {
        escena.remove(mallaActual);
        mallaActual.geometry.dispose();
    }
    mallaActual = null;
    trazoActual = null;
}

function confirmarTrazo() {
    const capa = capaActiva();
    const trazo = trazoActual;
    descartarTrazoActual();
    if (!capa || !trazo) return;
    if (trazo.herramienta === 'recta' && trazo.puntos.length < 2) return;
    agregarTrazo(capa, trazo);
    registrar({ tipo: 'agregar', capaId: capa.id, trazo });
}

// Goma: borra el trazo entero que toca (de capas visibles).
function borrarBajo(e) {
    rayoDesde(e.clientX, e.clientY);
    const objetivos = estado.capas.filter((c) => c.visible).flatMap((c) => c.grupo.children);
    const hit = raycaster.intersectObjects(objetivos, false)[0];
    if (!hit) return;
    const trazo = hit.object.userData.trazo;
    const capa = estado.capas.find((c) => c.trazos.includes(trazo));
    if (!capa) return;
    if (trazo === elementoSel) deseleccionarElemento();
    const indice = sacarTrazo(capa, trazo);
    registrar({ tipo: 'borrar', capaId: capa.id, trazo, indice });
}

/* ---------------------------------- poner, elegir y mover elementos */

let elementoSel = null;
let arrastrandoElemento = false;
let imagenPendiente = null; // { dataURL, aspecto }: elegida y lista para poner

// Contorno del elegido: el borde de su lámina (ya envuelta), rehecho cada
// vez que la lámina cambia. Va suelto en la escena: no se exporta.
const contorno = new THREE.LineLoop(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x141414, depthTest: false, transparent: true, opacity: 0.85 })
);
contorno.renderOrder = 10;
contorno.frustumCulled = false;

// Marca de un trazo elegido: una funda gris translúcida un poco más gruesa.
const MAT_HALO = new THREE.MeshBasicMaterial({ color: 0x141414, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
const halo = new THREE.Mesh(new THREE.BufferGeometry(), MAT_HALO);
halo.renderOrder = 9;

function mostrarContorno() {
    const m = elementoSel && mallas.get(elementoSel);
    if (m && !elementoSel.elemento) {
        escena.remove(contorno);
        halo.geometry.dispose();
        const t = elementoSel;
        // ~8 px de pantalla a cada lado (a la distancia del centro de giro).
        const mmPorPx = (altoVisible() / (superficie.clientHeight || 1)) * 1000;
        halo.geometry = geometriaDe({ ...t, grosor: t.grosor + 16 * mmPorPx, pincel: t.pincel === 'cinta' ? 'cinta' : 'tubo' });
        if (halo.parent !== escena) escena.add(halo);
        return;
    }
    escena.remove(halo);
    if (!m) {
        escena.remove(contorno);
        return;
    }
    const { nx, ny } = m.geometry.userData.grilla;
    const pos = m.geometry.attributes.position;
    const indices = [];
    for (let i = 0; i <= nx; i++) indices.push(i);
    for (let j = 1; j <= ny; j++) indices.push(j * (nx + 1) + nx);
    for (let i = nx - 1; i >= 0; i--) indices.push(ny * (nx + 1) + i);
    for (let j = ny - 1; j >= 1; j--) indices.push(j * (nx + 1));
    const pts = indices.map((k) => new THREE.Vector3().fromBufferAttribute(pos, k));
    contorno.geometry.dispose();
    contorno.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    if (contorno.parent !== escena) escena.add(contorno);
}

// Normal y envoltura para un elemento apoyado en p (recién salido de puntoEn).
function apoyoEn(p) {
    const envoltura = envolturaActual();
    return { envoltura, normal: normalHaciaCamara(normalExacta(envoltura, p, ultimaNormal), p) };
}

// La lámina mira hacia quien la pone (o la mueve): de frente, se lee bien.
function normalHaciaCamara(n, p) {
    const v = new THREE.Vector3(...n);
    const aCamara = camara.position.clone().sub(new THREE.Vector3(p[0], p[1], p[2]));
    if (v.dot(aCamara) < 0) v.negate();
    return [r3(v.x), r3(v.y), r3(v.z)];
}

function sincronizarPanelElemento() {
    // Con un trazo elegido, del panel queda solo "Quitar".
    $('panel-elemento').classList.toggle('hidden', !elementoSel);
    $('ajustes-elemento').classList.toggle('hidden', !elementoSel?.elemento);
    actualizarAyudaHerramienta();
    if (!elementoSel?.elemento) {
        $('campos-texto').classList.add('hidden');
        return;
    }
    const texto = elementoSel.elemento === 'texto';
    $('campos-texto').classList.toggle('hidden', !texto);
    // Tamaño en metros: ancho de la imagen, o alto de la letra en el texto.
    const tam = $('input-elemento-tamano');
    tam.min = texto ? 0.02 : 0.1;
    tam.max = texto ? 0.6 : 4;
    tam.step = texto ? 0.01 : 0.05;
    if (texto) {
        if (document.activeElement !== $('input-texto')) $('input-texto').value = elementoSel.texto;
        document.querySelectorAll('[data-fuente]').forEach((b) => b.classList.toggle('active-item', b.dataset.fuente === elementoSel.fuente));
        document.querySelectorAll('[data-peso]').forEach((b) => b.classList.toggle('active-item', Number(b.dataset.peso) === elementoSel.peso));
        $('btn-cursiva').classList.toggle('active-item', !!elementoSel.cursiva);
        $('btn-cursiva').setAttribute('aria-pressed', String(!!elementoSel.cursiva));
        $('input-texto-color').value = elementoSel.color;
        $('valor-texto-color').textContent = elementoSel.color.toUpperCase();
    }
    const fijar = (id, valor, rotulo) => {
        $(`input-elemento-${id}`).value = valor;
        $(`valor-elemento-${id}`).textContent = rotulo;
    };
    fijar('tamano', elementoSel.tamano, `${elementoSel.tamano.toFixed(2)} m`);
    fijar('giro', elementoSel.giro, `${Math.round(elementoSel.giro)}°`);
    fijar('opacidad', Math.round(elementoSel.opacidad * 100), `${Math.round(elementoSel.opacidad * 100)}%`);
}

function seleccionarElemento(item) {
    elementoSel = item;
    sincronizarPanelElemento();
    mostrarContorno();
}

function deseleccionarElemento() {
    cerrarCambio();
    if (!elementoSel) return;
    elementoSel = null;
    arrastrandoElemento = false;
    arrastreTrazo = null;
    mostrarContorno();
    sincronizarPanelElemento();
}

function repintarElemento() {
    if (elementoSel) repintarTrazo(elementoSel);
    mostrarContorno();
}

// El trazo (no imagen ni texto) de la capa más cercano en pantalla al
// puntero, a menos de 12 px: los tubos finos son difíciles de acertar.
// Devuelve { trazo, punto } (el punto del trazo más cercano, en 3D).
function trazoCercano(capa, x, y) {
    const r = renderer.domElement.getBoundingClientRect();
    const aPantalla = (v) => {
        const p = v.clone().project(camara);
        return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height, p.z];
    };
    let mejor = null, min = 12;
    capa.trazos.forEach((t) => {
        if (!esEspacial(t) || t.elemento) return;
        const pts = t.puntos.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
        const pp = pts.map(aPantalla);
        for (let i = 0; i < pts.length; i++) {
            const a = pp[i], b = pp[Math.min(i + 1, pts.length - 1)];
            if (a[2] > 1 || b[2] > 1) continue; // detrás de la cámara
            const dx = b[0] - a[0], dy = b[1] - a[1];
            const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
            const dist = Math.hypot(a[0] + k * dx - x, a[1] + k * dy - y);
            if (dist < min) {
                min = dist;
                mejor = { trazo: t, punto: pts[i].clone().lerp(pts[Math.min(i + 1, pts.length - 1)], k) };
            }
        }
    });
    return mejor;
}

// Arrastre de un trazo: se desliza sobre un plano que pasa por el punto
// tomado, paralelo al plano de dibujo (o a la pantalla, si la superficie
// es curva).
let arrastreTrazo = null; // { plano: THREE.Plane, ultimo: THREE.Vector3 }

// Seleccionar: la imagen, el texto o el trazo de la capa activa bajo el
// puntero (las imágenes y los textos tienen prioridad).
function tomarElemento(e) {
    const capa = capaActiva();
    rayoDesde(e.clientX, e.clientY);
    const hits = raycaster.intersectObjects(capa.grupo.children, false);
    const hitElemento = hits.find((h) => h.object.userData.trazo?.elemento);
    let item = hitElemento?.object.userData.trazo;
    let punto = null;
    if (!item) {
        const cerca = hits[0] ? { trazo: hits[0].object.userData.trazo, punto: hits[0].point } : trazoCercano(capa, e.clientX, e.clientY);
        if (cerca) ({ trazo: item, punto } = cerca);
    }
    if (!item) {
        deseleccionarElemento();
        mensaje(capa.trazos.some(esEspacial) ? 'Tocá una imagen, un texto o un trazo de la capa activa.' : 'La capa activa no tiene nada dibujado en 3D.');
        return;
    }
    if (item !== elementoSel) seleccionarElemento(item);
    empezarCambio(elementoSel); // si se arrastra, se puede deshacer
    arrastrandoElemento = true;
    arrastreTrazo = null;
    if (!item.elemento) {
        const normal = estado.superficie === 'plano'
            ? planoMatematico.normal.clone()
            : camara.getWorldDirection(new THREE.Vector3());
        arrastreTrazo = { plano: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, punto), ultimo: punto.clone() };
    }
}

function moverTrazo(e) {
    rayoDesde(e.clientX, e.clientY);
    const p = raycaster.ray.intersectPlane(arrastreTrazo.plano, new THREE.Vector3());
    if (!p) return;
    const d = p.clone().sub(arrastreTrazo.ultimo);
    arrastreTrazo.ultimo = p;
    elementoSel.puntos = elementoSel.puntos.map((q) => [r4(q[0] + d.x), r4(q[1] + d.y), r4(q[2] + d.z), q[3]]);
    repintarElemento();
}

// Arrastrar: la imagen o el texto se desliza sobre la superficie de dibujo
// activa; un trazo, sobre su plano de arrastre.
function moverElemento(e) {
    if (!elementoSel) return;
    if (!elementoSel.elemento) {
        if (arrastreTrazo) moverTrazo(e);
        return;
    }
    const p = puntoEn(e.clientX, e.clientY, 0.5);
    if (!p) return;
    elementoSel.posicion = p.slice(0, 3);
    Object.assign(elementoSel, apoyoEn(p));
    repintarElemento();
}

async function ponerElemento(e) {
    const capa = capaActiva();
    const p = puntoEn(e.clientX, e.clientY, 0.5);
    if (!p) {
        mensaje('Tocá sobre la superficie de dibujo.');
        return;
    }
    const comun = { tipo: 'espacial', posicion: p.slice(0, 3), ...apoyoEn(p), giro: 0, opacidad: 1 };
    let item;
    if (estado.herramienta === 'imagen') {
        if (!imagenPendiente) {
            mensaje('Primero elegí la imagen: tocá de nuevo el ícono de imagen.');
            return;
        }
        item = { ...comun, elemento: 'imagen', ...imagenPendiente, tamano: 1 };
        imagenPendiente = null;
    } else {
        item = { ...comun, elemento: 'texto', texto: 'Texto', fuente: 'geist', peso: 400, cursiva: false, color: estado.color, tamano: 0.15 };
    }
    await prepararElementos([item]);
    agregarTrazo(capa, item);
    registrar({ tipo: 'agregar', capaId: capa.id, trazo: item });
    elegirHerramienta('seleccionar');
    seleccionarElemento(item);
    // Si el puntero sigue apretado, arrastrar lo mueve.
    if (punteroDibujo !== null) arrastrandoElemento = true;
    if (item.elemento === 'texto') {
        $('input-texto').focus({ preventScroll: true });
        $('input-texto').select();
    }
}

// Achica la imagen si es muy grande (el .egr la guarda adentro); PNG salvo
// que sea JPEG, así se conserva la transparencia.
async function leerImagenParaInsertar(archivo) {
    const original = await leerComoDataURL(archivo);
    const img = await cargarImagen(original);
    const MAX = 2048;
    const k = Math.min(1, MAX / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    if (k === 1 && /png|jpe?g/i.test(archivo.type)) return { dataURL: original, w, h };
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const jpeg = /jpe?g/i.test(archivo.type);
    return { dataURL: c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9), w, h };
}

$('input-imagen').addEventListener('change', async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    try {
        mensaje('Leyendo la imagen…', true);
        const { dataURL, w, h } = await leerImagenParaInsertar(archivo);
        const pendiente = { dataURL, aspecto: Math.round((h / w) * 1e4) / 1e4 };
        await prepararElementos([{ elemento: 'imagen', ...pendiente }]);
        imagenPendiente = pendiente;
        mensaje('');
        actualizarAyudaHerramienta();
    } catch (err) {
        console.error(err);
        mensaje('No se pudo leer la imagen.');
    }
});

// Cambios del texto: la tipografía puede no estar cargada todavía.
// `deUnaVez`: botones (un clic = un paso de deshacer). Escribir o elegir
// color se registra al terminar (evento change).
async function cambiarTexto(cambios, deUnaVez = false) {
    if (!elementoSel || elementoSel.elemento !== 'texto') return;
    empezarCambio(elementoSel);
    Object.assign(elementoSel, cambios);
    if (deUnaVez) cerrarCambio();
    sincronizarPanelElemento();
    await cargarFuente(elementoSel);
    repintarElemento();
}
$('input-texto').addEventListener('input', (e) => cambiarTexto({ texto: e.target.value }));
$('input-texto').addEventListener('change', () => cerrarCambio());
document.querySelectorAll('[data-fuente]').forEach((b) => b.addEventListener('click', () => cambiarTexto({ fuente: b.dataset.fuente }, true)));
document.querySelectorAll('[data-peso]').forEach((b) => b.addEventListener('click', () => cambiarTexto({ peso: Number(b.dataset.peso) }, true)));
$('btn-cursiva').addEventListener('click', () => elementoSel && cambiarTexto({ cursiva: !elementoSel.cursiva }, true));
$('input-texto-color').addEventListener('input', (e) => cambiarTexto({ color: e.target.value }));
$('input-texto-color').addEventListener('change', () => cerrarCambio());

[['tamano', (v) => v], ['giro', (v) => v], ['opacidad', (v) => v / 100]].forEach(([id, conv]) => {
    $(`input-elemento-${id}`).addEventListener('input', (e) => {
        if (!elementoSel?.elemento) return;
        empezarCambio(elementoSel);
        elementoSel[id] = conv(Number(e.target.value));
        sincronizarPanelElemento();
        repintarElemento();
    });
    // Al soltar el deslizador: un solo paso de deshacer por arrastre.
    $(`input-elemento-${id}`).addEventListener('change', () => cerrarCambio());
});

// Quitar: se puede deshacer, como borrar con la goma.
$('btn-quitar-elemento').addEventListener('click', () => {
    if (!elementoSel) return;
    const item = elementoSel;
    const capa = estado.capas.find((c) => c.trazos.includes(item));
    deseleccionarElemento();
    if (!capa) return;
    const indice = sacarTrazo(capa, item);
    registrar({ tipo: 'borrar', capaId: capa.id, trazo: item, indice });
    mensaje(item.elemento === 'texto' ? 'Texto quitado.' : item.elemento ? 'Imagen quitada.' : 'Trazo quitado.');
});

const lienzo = renderer.domElement;

lienzo.addEventListener('pointerdown', (e) => {
    punteros.add(e.pointerId);
    if (e.pointerType === 'touch' && punteros.size >= 2) {
        // Dos dedos: los maneja OrbitControls (girar y acercar).
        descartarTrazoActual();
        descartarCurvaTraza();
        punteroDibujo = null;
        return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Mover vista: el arrastre lo maneja OrbitControls (girar).
    if (estado.herramienta === 'vista') return;

    // Dibujando la curva de la traza: el trazo no va a ninguna capa.
    if (estado.armandoTraza) {
        const p = interseccionPlano(e.clientX, e.clientY);
        if (!p) {
            mensaje('El plano está de canto: girá la vista o cambiá de plano.');
            return;
        }
        punteroDibujo = e.pointerId;
        lienzo.setPointerCapture(e.pointerId);
        empezarCurvaTraza(p);
        return;
    }

    const capa = capaActiva();
    if (!capa) return;
    if (!capa.visible) {
        mensaje('La capa activa está oculta: mostrala para dibujar en ella.');
        return;
    }
    punteroDibujo = e.pointerId;
    lienzo.setPointerCapture(e.pointerId);

    if (estado.herramienta === 'goma') { borrarBajo(e); return; }
    if (estado.herramienta === 'seleccionar') { tomarElemento(e); return; }
    if (estado.herramienta === 'imagen' || estado.herramienta === 'texto') { ponerElemento(e); return; }
    const p = puntoEn(e.clientX, e.clientY, presionDe(e));
    if (!p) {
        mensaje(estado.superficie === 'plano'
            ? 'El plano de dibujo está de canto: girá la vista o cambiá de plano.'
            : 'Empezá el trazo sobre la superficie de dibujo.');
        punteroDibujo = null;
        return;
    }
    inicioRecta = { x: e.clientX, y: e.clientY, presion: p[3] };
    empezarTrazo(p);
});

lienzo.addEventListener('pointermove', (e) => {
    if (e.pointerId !== punteroDibujo) return;
    if (curvaTraza) {
        const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (eventos.length ? eventos : [e]).forEach((ev) => {
            const p = interseccionPlano(ev.clientX, ev.clientY);
            if (p) extenderCurvaTraza(p);
        });
        return;
    }
    if (estado.herramienta === 'goma') { borrarBajo(e); return; }
    if (arrastrandoElemento) { moverElemento(e); return; }
    if (!trazoActual) return;

    if (trazoActual.herramienta === 'recta') {
        if (superficieMalla) {
            const { pts, normales } = rectaSobreSuperficie(inicioRecta, e.clientX, e.clientY);
            if (!pts.length) return;
            trazoActual.puntos = pts;
            if (trazoActual.normales) trazoActual.normales = normales;
        } else {
            const p = puntoEn(e.clientX, e.clientY, inicioRecta.presion);
            if (!p) return;
            trazoActual.puntos = [trazoActual.puntos[0], p];
            if (trazoActual.normales) trazoActual.normales = [trazoActual.normales[0], ultimaNormal];
        }
        refrescarMallaActual();
        return;
    }
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    (eventos.length ? eventos : [e]).forEach((ev) => {
        const p = puntoEn(ev.clientX, ev.clientY, presionDe(ev));
        if (!p) return;
        const u = trazoActual.puntos[trazoActual.puntos.length - 1];
        if (Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) < 0.004) return;
        sumarPunto(trazoActual, p);
    });
    refrescarMallaActual();
});

function soltar(e) {
    punteros.delete(e.pointerId);
    if (e.pointerId !== punteroDibujo) return;
    punteroDibujo = null;
    if (arrastrandoElemento) cerrarCambio();
    arrastrandoElemento = false;
    if (curvaTraza) cerrarCurvaTraza();
    else if (trazoActual) confirmarTrazo();
}
lienzo.addEventListener('pointerup', soltar);
lienzo.addEventListener('pointercancel', (e) => {
    punteros.delete(e.pointerId);
    if (e.pointerId === punteroDibujo) {
        punteroDibujo = null;
        descartarTrazoActual();
        descartarCurvaTraza();
    }
});

function actualizarAyudaVista() {
    const navegando = estado.herramienta === 'vista';
    let t;
    if (vistaGeneral) {
        t = TACTIL
            ? (navegando ? 'Un dedo o dos miran alrededor' : 'Un dedo dibuja · dos dedos miran alrededor')
            : (navegando ? 'Arrastrá para mirar alrededor' : 'Clic derecho y arrastrar: mirar alrededor');
    } else if (camara === camParalela) {
        t = TACTIL
            ? 'Vista paralela · dos dedos acercan; girando vuelve a perspectiva'
            : (navegando ? 'Vista paralela · arrastrá para girar (vuelve a perspectiva) · rueda: acercar · clic derecho: desplazar' : 'Vista paralela · rueda: acercar · clic derecho: desplazar · para girar, Mover vista');
    } else if (TACTIL) {
        t = navegando ? 'Un dedo gira · dos dedos giran y acercan' : 'Un dedo dibuja · dos dedos giran y acercan';
    } else {
        t = navegando ? 'Arrastrá para girar · rueda: acercar · clic derecho: desplazar' : 'Rueda: acercar · clic derecho o de la rueda: desplazar · para girar, Mover vista';
    }
    $('ayuda-vista').textContent = t;
}
actualizarAyudaVista();

/* --------------------------------------------------------- herramientas */

// Lápiz, Recta, Goma, Seleccionar, Imagen o Texto. Debajo aparecen solo los
// ajustes de la herramienta elegida.
function elegirHerramienta(h) {
    estado.herramienta = h;
    document.querySelectorAll('[data-herramienta]').forEach((x) => x.classList.toggle('active-item', x.dataset.herramienta === h));
    configurarControles();
    const dibuja = h === 'lapiz' || h === 'recta';
    $('panel-trazo').classList.toggle('hidden', !dibuja);
    if (dibuja) dibujarMuestrasTrazos();
    if (h !== 'seleccionar') deseleccionarElemento();
    if (h !== 'imagen') imagenPendiente = null;
    actualizarAyudaHerramienta();
}

function actualizarAyudaHerramienta() {
    const h = estado.herramienta;
    let texto = '';
    // La goma borra entero lo que toca: no usa tipo, color ni grosor.
    if (h === 'goma') texto = 'Tocá un trazo, una imagen o un texto para borrarlo entero.';
    else if (h === 'seleccionar' && !elementoSel) texto = 'Tocá una imagen, un texto o un trazo de la capa activa para moverlo (las imágenes y los textos, también para ajustarlos).';
    else if (h === 'texto') texto = 'Tocá la superficie de dibujo donde va el texto.';
    else if (h === 'imagen') texto = imagenPendiente ? 'Tocá la superficie de dibujo donde va la imagen.' : 'Elegí el archivo de la imagen (tocá de nuevo el ícono si se cerró la ventana).';
    $('ayuda-herramienta').textContent = texto;
    $('ayuda-herramienta').classList.toggle('hidden', !texto);
}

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

// Muestras de los tipos de trazo en los botones: la misma onda que en las
// pestañas planas, dibujada como banda 2D. Tubo: ancho parejo con un brillo
// central (volumen). Cinta: banda chata que gira (el ancho visible varía).
// Tinta: se afina en las puntas.
function dibujarMuestrasTrazos() {
    document.querySelectorAll('[data-pincel]').forEach((b) => {
        const lienzo = b.querySelector('canvas');
        if (!lienzo) return;
        const r = lienzo.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = lienzo.width = Math.round(r.width * dpr);
        const h = lienzo.height = Math.round(r.height * dpr);
        const ctx = lienzo.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        const color = getComputedStyle(b).color;
        const tipo = b.dataset.pincel;
        const N = 60, margen = 0.12 * w, amp = 0.22 * h, g = 0.17 * h;
        const izq = [], der = [];
        for (let i = 0; i <= N; i++) {
            const t = i / N;
            const x = margen + t * (w - 2 * margen);
            const y = h / 2 + amp * Math.sin(t * Math.PI * 2);
            const dy = amp * Math.cos(t * Math.PI * 2) * Math.PI * 2 / (w - 2 * margen);
            const l = Math.hypot(1, dy);
            const nx = -dy / l, ny = 1 / l;
            let a = g;
            if (tipo === 'tinta') a = g * Math.pow(Math.sin(Math.PI * t), 0.8);
            else if (tipo === 'cinta') a = g * 1.3 * Math.max(0.08, Math.abs(Math.cos(t * Math.PI * 1.5)));
            izq.push([x + nx * a, y + ny * a]);
            der.push([x - nx * a, y - ny * a]);
        }
        const banda = () => {
            ctx.beginPath();
            izq.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            for (let i = der.length - 1; i >= 0; i--) ctx.lineTo(der[i][0], der[i][1]);
            ctx.closePath();
        };
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.lineJoin = 'round';
        if (tipo === 'tubo') {
            banda();
            ctx.globalAlpha = 0.45;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = g * 0.7;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let i = 0; i <= N; i++) {
                const x = (izq[i][0] + der[i][0]) / 2, y = (izq[i][1] + der[i][1]) / 2 - g * 0.25;
                i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.stroke();
        } else if (tipo === 'cinta') {
            banda();
            ctx.globalAlpha = 0.35;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = Math.max(1, dpr);
            ctx.stroke();
        } else {
            banda();
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    });
}
document.fonts.ready.then(dibujarMuestrasTrazos);
new ResizeObserver(dibujarMuestrasTrazos).observe($('sidebar-right'));

$('input-color').addEventListener('input', (e) => {
    estado.color = e.target.value;
    $('valor-color').textContent = e.target.value.toUpperCase();
});

$('input-grosor').addEventListener('input', (e) => {
    estado.grosor = Number(e.target.value);
    $('valor-grosor').textContent = `${e.target.value} mm`;
});

/* ------------------------------------------------ superficie de dibujo */

const fmtMetros = (v) => `${Number(v).toFixed(2)} m`;

// Pone todos los controles de la superficie de acuerdo con el estado, y
// reconstruye plano y superficie. Se usa al cambiar algo y al abrir.
function sincronizarSuperficie() {
    // Traza sin curva: lo primero es dibujarla.
    if (estado.superficie === 'traza' && !estado.traza.puntos) estado.armandoTraza = true;
    if (estado.superficie !== 'traza') estado.armandoTraza = false;

    document.querySelectorAll('[data-superficie]').forEach((x) =>
        x.classList.toggle('active-item', x.dataset.superficie === estado.superficie));

    const armando = estado.superficie === 'traza' && estado.armandoTraza;
    const conPlano = estado.superficie === 'plano' || armando;
    $('panel-plano').classList.toggle('hidden', !conPlano);
    // El plano se elige en la caja de navegación: ahí se marcan sus caras.
    cuboVista.marcarPlano(conPlano ? estado.plano : null);
    $('nombre-plano').textContent = { frente: 'Frente', lateral: 'Lateral', planta: 'Superior' }[estado.plano];
    $('nota-plano-base').classList.toggle('hidden', !armando);
    $('panel-cilindro').classList.toggle('hidden', estado.superficie !== 'cilindro');
    $('panel-esfera').classList.toggle('hidden', estado.superficie !== 'esfera');
    $('panel-traza').classList.toggle('hidden', !(estado.superficie === 'traza' && !armando));

    $('etiqueta-desplazamiento').textContent = estado.plano === 'planta' ? 'Altura' : 'Posición';
    $('input-desplazamiento').value = estado.desplazamiento;
    $('valor-desplazamiento').textContent = fmtMetros(estado.desplazamiento);
    $('input-giro').value = estado.giro;
    $('valor-giro').textContent = `${estado.giro}°`;
    document.querySelectorAll('[data-param]').forEach((input) => {
        const [grupo, clave] = input.dataset.param.split('.');
        input.value = estado[grupo][clave];
        document.querySelector(`[data-valor="${input.dataset.param}"]`).textContent = fmtMetros(estado[grupo][clave]);
    });

    actualizarPlano();
    reconstruirSuperficie();
    if (armando) mensaje('Dibujá a mano alzada la curva de la traza sobre el plano.', true);
}

document.querySelectorAll('[data-superficie]').forEach((b) => {
    b.addEventListener('click', () => {
        descartarCurvaTraza();
        estado.superficie = b.dataset.superficie;
        if (estado.superficie !== 'traza' || estado.traza.puntos) mensaje('');
        sincronizarSuperficie();
    });
});

$('btn-trazar-curva').addEventListener('click', () => {
    estado.armandoTraza = true;
    sincronizarSuperficie();
});

$('input-desplazamiento').addEventListener('input', (e) => {
    estado.desplazamiento = Number(e.target.value);
    $('valor-desplazamiento').textContent = fmtMetros(estado.desplazamiento);
    actualizarPlano();
});

$('input-giro').addEventListener('input', (e) => {
    estado.giro = Number(e.target.value);
    $('valor-giro').textContent = `${estado.giro}°`;
    actualizarPlano();
});

document.querySelectorAll('[data-param]').forEach((input) => {
    input.addEventListener('input', () => {
        const [grupo, clave] = input.dataset.param.split('.');
        estado[grupo][clave] = Number(input.value);
        document.querySelector(`[data-valor="${input.dataset.param}"]`).textContent = fmtMetros(input.value);
        reconstruirSuperficie();
    });
});

// Casillas de la escena.
function alternar(casilla, clave) {
    casilla.checked = estado[clave];
    casilla.addEventListener('change', () => {
        estado[clave] = casilla.checked;
        aplicarVisibilidadEscena();
    });
}
alternar($('btn-piso'), 'piso');
$('btn-ojos').checked = false;
$('btn-ojos').addEventListener('change', alternarOjos);
alternar($('btn-entorno'), 'entorno');

/* ---------------------------------------------------------------- fondo */

function leerComoDataURL(archivo) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(archivo);
    });
}

async function aplicarFondo(fondo) {
    imagenFondo = fondo ? await cargarImagen(fondo.dataURL) : null;
    estado.fondo = fondo;
    $('btn-quitar-fondo').classList.toggle('hidden', !fondo);
    reconstruirEntorno();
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
        mensaje('Cargando el entorno…', true);
        await new Promise((r) => setTimeout(r, 30));
        await aplicarFondo({ dataURL, tipo });
        mensaje('Entorno cargado.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo leer la imagen.');
    }
});

$('btn-quitar-fondo').addEventListener('click', () => aplicarFondo(null));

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
    deseleccionarElemento();
    estado.capas.forEach((c) => {
        c.trazos.forEach(quitarMalla);
        escena.remove(c.grupo);
    });
    estado.capas = [];
    contadorCapas = 0;
    historial = [];
    rehacerPila = [];
    descartarTrazoActual();
}

async function documentoVacio() {
    reiniciar();
    const capa = crearCapa();
    estado.capas.push(capa);
    estado.capaActivaId = capa.id;
    $('input-nombre').value = '';
    aplicarAjustesEspaciales(null);
    renderListaCapas();
    actualizarBotonesHistorial();
    await aplicarFondo(null);
}

// Ajustes de la superficie de dibujo guardados en el .egr (clave
// "espacial"); null = los de fábrica.
function aplicarAjustesEspaciales(a) {
    descartarCurvaTraza();
    const def = superficiesPorDefecto();
    const p = (a && a.plano) || {};
    estado.superficie = ['plano', 'cilindro', 'esfera', 'traza'].includes(a?.superficie) ? a.superficie : 'plano';
    estado.plano = ['frente', 'lateral', 'planta'].includes(p.plano) ? p.plano : 'frente';
    estado.desplazamiento = Number.isFinite(p.desplazamiento) ? p.desplazamiento : 0;
    estado.giro = Number.isFinite(p.giro) ? p.giro : 0;
    estado.cilindro = { ...def.cilindro, ...(a?.cilindro || {}) };
    estado.esfera = { ...def.esfera, ...(a?.esfera || {}) };
    estado.traza = { ...def.traza, ...(a?.traza || {}) };
    if (!Array.isArray(estado.traza.puntos) || estado.traza.puntos.length < 2 || !Array.isArray(estado.traza.normal)) {
        estado.traza.puntos = null;
        estado.traza.normal = null;
    }
    estado.armandoTraza = false;
    mensaje('');
    sincronizarSuperficie();
}

function ajustesEspaciales() {
    return {
        superficie: estado.superficie,
        plano: { plano: estado.plano, desplazamiento: estado.desplazamiento, giro: estado.giro },
        cilindro: estado.cilindro,
        esfera: estado.esfera,
        traza: estado.traza
    };
}

$('btn-nuevo').addEventListener('click', () => {
    const hayAlgo = estado.capas.some((c) => c.trazos.length) || estado.fondo;
    if (hayAlgo && !window.confirm('¿Empezar un proyecto nuevo? Se pierde lo que no hayas guardado.')) return;
    documentoVacio();
});

$('btn-guardar').addEventListener('click', () => {
    const datos = {
        formato: 'estereo_GRAF',
        version: 1,
        modo: 'espacial', // solo informativo: las tres pestañas abren cualquier .egr
        nombre: $('input-nombre').value.trim(),
        capas: estado.capas.map((c) => ({ nombre: c.nombre, visible: c.visible, trazos: c.trazos })),
        fondo: estado.fondo,
        espacial: ajustesEspaciales()
    };
    descargar(new Blob([JSON.stringify(datos)], { type: 'application/json' }), `${nombreArchivo()}.egr`);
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
        // Imágenes y textos 3D: decodificar y cargar tipografías antes de
        // armar sus láminas.
        await prepararElementos(datos.capas.flatMap((c) => (Array.isArray(c.trazos) ? c.trazos.filter(esEspacial) : [])));
        datos.capas.forEach((c) => {
            const capa = crearCapa(c.nombre);
            capa.visible = c.visible !== false;
            capa.grupo.visible = capa.visible;
            (Array.isArray(c.trazos) ? c.trazos : []).forEach((t) => {
                capa.trazos.push(t);
                if (esEspacial(t)) capa.grupo.add(crearMalla(t));
            });
            estado.capas.push(capa);
        });
        if (!estado.capas.length) estado.capas.push(crearCapa());
        estado.capaActivaId = estado.capas[estado.capas.length - 1].id;
        $('input-nombre').value = datos.nombre || archivo.name.replace(/\.egr$/i, '');
        aplicarAjustesEspaciales(datos.espacial || null);
        renderListaCapas();
        actualizarBotonesHistorial();
        // Las imágenes insertadas en las otras pestañas van al entorno 360°.
        await prepararImagenes(estado.capas);
        await aplicarFondo(datos.fondo && datos.fondo.dataURL ? datos.fondo : null);
        mensaje('Proyecto abierto.');
    } catch (err) {
        console.error(err);
        mensaje('No se pudo abrir el archivo.');
    }
});

/* ------------------------------------------------------- exportar (GLB) */

// Mismo criterio que tus GLB: un nodo por trazo ("trazo_1", ...), agrupado
// por capa, en metros, material "tinta" mate de dos caras. Piso, plano guía
// y entorno no se exportan.
// Ventana de exportar (mismo patrón que en las pestañas planas).
const modalExportar = $('modal-exportar');
const cerrarExportar = () => modalExportar.classList.add('hidden');
modalExportar.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrarExportar));
modalExportar.addEventListener('click', (e) => { if (e.target === modalExportar) cerrarExportar(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarExportar(); });

// Vista actual como imagen: lo que se ve en el visor (misma cámara y
// proporción), sin la caja de navegación ni las marcas de selección. La
// superficie de dibujo, opcional. Tamaños por el lado mayor.
const LADOS_VISTA = [['Normal', 1920], ['Alta', 3840], ['Muy alta', 7680]];

function maximoLado() {
    const gl = renderer.getContext();
    const [vw, vh] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return Math.min(vw, vh, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ES_MOVIL ? 3840 : Infinity);
}

function medidasVista(lado) {
    const w = superficie.clientWidth || 1, h = superficie.clientHeight || 1;
    const k = Math.min(lado, maximoLado()) / Math.max(w, h);
    return [Math.round(w * k), Math.round(h * k)];
}

function llenarCalidadesVista() {
    const sel = $('exportar-calidad');
    const previo = sel.value;
    sel.innerHTML = '';
    const max = maximoLado();
    LADOS_VISTA.filter(([, lado], i) => i === 0 || lado <= max).forEach(([nombre, lado]) => {
        const [w, h] = medidasVista(lado);
        const op = document.createElement('option');
        op.value = String(lado);
        op.textContent = `${nombre} (${w} × ${h} px)`;
        sel.appendChild(op);
    });
    sel.value = [...sel.options].some((o) => o.value === previo) ? previo : String(LADOS_VISTA[1][1]);
    if (!sel.value) sel.selectedIndex = 0;
}

function renderizarVista(ancho, alto, conSuperficie) {
    const ocultar = [contorno, halo, ...(conSuperficie ? [] : [guia, guiaCurva])];
    const antes = ocultar.map((o) => o.visible);
    ocultar.forEach((o) => { o.visible = false; });
    const prPrevio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(ancho, alto, false);
    camPersp.aspect = ancho / alto;
    camPersp.updateProjectionMatrix();
    camParalela.left = camParalela.bottom * (ancho / alto);
    camParalela.right = camParalela.top * (ancho / alto);
    camParalela.updateProjectionMatrix();
    esferaEntorno.position.copy(camara.position);
    renderer.render(escena, camara);
    // Se copia enseguida, antes de que el navegador limpie el lienzo WebGL.
    const c = document.createElement('canvas');
    c.width = ancho;
    c.height = alto;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0);
    renderer.setPixelRatio(prPrevio);
    ajustarTamano();
    ocultar.forEach((o, i) => { o.visible = antes[i]; });
    return c;
}

function actualizarCamposExportar() {
    const tipo = $('exportar-tipo').value;
    $('fila-exportar-calidad').classList.toggle('hidden', tipo !== 'png');
    $('fila-exportar-papel').classList.toggle('hidden', tipo !== 'pdf');
    $('fila-exportar-superficie').classList.toggle('hidden', tipo === 'glb');
}
$('exportar-tipo').addEventListener('change', actualizarCamposExportar);

$('btn-exportar').addEventListener('click', () => {
    $('exportar-nombre').value = nombreArchivo();
    llenarCalidadesVista();
    actualizarCamposExportar();
    modalExportar.classList.remove('hidden');
});

$('exportar-ok').addEventListener('click', () => {
    const nombre = ($('exportar-nombre').value.trim() || nombreArchivo()).replace(/[\\/:*?"<>|]+/g, '_');
    const tipo = $('exportar-tipo').value;
    cerrarExportar();
    if (tipo === 'glb') {
        exportarGLB(nombre);
        return;
    }
    const conSuperficie = $('exportar-superficie').checked;
    try {
        if (tipo === 'png') {
            const [w, h] = medidasVista(Number($('exportar-calidad').value));
            renderizarVista(w, h, conSuperficie).toBlob((blob) => {
                descargar(blob, `${nombre}.png`);
                mensaje(`Vista exportada (${w} × ${h} px).`);
            }, 'image/png');
        } else {
            // PDF: unos 300 ppp en el lado mayor de la hoja.
            const papel = $('exportar-papel').value;
            const [w, h] = medidasVista(papel === 'A3' ? 4961 : 3508);
            descargar(pdfConImagen(renderizarVista(w, h, conSuperficie), papel), `${nombre}.pdf`);
            mensaje(`Vista exportada en PDF (${papel}).`);
        }
    } catch (err) {
        console.error(err);
        mensaje('No se pudo exportar la vista.');
    }
});

function exportarGLB(nombre) {
    const raiz = new THREE.Group();
    raiz.name = nombre;
    const matsExport = new Map();
    const matExport = (color) => {
        if (!matsExport.has(color)) {
            const m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
            m.name = color.toLowerCase() === TINTA ? 'tinta' : `tinta_${color.replace('#', '')}`;
            matsExport.set(color, m);
        }
        return matsExport.get(color);
    };
    let n = 0;
    const cuenta = { imagen: 0, texto: 0 };
    estado.capas.forEach((capa) => {
        if (!capa.visible) return;
        const espaciales = capa.trazos.filter(esEspacial);
        if (!espaciales.length) return;
        const g = new THREE.Group();
        g.name = capa.nombre;
        espaciales.forEach((t) => {
            const original = mallas.get(t);
            if (t.elemento) {
                // Lámina con su imagen (sin luces: se ve con sus colores).
                cuenta[t.elemento] += 1;
                const mat = new THREE.MeshBasicMaterial({
                    map: original.material.map, transparent: true, alphaTest: 0.02,
                    opacity: original.material.opacity, side: THREE.DoubleSide
                });
                const m = new THREE.Mesh(original.geometry, mat);
                m.name = `${t.elemento}_${cuenta[t.elemento]}`;
                g.add(m);
                return;
            }
            n += 1;
            const m = new THREE.Mesh(original.geometry, matExport(t.color));
            m.name = `trazo_${n}`;
            g.add(m);
        });
        raiz.add(g);
    });
    const total = n + cuenta.imagen + cuenta.texto;
    if (!total) {
        mensaje('No hay nada visible en 3D para exportar.');
        return;
    }
    const partes = [];
    if (n) partes.push(`${n} trazo${n === 1 ? '' : 's'}`);
    if (cuenta.imagen) partes.push(`${cuenta.imagen} imagen${cuenta.imagen === 1 ? '' : 'es'}`);
    if (cuenta.texto) partes.push(`${cuenta.texto} texto${cuenta.texto === 1 ? '' : 's'}`);
    new GLTFExporter().parse(
        raiz,
        (glb) => {
            descargar(new Blob([glb], { type: 'model/gltf-binary' }), `${nombre}.glb`);
            mensaje(`GLB exportado (${partes.join(', ')}).`);
        },
        (err) => {
            console.error(err);
            mensaje('No se pudo exportar el GLB.');
        },
        { binary: true }
    );
}

/* ----------------------------------------------------------- render loop */

function ajustarTamano() {
    const w = superficie.clientWidth, h = superficie.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camPersp.aspect = w / h;
    camPersp.updateProjectionMatrix();
    camParalela.left = camParalela.bottom * (w / h);
    camParalela.right = camParalela.top * (w / h);
    camParalela.updateProjectionMatrix();
}
new ResizeObserver(ajustarTamano).observe(superficie);

function animar() {
    requestAnimationFrame(animar);
    if (transicion) avanzarTransicion();
    else controles.update();
    esferaEntorno.position.copy(camara.position);
    renderer.render(escena, camara);
    cuboVista.render(camara);
}

/* ---------------------------------------------------------------- inicio */

configurarControles();
aplicarVisibilidadEscena();
documentoVacio();
animar();
