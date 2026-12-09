// ============================================================
//  RUTAS PUBLICAS Y DE USUARIOS
// ============================================================
const express = require('express');
const { db, cambiar, leerMedia } = require('../db');
const v = require('../validar');
const cifrado = require('../cifrado');
const modelo = require('../modelo');
const patreon = require('../patreon');
const creditos = require('../creditos');
const s = require('../seguridad');

const router = express.Router();

// ------------------------------------------------------------
//  CONFIGURACION PUBLICA DEL SITIO
// ------------------------------------------------------------
function configPublica() {
    const c = db().config;
    const p = patreon.credenciales();
    return {
        sitio: { ...c.sitio },
        registro: { modo: c.registro.modo },
        comentarios: {
            activos: c.comentarios.activos,
            maxCaracteres: c.comentarios.maxCaracteres,
            esperaSegundos: c.comentarios.esperaSegundos
        },
        solicitudes: { activas: c.solicitudes.activas },
        musica: { ...c.musica },
        anuncios: c.anuncios.activos ? {
            bannerScript: c.anuncios.bannerScript,
            bannerImagen: c.anuncios.bannerImagen,
            bannerLink: c.anuncios.bannerLink,
            directLink: c.anuncios.directLink
        } : {},
        patreon: {
            url: p.url,
            oauth: patreon.oauthActivo(),
            niveles: patreon.nombresNiveles(),
            tiers: c.patreon.tiers.map(t => ({
                nivel: t.nivel, nombre: t.nombre, precio: t.precio, url: t.url, imagen: t.imagen,
                descripcion: t.descripcion, mensaje: c.patreon.mensajes[t.id] || ''
            }))
        },
        creditos
    };
}

router.get('/api/sitio', (req, res) => res.json(configPublica()));

// ------------------------------------------------------------
//  INFORMACION DEL USUARIO
// ------------------------------------------------------------
function infoUsuario(u) {
    const nivel = patreon.nivelUsuario(u);
    return {
        id: u.id,
        nombre: u.nombre,
        fotoPerfil: u.fotoPerfil,
        nivel,
        nivelNombre: patreon.nombresNiveles()[nivel] || ('Nivel ' + nivel),
        sinAnuncios: patreon.sinAnuncios(u),
        patreon: {
            vinculado: Boolean(u.patreon && u.patreon.id),
            activo: Boolean(u.patreon && u.patreon.activo),
            tierNombre: (u.patreon && u.patreon.tierNombre) || ''
        },
        creadoEn: u.creadoEn
    };
}

// Si no hay sesion valida: explica si el dispositivo fue baneado o expulsado
function estadoInvitado(req) {
    const disp = s.dispositivoDe(req);
    const ban = s.baneoDispositivo(disp);
    if (ban) return { estado: 403, cuerpo: { invitado: true, baneado: true, motivo: ban.motivo, error: ban.motivo } };
    if (disp) {
        const semana = 7 * 24 * 60 * 60 * 1000;
        const expulsado = db().usuarios.find(u => u.dispositivoId === disp && u.expulsion
            && !u.sesiones.length && Date.now() - new Date(u.expulsion.fecha).getTime() < semana);
        if (expulsado) {
            return { estado: 401, cuerpo: { invitado: true, expulsado: true, motivo: expulsado.expulsion.motivo, error: 'Tu sesion fue cerrada por la administracion.' } };
        }
    }
    return { estado: 401, cuerpo: { invitado: true, error: 'Sesion no iniciada o expirada.' } };
}

function responderSesion(req, res, { latido }) {
    const u = s.usuarioPorToken(s.tokenDe(req));
    const ban = s.baneoDispositivo(s.dispositivoDe(req));
    if (u && !u.baneado && !ban) {
        s.marcarEnLinea(u);
        patreon.revalidarSiToca(u);
        return res.json({ ok: true, usuario: infoUsuario(u) });
    }
    if (u && u.baneado) {
        const motivo = u.motivoBaneo || 'Cuenta suspendida por la administracion.';
        return res.status(403).json({ invitado: true, baneado: true, motivo, error: motivo });
    }
    const r = estadoInvitado(req);
    // Sin token no es un error: es un visitante normal
    if (!latido && r.estado === 401 && !r.cuerpo.expulsado && !s.tokenDe(req)) return res.json({ invitado: true });
    return res.status(r.estado).json(r.cuerpo);
}

