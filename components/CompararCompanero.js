// Comparar mi calendario con el de un compañero (próximos 3 meses)
// - Libráis los dos
// - Te puede cubrir: tú trabajas y él/ella libra
// - Le puedes cubrir: tú libras y él/ella trabaja
// Privacidad: del compañero solo se usa su calendario base, sus vacaciones
// y los cambios hechos contigo (igual que lo que ves en su calendario).
import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, Modal, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { getDiasLibres, leerDia, mesesArr } from '../config/datos';

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_A_MIRAR = 90;

function libreBase(p, y, m, d) {
    const base = getDiasLibres(y, p.g, p.t) || {};
    return (base[m] || []).includes(d);
}

// Mi estado real (yo veo todos mis cambios)
function estadoMio(p, cambiosMios, y, m, d) {
    let libre = libreBase(p, y, m, d);
    const c = leerDia(cambiosMios || {}, y, m, d);
    if (c) {
        if (c.clase === 'b-cambio-libre' || c.clase === 'b-vac') libre = true;
        else if (c.clase === 'b-inter' || c.clase === 'b-pend' || c.clase === 'b-generado') libre = false;
    }
    return libre;
}

// Estado del compañero tal y como lo puedo ver yo
function estadoVisible(p, cambiosSuyos, miID, y, m, d) {
    const base = libreBase(p, y, m, d);
    const c = leerDia(cambiosSuyos || {}, y, m, d);
    if (!c) return base;
    const conmigo = c.linkedUid && String(c.linkedUid) === String(miID);
    if (conmigo) {
        if (c.clase === 'b-cambio-libre') return true;
        if (c.clase === 'b-inter') return false;
        return base;
    }
    return c.clase === 'b-vac' ? true : base;
}

export function calcularComparacion(yo, el, cambiosTodos, miID) {
    const res = { ambos: [], teCubre: [], leCubres: [] };
    if (!yo || !el) return res;
    const hoy = new Date();
    for (let i = 0; i < DIAS_A_MIRAR; i++) {
        const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + i);
        const y = f.getFullYear(), m = f.getMonth(), d = f.getDate();
        const yoLibro = estadoMio(yo, cambiosTodos[yo.id], y, m, d);
        const elLibra = estadoVisible(el, cambiosTodos[el.id], miID, y, m, d);
        const dia = { y, m, d, ds: f.getDay() };
        if (yoLibro && elLibra) res.ambos.push(dia);
        else if (!yoLibro && elLibra) res.teCubre.push(dia);
        else if (yoLibro && !elLibra) res.leCubres.push(dia);
    }
    return res;
}

const claveSel = (x) => x ? x.y + '-' + x.m + '-' + x.d : '';

function Bloque({ titulo, explicacion, color, dias, theme, onPick, elegido }) {
    // Agrupar por mes
    const porMes = [];
    dias.forEach(x => {
        const k = x.y + '-' + x.m;
        let g = porMes.find(z => z.k === k);
        if (!g) { g = { k, nombre: mesesArr[x.m], dias: [] }; porMes.push(g); }
        g.dias.push(x);
    });
    return (
        <View style={[st.bloque, { backgroundColor: theme.card, borderColor: color }]}>
            <Text style={[st.bloqueTitulo, { color }]}>{titulo} ({dias.length})</Text>
            <Text style={[st.bloqueExpl, { color: theme.textoTenue }]}>{explicacion}</Text>
            {dias.length === 0 && <Text style={[st.vacio, { color: theme.textoTenue }]}>Ningún día en los próximos 3 meses.</Text>}
            {porMes.map(g => (
                <View key={g.k} style={st.mes}>
                    <Text style={[st.mesNombre, { color: theme.texto }]}>{g.nombre}</Text>
                    <View style={st.chips}>
                        {g.dias.map(x => {
                            const on = elegido && claveSel(elegido) === claveSel(x);
                            const chip = (
                                <View style={[st.chip, { backgroundColor: on ? color : color + '22', borderColor: color }]}>
                                    <Text style={[st.chipTexto, { color: on ? '#ffffff' : theme.texto }]}>{DIAS_CORTOS[x.ds]} {x.d}</Text>
                                </View>
                            );
                            return onPick
                                ? <TouchableOpacity key={x.d} onPress={() => onPick(x)}>{chip}</TouchableOpacity>
                                : <View key={x.d}>{chip}</View>;
                        })}
                    </View>
                </View>
            ))}
        </View>
    );
}

