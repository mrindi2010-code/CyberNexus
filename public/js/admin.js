/* ============================================================
   CYBER NEXUS - Logica del panel de administracion
   Espanol ASCII, sin caracteres especiales
   ============================================================ */

// ---------- Estado global ----------
let credenciales = {
    usuario: localStorage.getItem('nexus_admin_usuario') || '',
    clave: localStorage.getItem('nexus_admin_clave') || ''
};
let datosSistema = { categorias: [], enlaces: [], tiers: [] };
let usuariosSistema = [];
let graficaActual = null;
let configuracionSistema = {};
let sseConexion = null;

// ============================================================
//  UTILIDADES
// ============================================================
function escaparHtml(texto) {
    return String(texto || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function cabecerasAdmin(extra = {}) {
    return {
        'x-admin-usuario': encodeURIComponent(credenciales.usuario),
        'x-admin-clave': encodeURIComponent(credenciales.clave),
        ...extra
    };
}

function colorDesdeTexto(texto) {
    let hash = 0;
    for (let i = 0; i < texto.length; i++) hash = texto.charCodeAt(i) + ((hash << 5) - hash);
    return `hsl(${Math.abs(hash) % 360}, 80%, 55%)`;
}

function htmlAvatar(nombre, fotoPerfil, tamano = 36) {
    if (fotoPerfil) {
        return `<img class="avatar" style="width:${tamano}px;height:${tamano}px;" src="${escaparHtml(fotoPerfil)}" alt="Foto" onerror="this.outerHTML=htmlAvatar('${escaparHtml(nombre)}','',${tamano})">`;
    }
    const inicial = (nombre || '?').trim().charAt(0).toUpperCase();
    const color = colorDesdeTexto(nombre || '?');
    return `<div class="avatar avatar-inicial" style="width:${tamano}px;height:${tamano}px;background:${color};border-color:${color};font-size:${Math.round(tamano * 0.4)}px;">${escaparHtml(inicial)}</div>`;
}

function cerrarModal(id) { document.getElementById(id).classList.add('oculto'); }

// ============================================================
//  AUTENTICACION DEL ADMINISTRADOR (usuario + clave)
// ============================================================
async function autenticarAdmin(evento) {
    if (evento) evento.preventDefault();
    const entradaUsuario = document.getElementById('admin-usuario');
    const entradaClave = document.getElementById('admin-clave');
    const usuario = (entradaUsuario && entradaUsuario.value.trim()) || credenciales.usuario;
    const clave = (entradaClave && entradaClave.value) || credenciales.clave;
    if (!usuario || !clave) return;

    try {
        const res = await fetch('/api/admin/verificar', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-admin-usuario': encodeURIComponent(usuario),
                'x-admin-clave': encodeURIComponent(clave)
            },
            body: JSON.stringify({ adminUsuario: usuario, adminClave: clave })
        });
        if (res.ok) {
            credenciales = { usuario, clave };
            localStorage.setItem('nexus_admin_usuario', usuario);
            localStorage.setItem('nexus_admin_clave', clave);
            document.getElementById('pantalla-acceso').classList.add('oculto');
            document.getElementById('panel-principal').classList.remove('oculto');
            document.getElementById('error-acceso').classList.add('oculto');
            cargarTodo();
        } else {
            document.getElementById('error-acceso').classList.remove('oculto');
        }
    } catch (e) {
        alert('Error de conexion con el servidor.');
    }
}

function cerrarSesionAdmin() {
    localStorage.removeItem('nexus_admin_usuario');
    localStorage.removeItem('nexus_admin_clave');
    location.reload();
}

async function cargarTodo() {
    await Promise.all([
        cargarContenido(),
        cargarComentarios(),
        cargarUsuarios(),
        cargarEstadisticas(),
        cargarSolicitudes(),
        cargarCloudVMs(),
        cargarConfig(),
        cargarPatreonTiers()
    ]);
    iniciarAutoActualizacion();
    iniciarSSE();
    // Refrescar la lista de usuarios cada 10s: presencia online/offline casi en vivo
    setInterval(() => {
        cargarUsuarios();
        cargarSolicitudes();
        cargarCloudVMs();
    }, 10000);
}

// ============================================================
//  ESTADISTICAS Y GRAFICA DE CLICS
// ============================================================
let serieCompleta = null;   // serie completa desde el despliegue
let adsConfigurado = false;
let rangoActual = 'semana';
let temporizadorStats = null;

async function cargarEstadisticas(manual) {
    try {
        const res = await fetch('/api/admin/estadisticas', { headers: cabecerasAdmin() });
        if (!res.ok) return;
        const datos = await res.json();
        serieCompleta = datos.serie;
        adsConfigurado = datos.adsConfigurado;
        dibujarResumen(datos.resumen);
        dibujarGrafica();
        dibujarNotaAds(datos.adsConfigurado);
        if (manual) {
            const nota = document.getElementById('nota-ads');
            if (nota) nota.innerText = '// Actualizado: ' + new Date().toLocaleTimeString();
        }
    } catch (e) {
        console.error(e);
    }
}

// Auto-actualizacion cada 30 minutos (y al entrar al panel)
function iniciarAutoActualizacion() {
    if (temporizadorStats) clearInterval(temporizadorStats);
    temporizadorStats = setInterval(() => cargarEstadisticas(false), 30 * 60 * 1000);
}

function cambiarRango(rango) {
    rangoActual = rango;
    document.querySelectorAll('#selector-rango .boton-rango').forEach(b => {
        b.classList.toggle('activo', b.dataset.rango === rango);
    });
    dibujarGrafica();
}

// Recorta la serie completa al rango elegido
function serieSegunRango() {
    if (!serieCompleta) return { etiquetas: [], valores: [], tipo: 'dia' };
    if (rangoActual === 'hoy') {
        return { etiquetas: serieCompleta.horas || [], valores: serieCompleta.clicsHora || [], tipo: 'hora' };
    }
    const dias = { semana: 7, mes: 30, ano: 365, todo: Infinity }[rangoActual] || 7;
    const total = serieCompleta.dias.length;
    const desde = Math.max(0, total - dias);
    return {
        etiquetas: serieCompleta.dias.slice(desde),
        valores: serieCompleta.clics.slice(desde),
        tipo: 'dia'
    };
}

function dibujarResumen(resumen) {
    const rejilla = document.getElementById('resumen-rejilla');
    const elementos = [
        { numero: resumen.clicsTotales, etiqueta: 'Clics Monetag', clase: '' },
        { numero: resumen.usuariosTotales, etiqueta: 'Usuarios', clase: '' },
        { numero: resumen.usuariosEnLinea, etiqueta: 'En linea', clase: 'acento-verde', id: 'resumen-en-linea' },
        { numero: resumen.usuariosBaneados, etiqueta: 'Baneados', clase: 'acento-magenta' },
        { numero: resumen.enlacesTotales, etiqueta: 'Enlaces', clase: '' },
        { numero: resumen.comentariosTotales, etiqueta: 'Comentarios', clase: '' }
    ];
    rejilla.innerHTML = elementos.map(e => `
        <div class="resumen-tarjeta ${e.clase}">
            <div class="resumen-numero"${e.id ? ` id="${e.id}"` : ''}>${e.numero}</div>
            <div class="resumen-etiqueta">${e.etiqueta}</div>
        </div>`).join('');
}

