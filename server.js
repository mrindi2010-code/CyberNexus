// ============================================================
//  CYBER NEXUS v3 - Servidor principal
//  Plantilla de portal de recursos con panel de administracion.
//  Creditos: ver src/creditos.js
// ============================================================
const express = require('express');
const fs = require('fs');
const path = require('path');
const config = require('./src/config');
const dbm = require('./src/db');
const { cabecerasSeguridad } = require('./src/seguridad');
const creditos = require('./src/creditos');

async function arrancar() {
    await dbm.iniciar();

    const publico = require('./src/rutas/publico');
    const admin = require('./src/rutas/admin');

    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', 1); // Render usa un proxy delante
    app.use(cabecerasSeguridad);
    // El limite general es pequeno; las rutas de subida y respaldo definen el suyo
    app.use((req, res, next) => {
        if (req.path === '/api/admin/media' || req.path === '/api/admin/respaldo' || req.path === '/api/admin/importar/contenido') return next();
        express.json({ limit: '200kb' })(req, res, next);
    });

    // Los .html no se sirven en crudo: pasan por las rutas que inyectan la configuracion
    const estaticos = express.static(path.join(__dirname, 'public'), { index: false, maxAge: '1h' });
    app.use((req, res, next) => (req.path.endsWith('.html') ? next() : estaticos(req, res, next)));
    app.get(['/index.html', '/admin.html'], (req, res) => res.redirect(301, req.path === '/admin.html' ? '/admin' : '/'));
    app.use(publico.router);
    app.use(admin.router);

    // ---------- Paginas (con la configuracion publica inyectada) ----------
    const plantillas = new Map();
    function pagina(archivo) {
        return (req, res) => {
            let html = plantillas.get(archivo);
            if (!html) {
                html = fs.readFileSync(path.join(__dirname, 'public', archivo), 'utf8');
                if (!config.esLocal) plantillas.set(archivo, html);
            }
            const datos = JSON.stringify(publico.configPublica()).replace(/</g, '\\u003c');
            const cfg = publico.configPublica().sitio;
            html = html
                .replace('<!-- NEXUS_CONFIG -->', `<script>window.NEXUS=${datos};</script>`)
                .replace(/\{\{NOMBRE_SITIO\}\}/g, escaparHtml(cfg.nombre))
                .replace(/\{\{ESLOGAN\}\}/g, escaparHtml(cfg.eslogan))
                .replace(/\{\{COLOR_PRIMARIO\}\}/g, cfg.colorPrimario)
                .replace(/\{\{COLOR_SECUNDARIO\}\}/g, cfg.colorSecundario)
                .replace(/\{\{CREDITOS_AUTOR\}\}/g, escaparHtml(creditos.autor))
                .replace(/\{\{CREDITOS_URL\}\}/g, escaparHtml(creditos.url));
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.send(html);
        };
    }

    app.get('/', pagina('index.html'));
    app.get('/admin', pagina('admin.html'));
    app.get(['/privacidad', '/privacidad.html'], pagina('privacidad.html'));
    app.get(['/terminos', '/terminos.html'], pagina('terminos.html'));
    app.get(['/dmca', '/dmca.html'], pagina('dmca.html'));
    app.get('/salud', (req, res) => res.json({ ok: true, almacen: dbm.info().tipo }));

    // API inexistente: 404 en JSON. Cualquier otra ruta: portada
    app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
    app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.includes('.')) return res.status(404).send('404 - No encontrado');
        pagina('index.html')(req, res, next);
    });

    // Errores no controlados: respuesta JSON limpia
    app.use((err, req, res, next) => {
        if (err.type === 'entity.too.large') return res.status(413).json({ error: 'El contenido enviado es demasiado grande.' });
        if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Datos con formato invalido.' });
        console.error('[ERROR]', req.method, req.path, err);
        res.status(500).json({ error: 'Error interno del servidor.' });
    });

    const servidor = app.listen(config.puerto, () => {
        console.log(`[CYBER NEXUS] En linea en el puerto ${config.puerto} | Almacen: ${dbm.info().descripcion}`);
        console.log(`[CYBER NEXUS] Plantilla ${creditos.plantilla} por ${creditos.autor} - ${creditos.url}`);
        dbm.info().avisos.forEach(a => console.warn('[AVISO]', a));
        if (!config.admin.claveDefinida) console.warn('[AVISO] Clave de admin por defecto (admin / admin123). Cambiala desde el panel o con ADMIN_PASS.');
    });

    // Al apagar (Render envia SIGTERM en cada despliegue) se guarda lo pendiente
    let cerrando = false;
    async function apagar(senal) {
        if (cerrando) return;
        cerrando = true;
        console.log(`[CYBER NEXUS] ${senal} recibido: guardando datos pendientes...`);
        servidor.close();
        try { await dbm.guardarAhora(); } catch (e) { console.error('[DATOS]', e.message); }
        process.exit(0);
    }
    process.on('SIGTERM', () => apagar('SIGTERM'));
    process.on('SIGINT', () => apagar('SIGINT'));
}

function escaparHtml(texto) {
    return String(texto || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

arrancar().catch(e => {
    console.error('[FATAL] No se pudo iniciar Cyber Nexus:', e.message);
    process.exit(1);
});
