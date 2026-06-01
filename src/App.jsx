import { useState, useEffect, useRef, useCallback } from "react";

// ── URL del Google Sheet publicado (Enlace optimizado para evitar bloqueos) ────────────────
const DEFAULT_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRDkq7klnO8SSEHCOKdadI1FG3xbwR04_4fGwGdyRrkqvNOfWTDxjRALtZgvM38fBFSeMDElA_nsMiI/pub?output=csv&gid=394697580";

// ── Mapeo columnas reales del Sheet ────────────────────────────────────────
const COL = {
  id: "ID", edad: "edad", etnia: "etnia", regimen: "regimen",
  ips: "ipsAtencion", zona: "zona", poblacionVictima: "poblacionVictima",
  riesgoObstetrico: "riesgoObtetrico", riesgoGenetico: "riesgoGeneticoFamiliar",
  riesgoEmocional: "riesgoEmocional", riesgoPP: "riesgosPreconcepcionalesPatologicos",
  consultaCtrl: "consultaPreconcepcionalControl", fechaPrimerCtrl: "fechaPrimerControl",
  micronutrientes: "micronutrientes", discapacidad: "dispcapacidad",
  //prueba
};

// ── Utilidades ───────────────────────────────────────────────────────────────
const norm = v => (v||"").toString().trim().toLowerCase();
const gc   = (row,col) => (row[col]||"").toString().trim();
const pct  = (n,d) => d ? Math.round(n/d*1000)/10 : 0;
const r1   = v => Math.round(v*10)/10;

function grupoEtario(edad) {
  const e = parseFloat(edad);
  if (isNaN(e)) return "";
  if (e <= 17) return "Adolescente (10-17)";
  if (e <= 35) return "Adulta (18-35)";
  return "Añosa (>35)";
}

function clasificarRiesgo(row) {
  const ro = norm(gc(row, COL.riesgoObstetrico));
  if (ro.includes("alto")) return "Alto riesgo";
  const rp = norm(gc(row, COL.riesgoPP));
  const rg = norm(gc(row, COL.riesgoGenetico));
  const re = norm(gc(row, COL.riesgoEmocional));
  if ((rp && rp !== "no" && rp !== "") || rg === "sí" || re === "sí" || re === "si") return "Riesgo medio";
  return "Bajo riesgo";
}

function tieneControl(row) {
  const ctrl = norm(gc(row, COL.consultaCtrl));
  const fpc  = gc(row, COL.fechaPrimerCtrl);
  return ctrl.includes("si") || ctrl.includes("sí") ||
    (fpc && fpc !== "0" && fpc !== "nan" && fpc !== "");
}

function mesDesde(row) {
  const v = gc(row, COL.fechaPrimerCtrl);
  if (!v || v === "0" || v === "nan") return null;
  const num = parseFloat(v);
  if (!isNaN(num) && num > 30000) {
    const d = new Date(Date.UTC(1899,11,30) + num*86400000);
    return d.getUTCMonth();
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.getMonth();
}

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  
  // Procesamiento robusto de cabeceras limpiando comillas y BOMs invisibles
  const headers = lines[0].split(",").map(h => h.replace(/^"|"$/g,"").replace(/^\uFEFF/, "").trim());
  
  return lines.slice(1).map(line => {
    const vals = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { inQ = !inQ; }
      else if (ch === "," && !inQ) { vals.push(cur); cur = ""; }
      else cur += ch;
    }
    vals.push(cur);
    const obj = {};
    headers.forEach((h,i) => obj[h] = (vals[i]||"").replace(/^"|"$/g,"").trim());
    return obj;
  }).filter(r => Object.values(r).some(v => v));
}

