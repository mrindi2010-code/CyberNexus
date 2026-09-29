// ============================================================
//  CYBER NEXUS - Servidor principal
//  Portal de recursos con panel de administracion
//  Codigo escrito en espanol ASCII (sin acentos ni enies)
//  Compatible con Render y con ejecucion local (Node 18+)
// ============================================================

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const archiver = require('archiver');
const { exec } = require('child_process');

const app = express();
const PUERTO = process.env.PORT || 3000;
const ES_RENDER = process.env.RENDER === 'true' || !!process.env.RENDER_EXTERNAL_URL || !!process.env.RENDER_SERVICE_ID;
const ES_LOCAL = !ES_RENDER;

// ------------------------------------------------------------
//  CONFIGURACION POR VARIABLES DE ENTORNO
//  Se definen en Render (Environment) o en un archivo .env local
// ------------------------------------------------------------
const CONFIG = {
    adminUsuario: (process.env.ADMIN_USER || 'admin').trim(),
    adminClave: (process.env.ADMIN_PASS || process.env.ADMIN_PIN || 'admin123').trim(),
    pinRegistro: (process.env.PORTAL_PIN || process.env.REGISTRATION_PIN || '123456').trim(),
    monetagDirectLink: (process.env.MONETAG_DIRECT_LINK || '').trim(),
    monetagMeta: (process.env.MONETAG_META || '').trim(),
    monetagPushActivado: String(process.env.MONETAG_PUSH_ENABLED || 'false').toLowerCase() === 'true',
    monetagPushScript: (process.env.MONETAG_PUSH_SCRIPT || '').trim(),
    monetagApiToken: (process.env.MONETAG_API_TOKEN || '').trim(),
    monetagApiUrl: (process.env.MONETAG_API_URL || '').trim(),
    patreonUrl: (process.env.PATREON_URL || '').trim(),
    patreonClientId: (process.env.PATREON_CLIENT_ID || '').trim(),
    patreonClientSecret: (process.env.PATREON_CLIENT_SECRET || '').trim(),
    patreonCreatorToken: (process.env.PATREON_CREATOR_ACCESS_TOKEN || '').trim(),
    urlPublica: (process.env.PUBLIC_URL || '').trim().replace(/\/$/, '')
};

// Patreon OAuth disponible solo si estan las credenciales del cliente
const PATREON_OAUTH_ACTIVO = Boolean(CONFIG.patreonClientId && CONFIG.patreonClientSecret);

// Cache de tiers de Patreon (se actualiza cada 1 minuto o manualmente)
let cachePatreonTiers = { tiers: [], obtenidoEn: 0 };

