// Juntar libres: busca en los próximos 6 meses los huecos de trabajo (de 1 a 5 días)
// entre dos tramos de libres. Pidiendo esos días se consiguen varios libres seguidos.
// El botón "Solicitar" abre el formulario de "Solicitar libre" que ya tiene la app.
// Además: pasar mis libres al calendario del móvil. Si la app lleva el módulo de calendario
// (versión de Play) los mete directamente; si no, crea un archivo .ics para abrirlo con el calendario.
import React, { useMemo, useState } from 'react';
import { View, Text, Modal, ScrollView, TouchableOpacity, StyleSheet, Alert, Platform, Linking } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getDiasLibres, leerDia, esDiaLibre, mesesArr } from '../config/datos';

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_A_MIRAR = 183;
const HUECO_MAX = 5;

function libreFinal(grupo, turno, cambios, f) {
    const y = f.getFullYear(), m = f.getMonth(), d = f.getDate();
    const base = getDiasLibres(y, grupo, turno) || {};
    return esDiaLibre((base[m] || []).includes(d), leerDia(cambios || {}, y, m, d));
}

export function buscarPuentes(grupo, turno, cambios) {
    const hoy = new Date();
    const dias = [];
    for (let i = 0; i < DIAS_A_MIRAR + 10; i++) {
        const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1 + i);
        dias.push({ f, libre: libreFinal(grupo, turno, cambios, f), cambio: leerDia(cambios || {}, f.getFullYear(), f.getMonth(), f.getDate()) });
    }
    const res = [];
    let i = 0;
    while (i < DIAS_A_MIRAR) {
        if (dias[i].libre || i === 0 || !dias[i - 1].libre) { i++; continue; }
        // Empieza un hueco de trabajo justo después de un libre
        let j = i;
        while (j < dias.length && !dias[j].libre) j++;
        const hueco = j - i;
        if (hueco >= 1 && hueco <= HUECO_MAX && j < dias.length) {
            const huecoDias = dias.slice(i, j);
            // Si algún día del hueco ya tiene algo apuntado (solicitud, cambio…), no se sugiere
            if (!huecoDias.some(x => x.cambio)) {
                let a = i - 1; while (a > 0 && dias[a - 1].libre) a--;
                let b = j; while (b + 1 < dias.length && dias[b + 1].libre) b++;
                res.push({ pedir: huecoDias.map(x => x.f), desde: dias[a].f, hasta: dias[b].f, total: b - a + 1 });
            }
        }
        i = j;
    }
    return res;
}

const fmt = (f) => `${DIAS_CORTOS[f.getDay()]} ${f.getDate()} ${String(mesesArr[f.getMonth()]).slice(0, 3).toLowerCase()}`;

// ---- Exportar al calendario del móvil (.ics) ----
function pad(n) { return String(n).padStart(2, '0'); }
function fechaIcs(f) { return f.getFullYear() + pad(f.getMonth() + 1) + pad(f.getDate()); }

// Días a pasar: de hoy a final del año que viene
function diasParaCalendario(grupo, turno, cambios) {
    const hoy = new Date();
    const fin = new Date(hoy.getFullYear() + 1, 11, 31);
    const res = [];
    for (let f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()); f <= fin; f.setDate(f.getDate() + 1)) {
        if (!libreFinal(grupo, turno, cambios, f)) continue;
        const c = leerDia(cambios || {}, f.getFullYear(), f.getMonth(), f.getDate());
        res.push({ f: new Date(f), titulo: c && c.clase === 'b-vac' ? 'Vacaciones' : 'Libre' });
    }
    return { dias: res, desde: new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()), hasta: new Date(fin.getFullYear(), 11, 31, 23, 59) };
}

// ---- Meter los libres directamente en el calendario del móvil ----
// Solo funciona si la app se compiló con expo-calendar; si no, devuelve null y se usa el archivo .ics.
export function calendarioDirectoDisponible() {
    try { return !!requireOptionalNativeModule('ExpoCalendar'); } catch (e) { return false; }
}

async function buscarOCrearCalendario(Cal, nombre) {
    const lista = await Cal.getCalendarsAsync(Cal.EntityTypes.EVENT);
    const ya = lista.find(c => c.title === nombre && c.allowsModifications !== false);
    if (ya) return ya.id;
    const color = '#7c3aed';
    if (Platform.OS === 'ios') {
        let fuente = null;
        try { const def = await Cal.getDefaultCalendarAsync(); fuente = def && def.source; } catch (e) { }
        if (!fuente) { const fuentes = await Cal.getSourcesAsync(); fuente = fuentes.find(x => x.type === 'local') || fuentes[0]; }
        return Cal.createCalendarAsync({ title: nombre, color, entityType: Cal.EntityTypes.EVENT, sourceId: fuente && fuente.id, source: fuente, name: nombre });
    }
    return Cal.createCalendarAsync({
        title: nombre, name: nombre, color, entityType: Cal.EntityTypes.EVENT,
        source: { isLocalAccount: true, name: nombre }, ownerAccount: nombre,
        accessLevel: Cal.CalendarAccessLevel.OWNER, isVisible: true, isSynced: true,
    });
}

