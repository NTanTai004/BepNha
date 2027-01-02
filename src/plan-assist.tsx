import {useState} from "react";
import {Sparkles,Trash2,Info,CalendarDays} from "lucide-react";
import type {PageProps} from "./main";
import {today,plusDays,dayLabel,slotNames,goals,number,type Row} from "./api";
import {Modal,Field,Result,useAction,useResource} from "./ui";
import {DietaryPicker,DietaryResult,PreferenceFit,type DietaryGroup} from "./dietary";

const slots=Object.keys(slotNames);
type Preset="tonight"|"tomorrow"|"day"|"week"|"custom";
const presets:[Preset,string][]=[
  ["tonight","Tối nay"],["tomorrow","Ngày mai"],["day","Ngày / bữa cụ thể"],
  ["week","Cả tuần"],["custom","Số ngày tùy chọn"]
];
const available:Record<string,[string,string]>={
  covered:["Dự kiến đủ theo kho","green"],estimated:["Cần kiểm tra lượng","warning"],shortage:["Dự kiến thiếu","danger"]
};
const dayWithWeekday=(d:string)=>new Intl.DateTimeFormat("vi-VN",{weekday:"long",timeZone:"UTC"}).format(new Date(d+"T12:00:00Z"))+" "+dayLabel(d);

