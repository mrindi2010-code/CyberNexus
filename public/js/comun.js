/* ============================================================
   CYBER NEXUS v3 - Utilidades compartidas (portal + admin)
   Todo el contenido dinamico se inserta como TEXTO (nunca como HTML)
   para evitar inyecciones de codigo.
   ============================================================ */
(function () {
    'use strict';

    // Crea un elemento: h('div', { class: 'x', onClick: fn }, 'texto', otroNodo)
    function h(etiqueta, atributos, ...hijos) {
        const el = document.createElement(etiqueta);
        const attrs = atributos || {};
        for (const [clave, valor] of Object.entries(attrs)) {
            if (valor === undefined || valor === null || valor === false) continue;
            if (clave.startsWith('on') && typeof valor === 'function') {
                el.addEventListener(clave.slice(2).toLowerCase(), valor);
            } else if (clave === 'class') {
                el.className = valor;
            } else if (clave === 'style' && typeof valor === 'object') {
                Object.assign(el.style, valor);
            } else if (clave === 'dataset') {
                Object.assign(el.dataset, valor);
            } else if (clave === 'value' || clave === 'checked' || clave === 'selected' || clave === 'disabled') {
                el[clave] = valor;
            } else {
                el.setAttribute(clave, valor === true ? '' : String(valor));
            }
        }
        agregar(el, hijos);
        return el;
    }

    function agregar(el, hijos) {
        for (const hijo of hijos.flat(Infinity)) {
            if (hijo === null || hijo === undefined || hijo === false) continue;
            el.appendChild(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
        }
    }

    // Icono de Font Awesome (la clase se valida para no aceptar nada raro)
    function icono(clase) {
        const segura = /^fa-(solid|regular|brands) fa-[a-z0-9-]+$/.test(clase || '') ? clase : 'fa-solid fa-circle';
        return h('i', { class: segura, 'aria-hidden': 'true' });
    }

    function vaciar(el) {
        while (el.firstChild) el.removeChild(el.firstChild);
        return el;
    }

    const $ = (sel, raiz) => (raiz || document).querySelector(sel);
    const $$ = (sel, raiz) => [...(raiz || document).querySelectorAll(sel)];

    // Solo URLs http(s) o rutas internas son validas para href/src
    function urlSegura(url) {
        const u = String(url || '').trim();
        if (/^\/(media|musica|img)\//.test(u)) return u;
        try {
            const p = new URL(u);
            return p.protocol === 'http:' || p.protocol === 'https:' ? p.href : '';
        } catch (e) {
            return '';
        }
    }

    function colorSeguro(c, defecto) {
        return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : defecto;
    }

    // ---------- Avisos flotantes ----------
    function toast(mensaje, tipo = 'info', ms = 4000) {
        let caja = document.getElementById('toasts');
        if (!caja) {
            caja = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
            document.body.appendChild(caja);
        }
        const iconos = { info: 'fa-solid fa-circle-info', exito: 'fa-solid fa-circle-check', error: 'fa-solid fa-circle-exclamation', aviso: 'fa-solid fa-triangle-exclamation' };
        const t = h('div', { class: 'toast ' + tipo }, icono(iconos[tipo] || iconos.info), h('div', { class: 'crecer' }, mensaje));
        caja.appendChild(t);
        setTimeout(() => { t.classList.add('saliendo'); setTimeout(() => t.remove(), 300); }, ms);
    }

    // ---------- Modales ----------
    function abrirModal(id) {
        const m = document.getElementById(id);
        if (!m) return;
        m.classList.remove('oculto');
        const foco = m.querySelector('[autofocus], input:not([type=hidden]):not([type=checkbox]), textarea, select');
        if (foco) setTimeout(() => foco.focus(), 30);
    }

    function cerrarModal(id) {
        const m = document.getElementById(id);
        if (m) m.classList.add('oculto');
    }

    // Cerrar con Escape o clic en el fondo
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const abiertos = $$('.modal-fondo:not(.oculto)').filter(m => !m.dataset.fijo);
        if (abiertos.length) abiertos[abiertos.length - 1].classList.add('oculto');
    });
    document.addEventListener('mousedown', e => {
        if (e.target.classList && e.target.classList.contains('modal-fondo') && !e.target.dataset.fijo) e.target.classList.add('oculto');
    });

    // Dialogo de confirmacion / pregunta (devuelve una promesa)
    function dialogo({ titulo, mensaje, confirmar = 'Aceptar', cancelar = 'Cancelar', peligro = false, campo = null }) {
        return new Promise(resolver => {
            let entrada = null;
            if (campo) {
                entrada = campo.multilinea
                    ? h('textarea', { class: 'area', rows: 3, placeholder: campo.placeholder || '', maxlength: campo.max || 300 })
                    : h('input', { class: 'entrada', type: campo.tipo || 'text', placeholder: campo.placeholder || '', maxlength: campo.max || 300, autocomplete: 'off' });
                entrada.value = campo.valor || '';
            }
            const fondo = h('div', { class: 'modal-fondo', role: 'dialog', 'aria-modal': 'true' });
            const cerrar = valor => { fondo.remove(); document.removeEventListener('keydown', tecla); resolver(valor); };
            const aceptar = () => cerrar(campo ? entrada.value : true);
            const tecla = e => {
                if (e.key === 'Escape') cerrar(null);
                if (e.key === 'Enter' && !(campo && campo.multilinea)) aceptar();
            };
            fondo.dataset.fijo = '1';
            fondo.appendChild(h('div', { class: 'modal' },
                h('h3', null, icono(peligro ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-question'), titulo || 'Confirmar'),
                mensaje ? h('p', { class: 'tenue', style: { marginTop: 0 } }, mensaje) : null,
                entrada ? h('div', { class: 'campo' }, campo.etiqueta ? h('label', null, campo.etiqueta) : null, entrada) : null,
                h('div', { class: 'modal-acciones' },
                    h('button', { class: 'btn btn-fantasma', onClick: () => cerrar(null) }, cancelar),
                    h('button', { class: 'btn ' + (peligro ? 'btn-peligro' : 'btn-primario'), onClick: aceptar }, confirmar))));
            document.body.appendChild(fondo);
            document.addEventListener('keydown', tecla);
            setTimeout(() => (entrada || fondo.querySelector('.btn-primario, .btn-peligro')).focus(), 30);
        });
    }

    // ---------- Fechas ----------
    function fechaRelativa(iso) {
        if (!iso) return 'nunca';
        const t = new Date(iso).getTime();
        const s = Math.round((Date.now() - t) / 1000);
        if (s < 60) return 'hace un momento';
        if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
        if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
        if (s < 86400 * 30) return `hace ${Math.floor(s / 86400)} d`;
        return new Date(iso).toLocaleDateString();
    }

    function fechaCorta(iso) {
        return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    }

    // ---------- Avatar con inicial de respaldo ----------
    function colorDeTexto(texto) {
        let hash = 0;
        for (const c of String(texto)) hash = c.charCodeAt(0) + ((hash << 5) - hash);
        return `hsl(${Math.abs(hash) % 360}, 75%, 62%)`;
    }

    function avatar(nombre, foto, tamano = 36) {
        const estilo = { width: tamano + 'px', height: tamano + 'px', fontSize: Math.round(tamano * 0.42) + 'px' };
        const inicial = () => h('span', { class: 'avatar', style: { ...estilo, background: colorDeTexto(nombre || '?') } }, (nombre || '?').charAt(0).toUpperCase());
        const src = urlSegura(foto);
        if (!src) return inicial();
        const img = h('img', { class: 'avatar', src, alt: '', style: estilo, loading: 'lazy', referrerpolicy: 'no-referrer' });
        img.addEventListener('error', () => img.replaceWith(inicial()));
        return img;
    }

    // Contador de caracteres para textareas con limite
    function contadorCaracteres(area, contador, max) {
        const actualizar = () => {
            const n = area.value.length;
            contador.textContent = `${n} / ${max}`;
            contador.classList.toggle('cerca', n > max * 0.9 && n <= max);
            contador.classList.toggle('excedido', n > max);
        };
        area.addEventListener('input', actualizar);
        actualizar();
        return actualizar;
    }

    // Lee un archivo local como base64 (para subir imagenes)
    function leerArchivo(archivo) {
        return new Promise((resolver, rechazar) => {
            const lector = new FileReader();
            lector.onload = () => resolver(lector.result);
            lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
            lector.readAsDataURL(archivo);
        });
    }

    // Aplica los colores configurados por el admin
    function aplicarTema(sitio) {
        if (!sitio) return;
        const raiz = document.documentElement.style;
        raiz.setProperty('--primario', colorSeguro(sitio.colorPrimario, '#00e5ff'));
        raiz.setProperty('--secundario', colorSeguro(sitio.colorSecundario, '#ff2bd6'));
    }

    window.Nexus = { h, agregar, icono, vaciar, $, $$, urlSegura, colorSeguro, toast, abrirModal, cerrarModal, dialogo, fechaRelativa, fechaCorta, avatar, contadorCaracteres, leerArchivo, aplicarTema };
})();
