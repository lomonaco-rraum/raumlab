/* ================= Recorrido =================
   Recorrido virtual: varios panoramas enlazados por puntos ("ir a" otro
   panorama, o "información": título, texto e imagen opcional), con un plano
   opcional donde se ubica cada panorama.

   Se carga después de espacio-inm.js y usa sus globales (THREE, PANOLENS,
   JSZip, pausarVisor/reanudarVisor, ORIENTATION_VECTORS).

   Nada se guarda en el navegador: "Guardar" descarga un archivo .inm
   (formato propio; por dentro es un ZIP con recorrido.json + las imágenes)
   y "Abrir" lee ese mismo archivo.

   Los puntos NO son Infospots de Panolens: son sprites propios en la
   escena (no en el panorama) y el toque se detecta a mano proyectando
   cada punto a la pantalla. Así el modo Editar puede distinguir "tocar un
   punto" de "tocar el lugar donde va un punto nuevo" sin pelear con el
   manejo de clics interno de Panolens. */
(function () {
  'use strict';

  const FORMATO = 'espacio_INM-recorrido';
  const DIST_PUNTO = 1000;   // radio donde se dibujan los puntos (la esfera de Panolens mide 5000)
  const TAM_PUNTO = 80;      // tamaño del sprite a esa distancia (~4,5° de campo)
  const RADIO_TOQUE = 24;    // px alrededor de un punto que cuentan como tocarlo

  /* ---------- Estado ---------- */
  const rec = {
    nombre: '',
    inicio: null,
    plano: null,      // { blob, url, ext }
    panoramas: []     // { id, nombre, blob, url, ext, plano:{x,y}|null, vista:[x,y,z]|null, puntos:[] }
  };
  let modo = 'editar';        // 'editar' | 'recorrer'
  let actualId = null;        // panorama en el visor (y elegido en la lista)
  let puntoSelId = null;      // punto elegido para editar
  let armado = null;          // null | 'nuevo' | 'mover': el próximo toque en el visor ubica un punto
  let sucio = false;          // hay cambios sin guardar
  const objetos = new Map();  // id de panorama → PANOLENS.ImagePanorama

  let contadorId = 0;
  const nuevoId = pre => pre + Date.now().toString(36) + (contadorId++).toString(36);
  const $ = id => document.getElementById(id);

  function cambio() {
    sucio = true;
    $('rec-guardar').disabled = rec.panoramas.length === 0;
  }

  function estado(msg) {
    $('status-recorrido').textContent = msg || '';
  }

  const panoramaDe = id => rec.panoramas.find(p => p.id === id) || null;
  const actual = () => panoramaDe(actualId);
  const puntoSel = () => {
    const p = actual();
    return p ? p.puntos.find(pt => pt.id === puntoSelId) || null : null;
  };

  function extDe(nombre, tipo) {
    const m = /\.([a-z0-9]+)$/i.exec(nombre || '');
    if (m) return m[1].toLowerCase();
    if (tipo === 'image/png') return 'png';
    if (tipo === 'image/webp') return 'webp';
    return 'jpg';
  }

  function medidas(url) {
    return new Promise((ok, mal) => {
      const img = new Image();
      img.onload = () => ok({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => mal(new Error('No se pudo leer la imagen'));
      img.src = url;
    });
  }

  /* ---------- Visor ---------- */
  const cont = $('viewer-recorrido');
  const visor = new PANOLENS.Viewer({
    container: cont,
    autoHideInfospot: true,
    controlBar: true,
    enableFullscreen: true
  });
  visor.renderer.setClearColor(0xffffff, 1);
  pausarVisor(visor);

  // Los overlays (etiqueta, plano chico, ficha) se escribieron en el HTML
  // dentro del contenedor; Panolens agrega su canvas al final. Se vuelven a
  // poner al final para que queden encima del canvas.
  ['rec-etiqueta', 'rec-minimapa', 'rec-ficha'].forEach(id => cont.appendChild($(id)));

  // Mismo 16:9 forzado que los otros visores (ver el ResizeObserver de
  // espacio-inm.js y por qué hace falta llamar a onWindowResize()).
  let frameResize = null;
  new ResizeObserver(() => {
    if (frameResize !== null) return;
    frameResize = requestAnimationFrame(() => {
      frameResize = null;
      const w = cont.clientWidth;
      if (w <= 0) return;
      const alto = Math.round(w * 9 / 16);
      if (cont.clientHeight !== alto && !document.fullscreenElement) cont.style.height = alto + 'px';
      visor.onWindowResize();
      dibujarPuntos();
    });
  }).observe(cont);

  // Solo corre su loop de render mientras la pestaña Recorrido está activa
  // (mismo criterio que los demás visores del módulo). wireSwitcher de
  // espacio-inm.js ya registró su propio clic antes que este.
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.mode === 'mode-recorrido') reanudarVisor(visor);
      else pausarVisor(visor);
    });
  });
  if ($('mode-recorrido').classList.contains('active')) reanudarVisor(visor);

  /* ---------- Dibujo de los puntos ---------- */
  function texturaPunto(tipo, elegido) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const fondo = elegido ? '#ffffff' : 'rgba(20,20,20,0.78)';
    const trazo = elegido ? '#141414' : '#ffffff';
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.fillStyle = fondo;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = elegido ? '#141414' : '#ffffff';
    g.stroke();
    g.strokeStyle = trazo;
    g.fillStyle = trazo;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (tipo === 'ir') {
      // Flecha hacia arriba ("avanzar")
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(40, 72); g.lineTo(64, 46); g.lineTo(88, 72);
      g.stroke();
      g.beginPath();
      g.moveTo(64, 48); g.lineTo(64, 90);
      g.stroke();
    } else {
      // "i" de información
      g.beginPath();
      g.arc(64, 40, 7, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 11;
      g.beginPath();
      g.moveTo(64, 58); g.lineTo(64, 92);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.minFilter = THREE.LinearFilter;
    return t;
  }
  const TEXTURAS = {
    ir: texturaPunto('ir', false),
    irSel: texturaPunto('ir', true),
    info: texturaPunto('info', false),
    infoSel: texturaPunto('info', true)
  };

  const grupo = new THREE.Group();
  visor.scene.add(grupo);

  function dibujarPuntos() {
    while (grupo.children.length) {
      const s = grupo.children.pop();
      s.material.dispose();
    }
    const p = actual();
    if (!p) return;
    p.puntos.forEach(pt => {
      const sel = modo === 'editar' && pt.id === puntoSelId;
      const mat = new THREE.SpriteMaterial({
        map: TEXTURAS[pt.tipo + (sel ? 'Sel' : '')],
        depthTest: false,
        transparent: true
      });
      const s = new THREE.Sprite(mat);
      s.position.set(pt.dir[0], pt.dir[1], pt.dir[2]).multiplyScalar(DIST_PUNTO);
      const tam = window.matchMedia('(max-width: 900px)').matches ? TAM_PUNTO * 1.6 : TAM_PUNTO;
      s.scale.set(tam, tam, 1);
      s.renderOrder = 10;
      s.userData.punto = pt;
      grupo.add(s);
    });
  }

  /* ---------- Toques en el visor ---------- */
  const canvas = visor.renderer.domElement;

  function direccionEn(x, y) {
    const r = canvas.getBoundingClientRect();
    const v = new THREE.Vector3(
      ((x - r.left) / r.width) * 2 - 1,
      -((y - r.top) / r.height) * 2 + 1,
      0.5
    ).unproject(visor.camera);
    return v.sub(visor.camera.position).normalize();
  }

  function puntoEn(x, y) {
    const r = canvas.getBoundingClientRect();
    const mira = visor.camera.getWorldDirection(new THREE.Vector3());
    let mejor = null, dMin = RADIO_TOQUE;
    grupo.children.forEach(s => {
      if (s.position.clone().normalize().dot(mira) <= 0) return; // detrás
      const v = s.position.clone().project(visor.camera);
      const px = r.left + (v.x + 1) / 2 * r.width;
      const py = r.top + (1 - v.y) / 2 * r.height;
      const d = Math.hypot(px - x, py - y);
      if (d < dMin) { dMin = d; mejor = { punto: s.userData.punto, px: px - r.left, py: py - r.top }; }
    });
    return mejor;
  }

  let inicioToque = null;
  canvas.addEventListener('pointerdown', e => {
    inicioToque = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  canvas.addEventListener('pointerup', e => {
    if (!inicioToque) return;
    const mov = Math.hypot(e.clientX - inicioToque.x, e.clientY - inicioToque.y);
    const dur = Date.now() - inicioToque.t;
    inicioToque = null;
    if (mov > 6 || dur > 600) return; // fue un arrastre para mirar, no un toque
    alTocar(e.clientX, e.clientY);
  });

  function alTocar(x, y) {
    const p = actual();
    if (!p) return;

    if (modo === 'editar' && armado) {
      const dir = direccionEn(x, y).toArray().map(n => +n.toFixed(5));
      if (armado === 'mover' && puntoSel()) {
        puntoSel().dir = dir;
      } else {
        const hayOtros = rec.panoramas.length > 1;
        const pt = {
          id: nuevoId('pt'),
          tipo: hayOtros ? 'ir' : 'info',
          dir,
          destino: null,
          titulo: '',
          texto: '',
          imagen: null
        };
        p.puntos.push(pt);
        puntoSelId = pt.id;
      }
      armado = null;
      cambio();
      dibujarPuntos();
      pintarDerecha();
      return;
    }

    const hit = puntoEn(x, y);
    if (modo === 'editar') {
      puntoSelId = hit ? hit.punto.id : null;
      dibujarPuntos();
      pintarDerecha();
      return;
    }

    // Recorrer
    if (!hit) return;
    const pt = hit.punto;
    if (pt.tipo === 'ir') {
      if (pt.destino && panoramaDe(pt.destino)) irA(pt.destino);
    } else {
      mostrarFicha(pt);
    }
  }

  // Etiqueta al pasar por encima de un punto (escritorio)
  canvas.addEventListener('pointermove', e => {
    if (inicioToque || e.pointerType === 'touch') return;
    const hit = actual() ? puntoEn(e.clientX, e.clientY) : null;
    const et = $('rec-etiqueta');
    cont.classList.toggle('rec-sobre-punto', !!hit && !armado);
    if (!hit) { et.hidden = true; return; }
    const pt = hit.punto;
    let texto;
    if (pt.tipo === 'ir') {
      const d = panoramaDe(pt.destino);
      texto = d ? '→ ' + d.nombre : 'Sin destino';
    } else {
      texto = pt.titulo || 'Información';
    }
    et.textContent = texto;
    et.style.left = hit.px + 'px';
    et.style.top = hit.py + 'px';
    et.hidden = false;
  });
  canvas.addEventListener('pointerleave', () => {
    $('rec-etiqueta').hidden = true;
    cont.classList.remove('rec-sobre-punto');
  });

  /* ---------- Navegación entre panoramas ---------- */
  // tweenControlCenter de Panolens (leído en panolens.min.js) espera un
  // PUNTO sobre la esfera del panorama, no una dirección: invierte la x
  // (la esfera está espejada) y le suma la distancia panorama–cámara. Con
  // un vector de largo 1 esa suma pesa y el giro queda corrido (pedir
  // "derecha" daba 45°). Por eso: x invertida y llevado al radio de la
  // esfera (5000), donde la posición de la cámara no influye.
  function mirarHacia(dir) {
    const d = dir.clone().normalize();
    visor.tweenControlCenter(new THREE.Vector3(-d.x, d.y, d.z).multiplyScalar(5000), 0);
  }

  function objetoDe(p) {
    let o = objetos.get(p.id);
    if (!o) {
      o = new PANOLENS.ImagePanorama(p.url);
      o.addEventListener('enter', () => {
        const pp = panoramaDe(p.id);
        mirarHacia(pp && pp.vista ? new THREE.Vector3().fromArray(pp.vista) : new THREE.Vector3(0, 0, -1));
      });
      objetos.set(p.id, o);
      visor.add(o);
    }
    return o;
  }

  function quitarObjeto(id) {
    const o = objetos.get(id);
    if (!o) return;
    visor.remove(o);
    if (o.dispose) o.dispose();
    objetos.delete(id);
  }

  function irA(id) {
    const p = panoramaDe(id);
    if (!p) return;
    actualId = id;
    puntoSelId = null;
    armado = null;
    cerrarFicha();
    visor.setPanorama(objetoDe(p));
    dibujarPuntos();
    pintarTodo();
  }

  /* ---------- Ficha de información (modo Recorrer) ---------- */
  function mostrarFicha(pt) {
    $('rec-ficha-titulo').textContent = pt.titulo || '';
    $('rec-ficha-titulo').hidden = !pt.titulo;
    $('rec-ficha-texto').textContent = pt.texto || '';
    const img = $('rec-ficha-imagen');
    if (pt.imagen) { img.src = pt.imagen.url; img.hidden = false; }
    else { img.removeAttribute('src'); img.hidden = true; }
    $('rec-ficha').hidden = false;
    $('rec-ficha').scrollTop = 0;
  }
  function cerrarFicha() { $('rec-ficha').hidden = true; }
  $('rec-ficha-cerrar').addEventListener('click', cerrarFicha);

  /* ---------- Plano ---------- */
  function construirPlano(destino, interactivo) {
    destino.innerHTML = '';
    if (!rec.plano) return;
    const marco = document.createElement('div');
    marco.className = 'rec-plano-marco';
    const img = document.createElement('img');
    img.src = rec.plano.url;
    img.alt = 'Plano del recorrido';
    img.draggable = false;
    marco.appendChild(img);

    rec.panoramas.forEach(p => {
      if (!p.plano) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rec-plano-punto' + (p.id === actualId ? ' active' : '');
      b.style.left = (p.plano.x * 100) + '%';
      b.style.top = (p.plano.y * 100) + '%';
      b.title = p.nombre;
      b.setAttribute('aria-label', p.nombre);
      b.addEventListener('click', e => {
        e.stopPropagation();
        irA(p.id);
      });
      marco.appendChild(b);
    });

    // Editar: tocar el plano ubica ahí el panorama elegido.
    if (interactivo) {
      marco.addEventListener('click', e => {
        const p = actual();
        if (modo !== 'editar' || !p) return;
        const r = img.getBoundingClientRect();
        p.plano = {
          x: +Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)).toFixed(4),
          y: +Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)).toFixed(4)
        };
        estado('');
        cambio();
        pintarPlanos();
        pintarLista();
      });
    } else {
      marco.style.cursor = 'default';
    }
    destino.appendChild(marco);
  }

  function pintarPlanos() {
    construirPlano($('rec-plano'), true);
    const mini = $('rec-minimapa');
    construirPlano(mini, false);
    mini.hidden = !(modo === 'recorrer' && rec.plano && rec.panoramas.some(p => p.plano));
    $('rec-plano-quitar').disabled = !rec.plano;
    $('rec-plano-cargar').textContent = rec.plano ? 'Cambiar plano' : 'Cargar plano';
  }

  $('rec-plano-cargar').addEventListener('click', () => $('rec-plano-input').click());
  $('rec-plano-input').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (rec.plano) URL.revokeObjectURL(rec.plano.url);
    rec.plano = { blob: f, url: URL.createObjectURL(f), ext: extDe(f.name, f.type) };
    cambio();
    pintarPlanos();
    estado(actual() ? 'Tocá el plano donde fue tomado «' + actual().nombre + '».' : '');
  });
  $('rec-plano-quitar').addEventListener('click', () => {
    if (!rec.plano) return;
    if (!confirm('¿Quitar el plano? Se pierde también la ubicación de los panoramas sobre él.')) return;
    URL.revokeObjectURL(rec.plano.url);
    rec.plano = null;
    rec.panoramas.forEach(p => { p.plano = null; });
    cambio();
    pintarPlanos();
    pintarLista();
  });

  /* ---------- Lista de panoramas ---------- */
  function pintarLista() {
    const lista = $('rec-lista');
    lista.innerHTML = '';
    rec.panoramas.forEach(p => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rec-item' + (p.id === actualId ? ' active' : '');
      const n = document.createElement('span');
      n.className = 'rec-item-nombre';
      n.textContent = p.nombre;
      b.appendChild(n);
      const marcas = [];
      if (p.id === rec.inicio) marcas.push('inicio');
      if (modo === 'editar' && rec.plano && !p.plano) marcas.push('sin plano');
      if (marcas.length) {
        const m = document.createElement('span');
        m.className = 'rec-item-marca';
        m.textContent = marcas.join(' · ');
        b.appendChild(m);
      }
      b.addEventListener('click', () => irA(p.id));
      lista.appendChild(b);
    });
  }

  $('rec-agregar').addEventListener('click', () => $('rec-agregar-input').click());
  $('rec-agregar-input').addEventListener('change', async e => {
    const archivos = Array.from(e.target.files);
    e.target.value = '';
    const rechazados = [];
    let primero = null;
    for (const f of archivos) {
      const url = URL.createObjectURL(f);
      let m;
      try { m = await medidas(url); } catch (err) { m = null; }
      if (!m || Math.abs(m.w / m.h - 2) > 0.02) {
        URL.revokeObjectURL(url);
        rechazados.push(f.name);
        continue;
      }
      const p = {
        id: nuevoId('pa'),
        nombre: f.name.replace(/\.[^.]+$/, ''),
        blob: f,
        url,
        ext: extDe(f.name, f.type),
        plano: null,
        vista: null,
        puntos: []
      };
      rec.panoramas.push(p);
      if (!rec.inicio) rec.inicio = p.id;
      if (!primero) primero = p.id;
    }
    if (primero) {
      cambio();
      irA(primero);
    }
    estado(rechazados.length
      ? 'No se agregaron (no son equirectangulares 2:1): ' + rechazados.join(', ')
      : '');
  });

  /* ---------- Columna derecha ---------- */
  // Desplegable con la lista de panoramas (mismo componente .picker del
  // resto del módulo). Abrir/cerrar la lista ya lo conecta wirePicker() de
  // espacio-inm.js al cargar; acá solo se rellenan las opciones, que
  // cambian con cada panorama agregado o renombrado.
  // Si la lista no entra debajo del botón (la columna derecha tiene alto
  // fijo en escritorio), se abre hacia arriba. Corre después del clic de
  // wirePicker(), que es el que la muestra.
  ['rec-picker-pano', 'rec-picker-destino'].forEach(id => {
    const picker = $(id);
    picker.querySelector('.picker-boton').addEventListener('click', () => {
      const lista = picker.querySelector('.picker-lista');
      picker.classList.remove('rec-hacia-arriba');
      if (lista.hidden) return;
      const riel = picker.closest('.rail-derecho').getBoundingClientRect();
      const fondo = Math.min(riel.bottom, window.innerHeight);
      if (lista.getBoundingClientRect().bottom > fondo) picker.classList.add('rec-hacia-arriba');
    });
  });

  function llenarPicker(picker, panoramas, valor, vacio, alElegir) {
    const elegido = panoramas.find(o => o.id === valor);
    picker.querySelector('.picker-boton-label').textContent = elegido ? elegido.nombre : vacio;
    const lista = picker.querySelector('.picker-lista');
    lista.innerHTML = '';
    panoramas.forEach(o => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'picker-opcion' + (o.id === valor ? ' active' : '');
      b.setAttribute('role', 'option');
      b.textContent = o.nombre;
      b.addEventListener('click', () => {
        lista.hidden = true;
        picker.querySelector('.picker-boton').setAttribute('aria-expanded', 'false');
        if (o.id !== valor) alElegir(o.id);
      });
      li.appendChild(b);
      lista.appendChild(li);
    });
  }

  function pintarDerecha() {
    const p = actual();
    const editar = modo === 'editar';
    $('rec-vacio').hidden = !(editar && !p);
    $('rec-panel-pano').hidden = !(editar && p);
    $('rec-panel-puntos').hidden = !(editar && p);
    $('rec-panel-recorrer').hidden = !(!editar && p);
    cont.classList.toggle('rec-armando', !!armado);

    if (!p) return;

    if (!editar) {
      $('rec-actual').textContent = p.nombre;
      return;
    }

    llenarPicker($('rec-picker-pano'), rec.panoramas, p.id, '', irA);

    const nombre = $('rec-pano-nombre');
    if (document.activeElement !== nombre) nombre.value = p.nombre;
    const esInicio = rec.inicio === p.id;
    $('rec-inicio').disabled = esInicio;
    $('rec-inicio').textContent = esInicio ? 'El recorrido empieza acá' : 'Empezar el recorrido acá';
    $('rec-vista').textContent = p.vista ? 'Usar esta vista al entrar ✓' : 'Usar esta vista al entrar';

    const ayuda = $('rec-ayuda-punto');
    if (armado === 'nuevo') ayuda.textContent = 'Tocá el panorama donde va el punto.';
    else if (armado === 'mover') ayuda.textContent = 'Tocá el nuevo lugar del punto.';
    else if (!p.puntos.length) ayuda.textContent = 'Este panorama todavía no tiene puntos.';
    else if (!puntoSelId) ayuda.textContent = 'Tocá un punto para editarlo.';
    else ayuda.textContent = '';
    $('rec-agregar-punto').textContent = armado === 'nuevo' ? 'Cancelar' : '+ Agregar punto';

    const pt = puntoSel();
    $('rec-punto').hidden = !pt;
    if (!pt) return;

    document.querySelectorAll('.rec-tipos .orient-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tipo === pt.tipo);
    });
    $('rec-punto-ir').hidden = pt.tipo !== 'ir';
    $('rec-punto-info').hidden = pt.tipo !== 'info';
    $('rec-mover-punto').textContent = armado === 'mover' ? 'Cancelar' : 'Reubicar punto';

    if (pt.tipo === 'ir') {
      const otros = rec.panoramas.filter(o => o.id !== p.id);
      $('rec-picker-destino').hidden = !otros.length;
      $('rec-sin-destinos').hidden = !!otros.length;
      llenarPicker($('rec-picker-destino'), otros, pt.destino, 'Elegir destino', id => {
        pt.destino = id;
        cambio();
        pintarDerecha();
      });
    } else {
      const t = $('rec-titulo'), x = $('rec-texto');
      if (document.activeElement !== t) t.value = pt.titulo;
      if (document.activeElement !== x) x.value = pt.texto;
      const btn = $('rec-imagen-btn');
      btn.innerHTML = '';
      if (pt.imagen) {
        const im = document.createElement('img');
        im.src = pt.imagen.url;
        im.alt = 'miniatura';
        btn.appendChild(im);
      } else {
        btn.textContent = '+';
      }
      $('rec-imagen-quitar').hidden = !pt.imagen;
    }
  }

  function pintarTodo() {
    pintarLista();
    pintarPlanos();
    pintarDerecha();
    $('rec-nombre').value = rec.nombre;
    $('rec-guardar').disabled = rec.panoramas.length === 0;
  }

  $('rec-nombre').addEventListener('input', e => { rec.nombre = e.target.value; cambio(); });

  $('rec-pano-nombre').addEventListener('input', e => {
    const p = actual();
    if (!p) return;
    p.nombre = e.target.value;
    cambio();
    pintarLista();
    pintarPlanos();
  });
  $('rec-pano-nombre').addEventListener('blur', e => {
    const p = actual();
    if (p && !p.nombre.trim()) { p.nombre = 'Panorama'; e.target.value = p.nombre; pintarLista(); }
  });

  $('rec-vista').addEventListener('click', () => {
    const p = actual();
    if (!p) return;
    p.vista = visor.camera.getWorldDirection(new THREE.Vector3()).toArray().map(n => +n.toFixed(5));
    cambio();
    pintarDerecha();
  });

  $('rec-inicio').addEventListener('click', () => {
    if (!actual()) return;
    rec.inicio = actualId;
    cambio();
    pintarLista();
    pintarDerecha();
  });

  $('rec-quitar-pano').addEventListener('click', () => {
    const p = actual();
    if (!p) return;
    const enlaces = rec.panoramas.reduce((n, o) => n + o.puntos.filter(pt => pt.destino === p.id).length, 0);
    let msg = '¿Quitar «' + p.nombre + '» del recorrido?';
    if (enlaces) msg += ' Hay ' + enlaces + (enlaces === 1 ? ' punto que lleva' : ' puntos que llevan') + ' a él: quedarán sin destino.';
    if (!confirm(msg)) return;
    rec.panoramas.forEach(o => o.puntos.forEach(pt => { if (pt.destino === p.id) pt.destino = null; }));
    rec.panoramas = rec.panoramas.filter(o => o !== p);
    p.puntos.forEach(pt => { if (pt.imagen) URL.revokeObjectURL(pt.imagen.url); });
    quitarObjeto(p.id);
    URL.revokeObjectURL(p.url);
    if (rec.inicio === p.id) rec.inicio = rec.panoramas.length ? rec.panoramas[0].id : null;
    cambio();
    actualId = null;
    if (rec.panoramas.length) irA(rec.panoramas[0].id);
    else { dibujarPuntos(); pintarTodo(); }
  });

  $('rec-agregar-punto').addEventListener('click', () => {
    armado = armado === 'nuevo' ? null : 'nuevo';
    if (armado) puntoSelId = null;
    dibujarPuntos();
    pintarDerecha();
  });

  document.querySelectorAll('.rec-tipos .orient-btn').forEach(b => {
    b.addEventListener('click', () => {
      const pt = puntoSel();
      if (!pt || pt.tipo === b.dataset.tipo) return;
      pt.tipo = b.dataset.tipo;
      cambio();
      dibujarPuntos();
      pintarDerecha();
    });
  });

  $('rec-titulo').addEventListener('input', e => {
    const pt = puntoSel();
    if (pt) { pt.titulo = e.target.value; cambio(); }
  });
  $('rec-texto').addEventListener('input', e => {
    const pt = puntoSel();
    if (pt) { pt.texto = e.target.value; cambio(); }
  });

  // El clic en #rec-imagen-btn lo maneja el manejador genérico de
  // .file-btn de espacio-inm.js (abre el input de data-target).
  $('rec-imagen-input').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    const pt = puntoSel();
    if (!f || !pt) return;
    if (pt.imagen) URL.revokeObjectURL(pt.imagen.url);
    pt.imagen = { blob: f, url: URL.createObjectURL(f), ext: extDe(f.name, f.type) };
    cambio();
    pintarDerecha();
  });
  $('rec-imagen-quitar').addEventListener('click', () => {
    const pt = puntoSel();
    if (!pt || !pt.imagen) return;
    URL.revokeObjectURL(pt.imagen.url);
    pt.imagen = null;
    cambio();
    pintarDerecha();
  });

  $('rec-mover-punto').addEventListener('click', () => {
    armado = armado === 'mover' ? null : 'mover';
    pintarDerecha();
  });

  $('rec-quitar-punto').addEventListener('click', () => {
    const p = actual(), pt = puntoSel();
    if (!p || !pt) return;
    if (pt.imagen) URL.revokeObjectURL(pt.imagen.url);
    p.puntos = p.puntos.filter(o => o !== pt);
    puntoSelId = null;
    armado = null;
    cambio();
    dibujarPuntos();
    pintarDerecha();
  });

  /* ---------- Editar / Recorrer ---------- */
  document.querySelectorAll('[data-rec-modo]').forEach(b => {
    b.addEventListener('click', () => {
      if (modo === b.dataset.recModo) return;
      modo = b.dataset.recModo;
      document.querySelectorAll('[data-rec-modo]').forEach(o => {
        o.classList.toggle('active', o.dataset.recModo === modo);
      });
      armado = null;
      puntoSelId = null;
      cerrarFicha();
      // Recorrer arranca desde el panorama de inicio, como lo verá otra persona.
      if (modo === 'recorrer' && rec.inicio && rec.inicio !== actualId) irA(rec.inicio);
      else { dibujarPuntos(); pintarTodo(); }
    });
  });

  /* ---------- Nuevo / Guardar / Abrir ---------- */
  function limpiar() {
    rec.panoramas.forEach(p => {
      quitarObjeto(p.id);
      URL.revokeObjectURL(p.url);
      p.puntos.forEach(pt => { if (pt.imagen) URL.revokeObjectURL(pt.imagen.url); });
    });
    if (rec.plano) URL.revokeObjectURL(rec.plano.url);
    rec.nombre = '';
    rec.inicio = null;
    rec.plano = null;
    rec.panoramas = [];
    actualId = null;
    puntoSelId = null;
    armado = null;
    cerrarFicha();
    dibujarPuntos();
  }

  const avisoPerdida = 'El recorrido actual tiene cambios sin guardar y se va a perder. ¿Seguir?';

  $('rec-nuevo').addEventListener('click', () => {
    if (sucio && rec.panoramas.length && !confirm(avisoPerdida)) return;
    limpiar();
    sucio = false;
    pintarTodo();
    estado('');
  });

  function nombreArchivo() {
    const base = (rec.nombre || 'recorrido').trim()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return (base || 'recorrido') + '.inm';
  }

  $('rec-guardar').addEventListener('click', async () => {
    if (!rec.panoramas.length) return;
    estado('Guardando…');
    try {
      const zip = new JSZip();
      const datos = {
        formato: FORMATO,
        version: 1,
        nombre: rec.nombre,
        inicio: rec.inicio,
        plano: rec.plano ? { archivo: 'plano.' + rec.plano.ext } : null,
        panoramas: rec.panoramas.map(p => ({
          id: p.id,
          nombre: p.nombre,
          archivo: 'panoramas/' + p.id + '.' + p.ext,
          plano: p.plano,
          vista: p.vista,
          puntos: p.puntos.map(pt => ({
            id: pt.id,
            tipo: pt.tipo,
            dir: pt.dir,
            destino: pt.destino,
            titulo: pt.titulo,
            texto: pt.texto,
            imagen: pt.imagen ? 'imagenes/' + pt.id + '.' + pt.imagen.ext : null
          }))
        }))
      };
      zip.file('recorrido.json', JSON.stringify(datos, null, 2));
      if (rec.plano) zip.file(datos.plano.archivo, rec.plano.blob);
      rec.panoramas.forEach((p, i) => {
        zip.file(datos.panoramas[i].archivo, p.blob);
        p.puntos.forEach((pt, j) => {
          if (pt.imagen) zip.file(datos.panoramas[i].puntos[j].imagen, pt.imagen.blob);
        });
      });
      // Las imágenes ya vienen comprimidas (JPG/PNG): recomprimirlas solo
      // tarda más sin achicar el archivo.
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nombreArchivo();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      sucio = false;
      estado('Recorrido guardado ✓');
    } catch (err) {
      console.error(err);
      estado('No se pudo guardar el recorrido.');
    }
  });

  $('rec-abrir').addEventListener('click', () => {
    if (sucio && rec.panoramas.length && !confirm(avisoPerdida)) return;
    $('rec-abrir-input').click();
  });

  $('rec-abrir-input').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    estado('Abriendo…');
    try {
      const zip = await JSZip.loadAsync(f);
      const json = zip.file('recorrido.json');
      if (!json) throw new Error('falta recorrido.json');
      const datos = JSON.parse(await json.async('string'));
      if (datos.formato !== FORMATO) throw new Error('formato desconocido');

      const leer = async ruta => {
        const z = ruta && zip.file(ruta);
        if (!z) return null;
        const blob = await z.async('blob');
        return { blob, url: URL.createObjectURL(blob), ext: extDe(ruta) };
      };

      const panoramas = [];
      for (const d of datos.panoramas || []) {
        const img = await leer(d.archivo);
        if (!img) continue;
        const puntos = [];
        for (const pt of d.puntos || []) {
          if (!Array.isArray(pt.dir) || pt.dir.length !== 3) continue;
          puntos.push({
            id: pt.id || nuevoId('pt'),
            tipo: pt.tipo === 'ir' ? 'ir' : 'info',
            dir: pt.dir.map(Number),
            destino: pt.destino || null,
            titulo: pt.titulo || '',
            texto: pt.texto || '',
            imagen: await leer(pt.imagen)
          });
        }
        panoramas.push({
          id: d.id || nuevoId('pa'),
          nombre: d.nombre || 'Panorama',
          blob: img.blob,
          url: img.url,
          ext: img.ext,
          plano: d.plano && isFinite(d.plano.x) && isFinite(d.plano.y) ? { x: +d.plano.x, y: +d.plano.y } : null,
          vista: Array.isArray(d.vista) && d.vista.length === 3 ? d.vista.map(Number) : null,
          puntos
        });
      }
      if (!panoramas.length) throw new Error('sin panoramas');

      const plano = datos.plano ? await leer(datos.plano.archivo) : null;

      limpiar();
      rec.nombre = datos.nombre || '';
      rec.panoramas = panoramas;
      rec.plano = plano;
      rec.inicio = panoramaDe(datos.inicio) ? datos.inicio : panoramas[0].id;
      // Puntos que apuntan a un panorama que no vino en el archivo
      panoramas.forEach(p => p.puntos.forEach(pt => {
        if (pt.destino && !panoramaDe(pt.destino)) pt.destino = null;
      }));
      sucio = false;
      irA(rec.inicio);
      $('rec-guardar').disabled = false;
      estado('Recorrido abierto ✓');
    } catch (err) {
      console.error(err);
      estado('Ese archivo no es un recorrido de espacio_INM.');
    }
  });

  // Aviso al recargar o salir con cambios sin guardar (nada queda guardado
  // en el navegador).
  window.addEventListener('beforeunload', e => {
    if (!sucio || !rec.panoramas.length) return;
    e.preventDefault();
    e.returnValue = '';
  });

  pintarTodo();

})();
