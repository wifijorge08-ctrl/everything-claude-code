/* global self */
'use strict';

/**
 * Capacidad de pago de un cliente a partir de su flujo de dinero.
 *
 * Sin dependencias: lo usa la calculadora en el navegador y las pruebas en Node.
 *
 * El prestamo se calcula como en Controla+ (interes fijo):
 *   total a pagar = monto x (1 + tasa / 100)      cuota = total a pagar / cuotas
 * La tasa es la tasa total del prestamo, no una tasa mensual.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.CalculoCredito = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  const SEMANAS_POR_MES = 52 / 12;

  /** Cuantas veces al mes ocurre un ingreso o gasto de esa frecuencia. */
  function vecesAlMes(frecuencia, diasPorSemana) {
    switch (frecuencia) {
      case 'diario': return diasPorSemana * SEMANAS_POR_MES;
      case 'semanal': return SEMANAS_POR_MES;
      // Un ingreso o gasto quincenal ocurre dos veces al mes (por ejemplo, el salario).
      case 'quincenal': return 2;
      case 'mensual': return 1;
      default: return 0;
    }
  }

  /** Cuantas cuotas de esa frecuencia caen en un mes. */
  function cuotasAlMes(frecuencia, diasCobro) {
    switch (frecuencia) {
      case 'DAILY': return diasCobro * SEMANAS_POR_MES;
      case 'WEEKLY': return SEMANAS_POR_MES;
      // En Controla+ una cuota quincenal vence cada dos semanas: 26 al año.
      case 'BIWEEKLY': return 26 / 12;
      case 'MONTHLY': return 1;
      default: return 0;
    }
  }

  function numero(valor) {
    const n = Number(valor);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function sumaMensual(lineas, diasPorSemana) {
    return (lineas || []).reduce((s, l) => s + numero(l && l.monto) * vecesAlMes(l && l.frecuencia, diasPorSemana), 0);
  }

  const redondear = n => Math.round(n * 100) / 100;
  const pct = (parte, total) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : null);

  function totalAPagar(monto, tasa) {
    return monto * (1 + numero(tasa) / 100);
  }

  /**
   * @param {object} d
   * @param {number} d.diasNegocio  dias que el negocio trabaja por semana (para lo que es "diario")
   * @param {Array<{monto:number, frecuencia:string}>} d.ventas, d.compras, d.gastosNegocio,
   *        d.otrosIngresos, d.gastosHogar, d.deudas
   * @param {number} d.politica      parte del excedente (%) que puede ir a la cuota
   * @param {{frecuencia:string, cuotas:number, tasa:number, diasCobro:number}} d.prestamo
   * @param {number} [d.solicitado]  monto que pide el cliente
   * @param {{minimo?:number, maximo?:number, tasaMinima?:number}} [d.limites] de la ruta
   */
  function analizar(d) {
    const dias = Math.min(Math.max(numero(d.diasNegocio) || 6, 1), 7);
    const ventas = sumaMensual(d.ventas, dias);
    const compras = sumaMensual(d.compras, dias);
    const gastosNegocio = sumaMensual(d.gastosNegocio, dias);
    const otrosIngresos = sumaMensual(d.otrosIngresos, dias);
    const gastosHogar = sumaMensual(d.gastosHogar, dias);
    const deudas = sumaMensual(d.deudas, dias);

    const gananciaBruta = ventas - compras;
    const utilidadNegocio = gananciaBruta - gastosNegocio;
    const ingresoFamiliar = utilidadNegocio + otrosIngresos;
    const excedente = ingresoFamiliar - gastosHogar - deudas;

    const p = d.prestamo || {};
    const cuotas = Math.floor(numero(p.cuotas));
    const tasa = numero(p.tasa);
    const diasCobro = Math.min(Math.max(numero(p.diasCobro) || 5, 1), 7);
    const porMes = cuotasAlMes(p.frecuencia, diasCobro);
    const politica = Math.min(numero(d.politica), 100);
    const limites = d.limites || {};

    const excedentePorCuota = porMes > 0 ? excedente / porMes : 0;
    const cuotaMaxima = excedente > 0 ? (excedentePorCuota * politica) / 100 : 0;
    const montoSinTope = cuotas > 0 ? (cuotaMaxima * cuotas) / (1 + tasa / 100) : 0;
    // Se redondea hacia abajo a centenas, como se suele prestar.
    let montoMaximo = Math.floor(montoSinTope / 100) * 100;
    const tope = numero(limites.maximo);
    const topeAplicado = tope > 0 && montoMaximo > tope;
    if (topeAplicado) montoMaximo = tope;

    const resultado = {
      mensual: {
        ventas: redondear(ventas),
        compras: redondear(compras),
        gananciaBruta: redondear(gananciaBruta),
        gastosNegocio: redondear(gastosNegocio),
        utilidadNegocio: redondear(utilidadNegocio),
        otrosIngresos: redondear(otrosIngresos),
        ingresoFamiliar: redondear(ingresoFamiliar),
        gastosHogar: redondear(gastosHogar),
        deudas: redondear(deudas),
        excedente: redondear(excedente)
      },
      margenBruto: pct(gananciaBruta, ventas),
      cuotasAlMes: redondear(porMes),
      excedentePorCuota: redondear(excedentePorCuota),
      cuotaMaxima: redondear(cuotaMaxima),
      montoMaximo,
      montoSinTope: redondear(montoSinTope),
      topeAplicado,
      plan: montoMaximo > 0 && cuotas > 0
        ? { total: redondear(totalAPagar(montoMaximo, tasa)), cuota: redondear(totalAPagar(montoMaximo, tasa) / cuotas) }
        : null,
      solicitado: null,
      alertas: [],
      // Sin compras (si vende) o sin gastos del hogar el resultado sale inflado.
      faltanDatos: (ventas > 0 && compras === 0) || (ingresoFamiliar > 0 && gastosHogar === 0)
    };


    resultado.solicitado = evaluarSolicitud(numero(d.solicitado), { cuotas, tasa, excedente, excedentePorCuota, cuotaMaxima });
    resultado.alertas = revisar({ ventas, compras, otrosIngresos, ingresoFamiliar, gastosHogar, excedente, cuotas, tasa, limites, topeAplicado, montoMaximo }, resultado.margenBruto);
    return resultado;
  }

  /** Cuota del monto que pide el cliente y si la puede pagar. */
  function evaluarSolicitud(solicitado, { cuotas, tasa, excedente, excedentePorCuota, cuotaMaxima }) {
    if (!(solicitado > 0 && cuotas > 0)) return null;
    const total = totalAPagar(solicitado, tasa);
    const cuota = total / cuotas;
    const uso = excedentePorCuota > 0 ? pct(cuota, excedentePorCuota) : null;
    let veredicto = 'critico';
    if (excedente > 0 && cuota <= cuotaMaxima + 0.005) veredicto = 'bien';
    else if (excedente > 0 && cuota <= excedentePorCuota) veredicto = 'alerta';
    return { monto: solicitado, total: redondear(total), cuota: redondear(cuota), uso, veredicto };
  }

  /** Avisos para que el gestor revise datos que suelen faltar o estar mal. */
  function revisar(v, margenBruto) {
    const { ventas, compras, otrosIngresos, ingresoFamiliar, gastosHogar, excedente, cuotas, tasa, limites, topeAplicado, montoMaximo } = v;
    const alertas = [];
    if (ventas === 0 && otrosIngresos === 0) {
      alertas.push({ tono: 'neutro', texto: 'Anota las ventas del negocio o los ingresos de la familia para empezar.' });
    } else if (excedente <= 0) {
      alertas.push({ tono: 'critico', texto: 'Con estos datos al cliente no le sobra dinero cada mes. No se recomienda prestarle.' });
    }
    if (ventas > 0 && compras === 0) {
      alertas.push({ tono: 'alerta', texto: 'No anotaste compras de mercadería. Si el negocio compra para vender, el resultado sale inflado.' });
    } else if (margenBruto !== null && margenBruto > 70) {
      alertas.push({ tono: 'alerta', texto: `La ganancia es el ${margenBruto} % de las ventas, más de lo normal. Revisa que las compras estén completas.` });
    }
    if (ingresoFamiliar > 0 && gastosHogar === 0) {
      alertas.push({ tono: 'alerta', texto: 'No anotaste gastos del hogar. Toda familia tiene gastos de comida y servicios.' });
    }
    if (cuotas === 0) alertas.push({ tono: 'neutro', texto: 'Indica en cuántas cuotas se pagaría el préstamo.' });
    if (numero(limites.tasaMinima) > 0 && tasa < numero(limites.tasaMinima)) {
      alertas.push({ tono: 'alerta', texto: `La tasa es menor que la mínima de la ruta (${limites.tasaMinima} %).` });
    }
    if (topeAplicado) {
      alertas.push({ tono: 'neutro', texto: 'El cliente podría pagar más, pero el monto se limitó al máximo que permite la ruta.' });
    }
    if (montoMaximo > 0 && numero(limites.minimo) > 0 && montoMaximo < numero(limites.minimo)) {
      alertas.push({ tono: 'alerta', texto: 'Lo que puede pagar no alcanza el monto mínimo que presta la ruta.' });
    }
    return alertas;
  }

  return { analizar, vecesAlMes, cuotasAlMes, totalAPagar, SEMANAS_POR_MES };
});
