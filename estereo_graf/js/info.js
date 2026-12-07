/* ==========================================================================
   estereo_GRAF — información al pasar el mouse
   El texto de cada control está en su atributo title. En computadora se
   muestra en un cartel propio de ancho fijo (el nativo del navegador se
   estira sobre los demás elementos). En pantallas táctiles no hay "pasar
   por encima": no se muestra nada.
   ========================================================================== */

if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    const zona = document.getElementById('estereo-layout') || document.body;
    // Se pasa el texto a data-info para que no aparezca también el nativo.
    const convertir = (raiz) => raiz.querySelectorAll('[title]').forEach((el) => {
        el.dataset.info = el.getAttribute('title');
        el.removeAttribute('title');
    });
    convertir(zona);

    const cartel = document.createElement('div');
    cartel.className = 'eg-info hidden';
    cartel.setAttribute('role', 'tooltip');
    document.body.appendChild(cartel);

    let actual = null;
    let timer = null;

    function mostrar(el) {
        cartel.textContent = el.dataset.info;
        cartel.classList.remove('hidden');
        const r = el.getBoundingClientRect();
        const c = cartel.getBoundingClientRect();
        const margen = 8;
        // Debajo del control, alineado a su izquierda; arriba si no entra.
        let x = Math.min(r.left, window.innerWidth - c.width - margen);
        let y = r.bottom + 6;
        if (y + c.height > window.innerHeight - margen) y = r.top - c.height - 6;
        cartel.style.left = `${Math.max(margen, x)}px`;
        cartel.style.top = `${Math.max(margen, y)}px`;
    }

    function ocultar() {
        clearTimeout(timer);
        actual = null;
        cartel.classList.add('hidden');
    }

    document.addEventListener('mouseover', (e) => {
        const el = e.target.closest && e.target.closest('[data-info]');
        if (el === actual) return;
        ocultar();
        if (!el || !zona.contains(el)) return;
        actual = el;
        timer = setTimeout(() => mostrar(el), 450);
    });
    document.addEventListener('mousedown', ocultar);
    window.addEventListener('scroll', ocultar, true);

    // Por si algún control recibe un title después (se agregan al vuelo).
    new MutationObserver((cambios) => cambios.forEach((m) => {
        if (m.type === 'attributes' && m.target.hasAttribute('title')) convertir(m.target.parentNode || zona);
    })).observe(zona, { attributes: true, attributeFilter: ['title'], subtree: true });
}
