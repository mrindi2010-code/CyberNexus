/* ============================================================
   CYBER NEXUS - Logica del portal (index)
   Espanol ASCII, sin caracteres especiales
   ============================================================ */

// Configuracion inyectada por el servidor (anuncios, musica, etc.)
const CONFIG_CLIENTE = window.NEXUS_CONFIG || {};

// ---------- Estado global ----------
let sesionActual = null;
let listaCategorias = [];
let listaEnlaces = [];
let filtroCategoriaActivo = 'todas';
const sensiblesConfirmadas = new Set(); // categorias sensibles que el usuario ya acepto ver

// ============================================================
//  UTILIDADES
// ============================================================
function escaparHtml(texto) {
    return String(texto || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function obtenerDispositivoId() {
    let id = localStorage.getItem('nexus_dispositivo_id');
    if (!id) {
        id = 'DEV-' + Math.random().toString(36).substring(2) + Date.now().toString(36);
        localStorage.setItem('nexus_dispositivo_id', id);
    }
    return id;
}

function obtenerToken() {
    return localStorage.getItem('nexus_token_usuario') || '';
}

function cabecerasSesion(extra = {}) {
    return { 'X-User-Token': obtenerToken(), 'X-Device-Id': obtenerDispositivoId(), ...extra };
}

function colorDesdeTexto(texto) {
    // Color determinista a partir del nombre (para avatares con inicial)
    let hash = 0;
    for (let i = 0; i < texto.length; i++) hash = texto.charCodeAt(i) + ((hash << 5) - hash);
    const tono = Math.abs(hash) % 360;
    return `hsl(${tono}, 80%, 55%)`;
}

function htmlAvatar(nombre, fotoPerfil, tamano = 36) {
    if (fotoPerfil) {
        return `<img class="avatar" style="width:${tamano}px;height:${tamano}px;" src="${escaparHtml(fotoPerfil)}" alt="Foto de ${escaparHtml(nombre)}" onerror="this.outerHTML=htmlAvatar('${escaparHtml(nombre)}','',${tamano})">`;
    }
    const inicial = (nombre || '?').trim().charAt(0).toUpperCase();
    const color = colorDesdeTexto(nombre || '?');
    return `<div class="avatar avatar-inicial" style="width:${tamano}px;height:${tamano}px;background:${color};border-color:${color};font-size:${Math.round(tamano * 0.4)}px;">${escaparHtml(inicial)}</div>`;
}

// ============================================================
//  AMBIENTE: MUSICA (encendida por defecto) Y PANTALLA CRT
// ============================================================
function musicaActivada() {
    // Respetar configuracion del admin; el usuario puede sobrescribir localmente
    const configActivada = CONFIG_CLIENTE.musicaActiva;
    const local = localStorage.getItem('nexus_musica');
    if (local === 'off') return false;
    if (local === 'on') return true;
    return configActivada;
}

function crtActivado() {
    // Por defecto el efecto CRT esta ENCENDIDO salvo que el usuario lo apague
    return localStorage.getItem('nexus_crt') !== 'off';
}

function aplicarEstadoCRT() {
    const capa = document.getElementById('efecto-crt');
    const texto = document.getElementById('texto-crt');
    const activo = crtActivado();
    capa.classList.toggle('oculto', !activo);
    texto.innerText = activo ? 'CRT: ON' : 'CRT: OFF';
    document.getElementById('boton-crt').classList.toggle('boton-activo', activo);
}

function alternarCRT() {
    localStorage.setItem('nexus_crt', crtActivado() ? 'off' : 'on');
    aplicarEstadoCRT();
}

function aplicarEstadoMusica() {
    const reproductor = document.getElementById('reproductor-musica');
    const texto = document.getElementById('texto-musica');
    const activo = musicaActivada();
    // Actualizar src desde configuracion del servidor si cambio
    const rutaConfig = CONFIG_CLIENTE.rutaMusica || '/musica/fondo.mp3';
    if (reproductor && reproductor.src !== location.origin + rutaConfig && !reproductor.src.endsWith(rutaConfig)) {
        reproductor.src = rutaConfig;
    }
    const volumen = CONFIG_CLIENTE.volumenMusica !== undefined ? CONFIG_CLIENTE.volumenMusica : 0.5;
    if (reproductor) reproductor.volume = volumen;
    texto.innerText = activo ? 'MUSICA: ON' : 'MUSICA: OFF';
    document.getElementById('boton-musica').classList.toggle('boton-activo', activo);
    if (activo) {
        // Los navegadores exigen interaccion del usuario antes de reproducir
        reproductor.play().catch(() => {
            const reanudar = () => {
                if (musicaActivada()) reproductor.play().catch(() => {});
                document.removeEventListener('pointerdown', reanudar);
                document.removeEventListener('keydown', reanudar);
            };
            document.addEventListener('pointerdown', reanudar);
            document.addEventListener('keydown', reanudar);
        });
    } else {
        reproductor.pause();
    }
}

function alternarMusica() {
    localStorage.setItem('nexus_musica', musicaActivada() ? 'off' : 'on');
    aplicarEstadoMusica();
}

// ============================================================
//  SESION Y AUTENTICACION
// ============================================================
async function comprobarSesion() {
    const token = obtenerToken();
    // Se consulta al servidor incluso SIN token: si este dispositivo fue
    // baneado o expulsado, el motivo debe mostrarse aunque ya no haya sesion
    try {
        const res = await fetch('/api/sesion/verificar', { headers: cabecerasSesion() });
        const datos = await res.json();
        if (res.ok) {
            sesionActual = datos;
            dibujarUsuario(datos);
            desbloquearContenido();
            iniciarLatidos();
            iniciarRefrescoComentarios();
            mostrarBannerSuperior();
            if (listaEnlaces.length === 0) {
                cargarContenido();
                cargarComentarios();
            }
        } else if (datos.baneado || datos.isBanned) {
            localStorage.removeItem('nexus_token_usuario');
            sesionActual = null;
            dibujarInvitado();
            bloquearContenido(`CUENTA Y DISPOSITIVO BANEADOS DE FORMA PERMANENTE.\nMotivo: ${datos.motivo || datos.reason || 'No especificado.'}`);
            mostrarAlertaBaneo(datos.motivo || datos.reason || datos.error);
        } else if (datos.expulsado || datos.isKicked) {
            localStorage.removeItem('nexus_token_usuario');
            sesionActual = null;
            dibujarInvitado();
            bloquearContenido(`SESION CERRADA POR LA ADMINISTRACION.\nMotivo: ${datos.motivo || 'No especificado.'}`);
            mostrarAlertaExpulsion(datos.motivo || datos.error);
        } else {
            if (token) localStorage.removeItem('nexus_token_usuario');
            sesionActual = null;
            dibujarInvitado();
            bloquearContenido(token
                ? 'Sesion expirada. Vuelve a iniciar sesion.'
                : 'Inicia sesion o registrate para acceder al contenido.');
            mostrarBannerSuperior();
        }
    } catch (e) {
        dibujarInvitado();
        bloquearContenido('Error de conexion con la red.');
    }
}

function dibujarInvitado() {
    document.getElementById('estado-usuario').innerHTML = '';
}

// Boton de Patreon en la cabecera (si el admin configuro PATREON_URL)
function dibujarBotonPatreon() {
    if (!CONFIG_CLIENTE.patreonUrl) return;
    const existente = document.getElementById('boton-patreon');
    const contenedor = document.querySelector('.cabecera-acciones');
    if (!contenedor) return;
    // Ocultar si el usuario tiene tier activo (sin anuncios o tier >= 1)
    const tierEf = sesionActual ? (sesionActual.nivelPatreon || 0) : 0;
    if (tierEf >= 1 || (sesionActual && sesionActual.sinAnunciosEfectivo)) {
        if (existente) existente.remove();
        return;
    }
    if (existente) return;
    const boton = document.createElement('a');
    boton.id = 'boton-patreon';
    boton.className = 'boton boton-pequeno boton-magenta';
    boton.href = CONFIG_CLIENTE.patreonUrl;
    boton.target = '_blank';
    boton.rel = 'noopener';
    boton.title = 'Suscribete en Patreon para quitar los anuncios';
    boton.innerHTML = '<i class="fa-brands fa-patreon"></i> SIN ANUNCIOS';
    contenedor.appendChild(boton);
}

function dibujarUsuario(datos) {
    const tierEf = datos.nivelPatreon || 0;
    const tierNombres = { 1: 'T1', 2: 'T2', 3: 'T3', 4: 'T4', 5: 'T5' };
    const insigniaTier = tierEf > 0
        ? `<span class="badge-tier tier-${tierEf}">${tierNombres[tierEf] || 'T' + tierEf}</span>`
        : '';
    const insigniaSuscriptor = datos.sinAnunciosEfectivo || tierEf >= 1
        ? '<span class="insignia insignia-amarilla" title="Sin anuncios activo"><i class="fa-solid fa-star"></i> SIN ADS</span>'
        : '';
    document.getElementById('estado-usuario').innerHTML = `
        <div class="ficha-usuario">
            ${htmlAvatar(datos.nombre, datos.fotoPerfil)}
            <span class="punto-estado"></span>
            <span class="ficha-usuario-nombre">@${escaparHtml(datos.nombre)}${insigniaTier}</span>
            ${insigniaSuscriptor}
            <button class="boton boton-pequeno boton-neutro" title="Cambiar foto de perfil" onclick="abrirModalPerfil()">
                <i class="fa-solid fa-image"></i>
            </button>
            <button class="boton boton-pequeno boton-magenta" title="Cerrar sesion" onclick="cerrarSesion()">
                <i class="fa-solid fa-right-from-bracket"></i>
            </button>
        </div>`;
}

function bloquearContenido(mensaje) {
    document.getElementById('contenido-protegido').classList.add('oculto');
    document.getElementById('mensaje-bloqueo').innerText = '// ' + mensaje;
    document.getElementById('pantalla-bloqueo').classList.remove('oculto');
}

function desbloquearContenido() {
    document.getElementById('pantalla-bloqueo').classList.add('oculto');
    document.getElementById('contenido-protegido').classList.remove('oculto');
}

// ---------- Presencia online/offline ----------
// Latido cada 3s: si el admin no recibe latidos en ~10s, el usuario pasa a DESCONECTADO.
// Si el usuario esta inactivo 10 minutos (sin mover raton/teclado), se desconecta solo.
let intervaloLatido = null;
let ultimaInteraccion = Date.now();
const LIMITE_INACTIVIDAD = 10 * 60 * 1000; // 10 minutos

function registrarInteraccion() { ultimaInteraccion = Date.now(); }
['pointerdown', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(evento =>
    window.addEventListener(evento, registrarInteraccion, { passive: true })
);

async function enviarLatido() {
    if (!obtenerToken()) return detenerLatidos();
    // Inactividad prolongada: cerrar sesion automaticamente
    if (Date.now() - ultimaInteraccion > LIMITE_INACTIVIDAD) {
        detenerLatidos();
        await cerrarSesion();
        return;
    }
    try {
        const res = await fetch('/api/sesion/latido', { method: 'POST', headers: cabecerasSesion() });
        if (res.status === 401 || res.status === 403) {
            // El admin cerro la sesion (expulsion/baneo) o la clave cambio
            const datos = await res.json().catch(() => ({}));
            forzarSalida(datos);
        }
    } catch (e) { /* sin conexion: el servidor nos marcara offline por falta de latidos */ }
}

// Salida forzada por el admin: muestra el motivo de la expulsion o el baneo
function forzarSalida(datos) {
    detenerLatidos();
    localStorage.removeItem('nexus_token_usuario');
    sesionActual = null;
    dibujarInvitado();
    if (datos.baneado || datos.isBanned) {
        bloquearContenido(`CUENTA Y DISPOSITIVO BANEADOS DE FORMA PERMANENTE.\nMotivo: ${datos.motivo || 'No especificado.'}`);
        mostrarAlertaBaneo(datos.motivo || datos.error);
    } else if (datos.expulsado || datos.isKicked) {
        bloquearContenido(`SESION CERRADA POR LA ADMINISTRACION.\nMotivo: ${datos.motivo || 'No especificado.'}`);
        mostrarAlertaExpulsion(datos.motivo || datos.error);
    } else {
        location.reload();
    }
}

// Refrescar comentarios periodicamente: si el admin borra o edita uno, desaparece solo
let intervaloComentarios = null;
function iniciarRefrescoComentarios() {
    if (intervaloComentarios) return;
    intervaloComentarios = setInterval(() => { if (sesionActual) cargarComentarios(); }, 30000);
}

function iniciarLatidos() {
    if (intervaloLatido) return;
    enviarLatido();
    intervaloLatido = setInterval(enviarLatido, 3000);
}

function detenerLatidos() {
    if (intervaloLatido) { clearInterval(intervaloLatido); intervaloLatido = null; }
}

// Al cerrar la pestana los latidos simplemente dejan de llegar:
// el servidor marca DESCONECTADO en ~10s sin necesidad de beacon.
// (No usamos pagehide porque tambien salta al RECARGAR la pagina.)

async function cerrarSesion() {
    try {
        // Avisar al servidor para que el admin vea al usuario como DESCONECTADO
        await fetch('/api/auth/logout', { method: 'POST', headers: cabecerasSesion() });
    } catch (e) { /* sin conexion: se limpia local de todas formas */ }
    localStorage.removeItem('nexus_token_usuario');
    location.reload();
}

// ---------- Modal de autenticacion ----------
function abrirModalAuth() { document.getElementById('modal-auth').classList.remove('oculto'); }
function cerrarModalAuth() { document.getElementById('modal-auth').classList.add('oculto'); }

function cambiarPestana(pestana) {
    const esLogin = pestana === 'login';
    document.getElementById('formulario-login').classList.toggle('oculto', !esLogin);
    document.getElementById('formulario-registro').classList.toggle('oculto', esLogin);
    document.getElementById('pestana-login').classList.toggle('activa', esLogin);
    document.getElementById('pestana-registro').classList.toggle('activa', !esLogin);
    ocultarAlertasAuth();
}

function ocultarAlertasAuth() {
    document.getElementById('error-auth').classList.add('oculto');
    document.getElementById('alerta-baneo').classList.add('oculto');
    document.getElementById('alerta-expulsion').classList.add('oculto');
}

function mostrarErrorAuth(mensaje) {
    document.getElementById('error-auth-texto').innerText = mensaje || 'Error desconocido.';
    document.getElementById('error-auth').classList.remove('oculto');
}

function mostrarAlertaBaneo(motivo) {
    document.getElementById('motivo-baneo-texto').innerText = 'Motivo: ' + (motivo || 'No especificado.');
    document.getElementById('alerta-baneo').classList.remove('oculto');
    document.getElementById('alerta-expulsion').classList.add('oculto');
    abrirModalAuth();
}

function mostrarAlertaExpulsion(motivo) {
    document.getElementById('motivo-expulsion-texto').innerText = 'Motivo: ' + (motivo || 'No especificado.');
    document.getElementById('alerta-expulsion').classList.remove('oculto');
    document.getElementById('alerta-baneo').classList.add('oculto');
    abrirModalAuth();
}

async function ejecutarLogin(evento) {
    evento.preventDefault();
    ocultarAlertasAuth();
    const nombre = document.getElementById('login-nombre').value.trim();
    const clave = document.getElementById('login-clave').value;
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: cabecerasSesion({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ nombre, clave })
        });
        const datos = await res.json();
        if (res.ok) {
            localStorage.setItem('nexus_token_usuario', datos.token);
            cerrarModalAuth();
            location.reload();
        } else if (datos.baneado || datos.isBanned) {
            mostrarAlertaBaneo(datos.motivo || datos.reason || datos.error);
        } else {
            mostrarErrorAuth(datos.error);
        }
    } catch (e) {
        mostrarErrorAuth('Error de conexion.');
    }
}

