/* ==========================================================================
   estereo_GRAF — PDF mínimo de una página con una imagen
   Para la plantilla de "Dibujo analógico": sin librerías. La imagen va como
   JPEG (el PDF lo admite tal cual, filtro DCTDecode), centrada en la hoja,
   con su tamaño real en milímetros, así se imprime a escala ("tamaño real",
   sin "ajustar a la página").
   ========================================================================== */

const PT_POR_MM = 72 / 25.4;

// Hojas apaisadas, en mm.
export const PAPELES = {
    A4: { ancho: 297, alto: 210 },
    A3: { ancho: 420, alto: 297 }
};

function dataURLaBytes(dataURL) {
    const bin = atob(dataURL.split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

// canvas: la imagen; papel: 'A4' | 'A3'; margen en mm. La imagen se escala
// para entrar en la hoja menos el margen, sin deformarse.
export function pdfConImagen(canvas, papel = 'A4', margen = 10) {
    const hoja = PAPELES[papel] || PAPELES.A4;
    const anchoPt = hoja.ancho * PT_POR_MM;
    const altoPt = hoja.alto * PT_POR_MM;
    const libreW = (hoja.ancho - 2 * margen) * PT_POR_MM;
    const libreH = (hoja.alto - 2 * margen) * PT_POR_MM;
    const k = Math.min(libreW / canvas.width, libreH / canvas.height);
    const w = canvas.width * k, h = canvas.height * k;
    const x = (anchoPt - w) / 2, y = (altoPt - h) / 2;

    // JPEG no tiene transparencia: lo transparente (las celdas vacías de la
    // cruz) saldría negro. Se apoya sobre blanco, como el papel.
    const blanco = document.createElement('canvas');
    blanco.width = canvas.width;
    blanco.height = canvas.height;
    const bctx = blanco.getContext('2d');
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(0, 0, blanco.width, blanco.height);
    bctx.drawImage(canvas, 0, 0);
    const jpeg = dataURLaBytes(blanco.toDataURL('image/jpeg', 0.92));
    const f = (n) => n.toFixed(2);
    const contenido = `q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(y)} cm /Im0 Do Q\n`;

    const enc = new TextEncoder();
    const partes = [];
    const offsets = [];
    let largo = 0;
    const agregar = (p) => {
        const bytes = typeof p === 'string' ? enc.encode(p) : p;
        partes.push(bytes);
        largo += bytes.length;
    };
    const objeto = (n, cuerpo) => {
        offsets[n] = largo;
        agregar(`${n} 0 obj\n`);
        cuerpo();
        agregar('\nendobj\n');
    };

    agregar('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    objeto(1, () => agregar('<< /Type /Catalog /Pages 2 0 R >>'));
    objeto(2, () => agregar('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    objeto(3, () => agregar(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(anchoPt)} ${f(altoPt)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    objeto(4, () => {
        agregar(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
        agregar(jpeg);
        agregar('\nendstream');
    });
    objeto(5, () => agregar(`<< /Length ${enc.encode(contenido).length} >>\nstream\n${contenido}endstream`));

    const inicioXref = largo;
    let xref = 'xref\n0 6\n0000000000 65535 f \n';
    for (let n = 1; n <= 5; n++) xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
    agregar(xref);
    agregar(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`);

    return new Blob(partes, { type: 'application/pdf' });
}