function dibujarGrafica() {
    const lienzo = document.getElementById('grafica-ganancias');
    if (graficaActual) graficaActual.destroy();
    if (!serieCompleta) return;

    const { etiquetas, valores, tipo } = serieSegunRango();

    // Resumen del rango (total, maximo, promedio) sobre la grafica
    const totalRango = valores.reduce((a, b) => a + b, 0);
    const maximo = valores.length ? Math.max(...valores) : 0;
    const promedio = valores.length ? (totalRango / valores.length) : 0;
    const resumenRango = document.getElementById('grafica-resumen-rango');
    if (resumenRango) {
        const nombres = { hoy: 'HOY (por hora)', semana: 'ULTIMOS 7 DIAS', mes: 'ULTIMOS 30 DIAS', ano: 'ULTIMO ANO', todo: 'DESDE EL DESPLIEGUE' };
        resumenRango.innerHTML = `
            <span class="dato-rango">${nombres[rangoActual]}</span>
            <span class="dato-rango acento-cian"><i class="fa-solid fa-computer-mouse"></i> ${totalRango} clics</span>
            <span class="dato-rango"><i class="fa-solid fa-arrow-trend-up"></i> max ${maximo}/${tipo === 'hora' ? 'hora' : 'dia'}</span>
            <span class="dato-rango"><i class="fa-solid fa-chart-simple"></i> prom ${promedio.toFixed(1)}</span>`;
    }

    // Estilo tipo grafica financiera: area con degradado, puntos adaptativos
    const contexto = lienzo.getContext('2d');
    const degradado = contexto.createLinearGradient(0, 0, 0, lienzo.parentElement.clientHeight || 260);
    degradado.addColorStop(0, 'rgba(0, 229, 255, 0.35)');
    degradado.addColorStop(1, 'rgba(0, 229, 255, 0.01)');

    // Tamaño adaptativo: muchos puntos = sin puntos visibles ni etiquetas densas
    const muchos = valores.length > 60;

    graficaActual = new Chart(lienzo, {
        type: 'line',
        data: {
            labels: etiquetas,
            datasets: [{
                label: tipo === 'hora' ? 'Clics por hora (hoy)' : 'Clics al Direct Link',
                data: valores,
                borderColor: '#00e5ff',
                borderWidth: 2,
                backgroundColor: degradado,
                fill: true,
                tension: 0.3,
                pointRadius: muchos ? 0 : 3,
                pointHoverRadius: 5,
                pointBackgroundColor: '#00e5ff',
                pointBorderColor: '#07070d'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: '#9aa0b5', font: { family: 'Share Tech Mono', size: 11 } } },
                tooltip: {
                    backgroundColor: 'rgba(10, 12, 20, 0.95)',
                    borderColor: '#00e5ff',
                    borderWidth: 1,
                    titleColor: '#00e5ff',
                    bodyColor: '#e8e8f0',
                    titleFont: { family: 'Share Tech Mono' },
                    bodyFont: { family: 'Share Tech Mono' },
                    callbacks: {
                        title: (items) => {
                            const v = items[0].label || '';
                            return tipo === 'hora' ? v : 'Fecha: ' + v;
                        },
                        label: (item) => ` ${item.dataset.label}: ${item.parsed.y}`
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: '#5b6076',
                        font: { size: 10, family: 'Share Tech Mono' },
                        maxTicksLimit: 12,
                        maxRotation: 0
                    },
                    grid: { color: 'rgba(35,40,66,0.5)' }
                },
                y: {
                    beginAtZero: true,
                    ticks: { color: '#00e5ff', precision: 0, font: { family: 'Share Tech Mono' } },
                    grid: { color: 'rgba(35,40,66,0.5)' }
                }
            }
        }
    });
}

function dibujarNotaAds(configurado) {
    const nota = document.getElementById('nota-ads');
    if (!nota) return;
    if (!configurado) {
        nota.innerText = '// Define el Direct Link o Banner en la seccion Anuncios para empezar a monetizar.';
    } else {
        nota.innerText = '// Anuncios configurados. Los clics se registran automaticamente en la grafica.';
    }
}

// ============================================================
//  CATEGORIAS
// ============================================================
async function cargarContenido() {
    const res = await fetch('/api/admin/contenido', { headers: cabecerasAdmin() });
    if (!res.ok) return;
    datosSistema = await res.json();
    dibujarCategorias();
    dibujarEnlaces();
}

function dibujarCategorias() {
    const rejilla = document.getElementById('rejilla-categorias');
    rejilla.innerHTML = '';
    if (datosSistema.categorias.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// Sin categorias. Crea la primera.</p>';
        return;
    }
    datosSistema.categorias.forEach((cat, idx) => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.style.borderColor = cat.color || '#00e5ff';
        tarjeta.innerHTML = `
            <div class="espacio-entre">
                <div class="flex-centro" style="gap: 12px;">
                    <i class="${escaparHtml(cat.icono || 'fa-solid fa-folder')}" style="font-size:22px;color:${cat.color}"></i>
                    <div>
                        <div class="tarjeta-titulo">${escaparHtml(cat.nombre)}</div>
                        <span class="texto-mudo texto-mono" style="font-size:11px;">${escaparHtml(cat.color)}</span>
                    </div>
                </div>
                <div class="grupo-botones">
                    <button class="boton boton-pequeno" onclick="prepararModalCategoria(${idx})"><i class="fa-solid fa-pen"></i></button>
                    <button class="boton boton-pequeno boton-magenta" onclick="eliminarCategoria(${idx})"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>`;
        rejilla.appendChild(tarjeta);
    });
}

function prepararModalCategoria(idx = null) {
    const existe = idx !== null && datosSistema.categorias[idx];
    document.getElementById('categoria-indice').value = existe ? idx : '';
    document.getElementById('categoria-nombre').value = existe ? datosSistema.categorias[idx].nombre : '';
    document.getElementById('categoria-icono').value = existe ? (datosSistema.categorias[idx].icono || 'fa-solid fa-folder') : 'fa-solid fa-folder';
    document.getElementById('categoria-color').value = existe ? (datosSistema.categorias[idx].color || '#00e5ff') : '#00e5ff';
    document.getElementById('categoria-sensible').checked = existe ? Boolean(datosSistema.categorias[idx].sensible) : false;
    document.getElementById('titulo-modal-categoria').innerText = existe ? 'EDITAR CATEGORIA' : 'NUEVA CATEGORIA';
    document.getElementById('modal-categoria').classList.remove('oculto');
}

async function guardarCategoria() {
    const indiceCrudo = document.getElementById('categoria-indice').value;
    const cuerpo = {
        indice: indiceCrudo !== '' ? parseInt(indiceCrudo) : null,
        nombre: document.getElementById('categoria-nombre').value.trim(),
        icono: document.getElementById('categoria-icono').value.trim(),
        color: document.getElementById('categoria-color').value,
        sensible: document.getElementById('categoria-sensible').checked
    };
    const res = await fetch('/api/admin/guardar-categoria', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(cuerpo)
    });
    if (res.ok) { cerrarModal('modal-categoria'); cargarContenido(); }
    else { const d = await res.json(); alert(d.error || 'Error al guardar.'); }
}

async function eliminarCategoria(idx) {
    if (!confirm('Eliminar esta categoria y todos sus enlaces?')) return;
    await fetch('/api/admin/eliminar-categoria', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ indice: idx })
    });
    cargarContenido();
}

