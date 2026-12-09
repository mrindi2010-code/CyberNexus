// ============================================================
//  PATREON: donaciones / suscripciones
//  - Boton de donar (URL de tu pagina de Patreon)
//  - OAuth para que cada usuario vincule su cuenta y reciba su nivel
//  - Lectura de los tiers de tu campana con el token de creador
// ============================================================
const config = require('./config');
const { db, cambiar } = require('./db');
const { normalizarTier } = require('./modelo');

const API = config.patreonApi;
const REVALIDAR_CADA = 12 * 60 * 60 * 1000;   // 12 h
const CADUCA_SIN_VERIFICAR = 35 * 24 * 60 * 60 * 1000; // 35 dias

function credenciales() {
    const p = db().config.patreon;
    const e = config.patreonEnv;
    return {
        url: p.url || e.url,
        clientId: p.clientId || e.clientId,
        clientSecret: p.clientSecret || e.clientSecret,
        creatorToken: p.creatorToken || e.creatorToken
    };
}

function oauthActivo() {
    const c = credenciales();
    return Boolean(c.clientId && c.clientSecret);
}

function urlCallback(req) {
    const base = config.urlPublica || `${req.protocol}://${req.get('host')}`;
    return `${base}/api/patreon/callback`;
}

async function api(ruta, token) {
    const r = await fetch(API + ruta, {
        headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'cyber-nexus' },
        signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) {
        const e = new Error(`Patreon respondio ${r.status}`);
        e.estado = r.status;
        throw e;
    }
    return r.json();
}

async function token(parametros) {
    const c = credenciales();
    const r = await fetch(API + '/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'cyber-nexus' },
        body: new URLSearchParams({ ...parametros, client_id: c.clientId, client_secret: c.clientSecret }),
        signal: AbortSignal.timeout(15000)
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok || !datos.access_token) throw new Error('Patreon no entrego un token valido.');
    return datos;
}

function urlAutorizacion(state, redirect) {
    const params = new URLSearchParams({
        response_type: 'code',
        client_id: credenciales().clientId,
        redirect_uri: redirect,
        scope: 'identity identity.memberships',
        state
    });
    return 'https://www.patreon.com/oauth2/authorize?' + params.toString();
}

const canjearCodigo = (code, redirect) => token({ grant_type: 'authorization_code', code, redirect_uri: redirect });
const renovar = (refresh) => token({ grant_type: 'refresh_token', refresh_token: refresh });

// Nivel segun tus tiers (ordenados por precio: el mas barato es nivel 1)
function nivelPorTier(idsTier, montoCentavos) {
    const tiers = db().config.patreon.tiers;
    let nivel = 0;
    let nombre = '';
    for (const t of tiers) {
        if (idsTier.includes(t.id) && t.nivel > nivel) { nivel = t.nivel; nombre = t.nombre; }
    }
    if (!nivel && tiers.length && montoCentavos > 0) {
        for (const t of tiers) {
            if (Math.round(t.precio * 100) <= montoCentavos && t.nivel > nivel) { nivel = t.nivel; nombre = t.nombre; }
        }
    }
    if (!nivel && !tiers.length && montoCentavos > 0) {
        nivel = montoCentavos >= 1000 ? 3 : montoCentavos >= 500 ? 2 : 1;
    }
    return { nivel, nombre };
}

// Consulta la membresia del usuario en TU campana
async function consultarMiembro(accessToken) {
    const ruta = '/api/oauth2/v2/identity'
        + '?include=memberships.currently_entitled_tiers,memberships.campaign'
        + '&fields%5Bmember%5D=patron_status,currently_entitled_amount_cents'
        + '&fields%5Btier%5D=title,amount_cents';
    const datos = await api(ruta, accessToken);
    const incluidos = datos.included || [];
    const campana = db().config.patreon.campanaId;
    const miembros = incluidos.filter(m => m.type === 'member').filter(m => {
        const c = m.relationships && m.relationships.campaign && m.relationships.campaign.data;
        return !campana || !c || String(c.id) === String(campana);
    });
    const activo = miembros.find(m => m.attributes && m.attributes.patron_status === 'active_patron');
    let nivel = 0;
    let tierNombre = '';
    if (activo) {
        const ids = ((activo.relationships && activo.relationships.currently_entitled_tiers
            && activo.relationships.currently_entitled_tiers.data) || []).map(t => String(t.id));
        const r = nivelPorTier(ids, activo.attributes.currently_entitled_amount_cents || 0);
        nivel = Math.max(1, r.nivel);
        tierNombre = r.nombre;
    }
    return { patreonId: datos.data && datos.data.id ? String(datos.data.id) : '', activo: Boolean(activo), nivel, tierNombre };
}

