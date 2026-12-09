// ============================================================
//  ALMACEN LOCAL: archivos en disco (carpeta datos/)
//  Pensado para ejecutar el portal en tu propia PC
// ============================================================
const fs = require('fs');
const path = require('path');

class AlmacenLocal {
    constructor(dir) {
        this.tipo = 'local';
        this.dir = dir;
        fs.mkdirSync(dir, { recursive: true });
    }

    descripcion() {
        return `Disco local (${this.dir})`;
    }

    ruta(nombre) {
        const destino = path.resolve(this.dir, nombre);
        if (!destino.startsWith(path.resolve(this.dir) + path.sep)) throw new Error('Ruta invalida.');
        return destino;
    }

    async leer(nombre) {
        try {
            return await fs.promises.readFile(this.ruta(nombre));
        } catch (e) {
            if (e.code === 'ENOENT') return null;
            throw e;
        }
    }

    // Escritura atomica: primero a un temporal y luego se renombra
    async escribir(nombre, buffer) {
        const destino = this.ruta(nombre);
        await fs.promises.mkdir(path.dirname(destino), { recursive: true });
        const temporal = destino + '.tmp';
        await fs.promises.writeFile(temporal, buffer);
        await fs.promises.rename(temporal, destino);
    }

    async eliminar(nombre) {
        try {
            await fs.promises.unlink(this.ruta(nombre));
        } catch (e) {
            if (e.code !== 'ENOENT') throw e;
        }
    }

    async probar() {
        return { ok: true, detalle: this.descripcion() };
    }
}

module.exports = AlmacenLocal;
