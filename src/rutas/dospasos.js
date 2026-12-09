// ============================================================
//  VERIFICACION EN 2 PASOS DEL ADMINISTRADOR
//  Metodos: app de autenticacion (TOTP) o codigo por correo.
//  Incluye codigos de respaldo de un solo uso.
// ============================================================
const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const dbm = require('../db');
const cifrado = require('../cifrado');
const totp = require('../totp');
const correo = require('../correo');
const s = require('../seguridad');

const { db, cambiar } = dbm;
const publicas = express.Router();   // paso 2 del login (sin sesion todavia)
const privadas = express.Router();   // activar / desactivar (con sesion)

const DURACION = 10 * 60 * 1000;
const MAX_INTENTOS = 5;
const desafios = new Map();      // login a medias
const pendientes = new Map();    // activacion o desactivacion en curso, por sesion

const error = (res, estado, mensaje) => res.status(estado).json({ error: mensaje });
const codigoCorreo = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const normalizar = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function limpiar(mapa) {
    for (const [k, v] of mapa) if (v.expira < Date.now()) mapa.delete(k);
}

function activos() {
    const d = db().config.admin.dosPasos;
    return d && d.metodo ? d : null;
}

function ocultarCorreo(direccion) {
    const [usuario, dominio] = String(direccion).split('@');
    return `${usuario.slice(0, 2)}***@${dominio}`;
}

function estadoPublico() {
    const d = activos();
    return {
        metodo: d ? d.metodo : '',
        correo: d && d.metodo === 'correo' ? ocultarCorreo(d.correo) : '',
        codigosRestantes: d ? d.respaldo.length : 0,
        correoDisponible: Boolean(correo.metodoEnvio())
    };
}

async function enviarCodigo(destino, codigo) {
    const sitio = db().config.sitio.nombre;
    await correo.enviarCorreo(destino, `${sitio}: codigo de verificacion`,
        `Tu codigo de verificacion del panel de administracion es: ${codigo}\n\nCaduca en 10 minutos. Si no has sido tu, cambia la clave de administrador.`);
}

// Comprueba un codigo (app, correo o respaldo) y lo consume
function comprobar(valor, hashCorreo) {
    const d = activos();
    if (d.metodo === 'app') {
        const paso = totp.verificar(d.secreto, valor, d.ultimoPaso);
        if (paso !== null) {
            d.ultimoPaso = paso;
            cambiar();
            return true;
        }
    } else if (hashCorreo && cifrado.igualSeguro(cifrado.hashToken(normalizar(valor)), hashCorreo)) {
        return true;
    }
    const i = d.respaldo.indexOf(cifrado.hashToken(normalizar(valor)));
    if (i === -1) return false;
    d.respaldo.splice(i, 1);
    cambiar();
    return true;
}

// Cuenta un intento; al agotarlos se descarta el codigo
function gastarIntento(mapa, clave, registro) {
    registro.intentos++;
    if (registro.intentos >= MAX_INTENTOS) mapa.delete(clave);
}

// ---------- Login ----------
// Devuelve null si no hay 2 pasos; si no, los datos del desafio
async function iniciarDesafio() {
    const d = activos();
    if (!d) return null;
    limpiar(desafios);
    const id = cifrado.tokenAleatorio();
    const desafio = { expira: Date.now() + DURACION, intentos: 0, claveHash: db().config.admin.claveHash, codigo: '' };
    desafios.set(id, desafio);
    const respuesta = { ok: true, requiere2fa: true, metodo: d.metodo, desafio: id };
    if (d.metodo === 'correo') {
        respuesta.correo = ocultarCorreo(d.correo);
        const codigo = codigoCorreo();
        try {
            await enviarCodigo(d.correo, codigo);
            desafio.codigo = cifrado.hashToken(codigo);
        } catch (e) {
            console.error('[2FA] No se pudo enviar el correo:', e.message);
            respuesta.aviso = 'No se pudo enviar el correo. Usa un codigo de respaldo.';
        }
    }
    return respuesta;
}

const limite2fa = s.limitar('login-2fa', { max: 10, ventanaMs: 5 * 60 * 1000 });

publicas.post('/api/admin/login/2fa', limite2fa, async (req, res) => {
    limpiar(desafios);
    const body = req.body || {};
    const id = String(body.desafio || '');
    const desafio = desafios.get(id);
    const admin = db().config.admin;
    if (!desafio || !activos() || desafio.claveHash !== admin.claveHash) {
        return res.status(401).json({ error: 'La verificacion caduco. Vuelve a introducir tu clave.', reiniciar: true });
    }
    if (!comprobar(body.codigo, desafio.codigo)) {
        gastarIntento(desafios, id, desafio);
        return res.status(401).json({ error: 'Codigo incorrecto.', reiniciar: !desafios.has(id) });
    }
    desafios.delete(id);
    await dbm.guardarAhora();
    res.json({ ok: true, token: s.crearSesionAdmin(), usuario: admin.usuario });
});

