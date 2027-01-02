import {DietaryPicker,DietaryResult,PreferenceFit,type DietaryGroup} from "./dietary";
import { useState, useRef, useEffect } from "react";
import {
  ChefHat,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  Users,
  Check,
  ShoppingBag,
  Sparkles,
  Trash2,
  Pencil,
  Info,
  CheckCircle2,
  Sunrise,
  Sun,
  MoonStar,
  ShoppingBasket,
} from "lucide-react";
import type { PageProps } from "./main";
import { PlanAssist } from "./plan-assist";
import {
  today,
  plusDays,
  dayLabel,
  number,
  money,
  goals,
  slotNames,
  type Row,
} from "./api";
import {
  Cover,
  SectionTitle,
  Loading,
  ErrorBox,
  Empty,
  Field,
  Modal,
  Result,
  useAction,
  useResource,
} from "./ui";
import {
  LineEditor,
  blankLine,
  serializeLine,
  type Line,
  type Catalog,
} from "./pantry";
const availability: Record<string, [string, string]> = {
  covered: ["Đủ theo kho", "green"],
  estimated: ["Cần kiểm tra lượng", "warning"],
  shortage: ["Thiếu nguyên liệu", "danger"],
};
export function Recipes(p: PageProps) {
  const { api, space, me } = p;
  const path = `/spaces/${space.id}`;
  const [goal, setGoal] = useState(me.preferences?.goal==="taste"?"use_soon":me.preferences?.goal ?? "use_soon"),
    [servings, setServings] = useState(2),
    [minutes, setMinutes] = useState(
      String(me.preferences?.max_cook_minutes ?? ""),
    ),
    [memberIds, setMemberIds] = useState<string[]>([]),
    [dietGroups,setDietGroups]=useState<DietaryGroup[]>([]),
    [details, setDetails] = useState<Row | null>(null),
    [schedule, setSchedule] = useState<Row | null>(null),
    [custom, setCustom] = useState(false),
    [editing, setEditing] = useState<Row | null>(null);
  const result = useResource(
    () =>
      api(path + "/recommendations", {
        method: "POST",
        body: {
          goal,
          servings,
          maxMinutes: minutes ? Number(minutes) : undefined,
          memberIds, dietaryGroups:dietGroups,
        },
      }),
    [path, api, goal, servings, minutes, memberIds.join(","),dietGroups.join(",")],
  );
  const members = useResource<Row[]>(() => api(path + "/members"), [path, api]);
  const allRecipes = useResource<Row[]>(() => api(path + "/recipes"), [path, api]);
  const refreshRecipes=()=>{ result.refresh(); allRecipes.refresh(); };
  const canSchedule=(r:Row)=>space.role!=="viewer"&&!(space.kind==="household"&&r.visibility==="private");
  const recipeCards = (recipes: Row[]) =>
    recipes.map((r) => (
      <article className="card recipe-card" key={r.id}>
        <div className="recipe-cover-wrap">
          <Cover name={r.name} />
          <span className={"pill recipe-availability " + availability[r.availability][1]}>{availability[r.availability][0]}</span>
          <span className="recipe-match"><Sparkles size={13}/>{r.score}% phù hợp</span>
        </div>
        <div className="recipe-body">
          <h3>{r.name}</h3>
          <div className="row muted">
            <Clock size={16} /> {r.cook_minutes ?? "—"} phút <Users size={16} />{" "}
            {servings} phần
          </div>
          <div className="meter">
            <span style={{ width: r.score + "%" }} />
          </div>
          <PreferenceFit data={r}/>
          {goal === "budget" && (
            <p className="muted">
              {r.priceKnown
                ? "Giá vốn nguyên liệu bắt buộc: " + money(r.estimatedCostVnd)
                : "Chưa đủ dữ liệu giá vốn"}
            </p>
          )}
          <div className="recipe-shortage">
            {r.ingredients
              .filter(
                (i: Row) => !i.optional && (i.shortage > 0 || i.estimated),
              )
              .slice(0, 3)
              .map((i: Row) => (
                <small key={i.food_id}>
                  {i.food_name}:{" "}
                  {i.shortage > 0
                    ? `thiếu ${number(i.shortage)} ${i.unit_symbol}`
                    : "kiểm tra lượng ước tính"}
                </small>
              ))}
          </div>
          <div className="button-row">
            <button className="btn secondary" onClick={() => setDetails(r)}>
              Xem công thức
            </button>
            {canSchedule(r) && (
              <button className="btn primary" onClick={() => setSchedule(r)}>
                <CalendarDays size={17} /> Lên món
              </button>
            )}
          </div>
        </div>
      </article>
    ));
  return (
    <>
      <section className="card recommendation-filter">
        <div className="row between">
          <div className="recipe-filter-heading">
            <span className="eyebrow">Gợi ý từ kho thực phẩm</span>
            <h2>Hôm nay bạn ưu tiên điều gì?</h2>
          </div>
          <span className="pill green">
            <Sparkles size={16} /> Xếp hạng thông minh
          </span>
        </div>
        <div className="pills">
          {goals.map(([k, label]) => (
            <button
              key={k}
              className={"chip " + (goal === k ? "on" : "")}
              onClick={() => setGoal(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Số phần ăn">
            <input
              type="number"
              min="1"
              max="100"
              value={servings}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n > 0 && n <= 100) setServings(n);
              }}
            />
          </Field>
          <Field label="Thời gian tối đa (phút)">
            <input
              type="number"
              placeholder="Không giới hạn"
              min="1"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </Field>
        </div>
        {space.kind === "household" && members.value && (
          <details>
            <summary>Ai sẽ dùng bữa?</summary>
            <div className="pills">
              {members.value
                .filter((m) => m.user_id !== me.id)
                .map((m) => (
                  <label className="check-label" key={m.user_id}>
                    <input
                      type="checkbox"
                      checked={memberIds.includes(m.user_id)}
                      onChange={(e) =>
                        setMemberIds((arr) =>
                          e.target.checked
                            ? [...arr, m.user_id]
                            : arr.filter((x) => x !== m.user_id),
                        )
                      }
                    />
                    {m.display_name}
                  </label>
                ))}
            </div>
          </details>
        )}
        <DietaryPicker value={dietGroups} onChange={setDietGroups} title="Điều kiện kiêng lần này" hint="Chỉ áp dụng cho lượt gợi ý này; không lưu thành khẩu vị."/>
        <p className="muted">
          Loại món theo điều kiện được chọn lần này. Lượng ước tính và
          mốc tham khảo không phải chứng nhận an toàn.
        </p>
      </section>
      <SectionTitle title="Công thức của bạn" description="Tạo, nhập từ nguồn có sẵn hoặc chỉnh sửa công thức không phụ thuộc bộ lọc gợi ý."
        action={space.role!=="viewer" ? <button className="btn secondary" onClick={()=>{setEditing(null);setCustom(true);}}><Plus size={18}/> Công thức riêng</button> : undefined}/>
      {allRecipes.error&&<ErrorBox error={allRecipes.error}/>}
      {allRecipes.value?.some(r=>r.can_edit) && <section className="card stack">
        {allRecipes.value.filter(r=>r.can_edit).map(r=><div className="row between simple-row" key={r.id}>
          <span><b>{r.name}</b><small className="muted"> · {r.visibility==="private"?"Riêng tư":"Cùng kho"} · {r.base_servings} phần</small></span>
          <button className="btn small secondary" onClick={()=>setDetails(r)}><Pencil size={16}/> Xem / sửa</button>
        </div>)}
      </section>}
      {result.loading ? (
        <Loading />
      ) : result.error ? (
        <ErrorBox error={result.error} />
      ) : (
        result.value && (
          <>
            <DietaryResult data={result.value}/>
            {result.value.priceNotice && (
              <div className="notice">
                <Info size={18} />
                {result.value.priceNotice}
              </div>
            )}
            <SectionTitle
              title={
                goal === "no_purchase"
                  ? "Món đủ nguyên liệu theo kho"
                  : "Món ngon dành cho bạn"
              }
            />
            {result.value.ranked.length ? (
              <div className="recipe-grid">
                {recipeCards(result.value.ranked)}
              </div>
            ) : (
              <div className="card">
                <Empty
                  title="Chưa có món đáp ứng mục tiêu"
                  description="Thử đổi số phần, mục tiêu hoặc kiểm tra tủ thực phẩm."
                />
              </div>
            )}
            {result.value.nearMatches.length > 0 && (
              <>
                <SectionTitle
                  title="Món gần phù hợp"
                  description="Chưa đủ hoặc cần kiểm tra lượng ước tính; không thuộc nhóm nấu ngay."
                />
                <div className="recipe-grid">
                  {recipeCards(result.value.nearMatches)}
                </div>
              </>
            )}
          </>
        )
      )}
      {details && (
        <RecipeDetails
          {...p}
          recipe={details}
          onClose={() => setDetails(null)}
          onEdit={(d)=>{setDetails(null);setEditing(d);setCustom(true);}}
          onDeleted={()=>{setDetails(null);refreshRecipes();}}
        />
      )}
      {schedule && (
        <ScheduleDialog
          {...p}
          recipe={schedule}
          initialServings={schedule.servings??servings}
          initialDiners={memberIds.length ? [me.id, ...memberIds] : undefined}
          onClose={() => setSchedule(null)}
        />
      )}
      {custom && (
        <RecipeForm
          {...p}
          initialGoal={goal}
          initialServings={servings}
          selectedMembers={memberIds}
          dietaryGroups={dietGroups}
          initialRecipe={editing ?? undefined}
          onClose={() => {setCustom(false);setEditing(null);}}
          onDone={(recipe,apply) => {
            refreshRecipes();
            setCustom(false);setEditing(null);
            if(apply)setSchedule({...recipe,servings:Number(recipe.base_servings)});
          }}
        />
      )}
    </>
  );
}
function RecipeDetails({
  api,
  space,
  recipe,
  onClose,
  onEdit,
  onDeleted,
}: {
  api: PageProps["api"];
  space: Row;
  recipe: Row;
  onClose: () => void;
  onEdit?: (detail:Row)=>void;
  onDeleted?: ()=>void;
}) {
  const [confirmDelete,setConfirmDelete]=useState(false);
  const deletion=useAction(onDeleted);
  const detail = useResource(
    () => api(`/spaces/${space.id}/recipes/${recipe.id}`),
    [space.id, recipe.id, api],
  );
  return (
    <Modal title={recipe.name} onClose={onClose} wide>
      <Cover name={recipe.name} className="detail-cover" />
      {detail.loading ? (
        <Loading />
      ) : !detail.value ? (
        <ErrorBox error={detail.error} />
      ) : (
        <>
          <div className="row muted">
            <Users size={17} /> {detail.value.recipe.base_servings} phần công
            thức gốc <Clock size={17} /> {detail.value.recipe.cook_minutes} phút
          </div>
          <h3>
            Nguyên liệu {recipe.servings ? `(${recipe.servings} phần)` : "gốc"}
          </h3>
          {detail.value.ingredients.map((i: Row) => {
            const adjusted = recipe.ingredients?.find(
              (r: Row) => r.food_id === i.food_id,
            );
            return (
              <div className="row between simple-row" key={i.food_id}>
                <span>
                  {i.food_name}
                  {i.optional ? " (tùy chọn)" : ""}
                </span>
                <b>
                  {number(adjusted?.required ?? i.quantity_base)}{" "}
                  {i.unit_symbol}
                </b>
              </div>
            );
          })}
          {detail.value.recipe.source_url&&/^https:\/\//i.test(detail.value.recipe.source_url)&&
            <p className="muted">Nguồn: <a href={detail.value.recipe.source_url} target="_blank" rel="noopener noreferrer">{detail.value.recipe.source_url}</a></p>}
          {space.role!=="viewer"&&detail.value.recipe.can_edit&&<>
            <div className="button-row">
              <button type="button" className="btn secondary" onClick={()=>onEdit?.(detail.value)}><Pencil size={17}/> Sửa công thức</button>
              <button type="button" className="btn secondary danger-text" onClick={()=>setConfirmDelete(true)}><Trash2 size={17}/> Xóa công thức</button>
            </div>
            {confirmDelete&&<div className="notice stack">
              <span>Xóa công thức khỏi danh sách. Lịch sử thực đơn và lượng nguyên liệu đã lập không thay đổi.</span>
              <div className="button-row">
                <button type="button" className="btn primary" disabled={deletion.busy} onClick={()=>void deletion.run(()=>api("/spaces/"+space.id+"/recipes/"+recipe.id,{method:"DELETE"}))}>Xác nhận xóa</button>
                <button type="button" className="btn secondary" onClick={()=>setConfirmDelete(false)}>Không xóa</button>
              </div><Result error={deletion.error} success={deletion.success}/>
            </div>}
          </>}
          <h3>Cách thực hiện</h3>
          <ol className="steps">
            {detail.value.steps.map((s: Row) => (
              <li key={s.step_no}>{s.instruction}</li>
            ))}
          </ol>
          <div className="notice">
            <Info size={19} /> Kiểm tra kỹ nhãn, dị ứng và tình trạng nguyên
            liệu. Không coi công thức hoặc thời gian bảo quản là xác nhận an
            toàn.
          </div>
        </>
      )}
    </Modal>
  );
}
type RecipeLine = {
  key:string; food_id:string; quantity_input:string; input_unit_id:string; optional:boolean;
  raw?:string; warning?:string; suggestedName?:string;
  createNew?:boolean; newName?:string; newCategory?:string; newUnit?:string;
};
const emptyIngredient=():RecipeLine=>({key:crypto.randomUUID(),food_id:"",quantity_input:"",input_unit_id:"",optional:false});
export function RecipeForm(
  p: PageProps & {
    onClose: () => void;
    onDone: (recipe:Row,apply:boolean) => void;
    initialGoal?: string;
    initialServings?: number;
    selectedMembers?: string[];
    dietaryGroups?: DietaryGroup[];
    initialRecipe?:Row;
    initialDraft?:Row;
  },
) {
  const path = `/spaces/${p.space.id}`;
  const cat = useResource<Catalog>(()=>p.api(path+"/catalog"), [path,p.api]);
  const initial=p.initialRecipe,draft=p.initialDraft,importedDraft=draft?.source==="web"||draft?.review_format==="ingredient_lines";
  const [name,setName]=useState(initial?.recipe.name??draft?.name??""),
    [servings,setServings]=useState(String(importedDraft?(draft?.base_servings??""):(initial?.recipe.base_servings??draft?.base_servings??p.initialServings??2))),
    [minutes,setMinutes]=useState(String(importedDraft?(draft?.cook_minutes??""):(initial?.recipe.cook_minutes??draft?.cook_minutes??20))),
    [visibility,setVisibility]=useState(initial?.recipe.visibility??"space"),
    [source,setSource]=useState(initial?.recipe.source==="ai"||draft?.source==="ai"?"ai":"user"),
    [sourceUrl,setSourceUrl]=useState(initial?.recipe.source_url??(importedDraft?draft?.source_url:"")??""),
    [ings,setIngs]=useState<RecipeLine[]>(initial?initial.ingredients.map((i:Row)=>({
      ...emptyIngredient(),food_id:i.food_id,quantity_input:String(i.quantity_base),optional:!!i.optional
    })):draft?.ingredients?.length?draft.ingredients.map((i:Row)=>({...emptyIngredient(),food_id:i.food_id??"",quantity_input:String(importedDraft?(i.quantity_input??""):(i.quantity_base??"")),input_unit_id:importedDraft?(i.input_unit_id??""):"",optional:!!i.optional,raw:i.raw,warning:i.warning,suggestedName:i.food_name,createNew:!!(!i.food_id&&i.food_name&&i.quantity_input&&i.input_unit_id)})):[emptyIngredient()]),
    [steps,setSteps]=useState<string>(initial?initial.steps.map((i:Row)=>i.instruction).join("\n"):(draft?.steps??[]).join("\n")),
    [url,setUrl]=useState(""),
    [prompt,setPrompt]=useState(""),
    [draftConsent,setDraftConsent]=useState(false),
    [draftNotice,setDraftNotice]=useState(draft?.notice??""),
    [batchIds,setBatchIds]=useState<string[]>([]),
    [batchQuery,setBatchQuery]=useState("");
  const proposal=useAction(),a=useAction();
  const draftProvider=p.config.chatProvider??(p.config.geminiEnabled?"gemini":null);
  const c=cat.value;
  // Existing recipe quantities are base amounts. Resolve unit IDs when catalog arrives.
  useEffect(()=>{
    if(c) setIngs(rows=>rows.map(i=>i.food_id&&!i.input_unit_id ? {...i,input_unit_id:c.foods.find(f=>f.id===i.food_id)?.base_unit_id??""}:i));
  },[c]);
  const foods=c?.foods??[];
  const updateLine=(key:string,changes:Partial<RecipeLine>)=>setIngs(arr=>arr.map(x=>x.key===key?{...x,...changes}:x));
  const selectedFood=(i:RecipeLine)=>foods.find(f=>f.id===i.food_id);
  const isNew=(i:RecipeLine)=>!i.food_id&&i.createNew===true;
  const newDetails=(i:RecipeLine)=>{
    const input=c?.units.find(u=>u.id===i.input_unit_id);
    const base=c?.units.find(u=>u.id===i.input_unit_id&&Number(u.factor_to_base)===1)??c?.units.find(u=>u.dimension===input?.dimension&&Number(u.factor_to_base)===1);
    return {name:i.newName??i.suggestedName?.slice(0,150)??"",category_id:i.newCategory??c?.categories.find(v=>v.name==="Khác")?.id??c?.categories[0]?.id??"",base_unit_id:i.newUnit??base?.id??""};
  };
  const applyDraft=(d:Row,imported:boolean)=>{
    setName(d.name??"");
    setServings(d.base_servings==null?"":String(d.base_servings));
    setMinutes(d.cook_minutes==null?"":String(d.cook_minutes));
    setIngs(d.ingredients?.length?d.ingredients.map((i:Row)=>({
      ...emptyIngredient(),food_id:i.food_id??"",quantity_input:String(imported?(i.quantity_input??""):(i.quantity_base??"")),
      input_unit_id:imported?(i.input_unit_id??""):(foods.find(f=>f.id===i.food_id)?.base_unit_id??""),
      optional:!!i.optional,raw:i.raw,suggestedName:i.food_name,warning:i.warning,createNew:!!(!i.food_id&&i.food_name&&i.quantity_input&&i.input_unit_id)
    })):[emptyIngredient()]);
    setSteps((d.steps??[]).join("\n"));setSource(d.source==="ai"||!imported?"ai":"user");
    setSourceUrl(imported?(d.source_url??""):"");
    setBatchIds([]);
    setDraftNotice(d.notice??"");
    setDraftConsent(false);
  };
  const canApply=!(p.space.kind==="household"&&visibility==="private");
  return <Modal title={initial?"Chỉnh sửa công thức":draft?(draft.source==="web"?"Kiểm tra bản nháp từ nguồn":draft.source==="sample"?"Kiểm tra công thức mẫu":"Kiểm tra bản nháp công thức AI"):"Tạo công thức của bạn"} onClose={p.onClose} wide>
    {!c?(cat.error?<ErrorBox error={cat.error}/>:<Loading/>):
    <form className="stack" onSubmit={e=>{
      e.preventDefault();
      const apply=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-apply")==="true";
      void (async()=>{
        const saved=await a.run(async()=>{
          if(ings.some(i=> (!i.food_id&&!isNew(i))||!i.input_unit_id||!(Number(i.quantity_input)>0)||(isNew(i)&&(!newDetails(i).name.trim()||!newDetails(i).category_id||!newDetails(i).base_unit_id))))throw Error("Kiểm tra thực phẩm, đơn vị và lượng của từng nguyên liệu.");
          const existingIds=ings.filter(i=>i.food_id).map(i=>i.food_id);
          if(new Set(existingIds).size!==existingIds.length)throw Error("Có nguyên liệu trùng. Hãy gộp lượng và giữ một dòng cho mỗi thực phẩm.");
          if(!ings.some(i=>!i.optional))throw Error("Công thức cần ít nhất một nguyên liệu bắt buộc.");
          return p.api(path+"/recipes"+(initial?"/"+initial.recipe.id:""),{method:initial?"PATCH":"POST",body:{
            name,base_servings:Number(servings),cook_minutes:Number(minutes),visibility,source,source_url:sourceUrl||null,
            ingredients:ings.map(i=>({...isNew(i)?{new_food:newDetails(i)}:{food_id:i.food_id},quantity_input:Number(i.quantity_input),input_unit_id:i.input_unit_id,optional:i.optional})),
            steps:steps.split("\n").map(s=>s.trim()).filter(Boolean)
          }});
        });
        if(saved)p.onDone(saved,apply&&canApply);
      })();
    }}>
      <section className="line-editor stack">
        <h3>Nhập công thức từ đường dẫn</h3>
        <Field label="Đường dẫn HTTPS công khai" hint="Chỉ đọc công thức có dữ liệu cấu trúc từ website công khai. Nếu trang không hỗ trợ, hãy điền thủ công các ô bên dưới.">
          <input type="url" placeholder="https://..." value={url} onChange={e=>setUrl(e.target.value)} maxLength={1000}/>
        </Field>
        <button type="button" className="btn secondary" disabled={proposal.busy||!url.trim()}
          onClick={()=>void proposal.run(async()=>{
            if(initial&&!window.confirm("Thay nội dung biểu mẫu hiện tại bằng bản nháp mới?"))return;
            const d=await p.api(path+"/recipe-import",{method:"POST",body:{method:"url",url:url.trim()}});
            applyDraft(d,true);
          },"Đã tạo bản nháp từ đường dẫn; kiểm tra các trường rồi lưu.")}><Sparkles size={17}/> Tạo bản nháp từ nguồn</button>
        {draftNotice&&<div className="notice"><Info size={18}/>{draftNotice}</div>}
        <Result error={proposal.error} success={proposal.success}/>
      </section>
      {!draft&&draftProvider&&<section className="line-editor stack">
        <b><Sparkles size={17}/> Bản nháp món mới từ AI {draftProvider==="ollama"?"cục bộ":"(chế độ thử nghiệm)"}</b>
        <Field label="Bạn muốn nấu món gì?"><textarea rows={2} maxLength={600} value={prompt} onChange={e=>setPrompt(e.target.value)}/></Field>
        {draftProvider==="gemini"&&<label className="check-label"><input type="checkbox" checked={draftConsent} onChange={e=>setDraftConsent(e.target.checked)}/>
          Tôi là người lớn đang thử nghiệm; câu hỏi, tên/đơn vị và lượng kho đều là dữ liệu tổng hợp không chứa thông tin cá nhân; đồng ý gửi tối thiểu tới Gemini.
        </label>}
        <button type="button" className="btn secondary" disabled={proposal.busy||(draftProvider==="gemini"&&!draftConsent)||!prompt.trim()||Number(servings)<=0}
          onClick={()=>void proposal.run(async()=>{
            const d=await p.api(path+"/recipe-draft",{method:"POST",body:{prompt,goal:p.initialGoal??(p.me.preferences?.goal==="taste"?"use_soon":p.me.preferences?.goal??"use_soon"),servings:Number(servings),memberIds:p.selectedMembers??[],dietaryGroups:p.dietaryGroups,allow_provider:true,synthetic_data:draftProvider==="gemini"}});
            applyDraft({...d,source:"ai"},d.review_format==="ingredient_lines");
          },"Đã tạo bản nháp AI, chưa lưu dữ liệu.")}><Sparkles size={17}/> Tạo bản nháp AI</button>
      </section>}
      <Field label="Tên món"><input required maxLength={200} value={name} onChange={e=>setName(e.target.value)}/></Field>
      <div className="form-grid">
        <Field label="Khẩu phần gốc"><input type="number" required min="0.1" max="100" step="0.1" value={servings} onChange={e=>setServings(e.target.value)}/></Field>
        <Field label="Thời gian (phút)"><input type="number" required min="1" max="1440" value={minutes} onChange={e=>setMinutes(e.target.value)}/></Field>
      </div>
      <Field label="Chia sẻ công thức">
        <select value={visibility} onChange={e=>setVisibility(e.target.value)}>
          <option value="space">Cùng kho</option><option value="private">Riêng tư</option>
        </select>
      </Field>
      <Field label="Nguồn tham khảo (nếu có)"><input type="url" value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} maxLength={1000}/></Field>
      <h3>Nguyên liệu ({ings.length})</h3>
      {ings.some(isNew)&&<div className="notice"><Info size={18}/> Nguyên liệu mới sẽ được thêm vào danh mục khi lưu công thức, không tự tăng tồn kho. Kiểm tra lại tên, nhóm, lượng và đơn vị.</div>}
      <details className="line-editor">
        <summary>Chọn nhiều nguyên liệu cùng lúc</summary>
        <Field label="Tìm nguyên liệu"><input value={batchQuery} onChange={e=>setBatchQuery(e.target.value)}/></Field>
        <div className="pills">
          {foods.filter(f=>!ings.some(i=>i.food_id===f.id)&&f.name.toLocaleLowerCase("vi").includes(batchQuery.toLocaleLowerCase("vi"))).slice(0,80).map(f=>
            <label key={f.id} className="check-label"><input type="checkbox" checked={batchIds.includes(f.id)} onChange={e=>setBatchIds(v=>e.target.checked?[...v,f.id]:v.filter(id=>id!==f.id))}/>{f.name}</label>)}
        </div>
        <button type="button" className="btn secondary" disabled={!batchIds.length||ings.filter(i=>i.food_id||i.raw||i.quantity_input).length+batchIds.length>50} onClick={()=>{
          setIngs(v=>[...v.filter(i=>i.food_id||i.raw||i.quantity_input),...batchIds.filter(id=>!v.some(i=>i.food_id===id)).map(id=>({...emptyIngredient(),food_id:id,input_unit_id:foods.find(f=>f.id===id)?.base_unit_id??""}))]);
          setBatchIds([]);
        }}>Thêm {batchIds.length} nguyên liệu đã chọn</button>
      </details>
      {ings.map((i,j)=>{
        const f=selectedFood(i),creating=isNew(i),details=newDetails(i);
        const baseUnit=f?c.units.find(u=>u.id===f.base_unit_id):creating?c.units.find(u=>u.id===details.base_unit_id):undefined;
        const unitOptions=c.units.filter(u=>!baseUnit||u.dimension===baseUnit.dimension);
        const selectedUnit=c.units.find(u=>u.id===i.input_unit_id);
        const validUnit=!!selectedUnit&&(!baseUnit||baseUnit.dimension===selectedUnit.dimension);
        const baseAmount=validUnit&&baseUnit?Math.round(Number(i.quantity_input)*Number(selectedUnit?.factor_to_base)/Number(baseUnit.factor_to_base)*1e6)/1e6:null;
        return <section className="line-editor stack" key={i.key}>
          <div className="row between"><b>Nguyên liệu {j+1}</b>{ings.length>1&&<button type="button" className="text-btn danger-text" onClick={()=>setIngs(rows=>rows.filter(k=>k.key!==i.key))}>Xóa nguyên liệu</button>}</div>
          {i.raw&&<small className="muted">Nguồn: {i.raw}</small>}
          {i.warning&&!creating&&<small className="danger-text">{i.warning}</small>}
          {!creating&&<Field label="Thực phẩm">
            <select required value={i.food_id} onChange={e=>{
              const food=foods.find(f=>f.id===e.target.value);
              updateLine(i.key,{food_id:e.target.value,createNew:false,input_unit_id:food&&selectedUnit&&selectedUnit.dimension===food.dimension?selectedUnit.id:food?.base_unit_id??"",warning:undefined});
            }}>
              <option value="">Chọn thực phẩm</option>
              {foods.filter(f=>f.id===i.food_id||!ings.some(k=>k.key!==i.key&&k.food_id===f.id)).map(f=><option key={f.id} value={f.id}>{f.name} ({f.unit_symbol})</option>)}
            </select>
          </Field>}
          {!creating&&<button type="button" className="text-btn" onClick={()=>updateLine(i.key,{food_id:"",createNew:true})}>Không thấy thực phẩm? Tạo mới</button>}
          {creating&&<div className="card stack">
            <b>Nguyên liệu mới (chưa có tồn kho)</b>
            <Field label="Tên thực phẩm mới"><input required maxLength={150} value={details.name} onChange={e=>updateLine(i.key,{newName:e.target.value})}/></Field>
            <Field label="Nhóm thực phẩm"><select required value={details.category_id} onChange={e=>updateLine(i.key,{newCategory:e.target.value})}>{c.categories.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label="Đơn vị cơ sở thực phẩm mới"><select required value={details.base_unit_id} onChange={e=>{
              const unit=c.units.find(u=>u.id===e.target.value);
              updateLine(i.key,{newUnit:e.target.value,input_unit_id:unit&&selectedUnit?.dimension===unit.dimension?selectedUnit.id:unit?.id??""});
            }}><option value="">Chọn đơn vị</option>{c.units.filter(v=>Number(v.factor_to_base)===1).map(v=><option key={v.id} value={v.id}>{v.symbol}</option>)}</select></Field>
            <button type="button" className="text-btn" onClick={()=>updateLine(i.key,{createNew:false})}>Chọn thực phẩm có sẵn thay thế</button>
          </div>}
          <div className="form-grid">
            <Field label={i.input_unit_id===baseUnit?.id?"Lượng theo đơn vị cơ sở "+(f?.unit_symbol??""):"Lượng nguyên liệu"}>
              <input type="number" min="0.000001" max="999999999" step="any" required value={i.quantity_input} onChange={e=>updateLine(i.key,{quantity_input:e.target.value,warning:undefined})}/>
            </Field>
            <Field label="Đơn vị"><select required value={validUnit?i.input_unit_id:""} onChange={e=>updateLine(i.key,{input_unit_id:e.target.value,warning:undefined})}><option value="">Chọn đơn vị</option>{unitOptions.map(u=><option key={u.id} value={u.id}>{u.symbol}</option>)}</select></Field>
          </div>
          {baseAmount!==null&&i.quantity_input&&i.input_unit_id!==baseUnit?.id&&<small className="muted">Tương đương {number(baseAmount)} {baseUnit?.symbol}</small>}
          <label className="check-label"><input type="checkbox" checked={i.optional} onChange={e=>updateLine(i.key,{optional:e.target.checked})}/> Tùy chọn</label>
        </section>;
      })}
      <button type="button" className="btn secondary" disabled={ings.length>=50} onClick={()=>setIngs(v=>[...v,emptyIngredient()])}><Plus size={16}/> Thêm nguyên liệu</button>
      <Field label="Mỗi bước nấu trên một dòng"><textarea rows={5} required value={steps} onChange={e=>setSteps(e.target.value)}/></Field>
      <Result error={a.error} success={a.success}/>
      {!canApply&&<p className="muted">Công thức riêng tư không thể lên lịch trong kho chung. Chọn “Cùng kho” nếu muốn dùng cho thực đơn nhóm.</p>}
      <div className="button-row">
        <button className="btn primary" disabled={a.busy||proposal.busy}>Lưu công thức</button>
        <button className="btn secondary" type="submit" data-apply="true" disabled={a.busy||proposal.busy||!canApply}><CalendarDays size={17}/> Lưu và lên món</button>
      </div>
    </form>}
  </Modal>;
}
export function ScheduleDialog(
  p: PageProps & {
    recipe: Row;
    initialServings: number;
    onClose: () => void;
    initialDate?: string;
    onDone?: () => void;
    entry?: Row;
    initialDiners?: string[];
  },
) {
  const path = `/spaces/${p.space.id}`;
  const feed = useResource(() => p.api(path + "/meal-plans"), [path]);
  const [mealDate, setMealDate] = useState(
      p.entry?.meal_on ?? p.initialDate ?? today(),
    ),
    [slot, setSlot] = useState(p.entry?.slot ?? "dinner"),
    [servings, setServings] = useState(
      String(p.entry?.servings ?? p.initialServings),
    ),
    [period, setPeriod] = useState("day");
  const [planId, setPlanId] = useState(p.entry?.plan_id ?? "");
  const members = useResource<Row[]>(() => p.api(path + "/members"), [path]);
  const [diners, setDiners] = useState<Row[]>(
    (p.initialDiners ?? []).map((user_id) => ({ user_id, serving_factor: 1 })),
  );
  useEffect(() => {
    if (p.entry && feed.value)
      setDiners(
        feed.value.diners
          ?.filter((d: Row) => d.meal_entry_id === p.entry?.id)
          .map((d: Row) => ({
            user_id: d.user_id,
            serving_factor: Number(d.serving_factor),
          })) ?? [],
      );
  }, [feed.value, p.entry?.id]);

  const a = useAction();
  const form = async (e: React.FormEvent) => {
    e.preventDefault();
    await a.run(async () => {
      const entry = {
        recipe_id:p.recipe.id,meal_on:mealDate,slot,servings:Number(servings),
        diners:diners.map(d=>({user_id:d.user_id,serving_factor:Number(d.serving_factor)})),
      };
      if(!planId) {
        await p.api(path+"/meal-plans/with-entries",{method:"POST",body:{
          plan:{name:period==="day"?"Thực đơn "+dayLabel(mealDate):"Thực đơn tuần "+dayLabel(mealDate),period_type:period,start_on:mealDate,status:"active"},
          entries:[entry]
        }});
      }else{
        await p.api(path+"/meal-entries"+(p.entry?"/"+p.entry.id:""),{method:p.entry?"PATCH":"POST",
          body:{...entry,plan_id:planId,...(p.entry?{revision:p.entry.revision}:{})}});
      }
      p.onDone?.();
      p.onClose();
    }, "Đã lên món. Tồn kho chưa thay đổi.");
  };
  return (
    <Modal
      title={p.entry ? "Chỉnh sửa bữa ăn" : "Lên món: " + p.recipe.name}
      onClose={p.onClose}
    >
      <form className="stack" onSubmit={form}>
        <Field label="Ngày nấu">
          <input
            type="date"
            required
            value={mealDate}
            onChange={(e) => {
              setMealDate(e.target.value);
              if (!p.entry) setPlanId("");
            }}
          />
        </Field>
        <Field label="Bữa">
          <select value={slot} onChange={(e) => setSlot(e.target.value)}>
            {Object.entries(slotNames).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Số phần">
          <input
            type="number"
            required
            min="0.1"
            step="0.1"
            max="100"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
          />
        </Field>
        {p.space.kind === "household" && members.value && (
          <details>
            <summary>Thành viên dùng bữa</summary>
            <div className="stack small-stack">
              {members.value.map((m) => (
                <div className="row" key={m.user_id}>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={diners.some((d) => d.user_id === m.user_id)}
                      onChange={(e) =>
                        setDiners((ds) =>
                          e.target.checked
                            ? [...ds, { user_id: m.user_id, serving_factor: 1 }]
                            : ds.filter((d) => d.user_id !== m.user_id),
                        )
                      }
                    />
                    {m.display_name}
                  </label>
                  {diners.some((d) => d.user_id === m.user_id) && (
                    <input
                      aria-label={"Phần ăn của " + m.display_name}
                      type="number"
                      min="0.1"
                      step="0.1"
                      max="20"
                      value={
                        diners.find((d) => d.user_id === m.user_id)
                          ?.serving_factor
                      }
                      onChange={(e) =>
                        setDiners((ds) =>
                          ds.map((d) =>
                            d.user_id === m.user_id
                              ? { ...d, serving_factor: e.target.value }
                              : d,
                          ),
                        )
                      }
                    />
                  )}
                </div>
              ))}
              {diners.length > 0 && (
                <button
                  type="button"
                  className="btn small secondary"
                  onClick={() =>
                    setServings(
                      String(
                        diners.reduce(
                          (n, d) => n + Number(d.serving_factor || 0),
                          0,
                        ),
                      ),
                    )
                  }
                >
                  Tính số phần từ thành viên đã chọn
                </button>
              )}
            </div>
          </details>
        )}
        {!p.entry && (
          <>
            <Field label="Kế hoạch">
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
              >
                <option value="">Tạo kế hoạch mới</option>
                {feed.value?.plans
                  .filter(
                    (pl: Row) =>
                      pl.status === "active" &&
                      pl.start_on <= mealDate &&
                      pl.end_on >= mealDate,
                  )
                  .map((pl: Row) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
              </select>
            </Field>
            {!planId && (
              <Field label="Loại kế hoạch">
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="day">Ngày</option>
                  <option value="week">Tuần bắt đầu từ ngày đã chọn</option>
                </select>
              </Field>
            )}
          </>
        )}
        <Result error={a.error} success={a.success} />
        <button className="btn primary" disabled={a.busy}>
          Lưu bữa ăn
        </button>
      </form>
    </Modal>
  );
}
export function MealPlan(p: PageProps) {
  const { api, space } = p;
  const path = `/spaces/${space.id}`;
  const feed = useResource(() => api(path + "/meal-plans"), [path, api]);
  const recipes = useResource<Row[]>(() => api(path + "/recipes"), [path, api]);
  const [date, setDate] = useState(today(space.timezone)),
    [week, setWeek] = useState(false),
    [candidate, setCandidate] = useState<Row | null>(null),
    [edit, setEdit] = useState<Row | null>(null),
    [pick, setPick] = useState(false),
    [cooking, setCooking] = useState<Row | null>(null),
    [assist, setAssist] = useState(false);
  const a = useAction(feed.refresh);
  const data = feed.value;
  const calendarToday = data?.today ?? today(space.timezone);
  const from = week ? date : date,
    to = week ? plusDays(date, 6) : date;
  const entries =
    data?.entries.filter((e: Row) => e.meal_on >= from && e.meal_on <= to) ??
    [];
  const days = Array.from({ length: week ? 7 : 1 }, (_, i) =>
    plusDays(date, i),
  );
  const planMap = new Map<string, Row>(data?.plans.map((p: Row) => [p.id, p]));
  const writable = space.role !== "viewer";
  return (
    <>
      <section className="card calendar-controls">
        <div className="row between">
          <div className="pills">
            <button
              className={"chip " + (!week ? "on" : "")}
              onClick={() => setWeek(false)}
            >
              Ngày
            </button>
            <button
              className={"chip " + (week ? "on" : "")}
              onClick={() => setWeek(true)}
            >
              Tuần
            </button>
          </div>
          {writable && (
            <div className="button-row">
              <button className="btn secondary" onClick={() => setAssist(true)}>
                <Sparkles size={18} /> Gợi ý kế hoạch
              </button>
              <button className="btn primary" onClick={() => setPick(true)}>
                <Plus size={18} /> Thêm món
              </button>
            </div>
          )}
        </div>
        <div className="row calendar-date">
          <button
            className="icon-btn"
            aria-label="Ngày trước"
            onClick={() => setDate((d) => plusDays(d, week ? -7 : -1))}
          >
            <ChevronLeft />
          </button>
          <input
            type="date"
            aria-label="Ngày bắt đầu"
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
          <button
            className="icon-btn"
            aria-label="Ngày sau"
            onClick={() => setDate((d) => plusDays(d, week ? 7 : 1))}
          >
            <ChevronRight />
          </button>
          <button className="text-btn" onClick={() => setDate(calendarToday)}>
            Hôm nay
          </button>
        </div>
      </section>
      {feed.loading ? (
        <Loading />
      ) : !data ? (
        <ErrorBox error={feed.error} />
      ) : (
        <div className={week ? "week-grid" : "day-grid"}>
          {days.map((day) => (
            <section className={"card day-card"+(day===calendarToday?" is-today":"")} key={day}>
              <div className="day-heading">
                <span className="eyebrow">
                  {new Intl.DateTimeFormat("vi-VN", {
                    weekday: "long",
                    timeZone: "UTC",
                  }).format(new Date(day + "T12:00:00Z"))}
                </span>
                <h3>{dayLabel(day)}</h3>
              </div>
              {Object.entries(slotNames).map(([slot, label]) => (
                <div className="meal-slot" key={slot}>
                  <h4 className="slot-heading">{slot==="breakfast"?<Sunrise size={17}/>:slot==="lunch"?<Sun size={17}/>:<MoonStar size={17}/>} {label}</h4>
                  {entries
                    .filter((e: Row) => e.meal_on === day && e.slot === slot)
                    .map((e: Row) => (
                      <div className="meal-item" key={e.id}>
                        <Cover name={e.title_snapshot} />
                        <div>
                          <b>{e.title_snapshot}</b>
                          <p>
                            {number(e.servings)} phần ·{" "}
                            {e.status === "cooked"
                              ? "Đã nấu"
                              : planMap.get(e.plan_id)?.status === "draft"
                                ? "Nháp"
                                : "Dự kiến"}
                          </p>
                          <small>
                            {data.diners
                              ?.filter((d: Row) => d.meal_entry_id === e.id)
                              .map((d: Row) => d.display_name)
                              .join(", ")}
                          </small>
                        </div>
                        {writable && e.status === "planned" && (
                          <div className="meal-actions">
                            <button
                              className="icon-btn"
                              aria-label="Chỉnh sửa bữa"
                              onClick={() => {
                                setEdit(e);
                                setCandidate({
                                  id: e.recipe_id,
                                  name: e.title_snapshot,
                                });
                              }}
                            >
                              <Pencil size={17} />
                            </button>
                            <button
                              className="icon-btn danger-text"
                              aria-label="Hủy bữa"
                              onClick={() => {
                                if (window.confirm("Hủy bữa ăn này?"))
                                  void a.run(() =>
                                    api(
                                      path +
                                        "/meal-entries/" +
                                        e.id +
                                        "?revision=" +
                                        e.revision,
                                      { method: "DELETE" },
                                    ),
                                  );
                              }}
                            >
                              <Trash2 size={17} />
                            </button>
                            {planMap.get(e.plan_id)?.status === "active" && (
                              <button
                                className="btn small primary"
                                onClick={() => setCooking(e)}
                              >
                                <Check size={17} /> Đã nấu
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  {!entries.some(
                    (e: Row) => e.meal_on === day && e.slot === slot,
                  ) && <p className="muted empty-slot">Chưa có món</p>}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <Result error={a.error} success={a.success} />
      {data?.plans.filter((pl: Row) => pl.status === "draft").length > 0 && (
        <section className="card inset">
          <SectionTitle
            title="Kế hoạch nháp"
            description="Kích hoạt sau khi chỉnh sửa, để tính phần thiếu vào danh sách mua."
          />
          {data.plans
            .filter((pl: Row) => pl.status === "draft")
            .map((pl: Row) => (
              <div className="row between" key={pl.id}>
                <div><b>{pl.name}</b><p className="muted">{dayLabel(pl.start_on)}{pl.start_on!==pl.end_on?" – "+dayLabel(pl.end_on):""}</p></div>
                {writable && (
                  <button
                    className="btn small"
                    onClick={() =>
                      void a.run(() =>
                        api(path + "/meal-plans/" + pl.id, {
                          method: "PATCH",
                          body: { status: "active", name: pl.name },
                        }),
                      )
                    }
                  >
                    Kích hoạt
                  </button>
                )}
              </div>
            ))}
        </section>
      )}
      {pick && (
        <Modal title="Chọn món cho thực đơn" onClose={() => setPick(false)}>
          {recipes.loading ? (
            <Loading />
          ) : (
            recipes.value?.filter(r=>!(space.kind==="household"&&r.visibility==="private")).map((r) => (
              <button
                className="recipe-pick row"
                key={r.id}
                onClick={() => {
                  setPick(false);
                  setCandidate(r);
                  setEdit(null);
                }}
              >
                <Cover name={r.name} />
                <div>
                  <strong>{r.name}</strong>
                  <p>{r.cook_minutes} phút</p>
                </div>
                <Plus size={18} />
              </button>
            ))
          )}
        </Modal>
      )}
      {candidate && (
        <ScheduleDialog
          {...p}
          recipe={candidate}
          initialDate={date}
          initialServings={2}
          entry={edit ?? undefined}
          onClose={() => {
            setCandidate(null);
            setEdit(null);
          }}
          onDone={feed.refresh}
        />
      )}
      {cooking && (
        <CookingDialog
          {...p}
          entry={cooking}
          onClose={() => setCooking(null)}
          onDone={feed.refresh}
        />
      )}
      {assist && (
        <PlanAssist
          {...p}
          date={date}
          week={week}
          calendarToday={calendarToday}
          onClose={() => setAssist(false)}
          onDone={(start,days)=>{setDate(start);setWeek(days>1);feed.refresh();}}
        />
      )}
    </>
  );
}
function CookingDialog(
  p: PageProps & { entry: Row; onClose: () => void; onDone: () => void },
) {
  const path = `/spaces/${p.space.id}`;
  const feed = useResource<Row[]>(
    () => p.api(path + "/meal-entries/" + p.entry.id + "/ingredients"),
    [path, p.entry.id],
  );
  const [actual, setActual] = useState<Row[]>([]),
    [allow, setAllow] = useState(false);
  const a = useAction();
  const key = useRef(crypto.randomUUID());
  useEffect(() => {
    if (feed.value)
      setActual(
        feed.value.map((i) => ({
          ...i,
          used_qty_base: i.optional ? "0" : String(i.planned_qty_base),
          is_estimated: false,
        })),
      );
  }, [feed.value]);
  return (
    <Modal
      title="Xác nhận đã nấu"
      subtitle={
        p.entry.title_snapshot + " · " + number(p.entry.servings) + " phần ăn"
      }
      onClose={p.onClose}
      wide
    >
      {feed.loading ? (
        <Loading />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !window.confirm("Xác nhận số lượng thực tế và trừ kho theo FEFO?")
            )
              return;
            void a.run(async () => {
              await p.api(
                path + "/meal-entries/" + p.entry.id + "/confirm-cooked",
                {
                  method: "POST",
                  key: key.current,
                  body: {
                    revision: p.entry.revision,
                    actual_lines: actual.map((i) => ({
                      food_id: i.food_id,
                      used_qty_base: Number(i.used_qty_base),
                      is_estimated: i.is_estimated,
                    })),
                    allow_reference_past: allow,
                  },
                },
              );
              p.onDone();
              p.onClose();
            }, "Đã nấu và trừ kho thành công.");
          }}
        >
          <div className="notice">
            <Info size={19} /> Điều chỉnh lượng đã thực sự dùng trước khi trừ.
            Không đủ nguyên liệu sẽ không trừ bất kỳ lô nào; lô hết hạn thật bị
            loại.
          </div>
          {actual.map((i, j) => (
            <section className="line-editor" key={i.food_id}>
              <b>
                {i.food_name} {i.optional ? "(tùy chọn)" : ""}
              </b>
              <span className="muted">
                {" "}
                Dự kiến {number(i.planned_qty_base)} {i.unit_symbol}
              </span>
              <Field label={`Lượng dùng (${i.unit_symbol})`}>
                <input
                  type="number"
                  step="0.000001"
                  min="0"
                  required
                  value={i.used_qty_base}
                  onChange={(e) =>
                    setActual((a) =>
                      a.map((x, k) =>
                        j === k ? { ...x, used_qty_base: e.target.value } : x,
                      ),
                    )
                  }
                />
              </Field>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={i.is_estimated}
                  onChange={(e) =>
                    setActual((a) =>
                      a.map((x, k) =>
                        j === k ? { ...x, is_estimated: e.target.checked } : x,
                      ),
                    )
                  }
                />{" "}
                Ước tính
              </label>
            </section>
          ))}
          <label className="check-label">
            <input
              type="checkbox"
              checked={allow}
              onChange={(e) => setAllow(e.target.checked)}
            />{" "}
            Tôi đã kiểm tra tình trạng thực tế và cho phép sử dụng lô qua mốc
            tham khảo, không bao gồm lô hết hạn thật.
          </label>
          <Result error={a.error} success={a.success} />
          <button className="btn primary" disabled={a.busy || !actual.length}>
            <Check size={18} /> Xác nhận & trừ kho
          </button>
        </form>
      )}
    </Modal>
  );
}
export function Shopping(p: PageProps) {
  const { api, space } = p;
  const path = `/spaces/${space.id}`;
  const feed = useResource(() => api(path + "/shopping-lists"), [path]);
  const catalog = useResource<Catalog>(() => api(path + "/catalog"), [path]);
  const [listId, setListId] = useState(""),
    [name, setName] = useState(""),
    [shopRows,setShopRows]=useState<(RecipeLine&{is_estimated:boolean})[]>([{...emptyIngredient(),is_estimated:false}]),
    [create, setCreate] = useState(false),
    [newItem, setNewItem] = useState(false),
    [editItem, setEditItem] = useState<Row | null>(null),
    [editAmount, setEditAmount] = useState(""),
    [editEstimated, setEditEstimated] = useState(false),
    [purchase, setPurchase] = useState(false),
    [projection, setProjection] = useState(false),
    [from, setFrom] = useState(today()),
    [to, setTo] = useState(plusDays(today(), 6));
  const [shortages, setShortages] = useState<Row[] | null>(null);
  const a = useAction(feed.refresh);
  const data = feed.value,
    c = catalog.value;
  useEffect(() => {
    if (data?.lists.length && !data.lists.some((l: Row) => l.id === listId))
      setListId(data.lists[0].id);
  }, [data, listId]);
  if ((feed.loading && !data) || (catalog.loading && !c)) return <Loading />;
  if (!data || !c) return <ErrorBox error={feed.error || catalog.error} />;
  const selected = data.lists.find((l: Row) => l.id === listId);
  const items: Row[] = data.items.filter((i: Row) => i.list_id === listId);
  const checked = items.filter((i) => i.checked_at && !i.imported_at),
    open = items.filter((i) => !i.imported_at);
  const groups = [...new Set(items.map((i) => i.category))];
  const writable = space.role !== "viewer";
  return (
    <>
      <div className="toolbar">
        <select
          aria-label="Chọn danh sách"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
        >
          <option value="">Chọn danh sách</option>
          {data.lists.map((l: Row) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        {writable && (
          <>
            <button className="btn secondary" onClick={() => setCreate(true)}>
              <Plus size={18} /> Danh sách mới
            </button>
            {selected && (
              <button className="btn primary" onClick={() => setNewItem(true)}>
                <Plus size={18} /> Thêm mục
              </button>
            )}
          </>
        )}
      </div>
      {!selected ? (
        <div className="card">
          <Empty
            title="Chưa có danh sách mua sắm"
            description="Tạo checklist theo nhóm thực phẩm."
            action={
              writable ? (
                <button className="btn primary" onClick={() => setCreate(true)}>
                  Tạo danh sách
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <section className="card inset shopping-summary">
            <SectionTitle
              title={selected.name}
              description={`${checked.length} / ${open.length} mục chưa nhập kho đã được đánh dấu`}
            />
            <div className="meter">
              <span
                style={{
                  width:
                    (open.length ? (checked.length / open.length) * 100 : 0) +
                    "%",
                }}
              />
            </div>
            <div className="button-row">
              {writable && (
                <>
                  <button
                    className="btn secondary"
                    onClick={() => {
                      setProjection(true);
                      setShortages(null);
                    }}
                  >
                    <Sparkles size={18} /> Từ thực đơn
                  </button>
                  <button
                    className="btn primary"
                    disabled={!checked.length}
                    onClick={() => setPurchase(true)}
                  >
                    <ShoppingBag size={18} /> Xác nhận hàng đã mua
                  </button>
                </>
              )}
            </div>
          </section>
          {groups.length ? (
            groups.map((g) => (
              <section className="card shopping-group" key={g}>
                <h3 className="shopping-category-title"><ShoppingBasket size={19}/> {g}</h3>
                {items
                  .filter((i) => i.category === g)
                  .map((i) => (
                    <div
                      className={
                        "shopping-row " + (i.imported_at ? "purchased" : "")
                      }
                      key={i.id}
                    >
                      <label className="check-label">
                        <input
                          type="checkbox"
                          disabled={!writable || !!i.imported_at || a.busy}
                          checked={!!i.checked_at || !!i.imported_at}
                          onChange={(e) =>
                            void a.run(
                              () =>
                                api(path + "/shopping-items/" + i.id, {
                                  method: "PATCH",
                                  body: { checked: e.target.checked },
                                }),
                              "Đã cập nhật checklist; kho chưa thay đổi.",
                            )
                          }
                        />
                        <span>
                          <b>{i.food_name}</b>
                          <small>
                            {i.is_estimated ? "≈ " : ""}
                            {number(i.needed_qty_base)} {i.unit_symbol} ·{" "}
                            {i.origin === "plan" ? "Từ thực đơn" : "Thêm tay"}
                          </small>
                        </span>
                      </label>
                      {i.imported_at ? (
                        <span className="pill green">Đã nhập kho</span>
                      ) : writable ? (
                        <div className="row">
                          <button
                            className="icon-btn"
                            aria-label={`Sửa lượng ${i.food_name}`}
                            onClick={() => {
                              setEditItem(i);
                              setEditAmount(String(i.needed_qty_base));
                              setEditEstimated(i.is_estimated);
                            }}
                          >
                            <Pencil size={17} />
                          </button>
                          <button
                            className="icon-btn danger-text"
                            aria-label={`Xóa ${i.food_name}`}
                            onClick={() =>
                              void a.run(() =>
                                api(path + "/shopping-items/" + i.id, {
                                  method: "DELETE",
                                }),
                              )
                            }
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
              </section>
            ))
          ) : (
            <div className="card">
              <Empty
                title="Danh sách đang trống"
                description="Thêm từ thực đơn hoặc thêm từng loại thực phẩm."
              />
            </div>
          )}
        </>
      )}
      <Result error={a.error} success={a.success} />
      {create && (
        <Modal title="Danh sách mua sắm mới" onClose={() => setCreate(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                const d = await api(path + "/shopping-lists", {
                  method: "POST",
                  body: { name },
                });
                setListId(d.id);
                setName("");
                setCreate(false);
              });
            }}
          >
            <Field label="Tên danh sách">
              <input
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mua sắm cuối tuần"
              />
            </Field>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy}>
              Tạo danh sách
            </button>
          </form>
        </Modal>
      )}
      {editItem && (
        <Modal
          title={"Sửa lượng mua: " + editItem.food_name}
          onClose={() => setEditItem(null)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await api(path + "/shopping-items/" + editItem.id, {
                  method: "PATCH",
                  body: {
                    needed_qty_base: Number(editAmount),
                    is_estimated: editEstimated,
                  },
                });
                setEditItem(null);
              }, "Đã cập nhật lượng cần mua.");
            }}
          >
            <Field label={"Lượng (" + editItem.unit_symbol + ")"}>
              <input
                type="number"
                required
                min="0.000001"
                step="0.000001"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
              />
            </Field>
            <label className="check-label">
              <input
                type="checkbox"
                checked={editEstimated}
                onChange={(e) => setEditEstimated(e.target.checked)}
              />{" "}
              Lượng ước tính
            </label>
            <Result error={a.error} success={a.success} />
            <button className="btn primary" disabled={a.busy}>
              Lưu lượng cần mua
            </button>
          </form>
        </Modal>
      )}
      {newItem && (
        <Modal title="Thêm thực phẩm cần mua" onClose={() => setNewItem(false)} wide>
          <form className="stack" onSubmit={e=>{e.preventDefault();void a.run(async()=>{
            await api(path+"/shopping-lists/"+listId+"/items/bulk",{method:"POST",body:{items:shopRows.map(i=>({food_id:i.food_id,quantity_input:Number(i.quantity_input),input_unit_id:i.input_unit_id,is_estimated:i.is_estimated}))}});
            setShopRows([{...emptyIngredient(),is_estimated:false}]);setNewItem(false);
          });}}>
            {shopRows.map((i,k)=>{
              const f=c.foods.find(x=>x.id===i.food_id);
              const update=(changes:Partial<RecipeLine&{is_estimated:boolean}>)=>setShopRows(v=>v.map(x=>x.key===i.key?{...x,...changes}:x));
              return <section className="line-editor stack" key={i.key}>
                <div className="row between"><b>Thực phẩm {k+1}</b>{shopRows.length>1&&<button type="button" className="text-btn danger-text" onClick={()=>setShopRows(v=>v.filter(x=>x.key!==i.key))}>Xóa mục này</button>}</div>
                <Field label="Thực phẩm"><select required value={i.food_id} onChange={e=>update({food_id:e.target.value,input_unit_id:c.foods.find(x=>x.id===e.target.value)?.base_unit_id??""})}>
                  <option value="">Chọn thực phẩm</option>{c.foods.filter(f=>f.id===i.food_id||!shopRows.some(x=>x.key!==i.key&&x.food_id===f.id)).map(f=><option value={f.id} key={f.id}>{f.name}</option>)}
                </select></Field>
                <div className="form-grid">
                  <Field label={`Lượng cần mua (${c.units.find(u=>u.id===i.input_unit_id)?.symbol??"đơn vị"})`}><input required type="number" min="0.000001" step="any" value={i.quantity_input} onChange={e=>update({quantity_input:e.target.value})}/></Field>
                  <Field label="Đơn vị"><select required value={i.input_unit_id} onChange={e=>update({input_unit_id:e.target.value})}>
                    <option value="">Chọn đơn vị</option>{c.units.filter(u=>!f||u.dimension===f.dimension).map(u=><option value={u.id} key={u.id}>{u.symbol}</option>)}
                  </select></Field>
                </div>
                <label className="check-label"><input type="checkbox" checked={i.is_estimated} onChange={e=>update({is_estimated:e.target.checked})}/> Lượng ước tính</label>
              </section>;
            })}
            <button type="button" className="btn secondary" disabled={shopRows.length>=100} onClick={()=>setShopRows(v=>[...v,{...emptyIngredient(),is_estimated:false}])}><Plus size={16}/> Thêm thực phẩm khác</button>
            <Result error={a.error} success={a.success}/>
            <button className="btn primary" disabled={a.busy}>Thêm vào danh sách</button>
          </form>
        </Modal>
      )}
      {purchase && (
        <PurchaseDialog
          {...p}
          listId={listId}
          items={checked}
          catalog={c}
          onClose={() => setPurchase(false)}
          onDone={feed.refresh}
        />
      )}
      {projection && (
        <Modal
          title="Tính lượng thiếu từ thực đơn"
          subtitle="Phân bổ FEFO theo bữa, không đếm trùng tồn kho và không tự nhập hàng."
          onClose={() => setProjection(false)}
        >
          <div className="stack">
            <div className="form-grid">
              <Field label="Từ ngày">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setShortages(null);
                  }}
                />
              </Field>
              <Field label="Đến ngày">
                <input
                  type="date"
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setShortages(null);
                  }}
                />
              </Field>
            </div>
            <button
              className="btn secondary"
              onClick={() =>
                void a.run(
                  async () =>
                    setShortages(
                      await api(path + "/shortages?from=" + from + "&to=" + to),
                    ),
                  "Đã tính phần thiếu.",
                )
              }
            >
              Tính thiếu nguyên liệu
            </button>
            {shortages?.map((s) => (
              <div className="simple-row" key={s.food_id}>
                <strong>{s.food_name}</strong>
                <p>
                  Cần {number(s.required_qty)} {s.unit_symbol} · Thiếu{" "}
                  {number(s.shortage_qty)} {s.unit_symbol}
                  {Number(s.estimated_allocated_qty) > 0
                    ? " · Có lượng ước tính"
                    : ""}
                </p>
              </div>
            ))}
            {shortages?.length === 0 && <Empty title="Chưa có bữa cần tính" />}
            <Result error={a.error} success={a.success} />
            {shortages?.some((s) => Number(s.shortage_qty) > 0) && (
              <button
                className="btn primary"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await api(
                      path + "/shopping-lists/" + listId + "/from-plan",
                      { method: "POST", body: { from, to } },
                    );
                    setProjection(false);
                  }, "Đã thêm phần thiếu vào checklist.")
                }
              >
                Thêm phần thiếu vào danh sách
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
function PurchaseDialog(
  p: PageProps & {
    listId: string;
    items: Row[];
    catalog: Catalog;
    onClose: () => void;
    onDone: () => void;
  },
) {
  const path = `/spaces/${p.space.id}`;
  const [lines, setLines] = useState<Line[]>(
    p.items.map((item) => {
      const f = p.catalog.foods.find((f) => f.id === item.food_id);
      return {
        ...blankLine(p.catalog, f),
        quantity_input: String(item.needed_qty_base),
        is_estimated: item.is_estimated,
        shopping_item_id: item.id,
      };
    }),
  );
  const a = useAction(),
    key = useRef(crypto.randomUUID());
  return (
    <Modal
      title="Xác nhận thực phẩm thực nhận"
      subtitle="Đánh dấu checklist chưa làm thay đổi kho. Xác nhận từng lượng mua thật, hạn và vị trí dưới đây."
      onClose={p.onClose}
      wide
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await p.api(
              path + "/shopping-lists/" + p.listId + "/confirm-purchase",
              {
                method: "POST",
                key: key.current,
                body: { lines: lines.map(serializeLine) },
              },
            );
            p.onDone();
            p.onClose();
          }, "Đã nhập lượng mua thành công.");
        }}
      >
        {lines.map((l, i) => (
          <LineEditor
            key={l.shopping_item_id}
            line={l}
            lIndex={i}
            catalog={p.catalog}
            api={p.api}
            path={path}
            showFood={false}
            onChange={(l) =>
              setLines((a) => a.map((v, j) => (j === i ? l : v)))
            }
            onRemove={
              lines.length > 1
                ? () => setLines((a) => a.filter((_, j) => i !== j))
                : undefined
            }
          />
        ))}
        <Result error={a.error} success={a.success} />
        <button className="btn primary" disabled={a.busy}>
          Nhập kho hàng đã mua
        </button>
      </form>
    </Modal>
  );
}
