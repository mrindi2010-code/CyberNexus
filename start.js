#!/usr/bin/env node
// ============================================================
//  CYBER NEXUS - Arranque local comodo  (npm run local)
//  Instala dependencias si faltan, arranca el servidor y muestra
//  las direcciones de acceso desde este equipo y desde tu red.
// ============================================================
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const C = { cian: '\x1b[36m', mag: '\x1b[35m', verde: '\x1b[32m', amarillo: '\x1b[33m', neg: '\x1b[1m', fin: '\x1b[0m' };
const puerto = process.env.PORT || leerPuertoEnv() || 3000;

function leerPuertoEnv() {
    try {
        const m = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').match(/^\s*PORT\s*=\s*(\d+)/m);
        return m ? m[1] : null;
    } catch (e) { return null; }
}

function ipsLocales() {
    const ips = [];
    for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
        for (const red of lista || []) if (red.family === 'IPv4' && !red.internal) ips.push({ nombre, ip: red.address });
    }
    return ips;
}

async function main() {
    console.log(`${C.mag}${C.neg}\n  CYBER NEXUS${C.fin}${C.cian}  ·  servidor local\n${C.fin}`);
    const dependencias = Object.keys(require('./package.json').dependencies);
    if (dependencias.some(d => !fs.existsSync(path.join(__dirname, 'node_modules', d)))) {
        console.log(`${C.amarillo}Instalando dependencias...${C.fin}`);
        await new Promise((ok, mal) => {
            const npm = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], { cwd: __dirname, stdio: 'inherit', shell: process.platform === 'win32' });
            npm.on('close', c => (c === 0 ? ok() : mal(new Error('npm install fallo'))));
        });
    }

    const servidor = spawn(process.execPath, ['server.js'], { cwd: __dirname, stdio: ['inherit', 'pipe', 'inherit'] });
    let mostrado = false;
    servidor.stdout.on('data', d => {
        process.stdout.write(d);
        if (mostrado || !String(d).includes('En linea en el puerto')) return;
        mostrado = true;
        console.log(`\n${C.verde}${C.neg}  Listo${C.fin}`);
        console.log(`  Portal:  ${C.neg}http://localhost:${puerto}${C.fin}`);
        console.log(`  Panel:   ${C.neg}http://localhost:${puerto}/admin${C.fin}`);
        const ips = ipsLocales();
        if (ips.length) {
            console.log(`\n${C.cian}  Desde otros dispositivos de tu red:${C.fin}`);
            ips.forEach(x => console.log(`  http://${x.ip}:${puerto}   (${x.nombre})`));
        }
        console.log(`\n${C.amarillo}  Usuario y clave del panel: los de ADMIN_USER / ADMIN_PASS en tu .env`);
        console.log(`  (si no los definiste: admin / admin123, cambialos en Panel > Cuenta admin)${C.fin}`);
        console.log(`\n${C.mag}  Ctrl+C para detener${C.fin}\n`);
    });
    servidor.on('exit', c => process.exit(c || 0));
    // El servidor guarda los datos pendientes al recibir la senal
    process.on('SIGINT', () => servidor.kill('SIGINT'));
}

main().catch(e => { console.error(`${C.mag}[ERROR] ${e.message}${C.fin}`); process.exit(1); });
