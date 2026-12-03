import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDiasLibres, getDiasEspeciales, esFestivo, leerDia } from '../config/datos';

const N_MESES = 3;

function estiloDia(cambio, esLibre, lrj, sub, festivo) {
  let libreReal = esLibre;
  if (cambio) {
    if (cambio.clase === 'b-inter') libreReal = false;
    if (cambio.clase === 'b-cambio-libre') libreReal = true;
  }
  let bg = libreReal ? '#fca5a5' : '#f1f5f9';
  let fg = libreReal ? '#7f1d1d' : '#334155';
  if (esLibre && libreReal) {
    if (lrj) { bg = '#6ee7b7'; fg = '#064e3b'; }
    else if (sub) { bg = '#93c5fd'; fg = '#1e3a8a'; }
  }
  if (festivo) { bg = '#ef4444'; fg = libreReal ? '#ffffff' : '#000000'; }
  if (cambio) {
    if (cambio.clase === 'b-vac') { bg = '#86efac'; fg = '#14532d'; }
    if (cambio.clase === 'b-solic') { bg = '#fdba74'; fg = '#7c2d12'; }
    if (cambio.clase === 'b-pend') { bg = '#d8b4fe'; fg = '#581c87'; }
    if (cambio.clase === 'b-inter') { bg = '#fde047'; fg = '#713f12'; }
    if (cambio.clase === 'b-cambio-libre') { bg = '#fca5a5'; fg = '#7f1d1d'; }
    if (cambio.clase === 'b-generado') { bg = '#f9a8d4'; fg = '#831843'; }
    if (cambio.clase === 'b-l26') { bg = '#fcd34d'; fg = '#78350f'; }
  }
  return { bg, fg };
}

// 12 meses seguidos empezando por el mes actual. Mismos colores que el calendario de la app (tema claro).
export async function calcularDatosWidget() {
  const raw = await AsyncStorage.getItem('sesion2026');
  const ahora = new Date();
  let s = null;
  try { s = raw ? JSON.parse(raw) : null; } catch (e) {}
  let cambios = {};
  try { cambios = JSON.parse((await AsyncStorage.getItem('widgetCambios')) || '{}') || {}; } catch (e) {}

  const meses = [];
  for (let i = 0; i < N_MESES; i++) {
    const f = new Date(ahora.getFullYear(), ahora.getMonth() + i, 1);
    const anio = f.getFullYear();
    const mIdx = f.getMonth();
    const dias = new Date(anio, mIdx + 1, 0).getDate();
    const primerDia = (f.getDay() + 6) % 7;
    const mes = { anio, mIdx, dias, primerDia, hoy: i === 0 ? ahora.getDate() : 0, estilos: {} };
    try {
      if (s) {
        const libresMes = (getDiasLibres(anio, s.miGrupoSesion, s.miTipoSesion) || {})[mIdx] || [];
        const esp = getDiasEspeciales(anio, s.miGrupoSesion, s.miTipoSesion) || {};
        const subMes = (esp.subgrupo || {})[mIdx] || [];
        const lrjMes = (esp.lrj || {})[mIdx] || [];
        for (let d = 1; d <= dias; d++) {
          mes.estilos[d] = estiloDia(leerDia(cambios, anio, mIdx, d), libresMes.includes(d), lrjMes.includes(d), subMes.includes(d), esFestivo(anio, mIdx, d));
        }
      }
    } catch (e) {}
    meses.push(mes);
  }
  return { meses };
}