// ============================================================
//  ENLACES
// ============================================================
function dibujarEnlaces() {
    const rejilla = document.getElementById('rejilla-enlaces');
    rejilla.innerHTML = '';
    if (datosSistema.enlaces.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// Sin enlaces. Agrega el primero.</p>';
        return;
    }
    datosSistema.enlaces.forEach((enlace, idx) => {
        const categoriasDelEnlace = Array.isArray(enlace.categorias) ? enlace.categorias : (enlace.categoria ? [enlace.categoria] : []);
        const categoria = datosSistema.categorias.find(c => c.nombre === categoriasDelEnlace[0]) || {};
        const color = enlace.usarColorCategoria ? (categoria.color || '#00e5ff') : (enlace.colorPersonalizado || '#00e5ff');
        const insigniasCategorias = categoriasDelEnlace.map(nombreCat => {
            const cat = datosSistema.categorias.find(c => c.nombre === nombreCat) || {};
            const colorCat = cat.color || color;
            const marcaSensible = cat.sensible ? ' <i class="fa-solid fa-triangle-exclamation" title="Contenido sensible"></i>' : '';
            return `<span class="insignia" style="border-color:${colorCat};color:${colorCat};">${escaparHtml(nombreCat)}${marcaSensible}</span>`;
        }).join(' ');
        const encuadre = enlace.encuadreImagen || { x: 50, y: 50, ajuste: 'cover' };
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.style.borderColor = color;

        const previa = enlace.vistaPrevia
            ? `<div class="tarjeta-vista-previa" style="height:100px;"><img src="${escaparHtml(enlace.vistaPrevia)}" alt="Vista previa" style="object-fit:${encuadre.ajuste};object-position:${encuadre.x}% ${encuadre.y}%;" onerror="this.parentElement.innerHTML='<span class=&quot;texto-mudo texto-mono&quot; style=&quot;font-size:11px&quot;>ERROR DE IMAGEN</span>';"></div>`
            : `<div class="tarjeta-vista-previa" style="height:50px;"><span class="texto-mudo texto-mono" style="font-size:11px;">SIN VISTA PREVIA</span></div>`;

        const tierReq = enlace.tierRequerido || 0;
        const tierBadge = tierReq > 0 ? ` <span class="insignia" style="border-color:#ff00ff;color:#ff00ff;">T${tierReq}</span>` : '';
        tarjeta.innerHTML = `
            <div class="espacio-entre">
                <span>${insigniasCategorias}${tierBadge}</span>
                <span class="texto-mudo texto-mono" style="font-size:10px;">${enlace.premium ? '<span style="color:#ffb300;"><i class="fa-solid fa-star"></i> PREMIUM</span> ' : ''}${enlace.usarColorCategoria ? '[COLOR CAT]' : '[COLOR PROPIO]'}</span>
            </div>
            <h4 class="tarjeta-titulo">${escaparHtml(enlace.titulo)}</h4>
            ${previa}
            <p class="texto-cian texto-mono" style="font-size:11px;word-break:break-all;">${escaparHtml(enlace.url)}</p>
            ${enlace.descripcion ? `<p class="tarjeta-texto">${escaparHtml(enlace.descripcion)}</p>` : ''}
            <div class="grupo-botones" style="border-top:1px solid var(--borde);padding-top:12px;">
                <button class="boton boton-pequeno" onclick="prepararModalEnlace(${idx})"><i class="fa-solid fa-pen"></i> EDITAR</button>
                <button class="boton boton-pequeno boton-magenta" onclick="eliminarEnlace(${idx})"><i class="fa-solid fa-trash"></i> BORRAR</button>
            </div>`;
        rejilla.appendChild(tarjeta);
    });
}

function alternarColorPersonalizado() {
    const usarCategoria = document.getElementById('enlace-usar-color-categoria').checked;
    document.getElementById('contenedor-color-personalizado').classList.toggle('oculto', usarCategoria);
}

// ---------- Encuadre del banner (punto focal + modo de ajuste) ----------
function obtenerEncuadreModal() {
    return {
        x: parseFloat(document.getElementById('enlace-encuadre-x').value) || 50,
        y: parseFloat(document.getElementById('enlace-encuadre-y').value) || 50,
        ajuste: document.getElementById('enlace-ajuste').value || 'cover'
    };
}

function actualizarVistaPreviaModal() {
    const url = document.getElementById('enlace-vista-previa').value.trim();
    const contenedor = document.getElementById('contenedor-previa');
    const encuadre = obtenerEncuadreModal();
    if (!url) {
        contenedor.innerHTML = '<span class="texto-mudo texto-mono" style="font-size:11px;position:relative;z-index:1;">SIN IMAGEN DE VISTA PREVIA</span>';
        return;
    }
    contenedor.innerHTML = `
        <img src="${escaparHtml(url)}" alt="Vista previa"
             style="position:absolute;inset:0;width:100%;height:100%;object-fit:${encuadre.ajuste};object-position:${encuadre.x}% ${encuadre.y}%;pointer-events:none;"
             onerror="this.parentElement.innerHTML='<span class=&quot;texto-mudo texto-mono&quot; style=&quot;font-size:11px;position:relative;z-index:1;&quot;>ERROR DE IMAGEN</span>';">
        <div style="position:absolute;z-index:2;left:${encuadre.x}%;top:${encuadre.y}%;transform:translate(-50%,-50%);
                    width:18px;height:18px;border:2px solid var(--magenta);border-radius:50%;
                    box-shadow:0 0 10px var(--magenta);pointer-events:none;"></div>`;
}

// Los deslizadores X/Y mueven el punto focal (alternativa precisa al clic)
function actualizarEncuadreDesdeControles() {
    document.getElementById('enlace-encuadre-x').value = document.getElementById('enlace-focal-x').value;
    document.getElementById('enlace-encuadre-y').value = document.getElementById('enlace-focal-y').value;
    actualizarVistaPreviaModal();
}

// Sincroniza los deslizadores con los valores guardados
function sincronizarControlesEncuadre() {
    document.getElementById('enlace-focal-x').value = document.getElementById('enlace-encuadre-x').value;
    document.getElementById('enlace-focal-y').value = document.getElementById('enlace-encuadre-y').value;
}

// Clic o arrastre sobre la vista previa: fija el punto focal del banner
let arrastrandoFocal = false;

function moverPuntoFocal(evento) {
    const contenedor = document.getElementById('contenedor-previa');
    if (!document.getElementById('enlace-vista-previa').value.trim()) return;
    const rect = contenedor.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((evento.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((evento.clientY - rect.top) / rect.height) * 100));
    document.getElementById('enlace-encuadre-x').value = x.toFixed(1);
    document.getElementById('enlace-encuadre-y').value = y.toFixed(1);
    sincronizarControlesEncuadre();
    actualizarVistaPreviaModal();
}

document.addEventListener('mousedown', (evento) => {
    const contenedor = document.getElementById('contenedor-previa');
    if (!contenedor || !contenedor.contains(evento.target)) return;
    arrastrandoFocal = true;
    moverPuntoFocal(evento);
});
document.addEventListener('mousemove', (evento) => {
    if (arrastrandoFocal) moverPuntoFocal(evento);
});
document.addEventListener('mouseup', () => { arrastrandoFocal = false; });