async function ejecutarRegistro(evento) {
    evento.preventDefault();
    ocultarAlertasAuth();
    const nombre = document.getElementById('reg-nombre').value.trim();
    const clave = document.getElementById('reg-clave').value;
    const pinRegistro = document.getElementById('reg-pin').value;
    try {
        const res = await fetch('/api/auth/registro', {
            method: 'POST',
            headers: cabecerasSesion({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ nombre, clave, pinRegistro })
        });
        const datos = await res.json();
        if (res.ok) {
            localStorage.setItem('nexus_token_usuario', datos.token);
            cerrarModalAuth();
            location.reload();
        } else if (datos.baneado || datos.isBanned) {
            mostrarAlertaBaneo(datos.motivo || datos.reason || datos.error);
        } else {
            mostrarErrorAuth(datos.error);
        }
    } catch (e) {
        mostrarErrorAuth('Error de conexion.');
    }
}

// ============================================================
//  FOTO DE PERFIL
// ============================================================
async function abrirModalPerfil() {
    if (!sesionActual) return;
    // Refrescar la sesion por si el admin cambio algo (ej. SIN ADS manual)
    try {
        const res = await fetch('/api/sesion/verificar', { headers: cabecerasSesion() });
        if (res.ok) {
            const datos = await res.json();
            sesionActual = { ...sesionActual, ...datos };
        }
    } catch (e) { /* si falla, se usa la sesion en memoria */ }
    document.getElementById('perfil-url').value = sesionActual.fotoPerfil || '';
    vistaPreviaPerfil();
    dibujarSeccionPatreon();
    document.getElementById('modal-perfil').classList.remove('oculto');
}