// Obtiene los tiers de la campaña de Patreon
async function obtenerTiersPatreon(forzar = false) {
    const ahora = Date.now();
    if (!forzar && cachePatreonTiers.tiers.length > 0 && (ahora - cachePatreonTiers.obtenidoEn) < 60000) {
        return cachePatreonTiers.tiers;
    }

    // Intentar obtener token del creador
    let token = CONFIG.patreonCreatorToken;
    // Si no hay token de creador, buscar algun usuario admin con patreon vinculado
    if (!token) {
        const usuarios = leerDB('usuarios');
        const adminConPatreon = usuarios.find(u => u.patreonAccessToken && (u.nivelPatreon || 0) > 0);
        if (adminConPatreon) token = adminConPatreon.patreonAccessToken;
    }

    if (!token) {
        // Sin token: devolver tiers cacheados de la configuracion
        const configuracion = leerDB('configuracion');
        return configuracion.patreonTiersCache || [];
    }

    try {
        // Paso 1: obtener el campaign_id del creador
        const identityUrl = 'https://www.patreon.com/api/oauth2/v2/identity?include=campaigns&fields%5Bcampaign%5D=creation_name';
        const identityRes = await fetch(identityUrl, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
        if (!identityRes.ok) throw new Error('Identity ' + identityRes.status);
        const identityData = await identityRes.json();
        const campaigns = (identityData.included || []).filter(c => c.type === 'campaign');
        if (campaigns.length === 0) throw new Error('No campaigns found');
        const campaignId = campaigns[0].id;

        // Paso 2: obtener los tiers de la campaña
        const tiersUrl = `https://www.patreon.com/api/oauth2/v2/campaigns/${campaignId}/tiers?fields%5Btier%5D=title,amount_cents,description,image_url,url,published,remaining`;
        const tiersRes = await fetch(tiersUrl, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
        if (!tiersRes.ok) throw new Error('Tiers ' + tiersRes.status);
        const tiersData = await tiersRes.json();

        const tiers = (tiersData.data || [])
            .filter(t => t.attributes && t.attributes.published !== false)
            .map((t, idx) => ({
                id: t.id,
                nivel: idx + 1,
                nombre: t.attributes.title || `Tier ${idx + 1}`,
                precio: (t.attributes.amount_cents || 0) / 100,
                descripcion: t.attributes.description || '',
                imagen: t.attributes.image_url || '',
                url: t.attributes.url || '',
                activo: true
            }))
            .sort((a, b) => a.precio - b.precio)
            .map((t, idx) => ({ ...t, nivel: idx + 1 })); // Reordenar niveles por precio

        cachePatreonTiers = { tiers, obtenidoEn: ahora };
        // Guardar cache en configuracion para persistencia
        const configuracion = leerDB('configuracion');
        configuracion.patreonTiersCache = tiers;
        escribirDB('configuracion', configuracion);
        return tiers;
    } catch (e) {
        console.error('[PATREON TIERS] Error:', e.message);
        const configuracion = leerDB('configuracion');
        return configuracion.patreonTiersCache || [];
    }
}

// ------------------------------------------------------------
//  RUTAS DE LA BASE DE DATOS (archivos JSON en carpeta datos/)
// ------------------------------------------------------------
const rutasDB = {
    usuarios: path.join(__dirname, 'datos', 'usuarios.json'),
    contenido: path.join(__dirname, 'datos', 'contenido.json'),
    comentarios: path.join(__dirname, 'datos', 'comentarios.json'),
    baneados: path.join(__dirname, 'datos', 'dispositivos_baneados.json'),
    estadisticas: path.join(__dirname, 'datos', 'estadisticas.json'),
    configuracion: path.join(__dirname, 'datos', 'configuracion.json'),
    solicitudes: path.join(__dirname, 'datos', 'solicitudes.json'),
    cloudvms: path.join(__dirname, 'datos', 'cloudvms.json')
};

// Archivos heredados de versiones anteriores (raiz del proyecto)
const rutasHeredadas = {
    usuarios: path.join(__dirname, 'usuarios.json'),
    contenido: path.join(__dirname, 'categories.json'),
    comentarios: path.join(__dirname, 'transmissions.json'),
    baneados: path.join(__dirname, 'banned_devices.json')
};

// ------------------------------------------------------------
//  NORMALIZADORES
//  Aceptan nombres de campos viejos (nick, key...) y nuevos
// ------------------------------------------------------------
// ---------- Seguridad de claves: hash scrypt con sal ----------
// Las claves NUNCA se guardan en texto plano. Formato: "scrypt:sal:hash"
function hashearClave(clavePlana) {
    const sal = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(String(clavePlana), sal, 64).toString('hex');
    return `scrypt:${sal}:${hash}`;
}

function claveEsHash(clave) {
    return typeof clave === 'string' && clave.startsWith('scrypt:');
}

// Verifica una clave plana contra el almacenado (acepta migrar texto plano viejo)
function verificarClave(clavePlana, claveGuardada) {
    if (claveEsHash(claveGuardada)) {
        const [, sal, hashGuardado] = claveGuardada.split(':');
        const hash = crypto.scryptSync(String(clavePlana), sal, 64);
        const esperado = Buffer.from(hashGuardado, 'hex');
        return esperado.length === hash.length && crypto.timingSafeEqual(hash, esperado);
    }
    // Clave vieja en texto plano (migracion): comparar directo
    return String(clavePlana) === String(claveGuardada);
}

function normalizarUsuario(u) {
    const baneado = Boolean(u.baneado !== undefined ? u.baneado : u.banned);
    return {
        nombre: String(u.nombre !== undefined ? u.nombre : (u.nick || '')).trim(),
        clave: String(u.clave !== undefined ? u.clave : (u.key || '')),
        token: u.token || null,
        dispositivoId: u.dispositivoId || u.deviceId || '',
        baneado: baneado,
        motivoBaneo: u.motivoBaneo || u.banReason || (baneado ? (u.reason || u.motivo || u.razon || '') : '') || '',
        motivoExpulsion: u.motivoExpulsion || u.kickReason || '',
        sinAnuncios: Boolean(u.sinAnuncios !== undefined ? u.sinAnuncios : u.noAds),
        sinAnunciosForzado: Boolean(u.sinAnunciosForzado !== undefined ? u.sinAnunciosForzado : u.forceNoAds),
        nivelPatreon: Number(u.nivelPatreon !== undefined ? u.nivelPatreon : (u.patreonLevel || 0)),
        patreonId: u.patreonId || '',
        patreonAccessToken: u.patreonAccessToken || '',
        patreonRefreshToken: u.patreonRefreshToken || '',
        patreonVerificadoEn: u.patreonVerificadoEn || null,
        fotoPerfil: u.fotoPerfil || u.avatar || '',
        idioma: ['es','en'].includes(u.idioma) ? u.idioma : 'es',
        creadoEn: u.creadoEn || u.createdAt || new Date().toISOString(),
        ultimaExpulsion: u.ultimaExpulsion || u.lastKickAt || null,
        ultimaActividad: u.ultimaActividad || null
    };
}

function normalizarCategoria(c) {
    return {
        nombre: String(c.nombre !== undefined ? c.nombre : (c.name || '')).trim(),
        icono: c.icono || c.icon || 'fa-solid fa-folder',
        color: c.color || '#00e5ff',
        sensible: Boolean(c.sensible)
    };
}

function normalizarEnlace(l) {
    // Encuadre del banner: punto focal (x/y en %) y modo de ajuste
    const encuadre = l.encuadreImagen || {};
    return {
        titulo: String(l.titulo !== undefined ? l.titulo : (l.title || '')).trim(),
        url: l.url || '',
        vistaPrevia: l.vistaPrevia !== undefined ? l.vistaPrevia : (l.preview || ''),
        descripcion: l.descripcion !== undefined ? l.descripcion : (l.desc || ''),
        categorias: Array.isArray(l.categorias) ? l.categorias
            : (l.categoria !== undefined && l.categoria !== '' ? [l.categoria]
            : (l.category ? [l.category] : [])),
        premium: Boolean(l.premium),
        tierRequerido: Number(l.tierRequerido !== undefined ? l.tierRequerido : (l.tier || 0)),
        usarColorCategoria: Boolean(l.usarColorCategoria !== undefined ? l.usarColorCategoria : l.useCatColor),
        colorPersonalizado: l.colorPersonalizado || l.customColor || '#00e5ff',
        encuadreImagen: {
            x: Math.min(100, Math.max(0, Number(encuadre.x !== undefined ? encuadre.x : 50))),
            y: Math.min(100, Math.max(0, Number(encuadre.y !== undefined ? encuadre.y : 50))),
            ajuste: ['cover', 'contain', 'fill'].includes(encuadre.ajuste) ? encuadre.ajuste : 'cover'
        },
        creadoEn: l.creadoEn || l.createdAt || new Date().toISOString(),
        autor: l.autor || l.author || 'admin'
    };
}

function normalizarComentario(c) {
    return {
        id: String(c.id || Date.now()),
        autor: String(c.autor !== undefined ? c.autor : (c.nick || '')).trim(),
        texto: c.texto !== undefined ? c.texto : (c.text || ''),
        fecha: c.fecha || c.date || new Date().toISOString(),
        editadoEn: c.editadoEn || c.editedAt || null
    };
}

function normalizarBaneado(b) {
    if (typeof b === 'string') {
        return { dispositivoId: b, nombre: '', motivo: 'Dispositivo bloqueado por la administracion.', fecha: '' };
    }
    return {
        dispositivoId: b.dispositivoId || b.deviceId || '',
        nombre: b.nombre || b.nick || '',
        motivo: b.motivo || b.reason || b.banReason || 'Dispositivo bloqueado por la administracion.',
        fecha: b.fecha || b.date || ''
    };
}

// ------------------------------------------------------------
//  INICIALIZACION Y MIGRACION DE LA BASE DE DATOS
// ------------------------------------------------------------
function leerArchivoSeguro(ruta, valorPorDefecto) {
    try {
        if (fs.existsSync(ruta)) return JSON.parse(fs.readFileSync(ruta, 'utf8'));
    } catch (e) {
        console.error('[NEXUS] Archivo corrupto, se reinicia:', ruta, e.message);
    }
    return valorPorDefecto;
}

function inicializarDB() {
    const dirDatos = path.join(__dirname, 'datos');
    if (!fs.existsSync(dirDatos)) fs.mkdirSync(dirDatos, { recursive: true });

    // Usuarios (con migracion automatica desde versiones anteriores)
    let usuarios = leerArchivoSeguro(rutasDB.usuarios, null);
    if (usuarios === null) usuarios = leerArchivoSeguro(rutasHeredadas.usuarios, []);
    escribirDB('usuarios', usuarios.map(normalizarUsuario));

    // Contenido (categorias + enlaces)
    let contenido = leerArchivoSeguro(rutasDB.contenido, null);
    if (contenido === null) {
        const viejo = leerArchivoSeguro(rutasHeredadas.contenido, { categories: [], links: [] });
        contenido = {
            categorias: (viejo.categorias || viejo.categories || []).map(normalizarCategoria),
            enlaces: (viejo.enlaces || viejo.links || []).map(normalizarEnlace)
        };
    }
    escribirDB('contenido', {
        categorias: (contenido.categorias || []).map(normalizarCategoria),
        enlaces: (contenido.enlaces || []).map(normalizarEnlace)
    });

    // Comentarios
    let comentarios = leerArchivoSeguro(rutasDB.comentarios, null);
    if (comentarios === null) comentarios = leerArchivoSeguro(rutasHeredadas.comentarios, []);
    escribirDB('comentarios', comentarios.map(normalizarComentario));

    // Dispositivos baneados
    let baneados = leerArchivoSeguro(rutasDB.baneados, null);
    if (baneados === null) baneados = leerArchivoSeguro(rutasHeredadas.baneados, []);
    escribirDB('baneados', baneados.map(normalizarBaneado));

    // Estadisticas de clics (para la grafica del panel admin)
    if (!fs.existsSync(rutasDB.estadisticas)) {
        escribirDB('estadisticas', { clicsPorDia: {}, clicsPorHora: {}, clicsTotales: 0, desplegadoEn: new Date().toISOString() });
    }

    // Configuracion (patreon tiers, musica, monetag)
    if (!fs.existsSync(rutasDB.configuracion)) {
        escribirDB('configuracion', {
            monetag: { directLink: '', metaTag: '', pushEnabled: false, pushScript: '' },
            musica: { url: '/musica/fondo.mp3', activa: false, volumen: 0.5 },
            patreonTierConfig: {},
            nombreSitio: 'Cyber Nexus',
            descripcionSitio: 'Portal de recursos'
        });
    }

    // Solicitudes de enlaces
    if (!fs.existsSync(rutasDB.solicitudes)) {
        escribirDB('solicitudes', []);
    }

    // Cloud VMs
    if (!fs.existsSync(rutasDB.cloudvms)) {
        escribirDB('cloudvms', []);
    }
}

function leerDB(clave) {
    return JSON.parse(fs.readFileSync(rutasDB[clave], 'utf8'));
}

function escribirDB(clave, datos) {
    fs.writeFileSync(rutasDB[clave], JSON.stringify(datos, null, 2));
}

inicializarDB();

// ------------------------------------------------------------
//  MIDDLEWARES
// ------------------------------------------------------------
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
// index:false para que "/" pase por la ruta que inyecta la configuracion de Monetag
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// Autenticacion del administrador: requiere USUARIO + CLAVE
function requiereAdmin(req, res, next) {
    let usuarioHeader = req.headers['x-admin-usuario'] || req.query['admin_usuario'] || (req.body && req.body.adminUsuario) || '';
    let claveHeader = req.headers['x-admin-clave'] || req.headers['x-admin-pass'] || req.headers['x-admin-pin']
        || req.query['admin_clave'] || req.query['x-admin-pass'] || (req.body && (req.body.adminClave || req.body.adminPass)) || '';
    try { usuarioHeader = decodeURIComponent(usuarioHeader); } catch (e) {}
    try { claveHeader = decodeURIComponent(claveHeader); } catch (e) {}

    if (String(usuarioHeader).trim() === CONFIG.adminUsuario && String(claveHeader).trim() === CONFIG.adminClave) {
        return next();
    }
    res.status(403).json({ error: 'Acceso denegado. Usuario o clave de administrador invalidos.' });
}

// Verifica si el dispositivo del visitante esta baneado
function verificarBanDispositivo(req, res, next) {
    const dispositivoId = req.headers['x-device-id'];
    if (!dispositivoId) return next();
    const baneados = leerDB('baneados');
    const registro = baneados.find(b => b.dispositivoId === dispositivoId);
    if (registro) {
        return res.status(403).json({
            error: registro.motivo,
            baneado: true,
            isBanned: true,
            motivo: registro.motivo,
            tipo: 'error'
        });
    }
    next();
}

// ============================================================
//  RUTAS DE ADMINISTRACION
// ============================================================

function verificarAdmin(req, res) {
    res.json({ exito: true, success: true, usuario: CONFIG.adminUsuario });
}
app.get(['/api/admin/verificar', '/api/admin/verify'], requiereAdmin, verificarAdmin);
app.post(['/api/admin/verificar', '/api/admin/verify'], requiereAdmin, verificarAdmin);

// ---------- RESPALDO COMPRIMIDO EN ZIP (usuarios + enlaces + todo) ----------
app.get(['/api/admin/respaldo-zip', '/api/admin/backup-zip'], requiereAdmin, (req, res) => {
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename=cyber-nexus-respaldo-${fecha}.zip`);

    const paquete = archiver('zip', { zlib: { level: 9 } });
    paquete.on('error', (err) => res.status(500).json({ error: 'Error generando el respaldo: ' + err.message }));
    paquete.pipe(res);

    const archivos = ['usuarios', 'contenido', 'comentarios', 'baneados', 'estadisticas'];
    archivos.forEach(clave => {
        paquete.append(fs.createReadStream(rutasDB[clave]), { name: `datos/${path.basename(rutasDB[clave])}` });
    });
    paquete.finalize();
});

// ---------- EXPORTAR / IMPORTAR BASE DE DATOS COMPLETA (JSON) ----------
app.get(['/api/admin/exportar-db', '/api/admin/export-db'], requiereAdmin, (req, res) => {
    const respaldo = {
        usuarios: leerDB('usuarios'),
        contenido: leerDB('contenido'),
        comentarios: leerDB('comentarios'),
        baneados: leerDB('baneados')
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=cyber-nexus-respaldo.json');
    res.send(JSON.stringify(respaldo, null, 2));
});

app.post(['/api/admin/importar-db', '/api/admin/import-db'], requiereAdmin, (req, res) => {
    const datos = req.body || {};
    const usuarios = datos.usuarios || datos.users;
    const comentarios = datos.comentarios || datos.feedback;
    const baneados = datos.baneados || datos.bans;
    const contenido = datos.contenido || datos.data;

    if (Array.isArray(usuarios)) escribirDB('usuarios', usuarios.map(normalizarUsuario));
    if (Array.isArray(comentarios)) escribirDB('comentarios', comentarios.map(normalizarComentario));
    if (Array.isArray(baneados)) escribirDB('baneados', baneados.map(normalizarBaneado));
    if (contenido && typeof contenido === 'object') {
        escribirDB('contenido', {
            categorias: (contenido.categorias || contenido.categories || []).map(normalizarCategoria),
            enlaces: (contenido.enlaces || contenido.links || []).map(normalizarEnlace)
        });
    }
    res.json({ exito: true, success: true, mensaje: 'Base de datos restaurada correctamente.' });
});

// ---------- IMPORTAR SOLO ENLACES ----------
app.post(['/api/admin/importar-enlaces', '/api/admin/import-links'], requiereAdmin, (req, res) => {
    let lista = Array.isArray(req.body) ? req.body : (req.body.enlaces || req.body.links);
    if (!Array.isArray(lista)) return res.status(400).json({ error: 'El archivo debe ser una lista de enlaces valida.' });
    const contenido = leerDB('contenido');
    contenido.enlaces = lista.map(normalizarEnlace);
    escribirDB('contenido', contenido);
    res.json({ exito: true, success: true, mensaje: `${lista.length} enlaces importados correctamente.` });
});

// ---------- IMPORTAR SOLO USUARIOS ----------
app.post(['/api/admin/importar-usuarios', '/api/admin/import-users'], requiereAdmin, (req, res) => {
    let lista = Array.isArray(req.body) ? req.body : (req.body.usuarios || req.body.users);
    if (!Array.isArray(lista)) return res.status(400).json({ error: 'El archivo debe ser una lista de usuarios valida.' });
    escribirDB('usuarios', lista.map(normalizarUsuario));
    res.json({ exito: true, success: true, mensaje: `${lista.length} usuarios importados correctamente.` });
});

// ---------- SINCRONIZAR CON GITHUB ----------
app.post(['/api/admin/sincronizar-repo', '/api/admin/sync-repo'], requiereAdmin, (req, res) => {
    const rama = process.env.GITHUB_BRANCH || 'main';
    const dueno = process.env.GITHUB_OWNER;
    const repo = process.env.GITHUB_REPO;
    const token = process.env.GITHUB_TOKEN;

    if (!dueno || !repo || !token) {
        return res.status(400).json({
            error: 'Configuracion incompleta',
            detalles: 'Faltan variables de entorno (GITHUB_OWNER, GITHUB_REPO o GITHUB_TOKEN)'
        });
    }

    const urlRemota = `https://${token}@github.com/${dueno}/${repo}.git`;
    const comandos = [
        'git config --global user.name "Admin Sync"',
        'git config --global user.email "admin@tusitio.com"',
        'git config --global push.autoSetupRemote true',
        `(git remote add origin ${urlRemota} || git remote set-url origin ${urlRemota})`,
        `git checkout -B ${rama}`,
        'git add .',
        'git commit -m "Auto-sync desde panel admin" || echo "Sin cambios pendientes"',
        `git push -u origin ${rama}`
    ].join(' && ');

    exec(comandos, (err, stdout, stderr) => {
        if (err) {
            return res.status(500).json({ error: 'Error al sincronizar con GitHub', detalles: stderr || err.message });
        }
        res.json({ exito: true, success: true, mensaje: 'Sincronizacion con GitHub completada.', salida: stdout });
    });
});

// ---------- CONTROL DE USUARIOS ----------
app.get(['/api/admin/usuarios', '/api/admin/users'], requiereAdmin, (req, res) => {
    const ahora = Date.now();
    const usuarios = leerDB('usuarios').map(u => ({
        nombre: u.nombre,
        enLinea: Boolean(u.token) && Boolean(u.ultimaActividad) && (ahora - new Date(u.ultimaActividad).getTime()) <= 10000,
        ultimaActividad: u.ultimaActividad || null,
        baneado: u.baneado,
        motivoBaneo: u.motivoBaneo || '',
        motivoExpulsion: u.motivoExpulsion || '',
        ultimaExpulsion: u.ultimaExpulsion || null,
        dispositivoId: u.dispositivoId || '',
        fotoPerfil: u.fotoPerfil || '',
        sinAnuncios: Boolean(u.sinAnuncios),
        patreonVinculado: Boolean(u.patreonId),
        nivelPatreon: u.nivelPatreon || 0,
        creadoEn: u.creadoEn
    }));
    res.json(usuarios);
});

// Alternar suscriptor sin anuncios (Patreon)
// Restablecer la clave de un usuario (el admin ya no puede VER claves: estan hasheadas)
app.post('/api/admin/restablecer-clave', requiereAdmin, (req, res) => {
    const nombre = req.body.nombre;
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre === nombre);
    if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });
    const nuevaClave = req.body.nuevaClave
        ? String(req.body.nuevaClave)
        : crypto.randomBytes(6).toString('hex');
    usuario.clave = hashearClave(nuevaClave);
    usuario.token = null; // cerrar su sesion por seguridad
    usuario.ultimaActividad = null;
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, nuevaClave });
});

