// ============================================================
//  RUTAS DEL PANEL DE ADMINISTRACION
//  Todas (salvo el login) exigen un token de sesion de admin.
//  Ninguna devuelve claves, hashes ni tokens: los secretos son de solo escritura.
// ============================================================
const express = require('express');
const config = require('../config');
const dbm = require('../db');
const v = require('../validar');
const cifrado = require('../cifrado');
const modelo = require('../modelo');
const migrar = require('../migrar');
const patreon = require('../patreon');
const s = require('../seguridad');
const { olvidarMedia } = require('./publico');
const dosPasos = require('./dospasos');

const { db, cambiar } = dbm;
const router = express.Router();

const error = (res, estado, mensaje) => res.status(estado).json({ error: mensaje });

// ------------------------------------------------------------
//  ACCESO
// ------------------------------------------------------------
const limiteLoginAdmin = s.limitar('login-admin', { max: 6, ventanaMs: 5 * 60 * 1000 });

router.post('/api/admin/login', limiteLoginAdmin, async (req, res) => {
    const body = req.body || {};
    const admin = db().config.admin;
    const usuarioOk = cifrado.igualSeguro(String(body.usuario || '').trim(), admin.usuario);
    const claveOk = await cifrado.verificarClave(String(body.clave || ''), admin.claveHash);
    if (!usuarioOk || !claveOk) return error(res, 401, 'Usuario o clave de administrador incorrectos.');
    const desafio = await dosPasos.iniciarDesafio();
    if (desafio) return res.json(desafio);
    res.json({ ok: true, token: s.crearSesionAdmin(), usuario: admin.usuario });
});

router.use(dosPasos.publicas);
router.use('/api/admin', s.requiereAdmin);
router.use(dosPasos.privadas);

router.post('/api/admin/logout', (req, res) => {
    s.cerrarSesionAdmin(req.tokenAdmin);
    res.json({ ok: true });
});

// Cambiar usuario y/o clave del administrador (se guarda como hash)
router.put('/api/admin/cuenta', async (req, res) => {
    const body = req.body || {};
    const admin = db().config.admin;
    if (!await cifrado.verificarClave(String(body.claveActual || ''), admin.claveHash)) {
        return error(res, 403, 'La clave actual no es correcta.');
    }
    const usuario = v.nombreUsuario(body.usuario) || admin.usuario;
    const nueva = String(body.claveNueva || '');
    if (nueva && (nueva.length < 8 || nueva.length > 128)) return error(res, 400, 'La clave nueva debe tener entre 8 y 128 caracteres.');
    admin.usuario = usuario;
    if (nueva) admin.claveHash = await cifrado.hashClave(nueva);
    admin.origen = 'panel';
    cambiar();
    await dbm.guardarAhora();
    res.json({ ok: true, usuario });
});

// ------------------------------------------------------------
//  RESUMEN / ESCRITORIO
// ------------------------------------------------------------
function avisos() {
    const lista = [...dbm.info().avisos];
    const admin = db().config.admin;
    if (admin.origen === 'env' && !config.admin.claveDefinida) {
        lista.unshift('Estas usando la clave de administrador por defecto (admin123). Cambiala en Ajustes > Cuenta admin.');
    }
    if (db().config.registro.modo === 'pin' && !db().config.registro.pinHash) {
        lista.push('El registro pide PIN pero no hay ningun PIN configurado: nadie puede registrarse.');
    }
    if (dbm.info().ultimoError) lista.push('Ultimo error al guardar: ' + dbm.info().ultimoError);
    return lista;
}