// Seccion de Patreon: vincular, estado del plan y desvincular
function dibujarSeccionPatreon() {
    const seccion = document.getElementById('seccion-patreon');
    const tierEf = sesionActual ? (sesionActual.nivelPatreon || 0) : 0;
    const esVip = tierEf >= 2;
    // Sin anuncios otorgado manualmente por el admin o tier >= 1
    if ((sesionActual.sinAnunciosEfectivo || tierEf >= 1) && !sesionActual.patreonVinculado) {
        seccion.classList.remove('oculto');
        document.getElementById('patreon-estado').innerHTML = `<span class="texto-cian">Tier <strong>${tierEf}</strong> activo. Navegas <strong>SIN ANUNCIOS</strong>.</span>`;
        document.getElementById('patreon-acciones').innerHTML = '';
        return;
    }
    if (!CONFIG_CLIENTE.patreonOAuth && !esVip) { seccion.classList.add('oculto'); return; }
    seccion.classList.remove('oculto');
    if (!CONFIG_CLIENTE.patreonOAuth && esVip) {
        document.getElementById('patreon-estado').innerHTML = `<span class="texto-cian">Tier <strong>${tierEf}</strong> activo: contenido exclusivo disponible.</span>`;
        document.getElementById('patreon-acciones').innerHTML = '<button class="boton boton-pequeno boton-solido" onclick="descargarFotoVip()"><i class="fa-solid fa-image"></i> FOTO VIP EXCLUSIVA</button>';
        return;
    }
    const estado = document.getElementById('patreon-estado');
    const acciones = document.getElementById('patreon-acciones');
    if (sesionActual.patreonVinculado && sesionActual.patreonActivo) {
        const nivel = sesionActual.nivelPatreon || 0;
        estado.innerHTML = sesionActual.sinAnunciosEfectivo || tierEf >= 1
            ? `<span class="texto-cian">Cuenta vinculada. Tier <strong>${tierEf}</strong> activo: navegas <strong>SIN ANUNCIOS</strong>.</span>`
            : '<span class="texto-magenta">Cuenta vinculada, pero no se detecto un plan activo. Los anuncios estan activos.</span>';
        let botones = '<button class="boton boton-pequeno boton-neutro" onclick="desvincularPatreon()"><i class="fa-solid fa-link-slash"></i> DESVINCULAR</button>';
        if (tierEf >= 2) {
            botones += ' <button class="boton boton-pequeno boton-solido" onclick="descargarFotoVip()"><i class="fa-solid fa-image"></i> FOTO VIP EXCLUSIVA</button>';
        }
        acciones.innerHTML = botones;
    } else if (sesionActual.patreonVinculado && !sesionActual.patreonActivo) {
        estado.innerHTML = '<span class="texto-magenta">Tu suscripcion de Patreon ha expirado. Vuelve a suscribirte para recuperar los beneficios.</span>';
        acciones.innerHTML = '<button class="boton boton-pequeno boton-magenta" onclick="vincularPatreon()"><i class="fa-brands fa-patreon"></i> RENOVAR SUSCRIPCION</button>';
    } else {
        estado.innerText = 'Vincula tu cuenta de Patreon. Si tienes cualquier plan activo, los anuncios se quitan automaticamente.';
        acciones.innerHTML = '<button class="boton boton-pequeno boton-magenta" onclick="vincularPatreon()"><i class="fa-brands fa-patreon"></i> VINCULAR PATREON</button>';
    }
}

