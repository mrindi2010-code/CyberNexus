// ============================================================
//  MODELO DE DATOS: valores por defecto y normalizadores
//  Toda la base de datos vive en un unico objeto que se guarda cifrado
// ============================================================
const v = require('./validar');
const { idCorto } = require('./cifrado');

const VERSION_DB = 3;
const LIMITE_COMENTARIO_MAX = 2000;

function configPorDefecto() {
    return {
        sitio: {
            nombre: 'Cyber Nexus',
            eslogan: 'Portal de recursos',
            icono: 'fa-solid fa-satellite-dish',
            colorPrimario: '#00e5ff',
            colorSecundario: '#ff2bd6',
            bienvenida: '',
            piePagina: '',
            crtPorDefecto: false,
            accesoPublico: false
        },
        registro: { modo: 'abierto', pinHash: '' },
        comentarios: { activos: true, maxCaracteres: 500, esperaSegundos: 30, maxPorDia: 20 },
        solicitudes: { activas: true, maxPendientes: 5 },
        musica: { url: '/musica/fondo.mp3', activa: false, volumen: 0.4 },
        anuncios: { activos: true, bannerScript: '', bannerImagen: '', bannerLink: '', directLink: '' },
        patreon: {
            url: '', clientId: '', clientSecret: '', creatorToken: '',
            campanaId: '', tiers: [], tiersActualizados: null, mensajes: {}
        },
        admin: { usuario: '', claveHash: '', origen: 'env', dosPasos: null }
    };
}

function nuevaDB() {
    return {
        version: VERSION_DB,
        creadaEn: new Date().toISOString(),
        config: configPorDefecto(),
        categorias: [],
        enlaces: [],
        usuarios: [],
        comentarios: [],
        solicitudes: [],
        baneados: [],
        servidores: [],
        stats: { clicsPorDia: {}, clicsPorHora: {}, clicsTotales: 0, desde: new Date().toISOString() }
    };
}

// ---------- Normalizadores de cada entidad ----------
function normalizarCategoria(c = {}) {
    return {
        id: v.idValido(c.id) ? c.id : idCorto(),
        nombre: v.linea(c.nombre, 40) || 'Sin nombre',
        icono: v.icono(c.icono),
        color: v.color(c.color),
        sensible: Boolean(c.sensible)
    };
}

function normalizarEncuadre(e = {}) {
    return {
        x: v.decimal(e.x, 0, 100, 50),
        y: v.decimal(e.y, 0, 100, 50),
        ajuste: ['cover', 'contain', 'fill'].includes(e.ajuste) ? e.ajuste : 'cover'
    };
}

function normalizarEnlace(l = {}, idsCategorias = null) {
    let categorias = Array.isArray(l.categorias) ? l.categorias.filter(v.idValido) : [];
    if (idsCategorias) categorias = categorias.filter(id => idsCategorias.has(id));
    return {
        id: v.idValido(l.id) ? l.id : idCorto(),
        titulo: v.linea(l.titulo, 120),
        url: v.urlHttp(l.url),
        imagen: v.urlRecurso(l.imagen),
        descripcion: v.texto(l.descripcion, 600),
        categorias: [...new Set(categorias)],
        tier: v.entero(l.tier, 0, 20, 0),
        destacado: Boolean(l.destacado),
        color: l.color ? v.color(l.color, '') : '',
        encuadre: normalizarEncuadre(l.encuadre),
        visible: l.visible !== false,
        clics: v.entero(l.clics, 0, Number.MAX_SAFE_INTEGER, 0),
        autor: v.linea(l.autor, 40) || 'admin',
        creadoEn: l.creadoEn || new Date().toISOString(),
        actualizadoEn: l.actualizadoEn || l.creadoEn || new Date().toISOString()
    };
}

function normalizarUsuario(u = {}) {
    const p = u.patreon && typeof u.patreon === 'object' ? u.patreon : null;
    return {
        id: v.idValido(u.id) ? u.id : idCorto(),
        nombre: String(u.nombre || '').trim().slice(0, 24),
        claveHash: typeof u.claveHash === 'string' ? u.claveHash : '',
        sesiones: Array.isArray(u.sesiones) ? u.sesiones.filter(s => s && typeof s.h === 'string').slice(-5) : [],
        dispositivoId: v.linea(u.dispositivoId, 80),
        baneado: Boolean(u.baneado),
        motivoBaneo: v.texto(u.motivoBaneo, 300),
        expulsion: u.expulsion && u.expulsion.fecha ? { motivo: v.texto(u.expulsion.motivo, 300), fecha: u.expulsion.fecha } : null,
        sinAnunciosForzado: Boolean(u.sinAnunciosForzado),
        nivelManual: v.entero(u.nivelManual, 0, 20, 0),
        patreon: p ? {
            id: String(p.id || ''),
            access: String(p.access || ''),
            refresh: String(p.refresh || ''),
            nivel: v.entero(p.nivel, 0, 20, 0),
            activo: Boolean(p.activo),
            tierNombre: v.linea(p.tierNombre, 80),
            verificadoEn: p.verificadoEn || null
        } : null,
        fotoPerfil: v.urlRecurso(u.fotoPerfil),
        creadoEn: u.creadoEn || new Date().toISOString(),
        ultimaConexion: u.ultimaConexion || null
    };
}