// Convierte enlaces estándar a llamadas limpias de exportación pública evitando restricciones rígidas de robots
function toCSVUrl(raw) {
  let u = raw.trim();
  // Si ya es un enlace de publicación directa, le inyectamos un bypass de caché aleatorio para evitar el 429
  if (u.includes("output=csv")) {
    return u + `&_cb=${new Date().getTime()}`;
  }
  const gid = (u.match(/[?&]gid=(\d+)/)||[])[1];
  const g = gid ? `&gid=${gid}` : "";
  if (u.match(/\/spreadsheets\/d\/([^/]+)/)) {
    const id = u.match(/\/spreadsheets\/d\/([^/]+)/)[1];
    return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${g}&_cb=${new Date().getTime()}`;
  }
  return u;
}

function countBy(rows, fn) {
  const acc = {};
  rows.forEach(r => { const k = fn(r); acc[k] = (acc[k]||0)+1; });
  return acc;
}

// ── Colores ──────────────────────────────────────────────────────────────────
const COLORS = {
  teal:"#005F73", mid:"#0A9396", lite:"#94D2BD",
  amber:"#EE9B00", red:"#AE2012", green:"#287B4E",
  orange:"#E76F51", blue:"#0077B6", purple:"#7B2D8B",
};

// ── Componentes pequeños ─────────────────────────────────────────────────────
function Spinner() {
  return <span style={{display:"inline-block",width:14,height:14,border:"2px solid #94D2BD",
    borderTopColor:"#005F73",borderRadius:"50%",animation:"spin .7s linear infinite"}}/>;
}

function KPI({label,value,meta,pctBar,variant}) {
  const colors = {ok:"#287B4E",warn:"#EE9B00",alert:"#AE2012",info:"#005F73"};
  const c = colors[variant]||colors.info;
  return (
    <div style={{background:"#fff",border:`1px solid #dde3ec`,borderTop:`3px solid ${c}`,
      borderRadius:10,padding:"12px 14px",position:"relative",overflow:"hidden"}}>
      <div style={{fontSize:10,color:"#6b7a96",textTransform:"uppercase",letterSpacing:".05em",marginBottom:4}}>{label}</div>
      <div style={{fontSize:24,fontWeight:700,color:c,lineHeight:1,marginBottom:2}}>{value}</div>
      <div style={{fontSize:10,color:"#6b7a96"}}>{meta}</div>
      <div style={{height:3,borderRadius:2,background:"#F0F4F8",marginTop:8}}>
        <div style={{height:"100%",borderRadius:2,background:c,width:Math.min(pctBar||0,100)+"%",transition:"width .5s"}}/>
      </div>
    </div>
  );
}