function prepararModalEnlace(idx = null) {
    const grupoCategorias = document.getElementById('enlace-categorias');
    grupoCategorias.innerHTML = datosSistema.categorias.map(c => `
        <label class="chip-categoria">
            <input type="checkbox" class="casilla cat-enlace" value="${escaparHtml(c.nombre)}">
            <span><i class="${escaparHtml(c.icono || 'fa-solid fa-folder')}"></i> ${escaparHtml(c.nombre)}</span>
        </label>`).join('') || '<span class="texto-mudo texto-mono" style="font-size:11px;">// Primero crea una categoria</span>';

    const existe = idx !== null && datosSistema.enlaces[idx];
    const enlace = existe ? datosSistema.enlaces[idx] : {};
    const encuadre = enlace.encuadreImagen || { x: 50, y: 50, ajuste: 'cover' };
    document.getElementById('enlace-indice').value = existe ? idx : '';
    document.getElementById('enlace-titulo').value = enlace.titulo || '';
    document.getElementById('enlace-url').value = enlace.url || '';
    document.getElementById('enlace-vista-previa').value = enlace.vistaPrevia || '';
    document.getElementById('enlace-descripcion').value = enlace.descripcion || '';
    const categoriasDelEnlace = Array.isArray(enlace.categorias) ? enlace.categorias : (enlace.categoria ? [enlace.categoria] : []);
    document.querySelectorAll('.cat-enlace').forEach(casilla => {
        casilla.checked = categoriasDelEnlace.includes(casilla.value);
    });
    document.getElementById('enlace-usar-color-categoria').checked = existe ? Boolean(enlace.usarColorCategoria) : true;
    document.getElementById('enlace-premium').checked = Boolean(enlace.premium);
    document.getElementById('enlace-tier').value = String(enlace.tierRequerido || 0);
    document.getElementById('enlace-color').value = enlace.colorPersonalizado || '#00e5ff';
    document.getElementById('enlace-encuadre-x').value = encuadre.x;
    document.getElementById('enlace-encuadre-y').value = encuadre.y;
    document.getElementById('enlace-ajuste').value = encuadre.ajuste || 'cover';
    sincronizarControlesEncuadre();
    document.getElementById('titulo-modal-enlace').innerText = existe ? 'EDITAR ENLACE' : 'NUEVO ENLACE';
    alternarColorPersonalizado();
    actualizarVistaPreviaModal();
    document.getElementById('modal-enlace').classList.remove('oculto');
}

async function guardarEnlace() {
    const indiceCrudo = document.getElementById('enlace-indice').value;
    const cuerpo = {
        indice: indiceCrudo !== '' ? parseInt(indiceCrudo) : null,
        titulo: document.getElementById('enlace-titulo').value.trim(),
        url: document.getElementById('enlace-url').value.trim(),
        vistaPrevia: document.getElementById('enlace-vista-previa').value.trim(),
        descripcion: document.getElementById('enlace-descripcion').value.trim(),
        categorias: [...document.querySelectorAll('.cat-enlace:checked')].map(c => c.value),
        usarColorCategoria: document.getElementById('enlace-usar-color-categoria').checked,
        colorPersonalizado: document.getElementById('enlace-color').value,
        premium: document.getElementById('enlace-premium').checked,
        tierRequerido: parseInt(document.getElementById('enlace-tier').value) || 0,
        encuadreImagen: obtenerEncuadreModal()
    };
    const res = await fetch('/api/admin/guardar-enlace', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(cuerpo)
    });
    if (res.ok) { cerrarModal('modal-enlace'); cargarContenido(); }
    else { const d = await res.json(); alert(d.error || 'Error al guardar.'); }
}

async function eliminarEnlace(idx) {
    if (!confirm('Eliminar este enlace?')) return;
    await fetch('/api/admin/eliminar-enlace', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ indice: idx })
    });
    cargarContenido();
}

// ============================================================
//  COMENTARIOS
// ============================================================
async function cargarComentarios() {
    const res = await fetch('/api/comentarios');
    if (!res.ok) return;
    const comentarios = await res.json();
    const rejilla = document.getElementById('rejilla-comentarios');
    rejilla.innerHTML = '';
    if (comentarios.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// Sin comentarios.</p>';
        return;
    }
    comentarios.slice().reverse().forEach(item => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.innerHTML = `
            <div class="espacio-entre">
                <span class="texto-cian texto-mono" style="font-size:12px;font-weight:700;">@${escaparHtml(item.autor)}</span>
                <span class="texto-mudo texto-mono" style="font-size:11px;">${new Date(item.fecha).toLocaleString()}</span>
            </div>
            <p class="tarjeta-texto">${escaparHtml(item.texto)}</p>
            <div class="grupo-botones" style="border-top:1px solid var(--borde);padding-top:12px;">
                <button class="boton boton-pequeno" onclick="prepararModalComentario('${item.id}')"><i class="fa-solid fa-pen"></i> EDITAR</button>
                <button class="boton boton-pequeno boton-magenta" onclick="eliminarComentario('${item.id}')"><i class="fa-solid fa-trash"></i> BORRAR</button>
            </div>`;
        rejilla.appendChild(tarjeta);
    });
    window._comentariosCache = comentarios;
}

function prepararModalComentario(id) {
    const item = (window._comentariosCache || []).find(c => c.id === id);
    if (!item) return;
    document.getElementById('comentario-id').value = id;
    document.getElementById('comentario-texto').value = item.texto;
    document.getElementById('modal-comentario').classList.remove('oculto');
}

async function guardarComentario() {
    const cuerpo = {
        id: document.getElementById('comentario-id').value,
        texto: document.getElementById('comentario-texto').value.trim()
    };
    const res = await fetch('/api/admin/guardar-comentario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(cuerpo)
    });
    if (res.ok) { cerrarModal('modal-comentario'); cargarComentarios(); }
}

async function eliminarComentario(id) {
    if (!confirm('Eliminar este comentario de forma permanente?')) return;
    await fetch('/api/admin/eliminar-comentario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id })
    });
    cargarComentarios();
}

// ============================================================
//  CONTROL DE USUARIOS
// ============================================================
async function cargarUsuarios() {
    const res = await fetch('/api/admin/usuarios', { headers: cabecerasAdmin() });
    if (!res.ok) return;
    usuariosSistema = await res.json();
    dibujarUsuarios();
    // Contador "En linea" en vivo (la lista se refresca cada 10s)
    const tarjetaEnLinea = document.getElementById('resumen-en-linea');
    if (tarjetaEnLinea) tarjetaEnLinea.innerText = usuariosSistema.filter(u => u.enLinea).length;
}

