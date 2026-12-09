// ============================================================
//  MIGRACION DESDE VERSIONES ANTERIORES (archivos JSON en texto plano)
//  Convierte los datos viejos al formato nuevo y hashea las claves.
// ============================================================
const fs = require('fs');
const path = require('path');
const modelo = require('./modelo');
const { esHash, hashClaveSync, idCorto } = require('./cifrado');

const ARCHIVOS_V2 = {
    usuarios: 'usuarios.json',
    contenido: 'contenido.json',
    comentarios: 'comentarios.json',
    baneados: 'dispositivos_baneados.json',
    estadisticas: 'estadisticas.json',
    configuracion: 'configuracion.json',
    solicitudes: 'solicitudes.json',
    cloudvms: 'cloudvms.json'
};
const ARCHIVOS_V1 = {
    usuarios: 'usuarios.json',
    contenido: 'categories.json',
    comentarios: 'transmissions.json',
    baneados: 'banned_devices.json'
};

function leerJson(ruta) {
    try {
        if (fs.existsSync(ruta)) return JSON.parse(fs.readFileSync(ruta, 'utf8'));
    } catch (e) {
        console.error('[MIGRACION] No se pudo leer', ruta, e.message);
    }
    return undefined;
}

// Busca archivos viejos en datos/ (v2) y en la raiz (v1)
function buscarArchivosLegado(dirDatos, raiz) {
    const crudo = {};
    const encontrados = [];
    for (const [clave, archivo] of Object.entries(ARCHIVOS_V2)) {
        const ruta = path.join(dirDatos, archivo);
        const valor = leerJson(ruta);
        if (valor !== undefined) { crudo[clave] = valor; encontrados.push(ruta); }
    }
    for (const [clave, archivo] of Object.entries(ARCHIVOS_V1)) {
        if (crudo[clave] !== undefined) continue;
        const ruta = path.join(raiz, archivo);
        const valor = leerJson(ruta);
        if (valor !== undefined) { crudo[clave] = valor; encontrados.push(ruta); }
    }
    return encontrados.length ? { crudo, archivos: encontrados } : null;
}

function claveAHash(clave) {
    const c = String(clave || '');
    if (!c) return '';
    return esHash(c) ? c : hashClaveSync(c);
}