// Actualiza los tiers de tu campana usando el token de creador
async function actualizarTiers() {
    const c = credenciales();
    if (!c.creatorToken) throw new Error('Falta el token de creador de Patreon (Creator Access Token).');
    const identidad = await api('/api/oauth2/v2/identity?include=campaigns&fields%5Bcampaign%5D=url,vanity,creation_name', c.creatorToken);
    const campana = (identidad.included || []).find(x => x.type === 'campaign');
    if (!campana) throw new Error('Tu cuenta de Patreon no tiene una campana de creador.');
    const datos = await api(`/api/oauth2/v2/campaigns/${campana.id}?include=tiers`
        + '&fields%5Btier%5D=title,amount_cents,description,image_url,url,published', c.creatorToken);
    const tiers = (datos.included || [])
        .filter(t => t.type === 'tier' && t.attributes && t.attributes.published !== false && (t.attributes.amount_cents || 0) > 0)
        .sort((a, b) => (a.attributes.amount_cents || 0) - (b.attributes.amount_cents || 0))
        .map((t, i) => normalizarTier({
            id: t.id,
            nivel: i + 1,
            nombre: t.attributes.title,
            precio: (t.attributes.amount_cents || 0) / 100,
            descripcion: t.attributes.description,
            imagen: t.attributes.image_url,
            url: t.attributes.url ? (t.attributes.url.startsWith('http') ? t.attributes.url : 'https://www.patreon.com' + t.attributes.url) : ''
        }));
    const p = db().config.patreon;
    p.campanaId = String(campana.id);
    p.tiers = tiers;
    p.tiersActualizados = new Date().toISOString();
    if (!p.url && campana.attributes && campana.attributes.url) p.url = campana.attributes.url;
    cambiar();
    return tiers;
}

function aplicarResultado(usuario, tokens, resultado) {
    usuario.patreon = {
        id: resultado.patreonId || (usuario.patreon && usuario.patreon.id) || '',
        access: tokens.access_token,
        refresh: tokens.refresh_token || (usuario.patreon && usuario.patreon.refresh) || '',
        nivel: resultado.nivel,
        activo: resultado.activo,
        tierNombre: resultado.tierNombre || '',
        verificadoEn: new Date().toISOString()
    };
    cambiar();
}

// Revalida en segundo plano (como mucho cada 12 h por usuario)
const revalidando = new Set();
function revalidarSiToca(usuario) {
    const p = usuario.patreon;
    if (!p || !p.refresh || !oauthActivo() || revalidando.has(usuario.id)) return;
    const ultima = p.verificadoEn ? new Date(p.verificadoEn).getTime() : 0;
    if (Date.now() - ultima < REVALIDAR_CADA) return;
    revalidando.add(usuario.id);
    (async () => {
        try {
            const tokens = await renovar(p.refresh);
            const resultado = await consultarMiembro(tokens.access_token);
            aplicarResultado(usuario, tokens, resultado);
        } catch (e) {
            console.error('[PATREON] No se pudo revalidar a', usuario.nombre, e.message);
        } finally {
            revalidando.delete(usuario.id);
        }
    })();
}

// Nivel efectivo: el mayor entre Patreon (si sigue vigente) y el asignado por el admin
function nivelUsuario(usuario) {
    if (!usuario || usuario.baneado) return 0;
    let nivelPatreon = 0;
    const p = usuario.patreon;
    if (p && p.activo) {
        const verificado = p.verificadoEn ? new Date(p.verificadoEn).getTime() : 0;
        if (Date.now() - verificado < CADUCA_SIN_VERIFICAR) nivelPatreon = p.nivel || 1;
    }
    return Math.max(nivelPatreon, usuario.nivelManual || 0);
}

function sinAnuncios(usuario) {
    return Boolean(usuario && (usuario.sinAnunciosForzado || nivelUsuario(usuario) >= 1));
}

// Nombres de los niveles para mostrar (tiers reales o genericos)
function nombresNiveles() {
    const tiers = db().config.patreon.tiers;
    const mapa = { 0: 'Libre' };
    if (tiers.length) tiers.forEach(t => { mapa[t.nivel] = t.nombre; });
    else for (let i = 1; i <= 5; i++) mapa[i] = 'Nivel ' + i;
    return mapa;
}

module.exports = {
    credenciales, oauthActivo, urlCallback, urlAutorizacion, canjearCodigo, consultarMiembro,
    actualizarTiers, aplicarResultado, revalidarSiToca, nivelUsuario, sinAnuncios, nombresNiveles
};