app.post(['/api/admin/anuncios-usuario', '/api/admin/toggleNoAds'], requiereAdmin, (req, res) => {
    const nombre = req.body.nombre || req.body.nick;
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === String(nombre).toLowerCase());
    if (usuario) {
        usuario.sinAnuncios = req.body.sinAnuncios !== undefined ? Boolean(req.body.sinAnuncios) : !usuario.sinAnuncios;
        escribirDB('usuarios', usuarios);
        return res.json({
            exito: true,
            success: true,
            mensaje: usuario.sinAnuncios
                ? `Anuncios desactivados para @${nombre}.`
                : `Anuncios activados de nuevo para @${nombre}.`
        });
    }
    res.status(404).json({ error: 'Usuario no encontrado.' });
});

// Forzar sin anuncios para un usuario (sin necesidad de Patreon)
app.post('/api/admin/sin-anuncios-forzado', requiereAdmin, (req, res) => {
    const nombre = req.body.nombre || req.body.nick;
    const valor = req.body.valor !== undefined ? Boolean(req.body.valor) : true;
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === String(nombre).toLowerCase());
    if (usuario) {
        usuario.sinAnunciosForzado = valor;
        escribirDB('usuarios', usuarios);
        return res.json({
            exito: true,
            mensaje: valor
                ? `Sin anuncios forzado activado para @${nombre}.`
                : `Sin anuncios forzado desactivado para @${nombre}.`
        });
    }
    res.status(404).json({ error: 'Usuario no encontrado.' });
});

// Editar nombre de usuario
app.post('/api/admin/editar-usuario', requiereAdmin, (req, res) => {
    const nombreActual = req.body.nombreActual || req.body.nickActual;
    const nuevoNombre = String(req.body.nuevoNombre || '').trim().toLowerCase();
    if (!nombreActual || !nuevoNombre) return res.status(400).json({ error: 'Nombre actual y nuevo nombre son obligatorios.' });
    if (nuevoNombre.length < 2 || nuevoNombre.length > 24) return res.status(400).json({ error: 'El nombre debe tener entre 2 y 24 caracteres.' });
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === String(nombreActual).toLowerCase());
    if (!usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (usuarios.some(u => u.nombre.toLowerCase() === nuevoNombre && u.nombre.toLowerCase() !== String(nombreActual).toLowerCase())) {
        return res.status(409).json({ error: 'Ese nombre ya esta en uso.' });
    }
    usuario.nombre = nuevoNombre;
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, mensaje: `Nombre cambiado de @${nombreActual} a @${nuevoNombre}.` });
});

// Expulsar usuario: cierra su sesion y guarda el motivo (legible en panel y en el portal)
app.post(['/api/admin/expulsar-usuario', '/api/admin/kickUser'], requiereAdmin, (req, res) => {
    const nombre = req.body.nombre || req.body.nick;
    const motivo = String(req.body.motivo || req.body.reason || req.body.kickReason || '').trim()
        || 'Has sido expulsado del sitio por la administracion.';

    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === String(nombre).toLowerCase());
    if (usuario) {
        usuario.token = null;
        usuario.motivoExpulsion = motivo;
        usuario.ultimaExpulsion = new Date().toISOString();
        escribirDB('usuarios', usuarios);
    }
    res.json({ exito: true, success: true, mensaje: `Usuario @${nombre} expulsado. Motivo: ${motivo}` });
});

// Banear / desbanear usuario: guarda el motivo (legible en panel y en el portal)
app.post(['/api/admin/banear-usuario', '/api/admin/banUser'], requiereAdmin, (req, res) => {
    const nombre = req.body.nombre || req.body.nick;
    const motivo = String(req.body.motivo || req.body.reason || req.body.banReason || '').trim()
        || 'Incumplimiento de las normas de la plataforma.';
    const banear = req.body.estado !== undefined ? Boolean(req.body.estado)
        : (req.body.status !== undefined ? Boolean(req.body.status) : true);

    const usuarios = leerDB('usuarios');
    let baneados = leerDB('baneados');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === String(nombre).toLowerCase());

    if (usuario) {
        usuario.baneado = banear;
        usuario.motivoBaneo = banear ? motivo : '';
        usuario.motivoExpulsion = '';
        usuario.token = null;

        if (usuario.dispositivoId) {
            if (banear) {
                const registro = {
                    dispositivoId: usuario.dispositivoId,
                    nombre: usuario.nombre,
                    motivo: motivo,
                    fecha: new Date().toISOString()
                };
                const idx = baneados.findIndex(b => b.dispositivoId === usuario.dispositivoId);
                if (idx !== -1) baneados[idx] = registro; else baneados.push(registro);
            } else {
                baneados = baneados.filter(b => b.dispositivoId !== usuario.dispositivoId);
            }
        }
        escribirDB('usuarios', usuarios);
        escribirDB('baneados', baneados);
    }
    res.json({
        exito: true,
        success: true,
        mensaje: banear ? `Usuario @${nombre} baneado. Motivo: ${motivo}` : `Usuario @${nombre} desbaneado.`
    });
});

