// ============================================================
//  VALIDACION Y LIMPIEZA DE ENTRADAS
// ============================================================

// Quita caracteres de control (excepto salto de linea y tabulador)
function texto(valor, max = 500) {
    return String(valor ?? '')
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim()
        .slice(0, max);
}

// Texto de una sola linea
function linea(valor, max = 200) {
    return texto(valor, max * 2).replace(/\s+/g, ' ').trim().slice(0, max);
}

// Solo URLs http(s). Cualquier otro esquema (javascript:, data:...) se rechaza
function urlHttp(valor) {
    const crudo = String(valor ?? '').trim();
    if (!crudo || crudo.length > 2048) return '';
    try {
        const url = new URL(crudo);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        if (!url.hostname) return '';
        return url.href;
    } catch (e) {
        return '';
    }
}

// Imagen: URL http(s) o ruta interna (/media/..., /musica/...)
function urlRecurso(valor) {
    const crudo = String(valor ?? '').trim();
    if (/^\/(media|musica|img)\/[A-Za-z0-9._\-\/]{1,200}$/.test(crudo) && !crudo.includes('..')) return crudo;
    return urlHttp(crudo);
}

function color(valor, defecto = '#00e5ff') {
    const v = String(valor ?? '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : defecto;
}

function icono(valor, defecto = 'fa-solid fa-folder') {
    const v = String(valor ?? '').trim().replace(/\s+/g, ' ');
    return /^fa-(solid|regular|brands) fa-[a-z0-9-]{1,40}$/.test(v) ? v : defecto;
}

function entero(valor, min, max, defecto) {
    const n = parseInt(valor, 10);
    if (Number.isNaN(n)) return defecto;
    return Math.min(max, Math.max(min, n));
}

function decimal(valor, min, max, defecto) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return defecto;
    return Math.min(max, Math.max(min, n));
}

function booleano(valor) {
    return valor === true || valor === 'true' || valor === 1 || valor === '1' || valor === 'on';
}

const REGEX_NOMBRE = /^[A-Za-z0-9_.-]{3,24}$/;

function nombreUsuario(valor) {
    const v = String(valor ?? '').trim();
    return REGEX_NOMBRE.test(v) ? v : '';
}

function idValido(valor) {
    return typeof valor === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(valor);
}

module.exports = { texto, linea, urlHttp, urlRecurso, color, icono, entero, decimal, booleano, nombreUsuario, idValido };
