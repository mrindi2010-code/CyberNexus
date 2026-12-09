// ============================================================
//  CONFIGURACION POR VARIABLES DE ENTORNO
//  En Render se definen en "Environment"; en local, en un archivo .env
// ============================================================
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');

// Cargador minimo de .env (solo para uso local; no pisa variables ya definidas)
(function cargarEnv() {
    const ruta = path.join(RAIZ, '.env');
    if (!fs.existsSync(ruta)) return;
    for (const linea of fs.readFileSync(ruta, 'utf8').split(/\r?\n/)) {
        const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!m || process.env[m[1]] !== undefined) continue;
        let valor = m[2];
        if (/^(['"]).*\1$/.test(valor)) valor = valor.slice(1, -1);
        process.env[m[1]] = valor;
    }
})();

const env = (clave, defecto = '') => String(process.env[clave] ?? defecto).trim();

const ES_RENDER = env('RENDER') === 'true' || !!env('RENDER_EXTERNAL_URL') || !!env('RENDER_SERVICE_ID');

const github = {
    owner: env('GITHUB_OWNER'),
    repo: env('GITHUB_REPO'),
    branch: env('GITHUB_BRANCH'),
    token: env('GITHUB_TOKEN'),
    carpeta: env('GITHUB_DATA_DIR', 'nexus-data').replace(/^\/+|\/+$/g, ''),
    api: env('GITHUB_API_URL', 'https://api.github.com').replace(/\/$/, '')
};
const githubConfigurado = Boolean(github.owner && github.repo && github.token);

// Cuenta de Google vinculada (Drive y/o Gmail): npm run vincular-google
const google = {
    clientId: env('GOOGLE_CLIENT_ID'),
    clientSecret: env('GOOGLE_CLIENT_SECRET'),
    refreshToken: env('GOOGLE_REFRESH_TOKEN'),
    carpeta: env('GOOGLE_DRIVE_FOLDER') || 'nexus-data',
    api: (env('GOOGLE_API_URL') || 'https://www.googleapis.com').replace(/\/$/, ''),
    tokenUrl: env('GOOGLE_TOKEN_URL') || 'https://oauth2.googleapis.com/token'
};
google.vinculado = Boolean(google.clientId && google.clientSecret && google.refreshToken);

// Drive solo se usa si se pide con STORAGE=drive: vincular Google para el
// correo no debe mover los datos de sitio
const pedido = env('STORAGE').toLowerCase();
const tipoAlmacen = ['local', 'github', 'drive'].includes(pedido) ? pedido : (githubConfigurado ? 'github' : 'local');

module.exports = {
    RAIZ,
    puerto: Number(env('PORT', '3000')) || 3000,
    esRender: ES_RENDER,
    esLocal: !ES_RENDER,
    // Clave maestra de cifrado de la base de datos
    claveDatos: env('DATA_KEY'),
    // Credenciales iniciales del admin (despues se pueden cambiar desde el panel)
    admin: {
        usuario: env('ADMIN_USER', 'admin') || 'admin',
        clave: env('ADMIN_PASS') || env('ADMIN_PIN') || 'admin123',
        claveDefinida: Boolean(env('ADMIN_PASS') || env('ADMIN_PIN'))
    },
    pinRegistroInicial: env('PIN_REGISTRO') || env('PORTAL_PIN') || '',
    urlPublica: (env('PUBLIC_URL') || env('RENDER_EXTERNAL_URL')).replace(/\/$/, ''),
    google,
    correo: {
        usuario: env('GMAIL_USER'),
        // Google muestra la contrasena de aplicacion con espacios
        clave: env('GMAIL_APP_PASSWORD').replace(/\s/g, ''),
        apiGmail: env('GOOGLE_GMAIL') === 'true',
        servidor: env('SMTP_HOST') || 'smtp.gmail.com',
        puerto: Number(env('SMTP_PORT')) || 465
    },
    almacen: {
        // STORAGE=local | github | drive. Sin indicarlo: github si hay credenciales, si no local
        tipo: tipoAlmacen,
        githubConfigurado,
        github,
        dirLocal: path.resolve(env('DATA_DIR') || path.join(RAIZ, 'datos'))
    },
    // Valores de respaldo para Patreon (el panel admin tiene prioridad)
    patreonEnv: {
        url: env('PATREON_URL'),
        clientId: env('PATREON_CLIENT_ID'),
        clientSecret: env('PATREON_CLIENT_SECRET'),
        creatorToken: env('PATREON_CREATOR_ACCESS_TOKEN')
    },
    patreonApi: env('PATREON_API_URL', 'https://www.patreon.com').replace(/\/$/, '')
};
