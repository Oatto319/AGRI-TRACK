"use client";
import { startTransition, useEffect, useState, type ClipboardEvent } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { DEFAULT_PER_TAMBON, DISTRICTS, MAX_AMOUNT, MAX_ROUNDS, cfgOf, currentMonth, fiscalRange, fiscalYearOf, fiscalYearOptions, thaiMonth, topicLabelOf, type AreaSet, type Schedule, type Settings, type TambonSet } from "@/lib/data";
import { useProvince } from "@/components/Province";
import { I, Step } from "@/components/Entry";
import ImportButton, { type ImportResult } from "@/components/ImportButton";
import { describeDistrictImport, matchDistricts, type Rows } from "@/lib/import";

// ตั้งค่าประจำปี: เลือกปีงบประมาณครั้งเดียว แล้วตั้งค่าทุกอย่างของปีนั้นในหน้าเดียว กดบันทึกครั้งเดียว
// - ค่าของปีก่อนถูกคัดลอกมาใส่ให้อัตโนมัติ (ตรวจแล้วกดบันทึกได้เลย) · ไม่มีรายการ/ปุ่มแก้ไข/ลบให้ต้องสลับไปมา
// - วางตัวเลขทั้งคอลัมน์จาก Excel ได้ในช่องใดก็ได้ ระบบกระจายลงอำเภอถัดไปให้เอง
type RT = "fert" | "area";
const ROUND_TOPICS: RT[] = ["fert", "area"];
type Src = "saved" | "copied" | "none";
type Sec = "sched" | "area" | "tambon";
interface Form {
  rounds: Record<RT, string[]>; areas: Record<string, string>; tambons: Record<string, string>; per: string;
  src: Record<Sec, Src>; from: Partial<Record<Sec, number>>; dirty: Record<Sec, boolean>;
}
type Msg = { t: string; bad?: boolean } | null;

const f2 = (v: number) => v.toLocaleString("th-TH", { maximumFractionDigits: 2 });
const even = (k: number) => Array.from({ length: k }, (_, i) => String(Math.round((31 / k) * (i + 1))));
const latestBefore = <T extends { fy: number }>(xs: T[], fy: number) => xs.filter(x => x.fy < fy).sort((a, b) => b.fy - a.fy)[0];
const daysOk = (d: string[]) => d.every(x => x !== "" && Number.isInteger(Number(x)) && Number(x) >= 1 && Number(x) <= 31) && d.every((x, i) => i === 0 || Number(x) > Number(d[i - 1]));

// สร้างค่าในฟอร์มของปีงบประมาณที่เลือก: ใช้ค่าที่บันทึกไว้ → ไม่มีก็คัดลอกจากปีก่อนหน้า → ไม่มีอีกก็ใช้ค่าเริ่มต้น
function build(fy: number, s: Settings): Form {
  const schedules = s.schedules ?? [], areaSets = s.areaSets ?? [], tambonSets = s.tambonSets ?? [];
  const rounds = {} as Record<RT, string[]>;
  let ownN = 0, prevFy = 0;
  for (const t of ROUND_TOPICS) {
    const own = schedules.find(x => x.topic === t && x.fy === fy);
    const prev = own ? undefined : latestBefore(schedules.filter(x => x.topic === t), fy);
    if (own) ownN++; if (prev) prevFy = Math.max(prevFy, prev.fy);
    rounds[t] = (own ?? prev)?.dueDays.map(String) ?? s.dueDays.map(String);
  }
  const schedSrc: Src = ownN === ROUND_TOPICS.length ? "saved" : prevFy ? "copied" : ownN ? "saved" : "none";

  const ownA = areaSets.find(x => x.fy === fy), prevA = ownA ? undefined : latestBefore(areaSets, fy);
  const legacy = Object.values(s.areaTotals ?? {}).some(v => v > 0) ? s.areaTotals : undefined;
  const aTot = ownA?.totals ?? prevA?.totals ?? (ownA || prevA ? undefined : legacy) ?? {};
  const areas = Object.fromEntries(DISTRICTS.map(d => [d.name, aTot[d.name] > 0 ? String(aTot[d.name]) : ""]));
  const areaSrc: Src = ownA ? "saved" : prevA || legacy ? "copied" : "none";

  const ownT = tambonSets.find(x => x.fy === fy), prevT = ownT ? undefined : latestBefore(tambonSets, fy);
  const src = ownT ?? prevT;
  const tambons = Object.fromEntries(DISTRICTS.map(d => [d.name, String(src?.tambon[d.name] ?? d.tambon)]));
  const per = String(src?.perTambon ?? cfgOf(s, fy).targetPerTambon ?? DEFAULT_PER_TAMBON);
  const tambonSrc: Src = ownT ? "saved" : prevT ? "copied" : "none";

  return {
    rounds, areas, tambons, per,
    src: { sched: schedSrc, area: areaSrc, tambon: tambonSrc },
    from: { sched: schedSrc === "copied" ? prevFy : undefined, area: prevA?.fy, tambon: prevT?.fy },
    dirty: { sched: schedSrc === "copied", area: areaSrc === "copied", tambon: tambonSrc === "copied" },
  };
}