function dibujarUsuarios() {
    const lista = document.getElementById('lista-usuarios');
    lista.innerHTML = '';
    if (usuariosSistema.length === 0) {
        lista.innerHTML = '<p class="lista-vacia">// Sin usuarios registrados.</p>';
        return;
    }
    usuariosSistema.forEach(u => {
        // Estado legible del usuario con su motivo (baneo o expulsion)
        let insigniaEstado = '';
        let bloqueMotivo = '';
        if (u.baneado) {
            insigniaEstado = '<span class="insignia insignia-magenta">BANEADO</span>';
            bloqueMotivo = `<div class="fila-usuario-motivo motivo-baneo"><strong>Motivo del baneo:</strong> ${escaparHtml(u.motivoBaneo || 'No especificado.')}</div>`;
        } else if (u.motivoExpulsion) {
            insigniaEstado = '<span class="insignia insignia-amarilla">EXPULSADO</span>';
            bloqueMotivo = `<div class="fila-usuario-motivo motivo-expulsion"><strong>Motivo de la expulsion:</strong> ${escaparHtml(u.motivoExpulsion)}</div>`;
        } else if (u.enLinea) {
            insigniaEstado = '<span class="insignia insignia-verde">EN LINEA</span>';
        } else {
            insigniaEstado = '<span class="insignia">DESCONECTADO</span>';
        }
        if (u.sinAnuncios) {
            insigniaEstado += ' <span class="insignia insignia-amarilla" title="Sin anuncios (plan activo o manual)"><i class="fa-solid fa-star"></i> SIN ANUNCIOS</span>';
        }
        const tierEf = u.nivelPatreon || 0;
        if (tierEf > 0) {
            const tierNombres = { 1: 'TIER 1', 2: 'TIER 2', 3: 'TIER 3', 4: 'TIER 4', 5: 'TIER 5' };
            insigniaEstado += ` <span class="insignia insignia-magenta" title="Tier de Patreon">${tierNombres[tierEf] || 'TIER ' + tierEf}</span>`;
        }
        if (u.patreonVinculado) {
            insigniaEstado += ' <span class="insignia" style="border-color:#ff424d;color:#ff424d;" title="Patreon vinculado"><i class="fa-brands fa-patreon"></i></span>';
        }

        const fila = document.createElement('div');
        fila.className = 'fila-usuario';
        fila.innerHTML = `
            <div class="fila-usuario-info">
                ${htmlAvatar(u.nombre, u.fotoPerfil)}
                <div class="fila-usuario-detalles">
                    <div class="flex-centro" style="gap: 10px; flex-wrap: wrap;">
                        <span class="fila-usuario-nombre">@${escaparHtml(u.nombre)}</span>
                        ${insigniaEstado}
                    </div>
                    <div class="fila-usuario-meta">
                        CLAVE: <span title="Las claves se guardan cifradas (hash scrypt) y no se pueden ver">********</span> &nbsp;|&nbsp; DISPOSITIVO: ${escaparHtml(u.dispositivoId || 'sin registrar')}
                        ${u.ultimaActividad ? ` &nbsp;|&nbsp; ULT. ACTIVIDAD: ${new Date(u.ultimaActividad).toLocaleString()}` : ''}
                        ${u.ultimaExpulsion ? ` &nbsp;|&nbsp; ULT. EXPULSION: ${new Date(u.ultimaExpulsion).toLocaleString()}` : ''}
                    </div>
                </div>
            </div>
            <div class="fila-usuario-acciones" style="flex-wrap:wrap;">
                <button class="boton boton-pequeno ${u.sinAnunciosForzado ? 'boton-verde' : 'boton-neutro'}" title="Forzar sin anuncios (sin pagar Patreon)" onclick="alternarSinAnunciosForzado('${escaparHtml(u.nombre)}', ${!u.sinAnunciosForzado})">
                    <i class="fa-solid ${u.sinAnunciosForzado ? 'fa-toggle-on' : 'fa-toggle-off'}"></i> ${u.sinAnunciosForzado ? 'ADS FORZADO: OFF' : 'ADS FORZADO: ON'}
                </button>
                <button class="boton boton-pequeno ${u.sinAnuncios ? 'boton-verde' : 'boton-neutro'}" title="Quitar o poner anuncios (por Patreon)" onclick="alternarAnuncios('${escaparHtml(u.nombre)}')">
                    <i class="fa-solid ${u.sinAnuncios ? 'fa-star' : 'fa-rectangle-ad'}"></i> ${u.sinAnuncios ? 'SIN ADS' : 'CON ADS'}
                </button>
                <button class="boton boton-pequeno boton-neutro" title="Editar nombre de usuario" onclick="editarNombreUsuario('${escaparHtml(u.nombre)}')"><i class="fa-solid fa-pen"></i> NOMBRE</button>
                <button class="boton boton-pequeno boton-neutro" title="Generar una clave nueva (cierra su sesion)" onclick="restablecerClave('${escaparHtml(u.nombre)}')"><i class="fa-solid fa-key"></i> CLAVE</button>
                <button class="boton boton-pequeno boton-neutro" onclick="expulsarUsuario('${escaparHtml(u.nombre)}')"><i class="fa-solid fa-person-running"></i> EXPULSAR</button>
                <button class="boton boton-pequeno ${u.baneado ? '' : 'boton-magenta'}" onclick="banearUsuario('${escaparHtml(u.nombre)}', ${!u.baneado})">
                    <i class="fa-solid ${u.baneado ? 'fa-unlock' : 'fa-ban'}"></i> ${u.baneado ? 'DESBANEAR' : 'BANEAR'}
                </button>
                <button class="boton boton-pequeno boton-magenta" onclick="eliminarUsuario('${escaparHtml(u.nombre)}')"><i class="fa-solid fa-trash"></i></button>
            </div>
            ${bloqueMotivo}`;
        lista.appendChild(fila);
    });
}

// Activa o quita los anuncios de un usuario (suscripcion Patreon)
async function alternarAnuncios(nombre) {
    const res = await fetch('/api/admin/anuncios-usuario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre })
    });
    const datos = await res.json();
    if (res.ok) { cargarUsuarios(); }
    else alert(datos.error || 'Error al cambiar los anuncios.');
}

// Forzar sin anuncios para un usuario (sin necesidad de Patreon)
async function alternarSinAnunciosForzado(nombre, valor) {
    const res = await fetch('/api/admin/sin-anuncios-forzado', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre, valor })
    });
    const datos = await res.json();
    if (res.ok) { cargarUsuarios(); }
    else alert(datos.error || 'Error.');
}

// Editar nombre de usuario
async function editarNombreUsuario(nombreActual) {
    const nuevoNombre = prompt('Nuevo nombre para @' + nombreActual + ':');
    if (!nuevoNombre || nuevoNombre.trim() === '') return;
    const res = await fetch('/api/admin/editar-usuario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombreActual, nuevoNombre: nuevoNombre.trim() })
    });
    const datos = await res.json();
    if (res.ok) { alert(datos.mensaje); cargarUsuarios(); }
    else alert(datos.error || 'Error al cambiar nombre.');
}

async function restablecerClave(nombre) {
    const personalizada = prompt('Nueva clave para @' + nombre + ' (deja vacio para generar una aleatoria):');
    if (personalizada === null) return;
    const res = await fetch('/api/admin/restablecer-clave', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre, nuevaClave: personalizada || undefined })
    });
    const datos = await res.json();
    if (res.ok) {
        alert('Clave restablecida para @' + nombre + '.\n\nNueva clave: ' + datos.nuevaClave + '\n\nGuardala ahora: no se puede volver a ver. Su sesion fue cerrada.');
        cargarUsuarios();
    } else {
        alert(datos.error || 'Error al restablecer.');
    }
}

async function expulsarUsuario(nombre) {
    const motivo = prompt(`Motivo de la expulsion de @${nombre}:\n(el usuario lo vera en su pantalla)`);
    if (motivo === null) return;
    const res = await fetch('/api/admin/expulsar-usuario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre, motivo: motivo.trim() })
    });
    const datos = await res.json();
    if (res.ok) { alert(datos.mensaje); cargarUsuarios(); }
    else alert(datos.error || 'Error al expulsar.');
}

async function banearUsuario(nombre, banear) {
    let motivo = '';
    if (banear) {
        motivo = prompt(`Motivo del baneo permanente de @${nombre}:\n(el usuario lo vera en su pantalla)`);
        if (motivo === null) return;
        if (!motivo.trim()) motivo = 'Incumplimiento de las normas de la plataforma.';
    }
    const res = await fetch('/api/admin/banear-usuario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre, estado: banear, motivo: motivo.trim() })
    });
    const datos = await res.json();
    if (res.ok) { alert(datos.mensaje); cargarUsuarios(); }
    else alert(datos.error || 'Error al actualizar el baneo.');
}

async function eliminarUsuario(nombre) {
    if (!confirm(`Eliminar al usuario @${nombre} de forma permanente?`)) return;
    await fetch('/api/admin/eliminar-usuario', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ nombre })
    });
    cargarUsuarios();
}

// ============================================================
//  RESPALDOS, IMPORTACION Y SINCRONIZACION
// ============================================================

// Respaldo comprimido ZIP (usuarios + enlaces + comentarios + baneados)
// Protegido con las credenciales del administrador
function descargarRespaldoZip() {
    const params = new URLSearchParams({
        admin_usuario: credenciales.usuario,
        admin_clave: credenciales.clave
    });
    window.location.href = `/api/admin/respaldo-zip?${params.toString()}`;
}

// Importacion generica de archivos JSON (usuarios, enlaces o DB completa)
function importarArchivo(endpoint, evento) {
    const archivo = evento.target.files[0];
    if (!archivo) return;
    const lector = new FileReader();
    lector.onload = async (e) => {
        try {
            const json = JSON.parse(e.target.result);
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(json)
            });
            const datos = await res.json();
            if (res.ok) {
                alert(datos.mensaje || datos.message || 'Importacion realizada con exito.');
                cargarTodo();
            } else {
                alert('Error: ' + (datos.error || 'No se pudo importar.'));
            }
        } catch (err) {
            alert('El archivo seleccionado no es un JSON valido.');
        }
        evento.target.value = '';
    };
    lector.readAsText(archivo);
}

