// ============================================================
//  ACCESO A GOOGLE (Drive y Gmail)
//  Canjea el refresh token de la cuenta vinculada por tokens de
//  acceso temporales. Se vincula con: npm run vincular-google
// ============================================================
const config = require('./config');

let cache = { token: '', expira: 0 };

async function tokenAcceso() {
    if (cache.token && cache.expira > Date.now()) return cache.token;
    const g = config.google;
    const r = await fetch(g.tokenUrl, {
        method: 'POST',
        body: new URLSearchParams({
            client_id: g.clientId,
            client_secret: g.clientSecret,
            refresh_token: g.refreshToken,
            grant_type: 'refresh_token'
        }),
        signal: AbortSignal.timeout(30000)
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok || !datos.access_token) {
        const e = new Error(`Google rechazo la cuenta vinculada: ${r.status} ${datos.error_description || datos.error || ''}. Vuelve a ejecutar "npm run vincular-google".`);
        // invalid_grant / invalid_client no se arreglan reintentando
        e.estado = r.status === 400 ? 401 : r.status;
        throw e;
    }
    cache = { token: datos.access_token, expira: Date.now() + (Number(datos.expires_in || 3600) - 60) * 1000 };
    return cache.token;
}

// fetch autenticado contra la API de Google; si el token caduco, lo renueva una vez
async function peticionGoogle(url, opciones = {}) {
    for (let intento = 0; ; intento++) {
        const r = await fetch(url, {
            ...opciones,
            headers: { ...(opciones.headers || {}), Authorization: `Bearer ${await tokenAcceso()}` },
            signal: AbortSignal.timeout(60000)
        });
        if (r.status !== 401 || intento > 0) return r;
        cache = { token: '', expira: 0 };
    }
}

async function errorGoogle(accion, r) {
    const datos = await r.json().catch(() => ({}));
    const e = new Error(`${accion}: ${r.status} ${(datos.error && datos.error.message) || 'sin detalle'}`);
    e.estado = r.status;
    return e;
}

module.exports = { peticionGoogle, errorGoogle };
