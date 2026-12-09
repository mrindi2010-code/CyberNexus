// ============================================================
//  ENVIO DE CORREO CON GMAIL (codigos de verificacion)
//  Dos formas:
//   - Contrasena de aplicacion (SMTP): GMAIL_USER + GMAIL_APP_PASSWORD
//   - Cuenta Google vinculada (API HTTPS): funciona en Render gratuito,
//     que bloquea los puertos SMTP
// ============================================================
const nodemailer = require('nodemailer');
const config = require('./config');
const { peticionGoogle, errorGoogle } = require('./google');

function metodoEnvio() {
    const c = config.correo;
    if (c.usuario && c.clave) return 'smtp';
    if (c.apiGmail && config.google.vinculado) return 'api';
    return '';
}

async function enviarCorreo(para, asunto, texto) {
    const metodo = metodoEnvio();
    if (!metodo) throw new Error('El envio de correo no esta configurado.');
    if (metodo === 'smtp') {
        const c = config.correo;
        const transporte = nodemailer.createTransport({
            host: c.servidor,
            port: c.puerto,
            secure: c.puerto === 465,
            // Solo un servidor local de pruebas puede ir sin cifrado
            requireTLS: c.puerto !== 465 && c.servidor !== '127.0.0.1',
            ignoreTLS: c.servidor === '127.0.0.1',
            auth: { user: c.usuario, pass: c.clave },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000
        });
        await transporte.sendMail({ from: c.usuario, to: para, subject: asunto, text: texto });
        return;
    }
    const mensaje = [
        `To: ${para}`,
        `Subject: =?UTF-8?B?${Buffer.from(asunto).toString('base64')}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from(texto).toString('base64')
    ].join('\r\n');
    const r = await peticionGoogle(`${config.google.api}/gmail/v1/users/me/messages/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: Buffer.from(mensaje).toString('base64url') })
    });
    if (!r.ok) throw await errorGoogle('Gmail enviar', r);
}

module.exports = { metodoEnvio, enviarCorreo };
