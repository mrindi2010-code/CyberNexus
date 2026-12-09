// ============================================================
//  ALMACEN EN GITHUB (API de contenidos)
//  Guarda los archivos en un repositorio PRIVADO dedicado a datos.
//  No uses el mismo repo del codigo: cada guardado seria un commit
//  y Render volveria a desplegar el sitio en cada cambio.
// ============================================================

class AlmacenGitHub {
    constructor({ owner, repo, branch, token, carpeta, api }) {
        this.tipo = 'github';
        this.owner = owner;
        this.repo = repo;
        this.branch = branch || '';
        this.token = token;
        this.carpeta = carpeta || 'nexus-data';
        this.api = api || 'https://api.github.com';
        this.shas = new Map();
    }

    descripcion() {
        return `GitHub ${this.owner}/${this.repo}${this.branch ? '@' + this.branch : ''} /${this.carpeta}`;
    }

    rutaApi(nombre) {
        const partes = `${this.carpeta}/${nombre}`.split('/').filter(Boolean).map(encodeURIComponent).join('/');
        return `${this.api}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${partes}`;
    }

    async peticion(metodo, url, cuerpo) {
        const respuesta = await fetch(url, {
            method: metodo,
            headers: {
                Authorization: `Bearer ${this.token}`,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'cyber-nexus',
                ...(cuerpo ? { 'Content-Type': 'application/json' } : {})
            },
            body: cuerpo ? JSON.stringify(cuerpo) : undefined,
            signal: AbortSignal.timeout(30000)
        });
        let datos = null;
        const texto = await respuesta.text();
        try { datos = texto ? JSON.parse(texto) : null; } catch (e) { datos = { message: texto }; }
        return { estado: respuesta.status, datos };
    }

    error(accion, r) {
        const detalle = (r.datos && r.datos.message) || 'sin detalle';
        const e = new Error(`GitHub ${accion}: ${r.estado} ${detalle}`);
        e.estado = r.estado;
        return e;
    }

    sufijoRama() {
        return this.branch ? `?ref=${encodeURIComponent(this.branch)}` : '';
    }

    async leer(nombre) {
        const r = await this.peticion('GET', this.rutaApi(nombre) + this.sufijoRama());
        if (r.estado === 404) {
            this.shas.delete(nombre);
            return null;
        }
        if (r.estado !== 200) throw this.error('leer ' + nombre, r);
        this.shas.set(nombre, r.datos.sha);
        let contenido = r.datos.content;
        // Archivos de mas de 1 MB: la API no incluye el contenido, se pide el blob
        if ((!contenido || r.datos.encoding === 'none') && r.datos.size > 0) {
            const blob = await this.peticion('GET',
                `${this.api}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/blobs/${r.datos.sha}`);
            if (blob.estado !== 200) throw this.error('leer blob ' + nombre, blob);
            contenido = blob.datos.content;
        }
        return Buffer.from(String(contenido || '').replace(/\n/g, ''), 'base64');
    }

    async shaActual(nombre) {
        const r = await this.peticion('GET', this.rutaApi(nombre) + this.sufijoRama());
        if (r.estado === 404) return null;
        if (r.estado !== 200) throw this.error('consultar ' + nombre, r);
        return r.datos.sha;
    }

    async escribir(nombre, buffer, mensaje) {
        const cuerpo = {
            message: mensaje || `nexus: actualizar ${nombre}`,
            content: buffer.toString('base64'),
            ...(this.branch ? { branch: this.branch } : {})
        };
        for (let intento = 0; intento < 3; intento++) {
            const sha = this.shas.get(nombre);
            const r = await this.peticion('PUT', this.rutaApi(nombre), sha ? { ...cuerpo, sha } : cuerpo);
            if (r.estado === 200 || r.estado === 201) {
                this.shas.set(nombre, r.datos.content.sha);
                return;
            }
            // SHA desactualizado o desconocido: se consulta el actual y se reintenta
            if (r.estado === 409 || r.estado === 422) {
                const actual = await this.shaActual(nombre);
                if (actual) this.shas.set(nombre, actual); else this.shas.delete(nombre);
                continue;
            }
            throw this.error('escribir ' + nombre, r);
        }
        throw new Error(`GitHub escribir ${nombre}: conflicto persistente de version.`);
    }

    async eliminar(nombre) {
        const sha = this.shas.get(nombre) || await this.shaActual(nombre);
        if (!sha) return;
        const r = await this.peticion('DELETE', this.rutaApi(nombre), {
            message: `nexus: eliminar ${nombre}`,
            sha,
            ...(this.branch ? { branch: this.branch } : {})
        });
        if (r.estado !== 200 && r.estado !== 404) throw this.error('eliminar ' + nombre, r);
        this.shas.delete(nombre);
    }

    // Comprueba acceso, permisos de escritura y que el repo sea privado
    async probar() {
        const r = await this.peticion('GET', `${this.api}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
        if (r.estado !== 200) throw this.error('acceder al repositorio', r);
        const avisos = [];
        if (!r.datos.private) avisos.push('El repositorio de datos es PUBLICO. Los datos van cifrados, pero se recomienda hacerlo privado.');
        if (r.datos.permissions && r.datos.permissions.push === false) throw new Error('El token de GitHub no tiene permiso de escritura en el repositorio de datos.');
        return { ok: true, privado: Boolean(r.datos.private), avisos, detalle: this.descripcion() };
    }
}

module.exports = AlmacenGitHub;
