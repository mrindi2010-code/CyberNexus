/* ============================================================
   CYBER NEXUS v3 - Logica del portal
   ============================================================ */
(function () {
    'use strict';
    const { h, icono, vaciar, $, $$, urlSegura, colorSeguro, toast, abrirModal, cerrarModal, dialogo, fechaRelativa, avatar, contadorCaracteres } = window.Nexus;

    const estado = {
        sitio: window.NEXUS || null,
        usuario: null,
        categorias: [],
        enlaces: [],
        filtro: 'todas',
        sensiblesAceptadas: new Set(),
        comentarios: [],
        editandoComentario: null,
        latido: null,
        ultimaInteraccion: Date.now()
    };

    // ============================================================
    //  API
    // ============================================================
    function dispositivoId() {
        let id = localStorage.getItem('nexus_dispositivo');
        if (!id) {
            id = 'D-' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
            localStorage.setItem('nexus_dispositivo', id);
        }
        return id;
    }

    const token = () => localStorage.getItem('nexus_token') || '';

    async function api(ruta, { metodo = 'GET', cuerpo, keepalive } = {}) {
        const cabeceras = { 'X-Device-Id': dispositivoId() };
        if (token()) cabeceras.Authorization = 'Bearer ' + token();
        if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
        let res;
        try {
            res = await fetch(ruta, { method: metodo, headers: cabeceras, body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined, keepalive });
        } catch (e) {
            return { ok: false, estado: 0, datos: { error: 'Sin conexion con el servidor.' } };
        }
        const datos = await res.json().catch(() => ({}));
        return { ok: res.ok, estado: res.status, datos };
    }

    // ============================================================
    //  TEMA, MARCA, MUSICA Y CRT
    // ============================================================
    function aplicarSitio() {
        const s = estado.sitio.sitio;
        window.Nexus.aplicarTema(s);
        $('#marca-icono').className = /^fa-(solid|regular|brands) fa-[a-z0-9-]+$/.test(s.icono) ? s.icono : 'fa-solid fa-satellite-dish';
        $('#marca-nombre').textContent = s.nombre;
        $('#marca-eslogan').textContent = s.eslogan;
        $('#heroe-titulo').textContent = s.nombre;
        $('#heroe-texto').textContent = s.bienvenida || s.eslogan || '';
        $('#pie-texto').textContent = s.piePagina || '';
        document.title = s.nombre + (s.eslogan ? ' - ' + s.eslogan : '');
        const p = estado.sitio.patreon;
        $('#btn-apoyar').classList.toggle('oculto', !(p.url || p.tiers.length || p.oauth));
        const max = estado.sitio.comentarios.maxCaracteres;
        $('#nuevo-comentario').maxLength = max;
        $('#editar-comentario').maxLength = max;
    }

    function crtActivo() {
        const guardado = localStorage.getItem('nexus_crt');
        return guardado ? guardado === 'on' : Boolean(estado.sitio.sitio.crtPorDefecto);
    }

    function aplicarCRT() {
        const activo = crtActivo();
        $('#capa-crt').classList.toggle('oculto', !activo);
        $('#btn-crt').classList.toggle('activo', activo);
        $('#btn-crt').setAttribute('aria-pressed', String(activo));
    }

    function musicaActiva() {
        const guardado = localStorage.getItem('nexus_musica');
        return guardado ? guardado === 'on' : Boolean(estado.sitio.musica.activa);
    }

    function aplicarMusica() {
        const m = estado.sitio.musica;
        const reproductor = $('#reproductor');
        const src = urlSegura(m.url);
        $('#btn-musica').classList.toggle('oculto', !src);
        if (!src) return;
        const activa = musicaActiva();
        $('#btn-musica').classList.toggle('activo', activa);
        $('#btn-musica').setAttribute('aria-pressed', String(activa));
        if (!activa) { reproductor.pause(); return; }
        if (reproductor.getAttribute('src') !== src) reproductor.src = src;
        reproductor.volume = Math.min(1, Math.max(0, Number(m.volumen) || 0.4));
        reproductor.play().catch(() => {
            // El navegador exige una interaccion antes de reproducir sonido
            const reanudar = () => { if (musicaActiva()) reproductor.play().catch(() => {}); };
            document.addEventListener('pointerdown', reanudar, { once: true });
            document.addEventListener('keydown', reanudar, { once: true });
        });
    }

    // ============================================================
    //  SESION
    // ============================================================
    async function comprobarSesion() {
        const r = await api('/api/sesion');
        if (r.ok && r.datos.usuario) {
            estado.usuario = r.datos.usuario;
            iniciarLatidos();
        } else {
            estado.usuario = null;
            if (token()) localStorage.removeItem('nexus_token');
            if (r.datos.baneado) mostrarAvisoCuenta('baneado', r.datos.motivo);
            else if (r.datos.expulsado) mostrarAvisoCuenta('expulsado', r.datos.motivo);
        }
        dibujarUsuario();
    }

    function mostrarAvisoCuenta(tipo, motivo) {
        const zona = vaciar($('#aviso-cuenta'));
        const esBan = tipo === 'baneado';
        const alerta = h('div', { class: 'alerta ' + (esBan ? 'alerta-peligro' : 'alerta-aviso') },
            icono(esBan ? 'fa-solid fa-ban' : 'fa-solid fa-right-from-bracket'),
            h('div', null,
                h('strong', null, esBan ? 'Cuenta y dispositivo bloqueados' : 'Tu sesion fue cerrada por la administracion'),
                h('div', null, 'Motivo: ' + (motivo || 'No especificado.')),
                esBan ? null : h('div', { class: 'mini' }, 'Puedes volver a iniciar sesion.')));
        zona.appendChild(alerta);
        vaciar($('#acceso-alerta')).appendChild(alerta.cloneNode(true));
    }

    function iniciarLatidos() {
        if (estado.latido) return;
        estado.latido = setInterval(latido, 25000);
    }

    function detenerLatidos() {
        clearInterval(estado.latido);
        estado.latido = null;
    }

    async function latido() {
        if (!token()) return detenerLatidos();
        // Pestana oculta o 15 min sin actividad: se deja de marcar "en linea"
        if (document.hidden || Date.now() - estado.ultimaInteraccion > 15 * 60 * 1000) return;
        const r = await api('/api/sesion/latido', { metodo: 'POST' });
        if (r.ok && r.datos.usuario) {
            const antes = estado.usuario;
            estado.usuario = r.datos.usuario;
            // Si cambio el nivel (p. ej. Patreon o el admin), se recarga el contenido
            if (!antes || antes.nivel !== estado.usuario.nivel || antes.sinAnuncios !== estado.usuario.sinAnuncios) {
                dibujarUsuario();
                cargarContenido();
                dibujarAnuncio();
            }
        } else if (r.estado === 401 || r.estado === 403) {
            forzarSalida(r.datos);
        }
    }

    function forzarSalida(datos) {
        detenerLatidos();
        localStorage.removeItem('nexus_token');
        estado.usuario = null;
        if (datos.baneado) mostrarAvisoCuenta('baneado', datos.motivo);
        else if (datos.expulsado) mostrarAvisoCuenta('expulsado', datos.motivo);
        else toast('Tu sesion expiro. Vuelve a entrar.', 'aviso');
        dibujarUsuario();
        cargarContenido();
        cargarComentarios();
        dibujarAnuncio();
    }

    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev =>
        window.addEventListener(ev, () => { estado.ultimaInteraccion = Date.now(); }, { passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && estado.usuario) latido(); });

    function dibujarUsuario() {
        const zona = vaciar($('#zona-usuario'));
        const u = estado.usuario;
        if (!u) {
            zona.appendChild(h('button', { class: 'btn btn-primario btn-sm', onClick: () => abrirAcceso('login') }, icono('fa-solid fa-right-to-bracket'), 'Entrar'));
            return;
        }
        const envoltura = h('div', { style: { position: 'relative' } });
        const menu = h('div', { class: 'menu-usuario oculto', role: 'menu' },
            h('div', { class: 'cabeza' },
                h('div', { style: { fontWeight: 700 } }, '@' + u.nombre),
                h('div', { class: 'mini mudo' }, u.nivel > 0 ? 'Nivel: ' + u.nivelNombre : 'Cuenta gratuita'),
                u.sinAnuncios ? h('span', { class: 'insignia insignia-oro', style: { marginTop: '6px' } }, icono('fa-solid fa-star'), 'Sin anuncios') : null),
            h('button', { onClick: () => abrirPerfil('foto') }, icono('fa-solid fa-image'), 'Foto de perfil'),
            h('button', { onClick: () => abrirPerfil('clave') }, icono('fa-solid fa-key'), 'Cambiar clave'),
            h('button', { onClick: () => abrirPerfil('apoyo') }, icono('fa-brands fa-patreon'), 'Suscripcion'),
            estado.sitio.solicitudes.activas ? h('button', { onClick: () => abrirSugerir(true) }, icono('fa-solid fa-list-check'), 'Mis solicitudes') : null,
            h('button', { onClick: cerrarSesion, style: { color: 'var(--peligro)' } }, icono('fa-solid fa-right-from-bracket'), 'Cerrar sesion'));
        const chip = h('button', { class: 'chip-usuario', 'aria-haspopup': 'menu', onClick: e => { e.stopPropagation(); menu.classList.toggle('oculto'); } },
            avatar(u.nombre, u.fotoPerfil, 30),
            h('span', { class: 'nombre' }, u.nombre),
            u.nivel > 0 ? h('span', { class: 'insignia insignia-oro' }, icono('fa-solid fa-crown'), u.nivelNombre) : null,
            icono('fa-solid fa-chevron-down'));
        document.addEventListener('click', () => menu.classList.add('oculto'));
        envoltura.append(chip, menu);
        zona.appendChild(envoltura);
    }

    async function cerrarSesion() {
        await api('/api/auth/logout', { metodo: 'POST' });
        localStorage.removeItem('nexus_token');
        location.reload();
    }

    // ---------- Acceso / registro ----------
    function abrirAcceso(pestana) {
        const modo = estado.sitio.registro.modo;
        $('#pestana-registro').classList.toggle('oculto', modo === 'cerrado');
        $('#campo-pin').classList.toggle('oculto', modo !== 'pin');
        $('#reg-pin').required = modo === 'pin';
        cambiarPestanaAcceso(modo === 'cerrado' ? 'login' : pestana);
        abrirModal('modal-acceso');
    }

    function cambiarPestanaAcceso(p) {
        $$('#modal-acceso .pestana').forEach(b => b.classList.toggle('activa', b.dataset.pestana === p));
        $('#form-login').classList.toggle('oculto', p !== 'login');
        $('#form-registro').classList.toggle('oculto', p !== 'registro');
    }

    async function entrar(ruta, cuerpo, boton) {
        boton.disabled = true;
        const r = await api(ruta, { metodo: 'POST', cuerpo });
        boton.disabled = false;
        if (r.ok) {
            localStorage.setItem('nexus_token', r.datos.token);
            location.reload();
            return;
        }
        if (r.datos.baneado) { mostrarAvisoCuenta('baneado', r.datos.motivo); return; }
        vaciar($('#acceso-alerta')).appendChild(h('div', { class: 'alerta alerta-peligro' }, icono('fa-solid fa-circle-exclamation'), h('div', null, r.datos.error || 'No se pudo completar.')));
    }

    $('#form-login').addEventListener('submit', e => {
        e.preventDefault();
        entrar('/api/auth/login', { nombre: $('#login-nombre').value.trim(), clave: $('#login-clave').value }, e.submitter || $('#form-login button'));
    });
    $('#form-registro').addEventListener('submit', e => {
        e.preventDefault();
        entrar('/api/auth/registro', { nombre: $('#reg-nombre').value.trim(), clave: $('#reg-clave').value, pin: $('#reg-pin').value }, e.submitter || $('#form-registro button'));
    });
    $$('#modal-acceso .pestana').forEach(b => b.addEventListener('click', () => cambiarPestanaAcceso(b.dataset.pestana)));

    // ============================================================
    //  PERFIL
    // ============================================================
    function abrirPerfil(panel) {
        if (!estado.usuario) return abrirAcceso('login');
        $('#perfil-foto').value = estado.usuario.fotoPerfil || '';
        previaFoto();
        cambiarPanelPerfil(panel);
        abrirModal('modal-perfil');
    }

    function cambiarPanelPerfil(p) {
        $$('#modal-perfil .pestana').forEach(b => b.classList.toggle('activa', b.dataset.perfil === p));
        $$('[data-panel-perfil]').forEach(x => x.classList.toggle('oculto', x.dataset.panelPerfil !== p));
        if (p === 'apoyo') dibujarApoyo($('#perfil-apoyo'));
    }
    $$('#modal-perfil .pestana').forEach(b => b.addEventListener('click', () => cambiarPanelPerfil(b.dataset.perfil)));

    function previaFoto() {
        vaciar($('#perfil-previa')).appendChild(avatar(estado.usuario.nombre, $('#perfil-foto').value, 56));
    }
    $('#perfil-foto').addEventListener('input', previaFoto);

    $('#btn-guardar-foto').addEventListener('click', async () => {
        const r = await api('/api/perfil/foto', { metodo: 'POST', cuerpo: { fotoPerfil: $('#perfil-foto').value.trim() } });
        if (!r.ok) return toast(r.datos.error || 'No se pudo guardar.', 'error');
        estado.usuario = r.datos.usuario;
        dibujarUsuario();
        cargarComentarios();
        cerrarModal('modal-perfil');
        toast('Foto actualizada.', 'exito');
    });

    $('#form-clave').addEventListener('submit', async e => {
        e.preventDefault();
        if ($('#clave-nueva').value !== $('#clave-repetir').value) return toast('Las claves nuevas no coinciden.', 'error');
        const r = await api('/api/perfil/clave', { metodo: 'POST', cuerpo: { actual: $('#clave-actual').value, nueva: $('#clave-nueva').value } });
        if (!r.ok) return toast(r.datos.error || 'No se pudo cambiar la clave.', 'error');
        e.target.reset();
        cerrarModal('modal-perfil');
        toast('Clave cambiada. Se cerraron tus otras sesiones.', 'exito');
    });

    // ============================================================
    //  APOYO / PATREON
    // ============================================================
    function dibujarApoyo(contenedor) {
        vaciar(contenedor);
        const p = estado.sitio.patreon;
        const u = estado.usuario;
        if (u) {
            let texto;
            if (u.patreon.vinculado && u.patreon.activo) texto = `Cuenta de Patreon vinculada. Nivel activo: ${u.nivelNombre}.`;
            else if (u.patreon.vinculado) texto = 'Cuenta de Patreon vinculada, pero no hay una suscripcion activa.';
            else if (u.nivel > 0) texto = `Tienes el nivel ${u.nivelNombre} asignado por la administracion.`;
            else texto = p.oauth ? 'Vincula tu cuenta de Patreon para desbloquear el contenido de tu nivel y quitar los anuncios.' : 'Suscribete en Patreon para apoyar el proyecto.';
            contenedor.appendChild(h('div', { class: 'alerta alerta-info' }, icono('fa-brands fa-patreon'), h('div', null, texto)));
        }
        if (p.tiers.length) {
            contenedor.appendChild(h('div', { class: 'rejilla-tiers' }, p.tiers.map(t => h('div', { class: 'tier' + (u && u.nivel === t.nivel ? ' actual' : '') },
                h('h4', null, t.nombre),
                h('div', { class: 'precio' }, '$' + t.precio.toFixed(2), h('small', null, ' / mes')),
                t.descripcion ? h('p', null, t.descripcion) : null,
                t.mensaje ? h('p', { style: { color: 'var(--primario)' } }, t.mensaje) : null,
                urlSegura(t.url || p.url) ? h('a', { class: 'btn btn-patreon btn-sm', href: urlSegura(t.url || p.url), target: '_blank', rel: 'noopener' }, 'Unirme') : null))));
        } else if (!u) {
            contenedor.appendChild(h('p', { class: 'tenue' }, 'Tu apoyo mantiene vivo este proyecto. Los suscriptores navegan sin anuncios y desbloquean contenido exclusivo.'));
        }
        const acciones = h('div', { class: 'modal-acciones' });
        if (urlSegura(p.url)) acciones.appendChild(h('a', { class: 'btn btn-patreon', href: urlSegura(p.url), target: '_blank', rel: 'noopener' }, icono('fa-brands fa-patreon'), 'Ir a Patreon'));
        if (p.oauth && u) {
            if (u.patreon.vinculado) acciones.appendChild(h('button', { class: 'btn btn-fantasma', onClick: desvincularPatreon }, icono('fa-solid fa-link-slash'), 'Desvincular'));
            acciones.appendChild(h('button', { class: 'btn btn-contorno', onClick: vincularPatreon }, icono('fa-solid fa-link'), u.patreon.vinculado ? 'Volver a verificar' : 'Vincular mi cuenta'));
        } else if (p.oauth && !u) {
            acciones.appendChild(h('button', { class: 'btn btn-contorno', onClick: () => { cerrarModal('modal-apoyo'); abrirAcceso('login'); } }, 'Entra para vincular tu cuenta'));
        }
        contenedor.appendChild(acciones);
    }

    function abrirApoyo() {
        dibujarApoyo($('#contenido-apoyo'));
        abrirModal('modal-apoyo');
    }

    async function vincularPatreon() {
        const r = await api('/api/patreon/iniciar', { metodo: 'POST' });
        if (!r.ok) return toast(r.datos.error || 'No se pudo iniciar la vinculacion.', 'error');
        location.href = r.datos.url;
    }

    async function desvincularPatreon() {
        if (!await dialogo({ titulo: 'Desvincular Patreon', mensaje: 'Perderas el nivel que te da tu suscripcion hasta que vuelvas a vincularla.', confirmar: 'Desvincular', peligro: true })) return;
        const r = await api('/api/patreon/desvincular', { metodo: 'POST' });
        if (!r.ok) return toast(r.datos.error || 'No se pudo desvincular.', 'error');
        estado.usuario = r.datos.usuario;
        dibujarUsuario();
        cargarContenido();
        dibujarAnuncio();
        cerrarModal('modal-perfil');
        toast('Patreon desvinculado.', 'exito');
    }

    function retornoPatreon() {
        const params = new URLSearchParams(location.search);
        const r = params.get('patreon');
        if (!r) return;
        if (r === 'activo') toast('Patreon vinculado: tu nivel ya esta activo. ¡Gracias por tu apoyo!', 'exito', 7000);
        else if (r === 'sin-plan') toast('Patreon vinculado, pero no encontramos una suscripcion activa a este proyecto.', 'aviso', 7000);
        else toast('No se pudo vincular con Patreon. Intentalo de nuevo.', 'error', 7000);
        history.replaceState({}, '', '/');
    }

    // ============================================================
    //  ANUNCIOS (nunca para usuarios sin anuncios)
    // ============================================================
    function dibujarAnuncio() {
        const zona = vaciar($('#zona-anuncio'));
        const a = estado.sitio.anuncios || {};
        if (estado.usuario && estado.usuario.sinAnuncios) return;
        if (sessionStorage.getItem('nexus_anuncio_cerrado')) return;
        const imagen = urlSegura(a.bannerImagen);
        const enlace = urlSegura(a.bannerLink);
        if (!a.bannerScript && !(imagen && enlace)) return;
        const caja = h('div', { class: 'anuncio-caja' });
        const banda = h('div', { class: 'anuncio' },
            h('span', { class: 'anuncio-etiqueta' }, 'Anuncio'),
            caja,
            h('button', { class: 'btn btn-fantasma btn-icono anuncio-cerrar', 'aria-label': 'Cerrar anuncio', onClick: () => { sessionStorage.setItem('nexus_anuncio_cerrado', '1'); banda.remove(); } }, icono('fa-solid fa-xmark')));
        zona.appendChild(banda);
        if (a.bannerScript) {
            // El codigo del anuncio se ejecuta aislado dentro de un iframe
            const iframe = h('iframe', { title: 'Anuncio', scrolling: 'no', sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin' });
            iframe.srcdoc = '<!DOCTYPE html><html><head><style>body{margin:0;display:flex;justify-content:center;background:transparent}</style></head><body>' + a.bannerScript + '</body></html>';
            caja.appendChild(iframe);
        } else {
            caja.appendChild(h('a', { href: enlace, target: '_blank', rel: 'noopener sponsored' },
                h('img', { src: imagen, alt: 'Anuncio', style: { display: 'block', width: '100%' }, onError: () => banda.remove() })));
        }
    }

    // ============================================================
    //  CONTENIDO
    // ============================================================
    async function cargarContenido() {
        const r = await api('/api/contenido');
        if (!r.ok) {
            $('#contenido').classList.add('oculto');
            $('#bloqueo').classList.remove('oculto');
            return;
        }
        $('#bloqueo').classList.add('oculto');
        $('#contenido').classList.remove('oculto');
        estado.categorias = r.datos.categorias || [];
        estado.enlaces = r.datos.enlaces || [];
        if (estado.filtro !== 'todas' && !estado.categorias.some(c => c.id === estado.filtro)) estado.filtro = 'todas';
        $('#zona-sugerir').classList.toggle('oculto', !estado.sitio.solicitudes.activas);
        dibujarFiltros();
        dibujarEnlaces();
    }

    const categoria = id => estado.categorias.find(c => c.id === id);
    const esSensible = l => l.categorias.some(id => (categoria(id) || {}).sensible);

    function dibujarFiltros() {
        const zona = vaciar($('#filtros'));
        const boton = (id, nombre, clase, color, sensible) => {
            const b = h('button', { class: 'filtro' + (estado.filtro === id ? ' activo' : ''), style: { '--c': color }, 'aria-pressed': String(estado.filtro === id) },
                icono(clase), nombre, sensible ? icono('fa-solid fa-triangle-exclamation') : null);
            b.style.setProperty('--c', color);
            b.addEventListener('click', () => {
                const cat = categoria(id);
                if (cat && cat.sensible && !estado.sensiblesAceptadas.has(id)) return pedirSensible(cat);
                estado.filtro = id;
                dibujarFiltros();
                dibujarEnlaces();
            });
            return b;
        };
        zona.appendChild(boton('todas', 'Todos', 'fa-solid fa-layer-group', colorSeguro(estado.sitio.sitio.colorPrimario, '#00e5ff')));
        estado.categorias.forEach(c => zona.appendChild(boton(c.id, c.nombre, c.icono, colorSeguro(c.color, '#00e5ff'), c.sensible)));
    }

    function pedirSensible(cat) {
        $('#sensible-nombre').textContent = cat.nombre;
        $('#btn-ver-sensible').onclick = () => {
            estado.sensiblesAceptadas.add(cat.id);
            estado.filtro = cat.id;
            cerrarModal('modal-sensible');
            dibujarFiltros();
            dibujarEnlaces();
        };
        abrirModal('modal-sensible');
    }

    function dibujarEnlaces() {
        const consulta = $('#buscador').value.trim().toLowerCase();
        const filtroCat = categoria(estado.filtro);
        const lista = estado.enlaces.filter(l => {
            // Un enlace sensible SOLO aparece dentro de su categoria sensible ya aceptada
            if (esSensible(l)) {
                if (!(filtroCat && filtroCat.sensible && estado.sensiblesAceptadas.has(filtroCat.id) && l.categorias.includes(filtroCat.id))) return false;
            } else if (estado.filtro !== 'todas' && !l.categorias.includes(estado.filtro)) {
                return false;
            }
            return !consulta || l.titulo.toLowerCase().includes(consulta) || (l.descripcion || '').toLowerCase().includes(consulta);
        });
        $('#resultado-busqueda').textContent = consulta ? `${lista.length} resultado${lista.length === 1 ? '' : 's'}` : '';
        const rejilla = vaciar($('#rejilla'));
        if (!lista.length) {
            rejilla.appendChild(h('div', { class: 'vacio', style: { gridColumn: '1 / -1' } }, icono('fa-solid fa-satellite'), consulta ? 'No hay enlaces que coincidan con tu busqueda.' : 'Todavia no hay enlaces en esta seccion.'));
            return;
        }
        lista.forEach(l => rejilla.appendChild(tarjetaEnlace(l)));
    }

    function tarjetaEnlace(l) {
        const cat0 = categoria(l.categorias[0]) || {};
        const color = colorSeguro(l.color, colorSeguro(cat0.color, colorSeguro(estado.sitio.sitio.colorPrimario, '#00e5ff')));
        const niveles = estado.sitio.patreon.niveles || {};
        const imagenSrc = urlSegura(l.imagen);
        const imagen = h('div', { class: 'enlace-imagen' });
        if (imagenSrc) {
            const enc = l.encuadre || {};
            const img = h('img', { src: imagenSrc, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', style: { objectFit: enc.ajuste || 'cover', objectPosition: `${enc.x ?? 50}% ${enc.y ?? 50}%` } });
            img.addEventListener('error', () => img.replaceWith(icono(cat0.icono || 'fa-solid fa-globe')));
            imagen.appendChild(img);
        } else {
            imagen.appendChild(icono(cat0.icono || 'fa-solid fa-globe'));
        }
        const marcas = h('div', { class: 'enlace-marcas' },
            l.destacado ? h('span', { class: 'insignia insignia-oro' }, icono('fa-solid fa-star'), 'Destacado') : null,
            l.tier > 0 ? h('span', { class: 'insignia insignia-oro' }, icono('fa-solid fa-crown'), niveles[l.tier] || 'Nivel ' + l.tier) : null);
        const etiquetas = h('div', { class: 'enlace-etiquetas' }, l.categorias.map(id => {
            const c = categoria(id);
            if (!c) return null;
            const ins = h('span', { class: 'insignia' }, icono(c.icono), c.nombre);
            ins.style.setProperty('--ci', colorSeguro(c.color, '#00e5ff'));
            return ins;
        }));
        const tarjeta = h('article', { class: 'enlace' + (l.bloqueado ? ' bloqueado' : '') }, imagen, marcas,
            h('div', { class: 'enlace-cuerpo' },
                etiquetas,
                h('h3', { class: 'enlace-titulo' }, l.titulo),
                h('p', { class: 'enlace-desc' }, l.descripcion || ''),
                l.bloqueado
                    ? h('button', { class: 'btn btn-secundario btn-bloque', onClick: abrirApoyo }, icono('fa-solid fa-lock-open'), 'Desbloquear con ' + (niveles[l.tier] || 'nivel ' + l.tier))
                    : h('button', { class: 'btn btn-contorno btn-bloque', onClick: () => abrirEnlace(l) }, 'Abrir enlace', icono('fa-solid fa-arrow-up-right-from-square'))));
        tarjeta.style.setProperty('--c', color);
        if (l.bloqueado) imagen.appendChild(h('div', { class: 'candado' }, icono('fa-solid fa-lock')));
        return tarjeta;
    }

    function abrirEnlace(l) {
        const destino = urlSegura(l.url);
        if (!destino) return toast('Este enlace no es valido.', 'error');
        api('/api/clic/' + encodeURIComponent(l.id), { metodo: 'POST', keepalive: true });
        const direct = urlSegura((estado.sitio.anuncios || {}).directLink);
        if (direct && !(estado.usuario && estado.usuario.sinAnuncios)) {
            // Con direct link: el anuncio se abre en otra pestana y el recurso en esta
            window.open(direct, '_blank', 'noopener');
            location.href = destino;
        } else {
            window.open(destino, '_blank', 'noopener');
        }
    }

    let temporizadorBusqueda;
    $('#buscador').addEventListener('input', () => {
        clearTimeout(temporizadorBusqueda);
        temporizadorBusqueda = setTimeout(dibujarEnlaces, 120);
    });

    // ============================================================
    //  COMENTARIOS
    // ============================================================
    async function cargarComentarios() {
        const c = estado.sitio.comentarios;
        $('#redactor').classList.toggle('oculto', !(estado.usuario && c.activos));
        $('#comentarios-cerrados').classList.toggle('oculto', c.activos);
        const r = await api('/api/comentarios');
        const lista = vaciar($('#lista-comentarios'));
        if (!r.ok) return;
        estado.comentarios = r.datos;
        $('#total-comentarios').textContent = r.datos.length ? `${r.datos.length} comentario${r.datos.length === 1 ? '' : 's'}` : '';
        if (!r.datos.length) {
            lista.appendChild(h('div', { class: 'vacio' }, icono('fa-regular fa-comments'), 'Aun no hay comentarios. ¡Se el primero!'));
            return;
        }
        r.datos.forEach(com => lista.appendChild(h('div', { class: 'comentario' },
            avatar(com.autor, com.foto, 38),
            h('div', { class: 'crecer' },
                h('div', { class: 'cabeza' },
                    h('span', { class: 'autor' }, '@' + com.autor),
                    h('span', { class: 'mudo mini', title: new Date(com.fecha).toLocaleString() }, fechaRelativa(com.fecha) + (com.editado ? ' · editado' : '')),
                    com.propio ? h('span', { class: 'acciones' },
                        h('button', { class: 'btn btn-fantasma btn-icono btn-sm', title: 'Editar', 'aria-label': 'Editar comentario', onClick: () => editarComentario(com) }, icono('fa-solid fa-pen')),
                        h('button', { class: 'btn btn-fantasma btn-icono btn-sm', title: 'Borrar', 'aria-label': 'Borrar comentario', onClick: () => borrarComentario(com) }, icono('fa-solid fa-trash'))) : null),
                h('p', { class: 'texto' }, com.texto)))));
    }

    const actualizarContadorNuevo = contadorCaracteres($('#nuevo-comentario'), $('#contador-comentario'), (estado.sitio && estado.sitio.comentarios.maxCaracteres) || 500);
    const actualizarContadorEditar = contadorCaracteres($('#editar-comentario'), $('#contador-editar'), (estado.sitio && estado.sitio.comentarios.maxCaracteres) || 500);

    $('#btn-publicar').addEventListener('click', async () => {
        const area = $('#nuevo-comentario');
        const texto = area.value.trim();
        const max = estado.sitio.comentarios.maxCaracteres;
        if (texto.length < 2) return toast('Escribe algo antes de publicar.', 'aviso');
        if (texto.length > max) return toast(`El comentario supera el limite de ${max} caracteres.`, 'error');
        const boton = $('#btn-publicar');
        boton.disabled = true;
        const r = await api('/api/comentarios', { metodo: 'POST', cuerpo: { texto } });
        boton.disabled = false;
        if (!r.ok) return toast(r.datos.error || 'No se pudo publicar.', 'error');
        area.value = '';
        actualizarContadorNuevo();
        cargarComentarios();
        toast('Comentario publicado.', 'exito');
    });

    function editarComentario(com) {
        estado.editandoComentario = com.id;
        $('#editar-comentario').value = com.texto;
        actualizarContadorEditar();
        abrirModal('modal-comentario');
    }

    $('#btn-guardar-comentario').addEventListener('click', async () => {
        const texto = $('#editar-comentario').value.trim();
        if (texto.length > estado.sitio.comentarios.maxCaracteres) return toast('El comentario es demasiado largo.', 'error');
        const r = await api('/api/comentarios/' + encodeURIComponent(estado.editandoComentario), { metodo: 'PUT', cuerpo: { texto } });
        if (!r.ok) return toast(r.datos.error || 'No se pudo guardar.', 'error');
        cerrarModal('modal-comentario');
        cargarComentarios();
    });

    async function borrarComentario(com) {
        if (!await dialogo({ titulo: 'Borrar comentario', mensaje: 'Esta accion no se puede deshacer.', confirmar: 'Borrar', peligro: true })) return;
        const r = await api('/api/comentarios/' + encodeURIComponent(com.id), { metodo: 'DELETE' });
        if (!r.ok) return toast(r.datos.error || 'No se pudo borrar.', 'error');
        cargarComentarios();
    }

    // ============================================================
    //  SUGERIR ENLACE
    // ============================================================
    function abrirSugerir(verLista) {
        if (!estado.usuario) return abrirAcceso('login');
        const sel = vaciar($('#sug-categoria'));
        sel.appendChild(h('option', { value: '' }, 'Sin categoria'));
        estado.categorias.forEach(c => sel.appendChild(h('option', { value: c.id }, c.nombre)));
        $('#form-sugerir').classList.toggle('oculto', Boolean(verLista));
        $('#lista-mis-solicitudes').classList.toggle('oculto', !verLista);
        if (verLista) cargarMisSolicitudes();
        abrirModal('modal-sugerir');
    }

    async function cargarMisSolicitudes() {
        const caja = vaciar($('#lista-mis-solicitudes'));
        const r = await api('/api/solicitudes/mias');
        const colores = { pendiente: 'insignia-aviso', aprobada: 'insignia-exito', rechazada: 'insignia-peligro' };
        if (!r.ok || !r.datos.length) caja.appendChild(h('div', { class: 'vacio' }, 'Aun no has enviado solicitudes.'));
        else r.datos.forEach(x => caja.appendChild(h('div', { class: 'solicitud-item' },
            h('span', { class: 'insignia ' + colores[x.estado] }, x.estado),
            h('div', { class: 'crecer' }, h('div', null, x.titulo), x.motivoRechazo ? h('div', { class: 'mini mudo' }, 'Motivo: ' + x.motivoRechazo) : null),
            h('span', { class: 'mini mudo' }, fechaRelativa(x.fecha)))));
        caja.appendChild(h('div', { class: 'modal-acciones' }, h('button', { class: 'btn btn-primario', onClick: () => abrirSugerir(false) }, icono('fa-solid fa-plus'), 'Nueva solicitud')));
    }

    $('#form-sugerir').addEventListener('submit', async e => {
        e.preventDefault();
        const r = await api('/api/solicitudes', { metodo: 'POST', cuerpo: { titulo: $('#sug-titulo').value.trim(), url: $('#sug-url').value.trim(), descripcion: $('#sug-desc').value.trim(), categoria: $('#sug-categoria').value } });
        if (!r.ok) return toast(r.datos.error || 'No se pudo enviar.', 'error');
        e.target.reset();
        cerrarModal('modal-sugerir');
        toast(r.datos.mensaje || 'Solicitud enviada.', 'exito');
    });

    // ============================================================
    //  ACCIONES GENERALES Y ARRANQUE
    // ============================================================
    document.addEventListener('click', e => {
        const accion = e.target.closest('[data-accion]');
        if (accion) {
            const a = accion.dataset.accion;
            if (a === 'entrar') abrirAcceso('login');
            if (a === 'sugerir') abrirSugerir(false);
            if (a === 'mis-solicitudes') abrirSugerir(true);
        }
        const cerrar = e.target.closest('[data-cerrar]');
        if (cerrar) cerrarModal(cerrar.dataset.cerrar);
    });
    $('#btn-apoyar').addEventListener('click', e => { e.preventDefault(); abrirApoyo(); });
    $('#btn-crt').addEventListener('click', () => { localStorage.setItem('nexus_crt', crtActivo() ? 'off' : 'on'); aplicarCRT(); });
    $('#btn-musica').addEventListener('click', () => { localStorage.setItem('nexus_musica', musicaActiva() ? 'off' : 'on'); aplicarMusica(); });

    async function iniciar() {
        if (!estado.sitio) {
            const r = await api('/api/sitio');
            estado.sitio = r.datos;
        }
        aplicarSitio();
        aplicarCRT();
        aplicarMusica();
        retornoPatreon();
        await comprobarSesion();
        dibujarAnuncio();
        await cargarContenido();
        cargarComentarios();
        // Los comentarios se refrescan cada minuto mientras la pestana esta visible
        setInterval(() => { if (!document.hidden && !$('#contenido').classList.contains('oculto')) cargarComentarios(); }, 60000);
    }

    iniciar();
})();