app.post(['/api/admin/eliminar-usuario', '/api/admin/deleteUser'], requiereAdmin, (req, res) => {
    const nombre = String(req.body.nombre || req.body.nick || '').toLowerCase();
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === nombre);
    // Borrado limpio: tambien se quitan sus comentarios y el baneo de su dispositivo,
    // asi puede volver a registrarse desde cero sin restos de la cuenta anterior
    escribirDB('usuarios', usuarios.filter(u => u.nombre.toLowerCase() !== nombre));
    escribirDB('comentarios', leerDB('comentarios').filter(c => c.autor.toLowerCase() !== nombre));
    if (usuario && usuario.dispositivoId) {
        escribirDB('baneados', leerDB('baneados').filter(b => b.dispositivoId !== usuario.dispositivoId));
    }
    res.json({ exito: true, success: true });
});

// ---------- CATEGORIAS ----------
app.post(['/api/admin/guardar-categoria', '/api/admin/saveCategory'], requiereAdmin, (req, res) => {
    const contenido = leerDB('contenido');
    const indice = req.body.indice !== undefined ? req.body.indice : req.body.index;
    const nombre = String(req.body.nombre || req.body.name || '').trim();
    const icono = req.body.icono || req.body.icon || 'fa-solid fa-folder';
    const color = req.body.color || '#00e5ff';
    const sensible = Boolean(req.body.sensible);
    if (!nombre) return res.status(400).json({ error: 'El nombre de la categoria es obligatorio.' });

    if (indice !== undefined && indice !== null && indice >= 0 && contenido.categorias[indice]) {
        const nombreAnterior = contenido.categorias[indice].nombre;
        contenido.categorias[indice] = { nombre, icono, color, sensible };
        contenido.enlaces.forEach(l => {
            l.categorias = (l.categorias || []).map(c => c === nombreAnterior ? nombre : c);
        });
    } else {
        contenido.categorias.push({ nombre, icono, color, sensible });
    }
    escribirDB('contenido', contenido);
    res.json({ exito: true, success: true });
});

app.post(['/api/admin/eliminar-categoria', '/api/admin/deleteCategory'], requiereAdmin, (req, res) => {
    const contenido = leerDB('contenido');
    const indice = req.body.indice !== undefined ? req.body.indice : req.body.index;
    if (indice >= 0 && indice < contenido.categorias.length) {
        const nombreCategoria = contenido.categorias[indice].nombre;
        contenido.categorias.splice(indice, 1);
        contenido.enlaces = contenido.enlaces.map(l => {
            l.categorias = (l.categorias || []).filter(c => c !== nombreCategoria);
            return l;
        });
        escribirDB('contenido', contenido);
    }
    res.json({ exito: true, success: true });
});

// ---------- ENLACES ----------
app.post(['/api/admin/guardar-enlace', '/api/admin/saveLink'], requiereAdmin, (req, res) => {
    const contenido = leerDB('contenido');
    const indiceRaw = req.body.indice !== undefined ? req.body.indice : req.body.index;
    const indice = indiceRaw !== undefined && indiceRaw !== null && indiceRaw !== '' ? parseInt(indiceRaw) : undefined;

    let enlace;
    if (indice !== undefined && !isNaN(indice) && indice >= 0 && contenido.enlaces[indice]) {
        // Al editar, preservar campos que no se envian (creadoEn, autor)
        const existente = contenido.enlaces[indice];
        enlace = normalizarEnlace({ ...existente, ...req.body });
    } else {
        enlace = normalizarEnlace(req.body);
    }

    if (!enlace.titulo || !enlace.url) return res.status(400).json({ error: 'Titulo y URL son obligatorios.' });

    if (indice !== undefined && !isNaN(indice) && indice >= 0 && contenido.enlaces[indice]) {
        contenido.enlaces[indice] = enlace;
    } else {
        contenido.enlaces.push(enlace);
    }
    escribirDB('contenido', contenido);
    res.json({ exito: true, success: true });
});

app.post(['/api/admin/eliminar-enlace', '/api/admin/deleteLink'], requiereAdmin, (req, res) => {
    const contenido = leerDB('contenido');
    const indice = req.body.indice !== undefined ? req.body.indice : req.body.index;
    if (indice >= 0 && indice < contenido.enlaces.length) {
        contenido.enlaces.splice(indice, 1);
        escribirDB('contenido', contenido);
    }
    res.json({ exito: true, success: true });
});

// ---------- CONTENIDO EXCLUSIVO PATREON (planes Fanatico $5 y Fundador $10) ----------
// La foto de perfil VIP vive en el repo: exclusivos/foto-perfil-vip.png
// Solo la descargan usuarios con sesion y nivelPatreon >= 2
app.get('/api/exclusivos/foto-perfil-vip', (req, res) => {
    const token = req.headers['x-user-token'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario) return res.status(401).json({ error: 'Inicia sesion para acceder.' });
    if ((usuario.nivelPatreon || 0) < 2) {
        return res.status(403).json({ error: 'Contenido exclusivo de los planes Fanatico ($5) y Fundador ($10).' });
    }
    const rutaFoto = path.join(__dirname, 'exclusivos', 'foto-perfil-vip.png');
    if (!fs.existsSync(rutaFoto)) return res.status(404).json({ error: 'El admin aun no sube la foto VIP al repo.' });
    res.sendFile(rutaFoto);
});

// ---------- COMENTARIOS ----------
app.post(['/api/admin/guardar-comentario', '/api/admin/saveComment'], requiereAdmin, (req, res) => {
    const comentarios = leerDB('comentarios');
    const item = comentarios.find(c => c.id === String(req.body.id));
    if (item) {
        item.texto = req.body.texto !== undefined ? req.body.texto : req.body.text;
        item.editadoEn = new Date().toISOString();
        escribirDB('comentarios', comentarios);
    }
    res.json({ exito: true, success: true });
});

app.post(['/api/admin/eliminar-comentario', '/api/admin/deleteComment'], requiereAdmin, (req, res) => {
    escribirDB('comentarios', leerDB('comentarios').filter(c => c.id !== String(req.body.id)));
    res.json({ exito: true, success: true });
});

// ---------- ESTADISTICAS Y GRAFICA DE GANANCIAS (MONETAG) ----------
// Registra los clics reales al Direct Link y, si hay token de API,
// intenta consultar las ganancias directamente a Monetag.
app.get('/api/admin/estadisticas', requiereAdmin, async (req, res) => {
    const estadisticas = leerDB('estadisticas');
    const usuarios = leerDB('usuarios');
    const contenido = leerDB('contenido');
    const comentarios = leerDB('comentarios');

    // Serie completa: todos los dias desde el despliegue (el cliente filtra por rango)
    const clicsPorDia = estadisticas.clicsPorDia || {};
    const clicsPorHora = estadisticas.clicsPorHora || {};
    const fechas = Object.keys(clicsPorDia).sort();
    const desplegadoEn = estadisticas.desplegadoEn || (fechas.length ? fechas[0] : new Date().toISOString());
    const inicio = desplegadoEn.slice(0, 10);
    const hoy = new Date().toISOString().slice(0, 10);
    const serieDias = [];
    const serieClics = [];
    for (let d = new Date(inicio + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= hoy; d = new Date(d.getTime() + 86400000)) {
        const fecha = d.toISOString().slice(0, 10);
        serieDias.push(fecha);
        serieClics.push(clicsPorDia[fecha] || 0);
    }
    // Serie por hora de hoy (para la vista "HOY")
    const serieHoras = [];
    const serieClicsHora = [];
    for (let h = 0; h < 24; h++) {
        const clave = hoy + 'T' + String(h).padStart(2, '0');
        serieHoras.push(String(h).padStart(2, '0') + ':00');
        serieClicsHora.push(clicsPorHora[clave] || 0);
    }

    // En linea = mismo criterio que la lista de usuarios: token + latido en los ultimos 10s
    const ahoraMs = Date.now();
    const resumen = {
        usuariosTotales: usuarios.length,
        usuariosBaneados: usuarios.filter(u => u.baneado).length,
        usuariosEnLinea: usuarios.filter(u => u.token && u.ultimaActividad
            && (ahoraMs - new Date(u.ultimaActividad).getTime()) <= 10000).length,
        enlacesTotales: contenido.enlaces.length,
        comentariosTotales: comentarios.length,
        clicsTotales: estadisticas.clicsTotales || 0
    };

    // Ganancias remotas de Monetag (opcional, requiere MONETAG_API_TOKEN)
    let monetag = { configurado: false, mensaje: 'Define MONETAG_API_TOKEN en las variables de entorno para ver las ganancias reales.' };
    if (CONFIG.monetagApiToken) {
        try {
            const hoy = new Date().toISOString().slice(0, 10);
            const hace30 = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
            const urlBase = CONFIG.monetagApiUrl || 'https://api.monetag.com/v1/stats';
            const separador = urlBase.includes('?') ? '&' : '?';
            const url = `${urlBase}${separador}api_token=${encodeURIComponent(CONFIG.monetagApiToken)}&start_date=${hace30}&end_date=${hoy}`;
            const controlador = new AbortController();
            const temporizador = setTimeout(() => controlador.abort(), 8000);
            const respuesta = await fetch(url, { signal: controlador.signal });
            clearTimeout(temporizador);
            if (respuesta.ok) {
                const datos = await respuesta.json();
                monetag = { configurado: true, datos };
            } else {
                monetag = { configurado: true, error: `Monetag respondio con estado ${respuesta.status}.` };
            }
        } catch (e) {
            monetag = { configurado: true, error: 'No se pudo conectar con la API de Monetag: ' + e.message };
        }
    }

    res.json({ exito: true, resumen, serie: { dias: serieDias, clics: serieClics, horas: serieHoras, clicsHora: serieClicsHora }, desplegadoEn, monetag });
});

// ============================================================
//  PATREON OAUTH - SUSCRIPCION SIN ANUNCIOS
//  Mientras el usuario tenga un plan activo en tu Patreon,
//  no vera el Direct Link ni los anuncios push.
// ============================================================

function urlCallbackPatreon(req) {
    const base = CONFIG.urlPublica || `${req.protocol}://${req.get('host')}`;
    return `${base}/api/patreon/callback`;
}

// Consulta a la API de Patreon si el usuario tiene un plan activo
async function consultarPlanPatreon(accessToken) {
    const url = 'https://www.patreon.com/api/oauth2/v2/identity'
        + '?include=memberships.currently_entitled_tiers'
        + '&fields%5Bmember%5D=patron_status,last_charge_status,last_charge_date'
        + '&fields%5Btier%5D=amount_cents,title'
        + '&fields%5Buser%5D=email,full_name';
    const respuesta = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!respuesta.ok) throw new Error('Patreon respondio con estado ' + respuesta.status);
    const datos = await respuesta.json();
    const incluidos = datos.included || [];
    const membresias = incluidos.filter(m => m.type === 'member');
    const niveles = incluidos.filter(t => t.type === 'tier');
    const activa = membresias.find(m => m.attributes && m.attributes.patron_status === 'active_patron');
    const planActivo = Boolean(activa);
    // Nivel del plan segun el precio del tier: >=$10 -> 3, >=$5 -> 2, resto activo -> 1
    let nivelPatreon = 0;
    if (planActivo) {
        nivelPatreon = 1;
        let mayorMonto = 0;
        for (const t of niveles) {
            const monto = t.attributes && t.attributes.amount_cents ? t.attributes.amount_cents : 0;
            if (monto > mayorMonto) mayorMonto = monto;
        }
        if (mayorMonto >= 1000) nivelPatreon = 3;
        else if (mayorMonto >= 500) nivelPatreon = 2;
    }
    return { planActivo, nivelPatreon, patreonId: datos.data && datos.data.id ? String(datos.data.id) : '' };
}

