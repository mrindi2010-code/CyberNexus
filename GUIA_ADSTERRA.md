# Guia de Adsterra en Cyber Nexus

Esta guia te explica paso a paso como configurar **Adsterra** para monetizar tu portal de recursos con Cyber Nexus.

---

## Que necesitas

1. Una cuenta en **Adsterra**: https://adsterra.com/
2. Tu portal Cyber Nexus corriendo (local o en Render)
3. Acceso al panel de administracion de tu portal

---

## Paso 1: Crear una cuenta en Adsterra

1. Ve a https://adsterra.com/
2. Haz clic en **Sign Up** (arriba a la derecha)
3. Registrate como **Publisher** (Editor)
4. Completa tus datos (nombre, email, contrasena)
5. Confirma tu email
6. Inicia sesion en el panel de Adsterra

> **Nota:** Adsterra es una red de anuncios que permite monetizar sitios web. A diferencia de Monetag, Adsterra no requiere verificacion de dominio ni meta tags complicados. Solo necesitas los links.

---

## Paso 2: Obtener tu Smart Link (Direct Link)

El Smart Link es el link que se abre en una nueva pestana antes de que el usuario vaya al recurso. Es el que mas dinero genera.

1. En el panel de Adsterra, ve a la seccion **Direct Link** (o busca "Smart Link" en el menu)
2. Haz clic en **Create** o **Add new**
3. Selecciona el tipo de trafico que recibes (General / Downloads / etc.)
4. Elige los formatos que quieres permitir (Popunder, Push, Interstitial, etc.)
5. Guarda y copia el link que te dan. Se ve algo asi:

```
https://alwingulla.com/4/1234567
```

Este link es tu **Direct Link**. Guardalo para despues.

---

## Paso 3: Obtener un Banner (Script de Adsterra)

El banner de Adsterra se genera con un **script HTML**, no con una imagen fija. Esto permite que Adsterra muestre diferentes anuncios automaticamente.

1. En el panel de Adsterra, ve a **Banners** o **Banner Ads**
2. Haz clic en **Create** o **Add new**
3. Selecciona el tamano **728x90** (Leaderboard)
4. Tambien puedes usar **468x60** o **320x50**
5. Adsterra te dara un codigo como este:

```html
<script type="text/javascript">
    atOptions = {
        'key' : 'f0179f492df65a230728b32715b74401',
        'format' : 'iframe',
        'height' : 90,
        'width' : 728,
        'params' : {}
    };
</script>
<script type="text/javascript" src="https://www.highrevenueformat.com/f0179f492df65a230728b32715b74401/invoke.js"></script>
```

6. **Copia TODO el codigo** (ambos bloques `<script>`)
7. Pegalo en el campo **"Codigo HTML/Script del banner"** en Cyber Nexus

> **Por que no sale imagen?** El script de Adsterra genera un iframe dinamico. A veces tarda unos segundos en cargar. Si ves solo una X, puede ser que:
> - El script necesita que tu sitio este en un dominio real (no localhost)
> - Adsterra esta cargando el anuncio
> - Prueba desde Render con tu URL publica

### Opcion alternativa: Usar una imagen propia

Si prefieres un banner con imagen fija en vez de script:
1. Crea una imagen de 728x90 px
2. Subela a **Imgur** (https://imgur.com/upload)
3. Copia el link directo de la imagen
4. Usa los campos "URL del banner" y "Link de destino" en Cyber Nexus
5. Deja vacio el campo "Codigo HTML/Script"

---

## Paso 4: Configurar en Cyber Nexus

1. Entra al **Panel de Administracion** de tu portal:
   - Local: http://localhost:3000/admin
   - Render: https://tu-url.onrender.com/admin

2. Ve a la seccion **Anuncios** y haz clic en **CONFIGURAR**

3. Completa los campos:

### Banner con Script (RECOMENDADO - Adsterra)

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **Codigo HTML/Script** | Pega el codigo `<script>` completo que te da Adsterra | `<script>atOptions={...};</script><script src="..."></script>` |

### Banner por Imagen (alternativa)

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **URL del banner (imagen)** | Link directo a la imagen (termina en .jpg/.png) | `https://i.imgur.com/mitbanner.jpg` |
| **Link de destino del banner** | Link al que lleva al hacer clic | `https://alwingulla.com/4/1234567` |

### Direct Link / Smart Link

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **Direct Link** | Tu Smart Link de Adsterra | `https://alwingulla.com/4/1234567` |

4. Haz clic en **GUARDAR**

---

## Paso 5: Probar que funciona

1. Abre tu portal en modo incognito (sin iniciar sesion)
2. Deberias ver el **banner superior** arriba de todo
3. Haz clic en cualquier enlace de recursos
4. Deberia abrirse tu **Direct Link** en una nueva pestana
5. El recurso se abre en la pestana actual

### Para verificar que los usuarios con Patreon no ven anuncios:

1. Vincula una cuenta de Patreon (o usa el tag "ADS FORZADO: OFF" desde el admin)
2. Con el usuario logueado y Patreon activo, los anuncios desaparecen
3. El banner no se muestra y los enlaces van directo al recurso

---

## Redes alternativas a Adsterra

Si Adsterra no te acepta, puedes usar cualquiera de estas:

| Red | URL | Tipo |
|-----|-----|------|
| **Adsterra** | https://adsterra.com/ | Banner + Smart Link + Popunder |
| **PropellerAds** | https://propellerads.com/ | Popunder + Push + Interstitial |
| **PopAds** | https://popads.net/ | Popunder |
| **ExoClick** | https://exoclick.com/ | Banner + Popunder + Video |
| **HilltopAds** | https://hilltopads.com/ | Popunder + Push |

Todas funcionan igual en Cyber Nexus: solo necesitas el link directo (smart link) y opcionalmente el link de un banner.

---

## Variables de entorno en Render (opcional)

Si prefieres configurar los anuncios directamente en Render sin entrar al panel admin:

```env
ADS_BANNER_SCRIPT=<script>atOptions={...};</script><script src="..."></script>
ADS_DIRECT_LINK=https://alwingulla.com/4/1234567
```

O si usas banner por imagen:

```env
ADS_BANNER_URL=https://i.imgur.com/tubanner.jpg
ADS_BANNER_LINK=https://alwingulla.com/4/1234567
ADS_DIRECT_LINK=https://alwingulla.com/4/1234567
```

Estas variables se aplican al iniciar el servidor. Puedes cambiarlas luego desde el panel admin.

---

## Preguntas frecuentes

**P: Por que no veo los anuncios?**
R: Si estas logueado con un usuario que tiene Patreon activo o sinAnunciosForzado, los anuncios se ocultan. Prueba en modo incognito.

**P: Puedo usar solo el Direct Link sin banner?**
R: Si. Deja el campo de banner vacio y solo configura el Direct Link.

**P: Puedo usar solo el banner sin Direct Link?**
R: Si. Deja el campo de Direct Link vacio y solo configura el banner.

**P: Los usuarios con Patreon ven los anuncios?**
R: No. Cualquier usuario con nivelPatreon >= 1 o sinAnunciosForzado = true no vera ni el banner ni el direct link.

**P: Cuanto dinero puedo ganar?**
R: Depende del trafico. Con Adsterra, un Smart Link puede generar entre $1 y $5 por cada 1000 visitas (CPM), dependiendo del pais de origen del visitante.

**P: Necesito verificar mi dominio?**
R: No. Cyber Nexus no requiere verificacion de dominio. Solo pega los links y listo.