router.get('/api/admin/resumen', (req, res) => {
    const d = db();
    const st = d.stats;
    const dias = [];
    for (let i = 29; i >= 0; i--) {
        const fecha = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        dias.push({ fecha, clics: st.clicsPorDia[fecha] || 0 });
    }
    const horas = [];
    for (let i = 23; i >= 0; i--) {
        const hora = new Date(Date.now() - i * 3600000).toISOString().slice(0, 13);
        horas.push({ hora, clics: st.clicsPorHora[hora] || 0 });
    }
    const hoy = new Date().toISOString().slice(0, 10);
    res.json({
        totales: {
            usuarios: d.usuarios.length,
            enLinea: d.usuarios.filter(s.estaEnLinea).length,
            baneados: d.usuarios.filter(u => u.baneado).length,
            enlaces: d.enlaces.length,
            enlacesOcultos: d.enlaces.filter(l => !l.visible).length,
            categorias: d.categorias.length,
            comentarios: d.comentarios.length,
            comentariosHoy: d.comentarios.filter(c => c.fecha.startsWith(hoy)).length,
            solicitudesPendientes: d.solicitudes.filter(x => x.estado === 'pendiente').length,
            clicsTotales: st.clicsTotales,
            clicsHoy: st.clicsPorDia[hoy] || 0,
            suscriptores: d.usuarios.filter(u => patreon.nivelUsuario(u) > 0).length
        },
        dias,
        horas,
        topEnlaces: [...d.enlaces].sort((a, b) => b.clics - a.clics).slice(0, 5)
            .map(l => ({ id: l.id, titulo: l.titulo, clics: l.clics })),
        almacen: dbm.info(),
        avisos: avisos()
    });
});

// ------------------------------------------------------------
//  CONFIGURACION (los secretos nunca se devuelven)
// ------------------------------------------------------------
router.get('/api/admin/config', (req, res) => {
    const c = db().config;
    const pEnv = config.patreonEnv;
    res.json({
        sitio: c.sitio,
        registro: { modo: c.registro.modo, tienePin: Boolean(c.registro.pinHash) },
        comentarios: c.comentarios,
        solicitudes: c.solicitudes,
        musica: c.musica,
        anuncios: c.anuncios,
        patreon: {
            url: c.patreon.url,
            clientId: c.patreon.clientId,
            tieneClientSecret: Boolean(c.patreon.clientSecret || pEnv.clientSecret),
            tieneCreatorToken: Boolean(c.patreon.creatorToken || pEnv.creatorToken),
            desdeEntorno: { url: Boolean(pEnv.url), clientId: Boolean(pEnv.clientId) },
            oauthActivo: patreon.oauthActivo(),
            urlCallback: patreon.urlCallback(req),
            tiers: c.patreon.tiers,
            tiersActualizados: c.patreon.tiersActualizados,
            mensajes: c.patreon.mensajes
        },
        admin: { usuario: c.admin.usuario, origen: c.admin.origen, dosPasos: dosPasos.estadoPublico() },
        almacen: dbm.info()
    });
});

const SECCIONES = {
    sitio(b, c) {
        Object.assign(c.sitio, {
            nombre: v.linea(b.nombre, 60) || c.sitio.nombre,
            eslogan: v.linea(b.eslogan, 120),
            icono: v.icono(b.icono, c.sitio.icono),
            colorPrimario: v.color(b.colorPrimario, c.sitio.colorPrimario),
            colorSecundario: v.color(b.colorSecundario, c.sitio.colorSecundario),
            bienvenida: v.texto(b.bienvenida, 1000),
            piePagina: v.texto(b.piePagina, 300),
            crtPorDefecto: v.booleano(b.crtPorDefecto),
            accesoPublico: v.booleano(b.accesoPublico)
        });
    },
    async registro(b, c) {
        const modo = ['abierto', 'pin', 'cerrado'].includes(b.modo) ? b.modo : c.registro.modo;
        const pin = String(b.pin || '').trim();
        if (pin) {
            if (pin.length < 4 || pin.length > 64) throw new Error('El PIN debe tener entre 4 y 64 caracteres.');
            c.registro.pinHash = await cifrado.hashClave(pin);
        }
        if (modo === 'pin' && !c.registro.pinHash) throw new Error('Escribe un PIN para usar el registro con PIN.');
        c.registro.modo = modo;
        c.registro.pinConfigurado = true;
    },
    comentarios(b, c) {
        Object.assign(c.comentarios, {
            activos: v.booleano(b.activos),
            maxCaracteres: v.entero(b.maxCaracteres, 20, modelo.LIMITE_COMENTARIO_MAX, 500),
            esperaSegundos: v.entero(b.esperaSegundos, 0, 3600, 30),
            maxPorDia: v.entero(b.maxPorDia, 1, 1000, 20)
        });
    },
    solicitudes(b, c) {
        Object.assign(c.solicitudes, { activas: v.booleano(b.activas), maxPendientes: v.entero(b.maxPendientes, 1, 50, 5) });
    },
    musica(b, c) {
        const url = String(b.url || '').trim();
        if (url && !v.urlRecurso(url)) throw new Error('La URL de la musica debe ser https://... o una ruta como /musica/fondo.mp3');
        Object.assign(c.musica, { url: v.urlRecurso(url), activa: v.booleano(b.activa), volumen: v.decimal(b.volumen, 0, 1, 0.4) });
    },
    anuncios(b, c) {
        for (const campo of ['bannerLink', 'directLink']) {
            if (String(b[campo] || '').trim() && !v.urlHttp(b[campo])) throw new Error('Los enlaces de anuncios deben empezar por http:// o https://');
        }
        Object.assign(c.anuncios, {
            activos: v.booleano(b.activos),
            bannerScript: String(b.bannerScript || '').slice(0, 8000).trim(),
            bannerImagen: v.urlRecurso(b.bannerImagen),
            bannerLink: v.urlHttp(b.bannerLink),
            directLink: v.urlHttp(b.directLink)
        });
    },
    patreon(b, c) {
        if (String(b.url || '').trim() && !v.urlHttp(b.url)) throw new Error('La URL de Patreon debe empezar por https://');
        c.patreon.url = v.urlHttp(b.url);
        c.patreon.clientId = v.linea(b.clientId, 200);
        if (b.borrarClientSecret) c.patreon.clientSecret = '';
        else if (String(b.clientSecret || '').trim()) c.patreon.clientSecret = String(b.clientSecret).trim().slice(0, 300);
        if (b.borrarCreatorToken) c.patreon.creatorToken = '';
        else if (String(b.creatorToken || '').trim()) c.patreon.creatorToken = String(b.creatorToken).trim().slice(0, 500);
    }
};

