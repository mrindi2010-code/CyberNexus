/* ============================================================
   CYBER NEXUS v3 - Panel de administracion
   ============================================================ */
(function () {
    'use strict';
    const { h, icono, vaciar, $, $$, urlSegura, colorSeguro, toast, dialogo, fechaRelativa, fechaCorta, avatar, contadorCaracteres, leerArchivo } = window.Nexus;

    const S = {
        token: sessionStorage.getItem('nexus_admin') || '',
        seccion: null,
        contenido: { categorias: [], enlaces: [], niveles: {} },
        config: null,
        resumen: null,
        seleccion: new Set(),
        filtroEnlaces: { texto: '', categoria: '', estado: '' },
        graficaModo: 'dias',
        graficaTabla: false,
        pestanaSolicitudes: 'pendiente'
    };

    // ============================================================
    //  API
    // ============================================================
    async function api(ruta, { metodo = 'GET', cuerpo, crudo, tipo } = {}) {
        const cabeceras = { Authorization: 'Bearer ' + S.token };
        let body;
        if (crudo !== undefined) { body = crudo; cabeceras['Content-Type'] = tipo || 'application/octet-stream'; }
        else if (cuerpo !== undefined) { body = JSON.stringify(cuerpo); cabeceras['Content-Type'] = 'application/json'; }
        let res;
        try {
            res = await fetch(ruta, { method: metodo, headers: cabeceras, body });
        } catch (e) {
            return { ok: false, datos: { error: 'Sin conexion con el servidor.' } };
        }
        const datos = await res.json().catch(() => ({}));
        if (res.status === 401 && datos.adminExpirado) {
            mostrarLogin('Tu sesion expiro. Vuelve a entrar.');
            return { ok: false, datos };
        }
        return { ok: res.ok, estado: res.status, datos };
    }

    // Ejecuta una peticion mostrando el resultado en un aviso
    async function accion(promesa, exito, boton) {
        if (boton) boton.disabled = true;
        const r = await promesa;
        if (boton) boton.disabled = false;
        if (!r.ok) { toast(r.datos.error || 'No se pudo completar la accion.', 'error', 6000); return null; }
        if (exito) toast(typeof exito === 'function' ? exito(r.datos) : exito, 'exito');
        return r.datos;
    }

    function descargar(ruta) {
        fetch(ruta, { headers: { Authorization: 'Bearer ' + S.token } }).then(async res => {
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Error al descargar');
            const nombre = (res.headers.get('Content-Disposition') || '').match(/filename="?([^"]+)"?/);
            const url = URL.createObjectURL(await res.blob());
            const a = h('a', { href: url, download: nombre ? nombre[1] : 'descarga' });
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        }).catch(e => toast(e.message, 'error'));
    }

    async function subirArchivo(archivo) {
        if (!archivo) return null;
        if (archivo.size > 8 * 1024 * 1024) { toast('El archivo es demasiado grande (maximo 3 MB imagenes, 8 MB audio).', 'error'); return null; }
        toast('Subiendo archivo...', 'info', 2000);
        const datos = await leerArchivo(archivo);
        const r = await accion(api('/api/admin/media', { metodo: 'POST', cuerpo: { datos } }), 'Archivo subido.');
        return r ? r.url : null;
    }

    // ============================================================
    //  ACCESO
    // ============================================================
    function mostrarLogin(mensaje) {
        S.token = '';
        sessionStorage.removeItem('nexus_admin');
        $('#panel').classList.add('oculto');
        $('#pantalla-login').classList.remove('oculto');
        $('#form-2fa').classList.add('oculto');
        $('#form-login-admin').classList.remove('oculto');
        const zona = vaciar($('#login-error'));
        if (mensaje) zona.appendChild(h('div', { class: 'alerta alerta-aviso' }, icono('fa-solid fa-circle-info'), h('div', null, mensaje)));
        setTimeout(() => $('#admin-usuario').focus(), 50);
    }

    $('#form-login-admin').addEventListener('submit', async e => {
        e.preventDefault();
        const boton = e.target.querySelector('button');
        boton.disabled = true;
        const res = await fetch('/api/admin/login', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usuario: $('#admin-usuario').value.trim(), clave: $('#admin-clave').value })
        }).catch(() => null);
        boton.disabled = false;
        const datos = res ? await res.json().catch(() => ({})) : { error: 'Sin conexion.' };
        if (!res || !res.ok) {
            vaciar($('#login-error')).appendChild(alertaError(datos.error || 'No se pudo entrar.'));
            return;
        }
        $('#admin-clave').value = '';
        if (datos.requiere2fa) return pedirCodigo(datos);
        abrirSesion(datos.token);
    });

    const alertaError = texto => h('div', { class: 'alerta alerta-peligro' }, icono('fa-solid fa-circle-exclamation'), h('div', null, texto));

    function abrirSesion(token) {
        S.token = token;
        sessionStorage.setItem('nexus_admin', S.token);
        entrarPanel();
    }

    let desafio = '';
    function pedirCodigo(datos) {
        desafio = datos.desafio;
        vaciar($('#login-error'));
        $('#form-login-admin').classList.add('oculto');
        $('#form-2fa').classList.remove('oculto');
        $('#texto-2fa').textContent = datos.metodo === 'app'
            ? 'Escribe el codigo de 6 digitos de tu app de autenticacion, o un codigo de respaldo.'
            : 'Escribe el codigo enviado a ' + datos.correo + ', o un codigo de respaldo.';
        const zona = vaciar($('#error-2fa'));
        if (datos.aviso) zona.appendChild(alertaError(datos.aviso));
        $('#admin-codigo').value = '';
        setTimeout(() => $('#admin-codigo').focus(), 50);
    }

    $('#btn-volver').addEventListener('click', () => mostrarLogin());

    $('#form-2fa').addEventListener('submit', async e => {
        e.preventDefault();
        const boton = e.target.querySelector('button');
        boton.disabled = true;
        const res = await fetch('/api/admin/login/2fa', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ desafio, codigo: $('#admin-codigo').value.trim() })
        }).catch(() => null);
        boton.disabled = false;
        const datos = res ? await res.json().catch(() => ({})) : { error: 'Sin conexion.' };
        if (!res || !res.ok) {
            if (datos.reiniciar) return mostrarLogin(datos.error);
            vaciar($('#error-2fa')).appendChild(alertaError(datos.error || 'No se pudo verificar.'));
            return;
        }
        $('#form-2fa').classList.add('oculto');
        $('#form-login-admin').classList.remove('oculto');
        abrirSesion(datos.token);
    });

    $('#btn-salir').addEventListener('click', async () => {
        await api('/api/admin/logout', { metodo: 'POST' });
        mostrarLogin('Sesion cerrada.');
    });

    async function entrarPanel() {
        const r = await api('/api/admin/resumen');
        if (!r.ok) return mostrarLogin();
        S.resumen = r.datos;
        $('#pantalla-login').classList.add('oculto');
        $('#panel').classList.remove('oculto');
        dibujarMenu();
        actualizarEstadoGuardado();
        navegar();
    }

    // ============================================================
    //  NAVEGACION
    // ============================================================
    const SECCIONES = [
        { grupo: 'General' },
        { id: 'escritorio', titulo: 'Escritorio', icono: 'fa-solid fa-gauge-high', dibujar: vistaEscritorio },
        { grupo: 'Contenido' },
        { id: 'enlaces', titulo: 'Enlaces', icono: 'fa-solid fa-link', dibujar: vistaEnlaces },
        { id: 'categorias', titulo: 'Categorias', icono: 'fa-solid fa-folder-tree', dibujar: vistaCategorias },
        { id: 'solicitudes', titulo: 'Solicitudes', icono: 'fa-solid fa-inbox', dibujar: vistaSolicitudes, contador: () => S.resumen && S.resumen.totales.solicitudesPendientes },
        { id: 'comentarios', titulo: 'Comentarios', icono: 'fa-solid fa-comments', dibujar: vistaComentarios },
        { grupo: 'Comunidad' },
        { id: 'usuarios', titulo: 'Usuarios', icono: 'fa-solid fa-users', dibujar: vistaUsuarios },
        { id: 'comunidad', titulo: 'Registro y limites', icono: 'fa-solid fa-user-gear', dibujar: vistaComunidad },
        { grupo: 'Ingresos' },
        { id: 'patreon', titulo: 'Patreon', icono: 'fa-brands fa-patreon', dibujar: vistaPatreon },
        { id: 'anuncios', titulo: 'Anuncios', icono: 'fa-solid fa-bullhorn', dibujar: vistaAnuncios },
        { grupo: 'Ajustes' },
        { id: 'apariencia', titulo: 'Apariencia y musica', icono: 'fa-solid fa-palette', dibujar: vistaApariencia },
        { id: 'servidores', titulo: 'Servidores', icono: 'fa-solid fa-server', dibujar: vistaServidores },
        { id: 'datos', titulo: 'Datos y respaldos', icono: 'fa-solid fa-database', dibujar: vistaDatos },
        { id: 'cuenta', titulo: 'Cuenta admin', icono: 'fa-solid fa-user-shield', dibujar: vistaCuenta }
    ];

    function dibujarMenu() {
        const menu = vaciar($('#menu'));
        SECCIONES.forEach(s => {
            if (s.grupo) return menu.appendChild(h('div', { class: 'menu-grupo' }, s.grupo));
            const n = s.contador ? s.contador() : 0;
            menu.appendChild(h('a', { href: '#' + s.id, class: S.seccion === s.id ? 'activo' : '' },
                icono(s.icono), s.titulo, n ? h('span', { class: 'contador-menu' }, String(n)) : null));
        });
    }

    async function navegar() {
        const id = location.hash.slice(1) || 'escritorio';
        const seccion = SECCIONES.find(s => s.id === id) || SECCIONES[1];
        S.seccion = seccion.id;
        S.seleccion.clear();
        $('#titulo-seccion').textContent = seccion.titulo;
        document.title = seccion.titulo + ' - Panel';
        $('#lateral').classList.remove('abierto');
        dibujarMenu();
        const vista = vaciar($('#vista'));
        vista.appendChild(h('div', { class: 'vacio' }, h('span', { class: 'cargando' })));
        try {
            await seccion.dibujar(vista);
        } catch (e) {
            console.error(e);
            vaciar(vista).appendChild(h('div', { class: 'alerta alerta-peligro' }, icono('fa-solid fa-bug'), h('div', null, 'Error al cargar la seccion: ' + e.message)));
        }
        window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', navegar);
    $('#btn-menu').addEventListener('click', () => $('#lateral').classList.toggle('abierto'));

    // Refresco periodico de contadores y del estado de guardado
    setInterval(async () => {
        if (!S.token || document.hidden) return;
        const r = await api('/api/admin/resumen');
        if (!r.ok) return;
        S.resumen = r.datos;
        dibujarMenu();
        actualizarEstadoGuardado();
    }, 20000);

    const ALMACENES = {
        github: { nombre: 'GitHub', icono: 'fa-brands fa-github', texto: 'Los datos se guardan cifrados en tu repositorio privado de GitHub. Sobreviven a reinicios y despliegues de Render.' },
        drive: { nombre: 'Google Drive', icono: 'fa-brands fa-google-drive', texto: 'Los datos se guardan cifrados en tu Google Drive. Sobreviven a reinicios y despliegues de Render.' },
        local: { nombre: 'Disco local', icono: 'fa-solid fa-hard-drive', texto: 'Los datos se guardan cifrados en la carpeta datos/ de este equipo.' }
    };
    const infoAlmacen = a => ALMACENES[a.tipo] || ALMACENES.local;

    function actualizarEstadoGuardado() {
        const a = S.resumen && S.resumen.almacen;
        const el = vaciar($('#estado-guardado'));
        if (!a) return;
        el.classList.toggle('error', Boolean(a.ultimoError));
        const tipo = infoAlmacen(a).nombre;
        el.append(icono(a.ultimoError ? 'fa-solid fa-triangle-exclamation' : infoAlmacen(a).icono),
            a.ultimoError ? 'Error al guardar' : `${tipo} · cifrado · ${a.pendiente ? 'guardando...' : 'guardado ' + fechaRelativa(a.ultimoGuardado)}`);
    }

    // ============================================================
    //  AYUDANTES DE FORMULARIO
    // ============================================================
    let contadorIds = 0;
    const nuevoId = () => 'c' + (++contadorIds);

    function campo(etiqueta, control, ayuda) {
        if (!control.id) control.id = nuevoId();
        return h('div', { class: 'campo' }, h('label', { for: control.id }, etiqueta), control, ayuda ? h('span', { class: 'ayuda' }, ayuda) : null);
    }

    function entrada(valor, attrs = {}) {
        const e = h('input', { class: 'entrada', type: 'text', ...attrs });
        e.value = valor ?? '';
        return e;
    }

    function areaTexto(valor, attrs = {}) {
        const e = h('textarea', { class: 'area', rows: 3, ...attrs });
        e.value = valor ?? '';
        return e;
    }

    function selector(opciones, valor, attrs = {}) {
        const s = h('select', { class: 'entrada', ...attrs }, opciones.map(([v, t]) => h('option', { value: String(v) }, t)));
        s.value = String(valor ?? '');
        return s;
    }

    function interruptor(texto, marcado, ayuda) {
        const input = h('input', { type: 'checkbox', checked: Boolean(marcado) });
        const el = h('label', { class: 'interruptor' }, input, h('span', { class: 'pista' }), h('span', { class: 'txt' }, texto, ayuda ? h('small', null, ayuda) : null));
        el.input = input;
        return el;
    }

    function bloque(titulo, iconoClase, sub, ...hijos) {
        return h('section', { class: 'bloque' }, h('h2', null, icono(iconoClase), titulo), sub ? h('p', { class: 'bloque-sub' }, sub) : null, ...hijos);
    }

    function boton(texto, iconoClase, clase, onClick, attrs = {}) {
        return h('button', { class: 'btn ' + (clase || ''), type: 'button', onClick, ...attrs }, iconoClase ? icono(iconoClase) : null, texto);
    }

    function botonIcono(iconoClase, titulo, onClick, clase = 'btn-fantasma') {
        return h('button', { class: 'btn btn-icono btn-sm ' + clase, type: 'button', title: titulo, 'aria-label': titulo, onClick }, icono(iconoClase));
    }

    // Modal construido al vuelo; devuelve { fondo, cerrar }
    function modal(titulo, iconoClase, cuerpo, acciones, { ancho = false } = {}) {
        const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true' });
        const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', tecla); };
        const tecla = e => { if (e.key === 'Escape') cerrar(); };
        fondo.addEventListener('mousedown', e => { if (e.target === fondo) cerrar(); });
        fondo.dataset.fijo = '1';
        fondo.appendChild(h('div', { class: 'modal' + (ancho ? ' modal-ancho' : '') },
            h('h3', null, icono(iconoClase), titulo), cuerpo, h('div', { class: 'modal-acciones' }, acciones(cerrar))));
        document.body.appendChild(fondo);
        document.addEventListener('keydown', tecla);
        const foco = fondo.querySelector('input:not([type=checkbox]):not([type=file]), textarea, select');
        if (foco) setTimeout(() => foco.focus(), 30);
        return { fondo, cerrar };
    }

    // Campo de URL con boton para subir un archivo
    function campoSubida(valor, aceptar, alCambiar, attrs = {}) {
        const input = entrada(valor, { type: 'text', placeholder: 'https://... o sube un archivo', ...attrs });
        const archivo = h('input', { type: 'file', accept: aceptar, class: 'oculto' });
        archivo.addEventListener('change', async () => {
            const url = await subirArchivo(archivo.files[0]);
            archivo.value = '';
            if (url) { input.value = url; input.dispatchEvent(new Event('input')); if (alCambiar) alCambiar(url); }
        });
        const caja = h('div', { class: 'subida' }, input, boton('Subir', 'fa-solid fa-upload', 'btn-fantasma', () => archivo.click()), archivo);
        caja.input = input;
        return caja;
    }

    const ICONOS = ['fa-solid fa-folder', 'fa-solid fa-gamepad', 'fa-solid fa-film', 'fa-solid fa-music', 'fa-solid fa-book', 'fa-solid fa-code', 'fa-solid fa-image', 'fa-solid fa-video', 'fa-solid fa-download', 'fa-solid fa-cloud', 'fa-solid fa-star', 'fa-solid fa-heart', 'fa-solid fa-fire', 'fa-solid fa-bolt', 'fa-solid fa-rocket', 'fa-solid fa-globe', 'fa-solid fa-satellite-dish', 'fa-solid fa-robot', 'fa-solid fa-microchip', 'fa-solid fa-terminal', 'fa-solid fa-shield-halved', 'fa-solid fa-lock', 'fa-solid fa-key', 'fa-solid fa-tools', 'fa-solid fa-wrench', 'fa-solid fa-graduation-cap', 'fa-solid fa-flask', 'fa-solid fa-palette', 'fa-solid fa-paintbrush', 'fa-solid fa-camera', 'fa-solid fa-headphones', 'fa-solid fa-tv', 'fa-solid fa-mobile-screen', 'fa-solid fa-laptop', 'fa-solid fa-server', 'fa-solid fa-database', 'fa-solid fa-newspaper', 'fa-solid fa-comments', 'fa-solid fa-users', 'fa-solid fa-user-astronaut', 'fa-solid fa-ghost', 'fa-solid fa-dragon', 'fa-solid fa-skull', 'fa-solid fa-chess', 'fa-solid fa-dice', 'fa-solid fa-puzzle-piece', 'fa-solid fa-trophy', 'fa-solid fa-crown', 'fa-solid fa-gem', 'fa-solid fa-gift', 'fa-solid fa-cart-shopping', 'fa-solid fa-store', 'fa-solid fa-map', 'fa-solid fa-compass', 'fa-solid fa-earth-americas', 'fa-solid fa-language', 'fa-solid fa-triangle-exclamation', 'fa-brands fa-github', 'fa-brands fa-youtube', 'fa-brands fa-discord', 'fa-brands fa-steam', 'fa-brands fa-android', 'fa-brands fa-apple', 'fa-brands fa-windows', 'fa-brands fa-linux', 'fa-brands fa-twitch', 'fa-brands fa-reddit', 'fa-brands fa-patreon'];

    function selectorIcono(valor) {
        const input = entrada(valor, { placeholder: 'fa-solid fa-folder' });
        const muestra = h('span', { class: 'marca-icono' }, icono(valor));
        const rejilla = h('div', { class: 'rejilla-iconos' });
        const marcar = () => {
            vaciar(muestra).appendChild(icono(input.value.trim()));
            $$('button', rejilla).forEach(b => b.classList.toggle('activo', b.dataset.icono === input.value.trim()));
        };
        ICONOS.forEach(i => rejilla.appendChild(h('button', { type: 'button', title: i, dataset: { icono: i }, onClick: () => { input.value = i; marcar(); } }, icono(i))));
        input.addEventListener('input', marcar);
        marcar();
        const caja = h('div', { class: 'pila', style: { gap: '8px' } }, h('div', { class: 'fila' }, muestra, input), rejilla,
            h('span', { class: 'ayuda' }, 'Elige uno o escribe cualquier icono de ', h('a', { href: 'https://fontawesome.com/search?o=r&m=free', target: '_blank', rel: 'noopener' }, 'Font Awesome'), ' (ej. fa-solid fa-gamepad).'));
        caja.input = input;
        return caja;
    }

    async function cargarConfig() {
        const r = await api('/api/admin/config');
        if (r.ok) S.config = r.datos;
        return S.config;
    }

    async function guardarConfig(seccion, datos, botonEl) {
        const r = await accion(api('/api/admin/config/' + seccion, { metodo: 'PUT', cuerpo: datos }), 'Cambios guardados.', botonEl);
        if (r) await cargarConfig();
        return r;
    }

    async function cargarContenido() {
        const r = await api('/api/admin/contenido');
        if (r.ok) S.contenido = r.datos;
        return S.contenido;
    }

    const nombreNivel = n => (S.contenido.niveles && S.contenido.niveles[n]) || (n ? 'Nivel ' + n : 'Libre');
    const opcionesNivel = () => {
        const niveles = S.contenido.niveles || {};
        const max = Math.max(5, ...Object.keys(niveles).map(Number));
        const lista = [[0, '0 · Libre (todos)']];
        for (let i = 1; i <= max; i++) lista.push([i, `${i} · ${niveles[i] || 'Nivel ' + i}`]);
        return lista;
    };

    // ============================================================
    //  ESCRITORIO
    // ============================================================
    async function vistaEscritorio(vista) {
        const r = await api('/api/admin/resumen');
        if (!r.ok) return;
        S.resumen = r.datos;
        dibujarMenu();
        actualizarEstadoGuardado();
        const t = r.datos.totales;
        vaciar(vista);

        r.datos.avisos.forEach(a => vista.appendChild(h('div', { class: 'alerta alerta-aviso' }, icono('fa-solid fa-triangle-exclamation'), h('div', null, a))));

        const cifra = (etq, ico, num, sub, enlace) => h(enlace ? 'a' : 'div', { class: 'cifra', href: enlace ? '#' + enlace : undefined, style: enlace ? { color: 'inherit', textDecoration: 'none' } : undefined },
            h('div', { class: 'etq' }, icono(ico), etq), h('div', { class: 'num' }, Number(num).toLocaleString()), sub ? h('div', { class: 'sub' }, sub) : null);
        vista.appendChild(h('div', { class: 'cifras' },
            cifra('Usuarios', 'fa-solid fa-users', t.usuarios, `${t.enLinea} en linea ahora`, 'usuarios'),
            cifra('Enlaces', 'fa-solid fa-link', t.enlaces, t.enlacesOcultos ? `${t.enlacesOcultos} ocultos` : `${t.categorias} categorias`, 'enlaces'),
            cifra('Clics hoy', 'fa-solid fa-arrow-pointer', t.clicsHoy, `${t.clicsTotales.toLocaleString()} en total`),
            cifra('Comentarios', 'fa-solid fa-comments', t.comentarios, `${t.comentariosHoy} hoy`, 'comentarios'),
            cifra('Solicitudes', 'fa-solid fa-inbox', t.solicitudesPendientes, 'pendientes de revisar', 'solicitudes'),
            cifra('Suscriptores', 'fa-solid fa-crown', t.suscriptores, 'con nivel activo', 'usuarios')));

        const zonaGrafica = h('div');
        const botonesModo = h('div', { class: 'pestanas', style: { marginBottom: '0', width: 'auto' } },
            ['dias', 'horas'].map(m => h('button', { class: 'pestana' + (S.graficaModo === m ? ' activa' : ''), onClick: () => { S.graficaModo = m; vistaEscritorio(vista); } }, m === 'dias' ? '30 dias' : '24 horas')));
        const datos = S.graficaModo === 'dias'
            ? r.datos.dias.map(d => ({ etiqueta: d.fecha.slice(8, 10) + '/' + d.fecha.slice(5, 7), valor: d.clics, detalle: new Date(d.fecha + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) }))
            : r.datos.horas.map(x => { const f = new Date(x.hora + ':00:00Z'); const hh = String(f.getHours()).padStart(2, '0'); return { etiqueta: hh + 'h', valor: x.clics, detalle: `${hh}:00 - ${hh}:59` }; });
        if (S.graficaTabla) {
            zonaGrafica.appendChild(h('div', { class: 'tabla-envoltura', style: { maxHeight: '280px', overflow: 'auto' } }, h('table', { class: 'tabla' },
                h('thead', null, h('tr', null, h('th', null, S.graficaModo === 'dias' ? 'Dia' : 'Hora'), h('th', { class: 'num' }, 'Clics'))),
                h('tbody', null, datos.slice().reverse().map(d => h('tr', null, h('td', null, d.detalle), h('td', { class: 'num' }, d.valor.toLocaleString())))))));
        } else {
            zonaGrafica.appendChild(graficaBarras(datos));
        }
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'bloque-cabecera' },
                h('div', null, h('h2', { class: 'bloque-titulo' }, icono('fa-solid fa-chart-column'), 'Clics en enlaces'),
                    h('p', { class: 'bloque-sub', style: { margin: 0 } }, S.graficaModo === 'dias' ? 'Clics por dia, ultimos 30 dias' : 'Clics por hora, ultimas 24 horas (hora local)')),
                h('div', { class: 'fila' }, botonesModo,
                    boton(S.graficaTabla ? 'Ver grafica' : 'Ver tabla', S.graficaTabla ? 'fa-solid fa-chart-column' : 'fa-solid fa-table', 'btn-fantasma btn-sm', () => { S.graficaTabla = !S.graficaTabla; vistaEscritorio(vista); }))),
            zonaGrafica));

        const top = r.datos.topEnlaces;
        const a = r.datos.almacen;
        vista.appendChild(h('div', { class: 'dos-columnas' },
            bloque('Enlaces mas visitados', 'fa-solid fa-ranking-star', null,
                top.length && top.some(x => x.clics)
                    ? h('table', { class: 'tabla' }, h('tbody', null, top.map((x, i) => h('tr', null, h('td', { class: 'mudo', style: { width: '30px' } }, '#' + (i + 1)), h('td', null, x.titulo), h('td', { class: 'num' }, x.clics.toLocaleString() + ' clics')))))
                    : h('div', { class: 'vacio' }, 'Aun no hay clics registrados.')),
            bloque('Almacenamiento', infoAlmacen(a).icono, null,
                h('div', { class: 'pila', style: { gap: '6px' } },
                    h('div', { style: { overflowWrap: 'anywhere' } }, h('strong', null, infoAlmacen(a).nombre), h('div', { class: 'mudo pequeno' }, a.descripcion)),
                    h('div', { class: 'pequeno' }, icono('fa-solid fa-lock'), ' Datos cifrados con ' + a.cifrado),
                    h('div', { class: 'pequeno tenue' }, 'Ultimo guardado: ' + (a.ultimoGuardado ? fechaCorta(a.ultimoGuardado) : 'nunca')),
                    a.ultimoError ? h('div', { class: 'alerta alerta-peligro' }, icono('fa-solid fa-circle-exclamation'), h('div', null, a.ultimoError)) : null,
                    h('div', { class: 'acciones-form' }, h('a', { class: 'btn btn-fantasma btn-sm', href: '#datos' }, icono('fa-solid fa-database'), 'Datos y respaldos'))))));
    }

    // Grafica de barras SVG con tooltip (una sola serie, sin leyenda)
    function graficaBarras(datos) {
        const W = 760, H = 240, m = { t: 12, r: 8, b: 28, l: 40 };
        const NS = 'http://www.w3.org/2000/svg';
        const svgEl = (etq, attrs) => { const e = document.createElementNS(NS, etq); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); return e; };
        const maxValor = Math.max(0, ...datos.map(d => d.valor));
        const paso = (() => {
            const bruto = Math.max(1, maxValor / 4);
            const p10 = Math.pow(10, Math.floor(Math.log10(bruto)));
            return [1, 2, 5, 10].map(x => x * p10).find(x => x >= bruto) || bruto;
        })();
        const tope = Math.max(paso * 4, paso * Math.ceil(maxValor / paso));
        const ancho = W - m.l - m.r;
        const alto = H - m.t - m.b;
        const ranura = ancho / datos.length;
        const anchoBarra = Math.max(3, Math.min(28, ranura - 2));
        const y = v => m.t + alto - (v / tope) * alto;
        const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Grafica de clics: maximo ${maxValor}` });
        for (let v = 0; v <= tope; v += paso) {
            svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'base' : 'rejilla-linea' }));
            const t = svgEl('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'eje' });
            t.textContent = v.toLocaleString();
            svg.appendChild(t);
        }
        const cadaEtiqueta = datos.length > 12 ? Math.ceil(datos.length / 8) : 1;
        const contenedor = h('div', { class: 'grafica' });
        const tip = h('div', { class: 'tooltip-grafica oculto' });
        datos.forEach((d, i) => {
            const cx = m.l + ranura * i + ranura / 2;
            const x = cx - anchoBarra / 2;
            const altoBarra = (d.valor / tope) * alto;
            const base = m.t + alto;
            const zona = svgEl('rect', { x: m.l + ranura * i, y: m.t, width: ranura, height: alto, class: 'zona' });
            let barra;
            if (altoBarra <= 0) {
                barra = svgEl('rect', { x, y: base - 1, width: anchoBarra, height: 1, class: 'barra', opacity: '0.35' });
            } else {
                const rr = Math.min(4, anchoBarra / 2, altoBarra);
                const top = base - altoBarra;
                barra = svgEl('path', { class: 'barra', d: `M${x},${base} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + anchoBarra - rr} Q${x + anchoBarra},${top} ${x + anchoBarra},${top + rr} V${base} Z` });
            }
            const mostrar = () => {
                vaciar(tip).append(h('strong', null, `${d.valor.toLocaleString()} clic${d.valor === 1 ? '' : 's'}`), d.detalle);
                tip.classList.remove('oculto');
                tip.style.left = (cx / W * 100) + '%';
                tip.style.top = ((base - Math.max(altoBarra, 0)) / H * 100) + '%';
                tip.style.marginTop = '-8px';
                barra.classList.add('activa');
            };
            const ocultar = () => { tip.classList.add('oculto'); barra.classList.remove('activa'); };
            zona.addEventListener('mouseenter', mostrar);
            zona.addEventListener('mouseleave', ocultar);
            svg.appendChild(zona);
            svg.appendChild(barra);
            const ultima = i === datos.length - 1;
            if ((i % cadaEtiqueta === 0 && (ultima || datos.length - 1 - i >= cadaEtiqueta * 0.6)) || ultima) {
                const t = svgEl('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'eje' });
                t.textContent = d.etiqueta;
                svg.appendChild(t);
            }
        });
        contenedor.append(svg, tip);
        return contenedor;
    }

    // ============================================================
    //  ENLACES
    // ============================================================
    async function vistaEnlaces(vista) {
        await cargarContenido();
        vaciar(vista);
        const f = S.filtroEnlaces;
        const buscar = entrada(f.texto, { class: 'entrada buscar', type: 'search', placeholder: 'Buscar por titulo, URL o descripcion...' });
        const filtroCat = selector([['', 'Todas las categorias'], ['__sin', 'Sin categoria'], ...S.contenido.categorias.map(c => [c.id, c.nombre])], f.categoria);
        const filtroEstado = selector([['', 'Todos'], ['visibles', 'Visibles'], ['ocultos', 'Ocultos'], ['nivel', 'Con nivel requerido'], ['destacados', 'Destacados']], f.estado);
        const zonaLote = h('div');
        const tabla = h('div', { class: 'tabla-envoltura' });
        const actualizar = () => { f.texto = buscar.value; f.categoria = filtroCat.value; f.estado = filtroEstado.value; dibujarTablaEnlaces(tabla, zonaLote); };
        buscar.addEventListener('input', actualizar);
        filtroCat.addEventListener('change', actualizar);
        filtroEstado.addEventListener('change', actualizar);
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'barra-herramientas' }, buscar, filtroCat, filtroEstado,
                boton('Nuevo enlace', 'fa-solid fa-plus', 'btn-primario', () => editorEnlace(null))),
            zonaLote, tabla));
        if (!S.contenido.categorias.length) {
            vista.insertBefore(h('div', { class: 'alerta alerta-info' }, icono('fa-solid fa-lightbulb'), h('div', null, 'Consejo: crea primero algunas ', h('a', { href: '#categorias' }, 'categorias'), ' para organizar tus enlaces.')), vista.firstChild);
        }
        actualizar();
    }

    function enlacesFiltrados() {
        const f = S.filtroEnlaces;
        const q = f.texto.trim().toLowerCase();
        return S.contenido.enlaces.filter(l => {
            if (q && !(l.titulo.toLowerCase().includes(q) || l.url.toLowerCase().includes(q) || l.descripcion.toLowerCase().includes(q))) return false;
            if (f.categoria === '__sin' && l.categorias.length) return false;
            if (f.categoria && f.categoria !== '__sin' && !l.categorias.includes(f.categoria)) return false;
            if (f.estado === 'visibles' && !l.visible) return false;
            if (f.estado === 'ocultos' && l.visible) return false;
            if (f.estado === 'nivel' && !l.tier) return false;
            if (f.estado === 'destacados' && !l.destacado) return false;
            return true;
        });
    }

    function chipCategoria(id) {
        const c = S.contenido.categorias.find(x => x.id === id);
        if (!c) return null;
        const el = h('span', { class: 'insignia' }, icono(c.icono), c.nombre);
        el.querySelector('i').style.color = colorSeguro(c.color, '#00e5ff');
        return el;
    }

    function dibujarTablaEnlaces(contenedor, zonaLote) {
        const lista = enlacesFiltrados();
        const hayFiltro = Boolean(S.filtroEnlaces.texto || S.filtroEnlaces.categoria || S.filtroEnlaces.estado);
        for (const id of [...S.seleccion]) if (!S.contenido.enlaces.some(l => l.id === id)) S.seleccion.delete(id);
        dibujarLote(zonaLote, contenedor);
        vaciar(contenedor);
        if (!lista.length) {
            contenedor.appendChild(h('div', { class: 'vacio' }, icono('fa-solid fa-link-slash'), S.contenido.enlaces.length ? 'Ningun enlace coincide con el filtro.' : 'Aun no hay enlaces. Pulsa "Nuevo enlace" para crear el primero.'));
            return;
        }
        const todos = h('input', { type: 'checkbox', class: 'casilla', 'aria-label': 'Seleccionar todos', checked: lista.every(l => S.seleccion.has(l.id)) });
        todos.addEventListener('change', () => { lista.forEach(l => todos.checked ? S.seleccion.add(l.id) : S.seleccion.delete(l.id)); dibujarTablaEnlaces(contenedor, zonaLote); });
        const mover = async (id, dir) => {
            const ids = S.contenido.enlaces.map(l => l.id);
            const i = ids.indexOf(id);
            const j = i + dir;
            if (j < 0 || j >= ids.length) return;
            [ids[i], ids[j]] = [ids[j], ids[i]];
            if (await accion(api('/api/admin/enlaces/orden', { metodo: 'POST', cuerpo: { ids } }))) {
                const [a] = S.contenido.enlaces.splice(i, 1);
                S.contenido.enlaces.splice(j, 0, a);
                dibujarTablaEnlaces(contenedor, zonaLote);
            }
        };
        contenedor.appendChild(h('table', { class: 'tabla' },
            h('thead', null, h('tr', null, h('th', null, todos), h('th', { class: 'ocultar-movil' }, 'Orden'), h('th', null, 'Enlace'), h('th', { class: 'ocultar-movil' }, 'Categorias'), h('th', null, 'Nivel'), h('th', { class: 'num' }, 'Clics'), h('th', null, 'Visible'), h('th'))),
            h('tbody', null, lista.map(l => {
                const casilla = h('input', { type: 'checkbox', class: 'casilla', checked: S.seleccion.has(l.id), 'aria-label': 'Seleccionar ' + l.titulo });
                casilla.addEventListener('change', () => { casilla.checked ? S.seleccion.add(l.id) : S.seleccion.delete(l.id); dibujarLote(zonaLote, contenedor); });
                const visible = interruptor('', l.visible);
                visible.style.margin = '0';
                visible.input.addEventListener('change', async () => {
                    const ok = await accion(api('/api/admin/enlaces/lote', { metodo: 'POST', cuerpo: { ids: [l.id], accion: visible.input.checked ? 'mostrar' : 'ocultar' } }), visible.input.checked ? 'Enlace visible.' : 'Enlace oculto.');
                    if (ok) { l.visible = visible.input.checked; dibujarTablaEnlaces(contenedor, zonaLote); } else visible.input.checked = !visible.input.checked;
                });
                const src = urlSegura(l.imagen);
                return h('tr', { class: l.visible ? '' : 'apagado' },
                    h('td', null, casilla),
                    h('td', { class: 'ocultar-movil' }, h('div', { class: 'fila', style: { gap: '2px' } },
                        botonIcono('fa-solid fa-arrow-up', 'Subir', () => mover(l.id, -1)),
                        botonIcono('fa-solid fa-arrow-down', 'Bajar', () => mover(l.id, 1)))),
                    h('td', null, h('div', { class: 'fila' },
                        src ? h('img', { class: 'miniatura', src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'miniatura' }, icono('fa-solid fa-image')),
                        h('div', { style: { minWidth: 0 } },
                            h('div', { class: 'celda-titulo' }, l.titulo, l.destacado ? h('span', { class: 'insignia insignia-oro', style: { marginLeft: '6px' } }, icono('fa-solid fa-star')) : null),
                            h('a', { class: 'celda-url', href: urlSegura(l.url) || '#', target: '_blank', rel: 'noopener noreferrer' }, l.url)))),
                    h('td', { class: 'ocultar-movil' }, h('div', { class: 'chips' }, l.categorias.map(chipCategoria))),
                    h('td', null, l.tier ? h('span', { class: 'insignia insignia-oro' }, icono('fa-solid fa-crown'), nombreNivel(l.tier)) : h('span', { class: 'mudo pequeno' }, 'Libre')),
                    h('td', { class: 'num' }, l.clics.toLocaleString()),
                    h('td', null, visible),
                    h('td', null, h('div', { class: 'acciones-fila' },
                        botonIcono('fa-solid fa-pen', 'Editar', () => editorEnlace(l)),
                        botonIcono('fa-solid fa-copy', 'Duplicar', () => editorEnlace({ ...l, id: null, titulo: l.titulo + ' (copia)' })),
                        botonIcono('fa-solid fa-trash', 'Borrar', () => borrarEnlaces([l.id]), 'btn-peligro'))));
            }))));
        if (hayFiltro) contenedor.appendChild(h('p', { class: 'mini mudo' }, `Mostrando ${lista.length} de ${S.contenido.enlaces.length} enlaces. Las flechas de orden mueven el enlace en la lista completa.`));
    }

    function dibujarLote(zona, tabla) {
        vaciar(zona);
        const n = S.seleccion.size;
        if (!n) return;
        const ids = [...S.seleccion];
        const lote = async (cuerpo, msg) => {
            const r = await accion(api('/api/admin/enlaces/lote', { metodo: 'POST', cuerpo: { ids, ...cuerpo } }), d => `${msg} (${d.afectados})`);
            if (r) { await cargarContenido(); dibujarTablaEnlaces(tabla, zona); }
        };
        const nivel = selector([['', 'Asignar nivel...'], ...opcionesNivel()], '');
        nivel.style.width = 'auto';
        nivel.addEventListener('change', () => { if (nivel.value !== '') lote({ accion: 'tier', valor: Number(nivel.value) }, 'Nivel cambiado'); });
        const cat = selector([['', 'Anadir categoria...'], ...S.contenido.categorias.map(c => [c.id, c.nombre])], '');
        cat.style.width = 'auto';
        cat.addEventListener('change', () => { if (cat.value) lote({ accion: 'categoria', valor: cat.value }, 'Categoria anadida'); });
        zona.appendChild(h('div', { class: 'barra-lote' },
            h('strong', null, `${n} seleccionado${n === 1 ? '' : 's'}`),
            boton('Mostrar', 'fa-solid fa-eye', 'btn-sm', () => lote({ accion: 'mostrar' }, 'Enlaces visibles')),
            boton('Ocultar', 'fa-solid fa-eye-slash', 'btn-sm', () => lote({ accion: 'ocultar' }, 'Enlaces ocultos')),
            nivel, cat,
            boton('Borrar', 'fa-solid fa-trash', 'btn-sm btn-peligro', () => borrarEnlaces(ids)),
            boton('Quitar seleccion', null, 'btn-sm btn-fantasma', () => { S.seleccion.clear(); dibujarTablaEnlaces(tabla, zona); })));
    }

    async function borrarEnlaces(ids) {
        const n = ids.length;
        const titulo = n === 1 ? (S.contenido.enlaces.find(l => l.id === ids[0]) || {}).titulo : `${n} enlaces`;
        if (!await dialogo({ titulo: 'Borrar ' + (n === 1 ? 'enlace' : 'enlaces'), mensaje: `Se borrara "${titulo}". Esta accion no se puede deshacer.`, confirmar: 'Borrar', peligro: true })) return;
        const r = await accion(api('/api/admin/enlaces/lote', { metodo: 'POST', cuerpo: { ids, accion: 'borrar' } }), 'Enlace(s) borrado(s).');
        if (r) { ids.forEach(id => S.seleccion.delete(id)); navegar(); }
    }

    // Editor de enlaces con vista previa en vivo. "solicitud" = aprobar una solicitud
    function editorEnlace(enlace, solicitud) {
        const l = enlace || { titulo: '', url: '', imagen: '', descripcion: '', categorias: [], tier: 0, destacado: false, color: '', encuadre: { x: 50, y: 50, ajuste: 'cover' }, visible: true };
        const enc = { x: 50, y: 50, ajuste: 'cover', ...(l.encuadre || {}) };
        const titulo = entrada(l.titulo, { maxlength: 120, placeholder: 'Nombre del recurso', required: true });
        const url = entrada(l.url, { type: 'url', maxlength: 2048, placeholder: 'https://...' });
        const desc = areaTexto(l.descripcion, { maxlength: 600, rows: 3, placeholder: 'Descripcion breve (opcional)' });
        const contDesc = h('div', { class: 'contador' });
        contadorCaracteres(desc, contDesc, 600);
        const imagen = campoSubida(l.imagen, 'image/png,image/jpeg,image/gif,image/webp', null);
        const ajuste = selector([['cover', 'Recortar para llenar'], ['contain', 'Imagen completa'], ['fill', 'Estirar']], enc.ajuste);
        const marcadas = new Set(l.categorias);
        const cats = h('div', { class: 'selector-cats' }, S.contenido.categorias.length ? S.contenido.categorias.map(c => {
            const chip = h('label', { class: 'chip-cat' + (marcadas.has(c.id) ? ' marcado' : '') }, h('input', { type: 'checkbox', checked: marcadas.has(c.id) }), icono(c.icono), c.nombre);
            chip.style.setProperty('--c', colorSeguro(c.color, '#00e5ff'));
            chip.querySelector('input').addEventListener('change', e => { e.target.checked ? marcadas.add(c.id) : marcadas.delete(c.id); chip.classList.toggle('marcado', e.target.checked); previa(); });
            return chip;
        }) : h('span', { class: 'mudo pequeno' }, 'No hay categorias. Crealas en la seccion Categorias.'));
        const tier = selector(opcionesNivel(), l.tier);
        const destacado = interruptor('Destacado', l.destacado, 'Muestra una estrella en la tarjeta');
        const visible = interruptor('Visible en el portal', l.visible !== false, 'Desactivalo para guardarlo como borrador');
        const usarColorCat = interruptor('Usar el color de la categoria', !l.color);
        const color = h('input', { type: 'color', class: 'entrada-color', value: colorSeguro(l.color, '#00e5ff') });
        const filaColor = h('div', { class: 'fila' }, color, h('span', { class: 'mudo pequeno' }, 'Color propio del enlace'));

        // Vista previa
        const zonaImagen = h('div', { class: 'previa-imagen', title: 'Haz clic o arrastra para elegir el punto de enfoque' });
        const previaTitulo = h('h4');
        const previaDesc = h('p');
        const previaCats = h('div', { class: 'chips' });
        const previaTarjeta = h('div', { class: 'previa-enlace' }, zonaImagen, h('div', { class: 'previa-cuerpo' }, previaCats, previaTitulo, previaDesc));
        function colorActual() {
            if (!usarColorCat.input.checked) return color.value;
            const c = S.contenido.categorias.find(x => marcadas.has(x.id));
            return colorSeguro(c && c.color, colorSeguro(S.config && S.config.sitio.colorPrimario, '#00e5ff'));
        }
        function previa() {
            previaTitulo.textContent = titulo.value || 'Titulo del enlace';
            previaDesc.textContent = desc.value || 'Sin descripcion.';
            vaciar(previaCats).append(...[...marcadas].map(chipCategoria).filter(Boolean));
            previaTarjeta.style.borderColor = colorActual();
            filaColor.classList.toggle('oculto', usarColorCat.input.checked);
            vaciar(zonaImagen);
            const src = urlSegura(imagen.input.value);
            if (src) {
                const img = h('img', { src, alt: '', referrerpolicy: 'no-referrer', style: { objectFit: ajuste.value, objectPosition: `${enc.x}% ${enc.y}%` } });
                img.addEventListener('error', () => { vaciar(zonaImagen).appendChild(h('span', { class: 'mudo mini' }, 'No se pudo cargar la imagen')); });
                zonaImagen.append(img, h('span', { class: 'foco', style: { left: enc.x + '%', top: enc.y + '%' } }));
            } else {
                zonaImagen.appendChild(h('span', { class: 'mudo mini' }, 'Sin imagen'));
            }
        }
        let arrastrando = false;
        const fijarFoco = e => {
            if (!urlSegura(imagen.input.value)) return;
            const r = zonaImagen.getBoundingClientRect();
            enc.x = Math.round(Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)));
            enc.y = Math.round(Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)));
            previa();
        };
        zonaImagen.addEventListener('pointerdown', e => { arrastrando = true; zonaImagen.setPointerCapture(e.pointerId); fijarFoco(e); });
        zonaImagen.addEventListener('pointermove', e => { if (arrastrando) fijarFoco(e); });
        zonaImagen.addEventListener('pointerup', () => { arrastrando = false; });
        [titulo, desc, imagen.input].forEach(x => x.addEventListener('input', previa));
        [ajuste, color].forEach(x => x.addEventListener('input', previa));
        usarColorCat.input.addEventListener('change', previa);

        const probar = botonIcono('fa-solid fa-arrow-up-right-from-square', 'Abrir la URL en otra pestana', () => {
            const u = urlSegura(url.value);
            if (u) window.open(u, '_blank', 'noopener'); else toast('La URL no es valida (debe empezar por https://).', 'error');
        });

        const cuerpo = h('div', { class: 'editor' },
            h('div', null,
                solicitud ? h('div', { class: 'alerta alerta-info' }, icono('fa-solid fa-inbox'), h('div', null, `Solicitud de @${solicitud.autor}. Revisa los datos antes de aprobarla.`)) : null,
                campo('Titulo', titulo),
                campo('URL de destino', h('div', { class: 'subida' }, url, probar), 'Solo se aceptan enlaces http:// o https://'),
                campo('Descripcion', h('div', null, desc, contDesc)),
                campo('Imagen de portada', imagen, 'PNG, JPG, GIF o WEBP (max. 3 MB). Haz clic en la vista previa para ajustar el encuadre.'),
                campo('Ajuste de la imagen', ajuste),
                h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Categorias'), cats),
                campo('Nivel necesario para verlo', tier, 'Los usuarios con un nivel menor ven la tarjeta bloqueada, sin la URL.'),
                destacado, visible, usarColorCat, filaColor),
            h('div', { class: 'editor-previa' }, h('div', { class: 'etiqueta', style: { marginBottom: '8px' } }, 'Vista previa'), previaTarjeta));
        previa();

        const guardar = async (cerrar, botonEl) => {
            const datos = {
                titulo: titulo.value.trim(), url: url.value.trim(), descripcion: desc.value.trim(), imagen: imagen.input.value.trim(),
                categorias: [...marcadas], tier: Number(tier.value), destacado: destacado.input.checked, visible: visible.input.checked,
                color: usarColorCat.input.checked ? '' : color.value, encuadre: { x: enc.x, y: enc.y, ajuste: ajuste.value }
            };
            if (!datos.titulo) { titulo.focus(); return toast('El titulo es obligatorio.', 'error'); }
            if (!urlSegura(datos.url) || datos.url.startsWith('/')) { url.focus(); return toast('La URL debe empezar por http:// o https://', 'error'); }
            let promesa;
            if (solicitud) promesa = api(`/api/admin/solicitudes/${encodeURIComponent(solicitud.id)}/aprobar`, { metodo: 'POST', cuerpo: datos });
            else if (l.id) promesa = api('/api/admin/enlaces/' + encodeURIComponent(l.id), { metodo: 'PUT', cuerpo: datos });
            else promesa = api('/api/admin/enlaces', { metodo: 'POST', cuerpo: datos });
            const r = await accion(promesa, solicitud ? 'Solicitud aprobada y enlace publicado.' : (l.id ? 'Enlace actualizado.' : 'Enlace creado.'), botonEl);
            if (r) { cerrar(); navegar(); }
        };
        const m = modal(solicitud ? 'Aprobar solicitud' : (l.id ? 'Editar enlace' : 'Nuevo enlace'), 'fa-solid fa-link', cuerpo, cerrar => [
            h('span', { class: 'mudo mini', style: { marginRight: 'auto', alignSelf: 'center' } }, 'Ctrl + Enter para guardar'),
            boton('Cancelar', null, 'btn-fantasma', cerrar),
            boton(solicitud ? 'Aprobar y publicar' : 'Guardar', 'fa-solid fa-check', 'btn-primario', e => guardar(cerrar, e.currentTarget))
        ], { ancho: true });
        m.fondo.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) m.fondo.querySelector('.btn-primario').click(); });
    }

    // ============================================================
    //  CATEGORIAS
    // ============================================================
    async function vistaCategorias(vista) {
        await cargarContenido();
        vaciar(vista);
        const cats = S.contenido.categorias;
        const cuenta = id => S.contenido.enlaces.filter(l => l.categorias.includes(id)).length;
        const mover = async (i, dir) => {
            const ids = cats.map(c => c.id);
            const j = i + dir;
            if (j < 0 || j >= ids.length) return;
            [ids[i], ids[j]] = [ids[j], ids[i]];
            if (await accion(api('/api/admin/categorias/orden', { metodo: 'POST', cuerpo: { ids } }))) navegar();
        };
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'bloque-cabecera' },
                h('p', { class: 'bloque-sub', style: { margin: 0 } }, 'El orden de esta lista es el orden de los filtros en el portal. Las categorias sensibles piden confirmacion antes de mostrarse.'),
                boton('Nueva categoria', 'fa-solid fa-plus', 'btn-primario', () => editorCategoria(null))),
            cats.length ? h('div', { class: 'lista' }, cats.map((c, i) => h('div', { class: 'item', style: { alignItems: 'center' } },
                h('div', { class: 'fila', style: { gap: '2px' } }, botonIcono('fa-solid fa-arrow-up', 'Subir', () => mover(i, -1)), botonIcono('fa-solid fa-arrow-down', 'Bajar', () => mover(i, 1))),
                h('span', { class: 'marca-icono', style: { color: colorSeguro(c.color, '#00e5ff'), borderColor: colorSeguro(c.color, '#00e5ff') } }, icono(c.icono)),
                h('div', { class: 'crecer' }, h('strong', null, c.nombre), h('div', { class: 'mini mudo' }, `${cuenta(c.id)} enlaces`)),
                c.sensible ? h('span', { class: 'insignia insignia-aviso' }, icono('fa-solid fa-triangle-exclamation'), 'Sensible') : null,
                botonIcono('fa-solid fa-pen', 'Editar', () => editorCategoria(c)),
                botonIcono('fa-solid fa-trash', 'Borrar', () => borrarCategoria(c, cuenta(c.id)), 'btn-peligro'))))
                : h('div', { class: 'vacio' }, icono('fa-solid fa-folder-open'), 'Aun no hay categorias.')));
    }

    function editorCategoria(c) {
        const nombre = entrada(c ? c.nombre : '', { maxlength: 40, placeholder: 'Ej. Juegos' });
        const ico = selectorIcono(c ? c.icono : 'fa-solid fa-folder');
        const color = h('input', { type: 'color', class: 'entrada-color', value: colorSeguro(c && c.color, '#00e5ff') });
        const sensible = interruptor('Contenido sensible', c && c.sensible, 'Sus enlaces solo se ven dentro de la categoria y tras aceptar un aviso.');
        modal(c ? 'Editar categoria' : 'Nueva categoria', 'fa-solid fa-folder', h('div', null,
            campo('Nombre', nombre), h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Icono'), ico), campo('Color', color), sensible),
            cerrar => [boton('Cancelar', null, 'btn-fantasma', cerrar), boton('Guardar', 'fa-solid fa-check', 'btn-primario', async e => {
                const datos = { nombre: nombre.value.trim(), icono: ico.input.value.trim(), color: color.value, sensible: sensible.input.checked };
                if (!datos.nombre) return toast('El nombre es obligatorio.', 'error');
                const r = await accion(c ? api('/api/admin/categorias/' + encodeURIComponent(c.id), { metodo: 'PUT', cuerpo: datos }) : api('/api/admin/categorias', { metodo: 'POST', cuerpo: datos }), 'Categoria guardada.', e.currentTarget);
                if (r) { cerrar(); navegar(); }
            })]);
    }

    async function borrarCategoria(c, enlaces) {
        if (!await dialogo({ titulo: 'Borrar categoria', mensaje: `Se borrara la categoria "${c.nombre}". Sus enlaces no se borran: solo pierden esta categoria.`, confirmar: 'Borrar categoria', peligro: true })) return;
        let borrarEnlaces = false;
        if (enlaces) {
            borrarEnlaces = Boolean(await dialogo({ titulo: '¿Y sus enlaces?', mensaje: `¿Quieres borrar tambien los enlaces que SOLO estan en "${c.nombre}"? Los que tengan otras categorias se conservan.`, confirmar: 'Si, borrarlos', cancelar: 'No, conservarlos', peligro: true }));
        }
        const r = await accion(api('/api/admin/categorias/' + encodeURIComponent(c.id), { metodo: 'DELETE', cuerpo: { borrarEnlaces } }), d => `Categoria borrada${d.enlacesBorrados ? ` y ${d.enlacesBorrados} enlaces` : ''}.`);
        if (r) navegar();
    }

    // ============================================================
    //  SOLICITUDES
    // ============================================================
    async function vistaSolicitudes(vista) {
        await cargarContenido();
        const r = await api('/api/admin/solicitudes');
        if (!r.ok) return;
        vaciar(vista);
        const pendientes = r.datos.filter(x => x.estado === 'pendiente');
        const revisadas = r.datos.filter(x => x.estado !== 'pendiente');
        const pest = S.pestanaSolicitudes;
        const lista = pest === 'pendiente' ? pendientes : revisadas;
        vista.appendChild(h('div', { class: 'pestanas', style: { maxWidth: '420px' } },
            h('button', { class: 'pestana' + (pest === 'pendiente' ? ' activa' : ''), onClick: () => { S.pestanaSolicitudes = 'pendiente'; navegar(); } }, `Pendientes (${pendientes.length})`),
            h('button', { class: 'pestana' + (pest !== 'pendiente' ? ' activa' : ''), onClick: () => { S.pestanaSolicitudes = 'historial'; navegar(); } }, `Historial (${revisadas.length})`)));
        if (!lista.length) return vista.appendChild(h('div', { class: 'vacio' }, icono('fa-solid fa-inbox'), pest === 'pendiente' ? 'No hay solicitudes pendientes.' : 'El historial esta vacio.'));
        const colores = { pendiente: 'insignia-aviso', aprobada: 'insignia-exito', rechazada: 'insignia-peligro' };
        vista.appendChild(h('div', { class: 'lista' }, lista.map(x => h('div', { class: 'item' },
            h('div', { class: 'crecer' },
                h('div', { class: 'fila envolver' }, h('strong', null, x.titulo), h('span', { class: 'insignia ' + colores[x.estado] }, x.estado), x.categoria ? chipCategoria(x.categoria) : null),
                h('a', { class: 'celda-url', href: urlSegura(x.url) || '#', target: '_blank', rel: 'noopener noreferrer' }, x.url),
                x.descripcion ? h('p', { class: 'tenue pequeno' }, x.descripcion) : null,
                x.motivoRechazo ? h('p', { class: 'mini mudo' }, 'Motivo del rechazo: ' + x.motivoRechazo) : null,
                h('div', { class: 'mini mudo', style: { marginTop: '6px' } }, `@${x.autor} · ${fechaCorta(x.fecha)}`)),
            x.estado === 'pendiente'
                ? h('div', { class: 'pila', style: { gap: '6px' } },
                    boton('Revisar y aprobar', 'fa-solid fa-check', 'btn-primario btn-sm', () => editorEnlace({ titulo: x.titulo, url: x.url, descripcion: x.descripcion, categorias: x.categoria ? [x.categoria] : [], tier: 0, visible: true }, x)),
                    boton('Rechazar', 'fa-solid fa-xmark', 'btn-peligro btn-sm', async () => {
                        const motivo = await dialogo({ titulo: 'Rechazar solicitud', mensaje: 'El usuario vera el motivo en "Mis solicitudes".', confirmar: 'Rechazar', peligro: true, campo: { etiqueta: 'Motivo (opcional)', multilinea: true, max: 300 } });
                        if (motivo === null) return;
                        if (await accion(api(`/api/admin/solicitudes/${encodeURIComponent(x.id)}/rechazar`, { metodo: 'POST', cuerpo: { motivo } }), 'Solicitud rechazada.')) navegar();
                    }))
                : botonIcono('fa-solid fa-trash', 'Quitar del historial', async () => { if (await accion(api('/api/admin/solicitudes/' + encodeURIComponent(x.id), { metodo: 'DELETE' }))) navegar(); }, 'btn-peligro')))));
    }

    // ============================================================
    //  COMENTARIOS
    // ============================================================
    async function vistaComentarios(vista) {
        const r = await api('/api/admin/comentarios');
        if (!r.ok) return;
        vaciar(vista);
        const seleccion = new Set();
        const buscar = entrada('', { class: 'entrada buscar', type: 'search', placeholder: 'Buscar por texto o autor...' });
        const zonaLote = h('div');
        const lista = h('div', { class: 'lista' });
        const dibujar = () => {
            const q = buscar.value.trim().toLowerCase();
            const filtrados = r.datos.filter(c => !q || c.texto.toLowerCase().includes(q) || c.autor.toLowerCase().includes(q));
            vaciar(zonaLote);
            if (seleccion.size) zonaLote.appendChild(h('div', { class: 'barra-lote' }, h('strong', null, `${seleccion.size} seleccionados`),
                boton('Borrar seleccionados', 'fa-solid fa-trash', 'btn-sm btn-peligro', async () => {
                    if (!await dialogo({ titulo: 'Borrar comentarios', mensaje: `Se borraran ${seleccion.size} comentarios.`, confirmar: 'Borrar', peligro: true })) return;
                    if (await accion(api('/api/admin/comentarios/lote', { metodo: 'POST', cuerpo: { ids: [...seleccion] } }), 'Comentarios borrados.')) navegar();
                }),
                boton('Quitar seleccion', null, 'btn-sm btn-fantasma', () => { seleccion.clear(); dibujar(); })));
            vaciar(lista);
            if (!filtrados.length) return lista.appendChild(h('div', { class: 'vacio' }, icono('fa-regular fa-comments'), 'No hay comentarios.'));
            filtrados.slice(0, 300).forEach(c => {
                const casilla = h('input', { type: 'checkbox', class: 'casilla', checked: seleccion.has(c.id), 'aria-label': 'Seleccionar comentario' });
                casilla.addEventListener('change', () => { casilla.checked ? seleccion.add(c.id) : seleccion.delete(c.id); dibujar(); });
                lista.appendChild(h('div', { class: 'item' }, casilla, avatar(c.autor, '', 34),
                    h('div', { class: 'crecer' },
                        h('div', { class: 'fila envolver' }, h('strong', null, '@' + c.autor), h('span', { class: 'mini mudo' }, fechaCorta(c.fecha) + (c.editadoEn ? ' · editado' : '')), h('span', { class: 'mini mudo' }, `${c.texto.length} caracteres`)),
                        h('p', null, c.texto)),
                    botonIcono('fa-solid fa-pen', 'Editar', async () => {
                        const texto = await dialogo({ titulo: 'Editar comentario', confirmar: 'Guardar', campo: { multilinea: true, valor: c.texto, max: 2000 } });
                        if (texto === null) return;
                        if (await accion(api('/api/admin/comentarios/' + encodeURIComponent(c.id), { metodo: 'PUT', cuerpo: { texto } }), 'Comentario editado.')) navegar();
                    }),
                    botonIcono('fa-solid fa-trash', 'Borrar', async () => {
                        if (!await dialogo({ titulo: 'Borrar comentario', mensaje: 'Esta accion no se puede deshacer.', confirmar: 'Borrar', peligro: true })) return;
                        if (await accion(api('/api/admin/comentarios/' + encodeURIComponent(c.id), { metodo: 'DELETE' }), 'Comentario borrado.')) navegar();
                    }, 'btn-peligro')));
            });
        };
        buscar.addEventListener('input', dibujar);
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'barra-herramientas' }, buscar, h('a', { class: 'btn btn-fantasma', href: '#comunidad' }, icono('fa-solid fa-sliders'), 'Limites de comentarios')),
            zonaLote, lista));
        dibujar();
    }

    // ============================================================
    //  USUARIOS
    // ============================================================
    async function vistaUsuarios(vista) {
        const [r, rb] = await Promise.all([api('/api/admin/usuarios'), api('/api/admin/baneados')]);
        if (!r.ok) return;
        S.contenido.niveles = r.datos.niveles;
        vaciar(vista);
        const buscar = entrada('', { class: 'entrada buscar', type: 'search', placeholder: 'Buscar usuario...' });
        const filtro = selector([['', 'Todos'], ['linea', 'En linea'], ['suscriptores', 'Con nivel'], ['baneados', 'Baneados']], '');
        const tabla = h('div', { class: 'tabla-envoltura' });
        const dibujar = () => {
            const q = buscar.value.trim().toLowerCase();
            const lista = r.datos.usuarios.filter(u => (!q || u.nombre.toLowerCase().includes(q))
                && (filtro.value !== 'linea' || u.enLinea) && (filtro.value !== 'suscriptores' || u.nivel > 0) && (filtro.value !== 'baneados' || u.baneado))
                .sort((a, b) => Number(b.enLinea) - Number(a.enLinea) || new Date(b.creadoEn) - new Date(a.creadoEn));
            vaciar(tabla);
            if (!lista.length) return tabla.appendChild(h('div', { class: 'vacio' }, icono('fa-solid fa-user-slash'), 'No hay usuarios.'));
            tabla.appendChild(h('table', { class: 'tabla' },
                h('thead', null, h('tr', null, h('th', null, 'Usuario'), h('th', null, 'Nivel'), h('th', { class: 'ocultar-movil' }, 'Registro'), h('th', { class: 'ocultar-movil' }, 'Ultima vez'), h('th', null, 'Estado'), h('th'))),
                h('tbody', null, lista.map(u => h('tr', null,
                    h('td', null, h('div', { class: 'fila' }, avatar(u.nombre, u.fotoPerfil, 32), h('div', null, h('div', { class: 'fila', style: { gap: '6px' } }, h('span', { class: 'punto' + (u.enLinea ? ' on' : ''), title: u.enLinea ? 'En linea' : 'Desconectado' }), h('strong', null, u.nombre)), h('div', { class: 'mini mudo' }, `${u.comentarios} comentarios`)))),
                    h('td', null, u.nivel ? h('span', { class: 'insignia insignia-oro' }, icono('fa-solid fa-crown'), nombreNivel(u.nivel)) : h('span', { class: 'mudo pequeno' }, 'Gratis'),
                        u.patreon.vinculado ? h('div', { class: 'mini ' + (u.patreon.activo ? 'tenue' : 'mudo') }, icono('fa-brands fa-patreon'), u.patreon.activo ? ' ' + (u.patreon.tierNombre || 'Activo') : ' Sin plan') : null,
                        u.nivelManual ? h('div', { class: 'mini mudo' }, 'Manual: ' + nombreNivel(u.nivelManual)) : null),
                    h('td', { class: 'ocultar-movil pequeno tenue' }, fechaRelativa(u.creadoEn)),
                    h('td', { class: 'ocultar-movil pequeno tenue' }, u.enLinea ? 'ahora' : fechaRelativa(u.vistoEn)),
                    h('td', null, h('div', { class: 'chips' },
                        u.baneado ? h('span', { class: 'insignia insignia-peligro', title: u.motivoBaneo }, icono('fa-solid fa-ban'), 'Baneado') : null,
                        u.expulsion ? h('span', { class: 'insignia insignia-aviso', title: u.expulsion.motivo }, 'Expulsado') : null,
                        u.sinAnuncios ? h('span', { class: 'insignia' }, 'Sin anuncios') : null)),
                    h('td', null, h('div', { class: 'acciones-fila' },
                        botonIcono('fa-solid fa-user-pen', 'Editar', () => editorUsuario(u)),
                        botonIcono('fa-solid fa-key', 'Cambiar clave', () => cambiarClaveUsuario(u)),
                        botonIcono('fa-solid fa-right-from-bracket', 'Expulsar (cerrar sesion)', () => expulsarUsuario(u)),
                        botonIcono(u.baneado ? 'fa-solid fa-unlock' : 'fa-solid fa-ban', u.baneado ? 'Quitar baneo' : 'Banear', () => banearUsuario(u), u.baneado ? 'btn-fantasma' : 'btn-peligro'),
                        botonIcono('fa-solid fa-trash', 'Borrar cuenta', () => borrarUsuario(u), 'btn-peligro'))))))));
        };
        buscar.addEventListener('input', dibujar);
        filtro.addEventListener('change', dibujar);
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'alerta alerta-info' }, icono('fa-solid fa-lock'), h('div', null, 'Las claves de los usuarios se guardan cifradas con hash: nadie puede verlas, tampoco la administracion. Puedes asignar una clave nueva con el boton de la llave.')),
            h('div', { class: 'barra-herramientas' }, buscar, filtro), tabla));
        dibujar();

        const baneados = rb.ok ? rb.datos : [];
        vista.appendChild(bloque('Dispositivos bloqueados', 'fa-solid fa-mobile-screen', 'Bloquear el dispositivo impide crear cuentas nuevas desde el mismo navegador.',
            baneados.length ? h('div', { class: 'lista' }, baneados.map(b => h('div', { class: 'item', style: { alignItems: 'center' } },
                h('div', { class: 'crecer' }, h('strong', null, b.nombre ? '@' + b.nombre : 'Dispositivo'), h('div', { class: 'mini mudo mono' }, b.dispositivoId), h('div', { class: 'mini tenue' }, 'Motivo: ' + b.motivo)),
                boton('Desbloquear', 'fa-solid fa-unlock', 'btn-sm', async () => { if (await accion(api('/api/admin/baneados/' + encodeURIComponent(b.dispositivoId), { metodo: 'DELETE' }), 'Dispositivo desbloqueado.')) navegar(); }))))
                : h('div', { class: 'vacio' }, 'No hay dispositivos bloqueados.')));
    }

    function editorUsuario(u) {
        const nombre = entrada(u.nombre, { maxlength: 24 });
        const nivel = selector(opcionesNivel(), u.nivelManual);
        const sinAnuncios = interruptor('Sin anuncios (forzado)', u.sinAnunciosForzado, 'Quita los anuncios aunque no tenga suscripcion.');
        modal('Editar @' + u.nombre, 'fa-solid fa-user-pen', h('div', null,
            campo('Nombre de usuario', nombre),
            campo('Nivel asignado manualmente', nivel, 'Se suma a Patreon: el usuario tendra el mayor de los dos. Util para regalar acceso.'),
            sinAnuncios),
            cerrar => [boton('Cancelar', null, 'btn-fantasma', cerrar), boton('Guardar', 'fa-solid fa-check', 'btn-primario', async e => {
                const r = await accion(api('/api/admin/usuarios/' + encodeURIComponent(u.id), { metodo: 'PUT', cuerpo: { nombre: nombre.value.trim(), nivelManual: Number(nivel.value), sinAnunciosForzado: sinAnuncios.input.checked } }), 'Usuario actualizado.', e.currentTarget);
                if (r) { cerrar(); navegar(); }
            })]);
    }

    function cambiarClaveUsuario(u) {
        const nueva = entrada('', { type: 'password', autocomplete: 'new-password', minlength: 6, maxlength: 128 });
        const repetir = entrada('', { type: 'password', autocomplete: 'new-password' });
        modal('Nueva clave para @' + u.nombre, 'fa-solid fa-key', h('div', null,
            h('p', { class: 'tenue pequeno', style: { marginTop: 0 } }, 'La clave se guardara cifrada y no podras volver a verla. Comunicasela al usuario por un medio seguro. Se cerraran todas sus sesiones.'),
            campo('Clave nueva', nueva, 'Minimo 6 caracteres.'), campo('Repite la clave', repetir)),
            cerrar => [boton('Cancelar', null, 'btn-fantasma', cerrar), boton('Cambiar clave', 'fa-solid fa-key', 'btn-primario', async e => {
                if (nueva.value.length < 6) return toast('La clave debe tener al menos 6 caracteres.', 'error');
                if (nueva.value !== repetir.value) return toast('Las claves no coinciden.', 'error');
                const r = await accion(api(`/api/admin/usuarios/${encodeURIComponent(u.id)}/clave`, { metodo: 'POST', cuerpo: { nueva: nueva.value } }), d => d.mensaje, e.currentTarget);
                if (r) cerrar();
            })]);
    }

    async function expulsarUsuario(u) {
        const motivo = await dialogo({ titulo: 'Expulsar a @' + u.nombre, mensaje: 'Se cerrara su sesion. Podra volver a entrar y vera el motivo.', confirmar: 'Expulsar', peligro: true, campo: { etiqueta: 'Motivo', multilinea: true, max: 300 } });
        if (motivo === null) return;
        if (await accion(api(`/api/admin/usuarios/${encodeURIComponent(u.id)}/expulsar`, { metodo: 'POST', cuerpo: { motivo } }), 'Usuario expulsado.')) navegar();
    }

    async function banearUsuario(u) {
        if (u.baneado) {
            if (!await dialogo({ titulo: 'Quitar baneo', mensaje: `@${u.nombre} podra volver a entrar.`, confirmar: 'Quitar baneo' })) return;
            if (await accion(api(`/api/admin/usuarios/${encodeURIComponent(u.id)}/banear`, { metodo: 'POST', cuerpo: { banear: false } }), 'Baneo retirado.')) navegar();
            return;
        }
        const motivo = await dialogo({ titulo: 'Banear a @' + u.nombre, mensaje: 'Se bloquearan la cuenta y su dispositivo. Vera el motivo al intentar entrar.', confirmar: 'Banear', peligro: true, campo: { etiqueta: 'Motivo', multilinea: true, max: 300 } });
        if (motivo === null) return;
        if (await accion(api(`/api/admin/usuarios/${encodeURIComponent(u.id)}/banear`, { metodo: 'POST', cuerpo: { banear: true, motivo } }), 'Usuario baneado.')) navegar();
    }

    async function borrarUsuario(u) {
        if (!await dialogo({ titulo: 'Borrar cuenta de @' + u.nombre, mensaje: 'Se borraran la cuenta y sus comentarios, y se desbloqueara su dispositivo. No se puede deshacer.', confirmar: 'Borrar cuenta', peligro: true })) return;
        if (await accion(api('/api/admin/usuarios/' + encodeURIComponent(u.id), { metodo: 'DELETE' }), 'Cuenta borrada.')) navegar();
    }

    // ============================================================
    //  REGISTRO Y LIMITES
    // ============================================================
    async function vistaComunidad(vista) {
        const c = await cargarConfig();
        vaciar(vista);
        const modo = selector([['abierto', 'Abierto: cualquiera puede registrarse'], ['pin', 'Con PIN: hace falta un codigo'], ['cerrado', 'Cerrado: nadie puede registrarse']], c.registro.modo);
        const pin = entrada('', { type: 'password', autocomplete: 'new-password', maxlength: 64, placeholder: c.registro.tienePin ? 'PIN guardado (cifrado). Escribe uno nuevo para cambiarlo' : 'Escribe un PIN' });
        const campoPin = campo('PIN de registro', pin, 'El PIN se guarda como hash: no se puede ver, solo reemplazar.');
        const togglePin = () => campoPin.classList.toggle('oculto', modo.value !== 'pin');
        modo.addEventListener('change', togglePin);
        togglePin();
        vista.appendChild(bloque('Registro de cuentas', 'fa-solid fa-user-plus', null, campo('Modo de registro', modo), campoPin,
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('registro', { modo: modo.value, pin: pin.value }, e.currentTarget).then(r => { if (r) navegar(); })))));

        const k = c.comentarios;
        const activos = interruptor('Comentarios activados', k.activos);
        const max = entrada(k.maxCaracteres, { type: 'number', min: 20, max: 2000 });
        const espera = entrada(k.esperaSegundos, { type: 'number', min: 0, max: 3600 });
        const porDia = entrada(k.maxPorDia, { type: 'number', min: 1, max: 1000 });
        vista.appendChild(bloque('Comentarios', 'fa-solid fa-comments', 'Limites para evitar spam. Se aplican en el servidor, no solo en la pagina.', activos,
            h('div', { class: 'rejilla-campos' },
                campo('Maximo de caracteres', max, 'Entre 20 y 2000.'),
                campo('Espera entre comentarios (segundos)', espera),
                campo('Comentarios maximos por usuario y dia', porDia)),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('comentarios', { activos: activos.input.checked, maxCaracteres: max.value, esperaSegundos: espera.value, maxPorDia: porDia.value }, e.currentTarget)))));

        const sol = c.solicitudes;
        const solActivas = interruptor('Permitir que los usuarios sugieran enlaces', sol.activas);
        const maxPend = entrada(sol.maxPendientes, { type: 'number', min: 1, max: 50 });
        vista.appendChild(bloque('Solicitudes de enlaces', 'fa-solid fa-inbox', null, solActivas,
            campo('Solicitudes pendientes maximas por usuario', maxPend),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('solicitudes', { activas: solActivas.input.checked, maxPendientes: maxPend.value }, e.currentTarget)))));
    }

    // ============================================================
    //  PATREON
    // ============================================================
    async function vistaPatreon(vista) {
        const c = await cargarConfig();
        vaciar(vista);
        const p = c.patreon;
        const url = entrada(p.url, { type: 'url', placeholder: 'https://www.patreon.com/tu_pagina' });
        const clientId = entrada(p.clientId, { placeholder: p.desdeEntorno.clientId ? 'Definido en variables de entorno' : 'Client ID' });
        const secreto = entrada('', { type: 'password', autocomplete: 'off', placeholder: p.tieneClientSecret ? 'Guardado (cifrado). Escribe para reemplazar' : 'Client Secret' });
        const creator = entrada('', { type: 'password', autocomplete: 'off', placeholder: p.tieneCreatorToken ? 'Guardado (cifrado). Escribe para reemplazar' : 'Creator Access Token' });
        const callback = entrada(p.urlCallback, { readonly: true });
        const estadoSecreto = ok => h('span', { class: 'secreto-estado ' + (ok ? 'tenue' : 'mudo') }, icono(ok ? 'fa-solid fa-lock' : 'fa-regular fa-circle'), ok ? 'Guardado cifrado' : 'Sin configurar');
        const guardar = (extra, btn) => guardarConfig('patreon', { url: url.value.trim(), clientId: clientId.value.trim(), clientSecret: secreto.value, creatorToken: creator.value, ...extra }, btn).then(r => { if (r) navegar(); });

        vista.appendChild(h('div', { class: 'alerta ' + (p.oauthActivo ? 'alerta-exito' : 'alerta-info') }, icono('fa-brands fa-patreon'),
            h('div', null, h('strong', null, p.oauthActivo ? 'Vinculacion con Patreon activa' : 'Vinculacion con Patreon sin configurar'),
                p.oauthActivo ? 'Los usuarios pueden vincular su cuenta y reciben automaticamente el nivel de su suscripcion.' : 'Con solo la URL ya aparece el boton "Apoyar". Para dar niveles automaticos, configura el cliente OAuth abajo.')));

        vista.appendChild(bloque('Tu pagina de Patreon', 'fa-solid fa-hand-holding-heart', 'Donde los visitantes pueden suscribirse o donar.',
            campo('URL de tu Patreon', url),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardar({}, e.currentTarget)))));

        vista.appendChild(bloque('Vinculacion de cuentas (OAuth)', 'fa-solid fa-link', null,
            h('ol', { class: 'tenue pequeno', style: { paddingLeft: '18px', marginTop: 0 } },
                h('li', null, 'Entra en ', h('a', { href: 'https://www.patreon.com/portal/registration/register-clients', target: '_blank', rel: 'noopener' }, 'patreon.com/portal/registration/register-clients'), ' y crea un cliente.'),
                h('li', null, 'En "Redirect URIs" pega exactamente la URL de retorno de abajo.'),
                h('li', null, 'Copia aqui el Client ID, el Client Secret y el Creator Access Token.'),
                h('li', null, 'Guarda y pulsa "Cargar niveles desde Patreon".')),
            campo('URL de retorno (Redirect URI)', h('div', { class: 'copiar' }, callback, boton('Copiar', 'fa-solid fa-copy', 'btn-fantasma', () => { navigator.clipboard.writeText(callback.value).then(() => toast('Copiado.', 'exito')); })),
                'Si usas un dominio propio, define PUBLIC_URL en Render para que esta URL sea la correcta.'),
            h('div', { class: 'rejilla-campos' },
                campo('Client ID', clientId),
                h('div', null, campo('Client Secret', secreto), h('div', { class: 'fila', style: { marginTop: '-8px', marginBottom: '12px' } }, estadoSecreto(p.tieneClientSecret),
                    p.tieneClientSecret ? boton('Borrar', null, 'btn-fantasma btn-sm', e => guardar({ borrarClientSecret: true }, e.currentTarget)) : null))),
            h('div', null, campo('Creator Access Token', creator, 'Se usa para leer tus niveles (tiers). Lo encuentras en la pagina de tu cliente.'),
                h('div', { class: 'fila', style: { marginTop: '-8px', marginBottom: '12px' } }, estadoSecreto(p.tieneCreatorToken),
                    p.tieneCreatorToken ? boton('Borrar', null, 'btn-fantasma btn-sm', e => guardar({ borrarCreatorToken: true }, e.currentTarget)) : null)),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardar({}, e.currentTarget)))));

        const tiers = p.tiers;
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'bloque-cabecera' },
                h('div', null, h('h2', { class: 'bloque-titulo' }, icono('fa-solid fa-layer-group'), 'Niveles (tiers)'),
                    h('p', { class: 'bloque-sub', style: { margin: 0 } }, p.tiersActualizados ? 'Actualizados ' + fechaRelativa(p.tiersActualizados) + '. El nivel 1 es el mas barato.' : 'Sin cargar: se usan niveles genericos (Nivel 1 a 5).')),
                boton('Cargar niveles desde Patreon', 'fa-solid fa-rotate', 'btn-contorno', async e => {
                    if (await accion(api('/api/admin/patreon/tiers', { metodo: 'POST' }), d => d.mensaje, e.currentTarget)) navegar();
                })),
            tiers.length ? h('div', { class: 'lista' }, tiers.map(t => {
                const mensaje = areaTexto(p.mensajes[t.id] || '', { rows: 2, maxlength: 500, placeholder: 'Mensaje o beneficios extra que veran los usuarios (opcional)' });
                return h('div', { class: 'item' },
                    h('span', { class: 'insignia insignia-oro' }, 'Nivel ' + t.nivel),
                    h('div', { class: 'crecer' }, h('div', { class: 'fila' }, h('strong', null, t.nombre), h('span', { class: 'tenue' }, '$' + t.precio.toFixed(2) + '/mes')), mensaje),
                    boton('Guardar', null, 'btn-sm', async e => { await accion(api('/api/admin/patreon/mensajes/' + encodeURIComponent(t.id), { metodo: 'PUT', cuerpo: { mensaje: mensaje.value } }), 'Mensaje guardado.', e.currentTarget); }));
            })) : h('div', { class: 'vacio' }, 'Aun no se cargaron niveles desde Patreon.')));
    }

    // ============================================================
    //  ANUNCIOS
    // ============================================================
    async function vistaAnuncios(vista) {
        const c = await cargarConfig();
        vaciar(vista);
        const a = c.anuncios;
        const activos = interruptor('Mostrar anuncios', a.activos, 'Los usuarios con nivel de Patreon o "sin anuncios" nunca los ven.');
        const script = areaTexto(a.bannerScript, { class: 'area codigo', rows: 6, maxlength: 8000, placeholder: '<script ...></script>' });
        const imagen = campoSubida(a.bannerImagen, 'image/png,image/jpeg,image/gif,image/webp');
        const enlace = entrada(a.bannerLink, { type: 'url', placeholder: 'https://...' });
        const direct = entrada(a.directLink, { type: 'url', placeholder: 'https://...' });
        vista.appendChild(bloque('Anuncios', 'fa-solid fa-bullhorn', 'Compatible con Adsterra, PropellerAds y cualquier red que de un codigo HTML. Consulta GUIA_ADSTERRA.md.',
            activos,
            h('hr', { class: 'separador' }),
            campo('Banner por codigo (script)', script, 'Se ejecuta aislado dentro de un iframe. Si hay codigo, se usa este en vez del banner por imagen.'),
            h('div', { class: 'rejilla-campos' }, campo('Banner por imagen (728x90)', imagen), campo('Enlace del banner por imagen', enlace)),
            campo('Direct Link / Smart Link', direct, 'Se abre en otra pestana cuando un usuario sin suscripcion abre un enlace.'),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('anuncios', { activos: activos.input.checked, bannerScript: script.value, bannerImagen: imagen.input.value.trim(), bannerLink: enlace.value.trim(), directLink: direct.value.trim() }, e.currentTarget)))));
    }

    // ============================================================
    //  APARIENCIA Y MUSICA
    // ============================================================
    async function vistaApariencia(vista) {
        const c = await cargarConfig();
        vaciar(vista);
        const s = c.sitio;
        const nombre = entrada(s.nombre, { maxlength: 60 });
        const eslogan = entrada(s.eslogan, { maxlength: 120 });
        const ico = selectorIcono(s.icono);
        const c1 = h('input', { type: 'color', class: 'entrada-color', value: colorSeguro(s.colorPrimario, '#00e5ff') });
        const c2 = h('input', { type: 'color', class: 'entrada-color', value: colorSeguro(s.colorSecundario, '#ff2bd6') });
        [c1, c2].forEach(x => x.addEventListener('input', () => window.Nexus.aplicarTema({ colorPrimario: c1.value, colorSecundario: c2.value })));
        const bienvenida = areaTexto(s.bienvenida, { rows: 3, maxlength: 1000, placeholder: 'Texto que aparece bajo el titulo del portal' });
        const pie = areaTexto(s.piePagina, { rows: 2, maxlength: 300, placeholder: 'Texto del pie de pagina (ademas de los creditos de la plantilla)' });
        const crt = interruptor('Efecto CRT activado por defecto', s.crtPorDefecto, 'Cada visitante puede apagarlo o encenderlo.');
        const publico = interruptor('Contenido visible sin iniciar sesion', s.accesoPublico, 'Si esta apagado, hay que registrarse para ver enlaces y comentarios.');
        vista.appendChild(bloque('Identidad del sitio', 'fa-solid fa-palette', null,
            h('div', { class: 'rejilla-campos' }, campo('Nombre del sitio', nombre), campo('Eslogan', eslogan)),
            h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Icono'), ico),
            h('div', { class: 'rejilla-campos' }, campo('Color principal', c1), campo('Color secundario', c2)),
            campo('Texto de bienvenida', bienvenida), campo('Pie de pagina', pie), crt, publico,
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('sitio', {
                nombre: nombre.value, eslogan: eslogan.value, icono: ico.input.value.trim(), colorPrimario: c1.value, colorSecundario: c2.value,
                bienvenida: bienvenida.value, piePagina: pie.value, crtPorDefecto: crt.input.checked, accesoPublico: publico.input.checked
            }, e.currentTarget)))));

        const m = c.musica;
        const urlMusica = campoSubida(m.url, 'audio/mpeg');
        const activa = interruptor('Musica activada por defecto', m.activa, 'Los navegadores solo la reproducen despues de la primera interaccion del visitante.');
        const volumen = h('input', { type: 'range', min: 0, max: 100, value: Math.round((m.volumen ?? 0.4) * 100), style: { width: '100%', accentColor: 'var(--primario)' } });
        const valorVol = h('span', { class: 'mudo mini' }, volumen.value + '%');
        volumen.addEventListener('input', () => { valorVol.textContent = volumen.value + '%'; });
        vista.appendChild(bloque('Musica de fondo', 'fa-solid fa-music', null,
            campo('Archivo de musica', urlMusica, 'MP3 de hasta 8 MB, una URL https:// o /musica/fondo.mp3. Dejalo vacio para quitar la musica.'),
            activa, h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Volumen inicial ', valorVol), volumen),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', e => guardarConfig('musica', { url: urlMusica.input.value.trim(), activa: activa.input.checked, volumen: volumen.value / 100 }, e.currentTarget)))));
    }

    // ============================================================
    //  SERVIDORES
    // ============================================================
    const TIPOS_SERVIDOR = [['local', 'Local / redireccion de puertos'], ['aws', 'Amazon Web Services'], ['gcp', 'Google Cloud'], ['azure', 'Microsoft Azure'], ['digitalocean', 'DigitalOcean'], ['linode', 'Linode / Akamai'], ['vultr', 'Vultr'], ['otro', 'Otro']];

    async function vistaServidores(vista) {
        const r = await api('/api/admin/servidores');
        if (!r.ok) return;
        vaciar(vista);
        vista.appendChild(h('section', { class: 'bloque' },
            h('div', { class: 'bloque-cabecera' },
                h('p', { class: 'bloque-sub', style: { margin: 0 } }, 'Inventario privado de tus servidores. Las claves y llaves privadas se guardan cifradas y son de solo escritura: no se vuelven a mostrar.'),
                boton('Nuevo servidor', 'fa-solid fa-plus', 'btn-primario', () => editorServidor(null))),
            r.datos.length ? h('div', { class: 'lista' }, r.datos.map(x => h('div', { class: 'item', style: { alignItems: 'center' } },
                h('span', { class: 'punto' + (x.activo ? ' on' : '') }),
                h('div', { class: 'crecer' },
                    h('div', { class: 'fila envolver' }, h('strong', null, x.nombre), h('span', { class: 'insignia' }, (TIPOS_SERVIDOR.find(t => t[0] === x.tipo) || [0, x.tipo])[1]), x.region ? h('span', { class: 'insignia' }, x.region) : null),
                    h('div', { class: 'mini mono tenue' }, `${x.usuario ? x.usuario + '@' : ''}${x.host || 'sin host'}:${x.puerto}`),
                    x.tieneSecreto ? h('div', { class: 'mini mudo' }, icono('fa-solid fa-lock'), ' Clave guardada (cifrada)') : null,
                    x.notas ? h('p', { class: 'mini tenue' }, x.notas) : null),
                urlSegura(x.panel) ? h('a', { class: 'btn btn-fantasma btn-sm', href: urlSegura(x.panel), target: '_blank', rel: 'noopener noreferrer' }, icono('fa-solid fa-arrow-up-right-from-square'), 'Panel') : null,
                botonIcono('fa-solid fa-copy', 'Copiar comando SSH', () => navigator.clipboard.writeText(`ssh ${x.usuario ? x.usuario + '@' : ''}${x.host} -p ${x.puerto}`).then(() => toast('Comando copiado.', 'exito'))),
                botonIcono('fa-solid fa-pen', 'Editar', () => editorServidor(x)),
                botonIcono('fa-solid fa-trash', 'Borrar', async () => {
                    if (!await dialogo({ titulo: 'Borrar servidor', mensaje: `Se borrara "${x.nombre}".`, confirmar: 'Borrar', peligro: true })) return;
                    if (await accion(api('/api/admin/servidores/' + encodeURIComponent(x.id), { metodo: 'DELETE' }), 'Servidor borrado.')) navegar();
                }, 'btn-peligro'))))
                : h('div', { class: 'vacio' }, icono('fa-solid fa-server'), 'No hay servidores registrados.')));
    }

    function editorServidor(x) {
        const d = x || { tipo: 'otro', puerto: 22, activo: true };
        const nombre = entrada(d.nombre, { maxlength: 60 });
        const tipo = selector(TIPOS_SERVIDOR, d.tipo);
        const host = entrada(d.host, { maxlength: 200, placeholder: '192.168.1.10 o mi-servidor.com' });
        const puerto = entrada(d.puerto, { type: 'number', min: 1, max: 65535 });
        const usuario = entrada(d.usuario, { maxlength: 60, placeholder: 'root, ubuntu...' });
        const secreto = areaTexto('', { rows: 2, class: 'area codigo', placeholder: d.tieneSecreto ? 'Clave guardada (cifrada). Escribe para reemplazarla' : 'Contrasena o llave privada (opcional)' });
        const borrarSecreto = interruptor('Borrar la clave guardada', false);
        const panel = entrada(d.panel, { type: 'url', placeholder: 'https://...' });
        const region = entrada(d.region, { maxlength: 60 });
        const notas = areaTexto(d.notas, { rows: 2, maxlength: 1000 });
        const activo = interruptor('Activo', d.activo);
        modal(x ? 'Editar servidor' : 'Nuevo servidor', 'fa-solid fa-server', h('div', null,
            h('div', { class: 'rejilla-campos' }, campo('Nombre', nombre), campo('Proveedor', tipo), campo('Host / IP', host), campo('Puerto SSH', puerto), campo('Usuario', usuario), campo('Region', region)),
            campo('Clave o llave privada', secreto, 'Se guarda cifrada y nunca se vuelve a mostrar.'),
            d.tieneSecreto ? borrarSecreto : null,
            campo('URL del panel', panel), campo('Notas', notas), activo),
            cerrar => [boton('Cancelar', null, 'btn-fantasma', cerrar), boton('Guardar', 'fa-solid fa-check', 'btn-primario', async e => {
                const datos = { nombre: nombre.value.trim(), tipo: tipo.value, host: host.value.trim(), puerto: Number(puerto.value), usuario: usuario.value.trim(), secreto: secreto.value, borrarSecreto: borrarSecreto.input.checked, panel: panel.value.trim(), region: region.value.trim(), notas: notas.value, activo: activo.input.checked };
                if (!datos.nombre) return toast('El nombre es obligatorio.', 'error');
                const r = await accion(x ? api('/api/admin/servidores/' + encodeURIComponent(x.id), { metodo: 'PUT', cuerpo: datos }) : api('/api/admin/servidores', { metodo: 'POST', cuerpo: datos }), 'Servidor guardado.', e.currentTarget);
                if (r) { cerrar(); navegar(); }
            })], { ancho: true });
    }

    // ============================================================
    //  DATOS Y RESPALDOS
    // ============================================================
    async function vistaDatos(vista) {
        const r = await api('/api/admin/resumen');
        if (!r.ok) return;
        S.resumen = r.datos;
        actualizarEstadoGuardado();
        vaciar(vista);
        const a = r.datos.almacen;
        const fila = (k, v) => h('tr', null, h('td', { class: 'tenue', style: { width: '200px' } }, k), h('td', null, v));
        vista.appendChild(bloque('Almacenamiento', infoAlmacen(a).icono, infoAlmacen(a).texto,
            h('table', { class: 'tabla' }, h('tbody', null,
                fila('Destino', a.descripcion),
                fila('Cifrado', a.cifrado + ' (clave DATA_KEY)'),
                fila('Ultimo guardado', a.ultimoGuardado ? fechaCorta(a.ultimoGuardado) : 'nunca'),
                fila('Guardados en esta sesion', String(a.guardados)),
                fila('Estado', a.ultimoError ? h('span', { style: { color: 'var(--peligro)' } }, a.ultimoError) : (a.pendiente ? 'Hay cambios pendientes' : 'Todo guardado')))),
            a.avisos.map(x => h('div', { class: 'alerta alerta-aviso', style: { marginTop: '12px' } }, icono('fa-solid fa-triangle-exclamation'), h('div', null, x))),
            h('div', { class: 'acciones-form' },
                boton('Probar conexion', 'fa-solid fa-plug', 'btn-fantasma', async e => {
                    const d = await accion(api('/api/admin/almacen/probar', { metodo: 'POST' }), null, e.currentTarget);
                    if (d) toast('Conexion correcta: ' + d.resultado.detalle + ((d.resultado.avisos || []).length ? '. ' + d.resultado.avisos.join(' ') : ''), d.resultado.avisos && d.resultado.avisos.length ? 'aviso' : 'exito', 7000);
                }),
                boton('Guardar ahora', 'fa-solid fa-floppy-disk', 'btn-primario', async e => { if (await accion(api('/api/admin/almacen/guardar', { metodo: 'POST' }), 'Datos guardados.', e.currentTarget)) navegar(); }))));

        const restaurar = h('input', { type: 'file', accept: '.enc,.json', class: 'oculto' });
        restaurar.addEventListener('change', async () => {
            const archivo = restaurar.files[0];
            restaurar.value = '';
            if (!archivo) return;
            if (!await dialogo({ titulo: 'Restaurar respaldo', mensaje: 'Se reemplazaran TODOS los datos actuales por los del respaldo (antes se guarda una copia cifrada del estado actual). Tu cuenta de admin se conserva.', confirmar: 'Restaurar', peligro: true })) return;
            const d = await accion(api('/api/admin/respaldo', { metodo: 'POST', crudo: await archivo.arrayBuffer() }), x => x.mensaje);
            if (d) navegar();
        });
        vista.appendChild(bloque('Respaldo completo', 'fa-solid fa-box-archive', 'El respaldo va cifrado: solo se puede restaurar con la misma DATA_KEY. Tambien acepta respaldos JSON de la version anterior (se convierten y se cifran).',
            h('div', { class: 'acciones-form', style: { justifyContent: 'flex-start' } },
                boton('Descargar respaldo cifrado', 'fa-solid fa-download', 'btn-primario', () => descargar('/api/admin/respaldo')),
                boton('Restaurar respaldo', 'fa-solid fa-upload', 'btn-peligro', () => restaurar.click()), restaurar)));

        const importar = h('input', { type: 'file', accept: '.json', class: 'oculto' });
        importar.addEventListener('change', async () => {
            const archivo = importar.files[0];
            importar.value = '';
            if (!archivo) return;
            let datos;
            try { datos = JSON.parse(await archivo.text()); } catch (e) { return toast('El archivo no es un JSON valido.', 'error'); }
            const importarCon = async (modo, cerrar, btn) => {
                const d = await accion(api('/api/admin/importar/contenido', { metodo: 'POST', cuerpo: { datos, modo } }), x => x.mensaje, btn);
                if (d) { cerrar(); navegar(); }
            };
            modal('Importar contenido', 'fa-solid fa-file-import',
                h('p', { class: 'tenue' }, '"Anadir" suma las categorias y enlaces nuevos (omite URLs repetidas). "Reemplazar" borra los actuales y deja solo los del archivo.'),
                cerrar => [boton('Cancelar', null, 'btn-fantasma', cerrar),
                    boton('Reemplazar todo', 'fa-solid fa-triangle-exclamation', 'btn-peligro', e => importarCon('reemplazar', cerrar, e.currentTarget)),
                    boton('Anadir', 'fa-solid fa-plus', 'btn-primario', e => importarCon('anadir', cerrar, e.currentTarget))]);
        });
        vista.appendChild(bloque('Contenido (categorias y enlaces)', 'fa-solid fa-file-export', 'Exporta o importa solo el contenido publico en JSON legible, por ejemplo para compartir tu coleccion o pasarla a otro sitio con esta plantilla.',
            h('div', { class: 'acciones-form', style: { justifyContent: 'flex-start' } },
                boton('Exportar contenido', 'fa-solid fa-file-export', 'btn-fantasma', () => descargar('/api/admin/exportar/contenido')),
                boton('Importar contenido', 'fa-solid fa-file-import', 'btn-fantasma', () => importar.click()), importar)));
    }

    // ============================================================
    //  CUENTA ADMIN
    // ============================================================
    async function vistaCuenta(vista) {
        const c = await cargarConfig();
        vaciar(vista);
        const usuario = entrada(c.admin.usuario, { maxlength: 24, autocomplete: 'username' });
        const actual = entrada('', { type: 'password', autocomplete: 'current-password' });
        const nueva = entrada('', { type: 'password', autocomplete: 'new-password', minlength: 8 });
        const repetir = entrada('', { type: 'password', autocomplete: 'new-password' });
        vista.appendChild(bloque('Cuenta de administrador', 'fa-solid fa-user-shield',
            c.admin.origen === 'env' ? 'Ahora mismo se usan las credenciales de las variables ADMIN_USER / ADMIN_PASS. Al cambiarlas aqui, el panel pasa a tener prioridad.' : 'Credenciales gestionadas desde el panel. Para recuperarlas, arranca el servidor con ADMIN_RESET=true y vuelven a valer ADMIN_USER / ADMIN_PASS.',
            campo('Usuario', usuario, '3 a 24 caracteres: letras, numeros, punto, guion o guion bajo.'),
            campo('Clave actual', actual),
            h('div', { class: 'rejilla-campos' }, campo('Clave nueva (opcional)', nueva, 'Minimo 8 caracteres.'), campo('Repite la clave nueva', repetir)),
            h('div', { class: 'alerta alerta-info' }, icono('fa-solid fa-lock'), h('div', null, 'La clave se guarda con hash scrypt dentro de la base cifrada: nunca se almacena ni se muestra en texto plano.')),
            h('div', { class: 'acciones-form' }, boton('Guardar', 'fa-solid fa-check', 'btn-primario', async e => {
                if (nueva.value && nueva.value !== repetir.value) return toast('Las claves nuevas no coinciden.', 'error');
                if (nueva.value && nueva.value.length < 8) return toast('La clave nueva debe tener al menos 8 caracteres.', 'error');
                const r = await accion(api('/api/admin/cuenta', { metodo: 'PUT', cuerpo: { usuario: usuario.value.trim(), claveActual: actual.value, claveNueva: nueva.value } }), 'Cuenta actualizada.', e.currentTarget);
                if (r) navegar();
            }))));
        vista.appendChild(bloqueDosPasos(c.admin.dosPasos));
    }

    function bloqueDosPasos(d) {
        const clave = entrada('', { type: 'password', autocomplete: 'current-password' });
        const codigo = entrada('', { autocomplete: 'one-time-code', maxlength: 20 });
        const acciones = (...b) => h('div', { class: 'acciones-form' }, ...b);
        const titulo = ['Verificacion en 2 pasos', 'fa-solid fa-shield-halved'];

        if (d.metodo) {
            const nombre = d.metodo === 'app' ? 'app de autenticacion' : 'correo a ' + d.correo;
            return bloque(...titulo, `Activa con ${nombre}. Codigos de respaldo sin usar: ${d.codigosRestantes}. Para cambiar de metodo, desactivala y vuelve a activarla.`,
                campo('Clave actual', clave),
                campo('Codigo de verificacion', codigo, 'De la app, del correo o un codigo de respaldo.'),
                acciones(
                    d.metodo === 'correo' ? boton('Enviarme un codigo', 'fa-solid fa-envelope', 'btn-fantasma', e => accion(api('/api/admin/2fa/enviar', { metodo: 'POST' }), 'Codigo enviado.', e.currentTarget)) : null,
                    boton('Desactivar', 'fa-solid fa-power-off', 'btn-peligro', async e => {
                        if (await accion(api('/api/admin/2fa/desactivar', { metodo: 'POST', cuerpo: { claveActual: clave.value, codigo: codigo.value } }), 'Verificacion en 2 pasos desactivada.', e.currentTarget)) navegar();
                    })));
        }

        const destino = entrada('', { type: 'email', placeholder: 'tucorreo@gmail.com', autocomplete: 'email' });
        const paso2 = h('div', { class: 'oculto' });

        async function empezar(metodo, botonEl) {
            const r = await accion(api('/api/admin/2fa/iniciar', { metodo: 'POST', cuerpo: { metodo, claveActual: clave.value, correo: destino.value.trim() } }), null, botonEl);
            if (!r) return;
            codigo.value = '';
            vaciar(paso2).classList.remove('oculto');
            paso2.append(
                metodo === 'app'
                    ? h('div', null,
                        h('p', { class: 'tenue' }, 'Escanea este QR con Google Authenticator, Microsoft Authenticator o Authy, o escribe la clave a mano.'),
                        h('img', { src: r.qr, alt: 'Codigo QR', width: 220, height: 220 }),
                        h('p', { style: { overflowWrap: 'anywhere' } }, h('code', null, r.secreto)))
                    : h('p', { class: 'tenue' }, 'Te enviamos un codigo a ' + destino.value.trim() + '.'),
                campo('Codigo de 6 digitos', codigo),
                acciones(boton('Confirmar y activar', 'fa-solid fa-check', 'btn-primario', async e => {
                    const ok = await accion(api('/api/admin/2fa/confirmar', { metodo: 'POST', cuerpo: { codigo: codigo.value } }), 'Verificacion en 2 pasos activada.', e.currentTarget);
                    if (ok) mostrarCodigos(ok.codigos);
                })));
            codigo.focus();
        }

        return bloque(...titulo, 'Pide un segundo codigo al entrar al panel, ademas de la clave.',
            campo('Clave actual', clave),
            campo('Correo para recibir codigos (solo metodo por correo)', destino,
                d.correoDisponible ? null : 'El envio de correo no esta configurado todavia: define GMAIL_USER y GMAIL_APP_PASSWORD, o vincula Google (ver README).'),
            acciones(
                boton('Usar app de autenticacion', 'fa-solid fa-mobile-screen', 'btn-primario', e => empezar('app', e.currentTarget)),
                boton('Usar correo', 'fa-solid fa-envelope', 'btn-fantasma', e => empezar('correo', e.currentTarget), { disabled: !d.correoDisponible })),
            paso2);
    }

    // Los codigos de respaldo se muestran una sola vez
    function mostrarCodigos(codigos) {
        const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true' });
        fondo.dataset.fijo = '1';
        fondo.appendChild(h('div', { class: 'modal' },
            h('h3', null, icono('fa-solid fa-key'), 'Codigos de respaldo'),
            h('p', { class: 'tenue' }, 'Guardalos en un lugar seguro: no se vuelven a mostrar. Cada uno sirve una sola vez si pierdes el telefono o el correo.'),
            h('pre', { style: { userSelect: 'all', textAlign: 'center' } }, codigos.join('\n')),
            h('div', { class: 'modal-acciones' }, boton('Ya los guarde', 'fa-solid fa-check', 'btn-primario', () => { fondo.remove(); navegar(); }))));
        document.body.appendChild(fondo);
    }

    // ============================================================
    //  ARRANQUE
    // ============================================================
    if (window.NEXUS && window.NEXUS.sitio) window.Nexus.aplicarTema(window.NEXUS.sitio);
    if (S.token) entrarPanel(); else mostrarLogin();
})();