async function sincronizarRepo() {
    if (!confirm('Guardar cambios y hacer git push al repositorio?')) return;
    try {
        const res = await fetch('/api/admin/sincronizar-repo', {
            method: 'POST',
            headers: cabecerasAdmin({ 'Content-Type': 'application/json' })
        });
        const datos = await res.json();
        if (res.ok) alert('Sincronizacion completada:\n' + (datos.salida || datos.mensaje));
        else alert('Error de sincronizacion:\n' + (datos.detalles || datos.error));
    } catch (e) {
        alert('Fallo de red al intentar sincronizar.');
    }
}

// ============================================================
//  SSE - TIEMPO REAL
// ============================================================
function iniciarSSE() {
    if (sseConexion) { sseConexion.close(); sseConexion = null; }
    const url = '/api/admin/eventos?' + new URLSearchParams({
        admin_usuario: credenciales.usuario, admin_clave: credenciales.clave
    });
    sseConexion = new EventSource(url);
    sseConexion.addEventListener('inicial', (e) => {
        try {
            const d = JSON.parse(e.data);
            actualizarContadoresSSE(d);
        } catch (_) {}
    });
    sseConexion.addEventListener('nueva_solicitud', () => {
        cargarSolicitudes();
    });
    sseConexion.addEventListener('solicitud', () => {
        cargarSolicitudes();
    });
    sseConexion.addEventListener('cloudvm', () => {
        cargarCloudVMs();
    });
    sseConexion.addEventListener('usuario', () => {
        cargarUsuarios();
    });
    sseConexion.addEventListener('configuracion', (e) => {
        try {
            const d = JSON.parse(e.data);
            if (d.musica) configuracionSistema.musica = d.musica;
            dibujarConfig();
        } catch (_) {}
    });
    sseConexion.onerror = () => {
        setTimeout(() => { if (sseConexion && sseConexion.readyState === EventSource.CLOSED) iniciarSSE(); }, 5000);
    };
}

function actualizarContadoresSSE(d) {
    const badge = document.getElementById('badge-solicitudes');
    if (badge && d.solicitudesPendientes > 0) {
        badge.style.display = 'inline';
        badge.innerText = d.solicitudesPendientes;
    } else if (badge) {
        badge.style.display = 'none';
    }
}

// ============================================================
//  CONFIGURACION (tiers + musica + resumen)
// ============================================================
async function cargarConfig() {
    try {
        const res = await fetch('/api/admin/configuracion', { headers: cabecerasAdmin() });
        if (res.ok) configuracionSistema = await res.json();
        dibujarConfig();
    } catch (e) { console.error(e); }
}

function dibujarConfig() {
    const contenedor = document.getElementById('resumen-config');
    if (!contenedor) return;
    const conf = configuracionSistema || {};
    const musica = conf.musica || { url: '/musica/fondo.mp3', activa: false, volumen: 0.5 };
    if (contenedor) {
        contenedor.innerHTML = `
            <div class="resumen-tarjeta">
                <div class="resumen-numero">${musica.activa ? 'ON' : 'OFF'}</div>
                <div class="resumen-etiqueta">MUSICA</div>
            </div>
            <div class="resumen-tarjeta">
                <div class="resumen-numero">${window.ES_LOCAL ? 'LOCAL' : 'RENDER'}</div>
                <div class="resumen-etiqueta">MODO</div>
            </div>
        `;
    }
    dibujarResumenAnuncios();
}

// ============================================================
//  TIERS DE PATREON (dinamicos desde API)
// ============================================================
let patreonTiersCache = [];

async function cargarPatreonTiers() {
    try {
        const res = await fetch('/api/admin/patreon-tiers', { headers: cabecerasAdmin() });
        if (res.ok) {
            patreonTiersCache = await res.json();
            dibujarPatreonTiers();
        }
    } catch (e) { console.error(e); }
}

async function actualizarTiersPatreon() {
    const btn = document.getElementById('btn-actualizar-patreon');
    if (btn) { btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ACTUALIZANDO...'; btn.disabled = true; }
    try {
        const res = await fetch('/api/admin/patreon-tiers/actualizar', {
            method: 'POST', headers: cabecerasAdmin()
        });
        const d = await res.json();
        if (res.ok) {
            alert(d.mensaje || 'Tiers actualizados desde Patreon.');
            cargarPatreonTiers();
        } else {
            alert(d.error || 'Error al actualizar tiers de Patreon.');
        }
    } catch (e) { alert('Error de conexion con Patreon.'); }
    finally { if (btn) { btn.innerHTML = '<i class="fa-solid fa-rotate"></i> ACTUALIZAR DESDE PATREON'; btn.disabled = false; } }
}

function dibujarPatreonTiers() {
    const contenedor = document.getElementById('rejilla-patreon-tiers');
    if (!contenedor) return;
    if (patreonTiersCache.length === 0) {
        contenedor.innerHTML = '<p class="lista-vacia">// No se encontraron tiers de Patreon. Verifica que tengas PATREON_CREATOR_ACCESS_TOKEN configurado o un usuario con Patreon vinculado, y presiona ACTUALIZAR.</p>';
        return;
    }
    contenedor.innerHTML = '';
    patreonTiersCache.forEach(t => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta tarjeta-tier-patreon';
        const imagenHtml = t.imagen
            ? `<div class="tier-imagen-preview"><img src="${escaparHtml(t.imagen)}" alt="${escaparHtml(t.nombre)}" style="max-width:100%;border-radius:4px;"></div>`
            : `<div class="tier-imagen-preview" style="background:rgba(0,229,255,0.05);border:1px dashed var(--cian);border-radius:4px;padding:20px;text-align:center;color:var(--texto-mudo);font-size:12px;"><i class="fa-solid fa-image"></i><br>Sin imagen</div>`;
        const beneficios = (t.beneficios || []).map(b => `<span class="insignia" style="margin:2px;border-color:var(--cian);color:var(--cian);">${escaparHtml(b)}</span>`).join(' ');
        tarjeta.innerHTML = `
            <div class="espacio-entre" style="margin-bottom:10px;">
                <h4 class="tarjeta-titulo" style="color:var(--magenta);">${escaparHtml(t.nombre)}</h4>
                <span class="insignia" style="border-color:#4dff88;color:#4dff88;">$${t.precio}/mes</span>
            </div>
            ${imagenHtml}
            <div class="campo" style="margin-top:10px;">
                <label class="etiqueta" style="font-size:11px;">URL de imagen del tier</label>
                <input type="text" class="entrada" id="tier-img-${t.id}" value="${escaparHtml(t.imagen || '')}" placeholder="https://... o /uploads/...">
            </div>
            <div class="campo">
                <label class="etiqueta" style="font-size:11px;">Mensaje para suscriptores</label>
                <textarea class="area-texto" id="tier-msg-${t.id}" rows="2" placeholder="Mensaje que veran los suscriptores de este tier...">${escaparHtml(t.mensaje || '')}</textarea>
            </div>
            <div class="campo">
                <label class="etiqueta" style="font-size:11px;">Beneficios (separados por coma)</label>
                <input type="text" class="entrada" id="tier-beneficios-${t.id}" value="${escaparHtml((t.beneficios || []).join(', '))}" placeholder="Sin anuncios, Foto VIP, Contenido exclusivo...">
            </div>
            <div class="campo">
                <label class="etiqueta" style="font-size:11px;">Correo de contacto (opcional)</label>
                <input type="email" class="entrada" id="tier-correo-${t.id}" value="${escaparHtml(t.correo || '')}" placeholder="tu@email.com">
            </div>
            ${beneficios ? `<div style="margin-top:6px;">${beneficios}</div>` : ''}
            <div class="grupo-botones" style="margin-top:8px;">
                <button class="boton boton-pequeno boton-solido" onclick="guardarPatreonTier('${escaparHtml(t.id)}')"><i class="fa-solid fa-floppy-disk"></i> GUARDAR CONFIG</button>
            </div>
        `;
        contenedor.appendChild(tarjeta);
    });
}

