// ============================================================
//  VINCULAR CUENTA DE GOOGLE   (npm run vincular-google)
//  Abre el permiso de Google en tu navegador y guarda el resultado
//  en .env. Opciones: --solo-drive  |  --solo-correo
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const config = require('../src/config');

const DRIVE = 'https://www.googleapis.com/auth/drive.file';
const GMAIL = 'https://www.googleapis.com/auth/gmail.send';

function guardarEnv(valores) {
    const ruta = path.join(config.RAIZ, '.env');
    const lineas = fs.existsSync(ruta) ? fs.readFileSync(ruta, 'utf8').split(/\r?\n/) : [];
    while (lineas.length && !lineas[lineas.length - 1].trim()) lineas.pop();
    for (const [clave, valor] of Object.entries(valores)) {
        const i = lineas.findIndex(l => new RegExp(`^\\s*${clave}\\s*=`).test(l));
        if (i === -1) lineas.push(`${clave}=${valor}`); else lineas[i] = `${clave}=${valor}`;
    }
    fs.writeFileSync(ruta, lineas.join('\n').replace(/\n*$/, '\n'));
}

function main() {
    const { clientId, clientSecret, tokenUrl } = config.google;
    if (!clientId || !clientSecret) {
        console.error('Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el archivo .env.');
        console.error('Mira el apartado "Guardar en Google Drive" del README para crearlos.');
        process.exit(1);
    }
    const args = process.argv.slice(2);
    const permisos = args.includes('--solo-drive') ? [DRIVE] : args.includes('--solo-correo') ? [GMAIL] : [DRIVE, GMAIL];
    const estado = crypto.randomBytes(16).toString('hex');
    const verificador = crypto.randomBytes(32).toString('base64url');
    let redireccion = '';

    const servidor = http.createServer(async (req, res) => {
        const url = new URL(req.url, redireccion);
        const responder = texto => { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' }); res.end(texto); };
        if (url.searchParams.get('state') !== estado) { res.writeHead(404); return res.end(); }
        const terminar = (mensaje, codigoSalida) => {
            responder(mensaje);
            console.log('\n' + mensaje);
            process.exitCode = codigoSalida;
            servidor.close();
        };
        const codigo = url.searchParams.get('code');
        if (!codigo) return terminar('No se concedio el permiso.', 1);
        try {
            const r = await fetch(tokenUrl, {
                method: 'POST',
                body: new URLSearchParams({
                    code: codigo, client_id: clientId, client_secret: clientSecret,
                    redirect_uri: redireccion, grant_type: 'authorization_code', code_verifier: verificador
                })
            });
            const datos = await r.json();
            if (!datos.refresh_token) return terminar('Google no devolvio el token: ' + (datos.error_description || datos.error || r.status), 1);
            const concedidos = String(datos.scope || '').split(' ');
            guardarEnv({ GOOGLE_REFRESH_TOKEN: datos.refresh_token, GOOGLE_GMAIL: String(concedidos.includes(GMAIL)) });
            const lineas = ['Cuenta vinculada. Los datos quedaron en el archivo .env (no lo compartas).'];
            if (concedidos.includes(DRIVE)) lineas.push('Drive: para guardar los datos alli pon STORAGE=drive y define DATA_KEY.');
            if (concedidos.includes(GMAIL)) lineas.push('Correo: ya puedes activar los codigos por correo en Panel > Cuenta admin.');
            const faltan = permisos.filter(p => !concedidos.includes(p));
            if (faltan.length) lineas.push('AVISO: no marcaste estos permisos: ' + faltan.join(', '));
            terminar(lineas.join('\n'), 0);
        } catch (e) {
            terminar('Error: ' + e.message, 1);
        }
    });

    servidor.listen(0, '127.0.0.1', () => {
        redireccion = `http://127.0.0.1:${servidor.address().port}`;
        const parametros = new URLSearchParams({
            client_id: clientId, redirect_uri: redireccion, response_type: 'code',
            scope: permisos.join(' '), access_type: 'offline', prompt: 'consent', state: estado,
            code_challenge: crypto.createHash('sha256').update(verificador).digest('base64url'),
            code_challenge_method: 'S256'
        });
        console.log('Abre esta direccion en el navegador de ESTE equipo y acepta el permiso:\n');
        console.log('https://accounts.google.com/o/oauth2/v2/auth?' + parametros + '\n');
        console.log('Esperando la respuesta de Google... (Ctrl+C para cancelar)');
    });
}

main();
