// ============================================================
//  CIFRADO Y HASH
//  - Datos: AES-256-GCM con una clave derivada de DATA_KEY (scrypt)
//  - Claves de usuarios/admin/PIN: hash scrypt con sal (irreversible)
//  - Tokens de sesion: solo se guarda su SHA-256
// ============================================================
const crypto = require('crypto');
const { promisify } = require('util');

const scryptAsync = promisify(crypto.scrypt);
const FORMATO = 'cybernexus-enc';

function derivarClave(secreto) {
    return crypto.scryptSync(String(secreto), 'cyber-nexus:datos:v1', 32);
}

function huella(clave) {
    return crypto.createHash('sha256').update(clave).digest('hex').slice(0, 12);
}

// Devuelve un Buffer con un sobre JSON cifrado
function cifrar(datos, clave) {
    const iv = crypto.randomBytes(12);
    const cifrador = crypto.createCipheriv('aes-256-gcm', clave, iv);
    const plano = Buffer.isBuffer(datos) ? datos : Buffer.from(String(datos), 'utf8');
    const cifrado = Buffer.concat([cifrador.update(plano), cifrador.final()]);
    return Buffer.from(JSON.stringify({
        formato: FORMATO,
        v: 1,
        alg: 'aes-256-gcm',
        clave: huella(clave),
        iv: iv.toString('base64'),
        tag: cifrador.getAuthTag().toString('base64'),
        datos: cifrado.toString('base64')
    }));
}

function esSobreCifrado(buffer) {
    try {
        const sobre = JSON.parse(buffer.toString('utf8'));
        return sobre && sobre.formato === FORMATO;
    } catch (e) {
        return false;
    }
}

function descifrar(buffer, clave) {
    const sobre = JSON.parse(buffer.toString('utf8'));
    if (!sobre || sobre.formato !== FORMATO) throw new Error('El archivo no tiene formato cifrado de Cyber Nexus.');
    if (sobre.clave && sobre.clave !== huella(clave)) {
        throw new Error('La clave DATA_KEY no coincide con la usada para cifrar estos datos.');
    }
    const descifrador = crypto.createDecipheriv('aes-256-gcm', clave, Buffer.from(sobre.iv, 'base64'));
    descifrador.setAuthTag(Buffer.from(sobre.tag, 'base64'));
    return Buffer.concat([descifrador.update(Buffer.from(sobre.datos, 'base64')), descifrador.final()]);
}

// ---------- Hash de claves (formato compatible con la version anterior) ----------
// "scrypt:<sal hex>:<hash hex>"
async function hashClave(plana) {
    const sal = crypto.randomBytes(16).toString('hex');
    const hash = await scryptAsync(String(plana), sal, 64);
    return `scrypt:${sal}:${hash.toString('hex')}`;
}

function hashClaveSync(plana) {
    const sal = crypto.randomBytes(16).toString('hex');
    return `scrypt:${sal}:${crypto.scryptSync(String(plana), sal, 64).toString('hex')}`;
}

function esHash(valor) {
    return typeof valor === 'string' && /^scrypt:[0-9a-f]+:[0-9a-f]+$/.test(valor);
}

async function verificarClave(plana, guardada) {
    if (!esHash(guardada)) return false;
    const [, sal, hashHex] = guardada.split(':');
    const esperado = Buffer.from(hashHex, 'hex');
    const calculado = await scryptAsync(String(plana), sal, esperado.length);
    return crypto.timingSafeEqual(calculado, esperado);
}

function tokenAleatorio(bytes = 32) {
    return crypto.randomBytes(bytes).toString('base64url');
}

function hashToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function idCorto() {
    return crypto.randomBytes(6).toString('base64url');
}

function igualSeguro(a, b) {
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

module.exports = {
    derivarClave, huella, cifrar, descifrar, esSobreCifrado,
    hashClave, hashClaveSync, esHash, verificarClave,
    tokenAleatorio, hashToken, idCorto, igualSeguro
};