async function guardarPatreonTier(id) {
    const datos = {
        id: id,
        imagen: document.getElementById(`tier-img-${id}`).value.trim(),
        mensaje: document.getElementById(`tier-msg-${id}`).value.trim(),
        beneficios: document.getElementById(`tier-beneficios-${id}`).value.trim(),
        correo: document.getElementById(`tier-correo-${id}`).value.trim()
    };
    const res = await fetch('/api/admin/patreon-tiers', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(datos)
    });
    if (res.ok) {
        alert('Configuracion del tier guardada.');
        cargarPatreonTiers();
    } else {
        const d = await res.json(); alert(d.error || 'Error al guardar.');
    }
}

// ============================================================
//  MUSICA
// ============================================================
function prepararModalMusica() {
    const musica = configuracionSistema.musica || { url: '/musica/fondo.mp3', activa: false, volumen: 0.5 };
    document.getElementById('musica-url').value = musica.url || '';
    document.getElementById('musica-activa').checked = Boolean(musica.activa);
    document.getElementById('musica-volumen').value = Math.round((musica.volumen || 0.5) * 100);
    document.getElementById('modal-musica').classList.remove('oculto');
}

async function guardarMusica() {
    const url = document.getElementById('musica-url').value.trim();
    const activa = document.getElementById('musica-activa').checked;
    const volumen = parseInt(document.getElementById('musica-volumen').value) || 50;
    const res = await fetch('/api/admin/configuracion', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ musica: { url, activa, volumen: volumen / 100 } })
    });
    if (res.ok) { cerrarModal('modal-musica'); cargarConfig(); }
    else { const d = await res.json(); alert(d.error || 'Error al guardar.'); }
}

// ---------- Anuncios configurables ----------
function prepararModalAnuncios() {
    const ads = configuracionSistema.anuncios || { bannerUrl: '', bannerLink: '', bannerScript: '', directLink: '' };
    document.getElementById('ads-banner-script').value = ads.bannerScript || '';
    document.getElementById('ads-banner-url').value = ads.bannerUrl || '';
    document.getElementById('ads-banner-link').value = ads.bannerLink || '';
    document.getElementById('ads-direct-link').value = ads.directLink || '';
    document.getElementById('modal-anuncios').classList.remove('oculto');
}

async function guardarAnuncios() {
    const bannerScript = document.getElementById('ads-banner-script').value.trim();
    const bannerUrl = document.getElementById('ads-banner-url').value.trim();
    const bannerLink = document.getElementById('ads-banner-link').value.trim();
    const directLink = document.getElementById('ads-direct-link').value.trim();
    const res = await fetch('/api/admin/configuracion', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ anuncios: { bannerScript, bannerUrl, bannerLink, directLink } })
    });
    if (res.ok) { cerrarModal('modal-anuncios'); cargarConfig(); }
    else { const d = await res.json(); alert(d.error || 'Error al guardar.'); }
}

function dibujarResumenAnuncios() {
    const contenedor = document.getElementById('resumen-anuncios');
    if (!contenedor) return;
    const ads = configuracionSistema.anuncios || {};
    const activos = [];
    if (ads.bannerScript) activos.push('Banner (script)');
    else if (ads.bannerUrl && ads.bannerLink) activos.push('Banner superior');
    if (ads.directLink) activos.push('Direct Link');
    if (activos.length === 0) {
        contenedor.innerHTML = `<div class="dato-indicador"><span class="dato-titulo">Sin anuncios configurados</span><span class="dato-valor acento-magenta">-</span></div>`;
    } else {
        contenedor.innerHTML = activos.map(a =>
            `<div class="dato-indicador"><span class="dato-titulo">${a}</span><span class="dato-valor acento-cian">ACTIVO</span></div>`
        ).join('');
    }
}

// ============================================================
//  SOLICITUDES DE ENLACES
// ============================================================
async function cargarSolicitudes() {
    try {
        const res = await fetch('/api/admin/solicitudes', { headers: cabecerasAdmin() });
        if (!res.ok) return;
        const solicitudes = await res.json();
        dibujarSolicitudes(solicitudes);
    } catch (e) { console.error(e); }
}

function dibujarSolicitudes(solicitudes) {
    const rejilla = document.getElementById('rejilla-solicitudes');
    const pendientes = solicitudes.filter(s => s.estado === 'pendiente');
    const badge = document.getElementById('badge-solicitudes');
    if (badge) {
        if (pendientes.length > 0) { badge.style.display = 'inline'; badge.innerText = pendientes.length; }
        else badge.style.display = 'none';
    }
    if (solicitudes.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// Sin solicitudes de enlaces.</p>';
        return;
    }
    rejilla.innerHTML = '';
    solicitudes.forEach(sol => {
        const estados = { pendiente: 'PENDIENTE', aprobada: 'APROBADA', rechazada: 'RECHAZADA' };
        const colores = { pendiente: '#ffd700', aprobada: '#4dff88', rechazada: '#ff4d4d' };
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.style.borderColor = colores[sol.estado] || '#555';
        const acciones = sol.estado === 'pendiente' ? `
            <div class="grupo-botones" style="border-top:1px solid var(--borde);padding-top:12px;">
                <button class="boton boton-pequeno boton-verde" onclick="aprobarSolicitud('${escaparHtml(sol.id)}')"><i class="fa-solid fa-check"></i> APROBAR</button>
                <button class="boton boton-pequeno boton-magenta" onclick="rechazarSolicitud('${escaparHtml(sol.id)}')"><i class="fa-solid fa-xmark"></i> RECHAZAR</button>
            </div>` : '';
        tarjeta.innerHTML = `
            <div class="espacio-entre">
                <span class="texto-cian texto-mono" style="font-size:12px; font-weight:700;">@${escaparHtml(sol.autor)}</span>
                <span class="insignia" style="border-color:${colores[sol.estado]};color:${colores[sol.estado]};">${estados[sol.estado]}</span>
            </div>
            <h4 class="tarjeta-titulo">${escaparHtml(sol.titulo)}</h4>
            <p class="texto-cian texto-mono" style="font-size:11px;word-break:break-all;">${escaparHtml(sol.url)}</p>
            ${sol.descripcion ? `<p class="tarjeta-texto">${escaparHtml(sol.descripcion)}</p>` : ''}
            <p class="texto-mudo texto-mono" style="font-size:10px;">${new Date(sol.fecha).toLocaleString()}</p>
            ${sol.motivoRechazo ? `<p class="tarjeta-texto" style="color:#ff4d4d;">Motivo: ${escaparHtml(sol.motivoRechazo)}</p>` : ''}
            ${acciones}`;
        rejilla.appendChild(tarjeta);
    });
}

async function aprobarSolicitud(id) {
    const res = await fetch(`/api/admin/solicitudes/${escaparHtml(id)}/aprobar`, {
        method: 'POST', headers: cabecerasAdmin()
    });
    if (res.ok) { cargarSolicitudes(); cargarContenido(); }
    else { const d = await res.json(); alert(d.error || 'Error.'); }
}