export default function CompararCompanero({ visible, onClose, yo, el, cambiosTodos, miID, theme, onProponerCambio }) {
    const r = useMemo(
        () => (visible ? calcularComparacion(yo, el, cambiosTodos || {}, miID) : null),
        [visible, yo, el, cambiosTodos, miID]
    );
    const nombre = el && el.n ? el.n.split(' ')[0] : 'tu compañero';
    // Atajo para proponer un cambio: un día naranja (A: le das tu libre) + un día azul (B: te da su libre)
    const [selA, setSelA] = useState(null);
    const [selB, setSelB] = useState(null);
    useEffect(() => { if (!visible) { setSelA(null); setSelB(null); } }, [visible]);
    function elegir(tipo, x) {
        const actual = tipo === 'A' ? selA : selB;
        // Volver a tocar el mismo día lo desmarca
        if (actual && claveSel(actual) === claveSel(x)) { tipo === 'A' ? setSelA(null) : setSelB(null); return; }
        const a = tipo === 'A' ? x : selA;
        const b = tipo === 'B' ? x : selB;
        if (a && b) { setSelA(null); setSelB(null); onProponerCambio(a, b); return; }
        tipo === 'A' ? setSelA(x) : setSelB(x);
    }
    const guia = !onProponerCambio ? null
        : selA ? `Ahora toca un día azul: el que ${nombre} te da a cambio.`
        : selB ? `Ahora toca un día naranja: el que tú le das a cambio.`
        : `Para proponer un cambio, toca un día azul y uno naranja.`;
    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
            <View style={st.fondo}>
                <View style={[st.caja, { backgroundColor: theme.fondo }]}>
                    <Text style={[st.titulo, { color: theme.texto }]}>🤝 Tú y {nombre}</Text>
                    <Text style={[st.sub, { color: theme.textoTenue }]}>Próximos 3 meses</Text>
                    {!yo ? (
                        <Text style={[st.vacio, { color: theme.textoTenue, marginVertical: 20 }]}>
                            Para comparar tienes que estar en el mismo grupo que tu compañero.
                        </Text>
                    ) : (
                        <ScrollView style={{ maxHeight: '78%' }}>
                            {guia && <Text style={[st.guia, { color: theme.texto }]}>🔄 {guia}</Text>}
                            <Bloque theme={theme} color="#16a34a" titulo={'🟢 Libráis los dos'}
                                explicacion="Días libres en común." dias={r ? r.ambos : []} />
                            <Bloque theme={theme} color="#2563eb" titulo={'🙋 ' + nombre + ' te puede cubrir'}
                                explicacion={'Tú trabajas y ' + nombre + ' libra: días para pedirle un cambio.'} dias={r ? r.teCubre : []}
                                onPick={onProponerCambio ? (x) => elegir('B', x) : null} elegido={selB} />
                            <Bloque theme={theme} color="#ea580c" titulo={'↩️ Tú le puedes cubrir'}
                                explicacion={'Tú libras y ' + nombre + ' trabaja: días que le puedes ofrecer.'} dias={r ? r.leCubres : []}
                                onPick={onProponerCambio ? (x) => elegir('A', x) : null} elegido={selA} />
                            <Text style={[st.nota, { color: theme.textoTenue }]}>
                                De {nombre} solo se tienen en cuenta su turno, sus vacaciones y los cambios que tenga contigo.
                            </Text>
                        </ScrollView>
                    )}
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
    sub: { fontSize: 13, textAlign: 'center', marginBottom: 12 },
    bloque: { borderWidth: 1.5, borderRadius: 14, padding: 12, marginBottom: 12 },
    bloqueTitulo: { fontSize: 16, fontWeight: '800' },
    bloqueExpl: { fontSize: 12, marginTop: 2, marginBottom: 6 },
    vacio: { fontSize: 13, fontStyle: 'italic', textAlign: 'center' },
    mes: { marginTop: 6 },
    mesNombre: { fontSize: 13, fontWeight: '700', marginBottom: 4 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
    chipTexto: { fontSize: 12, fontWeight: '600' },
    nota: { fontSize: 11, textAlign: 'center', marginTop: 4, marginBottom: 8 },
    guia: { fontSize: 13, fontWeight: '700', textAlign: 'center', marginBottom: 10 },
    cerrar: { backgroundColor: '#7c3aed', borderRadius: 12, padding: 12, marginTop: 10, alignItems: 'center' },
    cerrarTexto: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
