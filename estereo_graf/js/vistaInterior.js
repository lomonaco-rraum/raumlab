/* ==========================================================================
   estereo_GRAF — VISTA DESDE ADENTRO (vistaInterior.js)
   Muestra la cruz como si estuvieras parado en el centro del cubo. No arma
   un cubo 3D: un shader calcula, para cada píxel de la pantalla, hacia dónde
   mira ese píxel y lee el color de la cara correspondiente de la cruz. Así
   lo que se ve es exactamente la misma imagen que la vista plana, sin
   costuras ni orientaciones distintas que mantener sincronizadas.

   La cuenta pantalla → dirección vive dos veces (shader y JS) y tiene que
   ser idéntica: el JS la usa para saber sobre qué punto de la cruz cae el
   trazo cuando se dibuja desde adentro.
   ========================================================================== */

import * as THREE from 'three';

const VERTEX = /* glsl */`
    varying vec2 vNdc;
    void main() {
        vNdc = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
    }
`;

// Mismas caras y ejes que CARAS en cubo.js.
const FRAGMENT = /* glsl */`
    uniform sampler2D tCruz;
    uniform float yaw;
    uniform float pitch;
    uniform float tanF;
    uniform float aspecto;
    uniform float eps;
    varying vec2 vNdc;

    void main() {
        vec3 r = normalize(vec3(vNdc.x * tanF * aspecto, vNdc.y * tanF, -1.0));
        float cp = cos(pitch), sp = sin(pitch);
        r = vec3(r.x, r.y * cp - r.z * sp, r.y * sp + r.z * cp);
        float c = cos(-yaw), s = sin(-yaw);
        r = vec3(r.x * c + r.z * s, r.y, -r.x * s + r.z * c);

    #ifdef EQUI
        // Equirrectangular: lon = 0 adelante (centro de la imagen), mismo
        // criterio que lonLatDeDireccion en cubo.js.
        float lon = atan(r.x, -r.z);
        float lat = asin(clamp(r.y, -1.0, 1.0));
        gl_FragColor = texture2D(tCruz, vec2(lon / 6.28318530718 + 0.5, 0.5 - lat / 3.14159265359));
    #else
        vec3 a = abs(r);
        vec3 N; vec3 A; vec3 B; vec2 celda;
        if (a.x >= a.y && a.x >= a.z) {
            if (r.x > 0.0) { N = vec3(1,0,0);  A = vec3(0,0,1);  B = vec3(0,-1,0); celda = vec2(2,1); }
            else           { N = vec3(-1,0,0); A = vec3(0,0,-1); B = vec3(0,-1,0); celda = vec2(0,1); }
        } else if (a.y >= a.x && a.y >= a.z) {
            if (r.y > 0.0) { N = vec3(0,1,0);  A = vec3(1,0,0);  B = vec3(0,0,-1); celda = vec2(1,0); }
            else           { N = vec3(0,-1,0); A = vec3(1,0,0);  B = vec3(0,0,1);  celda = vec2(1,2); }
        } else {
            if (r.z > 0.0) { N = vec3(0,0,1);  A = vec3(-1,0,0); B = vec3(0,-1,0); celda = vec2(3,1); }
            else           { N = vec3(0,0,-1); A = vec3(1,0,0);  B = vec3(0,-1,0); celda = vec2(1,1); }
        }
        float n = dot(r, N);
        vec2 uv = clamp(vec2(dot(r, A), dot(r, B)) / n, -1.0 + eps, 1.0 - eps);
        vec2 t = vec2((celda.x + (uv.x + 1.0) * 0.5) / 4.0, (celda.y + (uv.y + 1.0) * 0.5) / 3.0);
        gl_FragColor = texture2D(tCruz, t);
    #endif
    }
`;

const GRADOS = Math.PI / 180;

// modo: 'cubo' (la textura es la cruz 4:3) o 'equi' (equirrectangular 2:1).
export function crearVistaInterior(contenedor, canvasCruz, S, modo = 'cubo') {
    const renderer = new THREE.WebGLRenderer({ antialias: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    contenedor.appendChild(renderer.domElement);

    const textura = new THREE.CanvasTexture(canvasCruz);
    textura.flipY = false;
    textura.generateMipmaps = false;
    textura.minFilter = THREE.LinearFilter;
    textura.magFilter = THREE.LinearFilter;
    // En el equirrectangular, atrás (lon = ±180°) los bordes izquierdo y
    // derecho se tocan: repetir en horizontal evita una costura.
    if (modo === 'equi') textura.wrapS = THREE.RepeatWrapping;

    const camara = { yaw: 0, pitch: 0, fov: 90 * GRADOS };

    const uniforms = {
        tCruz: { value: textura },
        yaw: { value: 0 },
        pitch: { value: 0 },
        tanF: { value: Math.tan(camara.fov / 2) },
        aspecto: { value: 1 },
        eps: { value: 1 / S }
    };

    const escena = new THREE.Scene();
    escena.add(new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            uniforms,
            defines: modo === 'equi' ? { EQUI: '' } : {},
            depthTest: false
        })
    ));
    const camaraOrto = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    let renderPendiente = false;
    function pedirRender() {
        if (renderPendiente) return;
        renderPendiente = true;
        requestAnimationFrame(() => {
            renderPendiente = false;
            uniforms.yaw.value = camara.yaw;
            uniforms.pitch.value = camara.pitch;
            uniforms.tanF.value = Math.tan(camara.fov / 2);
            renderer.render(escena, camaraOrto);
        });
    }

    function ajustarTamano() {
        const w = contenedor.clientWidth, h = contenedor.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h);
        uniforms.aspecto.value = w / h;
        pedirRender();
    }
    new ResizeObserver(ajustarTamano).observe(contenedor);

    return {
        // Misma cuenta que el shader: punto de pantalla → dirección 3D.
        direccionDePantalla(clientX, clientY) {
            const rect = renderer.domElement.getBoundingClientRect();
            const x = ((clientX - rect.left) / rect.width) * 2 - 1;
            const y = -(((clientY - rect.top) / rect.height) * 2 - 1);
            const tanF = Math.tan(camara.fov / 2);
            let r = [x * tanF * (rect.width / rect.height), y * tanF, -1];
            const l = Math.hypot(r[0], r[1], r[2]);
            r = [r[0] / l, r[1] / l, r[2] / l];
            const cp = Math.cos(camara.pitch), sp = Math.sin(camara.pitch);
            r = [r[0], r[1] * cp - r[2] * sp, r[1] * sp + r[2] * cp];
            const c = Math.cos(-camara.yaw), s = Math.sin(-camara.yaw);
            return [r[0] * c + r[2] * s, r[1], -r[0] * s + r[2] * c];
        },

        // Arrastrar "agarra" el espacio: mover hacia la derecha gira la vista
        // hacia la izquierda, como en los visores 360° de espacio_INM.
        girar(dxPx, dyPx) {
            const radPorPx = camara.fov / Math.max(1, contenedor.clientHeight);
            camara.yaw -= dxPx * radPorPx;
            camara.pitch = Math.max(-89 * GRADOS, Math.min(89 * GRADOS, camara.pitch + dyPx * radPorPx));
            pedirRender();
        },

        acercar(factor) {
            camara.fov = Math.max(30 * GRADOS, Math.min(120 * GRADOS, camara.fov * factor));
            pedirRender();
        },

        actualizarTextura() {
            textura.needsUpdate = true;
            pedirRender();
        },

        ajustarTamano
    };
}