router.get('/api/sesion', (req, res) => responderSesion(req, res, { latido: false }));
router.post('/api/sesion/latido', (req, res) => responderSesion(req, res, { latido: true }));

// ------------------------------------------------------------
//  REGISTRO E INICIO DE SESION
// ------------------------------------------------------------
const limiteRegistro = s.limitar('registro', { max: 8, ventanaMs: 15 * 60 * 1000 });
const limiteLogin = s.limitar('login', { max: 10, ventanaMs: 5 * 60 * 1000 });

router.post('/api/auth/registro', limiteRegistro, s.bloquearBaneados, async (req, res) => {
    const cfg = db().config.registro;
    if (cfg.modo === 'cerrado') return res.status(403).json({ error: 'El registro de nuevas cuentas esta cerrado.' });
    const body = req.body || {};
    const nombre = v.nombreUsuario(body.nombre);
    const clave = String(body.clave || '');
    if (!nombre) return res.status(400).json({ error: 'El nombre debe tener de 3 a 24 caracteres: letras, numeros, punto, guion o guion bajo.' });
    if (clave.length < 6 || clave.length > 128) return res.status(400).json({ error: 'La clave debe tener entre 6 y 128 caracteres.' });
    if (cfg.modo === 'pin') {
        const pinOk = cfg.pinHash && await cifrado.verificarClave(String(body.pin || ''), cfg.pinHash);
        if (!pinOk) return res.status(403).json({ error: 'PIN de registro incorrecto.' });
    }
    if (db().usuarios.some(u => u.nombre.toLowerCase() === nombre.toLowerCase())) {
        return res.status(409).json({ error: 'Ese nombre de usuario ya esta en uso.' });
    }
    const usuario = modelo.normalizarUsuario({
        nombre,
        claveHash: await cifrado.hashClave(clave),
        dispositivoId: s.dispositivoDe(req),
        ultimaConexion: new Date().toISOString()
    });
    const token = s.crearSesionUsuario(usuario, s.dispositivoDe(req));
    db().usuarios.push(usuario);
    cambiar();
    s.marcarEnLinea(usuario);
    res.json({ ok: true, token, usuario: infoUsuario(usuario) });
});

router.post('/api/auth/login', limiteLogin, s.bloquearBaneados, async (req, res) => {
    const body = req.body || {};
    const nombre = String(body.nombre || '').trim().toLowerCase();
    const usuario = db().usuarios.find(u => u.nombre.toLowerCase() === nombre);
    const ok = usuario && await cifrado.verificarClave(String(body.clave || ''), usuario.claveHash);
    if (!ok) return res.status(401).json({ error: 'Usuario o clave incorrectos.' });
    if (usuario.baneado) {
        const motivo = usuario.motivoBaneo || 'Cuenta suspendida por la administracion.';
        return res.status(403).json({ error: motivo, baneado: true, motivo });
    }
    usuario.dispositivoId = s.dispositivoDe(req) || usuario.dispositivoId;
    usuario.expulsion = null;
    usuario.ultimaConexion = new Date().toISOString();
    const token = s.crearSesionUsuario(usuario, s.dispositivoDe(req));
    cambiar();
    s.marcarEnLinea(usuario);
    patreon.revalidarSiToca(usuario);
    res.json({ ok: true, token, usuario: infoUsuario(usuario) });
});

