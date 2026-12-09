// ============================================================
//  BASE DE DATOS EN MEMORIA CON GUARDADO CIFRADO
//  - Se carga una vez al arrancar desde el almacen (GitHub, Drive o disco)
//  - Cada cambio programa un guardado (agrupado para no saturar GitHub)
//  - Todo se guarda cifrado con AES-256-GCM en "db.enc"
// ============================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');
const cifrado = require('./cifrado');
const modelo = require('./modelo');
const migrar = require('./migrar');
const AlmacenLocal = require('./almacen/local');
const AlmacenGitHub = require('./almacen/github');
const AlmacenDrive = require('./almacen/drive');

const ARCHIVO_DB = 'db.enc';

const estado = {
    db: null,
    almacen: null,
    clave: null,
    sucio: false,
    temporizador: null,
    limite: 0,
    tipoTemporizador: null,
    primerCambioNormal: 0,
    guardando: null,
    ultimoGuardado: null,
    ultimoError: null,
    guardados: 0,
    avisos: []
};

function tiempos() {
    return estado.almacen && estado.almacen.tipo !== 'local'
        ? { normal: 3000, maxEspera: 20000, baja: 60000, reintento: 15000 }
        : { normal: 300, maxEspera: 2000, baja: 3000, reintento: 5000 };
}

function crearAlmacen() {
    if (config.almacen.tipo === 'github') {
        if (!config.almacen.githubConfigurado) throw new Error('STORAGE=github necesita GITHUB_OWNER, GITHUB_REPO y GITHUB_TOKEN.');
        return new AlmacenGitHub(config.almacen.github);
    }
    if (config.almacen.tipo === 'drive') {
        if (!config.google.vinculado) throw new Error('STORAGE=drive necesita GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_REFRESH_TOKEN (npm run vincular-google).');
        return new AlmacenDrive(config.google);
    }
    return new AlmacenLocal(config.almacen.dirLocal);
}

// Clave maestra: DATA_KEY o, solo en local, una clave aleatoria guardada en disco
function obtenerClave() {
    if (config.claveDatos) {
        if (config.claveDatos.length < 16) throw new Error('DATA_KEY debe tener al menos 16 caracteres.');
        return cifrado.derivarClave(config.claveDatos);
    }
    if (config.almacen.tipo !== 'local') {
        throw new Error('Falta DATA_KEY. Es obligatoria cuando los datos se guardan en GitHub o Drive (define una clave larga y aleatoria y NO la pierdas).');
    }
    const ruta = path.join(config.almacen.dirLocal, 'clave-local.key');
    fs.mkdirSync(config.almacen.dirLocal, { recursive: true });
    if (!fs.existsSync(ruta)) {
        fs.writeFileSync(ruta, cifrado.tokenAleatorio(48), { mode: 0o600 });
        console.log('[DATOS] Se genero una clave de cifrado local en', ruta);
    }
    estado.avisos.push('Sin DATA_KEY: se usa una clave local guardada en datos/clave-local.key. Si la borras, los datos no se podran leer.');
    return cifrado.derivarClave(fs.readFileSync(ruta, 'utf8').trim());
}

async function conReintentos(accion, intentos = 5) {
    let ultimo;
    for (let i = 0; i < intentos; i++) {
        try {
            return await accion();
        } catch (e) {
            ultimo = e;
            // Errores de autenticacion o permisos no se arreglan reintentando
            if (e.estado === 401 || e.estado === 403 || e.estado === 404) break;
            const espera = 1000 * Math.pow(2, i);
            console.error(`[DATOS] Error (intento ${i + 1}/${intentos}): ${e.message}. Reintento en ${espera / 1000}s`);
            await new Promise(r => setTimeout(r, espera));
        }
    }
    throw ultimo;
}

async function iniciar() {
    estado.almacen = crearAlmacen();
    estado.clave = obtenerClave();

    if (estado.almacen.tipo !== 'local') {
        const prueba = await conReintentos(() => estado.almacen.probar());
        estado.avisos.push(...prueba.avisos);
    } else if (config.esRender) {
        estado.avisos.push('Estas en Render con almacenamiento LOCAL: los datos se BORRAN en cada reinicio o despliegue. Configura GitHub o Google Drive, y DATA_KEY.');
    }

    // Si la lectura falla por red NUNCA se arranca con una base vacia
    // (se sobrescribirian los datos reales en el siguiente guardado)
    const buffer = await conReintentos(() => estado.almacen.leer(ARCHIVO_DB));
    let nueva = false;
    if (buffer) {
        const json = cifrado.descifrar(buffer, estado.clave).toString('utf8');
        estado.db = modelo.normalizarDB(JSON.parse(json));
    } else {
        nueva = true;
        const legado = migrar.buscarArchivosLegado(config.almacen.dirLocal, config.RAIZ);
        if (legado) {
            console.log('[DATOS] Migrando datos de la version anterior:', legado.archivos.map(a => path.basename(a)).join(', '));
            estado.db = migrar.convertirLegado(legado.crudo);
            // Copia cifrada de los archivos originales y borrado del texto plano
            await estado.almacen.escribir(`legado-${Date.now()}.enc`,
                cifrado.cifrar(JSON.stringify(legado.crudo), estado.clave), 'nexus: copia cifrada de datos antiguos');
            estado.pendienteBorrarLegado = legado.archivos;
        } else {
            estado.db = modelo.nuevaDB();
        }
    }

    await prepararCredenciales();
    estado.sucio = true;
    await guardarAhora();
    if (estado.ultimoError) throw new Error('No se pudo guardar la base de datos: ' + estado.ultimoError);

    if (estado.pendienteBorrarLegado) {
        for (const archivo of estado.pendienteBorrarLegado) {
            try { fs.unlinkSync(archivo); } catch (e) { /* ya no existe */ }
        }
        console.log('[DATOS] Archivos antiguos en texto plano eliminados (hay copia cifrada).');
        delete estado.pendienteBorrarLegado;
    }
    console.log(`[DATOS] ${nueva ? 'Base de datos creada' : 'Base de datos cargada'} en ${estado.almacen.descripcion()}`);
    return estado.db;
}

