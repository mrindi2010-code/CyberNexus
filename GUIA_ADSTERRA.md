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
7. Pegalo en el campo **"Banner por codigo (script)"** del panel (seccion **Anuncios**)

> **Por que no sale imagen?** El script de Adsterra genera un iframe dinamico. A veces tarda unos segundos en cargar. Si ves solo una X, puede ser que:
> - El script necesita que tu sitio este en un dominio real (no localhost)
> - Adsterra esta cargando el anuncio
> - Prueba desde Render con tu URL publica

### Opcion alternativa: Usar una imagen propia

Si prefieres un banner con imagen fija en vez de script:
1. Crea una imagen de 728x90 px
2. Subela con el boton **Subir** del campo "Banner por imagen" (o pega una URL https://)
3. Rellena "Enlace del banner por imagen"
4. Deja vacio el campo "Banner por codigo (script)"

---

## Paso 4: Configurar en Cyber Nexus

1. Entra al **Panel de Administracion** de tu portal:
   - Local: http://localhost:3000/admin
   - Render: https://tu-url.onrender.com/admin

2. Ve a la seccion **Anuncios** del menu lateral y activa **Mostrar anuncios**

3. Completa los campos:

### Banner con Script (RECOMENDADO - Adsterra)

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **Banner por codigo (script)** | Pega el codigo `<script>` completo que te da Adsterra | `<script>atOptions={...};</script><script src="..."></script>` |

### Banner por Imagen (alternativa)

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **Banner por imagen** | Link directo a la imagen (termina en .jpg/.png) | `https://i.imgur.com/mitbanner.jpg` |
| **Enlace del banner por imagen** | Link al que lleva al hacer clic | `https://alwingulla.com/4/1234567` |

### Direct Link / Smart Link

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **Direct Link / Smart Link** | Tu Smart Link de Adsterra | `https://alwingulla.com/4/1234567` |

4. Pulsa **Guardar**

---

## Paso 5: Probar que funciona

1. Abre tu portal en modo incognito con un usuario sin nivel (o sin sesion si activaste "Contenido visible sin iniciar sesion")
2. Deberias ver el **banner superior** arriba de todo
3. Haz clic en cualquier enlace de recursos
4. Deberia abrirse tu **Direct Link** en una nueva pestana
5. El recurso se abre en la pestana actual

### Para verificar que los usuarios con Patreon no ven anuncios:

1. Vincula una cuenta de Patreon, o en **Usuarios** edita al usuario y activa "Sin anuncios (forzado)" o asignale un nivel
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

## Preguntas frecuentes

**P: Por que no veo los anuncios?**
R: Si estas logueado con un usuario que tiene algun nivel (Patreon o manual) o "Sin anuncios (forzado)", los anuncios se ocultan. Prueba en modo incognito.

**P: Puedo usar solo el Direct Link sin banner?**
R: Si. Deja el campo de banner vacio y solo configura el Direct Link.

**P: Puedo usar solo el banner sin Direct Link?**
R: Si. Deja el campo de Direct Link vacio y solo configura el banner.

**P: Los usuarios con Patreon ven los anuncios?**
R: No. Cualquier usuario con nivel 1 o superior, o con "Sin anuncios (forzado)", no vera ni el banner ni el direct link.

**P: Cuanto dinero puedo ganar?**
R: Depende del trafico. Con Adsterra, un Smart Link puede generar entre $1 y $5 por cada 1000 visitas (CPM), dependiendo del pais de origen del visitante.

**P: Necesito verificar mi dominio?**
R: No. Cyber Nexus no requiere verificacion de dominio. Solo pega los links y listo.