router.post('/api/auth/logout', (req, res) => {
    const token = s.tokenDe(req);
    const u = s.usuarioPorToken(token);
    if (u) {
        s.cerrarSesionUsuario(u, token);
        s.marcarDesconectado(u);
    }
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  PERFIL
// ------------------------------------------------------------
router.post('/api/perfil/foto', s.requiereUsuario, (req, res) => {
    const crudo = String((req.body || {}).fotoPerfil || '').trim();
    const foto = v.urlRecurso(crudo);
    if (crudo && !foto) return res.status(400).json({ error: 'La foto debe ser una URL que empiece por https://' });
    req.usuario.fotoPerfil = foto;
    cambiar();
    res.json({ ok: true, usuario: infoUsuario(req.usuario) });
});

router.post('/api/perfil/clave', s.requiereUsuario, limiteLogin, async (req, res) => {
    const body = req.body || {};
    if (!await cifrado.verificarClave(String(body.actual || ''), req.usuario.claveHash)) {
        return res.status(403).json({ error: 'La clave actual no es correcta.' });
    }
    const nueva = String(body.nueva || '');
    if (nueva.length < 6 || nueva.length > 128) return res.status(400).json({ error: 'La clave nueva debe tener entre 6 y 128 caracteres.' });
    req.usuario.claveHash = await cifrado.hashClave(nueva);
    // Se cierran las demas sesiones y se mantiene la actual
    const actual = cifrado.hashToken(s.tokenDe(req));
    req.usuario.sesiones = req.usuario.sesiones.filter(x => x.h === actual);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  CONTENIDO (categorias + enlaces filtrados por nivel)
// ------------------------------------------------------------
function puedeVerContenido(req) {
    return db().config.sitio.accesoPublico || Boolean(req.usuario);
}

router.get('/api/contenido', s.usuarioOpcional, (req, res) => {
    if (!puedeVerContenido(req)) return res.status(401).json({ error: 'Inicia sesion para ver el contenido.', requiereSesion: true });
    const nivel = patreon.nivelUsuario(req.usuario);
    const enlaces = db().enlaces.filter(l => l.visible).map(l => {
        const base = {
            id: l.id, titulo: l.titulo, imagen: l.imagen, descripcion: l.descripcion,
            categorias: l.categorias, tier: l.tier, destacado: l.destacado, color: l.color, encuadre: l.encuadre
        };
        // Sin nivel suficiente: se envia la tarjeta pero NUNCA la URL
        return l.tier <= nivel ? { ...base, url: l.url } : { ...base, bloqueado: true };
    });
    res.json({ categorias: db().categorias, enlaces, nivel });
});

const limiteClics = s.limitar('clic', { max: 60, ventanaMs: 60 * 1000 });
router.post('/api/clic/:id', limiteClics, s.usuarioOpcional, (req, res) => {
    const enlace = db().enlaces.find(l => l.id === req.params.id && l.visible);
    if (!enlace || enlace.tier > patreon.nivelUsuario(req.usuario)) return res.status(404).json({ error: 'Enlace no disponible.' });
    const ahora = new Date();
    const dia = ahora.toISOString().slice(0, 10);
    const hora = ahora.toISOString().slice(0, 13);
    const st = db().stats;
    enlace.clics++;
    st.clicsTotales++;
    st.clicsPorDia[dia] = (st.clicsPorDia[dia] || 0) + 1;
    st.clicsPorHora[hora] = (st.clicsPorHora[hora] || 0) + 1;
    // Se conservan solo las ultimas 48 horas del detalle por hora
    const limiteHoras = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 13);
    for (const h of Object.keys(st.clicsPorHora)) if (h < limiteHoras) delete st.clicsPorHora[h];
    cambiar('baja');
    res.json({ ok: true, url: enlace.url });
});

// ------------------------------------------------------------
//  COMENTARIOS (con limite de caracteres, espera y maximo diario)
// ------------------------------------------------------------
const ultimoComentario = new Map();

router.get('/api/comentarios', s.usuarioOpcional, (req, res) => {
    if (!puedeVerContenido(req)) return res.status(401).json({ error: 'Inicia sesion para ver los comentarios.', requiereSesion: true });
    const fotos = new Map(db().usuarios.map(u => [u.id, u.fotoPerfil]));
    const lista = db().comentarios.slice(-100).reverse().map(c => ({
        id: c.id, autor: c.autor, texto: c.texto, fecha: c.fecha, editado: Boolean(c.editadoEn),
        foto: fotos.get(c.usuarioId) || '',
        propio: Boolean(req.usuario && c.usuarioId === req.usuario.id)
    }));
    res.json(lista);
});

function validarTextoComentario(crudo) {
    const cfg = db().config.comentarios;
    const texto = v.texto(crudo, modelo.LIMITE_COMENTARIO_MAX + 10);
    if (texto.length < 2) return { error: 'El comentario es demasiado corto.' };
    if (texto.length > cfg.maxCaracteres) return { error: `El comentario supera el limite de ${cfg.maxCaracteres} caracteres.` };
    return { texto };
}

const limiteComentarios = s.limitar('comentario', { max: 20, ventanaMs: 10 * 60 * 1000 });

router.post('/api/comentarios', s.requiereUsuario, limiteComentarios, (req, res) => {
    const cfg = db().config.comentarios;
    if (!cfg.activos) return res.status(403).json({ error: 'Los comentarios estan desactivados.' });
    const r = validarTextoComentario((req.body || {}).texto);
    if (r.error) return res.status(400).json({ error: r.error });
    const ultimo = ultimoComentario.get(req.usuario.id) || 0;
    const espera = cfg.esperaSegundos * 1000 - (Date.now() - ultimo);
    if (espera > 0) return res.status(429).json({ error: `Espera ${Math.ceil(espera / 1000)} s antes de comentar otra vez.` });
    const hoy = new Date().toISOString().slice(0, 10);
    const deHoy = db().comentarios.filter(c => c.usuarioId === req.usuario.id && c.fecha.startsWith(hoy)).length;
    if (deHoy >= cfg.maxPorDia) return res.status(429).json({ error: `Alcanzaste el maximo de ${cfg.maxPorDia} comentarios por dia.` });
    db().comentarios.push(modelo.normalizarComentario({ usuarioId: req.usuario.id, autor: req.usuario.nombre, texto: r.texto }));
    // Se conservan como maximo los 2000 comentarios mas recientes
    if (db().comentarios.length > 2000) db().comentarios.splice(0, db().comentarios.length - 2000);
    ultimoComentario.set(req.usuario.id, Date.now());
    cambiar();
    res.json({ ok: true });
});

router.put('/api/comentarios/:id', s.requiereUsuario, limiteComentarios, (req, res) => {
    const c = db().comentarios.find(x => x.id === req.params.id);
    if (!c || c.usuarioId !== req.usuario.id) return res.status(403).json({ error: 'Solo puedes editar tus propios comentarios.' });
    const r = validarTextoComentario((req.body || {}).texto);
    if (r.error) return res.status(400).json({ error: r.error });
    c.texto = r.texto;
    c.editadoEn = new Date().toISOString();
    cambiar();
    res.json({ ok: true });
});

router.delete('/api/comentarios/:id', s.requiereUsuario, (req, res) => {
    const i = db().comentarios.findIndex(x => x.id === req.params.id);
    if (i === -1 || db().comentarios[i].usuarioId !== req.usuario.id) return res.status(403).json({ error: 'Solo puedes borrar tus propios comentarios.' });
    db().comentarios.splice(i, 1);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  SOLICITUDES DE ENLACES
// ------------------------------------------------------------
router.post('/api/solicitudes', s.requiereUsuario, limiteComentarios, (req, res) => {
    const cfg = db().config.solicitudes;
    if (!cfg.activas) return res.status(403).json({ error: 'Las solicitudes de enlaces estan desactivadas.' });
    const body = req.body || {};
    const sol = modelo.normalizarSolicitud({
        usuarioId: req.usuario.id, autor: req.usuario.nombre,
        titulo: body.titulo, url: body.url, descripcion: body.descripcion,
        categoria: db().categorias.some(c => c.id === body.categoria) ? body.categoria : ''
    });
    if (!sol.titulo) return res.status(400).json({ error: 'El titulo es obligatorio.' });
    if (!sol.url) return res.status(400).json({ error: 'La URL no es valida. Debe empezar por http:// o https://' });
    const pendientes = db().solicitudes.filter(x => x.usuarioId === req.usuario.id && x.estado === 'pendiente').length;
    if (pendientes >= cfg.maxPendientes) return res.status(429).json({ error: `Ya tienes ${pendientes} solicitudes pendientes. Espera a que se revisen.` });
    db().solicitudes.push(sol);
    cambiar();
    res.json({ ok: true, mensaje: 'Solicitud enviada. La administracion la revisara pronto.' });
});

router.get('/api/solicitudes/mias', s.requiereUsuario, (req, res) => {
    res.json(db().solicitudes.filter(x => x.usuarioId === req.usuario.id).slice(-30).reverse()
        .map(x => ({ id: x.id, titulo: x.titulo, url: x.url, estado: x.estado, motivoRechazo: x.motivoRechazo, fecha: x.fecha })));
});

// ------------------------------------------------------------
//  PATREON (vinculacion de la cuenta del usuario)
// ------------------------------------------------------------
const estadosOAuth = new Map();

router.post('/api/patreon/iniciar', s.requiereUsuario, (req, res) => {
    if (!patreon.oauthActivo()) return res.status(400).json({ error: 'La vinculacion con Patreon no esta configurada.' });
    const state = cifrado.tokenAleatorio(24);
    const ahora = Date.now();
    for (const [k, x] of estadosOAuth) if (x.expira < ahora) estadosOAuth.delete(k);
    estadosOAuth.set(state, { usuarioId: req.usuario.id, expira: ahora + 10 * 60 * 1000 });
    res.json({ url: patreon.urlAutorizacion(state, patreon.urlCallback(req)) });
});

router.get('/api/patreon/callback', async (req, res) => {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const pendiente = estadosOAuth.get(state);
    estadosOAuth.delete(state);
    if (!code || !pendiente || pendiente.expira < Date.now()) return res.redirect('/?patreon=error');
    try {
        const tokens = await patreon.canjearCodigo(code, patreon.urlCallback(req));
        const resultado = await patreon.consultarMiembro(tokens.access_token);
        const usuario = db().usuarios.find(u => u.id === pendiente.usuarioId);
        if (!usuario) return res.redirect('/?patreon=error');
        patreon.aplicarResultado(usuario, tokens, resultado);
        res.redirect(resultado.activo ? '/?patreon=activo' : '/?patreon=sin-plan');
    } catch (e) {
        console.error('[PATREON] Error en el callback:', e.message);
        res.redirect('/?patreon=error');
    }
});

router.post('/api/patreon/desvincular', s.requiereUsuario, (req, res) => {
    req.usuario.patreon = null;
    cambiar();
    res.json({ ok: true, usuario: infoUsuario(req.usuario) });
});

// ------------------------------------------------------------
//  ARCHIVOS MULTIMEDIA (imagenes subidas desde el panel)
// ------------------------------------------------------------
const TIPOS_MEDIA = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg' };
const cacheMedia = new Map();

router.get('/media/:nombre', async (req, res) => {
    const nombre = req.params.nombre;
    const m = nombre.match(/^[a-z0-9_-]{1,80}\.(png|jpe?g|gif|webp|mp3)$/);
    if (!m) return res.status(404).end();
    let buffer = cacheMedia.get(nombre);
    if (!buffer) {
        try { buffer = await leerMedia(nombre); } catch (e) { return res.status(502).end(); }
        if (!buffer) return res.status(404).end();
        cacheMedia.set(nombre, buffer);
        if (cacheMedia.size > 60) cacheMedia.delete(cacheMedia.keys().next().value);
    }
    res.setHeader('Content-Type', TIPOS_MEDIA[m[1]]);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.send(buffer);
});

function olvidarMedia(nombre) {
    cacheMedia.delete(nombre);
}

module.exports = { router, configPublica, infoUsuario, olvidarMedia };
