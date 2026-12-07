/* ==========================================================================
   estereo_GRAF — ayudas "?"
   Cada botón .eg-ayuda-btn muestra u oculta la explicación que indica su
   aria-controls (un párrafo .eg-ayuda-texto debajo del botón). Así las
   notas no ocupan lugar hasta que se piden.
   ========================================================================== */

document.querySelectorAll('.eg-ayuda-btn').forEach((b) => {
    const texto = document.getElementById(b.getAttribute('aria-controls'));
    if (!texto) return;
    b.addEventListener('click', () => {
        const abrir = texto.classList.contains('hidden');
        texto.classList.toggle('hidden', !abrir);
        b.setAttribute('aria-expanded', String(abrir));
        b.classList.toggle('abierta', abrir);
    });
});
