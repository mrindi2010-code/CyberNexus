// ============================================================
//  SEGURIDAD: sesiones, limites de peticiones y cabeceras
// ============================================================
const { db, cambiar } = require('./db');
const { hashToken, tokenAleatorio } = require('./cifrado');

const DURACION_SESION_USUARIO = 30 * 24 * 60 * 60 * 1000; // 30 dias
const DURACION_SESION_ADMIN = 12 * 60 * 60 * 1000;        // 12 horas
const EN_LINEA_MS = 50 * 1000;                            // sin latido en 50s = desconectado

// ---------- Limitador de peticiones en memoria ----------
const cubetas = new Map();
setInterval(() => {
    const ahora = Date.now();
    for (const [clave, c] of cubetas) if (c.reinicio < ahora) cubetas.delete(clave);
}, 60000).unref();

function limitar(nombre, { max, ventanaMs, clave }) {
    return (req, res, next) => {
        const id = `${nombre}:${clave ? clave(req) : req.ip}`;
        const ahora = Date.now();
        let c = cubetas.get(id);
        if (!c || c.reinicio < ahora) {
            c = { cuenta: 0, reinicio: ahora + ventanaMs };
            cubetas.set(id, c);
        }
        c.cuenta++;
        if (c.cuenta > max) {
            res.setHeader('Retry-After', Math.ceil((c.reinicio - ahora) / 1000));
            return res.status(429).json({ error: 'Demasiados intentos. Espera un momento y vuelve a probar.' });
        }
        next();
    };
}

function cabecerasSeguridad(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
}

// ---------- Sesiones de usuarios (se guarda solo el hash del token) ----------
function crearSesionUsuario(usuario, dispositivoId) {
    const token = tokenAleatorio();
    usuario.sesiones = (usuario.sesiones || [])
        .filter(s => Date.now() - new Date(s.creada).getTime() < DURACION_SESION_USUARIO)
        .slice(-4);
    usuario.sesiones.push({ h: hashToken(token), creada: new Date().toISOString(), disp: String(dispositivoId || '').slice(0, 80) });
    return token;
}

function tokenDe(req) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return String(req.headers['x-user-token'] || '');
}

function usuarioPorToken(token) {
    if (!token) return null;
    const h = hashToken(token);
    const ahora = Date.now();
    for (const u of db().usuarios) {
        const s = u.sesiones.find(x => x.h === h);
        if (s) {
            if (ahora - new Date(s.creada).getTime() > DURACION_SESION_USUARIO) return null;
            return u;
        }
    }
    return null;
}

function cerrarSesionUsuario(usuario, token) {
    const h = hashToken(token);
    const antes = usuario.sesiones.length;
    usuario.sesiones = usuario.sesiones.filter(s => s.h !== h);
    if (usuario.sesiones.length !== antes) cambiar();
}

function dispositivoDe(req) {
    return String(req.headers['x-device-id'] || '').slice(0, 80);
}

function baneoDispositivo(dispositivoId) {
    if (!dispositivoId) return null;
    return db().baneados.find(b => b.dispositivoId === dispositivoId) || null;
}

function respuestaBaneo(res, motivo) {
    return res.status(403).json({ error: motivo, baneado: true, motivo });
}

// Middleware: bloquea dispositivos baneados
function bloquearBaneados(req, res, next) {
    const ban = baneoDispositivo(dispositivoDe(req));
    if (ban) return respuestaBaneo(res, ban.motivo);
    next();
}

// Middleware: exige usuario con sesion valida y no baneado
function requiereUsuario(req, res, next) {
    const ban = baneoDispositivo(dispositivoDe(req));
    if (ban) return respuestaBaneo(res, ban.motivo);
    const usuario = usuarioPorToken(tokenDe(req));
    if (!usuario) return res.status(401).json({ error: 'Inicia sesion para continuar.' });
    if (usuario.baneado) return respuestaBaneo(res, usuario.motivoBaneo || 'Cuenta suspendida por la administracion.');
    req.usuario = usuario;
    marcarEnLinea(usuario);
    next();
}

// Middleware: adjunta el usuario si hay sesion, pero no la exige
function usuarioOpcional(req, res, next) {
    const usuario = usuarioPorToken(tokenDe(req));
    if (usuario && !usuario.baneado) req.usuario = usuario;
    next();
}

// ---------- Presencia (solo en memoria, no se guarda) ----------
const ultimaActividad = new Map();

function marcarEnLinea(usuario) {
    ultimaActividad.set(usuario.id, Date.now());
}

function estaEnLinea(usuario) {
    const t = ultimaActividad.get(usuario.id);
    return Boolean(t && Date.now() - t < EN_LINEA_MS && usuario.sesiones.length);
}

function marcarDesconectado(usuario) {
    ultimaActividad.delete(usuario.id);
}

function vistoPorUltimaVez(usuario) {
    const t = ultimaActividad.get(usuario.id);
    return t ? new Date(t).toISOString() : usuario.ultimaConexion;
}

// ---------- Sesiones del administrador (solo en memoria) ----------
const sesionesAdmin = new Map();

function crearSesionAdmin() {
    const token = tokenAleatorio();
    sesionesAdmin.set(hashToken(token), Date.now() + DURACION_SESION_ADMIN);
    return token;
}

function cerrarSesionAdmin(token) {
    sesionesAdmin.delete(hashToken(token));
}

function cerrarTodasSesionesAdmin() {
    sesionesAdmin.clear();
}

function cerrarOtrasSesionesAdmin(token) {
    const actual = hashToken(token);
    for (const h of sesionesAdmin.keys()) if (h !== actual) sesionesAdmin.delete(h);
}

function requiereAdmin(req, res, next) {
    const token = tokenDe(req);
    const h = hashToken(token);
    const expira = token ? sesionesAdmin.get(h) : 0;
    if (!expira || expira < Date.now()) {
        if (expira) sesionesAdmin.delete(h);
        return res.status(401).json({ error: 'Sesion de administrador expirada. Vuelve a entrar.', adminExpirado: true });
    }
    req.tokenAdmin = token;
    next();
}

module.exports = {
    limitar, cabecerasSeguridad,
    crearSesionUsuario, usuarioPorToken, cerrarSesionUsuario, tokenDe, dispositivoDe,
    baneoDispositivo, bloquearBaneados, requiereUsuario, usuarioOpcional,
    marcarEnLinea, estaEnLinea, marcarDesconectado, vistoPorUltimaVez,
    crearSesionAdmin, cerrarSesionAdmin, cerrarTodasSesionesAdmin, cerrarOtrasSesionesAdmin, requiereAdmin
};
