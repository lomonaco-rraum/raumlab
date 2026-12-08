/* ================= Idiomas =================
   El sitio está escrito en español; este archivo lo traduce sin duplicar
   páginas. Funciona por texto: cada texto visible (y algunos atributos:
   title, aria-label, placeholder) se busca en el diccionario del idioma
   elegido (EN abajo), usando el texto en español como clave (con los
   espacios normalizados). Si un texto no está en el diccionario, queda en
   español: si se cambia un texto en el HTML, hay que actualizar también su
   clave acá, en cada idioma.

   El botón del encabezado (ES / EN) despliega un menú con los idiomas
   disponibles (ver TRADUCCIONES más abajo).

   El idioma elegido NO se guarda en el navegador (criterio del sitio): viaja
   en la dirección, ?lang=en, y se agrega a los links internos al navegar.
   Sin ?lang= la página arranca en español.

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

  /* ---------- Idiomas disponibles ----------
     Para sumar uno (p. ej. portugués): escribir su diccionario como el de
     EN y agregarlo acá. El menú lo muestra solo cuando existe. */
  const TRADUCCIONES = { en: EN };
  const NOMBRES = { es: 'Español', en: 'English', pt: 'Português' };
  const IDIOMAS = ['es'].concat(Object.keys(TRADUCCIONES));

  /* ---------- Estado ---------- */
  const params = new URLSearchParams(location.search);
  let idioma = TRADUCCIONES[params.get('lang')] ? params.get('lang') : 'es';
  const todo = document.body && document.body.hasAttribute('data-idioma-todo');
  const traducidos = new Set();   // nodos de texto cambiados (para volver al español)
  const atributosCambiados = [];  // [elemento, atributo, original]
  const tiene = (d, k) => Object.prototype.hasOwnProperty.call(d, k);

  const normal = s => s.replace(/\s+/g, ' ').trim();

  function enZona(nodo) {
    if (todo) return true;
    const el = nodo.nodeType === 1 ? nodo : nodo.parentElement;
    if (el && el.closest('.rl-idioma-menu')) return false;
    return !!(el && el.closest(ZONAS));
  }

  function traducirTexto(nodo) {
    const d = TRADUCCIONES[idioma];
    if (!d || nodo.__es !== undefined) return;
    if (nodo.parentElement && nodo.parentElement.closest('.rl-idioma-menu')) return;
    const clave = normal(nodo.nodeValue);
    if (!clave || !tiene(d, clave)) return;
    const original = nodo.nodeValue;
    const inicio = original.match(/^\s*/)[0];
    const fin = original.match(/\s*$/)[0];
    nodo.__es = original;
    nodo.nodeValue = nodo.__puesto = inicio + d[clave] + fin;
    traducidos.add(nodo);
  }

  function traducirAtributos(el) {
    const d = TRADUCCIONES[idioma];
    if (!d) return;
    ATRIBUTOS.forEach(a => {
      const v = el.getAttribute(a);
      if (v === null || el['__es_' + a] !== undefined) return;
      const clave = normal(v);
      if (!tiene(d, clave)) return;
      el['__es_' + a] = v;
      el.setAttribute(a, d[clave]);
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
    traducidos.forEach(n => { n.nodeValue = n.__es; delete n.__es; delete n.__puesto; });
    traducidos.clear();
    atributosCambiados.forEach(([el, a, v]) => { el.setAttribute(a, v); delete el['__es_' + a]; });
    atributosCambiados.length = 0;
  }

  // Título de la pestaña del navegador: entero o por partes separadas por
  // " — " (p. ej. "Proyectos — in_SITE").
  let tituloEs = null;
  function traducirTitulo() {
    if (tituloEs !== null) { document.title = tituloEs; tituloEs = null; }
    const d = TRADUCCIONES[idioma];
    if (!d) return;
    const clave = normal(document.title);
    const t = d[clave] || clave.split(' — ').map(p => d[p] || p).join(' — ');
    if (t !== clave) { tituloEs = document.title; document.title = t; }
  }

  /* ---------- Links: el idioma viaja en la dirección ---------- */
  function conIdioma(href) {
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return href;
    let url;
    try { url = new URL(href, location.href); } catch (e) { return href; }
    if (url.origin !== location.origin) return href;
    if (idioma !== 'es') url.searchParams.set('lang', idioma);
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
    if (idioma !== 'es') url.searchParams.set('lang', idioma);
    else url.searchParams.delete('lang');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }

  /* ---------- Menú desplegable de idiomas ----------
     El botón muestra el idioma actual con una flechita; al tocarlo se
     despliega la lista con los nombres de cada idioma en su propia lengua.
     Sin caja: solo el fondo de la página, para tapar lo que haya debajo. */
  const estilo = document.createElement('style');
  estilo.textContent =
    '.lang-pill,.rc-lang-pill{cursor:pointer;display:inline-flex;align-items:center;gap:5px}' +
    '.rl-idioma-flecha{width:8px;height:8px;opacity:.7;transition:transform .15s}' +
    '[aria-expanded="true"] .rl-idioma-flecha{transform:rotate(180deg)}' +
    '.rl-idioma-menu{position:fixed;z-index:10000;margin:0;padding:4px 0;list-style:none;background:var(--bg-navy,#141414)}' +
    '.rl-idioma-menu[hidden]{display:none}' +
    '.rl-idioma-menu button{display:block;width:100%;background:none;border:none;color:var(--text-color,#fff);' +
      'font-family:var(--font-geist,sans-serif);font-size:.75rem;letter-spacing:.06em;text-align:right;' +
      'padding:7px 10px;cursor:pointer;opacity:.55;white-space:nowrap}' +
    '.rl-idioma-menu button:hover,.rl-idioma-menu button:focus-visible,.rl-idioma-menu button[aria-current="true"]{opacity:1}' +
    // Sin recuadro de foco (criterio: nada de cajas); con teclado, subrayado.
    '.rl-idioma-menu button:focus{outline:none}' +
    '.rl-idioma-menu button:focus-visible{text-decoration:underline;text-underline-offset:3px}';
  document.head.appendChild(estilo);

  const FLECHA = '<svg class="rl-idioma-flecha" viewBox="0 0 10 10" aria-hidden="true"><polyline points="1.5,3.5 5,7 8.5,3.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

  const menu = document.createElement('ul');
  menu.className = 'rl-idioma-menu';
  menu.id = 'rl-idioma-menu';
  menu.hidden = true;
  IDIOMAS.forEach(c => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.lang = c;
    b.dataset.idioma = c;
    b.textContent = NOMBRES[c] || c.toUpperCase();
    li.appendChild(b);
    menu.appendChild(li);
  });
  document.body.appendChild(menu);
  let botonAbierto = null;

  function ubicarMenu(boton) {
    const r = boton.getBoundingClientRect();
    menu.style.top = (r.bottom + 4) + 'px';
    menu.style.right = Math.max(8, document.documentElement.clientWidth - r.right) + 'px';
  }

  function abrirMenu(boton) {
    ubicarMenu(boton);
    menu.hidden = false;
    botonAbierto = boton;
    boton.setAttribute('aria-expanded', 'true');
  }

  function cerrarMenu(devolverFoco) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (botonAbierto) {
      botonAbierto.setAttribute('aria-expanded', 'false');
      if (devolverFoco) botonAbierto.focus({ preventScroll: true });
    }
    botonAbierto = null;
  }

  function pintarBotones() {
    document.querySelectorAll('.lang-pill, .rc-lang-pill').forEach(b => {
      b.innerHTML = idioma.toUpperCase() + FLECHA;
      b.title = 'Idioma / Language';
      b.setAttribute('aria-label', 'Idioma / Language: ' + NOMBRES[idioma]);
      b.setAttribute('aria-haspopup', 'true');
      b.setAttribute('aria-controls', 'rl-idioma-menu');
      if (!b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false');
    });
    menu.querySelectorAll('button').forEach(b => {
      b.setAttribute('aria-current', b.dataset.idioma === idioma ? 'true' : 'false');
    });
  }

  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const opcion = e.target.closest('.rl-idioma-menu button');
    if (opcion) { cerrarMenu(true); cambiar(opcion.dataset.idioma); return; }
    const b = e.target.closest('.lang-pill, .rc-lang-pill');
    if (b) { menu.hidden ? abrirMenu(b) : cerrarMenu(false); return; }
    cerrarMenu(false);
  });
  document.addEventListener('keydown', e => {
    if (menu.hidden) return;
    if (e.key === 'Escape') { cerrarMenu(true); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const ops = [...menu.querySelectorAll('button')];
      const i = ops.indexOf(document.activeElement);
      const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + ops.length) % ops.length;
      ops[j].focus();
    }
  });
  // Si la ventana cambia de tamaño o se desplaza, el menú sigue al botón.
  const reubicar = () => { if (botonAbierto) ubicarMenu(botonAbierto); };
  window.addEventListener('resize', reubicar);
  window.addEventListener('scroll', reubicar, true);

  /* ---------- Aplicar ---------- */
  // Contenido que aparece después (JS de cada módulo, buscador). Los cambios
  // que hace este mismo archivo se descartan con takeRecords().
  const observador = new MutationObserver(cambios => {
    if (idioma === 'es') return;
    cambios.forEach(c => {
      if (c.type === 'characterData') {
        // Un texto traducido que el propio JS del módulo cambió después:
        // se olvida el original y se vuelve a evaluar.
        const n = c.target;
        if (n.__es !== undefined && n.nodeValue !== n.__puesto) {
          delete n.__es; delete n.__puesto;
          traducidos.delete(n);
          if (enZona(n)) traducirTexto(n);
        }
      } else {
        c.addedNodes.forEach(traducirArbol);
      }
    });
    observador.takeRecords();
  });

  function aplicar() {
    document.documentElement.lang = idioma;
    volverAlEspanol();
    if (idioma !== 'es') traducirArbol(document.body);
    traducirTitulo();
    pintarBotones();
    observador.takeRecords();
  }

  function cambiar(nuevo) {
    if (nuevo === idioma || IDIOMAS.indexOf(nuevo) === -1) return;
    idioma = nuevo;
    aplicar();
    actualizarDireccion();
  }

  aplicar();
  observador.observe(document.body, { childList: true, subtree: true, characterData: true });

  // Para otros scripts del sitio (p. ej. el buscador, que navega con
  // location.href en vez de un link).
  window.raumlabIdioma = {
    get actual() { return idioma; },
    url: conIdioma
  };
})();