// Devuelve el número de días metidos, o -1 si no hay permiso
export async function meterEnCalendario(grupo, turno, cambios, nombreApp) {
    const Cal = require('expo-calendar');
    const perm = await Cal.requestCalendarPermissionsAsync();
    if (!perm || perm.status !== 'granted') return -1;
    const calId = await buscarOCrearCalendario(Cal, nombreApp);
    const { dias, desde, hasta } = diasParaCalendario(grupo, turno, cambios);
    // Se borran los que puso la app antes, para que nunca salgan repetidos y se actualicen los cambios
    const viejos = await Cal.getEventsAsync([calId], desde, hasta);
    for (const ev of viejos) { try { await Cal.deleteEventAsync(ev.id); } catch (e) { } }
    const android = Platform.OS === 'android';
    for (const x of dias) {
        const y = x.f.getFullYear(), m = x.f.getMonth(), d = x.f.getDate();
        // En Android los eventos de día completo van en hora UTC; en iPhone, en hora local
        const ini = android ? new Date(Date.UTC(y, m, d)) : new Date(y, m, d);
        const fin = android ? new Date(Date.UTC(y, m, d + 1)) : new Date(y, m, d + 1);
        await Cal.createEventAsync(calId, {
            title: x.titulo, allDay: true, startDate: ini, endDate: fin,
            timeZone: android ? 'UTC' : undefined, availability: Cal.Availability.FREE,
        });
    }
    return dias.length;
}

export async function exportarCalendario(grupo, turno, cambios, nombreApp) {
    const hoy = new Date();
    const fin = new Date(hoy.getFullYear() + 1, 11, 31);
    const ahora = new Date();
    const stamp = ahora.getUTCFullYear() + pad(ahora.getUTCMonth() + 1) + pad(ahora.getUTCDate()) + 'T' + pad(ahora.getUTCHours()) + pad(ahora.getUTCMinutes()) + '00Z';
    const lineas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Curro888//' + nombreApp + '//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + nombreApp];
    let n = 0;
    for (let f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()); f <= fin; f.setDate(f.getDate() + 1)) {
        if (!libreFinal(grupo, turno, cambios, f)) continue;
        const sig = new Date(f.getFullYear(), f.getMonth(), f.getDate() + 1);
        const c = leerDia(cambios || {}, f.getFullYear(), f.getMonth(), f.getDate());
        const titulo = c && c.clase === 'b-vac' ? 'Vacaciones' : 'Libre';
        lineas.push('BEGIN:VEVENT', 'UID:libre-' + fechaIcs(f) + '@curro888', 'DTSTAMP:' + stamp,
            'DTSTART;VALUE=DATE:' + fechaIcs(f), 'DTEND;VALUE=DATE:' + fechaIcs(sig),
            'SUMMARY:' + titulo, 'TRANSP:TRANSPARENT', 'END:VEVENT');
        n++;
    }
    lineas.push('END:VCALENDAR');
    if (!n) { Alert.alert('Sin libres', 'No hay días libres que exportar.'); return; }
    const uri = FileSystem.cacheDirectory + 'mis-libres.ics';
    await FileSystem.writeAsStringAsync(uri, lineas.join('\r\n'), { encoding: 'utf8' });
    if (!(await Sharing.isAvailableAsync())) { Alert.alert('No disponible', 'Este móvil no permite compartir archivos.'); return; }
    await Sharing.shareAsync(uri, { mimeType: 'text/calendar', dialogTitle: 'Abrir con tu calendario', UTI: 'public.calendar-event' });
}