// Renueva el access token usando el refresh token guardado
async function renovarTokenPatreon(usuario) {
    const respuesta = await fetch('https://www.patreon.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: usuario.patreonRefreshToken,
            client_id: CONFIG.patreonClientId,
            client_secret: CONFIG.patreonClientSecret
        })
    });
    if (!respuesta.ok) throw new Error('No se pudo renovar el token de Patreon');
    return respuesta.json();
}

// Revalida la suscripcion (se usa al iniciar sesion y al verificar sesion)
function revalidarSuscripcionPatreon(nombreUsuario) {
    if (!PATREON_OAUTH_ACTIVO) return;
    try {
        const usuarios = leerDB('usuarios');
        const usuario = usuarios.find(u => u.nombre === nombreUsuario);
        if (!usuario || !usuario.patreonRefreshToken) return;

        // Como mucho una verificacion cada 12 horas
        const ultima = usuario.patreonVerificadoEn ? new Date(usuario.patreonVerificadoEn).getTime() : 0;
        if (Date.now() - ultima < 12 * 60 * 60 * 1000) return;

        (async () => {
            try {
                const tokens = await renovarTokenPatreon(usuario);
                const resultado = await consultarPlanPatreon(tokens.access_token);
                const lista = leerDB('usuarios');
                const u2 = lista.find(x => x.nombre === nombreUsuario);
                if (!u2) return;
                u2.patreonAccessToken = tokens.access_token;
                if (tokens.refresh_token) u2.patreonRefreshToken = tokens.refresh_token;
                u2.patreonId = resultado.patreonId || u2.patreonId;
                u2.sinAnuncios = resultado.planActivo;
                u2.nivelPatreon = resultado.nivelPatreon || 0;
                u2.patreonVerificadoEn = new Date().toISOString();
                escribirDB('usuarios', lista);
                console.log(`[PATREON] @${nombreUsuario}: plan ${resultado.planActivo ? 'ACTIVO (sin anuncios)' : 'INACTIVO (con anuncios)'}`);
            } catch (e) {
                console.error('[PATREON] Error revalidando a', nombreUsuario, e.message);
            }
        })();
    } catch (e) {
        console.error('[PATREON]', e.message);
    }
}

// Inicio del flujo: redirige al usuario a Patreon para autorizar
app.get('/api/patreon/conectar', (req, res) => {
    if (!PATREON_OAUTH_ACTIVO) {
        return res.status(400).send('Patreon OAuth no esta configurado. Define PATREON_CLIENT_ID y PATREON_CLIENT_SECRET.');
    }
    const tokenUsuario = String(req.query.token || '');
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === tokenUsuario);
    if (!usuario) return res.status(401).send('Sesion invalida. Inicia sesion primero.');

    const params = new URLSearchParams({
        response_type: 'code',
        client_id: CONFIG.patreonClientId,
        redirect_uri: urlCallbackPatreon(req),
        scope: 'identity identity.memberships',
        state: tokenUsuario
    });
    res.redirect('https://www.patreon.com/oauth2/authorize?' + params.toString());
});

// Callback: Patreon devuelve el codigo, se canjea y se verifica el plan
app.get('/api/patreon/callback', async (req, res) => {
    const { code, state } = req.query;
    if (!code || !state) return res.redirect('/?patreon=error');
    try {
        const tokens = await (await fetch('https://www.patreon.com/api/oauth2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: String(code),
                client_id: CONFIG.patreonClientId,
                client_secret: CONFIG.patreonClientSecret,
                redirect_uri: urlCallbackPatreon(req)
            })
        })).json();

        if (!tokens.access_token) return res.redirect('/?patreon=error');

        const resultado = await consultarPlanPatreon(tokens.access_token);
        const usuarios = leerDB('usuarios');
        const usuario = usuarios.find(u => u.token && u.token === state);
        if (!usuario) return res.redirect('/?patreon=error');

        usuario.patreonId = resultado.patreonId;
        usuario.patreonAccessToken = tokens.access_token;
        if (tokens.refresh_token) usuario.patreonRefreshToken = tokens.refresh_token;
        usuario.sinAnuncios = resultado.planActivo;
        usuario.nivelPatreon = resultado.nivelPatreon || 0;
        usuario.patreonVerificadoEn = new Date().toISOString();
        escribirDB('usuarios', usuarios);

        res.redirect(resultado.planActivo ? '/?patreon=activo' : '/?patreon=sin-plan');
    } catch (e) {
        console.error('[PATREON] Error en callback:', e.message);
        res.redirect('/?patreon=error');
    }
});

// Desvincular Patreon (el admin puede reactivar anuncios manualmente despues)
app.post('/api/patreon/desvincular', verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario) return res.status(403).json({ error: 'No autorizado.' });

    usuario.patreonId = '';
    usuario.patreonAccessToken = '';
    usuario.patreonRefreshToken = '';
    usuario.patreonVerificadoEn = null;
    usuario.sinAnuncios = false;
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, success: true, mensaje: 'Patreon desvinculado. Los anuncios se reactivaron.' });
});

// ============================================================
//  RUTAS PUBLICAS Y DE SESION
// ============================================================

app.post(['/api/auth/registro', '/api/auth/register'], verificarBanDispositivo, (req, res) => {
    const nombre = String(req.body.nombre || req.body.nick || '').trim();
    const clave = String(req.body.clave || req.body.key || '');
    const pinRegistro = String(req.body.pinRegistro !== undefined ? req.body.pinRegistro : (req.body.regPin || '')).trim();
    const dispositivoId = req.headers['x-device-id'];

    if (!nombre || !clave) return res.status(400).json({ error: 'Nombre de usuario y clave son obligatorios.' });
    if (pinRegistro !== CONFIG.pinRegistro) return res.status(403).json({ error: 'PIN de registro incorrecto.' });

    const usuarios = leerDB('usuarios');
    if (usuarios.find(u => u.nombre.toLowerCase() === nombre.toLowerCase())) {
        return res.status(400).json({ error: 'Ese nombre de usuario ya esta en uso.' });
    }

    const token = crypto.randomBytes(16).toString('hex');
    const nuevoUsuario = normalizarUsuario({ nombre, clave: hashearClave(clave), token, dispositivoId, creadoEn: new Date().toISOString() });
    usuarios.push(nuevoUsuario);
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, success: true, token, idioma: nuevoUsuario.idioma || 'es' });
});

