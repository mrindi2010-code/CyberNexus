// ============================================================
//  SISTEMA DE IDIOMAS (ES / EN)
// ============================================================
const I18N = {
    es: {
        // Portal
        buscarPlaceholder: 'Buscar recursos...',
        buscarLabel: 'Buscar:',
        filtroCategoria: 'Categoria',
        todasCategorias: 'Todas',
        sinResultados: '// Sin resultados para esta busqueda.',
        comentariosTitulo: 'Comentarios y sugerencias',
        agregarComentario: 'Agregar comentario',
        comentarioPlaceholder: 'Escribe tu comentario...',
        enviar: 'Enviar',
        cancelar: 'Cancelar',
        cerrarSesion: 'Cerrar sesion',
        cambiarFoto: 'Cambiar foto de perfil',
        solicitarEnlace: 'Solicitar agregar enlace',
        solicitarEnlaceTitulo: 'Solicitar enlace',
        tituloRecurso: 'Titulo del recurso',
        url: 'URL',
        descripcion: 'Descripcion',
        musicOn: 'MUSICA: ON',
        musicOff: 'MUSICA: OFF',
        crtOn: 'CRT: ON',
        crtOff: 'CRT: OFF',
        sinAnuncios: 'SIN ANUNCIOS',
        conAnuncios: 'CON ANUNCIOS',
        patreonVincular: 'Vincular Patreon',
        patreonDesvincular: 'Desvincular',
        patreonRenovar: 'Renovar suscripcion',
        fotoVip: 'Foto VIP exclusiva',
        bloqueadoTitulo: 'DESBLOQUEAR',
        // Admin
        adminTitulo: 'PANEL DE CONTROL',
        categorias: 'Categorias',
        enlaces: 'Enlaces',
        comentarios: 'Comentarios',
        usuarios: 'Control de usuarios',
        solicitudes: 'Solicitudes de enlaces',
        cloudVms: 'Cloud VMs',
        tiersPatreon: 'Planes de Patreon activos',
        configPortal: 'Configuracion del portal',
        nuevaCategoria: 'Nueva categoria',
        nuevoEnlace: 'Nuevo enlace',
        nuevaVm: 'Nueva VM',
        exportar: 'Exportar',
        importar: 'Importar',
        guardar: 'Guardar',
        eliminar: 'Eliminar',
        editar: 'Editar',
        aprobar: 'Aprobar',
        rechazar: 'Rechazar',
        nombre: 'Nombre',
        proveedor: 'Proveedor',
        ipHost: 'IP / Host',
        usuarioSsh: 'Usuario SSH',
        clave: 'Contrasena',
        urlPanel: 'URL del panel',
        notas: 'Notas',
        activa: 'Activa',
        inactiva: 'Inactiva',
        actualizar: 'Actualizar',
        recargar: 'Recargar',
        sinDatos: '// Sin datos.',
        conAds: 'CON ADS',
        sinAds: 'SIN ADS',
        forzarSinAds: 'ADS FORZADO',
        expulsar: 'Expulsar',
        banear: 'Banear',
        desbanear: 'Desbanear',
        // Auth
        iniciarSesion: 'Iniciar sesion',
        registrarse: 'Registrarse',
        usuario: 'Usuario',
        contrasena: 'Contrasena',
        pinRegistro: 'PIN de registro',
        bienvenido: 'Bienvenido a',
        // Footer
        terminos: 'Terminos de Servicio',
        privacidad: 'Politica de Privacidad',
        dmca: 'DMCA / Aviso Legal',
        derechos: 'Todos los derechos reservados. El contenido se proporciona por solicitud de usuarios.'
    },
    en: {
        // Portal
        buscarPlaceholder: 'Search resources...',
        buscarLabel: 'Search:',
        filtroCategoria: 'Category',
        todasCategorias: 'All',
        sinResultados: '// No results for this search.',
        comentariosTitulo: 'Comments and suggestions',
        agregarComentario: 'Add comment',
        comentarioPlaceholder: 'Write your comment...',
        enviar: 'Send',
        cancelar: 'Cancel',
        cerrarSesion: 'Log out',
        cambiarFoto: 'Change profile picture',
        solicitarEnlace: 'Request to add link',
        solicitarEnlaceTitulo: 'Request link',
        tituloRecurso: 'Resource title',
        url: 'URL',
        descripcion: 'Description',
        musicOn: 'MUSIC: ON',
        musicOff: 'MUSIC: OFF',
        crtOn: 'CRT: ON',
        crtOff: 'CRT: OFF',
        sinAnuncios: 'NO ADS',
        conAnuncios: 'WITH ADS',
        patreonVincular: 'Link Patreon',
        patreonDesvincular: 'Unlink',
        patreonRenovar: 'Renew subscription',
        fotoVip: 'Exclusive VIP photo',
        bloqueadoTitulo: 'UNLOCK',
        // Admin
        adminTitulo: 'CONTROL PANEL',
        categorias: 'Categories',
        enlaces: 'Links',
        comentarios: 'Comments',
        usuarios: 'User control',
        solicitudes: 'Link requests',
        cloudVms: 'Cloud VMs',
        tiersPatreon: 'Active Patreon plans',
        configPortal: 'Portal settings',
        nuevaCategoria: 'New category',
        nuevoEnlace: 'New link',
        nuevaVm: 'New VM',
        exportar: 'Export',
        importar: 'Import',
        guardar: 'Save',
        eliminar: 'Delete',
        editar: 'Edit',
        aprobar: 'Approve',
        rechazar: 'Reject',
        nombre: 'Name',
        proveedor: 'Provider',
        ipHost: 'IP / Host',
        usuarioSsh: 'SSH user',
        clave: 'Password',
        urlPanel: 'Panel URL',
        notas: 'Notes',
        activa: 'Active',
        inactiva: 'Inactive',
        actualizar: 'Update',
        recargar: 'Reload',
        sinDatos: '// No data.',
        conAds: 'WITH ADS',
        sinAds: 'NO ADS',
        forzarSinAds: 'FORCE NO ADS',
        expulsar: 'Kick',
        banear: 'Ban',
        desbanear: 'Unban',
        // Auth
        iniciarSesion: 'Log in',
        registrarse: 'Register',
        usuario: 'Username',
        contrasena: 'Password',
        pinRegistro: 'Registration PIN',
        bienvenido: 'Welcome to',
        // Footer
        terminos: 'Terms of Service',
        privacidad: 'Privacy Policy',
        dmca: 'DMCA / Legal Notice',
        derechos: 'All rights reserved. Content is provided by user request.'
    }
};

let idiomaActual = localStorage.getItem('nexus_idioma') || 'es';

function t(key) {
    return (I18N[idiomaActual] && I18N[idiomaActual][key]) || key;
}

function cambiarIdioma(lang) {
    if (!I18N[lang]) return;
    idiomaActual = lang;
    localStorage.setItem('nexus_idioma', lang);
    document.documentElement.lang = lang;
    aplicarTraducciones();
}

function aplicarTraducciones() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (I18N[idiomaActual][key]) {
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                if (el.placeholder) el.placeholder = I18N[idiomaActual][key];
            } else {
                el.innerText = I18N[idiomaActual][key];
            }
        }
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        const key = el.getAttribute('data-i18n-placeholder');
        if (I18N[idiomaActual][key]) el.placeholder = I18N[idiomaActual][key];
    });
}

window.addEventListener('DOMContentLoaded', () => {
    document.documentElement.lang = idiomaActual;
    aplicarTraducciones();
});