// Credenciales del admin y PIN de registro (siempre como hash)
async function prepararCredenciales() {
    const cfg = estado.db.config;
    const admin = cfg.admin;
    const forzarEnv = process.env.ADMIN_RESET === 'true';
    if (!admin.claveHash || admin.origen === 'env' || forzarEnv) {
        // Mientras el admin no cambie su clave desde el panel, manda la variable de entorno
        const coincide = admin.claveHash && admin.usuario === config.admin.usuario
            && await cifrado.verificarClave(config.admin.clave, admin.claveHash);
        if (!coincide) {
            admin.usuario = config.admin.usuario;
            admin.claveHash = await cifrado.hashClave(config.admin.clave);
        }
        admin.origen = 'env';
    }
    // Recuperacion si se pierde el segundo factor
    if (forzarEnv) admin.dosPasos = null;
    if (!cfg.registro.pinHash && config.pinRegistroInicial && !cfg.registro.pinConfigurado) {
        cfg.registro.pinHash = await cifrado.hashClave(config.pinRegistroInicial);
        cfg.registro.modo = 'pin';
        cfg.registro.pinConfigurado = true;
    }
}

function db() {
    return estado.db;
}

function programar(limite, tipo) {
    if (estado.temporizador) clearTimeout(estado.temporizador);
    estado.limite = limite;
    estado.tipoTemporizador = tipo;
    estado.temporizador = setTimeout(() => { guardarAhora().catch(() => {}); }, Math.max(0, limite - Date.now()));
}

// Marca la base como modificada. prioridad "baja" para estadisticas (agrupa mas)
function cambiar(prioridad = 'normal') {
    const t = tiempos();
    const ahora = Date.now();
    estado.sucio = true;
    if (prioridad === 'baja') {
        const limite = ahora + t.baja;
        if (!estado.temporizador || estado.limite > limite) programar(limite, 'baja');
        return;
    }
    if (!estado.primerCambioNormal) estado.primerCambioNormal = ahora;
    let limite = Math.min(ahora + t.normal, estado.primerCambioNormal + t.maxEspera);
    if (estado.temporizador && estado.tipoTemporizador === 'baja' && estado.limite < limite) limite = estado.limite;
    programar(limite, 'normal');
}

async function guardarAhora() {
    if (estado.guardando) await estado.guardando;
    if (estado.temporizador) clearTimeout(estado.temporizador);
    estado.temporizador = null;
    estado.tipoTemporizador = null;
    estado.primerCambioNormal = 0;
    if (!estado.sucio || !estado.db) return;
    estado.sucio = false;
    const buffer = cifrado.cifrar(JSON.stringify(estado.db), estado.clave);
    estado.guardando = (async () => {
        try {
            await estado.almacen.escribir(ARCHIVO_DB, buffer, 'nexus: guardar datos');
            estado.ultimoGuardado = new Date().toISOString();
            estado.ultimoError = null;
            estado.guardados++;
        } catch (e) {
            estado.sucio = true;
            estado.ultimoError = e.message;
            console.error('[DATOS] Error al guardar:', e.message);
            programar(Date.now() + tiempos().reintento, 'normal');
        } finally {
            estado.guardando = null;
        }
    })();
    await estado.guardando;
}

// Reemplaza toda la base (restaurar respaldo)
function reemplazar(nueva) {
    const admin = estado.db.config.admin;
    estado.db = modelo.normalizarDB(nueva);
    // La cuenta admin actual se conserva para no quedar fuera del panel
    estado.db.config.admin = admin;
    cambiar();
}

function exportarCifrado() {
    return cifrado.cifrar(JSON.stringify(estado.db), estado.clave);
}

function importarCifrado(buffer) {
    return JSON.parse(cifrado.descifrar(buffer, estado.clave).toString('utf8'));
}

// ---------- Archivos multimedia (imagenes subidas desde el panel) ----------
async function leerMedia(nombre) {
    return estado.almacen.leer('media/' + nombre);
}

async function guardarMedia(nombre, buffer) {
    await estado.almacen.escribir('media/' + nombre, buffer, 'nexus: subir ' + nombre);
}

async function eliminarMedia(nombre) {
    await estado.almacen.eliminar('media/' + nombre);
}

// Copia cifrada de la base actual (por ejemplo antes de restaurar un respaldo)
async function guardarCopia(prefijo) {
    const nombre = `copias/${prefijo}-${new Date().toISOString().replace(/[:.]/g, '-')}.enc`;
    await estado.almacen.escribir(nombre, exportarCifrado(), 'nexus: copia de seguridad ' + prefijo);
    return nombre;
}

async function probarAlmacen() {
    return estado.almacen.probar();
}

function info() {
    return {
        tipo: estado.almacen ? estado.almacen.tipo : 'desconocido',
        descripcion: estado.almacen ? estado.almacen.descripcion() : '',
        cifrado: 'AES-256-GCM',
        pendiente: estado.sucio,
        ultimoGuardado: estado.ultimoGuardado,
        ultimoError: estado.ultimoError,
        guardados: estado.guardados,
        avisos: estado.avisos
    };
}

module.exports = {
    iniciar, db, cambiar, guardarAhora, reemplazar, exportarCifrado, importarCifrado,
    leerMedia, guardarMedia, eliminarMedia, guardarCopia, probarAlmacen, info
};
