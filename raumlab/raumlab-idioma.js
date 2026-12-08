/* ================= Idioma (ES / EN) =================
   El sitio está escrito en español; este archivo traduce al inglés sin
   duplicar páginas. Funciona por texto: cada texto visible (y algunos
   atributos: title, aria-label, placeholder) se busca en el diccionario EN
   de abajo, usando el texto en español como clave (con los espacios
   normalizados). Si un texto no está en el diccionario, queda en español:
   si se cambia un texto en el HTML, hay que actualizar también su clave acá.

   El idioma elegido NO se guarda en el navegador (criterio del sitio): viaja
   en la dirección, ?lang=en, y se agrega a los links internos al navegar.
   Sin ?lang=en la página arranca en español.

   Por etapas: en la portada se traduce todo (<body data-idioma-todo>); en
   los módulos, por ahora, solo las ZONAS de abajo (encabezado, menú,
   "Volver", pie, buscador e introducción). Las herramientas vienen después.

   El contenido que se agrega después de cargar (p. ej. la introducción de
   trans_FORMA, que la arma su JS, o los resultados del buscador) se
   traduce con un MutationObserver. */
(function () {
  'use strict';

  const ZONAS = [
    '.rc-header-stack', '.rc-nav-panel', '.rc-back-link', '.rc-footer',
    '.rc-search-overlay', '.rc-search-toggle',
    '.rc-intro-screen', '.mode-intro-content'
  ].join(',');

  const ATRIBUTOS = ['title', 'aria-label', 'placeholder'];

  const EN = {
    /* ---------- Comunes ---------- */
    'Abrir menú': 'Open menu',
    'Recursos': 'Resources',
    'Investigación': 'Research',
    'Educación': 'Education',
    'Soporte': 'Support',
    'Materiales didácticos': 'Teaching materials',
    'Contacto': 'Contact',
    'VOLVER': 'BACK',
    '@raum.lab en Instagram': '@raum.lab on Instagram',
    'Buscar en raumlab': 'Search raumlab',
    'Buscar módulos, páginas...': 'Search modules, pages...',
    'Sin resultados.': 'No results.',
    'Abrir': 'Open',
    'Próximamente': 'Coming soon',

    /* Pestañas de los módulos */
    'Crear': 'Create',
    'Visualizar': 'View',
    'Visualizador': 'Viewer',
    'Galería': 'Gallery',
    'Tutoriales': 'Tutorials',
    'Proyectos': 'Projects',
    'Registro': 'Records',
    'Fotoplano': 'Photoplan',
    'Fotomosaico': 'Photomosaic',
    'Adaptativo': 'Adaptive',
    'Mapa de cubos': 'Cube map',
    'Equirrectangular': 'Equirectangular',
    'Espacial': 'Spatial',

    /* ---------- Portada ---------- */
    'raumlab | Laboratorio de recursos digitales': 'raumlab | Digital resources laboratory',
    'Laboratorio experimental de investigación y desarrollo transdisciplinar':
      'Experimental laboratory for transdisciplinary research and development',
    'RaumLab es producto de investigaciones científico-artísticas en torno al concepto de espacio y su representación. Se trata de una plataforma de recursos digitales que permiten la expansión del campo de la expresión gráfica convencional y la apertura a otros modos de pensar y habitar el espacio contemporáneo.':
      'RaumLab is the product of scientific and artistic research on the concept of space and its representation. It is a platform of digital resources that expand the field of conventional graphic expression and open up other ways of thinking about and inhabiting contemporary space.',
    'RaumLab cuenta con instrucción y capacitación para instituciones educativas y artísticas, y una sección de soporte y colaboración para proyectos de investigación.':
      'RaumLab offers instruction and training for educational and artistic institutions, and a support and collaboration section for research projects.',

    /* Tarjetas de los módulos (las mismas frases son la introducción de cada módulo) */
    'Espacio para la creación de proyectos curatoriales.': 'A space for creating curatorial projects.',
    'Módulo pensado para el desarrollo y difusión de proyectos artísticos y educativos. Diseño de escenas virtuales a partir de imágenes, videos y modelos tridimensionales. Confección de fichas técnicas de atributos del proyecto y de sus componentes. Visualización en la web y experiencia inmersiva mediante RA en los dispositivos móviles.':
      'A module designed for the development and dissemination of artistic and educational projects. Design of virtual scenes from images, videos and three-dimensional models. Creation of technical sheets with the attributes of the project and its components. Viewing on the web and an immersive AR experience on mobile devices.',
    'Creación y visualización de imágenes inmersivas.': 'Creation and visualization of immersive images.',
    'Confección de proyecciones equirectangulares a partir de mapa de cubos y obtención de proyecciones planas convencionales a partir de imágenes esféricas. Edición de entornos mediante fotomontajes digitales, permite la combinación y fusión de la fotografía y el dibujo analógico y digital. Armado de recorridos virtuales que enlazan varias imágenes esféricas, con puntos de información y plano de ubicación, para compartir como visita. En soportes móviles, cuenta con visualización inmersiva RA.':
      'Creation of equirectangular projections from cube maps, and of conventional flat projections from spherical images. Editing of environments through digital photomontage, combining and merging photography with analog and digital drawing. Assembly of virtual tours that link several spherical images, with information points and a location plan, to be shared as a visit. On mobile devices, it offers immersive AR viewing.',
    'Módulo para la rectificación de imágenes.': 'A module for image rectification.',
    'Confección de fotoplanos y fotomosaicos orientados al relevamiento del patrimonio cultural y el registro de obras artísticas bidimensionales. Corrección de la deformación geométrica de las imágenes mediante métodos analítico, geométrico y adaptativo.':
      'Creation of photoplans and photomosaics for the survey of cultural heritage and the recording of two-dimensional artworks. Correction of the geometric distortion of images through analytical, geometric and adaptive methods.',
    'Dibujo inmersivo.': 'Immersive drawing.',
    'Dibujo sobre plantillas de mapa de cubos y equirrectangular, y dibujo espacial en tres dimensiones.':
      'Drawing on cube map and equirectangular templates, and spatial drawing in three dimensions.',
    'Abrir in_SITE': 'Open in_SITE',
    'Abrir espacio_INM': 'Open espacio_INM',
    'Abrir trans_FORMA': 'Open trans_FORMA',
    'Abrir estereo_GRAF': 'Open estereo_GRAF',

    /* Investigación */
    'Docente, investigadora y artista visual.': 'Teacher, researcher and visual artist.',
    'Directora y fundadora del laboratorio transdisciplinar raumlab.org': 'Director and founder of the transdisciplinary laboratory raumlab.org',
    'Ver más': 'See more',
    'Docente de Representación gráfica (FCEIA), Geometría descriptiva (FAPyD) y Metodologías y técnicas de documentación del patrimonio en la Diplomatura en Gestión y Preservación del Patrimonio Arquitectónico y Territorial (FAPyD) en la Universidad Nacional de Rosario.':
      'She teaches Graphic Representation (FCEIA), Descriptive Geometry (FAPyD) and Heritage Documentation Methods and Techniques in the Diploma in Management and Preservation of Architectural and Territorial Heritage (FAPyD) at the National University of Rosario.',
    'Desde el 2014 se ha capacitado en torno al relevamiento y documentación del patrimonio cultural en el departamento Modelli de la Universitá degli Studi di Salerno y en la Universitá degli Studi di Napoli Federico II, Italia. En el marco de las capacitaciones científico-técnicas, en 2017 ha participado del Proyecto de investigación “Ensayos de restitución fotogramétrica de bajo coste mediante fotografía digital; aplicadas al levantamiento de obras de Chillida y Oteiza.”':
      'Since 2014 she has trained in the survey and documentation of cultural heritage at the Modelli department of the Università degli Studi di Salerno and at the Università degli Studi di Napoli Federico II, Italy. As part of this scientific and technical training, in 2017 she took part in the research project “Low-cost photogrammetric restitution tests using digital photography, applied to the survey of works by Chillida and Oteiza.”',
    'Desde el 2012 ha formado parte de proyectos de investigación en torno al relevamiento del patrimonio industrial radicados en el Laboratorio de relevamientos digitales de la FAPyD, acreditados y financiados por organismos oficiales.':
      'Since 2012 she has been part of research projects on the survey of industrial heritage at the Digital Survey Laboratory of FAPyD, accredited and funded by public agencies.',
    'Becaria del Consejo Interuniversitario Nacional (2019), con el proyecto Relevamiento y documentación de bienes culturales, en la Facultad de Arquitectura, Planeamiento y Diseño, de la Universidad Nacional de Rosario.':
      'Fellow of the National Interuniversity Council (2019), with the project Survey and Documentation of Cultural Assets, at the Faculty of Architecture, Planning and Design of the National University of Rosario.',
    'Autora de artículos en actas de congresos nacionales e internacionales (Egrafía Argentina y L’Unione Italiana del Disegno), y revistas académicas periódicas de la FAPyD (A&P) abordando investigaciones y propuestas científicas en torno a la representación.':
      'Author of articles in the proceedings of national and international conferences (Egrafía Argentina and L’Unione Italiana del Disegno) and in FAPyD academic journals (A&P), addressing research and scientific proposals on representation.',
    'En 2024 participó del programa de arte, ciencia y tecnología de Espacio Lab con el desarrollo de la instalación audiovisual "Entre la posibilidad e imposibilidad; construcción de espacios híbridos", en el marco de la muestra colectiva Experimental "Indeterminaciones" (13ª edición).':
      'In 2024 she took part in the art, science and technology program of Espacio Lab, developing the audiovisual installation "Entre la posibilidad e imposibilidad; construcción de espacios híbridos" (Between possibility and impossibility: building hybrid spaces), as part of the group exhibition Experimental "Indeterminaciones" (13th edition).',
    'En 2025 expuso en la muestra "Lo conocido a medias | PALA25" en el marco del Programa de Artistas de LAVA, con curaduría de Belén Pacheco y Renzo Pignoni, con la propuesta instalativa "La evidencia del vacío".':
      'In 2025 she exhibited in the show "Lo conocido a medias | PALA25", part of the LAVA Artists Program, curated by Belén Pacheco and Renzo Pignoni, with the installation "La evidencia del vacío" (The evidence of the void).',
    'Conocer más': 'Learn more',
    'Entiende su producción artística como dispositivos experimentales que articulan arte, ciencia y filosofía. Mediante propuestas instalativas de intervenciones híbridas configura experiencias en torno a la pregunta ontológica sobre el espacio.':
      'She understands her artistic production as experimental devices that bring together art, science and philosophy. Through installations of hybrid interventions, she creates experiences around the ontological question of space.',
    'Explorar': 'Explore',
    'Explorar el perfil en Academia.edu (se abre en una pestaña nueva)': 'Explore the profile on Academia.edu (opens in a new tab)',

    /* Educación */
    'Espacio de instrucción y soporte.': 'Instruction and support.',
    'El laboratorio raumlab ofrece capacitación para instituciones educativas y culturales, y una sección de colaboración para proyectos de investigación enmarcados en convocatorias públicas. Disponibiliza para contextos educativos recursos teórico-prácticos en torno a la expresión y representación gráfica y el relevamiento no convencional de bienes culturales.':
      'The raumlab laboratory offers training for educational and cultural institutions, and a collaboration section for research projects within public funding calls. For educational settings, it provides theoretical and practical resources on graphic expression and representation and on the non-conventional survey of cultural assets.',
    'Cursos, capacitaciones y colaboración.': 'Courses, training and collaboration.',
    'Solicite cursos, soporte o seguimiento para propuestas o proyectos radicados en entidades educativas y/o culturales.':
      'Request courses, support or follow-up for proposals or projects based at educational and/or cultural institutions.',
    'Solicitar': 'Request',
    'Material de apoyo teórico-práctico en torno a la expresión y representación gráfica y el relevamiento no convencional de bienes culturales. En preparación.':
      'Theoretical and practical support material on graphic expression and representation and the non-conventional survey of cultural assets. In preparation.',

    /* Formulario "Solicitar soporte" (el correo que arma sigue en español) */
    'Solicitar soporte': 'Request support',
    'Nombre y apellido del solicitante': 'Applicant’s full name',
    'Correo de contacto': 'Contact email',
    'Entidad educativa/cultural': 'Educational/cultural institution',
    'Objeto': 'Purpose',
    'Capacitación': 'Training',
    'Colaboración': 'Collaboration',
    'Asesoría': 'Advice',
    'Otro': 'Other',
    'Contexto/marco': 'Context/framework',
    'Educativo': 'Educational',
    'Artístico-cultural': 'Artistic/cultural',
    'Código del proyecto': 'Project code',
    '¿Beneficiaria/o de becas?': 'Scholarship holder?',
    'Sí': 'Yes',
    'Descripción': 'Description',
    'Propuesta, marco, objetivos, estado del proyecto, etc.': 'Proposal, framework, objectives, project status, etc.',
    'Cancelar': 'Cancel',
    'Enviar': 'Send'
  };

  const TITULO_BOTON = { es: 'Idioma: español — tocá para ver en inglés', en: 'Language: English — tap for Spanish' };

  /* ---------- Estado ---------- */
  const params = new URLSearchParams(location.search);
  let idioma = params.get('lang') === 'en' ? 'en' : 'es';
  const todo = document.body && document.body.hasAttribute('data-idioma-todo');
  const traducidos = new Set();   // nodos de texto cambiados (para volver al español)
  const atributosCambiados = [];  // [elemento, atributo, original]

  const normal = s => s.replace(/\s+/g, ' ').trim();

  function enZona(nodo) {
    if (todo) return true;
    const el = nodo.nodeType === 1 ? nodo : nodo.parentElement;
    return !!(el && el.closest(ZONAS));
  }

  function traducirTexto(nodo) {
    if (nodo.__es !== undefined) return;
    const clave = normal(nodo.nodeValue);
    if (!clave || !Object.prototype.hasOwnProperty.call(EN, clave)) return;
    const original = nodo.nodeValue;
    const inicio = original.match(/^\s*/)[0];
    const fin = original.match(/\s*$/)[0];
    nodo.__es = original;
    nodo.nodeValue = inicio + EN[clave] + fin;
    traducidos.add(nodo);
  }

  function traducirAtributos(el) {
    ATRIBUTOS.forEach(a => {
      const v = el.getAttribute(a);
      if (v === null) return;
      const clave = normal(v);
      if (!Object.prototype.hasOwnProperty.call(EN, clave)) return;
      if (el['__es_' + a] !== undefined) return;
      el['__es_' + a] = v;
      el.setAttribute(a, EN[clave]);
      atributosCambiados.push([el, a, v]);
    });
  }

  function traducirArbol(raiz) {
    if (raiz.nodeType === 3) {
      if (enZona(raiz)) traducirTexto(raiz);
      return;
    }
    if (raiz.nodeType !== 1 || raiz.closest('script,style')) return;
    if (enZona(raiz)) traducirAtributos(raiz);
    raiz.querySelectorAll('*').forEach(el => {
      if (el.matches('script,style')) return;
      if (enZona(el)) traducirAtributos(el);
    });
    const recorrido = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = recorrido.nextNode())) {
      if (n.parentElement && n.parentElement.closest('script,style')) continue;
      if (enZona(n)) traducirTexto(n);
    }
  }

  function volverAlEspanol() {
    traducidos.forEach(n => { n.nodeValue = n.__es; delete n.__es; });
    traducidos.clear();
    atributosCambiados.forEach(([el, a, v]) => { el.setAttribute(a, v); delete el['__es_' + a]; });
    atributosCambiados.length = 0;
  }

  // Título de la pestaña del navegador: entero o por partes separadas por
  // " — " (p. ej. "Proyectos — in_SITE").
  let tituloEs = null;
  function traducirTitulo() {
    if (idioma === 'en' && tituloEs === null) {
      const clave = normal(document.title);
      const en = EN[clave] || clave.split(' — ').map(p => EN[p] || p).join(' — ');
      if (en !== clave) { tituloEs = document.title; document.title = en; }
    } else if (idioma === 'es' && tituloEs !== null) {
      document.title = tituloEs; tituloEs = null;
    }
  }

  /* ---------- Links: el idioma viaja en la dirección ---------- */
  function conIdioma(href) {
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return href;
    let url;
    try { url = new URL(href, location.href); } catch (e) { return href; }
    if (url.origin !== location.origin) return href;
    if (idioma === 'en') url.searchParams.set('lang', 'en');
    else url.searchParams.delete('lang');
    // Devuelve la ruta relativa al sitio (mismo origen).
    return url.pathname + url.search + url.hash;
  }

  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target === '_blank') return;
    const nuevo = conIdioma(a.getAttribute('href'));
    if (nuevo !== a.getAttribute('href')) a.setAttribute('href', nuevo);
  }, true);

  function actualizarDireccion() {
    const url = new URL(location.href);
    if (idioma === 'en') url.searchParams.set('lang', 'en');
    else url.searchParams.delete('lang');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }

  /* ---------- Botón ES / EN ---------- */
  function pintarBotones() {
    document.querySelectorAll('.lang-pill, .rc-lang-pill').forEach(b => {
      b.textContent = idioma.toUpperCase();
      b.title = TITULO_BOTON[idioma];
      b.setAttribute('aria-label', TITULO_BOTON[idioma]);
      b.style.cursor = 'pointer';
    });
  }

  function aplicar() {
    document.documentElement.lang = idioma;
    if (idioma === 'en') traducirArbol(document.body);
    else volverAlEspanol();
    traducirTitulo();
    pintarBotones();
  }

  function cambiar(nuevo) {
    if (nuevo === idioma) return;
    idioma = nuevo;
    aplicar();
    actualizarDireccion();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.lang-pill, .rc-lang-pill');
    if (b) cambiar(idioma === 'es' ? 'en' : 'es');
  });

  // Contenido que aparece después (JS de cada módulo, buscador)
  new MutationObserver(cambios => {
    if (idioma !== 'en') return;
    cambios.forEach(c => {
      if (c.type === 'characterData') {
        // Un texto que el propio JS cambió: se vuelve a evaluar.
        if (c.target.__es !== undefined && c.target.nodeValue !== c.oldValue) {
          delete c.target.__es;
          traducidos.delete(c.target);
          if (enZona(c.target)) traducirTexto(c.target);
        }
      } else {
        c.addedNodes.forEach(traducirArbol);
      }
    });
  }).observe(document.body, { childList: true, subtree: true, characterData: true, characterDataOldValue: true });

  aplicar();

  // Para otros scripts del sitio (p. ej. el buscador, que navega con
  // location.href en vez de un link).
  window.raumlabIdioma = {
    get actual() { return idioma; },
    url: conIdioma
  };
})();