router.put('/api/admin/config/:seccion', async (req, res) => {
    const fn = SECCIONES[req.params.seccion];
    if (!fn) return error(res, 404, 'Seccion de configuracion desconocida.');
    try {
        await fn(req.body || {}, db().config);
    } catch (e) {
        return error(res, 400, e.message);
    }
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  CATEGORIAS
// ------------------------------------------------------------
router.get('/api/admin/contenido', (req, res) => {
    res.json({ categorias: db().categorias, enlaces: db().enlaces, niveles: patreon.nombresNiveles() });
});

router.post('/api/admin/categorias', (req, res) => {
    const b = req.body || {};
    if (!v.linea(b.nombre, 40)) return error(res, 400, 'El nombre de la categoria es obligatorio.');
    const cat = modelo.normalizarCategoria({ nombre: b.nombre, icono: b.icono, color: b.color, sensible: b.sensible });
    db().categorias.push(cat);
    cambiar();
    res.json({ ok: true, categoria: cat });
});

router.put('/api/admin/categorias/:id', (req, res) => {
    const i = db().categorias.findIndex(c => c.id === req.params.id);
    if (i === -1) return error(res, 404, 'Categoria no encontrada.');
    const b = req.body || {};
    if (!v.linea(b.nombre, 40)) return error(res, 400, 'El nombre de la categoria es obligatorio.');
    db().categorias[i] = modelo.normalizarCategoria({ ...b, id: req.params.id });
    cambiar();
    res.json({ ok: true, categoria: db().categorias[i] });
});

router.delete('/api/admin/categorias/:id', (req, res) => {
    const d = db();
    const id = req.params.id;
    if (!d.categorias.some(c => c.id === id)) return error(res, 404, 'Categoria no encontrada.');
    d.categorias = d.categorias.filter(c => c.id !== id);
    let borrados = 0;
    if ((req.body || {}).borrarEnlaces || req.query.borrarEnlaces === 'true') {
        // Solo se borran los enlaces que no tienen ninguna otra categoria
        const antes = d.enlaces.length;
        d.enlaces = d.enlaces.filter(l => !(l.categorias.length === 1 && l.categorias[0] === id));
        borrados = antes - d.enlaces.length;
    }
    d.enlaces.forEach(l => { l.categorias = l.categorias.filter(c => c !== id); });
    cambiar();
    res.json({ ok: true, enlacesBorrados: borrados });
});

// Reordenar: recibe la lista de ids en el orden deseado
function reordenar(lista, ids) {
    if (!Array.isArray(ids)) return lista;
    const pos = new Map(ids.map((id, i) => [id, i]));
    return [...lista].sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
}

router.post('/api/admin/categorias/orden', (req, res) => {
    db().categorias = reordenar(db().categorias, (req.body || {}).ids);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  ENLACES (se identifican por id, nunca por posicion)
// ------------------------------------------------------------
function construirEnlace(b, existente = {}) {
    const idsCat = new Set(db().categorias.map(c => c.id));
    const enlace = modelo.normalizarEnlace({
        ...existente,
        titulo: b.titulo,
        url: b.url,
        imagen: b.imagen,
        descripcion: b.descripcion,
        categorias: b.categorias,
        tier: b.tier,
        destacado: b.destacado,
        color: b.color,
        encuadre: b.encuadre,
        visible: b.visible !== undefined ? v.booleano(b.visible) : existente.visible !== false,
        actualizadoEn: new Date().toISOString()
    }, idsCat);
    if (!enlace.titulo) return { error: 'El titulo es obligatorio.' };
    if (!enlace.url) return { error: 'La URL no es valida. Debe empezar por http:// o https://' };
    if (String(b.imagen || '').trim() && !enlace.imagen) return { error: 'La imagen debe ser una URL https:// o una imagen subida.' };
    return { enlace };
}

router.post('/api/admin/enlaces', (req, res) => {
    const r = construirEnlace(req.body || {});
    if (r.error) return error(res, 400, r.error);
    r.enlace.creadoEn = new Date().toISOString();
    r.enlace.clics = 0;
    r.enlace.autor = 'admin';
    if ((req.body || {}).alInicio) db().enlaces.unshift(r.enlace); else db().enlaces.push(r.enlace);
    cambiar();
    res.json({ ok: true, enlace: r.enlace });
});

router.put('/api/admin/enlaces/:id', (req, res) => {
    const i = db().enlaces.findIndex(l => l.id === req.params.id);
    if (i === -1) return error(res, 404, 'El enlace ya no existe (quiza se borro desde otra pestana).');
    const r = construirEnlace(req.body || {}, db().enlaces[i]);
    if (r.error) return error(res, 400, r.error);
    db().enlaces[i] = r.enlace;
    cambiar();
    res.json({ ok: true, enlace: r.enlace });
});

router.delete('/api/admin/enlaces/:id', (req, res) => {
    const antes = db().enlaces.length;
    db().enlaces = db().enlaces.filter(l => l.id !== req.params.id);
    if (db().enlaces.length === antes) return error(res, 404, 'El enlace ya no existe.');
    cambiar();
    res.json({ ok: true });
});

router.post('/api/admin/enlaces/orden', (req, res) => {
    db().enlaces = reordenar(db().enlaces, (req.body || {}).ids);
    cambiar();
    res.json({ ok: true });
});

// Acciones en lote: borrar, ocultar, mostrar, cambiar nivel o anadir categoria
router.post('/api/admin/enlaces/lote', (req, res) => {
    const b = req.body || {};
    const ids = new Set(Array.isArray(b.ids) ? b.ids : []);
    if (!ids.size) return error(res, 400, 'No seleccionaste ningun enlace.');
    const d = db();
    let afectados = 0;
    if (b.accion === 'borrar') {
        const antes = d.enlaces.length;
        d.enlaces = d.enlaces.filter(l => !ids.has(l.id));
        afectados = antes - d.enlaces.length;
    } else {
        for (const l of d.enlaces) {
            if (!ids.has(l.id)) continue;
            afectados++;
            if (b.accion === 'ocultar') l.visible = false;
            else if (b.accion === 'mostrar') l.visible = true;
            else if (b.accion === 'tier') l.tier = v.entero(b.valor, 0, 20, 0);
            else if (b.accion === 'categoria' && d.categorias.some(c => c.id === b.valor) && !l.categorias.includes(b.valor)) l.categorias.push(b.valor);
            else if (b.accion === 'quitarCategoria') l.categorias = l.categorias.filter(c => c !== b.valor);
            l.actualizadoEn = new Date().toISOString();
        }
    }
    cambiar();
    res.json({ ok: true, afectados });
});

// ------------------------------------------------------------
//  COMENTARIOS
// ------------------------------------------------------------
router.get('/api/admin/comentarios', (req, res) => {
    res.json(db().comentarios.slice().reverse());
});

router.put('/api/admin/comentarios/:id', (req, res) => {
    const c = db().comentarios.find(x => x.id === req.params.id);
    if (!c) return error(res, 404, 'Comentario no encontrado.');
    const texto = v.texto((req.body || {}).texto, modelo.LIMITE_COMENTARIO_MAX);
    if (!texto) return error(res, 400, 'El comentario no puede quedar vacio.');
    c.texto = texto;
    c.editadoEn = new Date().toISOString();
    cambiar();
    res.json({ ok: true });
});

router.delete('/api/admin/comentarios/:id', (req, res) => {
    db().comentarios = db().comentarios.filter(x => x.id !== req.params.id);
    cambiar();
    res.json({ ok: true });
});

router.post('/api/admin/comentarios/lote', (req, res) => {
    const ids = new Set(Array.isArray((req.body || {}).ids) ? req.body.ids : []);
    const antes = db().comentarios.length;
    db().comentarios = db().comentarios.filter(x => !ids.has(x.id));
    cambiar();
    res.json({ ok: true, afectados: antes - db().comentarios.length });
});

// ------------------------------------------------------------
//  SOLICITUDES DE ENLACES
// ------------------------------------------------------------
router.get('/api/admin/solicitudes', (req, res) => {
    res.json(db().solicitudes.slice().reverse());
});

router.post('/api/admin/solicitudes/:id/aprobar', (req, res) => {
    const sol = db().solicitudes.find(x => x.id === req.params.id);
    if (!sol) return error(res, 404, 'Solicitud no encontrada.');
    if (sol.estado !== 'pendiente') return error(res, 409, 'Esta solicitud ya fue revisada.');
    const b = req.body || {};
    const r = construirEnlace({
        titulo: b.titulo ?? sol.titulo,
        url: b.url ?? sol.url,
        descripcion: b.descripcion ?? sol.descripcion,
        imagen: b.imagen || '',
        categorias: Array.isArray(b.categorias) ? b.categorias : (sol.categoria ? [sol.categoria] : []),
        tier: b.tier || 0
    });
    if (r.error) return error(res, 400, r.error);
    r.enlace.autor = sol.autor;
    r.enlace.creadoEn = new Date().toISOString();
    db().enlaces.push(r.enlace);
    sol.estado = 'aprobada';
    sol.enlaceId = r.enlace.id;
    cambiar();
    res.json({ ok: true, enlace: r.enlace });
});

router.post('/api/admin/solicitudes/:id/rechazar', (req, res) => {
    const sol = db().solicitudes.find(x => x.id === req.params.id);
    if (!sol) return error(res, 404, 'Solicitud no encontrada.');
    sol.estado = 'rechazada';
    sol.motivoRechazo = v.texto((req.body || {}).motivo, 300);
    cambiar();
    res.json({ ok: true });
});

router.delete('/api/admin/solicitudes/:id', (req, res) => {
    db().solicitudes = db().solicitudes.filter(x => x.id !== req.params.id);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  USUARIOS (el admin puede cambiar claves, pero nunca verlas)
// ------------------------------------------------------------
function vistaUsuario(u) {
    const nivel = patreon.nivelUsuario(u);
    return {
        id: u.id,
        nombre: u.nombre,
        fotoPerfil: u.fotoPerfil,
        creadoEn: u.creadoEn,
        enLinea: s.estaEnLinea(u),
        vistoEn: s.vistoPorUltimaVez(u),
        sesiones: u.sesiones.length,
        baneado: u.baneado,
        motivoBaneo: u.motivoBaneo,
        expulsion: u.expulsion,
        dispositivoBaneado: Boolean(u.dispositivoId && s.baneoDispositivo(u.dispositivoId)),
        tieneDispositivo: Boolean(u.dispositivoId),
        sinAnunciosForzado: u.sinAnunciosForzado,
        sinAnuncios: patreon.sinAnuncios(u),
        nivel,
        nivelManual: u.nivelManual,
        patreon: u.patreon ? { vinculado: true, activo: u.patreon.activo, nivel: u.patreon.nivel, tierNombre: u.patreon.tierNombre, verificadoEn: u.patreon.verificadoEn } : { vinculado: false },
        comentarios: db().comentarios.filter(c => c.usuarioId === u.id).length
    };
}

function buscarUsuario(req, res) {
    const u = db().usuarios.find(x => x.id === req.params.id);
    if (!u) error(res, 404, 'Usuario no encontrado.');
    return u;
}

router.get('/api/admin/usuarios', (req, res) => {
    res.json({ usuarios: db().usuarios.map(vistaUsuario), niveles: patreon.nombresNiveles() });
});

router.put('/api/admin/usuarios/:id', (req, res) => {
    const u = buscarUsuario(req, res);
    if (!u) return;
    const b = req.body || {};
    if (b.nombre !== undefined && b.nombre !== u.nombre) {
        const nombre = v.nombreUsuario(b.nombre);
        if (!nombre) return error(res, 400, 'Nombre invalido: 3 a 24 caracteres (letras, numeros, . _ -).');
        if (db().usuarios.some(x => x.id !== u.id && x.nombre.toLowerCase() === nombre.toLowerCase())) return error(res, 409, 'Ese nombre ya esta en uso.');
        u.nombre = nombre;
        db().comentarios.forEach(c => { if (c.usuarioId === u.id) c.autor = nombre; });
    }
    if (b.nivelManual !== undefined) u.nivelManual = v.entero(b.nivelManual, 0, 20, 0);
    if (b.sinAnunciosForzado !== undefined) u.sinAnunciosForzado = v.booleano(b.sinAnunciosForzado);
    cambiar();
    res.json({ ok: true, usuario: vistaUsuario(u) });
});

router.post('/api/admin/usuarios/:id/clave', async (req, res) => {
    const u = buscarUsuario(req, res);
    if (!u) return;
    const nueva = String((req.body || {}).nueva || '');
    if (nueva.length < 6 || nueva.length > 128) return error(res, 400, 'La clave debe tener entre 6 y 128 caracteres.');
    u.claveHash = await cifrado.hashClave(nueva);
    u.sesiones = [];
    s.marcarDesconectado(u);
    cambiar();
    // La clave nueva NO se devuelve ni se guarda en texto plano
    res.json({ ok: true, mensaje: `Clave de @${u.nombre} cambiada. Sus sesiones abiertas se cerraron.` });
});

router.post('/api/admin/usuarios/:id/expulsar', (req, res) => {
    const u = buscarUsuario(req, res);
    if (!u) return;
    u.sesiones = [];
    u.expulsion = { motivo: v.texto((req.body || {}).motivo, 300) || 'Has sido expulsado por la administracion.', fecha: new Date().toISOString() };
    s.marcarDesconectado(u);
    cambiar();
    res.json({ ok: true });
});

router.post('/api/admin/usuarios/:id/banear', (req, res) => {
    const u = buscarUsuario(req, res);
    if (!u) return;
    const b = req.body || {};
    const banear = b.banear !== false;
    const motivo = v.texto(b.motivo, 300) || 'Incumplimiento de las normas de la plataforma.';
    const d = db();
    u.baneado = banear;
    u.motivoBaneo = banear ? motivo : '';
    if (banear) {
        u.sesiones = [];
        s.marcarDesconectado(u);
        if (u.dispositivoId && b.dispositivo !== false) {
            d.baneados = d.baneados.filter(x => x.dispositivoId !== u.dispositivoId);
            d.baneados.push(modelo.normalizarBaneado({ dispositivoId: u.dispositivoId, nombre: u.nombre, motivo }));
        }
    } else if (u.dispositivoId) {
        d.baneados = d.baneados.filter(x => x.dispositivoId !== u.dispositivoId);
    }
    cambiar();
    res.json({ ok: true, usuario: vistaUsuario(u) });
});

router.delete('/api/admin/usuarios/:id', (req, res) => {
    const u = buscarUsuario(req, res);
    if (!u) return;
    const d = db();
    d.usuarios = d.usuarios.filter(x => x.id !== u.id);
    if ((req.body || {}).borrarComentarios !== false && req.query.conservarComentarios !== 'true') {
        d.comentarios = d.comentarios.filter(c => c.usuarioId !== u.id);
    }
    if (u.dispositivoId) d.baneados = d.baneados.filter(x => x.dispositivoId !== u.dispositivoId);
    s.marcarDesconectado(u);
    cambiar();
    res.json({ ok: true });
});

router.get('/api/admin/baneados', (req, res) => res.json(db().baneados));

router.delete('/api/admin/baneados/:dispositivo', (req, res) => {
    db().baneados = db().baneados.filter(x => x.dispositivoId !== req.params.dispositivo);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  PATREON
// ------------------------------------------------------------
router.post('/api/admin/patreon/tiers', async (req, res) => {
    try {
        const tiers = await patreon.actualizarTiers();
        res.json({ ok: true, tiers, mensaje: `${tiers.length} niveles cargados desde Patreon.` });
    } catch (e) {
        error(res, 400, e.message);
    }
});

router.put('/api/admin/patreon/mensajes/:tierId', (req, res) => {
    const p = db().config.patreon;
    if (!p.tiers.some(t => t.id === req.params.tierId)) return error(res, 404, 'Nivel no encontrado.');
    p.mensajes[req.params.tierId] = v.texto((req.body || {}).mensaje, 500);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  SERVIDORES / VMs (la clave o llave privada es de solo escritura)
// ------------------------------------------------------------
const vistaServidor = x => ({ ...x, secreto: undefined, tieneSecreto: Boolean(x.secreto) });

router.get('/api/admin/servidores', (req, res) => res.json(db().servidores.map(vistaServidor)));

router.post('/api/admin/servidores', (req, res) => {
    const b = req.body || {};
    if (!v.linea(b.nombre, 60)) return error(res, 400, 'El nombre es obligatorio.');
    const srv = modelo.normalizarServidor({ ...b, id: undefined });
    db().servidores.push(srv);
    cambiar();
    res.json({ ok: true, servidor: vistaServidor(srv) });
});

router.put('/api/admin/servidores/:id', (req, res) => {
    const i = db().servidores.findIndex(x => x.id === req.params.id);
    if (i === -1) return error(res, 404, 'Servidor no encontrado.');
    const b = req.body || {};
    if (!v.linea(b.nombre, 60)) return error(res, 400, 'El nombre es obligatorio.');
    const anterior = db().servidores[i];
    const secreto = b.borrarSecreto ? '' : (String(b.secreto || '') ? b.secreto : anterior.secreto);
    db().servidores[i] = modelo.normalizarServidor({ ...b, id: anterior.id, secreto });
    cambiar();
    res.json({ ok: true, servidor: vistaServidor(db().servidores[i]) });
});

router.delete('/api/admin/servidores/:id', (req, res) => {
    db().servidores = db().servidores.filter(x => x.id !== req.params.id);
    cambiar();
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  SUBIDA DE IMAGENES Y AUDIO (se guardan en el almacen: GitHub, Drive o disco)
// ------------------------------------------------------------
const FIRMAS = [
    { ext: 'png', ok: b => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
    { ext: 'jpg', ok: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    { ext: 'gif', ok: b => b.slice(0, 4).toString('ascii') === 'GIF8' },
    { ext: 'webp', ok: b => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP' },
    { ext: 'mp3', ok: b => b.slice(0, 3).toString('ascii') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) }
];

router.post('/api/admin/media', express.json({ limit: '12mb' }), async (req, res) => {
    const datos = String((req.body || {}).datos || '').replace(/^data:[^,]*,/, '');
    let buffer;
    try { buffer = Buffer.from(datos, 'base64'); } catch (e) { buffer = Buffer.alloc(0); }
    if (!buffer.length) return error(res, 400, 'No se recibio ningun archivo.');
    const firma = FIRMAS.find(f => f.ok(buffer));
    if (!firma) return error(res, 400, 'Formato no soportado. Usa PNG, JPG, GIF, WEBP o MP3.');
    const maximo = firma.ext === 'mp3' ? 8 * 1024 * 1024 : 3 * 1024 * 1024;
    if (buffer.length > maximo) return error(res, 400, `El archivo supera ${maximo / 1024 / 1024} MB.`);
    const nombre = `${firma.ext === 'mp3' ? 'audio' : 'img'}-${Date.now().toString(36)}-${cifrado.idCorto().toLowerCase().replace(/[^a-z0-9]/g, '')}.${firma.ext}`;
    try {
        await dbm.guardarMedia(nombre, buffer);
    } catch (e) {
        return error(res, 502, 'No se pudo guardar el archivo: ' + e.message);
    }
    res.json({ ok: true, url: '/media/' + nombre });
});

router.delete('/api/admin/media/:nombre', async (req, res) => {
    if (!/^[a-z0-9_-]{1,80}\.(png|jpe?g|gif|webp|mp3)$/.test(req.params.nombre)) return error(res, 400, 'Nombre invalido.');
    try { await dbm.eliminarMedia(req.params.nombre); } catch (e) { return error(res, 502, e.message); }
    olvidarMedia(req.params.nombre);
    res.json({ ok: true });
});

// ------------------------------------------------------------
//  RESPALDOS (siempre cifrados) Y ALMACENAMIENTO
// ------------------------------------------------------------
router.get('/api/admin/respaldo', (req, res) => {
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="cyber-nexus-respaldo-${fecha}.enc"`);
    res.send(dbm.exportarCifrado());
});

router.post('/api/admin/respaldo', express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buffer.length) return error(res, 400, 'Archivo vacio.');
    let nueva;
    try {
        if (cifrado.esSobreCifrado(buffer)) {
            nueva = dbm.importarCifrado(buffer);
        } else {
            // Respaldo JSON de la version anterior (texto plano): se convierte y se cifra
            nueva = migrar.convertirLegado(JSON.parse(buffer.toString('utf8')));
        }
    } catch (e) {
        return error(res, 400, 'No se pudo leer el respaldo: ' + e.message);
    }
    try {
        await dbm.guardarCopia('antes-de-restaurar');
    } catch (e) {
        return error(res, 502, 'No se pudo crear la copia de seguridad previa: ' + e.message);
    }
    dbm.reemplazar(nueva);
    await dbm.guardarAhora();
    res.json({ ok: true, mensaje: 'Respaldo restaurado. Se guardo una copia cifrada del estado anterior.' });
});

// Exportar / importar solo el contenido publico (categorias + enlaces) en JSON
router.get('/api/admin/exportar/contenido', (req, res) => {
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="cyber-nexus-contenido-${fecha}.json"`);
    res.json({ formato: 'cyber-nexus-contenido', version: 3, categorias: db().categorias, enlaces: db().enlaces.map(l => ({ ...l, clics: 0 })) });
});

router.post('/api/admin/importar/contenido', express.json({ limit: '10mb' }), (req, res) => {
    const b = req.body || {};
    const datos = b.datos || {};
    let categorias;
    let enlaces;
    if (datos.formato === 'cyber-nexus-contenido') {
        categorias = (datos.categorias || []).map(modelo.normalizarCategoria);
        const ids = new Set(categorias.map(c => c.id));
        enlaces = (datos.enlaces || []).map(l => modelo.normalizarEnlace(l, ids)).filter(l => l.titulo && l.url);
    } else {
        const convertido = migrar.convertirLegado({ contenido: Array.isArray(datos) ? { enlaces: datos } : datos });
        categorias = convertido.categorias;
        enlaces = convertido.enlaces;
    }
    const d = db();
    if (b.modo === 'reemplazar') {
        d.categorias = categorias;
        d.enlaces = enlaces;
    } else {
        // Anadir: las categorias con el mismo nombre se fusionan
        const porNombre = new Map(d.categorias.map(c => [c.nombre.toLowerCase(), c.id]));
        const remapeo = new Map();
        for (const c of categorias) {
            const existente = porNombre.get(c.nombre.toLowerCase());
            if (existente) remapeo.set(c.id, existente);
            else { const nueva = { ...c, id: cifrado.idCorto() }; d.categorias.push(nueva); remapeo.set(c.id, nueva.id); porNombre.set(c.nombre.toLowerCase(), nueva.id); }
        }
        const urls = new Set(d.enlaces.map(l => l.url));
        for (const l of enlaces) {
            if (urls.has(l.url)) continue;
            d.enlaces.push({ ...l, id: cifrado.idCorto(), categorias: l.categorias.map(id => remapeo.get(id)).filter(Boolean) });
        }
    }
    cambiar();
    res.json({ ok: true, mensaje: `Importadas ${categorias.length} categorias y ${enlaces.length} enlaces.` });
});

router.post('/api/admin/almacen/guardar', async (req, res) => {
    dbm.cambiar();
    await dbm.guardarAhora();
    const info = dbm.info();
    if (info.ultimoError) return error(res, 502, 'Error al guardar: ' + info.ultimoError);
    res.json({ ok: true, almacen: info });
});

router.post('/api/admin/almacen/probar', async (req, res) => {
    try {
        res.json({ ok: true, resultado: await dbm.probarAlmacen() });
    } catch (e) {
        error(res, 502, e.message);
    }
});

module.exports = { router };
