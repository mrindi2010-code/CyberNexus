// ============================================================
//  ALMACEN EN GOOGLE DRIVE
//  Guarda los archivos cifrados en una carpeta de tu Drive.
//  Usa el permiso "drive.file": la app SOLO ve lo que ella crea,
//  nunca el resto de tus documentos.
// ============================================================
const { peticionGoogle, errorGoogle } = require('../google');

const TIPO_CARPETA = 'application/vnd.google-apps.folder';
const comillas = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

class AlmacenDrive {
    constructor({ carpeta, api }) {
        this.tipo = 'drive';
        this.carpeta = carpeta;
        this.api = api;
        this.carpetaId = null;
        this.ids = new Map();
    }

    descripcion() {
        return `Google Drive /${this.carpeta}`;
    }

    // Un error aqui se lanza siempre: nunca se confunde con "no hay archivo"
    async buscar(consulta) {
        const parametros = new URLSearchParams({ q: consulta, orderBy: 'createdTime', fields: 'files(id)', pageSize: '1' });
        const r = await peticionGoogle(`${this.api}/drive/v3/files?${parametros}`);
        if (!r.ok) throw await errorGoogle('Drive buscar', r);
        const datos = await r.json();
        return datos.files.length ? datos.files[0].id : null;
    }

    // Busca la carpeta de datos o la crea (una sola vez aunque haya llamadas a la vez)
    obtenerCarpeta() {
        if (!this.carpetaId) {
            this.carpetaId = (async () => {
                const id = await this.buscar(`name = '${comillas(this.carpeta)}' and mimeType = '${TIPO_CARPETA}' and trashed = false`);
                if (id) return id;
                const r = await peticionGoogle(`${this.api}/drive/v3/files`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: this.carpeta, mimeType: TIPO_CARPETA })
                });
                if (!r.ok) throw await errorGoogle('Drive crear carpeta', r);
                return (await r.json()).id;
            })();
            this.carpetaId.catch(() => { this.carpetaId = null; });
        }
        return this.carpetaId;
    }

    // Los nombres como "media/x.png" se guardan tal cual dentro de la carpeta
    async idDe(nombre) {
        if (this.ids.has(nombre)) return this.ids.get(nombre);
        const carpeta = await this.obtenerCarpeta();
        const id = await this.buscar(`name = '${comillas(nombre)}' and '${comillas(carpeta)}' in parents and trashed = false`);
        if (id) this.ids.set(nombre, id);
        return id;
    }

    async leer(nombre) {
        const id = await this.idDe(nombre);
        if (!id) return null;
        const r = await peticionGoogle(`${this.api}/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
        if (r.status === 404) {
            this.ids.delete(nombre);
            return null;
        }
        if (!r.ok) throw await errorGoogle('Drive leer ' + nombre, r);
        return Buffer.from(await r.arrayBuffer());
    }

    // Subida "reanudable" en dos pasos: sirve para cualquier tamano
    async escribir(nombre, buffer) {
        for (let intento = 0; intento < 2; intento++) {
            const id = await this.idDe(nombre);
            const metadatos = id ? {} : { name: nombre, parents: [await this.obtenerCarpeta()] };
            const inicio = await peticionGoogle(
                `${this.api}/upload/drive/v3/files${id ? '/' + encodeURIComponent(id) : ''}?uploadType=resumable`, {
                    method: id ? 'PATCH' : 'POST',
                    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream' },
                    body: JSON.stringify(metadatos)
                });
            // El archivo se borro a mano en Drive: se vuelve a crear
            if (inicio.status === 404 && id) {
                this.ids.delete(nombre);
                continue;
            }
            if (!inicio.ok) throw await errorGoogle('Drive escribir ' + nombre, inicio);
            const destino = inicio.headers.get('location');
            const r = await peticionGoogle(destino, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buffer });
            if (!r.ok) throw await errorGoogle('Drive subir ' + nombre, r);
            this.ids.set(nombre, (await r.json()).id);
            return;
        }
        throw new Error(`Drive escribir ${nombre}: no se pudo crear el archivo.`);
    }

    async eliminar(nombre) {
        const id = await this.idDe(nombre);
        if (!id) return;
        const r = await peticionGoogle(`${this.api}/drive/v3/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!r.ok && r.status !== 404) throw await errorGoogle('Drive eliminar ' + nombre, r);
        this.ids.delete(nombre);
    }

    async probar() {
        const id = await this.obtenerCarpeta();
        const r = await peticionGoogle(`${this.api}/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`);
        if (!r.ok) throw await errorGoogle('Drive acceder a la carpeta', r);
        const datos = await r.json();
        if (datos.trashed) throw new Error('La carpeta de datos esta en la papelera de Drive. Restaurala.');
        return { ok: true, avisos: [], detalle: this.descripcion() };
    }
}

module.exports = AlmacenDrive;