app.post('/api/auth/login', verificarBanDispositivo, (req, res) => {
    const nombre = String(req.body.nombre || req.body.nick || '').trim();
    const clave = String(req.body.clave || req.body.key || '');
    const dispositivoId = req.headers['x-device-id'];

    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.nombre.toLowerCase() === nombre.toLowerCase());
    if (!usuario || !verificarClave(clave, usuario.clave)) return res.status(401).json({ error: 'Credenciales invalidas.' });
    // Migracion silenciosa: si la clave estaba en texto plano, se reemplaza por su hash
    if (!claveEsHash(usuario.clave)) {
        usuario.clave = hashearClave(clave);
        console.log(`[SEGURIDAD] Clave de @${usuario.nombre} migrada a hash.`);
    }

    if (usuario.baneado) {
        const motivo = usuario.motivoBaneo || 'Cuenta suspendida por la administracion.';
        return res.status(403).json({ error: motivo, baneado: true, isBanned: true, motivo, tipo: 'error' });
    }

    usuario.dispositivoId = dispositivoId || usuario.dispositivoId;
    usuario.token = crypto.randomBytes(16).toString('hex');
    usuario.motivoExpulsion = '';
    usuario.ultimaActividad = new Date().toISOString();
    verificarExpiracionPatreon(usuario);
    escribirDB('usuarios', usuarios);
    revalidarSuscripcionPatreon(usuario.nombre);
    const tierEf = tierEfectivoUsuario(usuario);
    const sinAdsEf = Boolean(usuario.sinAnunciosForzado) || Boolean(usuario.sinAnuncios) || tierEf >= 1;
    res.json({
        exito: true, success: true, token: usuario.token,
        nombre: usuario.nombre, fotoPerfil: usuario.fotoPerfil || '',
        sinAnuncios: sinAdsEf,
        sinAnunciosEfectivo: sinAdsEf,
        sinAnunciosForzado: Boolean(usuario.sinAnunciosForzado),
        idioma: usuario.idioma || 'es',
        nivelPatreon: usuario.nivelPatreon || 0,
        patreonActivo: (usuario.nivelPatreon || 0) > 0
    });
});

// Latido de presencia: el portal lo envia cada 3 segundos mientras la pestana esta abierta.
// Si pasan mas de ~10s sin latido, el admin lo ve como DESCONECTADO.
app.post('/api/sesion/latido', (req, res) => {
    const token = req.headers['x-user-token'];
    const dispositivoId = req.headers['x-device-id'];
    // Un baneo por dispositivo se informa con su motivo, no como sesion invalida
    if (dispositivoId) {
        const registro = leerDB('baneados').find(b => b.dispositivoId === dispositivoId);
        if (registro) {
            return res.status(403).json({
                error: registro.motivo, baneado: true, isBanned: true,
                motivo: registro.motivo, tipo: 'error'
            });
        }
    }
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario) {
        // Si el admin expulso a este dispositivo, el usuario debe ver el motivo
        const expulsado = usuarios.find(u => !u.baneado && u.motivoExpulsion && u.dispositivoId && u.dispositivoId === dispositivoId);
        if (expulsado) {
            return res.status(401).json({
                error: 'Tu sesion fue cerrada por la administracion.',
                expulsado: true, isKicked: true,
                motivo: expulsado.motivoExpulsion, tipo: 'advertencia'
            });
        }
        return res.status(401).json({ error: 'Sesion invalida.' });
    }
    usuario.ultimaActividad = new Date().toISOString();
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, enLinea: true });
});

// Cerrar sesion: anula el token para que el usuario pase a "desconectado" en el admin
app.post('/api/auth/logout', (req, res) => {
    // sendBeacon no puede poner cabeceras: tambien se acepta el token por query
    const token = req.headers['x-user-token'] || req.query.token;
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (usuario) {
        usuario.token = null;
        usuario.ultimaActividad = null;
        escribirDB('usuarios', usuarios);
    }
    res.json({ exito: true });
});

// Verificacion de sesion: distingue entre expulsado, baneado e invalido
app.get(['/api/sesion/verificar', '/api/session/check'], verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const dispositivoId = req.headers['x-device-id'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);

    if (!usuario) {
        // El token fue anulado: verificar si el admin expulso a este dispositivo
        const expulsado = usuarios.find(u => !u.baneado && u.motivoExpulsion && u.dispositivoId && u.dispositivoId === dispositivoId);
        if (expulsado) {
            return res.status(401).json({
                error: 'Tu sesion fue cerrada por la administracion.',
                expulsado: true,
                isKicked: true,
                motivo: expulsado.motivoExpulsion,
                tipo: 'advertencia'
            });
        }
        return res.status(401).json({ error: 'Sesion invalida o expirada.', tipo: 'advertencia' });
    }

    if (usuario.baneado) {
        const motivo = usuario.motivoBaneo || 'Cuenta suspendida por la administracion.';
        return res.status(403).json({ error: motivo, baneado: true, isBanned: true, motivo, tipo: 'error' });
    }

    verificarExpiracionPatreon(usuario);
    revalidarSuscripcionPatreon(usuario.nombre);
    const tierEf = tierEfectivoUsuario(usuario);
    const sinAdsEf = Boolean(usuario.sinAnunciosForzado) || Boolean(usuario.sinAnuncios) || tierEf >= 1;
    res.json({
        nombre: usuario.nombre, fotoPerfil: usuario.fotoPerfil || '',
        sinAnuncios: sinAdsEf,
        sinAnunciosEfectivo: sinAdsEf,
        sinAnunciosForzado: Boolean(usuario.sinAnunciosForzado),
        idioma: usuario.idioma || 'es',
        patreonVinculado: Boolean(usuario.patreonId) && (usuario.nivelPatreon || 0) > 0,
        patreonActivo: (usuario.nivelPatreon || 0) > 0,
        nivelPatreon: usuario.nivelPatreon || 0
    });
});

// Cambiar foto de perfil del usuario autenticado
app.post('/api/perfil/foto', verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const fotoPerfil = String(req.body.fotoPerfil || '').trim();
    if (fotoPerfil && !/^https?:\/\//i.test(fotoPerfil)) {
        return res.status(400).json({ error: 'La foto de perfil debe ser una URL http(s) valida.' });
    }
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario || usuario.baneado) return res.status(403).json({ error: 'No autorizado.' });

    usuario.fotoPerfil = fotoPerfil;
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, success: true, fotoPerfil });
});

// Cambiar idioma preferido del usuario
app.post('/api/perfil/idioma', verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const idioma = String(req.body.idioma || 'es');
    if (!['es','en'].includes(idioma)) return res.status(400).json({ error: 'Idioma no soportado.' });
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario || usuario.baneado) return res.status(403).json({ error: 'No autorizado.' });
    usuario.idioma = idioma;
    escribirDB('usuarios', usuarios);
    res.json({ exito: true, idioma });
});

// Utilidad: detectar si el request viene del admin
function esAdmin(req) {
    const usuario = req.headers['x-admin-usuario'] || req.query['admin_usuario'] || (req.body && req.body.adminUsuario) || '';
    const clave = req.headers['x-admin-clave'] || req.headers['x-admin-pass'] || req.query['admin_clave'] || (req.body && (req.body.adminClave || req.body.adminPass)) || '';
    try { return String(usuario).trim() === CONFIG.adminUsuario && String(clave).trim() === CONFIG.adminClave; } catch (e) { return false; }
}

// Utilidad: tier efectivo del usuario (solo nivelPatreon de Patreon)
function tierEfectivoUsuario(usuario) {
    if (!usuario || usuario.baneado) return 0;
    return usuario.nivelPatreon || 0;
}

// Verificar expiracion de Patreon: si pasaron mas de 31 dias sin verificar, revertir beneficios
function verificarExpiracionPatreon(usuario) {
    if (!usuario || !usuario.patreonId) return;
    const diasSinVerificar = usuario.patreonVerificadoEn
        ? (Date.now() - new Date(usuario.patreonVerificadoEn).getTime()) / (1000 * 60 * 60 * 24)
        : 999;
    if (diasSinVerificar > 31) {
        usuario.nivelPatreon = 0;
        usuario.sinAnuncios = false;
        usuario.patreonAccessToken = '';
        usuario.patreonRefreshToken = '';
    }
}

// Contenido sin filtrar (solo admin)
app.get('/api/admin/contenido', requiereAdmin, (req, res) => {
    const contenido = leerDB('contenido');
    res.json({ ...contenido, modoImagenes: CONFIG.modoImagenes });
});

// Contenido publico (categorias + enlaces) - filtrado por tier del usuario
app.get(['/api/contenido', '/api/categories'], (req, res) => {
    const contenido = leerDB('contenido');
    const token = req.headers['x-user-token'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);

    // Si es admin, devolver todo sin filtrar
    if (esAdmin(req)) {
        return res.json({ ...contenido, modoImagenes: CONFIG.modoImagenes });
    }

    const tierUsuario = tierEfectivoUsuario(usuario);

    // Filtrar enlaces segun tier requerido
    const enlacesFiltrados = contenido.enlaces.map(l => {
        const tierReq = l.tierRequerido || 0;
        if (tierReq <= tierUsuario) {
            // Usuario tiene acceso: devolver enlace completo
            return l;
        }
        // Sin acceso: tarjeta bloqueada
        return {
            titulo: l.titulo,
            premium: l.premium || tierReq > 0,
            bloqueado: true,
            tierRequerido: tierReq,
            descripcion: tierReq >= 2
                ? 'Contenido exclusivo para miembros con tier ' + tierReq + ' o superior.'
                : 'Contenido exclusivo para miembros de pago.',
            categorias: l.categorias,
            usarColorCategoria: l.usarColorCategoria,
            colorPersonalizado: l.colorPersonalizado,
            encuadreImagen: l.encuadreImagen,
            url: '',
            vistaPrevia: l.vistaPrevia || ''
        };
    });

    res.json({
        categorias: contenido.categorias,
        enlaces: enlacesFiltrados,
        modoImagenes: CONFIG.modoImagenes
    });
});

// Comentarios
app.get(['/api/comentarios', '/api/feedback/approved'], (req, res) => res.json(leerDB('comentarios')));

