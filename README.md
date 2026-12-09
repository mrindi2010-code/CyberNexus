# Cyber Nexus

Plantilla de **portal de recursos** (directorio de enlaces) con panel de administración, cuentas de usuario, comentarios, sugerencias de enlaces, niveles de acceso con **Patreon** y anuncios.
Los datos se guardan **cifrados**: en el disco cuando la usas en local, o en un **repositorio privado de GitHub** o en **Google Drive** cuando la publicas en **Render**.

> Plantilla creada por **[MrIndi](https://github.com/mrindi2010-code)**. Si la usas, mantén el crédito del pie de página. Ver [Créditos](#créditos).

---

## Características

**Portal**
- Tarjetas de enlaces con imagen, encuadre ajustable, categorías, destacados y búsqueda instantánea.
- Enlaces por nivel: quien no tiene el nivel ve la tarjeta bloqueada y **nunca recibe la URL**.
- Categorías sensibles con aviso previo.
- Cuentas de usuario con foto de perfil, cambio de contraseña y vinculación con Patreon.
- Comentarios con **límite de caracteres**, espera entre mensajes y máximo diario (configurables).
- Los usuarios pueden sugerir enlaces y ver el estado de sus solicitudes.
- Música de fondo, efecto CRT y diseño adaptado al móvil.

**Panel de administración** (`/admin`)
- Escritorio con estadísticas, gráfica de clics (30 días / 24 horas) y enlaces más visitados.
- Editor de enlaces con **vista previa en vivo**, subida de imágenes, punto de enfoque, duplicar, reordenar y **acciones en lote**.
- Categorías con selector de iconos y colores.
- Revisión de solicitudes (aprobar editando o rechazar con motivo).
- Moderación de comentarios.
- Usuarios: nivel manual, sin anuncios, **cambiar contraseña**, expulsar, banear (cuenta y dispositivo), borrar.
- Patreon, anuncios, apariencia, música, registro (abierto / con PIN / cerrado) y límites.
- Respaldo cifrado, restauración, exportar / importar contenido y estado del almacenamiento.

## Seguridad

| Qué | Cómo se guarda |
|---|---|
| Base de datos completa | Cifrada con AES-256-GCM (clave `DATA_KEY`) |
| Contraseñas de usuarios y admin, PIN de registro | Hash scrypt con sal. **Nadie puede verlas**, tampoco el admin; el admin solo puede asignar una nueva |
| Tokens de sesión | Solo su huella SHA-256 |
| Client Secret y tokens de Patreon, claves de servidores | Cifrados y de solo escritura: el panel nunca los devuelve |
| Imágenes y música subidas | Sin cifrar (son públicas) |

Otras medidas: no se usa `innerHTML` con datos, solo se aceptan URLs `http(s)`, se comprueba el tipo real de los archivos subidos y hay límites de intentos en el inicio de sesión, el registro y los comentarios.

> **Guarda tu `DATA_KEY`.** Si la pierdes, los datos y los respaldos no se pueden descifrar.

---

## Uso en local

Requiere Node.js 18.17 o superior.

```bash
npm install
cp .env.example .env      # opcional: define ADMIN_USER y ADMIN_PASS
npm run local             # o: npm start
```

- Portal: http://localhost:3000
- Panel: http://localhost:3000/admin (si no definiste `ADMIN_PASS`, entra con `admin` / `admin123` y cámbiala en *Cuenta admin*)

En local los datos se guardan cifrados en `datos/`. Si no defines `DATA_KEY`, se crea una clave en `datos/clave-local.key`.

**Actualizar desde la versión 2:** deja tus antiguos `datos/*.json` donde están y arranca. Se convierten solos: las contraseñas pasan a hash, se guarda una copia cifrada del original (`legado-*.enc`) y se borran los JSON en texto plano.

## Publicar en Render

El disco de Render se borra en cada reinicio, así que los datos se guardan en un repositorio de GitHub.

1. **Crea un repositorio privado vacío** para los datos, por ejemplo `mi-portal-datos`. Debe ser distinto del repositorio de la web.
2. **Crea un token** en GitHub → *Settings → Developer settings → Fine-grained tokens*:
   - *Repository access*: solo `mi-portal-datos`.
   - *Permissions → Contents*: **Read and write**.
3. Sube este proyecto a GitHub y, en Render, elige **New → Blueprint** con ese repositorio. `render.yaml` crea el servicio.
4. Rellena las variables:
   - `GITHUB_OWNER`: tu usuario u organización.
   - `GITHUB_REPO`: `mi-portal-datos`.
   - `GITHUB_TOKEN`: el token del paso 2.
   - `PIN_REGISTRO` y `PUBLIC_URL`: opcionales.
5. `DATA_KEY` y `ADMIN_PASS` se generan solas. Cópialas desde *Environment* y **guarda `DATA_KEY`** en un lugar seguro.
6. Entra en `https://tu-app.onrender.com/admin`. En *Datos y respaldos → Probar conexión* comprueba que GitHub funciona.

Cómo se comporta:
- Los cambios se agrupan y se suben a GitHub a los pocos segundos.
- Al apagarse, el servidor sube lo pendiente.
- Si GitHub no responde al arrancar, el servidor **no arranca** en lugar de empezar con datos vacíos.

## Guardar en Google Drive (alternativa a GitHub)

La app crea una carpeta `nexus-data` en tu Drive y solo puede ver lo que ella crea.

1. En <https://console.cloud.google.com> crea un proyecto y activa **Google Drive API** (y **Gmail API** si quieres los codigos por correo).
2. En *Google Auth Platform* configura la pantalla de consentimiento (usuario externo) y **publica la app** (*In production*). En modo *Testing* el acceso caduca a los 7 dias. Al vincular, Google puede avisar de que la app no esta verificada: es tu propia app.
3. En *Clients* crea un cliente de tipo **Desktop app** y copia el ID y el secreto a `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
4. En tu PC ejecuta `npm run vincular-google`, abre la direccion que aparece y acepta. Opciones: `-- --solo-drive` o `-- --solo-correo`.
5. Pon `STORAGE=drive` y una `DATA_KEY` larga, y arranca.
6. En Render, copia a *Environment*: `STORAGE`, `DATA_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` (y `GOOGLE_GMAIL`).

**Pasar datos que ya tienes a Drive:** cambiar `STORAGE` no mueve nada; el destino nuevo empieza vacio. Antes de cambiar, descarga el respaldo cifrado desde *Datos y respaldos*; despues restauralo. Debe usarse la misma `DATA_KEY` (si venias de local sin `DATA_KEY`, es el contenido de `datos/clave-local.key`). El respaldo no incluye imagenes ni audio subidos: vuelve a subirlos.

## Verificacion en 2 pasos del admin

Se activa en *Panel → Cuenta admin*. Al activarla se muestran 8 codigos de respaldo de un solo uso.

- **App de autenticacion** (Google Authenticator, Microsoft Authenticator, Authy): no necesita configurar nada.
- **Codigo por correo**, con una de estas opciones:
  - `GMAIL_USER` y `GMAIL_APP_PASSWORD` (una [contrasena de aplicacion](https://myaccount.google.com/apppasswords), requiere tener la verificacion en 2 pasos de Google). No funciona en Render gratuito, que bloquea SMTP.
  - Cuenta vinculada con `npm run vincular-google` (pasos de arriba): funciona tambien en Render gratuito.

**Si pierdes el acceso:** usa un codigo de respaldo. Sin ellos, arranca una vez con `ADMIN_RESET=true` (desactiva los 2 pasos y vuelve a `ADMIN_USER` / `ADMIN_PASS`) y despues quita esa variable.

## Patreon

1. En el panel, abre **Patreon** y pega la URL de tu página. Con eso aparece el botón *Apoyar*.
2. Para dar niveles automáticamente, crea un cliente en <https://www.patreon.com/portal/registration/register-clients>:
   - En *Redirect URIs* pega la URL que muestra el panel (`https://tu-dominio/api/patreon/callback`).
   - Copia el Client ID, el Client Secret y el Creator Access Token en el panel.
3. Pulsa **Cargar niveles desde Patreon**. El tier más barato es el nivel 1, el siguiente el nivel 2, y así sucesivamente.

Cómo se asignan los niveles:
- Cada usuario vincula su cuenta desde su perfil.
- Su nivel efectivo es el mayor entre el de Patreon y el que le asignes a mano.
- Los niveles se revalidan cada 12 horas.
- Cualquier nivel quita los anuncios.

## Anuncios

En **Anuncios** puedes pegar el código de un banner (se ejecuta aislado en un iframe), usar un banner por imagen o un *Direct Link*. Consulta [GUIA_ADSTERRA.md](GUIA_ADSTERRA.md).

## Estructura

```
server.js              Arranque de Express, páginas y cierre ordenado
src/config.js          Variables de entorno
src/cifrado.js         AES-256-GCM, scrypt, tokens
src/db.js              Base de datos en memoria con guardado cifrado
src/almacen/           Adaptadores: disco local, GitHub y Google Drive
src/google.js          Acceso a la cuenta de Google vinculada
src/correo.js          Envio de codigos con Gmail
src/totp.js            Codigos de app de autenticacion
scripts/               Vinculacion de la cuenta de Google
src/modelo.js          Valores por defecto y normalización de datos
src/migrar.js          Conversión de los datos de la versión 2
src/seguridad.js       Sesiones, límites de intentos, baneos, presencia
src/patreon.js         OAuth y niveles de Patreon
src/rutas/publico.js   API del portal
src/rutas/admin.js     API del panel
src/creditos.js        Créditos de la plantilla
public/                Portal, panel y páginas legales
```

## Créditos

Plantilla **Cyber Nexus** creada por **MrIndi** — <https://github.com/mrini2010-code/cyber-nexus>.

Puedes usarla, modificarla y publicarla según la licencia [MIT](LICENSE). Como reconocimiento, te pido que mantengas la línea *"Hecho con la plantilla Cyber Nexus"* en el pie de página.