export function PlanAssist(p: PageProps & {
  date:string;week:boolean;calendarToday?:string;onClose:()=>void;onDone:(start:string,days:number)=>void;
}) {
  const path="/spaces/"+p.space.id;
  const currentDay=p.calendarToday??today(p.space.timezone);
  const maxEnd=plusDays(currentDay,90);
  const calendarDate=p.date>=currentDay&&p.date<=maxEnd?p.date:currentDay;
  const [preset,setPreset]=useState<Preset>(p.week?"week":"day"),
    [start,setStart]=useState(calendarDate),
    [dayCount,setDayCount]=useState(p.week?"7":"1"),
    [selectedSlots,setSelectedSlots]=useState<string[]>([...slots]),
    [goal,setGoal]=useState((p.me.preferences?.goal==="taste"?"use_soon":p.me.preferences?.goal??"use_soon")),
    [servings,setServings]=useState("2"),
    [dietGroups,setDietGroups]=useState<DietaryGroup[]>([]),
    [memberIds,setMemberIds]=useState<string[]>([]),
    [result,setResult]=useState<Row|null>(null),
    [suggested,setSuggested]=useState<Row[]>([]),
    [edited,setEdited]=useState(false);
  const members=useResource<Row[]>(()=>p.api(path+"/members"),[path,p.api]);
  const a=useAction();
  const days=Number(dayCount);
  const validDays=Number.isInteger(days)&&days>=1&&days<=7;
  const validStart=/^\d{4}-\d{2}-\d{2}$/.test(start)&&start>=currentDay&&start<=maxEnd;
  const end=validStart&&validDays?plusDays(start,days-1):"";
  const validRange=validStart&&validDays&&end<=maxEnd;
  const validServings=Number.isFinite(Number(servings))&&Number(servings)>=.1&&Number(servings)<=100&&Math.abs(Number(servings)*1000-Math.round(Number(servings)*1000))<1e-6;
  const reset=()=>{setResult(null);setSuggested([]);setEdited(false);a.clear();};
  const choose=(value:Preset)=>{
    reset();setPreset(value);
    if(value==="tonight"){setStart(currentDay);setDayCount("1");setSelectedSlots(["dinner"]);return;}
    if(value==="tomorrow"){setStart(plusDays(currentDay,1));setDayCount("1");setSelectedSlots([...slots]);return;}
    setStart(calendarDate);setDayCount(value==="week"?"7":value==="custom"?"3":"1");setSelectedSlots([...slots]);
  };
  const edit=(index:number,fields:Row)=>{
    setSuggested(v=>v.map((row,i)=>i===index?{...row,...fields}:row));
    setEdited(true);
  };
  const generate=()=>a.run(async()=>{
    // Inputs are locked while loading so an old asynchronous response cannot
    // replace a newer time/slot request. An invalid response isn't persisted.
    setResult(null);setSuggested([]);setEdited(false);
    const r=await p.api(path+"/meal-plan-suggestions",{method:"POST",body:{
      start_on:start,days,slots:selectedSlots,goal,servings:Number(servings),dietaryGroups:dietGroups,memberIds,
      ...(p.me.preferences?.max_cook_minutes?{maxMinutes:Number(p.me.preferences.max_cook_minutes)}:{})
    }});
    setResult(r);setSuggested(r.entries??[]);
  },"Đã tạo gợi ý để chỉnh sửa. Chưa lưu và chưa trừ kho.");
  const validEntries=suggested.every(s=>s.meal_on>=start&&s.meal_on<=end&&slots.includes(s.slot)&&
    s.recipe_id&&Number(s.servings)>=.1&&Number(s.servings)<=100&&Math.abs(Number(s.servings)*1000-Math.round(Number(s.servings)*1000))<1e-6);
  const save=()=>a.run(async()=>{
    const period=days===1?"day":days===7?"week":"custom";
    await p.api(path+"/meal-plans/with-entries",{method:"POST",body:{
      plan:{name:days===1?"Gợi ý "+dayLabel(start):"Gợi ý "+days+" ngày · "+dayLabel(start)+" – "+dayLabel(end),
        period_type:period,start_on:start,end_on:end,status:"draft",source:"manual"},
      entries:suggested.map(s=>({recipe_id:s.recipe_id,meal_on:s.meal_on,slot:s.slot,servings:Number(s.servings),
        ...(memberIds.length?{diners:[p.me.id,...memberIds].map(user_id=>({user_id,serving_factor:1}))}:{})}))
    }});
    p.onDone(start,days);p.onClose();
  },"Đã lưu kế hoạch nháp.");

  return <Modal title="Gợi ý kế hoạch nấu ăn"
    subtitle="Chọn đúng ngày và bữa, sau đó chỉnh sửa gợi ý. Thuật toán chỉ dự kiến theo kho, không tự trừ nguyên liệu."
    wide onClose={()=>{if(!a.busy)p.onClose();}}>
    <div className="stack">
      <section className="line-editor stack">
        <Field label="Thời điểm cần gợi ý">
          <select value={preset} disabled={a.busy} onChange={e=>choose(e.target.value as Preset)}>
            {presets.map(([k,label])=><option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
        <Field label="Ngày bắt đầu gợi ý">
          <input type="date" value={start} min={currentDay} max={maxEnd} disabled={a.busy||preset==="tonight"||preset==="tomorrow"}
            onChange={e=>{setStart(e.target.value);reset();}}/>
        </Field>
        {preset==="custom"&&<Field label="Số ngày gợi ý (1–7)">
          <input type="number" min="1" max="7" step="1" value={dayCount} disabled={a.busy} onChange={e=>{setDayCount(e.target.value);reset();}}/>
        </Field>}
        <fieldset disabled={a.busy||preset==="tonight"} style={{margin:0,minWidth:0,border:"1px solid var(--line)",borderRadius:12,padding:12}}>
          <legend>Các bữa cần gợi ý</legend>
          <div className="pills">
            {slots.map(k=><label className="check-label" key={k} style={{minHeight:44}}>
              <input type="checkbox" checked={selectedSlots.includes(k)} onChange={e=>{
                setSelectedSlots(v=>e.target.checked?[...v,k]:v.filter(s=>s!==k));reset();
              }}/>{slotNames[k]}
            </label>)}
          </div>
        </fieldset>
        {validRange?<div className="notice" role="status"><CalendarDays size={19}/><div>
          <b>{dayWithWeekday(start)}{days>1?" – "+dayWithWeekday(end):""}</b>
          <p>{days} ngày · {selectedSlots.length*days} bữa cần gợi ý</p>
          <small>Múi giờ: {p.space.timezone??"Asia/Ho_Chi_Minh"}</small>
        </div></div>:<small className="danger-text">Chọn từ hôm nay, tối đa 7 ngày liên tiếp trong 90 ngày tới.</small>}
      </section>
      <div className="form-grid">
        <Field label="Mục tiêu">
          <select value={goal} disabled={a.busy} onChange={e=>{setGoal(e.target.value);reset();}}>
            {goals.map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Số phần mỗi bữa">
          <input type="number" min=".1" max="100" step=".1" value={servings} disabled={a.busy} onChange={e=>{setServings(e.target.value);reset();}}/>
        </Field>
      </div>
      {p.space.kind==="household"&&members.value&&<fieldset disabled={a.busy}><legend>Người cùng ăn</legend>
        {members.value.filter(m=>m.user_id!==p.me.id).map(m=><label className="check-label" key={m.user_id}>
          <input type="checkbox" checked={memberIds.includes(m.user_id)} onChange={e=>{setMemberIds(v=>e.target.checked?[...v,m.user_id]:v.filter(id=>id!==m.user_id));reset();}}/>{m.display_name}
        </label>)}
      </fieldset>}
      <fieldset disabled={a.busy} style={{border:0,padding:0,minWidth:0,margin:0}}>
        <DietaryPicker value={dietGroups} onChange={g=>{setDietGroups(g);reset();}} title="Điều kiện kiêng cho kế hoạch này"/>
      </fieldset>
      <button className="btn secondary" disabled={a.busy||!validRange||!selectedSlots.length||!validServings} onClick={generate}><Sparkles size={18}/> Tạo gợi ý</button>
      {result&&<>
        <DietaryResult data={result}/>
        <div className="notice"><Info size={18}/><div><b>{suggested.length}/{result.requested_slots} bữa trong bản nháp</b><p>{result.notice}</p>{result.existing_meals_considered>0&&<small>Đã tính {result.existing_meals_considered} bữa dự kiến đang hoạt động.</small>}</div></div>
        {!!result.unfilled?.length&&<div className="notice stack">
          <b>Các bữa chưa tìm được món phù hợp ({result.unfilled.length})</b>
          <ul>{result.unfilled.map((s:Row)=><li key={s.meal_on+s.slot}>{dayLabel(s.meal_on)} · {slotNames[s.slot]}: {s.reason==="insufficient_known_stock"?"Chưa đủ nguyên liệu chắc chắn":"Không có công thức phù hợp"}</li>)}</ul>
          <small>Đổi mục tiêu hoặc thêm công thức/nguyên liệu rồi tạo lại nếu muốn.</small>
        </div>}
        {edited&&<small className="danger-text" role="status">Đã chỉnh sửa bản nháp. Dự kiến kho trước đó không còn áp dụng; kiểm tra lại khi kích hoạt kế hoạch.</small>}
      </>}
      {suggested.map((s,i)=><section className="line-editor stack" key={i}>
        <div className="row between">
          <b>{s.name}</b>
          <button className="icon-btn danger-text" style={{minWidth:44,minHeight:44}} aria-label={"Xóa bữa gợi ý "+(i+1)} disabled={a.busy}
            onClick={()=>{setSuggested(v=>v.filter((_,j)=>j!==i));setEdited(true);}}><Trash2 size={18}/></button>
        </div>
        {!edited&&available[s.availability]&&<><span className={"pill "+available[s.availability][1]}>{available[s.availability][0]}</span>
          {!!s.shortage_items?.length&&<small className="muted">Thiếu dự kiến: {s.shortage_items.map((f:Row)=>number(f.shortage)+" "+f.unit_symbol+" "+f.food_name).join("; ")}</small>}
        </>}
        <PreferenceFit data={s}/>
        <Field label={"Món cho bữa gợi ý "+(i+1)}>
          <select value={s.recipe_id} disabled={a.busy} onChange={e=>{const item=result?.recipe_options.find((x:Row)=>x.id===e.target.value);if(item)edit(i,{recipe_id:item.id,name:item.name,dislikedFoodNames:item.dislikedFoodNames,likedFoodNames:item.likedFoodNames});}}>
            {(result?.recipe_options??[]).map((r:Row)=><option key={r.id} value={r.id}>{r.name}{r.dislikedFoodNames?.length?" · có nguyên liệu không thích":""}</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label={"Ngày bữa gợi ý "+(i+1)}>
            <input type="date" min={start} max={end} value={s.meal_on} disabled={a.busy} onChange={e=>edit(i,{meal_on:e.target.value})}/>
          </Field>
          <Field label={"Bữa gợi ý "+(i+1)}>
            <select value={s.slot} disabled={a.busy} onChange={e=>edit(i,{slot:e.target.value})}>
              {Object.entries(slotNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Field label={"Số phần bữa gợi ý "+(i+1)}>
          <input type="number" min=".1" max="100" step=".1" value={s.servings} disabled={a.busy} onChange={e=>edit(i,{servings:e.target.value})}/>
        </Field>
      </section>)}
      <Result error={a.error} success={a.success}/>
      {suggested.length>0&&<button className="btn primary" disabled={a.busy||!validEntries} onClick={save}>Lưu kế hoạch nháp</button>}
    </div>
  </Modal>;
}