app.post(['/api/comentarios', '/api/feedback'], verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const texto = String(req.body.texto !== undefined ? req.body.texto : (req.body.text || '')).trim();
    if (!texto) return res.status(400).json({ error: 'El comentario no puede estar vacio.' });

    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario || usuario.baneado) return res.status(403).json({ error: 'No autorizado.' });

    const comentarios = leerDB('comentarios');
    comentarios.push({
        id: Date.now().toString(),
        autor: usuario.nombre,
        texto,
        fecha: new Date().toISOString(),
        editadoEn: null
    });
    escribirDB('comentarios', comentarios);
    res.json({ exito: true, success: true });
});

app.put(['/api/comentarios/editar', '/api/feedback/user-edit'], verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const { id } = req.body;
    const texto = String(req.body.texto !== undefined ? req.body.texto : (req.body.text || '')).trim();

    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario || usuario.baneado) return res.status(403).json({ error: 'No autorizado.' });

    const comentarios = leerDB('comentarios');
    const item = comentarios.find(c => c.id === String(id));
    if (!item || item.autor !== usuario.nombre) return res.status(403).json({ error: 'No permitido.' });

    item.texto = texto;
    item.editadoEn = new Date().toISOString();
    escribirDB('comentarios', comentarios);
    res.json({ exito: true, success: true });
});

// Registro de clics al Direct Link de Monetag (alimenta la grafica del admin)
app.post('/api/clic', (req, res) => {
    const estadisticas = leerDB('estadisticas');
    const ahora = new Date();
    const hoy = ahora.toISOString().slice(0, 10);
    const hora = ahora.toISOString().slice(0, 13); // "2026-09-27T14"
    if (!estadisticas.clicsPorDia) estadisticas.clicsPorDia = {};
    if (!estadisticas.clicsPorHora) estadisticas.clicsPorHora = {};
    estadisticas.clicsPorDia[hoy] = (estadisticas.clicsPorDia[hoy] || 0) + 1;
    estadisticas.clicsPorHora[hora] = (estadisticas.clicsPorHora[hora] || 0) + 1;
    estadisticas.clicsTotales = (estadisticas.clicsTotales || 0) + 1;
    escribirDB('estadisticas', estadisticas);
    res.json({ exito: true });
});

// ============================================================
//  SSE - SERVER-SENT EVENTS (tiempo real para el panel admin)
// ============================================================
const clientesSSE = new Set();

function notificarAdmin(evento, datos = {}) {
    const payload = `event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`;
    clientesSSE.forEach(cliente => {
        try { cliente.res.write(payload); } catch (e) { clientesSSE.delete(cliente); }
    });
}

app.get('/api/admin/eventos', requiereAdmin, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders && res.flushHeaders();

    // Enviar evento inicial con contadores
    const usuarios = leerDB('usuarios');
    const contenido = leerDB('contenido');
    const solicitudes = leerDB('solicitudes');
    const cloudvms = leerDB('cloudvms');
    res.write(`event: inicial\ndata: ${JSON.stringify({
        usuariosTotales: usuarios.length,
        enlacesTotales: contenido.enlaces.length,
        categoriasTotales: contenido.categorias.length,
        solicitudesPendientes: solicitudes.filter(s => s.estado === 'pendiente').length,
        cloudvmsTotales: cloudvms.length
    })}\n\n`);

    const cliente = { res };
    clientesSSE.add(cliente);

    // Heartbeat cada 15 segundos
    const heartbeat = setInterval(() => {
        try { res.write(':heartbeat\n\n'); } catch (e) {
            clearInterval(heartbeat);
            clientesSSE.delete(cliente);
        }
    }, 15000);

    req.on('close', () => {
        clearInterval(heartbeat);
        clientesSSE.delete(cliente);
    });
});

// ============================================================
//  SOLICITUDES DE ENLACES (por usuarios)
// ============================================================
function normalizarSolicitud(s) {
    return {
        id: s.id || Date.now().toString() + Math.random().toString(36).substr(2, 5),
        titulo: String(s.titulo || '').trim(),
        url: String(s.url || '').trim(),
        descripcion: String(s.descripcion || s.desc || '').trim(),
        categorias: Array.isArray(s.categorias) ? s.categorias : [],
        autor: String(s.autor || '').trim().toLowerCase(),
        fecha: s.fecha || new Date().toISOString(),
        estado: ['pendiente', 'aprobada', 'rechazada'].includes(s.estado) ? s.estado : 'pendiente',
        motivoRechazo: String(s.motivoRechazo || '').trim()
    };
}

// Usuario envia solicitud de link
app.post('/api/solicitudes/enviar', verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario || usuario.baneado) return res.status(403).json({ error: 'No autorizado.' });

    const solicitud = normalizarSolicitud({
        ...req.body,
        autor: usuario.nombre,
        fecha: new Date().toISOString(),
        estado: 'pendiente'
    });

    if (!solicitud.titulo || !solicitud.url) {
        return res.status(400).json({ error: 'Titulo y URL son obligatorios.' });
    }

    const solicitudes = leerDB('solicitudes');
    solicitudes.push(solicitud);
    escribirDB('solicitudes', solicitudes);
    notificarAdmin('nueva_solicitud', solicitud);
    res.json({ exito: true, mensaje: 'Solicitud enviada. El admin la revisara pronto.' });
});

// Usuario ve sus solicitudes
app.get('/api/solicitudes/mis-solicitudes', verificarBanDispositivo, (req, res) => {
    const token = req.headers['x-user-token'];
    const usuarios = leerDB('usuarios');
    const usuario = usuarios.find(u => u.token && u.token === token);
    if (!usuario) return res.status(403).json({ error: 'No autorizado.' });
    const solicitudes = leerDB('solicitudes');
    res.json(solicitudes.filter(s => s.autor === usuario.nombre).sort((a, b) => new Date(b.fecha) - new Date(a.fecha)));
});

// Admin: listar todas las solicitudes
app.get('/api/admin/solicitudes', requiereAdmin, (req, res) => res.json(leerDB('solicitudes').sort((a, b) => new Date(b.fecha) - new Date(a.fecha))));