// ---------- Activar ----------
privadas.post('/api/admin/2fa/iniciar', s.limitar('2fa-ajustes', { max: 10, ventanaMs: 5 * 60 * 1000 }), async (req, res) => {
    const body = req.body || {};
    const admin = db().config.admin;
    if (!await cifrado.verificarClave(String(body.claveActual || ''), admin.claveHash)) return error(res, 403, 'La clave actual no es correcta.');
    if (activos()) return error(res, 409, 'La verificacion en 2 pasos ya esta activa. Desactivala para cambiar de metodo.');
    limpiar(pendientes);
    const base = { expira: Date.now() + DURACION, intentos: 0, metodo: body.metodo };

    if (body.metodo === 'app') {
        const secreto = totp.nuevoSecreto();
        const enlace = totp.uri(secreto, admin.usuario, db().config.sitio.nombre);
        pendientes.set(req.tokenAdmin, { ...base, secreto });
        return res.json({ ok: true, secreto, qr: await QRCode.toDataURL(enlace, { margin: 1, width: 220 }) });
    }
    if (body.metodo === 'correo') {
        const destino = String(body.correo || '').trim();
        if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(destino) || destino.length > 120) return error(res, 400, 'Correo invalido.');
        if (!correo.metodoEnvio()) return error(res, 400, 'El envio de correo no esta configurado (ver README, "Verificacion en 2 pasos").');
        const codigo = codigoCorreo();
        try {
            await enviarCodigo(destino, codigo);
        } catch (e) {
            return error(res, 502, 'No se pudo enviar el correo: ' + e.message);
        }
        pendientes.set(req.tokenAdmin, { ...base, correo: destino, codigo: cifrado.hashToken(codigo) });
        return res.json({ ok: true });
    }
    error(res, 400, 'Metodo desconocido.');
});

// Solo se activa cuando el admin demuestra que recibe los codigos
privadas.post('/api/admin/2fa/confirmar', async (req, res) => {
    limpiar(pendientes);
    const p = pendientes.get(req.tokenAdmin);
    if (!p || !p.metodo) return error(res, 400, 'La activacion caduco. Empieza de nuevo.');
    const valor = (req.body || {}).codigo;
    let paso = 0;
    if (p.metodo === 'app') paso = totp.verificar(p.secreto, valor);
    const correcto = p.metodo === 'app' ? paso !== null : cifrado.igualSeguro(cifrado.hashToken(normalizar(valor)), p.codigo);
    if (!correcto) {
        gastarIntento(pendientes, req.tokenAdmin, p);
        return error(res, 400, 'Codigo incorrecto.');
    }
    const codigos = Array.from({ length: 8 }, () => totp.nuevoSecreto().slice(0, 10));
    db().config.admin.dosPasos = {
        metodo: p.metodo,
        secreto: p.secreto || '',
        correo: p.correo || '',
        ultimoPaso: paso,
        respaldo: codigos.map(c => cifrado.hashToken(c))
    };
    pendientes.delete(req.tokenAdmin);
    s.cerrarOtrasSesionesAdmin(req.tokenAdmin);
    cambiar();
    await dbm.guardarAhora();
    res.json({ ok: true, codigos: codigos.map(c => `${c.slice(0, 5)}-${c.slice(5)}`) });
});

// ---------- Desactivar ----------
privadas.post('/api/admin/2fa/enviar', s.limitar('2fa-envio', { max: 3, ventanaMs: 5 * 60 * 1000 }), async (req, res) => {
    const d = activos();
    if (!d || d.metodo !== 'correo') return error(res, 400, 'El metodo activo no es por correo.');
    const codigo = codigoCorreo();
    try {
        await enviarCodigo(d.correo, codigo);
    } catch (e) {
        return error(res, 502, 'No se pudo enviar el correo: ' + e.message);
    }
    pendientes.set(req.tokenAdmin, { expira: Date.now() + DURACION, intentos: 0, codigo: cifrado.hashToken(codigo) });
    res.json({ ok: true });
});

privadas.post('/api/admin/2fa/desactivar', s.limitar('2fa-baja', { max: 6, ventanaMs: 5 * 60 * 1000 }), async (req, res) => {
    const body = req.body || {};
    const admin = db().config.admin;
    if (!activos()) return error(res, 400, 'La verificacion en 2 pasos no esta activa.');
    if (!await cifrado.verificarClave(String(body.claveActual || ''), admin.claveHash)) return error(res, 403, 'La clave actual no es correcta.');
    limpiar(pendientes);
    const p = pendientes.get(req.tokenAdmin);
    if (!comprobar(body.codigo, p && p.codigo)) return error(res, 403, 'Codigo incorrecto.');
    pendientes.delete(req.tokenAdmin);
    admin.dosPasos = null;
    cambiar();
    await dbm.guardarAhora();
    res.json({ ok: true });
});

module.exports = { publicas, privadas, iniciarDesafio, estadoPublico };
