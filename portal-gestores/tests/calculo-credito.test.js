'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analizar, vecesAlMes, cuotasAlMes, totalAPagar } = require('../public/calculo-credito');

const S = 52 / 12;

test('frecuencias: todo se pasa a cifras mensuales', () => {
  assert.equal(vecesAlMes('mensual', 6), 1);
  assert.equal(vecesAlMes('quincenal', 6), 2);
  assert.equal(vecesAlMes('semanal', 6), S);
  assert.equal(vecesAlMes('diario', 6), 6 * S);
  assert.equal(cuotasAlMes('WEEKLY', 5), S);
  assert.equal(cuotasAlMes('DAILY', 5), 5 * S);
  assert.equal(cuotasAlMes('BIWEEKLY', 5), 26 / 12);
  assert.equal(cuotasAlMes('MONTHLY', 5), 1);
});

test('el total a pagar coincide con los prestamos reales de Controla+', () => {
  // Prestamos reales: monto, tasa y cuotas -> total a pagar y cuota que muestra Controla+.
  const reales = [
    [5000, 15, 4, 5750, 1437.5],
    [36000, 52, 16, 54720, 3420],
    [30000, 24, 30, 37200, 1240],
    [20000, 45, 12, 29000, 2416.67]
  ];
  for (const [monto, tasa, cuotas, total, cuota] of reales) {
    assert.equal(totalAPagar(monto, tasa), total);
    assert.equal(Math.round((totalAPagar(monto, tasa) / cuotas) * 100) / 100, cuota);
  }
});

test('flujo completo de un negocio con prestamo semanal', () => {
  const r = analizar({
    diasNegocio: 6,
    ventas: [{ monto: 1500, frecuencia: 'diario' }],
    compras: [{ monto: 4500, frecuencia: 'semanal' }],
    gastosNegocio: [{ monto: 2000, frecuencia: 'mensual' }],
    otrosIngresos: [{ monto: 3000, frecuencia: 'quincenal' }],
    gastosHogar: [{ monto: 1200, frecuencia: 'semanal' }, { monto: 3000, frecuencia: 'mensual' }],
    deudas: [{ monto: 500, frecuencia: 'semanal' }],
    politica: 60,
    prestamo: { frecuencia: 'WEEKLY', cuotas: 8, tasa: 30, diasCobro: 5 }
  });
  const ventas = 1500 * 6 * S;
  const compras = 4500 * S;
  const excedente = ventas - compras - 2000 + 6000 - 1200 * S - 3000 - 500 * S;
  assert.equal(r.mensual.ventas, Math.round(ventas * 100) / 100);
  assert.equal(r.mensual.excedente, Math.round(excedente * 100) / 100);
  assert.equal(r.margenBruto, 50);
  const cuotaMaxima = (excedente / S) * 0.6;
  assert.equal(r.cuotaMaxima, Math.round(cuotaMaxima * 100) / 100);
  // Monto maximo: la cuota maxima por 8 cuotas, sin el 30 % de interes, en centenas.
  assert.equal(r.montoMaximo, Math.floor((cuotaMaxima * 8) / 1.3 / 100) * 100);
  // Y su cuota real no pasa de la cuota maxima.
  assert.ok(r.plan.cuota <= r.cuotaMaxima);
  assert.deepEqual(r.alertas, []);
  assert.equal(r.faltanDatos, false);
});

test('veredicto del monto que pide el cliente', () => {
  const base = {
    diasNegocio: 7,
    ventas: [{ monto: 10000, frecuencia: 'mensual' }],
    compras: [{ monto: 4000, frecuencia: 'mensual' }],
    gastosHogar: [{ monto: 2000, frecuencia: 'mensual' }],
    politica: 50,
    prestamo: { frecuencia: 'MONTHLY', cuotas: 4, tasa: 0 }
  };
  // Le sobran 4.000 al mes; con 50 % la cuota maxima es 2.000 y el monto maximo 8.000.
  assert.equal(analizar(base).montoMaximo, 8000);
  assert.equal(analizar({ ...base, solicitado: 8000 }).solicitado.veredicto, 'bien');
  const justo = analizar({ ...base, solicitado: 12000 }).solicitado;
  assert.deepEqual([justo.veredicto, justo.cuota, justo.uso], ['alerta', 3000, 75]);
  assert.equal(analizar({ ...base, solicitado: 20000 }).solicitado.veredicto, 'critico');
});

test('limites de la ruta y alertas', () => {
  const datos = {
    diasNegocio: 6,
    ventas: [{ monto: 100000, frecuencia: 'semanal' }],
    compras: [{ monto: 50000, frecuencia: 'semanal' }],
    gastosHogar: [{ monto: 5000, frecuencia: 'semanal' }],
    politica: 60,
    prestamo: { frecuencia: 'WEEKLY', cuotas: 12, tasa: 8 },
    limites: { minimo: 5000, maximo: 80000, tasaMinima: 10 }
  };
  const r = analizar(datos);
  assert.equal(r.montoMaximo, 80000);
  assert.equal(r.topeAplicado, true);
  assert.ok(r.montoSinTope > 80000);
  assert.ok(r.alertas.some(a => /tasa es menor/.test(a.texto)));

  const sinDinero = analizar({ ...datos, gastosHogar: [{ monto: 60000, frecuencia: 'semanal' }] });
  assert.equal(sinDinero.montoMaximo, 0);
  assert.equal(sinDinero.plan, null);
  assert.ok(sinDinero.alertas.some(a => a.tono === 'critico'));

  const sinCompras = analizar({ ...datos, compras: [] });
  assert.ok(sinCompras.alertas.some(a => /compras de mercader/.test(a.texto)));
  assert.equal(sinCompras.faltanDatos, true);
});
