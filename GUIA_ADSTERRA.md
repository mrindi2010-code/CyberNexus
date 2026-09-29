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

## Paso 3: Obtener un Banner (Banner Ad)

El banner es la imagen que aparece arriba de todo en tu portal.

1. En el panel de Adsterra, ve a **Banners** o **Banner Ads**
2. Haz clic en **Create** o **Add new**
3. Selecciona el tamano **728x90** (Leaderboard) - es el que mejor se ve en la parte superior
4. Tambien puedes usar **468x60** o **320x50** si prefieres
5. Guarda y copia el link del banner. Se ve algo asi:

```
https://alwingulla.com/4/1234567?var=banner728
```

Este link es tu **Banner Link**. Guardalo.

### Opcion alternativa: Usar una imagen propia

Si no quieres usar el banner de Adsterra directamente, puedes:
1. Descargar la imagen del banner de Adsterra (o crear tu propia imagen promocional)
2. Subirla a **Imgur** (https://imgur.com/upload)
3. Copiar el link directo de la imagen (termina en .jpg o .png)
4. Usar ese link como URL del banner
5. El link de destino del banner sera tu Smart Link de Adsterra

---

## Paso 4: Configurar en Cyber Nexus

1. Entra al **Panel de Administracion** de tu portal:
   - Local: http://localhost:3000/admin
   - Render: https://tu-url.onrender.com/admin

2. Ve a la seccion **Anuncios** y haz clic en **CONFIGURAR**

3. Completa los campos:

### Banner Superior

| Campo | Que poner | Ejemplo |
|-------|-----------|---------|
| **URL del banner (imagen)** | Link directo a la imagen del banner (termina en .jpg/.png) o el link del banner de Adsterra | `https://i.imgur.com/mitbanner.jpg` |
| **Link de destino del banner** | Tu Smart Link de Adsterra o el link al que quieres que lleve el banner | `https://alwingulla.com/4/1234567` |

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