function BarH({label,val,max,color}) {
  return (
    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
      <div style={{fontSize:11,width:130,flexShrink:0,color:"#6b7a96",textAlign:"right",
        overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={label}>{label}</div>
      <div style={{flex:1,height:13,background:"#F0F4F8",borderRadius:6,overflow:"hidden"}}>
        <div style={{height:"100%",borderRadius:6,background:color||COLORS.teal,
          width:max?Math.min(val/max*100,100)+"%":"0%",transition:"width .5s"}}/>
      </div>
      <div style={{fontSize:11,fontWeight:600,minWidth:34,color:"#1a2332"}}>{val}</div>
    </div>
  );
}

function AlertItem({tipo,icon,titulo,detalle}) {
  const styles = {
    critica:  {bg:"#fff0f0",border:"#AE2012",color:"#AE2012"},
    advertencia:{bg:"#fffbea",border:"#EE9B00",color:"#8a6000"},
    informativa:{bg:"#e8f4fd",border:"#0077B6",color:"#0077B6"},
    ok:       {bg:"#EAF3DE",border:"#287B4E",color:"#287B4E"},
  };
  const s = styles[tipo]||styles.informativa;
  return (
    <div style={{display:"flex",alignItems:"flex-start",gap:10,padding:"8px 10px",
      borderRadius:6,marginBottom:6,fontSize:12,background:s.bg,
      borderLeft:`3px solid ${s.border}`,color:s.color}}>
      <span style={{fontSize:16,marginTop:1}}>{icon}</span>
      <div>
        <div style={{fontWeight:600}}>{titulo}</div>
        <div style={{color:"#6b7a96",fontSize:11}}>{detalle}</div>
      </div>
    </div>
  );
}

// ── Gráfica SVG inline ───────────────────────────────────────────────────────
function Donut({data, colors, size=160}) {
  const total = data.reduce((s,d)=>s+d.val,0)||1;
  let angle = -Math.PI/2;
  const r = size/2-16, cx = size/2, cy = size/2;
  const slices = data.map(d => {
    const a = (d.val/total)*Math.PI*2;
    const x1 = cx + r*Math.cos(angle), y1 = cy + r*Math.sin(angle);
    angle += a;
    const x2 = cx + r*Math.cos(angle), y2 = cy + r*Math.sin(angle);
    const large = a > Math.PI ? 1 : 0;
    return {path:`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`,
      color:d.color, label:d.label, val:d.val};
  });
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center"}}>
      <svg width={size} height={size}>
        {slices.map((s,i) => <path key={i} d={s.path} fill={s.color} opacity={.9}/>)}
        <circle cx={cx} cy={cy} r={r*.55} fill="#fff"/>
        <text x={cx} y={cy+5} textAnchor="middle" fontSize={13} fontWeight={700} fill="#1a2332">{total}</text>
      </svg>
      <div style={{display:"flex",flexWrap:"wrap",gap:"4px 12px",justifyContent:"center",marginTop:4}}>
        {slices.map((s,i) => (
          <div key={i} style={{display:"flex",alignItems:"center",gap:4,fontSize:10,color:"#6b7a96"}}>
            <div style={{width:8,height:8,borderRadius:2,background:s.color,flexShrink:0}}/>
            {s.label} ({s.val})
          </div>
        ))}
      </div>
    </div>
  );
}

function LineChart({data, labels, color="#005F73", height=140}) {
  if (!data.length) return null;
  const max = Math.max(...data)||1;
  const w = 300, h = height, pad = {t:10,b:24,l:28,r:8};
  const iw = w-pad.l-pad.r, ih = h-pad.t-pad.b;
  const pts = data.map((v,i) => [pad.l+i/(data.length-1||1)*iw, pad.t+ih-(v/max)*ih]);
  const path = pts.map((p,i)=>(i===0?"M":"L")+p[0]+","+p[1]).join(" ");
  const fill = path + ` L${pts[pts.length-1][0]},${pad.t+ih} L${pts[0][0]},${pad.t+ih} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height}}>
      <path d={fill} fill={color} opacity={.12}/>
      <path d={path} fill="none" stroke={color} strokeWidth={2}/>
      {pts.map((p,i)=>(
        <circle key={i} cx={p[0]} cy={p[1]} r={3} fill={color}/>
      ))}
      {labels.map((l,i)=>(
        <text key={i} x={pts[i]?.[0]||0} y={h-6} textAnchor="middle" fontSize={9} fill="#6b7a96">{l}</text>
      ))}
      {[0,max/2,max].map((v,i)=>(
        <text key={i} x={pad.l-4} y={pad.t+ih-(v/max)*ih+4} textAnchor="end" fontSize={8} fill="#6b7a96">{Math.round(v)}</text>
      ))}
    </svg>
  );
}

function BarChart({data, labels, colors, horizontal=false, height=140}) {
  const max = Math.max(...data)||1;
  const w = 300, h = height, pad = {t:8,b:horizontal?8:28,l:horizontal?110:28,r:8};
  const iw = w-pad.l-pad.r, ih = h-pad.t-pad.b;
  const n = data.length||1;
  if (horizontal) {
    const bh = Math.max(4, ih/n - 4);
    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height}}>
        {data.map((v,i)=>{
          const bw = (v/max)*iw;
          const y = pad.t + i*(ih/n) + (ih/n - bh)/2;
          return <g key={i}>
            <rect x={pad.l} y={y} width={bw} height={bh} fill={colors[i%colors.length]} rx={2}/>
            <text x={pad.l-4} y={y+bh/2+4} textAnchor="end" fontSize={9} fill="#6b7a96"
              style={{overflow:"hidden"}}>{(labels[i]||"").slice(0,14)}</text>
            <text x={pad.l+bw+3} y={y+bh/2+4} fontSize={9} fill="#1a2332">{v}</text>
          </g>;
        })}
      </svg>
    );
  }
  const bw = Math.max(2, iw/n - 4);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{width:"100%",height}}>
      {data.map((v,i)=>{
        const bh = (v/max)*ih;
        const x = pad.l + i*(iw/n) + (iw/n - bw)/2;
        return <g key={i}>
          <rect x={x} y={pad.t+ih-bh} width={bw} height={bh} fill={colors[i%colors.length]} rx={2}/>
          <text x={x+bw/2} y={h-6} textAnchor="middle" fontSize={9} fill="#6b7a96">{labels[i]}</text>
        </g>;
      })}
    </svg>
  );
}

// ── Componente principal ─────────────────────────────────────────────────────
export default function App() {
  const [raw, setRaw]         = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [status, setStatus]   = useState("idle"); // idle|loading|ok|error
  const [errMsg, setErrMsg]   = useState("");
  const [lastUpdate, setLastUpdate] = useState("");
  const [showModal, setShowModal]   = useState(false);
  const [sheetUrl, setSheetUrl]     = useState(() => {
    try { return localStorage.getItem("sheetUrl2") || DEFAULT_URL; } catch { return DEFAULT_URL; }
  });
  const [entidad, setEntidad]   = useState(() => {
    try { return localStorage.getItem("entidad2") || "Secretaría de Salud – Nariño"; } catch { return "Secretaría de Salud – Nariño"; }
  });
  const [modalUrl, setModalUrl]     = useState("");
  const [modalEnt, setModalEnt]     = useState("");
  const [filters, setFilters]       = useState({ips:"",reg:"",area:"",risk:"",etnia:"",etario:""});

  // opciones para selects
  const opts = (col, extraFilter) => {
    const vals = [...new Set(raw.map(r => gc(r,col)).filter(extraFilter||Boolean))].sort();
    return vals;
  };

  // ── CARGAR DATOS DIRECTAMENTE (Corregido sin llamadas API externas rotas) ──
  const cargarDatos = useCallback(async (url) => {
    setStatus("loading");
    setErrMsg("");
    const csvUrl = toCSVUrl(url);

    try {
      // Hacemos el fetch directo al CSV publicado de Google con bypass de caché para evitar el 429
      const res = await fetch(csvUrl, { method: "GET", mode: "cors" });
      
      if (!res.ok) throw new Error(`HTTP Error ${res.status}: Demasiadas solicitudes o enlace caído.`);
      
      const csvText = await res.text();
      
      if (csvText.startsWith("<!") || csvText.includes("<html")) {
        throw new Error("Respuesta HTML recibida — Verifica que el Sheet esté correctamente 'Publicado en la Web' como CSV.");
      }
      
      const rows = parseCSV(csvText);
      if (rows.length === 0) throw new Error("El CSV no contiene filas de datos válidas.");
      
      return rows;
    } catch(e) {
      throw new Error(e.message || String(e));
    }
  }, []);

  const recargar = useCallback(async (url) => {
    const u = url || sheetUrl;
    try {
      const data = await cargarDatos(u);
      setRaw(data);
      setStatus("ok");
      setLastUpdate(new Date().toLocaleString("es-CO"));
    } catch(e) {
      setStatus("error");
      setErrMsg(e.message);
    }
  }, [sheetUrl, cargarDatos]);

  // cargar al inicio
  useEffect(() => { recargar(); }, []);

  // aplicar filtros
  useEffect(() => {
    let f = raw;
    if (filters.ips)    f = f.filter(r => gc(r,COL.ips) === filters.ips);
    if (filters.reg)    f = f.filter(r => gc(r,COL.regimen) === filters.reg);
    if (filters.area)   f = f.filter(r => gc(r,COL.zona) === filters.area);
    if (filters.risk)   f = f.filter(r => clasificarRiesgo(r) === filters.risk);
    if (filters.etnia)  f = f.filter(r => gc(r,COL.etnia) === filters.etnia);
    if (filters.etario) f = f.filter(r => grupoEtario(gc(r,COL.edad)) === filters.etario);
    setFiltered(f);
  }, [raw, filters]);

  const setF = (k,v) => setFilters(prev => ({...prev,[k]:v}));
  const limpiar = () => setFilters({ips:"",reg:"",area:"",risk:"",etnia:"",etario:""});

  // ── KPIs ────────────────────────────────────────────────────────────────
  const N     = filtered.length;
  const arN   = filtered.filter(r => clasificarRiesgo(r) === "Alto riesgo").length;
  const adolN = filtered.filter(r => grupoEtario(gc(r,COL.edad)) === "Adolescente (10-17)").length;
  const ctrlN = filtered.filter(tieneControl).length;
  const vicN  = filtered.filter(r => { const v=norm(gc(r,COL.poblacionVictima)); return v==="sí"||v==="si"; }).length;
  const microN= filtered.filter(r => { const v=norm(gc(r,COL.micronutrientes)); return v.includes("si")||v==="sí"; }).length;
  const discN = filtered.filter(r => { const v=norm(gc(r,COL.discapacidad)); return v==="sí"||v==="si"; }).length;

  // ── Datos para gráficas ──────────────────────────────────────────────────
  const riesgoCounts = countBy(filtered, clasificarRiesgo);
  const regCounts = countBy(filtered, r=>gc(r,COL.regimen)||"Sin dato");
  const regKeys = Object.keys(regCounts).sort((a,b)=>regCounts[b]-regCounts[a]).slice(0,5);
  const areaCounts = countBy(filtered, r=>gc(r,COL.zona)||"Sin dato");
  const areaKeys = Object.keys(areaCounts);
  const etarCounts = countBy(filtered, r=>grupoEtario(gc(r,COL.edad)));
  const meses = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
  const mData = Array(12).fill(0);
  filtered.forEach(r => { const m=mesDesde(r); if(m!==null) mData[m]++; });
  const ipsCounts = countBy(filtered, r=>gc(r,COL.ips)||"Sin dato");
  const ipsKeys = Object.keys(ipsCounts).sort((a,b)=>ipsCounts[b]-ipsCounts[a]).slice(0,7);
  const etniaCounts = countBy(filtered, r=>gc(r,COL.etnia)||"Sin dato");
  const etniaKeys = Object.keys(etniaCounts).filter(k=>k&&norm(k)!=="nan").sort((a,b)=>etniaCounts[b]-etniaCounts[a]).slice(0,6);

  // ── Indicadores ─────────────────────────────────────────────────────────
  const inds = [
    {n:"Con al menos 1 control prenatal", r:pct(ctrlN,N), m:80, op:"gte", c:"Acceso", cnt:ctrlN},
    {n:"Alto riesgo obstétrico",          r:pct(arN,N),   m:30, op:"lte", c:"Riesgo", cnt:arN},
    {n:"Embarazo en adolescentes",        r:pct(adolN,N), m:10, op:"lte", c:"Determinantes", cnt:adolN},
    {n:"Suplementación micronutrientes",  r:pct(microN,N),m:90, op:"gte", c:"Intervención",  cnt:microN},
    {n:"Población víctima del conflicto", r:pct(vicN,N),  m:null,op:"inf",c:"Vulnerabilidad",cnt:vicN},
    {n:"Con discapacidad reportada",      r:pct(discN,N), m:null,op:"inf",c:"Vulnerabilidad",cnt:discN},
  ].map(i => ({
    ...i,
    est: i.op==="gte"?(i.r>=i.m?"cumple":i.r>=i.m*.85?"vigilar":"alerta")
       : i.op==="lte"?(i.r<=i.m?"cumple":i.r<=i.m*1.3?"vigilar":"alerta")
       : "informativo",
    brecha: i.op==="gte"?r1(i.r-i.m):i.op==="lte"?r1(i.m-i.r):null
  }));

  // ── Alertas ──────────────────────────────────────────────────────────────
  const alertas = [];
  if (arN>0) alertas.push({tipo:"critica",icon:"⚠️",titulo:`Alto riesgo: ${arN} gestante(s)`,detalle:"Requieren seguimiento prioritario diferenciado"});
  const adolAr = filtered.filter(r=>grupoEtario(gc(r,COL.edad))==="Adolescente (10-17)"&&clasificarRiesgo(r)==="Alto riesgo").length;
  if (adolAr>0) alertas.push({tipo:"critica",icon:"👤",titulo:`Adolescentes en alto riesgo: ${adolAr}`,detalle:"Activar ruta diferencial para embarazo adolescente"});
  const sinCtrl = filtered.filter(r=>!tieneControl(r)).length;
  if (sinCtrl>0) alertas.push({tipo:"advertencia",icon:"📅",titulo:`Sin control prenatal: ${sinCtrl}`,detalle:"Requiere búsqueda activa y captación urgente"});
  if (pct(adolN,N)>10) alertas.push({tipo:"advertencia",icon:"🍼",titulo:`Embarazo adolescente: ${pct(adolN,N)}% (meta ≤10%)`,detalle:"Supera umbral MinSalud"});
  if (vicN>0) alertas.push({tipo:"informativa",icon:"🤝",titulo:`Población víctima: ${vicN} gestante(s)`,detalle:"Garantizar acceso preferencial y atención psicosocial"});
  if (!alertas.length) alertas.push({tipo:"ok",icon:"✅",titulo:"Sin alertas críticas activas",detalle:"Todos los indicadores dentro del umbral esperado"});

  // ── Guardar config ───────────────────────────────────────────────────────
  const guardar = () => {
    const url = toCSVUrl(modalUrl||sheetUrl);
    const ent = modalEnt||entidad;
    setSheetUrl(url); setEntidad(ent);
    try { localStorage.setItem("sheetUrl2", url); localStorage.setItem("entidad2", ent); } catch {}
    setShowModal(false);
    recargar(url);
  };

  // ── Estilos base ─────────────────────────────────────────────────────────
  const card = {background:"#fff",border:"1px solid #dde3ec",borderRadius:10,padding:14};
  const cardTitle = {fontSize:11,fontWeight:600,color:"#6b7a96",textTransform:"uppercase",
    letterSpacing:".05em",marginBottom:10};
  const sel = {width:"100%",padding:"6px 8px",border:"1px solid #dde3ec",borderRadius:6,
    background:"#f4f7fb",fontSize:12,cursor:"pointer",marginBottom:8};

  return (
    <div style={{fontFamily:"'Segoe UI',system-ui,sans-serif",background:"#f4f7fb",
      minHeight:"100vh",fontSize:13,color:"#1a2332"}}>

      <style>{`@keyframes spin{to{transform:rotate(360deg)}} * {box-sizing:border-box;margin:0;padding:0}`}</style>

      {/* ── TOPBAR ── */}
      <div style={{background:"#005F73",color:"#fff",padding:"11px 20px",display:"flex",
        alignItems:"center",justifyContent:"space-between",position:"sticky",top:0,zIndex:100,
        boxShadow:"0 2px 8px rgba(0,0,0,.18)"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:20}}>💗</span>
          <div>
            <div style={{fontSize:15,fontWeight:600}}>Tablero Epidemiológico – Programa de Gestantes</div>
            <div style={{fontSize:11,color:"#94D2BD"}}>{entidad} · 2026</div>
          </div>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <div style={{background:"rgba(255,255,255,.15)",border:"1px solid rgba(255,255,255,.3)",
            borderRadius:20,padding:"3px 10px",fontSize:11,display:"flex",alignItems:"center",gap:6}}>
            {status==="loading" ? <><Spinner/> Cargando...</> :
             status==="error"   ? "❌ Error al cargar" :
             status==="ok"      ? `✅ ${lastUpdate}` : "—"}
          </div>
          <button onClick={()=>recargar()} style={{background:"#EE9B00",color:"#fff",border:"none",
            borderRadius:6,padding:"5px 12px",cursor:"pointer",fontSize:12}}>
            🔄 Actualizar
          </button>
          <button onClick={()=>{setModalUrl(sheetUrl);setModalEnt(entidad);setShowModal(true);}}
            style={{background:"rgba(255,255,255,.2)",color:"#fff",border:"1px solid rgba(255,255,255,.4)",
              borderRadius:6,padding:"5px 10px",cursor:"pointer",fontSize:12}}>
            ⚙️ Fuente
          </button>
        </div>
      </div>

      <div style={{display:"flex",height:"calc(100vh - 52px)"}}>

        {/* ── SIDEBAR ── */}
        <aside style={{width:210,flexShrink:0,background:"#fff",borderRight:"1px solid #dde3ec",
          padding:"14px 12px",overflowY:"auto"}}>
          <div style={{fontSize:10,fontWeight:700,color:"#6b7a96",textTransform:"uppercase",
            letterSpacing:".06em",marginBottom:8}}>🔽 Filtros</div>

          {[
            {label:"IPS Reportante", key:"ips", col:COL.ips},
            {label:"Régimen de salud", key:"reg", col:COL.regimen},
            {label:"Área de residencia", key:"area", col:COL.zona},
          ].map(({label,key,col}) => (
            <div key={key}>
              <div style={{fontSize:11,color:"#6b7a96",marginBottom:2}}>{label}</div>
              <select style={sel} value={filters[key]} onChange={e=>setF(key,e.target.value)}>
                <option value="">Todos</option>
                {opts(col).map(v=><option key={v}>{v}</option>)}
              </select>
            </div>
          ))}

          <div><div style={{fontSize:11,color:"#6b7a96",marginBottom:2}}>Riesgo obstétrico</div>
            <select style={sel} value={filters.risk} onChange={e=>setF("risk",e.target.value)}>
              <option value="">Todos</option>
              {["Alto riesgo","Riesgo medio","Bajo riesgo"].map(v=><option key={v}>{v}</option>)}
            </select></div>

          <div><div style={{fontSize:11,color:"#6b7a96",marginBottom:2}}>Etnia</div>
            <select style={sel} value={filters.etnia} onChange={e=>setF("etnia",e.target.value)}>
              <option value="">Todas</option>
              {opts(COL.etnia, v=>v&&norm(v)!=="nan"&&norm(v)!=="ninguno").map(v=><option key={v}>{v}</option>)}
            </select></div>

          <div><div style={{fontSize:11,color:"#6b7a96",marginBottom:2}}>Grupo etario</div>
            <select style={sel} value={filters.etario} onChange={e=>setF("etario",e.target.value)}>
              <option value="">Todos</option>
              {["Adolescente (10-17)","Adulta (18-35)","Añosa (>35)"].map(v=><option key={v}>{v}</option>)}
            </select></div>

          <button onClick={limpiar} style={{width:"100%",padding:7,background:"#F0F4F8",
            border:"1px solid #dde3ec",borderRadius:6,cursor:"pointer",fontSize:11,color:"#6b7a96"}}>
            ✕ Limpiar filtros
          </button>

          <div style={{fontSize:11,color:"#6b7a96",lineHeight:1.9,marginTop:14}}>
            Total: <b style={{color:"#1a2332"}}>{raw.length.toLocaleString("es-CO")}</b><br/>
            Filtrados: <b style={{color:"#1a2332"}}>{N.toLocaleString("es-CO")}</b>
          </div>
        </aside>

        {/* ── MAIN ── */}
        <main style={{flex:1,overflowY:"auto",padding:16}}>

          {status==="error" && (
            <div style={{background:"#fff0f0",border:"1px solid #f5c6c6",borderRadius:8,
              padding:16,color:"#AE2012",fontSize:12,marginBottom:14}}>
              <b style={{display:"block",marginBottom:6}}>⚠️ No se pudieron cargar los datos</b>
              <p style={{marginBottom:8}}>{errMsg}</p>
              <p><b>Asegúrate de que:</b></p>
              <ol style={{margin:"6px 0 0 18px",lineHeight:2}}>
                <li>En Google Sheets fuiste a: <b>Archivo → Compartir → Publicar en la web</b>.</li>
                <li>Seleccionaste la hoja específica y elegiste el formato <b>Valores separados por comas (.csv)</b>.</li>
              </ol>
            </div>
          )}

          {/* KPI Grid */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:10,marginBottom:14}}>
            <KPI label="Total Gestantes"    value={N?N.toLocaleString("es-CO"):"—"} meta="en seguimiento" pctBar={100} variant="info"/>
            <KPI label="Alto Riesgo"        value={N?pct(arN,N)+"%":"—"}   meta={`${arN} gestantes`} pctBar={pct(arN,N)} variant="alert"/>
            <KPI label="Embarazo Adolescente" value={N?pct(adolN,N)+"%":"—"} meta={`${adolN} casos`}  pctBar={pct(adolN,N)} variant="warn"/>
            <KPI label="Con Control Prenatal" value={N?pct(ctrlN,N)+"%":"—"} meta={`${ctrlN} registros`} pctBar={pct(ctrlN,N)} variant="ok"/>
            <KPI label="Población Víctima"  value={N?pct(vicN,N)+"%":"—"}   meta={`${vicN} registros`} pctBar={pct(vicN,N)} variant="warn"/>
          </div>

          {/* Row 1: Riesgo + Serie mensual */}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
            <div style={card}>
              <div style={cardTitle}>🍩 Distribución por Riesgo Obstétrico</div>
              <Donut data={[
                {label:"Alto riesgo",  val:riesgoCounts["Alto riesgo"]||0,  color:COLORS.red},
                {label:"Riesgo medio", val:riesgoCounts["Riesgo medio"]||0, color:COLORS.amber},
                {label:"Bajo riesgo",  val:riesgoCounts["Bajo riesgo"]||0,  color:COLORS.green},
              ]} size={170}/>
            </div>
            <div style={card}>
              <div style={cardTitle}>📈 Captaciones por Mes</div>
              <LineChart data={mData} labels={meses} color={COLORS.teal} height={160}/>
            </div>
          </div>

          {/* Row 2: Régimen + Área + Etario */}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12,marginBottom:12}}>
            <div style={card}>
              <div style={cardTitle}>🏥 Por Régimen de Salud</div>
              <BarChart data={regKeys.map(k=>regCounts[k])} labels={regKeys}
                colors={[COLORS.teal,COLORS.mid,COLORS.lite,COLORS.blue,COLORS.orange]} horizontal height={140}/>
            </div>
            <div style={card}>
              <div style={cardTitle}>📍 Área de Residencia</div>
              <Donut data={areaKeys.map((k,i)=>({label:k,val:areaCounts[k],
                color:[COLORS.teal,COLORS.orange,COLORS.blue,COLORS.amber][i%4]}))} size={150}/>
            </div>
            <div style={card}>
              <div style={cardTitle}>👥 Grupo Etario</div>
              <BarChart data={["Adolescente (10-17)","Adulta (18-35)","Añosa (>35)"].map(l=>etarCounts[l]||0)}
                labels={["10-17","18-35",">35"]} colors={[COLORS.red,COLORS.teal,COLORS.amber]} height={140}/>
            </div>
          </div>

          {/* Row 3: IPS + Etnia */}
          <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:12,marginBottom:12}}>
            <div style={card}>
              <div style={cardTitle}>🏢 Top IPS Reportantes</div>
              {ipsKeys.map(k=><BarH key={k} label={k} val={ipsCounts[k]} max={ipsCounts[ipsKeys[0]]} color={COLORS.teal}/>)}
            </div>
            <div style={card}>
              <div style={cardTitle}>🌍 Por Etnia</div>
              {etniaKeys.map(k=><BarH key={k} label={k} val={etniaCounts[k]} max={etniaCounts[etniaKeys[0]]} color={COLORS.blue}/>)}
            </div>
          </div>

          {/* Row 4: Indicadores + Alertas */}
          <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:12,marginBottom:12}}>
            <div style={card}>
              <div style={cardTitle}>📊 Indicadores de Seguimiento</div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:11}}>
                <thead>
                  <tr>{["Indicador","Resultado","Meta","Brecha","Estado"].map(h=>(
                    <th key={h} style={{background:"#F0F4F8",padding:"6px 8px",textAlign:"left",
                      fontWeight:600,color:"#6b7a96",borderBottom:"1px solid #dde3ec"}}>{h}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {inds.map((i,idx) => {
                    const ec = i.est==="cumple"?"#287B4E":i.est==="vigilar"?"#EE9B00":"#AE2012";
                    const bg = i.est==="cumple"?"#EAF3DE":i.est==="vigilar"?"#FAEEDA":i.est==="alerta"?"#FCEBEB":"#e8f4fd";
                    const br = i.brecha!==null ? (i.brecha>=0?`+${i.brecha}`:i.brecha)+" pp" : "—";
                    const brc = i.brecha!==null&&i.brecha<0?COLORS.red:COLORS.green;
                    return <tr key={idx} style={{borderBottom:"1px solid #dde3ec"}}>
                      <td style={{padding:"5px 8px"}}>
                        <span style={{display:"inline-block",width:8,height:8,borderRadius:"50%",
                          background:ec,marginRight:5}}/>
                        {i.n} <span style={{color:"#6b7a96",fontSize:10}}>({i.c})</span>
                      </td>
                      <td style={{padding:"5px 8px"}}><b>{i.r}%</b> <span style={{color:"#6b7a96"}}>({i.cnt})</span></td>
                      <td style={{padding:"5px 8px"}}>{i.m!==null?i.m+"%":"—"}</td>
                      <td style={{padding:"5px 8px",color:brc}}>{br}</td>
                      <td style={{padding:"5px 8px"}}>
                        <span style={{display:"inline-block",padding:"2px 8px",borderRadius:12,
                          fontSize:10,fontWeight:600,background:bg,color:ec}}>
                          {i.est==="cumple"?"Cumple":i.est==="vigilar"?"Vigilar":i.est==="alerta"?"Alerta":"Info"}
                        </span>
                      </td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div style={card}>
              <div style={cardTitle}>🔔 Alertas</div>
              {alertas.map((a,i)=><AlertItem key={i} {...a}/>)}
            </div>
          </div>

        </main>
      </div>

      {/* ── MODAL CONFIG ── */}
      {showModal && (
        <div onClick={e=>{if(e.target===e.currentTarget)setShowModal(false)}}
          style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:500,
            display:"flex",alignItems:"center",justifyContent:"center"}}>
          <div style={{background:"#fff",borderRadius:12,padding:24,width:540,maxWidth:"95vw",
            boxShadow:"0 20px 60px rgba(0,0,0,.25)"}}>
            <h2 style={{fontSize:16,marginBottom:6,color:"#1D3557"}}>⚙️ Configurar fuente de datos</h2>
            <p style={{fontSize:12,color:"#6b7a96",marginBottom:14}}>Pega la URL de tu Google Sheet — se limpia y consume de manera nativa.</p>
            <div style={{fontSize:12,fontWeight:600,marginBottom:4}}>URL del Google Sheet</div>
            <input value={modalUrl} onChange={e=>setModalUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              style={{width:"100%",padding:"8px 12px",border:"1px solid #dde3ec",borderRadius:6,
                fontSize:12,marginBottom:14,outline:"none"}}/>
            <div style={{fontSize:12,fontWeight:600,marginBottom:4}}>Nombre de la entidad</div>
            <input value={modalEnt} onChange={e=>setModalEnt(e.target.value)}
              placeholder="Secretaría de Salud Departamental – Nariño"
              style={{width:"100%",padding:"8px 12px",border:"1px solid #dde3ec",borderRadius:6,
                fontSize:12,marginBottom:14,outline:"none"}}/>
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
              <button onClick={()=>setShowModal(false)}
                style={{background:"#F0F4F8",color:"#1a2332",border:"1px solid #dde3ec",
                  borderRadius:6,padding:"8px 18px",cursor:"pointer",fontSize:13}}>Cancelar</button>
              <button onClick={guardar}
                style={{background:COLORS.teal,color:"#fff",border:"none",borderRadius:6,
                  padding:"8px 18px",cursor:"pointer",fontSize:13}}>✓ Guardar y cargar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}