function normalizarComentario(c = {}) {
    return {
        id: v.idValido(c.id) ? c.id : idCorto(),
        usuarioId: String(c.usuarioId || ''),
        autor: v.linea(c.autor, 24),
        texto: v.texto(c.texto, LIMITE_COMENTARIO_MAX),
        fecha: c.fecha || new Date().toISOString(),
        editadoEn: c.editadoEn || null
    };
}

function normalizarSolicitud(s = {}) {
    return {
        id: v.idValido(s.id) ? s.id : idCorto(),
        usuarioId: String(s.usuarioId || ''),
        autor: v.linea(s.autor, 24),
        titulo: v.linea(s.titulo, 120),
        url: v.urlHttp(s.url),
        descripcion: v.texto(s.descripcion, 600),
        categoria: v.idValido(s.categoria) ? s.categoria : '',
        fecha: s.fecha || new Date().toISOString(),
        estado: ['pendiente', 'aprobada', 'rechazada'].includes(s.estado) ? s.estado : 'pendiente',
        motivoRechazo: v.texto(s.motivoRechazo, 300),
        enlaceId: s.enlaceId || ''
    };
}

function normalizarBaneado(b = {}) {
    return {
        dispositivoId: v.linea(b.dispositivoId, 80),
        nombre: v.linea(b.nombre, 24),
        motivo: v.texto(b.motivo, 300) || 'Dispositivo bloqueado por la administracion.',
        fecha: b.fecha || new Date().toISOString()
    };
}

const TIPOS_SERVIDOR = ['local', 'aws', 'gcp', 'azure', 'digitalocean', 'linode', 'vultr', 'otro'];

function normalizarServidor(s = {}) {
    return {
        id: v.idValido(s.id) ? s.id : idCorto(),
        nombre: v.linea(s.nombre, 60),
        tipo: TIPOS_SERVIDOR.includes(s.tipo) ? s.tipo : 'otro',
        host: v.linea(s.host, 200),
        puerto: v.entero(s.puerto, 1, 65535, 22),
        usuario: v.linea(s.usuario, 60),
        secreto: typeof s.secreto === 'string' ? s.secreto.slice(0, 10000) : '',
        panel: v.urlHttp(s.panel),
        region: v.linea(s.region, 60),
        notas: v.texto(s.notas, 1000),
        activo: s.activo !== false
    };
}

function normalizarTier(t = {}) {
    return {
        id: String(t.id || ''),
        nivel: v.entero(t.nivel, 1, 20, 1),
        nombre: v.linea(t.nombre, 80) || 'Tier',
        precio: v.decimal(t.precio, 0, 100000, 0),
        descripcion: v.texto(String(t.descripcion || '').replace(/<[^>]*>/g, ' '), 600),
        imagen: v.urlHttp(t.imagen),
        url: v.urlHttp(t.url)
    };
}

// Completa campos faltantes de una base de datos cargada (compatibilidad futura)
function normalizarDB(db) {
    const base = nuevaDB();
    const salida = { ...base, ...db };
    const def = configPorDefecto();
    const cfg = db.config || {};
    salida.config = {};
    for (const seccion of Object.keys(def)) {
        salida.config[seccion] = { ...def[seccion], ...(cfg[seccion] || {}) };
    }
    salida.config.patreon.tiers = (salida.config.patreon.tiers || []).map(normalizarTier);
    salida.config.comentarios.maxCaracteres = v.entero(salida.config.comentarios.maxCaracteres, 20, LIMITE_COMENTARIO_MAX, 500);
    salida.categorias = (db.categorias || []).map(normalizarCategoria);
    const ids = new Set(salida.categorias.map(c => c.id));
    salida.enlaces = (db.enlaces || []).map(l => normalizarEnlace(l, ids));
    salida.usuarios = (db.usuarios || []).map(normalizarUsuario).filter(u => u.nombre);
    salida.comentarios = (db.comentarios || []).map(normalizarComentario);
    salida.solicitudes = (db.solicitudes || []).map(normalizarSolicitud);
    salida.baneados = (db.baneados || []).map(normalizarBaneado).filter(b => b.dispositivoId);
    salida.servidores = (db.servidores || []).map(normalizarServidor);
    salida.stats = { ...base.stats, ...(db.stats || {}) };
    salida.version = VERSION_DB;
    return salida;
}

module.exports = {
    VERSION_DB, LIMITE_COMENTARIO_MAX, TIPOS_SERVIDOR,
    configPorDefecto, nuevaDB, normalizarDB,
    normalizarCategoria, normalizarEnlace, normalizarEncuadre, normalizarUsuario, normalizarComentario,
    normalizarSolicitud, normalizarBaneado, normalizarServidor, normalizarTier
};