// Descarga la foto de perfil exclusiva (planes Fanatico y Fundador)
async function descargarFotoVip() {
    try {
        const res = await fetch('/api/exclusivos/foto-perfil-vip', { headers: cabecerasSesion() });
        if (!res.ok) {
            const d = await res.json().catch(() => ({}));
            alert(d.error || 'No se pudo descargar la foto VIP.');
            return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'foto-perfil-vip.png';
        a.click();
        URL.revokeObjectURL(url);
    } catch (e) {
        alert('Error de conexion al descargar.');
    }
}

function vincularPatreon() {
    window.location.href = '/api/patreon/conectar?token=' + encodeURIComponent(obtenerToken());
}

async function desvincularPatreon() {
    if (!confirm('Desvincular tu cuenta de Patreon? Los anuncios se reactivaran.')) return;
    const res = await fetch('/api/patreon/desvincular', { method: 'POST', headers: cabecerasSesion() });
    if (res.ok) {
        sesionActual.sinAnuncios = false;
        sesionActual.patreonVinculado = false;
        dibujarUsuario(sesionActual);
        dibujarSeccionPatreon();
        alert('Patreon desvinculado.');
    } else {
        alert('No se pudo desvincular.');
    }
}

// Avisos tras volver del callback de Patreon
function procesarRetornoPatreon() {
    const params = new URLSearchParams(window.location.search);
    const estado = params.get('patreon');
    if (!estado) return;
    if (estado === 'activo') alert('Patreon verificado: tienes un plan activo. Disfruta Cyber Nexus SIN ANUNCIOS.');
    else if (estado === 'sin-plan') alert('Patreon vinculado, pero no se encontro un plan activo en tu cuenta.');
    else alert('No se pudo vincular con Patreon. Intentalo de nuevo.');
    window.history.replaceState({}, document.title, '/');
}

function cerrarModalPerfil() { document.getElementById('modal-perfil').classList.add('oculto'); }

function vistaPreviaPerfil() {
    const url = document.getElementById('perfil-url').value.trim();
    document.getElementById('perfil-vista-previa').innerHTML = htmlAvatar(sesionActual ? sesionActual.nombre : '?', url, 56);
}

async function guardarFotoPerfil() {
    const fotoPerfil = document.getElementById('perfil-url').value.trim();
    try {
        const res = await fetch('/api/perfil/foto', {
            method: 'POST',
            headers: cabecerasSesion({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ fotoPerfil })
        });
        const datos = await res.json();
        if (res.ok) {
            sesionActual.fotoPerfil = datos.fotoPerfil;
            dibujarUsuario(sesionActual);
            cerrarModalPerfil();
            cargarComentarios();
        } else {
            alert(datos.error || 'No se pudo guardar la foto.');
        }
    } catch (e) {
        alert('Error de conexion.');
    }
}

// ============================================================
//  CONTENIDO: CATEGORIAS Y ENLACES
// ============================================================
async function cargarContenido() {
    try {
        const res = await fetch('/api/contenido', { headers: cabecerasSesion() });
        if (!res.ok) return;
        const datos = await res.json();
        listaCategorias = datos.categorias || [];
        listaEnlaces = datos.enlaces || [];
        dibujarFiltros();
        filtrarRecursos();
    } catch (e) {
        console.error(e);
    }
}

// ---------- Advertencia de contenido sensible ----------
let categoriaSensiblePendiente = null;

function abrirAvisoSensible(cat) {
    categoriaSensiblePendiente = cat;
    document.getElementById('sensible-nombre').innerText = cat.nombre.toUpperCase();
    document.getElementById('modal-sensible').classList.remove('oculto');
}

function cerrarAvisoSensible() {
    categoriaSensiblePendiente = null;
    document.getElementById('modal-sensible').classList.add('oculto');
}

function confirmarSensible() {
    if (!categoriaSensiblePendiente) return;
    sensiblesConfirmadas.add(categoriaSensiblePendiente.nombre);
    filtroCategoriaActivo = categoriaSensiblePendiente.nombre;
    cerrarAvisoSensible();
    dibujarFiltros();
    filtrarRecursos();
}

function dibujarFiltros() {
    const contenedor = document.getElementById('filtros-categorias');
    contenedor.innerHTML = '';
    const botonTodos = document.createElement('button');
    botonTodos.className = 'boton boton-pequeno' + (filtroCategoriaActivo === 'todas' ? ' boton-activo' : '');
    botonTodos.innerHTML = '<i class="fa-solid fa-layer-group"></i> TODOS';
    botonTodos.onclick = () => { filtroCategoriaActivo = 'todas'; dibujarFiltros(); filtrarRecursos(); };
    contenedor.appendChild(botonTodos);

    listaCategorias.forEach(cat => {
        const activo = filtroCategoriaActivo === cat.nombre;
        const boton = document.createElement('button');
        boton.className = 'boton boton-pequeno';
        boton.style.borderColor = cat.color || '#00e5ff';
        boton.style.color = activo ? '#000' : (cat.color || '#00e5ff');
        boton.style.background = activo ? (cat.color || '#00e5ff') : 'transparent';
        const avisoSensible = cat.sensible ? ' <i class="fa-solid fa-triangle-exclamation" title="Contenido sensible"></i>' : '';
        boton.innerHTML = `<i class="${escaparHtml(cat.icono || 'fa-solid fa-folder')}"></i> ${escaparHtml(cat.nombre.toUpperCase())}${avisoSensible}`;
        boton.onclick = () => {
            // Categoria sensible: pedir confirmacion la primera vez
            if (cat.sensible && !sensiblesConfirmadas.has(cat.nombre)) {
                abrirAvisoSensible(cat);
                return;
            }
            filtroCategoriaActivo = cat.nombre;
            dibujarFiltros();
            filtrarRecursos();
        };
        contenedor.appendChild(boton);
    });
}

// Abre el Direct Link configurado (si existe) y luego el recurso
// Los suscriptores de Patreon (sinAnuncios) van directo al recurso
function abrirConDirectLink(urlDestino) {
    if (sesionActual && sesionActual.sinAnuncios) {
        window.location.href = urlDestino;
        return;
    }
    const directLink = CONFIG_CLIENTE.adsDirectLink;
    fetch('/api/clic', { method: 'POST' }).catch(() => {});
    if (directLink) window.open(directLink, '_blank');
    window.location.href = urlDestino;
}

// Muestra el banner de anuncios superior solo para visitantes SIN suscripcion
function mostrarBannerSuperior() {
    // No mostrar si el usuario tiene Patreon activo o sinAnuncios forzado
    if (sesionActual && sesionActual.sinAnuncios) return;

    const bannerExistente = document.getElementById('banner-superior-ads');
    if (bannerExistente) bannerExistente.remove();

    const bannerScript = CONFIG_CLIENTE.adsBannerScript;
    const bannerUrl = CONFIG_CLIENTE.adsBannerUrl;
    const bannerLink = CONFIG_CLIENTE.adsBannerLink;

    // Si no hay nada configurado, no mostrar nada
    if (!bannerScript && (!bannerUrl || !bannerLink)) return;

    const banner = document.createElement('div');
    banner.id = 'banner-superior-ads';
    banner.style.cssText = 'width:100%;text-align:center;background:#0a0a12;border-bottom:1px solid #252538;padding:8px 0;position:relative;z-index:1000;min-height:90px;';

    // Contenedor interno del anuncio, integrado al tema oscuro (sin fondo blanco)
    const adContainer = document.createElement('div');
    adContainer.id = 'banner-ad-container';
    adContainer.style.cssText = 'display:inline-block;max-width:728px;width:95%;min-height:90px;background:#0e101a;border:1px solid rgba(0,229,255,0.25);border-radius:4px;overflow:hidden;position:relative;';

    // Marcador de carga: se oculta cuando el anuncio termina de pintarse
    const placeholder = document.createElement('div');
    placeholder.id = 'banner-ad-placeholder';
    placeholder.style.cssText = 'display:flex;align-items:center;justify-content:center;min-height:90px;font-family:\'Share Tech Mono\',monospace;font-size:12px;letter-spacing:2px;color:#5b6076;';
    placeholder.innerText = '// CARGANDO ANUNCIO...';
    adContainer.appendChild(placeholder);

    banner.appendChild(adContainer);

    // Boton X para cerrar (siempre presente)
    const btnCerrar = document.createElement('button');
    btnCerrar.innerText = 'X';
    btnCerrar.style.cssText = 'position:absolute;top:4px;right:8px;background:rgba(0,0,0,0.6);border:1px solid rgba(0,229,255,0.3);color:#fff;cursor:pointer;font-size:12px;width:22px;height:22px;border-radius:3px;line-height:22px;padding:0;';
    btnCerrar.onclick = () => { banner.style.display = 'none'; };
    banner.appendChild(btnCerrar);

    // El banner debe estar en el documento ANTES de escribir en el iframe,
    // porque contentDocument solo existe en iframes ya insertados
    document.body.insertBefore(banner, document.body.firstChild);

    if (bannerScript) {
        // Modo script (Adsterra, etc.):
        // Los <script> insertados con innerHTML NO se ejecutan y el invoke.js
        // de Adsterra depende de document.write. Por eso el codigo se escribe
        // dentro de un iframe propio, donde document.write si funciona.
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'width:100%;height:100px;border:none;display:block;background:transparent;';
        iframe.setAttribute('scrolling', 'no');
        // Sandbox que PERMITE scripts (el anuncio los necesita para pintarse)
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
        iframe.addEventListener('load', () => { placeholder.style.display = 'none'; });
        adContainer.appendChild(iframe);

        const docIframe = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
        if (docIframe) {
            docIframe.open();
            docIframe.write('<!DOCTYPE html><html><head><style>body{margin:0;padding:0;display:flex;justify-content:center;background:transparent}</style></head><body>' + bannerScript + '</body></html>');
            docIframe.close();
        } else {
            // Navegador muy restrictivo: ocultar el marcador y el banner
            banner.style.display = 'none';
        }
    } else {
        // Modo imagen: banner con imagen + link (sin fondo blanco)
        const enlaceImg = document.createElement('a');
        enlaceImg.href = bannerLink;
        enlaceImg.target = '_blank';
        enlaceImg.rel = 'noopener';
        enlaceImg.style.cssText = 'display:inline-block;width:100%;';
        enlaceImg.onclick = () => { fetch('/api/clic', { method: 'POST' }).catch(() => {}); };
        const img = document.createElement('img');
        img.src = bannerUrl;
        img.alt = 'Anuncio';
        img.style.cssText = 'width:100%;height:auto;display:block;';
        img.onload = () => { placeholder.style.display = 'none'; };
        img.onerror = () => { banner.style.display = 'none'; };
        enlaceImg.appendChild(img);
        adContainer.appendChild(enlaceImg);
    }

    // --- DETECCION DE BANNER VACIO ---
    // Adsterra a veces no tiene anuncios disponibles para ciertas IPs/paises.
    // Si tras 6 segundos el iframe sigue sin contenido visible, se oculta
    // el banner completo para no dejar una caja vacia permanente.
    if (bannerScript) {
        setTimeout(() => {
            const iframes = banner.querySelectorAll('iframe');
            // Si nunca se creo un iframe, ocultar directamente
            if (iframes.length === 0) { banner.style.display = 'none'; return; }
            let vacio = true;
            iframes.forEach(iframe => {
                try {
                    const doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
                    if (doc && doc.body) {
                        const altura = doc.body.scrollHeight || (doc.documentElement ? doc.documentElement.scrollHeight : 0);
                        const tieneElementos = doc.body.querySelector('iframe,img,a,ins,div,canvas') !== null;
                        const tieneTexto = (doc.body.innerText || '').trim().length > 0;
                        if ((tieneElementos || tieneTexto) && altura > 10) vacio = false;
                    }
                } catch (e) {
                    // Cross-origin: no podemos inspeccionar el interior.
                    // Si el iframe tiene altura visible, asumimos que cargo algo.
                    if (iframe.offsetHeight > 20) vacio = false;
                }
            });
            if (vacio) banner.style.display = 'none';
        }, 6000);
    }
}

// Devuelve true si el enlace pertenece a AL MENOS una categoria sensible
function esEnlaceSensible(enlace) {
    const catsEnlace = Array.isArray(enlace.categorias) ? enlace.categorias : (enlace.categoria ? [enlace.categoria] : []);
    return catsEnlace.some(nombreCat => {
        const cat = listaCategorias.find(c => c.nombre === nombreCat);
        return Boolean(cat && cat.sensible);
    });
}

function filtrarRecursos() {
    const consulta = (document.getElementById('buscador').value || '').toLowerCase().trim();
    const rejilla = document.getElementById('rejilla-enlaces');
    const filtrados = listaEnlaces.filter(enlace => {
        const catsEnlace = Array.isArray(enlace.categorias) ? enlace.categorias : (enlace.categoria ? [enlace.categoria] : []);
        let coincideCategoria;
        if (esEnlaceSensible(enlace)) {
            // REGLA ESTRICTA: un enlace con alguna categoria sensible SOLO es
            // visible cuando el filtro activo es una de SUS categorias sensibles
            // y esa categoria ya fue confirmada por el usuario. Nunca aparece
            // en "todas" ni en filtros de categorias normales, aunque el
            // enlace tambien pertenezca a la categoria filtrada.
            const catFiltro = listaCategorias.find(c => c.nombre === filtroCategoriaActivo);
            coincideCategoria = Boolean(catFiltro && catFiltro.sensible)
                && sensiblesConfirmadas.has(filtroCategoriaActivo)
                && catsEnlace.includes(filtroCategoriaActivo);
        } else if (filtroCategoriaActivo === 'todas') {
            coincideCategoria = true;
        } else {
            coincideCategoria = catsEnlace.includes(filtroCategoriaActivo);
        }
        const coincideBusqueda = enlace.titulo.toLowerCase().includes(consulta)
            || (enlace.descripcion && enlace.descripcion.toLowerCase().includes(consulta));
        return coincideCategoria && coincideBusqueda;
    });

    rejilla.innerHTML = '';
    if (filtrados.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// No se encontraron recursos.</p>';
        return;
    }

    const mapaCategorias = {};
    listaCategorias.forEach(c => { mapaCategorias[c.nombre] = c; });

    filtrados.forEach(enlace => {
        // Enlace premium bloqueado: el servidor no envio la URL, solo la tarjeta
        if (enlace.bloqueado) {
            const tarjeta = document.createElement('div');
            tarjeta.className = 'tarjeta tarjeta-bloqueada';
            const tierReq = enlace.tierRequerido || 0;
            const labelTier = tierReq >= 2 ? `TIER ${tierReq}` : 'PREMIUM';
            tarjeta.innerHTML = `
                <div class="tarjeta-vista-previa tarjeta-candado"><i class="fa-solid fa-lock"></i></div>
                <span class="insignia insignia-amarilla"><i class="fa-solid fa-star"></i> ${labelTier}</span>
                <h3 class="tarjeta-titulo">${escaparHtml(enlace.titulo)}</h3>
                <p class="tarjeta-texto">${escaparHtml(enlace.descripcion || '')}</p>
                <button class="boton boton-bloque boton-magenta" onclick="abrirModalPerfil()">
                    <i class="fa-solid fa-crown"></i> DESBLOQUEAR (TIER ${tierReq})
                </button>`;
            rejilla.appendChild(tarjeta);
            return;
        }
        const catsEnlace = Array.isArray(enlace.categorias) ? enlace.categorias : (enlace.categoria ? [enlace.categoria] : []);
        const categoria = mapaCategorias[catsEnlace[0]] || {};
        const color = enlace.usarColorCategoria ? (categoria.color || '#00e5ff') : (enlace.colorPersonalizado || '#00e5ff');
        const insignias = catsEnlace.map(nombreCat => {
            const cat = mapaCategorias[nombreCat] || {};
            const colorCat = cat.color || color;
            const aviso = cat.sensible ? ' <i class="fa-solid fa-triangle-exclamation"></i>' : '';
            return `<span class="insignia" style="border-color:${colorCat};color:${colorCat};">
                <i class="${escaparHtml(cat.icono || 'fa-solid fa-folder')}"></i> ${escaparHtml(nombreCat)}${aviso}
            </span>`;
        }).join(' ');
        const encuadre = enlace.encuadreImagen || { x: 50, y: 50, ajuste: 'cover' };
        const estiloImagen = `object-fit:${encuadre.ajuste || 'cover'};object-position:${encuadre.x}% ${encuadre.y}%;`;
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.style.borderColor = color;

        const vistaPrevia = enlace.vistaPrevia
            ? `<div class="tarjeta-vista-previa"><img src="${escaparHtml(enlace.vistaPrevia)}" alt="Vista previa" style="${estiloImagen}" onerror="this.parentElement.innerHTML='<i class=&quot;fa-solid fa-globe&quot; style=&quot;font-size:28px;color:${color}&quot;></i>';"></div>`
            : `<div class="tarjeta-vista-previa" style="height:70px;"><i class="${escaparHtml(categoria.icono || 'fa-solid fa-globe')}" style="font-size:26px;color:${color}"></i></div>`;

        tarjeta.innerHTML = `
            ${vistaPrevia}
            <div class="flex-centro" style="gap:6px;flex-wrap:wrap;justify-content:flex-start;">
                ${insignias}
            </div>
            <h3 class="tarjeta-titulo">${escaparHtml(enlace.titulo)}</h3>
            <p class="tarjeta-texto">${escaparHtml(enlace.descripcion || 'Sin descripcion.')}</p>
            <button class="boton boton-bloque" style="border-color:${color};color:${color};" onclick="abrirConDirectLink('${escaparHtml(enlace.url)}')">
                ABRIR ENLACE <i class="fa-solid fa-arrow-up-right-from-square"></i>
            </button>`;
        rejilla.appendChild(tarjeta);
    });
}

// ============================================================
//  COMENTARIOS
// ============================================================
async function cargarComentarios() {
    try {
        const res = await fetch('/api/comentarios');
        if (!res.ok) return;
        const comentarios = await res.json();
        const lista = document.getElementById('lista-comentarios');
        lista.innerHTML = '';
        if (comentarios.length === 0) {
            lista.innerHTML = '<p class="lista-vacia">// Aun no hay comentarios. Se el primero.</p>';
            return;
        }
        comentarios.reverse().forEach(item => {
            const esPropio = sesionActual && sesionActual.nombre === item.autor;
            const tarjeta = document.createElement('div');
            tarjeta.className = 'tarjeta';
            tarjeta.innerHTML = `
                <div class="espacio-entre">
                    <span class="texto-cian texto-mono" style="font-size:12px;font-weight:700;">@${escaparHtml(item.autor)}</span>
                    <span class="texto-mudo texto-mono" style="font-size:11px;">
                        ${new Date(item.fecha).toLocaleDateString()}${item.editadoEn ? ' (editado)' : ''}
                    </span>
                </div>
                <p class="tarjeta-texto">${escaparHtml(item.texto)}</p>
                ${esPropio ? `<button class="boton boton-pequeno boton-neutro" onclick="editarComentario('${item.id}')"><i class="fa-solid fa-pen"></i> Editar mi comentario</button>` : ''}`;
            lista.appendChild(tarjeta);
        });
        window._comentariosCache = comentarios;
    } catch (e) {
        console.error(e);
    }
}

function abrirModalComentario() {
    document.getElementById('comentario-id').value = '';
    document.getElementById('comentario-texto').value = '';
    document.getElementById('titulo-modal-comentario').innerText = 'AGREGAR COMENTARIO / SUGERENCIA';
    document.getElementById('modal-comentario').classList.remove('oculto');
}

function editarComentario(id) {
    const item = (window._comentariosCache || []).find(c => c.id === id);
    if (!item) return;
    document.getElementById('comentario-id').value = id;
    document.getElementById('comentario-texto').value = item.texto;
    document.getElementById('titulo-modal-comentario').innerText = 'EDITAR COMENTARIO';
    document.getElementById('modal-comentario').classList.remove('oculto');
}

function cerrarModalComentario() { document.getElementById('modal-comentario').classList.add('oculto'); }

async function guardarComentario() {
    const texto = document.getElementById('comentario-texto').value.trim();
    const id = document.getElementById('comentario-id').value;
    if (!texto) return;
    const url = id ? '/api/comentarios/editar' : '/api/comentarios';
    const metodo = id ? 'PUT' : 'POST';
    try {
        const res = await fetch(url, {
            method: metodo,
            headers: cabecerasSesion({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ id, texto })
        });
        if (res.ok) {
            cerrarModalComentario();
            cargarComentarios();
        } else {
            const datos = await res.json();
            alert(datos.error || 'Error al guardar.');
        }
    } catch (e) {
        alert('Error de conexion.');
    }
}

// ============================================================
//  SOLICITAR ENLACE
// ============================================================
function abrirModalSolicitud() {
    if (!sesionActual) { abrirModalAuth(); return; }
    document.getElementById('solicitud-titulo').value = '';
    document.getElementById('solicitud-url').value = '';
    document.getElementById('solicitud-descripcion').value = '';
    document.getElementById('modal-solicitud').classList.remove('oculto');
}
function cerrarModalSolicitud() { document.getElementById('modal-solicitud').classList.add('oculto'); }

async function enviarSolicitud() {
    const titulo = document.getElementById('solicitud-titulo').value.trim();
    const url = document.getElementById('solicitud-url').value.trim();
    const descripcion = document.getElementById('solicitud-descripcion').value.trim();
    if (!titulo || !url) { alert('Titulo y URL son obligatorios.'); return; }
    try {
        const res = await fetch('/api/solicitudes/enviar', {
            method: 'POST',
            headers: cabecerasSesion({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ titulo, url, descripcion })
        });
        const datos = await res.json();
        if (res.ok) { cerrarModalSolicitud(); alert(datos.mensaje || 'Solicitud enviada.'); }
        else { alert(datos.error || 'Error al enviar.'); }
    } catch (e) { alert('Error de conexion.'); }
}

// ============================================================
//  ARRANQUE
// ============================================================
window.addEventListener('DOMContentLoaded', () => {
    aplicarEstadoCRT();
    aplicarEstadoMusica();
    dibujarBotonPatreon();
    procesarRetornoPatreon();
    comprobarSesion().then(() => {
        // Re-evaluar boton Patreon despues de verificar sesion
        dibujarBotonPatreon();
    });
    setInterval(() => {
        comprobarSesion().then(() => dibujarBotonPatreon());
    }, 5000);
});