// Convierte un objeto con el formato viejo (exportacion o archivos) a una DB nueva
function convertirLegado(crudo) {
    const db = modelo.nuevaDB();

    // Categorias y enlaces (los enlaces viejos referencian categorias por NOMBRE)
    const contenido = crudo.contenido || crudo.data || {};
    const catsViejas = contenido.categorias || contenido.categories || [];
    const idPorNombre = new Map();
    db.categorias = catsViejas.map(c => {
        const cat = modelo.normalizarCategoria({
            nombre: c.nombre ?? c.name, icono: c.icono ?? c.icon, color: c.color, sensible: c.sensible
        });
        idPorNombre.set(String(c.nombre ?? c.name ?? '').trim(), cat.id);
        return cat;
    });
    const enlacesViejos = contenido.enlaces || contenido.links || [];
    db.enlaces = enlacesViejos.map(l => {
        const nombres = Array.isArray(l.categorias) ? l.categorias
            : (l.categoria ? [l.categoria] : (l.category ? [l.category] : []));
        const usarCat = l.usarColorCategoria ?? l.useCatColor;
        const enc = l.encuadreImagen || {};
        return modelo.normalizarEnlace({
            titulo: l.titulo ?? l.title,
            url: l.url,
            imagen: l.vistaPrevia ?? l.preview,
            descripcion: l.descripcion ?? l.desc,
            categorias: nombres.map(n => idPorNombre.get(String(n).trim())).filter(Boolean),
            tier: l.tierRequerido ?? l.tier ?? (l.premium ? 1 : 0),
            destacado: l.premium,
            color: usarCat ? '' : (l.colorPersonalizado || l.customColor || ''),
            encuadre: { x: enc.x, y: enc.y, ajuste: enc.ajuste },
            autor: l.autor || l.author,
            creadoEn: l.creadoEn || l.createdAt
        });
    }).filter(l => l.titulo && l.url);

    // Usuarios: las claves en texto plano se convierten a hash
    const usuariosViejos = Array.isArray(crudo.usuarios || crudo.users) ? (crudo.usuarios || crudo.users) : [];
    const idPorNombreUsuario = new Map();
    db.usuarios = usuariosViejos.map(u => {
        const nombre = String(u.nombre ?? u.nick ?? '').trim();
        const baneado = Boolean(u.baneado ?? u.banned);
        const token = u.patreonAccessToken || '';
        const usuario = modelo.normalizarUsuario({
            nombre,
            claveHash: claveAHash(u.claveHash || u.clave || u.key),
            dispositivoId: u.dispositivoId || u.deviceId,
            baneado,
            motivoBaneo: u.motivoBaneo || u.banReason || '',
            sinAnunciosForzado: u.sinAnunciosForzado ?? u.forceNoAds,
            patreon: (u.patreonId || token) ? {
                id: u.patreonId, access: token, refresh: u.patreonRefreshToken,
                nivel: u.nivelPatreon ?? u.patreonLevel, activo: (u.nivelPatreon || 0) > 0,
                verificadoEn: u.patreonVerificadoEn
            } : null,
            fotoPerfil: u.fotoPerfil || u.avatar,
            creadoEn: u.creadoEn || u.createdAt
        });
        idPorNombreUsuario.set(nombre.toLowerCase(), usuario.id);
        return usuario;
    }).filter(u => u.nombre);

    const comentariosViejos = Array.isArray(crudo.comentarios || crudo.feedback) ? (crudo.comentarios || crudo.feedback) : [];
    db.comentarios = comentariosViejos.map(c => {
        const autor = String(c.autor ?? c.nick ?? '').trim();
        return modelo.normalizarComentario({
            id: idCorto(), autor, usuarioId: idPorNombreUsuario.get(autor.toLowerCase()) || '',
            texto: c.texto ?? c.text, fecha: c.fecha || c.date, editadoEn: c.editadoEn || c.editedAt
        });
    }).filter(c => c.texto);

    const baneadosViejos = Array.isArray(crudo.baneados || crudo.bans) ? (crudo.baneados || crudo.bans) : [];
    db.baneados = baneadosViejos.map(b => typeof b === 'string'
        ? modelo.normalizarBaneado({ dispositivoId: b })
        : modelo.normalizarBaneado({ dispositivoId: b.dispositivoId || b.deviceId, nombre: b.nombre || b.nick, motivo: b.motivo || b.reason, fecha: b.fecha || b.date })
    ).filter(b => b.dispositivoId);

    if (Array.isArray(crudo.solicitudes)) {
        db.solicitudes = crudo.solicitudes.map(s => modelo.normalizarSolicitud({
            ...s, id: idCorto(), usuarioId: idPorNombreUsuario.get(String(s.autor || '').toLowerCase()) || ''
        }));
    }

    if (Array.isArray(crudo.cloudvms)) {
        db.servidores = crudo.cloudvms.map(s => modelo.normalizarServidor({
            nombre: s.nombre, tipo: s.tipo, host: s.ip, puerto: s.puerto, usuario: s.usuario,
            secreto: s.clave, panel: s.urlPanel, region: s.region,
            notas: [s.notas, s.keyPair ? 'Key pair: ' + s.keyPair : ''].filter(Boolean).join('\n'), activo: s.activa
        }));
    }

    if (crudo.estadisticas && typeof crudo.estadisticas === 'object') {
        db.stats = {
            clicsPorDia: crudo.estadisticas.clicsPorDia || {},
            clicsPorHora: crudo.estadisticas.clicsPorHora || {},
            clicsTotales: Number(crudo.estadisticas.clicsTotales) || 0,
            desde: crudo.estadisticas.desplegadoEn || db.stats.desde
        };
    }

    const cfg = crudo.configuracion;
    if (cfg && typeof cfg === 'object') {
        if (cfg.musica) db.config.musica = { ...db.config.musica, ...cfg.musica };
        if (cfg.anuncios) {
            db.config.anuncios = {
                ...db.config.anuncios,
                bannerScript: cfg.anuncios.bannerScript || '',
                bannerImagen: cfg.anuncios.bannerUrl || '',
                bannerLink: cfg.anuncios.bannerLink || '',
                directLink: cfg.anuncios.directLink || ''
            };
        }
        if (cfg.nombreSitio) db.config.sitio.nombre = cfg.nombreSitio;
        if (cfg.descripcionSitio) db.config.sitio.eslogan = cfg.descripcionSitio;
        if (Array.isArray(cfg.patreonTiersCache)) db.config.patreon.tiers = cfg.patreonTiersCache;
    }

    return modelo.normalizarDB(db);
}

module.exports = { buscarArchivosLegado, convertirLegado };
