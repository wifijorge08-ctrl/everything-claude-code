/* global document, window */
'use strict';

/**
 * Calculadora de capacidad de pago: el gestor anota el flujo del cliente y ve
 * cuánto le puede prestar. No guarda nada en el servidor; el borrador queda
 * solo en el teléfono de quien la usa.
 */
(function () {
  const { el, dinero, insignia } = window.Portal;
  const { analizar } = window.CalculoCredito;
  const BORRADOR = 'portal-calculadora';
  const FRECUENCIAS = [['diario', 'Al día'], ['semanal', 'A la semana'], ['quincenal', 'A la quincena'], ['mensual', 'Al mes']];
  const PAGOS = [['DAILY', 'Diaria'], ['WEEKLY', 'Semanal'], ['BIWEEKLY', 'Quincenal'], ['MONTHLY', 'Mensual']];
  const NOMBRE_PAGO = { DAILY: 'diarias', WEEKLY: 'semanales', BIWEEKLY: 'quincenales', MONTHLY: 'mensuales' };
  const PERIODO = { DAILY: 'por día de cobro', WEEKLY: 'por semana', BIWEEKLY: 'por quincena', MONTHLY: 'al mes' };
  const formatoPct = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

  // Grupos y renglones del flujo. "clave" es el grupo del cálculo al que suma.
  const SECCIONES = [
    {
      titulo: 'Negocio',
      ayuda: 'Usa lo de un día o una semana normal, no la mejor.',
      renglones: [
        ['ventas', 'ventas', 'Ventas', 'diario'],
        ['compras', 'compras', 'Compras de mercadería o materia prima', 'semanal'],
        ['gastosNegocio', 'alquilerLocal', 'Alquiler del local', 'mensual'],
        ['gastosNegocio', 'transporteNegocio', 'Transporte y combustible', 'semanal'],
        ['gastosNegocio', 'empleados', 'Pago a empleados o ayudantes', 'semanal'],
        ['gastosNegocio', 'serviciosNegocio', 'Luz, agua y teléfono del negocio', 'mensual'],
        ['gastosNegocio', 'otrosNegocio', 'Otros gastos del negocio', 'mensual']
      ]
    },
    {
      titulo: 'Familia',
      ayuda: 'Ingresos y gastos de la casa, aparte del negocio.',
      renglones: [
        ['otrosIngresos', 'otrosIngresos', 'Otros ingresos (salario, remesas, pensión)', 'mensual'],
        ['gastosHogar', 'comida', 'Alimentación', 'semanal'],
        ['gastosHogar', 'vivienda', 'Alquiler de la vivienda', 'mensual'],
        ['gastosHogar', 'servicios', 'Luz, agua, teléfono e internet', 'mensual'],
        ['gastosHogar', 'educacion', 'Educación', 'mensual'],
        ['gastosHogar', 'salud', 'Salud y medicinas', 'mensual'],
        ['gastosHogar', 'transporteFamilia', 'Transporte de la familia', 'semanal'],
        ['gastosHogar', 'otrosHogar', 'Otros gastos de la casa', 'mensual']
      ]
    },
    {
      titulo: 'Deudas que ya tiene',
      ayuda: 'Cuotas que paga hoy en otras financieras, tiendas o prestamistas.',
      renglones: [
        ['deudas', 'cuotasPrestamos', 'Cuotas de otros préstamos', 'semanal'],
        ['deudas', 'otrasDeudas', 'Tarjetas, fiado u otras deudas', 'mensual']
      ]
    }
  ];

  let config = null;
  let campos = {};

  function leerBorrador() {
    try {
      return JSON.parse(window.localStorage.getItem(BORRADOR) || 'null') || {};
    } catch (_err) {
      return {};
    }
  }

  function guardarBorrador(valores) {
    try {
      window.localStorage.setItem(BORRADOR, JSON.stringify(valores));
    } catch (_err) { /* sin almacenamiento: la calculadora sigue funcionando */ }
  }

  function seleccion(opciones, valor) {
    const nodo = document.createElement('select');
    for (const [v, texto] of opciones) {
      const opcion = el('option', null, texto);
      opcion.value = v;
      nodo.append(opcion);
    }
    nodo.value = valor;
    return nodo;
  }

  function numero(valor, atributos = {}) {
    const nodo = document.createElement('input');
    nodo.type = 'number';
    nodo.inputMode = 'decimal';
    nodo.min = '0';
    nodo.step = 'any';
    nodo.value = valor === undefined || valor === null ? '' : String(valor);
    Object.assign(nodo, atributos);
    return nodo;
  }

  function campo(etiqueta, control, ayuda) {
    return el('label', 'campo', el('span', 'campo__etiqueta', etiqueta), control, ayuda ? el('span', 'campo__ayuda', ayuda) : null);
  }

  function rutaElegida() {
    const id = campos.ruta ? campos.ruta.value : config.rutas[0] && config.rutas[0].id;
    return config.rutas.find(r => r.id === id) || config.rutas[0] || {};
  }

  /* ---------- Formulario ---------- */

  function formulario(borrador) {
    campos = { renglones: {} };
    const ruta = config.rutas[0] || {};
    const bloques = [];

    campos.cliente = document.createElement('input');
    campos.cliente.type = 'text';
    campos.cliente.autocomplete = 'off';
    campos.cliente.value = borrador.cliente || '';
    campos.diasNegocio = numero(borrador.diasNegocio || 6, { min: '1', max: '7', step: '1', inputMode: 'numeric' });
    bloques.push(el('section', 'tarjeta',
      el('h2', null, 'Cliente'),
      el('div', 'campos',
        campo('Nombre del cliente (opcional)', campos.cliente),
        campo('Días que trabaja el negocio por semana', campos.diasNegocio))));

    for (const seccion of SECCIONES) {
      const filas = el('div', 'renglones');
      for (const [grupo, clave, etiqueta, frecuencia] of seccion.renglones) {
        const guardado = (borrador.renglones || {})[clave] || {};
        const monto = numero(guardado.monto, { placeholder: '0' });
        const cada = seleccion(FRECUENCIAS, guardado.frecuencia || frecuencia);
        monto.setAttribute('aria-label', etiqueta);
        cada.setAttribute('aria-label', `${etiqueta}: frecuencia`);
        campos.renglones[clave] = { grupo, monto, cada };
        filas.append(el('div', 'renglon', el('span', 'renglon__etiqueta', etiqueta), el('div', 'renglon__valores', monto, cada)));
      }
      bloques.push(el('section', 'tarjeta', el('h2', null, seccion.titulo), el('p', 'tarjeta__ayuda', seccion.ayuda), filas));
    }

    const p = borrador.prestamo || {};
    campos.frecuencia = seleccion(PAGOS, p.frecuencia || 'WEEKLY');
    campos.cuotas = numero(p.cuotas || 8, { min: '1', step: '1', inputMode: 'numeric' });
    campos.tasa = numero(p.tasa !== undefined ? p.tasa : ruta.tasa || 15);
    campos.diasCobro = numero(p.diasCobro || ruta.diasCobro || 5, { min: '1', max: '7', step: '1', inputMode: 'numeric' });
    campos.solicitado = numero(borrador.solicitado, { placeholder: 'Opcional' });
    campos.politica = numero(config.politica, { min: '10', max: '100', step: '1', inputMode: 'numeric', disabled: !config.puedeCambiarPolitica });
    const campoDias = campo('Días de cobro por semana', campos.diasCobro);
    campoDias.hidden = campos.frecuencia.value !== 'DAILY';
    campos.frecuencia.addEventListener('change', () => { campoDias.hidden = campos.frecuencia.value !== 'DAILY'; });

    const controlesPrestamo = [];
    if (config.rutas.length > 1) {
      campos.ruta = seleccion(config.rutas.map(r => [r.id, r.nombre]), borrador.ruta || ruta.id);
      campos.ruta.addEventListener('change', () => {
        const elegida = rutaElegida();
        if (elegida.tasa) campos.tasa.value = String(elegida.tasa);
        if (elegida.diasCobro) campos.diasCobro.value = String(elegida.diasCobro);
      });
      controlesPrestamo.push(campo('Ruta (para sus límites)', campos.ruta));
    }
    controlesPrestamo.push(
      campo('Frecuencia de pago', campos.frecuencia),
      campo('Número de cuotas', campos.cuotas),
      campo('Tasa total del préstamo (%)', campos.tasa, 'La misma que pones en Controla+.'),
      campoDias,
      campo('Monto que pide el cliente', campos.solicitado),
      campo('Parte de lo que le sobra que puede ir a la cuota (%)', campos.politica,
        config.puedeCambiarPolitica ? 'Solo tú puedes cambiarla.' : 'La fija el administrador.'));
    bloques.push(el('section', 'tarjeta', el('h2', null, 'Préstamo'), el('div', 'campos', ...controlesPrestamo)));
    return bloques;
  }

  function valores() {
    const datos = { ventas: [], compras: [], gastosNegocio: [], otrosIngresos: [], gastosHogar: [], deudas: [], renglones: {} };
    for (const [clave, { grupo, monto, cada }] of Object.entries(campos.renglones)) {
      datos[grupo].push({ monto: monto.value, frecuencia: cada.value });
      datos.renglones[clave] = { monto: monto.value, frecuencia: cada.value };
    }
    const ruta = rutaElegida();
    return {
      ...datos,
      cliente: campos.cliente.value.trim(),
      diasNegocio: campos.diasNegocio.value,
      ruta: ruta.id,
      politica: campos.politica.value,
      solicitado: campos.solicitado.value,
      prestamo: {
        frecuencia: campos.frecuencia.value,
        cuotas: campos.cuotas.value,
        tasa: campos.tasa.value,
        diasCobro: campos.diasCobro.value
      },
      limites: { minimo: ruta.minimo, maximo: ruta.maximo, tasaMinima: ruta.tasaMinima }
    };
  }

  /* ---------- Resultado ---------- */

  function linea(etiqueta, monto, clase) {
    return el('div', `flujo__linea ${clase || ''}`, el('span', null, etiqueta), el('strong', 'num', dinero(monto)));
  }

  function medidorUso(uso, politica, tono) {
    const relleno = el('div', 'medidor__relleno');
    relleno.style.width = `${Math.max(0, Math.min(uso || 0, 100))}%`;
    const marca = el('div', 'medidor__marca');
    marca.style.left = `${Math.min(politica, 100)}%`;
    const pista = el('div', `medidor medidor--${tono}`, relleno, marca);
    pista.setAttribute('role', 'img');
    pista.setAttribute('aria-label', `La cuota usaría ${formatoPct.format(uso || 0)} % de lo que le sobra; el límite es ${politica} %.`);
    return pista;
  }

  function resultado(d, r) {
    const p = d.prestamo;
    const cuotas = Math.floor(Number(p.cuotas)) || 0;
    const periodo = PERIODO[p.frecuencia];
    const politica = Number(d.politica) || 0;
    const m = r.mensual;
    const partes = [];

    const puede = r.montoMaximo > 0;
    partes.push(el('section', 'tarjeta resultado-principal',
      el('div', 'tarjeta__cabecera',
        el('h2', null, d.cliente ? `${d.cliente} puede pedir hasta` : 'Puede pedir hasta'),
        r.faltanDatos ? insignia('Faltan datos', 'alerta') : null),
      el('p', 'cifra cifra--heroe', puede ? dinero(r.montoMaximo) : dinero(0)),
      el('p', 'cifra-sub', puede && r.plan
        ? `En ${cuotas} cuotas ${NOMBRE_PAGO[p.frecuencia]} de ${dinero(r.plan.cuota)} · total a pagar ${dinero(r.plan.total)}`
        : 'Con estos datos no se recomienda prestarle.'),
      el('div', 'filas',
        el('div', 'fila', el('span', null, `Le sobra ${periodo}`), el('strong', 'num', dinero(r.excedentePorCuota))),
        el('div', 'fila', el('span', null, `Cuota máxima (${politica} % de lo que le sobra)`), el('strong', 'num', dinero(r.cuotaMaxima))))));

    if (r.solicitado) {
      const s = r.solicitado;
      const textos = {
        bien: ['Puede pagarlo', 'bien'],
        alerta: ['Muy justo', 'alerta'],
        critico: ['No le alcanza', 'critico']
      };
      const [texto, tono] = textos[s.veredicto];
      const explicacion = {
        bien: `La cuota usa ${formatoPct.format(s.uso)} % de lo que le sobra, dentro del límite de ${politica} %.`,
        alerta: `La cuota usaría ${formatoPct.format(s.uso)} % de lo que le sobra. Le queda muy poco margen para imprevistos.`,
        critico: s.uso === null
          ? 'Al cliente no le sobra dinero para pagar una cuota.'
          : `La cuota es más de lo que le sobra (${formatoPct.format(s.uso)} %).`
      };
      partes.push(el('section', 'tarjeta',
        el('div', 'tarjeta__cabecera', el('h2', null, `Si pide ${dinero(s.monto)}`), insignia(texto, tono)),
        el('p', 'cifra', dinero(s.cuota)),
        el('p', 'cifra-sub', `de cuota ${periodo} · total a pagar ${dinero(s.total)}`),
        medidorUso(s.uso, politica, tono),
        el('div', 'medidor__pie', el('span', null, `Límite: ${politica} % de lo que le sobra`), el('span', null, `Usa ${formatoPct.format(s.uso || 0)} %`)),
        el('p', 'tarjeta__nota', explicacion[s.veredicto])));
    }

    partes.push(el('section', 'tarjeta',
      el('h2', null, 'Flujo del cliente al mes'),
      el('div', 'flujo',
        linea('Ventas', m.ventas),
        linea('− Compras de mercadería', m.compras, 'flujo__linea--resta'),
        linea(r.margenBruto === null ? '= Ganancia bruta' : `= Ganancia bruta (${formatoPct.format(r.margenBruto)} % de las ventas)`, m.gananciaBruta, 'flujo__linea--subtotal'),
        linea('− Gastos del negocio', m.gastosNegocio, 'flujo__linea--resta'),
        linea('= Utilidad del negocio', m.utilidadNegocio, 'flujo__linea--subtotal'),
        linea('+ Otros ingresos de la familia', m.otrosIngresos),
        linea('− Gastos del hogar', m.gastosHogar, 'flujo__linea--resta'),
        linea('− Cuotas de otras deudas', m.deudas, 'flujo__linea--resta'),
        linea('= Le sobra al mes', m.excedente, 'flujo__linea--total')),
      el('p', 'tarjeta__nota', 'Lo diario se multiplica por los días que trabaja; lo semanal, por 4,33 semanas al mes.')));

    if (r.alertas.length) {
      partes.push(el('section', 'tarjeta',
        el('h2', null, 'Revisa'),
        el('ul', 'alertas', ...r.alertas.map(a => el('li', `aviso aviso--${{ critico: 'error', alerta: 'info' }[a.tono] || 'neutro'}`, a.texto)))));
    }
    return partes;
  }

  function resumenTexto(d, r) {
    const p = d.prestamo;
    const m = r.mensual;
    const lineas = [
      `Análisis de capacidad de pago${d.cliente ? ` — ${d.cliente}` : ''}`,
      `Ventas al mes: ${dinero(m.ventas)}`,
      `Utilidad del negocio: ${dinero(m.utilidadNegocio)}`,
      `Otros ingresos: ${dinero(m.otrosIngresos)}`,
      `Gastos del hogar: ${dinero(m.gastosHogar)}`,
      `Otras deudas: ${dinero(m.deudas)}`,
      `Le sobra al mes: ${dinero(m.excedente)}`,
      `Cuota máxima ${PERIODO[p.frecuencia]}: ${dinero(r.cuotaMaxima)}`,
      `Puede pedir hasta: ${dinero(r.montoMaximo)} en ${p.cuotas} cuotas ${NOMBRE_PAGO[p.frecuencia]} al ${p.tasa} %`
    ];
    if (r.plan) lineas.push(`Cuota: ${dinero(r.plan.cuota)} · total a pagar: ${dinero(r.plan.total)}`);
    if (r.solicitado) lineas.push(`Pide ${dinero(r.solicitado.monto)}: cuota ${dinero(r.solicitado.cuota)} (${r.solicitado.veredicto === 'bien' ? 'puede pagarlo' : r.solicitado.veredicto === 'alerta' ? 'muy justo' : 'no le alcanza'})`);
    return lineas.join('\n');
  }

  /* ---------- Montaje ---------- */

  window.Portal.calculadora = async function (contenedor) {
    if (!config) {
      contenedor.replaceChildren(el('section', 'tarjeta', el('p', 'vacio', 'Cargando la calculadora…')));
      try {
        const respuesta = await fetch('/api/calculadora');
        if (!respuesta.ok) throw new Error();
        config = await respuesta.json();
      } catch (_err) {
        contenedor.replaceChildren(el('section', 'tarjeta', el('p', 'vacio', 'No se pudo abrir la calculadora. Intenta de nuevo.')));
        return;
      }
    }
    if (contenedor.dataset.lista) return;

    const panelResultado = el('div', 'calculadora__resultado');
    panelResultado.id = 'resultado-calculadora';
    // En el celular el resultado queda al final: esta barra lo muestra mientras se escribe.
    const barra = el('button', 'calculadora__barra');
    barra.type = 'button';
    barra.addEventListener('click', () => panelResultado.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    const recalcular = () => {
      const d = valores();
      guardarBorrador(d);
      const r = analizar(d);
      panelResultado.replaceChildren(...resultado(d, r), acciones(d));
      barra.replaceChildren(
        el('span', 'calculadora__barra-etiqueta', r.faltanDatos ? 'Faltan datos · hasta' : r.montoMaximo > 0 ? 'Puede pedir hasta' : 'No se recomienda prestar'),
        el('strong', null, dinero(r.montoMaximo)),
        el('span', 'calculadora__barra-ver', 'Ver detalle'));
    };
    function acciones(d) {
      const copiar = el('button', 'boton boton--discreto', 'Copiar resumen');
      copiar.type = 'button';
      copiar.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(resumenTexto(d, analizar(d)));
          copiar.textContent = 'Resumen copiado';
        } catch (_err) {
          copiar.textContent = 'No se pudo copiar';
        }
      });
      const limpiar = el('button', 'boton boton--discreto', 'Empezar otro cliente');
      limpiar.type = 'button';
      limpiar.addEventListener('click', () => {
        guardarBorrador({});
        delete contenedor.dataset.lista;
        window.Portal.calculadora(contenedor);
        window.scrollTo(0, 0);
      });
      return el('div', 'formulario__acciones', copiar, limpiar);
    }

    const formularioNodo = el('form', 'calculadora__formulario', ...formulario(leerBorrador()));
    formularioNodo.addEventListener('input', recalcular);
    formularioNodo.addEventListener('change', recalcular);
    formularioNodo.addEventListener('submit', e => e.preventDefault());
    contenedor.replaceChildren(el('div', 'calculadora', formularioNodo, panelResultado), barra);
    contenedor.dataset.lista = '1';
    recalcular();
  };
})();
