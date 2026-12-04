'use strict';

const fs = require('fs');
const path = require('path');

/** true si la carpeta existe (o se puede crear) y se puede escribir en ella. */
function carpetaUsable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch (err) {
    console.error(`[portal-gestores] no se puede escribir en ${dir} (${err.code || err.message}); los ajustes quedan en solo lectura`);
    return false;
  }
}

/**
 * Guarda lo que el administrador cambia desde el portal (usuarios, metas,
 * apariencia) en una carpeta con disco persistente.
 *
 * Sin carpeta configurada el almacen es de solo lectura: el portal funciona
 * con lo definido en variables de entorno y rechaza los cambios, en vez de
 * aceptarlos y perderlos en el siguiente reinicio.
 */
function crearAlmacen(dir) {
  // Si el disco no está montado o no tiene permisos, el portal sigue funcionando en solo lectura.
  const editable = Boolean(dir) && carpetaUsable(dir);
  const archivo = editable ? path.join(dir, 'portal.json') : null;
  let datos = { usuarios: null, metas: {}, ajustes: {} };

  if (editable) {
    try {
      datos = { ...datos, ...JSON.parse(fs.readFileSync(archivo, 'utf8')) };
    } catch (err) {
      // Un archivo dañado no se sobrescribe en silencio: se detiene el arranque.
      if (err.code !== 'ENOENT') throw new Error(`No se pudo leer ${archivo}: ${err.message}`);
    }
  }

  function guardar() {
    const temporal = `${archivo}.tmp`;
    fs.writeFileSync(temporal, `${JSON.stringify(datos, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temporal, archivo);
  }

  return {
    editable,
    dir: editable ? dir : null,
    datos: () => datos,
    /** Valores iniciales (de variables de entorno) que no se escriben hasta el primer cambio. */
    sembrar(inicial) {
      if (datos.usuarios === null && Array.isArray(inicial.usuarios)) datos.usuarios = inicial.usuarios;
    },
    cambiar(modificar) {
      if (!editable) {
        throw Object.assign(new Error('El portal no tiene almacenamiento configurado, así que no puede guardar cambios.'), { estado: 409 });
      }
      modificar(datos);
      guardar();
    }
  };
}

module.exports = { crearAlmacen };