export default function JuntarLibres({ visible, onClose, grupo, turno, cambios, onSolicitar, theme, nombreApp }) {
    const [exportando, setExportando] = useState(false);
    const puentes = useMemo(() => (visible ? buscarPuentes(grupo, turno, cambios) : []), [visible, grupo, turno, cambios]);

    function exportar() {
        if (exportando) return;
        if (calendarioDirectoDisponible()) {
            Alert.alert('📅 Pasar al calendario',
                'Tus libres y vacaciones (de hoy a final del año que viene) se meterán en el calendario del móvil, en un calendario llamado «' + (nombreApp || 'Mis libres') + '».\n\n' +
                'Si ya lo hiciste antes, se cambian por los nuevos: nunca salen repetidos. Vuelve a pulsarlo cuando cambies algún día.',
                [{ text: 'Cancelar', style: 'cancel' }, { text: 'Continuar', onPress: () => hacerDirecto() }]);
            return;
        }
        Alert.alert('📅 Pasar al calendario',
            'Se va a abrir el menú de compartir del móvil:\n\n' +
            '1. Elige «Gestor de archivos» (o «Archivos») y guarda mis-libres.ics, por ejemplo en Descargas.\n' +
            '2. Abre el gestor de archivos y toca mis-libres.ics.\n' +
            '3. Elige tu calendario (Calendar) y pulsa «Añadir todos».\n\n' +
            'Si lo haces más de una vez, se pueden repetir los días en el calendario.',
            [{ text: 'Cancelar', style: 'cancel' }, { text: 'Continuar', onPress: () => hacerExportar() }]);
    }

    async function hacerDirecto() {
        setExportando(true);
        try {
            const n = await meterEnCalendario(grupo, turno, cambios, nombreApp || 'Mis libres');
            if (n < 0) {
                Alert.alert('Falta el permiso', 'Para meter tus libres hace falta permitir el acceso al calendario. Puedes darlo en los ajustes del móvil.',
                    [{ text: 'Ahora no', style: 'cancel' }, { text: 'Abrir ajustes', onPress: () => Linking.openSettings() }]);
            } else if (n === 0) {
                Alert.alert('Sin libres', 'No hay días libres que pasar.');
            } else {
                Alert.alert('✅ Hecho', n + ' días metidos en tu calendario, en «' + (nombreApp || 'Mis libres') + '».');
            }
        } catch (e) { Alert.alert('Error', 'No se ha podido pasar al calendario: ' + (e && e.message ? e.message : e)); }
        setExportando(false);
    }

    async function hacerExportar() {
        setExportando(true);
        try { await exportarCalendario(grupo, turno, cambios, nombreApp || 'Mis libres'); }
        catch (e) { Alert.alert('Error', 'No se ha podido exportar: ' + (e && e.message ? e.message : e)); }
        setExportando(false);
    }

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
            <View style={st.fondo}>
                <View style={[st.caja, { backgroundColor: theme.fondo }]}>
                    <Text style={[st.titulo, { color: theme.texto }]}>🌉 Juntar libres</Text>
                    <Text style={[st.sub, { color: theme.textoTenue }]}>
                        Días que te conviene pedir en los próximos 6 meses para juntar varios libres seguidos.
                    </Text>
                    <ScrollView style={{ maxHeight: '62%' }}>
                        {puentes.length === 0 && (
                            <Text style={[st.vacio, { color: theme.textoTenue }]}>No hay huecos de trabajo cortos que juntar en los próximos 6 meses.</Text>
                        )}
                        {puentes.map((x, k) => (
                            <View key={k} style={[st.fila, { backgroundColor: theme.card }]}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[st.pide, { color: theme.texto }]}>
                                        Pide {x.pedir.length} {x.pedir.length === 1 ? 'día' : 'días'}: {x.pedir.length === 1 ? fmt(x.pedir[0]) : fmt(x.pedir[0]) + ' – ' + fmt(x.pedir[x.pedir.length - 1])}
                                    </Text>
                                    <Text style={[st.total, { color: '#16a34a' }]}>
                                        → {x.total} días libres seguidos ({fmt(x.desde)} – {fmt(x.hasta)})
                                    </Text>
                                </View>
                                <TouchableOpacity style={st.btnSol} onPress={() => onSolicitar(x.pedir[0], x.pedir[x.pedir.length - 1])}>
                                    <Text style={st.btnSolTexto}>🕓 Solicitar</Text>
                                </TouchableOpacity>
                            </View>
                        ))}
                    </ScrollView>
                    <TouchableOpacity style={[st.btnExp, { borderColor: theme.textoTenue }]} onPress={exportar}>
                        <Text style={[st.btnExpTexto, { color: theme.texto }]}>{exportando ? 'Preparando…' : '📅 Pasar mis libres al calendario del móvil'}</Text>
                    </TouchableOpacity>
                    <Text style={[st.nota, { color: theme.textoTenue }]}>
                        {calendarioDirectoDisponible() ? 'Mete tus libres y vacaciones (de hoy a final del año que viene) en el calendario del móvil.' : 'Crea un archivo con tus libres y vacaciones (de hoy a final del año que viene). Lo guardas, lo abres y eliges tu calendario.'}
                    </Text>
                    <TouchableOpacity style={st.cerrar} onPress={onClose}>
                        <Text style={st.cerrarTexto}>Cerrar</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </Modal>
    );
}

const st = StyleSheet.create({
    fondo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    caja: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '92%' },
    titulo: { fontSize: 20, fontWeight: '900', textAlign: 'center' },
    sub: { fontSize: 13, textAlign: 'center', marginBottom: 12, marginTop: 4 },
    vacio: { fontSize: 13, fontStyle: 'italic', textAlign: 'center', marginVertical: 16 },
    fila: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 10, marginBottom: 8, gap: 8 },
    pide: { fontSize: 14, fontWeight: '700' },
    total: { fontSize: 13, fontWeight: '700', marginTop: 2 },
    btnSol: { backgroundColor: '#c2410c', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
    btnSolTexto: { color: '#fff', fontWeight: '800', fontSize: 13 },
    btnExp: { borderWidth: 1.5, borderRadius: 12, padding: 12, marginTop: 10, alignItems: 'center' },
    btnExpTexto: { fontWeight: '800', fontSize: 14 },
    nota: { fontSize: 11, textAlign: 'center', marginTop: 6 },
    cerrar: { backgroundColor: '#7c3aed', borderRadius: 12, padding: 12, marginTop: 10, alignItems: 'center' },
    cerrarTexto: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
