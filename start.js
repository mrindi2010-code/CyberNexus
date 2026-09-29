#!/usr/bin/env node
// ============================================================
//  CYBER NEXUS - SCRIPT DE INICIO LOCAL
//  Ejecuta el servidor local sin dependencias externas
// ============================================================
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CYAN = '\x1b[36m';
const MAGENTA = '\x1b[35m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

function banner() {
    console.log(`${MAGENTA}
   ____      _                  _   _            
  / ___|   _| |__  _ __   ___  | \ | | _____   __
 / / | | | | '_ \| '_ \ / _ \ |  \| |/ _ \ \ / /
| |__| |_| | |_) | | | |  __/ | |\  |  __/\ V / 
 \____\__, |_.__/|_| |_|\___| |_| \_|\___| \_/  
      |___/                                       
${RESET}${CYAN}        SERVIDOR LOCAL - CYBER NEXUS${RESET}
`);
}

function getLocalIPs() {
    const nets = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal) {
                ips.push({ name, address: net.address });
            }
        }
    }
    return ips;
}

async function main() {
    banner();

    if (!fs.existsSync(path.join(__dirname, 'server.js'))) {
        console.log(`${MAGENTA}[ERROR] No se encuentra server.js${RESET}`);
        process.exit(1);
    }

    const nodeModulesExist = fs.existsSync(path.join(__dirname, 'node_modules'));
    if (!nodeModulesExist) {
        console.log(`${YELLOW}[INFO] Instalando dependencias...${RESET}`);
        await new Promise((resolve) => {
            const npm = spawn('npm', ['install'], { cwd: __dirname, stdio: 'inherit' });
            npm.on('close', resolve);
        });
    }

    console.log(`${CYAN}[INFO] Iniciando Cyber Nexus...${RESET}\n`);

    const server = spawn('node', ['server.js'], {
        cwd: __dirname,
        stdio: 'inherit'
    });

    server.on('error', (err) => {
        console.error(`${MAGENTA}[ERROR] ${err.message}${RESET}`);
        process.exit(1);
    });

    // Esperar un momento y mostrar info de acceso
    setTimeout(() => {
        console.log(`\n${GREEN}${BOLD}========================================${RESET}`);
        console.log(`${GREEN}  SERVIDOR LOCAL INICIADO${RESET}`);
        console.log(`${GREEN}${BOLD}========================================${RESET}\n`);

        console.log(`${CYAN}Accede desde esta PC:${RESET}`);
        console.log(`  ${BOLD}http://localhost:3000${RESET}          (Portal)`);
        console.log(`  ${BOLD}http://localhost:3000/admin${RESET}    (Panel Admin)\n`);

        const ips = getLocalIPs();
        if (ips.length > 0) {
            console.log(`${CYAN}Accede desde tu red local (otros dispositivos):${RESET}`);
            ips.forEach(ip => {
                console.log(`  http://${ip.address}:3000          (${ip.name})`);
            });
            console.log('');
        }

        console.log(`${YELLOW}Credenciales admin por defecto:${RESET}`);
        console.log(`  Usuario: ${BOLD}admin${RESET}`);
        console.log(`  Clave:   ${BOLD}admin123${RESET}\n`);

        console.log(`${MAGENTA}Presiona Ctrl+C para detener el servidor${RESET}\n`);
    }, 2000);

    process.on('SIGINT', () => {
        console.log(`\n${MAGENTA}[INFO] Deteniendo Cyber Nexus...${RESET}`);
        server.kill();
        process.exit(0);
    });
}

main().catch(err => {
    console.error(`${MAGENTA}[FATAL] ${err.message}${RESET}`);
    process.exit(1);
});