function Badge({ src, from }: { src: Src; from?: number }) {
  if (src === "saved") return <span className="ys-badge ok">✓ บันทึกแล้ว</span>;
  if (src === "copied") return <span className="ys-badge warn">คัดลอกมาจากปี {from ?? "ก่อนหน้า"} · ตรวจแล้วกดบันทึก</span>;
  return <span className="ys-badge">ยังไม่ได้ตั้ง · ใช้ค่าเริ่มต้น</span>;
}

export default function YearSettings() {
  const confirm = useConfirm();
  const { settings, setSettings } = useProvince();
  const cfg = cfgOf(settings);
  const [cur, setCur] = useState(""); // อ่านเดือนปัจจุบันหลัง mount เท่านั้น (ห้ามเรียก new Date() ตอน render)
  useEffect(() => { startTransition(() => setCur(currentMonth())); }, []);
  const curFy = cur ? fiscalYearOf(cur) : 0;
  const [fyIn, setFyIn] = useState<number | null>(null);
  const fy = fyIn ?? curFy;

  const [form, setForm] = useState<Form | null>(null);
  const [formFy, setFormFy] = useState(0);
  const [loadedFrom, setLoadedFrom] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const anyDirty = !!form && (form.dirty.sched || form.dirty.area || form.dirty.tambon);
  // ซิงก์ฟอร์มกับค่าที่บันทึกไว้เมื่อเปลี่ยนปี หรือเมื่อโหลดข้อมูลเสร็จ (เฉพาะตอนที่ยังไม่ได้แก้อะไร)
  if (fy && (!form || formFy !== fy || (settings !== loadedFrom && !anyDirty))) { setForm(build(fy, settings)); setFormFy(fy); setLoadedFrom(settings); }
  useEffect(() => { // กันปิดหน้าโดยลืมบันทึก
    if (!anyDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [anyDirty]);

  const fyOptions = fiscalYearOptions(cfg, [...(curFy ? [curFy - 1, curFy, curFy + 1, curFy + 2] : []), ...(settings.schedules ?? []).map(x => x.fy), ...(settings.areaSets ?? []).map(x => x.fy), ...(settings.tambonSets ?? []).map(x => x.fy), ...(fy ? [fy] : [])]);

  async function changeFy(y: number) {
    if (anyDirty && !(await confirm({ title: "เปลี่ยนปีงบประมาณ", message: "มีการแก้ไขที่ยังไม่บันทึก ถ้าเปลี่ยนปี ค่าที่แก้ไว้จะหายไป\nต้องการเปลี่ยนปีใช่หรือไม่?", confirmLabel: "เปลี่ยนปี" }))) return;
    setMsg(null); setFyIn(y); setForm(null);
  }

  if (!fy || !form) return <p className="ux-empty">กำลังโหลด...</p>;
  const upd = (f: (x: Form) => void) => { const n: Form = JSON.parse(JSON.stringify(form)); f(n); setForm(n); setMsg(null); };

  const setRounds = (t: RT, k: number) => upd(x => { x.rounds[t] = even(k); x.dirty.sched = true; });
  const setDay = (t: RT, i: number, v: string) => upd(x => { x.rounds[t][i] = v; x.dirty.sched = true; });
  const setVal = (col: "areas" | "tambons", name: string, v: string) => upd(x => { x[col][name] = v; x.dirty[col === "areas" ? "area" : "tambon"] = true; });
  // วางจาก Excel: ข้อมูลหลายบรรทัด → กระจายลงอำเภอถัดจากช่องที่วาง (ตัดเครื่องหมายจุลภาคให้)
  const paste = (col: "areas" | "tambons", start: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    const raw = e.clipboardData.getData("text");
    if (!/[\r\n\t]/.test(raw.trim())) return; // ค่าเดียว ให้วางตามปกติ
    e.preventDefault();
    const cells = raw.replace(/\r/g, "").split("\n").map(l => l.split("\t")[0].replace(/[,\s]/g, "")).filter((c, i, a) => c !== "" || i < a.length - 1);
    upd(x => { cells.forEach((c, i) => { const d = DISTRICTS[start + i]; if (d && c !== "" && Number.isFinite(Number(c))) x[col][d.name] = col === "tambons" ? String(Math.round(Number(c))) : c; }); x.dirty[col === "areas" ? "area" : "tambon"] = true; });
  };

  // นำเข้าจากไฟล์: เติมพื้นที่ปลูกพืช/จำนวนเกษตรตำบลรายอำเภอลงตาราง (ยังไม่บันทึก · กด "ยกเลิกการแก้ไข" เพื่อย้อนกลับได้)
  function importRows(rows: Rows): ImportResult {
    const m = matchDistricts(rows, DISTRICTS.map(d => d.name), [
      { id: "areas", label: "พื้นที่ปลูกพืช", test: h => h.includes("พื้นที่") },
      { id: "tambons", label: "เกษตรตำบล", test: h => h.includes("ตำบล") },
    ]);
    const nA = Object.keys(m.data.areas).length, nT = Object.keys(m.data.tambons).length;
    if (!m.districts || nA + nT === 0) return { ok: false, text: "ไม่พบข้อมูลรายอำเภอในไฟล์ · คอลัมน์แรกต้องเป็นชื่ออำเภอ และมีหัวคอลัมน์ “พื้นที่ปลูกพืชทั้งหมด” หรือ “เกษตรตำบล” ลองดาวน์โหลดไฟล์ตัวอย่างไปกรอกต่อ" };
    upd(x => {
      for (const [n, v] of Object.entries(m.data.areas)) x.areas[n] = v;
      for (const [n, v] of Object.entries(m.data.tambons)) x.tambons[n] = String(Math.round(Number(v)));
      if (nA) x.dirty.area = true;
      if (nT) x.dirty.tambon = true;
    });
    return { ok: true, text: describeDistrictImport(m, DISTRICTS.length, nA + nT) };
  }

  const aSum = DISTRICTS.reduce((a, d) => a + (Number(form.areas[d.name]) || 0), 0);
  const tSum = DISTRICTS.reduce((a, d) => a + (Number(form.tambons[d.name]) || 0), 0);
  const pct = cfgOf(settings, fy).area.targetPct;
  const perN = Number(form.per), perOk = form.per !== "" && Number.isFinite(perN) && perN >= 0;
  const aCount = DISTRICTS.filter(d => Number(form.areas[d.name]) > 0).length;
  const range = (t: RT) => `${thaiMonth(fiscalRange(fy, t).from)} – ${thaiMonth(fiscalRange(fy, t).to)}`;

  async function put(body: Record<string, unknown>, okMsg: string) {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data: unknown = await res.json();
      if (!res.ok) { setMsg({ t: typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "บันทึกไม่สำเร็จ", bad: true }); return; }
      setSettings(data as Settings); setLoadedFrom(data as Settings); setForm(build(fy, data as Settings)); setMsg({ t: okMsg });
    } catch { setMsg({ t: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่อีกครั้ง", bad: true }); }
    finally { setBusy(false); }
  }

  async function save() {
    const body: Record<string, unknown> = {};
    if (form!.dirty.sched) {
      for (const t of ROUND_TOPICS) if (!daysOk(form!.rounds[t])) { setMsg({ t: `“${topicLabelOf(cfg, t)}”: วันที่ส่งต้องเป็นเลข 1–31 และเรียงจากน้อยไปมาก`, bad: true }); return; }
      const keep: Schedule[] = (settings.schedules ?? []).filter(x => !(x.fy === fy && ROUND_TOPICS.includes(x.topic as RT)));
      body.schedules = [...keep, ...ROUND_TOPICS.map((t): Schedule => ({ id: `${t}-${fy}`, topic: t, fy, dueDays: form!.rounds[t].map(Number) }))];
    }
    if (form!.dirty.area) {
      const totals: Record<string, number> = {};
      for (const d of DISTRICTS) {
        const t = form!.areas[d.name]; if (t === "") continue;
        const v = Number(t); if (!Number.isFinite(v) || v < 0) { setMsg({ t: `พื้นที่ของอำเภอ${d.name}ต้องเป็นตัวเลขที่ไม่ติดลบ`, bad: true }); return; }
        totals[d.name] = v;
      }
      if (!Object.keys(totals).length) { setMsg({ t: "กรอกพื้นที่ปลูกพืชอย่างน้อย 1 อำเภอก่อนบันทึก", bad: true }); return; }
      body.areaSets = [...(settings.areaSets ?? []).filter(x => x.fy !== fy), { id: `area-${fy}`, fy, totals } satisfies AreaSet];
    }
    if (form!.dirty.tambon) {
      if (!perOk) { setMsg({ t: "เป้าหมายต่อเกษตรตำบล 1 ราย ต้องเป็นตัวเลขที่ไม่ติดลบ", bad: true }); return; }
      const tambon: Record<string, number> = {};
      for (const d of DISTRICTS) {
        const t = form!.tambons[d.name]; if (t === "") continue;
        const v = Number(t); if (!Number.isInteger(v) || v < 0) { setMsg({ t: `จำนวนเกษตรตำบลของอำเภอ${d.name}ต้องเป็นจำนวนเต็มที่ไม่ติดลบ`, bad: true }); return; }
        tambon[d.name] = v;
      }
      body.tambonSets = [...(settings.tambonSets ?? []).filter(x => x.fy !== fy), { id: `tambon-${fy}`, fy, perTambon: perN, tambon } satisfies TambonSet];
    }
    await put(body, `บันทึกการตั้งค่าปีงบประมาณ ${fy} แล้ว · แบบฟอร์มอำเภอ Dashboard และ Excel ใช้ค่าใหม่ทันที (รายงานที่ส่งไปแล้วคงสถานะเดิม)`);
  }

  async function clearSec(sec: Sec) {
    const name = sec === "sched" ? "รอบและกำหนดส่ง" : sec === "area" ? "พื้นที่ปลูกพืช" : "เกษตรตำบล";
    if (!(await confirm({ title: "ล้างค่าของปีนี้", message: `ล้างค่า${name} ปีงบประมาณ ${fy} ?\nปีนี้จะกลับไปใช้ค่าเริ่มต้น · รายงานที่ส่งแล้วไม่ถูกลบ`, danger: true, confirmLabel: "ล้างค่า" }))) return;
    if (sec === "sched") await put({ schedules: (settings.schedules ?? []).filter(x => !(x.fy === fy && ROUND_TOPICS.includes(x.topic as RT))) }, "ล้างค่าแล้ว");
    else if (sec === "area") await put({ areaSets: (settings.areaSets ?? []).filter(x => x.fy !== fy) }, "ล้างค่าแล้ว");
    else await put({ tambonSets: (settings.tambonSets ?? []).filter(x => x.fy !== fy) }, "ล้างค่าแล้ว");
  }
  const clearBtn = (sec: Sec, label = "ล้างค่าของปีนี้") => form.src[sec] === "saved" ? <button type="button" className="ux-btn line sm danger" disabled={busy} onClick={() => clearSec(sec)}>{label}</button> : null;

  return (
    <div style={{ maxWidth: 980 }} className="ux-stack">
      <div className="ys-top">
        <div>
          <label className="ux-lbl" htmlFor="ys-fy">ปีงบประมาณที่ต้องการตั้งค่า</label>
          <select id="ys-fy" className="ux-select" value={fy} onChange={e => changeFy(Number(e.target.value))}>
            {fyOptions.map(y => <option key={y} value={y}>ปีงบประมาณ {y}{y === curFy ? " (ปัจจุบัน)" : ""}</option>)}
          </select>
        </div>
        <p className="ux-hint" style={{ margin: 0, flex: "1 1 260px" }}>เลือกปีครั้งเดียว ค่าของปีก่อนถูกใส่ให้แล้ว · แก้เฉพาะช่องที่เปลี่ยน แล้วกดบันทึกด้านล่างครั้งเดียว</p>
      </div>

      <Step n={1} title="รอบและวันกำหนดส่ง" hint={`ปุ๋ยอินทรีย์ ${range("fert")} · ไถกลบฟางข้าว ${range("area")} · วันที่ 31 = สิ้นเดือน`} done={form.src.sched === "saved"}>
        <div className="ys-head"><Badge src={form.src.sched} from={form.from.sched} />{clearBtn("sched")}</div>
        <div className="ys-sched">
          {ROUND_TOPICS.map(t => {
            const days = form.rounds[t], ok = daysOk(days);
            return (
              <div className="ys-row" key={t}>
                <b>{topicLabelOf(cfg, t)}</b>
                <div className="ys-chips" role="group" aria-label={`จำนวนครั้งต่อเดือน ${topicLabelOf(cfg, t)}`}>
                  {Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1).map(k => (
                    <button key={k} type="button" aria-pressed={days.length === k} onClick={() => setRounds(t, k)}>{k}</button>))}
                  <span>ครั้ง/เดือน</span>
                </div>
                <div className="ys-days">
                  {days.map((d, i) => (
                    <label key={i}>{days.length > 1 ? `รอบ ${i + 1} ภายในวันที่` : "ส่งภายในวันที่"}
                      <input type="number" inputMode="numeric" min={1} max={31} aria-label={`${topicLabelOf(cfg, t)} รอบ ${i + 1} วันที่`} value={d} onChange={e => setDay(t, i, e.target.value)} /></label>))}
                </div>
                {!ok && <small className="ys-err">วันที่ต้องเป็น 1–31 และเรียงจากน้อยไปมาก</small>}
              </div>);
          })}
        </div>
      </Step>

      <Step n={2} title="ข้อมูลรายอำเภอ" hint={`พื้นที่ปลูกพืชทั้งหมด (คำนวณเป้าหมายร้อยละ ${pct}) และจำนวนเกษตรตำบล (คำนวณเป้าหมายการผลิตปุ๋ยอินทรีย์) · เว้นว่างพื้นที่ = ยังไม่กำหนด · วางตัวเลขทั้งคอลัมน์จาก Excel ได้เลย`} done={form.src.area === "saved" && form.src.tambon === "saved"}>
        <div className="ys-head">
          <Badge src={form.src.area} from={form.from.area} /> <small>พื้นที่ปลูกพืช</small>
          <Badge src={form.src.tambon} from={form.from.tambon} /> <small>เกษตรตำบล</small>
        </div>
        <ImportButton templateName={`ข้อมูลรายอำเภอ-ปีงบประมาณ-${fy}`} onRows={importRows}
          template={() => [["อำเภอ", "พื้นที่ปลูกพืชทั้งหมด (ไร่)", "เกษตรตำบล (ราย)"], ...DISTRICTS.map(d => [d.name, form.areas[d.name], form.tambons[d.name]])]}
          hint="ไฟล์ตัวอย่างมีค่าปัจจุบันของปีนี้ให้แล้ว แก้ใน Excel แล้วนำเข้าได้ทั้ง 2 คอลัมน์ในครั้งเดียว · ชื่ออำเภอใส่หรือไม่ใส่คำว่า “อำเภอ” ก็ได้" />
        <div className="ys-per">
          <label className="ux-lbl" htmlFor="ys-per" style={{ margin: 0 }}>เป้าหมายการผลิตต่อเกษตรตำบล 1 ราย</label>
          <div className="ux-num-in filled" style={{ maxWidth: 170 }}><input id="ys-per" type="number" inputMode="decimal" min={0} step="any" value={form.per} onChange={e => upd(x => { x.per = e.target.value; x.dirty.tambon = true; })} /><span>ตัน</span></div>
        </div>
        <div className="ys-wrap">
          <table className="ys-table">
            <thead><tr><th>อำเภอ</th><th>พื้นที่ปลูกพืชทั้งหมด</th><th>เกษตรตำบล</th></tr></thead>
            <tbody>
              {DISTRICTS.map((d, i) => {
                const a = Number(form.areas[d.name]) || 0, t = Number(form.tambons[d.name]) || 0;
                return (
                  <tr key={d.name}>
                    <th scope="row">{d.name}</th>
                    <td>
                      <div className={`ux-num-in${form.areas[d.name] ? " filled" : ""}`}>
                        <input type="number" inputMode="decimal" min={0} max={MAX_AMOUNT} step="any" placeholder="ยังไม่กำหนด" aria-label={`พื้นที่ปลูกพืชทั้งหมด อำเภอ${d.name}`} value={form.areas[d.name]} onChange={e => setVal("areas", d.name, e.target.value)} onPaste={paste("areas", i)} /><span>ไร่</span>
                      </div>
                      {a > 0 && <small>เป้า {f2((a * pct) / 100)} ไร่</small>}
                    </td>
                    <td>
                      <div className={`ux-num-in${form.tambons[d.name] ? " filled" : ""}`}>
                        <input type="number" inputMode="numeric" min={0} step={1} placeholder={String(d.tambon)} aria-label={`จำนวนเกษตรตำบล อำเภอ${d.name}`} value={form.tambons[d.name]} onChange={e => setVal("tambons", d.name, e.target.value)} onPaste={paste("tambons", i)} /><span>ราย</span>
                      </div>
                      {t > 0 && perOk && <small>เป้า {f2(t * perN)} ตัน</small>}
                    </td>
                  </tr>);
              })}
            </tbody>
            <tfoot>
              <tr><th>รวมทั้งจังหวัด</th>
                <td><b>{f2(aSum)} ไร่</b><small>เป้าหมายร้อยละ {pct} = {f2((aSum * pct) / 100)} ไร่ · กำหนดแล้ว {aCount}/{DISTRICTS.length} อำเภอ</small></td>
                <td><b>{f2(tSum)} ราย</b><small>เป้าหมายการผลิต {f2(perOk ? tSum * perN : 0)} ตัน</small></td></tr>
            </tfoot>
          </table>
        </div>
        <div className="ys-head" style={{ marginTop: ".8rem" }}>{clearBtn("area", "ล้างพื้นที่ปลูกพืชของปีนี้")}{clearBtn("tambon", "ล้างเกษตรตำบลของปีนี้")}</div>
      </Step>

      <div className="ys-save">
        <span>{msg ? <span className={`ux-toast${msg.bad ? " bad" : ""}`} role="status">{msg.t}</span> : <span className="ux-note">{anyDirty ? `มีการแก้ไขที่ยังไม่บันทึก (ปีงบประมาณ ${fy})` : `ปีงบประมาณ ${fy} · ยังไม่มีการแก้ไข`}</span>}</span>
        <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
          {anyDirty && <button className="ux-btn line" disabled={busy} onClick={() => { setForm(build(fy, settings)); setMsg(null); }}>ยกเลิกการแก้ไข</button>}
          <button className="ux-btn" disabled={busy || !anyDirty} onClick={save}>{I.save}{busy ? "กำลังบันทึก..." : "บันทึกการตั้งค่า"}</button>
        </div>
      </div>
    </div>
  );
}