async function rechazarSolicitud(id) {
    const motivo = prompt('Motivo del rechazo (opcional):');
    if (motivo === null) return;
    const res = await fetch(`/api/admin/solicitudes/${escaparHtml(id)}/rechazar`, {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ motivo })
    });
    if (res.ok) cargarSolicitudes();
    else { const d = await res.json(); alert(d.error || 'Error.'); }
}

// ============================================================
//  CLOUD VMs
// ============================================================
async function cargarCloudVMs() {
    try {
        const res = await fetch('/api/admin/cloudvms', { headers: cabecerasAdmin() });
        if (!res.ok) return;
        const vms = await res.json();
        dibujarCloudVMs(vms);
    } catch (e) { console.error(e); }
}

function dibujarCloudVMs(vms) {
    window._cloudvmsCache = vms;
    const rejilla = document.getElementById('rejilla-cloudvms');
    if (vms.length === 0) {
        rejilla.innerHTML = '<p class="lista-vacia">// Sin Cloud VMs registradas.</p>';
        return;
    }
    rejilla.innerHTML = '';
    vms.forEach(vm => {
        const tarjeta = document.createElement('div');
        tarjeta.className = 'tarjeta';
        tarjeta.style.borderColor = vm.activa ? '#4dff88' : '#555';
        const tipoLabels = { local: 'LOCAL', aws: 'AWS', gcp: 'GCP', azure: 'AZURE', digitalocean: 'DO', linode: 'LINODE', vultr: 'VULTR', otro: 'OTRO' };
        tarjeta.innerHTML = `
            <div class="espacio-entre">
                <h4 class="tarjeta-titulo">${escaparHtml(vm.nombre)}</h4>
                <span class="insignia" style="border-color:${vm.activa ? '#4dff88' : '#555'};color:${vm.activa ? '#4dff88' : '#888'};">${vm.activa ? 'ACTIVA' : 'INACTIVA'}</span>
            </div>
            <p class="texto-mudo texto-mono" style="font-size:11px;"><i class="fa-solid fa-server"></i> ${tipoLabels[vm.tipo] || escaparHtml(vm.tipo || 'N/A')} ${vm.region ? `| ${escaparHtml(vm.region)}` : ''}</p>
            <p class="texto-cian texto-mono" style="font-size:12px;"><i class="fa-solid fa-network-wired"></i> ${escaparHtml(vm.ip || 'N/A')}${vm.puerto && vm.puerto !== 22 ? ':' + vm.puerto : ''}</p>
            <p class="texto-mudo texto-mono" style="font-size:11px;"><i class="fa-solid fa-user"></i> ${escaparHtml(vm.usuario || 'root')} ${vm.keyPair ? `| <i class="fa-solid fa-key"></i> ${escaparHtml(vm.keyPair)}` : ''}</p>
            ${vm.urlPanel ? `<p class="texto-mudo texto-mono" style="font-size:11px;"><i class="fa-solid fa-globe"></i> <a href="${escaparHtml(vm.urlPanel)}" target="_blank" rel="noopener" style="color:var(--cian);">Panel</a></p>` : ''}
            ${vm.notas ? `<p class="tarjeta-texto">${escaparHtml(vm.notas)}</p>` : ''}
            <div class="grupo-botones" style="border-top:1px solid var(--borde);padding-top:12px;">
                <button class="boton boton-pequeno" onclick="prepararModalCloudVM('${escaparHtml(vm.id)}')"><i class="fa-solid fa-pen"></i> EDITAR</button>
                <button class="boton boton-pequeno boton-magenta" onclick="eliminarCloudVM('${escaparHtml(vm.id)}')"><i class="fa-solid fa-trash"></i> BORRAR</button>
            </div>`;
        rejilla.appendChild(tarjeta);
    });
}

async function prepararModalCloudVM(id = null) {
    let vms = [];
    try {
        const res = await fetch('/api/admin/cloudvms', { headers: cabecerasAdmin() });
        if (res.ok) vms = await res.json();
    } catch (e) {}
    const vm = id ? vms.find(v => v.id === id) : {};
    document.getElementById('cloudvm-id').value = vm.id || '';
    document.getElementById('cloudvm-nombre').value = vm.nombre || '';
    document.getElementById('cloudvm-tipo').value = vm.tipo || 'otro';
    document.getElementById('cloudvm-ip').value = vm.ip || '';
    document.getElementById('cloudvm-puerto').value = vm.puerto || 22;
    document.getElementById('cloudvm-usuario').value = vm.usuario || '';
    document.getElementById('cloudvm-clave').value = vm.clave || '';
    document.getElementById('cloudvm-panel').value = vm.urlPanel || '';
    document.getElementById('cloudvm-region').value = vm.region || '';
    document.getElementById('cloudvm-keypair').value = vm.keyPair || '';
    document.getElementById('cloudvm-notas').value = vm.notas || '';
    document.getElementById('cloudvm-activa').checked = vm.activa !== false;
    document.getElementById('modal-cloudvm').classList.remove('oculto');
}

async function guardarCloudVM() {
    const vm = {
        id: document.getElementById('cloudvm-id').value || undefined,
        nombre: document.getElementById('cloudvm-nombre').value.trim(),
        tipo: document.getElementById('cloudvm-tipo').value,
        ip: document.getElementById('cloudvm-ip').value.trim(),
        puerto: parseInt(document.getElementById('cloudvm-puerto').value) || 22,
        usuario: document.getElementById('cloudvm-usuario').value.trim(),
        clave: document.getElementById('cloudvm-clave').value.trim(),
        urlPanel: document.getElementById('cloudvm-panel').value.trim(),
        region: document.getElementById('cloudvm-region').value.trim(),
        keyPair: document.getElementById('cloudvm-keypair').value.trim(),
        notas: document.getElementById('cloudvm-notas').value.trim(),
        activa: document.getElementById('cloudvm-activa').checked
    };
    if (!vm.nombre) return alert('El nombre es obligatorio.');
    const res = await fetch('/api/admin/cloudvms', {
        method: 'POST',
        headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(vm)
    });
    if (res.ok) { cerrarModal('modal-cloudvm'); cargarCloudVMs(); }
    else { const d = await res.json(); alert(d.error || 'Error al guardar.'); }
}

async function eliminarCloudVM(id) {
    if (!confirm('Eliminar esta VM?')) return;
    await fetch(`/api/admin/cloudvms/${escaparHtml(id)}`, {
        method: 'DELETE', headers: cabecerasAdmin()
    });
    cargarCloudVMs();
}

// ============================================================
//  IMPORT / EXPORT PARCIAL
// ============================================================
function exportarParcial(tipo) {
    const params = new URLSearchParams({ admin_usuario: credenciales.usuario, admin_clave: credenciales.clave });
    window.location.href = `/api/admin/exportar/${escaparHtml(tipo)}?${params.toString()}`;
}

function importarParcial(tipo, evento) {
    const archivo = evento.target.files[0];
    if (!archivo) return;
    const lector = new FileReader();
    lector.onload = async (e) => {
        try {
            const json = JSON.parse(e.target.result);
            const datos = Array.isArray(json) ? json : (json.datos || []);
            const res = await fetch(`/api/admin/importar/${escaparHtml(tipo)}`, {
                method: 'POST',
                headers: cabecerasAdmin({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(datos)
            });
            const d = await res.json();
            if (res.ok) { alert(d.mensaje || 'Importacion exitosa.'); cargarTodo(); }
            else alert('Error: ' + (d.error || 'No se pudo importar.'));
        } catch (err) { alert('Archivo JSON invalido.'); }
        evento.target.value = '';
    };
    lector.readAsText(archivo);
}

// ---------- Arranque: reintentar sesion guardada ----------
if (credenciales.usuario && credenciales.clave) {
    autenticarAdmin();
}