// Admin: aprobar solicitud
app.post('/api/admin/solicitudes/:id/aprobar', requiereAdmin, (req, res) => {
    const solicitudes = leerDB('solicitudes');
    const idx = solicitudes.findIndex(s => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Solicitud no encontrada.' });
    const sol = solicitudes[idx];
    sol.estado = 'aprobada';
    escribirDB('solicitudes', solicitudes);
    // Agregar a enlaces
    const contenido = leerDB('contenido');
    contenido.enlaces.push(normalizarEnlace({
        titulo: sol.titulo,
        url: sol.url,
        descripcion: sol.descripcion,
        categorias: sol.categorias,
        premium: false,
        tierRequerido: 0,
        autor: sol.autor
    }));
    escribirDB('contenido', contenido);
    notificarAdmin('solicitud', { id: sol.id, estado: 'aprobada' });
    res.json({ exito: true, mensaje: 'Solicitud aprobada y enlace agregado.' });
});

// Admin: rechazar solicitud
app.post('/api/admin/solicitudes/:id/rechazar', requiereAdmin, (req, res) => {
    const solicitudes = leerDB('solicitudes');
    const idx = solicitudes.findIndex(s => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Solicitud no encontrada.' });
    solicitudes[idx].estado = 'rechazada';
    solicitudes[idx].motivoRechazo = String(req.body.motivo || '').trim();
    escribirDB('solicitudes', solicitudes);
    notificarAdmin('solicitud', { id: req.params.id, estado: 'rechazada' });
    res.json({ exito: true, mensaje: 'Solicitud rechazada.' });
});

// ============================================================
//  CLOUD VMs
// ============================================================
function normalizarCloudVM(v) {
    return {
        id: v.id || Date.now().toString() + Math.random().toString(36).substr(2, 5),
        nombre: String(v.nombre || '').trim(),
        proveedor: String(v.proveedor || '').trim(),
        tipo: ['local', 'aws', 'gcp', 'azure', 'digitalocean', 'linode', 'vultr', 'otro'].includes(v.tipo) ? v.tipo : 'otro',
        ip: String(v.ip || '').trim(),
        puerto: Number(v.puerto || 22),
        usuario: String(v.usuario || '').trim(),
        clave: String(v.clave || '').trim(),
        urlPanel: String(v.urlPanel || '').trim(),
        region: String(v.region || '').trim(),
        keyPair: String(v.keyPair || '').trim(),
        notas: String(v.notas || '').trim(),
        activa: Boolean(v.activa !== undefined ? v.activa : true)
    };
}

app.get('/api/admin/cloudvms', requiereAdmin, (req, res) => res.json(leerDB('cloudvms')));

app.post('/api/admin/cloudvms', requiereAdmin, (req, res) => {
    const vms = leerDB('cloudvms');
    const vm = normalizarCloudVM(req.body);
    if (!vm.nombre) return res.status(400).json({ error: 'El nombre es obligatorio.' });
    const idx = vms.findIndex(v => v.id === vm.id);
    if (idx >= 0) vms[idx] = vm;
    else vms.push(vm);
    escribirDB('cloudvms', vms);
    notificarAdmin('cloudvm', { id: vm.id, nombre: vm.nombre });
    res.json({ exito: true });
});

app.delete('/api/admin/cloudvms/:id', requiereAdmin, (req, res) => {
    const vms = leerDB('cloudvms');
    const idx = vms.findIndex(v => v.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'No encontrado.' });
    vms.splice(idx, 1);
    escribirDB('cloudvms', vms);
    notificarAdmin('cloudvm', { id: req.params.id, eliminado: true });
    res.json({ exito: true });
});

// ============================================================
//  TIERS DE PATREON (dinamicos desde la API de Patreon)
// ============================================================
app.get('/api/admin/patreon-tiers', requiereAdmin, async (req, res) => {
    try {
        const tiers = await obtenerTiersPatreon(req.query.frescar === 'true');
        const configuracion = leerDB('configuracion');
        const configPorTier = configuracion.patreonTierConfig || {};
        // Fusionar tiers reales con configuracion personalizada del admin
        const resultado = tiers.map(t => ({
            ...t,
            mensaje: configPorTier[t.id]?.mensaje || configPorTier[t.nivel]?.mensaje || '',
            correo: configPorTier[t.id]?.correo || configPorTier[t.nivel]?.correo || '',
            beneficios: configPorTier[t.id]?.beneficios || configPorTier[t.nivel]?.beneficios || []
        }));
        res.json(resultado);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Forzar actualizacion de tiers desde Patreon
app.post('/api/admin/patreon-tiers/actualizar', requiereAdmin, async (req, res) => {
    try {
        const tiers = await obtenerTiersPatreon(true);
        res.json({ exito: true, tiers, mensaje: `${tiers.length} tiers actualizados desde Patreon.` });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

// Guardar configuracion personalizada de un tier (mensaje, correo, beneficios)
app.post('/api/admin/patreon-tiers', requiereAdmin, (req, res) => {
    const configuracion = leerDB('configuracion');
    if (!configuracion.patreonTierConfig) configuracion.patreonTierConfig = {};
    const datos = req.body;
    const key = datos.id || datos.nivel;
    if (key) {
        configuracion.patreonTierConfig[key] = {
            mensaje: String(datos.mensaje || '').trim(),
            correo: String(datos.correo || '').trim(),
            beneficios: Array.isArray(datos.beneficios) ? datos.beneficios : String(datos.beneficios || '').split(',').map(b => b.trim()).filter(Boolean)
        };
    }
    escribirDB('configuracion', configuracion);
    notificarAdmin('patreon-tiers', { id: datos.id, nivel: datos.nivel });
    res.json({ exito: true });
});

// ============================================================
//  CONFIGURACION (musica, etc.)
// ============================================================
app.get('/api/admin/configuracion', requiereAdmin, (req, res) => {
    res.json(leerDB('configuracion'));
});

app.post('/api/admin/configuracion', requiereAdmin, (req, res) => {
    const configuracion = leerDB('configuracion');
    if (req.body.musica) {
        configuracion.musica = {
            url: String(req.body.musica.url || configuracion.musica?.url || '').trim(),
            activa: Boolean(req.body.musica.activa),
            volumen: Math.min(1, Math.max(0, Number(req.body.musica.volumen !== undefined ? req.body.musica.volumen : (configuracion.musica?.volumen || 0.5))))
        };
    }
    if (req.body.monetag) {
        configuracion.monetag = {
            directLink: String(req.body.monetag.directLink || configuracion.monetag?.directLink || '').trim(),
            metaTag: String(req.body.monetag.metaTag || configuracion.monetag?.metaTag || '').trim(),
            pushEnabled: Boolean(req.body.monetag.pushEnabled !== undefined ? req.body.monetag.pushEnabled : (configuracion.monetag?.pushEnabled || false)),
            pushScript: String(req.body.monetag.pushScript || configuracion.monetag?.pushScript || '').trim()
        };
    }
    escribirDB('configuracion', configuracion);
    notificarAdmin('configuracion', configuracion);
    res.json({ exito: true });
});

app.get('/api/contenido/configuracion', (req, res) => {
    const configuracion = leerDB('configuracion');
    res.json({
        nombreSitio: configuracion.nombreSitio || 'Cyber Nexus',
        descripcionSitio: configuracion.descripcionSitio || 'Portal de recursos',
        patreonTiers: configuracion.patreonTierConfig || {},
        musica: configuracion.musica || { url: '/musica/fondo.mp3', activa: false, volumen: 0.5 },
        monetag: {
            directLink: configuracion.monetag?.directLink || '',
            metaTag: configuracion.monetag?.metaTag || ''
        }
    });
});

// ============================================================
//  UPLOAD DE IMAGENES (solo local)
// ============================================================
let upload = null;
try {
    const multer = require('multer');
    const uploadDir = path.join(__dirname, 'public', 'uploads');
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    const storage = multer.diskStorage({
        destination: (req, file, cb) => cb(null, uploadDir),
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname) || '.jpg';
            cb(null, `img_${Date.now()}_${Math.random().toString(36).substr(2, 6)}${ext}`);
        }
    });
    upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });
    console.log('[CYBER NEXUS] Upload de imagenes disponible (modo local)');
} catch (e) {
    console.log('[CYBER NEXUS] Multer no disponible. Upload de imagenes desactivado (modo Render).');
}

app.post('/api/admin/upload-imagen', requiereAdmin, (req, res) => {
    if (!upload) return res.status(503).json({ error: 'Upload de archivos no disponible en este entorno. Usa una URL de imagen.' });
    upload.single('imagen')(req, res, (err) => {
        if (err) return res.status(400).json({ error: err.message || 'Error subiendo imagen.' });
        if (!req.file) return res.status(400).json({ error: 'No se recibio ninguna imagen.' });
        const url = `/uploads/${req.file.filename}`;
        res.json({ exito: true, url });
    });
});

// ============================================================
//  IMPORT / EXPORT PARCIAL
// ============================================================
app.get('/api/admin/exportar/:tipo', requiereAdmin, (req, res) => {
    const tipo = req.params.tipo;
    const validos = ['usuarios', 'enlaces', 'categorias', 'cloudvms', 'solicitudes', 'comentarios'];
    if (!validos.includes(tipo)) return res.status(400).json({ error: 'Tipo invalido.' });
    let datos;
    if (tipo === 'enlaces') datos = leerDB('contenido').enlaces;
    else if (tipo === 'categorias') datos = leerDB('contenido').categorias;
    else datos = leerDB(tipo);
    res.setHeader('Content-Disposition', `attachment; filename="${tipo}_${new Date().toISOString().slice(0,10)}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.json(datos);
});

app.post('/api/admin/importar/:tipo', requiereAdmin, (req, res) => {
    const tipo = req.params.tipo;
    const datos = Array.isArray(req.body) ? req.body : (req.body.datos || []);
    if (!Array.isArray(datos)) return res.status(400).json({ error: 'Se esperaba un array de datos.' });
    if (tipo === 'enlaces') {
        const contenido = leerDB('contenido');
        contenido.enlaces = datos.map(normalizarEnlace);
        escribirDB('contenido', contenido);
    } else if (tipo === 'categorias') {
        const contenido = leerDB('contenido');
        contenido.categorias = datos;
        escribirDB('contenido', contenido);
    } else {
        escribirDB(tipo, datos);
    }
    notificarAdmin('importacion', { tipo, cantidad: datos.length });
    res.json({ exito: true, mensaje: `${datos.length} registros importados.` });
});

// ============================================================
//  RUTAS LEGALES
// ============================================================
app.get('/privacidad', (req, res) => enviarVista(res, 'privacidad.html'));
app.get('/terminos', (req, res) => enviarVista(res, 'terminos.html'));
app.get('/dmca', (req, res) => enviarVista(res, 'dmca.html'));

// ============================================================
//  ENTREGA DE VISTAS (con inyeccion de configuracion Monetag)
// ============================================================
function inyectarConfiguracion(html) {
    const metaMonetag = CONFIG.monetagMeta ? `<meta name="monetag" content="${CONFIG.monetagMeta}">` : '';
    const configuracion = leerDB('configuracion');
    const musica = configuracion.musica || { url: '/musica/fondo.mp3', activa: false, volumen: 0.5 };
    // El script push se entrega al cliente dentro de la config (no en el HTML)
    // para que los suscriptores sin anuncios nunca lo carguen
    const configCliente = `<script>(function(){
        window.NEXUS_CONFIG = ${JSON.stringify({
            monetagDirectLink: CONFIG.monetagDirectLink,
            pushActivado: CONFIG.monetagPushActivado,
            pushScriptHtml: CONFIG.monetagPushActivado ? CONFIG.monetagPushScript : '',
            patreonUrl: CONFIG.patreonUrl,
            patreonOAuth: PATREON_OAUTH_ACTIVO,
            rutaMusica: musica.url || '/musica/fondo.mp3',
            musicaActiva: Boolean(musica.activa),
            volumenMusica: Number(musica.volumen || 0.5)
        })};
        window.ES_LOCAL = ${JSON.stringify(ES_LOCAL)};
        window.ES_RENDER = ${JSON.stringify(ES_RENDER)};
    })();</script>`;
    return html.replace('<!-- NEXUS_INYECCION -->', `${metaMonetag}\n${configCliente}`);
}

function enviarVista(res, archivo) {
    const ruta = path.join(__dirname, 'public', archivo);
    fs.readFile(ruta, 'utf8', (err, html) => {
        if (err) return res.status(500).send('Error cargando la vista.');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(inyectarConfiguracion(html));
    });
}

app.get('/', (req, res) => enviarVista(res, 'index.html'));
app.get('/admin', (req, res) => enviarVista(res, 'admin.html'));

// Cualquier otra ruta devuelve el portal
app.use((req, res) => {
    // Si la URL parece un archivo (tiene extension), es un 404 real, no la portada
    if (req.path.includes('.')) {
        return res.status(404).send('404 - Archivo no encontrado: ' + req.path);
    }
    enviarVista(res, 'index.html');
});

// ============================================================
//  ARRANQUE DEL SERVIDOR
// ============================================================
app.listen(PUERTO, () => {
    console.log(`[CYBER NEXUS] Servidor en linea en el puerto ${PUERTO}`);
    if ((process.env.ADMIN_PASS || '').trim() === '' && (process.env.ADMIN_PIN || '').trim() === '') {
        console.log('[CYBER NEXUS] AVISO: usando credenciales genericas de admin (admin / admin123). Define ADMIN_USER y ADMIN_PASS.');
    }
});
