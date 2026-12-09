// ============================================================
//  CODIGOS TOTP (RFC 6238) para apps de autenticacion:
//  Google Authenticator, Microsoft Authenticator, Authy, etc.
// ============================================================
const crypto = require('crypto');

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIODO = 30;

function base32(buffer) {
    let bits = 0;
    let valor = 0;
    let salida = '';
    for (const byte of buffer) {
        valor = ((valor << 8) | byte) & 0xffff;
        bits += 8;
        while (bits >= 5) {
            salida += ALFABETO[(valor >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
    return salida;
}

function desdeBase32(texto) {
    let bits = 0;
    let valor = 0;
    const bytes = [];
    for (const c of String(texto).toUpperCase()) {
        const i = ALFABETO.indexOf(c);
        if (i === -1) continue;
        valor = ((valor << 5) | i) & 0xffff;
        bits += 5;
        if (bits >= 8) {
            bytes.push((valor >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(bytes);
}

const nuevoSecreto = () => base32(crypto.randomBytes(20));
const pasoActual = (ahora = Date.now()) => Math.floor(ahora / 1000 / PERIODO);

function codigo(secreto, paso = pasoActual()) {
    const contador = Buffer.alloc(8);
    contador.writeBigUInt64BE(BigInt(paso));
    const h = crypto.createHmac('sha1', desdeBase32(secreto)).update(contador).digest();
    const desplazamiento = h[h.length - 1] & 0x0f;
    const numero = (h.readUInt32BE(desplazamiento) & 0x7fffffff) % 1000000;
    return String(numero).padStart(6, '0');
}

// Devuelve el paso que coincide (o null). Admite 30 s de desfase de reloj
// y rechaza codigos ya usados (paso <= ultimoPaso).
function verificar(secreto, valor, ultimoPaso = 0) {
    const limpio = String(valor || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(limpio)) return null;
    const actual = pasoActual();
    for (const paso of [actual, actual - 1, actual + 1]) {
        if (paso > ultimoPaso && crypto.timingSafeEqual(Buffer.from(codigo(secreto, paso)), Buffer.from(limpio))) return paso;
    }
    return null;
}

function uri(secreto, cuenta, emisor) {
    const e = encodeURIComponent(emisor);
    return `otpauth://totp/${e}:${encodeURIComponent(cuenta)}?secret=${secreto}&issuer=${e}&algorithm=SHA1&digits=6&period=${PERIODO}`;
}

module.exports = { nuevoSecreto, codigo, pasoActual, verificar, uri };
