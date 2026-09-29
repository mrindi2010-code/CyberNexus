# Cyber Nexus v2.0

Portal de recursos con panel de administración, usuarios, comentarios, música y monetización. **Una sola versión** que funciona tanto en tu PC (local) como en Render.com (cloud).

---

## Tabla de Contenidos

- [Requisitos](#requisitos)
- [Ejecutar en Local](#ejecutar-en-local)
- [Subir a Render.com](#subir-a-rendercom)
- [Acceso al Admin Panel](#acceso-al-admin-panel)
- [Configuración](#configuración)
- [Características](#características)
- [Estructura de Datos](#estructura-de-datos)
- [Solución de Problemas](#solución-de-problemas)

---

## Requisitos

- **Node.js** v18 o superior: https://nodejs.org/
- **npm** (se instala junto con Node.js)
- **Git** (para subir a Render): https://git-scm.com/

Verifica tu instalación:

```bash
node --version   # Debe mostrar v18.x.x o superior
npm --version    # Debe mostrar 9.x.x o superior
```

---

## Ejecutar en Local

### Opción 1: Script automático (recomendado)

```bash
node start.js
```

Esto hace todo automático:
1. Instala dependencias si faltan (`npm install`)
2. Inicia el servidor en `http://localhost:3000`
3. Muestra las URLs de acceso (local + red interna)
4. Muestra las credenciales admin

Para detener, presiona **`Ctrl + C`**.

### Opción 2: Manual

```bash
# 1. Instalar dependencias (solo la primera vez)
npm install

# 2. Iniciar servidor
node server.js
```

### Acceder desde tu PC

Abre tu navegador en:
- **Portal:** http://localhost:3000
- **Admin:** http://localhost:3000/admin

### Acceder desde otros dispositivos (mismo WiFi)

Usa la **IP local** de tu PC + `:3000`:

```
http://192.168.1.xxx:3000
```

> **Windows:** Abre CMD → ejecuta `ipconfig` → busca "Dirección IPv4".
> **Linux/Mac:** Ejecuta `ifconfig` o `ip addr`.

> Si no puedes acceder desde otro dispositivo, revisa que el **firewall de Windows** no esté bloqueando el puerto 3000.

---

## Subir a Render.com

Esta misma carpeta se puede subir directamente a Render.com. El servidor detecta automáticamente si está en Render y se adapta.

### Paso 1: Subir a GitHub

```bash
# 1. Ve a tu carpeta del proyecto
cd cyber-nexus

# 2. Inicializa git (si no lo has hecho)
git init

# 3. Agrega todos los archivos
git add .

# 4. Commit
git commit -m "Cyber Nexus v2.0"

# 5. Crea un repositorio en GitHub (desde la web)
#    Ve a https://github.com/new → ponle nombre → Create repository

# 6. Conecta y sube
git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
git branch -M main
git push -u origin main
```

### Paso 2: Crear servicio en Render.com

1. Ve a https://dashboard.render.com/
2. Haz clic en **New +** → **Web Service**
3. Conecta tu cuenta de **GitHub** y selecciona el repositorio de Cyber Nexus
4. Completa la configuración:

| Campo | Valor |
|-------|-------|
| **Name** | `cyber-nexus` (o el nombre que quieras) |
| **Runtime** | `Node` |
| **Build Command** | `npm install` |
| **Start Command** | `node server.js` |
| **Plan** | Free |

5. Haz clic en **Advanced** y agrega las siguientes **Environment Variables**:

| Variable | Valor | Descripción |
|----------|-------|-------------|
| `ADMIN_USER` | `tu_usuario` | Usuario del panel admin |
| `ADMIN_PASS` | `tu_clave_segura` | Clave del panel admin |
| `PIN_REGISTRO` | `123456` | PIN para que nuevos usuarios se registren |
| `NODE_ENV` | `production` | Modo producción |

> **IMPORTANTE:** Cambia `ADMIN_USER`, `ADMIN_PASS` y `PIN_REGISTRO` por valores propios. No uses los valores por defecto en producción.

6. (Opcional) Si tienes Patreon vinculado, agrega también:

| Variable | Descripción |
|----------|-------------|
| `PATREON_CLIENT_ID` | Client ID de tu app de Patreon |
| `PATREON_CLIENT_SECRET` | Client Secret de tu app de Patreon |
| `PATREON_CREATOR_ACCESS_TOKEN` | Creator Access Token de Patreon |

7. Haz clic en **Create Web Service**
8. Espera 2-3 minutos a que el deploy termine
9. Render te dará una URL tipo: `https://cyber-nexus.onrender.com`

### Actualizar despues de cambios

Cuando hagas cambios localmente:

```bash
git add .
git commit -m "Cambios realizados"
git push origin main
```

Render detectará el `push` y re-deployará automaticamente.

---

## Acceso al Admin Panel

### En local (por defecto)

- **URL:** http://localhost:3000/admin
- **Usuario:** `admin`
- **Clave:** `admin123`

### En Render.com

- **URL:** `https://tu-url.onrender.com/admin`
- Las credenciales son las que definiste en las **Environment Variables**

⚠️ **Cambia las credenciales por defecto antes de usar en producción.**

---

## Configuración

### Variables de Entorno

El servidor lee estas variables de entorno. En local puedes crear un archivo `.env` (copia `.env.example`). En Render las configuras en el dashboard.

> **Nota sobre el PIN:** El servidor busca el PIN en este orden: `PIN_REGISTRO` → `PORTAL_PIN` → `REGISTRATION_PIN`. Usa `PIN_REGISTRO` en Render para que coincida con tu configuración actual.

#### Admin y Seguridad

| Variable | Requerida | Default | Descripción |
|----------|-----------|---------|-------------|
| `ADMIN_USER` | No | `admin` | Usuario del panel admin |
| `ADMIN_PASS` | No | `admin123` | Clave del panel admin (tambien acepta `ADMIN_PIN`) |
| `PIN_REGISTRO` | No | `123456` | PIN para registro de usuarios (tambien `PORTAL_PIN` o `REGISTRATION_PIN`) |

#### Servidor

| Variable | Requerida | Default | Descripción |
|----------|-----------|---------|-------------|
| `PORT` | No | `3000` | Puerto del servidor |
| `NODE_ENV` | No | - | `production` para desactivar logs de debug |
| `PUBLIC_URL` | No | - | URL pública del sitio (sin slash final) |

#### Patreon (Opcional)

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `PATREON_URL` | No | URL de tu página de Patreon |
| `PATREON_CLIENT_ID` | No | Client ID de tu app de Patreon OAuth |
| `PATREON_CLIENT_SECRET` | No | Client Secret de tu app de Patreon |
| `PATREON_CREATOR_ACCESS_TOKEN` | No | Creator Access Token (para sincronizar tiers) |

#### Anuncios (Opcional)

| Variable | Requerida | Default | Descripción |
|----------|-----------|---------|-------------|
| `ADS_BANNER_SCRIPT` | No | - | Código HTML/Script del banner (ej: script de Adsterra) |
| `ADS_BANNER_URL` | No | - | URL de la imagen del banner superior (alternativa al script) |
| `ADS_BANNER_LINK` | No | - | Link de destino al hacer clic en el banner |
| `ADS_DIRECT_LINK` | No | - | Direct link que se abre antes de ir al recurso |

#### GitHub Sync (Opcional, para respaldo de DB a repo)

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `GITHUB_OWNER` | No | Tu usuario de GitHub |
| `GITHUB_REPO` | No | Nombre del repo donde se respaldará la DB |
| `GITHUB_TOKEN` | No | Personal Access Token de GitHub con permiso `repo` |
| `GITHUB_BRANCH` | No | Rama donde se hará commit (default: `main`) |

### Archivo `.env` (solo para local)

```env
# Admin
ADMIN_USER=admin
ADMIN_PASS=admin123
PIN_REGISTRO=123456

# Servidor
PORT=3000
NODE_ENV=development

# Patreon (opcional)
PATREON_URL=https://www.patreon.com/tu_campana
PATREON_CLIENT_ID=
PATREON_CLIENT_SECRET=
PATREON_CREATOR_ACCESS_TOKEN=

# Anuncios (opcional)
ADS_BANNER_SCRIPT=
ADS_BANNER_URL=
ADS_BANNER_LINK=
ADS_DIRECT_LINK=

# GitHub Sync (opcional)
GITHUB_OWNER=
GITHUB_REPO=
GITHUB_TOKEN=
```

---

## Monetización con Anuncios

Cyber Nexus incluye un sistema de anuncios simple que funciona con cualquier red de anuncios (Adsterra, PropellerAds, PopAds, etc.). Solo necesitas pegar tu **Smart Link** y opcionalmente un **banner**.

> **Ver `GUIA_ADSTERRA.md`** para una guía paso a paso completa.

**Como funciona:**
- Los visitantes sin suscripción ven un banner arriba del sitio y un direct link antes de cada recurso.
- Los usuarios con cualquier plan de Patreon activo **no ven anuncios**.
- Los clics se registran automáticamente en la gráfica de estadísticas.

## Características

- **Panel de Administración en tiempo real** con SSE (Server-Sent Events)
- **Sistema de usuarios** con autenticación segura (SHA-256 con salt)
- **Tiers de Patreon dinámicos** sincronizados desde la API real de Patreon
- **Progresión de desbloqueo** de enlaces según nivel de suscripcion
- **Solicitudes de enlaces** por parte de usuarios con aprobación del admin
- **Cloud VM Manager** compatible con AWS, GCP, Azure, DigitalOcean, Vultr, Linode y port forwarding local
- **Selector de idioma por usuario** (Español / Inglés), guardado en perfil
- **Tag sinAnunciosForzado** para usuarios especiales sin necesidad de Patreon
- **Música de fondo personalizable** configurable desde el admin
- **Importación / Exportación** de datos completos o parciales (JSON + ZIP)
- **Páginas legales profesionales** (Términos, Privacidad, DMCA) con descarga en Markdown
- **Sistema de anuncios configurable** (banner + direct link) compatible con Adsterra, PropellerAds, etc.
- **Diseño cyberpunk** con fuente Share Tech Mono, colores cyan/magenta, efectos CRT y glow

---

## Estructura de Datos

Toda la información se almacena en archivos JSON dentro de la carpeta `datos/`:

| Archivo | Contenido |
|---------|-----------|
| `usuarios.json` | Cuentas de usuario, tokens, suscripciones, idioma |
| `contenido.json` | Categorías y enlaces con tiers requeridos |
| `comentarios.json` | Comentarios de usuarios |
| `configuracion.json` | Configuración del portal (música, Patreon, etc.) |
| `cloudvms.json` | Servidores cloud registrados |
| `solicitudes.json` | Solicitudes de enlaces pendientes |
| `estadisticas.json` | Estadísticas de clics |
| `dispositivos_baneados.json` | Dispositivos bloqueados |

> En Render, estos archivos se guardan en el disco efímero del servidor. Si el servicio se reinicia o duerme (plan Free), los datos persisten mientras no se haga un nuevo deploy. Para persistencia permanente en Render, considera usar Render Disks (plan pagado) o descarga respaldos ZIP regularmente desde el admin panel.

---

## Solución de Problemas

### Error: "Cannot find module 'express'"

```bash
npm install
```

### Error: "EADDRINUSE" (Puerto 3000 en uso)

Otra aplicación usa el puerto 3000. Cambia el puerto en `.env`:

```env
PORT=8080
```

### No puedo acceder desde otro dispositivo en mi red

1. Asegúrate de que ambos dispositivos estén en la **misma red WiFi**.
2. Verifica que el **firewall de tu PC** no bloquee el puerto 3000.
3. En Windows: Panel de Control → Firewall → Permitir una aplicación → Agregar Node.js.

### En Windows, `node` no se reconoce como comando

Reinstala Node.js desde https://nodejs.org/ y asegúrate de marcar **"Add to PATH"** durante la instalación.

### El servicio en Render se duerme (plan Free)

Los servicios Free en Render se suspenden después de 15 minutos de inactividad. La primera visita después de eso tardará ~30 segundos en arrancar. Esto es normal en el plan gratuito.

### Las imagenes subidas desaparecen después de un deploy en Render

El plan Free de Render no tiene persistencia de archivos entre deploys. Las imagenes subidas se pierden al hacer `git push`. Soluciones:
1. Usa URLs de imagen externas (Imgur, etc.) en vez de subir archivos.
2. Sube a Render Disks (plan pagado).
3. Descarga respaldos ZIP desde el admin antes de cada deploy.

---

## Licencia

Proyecto privado. Todos los derechos reservados.

---

*Cyber Nexus - 2025*
